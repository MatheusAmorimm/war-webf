import * as THREE from 'three';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { TerritoryId } from '@/domain/board/types';
import type { BoardGeoData, MultiPolygon2D, Point2D, Ring2D } from '@/presentation/map/geo-types';
import { createTerritoryLinenTextures } from './procedural-textures';

export const TERRITORY_EXTRUDE_DEPTH = 0.95;
export const TERRITORY_BEVEL_THICKNESS = 0.14;
export const TERRITORY_TOP_Y = TERRITORY_EXTRUDE_DEPTH + TERRITORY_BEVEL_THICKNESS;

export interface TerritoryMeshEntry {
  readonly id: TerritoryId;
  readonly group: THREE.Group;
  readonly meshes: readonly THREE.Mesh[];
  readonly material: THREE.MeshStandardMaterial;
  readonly borderMaterial: THREE.MeshBasicMaterial;
  currentLift: number;
  targetLift: number;
}

export interface TerritoryLayer {
  readonly group: THREE.Group;
  readonly pickMeshes: THREE.Mesh[];
  readonly entries: Readonly<Record<TerritoryId, TerritoryMeshEntry>>;
  readonly disposables: Array<{ dispose(): void }>;
}

function isPointInRing(pt: Point2D, ring: Ring2D): boolean {
  const [px, pz] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Point2D;
    const b = ring[j] as Point2D;
    const hit =
      a[1] > pz !== b[1] > pz && px < ((b[0] - a[0]) * (pz - a[1])) / (b[1] - a[1] + 1e-12) + a[0];
    if (hit) inside = !inside;
  }
  return inside;
}

function toShapePoints(ring: Ring2D, wantClockwise: boolean): THREE.Vector2[] {
  // RotateX(-PI/2) maps shape (x, y) to world (x, -y), so pass -z as shape y.
  const pts = ring.map(([x, z]) => new THREE.Vector2(x, -z));
  const isCW = THREE.ShapeUtils.isClockWise(pts);
  if (isCW !== wantClockwise) {
    pts.reverse();
  }
  return pts;
}

function makeOuterShape(ring: Ring2D): THREE.Shape {
  // Outer contours MUST be strictly CCW so top cap normals point +Y (up) after rotateX(-PI/2).
  const pts = toShapePoints(ring, false);
  const shape = new THREE.Shape();
  pts.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, p.y);
    else shape.lineTo(p.x, p.y);
  });
  shape.closePath();
  return shape;
}

function createShapesFromMultiPolygon(mp: MultiPolygon2D): THREE.Shape[] {
  const shapes: THREE.Shape[] = [];
  for (const poly of mp) {
    const outer = poly[0];
    if (!outer || outer.length < 4) continue;
    const shape = makeOuterShape(outer);

    for (let h = 1; h < poly.length; h++) {
      const holeRing = poly[h];
      if (!holeRing || holeRing.length < 4) continue;

      let insideCount = 0;
      const step = Math.max(1, Math.floor(holeRing.length / 8));
      for (let i = 0; i < holeRing.length - 1; i += step) {
        if (isPointInRing(holeRing[i] as Point2D, outer)) insideCount++;
      }

      if (insideCount >= 2) {
        // Genuine interior hole MUST be CW.
        const holePts = toShapePoints(holeRing, true);
        const hole = new THREE.Path();
        holePts.forEach((p, idx) => {
          if (idx === 0) hole.moveTo(p.x, p.y);
          else hole.lineTo(p.x, p.y);
        });
        hole.closePath();
        shape.holes.push(hole);
      } else {
        // Disjoint ring: extrude as its own independent CCW territory shape.
        shapes.push(makeOuterShape(holeRing));
      }
    }
    shapes.push(shape);
  }
  return shapes;
}

// Builds thick flat 3D ribbon quads so territory borders stay clearly visible on Windows WebGL (where LineWidth is locked to 1px).
function buildRibbonBorderGeometry(
  mp: MultiPolygon2D,
  y: number,
  halfWidth: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        if (!a || !b) continue;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 1e-4) continue;
        const nx = (-dz / len) * halfWidth;
        const nz = (dx / len) * halfWidth;

        const ax1 = a[0] + nx;
        const az1 = a[1] + nz;
        const ax2 = a[0] - nx;
        const az2 = a[1] - nz;
        const bx1 = b[0] + nx;
        const bz1 = b[1] + nz;
        const bx2 = b[0] - nx;
        const bz2 = b[1] - nz;

        positions.push(
          ax1, y, az1,
          ax2, y, az2,
          bx1, y, bz1,
          bx1, y, bz1,
          ax2, y, az2,
          bx2, y, bz2
        );
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

export function buildTerritoryLayer(
  geo: BoardGeoData,
  onTextureLoaded?: () => void
): TerritoryLayer {
  const group = new THREE.Group();
  const pickMeshes: THREE.Mesh[] = [];
  const entries = {} as Record<TerritoryId, TerritoryMeshEntry>;
  const disposables: Array<{ dispose(): void }> = [];
  const linen = createTerritoryLinenTextures();
  disposables.push(linen.map, linen.bumpMap);

  const materialsToUpgrade: THREE.MeshStandardMaterial[] = [];
  let layerDisposed = false;
  let loadedTerrainMap: THREE.Texture | null = null;
  let loadedTerrainBump: THREE.Texture | null = null;
  disposables.push({
    dispose: () => {
      layerDisposed = true;
      loadedTerrainMap?.dispose();
      loadedTerrainBump?.dispose();
      loadedTerrainMap = null;
      loadedTerrainBump = null;
    },
  });

  if (typeof Image !== 'undefined') {
    const loader = new THREE.TextureLoader();
    loader.load(
      '/images/continent-terrain.jpg',
      (tex) => {
        if (layerDisposed) {
          tex.dispose();
          return;
        }
        tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.wrapT = THREE.MirroredRepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 8;
        tex.repeat.set(0.055, 0.055);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;

        const bump = tex.clone();
        bump.colorSpace = THREE.NoColorSpace;
        bump.needsUpdate = true;

        loadedTerrainMap = tex;
        loadedTerrainBump = bump;

        for (const mat of materialsToUpgrade) {
          mat.map = tex;
          mat.bumpMap = bump;
          mat.bumpScale = 0.28;
          mat.needsUpdate = true;
        }
        onTextureLoaded?.();
      },
      undefined,
      () => {
        // Keep procedural linen texture if terrain image cannot be fetched.
      }
    );
  }

  for (const territory of CLASSIC_BOARD.territories) {
    const mp = geo.territories[territory.id];
    const shapes = createShapesFromMultiPolygon(mp);
    const terrGroup = new THREE.Group();
    terrGroup.userData['territoryId'] = territory.id;

    // Satin military-tactical boardgame piece material with shared linen texture.
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4a5568'),
      map: linen.map,
      bumpMap: linen.bumpMap,
      bumpScale: 0.085,
      roughness: 0.62,
      metalness: 0.12,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });
    materialsToUpgrade.push(material);
    // Crisp, clean black borders on every territory (never visually cluttered).
    const borderMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#0b0f14'),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    disposables.push(material, borderMaterial);

    const meshes: THREE.Mesh[] = [];
    for (const shape of shapes) {
      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: TERRITORY_EXTRUDE_DEPTH,
        bevelEnabled: true,
        bevelThickness: TERRITORY_BEVEL_THICKNESS,
        bevelSize: 0.08,
        bevelSegments: 1,
        curveSegments: 1,
      });
      extrudeGeo.rotateX(-Math.PI / 2);
      extrudeGeo.computeVertexNormals();

      const mesh = new THREE.Mesh(extrudeGeo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData['territoryId'] = territory.id;
      terrGroup.add(mesh);
      meshes.push(mesh);
      pickMeshes.push(mesh);
      disposables.push(extrudeGeo);
    }

    const ribbonGeo = buildRibbonBorderGeometry(mp, TERRITORY_TOP_Y + 0.032, 0.045);
    const ribbonMesh = new THREE.Mesh(ribbonGeo, borderMaterial);
    terrGroup.add(ribbonMesh);
    disposables.push(ribbonGeo);

    group.add(terrGroup);
    entries[territory.id] = {
      id: territory.id,
      group: terrGroup,
      meshes,
      material,
      borderMaterial,
      currentLift: 0,
      targetLift: 0,
    };
  }

  return { group, pickMeshes, entries, disposables };
}
