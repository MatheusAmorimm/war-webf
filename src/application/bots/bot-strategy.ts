import type { BoardIndex } from '@/domain/board/types';
import type { Card } from '@/domain/model/entities';
import type { CardId } from '@/domain/model/ids';
import type { RngPort } from '@/domain/ports';
import { isValidCardSet } from '@/domain/rules/cards';
import type { ClientCommandIntent, PlayerPublicView, PlayerView } from '@/application/protocol/messages';

export type BotDifficulty = 'easy' | 'normal' | 'hard' | 'caretaker';

export interface BotContext {
  readonly boardIndex: BoardIndex;
  readonly rng: RngPort;
}

export interface BotStrategy {
  readonly id: BotDifficulty;
  decide(view: PlayerView, ctx: BotContext): ClientCommandIntent;
}

export function getSelfPlayer(view: PlayerView): PlayerPublicView | undefined {
  return view.players[view.currentPlayerIndex];
}

// BUG-01 fix: Guarantees finding a valid 3-card set whenever hand.length >= 5,
// preferring sets that give +2 territory bonuses (RN-24).
export function findBestCardSet(
  hand: readonly Card[],
  view: PlayerView,
  selfId: PlayerPublicView['id']
): readonly CardId[] | null {
  if (hand.length < 3) return null;

  let best: readonly CardId[] | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      for (let k = j + 1; k < hand.length; k++) {
        const c1 = hand[i];
        const c2 = hand[j];
        const c3 = hand[k];
        if (!c1 || !c2 || !c3) continue;
        const set = [c1, c2, c3];
        if (!isValidCardSet(set)) continue;

        let score = 0;
        for (const card of set) {
          if (card.kind === 'territory' && view.territories[card.territoryId].ownerId === selfId) {
            score += 2;
          }
          if (card.kind === 'wild') {
            score -= 1; // Keep wildcards when equivalent non-wild sets exist.
          }
        }
        if (score > bestScore) {
          bestScore = score;
          best = [c1.id, c2.id, c3.id];
        }
      }
    }
  }

  return best;
}
