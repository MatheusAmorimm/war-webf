import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { BoardGeoData, BoardMetaData } from '@/presentation/map/geo-types';

describe('Generated Natural Earth 50m geo assets (docs/09-mapa-3d.md)', () => {
  const geoRaw = readFileSync(path.resolve(process.cwd(), 'public/geo/board.geo.json'));
  const geo = JSON.parse(geoRaw.toString('utf8')) as BoardGeoData;
  const meta = JSON.parse(
    readFileSync(path.resolve(process.cwd(), 'public/geo/board.meta.json'), 'utf8')
  ) as BoardMetaData;

  it('contains all 42 canonical territory polygons and 6 continent outlines', () => {
    expect(Object.keys(geo.territories)).toHaveLength(42);
    expect(Object.keys(geo.continentOutlines)).toHaveLength(6);

    for (const territory of CLASSIC_BOARD.territories) {
      expect(geo.territories[territory.id].length).toBeGreaterThan(0);
      expect(meta.territories[territory.id].area).toBeGreaterThan(0);
    }
  });

  it('includes derived sea routes with wrap route for alasca <-> vladivostok', () => {
    expect(meta.seaRoutes.length).toBeGreaterThan(5);
    expect(
      meta.seaRoutes.some((r) => r.wrap && r.from === 'alasca' && r.to === 'vladivostok')
    ).toBe(true);
  });

  it('stays within gzip size and triangle budgets (docs/04-padroes-de-codigo.md)', () => {
    const gzipKb = gzipSync(geoRaw).length / 1024;
    expect(gzipKb).toBeLessThanOrEqual(350);
    expect(meta.stats.estimatedTriangles).toBeLessThanOrEqual(200_000);
  });
});

