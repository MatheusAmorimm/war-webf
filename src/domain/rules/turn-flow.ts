import type { PlayerState } from '@/domain/model/entities';
import type { GameRules } from '@/domain/model/rules';

// RN-12: Find next alive player index and indicate whether a new round began.
export function findNextAlivePlayerIndex(
  players: readonly PlayerState[],
  currentIndex: number
): { readonly nextIndex: number; readonly wrappedRound: boolean } {
  let nextIndex = currentIndex;
  let wrappedRound = false;

  for (let step = 0; step < players.length; step++) {
    nextIndex = (nextIndex + 1) % players.length;
    if (nextIndex === 0) {
      wrappedRound = true;
    }
    if (players[nextIndex]?.alive) {
      return { nextIndex, wrappedRound };
    }
  }

  return { nextIndex: currentIndex, wrappedRound: false };
}

// RN-11: Round 1 restrictions configured by GameRules.
export function isAttackBlockedByRound(round: number, rules: GameRules): boolean {
  return round === 1 && rules.firstRoundNoAttack;
}

export function isFortifyBlockedByRound(round: number, rules: GameRules): boolean {
  return round === 1 && rules.firstRoundNoFortify;
}

