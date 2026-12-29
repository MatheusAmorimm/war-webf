import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { featureCollection, polygon as turfPolygon } from '@turf/helpers';
import intersect from '@turf/intersect';
import { geoNaturalEarth1 } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from 'geojson';
import polylabel from 'polylabel';
import { merge, neighbors } from 'topojson-client';
import { topology } from 'topojson-server';
import { planarTriangleArea, presimplify, simplify } from 'topojson-simplify';
import type { GeometryCollection } from 'topojson-specification';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type {
  BoardGeoData,
  BoardMetaData,
  MultiPolygon2D,
  Point2D,
  Polygon2D,
  Ring2D,
  SeaRouteMeta,
  TerritoryMeta,
} from '@/presentation/map/geo-types';
import { ADMIN1_RULES, COUNTRY_RULES, type BBox } from './territory-mapping';

const CACHE_DIR = path.resolve(process.cwd(), 'tools/geo/cache');
const OUT_DIR = path.resolve(process.cwd(), 'public/geo');

const MAP_WIDTH = 120;
const MAP_HEIGHT = 62;
const MIN_ISLAND_AREA = 0.08; // Keeps iconic islands (Iceland, Japan, Madagascar, NZ, UK, Indonesia).
const SIMPLIFY_MIN_WEIGHT = 0.004; // Crisp official Natural Earth contours well under budget.

type PolyOrMulti = Polygon | MultiPolygon;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function bboxToPolygon(bbox: BBox, stepDeg = 1): Feature<Polygon> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const ring: Position[] = [];

  const pushEdge = (lon0: number, lat0: number, lon1: number, lat1: number) => {
    const dist = Math.max(Math.abs(lon1 - lon0), Math.abs(lat1 - lat0));
    const steps = Math.max(1, Math.ceil(dist / stepDeg));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const lon = Math.round((lon0 + (lon1 - lon0) * t) * 1000) / 1000;
      const lat = Math.round((lat0 + (lat1 - lat0) * t) * 1000) / 1000;
      ring.push([lon, lat]);
    }
  };

  pushEdge(minLon, minLat, maxLon, minLat);
  pushEdge(maxLon, minLat, maxLon, maxLat);
  pushEdge(maxLon, maxLat, minLon, maxLat);
  pushEdge(minLon, maxLat, minLon, minLat);
  ring.push([minLon, minLat]);

  return turfPolygon([ring]);
}

function getCountryCode(props: Record<string, unknown> | null): string {
  if (!props) return '';
  const candidates = [props['ADM0_A3'], props['ISO_A3_EH'], props['ISO_A3'], props['SOV_A3']];
  for (const c of candidates) {
    if (typeof c === 'string' && c.length > 0 && c !== '-99') {
      return c.toUpperCase();
    }
  }
  return '';
}

function toPolygons(geometry: Geometry): Polygon[] {
  if (geometry.type === 'Polygon') {
    return [geometry];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.map((coords) => ({
      type: 'Polygon',
      coordinates: coords,
    }));
  }
  return [];
}

function clipGeometry(geometry: PolyOrMulti, bbox: BBox | undefined): Polygon[] {
  const polys = toPolygons(geometry);
  if (!bbox) return polys;

  const mask = bboxToPolygon(bbox);
  const clipped: Polygon[] = [];
  for (const poly of polys) {
    const feat: Feature<Polygon> = { type: 'Feature', properties: {}, geometry: poly };
    const result = intersect(featureCollection([feat, mask]));
    if (result?.geometry) {
      clipped.push(...toPolygons(result.geometry));
    }
  }
  return clipped;
}

function ringSignedArea(ring: readonly Position[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Position;
    const b = ring[(i + 1) % ring.length] as Position;
    sum += (a[0] ?? 0) * (b[1] ?? 0) - (b[0] ?? 0) * (a[1] ?? 0);
  }
  return sum / 2;
}

function ringArea2D(ring: Ring2D): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Point2D;
    const b = ring[(i + 1) % ring.length] as Point2D;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

function ringSignedArea2D(ring: Ring2D): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Point2D;
    const b = ring[(i + 1) % ring.length] as Point2D;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function isPointInRing2D(pt: Point2D, ring: Ring2D): boolean {
  const [px, pz] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Point2D;
    const b = ring[j] as Point2D;
    const intersect =
      a[1] > pz !== b[1] > pz && px < ((b[0] - a[0]) * (pz - a[1])) / (b[1] - a[1] + 1e-12) + a[0];
    if (intersect) inside = !inside;
  }
  return inside;
}

function ensureRingWinding2D(ring: Ring2D, positive: boolean): Ring2D {
  const area = ringSignedArea2D(ring);
  if ((positive && area < 0) || (!positive && area > 0)) {
    return [...ring].reverse();
  }
  return ring;
}

function ensurePositionWinding(ring: Position[], positive: boolean): Position[] {
  const area = ringSignedArea(ring);
  if ((positive && area < 0) || (!positive && area > 0)) {
    return [...ring].reverse();
  }
  return ring;
}

function closeRing(ring: Point2D[]): Ring2D {
  const deduped: Point2D[] = [];
  for (const pt of ring) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      deduped.push(pt);
    }
  }
  const first = deduped[0];
  const last = deduped[deduped.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    deduped.push(first);
  }
  return deduped;
}

// Densify straight meridian/parallel clip edges at integer degrees AFTER @turf/intersect
// (which collapses collinear vertices along bbox borders) so curved Natural Earth seams share identical points.
function densifyLonLatRing(ring: readonly Position[]): Position[] {
  const out: Position[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i] as Position;
    const b = ring[i + 1] as Position;
    const lon0 = a[0] ?? 0;
    const lat0 = a[1] ?? 0;
    const lon1 = b[0] ?? 0;
    const lat1 = b[1] ?? 0;
    out.push([lon0, lat0]);

    const dLon = lon1 - lon0;
    const dLat = lat1 - lat0;
    if (Math.abs(dLon) < 1e-6 && Math.abs(dLat) > 1) {
      const step = dLat > 0 ? 1 : -1;
      const start = dLat > 0 ? Math.floor(lat0) + 1 : Math.ceil(lat0) - 1;
      for (let lat = start; dLat > 0 ? lat < lat1 - 1e-6 : lat > lat1 + 1e-6; lat += step) {
        out.push([lon0, lat]);
      }
    } else if (Math.abs(dLat) < 1e-6 && Math.abs(dLon) > 1) {
      const step = dLon > 0 ? 1 : -1;
      const start = dLon > 0 ? Math.floor(lon0) + 1 : Math.ceil(lon0) - 1;
      for (let lon = start; dLon > 0 ? lon < lon1 - 1e-6 : lon > lon1 + 1e-6; lon += step) {
        out.push([lon, lat0]);
      }
    }
  }
  const last = ring[ring.length - 1];
  if (last) out.push([last[0] ?? 0, last[1] ?? 0]);
  return out;
}

function projectPolygons(
  polys: readonly Polygon[],
  projectFn: (pt: [number, number]) => [number, number] | null
): MultiPolygon {
  const outCoords: Position[][][] = [];
  for (const poly of polys) {
    const rings: Position[][] = [];
    for (const ring of poly.coordinates) {
      const projected: Position[] = [];
      for (const coord of densifyLonLatRing(ring)) {
        const lon = Math.max(-179.9, Math.min(179.9, coord[0] ?? 0));
        const lat = Math.max(-84, Math.min(84, coord[1] ?? 0));
        const p = projectFn([lon, lat]);
        if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
          projected.push([p[0], p[1]]);
        }
      }
      if (projected.length >= 4) {
        // Ensure ring is closed.
        const first = projected[0] as Position;
        const last = projected[projected.length - 1] as Position;
        if (first[0] !== last[0] || first[1] !== last[1]) {
          projected.push([first[0] ?? 0, first[1] ?? 0]);
        }
        // Normalize winding right after projection (outer positive, holes negative).
        const isOuter = rings.length === 0;
        rings.push(ensurePositionWinding(projected, isOuter));
      }
    }
    if (rings.length > 0 && Math.abs(ringSignedArea(rings[0] as Position[])) > 0.0001) {
      outCoords.push(rings);
    }
  }
  return { type: 'MultiPolygon', coordinates: outCoords };
}

function toMultiPolygon2D(geom: MultiPolygon): MultiPolygon2D {
  const rawPolys: { poly: Polygon2D; area: number }[] = [];

  for (const polyCoords of geom.coordinates) {
    const outerRaw = polyCoords[0] as Position[] | undefined;
    if (!outerRaw) continue;
    const outerClosed = closeRing(outerRaw.map((c) => [round2(c[0] ?? 0), round2(c[1] ?? 0)]));
    if (outerClosed.length < 4) continue;
    const outer = ensureRingWinding2D(outerClosed, true);
    const outerArea = ringArea2D(outer);
    if (outerArea <= 0.005) continue;

    const realHoles: Ring2D[] = [];
    for (let r = 1; r < polyCoords.length; r++) {
      const ringCoords = polyCoords[r] as Position[];
      const closed = closeRing(ringCoords.map((c) => [round2(c[0] ?? 0), round2(c[1] ?? 0)]));
      if (closed.length < 4) continue;
      const area = ringArea2D(closed);
      if (area < MIN_ISLAND_AREA) continue;

      // Check containment using several vertices (robust against touching boundary edges).
      let insideCount = 0;
      const step = Math.max(1, Math.floor(closed.length / 8));
      for (let i = 0; i < closed.length - 1; i += step) {
        if (isPointInRing2D(closed[i] as Point2D, outer)) insideCount++;
      }
      const isContainedHole = insideCount >= 2 && area < outerArea * 0.95;

      if (isContainedHole) {
        realHoles.push(ensureRingWinding2D(closed, false));
      } else {
        // Promote disjoint "hole" rings (e.g. Thailand/Laos/Cambodia in vietna, West Papua in novaguine)
        // into their own independent outer polygons!
        rawPolys.push({ poly: [ensureRingWinding2D(closed, true)], area });
      }
    }

    rawPolys.push({ poly: [outer, ...realHoles], area: outerArea });
  }

  rawPolys.sort((a, b) => b.area - a.area);
  const filtered = rawPolys.filter((item, idx) => idx === 0 || item.area >= MIN_ISLAND_AREA);
  return filtered.map((f) => f.poly);
}

function computePolygonBBox(mp: MultiPolygon2D) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const poly of mp) {
    const outer = poly[0];
    if (!outer) continue;
    for (const [x, z] of outer) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  return {
    minX: round2(minX),
    maxX: round2(maxX),
    minZ: round2(minZ),
    maxZ: round2(maxZ),
  };
}

function computeTotalArea(mp: MultiPolygon2D): number {
  let total = 0;
  for (const poly of mp) {
    if (poly[0]) total += ringArea2D(poly[0]);
  }
  return round2(total);
}

function closestCoastalPoints(a: MultiPolygon2D, b: MultiPolygon2D): { from: Point2D; to: Point2D } {
  let bestDistSq = Infinity;
  let bestFrom: Point2D = [0, 0];
  let bestTo: Point2D = [0, 0];

  const samplePoints = (mp: MultiPolygon2D): Point2D[] => {
    const pts: Point2D[] = [];
    for (const poly of mp) {
      const outer = poly[0];
      if (!outer) continue;
      const step = Math.max(1, Math.floor(outer.length / 80));
      for (let i = 0; i < outer.length; i += step) {
        pts.push(outer[i] as Point2D);
      }
    }
    return pts;
  };

  const ptsA = samplePoints(a);
  const ptsB = samplePoints(b);
  for (const pa of ptsA) {
    for (const pb of ptsB) {
      const dx = pa[0] - pb[0];
      const dz = pa[1] - pb[1];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestFrom = pa;
        bestTo = pb;
      }
    }
  }
  return { from: bestFrom, to: bestTo };
}

function edgeKey(a: TerritoryId, b: TerritoryId): string {
  return a < b ? `${a}--${b}` : `${b}--${a}`;
}

function main(): void {
  const admin0Raw = JSON.parse(
    readFileSync(path.join(CACHE_DIR, 'ne_50m_admin_0_countries.geojson'), 'utf8')
  ) as FeatureCollection<PolyOrMulti>;
  const admin1Raw = JSON.parse(
    readFileSync(path.join(CACHE_DIR, 'ne_50m_admin_1_states_provinces.geojson'), 'utf8')
  ) as FeatureCollection<PolyOrMulti>;

  const bucket = new Map<TerritoryId, Polygon[]>();
  for (const territory of CLASSIC_BOARD.territories) {
    bucket.set(territory.id, []);
  }

  // 1. Collect admin_1 slices (USA & Canada).
  for (const feature of admin1Raw.features) {
    const props = feature.properties ?? {};
    const countryCode = String(props['adm0_a3'] ?? props['gu_a3'] ?? '').toUpperCase();
    const postal = String(props['postal'] ?? '').toUpperCase();
    const name = String(props['name'] ?? '');

    for (const rule of ADMIN1_RULES) {
      if (rule.countryCode !== countryCode) continue;
      const matchesPostal = rule.postalCodes?.includes(postal) ?? false;
      const matchesName = rule.names?.includes(name) ?? false;
      if (!matchesPostal && !matchesName) continue;
      if (!feature.geometry) continue;
      const clipped = clipGeometry(feature.geometry, rule.clipBBox);
      bucket.get(rule.territoryId)?.push(...clipped);
    }
  }

  // 2. Collect admin_0 country slices (excluding Antarctica and admin_1-covered USA/CAN).
  for (const feature of admin0Raw.features) {
    const code = getCountryCode(feature.properties);
    if (!code || code === 'ATA' || !feature.geometry) continue;

    for (const rule of COUNTRY_RULES) {
      if (!rule.countries.includes(code)) continue;
      const clipped = clipGeometry(feature.geometry, rule.clipBBox);
      bucket.get(rule.territoryId)?.push(...clipped);
    }
  }

  // 3. Configure Natural Earth 1 projection with clean ±180° antimeridian split (exact 120x62 world units).
  const projection = geoNaturalEarth1().fitSize([MAP_WIDTH, MAP_HEIGHT], { type: 'Sphere' });

  const rawFeatures: Feature<MultiPolygon, { id: TerritoryId; continent: ContinentId }>[] = [];
  for (const territory of CLASSIC_BOARD.territories) {
    const polys = bucket.get(territory.id) ?? [];
    if (polys.length === 0) {
      throw new Error(`Território sem geometria mapeada: ${territory.id}`);
    }
    const projected = projectPolygons(polys, (pt) => projection(pt));
    if (projected.coordinates.length === 0) {
      throw new Error(`Território vazio após projeção: ${territory.id}`);
    }
    rawFeatures.push({
      type: 'Feature',
      properties: { id: territory.id, continent: territory.continent },
      geometry: projected,
    });
  }

  // 4. First dissolve raw country/state pieces into 42 canonical territory MultiPolygons
  //    (eliminating internal border seam endpoints), THEN build topology and simplify shared arcs.
  const topoPre = topology({
    raw: { type: 'FeatureCollection', features: rawFeatures },
  });
  const rawCollection = topoPre.objects['raw'] as GeometryCollection<{
    id: TerritoryId;
    continent: ContinentId;
  }>;
  const getGeomProps = (g: { properties?: unknown }) =>
    g.properties as { id: TerritoryId; continent: ContinentId } | undefined;

  const dissolvedFeatures: Feature<MultiPolygon, { id: TerritoryId; continent: ContinentId }>[] = [];
  for (const territory of CLASSIC_BOARD.territories) {
    const geoms = rawCollection.geometries.filter((g) => getGeomProps(g)?.id === territory.id);
    const merged = merge(topoPre, geoms);
    // Drop micro-islands before simplification so tiny arcs don't lock coastlines.
    const cleanedCoords = merged.coordinates.filter((poly, idx) => {
      const outer = poly[0];
      if (!outer) return false;
      return idx === 0 || Math.abs(ringSignedArea(outer)) >= MIN_ISLAND_AREA;
    });
    dissolvedFeatures.push({
      type: 'Feature',
      properties: { id: territory.id, continent: territory.continent },
      geometry: {
        type: 'MultiPolygon',
        coordinates: cleanedCoords.length > 0 ? cleanedCoords : merged.coordinates.slice(0, 1),
      },
    });
  }

  const topoMerged = topology({
    territories: { type: 'FeatureCollection', features: dissolvedFeatures },
  });
  const presimp = presimplify(topoMerged, planarTriangleArea);
  const topoSimp = simplify(presimp, SIMPLIFY_MIN_WEIGHT);
  const terrCollection = topoSimp.objects['territories'] as GeometryCollection<{
    id: TerritoryId;
    continent: ContinentId;
  }>;

  // Normalize global bounds around origin (0, 0).
  const initialTerrs = new Map<TerritoryId, MultiPolygon>();
  let gMinX = Infinity;
  let gMaxX = -Infinity;
  let gMinZ = Infinity;
  let gMaxZ = -Infinity;

  for (const territory of CLASSIC_BOARD.territories) {
    const geoms = terrCollection.geometries.filter((g) => getGeomProps(g)?.id === territory.id);
    const merged = merge(topoSimp, geoms);
    initialTerrs.set(territory.id, merged);
    for (const poly of merged.coordinates) {
      for (const ring of poly) {
        for (const c of ring) {
          const x = c[0] ?? 0;
          const z = c[1] ?? 0;
          if (x < gMinX) gMinX = x;
          if (x > gMaxX) gMaxX = x;
          if (z < gMinZ) gMinZ = z;
          if (z > gMaxZ) gMaxZ = z;
        }
      }
    }
  }

  const centerX = (gMinX + gMaxX) / 2;
  const centerZ = (gMinZ + gMaxZ) / 2;
  const shiftMP = (mp: MultiPolygon): MultiPolygon => ({
    type: 'MultiPolygon',
    coordinates: mp.coordinates.map((poly) =>
      poly.map((ring) => ring.map((c) => [(c[0] ?? 0) - centerX, (c[1] ?? 0) - centerZ]))
    ),
  });

  const territoriesOut = {} as Record<TerritoryId, MultiPolygon2D>;
  const territoriesMeta = {} as Record<TerritoryId, TerritoryMeta>;
  let totalVertices = 0;

  for (const territory of CLASSIC_BOARD.territories) {
    const shifted = shiftMP(initialTerrs.get(territory.id) as MultiPolygon);
    const mp2d = toMultiPolygon2D(shifted);
    if (mp2d.length === 0) {
      throw new Error(`Território vazio após simplificação: ${territory.id}`);
    }
    territoriesOut[territory.id] = mp2d;

    for (const poly of mp2d) {
      for (const ring of poly) {
        totalVertices += ring.length;
      }
    }

    const largest = mp2d[0] as Polygon2D;
    const rawAnchor = polylabel(
      largest.map((ring) => ring.map((p) => [p[0], p[1]])),
      0.1
    );
    territoriesMeta[territory.id] = {
      anchor: [round2(rawAnchor[0] ?? 0), round2(rawAnchor[1] ?? 0)],
      bbox: computePolygonBBox(mp2d),
      area: computeTotalArea(mp2d),
    };
  }

  // 5. Merge continent outlines for outer brass/accent borders.
  const continentOutlines = {} as Record<ContinentId, MultiPolygon2D>;
  for (const continent of CLASSIC_BOARD.continents) {
    const geoms = terrCollection.geometries.filter(
      (g) => getGeomProps(g)?.continent === continent.id
    );
    const merged = shiftMP(merge(topoSimp, geoms));
    continentOutlines[continent.id] = toMultiPolygon2D(merged);
  }

  // 6. Emit the 24 canonical maritime/long-distance attack routes explicitly (never bogus overland pairs).
  const maritimeEdges = new Set<string>([
    edgeKey('alasca', 'vladivostok'),
    edgeKey('mackenzie', 'groenlandia'),
    edgeKey('ottawa', 'groenlandia'),
    edgeKey('labrador', 'groenlandia'),
    edgeKey('groenlandia', 'islandia'),
    edgeKey('islandia', 'inglaterra'),
    edgeKey('islandia', 'suecia'),
    edgeKey('inglaterra', 'suecia'),
    edgeKey('inglaterra', 'franca'),
    edgeKey('inglaterra', 'alemanha'),
    edgeKey('brasil', 'argelia'),
    edgeKey('franca', 'argelia'),
    edgeKey('franca', 'egito'),
    edgeKey('polonia', 'egito'),
    edgeKey('sudao', 'madagascar'),
    edgeKey('africasul', 'madagascar'),
    edgeKey('india', 'sumatra'),
    edgeKey('vietna', 'borneu'),
    edgeKey('borneu', 'novaguine'),
    edgeKey('sumatra', 'australia'),
    edgeKey('borneu', 'australia'),
    edgeKey('novaguine', 'australia'),
    edgeKey('china', 'japao'),
    edgeKey('vladivostok', 'japao'),
  ]);

  // Keep TopoJSON land-pair count purely for build diagnostics.
  const adjIndices = neighbors(terrCollection.geometries);
  const landPairs = new Set<string>();
  for (let i = 0; i < terrCollection.geometries.length; i++) {
    const idA = terrCollection.geometries[i]
      ? getGeomProps(terrCollection.geometries[i] as { properties?: unknown })?.id
      : undefined;
    if (!idA) continue;
    for (const j of adjIndices[i] ?? []) {
      const idB = terrCollection.geometries[j]
        ? getGeomProps(terrCollection.geometries[j] as { properties?: unknown })?.id
        : undefined;
      if (idB && idA !== idB) {
        landPairs.add(edgeKey(idA, idB));
      }
    }
  }

  const seenEdges = new Set<string>();
  const seaRoutes: SeaRouteMeta[] = [];
  for (const territory of CLASSIC_BOARD.territories) {
    for (const neighbor of territory.neighbors) {
      const key = edgeKey(territory.id, neighbor);
      if (seenEdges.has(key) || !maritimeEdges.has(key)) continue;
      seenEdges.add(key);

      const isWrap =
        (territory.id === 'alasca' && neighbor === 'vladivostok') ||
        (territory.id === 'vladivostok' && neighbor === 'alasca');

      if (isWrap) {
        const alascaMeta = territoriesMeta.alasca;
        const vladMeta = territoriesMeta.vladivostok;
        seaRoutes.push({
          from: 'alasca',
          to: 'vladivostok',
          fromPoint: [alascaMeta.bbox.minX, alascaMeta.anchor[1]],
          toPoint: [vladMeta.bbox.maxX, vladMeta.anchor[1]],
          wrap: true,
        });
        continue;
      }

      const closest = closestCoastalPoints(territoriesOut[territory.id], territoriesOut[neighbor]);
      seaRoutes.push({
        from: territory.id,
        to: neighbor,
        fromPoint: closest.from,
        toPoint: closest.to,
        wrap: false,
      });
    }
  }

  const minX = round2(gMinX - centerX);
  const maxX = round2(gMaxX - centerX);
  const minZ = round2(gMinZ - centerZ);
  const maxZ = round2(gMaxZ - centerZ);

  const geoData: BoardGeoData = {
    version: 1,
    boardId: 'classic-42',
    projection: 'natural-earth-1',
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      width: round2(maxX - minX),
      height: round2(maxZ - minZ),
    },
    territories: territoriesOut,
    continentOutlines,
  };

  // Conservative triangle estimate for bevel-1 extruded polygons (~6 triangles per vertex including side walls).
  const estimatedTriangles = totalVertices * 8;
  const metaData: BoardMetaData = {
    version: 1,
    boardId: 'classic-42',
    territories: territoriesMeta,
    seaRoutes,
    stats: {
      territoryCount: CLASSIC_BOARD.territories.length,
      totalVertices,
      estimatedTriangles,
      seaRouteCount: seaRoutes.length,
      landNeighborPairCount: landPairs.size,
    },
  };

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'board.geo.json'), JSON.stringify(geoData));
  writeFileSync(path.join(OUT_DIR, 'board.meta.json'), JSON.stringify(metaData, null, 2));

  console.log('[geo:build] Concluído!');
  console.log(
    `[geo:build] ${metaData.stats.territoryCount} territórios | ${totalVertices} vértices | ~${estimatedTriangles} triângulos | ${seaRoutes.length} rotas marítimas | ${landPairs.size} pares terrestres`
  );
}

main();
