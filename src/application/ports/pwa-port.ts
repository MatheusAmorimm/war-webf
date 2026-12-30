export interface PwaInstallState {
  readonly installed: boolean;
  readonly canNativePrompt: boolean;
  readonly isIos: boolean;
  readonly isMobile: boolean;
}

export type PwaInstallOutcome = 'accepted' | 'dismissed' | 'ios-guide' | 'manual-guide';

export interface PwaPort {
  getState(): PwaInstallState;
  subscribe(listener: (state: PwaInstallState) => void): () => void;
  promptInstall(): Promise<PwaInstallOutcome>;
  requestLandscapeLock(): Promise<void>;
}

