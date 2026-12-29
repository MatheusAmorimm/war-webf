import { z } from 'zod';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { TerritoryId } from '@/domain/board/types';
import { asCardId, asPlayerId } from '@/domain/model/ids';
import { ARMY_COLORS, type GameRules } from '@/domain/model/rules';
import { err, ok, type Result } from '@/shared/result';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
  PROTOCOL_VERSION,
  type ClientCommandIntent,
  type ClientMessage,
  type Envelope,
  type ServerMessage,
} from './messages';

// Strip ASCII control characters and collapse whitespace so UI layouts cannot break.
function sanitizeText(raw: string): string {
  // Collapse whitespace first so \n/\t turn into spaces, then strip remaining control chars.
  // eslint-disable-next-line no-control-regex
  return raw.replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

const playerNameSchema = z
  .string()
  .transform(sanitizeText)
  .pipe(z.string().min(1).max(MAX_PLAYER_NAME_LENGTH));

const chatTextSchema = z
  .string()
  .transform(sanitizeText)
  .pipe(z.string().min(1).max(MAX_CHAT_MESSAGE_LENGTH));

const roomCodeSchema = z
  .string()
  .transform((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
  .pipe(z.string().min(4).max(12));

const TERRITORY_IDS = CLASSIC_BOARD.territories.map((t) => t.id) as [TerritoryId, ...TerritoryId[]];

const territoryIdSchema = z.enum(TERRITORY_IDS);
const armyColorSchema = z.enum(ARMY_COLORS);
const botDifficultySchema = z.enum(['easy', 'normal', 'hard', 'caretaker']);
const positiveIntSchema = z.number().int().safe().min(1);
const cardIdSchema = z.string().min(1).max(64).transform(asCardId);
const playerIdSchema = z.string().min(1).max(64).transform(asPlayerId);

const partialGameRulesSchema = z
  .object({
    victoryMode: z.enum(['objective', 'domination']).optional(),
    minPlayers: z.union([z.literal(2), z.literal(3)]).optional(),
    firstRoundNoAttack: z.boolean().optional(),
    firstRoundNoFortify: z.boolean().optional(),
    occupationMax: z.enum(['diceUsed', 'allButOne']).optional(),
    continentBonusRestricted: z.boolean().optional(),
    conquerorTakesCards: z.boolean().optional(),
    fortifyMode: z.literal('adjacentOnce').optional(),
    occupiedArmiesCanFortify: z.boolean().optional(),
    allowReinforceUndo: z.boolean().optional(),
    turnTimeLimitSec: z.number().int().min(15).max(600).nullable().optional(),
  })
  .strict();

export const clientCommandIntentSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('PlaceArmies'),
      territoryId: territoryIdSchema,
      amount: positiveIntSchema,
    })
    .strict(),
  z.object({ type: z.literal('UndoPlaceArmies') }).strict(),
  z
    .object({
      type: z.literal('TradeCards'),
      cardIds: z.array(cardIdSchema).length(3),
    })
    .strict(),
  z
    .object({
      type: z.literal('Attack'),
      from: territoryIdSchema,
      to: territoryIdSchema,
      diceCount: z.number().int().min(1).max(3),
    })
    .strict(),
  z
    .object({
      type: z.literal('Occupy'),
      amount: positiveIntSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('Fortify'),
      from: territoryIdSchema,
      to: territoryIdSchema,
      amount: positiveIntSchema,
    })
    .strict(),
  z.object({ type: z.literal('EndPhase') }).strict(),
  z.object({ type: z.literal('Surrender') }).strict(),
]);

export const clientMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('hello'),
      roomCode: roomCodeSchema,
      sessionToken: z.string().min(16).max(128),
      name: playerNameSchema,
      preferredColor: armyColorSchema,
      spectate: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('lobby.setReady'),
      ready: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal('lobby.updateName'),
      name: playerNameSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('lobby.selectColor'),
      color: armyColorSchema,
    })
    .strict(),
  z.object({ type: z.literal('lobby.openEmpireSelect') }).strict(),
  z.object({ type: z.literal('lobby.backToGathering') }).strict(),
  z
    .object({
      type: z.literal('lobby.updateRules'),
      rules: partialGameRulesSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('lobby.addBot'),
      difficulty: botDifficultySchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('lobby.removeBot'),
      botId: playerIdSchema,
    })
    .strict(),
  z.object({ type: z.literal('lobby.start') }).strict(),
  z
    .object({
      type: z.literal('command'),
      seq: positiveIntSchema,
      command: clientCommandIntentSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('chat'),
      text: chatTextSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('sync.request'),
      sinceVersion: z.number().int().safe().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('ping'),
      t: z.number().finite(),
    })
    .strict(),
]);

const envelopeBaseSchema = z.object({
  v: z.number().int(),
  type: z.string(),
  payload: z.unknown(),
});

export interface ProtocolError {
  readonly code: 'INVALID_ENVELOPE' | 'PROTOCOL_MISMATCH' | 'INVALID_PAYLOAD';
  readonly message: string;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<GameRules> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<GameRules>;
}

// SEC-04: Validate every incoming message strictly before passing it to the authority.
export function parseClientEnvelope(raw: unknown): Result<ClientMessage, ProtocolError> {
  const env = envelopeBaseSchema.safeParse(raw);
  if (!env.success) {
    return err({ code: 'INVALID_ENVELOPE', message: 'Envelope de mensagem inválido.' });
  }
  if (env.data.v !== PROTOCOL_VERSION) {
    return err({
      code: 'PROTOCOL_MISMATCH',
      message: `Versão de protocolo incompatível (${env.data.v} ≠ ${PROTOCOL_VERSION}).`,
    });
  }
  const parsed = clientMessageSchema.safeParse(env.data.payload);
  if (!parsed.success || parsed.data.type !== env.data.type) {
    return err({ code: 'INVALID_PAYLOAD', message: 'Payload de mensagem inválido.' });
  }

  const msg = parsed.data;
  if (msg.type === 'hello') {
    return ok(
      msg.spectate === undefined
        ? {
            type: 'hello',
            roomCode: msg.roomCode,
            sessionToken: msg.sessionToken,
            name: msg.name,
            preferredColor: msg.preferredColor,
          }
        : {
            type: 'hello',
            roomCode: msg.roomCode,
            sessionToken: msg.sessionToken,
            name: msg.name,
            preferredColor: msg.preferredColor,
            spectate: msg.spectate,
          }
    );
  }
  if (msg.type === 'lobby.updateRules') {
    return ok({ type: 'lobby.updateRules', rules: stripUndefined(msg.rules) });
  }
  if (msg.type === 'lobby.addBot') {
    return ok(
      msg.difficulty === undefined
        ? { type: 'lobby.addBot' }
        : { type: 'lobby.addBot', difficulty: msg.difficulty }
    );
  }
  if (msg.type === 'command') {
    return ok({
      type: 'command',
      seq: msg.seq,
      command: msg.command as ClientCommandIntent,
    });
  }
  return ok(msg);
}

const serverMessageTypes = new Set<string>([
  'welcome',
  'lobby.state',
  'game.snapshot',
  'game.events',
  'command.rejected',
  'chat.message',
  'presence',
  'pong',
  'error',
]);

export function parseServerEnvelope(raw: unknown): Result<ServerMessage, ProtocolError> {
  const env = envelopeBaseSchema.safeParse(raw);
  if (!env.success) {
    return err({ code: 'INVALID_ENVELOPE', message: 'Envelope do servidor inválido.' });
  }
  if (env.data.v !== PROTOCOL_VERSION) {
    return err({
      code: 'PROTOCOL_MISMATCH',
      message: `Versão de protocolo incompatível (${env.data.v} ≠ ${PROTOCOL_VERSION}).`,
    });
  }
  const payload = env.data.payload;
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('type' in payload) ||
    typeof (payload as { type: unknown }).type !== 'string' ||
    (payload as { type: string }).type !== env.data.type ||
    !serverMessageTypes.has(env.data.type)
  ) {
    return err({ code: 'INVALID_PAYLOAD', message: 'Mensagem do servidor inválida.' });
  }
  return ok(payload as ServerMessage);
}

export function wrapEnvelope<T extends { readonly type: string }>(message: T): Envelope<T> {
  return {
    v: PROTOCOL_VERSION,
    type: message.type,
    payload: message,
  };
}

