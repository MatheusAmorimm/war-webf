import type { AchievementId } from '@/application/account/achievements';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { ArmyColor } from '@/domain/model/rules';
import { getLocale } from './locale';

export function getBrandName(): string {
  return getLocale() === 'en-US' ? 'Global Frontier' : 'Fronteira Global';
}

export function getBrandUpper(): string {
  return getLocale() === 'en-US' ? 'GLOBAL FRONTIER' : 'FRONTEIRA GLOBAL';
}

export function getBrandMonogram(): string {
  return getLocale() === 'en-US' ? 'GF' : 'FG';
}

export function getLanguageButtonLabel(): string {
  return getLocale() === 'en-US' ? '🇺🇸 EN' : '🇧🇷 PT';
}

export function tr(pt: string, en: string): string {
  return getLocale() === 'en-US' ? en : pt;
}

const EN_CONTINENTS: Readonly<Record<ContinentId, string>> = Object.freeze({
  sa: 'South America',
  na: 'North America',
  eu: 'Europe',
  af: 'Africa',
  as: 'Asia',
  oc: 'Oceania',
});

export function getLocalizedContinentName(id: ContinentId, fallbackPt: string): string {
  return getLocale() === 'en-US' ? EN_CONTINENTS[id] ?? fallbackPt : fallbackPt;
}

const EN_TERRITORIES: Readonly<Partial<Record<TerritoryId, string>>> = Object.freeze({
  brasil: 'Brazil',
  argentina: 'Argentina',
  peru: 'Peru',
  venezuela: 'Venezuela',
  mexico: 'Mexico',
  california: 'California',
  novayork: 'New York',
  labrador: 'Labrador',
  ottawa: 'Ottawa',
  vancouver: 'Vancouver',
  mackenzie: 'Mackenzie',
  alasca: 'Alaska',
  groenlandia: 'Greenland',
  islandia: 'Iceland',
  inglaterra: 'England',
  suecia: 'Sweden',
  alemanha: 'Germany',
  franca: 'France',
  polonia: 'Poland',
  moscou: 'Moscow',
  argelia: 'Algeria',
  egito: 'Egypt',
  sudao: 'Sudan',
  congo: 'Congo',
  africasul: 'South Africa',
  madagascar: 'Madagascar',
  orientemedio: 'Middle East',
  aral: 'Aral',
  omsk: 'Omsk',
  dudinka: 'Dudinka',
  siberia: 'Siberia',
  tchita: 'Chita',
  mongolia: 'Mongolia',
  vladivostok: 'Vladivostok',
  china: 'China',
  india: 'India',
  japao: 'Japan',
  vietna: 'Vietnam',
  sumatra: 'Sumatra',
  borneu: 'Borneo',
  novaguine: 'New Guinea',
  australia: 'Australia',
});

export function getLocalizedTerritoryName(id: TerritoryId, fallbackPt: string): string {
  return getLocale() === 'en-US' ? EN_TERRITORIES[id] ?? fallbackPt : fallbackPt;
}

const EN_EMPIRES: Readonly<
  Record<ArmyColor, { emperor: string; empire: string; label: string }>
> = Object.freeze({
  orange: { emperor: 'Alexander', empire: 'Macedonian', label: 'Orange' },
  blue: { emperor: 'Napoleon', empire: 'French', label: 'Blue' },
  brown: { emperor: 'Genghis Khan', empire: 'Mongol', label: 'Brown' },
  purple: { emperor: 'Julius Caesar', empire: 'Roman', label: 'Purple' },
  green: { emperor: 'Suleiman', empire: 'Ottoman', label: 'Green' },
  red: { emperor: 'Qin Shi Huang', empire: 'Chinese', label: 'Red' },
  white: { emperor: 'Tokugawa Ieyasu', empire: 'Japanese', label: 'White' },
  yellow: { emperor: 'Catherine', empire: 'Russian', label: 'Yellow' },
});

export function getLocalizedEmpire(
  color: ArmyColor,
  fallback: { emperor: string; empire: string; label: string }
): { emperor: string; empire: string; label: string } {
  return getLocale() === 'en-US' ? EN_EMPIRES[color] : fallback;
}

const EN_ACHIEVEMENTS: Readonly<Record<AchievementId, { title: string; description: string }>> =
  Object.freeze({
    first_blood: { title: 'First Blood', description: 'Complete your first match.' },
    first_victory: {
      title: 'Supreme Commander',
      description: 'Win your first Global Frontier match.',
    },
    domination_king: {
      title: 'World Domination',
      description: 'Win a match by conquering all 42 territories.',
    },
    secret_agent: {
      title: 'Secret Mission',
      description: 'Win a match by completing your secret objective.',
    },
    conqueror_10: {
      title: 'Conqueror',
      description: 'Conquer 10 or more territories in a single match.',
    },
    warmonger_20: {
      title: 'Iron Strategist',
      description: 'Fight 20 or more battles in a single match.',
    },
    eliminator: {
      title: 'Merciless',
      description: 'Eliminate a rival empire during a match.',
    },
    card_master: {
      title: 'Master of Cards',
      description: 'Trade 3 or more card sets in a single match.',
    },
    veteran_5: {
      title: 'Veteran',
      description: 'Finish 5 recorded matches.',
    },
    blitz_win: {
      title: 'Blitz Victory',
      description: 'Win a match in 8 rounds or fewer.',
    },
    empire_collector: {
      title: 'Great General',
      description: 'Win matches with 3 different empires.',
    },
    social_general: {
      title: 'Online Campaign',
      description: 'Play an online multiplayer match.',
    },
  });

export function getLocalizedAchievement(
  id: AchievementId,
  fallbackTitle: string,
  fallbackDesc: string
): { title: string; description: string } {
  if (getLocale() === 'en-US') {
    return EN_ACHIEVEMENTS[id] ?? { title: fallbackTitle, description: fallbackDesc };
  }
  return { title: fallbackTitle, description: fallbackDesc };
}

