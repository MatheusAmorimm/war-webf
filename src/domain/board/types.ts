export type ContinentId = 'na' | 'sa' | 'eu' | 'af' | 'as' | 'oc';

export type TerritoryId =
  // América do Norte (9)
  | 'alasca'
  | 'mackenzie'
  | 'groenlandia'
  | 'vancouver'
  | 'ottawa'
  | 'labrador'
  | 'california'
  | 'novayork'
  | 'mexico'
  // América do Sul (4)
  | 'venezuela'
  | 'peru'
  | 'brasil'
  | 'argentina'
  // Europa (7)
  | 'islandia'
  | 'inglaterra'
  | 'suecia'
  | 'franca'
  | 'alemanha'
  | 'polonia'
  | 'moscou'
  // África (6)
  | 'argelia'
  | 'egito'
  | 'congo'
  | 'sudao'
  | 'africasul'
  | 'madagascar'
  // Ásia (12)
  | 'omsk'
  | 'dudinka'
  | 'siberia'
  | 'vladivostok'
  | 'aral'
  | 'mongolia'
  | 'tchita'
  | 'orientemedio'
  | 'india'
  | 'china'
  | 'japao'
  | 'vietna'
  // Oceania (4)
  | 'sumatra'
  | 'borneu'
  | 'novaguine'
  | 'australia';

export type CardShape = 'triangle' | 'square' | 'circle';

export interface ContinentDef {
  readonly id: ContinentId;
  readonly name: string;
  readonly bonus: number;
}

export interface TerritoryDef {
  readonly id: TerritoryId;
  readonly name: string;
  readonly continent: ContinentId;
  readonly neighbors: readonly TerritoryId[];
}

export interface BoardDef {
  readonly id: 'classic-42';
  readonly continents: readonly ContinentDef[];
  readonly territories: readonly TerritoryDef[];
}

export interface BoardIndex {
  readonly board: BoardDef;
  readonly continentsById: Readonly<Record<ContinentId, ContinentDef>>;
  readonly territoriesById: Readonly<Record<TerritoryId, TerritoryDef>>;
  readonly territoriesByContinent: Readonly<Record<ContinentId, readonly TerritoryId[]>>;
  readonly neighborsById: Readonly<Record<TerritoryId, ReadonlySet<TerritoryId>>>;
  isAdjacent(from: TerritoryId, to: TerritoryId): boolean;
}

