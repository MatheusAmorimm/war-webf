import type { BoardIndex } from '@/domain/board/types';
import type { GameState, Objective, PlayerState, WinnerInfo } from '@/domain/model/entities';
import { asObjectiveId, type PlayerId } from '@/domain/model/ids';
import { ARMY_COLORS } from '@/domain/model/rules';
import { assertNever } from '@/shared/assert';
import { getOwnedContinents, getOwnedTerritories } from './reinforcement';

export const DOMINATION_OBJECTIVE: Objective = Object.freeze({
  id: asObjectiveId('domination'),
  type: 'domination',
});

// RN-50: The 14 official Grow WAR objective cards.
export function createOfficialObjectiveDeck(): Objective[] {
  const objectives: Objective[] = [
    { id: asObjectiveId('cont_as_sa'), type: 'continents', continents: ['as', 'sa'] },
    { id: asObjectiveId('cont_as_af'), type: 'continents', continents: ['as', 'af'] },
    { id: asObjectiveId('cont_na_af'), type: 'continents', continents: ['na', 'af'] },
    { id: asObjectiveId('cont_na_oc'), type: 'continents', continents: ['na', 'oc'] },
    { id: asObjectiveId('cont_eu_oc_plus1'), type: 'continentsPlusOne', continents: ['eu', 'oc'] },
    { id: asObjectiveId('cont_eu_sa_plus1'), type: 'continentsPlusOne', continents: ['eu', 'sa'] },
    {
      id: asObjectiveId('terr_24'),
      type: 'territories',
      count: 24,
      minArmiesPerTerritory: 1,
    },
    {
      id: asObjectiveId('terr_18_2'),
      type: 'territories',
      count: 18,
      minArmiesPerTerritory: 2,
    },
  ];

  for (const color of ARMY_COLORS) {
    objectives.push({
      id: asObjectiveId(`destroy_${color}`),
      type: 'destroy',
      targetColor: color,
      convertedTo24: false,
    });
  }

  return objectives;
}

export type ConversionReason = 'colorAbsent' | 'selfTarget' | 'eliminatedByOther';

// RN-52: Convert destroy objective to "24 territories" when color is absent, self, or eliminated by someone else.
export function getDestroyConversionReason(
  objective: Objective,
  owner: PlayerState,
  players: readonly PlayerState[]
): ConversionReason | null {
  if (objective.type !== 'destroy' || objective.convertedTo24) {
    return null;
  }
  if (objective.targetColor === owner.color) {
    return 'selfTarget';
  }
  const target = players.find((p) => p.color === objective.targetColor);
  if (!target) {
    return 'colorAbsent';
  }
  if (!target.alive && target.eliminatedBy !== owner.id) {
    return 'eliminatedByOther';
  }
  return null;
}

// RN-51, RN-53, RN-54, RN-55, RN-60: Check victory for the given player (the active turn player).
export function evaluatePlayerVictory(
  state: GameState,
  playerId: PlayerId,
  boardIndex: BoardIndex
): WinnerInfo | null {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive) {
    return null;
  }

  const alivePlayers = state.players.filter((p) => p.alive);
  if (alivePlayers.length === 1 && alivePlayers[0]?.id === playerId) {
    return { playerId, reason: 'lastStanding' };
  }

  const ownedTerritories = getOwnedTerritories(playerId, state.territories, boardIndex);
  if (ownedTerritories.length === boardIndex.board.territories.length) {
    return { playerId, reason: 'domination' };
  }

  const objective = player.objective;
  if (!objective) {
    return null;
  }

  const ownedContinents = getOwnedContinents(playerId, state.territories, boardIndex);

  switch (objective.type) {
    case 'domination':
      return ownedTerritories.length === boardIndex.board.territories.length
        ? { playerId, reason: 'domination' }
        : null;

    case 'continents':
      return objective.continents.every((cid) => ownedContinents.includes(cid))
        ? { playerId, reason: objective.id }
        : null;

    case 'continentsPlusOne': {
      const hasRequired = objective.continents.every((cid) => ownedContinents.includes(cid));
      return hasRequired && ownedContinents.length >= objective.continents.length + 1
        ? { playerId, reason: objective.id }
        : null;
    }

    case 'territories': {
      const qualifying = ownedTerritories.filter(
        (tid) => state.territories[tid].armies >= objective.minArmiesPerTerritory
      ).length;
      return qualifying >= objective.count ? { playerId, reason: objective.id } : null;
    }

    case 'destroy': {
      if (objective.convertedTo24) {
        return ownedTerritories.length >= 24 ? { playerId, reason: objective.id } : null;
      }
      const target = state.players.find((p) => p.color === objective.targetColor);
      if (target && !target.alive && target.eliminatedBy === playerId) {
        return { playerId, reason: objective.id };
      }
      return null;
    }

    default:
      return assertNever(objective);
  }
}

