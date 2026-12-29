export type PlayerId = string & { readonly __brand: 'PlayerId' };
export type CardId = string & { readonly __brand: 'CardId' };
export type ObjectiveId = string & { readonly __brand: 'ObjectiveId' };

export function asPlayerId(raw: string): PlayerId {
  return raw as PlayerId;
}

export function asCardId(raw: string): CardId {
  return raw as CardId;
}

export function asObjectiveId(raw: string): ObjectiveId {
  return raw as ObjectiveId;
}

