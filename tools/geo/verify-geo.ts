import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { BoardGeoData, BoardMetaData, MultiPolygon2D, Point2D, Ring2D } from '@/presentation/map/geo-types';

const MAX_GEO_GZIP_BYTES = 350 * 1024;
const MAX_ESTIMATED_TRIANGLES = 200_000;

function pointInRing(point: Point2D, ring: Ring2D): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Point2D;
    const [xj, yj] = ring[j] as Point2D;
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(point: Point2D, mp: MultiPolygon2D): boolean {
  for (const poly of mp) {
    const outer = poly[0];
    if (!outer || !pointInRing(point, outer)) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(point, poly[h] as Ring2D)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function main(): void {
  const geoPath = path.resolve(process.cwd(), 'public/geo/board.geo.json');
  const metaPath = path.resolve(process.cwd(), 'public/geo/board.meta.json');
  const geoRaw = readFileSync(geoPath);
  const geo = JSON.parse(geoRaw.toString('utf8')) as BoardGeoData;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as BoardMetaData;

  const expectedIds = new Set(CLASSIC_BOARD.territories.map((t) => t.id));
  const actualIds = new Set(Object.keys(geo.territories));

  if (actualIds.size !== 42 || expectedIds.size !== 42) {
    throw new Error(`Esperado 42 territórios, encontrado ${actualIds.size}.`);
  }
  for (const id of expectedIds) {
    if (!actualIds.has(id)) {
      throw new Error(`Território ausente em board.geo.json: ${id}`);
    }
    const mp = geo.territories[id];
    if (!mp || mp.length === 0) {
      throw new Error(`Polígono vazio: ${id}`);
    }
    const anchor = meta.territories[id].anchor;
    if (!Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) {
      throw new Error(`Âncora inválida: ${id}`);
    }
    if (!pointInMultiPolygon(anchor, mp)) {
      throw new Error(`Âncora fora do polígono: ${id} (${anchor[0]}, ${anchor[1]})`);
    }
  }

  for (const continent of CLASSIC_BOARD.continents) {
    const outline = geo.continentOutlines[continent.id];
    if (!outline || outline.length === 0) {
      throw new Error(`Contorno de continente ausente: ${continent.id}`);
    }
  }

  const gzipBytes = gzipSync(geoRaw).length;
  if (gzipBytes > MAX_GEO_GZIP_BYTES) {
    throw new Error(
      `board.geo.json gzip (${(gzipBytes / 1024).toFixed(1)} KB) excede orçamento de 350 KB.`
    );
  }
  if (meta.stats.estimatedTriangles > MAX_ESTIMATED_TRIANGLES) {
    throw new Error(
      `Triângulos estimados (${meta.stats.estimatedTriangles}) excede orçamento de ${MAX_ESTIMATED_TRIANGLES}.`
    );
  }

  const hasWrapRoute = meta.seaRoutes.some((r) => r.wrap && r.from === 'alasca' && r.to === 'vladivostok');
  if (!hasWrapRoute) {
    throw new Error('Rota marítima wrap alasca ↔ vladivostok não encontrada.');
  }

  console.log(
    `[geo:verify] OK — 42 territórios, 6 continentes, ${(gzipBytes / 1024).toFixed(1)} KB gzip, ${meta.stats.totalVertices} vértices, ~${meta.stats.estimatedTriangles} triângulos, ${meta.seaRoutes.length} rotas marítimas.`
  );
}

main();

