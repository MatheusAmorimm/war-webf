import { describe, expect, it } from 'vitest';
import type { PlayerView } from '@/application/protocol/messages';
import { toPlayerView } from '@/application/session/player-view';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { PlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import {
  isCombatCloseBlocked,
  shouldAutoCloseCombat,
} from '@/presentation/components/modals';

const P1 = 'p_1' as PlayerId;
const P2 = 'p_2' as PlayerId;

function createSampleView(): PlayerView {
  const created = createGame(
    {
      players: [
        { id: P1, name: 'Ana', color: 'blue', kind: 'human' },
        { id: P2, name: 'Beto', color: 'red', kind: 'human' },
      ],
    },
    new SeededRng(42),
    CLASSIC_BOARD_INDEX
  );
  if (!created.ok) {
    throw new Error(`Unexpected setup error: ${created.error.code}`);
  }
  return toPlayerView(created.value.state, P1, null, null);
}

describe('Combat modal guards', () => {
  it('isCombatCloseBlocked only blocks closing during connected active pendingOccupation in attack phase', () => {
    const base = createSampleView();
    const withPending: PlayerView = {
      ...base,
      phase: 'attack',
      pendingOccupation: {
        from: 'brasil',
        to: 'argentina',
        min: 1,
        max: 3,
      },
    };

    expect(
      isCombatCloseBlocked({
        activeModal: 'combat',
        isMyTurn: true,
        isConnected: true,
        view: withPending,
      })
    ).toBe(true);

    // Must allow closing when disconnected so user is never trapped.
    expect(
      isCombatCloseBlocked({
        activeModal: 'combat',
        isMyTurn: true,
        isConnected: false,
        view: withPending,
      })
    ).toBe(false);

    // Must allow closing when turn expired / no longer my turn.
    expect(
      isCombatCloseBlocked({
        activeModal: 'combat',
        isMyTurn: false,
        isConnected: true,
        view: withPending,
      })
    ).toBe(false);

    // Must allow closing if phase left attack.
    expect(
      isCombatCloseBlocked({
        activeModal: 'combat',
        isMyTurn: true,
        isConnected: true,
        view: { ...withPending, phase: 'fortify' },
      })
    ).toBe(false);

    // Must allow closing when no pendingOccupation or not combat modal.
    expect(
      isCombatCloseBlocked({
        activeModal: 'combat',
        isMyTurn: true,
        isConnected: true,
        view: { ...base, phase: 'attack', pendingOccupation: null },
      })
    ).toBe(false);
    expect(
      isCombatCloseBlocked({
        activeModal: 'cards',
        isMyTurn: true,
        isConnected: true,
        view: withPending,
      })
    ).toBe(false);
  });

  it('shouldAutoCloseCombat detects stale turn, phase, and ownership changes while respecting dice roll', () => {
    const base = createSampleView();
    const p1Territories = Object.entries(base.territories).filter(([, t]) => t.ownerId === P1);
    const p2Territories = Object.entries(base.territories).filter(([, t]) => t.ownerId === P2);
    const fromId = p1Territories[0]![0] as keyof PlayerView['territories'];
    const toId = p2Territories[0]![0] as keyof PlayerView['territories'];

    const attackView: PlayerView = {
      ...base,
      phase: 'attack',
      pendingOccupation: null,
    };

    // Ongoing valid combat stays open.
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: attackView,
        viewerId: P1,
        isMyTurn: true,
        isRollingDice: false,
      })
    ).toBe(false);

    // Never auto-close during dice animation.
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: { ...attackView, phase: 'fortify' },
        viewerId: P1,
        isMyTurn: false,
        isRollingDice: true,
      })
    ).toBe(false);

    // Auto-close when turn ends or phase leaves attack.
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: attackView,
        viewerId: P1,
        isMyTurn: false,
        isRollingDice: false,
      })
    ).toBe(true);
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: { ...attackView, phase: 'fortify' },
        viewerId: P1,
        isMyTurn: true,
        isRollingDice: false,
      })
    ).toBe(true);

    // Auto-close once target territory is conquered and pendingOccupation is cleared.
    const conqueredView: PlayerView = {
      ...attackView,
      territories: {
        ...attackView.territories,
        [toId]: { ...attackView.territories[toId], ownerId: P1 },
      },
    };
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: conqueredView,
        viewerId: P1,
        isMyTurn: true,
        isRollingDice: false,
      })
    ).toBe(true);

    // Keep open while pendingOccupation awaits confirmation on the conquered target.
    expect(
      shouldAutoCloseCombat({
        ctx: { from: fromId, to: toId },
        view: {
          ...conqueredView,
          pendingOccupation: { from: fromId, to: toId, min: 1, max: 3 },
        },
        viewerId: P1,
        isMyTurn: true,
        isRollingDice: false,
      })
    ).toBe(false);
  });
});
