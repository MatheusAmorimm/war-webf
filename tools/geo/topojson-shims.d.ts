declare module 'topojson-server' {
  import type { FeatureCollection } from 'geojson';
  import type { Objects, Topology } from 'topojson-specification';

  export function topology<T extends Record<string, FeatureCollection>>(
    objects: T,
    quantization?: number
  ): Topology<Objects>;
}

declare module 'topojson-client' {
  import type { MultiPolygon } from 'geojson';
  import type { GeometryObject, Objects, Topology } from 'topojson-specification';

  export function merge<P = Record<string, unknown>>(
    topology: Topology<Objects>,
    objects: ReadonlyArray<GeometryObject<P>>
  ): MultiPolygon;

  export function neighbors(objects: ReadonlyArray<GeometryObject>): number[][];
}

declare module 'topojson-simplify' {
  import type { Objects, Topology } from 'topojson-specification';

  export function planarTriangleArea(points: [number[], number[], number[]]): number;
  export function presimplify(
    topology: Topology<Objects>,
    weight?: (points: [number[], number[], number[]]) => number
  ): Topology<Objects>;
  export function simplify(topology: Topology<Objects>, minWeight?: number): Topology<Objects>;
}

