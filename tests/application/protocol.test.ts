import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@/application/protocol/messages';
import { parseClientEnvelope, parseServerEnvelope, wrapEnvelope } from '@/application/protocol/schemas';

describe('Protocol schemas (SEC-01, SEC-04)', () => {
  it('accepts valid wrapped client commands and rejects unknown fields like actorId', () => {
    const valid = wrapEnvelope({
      type: 'command',
      seq: 1,
      command: { type: 'PlaceArmies', territoryId: 'brasil', amount: 2 },
    });
    const parsedValid = parseClientEnvelope(valid);
    expect(parsedValid.ok).toBe(true);

    // SEC-01: Forged actorId in payload must be rejected by strict schema.
    const forged = {
      v: PROTOCOL_VERSION,
      type: 'command',
      payload: {
        type: 'command',
        seq: 1,
        command: { type: 'PlaceArmies', territoryId: 'brasil', amount: 2, actorId: 'other' },
      },
    };
    expect(parseClientEnvelope(forged).ok).toBe(false);
  });

  it('rejects protocol version mismatches, malformed envelopes, invalid territories, negative amounts, and oversized chat', () => {
    expect(parseClientEnvelope(null).ok).toBe(false);
    expect(parseClientEnvelope({ v: 999, type: 'ping', payload: { type: 'ping', t: 1 } }).ok).toBe(false);

    const badTerritory = wrapEnvelope({
      type: 'command',
      seq: 1,
      command: { type: 'PlaceArmies', territoryId: 'atlantida', amount: 1 },
    });
    expect(parseClientEnvelope(badTerritory).ok).toBe(false);

    const negativeAmount = wrapEnvelope({
      type: 'command',
      seq: 1,
      command: { type: 'PlaceArmies', territoryId: 'brasil', amount: -5 },
    });
    expect(parseClientEnvelope(negativeAmount).ok).toBe(false);

    const longChat = wrapEnvelope({
      type: 'chat',
      text: 'a'.repeat(121),
    });
    expect(parseClientEnvelope(longChat).ok).toBe(false);

    const emptyChat = wrapEnvelope({
      type: 'chat',
      text: '   ',
    });
    expect(parseClientEnvelope(emptyChat).ok).toBe(false);

    const badTypeMismatch = {
      v: PROTOCOL_VERSION,
      type: 'ping',
      payload: { type: 'chat', text: 'oi' },
    };
    expect(parseClientEnvelope(badTypeMismatch).ok).toBe(false);

    // Name length limits & control char sanitization.
    const longName = wrapEnvelope({ type: 'lobby.updateName', name: 'X'.repeat(17) });
    expect(parseClientEnvelope(longName).ok).toBe(false);

    const sanitizedName = wrapEnvelope({ type: 'lobby.updateName', name: '  Ana\n\tSilva  ' });
    const parsedName = parseClientEnvelope(sanitizedName);
    expect(parsedName.ok).toBe(true);
    if (parsedName.ok && parsedName.value.type === 'lobby.updateName') {
      expect(parsedName.value.name).toBe('Ana Silva');
    }

    const legacyFortifyRule = wrapEnvelope({
      type: 'lobby.updateRules',
      rules: { fortifyMode: 'connectedPath' },
    });
    expect(parseClientEnvelope(legacyFortifyRule).ok).toBe(false);

    expect(parseClientEnvelope(wrapEnvelope({ type: 'lobby.selectColor', color: 'purple' })).ok).toBe(true);
    expect(parseClientEnvelope(wrapEnvelope({ type: 'lobby.openEmpireSelect' })).ok).toBe(true);
    expect(parseClientEnvelope(wrapEnvelope({ type: 'lobby.backToGathering' })).ok).toBe(true);

    // RN-57 / SEC-01: Surrender command allowed without actorId, rejected with forged actorId.
    expect(
      parseClientEnvelope(
        wrapEnvelope({ type: 'command', seq: 2, command: { type: 'Surrender' } })
      ).ok
    ).toBe(true);
    expect(
      parseClientEnvelope({
        v: PROTOCOL_VERSION,
        type: 'command',
        payload: {
          type: 'command',
          seq: 2,
          command: { type: 'Surrender', actorId: 'p2' },
        },
      }).ok
    ).toBe(false);
  });

  it('validates server envelopes safely', () => {
    const okMsg = wrapEnvelope({ type: 'pong', t: 123 });
    expect(parseServerEnvelope(okMsg).ok).toBe(true);
    expect(parseServerEnvelope({ v: 2, type: 'pong', payload: { type: 'pong', t: 1 } }).ok).toBe(false);
    expect(parseServerEnvelope({ v: PROTOCOL_VERSION, type: 'unknown', payload: { type: 'unknown' } }).ok).toBe(false);
  });
});

