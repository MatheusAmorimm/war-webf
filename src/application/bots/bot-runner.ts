import type { ContinentId } from '@/domain/board/types';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import { MANDATORY_TRADE_HAND_SIZE } from '@/domain/rules/cards';
import { getOwnedTerritories, getTotalReinforcements } from '@/domain/rules/reinforcement';
import type { ClientCommandIntent } from '@/application/protocol/messages';
import { toPlayerView } from '@/application/session/player-view';
import { findBestCardSet, type BotContext, type BotStrategy } from './bot-strategy';

export interface BotDecisionResult {
  readonly intent: ClientCommandIntent;
  readonly usedFallback: boolean;
}

// Watchdog fallback ensures a bot can NEVER stall a match even if a strategy misfires.
function buildFallbackIntent(state: GameState, botId: PlayerId, ctx: BotContext): ClientCommandIntent {
  if (state.pendingOccupation) {
    return { type: 'Occupy', amount: state.pendingOccupation.min };
  }

  const player = state.players[state.currentPlayerIndex];
  if (state.phase === 'reinforce' && player) {
    if (player.hand.length >= MANDATORY_TRADE_HAND_SIZE) {
      const view = toPlayerView(state, botId);
      const set = findBestCardSet(player.hand, view, botId);
      if (set) return { type: 'TradeCards', cardIds: set };
    }
    if (getTotalReinforcements(state.reinforcements) > 0) {
      const owned = getOwnedTerritories(botId, state.territories, ctx.boardIndex);
      const restricted = (
        Object.entries(state.reinforcements.byContinent) as [ContinentId, number | undefined][]
      ).find(([, amt]) => (amt ?? 0) > 0);
      if (restricted) {
        const [cid, amt] = restricted;
        const target = owned.find((tid) => ctx.boardIndex.territoriesById[tid].continent === cid);
        if (target) {
          return { type: 'PlaceArmies', territoryId: target, amount: amt ?? 1 };
        }
      }
      const fallbackTid = owned[0];
      if (fallbackTid) {
        return {
          type: 'PlaceArmies',
          territoryId: fallbackTid,
          amount: Math.max(1, state.reinforcements.free),
        };
      }
    }
  }

  return { type: 'EndPhase' };
}

import type { RngPort } from '@/domain/ports';

const PROBE_RNG: RngPort = {
  nextInt(min: number) {
    return min;
  },
  shuffle<T>(items: readonly T[]): T[] {
    return [...items];
  },
};

// Bots strictly receive their own filtered PlayerView — never full GameState secrets.
export function decideSafeBotCommand(
  state: GameState,
  botId: PlayerId,
  strategy: BotStrategy,
  ctx: BotContext
): BotDecisionResult {
  const view = toPlayerView(state, botId);
  const candidate = strategy.decide(view, ctx);
  const probe = applyCommand(state, { ...candidate, actorId: botId }, PROBE_RNG, ctx.boardIndex);
  if (probe.ok) {
    return { intent: candidate, usedFallback: false };
  }
  return {
    intent: buildFallbackIntent(state, botId, ctx),
    usedFallback: true,
  };
}
