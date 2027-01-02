import type { AudioPort, MusicTrack, SoundEffect } from '@/application/ports/audio-port';

type AttackSampleKey = 'attackWin' | 'attackLose';
type ActiveMusicKey = Exclude<MusicTrack, 'none'>;

const ATTACK_SOUND_URLS: Readonly<Record<AttackSampleKey, string>> = {
  attackWin: '/audios/tiro_quando_ganha.mp3',
  attackLose: '/audios/tiro_quando_perde.mp3',
};

const MUSIC_TRACK_URLS: Readonly<Record<ActiveMusicKey, string>> = {
  ambient: '/audios/som_de_fundo.mp3',
  attack: '/audios/som_de_fundo_fase_ataque.mp3',
};

const MUSIC_BASE_VOLUME: Readonly<Record<ActiveMusicKey, number>> = {
  ambient: 0.34,
  attack: 0.44,
};

const CROSSFADE_DURATION_MS = 850;
const CROSSFADE_STEP_MS = 40;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

// Synthesizes UI/war SFX via Web Audio API, plays MP3 attack shots, and crossfades streaming music tracks.
export class WebAudioAdapter implements AudioPort {
  private muted = false;
  private musicVolume = 0.7;
  private sfxVolume = 0.85;
  private desiredTrack: MusicTrack = 'none';
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly decodedBuffers = new Map<AttackSampleKey, AudioBuffer>();
  private readonly loadingBuffers = new Set<AttackSampleKey>();

  private readonly musicElements: Partial<Record<ActiveMusicKey, HTMLAudioElement>> = {};
  private crossfadeTimer: number | null = null;
  private unlockBound = false;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        this.ctx = new AudioCtor();
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.muted ? 0 : this.sfxVolume;
        this.sfxGain.connect(this.ctx.destination);
        this.preloadSample('attackWin');
        this.preloadSample('attackLose');
      }
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getSfxDestination(ctx: AudioContext): AudioNode {
    if (!this.sfxGain) {
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : this.sfxVolume;
      this.sfxGain.connect(ctx.destination);
    }
    return this.sfxGain;
  }

  private getMusicElement(key: ActiveMusicKey): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio !== 'function') return null;
    let elem = this.musicElements[key];
    if (!elem) {
      elem = new Audio(MUSIC_TRACK_URLS[key]);
      elem.loop = true;
      elem.preload = 'auto';
      elem.volume = 0;
      this.musicElements[key] = elem;
    }
    return elem;
  }

  private getEffectiveMusicTarget(key: ActiveMusicKey): number {
    if (this.muted || this.desiredTrack !== key) return 0;
    return MUSIC_BASE_VOLUME[key] * this.musicVolume;
  }

  private preloadSample(key: AttackSampleKey): void {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    if (this.decodedBuffers.has(key) || this.loadingBuffers.has(key)) return;
    const ctx = this.ctx;
    if (!ctx) return;

    this.loadingBuffers.add(key);
    void fetch(ATTACK_SOUND_URLS[key])
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.decodedBuffers.set(key, decoded);
      })
      .catch(() => {
        // Ignore network/decode failures (fallback uses HTMLAudioElement or synthesized cannon).
      })
      .finally(() => {
        this.loadingBuffers.delete(key);
      });
  }

  private playSample(key: AttackSampleKey, ctx: AudioContext): void {
    const buffer = this.decodedBuffers.get(key);
    if (buffer) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = 0.78;
      source.connect(gain);
      gain.connect(this.getSfxDestination(ctx));
      source.start(0);
      return;
    }

    this.preloadSample(key);
    if (typeof Audio === 'function') {
      const audio = new Audio(ATTACK_SOUND_URLS[key]);
      audio.volume = clamp01(0.78 * this.sfxVolume);
      void audio.play().catch(() => {
        this.playCannonBlast(ctx, ctx.currentTime);
      });
      return;
    }
    this.playCannonBlast(ctx, ctx.currentTime);
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  setMusicVolume(volume: number): void {
    this.musicVolume = clamp01(volume);
    if (this.muted || this.desiredTrack === 'none') return;
    this.clearCrossfade();

    const ambient = this.getMusicElement('ambient');
    const attack = this.getMusicElement('attack');
    if (ambient) {
      const target = this.getEffectiveMusicTarget('ambient');
      ambient.volume = target;
      if (target <= 0 && !ambient.paused) ambient.pause();
      else if (target > 0 && ambient.paused) {
        void ambient.play().catch(() => this.attachAutoplayUnlock());
      }
    }
    if (attack) {
      const target = this.getEffectiveMusicTarget('attack');
      attack.volume = target;
      if (target <= 0 && !attack.paused) attack.pause();
      else if (target > 0 && attack.paused) {
        void attack.play().catch(() => this.attachAutoplayUnlock());
      }
    }
  }

  getMusicVolume(): number {
    return this.musicVolume;
  }

  private applySfxGain(): void {
    if (!this.sfxGain) return;
    const target = this.muted ? 0 : this.sfxVolume;
    if (this.ctx) {
      this.sfxGain.gain.setValueAtTime(target, this.ctx.currentTime);
    }
    this.sfxGain.gain.value = target;
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = clamp01(volume);
    this.applySfxGain();
  }

  getSfxVolume(): number {
    return this.sfxVolume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applySfxGain();
    if (muted) {
      this.clearCrossfade();
      this.stopAllMusicImmediately();
    } else if (this.desiredTrack !== 'none') {
      this.applyMusicCrossfade(this.desiredTrack);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicTrack(track: MusicTrack): void {
    if (track === this.desiredTrack) return;
    this.desiredTrack = track;

    if (this.muted || track === 'none') {
      this.clearCrossfade();
      this.stopAllMusicImmediately();
      return;
    }
    this.applyMusicCrossfade(track);
  }

  private clearCrossfade(): void {
    if (this.crossfadeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
  }

  private stopAllMusicImmediately(): void {
    for (const key of ['ambient', 'attack'] as const) {
      const elem = this.musicElements[key];
      if (elem) {
        elem.volume = 0;
        elem.pause();
      }
    }
  }

  private attachAutoplayUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const onGesture = () => {
      this.unlockBound = false;
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      if (!this.muted && this.desiredTrack !== 'none') {
        this.applyMusicCrossfade(this.desiredTrack);
      }
    };
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
  }

  private applyMusicCrossfade(targetTrack: MusicTrack): void {
    if (typeof window === 'undefined') return;
    this.clearCrossfade();

    const ambient = this.getMusicElement('ambient');
    const attack = this.getMusicElement('attack');
    if (!ambient || !attack) return;

    const targetAmb = targetTrack === 'ambient' ? MUSIC_BASE_VOLUME.ambient * this.musicVolume : 0;
    const targetAtk = targetTrack === 'attack' ? MUSIC_BASE_VOLUME.attack * this.musicVolume : 0;

    if (targetAmb > 0 && ambient.paused) {
      void ambient.play().catch(() => this.attachAutoplayUnlock());
    }
    if (targetAtk > 0 && attack.paused) {
      void attack.play().catch(() => this.attachAutoplayUnlock());
    }

    const startAmb = ambient.volume;
    const startAtk = attack.volume;
    const steps = Math.max(1, Math.round(CROSSFADE_DURATION_MS / CROSSFADE_STEP_MS));
    let current = 0;

    this.crossfadeTimer = window.setInterval(() => {
      current++;
      const t = Math.min(1, current / steps);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      ambient.volume = clamp01(startAmb + (targetAmb - startAmb) * eased);
      attack.volume = clamp01(startAtk + (targetAtk - startAtk) * eased);

      if (t >= 1) {
        this.clearCrossfade();
        if (targetAmb === 0 && !ambient.paused) ambient.pause();
        if (targetAtk === 0 && !attack.paused) attack.pause();
      }
    }, CROSSFADE_STEP_MS);
  }

  private playTone(
    ctx: AudioContext,
    type: OscillatorType,
    startTime: number,
    startFreq: number,
    endFreq: number,
    volume: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.getSfxDestination(ctx));
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    startTime: number,
    startCutoff: number,
    endCutoff: number,
    volume: number,
    duration: number,
    filterType: BiquadFilterType = 'lowpass'
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startCutoff, startTime);
    if (endCutoff !== startCutoff) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, endCutoff), startTime + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDestination(ctx));
    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }

  private playDrumHit(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    volume: number,
    duration: number
  ): void {
    this.playTone(ctx, 'sine', startTime, startFreq, Math.max(28, startFreq * 0.58), volume, duration);
    this.playFilteredNoise(ctx, startTime, 320, 120, volume * 0.4, duration * 0.45);
  }

  private playCannonBlast(ctx: AudioContext, now: number): void {
    this.playTone(ctx, 'sine', now, 110, 32, 0.24, 0.34);
    this.playFilteredNoise(ctx, now, 420, 75, 0.22, 0.42);
    this.playFilteredNoise(ctx, now + 0.02, 1600, 520, 0.08, 0.14, 'bandpass');
    this.playFilteredNoise(ctx, now + 0.11, 2200, 900, 0.05, 0.06, 'bandpass');
    this.playFilteredNoise(ctx, now + 0.17, 1900, 800, 0.04, 0.05, 'bandpass');
  }

  private playWarDrumsHorn(ctx: AudioContext, now: number): void {
    this.playDrumHit(ctx, now, 72, 0.16, 0.24);
    this.playDrumHit(ctx, now + 0.16, 66, 0.14, 0.22);
    this.playDrumHit(ctx, now + 0.3, 82, 0.18, 0.32);

    this.playTone(ctx, 'sawtooth', now + 0.06, 146.83, 146.83, 0.036, 0.46);
    this.playTone(ctx, 'sawtooth', now + 0.06, 220.0, 220.0, 0.028, 0.46);
    this.playFilteredNoise(ctx, now + 0.06, 650, 260, 0.02, 0.38, 'bandpass');
  }

  play(effect: SoundEffect): void {
    if (this.muted || this.sfxVolume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    switch (effect) {
      case 'click':
        this.playTone(ctx, 'triangle', now, 520, 280, 0.11, 0.065);
        break;

      case 'dice':
        this.playFilteredNoise(ctx, now, 1800, 620, 0.1, 0.08, 'bandpass');
        this.playTone(ctx, 'square', now + 0.04, 240, 170, 0.045, 0.05);
        this.playFilteredNoise(ctx, now + 0.14, 2100, 740, 0.085, 0.07, 'bandpass');
        this.playTone(ctx, 'square', now + 0.26, 210, 155, 0.045, 0.05);
        this.playFilteredNoise(ctx, now + 0.41, 1650, 560, 0.07, 0.065, 'bandpass');
        this.playFilteredNoise(ctx, now + 0.62, 1400, 480, 0.05, 0.06, 'bandpass');
        break;

      case 'cannon':
        this.playCannonBlast(ctx, now);
        break;

      case 'attackWin':
      case 'attackLose':
        this.playSample(effect, ctx);
        break;

      case 'warDrums':
      case 'phaseAttack':
        this.playWarDrumsHorn(ctx, now);
        break;

      case 'phaseReinforce':
        this.playTone(ctx, 'triangle', now, 330, 392, 0.085, 0.13);
        this.playTone(ctx, 'triangle', now + 0.11, 440, 523.25, 0.09, 0.18);
        break;

      case 'phaseFortify':
        this.playTone(ctx, 'sine', now, 360, 540, 0.08, 0.18);
        this.playTone(ctx, 'triangle', now + 0.09, 540, 620, 0.055, 0.16);
        break;

      case 'conquest':
        this.playDrumHit(ctx, now, 78, 0.14, 0.2);
        this.playTone(ctx, 'sawtooth', now + 0.02, 293.66, 293.66, 0.05, 0.16);
        this.playTone(ctx, 'sawtooth', now + 0.12, 392.0, 392.0, 0.055, 0.18);
        this.playTone(ctx, 'sawtooth', now + 0.22, 523.25, 523.25, 0.065, 0.3);
        break;

      case 'victory':
        this.playDrumHit(ctx, now, 82, 0.16, 0.25);
        this.playTone(ctx, 'sawtooth', now + 0.02, 392.0, 392.0, 0.06, 0.2);
        this.playTone(ctx, 'sawtooth', now + 0.15, 523.25, 523.25, 0.065, 0.22);
        this.playTone(ctx, 'sawtooth', now + 0.28, 659.25, 659.25, 0.07, 0.28);
        this.playTone(ctx, 'triangle', now + 0.42, 783.99, 783.99, 0.09, 0.55);
        break;

      case 'defeat':
        this.playDrumHit(ctx, now, 64, 0.18, 0.35);
        this.playTone(ctx, 'sawtooth', now + 0.04, 293.66, 293.66, 0.065, 0.26);
        this.playTone(ctx, 'sawtooth', now + 0.24, 261.63, 261.63, 0.06, 0.28);
        this.playTone(ctx, 'sawtooth', now + 0.46, 220.0, 220.0, 0.055, 0.32);
        this.playTone(ctx, 'triangle', now + 0.7, 174.61, 164.81, 0.085, 0.65);
        break;

      case 'turn':
        // Prominent 3-note brass/chime fanfare + kettle drum so players instantly hear their turn.
        this.playDrumHit(ctx, now, 110, 0.16, 0.22);
        this.playTone(ctx, 'triangle', now, 587.33, 587.33, 0.18, 0.16);
        this.playTone(ctx, 'triangle', now + 0.11, 739.99, 739.99, 0.19, 0.18);
        this.playTone(ctx, 'triangle', now + 0.22, 880.0, 880.0, 0.22, 0.34);
        this.playTone(ctx, 'sine', now + 0.22, 440.0, 440.0, 0.12, 0.34);
        break;

      case 'error':
        this.playTone(ctx, 'triangle', now, 210, 140, 0.09, 0.13);
        break;
    }
  }
}
