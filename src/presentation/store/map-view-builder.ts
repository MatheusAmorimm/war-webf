import type { MapViewModel, TerritoryVisualState } from '@/application/ports/map-renderer-port';
import type { PlayerView } from '@/application/protocol/messages';
import { CLASSIC_BOARD, CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { PlayerId } from '@/domain/model/ids';
import { canFortifyRoute, getMovableArmies } from '@/domain/rules/fortify';
import { getTotalContinentReinforcements } from '@/domain/rules/reinforcement';
import { isAttackBlockedByRound, isFortifyBlockedByRound } from '@/domain/rules/turn-flow';

export function getValidTargetsForSelection(
  view: PlayerView,
  selectedId: TerritoryId | null,
  actorId: PlayerId
): ReadonlySet<TerritoryId> {
  const targets = new Set<TerritoryId>();
  if (!selectedId) return targets;

  const fromState = view.territories[selectedId];
  if (fromState.ownerId !== actorId) return targets;

  if (view.phase === 'attack') {
    if (isAttackBlockedByRound(view.round, view.rules) || fromState.armies < 2) {
      return targets;
    }
    for (const neighbor of CLASSIC_BOARD_INDEX.territoriesById[selectedId].neighbors) {
      if (view.territories[neighbor].ownerId !== actorId) {
        targets.add(neighbor);
      }
    }
    return targets;
  }

  if (view.phase === 'fortify') {
    if (isFortifyBlockedByRound(view.round, view.rules) || getMovableArmies(fromState) < 1) {
      return targets;
    }
    for (const territory of CLASSIC_BOARD.territories) {
      if (
        canFortifyRoute(
          selectedId,
          territory.id,
          actorId,
          view.territories,
          view.rules,
          CLASSIC_BOARD_INDEX
        )
      ) {
        targets.add(territory.id);
      }
    }
  }

  return targets;
}

export function buildGameMapViewModel(
  view: PlayerView,
  selectedId: TerritoryId | null,
  actorId: PlayerId | null,
  isMyTurn: boolean,
  colorblindMode = false,
  focusedContinentId: ContinentId | null = null
): MapViewModel {
  const activeId = view.players[view.currentPlayerIndex]?.id ?? actorId;
  const targets =
    isMyTurn && activeId && selectedId
      ? getValidTargetsForSelection(view, selectedId, activeId)
      : new Set<TerritoryId>();
  const mustPlaceContinentBonus =
    isMyTurn &&
    view.phase === 'reinforce' &&
    activeId !== null &&
    getTotalContinentReinforcements(view.reinforcements) > 0;

  const territories = {} as Record<TerritoryId, TerritoryVisualState>;

  for (const territory of CLASSIC_BOARD.territories) {
    const tState = view.territories[territory.id];
    const owner = view.players.find((p) => p.id === tState.ownerId);
    const ownerColor = owner?.color ?? 'blue';

    let highlight: TerritoryVisualState['highlight'] = 'none';
    let dimmed = false;

    if (mustPlaceContinentBonus) {
      const hasBonusForCont = (view.reinforcements.byContinent[territory.continent] ?? 0) > 0;
      if (tState.ownerId === activeId && hasBonusForCont) {
        highlight = 'fortifyTarget';
      } else {
        dimmed = true;
      }
    } else {
      if (isMyTurn && selectedId === territory.id) {
        highlight = 'selected';
      } else if (targets.has(territory.id)) {
        highlight = view.phase === 'attack' ? 'attackTarget' : 'fortifyTarget';
      }
      dimmed = isMyTurn && selectedId !== null && highlight === 'none';
    }

    territories[territory.id] = {
      ownerColor,
      armies: tState.armies,
      highlight,
      dimmed,
    };
  }

  return {
    territories,
    selectedTerritoryId: isMyTurn ? selectedId : null,
    focusedContinentId,
    colorblindMode,
  };
}

