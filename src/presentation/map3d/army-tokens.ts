import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { BoardMetaData } from '@/presentation/map/geo-types';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import type { MapViewModel } from '@/application/ports/map-renderer-port';
import { TERRITORY_TOP_Y } from './territory-meshes';
import { createTokenMetalBumpTexture } from './procedural-textures';

interface LabelNode {
  readonly id: TerritoryId;
  readonly continent: ContinentId;
  readonly object: CSS2DObject;
  readonly wrapperEl: HTMLDivElement;
  readonly countEl: HTMLSpanElement;
  readonly badgeEl: HTMLDivElement;
  lastCount: string;
  lastBg: string;
  lastText: string;
  lastBorder: string;
  lastFilter: string;
  lastOpacity: string;
  lastTransform: string;
}

export interface ArmyTokensLayer {
  readonly group: THREE.Group;
  update(view: MapViewModel, liftById: Readonly<Record<TerritoryId, number>>): void;
  setPassFilter(
    focusedContinentId: ContinentId | null,
    pass: 'all' | 'background' | 'foreground'
  ): void;
  readonly disposables: Array<{ dispose(): void }>;
}

// Single InstancedMesh for all 42 military disc tokens (1 draw call) + readable CSS2D badges.
export function buildArmyTokensLayer(meta: BoardMetaData): ArmyTokensLayer {
  const group = new THREE.Group();
  const count = CLASSIC_BOARD.territories.length;

  const tokenBump = createTokenMetalBumpTexture();
  const puckGeo = new THREE.CylinderGeometry(0.95, 1.12, 0.36, 18);
  const puckMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    bumpMap: tokenBump,
    bumpScale: 0.05,
    roughness: 0.38,
    metalness: 0.34,
  });
  const instanced = new THREE.InstancedMesh(puckGeo, puckMat, count);
  instanced.castShadow = true;
  instanced.receiveShadow = true;
  group.add(instanced);

  const labelNodes: LabelNode[] = [];
  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();
  let lastView: MapViewModel | null = null;
  let lastLiftById: Readonly<Record<TerritoryId, number>> | null = null;

  CLASSIC_BOARD.territories.forEach((territory, idx) => {
    const [ax, az] = meta.territories[territory.id].anchor;
    dummy.position.set(ax, TERRITORY_TOP_Y + 0.19, az);
    dummy.updateMatrix();
    instanced.setMatrixAt(idx, dummy.matrix);
    instanced.setColorAt(idx, tempColor.set('#64748b'));

    const wrapper = document.createElement('div');
    wrapper.className = 'war-map-label';
    wrapper.style.pointerEvents = 'none';
    wrapper.style.userSelect = 'none';
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = 'center';
    wrapper.style.transform = 'translate(-50%, -65%)';

    const nameEl = document.createElement('span');
    nameEl.className = 'war-map-label-name';
    nameEl.textContent = territory.name;
    nameEl.style.fontSize = '9.5px';
    nameEl.style.fontWeight = '700';
    nameEl.style.letterSpacing = '0.02em';
    nameEl.style.color = '#f1f5f9';
    nameEl.style.textShadow = '0 1px 3px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.85)';
    nameEl.style.whiteSpace = 'nowrap';

    const badgeEl = document.createElement('div');
    badgeEl.className = 'war-map-label-badge';
    badgeEl.style.minWidth = '20px';
    badgeEl.style.height = '20px';
    badgeEl.style.padding = '0 5px';
    badgeEl.style.borderRadius = '9999px';
    badgeEl.style.display = 'flex';
    badgeEl.style.alignItems = 'center';
    badgeEl.style.justifyContent = 'center';
    badgeEl.style.fontSize = '11px';
    badgeEl.style.fontWeight = '800';
    badgeEl.style.lineHeight = '1';
    badgeEl.style.border = '1.5px solid rgba(255,255,255,0.82)';
    badgeEl.style.boxShadow = '0 2px 6px rgba(0,0,0,0.65)';
    badgeEl.style.marginTop = '1px';

    const countEl = document.createElement('span');
    countEl.textContent = '1';
    badgeEl.appendChild(countEl);
    wrapper.append(nameEl, badgeEl);

    const obj = new CSS2DObject(wrapper);
    obj.position.set(ax, TERRITORY_TOP_Y + 0.9, az);
    group.add(obj);

    labelNodes.push({
      id: territory.id,
      continent: territory.continent,
      object: obj,
      wrapperEl: wrapper,
      countEl,
      badgeEl,
      lastCount: '1',
      lastBg: '',
      lastText: '',
      lastBorder: '',
      lastFilter: '',
      lastOpacity: '1',
      lastTransform: 'translate(-50%, -65%)',
    });
  });

  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

  const applyMatrices = (
    view: MapViewModel,
    liftById: Readonly<Record<TerritoryId, number>>,
    focusedContinentId: ContinentId | null,
    pass: 'all' | 'background' | 'foreground'
  ): void => {
    CLASSIC_BOARD.territories.forEach((territory, idx) => {
      const visual = view.territories[territory.id];
      const palette = ARMY_PALETTE[visual.ownerColor];
      const [ax, az] = meta.territories[territory.id].anchor;
      const lift = liftById[territory.id] ?? 0;

      const isFocused = focusedContinentId === null || territory.continent === focusedContinentId;
      const showInPass =
        pass === 'all' || (pass === 'foreground' ? isFocused : !isFocused);

      dummy.position.set(ax, TERRITORY_TOP_Y + 0.19 + lift, az);
      dummy.scale.setScalar(!showInPass ? 0 : visual.highlight === 'selected' ? 1.18 : 1);
      dummy.updateMatrix();
      instanced.setMatrixAt(idx, dummy.matrix);
      instanced.setColorAt(idx, tempColor.set(palette.fill));

      const node = labelNodes[idx];
      if (node) {
        node.object.position.set(ax, TERRITORY_TOP_Y + 0.85 + lift, az);
        if (pass === 'all') {
          const nextCount = view.colorblindMode
            ? `${palette.symbol} ${visual.armies}`
            : String(visual.armies);
          if (node.lastCount !== nextCount) {
            node.lastCount = nextCount;
            node.countEl.textContent = nextCount;
          }
          if (node.lastBg !== palette.fill) {
            node.lastBg = palette.fill;
            node.badgeEl.style.backgroundColor = palette.fill;
          }
          if (node.lastText !== palette.text) {
            node.lastText = palette.text;
            node.badgeEl.style.color = palette.text;
          }
          const nextBorder =
            visual.highlight === 'attackTarget'
              ? '#ef4444'
              : visual.highlight === 'fortifyTarget'
                ? '#22d3ee'
                : visual.highlight === 'selected'
                  ? '#ffffff'
                  : 'rgba(255,255,255,0.75)';
          if (node.lastBorder !== nextBorder) {
            node.lastBorder = nextBorder;
            node.badgeEl.style.borderColor = nextBorder;
          }
        }
        const nextFilter =
          focusedContinentId === null ? '' : isFocused ? 'none' : 'blur(2.6px)';
        const nextOpacity =
          focusedContinentId === null || isFocused ? '1' : '0.28';
        const nextTransform =
          focusedContinentId !== null && isFocused
            ? 'translate(-50%, -65%) scale(1.08)'
            : 'translate(-50%, -65%)';
        if (node.lastFilter !== nextFilter) {
          node.lastFilter = nextFilter;
          node.wrapperEl.style.filter = nextFilter;
        }
        if (node.lastOpacity !== nextOpacity) {
          node.lastOpacity = nextOpacity;
          node.wrapperEl.style.opacity = nextOpacity;
        }
        if (node.lastTransform !== nextTransform) {
          node.lastTransform = nextTransform;
          node.wrapperEl.style.transform = nextTransform;
        }
      }
    });

    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  };

  return {
    group,
    disposables: [puckGeo, puckMat, tokenBump],
    update(view, liftById): void {
      lastView = view;
      lastLiftById = liftById;
      applyMatrices(view, liftById, view.focusedContinentId ?? null, 'all');
    },
    setPassFilter(focusedContinentId, pass): void {
      if (!lastView || !lastLiftById) return;
      applyMatrices(lastView, lastLiftById, focusedContinentId, pass);
    },
  };
}

