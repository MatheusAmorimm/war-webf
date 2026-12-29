import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { TerritoryState } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { GameRules } from '@/domain/model/rules';

// RN-41: Armies that arrived via fortify (or occupation when restricted) cannot leave again this turn.
export function getMovableArmies(state: TerritoryState): number {
  return Math.max(0, state.armies - 1 - state.fortifiedIn);
}

// RN-40: BFS across territories owned by the same player for connectedPath mode.
export function isConnectedOwnedPath(
  from: TerritoryId,
  to: TerritoryId,
  ownerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  boardIndex: BoardIndex
): boolean {
  if (from === to) {
    return false;
  }
  if (territories[from].ownerId !== ownerId || territories[to].ownerId !== ownerId) {
    return false;
  }

  const visited = new Set<TerritoryId>([from]);
  const queue: TerritoryId[] = [from];

  while (queue.length > 0) {
    const current = queue.shift() as TerritoryId;
    for (const neighbor of boardIndex.territoriesById[current].neighbors) {
      if (neighbor === to) {
        return true;
      }
      if (!visited.has(neighbor) && territories[neighbor].ownerId === ownerId) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  return false;
}

export function canFortifyRoute(
  from: TerritoryId,
  to: TerritoryId,
  ownerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  rules: GameRules,
  boardIndex: BoardIndex
): boolean {
  if (from === to) {
    return false;
  }
  if (territories[from].ownerId !== ownerId || territories[to].ownerId !== ownerId) {
    return false;
  }
  if (rules.fortifyMode === 'adjacentOnce') {
    return boardIndex.isAdjacent(from, to);
  }
  return isConnectedOwnedPath(from, to, ownerId, territories, boardIndex);
}

