export interface UpdateGuardHandlers {
  readonly isLocked: () => boolean;
  readonly onUpdateDeferred: () => void;
  readonly onUpdateReady: () => void;
}

export interface UpdateGuardPort {
  start(handlers: UpdateGuardHandlers): void;
  notifyLockStateChanged(): void;
  hasPendingUpdate(): boolean;
  applyUpdateNow(): boolean;
  dispose(): void;
}

