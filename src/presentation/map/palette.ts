import type { ContinentId } from '@/domain/board/types';
import type { ArmyColor } from '@/domain/model/rules';

// Mixed boardgame + military tactical palette for the 8 playable empires.
export interface ArmyPaletteEntry {
  readonly fill: string;
  readonly emblem: string;
  readonly text: string;
  readonly label: string;
  readonly emperor: string;
  readonly empire: string;
  readonly symbol: string;
}

export const ARMY_PALETTE: Readonly<Record<ArmyColor, ArmyPaletteEntry>> = Object.freeze({
  orange: {
    fill: '#c9621e',
    emblem: '#fb923c',
    text: '#fff7ed',
    label: 'Laranja',
    emperor: 'Alexandre',
    empire: 'Macedônia',
    symbol: '✦',
  },
  blue: {
    fill: '#2a5d9e',
    emblem: '#6fa8e8',
    text: '#f8fafc',
    label: 'Azul',
    emperor: 'Napoleão',
    empire: 'Francês',
    symbol: '◆',
  },
  brown: {
    fill: '#7a4c28',
    emblem: '#c99262',
    text: '#fef3c7',
    label: 'Marrom',
    emperor: 'Gengis Khan',
    empire: 'Mongol',
    symbol: '■',
  },
  purple: {
    fill: '#74369e',
    emblem: '#c084fc',
    text: '#faf5ff',
    label: 'Roxo',
    emperor: 'Julio Cesar',
    empire: 'Romano',
    symbol: '❖',
  },
  green: {
    fill: '#2f6e4b',
    emblem: '#6ec492',
    text: '#f8fafc',
    label: 'Verde',
    emperor: 'Solimão',
    empire: 'Otomano',
    symbol: '✚',
  },
  red: {
    fill: '#a63333',
    emblem: '#e57b7b',
    text: '#f8fafc',
    label: 'Vermelho',
    emperor: 'Qin ShiHuang',
    empire: 'Chinês',
    symbol: '▲',
  },
  white: {
    fill: '#cfd4d8',
    emblem: '#f8fafc',
    text: '#121820',
    label: 'Branco',
    emperor: 'Tokugawa Ieyasu',
    empire: 'Japonês',
    symbol: '○',
  },
  yellow: {
    fill: '#b89427',
    emblem: '#edd26f',
    text: '#161106',
    label: 'Amarelo',
    emperor: 'Catarina',
    empire: 'Russo',
    symbol: '★',
  },
});

export const CONTINENT_BORDER_COLORS: Readonly<Record<ContinentId, string>> = Object.freeze({
  na: '#ff8c38',
  sa: '#22e58b',
  eu: '#38bdf8',
  af: '#facc15',
  as: '#fb7185',
  oc: '#c084fc',
});

export const TABLE_THEME = Object.freeze({
  woodDark: '#1b130d',
  woodMid: '#2b1e14',
  brass: '#c4a259',
  brassDim: '#7f6939',
  oceanDeep: '#0a3658',
  oceanMid: '#125982',
  oceanShallow: '#2486ab',
  seaRoute: '#d7be82',
  attackHighlight: '#ef4444',
  fortifyHighlight: '#22d3ee',
  selectedHighlight: '#f8fafc',
});

