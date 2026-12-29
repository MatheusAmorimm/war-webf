import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { TerritoryState } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { GameRules } from '@/domain/model/rules';

// RN-41: Armies that arrived via fortify (or occupation when restricted) cannot leave again this turn.
export function getMovableArmies(state: TerritoryState): number {
  return Math.max(0, state.armies - 1 - state.fortifiedIn);
}

// RN-40: Troops can only be fortified to directly adjacent territories owned by the same player.
export function canFortifyRoute(
  from: TerritoryId,
  to: TerritoryId,
  ownerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  _rules: GameRules,
  boardIndex: BoardIndex
): boolean {
  if (from === to) {
    return false;
  }
  if (territories[from].ownerId !== ownerId || territories[to].ownerId !== ownerId) {
    return false;
  }
  return boardIndex.isAdjacent(from, to);
}
