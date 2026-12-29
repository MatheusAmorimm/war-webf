export type RuleViolationCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER_ID'
  | 'INVALID_PLAYER_COLOR'
  | 'DUPLICATE_PLAYER_COLOR'
  | 'GAME_OVER'
  | 'NOT_YOUR_TURN'
  | 'WRONG_PHASE'
  | 'OCCUPATION_PENDING'
  | 'NO_OCCUPATION_PENDING'
  | 'FIRST_ROUND_RESTRICTED'
  | 'MUST_TRADE_CARDS'
  | 'INVALID_CARD_SET'
  | 'CARD_NOT_IN_HAND'
  | 'INVALID_TERRITORY'
  | 'NOT_TERRITORY_OWNER'
  | 'TARGET_IS_OWN_TERRITORY'
  | 'NOT_ADJACENT'
  | 'NO_CONNECTED_PATH'
  | 'NOT_ENOUGH_ARMIES'
  | 'NOT_ENOUGH_REINFORCEMENTS'
  | 'NOTHING_TO_UNDO'
  | 'UNDO_DISABLED'
  | 'INVALID_AMOUNT'
  | 'INVALID_DICE_COUNT'
  | 'REINFORCEMENTS_REMAINING'
  | 'PLAYER_ALREADY_ELIMINATED';

export interface RuleViolation {
  readonly code: RuleViolationCode;
  readonly rule: string;
  readonly details?: string;
}

export function violation(
  code: RuleViolationCode,
  rule: string,
  details?: string
): RuleViolation {
  return details === undefined ? { code, rule } : { code, rule, details };
}

