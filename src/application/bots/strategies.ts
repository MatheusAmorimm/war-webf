import type { ContinentId, TerritoryId } from '@/domain/board/types';
import { MANDATORY_TRADE_HAND_SIZE, getNextTradeBonus } from '@/domain/rules/cards';
import { getMovableArmies, isConnectedOwnedPath } from '@/domain/rules/fortify';
import { getOwnedTerritories, getTotalReinforcements } from '@/domain/rules/reinforcement';
import { isAttackBlockedByRound, isFortifyBlockedByRound } from '@/domain/rules/turn-flow';
import type { ClientCommandIntent, PlayerPublicView, PlayerView } from '@/application/protocol/messages';
import {
  findBestCardSet,
  getSelfPlayer,
  type BotContext,
  type BotDifficulty,
  type BotStrategy,
} from './bot-strategy';

function getEnemyThreat(view: PlayerView, tid: TerritoryId, selfId: PlayerPublicView['id'], ctx: BotContext): number {
  let threat = 0;
  for (const neighbor of ctx.boardIndex.territoriesById[tid].neighbors) {
    const state = view.territories[neighbor];
    if (state.ownerId !== selfId) {
      threat += state.armies;
    }
  }
  return threat;
}

function getBorderTerritories(
  owned: readonly TerritoryId[],
  view: PlayerView,
  selfId: PlayerPublicView['id'],
  ctx: BotContext
): TerritoryId[] {
  return owned.filter((tid) => getEnemyThreat(view, tid, selfId, ctx) > 0);
}

function getObjectiveBonusWeight(
  view: PlayerView,
  self: PlayerPublicView,
  tid: TerritoryId,
  ctx: BotContext
): number {
  const obj = self.objective;
  if (!obj) return 0;
  const continent = ctx.boardIndex.territoriesById[tid].continent;
  if (obj.type === 'continents' || obj.type === 'continentsPlusOne') {
    return obj.continents.includes(continent) ? 6 : 0;
  }
  if (obj.type === 'destroy' && !obj.convertedTo24) {
    const target = view.players.find((p) => p.color === obj.targetColor);
    if (!target) return 0;
    const adjToTarget = ctx.boardIndex.territoriesById[tid].neighbors.some(
      (n) => view.territories[n].ownerId === target.id
    );
    return adjToTarget ? 8 : 0;
  }
  return 0;
}

function pickReinforcementTarget(
  view: PlayerView,
  self: PlayerPublicView,
  owned: readonly TerritoryId[],
  ctx: BotContext,
  useObjective: boolean
): { readonly territoryId: TerritoryId; readonly amount: number } {
  const poolEntries = Object.entries(view.reinforcements.byContinent) as [ContinentId, number | undefined][];
  const restricted = poolEntries.find(([, amt]) => (amt ?? 0) > 0);

  let candidates: readonly TerritoryId[] = owned;
  let maxAmount = view.reinforcements.free;

  if (restricted) {
    const [continentId, amt] = restricted;
    candidates = owned.filter((tid) => ctx.boardIndex.territoriesById[tid].continent === continentId);
    maxAmount = amt ?? 1;
  }

  const borders = getBorderTerritories(candidates, view, self.id, ctx);
  const pool = borders.length > 0 ? borders : candidates;

  let bestTid = pool[0] as TerritoryId;
  let bestScore = -Infinity;
  for (const tid of pool) {
    const threat = getEnemyThreat(view, tid, self.id, ctx);
    const own = view.territories[tid].armies;
    const objWeight = useObjective ? getObjectiveBonusWeight(view, self, tid, ctx) : 0;
    const score = threat - own * 0.7 + objWeight;
    if (score > bestScore) {
      bestScore = score;
      bestTid = tid;
    }
  }

  return { territoryId: bestTid, amount: Math.max(1, maxAmount) };
}

function decideReinforce(
  view: PlayerView,
  self: PlayerPublicView,
  ctx: BotContext,
  options: { readonly tradeOptionally: boolean; readonly useObjective: boolean }
): ClientCommandIntent {
  const hand = self.hand ?? [];
  if (hand.length >= MANDATORY_TRADE_HAND_SIZE) {
    const set = findBestCardSet(hand, view, self.id);
    if (set) return { type: 'TradeCards', cardIds: set };
  }

  if (options.tradeOptionally && hand.length >= 3) {
    const set = findBestCardSet(hand, view, self.id);
    const nextBonus = getNextTradeBonus(view.tradeCount);
    const hasTerritoryBonus = set?.some((id) => {
      const card = hand.find((c) => c.id === id);
      return card?.kind === 'territory' && view.territories[card.territoryId].ownerId === self.id;
    });
    if (set && (nextBonus >= 8 || hasTerritoryBonus)) {
      return { type: 'TradeCards', cardIds: set };
    }
  }

  if (getTotalReinforcements(view.reinforcements) > 0) {
    const owned = getOwnedTerritories(self.id, view.territories, ctx.boardIndex);
    const pick = pickReinforcementTarget(view, self, owned, ctx, options.useObjective);
    return { type: 'PlaceArmies', territoryId: pick.territoryId, amount: pick.amount };
  }

  return { type: 'EndPhase' };
}

function decideAttack(
  view: PlayerView,
  self: PlayerPublicView,
  ctx: BotContext,
  options: { readonly minAdvantage: number; readonly useObjective: boolean }
): ClientCommandIntent {
  if (view.pendingOccupation) {
    const pending = view.pendingOccupation;
    const originThreat = getEnemyThreat(view, pending.from, self.id, ctx);
    const amount = originThreat === 0 ? pending.max : pending.min;
    return { type: 'Occupy', amount };
  }

  if (isAttackBlockedByRound(view.round, view.rules)) {
    return { type: 'EndPhase' };
  }

  const owned = getOwnedTerritories(self.id, view.territories, ctx.boardIndex);
  let bestMove: { from: TerritoryId; to: TerritoryId; dice: number; score: number } | null = null;

  for (const from of owned) {
    const fromArmies = view.territories[from].armies;
    if (fromArmies < 2) continue;

    for (const to of ctx.boardIndex.territoriesById[from].neighbors) {
      const defState = view.territories[to];
      if (defState.ownerId === self.id) continue;

      const diff = fromArmies - defState.armies;
      const needCardBonus = !view.conqueredThisTurn && fromArmies >= 3 && diff >= 1;
      if (diff < options.minAdvantage && !needCardBonus) continue;

      const objBonus = options.useObjective ? getObjectiveBonusWeight(view, self, to, ctx) : 0;
      const score = diff * 2 + objBonus + (defState.armies === 1 ? 2 : 0);
      if (!bestMove || score > bestMove.score) {
        bestMove = {
          from,
          to,
          dice: Math.min(3, fromArmies - 1),
          score,
        };
      }
    }
  }

  if (bestMove) {
    return { type: 'Attack', from: bestMove.from, to: bestMove.to, diceCount: bestMove.dice };
  }

  return { type: 'EndPhase' };
}

// BUG-10 fix: Move armies from interior territories toward the most threatened reachable border.
function decideFortify(
  view: PlayerView,
  self: PlayerPublicView,
  ctx: BotContext
): ClientCommandIntent {
  if (isFortifyBlockedByRound(view.round, view.rules)) {
    return { type: 'EndPhase' };
  }

  const owned = getOwnedTerritories(self.id, view.territories, ctx.boardIndex);
  const borders = getBorderTerritories(owned, view, self.id, ctx);
  if (borders.length === 0) return { type: 'EndPhase' };

  const interiors = owned
    .filter((tid) => getEnemyThreat(view, tid, self.id, ctx) === 0)
    .filter((tid) => getMovableArmies(view.territories[tid]) > 0)
    .sort((a, b) => getMovableArmies(view.territories[b]) - getMovableArmies(view.territories[a]));

  const source = interiors[0];
  if (!source) return { type: 'EndPhase' };

  const movable = getMovableArmies(view.territories[source]);
  const sortedBorders = [...borders].sort(
    (a, b) => getEnemyThreat(view, b, self.id, ctx) - getEnemyThreat(view, a, self.id, ctx)
  );

  if (view.rules.fortifyMode === 'connectedPath') {
    const dest = sortedBorders.find((b) =>
      isConnectedOwnedPath(source, b, self.id, view.territories, ctx.boardIndex)
    );
    if (dest) {
      return { type: 'Fortify', from: source, to: dest, amount: movable };
    }
    return { type: 'EndPhase' };
  }

  // adjacentOnce: BFS from threatened borders back to find the adjacent step closer to the front.
  const distances = new Map<TerritoryId, number>();
  const queue: TerritoryId[] = [];
  for (const border of sortedBorders) {
    distances.set(border, 0);
    queue.push(border);
  }
  while (queue.length > 0) {
    const current = queue.shift() as TerritoryId;
    const nextDist = (distances.get(current) ?? 0) + 1;
    for (const neighbor of ctx.boardIndex.territoriesById[current].neighbors) {
      if (view.territories[neighbor].ownerId === self.id && !distances.has(neighbor)) {
        distances.set(neighbor, nextDist);
        queue.push(neighbor);
      }
    }
  }

  let bestNeighbor: TerritoryId | null = null;
  let bestDist = distances.get(source) ?? Infinity;
  for (const neighbor of ctx.boardIndex.territoriesById[source].neighbors) {
    if (view.territories[neighbor].ownerId !== self.id) continue;
    const dist = distances.get(neighbor) ?? Infinity;
    if (dist < bestDist) {
      bestDist = dist;
      bestNeighbor = neighbor;
    }
  }

  if (bestNeighbor) {
    return { type: 'Fortify', from: source, to: bestNeighbor, amount: movable };
  }

  return { type: 'EndPhase' };
}

function createStrategy(
  id: BotDifficulty,
  config: {
    readonly tradeOptionally: boolean;
    readonly canAttack: boolean;
    readonly minAdvantage: number;
    readonly canFortify: boolean;
    readonly useObjective: boolean;
  }
): BotStrategy {
  return {
    id,
    decide(view: PlayerView, ctx: BotContext): ClientCommandIntent {
      const self = getSelfPlayer(view);
      if (!self) return { type: 'EndPhase' };

      if (view.pendingOccupation) {
        return decideAttack(view, self, ctx, config);
      }

      if (view.phase === 'reinforce') {
        return decideReinforce(view, self, ctx, config);
      }
      if (view.phase === 'attack') {
        return config.canAttack
          ? decideAttack(view, self, ctx, config)
          : { type: 'EndPhase' };
      }
      if (view.phase === 'fortify') {
        return config.canFortify ? decideFortify(view, self, ctx) : { type: 'EndPhase' };
      }
      return { type: 'EndPhase' };
    },
  };
}

export const BOT_STRATEGIES: Readonly<Record<BotDifficulty, BotStrategy>> = {
  caretaker: createStrategy('caretaker', {
    tradeOptionally: false,
    canAttack: false,
    minAdvantage: 99,
    canFortify: false,
    useObjective: false,
  }),
  easy: createStrategy('easy', {
    tradeOptionally: false,
    canAttack: true,
    minAdvantage: 2,
    canFortify: true,
    useObjective: false,
  }),
  normal: createStrategy('normal', {
    tradeOptionally: true,
    canAttack: true,
    minAdvantage: 1,
    canFortify: true,
    useObjective: false,
  }),
  hard: createStrategy('hard', {
    tradeOptionally: true,
    canAttack: true,
    minAdvantage: 1,
    canFortify: true,
    useObjective: true,
  }),
};

