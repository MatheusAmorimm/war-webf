import type { BoardDef, BoardIndex, ContinentDef, ContinentId, TerritoryDef, TerritoryId } from './types';

function freezeTerritory(def: TerritoryDef): TerritoryDef {
  return Object.freeze({
    ...def,
    neighbors: Object.freeze([...def.neighbors]),
  });
}

const CONTINENTS: readonly ContinentDef[] = Object.freeze([
  Object.freeze({ id: 'na', name: 'América do Norte', bonus: 5 }),
  Object.freeze({ id: 'sa', name: 'América do Sul', bonus: 2 }),
  Object.freeze({ id: 'eu', name: 'Europa', bonus: 5 }),
  Object.freeze({ id: 'af', name: 'África', bonus: 3 }),
  Object.freeze({ id: 'as', name: 'Ásia', bonus: 7 }),
  Object.freeze({ id: 'oc', name: 'Oceania', bonus: 2 }),
]);

// Canonical adjacency graph from docs/02-mapa-e-territorios.md (42 territories, 84 symmetric edges).
const TERRITORIES: readonly TerritoryDef[] = Object.freeze([
  // América do Norte (9)
  freezeTerritory({
    id: 'alasca',
    name: 'Alasca',
    continent: 'na',
    neighbors: ['mackenzie', 'vancouver', 'vladivostok'],
  }),
  freezeTerritory({
    id: 'mackenzie',
    name: 'Mackenzie',
    continent: 'na',
    neighbors: ['alasca', 'vancouver', 'ottawa', 'groenlandia'],
  }),
  freezeTerritory({
    id: 'groenlandia',
    name: 'Groenlândia',
    continent: 'na',
    neighbors: ['mackenzie', 'ottawa', 'labrador', 'islandia'],
  }),
  freezeTerritory({
    id: 'vancouver',
    name: 'Vancouver',
    continent: 'na',
    neighbors: ['alasca', 'mackenzie', 'ottawa', 'california'],
  }),
  freezeTerritory({
    id: 'ottawa',
    name: 'Ottawa',
    continent: 'na',
    neighbors: ['mackenzie', 'groenlandia', 'vancouver', 'labrador', 'california', 'novayork'],
  }),
  freezeTerritory({
    id: 'labrador',
    name: 'Labrador',
    continent: 'na',
    neighbors: ['groenlandia', 'ottawa', 'novayork'],
  }),
  freezeTerritory({
    id: 'california',
    name: 'Califórnia',
    continent: 'na',
    neighbors: ['vancouver', 'ottawa', 'novayork', 'mexico'],
  }),
  freezeTerritory({
    id: 'novayork',
    name: 'Nova York',
    continent: 'na',
    neighbors: ['ottawa', 'labrador', 'california', 'mexico'],
  }),
  freezeTerritory({
    id: 'mexico',
    name: 'México',
    continent: 'na',
    neighbors: ['california', 'novayork', 'venezuela'],
  }),

  // América do Sul (4)
  freezeTerritory({
    id: 'venezuela',
    name: 'Venezuela',
    continent: 'sa',
    neighbors: ['mexico', 'peru', 'brasil'],
  }),
  freezeTerritory({
    id: 'peru',
    name: 'Peru',
    continent: 'sa',
    neighbors: ['venezuela', 'brasil', 'argentina'],
  }),
  freezeTerritory({
    id: 'brasil',
    name: 'Brasil',
    continent: 'sa',
    neighbors: ['venezuela', 'peru', 'argentina', 'argelia'],
  }),
  freezeTerritory({
    id: 'argentina',
    name: 'Argentina',
    continent: 'sa',
    neighbors: ['peru', 'brasil'],
  }),

  // Europa (7)
  freezeTerritory({
    id: 'islandia',
    name: 'Islândia',
    continent: 'eu',
    neighbors: ['groenlandia', 'inglaterra', 'suecia'],
  }),
  freezeTerritory({
    id: 'inglaterra',
    name: 'Inglaterra',
    continent: 'eu',
    neighbors: ['islandia', 'suecia', 'franca', 'alemanha'],
  }),
  freezeTerritory({
    id: 'suecia',
    name: 'Suécia',
    continent: 'eu',
    neighbors: ['islandia', 'inglaterra', 'alemanha', 'moscou'],
  }),
  freezeTerritory({
    id: 'franca',
    name: 'França',
    continent: 'eu',
    neighbors: ['inglaterra', 'alemanha', 'polonia', 'argelia', 'egito'],
  }),
  freezeTerritory({
    id: 'alemanha',
    name: 'Alemanha',
    continent: 'eu',
    neighbors: ['inglaterra', 'suecia', 'franca', 'polonia', 'moscou'],
  }),
  freezeTerritory({
    id: 'polonia',
    name: 'Polônia',
    continent: 'eu',
    neighbors: ['franca', 'alemanha', 'moscou', 'egito', 'orientemedio'],
  }),
  freezeTerritory({
    id: 'moscou',
    name: 'Moscou',
    continent: 'eu',
    neighbors: ['suecia', 'alemanha', 'polonia', 'omsk', 'aral', 'orientemedio'],
  }),

  // África (6)
  freezeTerritory({
    id: 'argelia',
    name: 'Argélia',
    continent: 'af',
    neighbors: ['brasil', 'franca', 'egito', 'congo', 'sudao'],
  }),
  freezeTerritory({
    id: 'egito',
    name: 'Egito',
    continent: 'af',
    neighbors: ['polonia', 'franca', 'argelia', 'congo', 'sudao', 'orientemedio'],
  }),
  freezeTerritory({
    id: 'congo',
    name: 'Congo',
    continent: 'af',
    neighbors: ['argelia', 'egito', 'sudao', 'africasul'],
  }),
  freezeTerritory({
    id: 'sudao',
    name: 'Sudão',
    continent: 'af',
    neighbors: ['argelia', 'egito', 'congo', 'africasul', 'madagascar'],
  }),
  freezeTerritory({
    id: 'africasul',
    name: 'África do Sul',
    continent: 'af',
    neighbors: ['congo', 'sudao', 'madagascar'],
  }),
  freezeTerritory({
    id: 'madagascar',
    name: 'Madagascar',
    continent: 'af',
    neighbors: ['sudao', 'africasul'],
  }),

  // Ásia (12)
  freezeTerritory({
    id: 'omsk',
    name: 'Omsk',
    continent: 'as',
    neighbors: ['moscou', 'dudinka', 'mongolia', 'aral', 'china'],
  }),
  freezeTerritory({
    id: 'dudinka',
    name: 'Dudinka',
    continent: 'as',
    neighbors: ['omsk', 'siberia', 'tchita', 'mongolia'],
  }),
  freezeTerritory({
    id: 'siberia',
    name: 'Sibéria',
    continent: 'as',
    neighbors: ['dudinka', 'vladivostok', 'tchita'],
  }),
  freezeTerritory({
    id: 'vladivostok',
    name: 'Vladivostok',
    continent: 'as',
    neighbors: ['siberia', 'tchita', 'china', 'japao', 'alasca'],
  }),
  freezeTerritory({
    id: 'aral',
    name: 'Aral',
    continent: 'as',
    neighbors: ['moscou', 'omsk', 'china', 'india', 'orientemedio'],
  }),
  freezeTerritory({
    id: 'mongolia',
    name: 'Mongólia',
    continent: 'as',
    neighbors: ['omsk', 'dudinka', 'tchita', 'china'],
  }),
  freezeTerritory({
    id: 'tchita',
    name: 'Tchita',
    continent: 'as',
    neighbors: ['dudinka', 'siberia', 'vladivostok', 'mongolia', 'china'],
  }),
  freezeTerritory({
    id: 'orientemedio',
    name: 'Oriente Médio',
    continent: 'as',
    neighbors: ['polonia', 'moscou', 'egito', 'aral', 'india'],
  }),
  freezeTerritory({
    id: 'india',
    name: 'Índia',
    continent: 'as',
    neighbors: ['orientemedio', 'aral', 'china', 'vietna', 'sumatra'],
  }),
  freezeTerritory({
    id: 'china',
    name: 'China',
    continent: 'as',
    neighbors: ['omsk', 'aral', 'mongolia', 'tchita', 'vladivostok', 'india', 'vietna', 'japao'],
  }),
  freezeTerritory({
    id: 'japao',
    name: 'Japão',
    continent: 'as',
    neighbors: ['vladivostok', 'china'],
  }),
  freezeTerritory({
    id: 'vietna',
    name: 'Vietnã',
    continent: 'as',
    neighbors: ['india', 'china', 'borneu'],
  }),

  // Oceania (4)
  freezeTerritory({
    id: 'sumatra',
    name: 'Sumatra',
    continent: 'oc',
    neighbors: ['india', 'australia'],
  }),
  freezeTerritory({
    id: 'borneu',
    name: 'Bornéu',
    continent: 'oc',
    neighbors: ['vietna', 'novaguine', 'australia'],
  }),
  freezeTerritory({
    id: 'novaguine',
    name: 'Nova Guiné',
    continent: 'oc',
    neighbors: ['borneu', 'australia'],
  }),
  freezeTerritory({
    id: 'australia',
    name: 'Austrália',
    continent: 'oc',
    neighbors: ['sumatra', 'borneu', 'novaguine'],
  }),
]);

export const CLASSIC_BOARD: BoardDef = Object.freeze({
  id: 'classic-42',
  continents: CONTINENTS,
  territories: TERRITORIES,
});

export function createBoardIndex(board: BoardDef): BoardIndex {
  const continentsById = {} as Record<ContinentId, ContinentDef>;
  const territoriesByContinent = {} as Record<ContinentId, TerritoryId[]>;
  for (const continent of board.continents) {
    continentsById[continent.id] = continent;
    territoriesByContinent[continent.id] = [];
  }

  const territoriesById = {} as Record<TerritoryId, TerritoryDef>;
  const neighborsById = {} as Record<TerritoryId, ReadonlySet<TerritoryId>>;
  for (const territory of board.territories) {
    territoriesById[territory.id] = territory;
    territoriesByContinent[territory.continent].push(territory.id);
    neighborsById[territory.id] = new Set(territory.neighbors);
  }

  return {
    board,
    continentsById,
    territoriesById,
    territoriesByContinent,
    neighborsById,
    isAdjacent(from: TerritoryId, to: TerritoryId): boolean {
      return neighborsById[from].has(to);
    },
  };
}

export const CLASSIC_BOARD_INDEX: BoardIndex = createBoardIndex(CLASSIC_BOARD);

