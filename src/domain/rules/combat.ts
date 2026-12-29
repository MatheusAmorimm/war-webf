import type { GameRules } from '@/domain/model/rules';
import type { RngPort } from '@/domain/ports';

export const MAX_ATTACK_DICE = 3;
export const MAX_DEFENSE_DICE = 3;
const MIN_DIE_VALUE = 1;
const MAX_DIE_VALUE = 6;

export interface DiceRollResult {
  readonly attackerRolls: readonly number[];
  readonly defenderRolls: readonly number[];
  readonly attackerLosses: number;
  readonly defenderLosses: number;
}

function rollDescending(count: number, rng: RngPort): number[] {
  const rolls: number[] = [];
  for (let i = 0; i < count; i++) {
    rolls.push(rng.nextInt(MIN_DIE_VALUE, MAX_DIE_VALUE));
  }
  return rolls.sort((a, b) => b - a);
}

// RN-31, RN-32, RN-33, RN-37: Compare sorted dice pairs; ties favor defense.
export function resolveDiceRoll(
  attackerDiceCount: number,
  defenderDiceCount: number,
  rng: RngPort
): DiceRollResult {
  const attackerRolls = rollDescending(attackerDiceCount, rng);
  const defenderRolls = rollDescending(defenderDiceCount, rng);
  const comparisons = Math.min(attackerRolls.length, defenderRolls.length);

  let attackerLosses = 0;
  let defenderLosses = 0;
  for (let i = 0; i < comparisons; i++) {
    const atk = attackerRolls[i] as number;
    const def = defenderRolls[i] as number;
    if (atk > def) {
      defenderLosses++;
    } else {
      attackerLosses++;
    }
  }

  return { attackerRolls, defenderRolls, attackerLosses, defenderLosses };
}

// RN-34: After conquest, move at least 1 and at most diceUsed (<= 3) by default, or all-but-one variant.
export function computeOccupationBounds(
  attackerArmiesAfterRoll: number,
  diceUsed: number,
  rules: GameRules
): { readonly min: number; readonly max: number } {
  const maxByOrigin = Math.max(1, attackerArmiesAfterRoll - 1);
  const max =
    rules.occupationMax === 'diceUsed' ? Math.min(diceUsed, maxByOrigin) : maxByOrigin;
  return { min: 1, max };
}

