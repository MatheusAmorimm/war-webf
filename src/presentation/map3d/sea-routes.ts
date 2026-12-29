import * as THREE from 'three';
import type { BoardGeoData, BoardMetaData, SeaRouteMeta } from '@/presentation/map/geo-types';

export interface SeaRoutesLayer {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
}

function getRouteBowOffset(route: SeaRouteMeta): number {
  const pair = [route.from, route.to].sort().join('--');
  if (pair === 'egito--franca') return -1.8;
  if (pair === 'argelia--brasil') return -1.4;
  if (pair === 'egito--polonia') return 0.9;
  if (pair === 'argelia--franca') return -0.7;
  if (pair === 'australia--sumatra') return 0.85;
  if (pair === 'australia--novaguine') return -0.65;
  return 0.35;
}

// Crisp dashed nautical curves over water so players immediately see every long-distance attack route.
export function buildSeaRoutesLayer(
  meta: BoardMetaData,
  bounds: BoardGeoData['bounds']
): SeaRoutesLayer {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const lineMat = new THREE.LineDashedMaterial({
    color: new THREE.Color('#bae6fd'),
    dashSize: 0.65,
    gapSize: 0.45,
    transparent: true,
    opacity: 0.78,
  });
  const dotGeo = new THREE.CircleGeometry(0.18, 10);
  dotGeo.rotateX(-Math.PI / 2);
  const dotMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#e0f2fe'),
    transparent: true,
    opacity: 0.88,
  });
  disposables.push(lineMat, dotGeo, dotMat);

  for (const route of meta.seaRoutes) {
    if (route.wrap) {
      const [ax, az] = route.fromPoint;
      const [vx, vz] = route.toPoint;
      const westPts = [
        new THREE.Vector3(ax, 0.35, az),
        new THREE.Vector3(bounds.minX - 2.6, 0.35, az),
      ];
      const eastPts = [
        new THREE.Vector3(vx, 0.35, vz),
        new THREE.Vector3(bounds.maxX + 2.6, 0.35, vz),
      ];
      for (const pts of [westPts, eastPts]) {
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geo, lineMat);
        line.computeLineDistances();
        group.add(line);
        disposables.push(geo);
      }
      const d1 = new THREE.Mesh(dotGeo, dotMat);
      d1.position.set(ax, 0.32, az);
      const d2 = new THREE.Mesh(dotGeo, dotMat);
      d2.position.set(vx, 0.32, vz);
      group.add(d1, d2);
      continue;
    }

    const [fx, fz] = route.fromPoint;
    const [tx, tz] = route.toPoint;
    const dx = tx - fx;
    const dz = tz - fz;
    const dist = Math.hypot(dx, dz) || 1;
    const bow = getRouteBowOffset(route);
    const nx = (-dz / dist) * bow;
    const nz = (dx / dist) * bow;

    const start = new THREE.Vector3(fx, 0.24, fz);
    const end = new THREE.Vector3(tx, 0.24, tz);
    const mid = new THREE.Vector3(
      (fx + tx) / 2 + nx,
      Math.min(0.68, 0.34 + dist * 0.03),
      (fz + tz) / 2 + nz
    );

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const points = curve.getPoints(18);
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(geo, lineMat);
    line.computeLineDistances();
    group.add(line);
    disposables.push(geo);

    const d1 = new THREE.Mesh(dotGeo, dotMat);
    d1.position.set(fx, 0.22, fz);
    const d2 = new THREE.Mesh(dotGeo, dotMat);
    d2.position.set(tx, 0.22, tz);
    group.add(d1, d2);
  }

  return { group, disposables };
}

