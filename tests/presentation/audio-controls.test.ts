import { describe, expect, it } from 'vitest';
import { WebAudioAdapter } from '@/infrastructure/audio/web-audio';

describe('WebAudioAdapter volume and mute controls', () => {
  it('clamps SFX and music volumes between 0 and 1', () => {
    const audio = new WebAudioAdapter();

    audio.setSfxVolume(0.42);
    expect(audio.getSfxVolume()).toBeCloseTo(0.42);
    audio.setSfxVolume(2.5);
    expect(audio.getSfxVolume()).toBe(1);
    audio.setSfxVolume(-0.3);
    expect(audio.getSfxVolume()).toBe(0);
    audio.setSfxVolume(Number.NaN);
    expect(audio.getSfxVolume()).toBe(0);

    audio.setMusicVolume(0.65);
    expect(audio.getMusicVolume()).toBeCloseTo(0.65);
    audio.setMusicVolume(1.8);
    expect(audio.getMusicVolume()).toBe(1);
    audio.setMusicVolume(-1);
    expect(audio.getMusicVolume()).toBe(0);
  });

  it('preserves stored SFX and music volumes while toggling mute', () => {
    const audio = new WebAudioAdapter();
    audio.setSfxVolume(0.55);
    audio.setMusicVolume(0.35);

    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    expect(audio.getSfxVolume()).toBeCloseTo(0.55);
    expect(audio.getMusicVolume()).toBeCloseTo(0.35);

    audio.setMuted(false);
    expect(audio.isMuted()).toBe(false);
    expect(audio.getSfxVolume()).toBeCloseTo(0.55);
    expect(audio.getMusicVolume()).toBeCloseTo(0.35);
  });
});

