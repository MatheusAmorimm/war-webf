import type { BoardIndex, ContinentId, TerritoryId } from '@/domain/board/types';
import type { PlacementRecord, ReinforcementPool, TerritoryState } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { GameRules } from '@/domain/model/rules';

export const MIN_TERRITORY_REINFORCEMENTS = 3;

export function getOwnedTerritories(
  playerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  boardIndex: BoardIndex
): TerritoryId[] {
  const owned: TerritoryId[] = [];
  for (const territory of boardIndex.board.territories) {
    if (territories[territory.id].ownerId === playerId) {
      owned.push(territory.id);
    }
  }
  return owned;
}

export function getOwnedContinents(
  playerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  boardIndex: BoardIndex
): ContinentId[] {
  const owned: ContinentId[] = [];
  for (const continent of boardIndex.board.continents) {
    const members = boardIndex.territoriesByContinent[continent.id];
    if (members.every((tid) => territories[tid].ownerId === playerId)) {
      owned.push(continent.id);
    }
  }
  return owned;
}

// RN-13, RN-14, RN-15: Territory-based free armies + continent bonuses (restricted or free per rules).
export function calculateReinforcements(
  playerId: PlayerId,
  territories: Readonly<Record<TerritoryId, TerritoryState>>,
  rules: GameRules,
  boardIndex: BoardIndex
): ReinforcementPool {
  const ownedCount = getOwnedTerritories(playerId, territories, boardIndex).length;
  let free = Math.max(MIN_TERRITORY_REINFORCEMENTS, Math.floor(ownedCount / 2));
  const byContinent: Partial<Record<ContinentId, number>> = {};

  for (const continentId of getOwnedContinents(playerId, territories, boardIndex)) {
    const bonus = boardIndex.continentsById[continentId].bonus;
    if (rules.continentBonusRestricted) {
      byContinent[continentId] = bonus;
    } else {
      free += bonus;
    }
  }

  return { free, byContinent };
}

export function getTotalContinentReinforcements(pool: ReinforcementPool): number {
  let total = 0;
  for (const amount of Object.values(pool.byContinent)) {
    if (amount !== undefined) {
      total += amount;
    }
  }
  return total;
}

export function getTotalReinforcements(pool: ReinforcementPool): number {
  return pool.free + getTotalContinentReinforcements(pool);
}

// RN-14: Mandatory continent bonus troops must be placed BEFORE free troops unlock.
export function getAvailableForTerritory(pool: ReinforcementPool, continentId: ContinentId): number {
  if (getTotalContinentReinforcements(pool) > 0) {
    return pool.byContinent[continentId] ?? 0;
  }
  return pool.free;
}

// RN-15: Consumes continent-restricted pool first, then free pool, returning a record for undo.
export function consumeReinforcements(
  pool: ReinforcementPool,
  territoryId: TerritoryId,
  continentId: ContinentId,
  amount: number
): { readonly nextPool: ReinforcementPool; readonly record: PlacementRecord } {
  const continentAvailable = pool.byContinent[continentId] ?? 0;
  const fromContinentAmount = Math.min(continentAvailable, amount);
  const fromFree = amount - fromContinentAmount;

  const nextByContinent: Partial<Record<ContinentId, number>> = {};
  for (const [key, value] of Object.entries(pool.byContinent) as [ContinentId, number | undefined][]) {
    if (value === undefined) continue;
    if (key === continentId) {
      const remaining = value - fromContinentAmount;
      if (remaining > 0) {
        nextByContinent[key] = remaining;
      }
    } else {
      nextByContinent[key] = value;
    }
  }

  const record: PlacementRecord =
    fromContinentAmount > 0
      ? {
          territoryId,
          fromFree,
          fromContinent: { continentId, amount: fromContinentAmount },
        }
      : { territoryId, fromFree };

  return {
    nextPool: {
      free: pool.free - fromFree,
      byContinent: nextByContinent,
    },
    record,
  };
}

export function restoreReinforcements(
  pool: ReinforcementPool,
  record: PlacementRecord
): ReinforcementPool {
  const nextByContinent: Partial<Record<ContinentId, number>> = { ...pool.byContinent };
  if (record.fromContinent) {
    const { continentId, amount } = record.fromContinent;
    nextByContinent[continentId] = (nextByContinent[continentId] ?? 0) + amount;
  }
  return {
    free: pool.free + record.fromFree,
    byContinent: nextByContinent,
  };
}
