import type { TerritoryId } from '@/domain/board/types';
import type { BoardGeoData } from '@/presentation/map/geo-types';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Readonly<Record<string, string>>
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
  }
  return node;
}

function makeRoot(className: string, viewBox: string): SVGSVGElement {
  return svgEl('svg', {
    viewBox,
    fill: 'currentColor',
    class: className,
    'aria-hidden': 'true',
  });
}

// Military helmet with star & chinstrap (active player tile, Grow Games style).
export function createHelmetIcon(className = 'w-9 h-9'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 64 64');
  // Dome with subtle brim
  svg.append(
    svgEl('path', {
      d: 'M12 34 C12 18, 21 10, 32 10 C43 10, 52 18, 52 34 L56 36 C56.5 38.2, 54.8 40, 52.5 40 L11.5 40 C9.2 40, 7.5 38.2, 8 36 Z',
    }),
    // Cutout star on helmet front
    svgEl('path', {
      d: 'M32 19.5 L33.9 24.4 L39.1 24.7 L35 28 L36.4 33 L32 30.1 L27.6 33 L29 28 L24.9 24.7 L30.1 24.4 Z',
      fill: '#141920',
    }),
    // Chinstrap + chin cup
    svgEl('path', {
      d: 'M16 40 L18.5 52 C19.5 55.2, 23 56.5, 28 56.5 L36 56.5 C41 56.5, 44.5 55.2, 45.5 52 L48 40 L43.5 40 L41.2 50 C40.7 51.6, 39 52.2, 36 52.2 L28 52.2 C25 52.2, 23.3 51.6, 22.8 50 L20.5 40 Z',
    }),
    svgEl('rect', { x: '25.5', y: '50', width: '13', height: '7', rx: '2' })
  );
  return svg;
}

// Kneeling tactical soldier aiming rifle (Phase 1 — Reinforce).
export function createReinforceIcon(className = 'w-9 h-9'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 64 64');
  svg.append(
    // Helmeted head
    svgEl('circle', { cx: '31', cy: '15.5', r: '5.5' }),
    svgEl('path', { d: 'M24.5 14.5 C25 9.8, 37 9.8, 37.5 14.5 L39 15.5 L24 15.5 Z' }),
    // Rifle barrel & stock
    svgEl('path', {
      d: 'M29 26 L56 26 L56 29.5 L49 29.5 L48.2 33 L44.5 33 L45.2 29.5 L38 29.5 L37 33 L33.5 33 L33 29.5 L24 29.5 Z',
    }),
    // Torso, kneeling back leg & planted front leg
    svgEl('path', {
      d: 'M26 22 C23 24, 19.5 30, 19.5 36.5 L24 41.5 L15 47 L11 45 L8 50 L16 54 L27 46.5 L31.5 44 L34 53 L39 53 L38 40 L31.5 36.5 L35.5 31 L39 30 L39 26 L34.5 26 L32 22 Z',
    }),
    // Boot accents
    svgEl('rect', { x: '33.5', y: '52', width: '8', height: '3.5', rx: '1.5' })
  );
  return svg;
}

// Assault rifle silhouette (Phase 2 — Attack).
export function createAttackIcon(className = 'w-10 h-10'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 64 64');
  svg.append(
    // Receiver & handguard
    svgEl('path', {
      d: 'M14 27 L49 27 L50 25 L55 25 L55 27.5 L59 27.5 L59 30 L55 30 L55 31 L49 31 L48 34 L38 34 L37 33 L31 33 L31 34 L14 34 Z',
    }),
    // Scope / top rail
    svgEl('path', {
      d: 'M21 22 L40 22 L41 24 L43 24 L43 27 L20 27 L20 24 L21 24 Z',
    }),
    // Stock
    svgEl('path', { d: 'M14 28 L5 31 L5 41 L8.5 41 L14 34 Z' }),
    // Pistol grip
    svgEl('path', { d: 'M23 34 L19.5 44 L24.5 44 L27.5 34 Z' }),
    // Curved magazine
    svgEl('path', { d: 'M32.5 34 L36 45.5 L41 44 L38 34 Z' }),
    // Trigger guard
    svgEl('path', {
      d: 'M27 34 L27 37.5 L32 37.5 L32 34 L30.5 34 L30.5 36 L28.5 36 L28.5 34 Z',
    }),
    // Front sight
    svgEl('path', { d: 'M50 27 L51.5 22 L53 22 L53.5 27 Z' })
  );
  return svg;
}

// Advancing soldier with movement arrow (Phase 3 — Fortify).
export function createFortifyIcon(className = 'w-9 h-9'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 64 64');
  svg.append(
    // Head + helmet
    svgEl('circle', { cx: '22', cy: '14.5', r: '5' }),
    svgEl('path', { d: 'M16.5 13.5 C17 9, 27.5 9, 28 13.5 Z' }),
    // Backpack
    svgEl('rect', { x: '11', y: '21.5', width: '6.5', height: '13', rx: '2' }),
    // Running body + rifle held forward
    svgEl('path', {
      d: 'M18.5 21 L26 21.5 L30.5 28.5 L37 24 L39 27 L31.5 33 L26.5 32 L26.5 38 L34.5 44 L32 54 L27 53 L29 46 L21.5 41 L18 46.5 L12.5 52 L8.5 48.5 L15.5 41.5 L18 33 Z',
    }),
    // Angled rifle
    svgEl('path', { d: 'M25.5 29 L40 16.5 L42.5 19 L27.5 32 Z' }),
    // Bold directional arrow →
    svgEl('path', { d: 'M38 35 L49 35 L49 29.5 L59 38.5 L49 47.5 L49 42 L38 42 Z' })
  );
  return svg;
}

// Overlapping cards deck with stylized Brazil emblem (Prominent Cards button).
export function createCardsDeckIcon(className = 'w-9 h-9'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 64 64');
  // Back card (slightly offset right-up)
  svg.append(
    svgEl('rect', {
      x: '24',
      y: '8',
      width: '26',
      height: '38',
      rx: '3',
      fill: 'currentColor',
      opacity: '0.45',
    }),
    // Front card body
    svgEl('rect', {
      x: '14',
      y: '14',
      width: '28',
      height: '40',
      rx: '3',
      fill: '#141920',
      stroke: 'currentColor',
      'stroke-width': '3',
    }),
    // Inner card frame
    svgEl('rect', {
      x: '18.5',
      y: '18.5',
      width: '19',
      height: '31',
      rx: '1.5',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.2',
      opacity: '0.6',
    }),
    // Stylized Brazil silhouette inside front card
    svgEl('path', {
      d: 'M24.5 23 L29.5 23.8 L34.5 27.5 L35.2 31.8 L32.2 35.8 L30.8 41.2 L28.2 44.5 L26.2 42 L26.6 38 L22.5 34 L21 29.5 L23.5 26 Z',
      fill: 'currentColor',
    })
  );
  return svg;
}

// Exact Natural Earth silhouette of a territory framed inside a vintage cartographic medallion.
export function createTerritorySilhouetteSvg(
  territoryId: TerritoryId,
  geo: BoardGeoData | null,
  accentColor: string,
  className = 'w-full h-full'
): SVGSVGElement {
  const mp = geo?.territories[territoryId];
  if (!mp || mp.length === 0) {
    const fallback = makeRoot(className, '0 0 64 64');
    fallback.append(
      svgEl('circle', {
        cx: '32',
        cy: '32',
        r: '22',
        fill: accentColor,
        'fill-opacity': '0.18',
        stroke: '#2b2116',
        'stroke-width': '1.6',
        'stroke-dasharray': '3 2',
      }),
      svgEl('path', {
        d: 'M32 10 L36 28 L54 32 L36 36 L32 54 L28 36 L10 32 L28 28 Z',
        fill: accentColor,
        stroke: '#2b2116',
        'stroke-width': '1.4',
      }),
      svgEl('circle', { cx: '32', cy: '32', r: '4', fill: '#f4ead2', stroke: '#2b2116', 'stroke-width': '1.4' })
    );
    return fallback;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const parts: string[] = [];

  for (const poly of mp) {
    for (const ring of poly) {
      if (ring.length < 3) continue;
      ring.forEach(([x, z], idx) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        parts.push(`${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${z.toFixed(2)}`);
      });
      parts.push('Z');
    }
  }

  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxZ - minZ);
  const pad = Math.max(rawW, rawH) * 0.14;
  const vbX = minX - pad;
  const vbY = minZ - pad;
  const vbW = rawW + pad * 2;
  const vbH = rawH + pad * 2;
  const cx = minX + rawW / 2;
  const cy = minZ + rawH / 2;

  const svg = svgEl('svg', {
    viewBox: `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`,
    preserveAspectRatio: 'xMidYMid meet',
    class: className,
    'aria-hidden': 'true',
  });

  // Subtle cartographic crosshair lines
  svg.append(
    svgEl('line', {
      x1: String(vbX),
      y1: String(cy),
      x2: String(vbX + vbW),
      y2: String(cy),
      stroke: '#6c5a3e',
      'stroke-opacity': '0.28',
      'stroke-width': '0.8',
      'stroke-dasharray': '3 3',
      'vector-effect': 'non-scaling-stroke',
    }),
    svgEl('line', {
      x1: String(cx),
      y1: String(vbY),
      x2: String(cx),
      y2: String(vbY + vbH),
      stroke: '#6c5a3e',
      'stroke-opacity': '0.28',
      'stroke-width': '0.8',
      'stroke-dasharray': '3 3',
      'vector-effect': 'non-scaling-stroke',
    }),
    // Soft ink offset shadow
    svgEl('path', {
      d: parts.join(' '),
      fill: '#2b2116',
      'fill-opacity': '0.16',
      transform: `translate(${(vbW * 0.015).toFixed(2)} ${(vbH * 0.018).toFixed(2)})`,
    }),
    // Real territory polygon
    svgEl('path', {
      d: parts.join(' '),
      fill: accentColor,
      'fill-opacity': '0.38',
      stroke: '#2b2116',
      'stroke-width': '1.6',
      'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke',
    })
  );

  return svg;
}

// Ornate gold-foil military crest for Wildcard (Coringa) cards.
export function createWildcardCrestSvg(className = 'w-20 h-20'): SVGSVGElement {
  const svg = makeRoot(className, '0 0 96 96');
  svg.append(
    svgEl('circle', {
      cx: '48',
      cy: '48',
      r: '38',
      fill: 'none',
      stroke: '#edd26f',
      'stroke-opacity': '0.45',
      'stroke-width': '1.5',
      'stroke-dasharray': '4 3',
    }),
    svgEl('circle', {
      cx: '48',
      cy: '48',
      r: '27',
      fill: '#c4a259',
      'fill-opacity': '0.16',
      stroke: '#edd26f',
      'stroke-width': '1.8',
    }),
    // Central gilded star
    svgEl('path', {
      d: 'M48 26 L53.5 41 L69 41.5 L56.5 51 L61 66 L48 56.8 L35 66 L39.5 51 L27 41.5 L42.5 41 Z',
      fill: '#edd26f',
      stroke: '#7c5b1e',
      'stroke-width': '1.2',
    }),
    // Orbiting triangle (top)
    svgEl('polygon', {
      points: '48,4 54,15 42,15',
      fill: '#fca5a5',
      stroke: '#7f1d1d',
      'stroke-width': '1',
    }),
    // Orbiting square (bottom-left)
    svgEl('rect', {
      x: '11',
      y: '71',
      width: '12',
      height: '12',
      rx: '1.5',
      fill: '#93c5fd',
      stroke: '#1e3a8a',
      'stroke-width': '1',
    }),
    // Orbiting circle (bottom-right)
    svgEl('circle', {
      cx: '79',
      cy: '77',
      r: '6.5',
      fill: '#fde047',
      stroke: '#713f12',
      'stroke-width': '1',
    })
  );
  return svg;
}

