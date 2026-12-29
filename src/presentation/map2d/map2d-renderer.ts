import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type {
  GraphicsQuality,
  MapEffect,
  MapRendererPort,
  MapViewModel,
  TerritoryPointerKind,
  Unsubscribe,
} from '@/application/ports/map-renderer-port';
import { PLANE_ROUTES, SHIP_ROUTES } from '@/presentation/map/ambient-routes';
import { loadBoardGeoAssets } from '@/presentation/map/geo-loader';
import type { BoardGeoData, BoardMetaData, MultiPolygon2D } from '@/presentation/map/geo-types';
import { ARMY_PALETTE, TABLE_THEME } from '@/presentation/map/palette';

const SVG_NS = 'http://www.w3.org/2000/svg';

function multiPolygonToPath(mp: MultiPolygon2D): string {
  const parts: string[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      if (ring.length < 3) continue;
      ring.forEach(([x, z], idx) => {
        parts.push(`${idx === 0 ? 'M' : 'L'}${x},${z}`);
      });
      parts.push('Z');
    }
  }
  return parts.join(' ');
}

function closedLoopToSvgPath(points: readonly (readonly [number, number])[]): string {
  const n = points.length;
  const first = points[0];
  const last = points[n - 1];
  if (n < 3 || !first || !last) return '';
  const startX = (last[0] + first[0]) / 2;
  const startY = (last[1] + first[1]) / 2;
  const parts: string[] = [`M${startX.toFixed(2)},${startY.toFixed(2)}`];
  for (let i = 0; i < n; i++) {
    const curr = points[i];
    const next = points[(i + 1) % n];
    if (!curr || !next) continue;
    const midX = (curr[0] + next[0]) / 2;
    const midY = (curr[1] + next[1]) / 2;
    parts.push(`Q${curr[0].toFixed(2)},${curr[1].toFixed(2)} ${midX.toFixed(2)},${midY.toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

// 2D SVG fallback using the exact same Natural Earth board.geo.json + pan/zoom (fixes BUG-07).
export class Map2DRenderer implements MapRendererPort {
  private container: HTMLElement | null = null;
  private svg: SVGSVGElement | null = null;
  private panGroup: SVGGElement | null = null;
  private geo: BoardGeoData | null = null;
  private meta: BoardMetaData | null = null;

  private readonly pathById = new Map<TerritoryId, SVGPathElement>();
  private readonly overlayById = new Map<TerritoryId, SVGPathElement>();
  private readonly labelElById = new Map<TerritoryId, SVGTextElement>();
  private readonly badgeBgById = new Map<TerritoryId, SVGCircleElement>();
  private readonly badgeTxtById = new Map<TerritoryId, SVGTextElement>();
  private oceanRect: SVGRectElement | null = null;
  private oceanTexRect: SVGRectElement | null = null;
  private waveLayerRect: SVGRectElement | null = null;
  private landGroup: SVGGElement | null = null;
  private ambientShipsGroup: SVGGElement | null = null;
  private ambientPlanesGroup: SVGGElement | null = null;
  private graphicsQuality: GraphicsQuality = 'quality';
  private readonly pointerListeners = new Set<
    (event: {
      readonly id: TerritoryId;
      readonly kind: TerritoryPointerKind;
      readonly shiftKey?: boolean;
    }) => void
  >();

  private scale = 1;
  private tx = 0;
  private ty = 0;
  private dragging = false;
  private dragStart: { x: number; y: number; tx: number; ty: number } | null = null;

  async mount(container: HTMLElement): Promise<void> {
    this.container = container;
    const { geo, meta } = await loadBoardGeoAssets();
    this.geo = geo;
    this.meta = meta;

    const padX = 5;
    const padZ = 4;
    const vbX = geo.bounds.minX - padX;
    const vbY = geo.bounds.minZ - padZ;
    const vbW = geo.bounds.width + padX * 2;
    const vbH = geo.bounds.height + padZ * 2;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.display = 'block';
    svg.style.background = `radial-gradient(circle at 50% 42%, #16698c 0%, #0b3c5d 52%, #04192b 100%)`;
    svg.style.border = `3px solid ${TABLE_THEME.brassDim}`;
    svg.style.borderRadius = '12px';
    svg.style.touchAction = 'none';
    this.svg = svg;

    // Procedural SVG definitions: nautical ocean grid, linen weave overlay, and tactile continent drop shadow.
    const defs = document.createElementNS(SVG_NS, 'defs');

    const oceanTexPattern = document.createElementNS(SVG_NS, 'pattern');
    oceanTexPattern.setAttribute('id', 'war-2d-ocean-tex');
    oceanTexPattern.setAttribute('width', '24');
    oceanTexPattern.setAttribute('height', '24');
    oceanTexPattern.setAttribute('patternUnits', 'userSpaceOnUse');
    const oceanTexImg = document.createElementNS(SVG_NS, 'image');
    oceanTexImg.setAttribute('href', '/images/ocean-water.jpg');
    oceanTexImg.setAttribute('width', '24');
    oceanTexImg.setAttribute('height', '24');
    oceanTexImg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    oceanTexPattern.appendChild(oceanTexImg);

    const oceanPattern = document.createElementNS(SVG_NS, 'pattern');
    oceanPattern.setAttribute('id', 'war-2d-ocean-grid');
    oceanPattern.setAttribute('width', '8');
    oceanPattern.setAttribute('height', '8');
    oceanPattern.setAttribute('patternUnits', 'userSpaceOnUse');
    const gridPath = document.createElementNS(SVG_NS, 'path');
    gridPath.setAttribute('d', 'M 8 0 L 0 0 0 8');
    gridPath.setAttribute('fill', 'none');
    gridPath.setAttribute('stroke', '#3b7396');
    gridPath.setAttribute('stroke-width', '0.16');
    gridPath.setAttribute('stroke-opacity', '0.28');
    const gridDot = document.createElementNS(SVG_NS, 'circle');
    gridDot.setAttribute('cx', '0');
    gridDot.setAttribute('cy', '0');
    gridDot.setAttribute('r', '0.22');
    gridDot.setAttribute('fill', '#7cd0f5');
    gridDot.setAttribute('fill-opacity', '0.28');
    const wavePath = document.createElementNS(SVG_NS, 'path');
    wavePath.setAttribute('d', 'M 0 4 Q 2 2.8 4 4 T 8 4');
    wavePath.setAttribute('fill', 'none');
    wavePath.setAttribute('stroke', '#7dd3fc');
    wavePath.setAttribute('stroke-width', '0.18');
    wavePath.setAttribute('stroke-opacity', '0.18');
    oceanPattern.append(gridPath, gridDot, wavePath);

    const terrainTexPattern = document.createElementNS(SVG_NS, 'pattern');
    terrainTexPattern.setAttribute('id', 'war-2d-terrain-tex');
    terrainTexPattern.setAttribute('width', '22');
    terrainTexPattern.setAttribute('height', '22');
    terrainTexPattern.setAttribute('patternUnits', 'userSpaceOnUse');
    const terrainTexImg = document.createElementNS(SVG_NS, 'image');
    terrainTexImg.setAttribute('href', '/images/continent-terrain.jpg');
    terrainTexImg.setAttribute('width', '22');
    terrainTexImg.setAttribute('height', '22');
    terrainTexImg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    terrainTexPattern.appendChild(terrainTexImg);

    const linenPattern = document.createElementNS(SVG_NS, 'pattern');
    linenPattern.setAttribute('id', 'war-2d-linen-overlay');
    linenPattern.setAttribute('width', '2.2');
    linenPattern.setAttribute('height', '2.2');
    linenPattern.setAttribute('patternUnits', 'userSpaceOnUse');
    linenPattern.setAttribute('patternTransform', 'rotate(45)');
    const l1 = document.createElementNS(SVG_NS, 'line');
    l1.setAttribute('x1', '0');
    l1.setAttribute('y1', '0');
    l1.setAttribute('x2', '0');
    l1.setAttribute('y2', '2.2');
    l1.setAttribute('stroke', '#000000');
    l1.setAttribute('stroke-width', '0.35');
    l1.setAttribute('stroke-opacity', '0.14');
    const l2 = document.createElementNS(SVG_NS, 'line');
    l2.setAttribute('x1', '0');
    l2.setAttribute('y1', '0');
    l2.setAttribute('x2', '2.2');
    l2.setAttribute('y2', '0');
    l2.setAttribute('stroke', '#ffffff');
    l2.setAttribute('stroke-width', '0.3');
    l2.setAttribute('stroke-opacity', '0.12');
    linenPattern.append(l1, l2);

    const oceanWavePattern = document.createElementNS(SVG_NS, 'pattern');
    oceanWavePattern.setAttribute('id', 'war-2d-ocean-waves');
    oceanWavePattern.setAttribute('width', '14');
    oceanWavePattern.setAttribute('height', '10');
    oceanWavePattern.setAttribute('patternUnits', 'userSpaceOnUse');
    const crest1 = document.createElementNS(SVG_NS, 'path');
    crest1.setAttribute('d', 'M 0 3 Q 3.5 1.1 7 3 T 14 3');
    crest1.setAttribute('fill', 'none');
    crest1.setAttribute('stroke', '#7dd3fc');
    crest1.setAttribute('stroke-width', '0.24');
    crest1.setAttribute('stroke-opacity', '0.3');
    const crest2 = document.createElementNS(SVG_NS, 'path');
    crest2.setAttribute('d', 'M -3 8 Q 0.5 6.4 4 8 T 11 8 T 18 8');
    crest2.setAttribute('fill', 'none');
    crest2.setAttribute('stroke', '#e0f2fe');
    crest2.setAttribute('stroke-width', '0.2');
    crest2.setAttribute('stroke-opacity', '0.24');
    oceanWavePattern.append(crest1, crest2);

    const landShadow = document.createElementNS(SVG_NS, 'filter');
    landShadow.setAttribute('id', 'war-2d-land-shadow');
    landShadow.setAttribute('x', '-10%');
    landShadow.setAttribute('y', '-10%');
    landShadow.setAttribute('width', '120%');
    landShadow.setAttribute('height', '120%');
    const coastHalo = document.createElementNS(SVG_NS, 'feMorphology');
    coastHalo.setAttribute('in', 'SourceAlpha');
    coastHalo.setAttribute('operator', 'dilate');
    coastHalo.setAttribute('radius', '0.55');
    coastHalo.setAttribute('result', 'dilated');
    const coastBlur = document.createElementNS(SVG_NS, 'feGaussianBlur');
    coastBlur.setAttribute('in', 'dilated');
    coastBlur.setAttribute('stdDeviation', '0.6');
    coastBlur.setAttribute('result', 'haloBlur');
    const coastFlood = document.createElementNS(SVG_NS, 'feFlood');
    coastFlood.setAttribute('flood-color', '#38bdf8');
    coastFlood.setAttribute('flood-opacity', '0.45');
    coastFlood.setAttribute('result', 'haloColor');
    const coastComp = document.createElementNS(SVG_NS, 'feComposite');
    coastComp.setAttribute('in', 'haloColor');
    coastComp.setAttribute('in2', 'haloBlur');
    coastComp.setAttribute('operator', 'in');
    coastComp.setAttribute('result', 'halo');
    const drop = document.createElementNS(SVG_NS, 'feDropShadow');
    drop.setAttribute('dx', '0');
    drop.setAttribute('dy', '0.65');
    drop.setAttribute('stdDeviation', '0.55');
    drop.setAttribute('flood-color', '#03080e');
    drop.setAttribute('flood-opacity', '0.72');
    drop.setAttribute('result', 'shadow');
    const merge = document.createElementNS(SVG_NS, 'feMerge');
    const m1 = document.createElementNS(SVG_NS, 'feMergeNode');
    m1.setAttribute('in', 'shadow');
    const m2 = document.createElementNS(SVG_NS, 'feMergeNode');
    m2.setAttribute('in', 'halo');
    const m3 = document.createElementNS(SVG_NS, 'feMergeNode');
    m3.setAttribute('in', 'SourceGraphic');
    merge.append(m1, m2, m3);
    landShadow.append(coastHalo, coastBlur, coastFlood, coastComp, drop, merge);

    const focusBlur = document.createElementNS(SVG_NS, 'filter');
    focusBlur.setAttribute('id', 'war-2d-focus-blur');
    focusBlur.setAttribute('x', '-10%');
    focusBlur.setAttribute('y', '-10%');
    focusBlur.setAttribute('width', '120%');
    focusBlur.setAttribute('height', '120%');
    const blurNode = document.createElementNS(SVG_NS, 'feGaussianBlur');
    blurNode.setAttribute('stdDeviation', '0.58');
    focusBlur.appendChild(blurNode);

    defs.append(oceanTexPattern, oceanPattern, oceanWavePattern, terrainTexPattern, linenPattern, landShadow, focusBlur);
    svg.appendChild(defs);

    const panGroup = document.createElementNS(SVG_NS, 'g');
    this.panGroup = panGroup;
    svg.appendChild(panGroup);

    const oceanTexRect = document.createElementNS(SVG_NS, 'rect');
    oceanTexRect.setAttribute('x', String(vbX));
    oceanTexRect.setAttribute('y', String(vbY));
    oceanTexRect.setAttribute('width', String(vbW));
    oceanTexRect.setAttribute('height', String(vbH));
    oceanTexRect.setAttribute('fill', 'url(#war-2d-ocean-tex)');
    oceanTexRect.setAttribute('opacity', '0.62');
    oceanTexRect.setAttribute('pointer-events', 'none');
    this.oceanTexRect = oceanTexRect;
    panGroup.appendChild(oceanTexRect);

    const oceanRect = document.createElementNS(SVG_NS, 'rect');
    oceanRect.setAttribute('x', String(vbX));
    oceanRect.setAttribute('y', String(vbY));
    oceanRect.setAttribute('width', String(vbW));
    oceanRect.setAttribute('height', String(vbH));
    oceanRect.setAttribute('fill', 'url(#war-2d-ocean-grid)');
    oceanRect.setAttribute('pointer-events', 'none');
    this.oceanRect = oceanRect;
    panGroup.appendChild(oceanRect);

    const waveLayerRect = document.createElementNS(SVG_NS, 'rect');
    waveLayerRect.setAttribute('x', String(vbX - 14));
    waveLayerRect.setAttribute('y', String(vbY - 10));
    waveLayerRect.setAttribute('width', String(vbW + 28));
    waveLayerRect.setAttribute('height', String(vbH + 20));
    waveLayerRect.setAttribute('fill', 'url(#war-2d-ocean-waves)');
    waveLayerRect.setAttribute('pointer-events', 'none');
    waveLayerRect.classList.add('war-svg-waves-anim');
    this.waveLayerRect = waveLayerRect;
    panGroup.appendChild(waveLayerRect);

    // Dashed maritime/long-distance attack routes rendered over the ocean beneath territory borders.
    const routesGroup = document.createElementNS(SVG_NS, 'g');
    routesGroup.setAttribute('pointer-events', 'none');
    const getBow = (from: string, to: string): number => {
      const pair = [from, to].sort().join('--');
      if (pair === 'egito--franca') return -1.8;
      if (pair === 'argelia--brasil') return -1.4;
      if (pair === 'egito--polonia') return 0.9;
      if (pair === 'argelia--franca') return -0.7;
      if (pair === 'australia--sumatra') return 0.85;
      if (pair === 'australia--novaguine') return -0.65;
      return 0.35;
    };
    for (const route of meta.seaRoutes) {
      const makeRoutePath = (d: string) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', '#bae6fd');
        p.setAttribute('stroke-width', '0.32');
        p.setAttribute('stroke-dasharray', '1.1 0.75');
        p.setAttribute('stroke-opacity', '0.8');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('data-sea-route', `${route.from}--${route.to}`);
        routesGroup.appendChild(p);
      };
      const makeDot = (cx: number, cy: number) => {
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', String(cx));
        dot.setAttribute('cy', String(cy));
        dot.setAttribute('r', '0.32');
        dot.setAttribute('fill', '#e0f2fe');
        dot.setAttribute('fill-opacity', '0.9');
        routesGroup.appendChild(dot);
      };

      const [fx, fz] = route.fromPoint;
      const [tx, tz] = route.toPoint;
      if (route.wrap) {
        makeRoutePath(`M${fx},${fz} L${geo.bounds.minX - 2.6},${fz}`);
        makeRoutePath(`M${tx},${tz} L${geo.bounds.maxX + 2.6},${tz}`);
        makeDot(fx, fz);
        makeDot(tx, tz);
        continue;
      }
      const dx = tx - fx;
      const dz = tz - fz;
      const dist = Math.hypot(dx, dz) || 1;
      const bow = getBow(route.from, route.to);
      const mx = (fx + tx) / 2 + (-dz / dist) * bow;
      const mz = (fz + tz) / 2 + (dx / dist) * bow;
      makeRoutePath(`M${fx},${fz} Q${mx},${mz} ${tx},${tz}`);
      makeDot(fx, fz);
      makeDot(tx, tz);
    }
    panGroup.appendChild(routesGroup);

    const reducedMotion = Boolean(
      typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );

    // Decorative animated ships cruising open-ocean lanes beneath territory borders.
    const ambientShipsGroup = document.createElementNS(SVG_NS, 'g');
    ambientShipsGroup.setAttribute('pointer-events', 'none');
    ambientShipsGroup.setAttribute('opacity', '0.88');
    for (const shipRoute of SHIP_ROUTES) {
      const pathD = closedLoopToSvgPath(shipRoute.points);
      const wrap = document.createElementNS(SVG_NS, 'g');

      const glyph = document.createElementNS(SVG_NS, 'g');
      glyph.setAttribute('transform', `scale(${shipRoute.scale})`);

      const wake = document.createElementNS(SVG_NS, 'path');
      wake.setAttribute('d', 'M -0.65,-0.15 L -2.1,-0.75 M -0.65,0.15 L -2.1,0.75');
      wake.setAttribute('fill', 'none');
      wake.setAttribute('stroke', '#e0f2fe');
      wake.setAttribute('stroke-width', '0.18');
      wake.setAttribute('stroke-linecap', 'round');
      wake.setAttribute('stroke-opacity', '0.55');

      const hull = document.createElementNS(SVG_NS, 'path');
      hull.setAttribute('d', 'M 1.05,0 Q 0.45,0.34 -0.82,0.28 L -0.82,-0.28 Q 0.45,-0.34 1.05,0 Z');
      hull.setAttribute('fill', '#334155');
      hull.setAttribute('stroke', '#cbd5e1');
      hull.setAttribute('stroke-width', '0.1');

      const cabin = document.createElementNS(SVG_NS, 'rect');
      cabin.setAttribute('x', '-0.52');
      cabin.setAttribute('y', '-0.16');
      cabin.setAttribute('width', '0.62');
      cabin.setAttribute('height', '0.32');
      cabin.setAttribute('rx', '0.06');
      cabin.setAttribute('fill', '#e2e8f0');

      const funnel = document.createElementNS(SVG_NS, 'circle');
      funnel.setAttribute('cx', '-0.38');
      funnel.setAttribute('cy', '0');
      funnel.setAttribute('r', '0.09');
      funnel.setAttribute('fill', '#c4a259');

      glyph.append(wake, hull, cabin, funnel);
      wrap.appendChild(glyph);

      const firstPt = shipRoute.points[0];
      if (reducedMotion && firstPt) {
        wrap.setAttribute('transform', `translate(${firstPt[0]} ${firstPt[1]})`);
      } else {
        const motion = document.createElementNS(SVG_NS, 'animateMotion');
        motion.setAttribute('dur', `${shipRoute.durationSec}s`);
        motion.setAttribute('repeatCount', 'indefinite');
        motion.setAttribute('rotate', 'auto');
        motion.setAttribute('begin', `${-(shipRoute.durationSec * shipRoute.initialPhase).toFixed(2)}s`);
        motion.setAttribute('path', pathD);
        wrap.appendChild(motion);
      }
      ambientShipsGroup.appendChild(wrap);
    }
    this.ambientShipsGroup = ambientShipsGroup;
    panGroup.appendChild(ambientShipsGroup);

    // Territories wrapped in a tactile drop-shadow group
    const landGroup = document.createElementNS(SVG_NS, 'g');
    landGroup.setAttribute('filter', 'url(#war-2d-land-shadow)');
    this.landGroup = landGroup;
    panGroup.appendChild(landGroup);

    const linenOverlayGroup = document.createElementNS(SVG_NS, 'g');
    linenOverlayGroup.setAttribute('pointer-events', 'none');
    panGroup.appendChild(linenOverlayGroup);

    for (const territory of CLASSIC_BOARD.territories) {
      const d = multiPolygonToPath(geo.territories[territory.id]);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', '#475569');
      path.setAttribute('stroke', '#0b0f14');
      path.setAttribute('stroke-width', '0.22');
      path.setAttribute('stroke-linejoin', 'round');
      path.style.cursor = 'pointer';
      path.style.transition = 'fill 140ms ease, stroke 140ms ease, filter 120ms ease';

      path.addEventListener('click', (e) => this.emitPointer(territory.id, 'click', e.shiftKey));
      path.addEventListener('mouseenter', () => this.emitPointer(territory.id, 'hover'));
      path.addEventListener('mouseleave', () => this.emitPointer(territory.id, 'leave'));

      landGroup.appendChild(path);
      this.pathById.set(territory.id, path);

      const overlay = document.createElementNS(SVG_NS, 'path');
      overlay.setAttribute('d', d);
      overlay.setAttribute('fill', 'url(#war-2d-terrain-tex)');
      overlay.setAttribute('opacity', '0.46');
      overlay.style.mixBlendMode = 'multiply';
      linenOverlayGroup.appendChild(overlay);
      this.overlayById.set(territory.id, overlay);
    }

    // Decorative animated airplanes gliding above continents (beneath army labels/badges).
    const ambientPlanesGroup = document.createElementNS(SVG_NS, 'g');
    ambientPlanesGroup.setAttribute('pointer-events', 'none');
    ambientPlanesGroup.setAttribute('opacity', '0.92');
    for (const planeRoute of PLANE_ROUTES) {
      const pathD = closedLoopToSvgPath(planeRoute.points);
      const wrap = document.createElementNS(SVG_NS, 'g');

      const glyph = document.createElementNS(SVG_NS, 'g');
      glyph.setAttribute('transform', `scale(${planeRoute.scale})`);

      const contrail = document.createElementNS(SVG_NS, 'path');
      contrail.setAttribute('d', 'M -0.85,0 L -3.2,0');
      contrail.setAttribute('fill', 'none');
      contrail.setAttribute('stroke', '#e0f2fe');
      contrail.setAttribute('stroke-width', '0.16');
      contrail.setAttribute('stroke-linecap', 'round');
      contrail.setAttribute('stroke-opacity', '0.4');
      contrail.setAttribute('stroke-dasharray', '0.6 0.35');

      const body = document.createElementNS(SVG_NS, 'path');
      body.setAttribute(
        'd',
        'M 1.15,0 L 0.25,0.14 L -0.25,1.05 L -0.5,0.95 L -0.22,0.14 L -0.82,0.12 L -1.08,0.44 L -1.24,0.38 L -1.05,0 L -1.24,-0.38 L -1.08,-0.44 L -0.82,-0.12 L -0.22,-0.14 L -0.5,-0.95 L -0.25,-1.05 L 0.25,-0.14 Z'
      );
      body.setAttribute('fill', '#f1f5f9');
      body.setAttribute('stroke', '#1e3a5f');
      body.setAttribute('stroke-width', '0.1');
      body.setAttribute('stroke-linejoin', 'round');

      glyph.append(contrail, body);
      wrap.appendChild(glyph);

      const firstPt = planeRoute.points[0];
      if (reducedMotion && firstPt) {
        wrap.setAttribute('transform', `translate(${firstPt[0]} ${firstPt[1]})`);
      } else {
        const motion = document.createElementNS(SVG_NS, 'animateMotion');
        motion.setAttribute('dur', `${planeRoute.durationSec}s`);
        motion.setAttribute('repeatCount', 'indefinite');
        motion.setAttribute('rotate', 'auto');
        motion.setAttribute('begin', `${-(planeRoute.durationSec * planeRoute.initialPhase).toFixed(2)}s`);
        motion.setAttribute('path', pathD);
        wrap.appendChild(motion);
      }
      ambientPlanesGroup.appendChild(wrap);
    }
    this.ambientPlanesGroup = ambientPlanesGroup;
    panGroup.appendChild(ambientPlanesGroup);

    // Badges & names at polylabel anchors
    for (const territory of CLASSIC_BOARD.territories) {
      const [ax, az] = meta.territories[territory.id].anchor;

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(ax));
      label.setAttribute('y', String(az - 1.45));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', '#f1f5f9');
      label.setAttribute('font-size', '1.35');
      label.setAttribute('font-weight', '700');
      label.setAttribute('pointer-events', 'none');
      label.textContent = territory.name;
      panGroup.appendChild(label);
      this.labelElById.set(territory.id, label);

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', String(ax));
      circle.setAttribute('cy', String(az + 0.1));
      circle.setAttribute('r', '1.15');
      circle.setAttribute('stroke', '#ffffff');
      circle.setAttribute('stroke-width', '0.18');
      circle.setAttribute('pointer-events', 'none');
      panGroup.appendChild(circle);
      this.badgeBgById.set(territory.id, circle);

      const count = document.createElementNS(SVG_NS, 'text');
      count.setAttribute('x', String(ax));
      count.setAttribute('y', String(az + 0.58));
      count.setAttribute('text-anchor', 'middle');
      count.setAttribute('font-size', '1.35');
      count.setAttribute('font-weight', '800');
      count.setAttribute('pointer-events', 'none');
      count.textContent = '1';
      panGroup.appendChild(count);
      this.badgeTxtById.set(territory.id, count);
    }

    // Pan & wheel zoom
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.scale = Math.max(0.85, Math.min(4.0, this.scale * factor));
      this.applyTransform();
    });
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragStart = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
    });
    window.addEventListener('pointermove', this.onWindowMove);
    window.addEventListener('pointerup', this.onWindowUp);

    container.innerHTML = '';
    container.appendChild(svg);
    this.applyGraphicsQuality();
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    this.applyGraphicsQuality();
  }

  private applyGraphicsQuality(): void {
    const isQuality = this.graphicsQuality === 'quality';
    if (this.landGroup) {
      if (isQuality) this.landGroup.setAttribute('filter', 'url(#war-2d-land-shadow)');
      else this.landGroup.removeAttribute('filter');
    }
    if (this.waveLayerRect) {
      this.waveLayerRect.classList.toggle('war-svg-waves-anim', isQuality);
    }
    if (this.ambientShipsGroup) {
      this.ambientShipsGroup.style.display = isQuality ? '' : 'none';
    }
    if (this.ambientPlanesGroup) {
      this.ambientPlanesGroup.style.display = isQuality ? '' : 'none';
    }
  }

  private readonly onWindowMove = (e: PointerEvent) => {
    if (!this.dragging || !this.dragStart || !this.svg || !this.geo) return;
    const rect = this.svg.getBoundingClientRect();
    const unitsPerPxX = (this.geo.bounds.width + 10) / Math.max(1, rect.width) / this.scale;
    const unitsPerPxY = (this.geo.bounds.height + 8) / Math.max(1, rect.height) / this.scale;
    this.tx = this.dragStart.tx + (e.clientX - this.dragStart.x) * unitsPerPxX;
    this.ty = this.dragStart.ty + (e.clientY - this.dragStart.y) * unitsPerPxY;
    this.applyTransform();
  };

  private readonly onWindowUp = () => {
    this.dragging = false;
    this.dragStart = null;
  };

  private applyTransform(): void {
    if (!this.panGroup) return;
    this.panGroup.setAttribute(
      'transform',
      `scale(${this.scale}) translate(${this.tx} ${this.ty})`
    );
  }

  update(view: MapViewModel): void {
    const focusedContinent: ContinentId | null = view.focusedContinentId ?? null;
    if (this.oceanRect) {
      if (focusedContinent) {
        this.oceanTexRect?.setAttribute('filter', 'url(#war-2d-focus-blur)');
        this.oceanTexRect?.setAttribute('opacity', '0.26');
        this.oceanRect.setAttribute('filter', 'url(#war-2d-focus-blur)');
        this.oceanRect.setAttribute('opacity', '0.42');
        this.ambientShipsGroup?.setAttribute('filter', 'url(#war-2d-focus-blur)');
        this.ambientShipsGroup?.setAttribute('opacity', '0.28');
        this.ambientPlanesGroup?.setAttribute('filter', 'url(#war-2d-focus-blur)');
        this.ambientPlanesGroup?.setAttribute('opacity', '0.28');
      } else {
        this.oceanTexRect?.removeAttribute('filter');
        this.oceanTexRect?.setAttribute('opacity', '0.62');
        this.oceanRect.removeAttribute('filter');
        this.oceanRect.setAttribute('opacity', '1');
        this.ambientShipsGroup?.removeAttribute('filter');
        this.ambientShipsGroup?.setAttribute('opacity', '0.88');
        this.ambientPlanesGroup?.removeAttribute('filter');
        this.ambientPlanesGroup?.setAttribute('opacity', '0.92');
      }
    }

    for (const territory of CLASSIC_BOARD.territories) {
      const visual = view.territories[territory.id];
      const palette = ARMY_PALETTE[visual.ownerColor];
      const path = this.pathById.get(territory.id);
      const overlay = this.overlayById.get(territory.id);
      const label = this.labelElById.get(territory.id);
      const bg = this.badgeBgById.get(territory.id);
      const txt = this.badgeTxtById.get(territory.id);
      if (!path || !bg || !txt) continue;

      const isBlurred = focusedContinent !== null && territory.continent !== focusedContinent;
      const isSpotlight = focusedContinent !== null && territory.continent === focusedContinent;

      path.setAttribute('fill', palette.fill);
      path.setAttribute('stroke', '#0b0f14');
      path.setAttribute('stroke-width', visual.highlight === 'selected' || isSpotlight ? '0.3' : '0.22');
      path.setAttribute('stroke-linejoin', 'round');

      if (isBlurred) {
        path.setAttribute('filter', 'url(#war-2d-focus-blur)');
        path.setAttribute('opacity', '0.32');
        path.style.filter = '';
        overlay?.setAttribute('filter', 'url(#war-2d-focus-blur)');
        overlay?.setAttribute('opacity', '0.16');
        label?.setAttribute('filter', 'url(#war-2d-focus-blur)');
        label?.setAttribute('opacity', '0.28');
        bg.setAttribute('filter', 'url(#war-2d-focus-blur)');
        bg.setAttribute('opacity', '0.28');
        txt.setAttribute('filter', 'url(#war-2d-focus-blur)');
        txt.setAttribute('opacity', '0.28');
      } else {
        path.removeAttribute('filter');
        path.setAttribute('opacity', visual.dimmed && !isSpotlight ? '0.62' : '1');
        path.style.filter = isSpotlight
          ? 'brightness(1.16)'
          : visual.highlight === 'selected'
            ? 'brightness(1.22)'
            : visual.highlight === 'attackTarget' || visual.highlight === 'fortifyTarget'
              ? 'brightness(1.16)'
              : '';
        overlay?.removeAttribute('filter');
        overlay?.setAttribute('opacity', '0.46');
        label?.removeAttribute('filter');
        label?.setAttribute('opacity', '1');
        bg.removeAttribute('filter');
        bg.setAttribute('opacity', '1');
        txt.removeAttribute('filter');
        txt.setAttribute('opacity', '1');
      }

      bg.setAttribute('fill', palette.fill);
      bg.setAttribute('r', view.colorblindMode ? '1.65' : '1.15');
      txt.setAttribute('fill', palette.text);
      txt.setAttribute('font-size', view.colorblindMode ? '1.1' : '1.35');
      txt.textContent = view.colorblindMode
        ? `${palette.symbol}${visual.armies}`
        : String(visual.armies);
    }
  }

  onTerritoryPointer(
    callback: (event: {
      readonly id: TerritoryId;
      readonly kind: TerritoryPointerKind;
      readonly shiftKey?: boolean;
    }) => void
  ): Unsubscribe {
    this.pointerListeners.add(callback);
    return () => this.pointerListeners.delete(callback);
  }

  playEffect(effect: MapEffect): void {
    if (!this.panGroup || !this.meta) return;
    if (effect.type === 'attack') {
      const triggerShake = (id: TerritoryId, durationMs: number) => {
        const path = this.pathById.get(id);
        if (!path) return;
        path.classList.remove('territory-battle-shake');
        // Force reflow so rapid consecutive attacks replay the shake cleanly.
        void path.getBoundingClientRect();
        path.classList.add('territory-battle-shake');
        window.setTimeout(() => path.classList.remove('territory-battle-shake'), durationMs);
      };

      const [fx, fz] = this.meta.territories[effect.from].anchor;
      const [tx, tz] = this.meta.territories[effect.to].anchor;
      const group = this.panGroup;

      triggerShake(effect.from, 650);

      const shell = document.createElementNS(SVG_NS, 'circle');
      shell.setAttribute('cx', String(fx));
      shell.setAttribute('cy', String(fz));
      shell.setAttribute('r', '0.9');
      shell.setAttribute('fill', '#fde047');
      shell.setAttribute('stroke', '#ef4444');
      shell.setAttribute('stroke-width', '0.38');
      shell.setAttribute('pointer-events', 'none');
      group.appendChild(shell);

      const travelMs = 540;
      const startedAt = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startedAt) / travelMs);
        const arcLift = Math.sin(t * Math.PI) * 3.2;
        shell.setAttribute('cx', String(fx + (tx - fx) * t));
        shell.setAttribute('cy', String(fz + (tz - fz) * t - arcLift));
        if (t < 1) {
          requestAnimationFrame(step);
          return;
        }
        shell.remove();
        triggerShake(effect.to, 1080);

        const impactOuter = document.createElementNS(SVG_NS, 'circle');
        impactOuter.setAttribute('cx', String(tx));
        impactOuter.setAttribute('cy', String(tz));
        impactOuter.setAttribute('r', '1.4');
        impactOuter.setAttribute('fill', 'rgba(239, 68, 68, 0.28)');
        impactOuter.setAttribute('stroke', '#f97316');
        impactOuter.setAttribute('stroke-width', '0.5');
        impactOuter.setAttribute('pointer-events', 'none');
        group.appendChild(impactOuter);

        const impactStart = performance.now();
        const blastMs = 760;
        const expand = (tNow: number) => {
          const bt = Math.min(1, (tNow - impactStart) / blastMs);
          impactOuter.setAttribute('r', String(1.2 + bt * 4.2));
          impactOuter.setAttribute('opacity', String(1 - bt));
          if (bt < 1) {
            requestAnimationFrame(expand);
          } else {
            impactOuter.remove();
          }
        };
        requestAnimationFrame(expand);
      };
      requestAnimationFrame(step);
      return;
    }

    if (effect.type === 'conquest' || effect.type === 'reinforce') {
      const [ax, az] = this.meta.territories[effect.territoryId].anchor;
      const pulse = document.createElementNS(SVG_NS, 'circle');
      pulse.setAttribute('cx', String(ax));
      pulse.setAttribute('cy', String(az));
      pulse.setAttribute('r', '1.4');
      pulse.setAttribute('fill', 'none');
      pulse.setAttribute('stroke', effect.type === 'conquest' ? ARMY_PALETTE[effect.color].emblem : TABLE_THEME.brass);
      pulse.setAttribute('stroke-width', '0.45');
      this.panGroup.appendChild(pulse);
      window.setTimeout(() => pulse.remove(), 420);
    }
  }

  resetCamera(): void {
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.onWindowMove);
    window.removeEventListener('pointerup', this.onWindowUp);
    this.pathById.clear();
    this.overlayById.clear();
    this.labelElById.clear();
    this.badgeBgById.clear();
    this.badgeTxtById.clear();
    this.oceanRect = null;
    this.oceanTexRect = null;
    this.waveLayerRect = null;
    this.landGroup = null;
    this.ambientShipsGroup = null;
    this.ambientPlanesGroup = null;
    this.pointerListeners.clear();
    if (this.container) this.container.innerHTML = '';
  }

  private emitPointer(id: TerritoryId, kind: TerritoryPointerKind, shiftKey = false): void {
    for (const listener of this.pointerListeners) {
      listener(shiftKey ? { id, kind, shiftKey } : { id, kind });
    }
  }
}

