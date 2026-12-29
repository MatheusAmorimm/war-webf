import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PLANE_ROUTES, SHIP_ROUTES } from '@/presentation/map/ambient-routes';
import type { BoardGeoData, MultiPolygon2D } from '@/presentation/map/geo-types';

function loadBoardGeo(): BoardGeoData {
  const geoPath = path.resolve(process.cwd(), 'public/geo/board.geo.json');
  return JSON.parse(fs.readFileSync(geoPath, 'utf-8')) as BoardGeoData;
}

function pointInRing(px: number, pz: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    const xi = a[0];
    const zi = a[1];
    const xj = b[0];
    const zj = b[1];
    const intersects = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(px: number, pz: number, mp: MultiPolygon2D): boolean {
  for (const poly of mp) {
    const outer = poly[0];
    if (!outer || !pointInRing(px, pz, outer)) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      const hole = poly[h];
      if (hole && pointInRing(px, pz, hole)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

describe('Ambient decorative routes (ships & airplanes)', () => {
  it('keeps every sampled point along every ship route strictly over open water inside table bounds', () => {
    const geo = loadBoardGeo();
    const minX = geo.bounds.minX - 6.5;
    const maxX = geo.bounds.maxX + 6.5;
    const minZ = geo.bounds.minZ - 5.5;
    const maxZ = geo.bounds.maxZ + 5.5;
    const territoryEntries = Object.entries(geo.territories);

    expect(SHIP_ROUTES.length).toBeGreaterThanOrEqual(4);

    for (const route of SHIP_ROUTES) {
      expect(route.durationSec).toBeGreaterThan(0);
      expect(route.scale).toBeGreaterThan(0);
      const curve = new THREE.CatmullRomCurve3(
        route.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        true,
        'catmullrom',
        0.5
      );
      const samples = 80;
      for (let i = 0; i < samples; i++) {
        const pt = curve.getPointAt(i / samples);
        expect(pt.x, `${route.id}[${i}] x=${pt.x}`).toBeGreaterThanOrEqual(minX);
        expect(pt.x, `${route.id}[${i}] x=${pt.x}`).toBeLessThanOrEqual(maxX);
        expect(pt.z, `${route.id}[${i}] z=${pt.z}`).toBeGreaterThanOrEqual(minZ);
        expect(pt.z, `${route.id}[${i}] z=${pt.z}`).toBeLessThanOrEqual(maxZ);

        for (const [tid, mp] of territoryEntries) {
          expect(
            pointInMultiPolygon(pt.x, pt.z, mp),
            `ship route "${route.id}" sample ${i} (${pt.x.toFixed(2)}, ${pt.z.toFixed(2)}) overlaps territory "${tid}"`
          ).toBe(false);
        }
      }
    }
  });

  it('keeps every airplane route within table bounds and safely above territory elevation', () => {
    const geo = loadBoardGeo();
    const minX = geo.bounds.minX - 6.5;
    const maxX = geo.bounds.maxX + 6.5;
    const minZ = geo.bounds.minZ - 5.5;
    const maxZ = geo.bounds.maxZ + 5.5;

    expect(PLANE_ROUTES.length).toBeGreaterThanOrEqual(4);

    for (const route of PLANE_ROUTES) {
      expect(route.altitude).toBeGreaterThan(3);
      expect(route.durationSec).toBeGreaterThan(0);
      expect(route.scale).toBeGreaterThan(0);
      const curve = new THREE.CatmullRomCurve3(
        route.points.map(([x, z]) => new THREE.Vector3(x, route.altitude, z)),
        true,
        'catmullrom',
        0.5
      );
      for (let i = 0; i < 60; i++) {
        const pt = curve.getPointAt(i / 60);
        expect(pt.x, `${route.id}[${i}] x=${pt.x}`).toBeGreaterThanOrEqual(minX);
        expect(pt.x, `${route.id}[${i}] x=${pt.x}`).toBeLessThanOrEqual(maxX);
        expect(pt.z, `${route.id}[${i}] z=${pt.z}`).toBeGreaterThanOrEqual(minZ);
        expect(pt.z, `${route.id}[${i}] z=${pt.z}`).toBeLessThanOrEqual(maxZ);
      }
    }
  });
});
