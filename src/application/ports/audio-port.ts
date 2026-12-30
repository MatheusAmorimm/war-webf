export type SoundEffect =
  | 'click'
  | 'dice'
  | 'cannon'
  | 'attackWin'
  | 'attackLose'
  | 'warDrums'
  | 'conquest'
  | 'turn'
  | 'victory'
  | 'defeat'
  | 'error'
  | 'phaseReinforce'
  | 'phaseAttack'
  | 'phaseFortify';

export type MusicTrack = 'none' | 'ambient' | 'attack';

export interface AudioPort {
  play(effect: SoundEffect): void;
  setMusicTrack(track: MusicTrack): void;
  setMusicVolume(volume: number): void;
  getMusicVolume(): number;
  setSfxVolume(volume: number): void;
  getSfxVolume(): number;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}
