import type { ArmyColor, VictoryMode } from '@/domain/model/rules';

export type AchievementId =
  | 'first_blood'
  | 'first_victory'
  | 'domination_king'
  | 'secret_agent'
  | 'conqueror_10'
  | 'warmonger_20'
  | 'eliminator'
  | 'card_master'
  | 'veteran_5'
  | 'blitz_win'
  | 'empire_collector'
  | 'social_general';

export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface AchievementDef {
  readonly id: AchievementId;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly rarity: AchievementRarity;
}

export const ACHIEVEMENT_CATALOG: readonly AchievementDef[] = Object.freeze([
  {
    id: 'first_blood',
    title: 'Primeiro Sangue',
    description: 'Conquiste seu primeiro território em uma partida.',
    icon: '⚔️',
    rarity: 'common',
  },
  {
    id: 'first_victory',
    title: 'Primeira Vitória',
    description: 'Vença sua primeira partida de Fronteira Global.',
    icon: '🏆',
    rarity: 'common',
  },
  {
    id: 'domination_king',
    title: 'Imperador do Mundo',
    description: 'Vença uma partida no modo Dominação Total.',
    icon: '👑',
    rarity: 'epic',
  },
  {
    id: 'secret_agent',
    title: 'Estrategista Oculto',
    description: 'Vença cumprindo um Objetivo Secreto.',
    icon: '🎯',
    rarity: 'rare',
  },
  {
    id: 'conqueror_10',
    title: 'Conquistador',
    description: 'Conquiste 10 ou mais territórios em uma única partida.',
    icon: '🚩',
    rarity: 'rare',
  },
  {
    id: 'warmonger_20',
    title: 'Senhor da Guerra',
    description: 'Realize 20 ou mais batalhas em uma única partida.',
    icon: '💥',
    rarity: 'rare',
  },
  {
    id: 'eliminator',
    title: 'Exterminador',
    description: 'Elimine pelo menos 1 jogador em uma partida.',
    icon: '💀',
    rarity: 'epic',
  },
  {
    id: 'card_master',
    title: 'Mestre das Cartas',
    description: 'Faça 3 ou mais trocas de cartas em uma partida.',
    icon: '🃏',
    rarity: 'rare',
  },
  {
    id: 'veteran_5',
    title: 'Veterano de Guerra',
    description: 'Conclua 5 partidas registradas.',
    icon: '🎖️',
    rarity: 'common',
  },
  {
    id: 'blitz_win',
    title: 'Vitória Relâmpago',
    description: 'Vença uma partida em até 8 rodadas.',
    icon: '⚡',
    rarity: 'epic',
  },
  {
    id: 'empire_collector',
    title: 'Lenda dos Impérios',
    description: 'Vença partidas com pelo menos 3 impérios diferentes.',
    icon: '🌍',
    rarity: 'legendary',
  },
  {
    id: 'social_general',
    title: 'General Conectado',
    description: 'Vença uma partida online com amigos.',
    icon: '🤝',
    rarity: 'rare',
  },
]);

export const ACHIEVEMENT_BY_ID: Readonly<Record<AchievementId, AchievementDef>> = Object.freeze(
  ACHIEVEMENT_CATALOG.reduce(
    (acc, def) => {
      acc[def.id] = def;
      return acc;
    },
    {} as Record<AchievementId, AchievementDef>
  )
);

export interface MatchAchievementSummary {
  readonly mode: 'online' | 'local';
  readonly victoryMode: VictoryMode;
  readonly rounds: number;
  readonly won: boolean;
  readonly empireColor: ArmyColor;
  readonly battles: number;
  readonly conquests: number;
  readonly eliminations: number;
  readonly cardsTraded: number;
}

export interface PastMatchSummary {
  readonly won: boolean;
  readonly empireColor: ArmyColor;
}

// Pure achievement evaluator: returns ONLY newly unlocked IDs (deduplicated against alreadyUnlocked).
export function evaluateUnlockedAchievements(
  current: MatchAchievementSummary,
  pastMatches: readonly PastMatchSummary[],
  alreadyUnlocked: ReadonlySet<AchievementId>
): AchievementId[] {
  const unlocked = new Set<AchievementId>();
  const add = (id: AchievementId) => {
    if (!alreadyUnlocked.has(id)) unlocked.add(id);
  };

  if (current.conquests >= 1) add('first_blood');
  if (current.conquests >= 10) add('conqueror_10');
  if (current.battles >= 20) add('warmonger_20');
  if (current.eliminations >= 1) add('eliminator');
  if (current.cardsTraded >= 3) add('card_master');

  if (current.won) {
    add('first_victory');
    if (current.victoryMode === 'domination') add('domination_king');
    if (current.victoryMode === 'objective') add('secret_agent');
    if (current.rounds <= 8) add('blitz_win');
    if (current.mode === 'online') add('social_general');
  }

  const totalMatches = pastMatches.length + 1;
  if (totalMatches >= 5) add('veteran_5');

  const wonEmpires = new Set<ArmyColor>();
  for (const m of pastMatches) {
    if (m.won) wonEmpires.add(m.empireColor);
  }
  if (current.won) wonEmpires.add(current.empireColor);
  if (wonEmpires.size >= 3) add('empire_collector');

  return [...unlocked];
}

