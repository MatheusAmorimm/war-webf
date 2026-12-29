import * as THREE from 'three';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Falha ao inicializar contexto 2D para textura procedural.');
  }
  return { canvas, ctx };
}

function configureRepeat(
  texture: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  if (isColor) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.needsUpdate = true;
  return texture;
}

export interface TexturePair {
  readonly map: THREE.CanvasTexture;
  readonly bumpMap: THREE.CanvasTexture;
}

export interface BrassTexturePair {
  readonly roughnessMap: THREE.CanvasTexture;
  readonly bumpMap: THREE.CanvasTexture;
}

// Tileable dark walnut wood grain for the war-table base and perimeter frame.
export function createWalnutWoodTextures(): TexturePair {
  const size = 256;
  const rng = createSeededRandom(1337);

  const color = makeCanvas(size);
  const bump = makeCanvas(size);

  color.ctx.fillStyle = '#3b281c';
  color.ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#808080';
  bump.ctx.fillRect(0, 0, size, size);

  // Flowing horizontal grain fibers.
  for (let y = 0; y < size; y++) {
    const wave = Math.sin(y * 0.11) * 0.5 + Math.sin(y * 0.29) * 0.3 + Math.sin(y * 0.04) * 0.2;
    const tone = Math.round(wave * 16 + (rng() - 0.5) * 14);
    const r = Math.min(255, Math.max(0, 62 + tone));
    const g = Math.min(255, Math.max(0, 41 + Math.round(tone * 0.72)));
    const b = Math.min(255, Math.max(0, 27 + Math.round(tone * 0.48)));
    color.ctx.fillStyle = `rgb(${r},${g},${b})`;
    color.ctx.fillRect(0, y, size, 1);

    const h = Math.min(255, Math.max(0, 128 + tone * 2));
    bump.ctx.fillStyle = `rgb(${h},${h},${h})`;
    bump.ctx.fillRect(0, y, size, 1);
  }

  // Darker pore streaks along wood grain.
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 18 + rng() * 68;
    const alpha = 0.07 + rng() * 0.18;
    color.ctx.fillStyle = rng() > 0.25 ? `rgba(24,14,8,${alpha})` : `rgba(112,78,49,${alpha * 0.65})`;
    color.ctx.fillRect(x, y, len, 1 + (rng() > 0.8 ? 1 : 0));
    bump.ctx.fillStyle = `rgba(60,60,60,${alpha})`;
    bump.ctx.fillRect(x, y, len, 1);
  }

  // Subtle elongated knots.
  for (let k = 0; k < 2; k++) {
    const kx = 40 + rng() * (size - 80);
    const ky = 40 + rng() * (size - 80);
    const grad = color.ctx.createRadialGradient(kx, ky, 2, kx, ky, 22);
    grad.addColorStop(0, 'rgba(18,10,6,0.45)');
    grad.addColorStop(1, 'rgba(18,10,6,0)');
    color.ctx.save();
    color.ctx.translate(kx, ky);
    color.ctx.scale(2.1, 0.55);
    color.ctx.fillStyle = grad;
    color.ctx.beginPath();
    color.ctx.arc(0, 0, 22, 0, Math.PI * 2);
    color.ctx.fill();
    color.ctx.restore();
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(color.canvas), 3, 1, true),
    bumpMap: configureRepeat(new THREE.CanvasTexture(bump.canvas), 3, 1, false),
  };
}

// Fine directional brushed brass for the inlay border trim.
export function createBrushedBrassTextures(): BrassTexturePair {
  const size = 256;
  const rng = createSeededRandom(4242);
  const rough = makeCanvas(size);
  const bump = makeCanvas(size);

  rough.ctx.fillStyle = '#5a5a5a';
  rough.ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#808080';
  bump.ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const shade = 75 + Math.round((rng() - 0.5) * 44);
    rough.ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    rough.ctx.fillRect(0, y, size, 1);

    const bShade = 128 + Math.round((rng() - 0.5) * 38);
    bump.ctx.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
    bump.ctx.fillRect(0, y, size, 1);
  }

  return {
    roughnessMap: configureRepeat(new THREE.CanvasTexture(rough.canvas), 4, 1, false),
    bumpMap: configureRepeat(new THREE.CanvasTexture(bump.canvas), 4, 1, false),
  };
}

// Bright neutral linen-weave + cartographic paper fibers so territory army colors remain vivid.
export function createTerritoryLinenTextures(): TexturePair {
  const size = 256;
  const rng = createSeededRandom(9001);
  const color = makeCanvas(size);
  const bump = makeCanvas(size);

  color.ctx.fillStyle = '#f5f5f5';
  color.ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#808080';
  bump.ctx.fillRect(0, 0, size, size);

  // Subtle crosshatch boardgame linen weave.
  const step = 4;
  for (let i = 0; i < size; i += step) {
    const alt = (i / step) % 2 === 0;
    color.ctx.fillStyle = alt ? 'rgba(218,218,214,0.34)' : 'rgba(255,255,255,0.45)';
    color.ctx.fillRect(i, 0, 2, size);
    bump.ctx.fillStyle = alt ? 'rgba(155,155,155,0.55)' : 'rgba(105,105,105,0.45)';
    bump.ctx.fillRect(i, 0, 2, size);

    color.ctx.fillStyle = alt ? 'rgba(255,255,255,0.36)' : 'rgba(214,214,210,0.32)';
    color.ctx.fillRect(0, i, size, 2);
    bump.ctx.fillStyle = alt ? 'rgba(100,100,100,0.48)' : 'rgba(160,160,160,0.52)';
    bump.ctx.fillRect(0, i, size, 2);
  }

  // Fine paper speckle & micro-elevation grain.
  for (let s = 0; s < 1600; s++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const bright = rng() > 0.5;
    color.ctx.fillStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(180,178,172,0.16)';
    color.ctx.fillRect(x, y, 2, 2);
    bump.ctx.fillStyle = bright ? 'rgba(175,175,175,0.22)' : 'rgba(85,85,85,0.22)';
    bump.ctx.fillRect(x, y, 2, 2);
  }

  // Repeat scaled for ExtrudeGeometry world-unit UVs (~120x62 board).
  return {
    map: configureRepeat(new THREE.CanvasTexture(color.canvas), 0.24, 0.24, true),
    bumpMap: configureRepeat(new THREE.CanvasTexture(bump.canvas), 0.24, 0.24, false),
  };
}

// Concentric knurled metal rings + embossed star center for the 3D army disc tokens.
export function createTokenMetalBumpTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size);
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let r = 8; r < 60; r += 4) {
    ctx.strokeStyle = r % 8 === 0 ? '#a8a8a8' : '#5c5c5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#c8c8c8';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const rad = i % 2 === 0 ? 18 : 7;
    const x = cx + Math.cos(angle) * rad;
    const y = cy + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// Lightweight tiled deep-blue ripple fallback displayed immediately before /images/ocean-water.jpg loads.
export function createOceanWaterFallbackTexture(): THREE.CanvasTexture {
  const size = 128;
  const rng = createSeededRandom(2026);
  const { canvas, ctx } = makeCanvas(size);

  ctx.fillStyle = '#125680';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin((y / size) * Math.PI * 6) * 0.5 + Math.cos((y / size) * Math.PI * 10) * 0.5;
    const tone = Math.round(wave * 10 + (rng() - 0.5) * 8);
    ctx.fillStyle = `rgb(${Math.max(0, 18 + tone)},${Math.max(0, 88 + tone)},${Math.max(0, 130 + tone)})`;
    ctx.fillRect(0, y, size, 2);
  }

  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 8 + rng() * 20;
    ctx.fillStyle = `rgba(92, 186, 222, ${0.08 + rng() * 0.14})`;
    ctx.fillRect(x, y, w, 1.5);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.MirroredRepeatWrapping;
  texture.wrapT = THREE.MirroredRepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

