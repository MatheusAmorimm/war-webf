import type { TerritoryId } from '@/domain/board/types';
import type { Card, GameState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import { CARD_TERRITORY_BONUS, getNextTradeBonus, isValidCardSet } from '@/domain/rules/cards';
import { err, ok } from '@/shared/result';
import type { Command, CommandResult } from './command';

type TradeCardsCommand = Extract<Command, { readonly type: 'TradeCards' }>;

export function handleTradeCards(state: GameState, command: TradeCardsCommand): CommandResult {
  // RN-22: Card trading only allowed during reinforce phase.
  if (state.phase !== 'reinforce') {
    return err(violation('WRONG_PHASE', 'RN-22', 'Cartas só podem ser trocadas na fase de reforço.'));
  }

  const player = state.players[state.currentPlayerIndex];
  if (!player) {
    return err(violation('NOT_YOUR_TURN', 'RN-22'));
  }

  // SEC-06: Validate 3 distinct CardIds owned by the player (never trust array indices).
  if (command.cardIds.length !== 3 || new Set(command.cardIds).size !== 3) {
    return err(violation('INVALID_CARD_SET', 'RN-21', 'Selecione exatamente 3 cartas distintas.'));
  }

  const idSet = new Set(command.cardIds);
  const tradedCards: Card[] = [];
  const remainingHand: Card[] = [];

  for (const card of player.hand) {
    if (idSet.has(card.id)) {
      tradedCards.push(card);
    } else {
      remainingHand.push(card);
    }
  }

  if (tradedCards.length !== 3) {
    return err(violation('CARD_NOT_IN_HAND', 'RN-21', 'Uma ou mais cartas não pertencem ao jogador.'));
  }

  if (!isValidCardSet(tradedCards)) {
    return err(
      violation('INVALID_CARD_SET', 'RN-21', 'As 3 cartas devem ter figuras iguais ou todas diferentes.')
    );
  }

  // RN-23: Global trade progression goes into free reinforcement pool.
  const bonusArmies = getNextTradeBonus(state.tradeCount);

  // RN-24: +2 armies placed directly on each traded card's territory owned by the player.
  let nextTerritories = state.territories;
  const territoryBonuses: TerritoryId[] = [];
  for (const card of tradedCards) {
    if (card.kind === 'territory') {
      const tState = nextTerritories[card.territoryId];
      if (tState.ownerId === player.id) {
        if (nextTerritories === state.territories) {
          nextTerritories = { ...state.territories };
        }
        (nextTerritories as Record<TerritoryId, typeof tState>)[card.territoryId] = {
          ...tState,
          armies: tState.armies + CARD_TERRITORY_BONUS,
        };
        territoryBonuses.push(card.territoryId);
      }
    }
  }

  const nextPlayers = state.players.map((p, idx) =>
    idx === state.currentPlayerIndex ? { ...p, hand: remainingHand } : p
  );

  // RN-27: Traded cards move to discard pile (never back to deck top).
  return ok({
    state: {
      ...state,
      players: nextPlayers,
      territories: nextTerritories,
      discard: [...state.discard, ...tradedCards],
      tradeCount: state.tradeCount + 1,
      reinforcements: {
        ...state.reinforcements,
        free: state.reinforcements.free + bonusArmies,
      },
    },
    events: [
      {
        type: 'CardsTraded',
        playerId: player.id,
        cardIds: command.cardIds,
        bonusArmies,
        territoryBonuses,
      },
    ],
  });
}

