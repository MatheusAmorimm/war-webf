import type { TerritoryId } from '@/domain/board/types';

export type BBox = readonly [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]

export interface CountrySliceRule {
  readonly territoryId: TerritoryId;
  readonly countries: readonly string[]; // ADM0_A3 / ISO_A3_EH codes
  readonly clipBBox?: BBox;
}

export interface Admin1Rule {
  readonly territoryId: TerritoryId;
  readonly countryCode: string; // e.g. 'USA', 'CAN'
  readonly postalCodes?: readonly string[];
  readonly names?: readonly string[];
  readonly clipBBox?: BBox;
}

// Explicit mapping matching docs/09-mapa-3d.md §3 for all 42 canonical territories.
export const EUROPE_CLIP_BBOX: BBox = [-25, 34, 65, 75];

export const ADMIN1_RULES: readonly Admin1Rule[] = [
  // USA
  {
    territoryId: 'alasca',
    countryCode: 'USA',
    postalCodes: ['AK'],
    names: ['Alaska'],
    clipBBox: [-179.5, 50, -129, 72],
  },
  {
    territoryId: 'california',
    countryCode: 'USA',
    postalCodes: ['WA', 'OR', 'CA', 'NV', 'ID', 'MT', 'WY', 'UT', 'AZ', 'CO', 'NM'],
  },
  {
    territoryId: 'novayork',
    countryCode: 'USA',
    postalCodes: [
      'ND',
      'SD',
      'NE',
      'KS',
      'OK',
      'TX',
      'MN',
      'IA',
      'MO',
      'AR',
      'LA',
      'WI',
      'IL',
      'MI',
      'IN',
      'OH',
      'KY',
      'TN',
      'MS',
      'AL',
      'GA',
      'FL',
      'SC',
      'NC',
      'VA',
      'WV',
      'MD',
      'DE',
      'PA',
      'NJ',
      'NY',
      'CT',
      'RI',
      'MA',
      'VT',
      'NH',
      'ME',
      'DC',
    ],
  },
  // Canada
  {
    territoryId: 'mackenzie',
    countryCode: 'CAN',
    postalCodes: ['YT', 'NT', 'NU'],
    names: ['Yukon', 'Northwest Territories', 'Nunavut'],
    clipBBox: [-142, 59, -60, 84],
  },
  {
    territoryId: 'vancouver',
    countryCode: 'CAN',
    postalCodes: ['BC', 'AB', 'SK'],
    names: ['British Columbia', 'Alberta', 'Saskatchewan'],
  },
  {
    territoryId: 'ottawa',
    countryCode: 'CAN',
    postalCodes: ['MB', 'ON'],
    names: ['Manitoba', 'Ontario'],
  },
  {
    territoryId: 'labrador',
    countryCode: 'CAN',
    postalCodes: ['QC', 'NL', 'NB', 'NS', 'PE'],
    names: ['Quebec', 'Newfoundland and Labrador', 'New Brunswick', 'Nova Scotia', 'Prince Edward Island'],
  },
  // Russia (real Natural Earth admin_1 federal subjects — Crimea/Sevastopol stay in polonia via UKR)
  {
    territoryId: 'moscou',
    countryCode: 'RUS',
    names: [
      'Kaliningrad',
      'Pskov',
      'City of St. Petersburg',
      'Leningrad',
      'Novgorod',
      'Smolensk',
      'Karelia',
      'Bryansk',
      'Murmansk',
      "Tver'",
      'Kaluga',
      'Kursk',
      'Orel',
      'Belgorod',
      'Tula',
      'Moskva',
      'Moskovskaya',
      'Lipetsk',
      "Yaroslavl'",
      'Krasnodar',
      'Adygey',
      'Voronezh',
      "Ryazan'",
      'Vladimir',
      'Vologda',
      'Rostov',
      'Ivanovo',
      'Tambov',
      'Karachay-Cherkess',
      "Arkhangel'sk",
      "Stavropol'",
      'Kabardin-Balkar',
      'Kostroma',
      'North Ossetia',
      'Volgograd',
      'Mordovia',
      'Ingush',
      'Nizhegorod',
      'Penza',
      'Kalmyk',
      'Chechnya',
      'Saratov',
      'Dagestan',
      'Chuvash',
      "Ul'yanovsk",
      "Astrakhan'",
      'Mariy-El',
      'Kirov',
      'Samara',
      'Tatarstan',
      'Udmurt',
      'Komi',
      'Orenburg',
      'Nenets',
      'Bashkortostan',
      "Perm'",
    ],
  },
  {
    territoryId: 'omsk',
    countryCode: 'RUS',
    names: [
      'Chelyabinsk',
      'Sverdlovsk',
      'Kurgan',
      "Tyumen'",
      'Khanty-Mansiy',
      'Yamal-Nenets',
      'Omsk',
      'Novosibirsk',
      'Tomsk',
      'Altay',
      'Gorno-Altay',
      'Kemerovo',
    ],
  },
  {
    territoryId: 'dudinka',
    countryCode: 'RUS',
    names: ['Krasnoyarsk', 'Khakass', 'Tuva', 'Irkutsk'],
  },
  {
    territoryId: 'siberia',
    countryCode: 'RUS',
    names: ['Sakha (Yakutia)'],
  },
  {
    territoryId: 'tchita',
    countryCode: 'RUS',
    names: ['Buryat', 'Chita', 'Amur', 'Yevrey'],
  },
  {
    territoryId: 'vladivostok',
    countryCode: 'RUS',
    names: ["Primor'ye", 'Khabarovsk', 'Sakhalin', 'Maga Buryatdan', 'Kamchatka', 'Chukchi Autonomous Okrug'],
    clipBBox: [130, 40, 179.5, 78],
  },
];

export const COUNTRY_RULES: readonly CountrySliceRule[] = [
  // América do Norte (remaining admin_0)
  { territoryId: 'groenlandia', countries: ['GRL'], clipBBox: [-75, 58, -10, 84] },
  {
    territoryId: 'mexico',
    countries: ['MEX', 'BLZ', 'GTM', 'HND', 'SLV', 'NIC', 'CRI', 'PAN'],
  },

  // América do Sul
  { territoryId: 'venezuela', countries: ['VEN', 'COL', 'GUY', 'SUR'] },
  { territoryId: 'venezuela', countries: ['FRA'], clipBBox: [-55, 1, -50, 7] }, // Guiana Francesa
  { territoryId: 'peru', countries: ['ECU', 'PER', 'BOL'] },
  { territoryId: 'brasil', countries: ['BRA'] },
  { territoryId: 'argentina', countries: ['ARG', 'URY', 'PRY', 'CHL'] },

  // Europa
  { territoryId: 'islandia', countries: ['ISL'] },
  { territoryId: 'inglaterra', countries: ['GBR', 'IRL'], clipBBox: [-12, 49, 3, 62] },
  { territoryId: 'suecia', countries: ['NOR', 'SWE', 'FIN'], clipBBox: [3, 54, 33, 72] },
  {
    territoryId: 'franca',
    countries: ['FRA', 'ESP', 'PRT', 'ITA', 'CHE'],
    clipBBox: [-11, 35, 20, 52],
  },
  {
    territoryId: 'alemanha',
    countries: ['DEU', 'DNK', 'NLD', 'BEL', 'LUX', 'AUT', 'CZE'],
    clipBBox: [2, 45, 20, 58],
  },
  {
    territoryId: 'polonia',
    countries: [
      'POL',
      'SVK',
      'HUN',
      'ROU',
      'BGR',
      'GRC',
      'HRV',
      'BIH',
      'SRB',
      'MNE',
      'MKD',
      'ALB',
      'SVN',
      'MDA',
      'UKR',
      'BLR',
      'EST',
      'LVA',
      'LTU',
      'KOS',
      'XKX',
    ],
    clipBBox: EUROPE_CLIP_BBOX,
  },

  // Coreia do Norte e do Sul somadas ao Extremo Oriente Russo (admin_1 acima)
  { territoryId: 'vladivostok', countries: ['PRK', 'KOR'] },

  // África
  {
    territoryId: 'argelia',
    countries: [
      'MAR',
      'ESH',
      'SAH',
      'DZA',
      'TUN',
      'MRT',
      'MLI',
      'NER',
      'SEN',
      'GMB',
      'GNB',
      'GIN',
      'SLE',
      'LBR',
      'CIV',
      'GHA',
      'TGO',
      'BEN',
      'BFA',
      'NGA',
    ],
  },
  { territoryId: 'egito', countries: ['LBY', 'EGY'] },
  {
    territoryId: 'congo',
    countries: ['CMR', 'GNQ', 'GAB', 'COG', 'COD', 'CAF', 'TCD', 'AGO'],
  },
  {
    territoryId: 'sudao',
    countries: ['SDN', 'SSD', 'SDS', 'ERI', 'DJI', 'ETH', 'SOM', 'SOL', 'KEN', 'UGA', 'TZA', 'RWA', 'BDI'],
  },
  {
    territoryId: 'africasul',
    countries: ['ZAF', 'NAM', 'BWA', 'ZWE', 'ZMB', 'MWI', 'MOZ', 'LSO', 'SWZ'],
  },
  { territoryId: 'madagascar', countries: ['MDG'] },

  // Ásia
  { territoryId: 'aral', countries: ['KAZ', 'UZB', 'TKM', 'KGZ', 'TJK', 'AFG'] },
  { territoryId: 'mongolia', countries: ['MNG'] },
  {
    territoryId: 'orientemedio',
    countries: [
      'TUR',
      'CYP',
      'CYN',
      'SYR',
      'LBN',
      'ISR',
      'PSX',
      'PSE',
      'JOR',
      'IRQ',
      'IRN',
      'SAU',
      'YEM',
      'OMN',
      'ARE',
      'QAT',
      'BHR',
      'KWT',
      'GEO',
      'ARM',
      'AZE',
    ],
  },
  { territoryId: 'india', countries: ['PAK', 'IND', 'LKA', 'NPL', 'BTN', 'BGD'] },
  { territoryId: 'china', countries: ['CHN', 'TWN'] },
  { territoryId: 'japao', countries: ['JPN'] },
  { territoryId: 'vietna', countries: ['MMR', 'THA', 'LAO', 'KHM', 'VNM'] },
  { territoryId: 'vietna', countries: ['MYS'], clipBBox: [98, 0, 106, 8] }, // Malásia peninsular

  // Oceania (recortes limpos de Indonésia e Malásia)
  { territoryId: 'sumatra', countries: ['IDN'], clipBBox: [94, -11, 108.5, 6] },
  { territoryId: 'sumatra', countries: ['IDN'], clipBBox: [108.5, -11, 119, -5.2] }, // Java/Bali
  { territoryId: 'borneu', countries: ['BRN', 'PHL'] },
  { territoryId: 'borneu', countries: ['MYS'], clipBBox: [108.5, 0, 120, 8] }, // Bornéu malásio
  { territoryId: 'borneu', countries: ['IDN'], clipBBox: [108.5, -5.2, 126.5, 6] }, // Kalimantan + Sulawesi
  { territoryId: 'novaguine', countries: ['PNG'] },
  { territoryId: 'novaguine', countries: ['IDN'], clipBBox: [126.5, -10, 141.5, 3] }, // Papua + Molucas
  { territoryId: 'australia', countries: ['AUS', 'NZL'], clipBBox: [110, -48, 179.5, -9] },
];

