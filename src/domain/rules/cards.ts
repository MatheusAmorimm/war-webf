import type { BoardDef, CardShape } from '@/domain/board/types';
import type { Card } from '@/domain/model/entities';
import { asCardId } from '@/domain/model/ids';
import type { RngPort } from '@/domain/ports';

export const MANDATORY_TRADE_HAND_SIZE = 5;
export const CARD_TERRITORY_BONUS = 2;
export const WILDCARD_COUNT = 2;

const TRADE_VALUE_TABLE = [4, 6, 8, 10, 12, 15] as const;
const CARD_SHAPES: readonly CardShape[] = ['triangle', 'square', 'circle'];

// RN-20: 42 territory cards with balanced random shapes (14 each) + 2 wildcards = 44 cards.
export function createCardDeck(board: BoardDef, rng: RngPort): Card[] {
  const perShape = board.territories.length / CARD_SHAPES.length;
  const shapesPool: CardShape[] = [];
  for (const shape of CARD_SHAPES) {
    for (let i = 0; i < perShape; i++) {
      shapesPool.push(shape);
    }
  }
  const shuffledShapes = rng.shuffle(shapesPool);

  const deck: Card[] = board.territories.map((territory, idx) => ({
    id: asCardId(`card_${territory.id}`),
    kind: 'territory' as const,
    territoryId: territory.id,
    shape: shuffledShapes[idx] as CardShape,
  }));

  for (let i = 1; i <= WILDCARD_COUNT; i++) {
    deck.push({
      id: asCardId(`card_wild_${i}`),
      kind: 'wild',
    });
  }

  return rng.shuffle(deck);
}

// RN-21: Valid set is 3 cards of identical shape OR 3 distinct shapes; wildcards match any shape.
export function isValidCardSet(cards: readonly Card[]): boolean {
  if (cards.length !== 3) {
    return false;
  }
  const nonWildShapes: CardShape[] = [];
  for (const card of cards) {
    if (card.kind === 'territory') {
      nonWildShapes.push(card.shape);
    }
  }
  if (nonWildShapes.length <= 1) {
    return true;
  }
  const uniqueShapes = new Set(nonWildShapes);
  return uniqueShapes.size === 1 || uniqueShapes.size === nonWildShapes.length;
}

// RN-23: Global trade progression: 4, 6, 8, 10, 12, 15, 20, 25, ...
export function getNextTradeBonus(tradeCount: number): number {
  const tableValue = TRADE_VALUE_TABLE[tradeCount];
  if (tableValue !== undefined) {
    return tableValue;
  }
  return 15 + (tradeCount - 5) * 5;
}

export function getUpcomingTradeBonuses(tradeCount: number, count = 5): number[] {
  const bonuses: number[] = [];
  for (let i = 0; i < count; i++) {
    bonuses.push(getNextTradeBonus(tradeCount + i));
  }
  return bonuses;
}

// RN-26, RN-27: Draw from deck top; reshuffle discard pile into deck when empty.
export function drawCard(
  deck: readonly Card[],
  discard: readonly Card[],
  rng: RngPort
): {
  readonly card: Card | null;
  readonly deck: readonly Card[];
  readonly discard: readonly Card[];
  readonly reshuffled: boolean;
} {
  let workingDeck = deck;
  let workingDiscard = discard;
  let reshuffled = false;

  if (workingDeck.length === 0 && workingDiscard.length > 0) {
    workingDeck = rng.shuffle(workingDiscard);
    workingDiscard = [];
    reshuffled = true;
  }

  const card = workingDeck[0];
  if (!card) {
    return { card: null, deck: workingDeck, discard: workingDiscard, reshuffled };
  }

  return {
    card,
    deck: workingDeck.slice(1),
    discard: workingDiscard,
    reshuffled,
  };
}

