import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState, PlayerState, TerritoryState } from '@/domain/model/entities';
import { violation, type RuleViolation } from '@/domain/model/errors';
import type { PlayerId } from '@/domain/model/ids';
import { ARMY_COLORS, DEFAULT_GAME_RULES, type ArmyColor, type GameRules } from '@/domain/model/rules';
import type { RngPort } from '@/domain/ports';
import { createCardDeck } from '@/domain/rules/cards';
import {
  DOMINATION_OBJECTIVE,
  createOfficialObjectiveDeck,
  getDestroyConversionReason,
} from '@/domain/rules/objectives';
import { calculateReinforcements } from '@/domain/rules/reinforcement';
import { err, ok, type Result } from '@/shared/result';

export interface PlayerSetupInput {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: ArmyColor;
  readonly kind: 'human' | 'bot';
}

export interface CreateGameInput {
  readonly players: readonly PlayerSetupInput[];
  readonly rules?: Partial<GameRules>;
}

const MAX_PLAYERS = 6;

function validateSetup(
  input: CreateGameInput,
  rules: GameRules
): RuleViolation | null {
  // RN-01: Player count limits (2..6, respecting rules.minPlayers).
  if (input.players.length < rules.minPlayers || input.players.length > MAX_PLAYERS) {
    return violation(
      'INVALID_PLAYER_COUNT',
      'RN-01',
      `Esperado entre ${rules.minPlayers} e ${MAX_PLAYERS} jogadores.`
    );
  }

  const seenIds = new Set<string>();
  const seenColors = new Set<string>();

  for (const player of input.players) {
    if (seenIds.has(player.id)) {
      return violation('DUPLICATE_PLAYER_ID', 'RN-01', `ID duplicado: ${player.id}`);
    }
    seenIds.add(player.id);

    // RN-02: Official unique colors.
    if (!ARMY_COLORS.includes(player.color)) {
      return violation('INVALID_PLAYER_COLOR', 'RN-02', `Cor inválida: ${player.color}`);
    }
    if (seenColors.has(player.color)) {
      return violation('DUPLICATE_PLAYER_COLOR', 'RN-02', `Cor duplicada: ${player.color}`);
    }
    seenColors.add(player.color);
  }

  return null;
}

export function createGame(
  input: CreateGameInput,
  rng: RngPort,
  boardIndex: BoardIndex = CLASSIC_BOARD_INDEX
): Result<{ readonly state: GameState; readonly events: readonly DomainEvent[] }, RuleViolation> {
  const rules: GameRules = Object.freeze({ ...DEFAULT_GAME_RULES, ...input.rules });
  const setupError = validateSetup(input, rules);
  if (setupError) {
    return err(setupError);
  }

  // RN-04: Randomize turn order once at game start.
  const orderedInputs = rng.shuffle(input.players);
  const events: DomainEvent[] = [];

  // RN-05: Shuffle official 14-objective deck without replacement.
  const objectiveDeck = rng.shuffle(createOfficialObjectiveDeck());
  const playersWithoutConversions: PlayerState[] = orderedInputs.map((p, idx) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    kind: p.kind,
    alive: true,
    eliminatedBy: null,
    hand: [],
    objective:
      rules.victoryMode === 'domination' ? DOMINATION_OBJECTIVE : (objectiveDeck[idx] ?? null),
  }));

  // RN-52: Immediately convert destroy objectives targeting absent colors or the owner's own color.
  const players: PlayerState[] = playersWithoutConversions.map((player) => {
    const obj = player.objective;
    if (!obj) {
      return player;
    }
    const reason = getDestroyConversionReason(obj, player, playersWithoutConversions);
    if (reason && obj.type === 'destroy') {
      events.push({
        type: 'ObjectiveConverted',
        playerId: player.id,
        objectiveId: obj.id,
        reason,
      });
      return {
        ...player,
        objective: { ...obj, convertedTo24: true },
      };
    }
    return player;
  });

  // RN-03: Shuffle all 42 territories and deal round-robin with 1 army each.
  const shuffledTerritoryIds = rng.shuffle(boardIndex.board.territories.map((t) => t.id));
  const territories = {} as Record<TerritoryId, TerritoryState>;
  for (let i = 0; i < shuffledTerritoryIds.length; i++) {
    const tid = shuffledTerritoryIds[i] as TerritoryId;
    const owner = players[i % players.length] as PlayerState;
    territories[tid] = {
      ownerId: owner.id,
      armies: 1,
      fortifiedIn: 0,
    };
  }

  // RN-20: Build 44-card deck with balanced random shapes (14 each) + 2 wildcards.
  const deck = createCardDeck(boardIndex.board, rng);

  const firstPlayer = players[0] as PlayerState;
  const reinforcements = calculateReinforcements(firstPlayer.id, territories, rules, boardIndex);

  const state: GameState = {
    version: 0,
    rules,
    boardId: 'classic-42',
    players,
    territories,
    deck,
    discard: [],
    tradeCount: 0,
    round: 1,
    currentPlayerIndex: 0,
    phase: 'reinforce',
    reinforcements,
    reinforceHistory: [],
    conqueredThisTurn: false,
    pendingOccupation: null,
    winner: null,
  };

  events.unshift({
    type: 'GameStarted',
    playerOrder: players.map((p) => p.id),
    round: 1,
  });
  events.push({
    type: 'TurnStarted',
    playerId: firstPlayer.id,
    round: 1,
    freeReinforcements: reinforcements.free,
    continentReinforcements: reinforcements.byContinent,
  });

  return ok({ state, events });
}

