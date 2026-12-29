import { el } from '@/presentation/ui/dom';

export interface Die3DOptions {
  readonly value: number;
  readonly side: 'attacker' | 'defender';
  readonly animate: boolean;
  readonly staggerIndex: number;
  readonly rollSeed: number;
  readonly outcome?: 'win' | 'lose' | 'none';
}

// Inverse cube rotations so that the face with index 1..6 faces straight toward the viewer (+Z).
const FACE_TARGET_ROTATIONS: Readonly<Record<number, readonly [number, number]>> = {
  1: [0, 0],
  2: [0, -90],
  3: [90, 0],
  4: [-90, 0],
  5: [0, 90],
  6: [0, 180],
};

// Classic 3x3 die pip layouts (cell indices 0..8).
const PIP_LAYOUTS: Readonly<Record<number, readonly number[]>> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const FACE_TRANSFORMS: ReadonlyArray<{ readonly value: number; readonly transform: string }> = [
  { value: 1, transform: 'rotateY(0deg) translateZ(24px)' },
  { value: 2, transform: 'rotateY(90deg) translateZ(24px)' },
  { value: 3, transform: 'rotateX(-90deg) translateZ(24px)' },
  { value: 4, transform: 'rotateX(90deg) translateZ(24px)' },
  { value: 5, transform: 'rotateY(-90deg) translateZ(24px)' },
  { value: 6, transform: 'rotateY(180deg) translateZ(24px)' },
];

function buildFace(value: number, transform: string, side: 'attacker' | 'defender'): HTMLElement {
  const pips = new Set(PIP_LAYOUTS[value] ?? [4]);
  const faceClass = side === 'attacker' ? 'die3d-face die3d-face-atk' : 'die3d-face die3d-face-def';
  const pipClass = side === 'attacker' ? 'die3d-pip die3d-pip-atk' : 'die3d-pip die3d-pip-def';

  const grid = el(
    'div',
    { className: 'grid grid-cols-3 grid-rows-3 w-full h-full p-1.5 place-items-center' },
    ...Array.from({ length: 9 }, (_, idx) =>
      pips.has(idx) ? el('span', { className: pipClass }) : el('span')
    )
  );

  return el('div', { className: faceClass, style: { transform } }, grid);
}

// Pure-DOM 3D resin die cube with physical multi-axis tumbling roll and recessed pips (SEC-02 safe).
export function createDie3D(options: Die3DOptions): HTMLElement {
  const clampedValue = Math.min(6, Math.max(1, Math.round(options.value)));
  const [targetX, targetY] = FACE_TARGET_ROTATIONS[clampedValue] ?? [0, 0];
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const shouldAnimate = options.animate && !prefersReducedMotion;

  const outcomeClass =
    options.outcome === 'win'
      ? 'die3d-outcome-win'
      : options.outcome === 'lose'
        ? 'die3d-outcome-lose'
        : '';

  const cube = el(
    'div',
    {
      className: `die3d-cube ${outcomeClass}`,
      style: {
        transform: shouldAnimate
          ? 'rotateX(-48deg) rotateY(38deg) rotateZ(-28deg)'
          : `rotateX(${targetX}deg) rotateY(${targetY}deg) rotateZ(0deg)`,
      },
    },
    ...FACE_TRANSFORMS.map((f) => buildFace(f.value, f.transform, options.side))
  );

  const shadow = el('div', {
    className: `die3d-shadow ${shouldAnimate ? 'die3d-shadow-bounce' : ''}`,
    style: shouldAnimate ? { animationDelay: `${options.staggerIndex * 60}ms` } : {},
  });

  const tossWrap = el(
    'div',
    {
      className: shouldAnimate ? 'die3d-toss-bounce' : '',
      style: shouldAnimate ? { animationDelay: `${options.staggerIndex * 60}ms` } : {},
    },
    cube
  );

  const stage = el(
    'div',
    { className: 'die3d-stage', attrs: { 'aria-label': `Dado ${clampedValue}` } },
    tossWrap,
    shadow
  );

  if (shouldAnimate) {
    // Deterministic multi-turn spin variations per roll & die so every tumble feels physical.
    const spinsX = 2 + ((options.rollSeed + options.staggerIndex * 3) % 2);
    const spinsY = 2 + ((options.rollSeed * 2 + options.staggerIndex + 1) % 2);
    const delayMs = options.staggerIndex * 60;
    const finalX = targetX + spinsX * 360;
    const finalY = targetY + spinsY * 360;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        cube.style.transition = `transform 920ms cubic-bezier(0.14, 0.92, 0.24, 1) ${delayMs}ms`;
        cube.style.transform = `rotateX(${finalX}deg) rotateY(${finalY}deg) rotateZ(0deg)`;
      });
    });
  }

  return stage;
}
