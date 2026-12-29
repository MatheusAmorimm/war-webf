import type { ContinentId, TerritoryId } from '@/domain/board/types';

export type Point2D = readonly [number, number];
export type Ring2D = readonly Point2D[];
export type Polygon2D = readonly Ring2D[];
export type MultiPolygon2D = readonly Polygon2D[];

export interface BoardGeoData {
  readonly version: 1;
  readonly boardId: 'classic-42';
  readonly projection: 'natural-earth-1';
  readonly bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
    readonly width: number;
    readonly height: number;
  };
  readonly territories: Readonly<Record<TerritoryId, MultiPolygon2D>>;
  readonly continentOutlines: Readonly<Record<ContinentId, MultiPolygon2D>>;
}

export interface SeaRouteMeta {
  readonly from: TerritoryId;
  readonly to: TerritoryId;
  readonly fromPoint: Point2D;
  readonly toPoint: Point2D;
  readonly wrap: boolean;
}

export interface TerritoryMeta {
  readonly anchor: Point2D;
  readonly bbox: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
  readonly area: number;
}

export interface BoardMetaData {
  readonly version: 1;
  readonly boardId: 'classic-42';
  readonly territories: Readonly<Record<TerritoryId, TerritoryMeta>>;
  readonly seaRoutes: readonly SeaRouteMeta[];
  readonly stats: {
    readonly territoryCount: number;
    readonly totalVertices: number;
    readonly estimatedTriangles: number;
    readonly seaRouteCount: number;
    readonly landNeighborPairCount: number;
  };
}

export interface LoadedBoardGeoAssets {
  readonly geo: BoardGeoData;
  readonly meta: BoardMetaData;
}

