// RN-02: 8 historical playable empires and their unique army colors.
export const ARMY_COLORS = [
  'orange',
  'blue',
  'brown',
  'purple',
  'green',
  'red',
  'white',
  'yellow',
] as const;

export type ArmyColor = (typeof ARMY_COLORS)[number];

export interface EmpireInfo {
  readonly emperor: string;
  readonly empire: string;
  readonly colorLabel: string;
}

export const EMPIRE_BY_COLOR: Readonly<Record<ArmyColor, EmpireInfo>> = Object.freeze({
  orange: { emperor: 'Alexandre', empire: 'Macedônia', colorLabel: 'Laranja' },
  blue: { emperor: 'Napoleão', empire: 'Francês', colorLabel: 'Azul' },
  brown: { emperor: 'Gengis Khan', empire: 'Mongol', colorLabel: 'Marrom' },
  purple: { emperor: 'Julio Cesar', empire: 'Romano', colorLabel: 'Roxo' },
  green: { emperor: 'Solimão', empire: 'Otomano', colorLabel: 'Verde' },
  red: { emperor: 'Qin ShiHuang', empire: 'Chinês', colorLabel: 'Vermelho' },
  white: { emperor: 'Tokugawa Ieyasu', empire: 'Japonês', colorLabel: 'Branco' },
  yellow: { emperor: 'Catarina', empire: 'Russo', colorLabel: 'Amarelo' },
});

// RN-40: Troops can only be fortified to directly adjacent owned territories.
export type FortifyMode = 'adjacentOnce';

export type OccupationMaxMode = 'diceUsed' | 'allButOne';

export type VictoryMode = 'objective' | 'domination';

// RN-61: Immutable rule configuration chosen when creating the room.
export interface GameRules {
  readonly victoryMode: VictoryMode;
  readonly minPlayers: 2 | 3;
  readonly firstRoundNoAttack: boolean;
  readonly firstRoundNoFortify: boolean;
  readonly occupationMax: OccupationMaxMode;
  readonly continentBonusRestricted: boolean;
  readonly conquerorTakesCards: boolean;
  readonly fortifyMode: FortifyMode;
  readonly occupiedArmiesCanFortify: boolean;
  readonly allowReinforceUndo: boolean;
  readonly turnTimeLimitSec: number | null;
}

export const DEFAULT_GAME_RULES: GameRules = Object.freeze({
  victoryMode: 'objective',
  minPlayers: 2,
  firstRoundNoAttack: true,
  firstRoundNoFortify: true,
  occupationMax: 'diceUsed',
  continentBonusRestricted: true,
  conquerorTakesCards: true,
  fortifyMode: 'adjacentOnce',
  occupiedArmiesCanFortify: true,
  allowReinforceUndo: true,
  turnTimeLimitSec: null,
});

