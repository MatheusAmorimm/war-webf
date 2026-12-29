import type { BoardGeoData, BoardMetaData, LoadedBoardGeoAssets } from './geo-types';

let cachedAssetsPromise: Promise<LoadedBoardGeoAssets> | null = null;
let cachedGeo: BoardGeoData | null = null;

export function getCachedBoardGeo(): BoardGeoData | null {
  return cachedGeo;
}

export function loadBoardGeoAssets(baseUrl = '/geo'): Promise<LoadedBoardGeoAssets> {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = (async () => {
      const [geoRes, metaRes] = await Promise.all([
        fetch(`${baseUrl}/board.geo.json`),
        fetch(`${baseUrl}/board.meta.json`),
      ]);
      if (!geoRes.ok || !metaRes.ok) {
        throw new Error(
          `Falha ao carregar geodados do mapa (geo=${geoRes.status}, meta=${metaRes.status}).`
        );
      }
      const [geo, meta] = (await Promise.all([geoRes.json(), metaRes.json()])) as [
        BoardGeoData,
        BoardMetaData,
      ];
      cachedGeo = geo;
      return { geo, meta };
    })();
  }
  return cachedAssetsPromise;
}

export function clearBoardGeoCache(): void {
  cachedAssetsPromise = null;
  cachedGeo = null;
}

