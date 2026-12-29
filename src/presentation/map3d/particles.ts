import * as THREE from 'three';
import type { BoardGeoData } from '@/presentation/map/geo-types';

export interface AmbientParticlesLayer {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
  readonly update: (elapsedSec: number) => void;
}

interface ActiveBurst {
  readonly points: THREE.Points;
  readonly geo: THREE.BufferGeometry;
  readonly mat: THREE.PointsMaterial;
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly gravity: number;
  readonly baseOpacity: number;
  readonly startSize: number;
  readonly endSize: number;
  readonly count: number;
}

function createSoftParticleTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

// Subtle sunlit dust motes animated 100% on the GPU (zero per-frame CPU loop or buffer re-upload).
export function buildAmbientParticlesLayer(bounds: BoardGeoData['bounds']): AmbientParticlesLayer {
  const group = new THREE.Group();
  const count = 90;
  const rng = seededRand(8842);

  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);

  const padX = 4;
  const padZ = 3;
  const spanX = bounds.width + padX * 2;
  const spanZ = bounds.height + padZ * 2;

  for (let i = 0; i < count; i++) {
    positions[i * 3] = bounds.minX - padX + rng() * spanX;
    positions[i * 3 + 1] = 2.5 + rng() * 11;
    positions[i * 3 + 2] = bounds.minZ - padZ + rng() * spanZ;
    phases[i] = rng() * Math.PI * 2;
    speeds[i] = 0.35 + rng() * 0.55;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const tex = createSoftParticleTexture();
  const uniforms = {
    uTime: { value: 0 },
    uMap: { value: tex },
    uColor: { value: new THREE.Color('#fef3c7') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aPhase;
      attribute float aSpeed;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * aSpeed * 0.4 + aPhase) * 1.4;
        p.y += sin(uTime * aSpeed * 0.65 + aPhase * 1.7) * 0.55;
        p.z += cos(uTime * aSpeed * 0.35 + aPhase) * 1.1;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(240.0 / max(1.0, -mvPosition.z), 1.5, 9.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      void main() {
        vec4 texel = texture2D(uMap, gl_PointCoord);
        if (texel.a < 0.02) discard;
        gl_FragColor = vec4(uColor, texel.a * 0.32);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  group.add(points);

  const update = (elapsedSec: number): void => {
    uniforms.uTime.value = elapsedSec;
  };

  return {
    group,
    disposables: [geo, mat, tex],
    update,
  };
}

// One-shot particle bursts for artillery attacks, conquests, and reinforcements.
export class ParticleBurstSystem {
  private readonly parent: THREE.Group;
  private readonly texture: THREE.Texture;
  private readonly bursts: ActiveBurst[] = [];
  private seq = 1;

  constructor(parent: THREE.Group) {
    this.parent = parent;
    this.texture = createSoftParticleTexture();
  }

  private spawnBurst(options: {
    readonly origin: THREE.Vector3;
    readonly count: number;
    readonly colors: readonly string[];
    readonly speedMin: number;
    readonly speedMax: number;
    readonly upBias: number;
    readonly gravity: number;
    readonly durationMs: number;
    readonly startDelayMs: number;
    readonly startedAt: number;
    readonly startSize: number;
    readonly endSize: number;
    readonly baseOpacity: number;
    readonly additive: boolean;
  }): void {
    const rng = seededRand(this.seq++ * 7919 + Math.floor(options.startedAt));
    const positions = new Float32Array(options.count * 3);
    const velocities = new Float32Array(options.count * 3);
    const colorArr = new Float32Array(options.count * 3);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < options.count; i++) {
      positions[i * 3] = options.origin.x + (rng() - 0.5) * 0.35;
      positions[i * 3 + 1] = options.origin.y + rng() * 0.25;
      positions[i * 3 + 2] = options.origin.z + (rng() - 0.5) * 0.35;

      const angle = rng() * Math.PI * 2;
      const spd = options.speedMin + rng() * (options.speedMax - options.speedMin);
      velocities[i * 3] = Math.cos(angle) * spd;
      velocities[i * 3 + 1] = options.upBias + rng() * spd * 1.15;
      velocities[i * 3 + 2] = Math.sin(angle) * spd;

      const hex = options.colors[Math.floor(rng() * options.colors.length)] ?? '#ffffff';
      tmpColor.set(hex);
      colorArr[i * 3] = tmpColor.r;
      colorArr[i * 3 + 1] = tmpColor.g;
      colorArr[i * 3 + 2] = tmpColor.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));

    const mat = new THREE.PointsMaterial({
      size: options.startSize,
      map: this.texture,
      vertexColors: true,
      transparent: true,
      opacity: options.baseOpacity,
      depthWrite: false,
      blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geo, mat);
    points.visible = options.startDelayMs <= 0;
    points.renderOrder = 4;
    this.parent.add(points);

    this.bursts.push({
      points,
      geo,
      mat,
      positions,
      velocities,
      startedAt: options.startedAt + options.startDelayMs,
      durationMs: options.durationMs,
      gravity: options.gravity,
      baseOpacity: options.baseOpacity,
      startSize: options.startSize,
      endSize: options.endSize,
      count: options.count,
    });
  }

  spawnAttackBurst(from: THREE.Vector3, to: THREE.Vector3, now: number): void {
    // Muzzle flash sparks at attacker origin.
    this.spawnBurst({
      origin: from,
      count: 18,
      colors: ['#fde047', '#fb923c', '#f97316'],
      speedMin: 1.5,
      speedMax: 4.2,
      upBias: 1.8,
      gravity: 6.5,
      durationMs: 420,
      startDelayMs: 0,
      startedAt: now,
      startSize: 0.72,
      endSize: 0.25,
      baseOpacity: 0.92,
      additive: true,
    });

    // Delayed fiery ember explosion on impact at defender.
    this.spawnBurst({
      origin: to,
      count: 36,
      colors: ['#fef08a', '#fb923c', '#ef4444', '#f97316'],
      speedMin: 2.2,
      speedMax: 6.8,
      upBias: 3.4,
      gravity: 11.5,
      durationMs: 920,
      startDelayMs: 560,
      startedAt: now,
      startSize: 0.95,
      endSize: 0.22,
      baseOpacity: 0.98,
      additive: true,
    });

    // Expanding dark smoke plume rising after the blast.
    this.spawnBurst({
      origin: to,
      count: 14,
      colors: ['#475569', '#334155', '#64748b'],
      speedMin: 0.8,
      speedMax: 2.4,
      upBias: 2.2,
      gravity: -0.6,
      durationMs: 1150,
      startDelayMs: 600,
      startedAt: now,
      startSize: 1.2,
      endSize: 2.9,
      baseOpacity: 0.56,
      additive: false,
    });
  }

  spawnConquestBurst(pos: THREE.Vector3, colorHex: string, now: number): void {
    this.spawnBurst({
      origin: pos,
      count: 42,
      colors: [colorHex, '#edd26f', '#fef08a', '#ffffff'],
      speedMin: 1.8,
      speedMax: 5.5,
      upBias: 4.5,
      gravity: 8.2,
      durationMs: 1050,
      startDelayMs: 0,
      startedAt: now,
      startSize: 0.85,
      endSize: 0.28,
      baseOpacity: 0.96,
      additive: true,
    });
  }

  spawnReinforceBurst(pos: THREE.Vector3, colorHex: string, now: number): void {
    this.spawnBurst({
      origin: pos,
      count: 20,
      colors: ['#edd26f', colorHex, '#ffffff'],
      speedMin: 0.7,
      speedMax: 2.2,
      upBias: 3.6,
      gravity: 1.5,
      durationMs: 680,
      startDelayMs: 0,
      startedAt: now,
      startSize: 0.7,
      endSize: 0.25,
      baseOpacity: 0.88,
      additive: true,
    });
  }

  update(now: number): boolean {
    if (this.bursts.length === 0) return false;
    let active = false;

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      if (!b) continue;
      if (now < b.startedAt) {
        b.points.visible = false;
        active = true;
        continue;
      }

      const progress = (now - b.startedAt) / b.durationMs;
      if (progress >= 1) {
        this.parent.remove(b.points);
        b.geo.dispose();
        b.mat.dispose();
        this.bursts.splice(i, 1);
        continue;
      }

      b.points.visible = true;
      active = true;

      const dt = 0.016;
      for (let p = 0; p < b.count; p++) {
        const vx = b.velocities[p * 3] ?? 0;
        const vy = (b.velocities[p * 3 + 1] ?? 0) - b.gravity * dt;
        const vz = b.velocities[p * 3 + 2] ?? 0;
        b.velocities[p * 3 + 1] = vy;

        b.positions[p * 3] = (b.positions[p * 3] ?? 0) + vx * dt;
        b.positions[p * 3 + 1] = (b.positions[p * 3 + 1] ?? 0) + vy * dt;
        b.positions[p * 3 + 2] = (b.positions[p * 3 + 2] ?? 0) + vz * dt;
      }

      const posAttr = b.geo.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
      b.mat.size = b.startSize + (b.endSize - b.startSize) * progress;
      b.mat.opacity = b.baseOpacity * (1 - progress * progress);
    }

    return active;
  }

  dispose(): void {
    for (const b of this.bursts) {
      this.parent.remove(b.points);
      b.geo.dispose();
      b.mat.dispose();
    }
    this.bursts.length = 0;
    this.texture.dispose();
  }
}

