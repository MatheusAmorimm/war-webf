import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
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
import { loadBoardGeoAssets } from '@/presentation/map/geo-loader';
import type { BoardGeoData, BoardMetaData } from '@/presentation/map/geo-types';
import { ARMY_PALETTE, TABLE_THEME } from '@/presentation/map/palette';
import { buildAmbientVehiclesLayer } from './ambient-vehicles';
import { buildArmyTokensLayer, type ArmyTokensLayer } from './army-tokens';
import { ParticleBurstSystem, buildAmbientParticlesLayer } from './particles';
import { buildTableLighting, buildWarTableDecor } from './scene-theme';
import { buildSeaRoutesLayer } from './sea-routes';
import {
  TERRITORY_TOP_Y,
  buildTerritoryLayer,
  type TerritoryLayer,
} from './territory-meshes';

interface ActiveEffect {
  readonly object: THREE.Object3D;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly update: (progress: number) => void;
  readonly dispose: () => void;
}

interface TerritoryShake {
  readonly startedAt: number;
  readonly durationMs: number;
  readonly intensity: number;
  readonly isDefender: boolean;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 74, 58);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 2);

export function isWebGL2Available(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

export class Map3DRenderer implements MapRendererPort {
  private container: HTMLElement | null = null;
  private geo: BoardGeoData | null = null;
  private meta: BoardMetaData | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private labelRenderer: CSS2DRenderer | null = null;
  private backdropCanvas: HTMLCanvasElement | null = null;
  private backdropCtx: CanvasRenderingContext2D | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private decorGroup: THREE.Group | null = null;
  private territoryLayer: TerritoryLayer | null = null;
  private tokensLayer: ArmyTokensLayer | null = null;
  private effectsGroup: THREE.Group | null = null;
  private readonly oceanBgColor = new THREE.Color('#082a45');
  private updateOcean: ((elapsedSec: number, cameraPos: THREE.Vector3) => void) | null = null;
  private setOceanQuality: ((quality: GraphicsQuality) => void) | null = null;
  private updateAmbientVehicles: ((elapsedSec: number) => void) | null = null;
  private updateAmbientParticles: ((elapsedSec: number) => void) | null = null;
  private ambientVehiclesGroup: THREE.Group | null = null;
  private ambientParticlesGroup: THREE.Group | null = null;
  private particleBursts: ParticleBurstSystem | null = null;
  private oceanStartAt = 0;
  private oceanIdleTimer: number | null = null;
  private reducedMotion = false;
  private graphicsQuality: GraphicsQuality = 'quality';
  private labelsDirty = true;
  private pendingPointerMove: PointerEvent | null = null;
  private isDraggingCamera = false;
  private readonly prevCamPos = new THREE.Vector3();
  private readonly prevTargetPos = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private cameraBlurInitialized = false;
  private cameraMotionBlur = 0;

  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly pointerListeners = new Set<
    (event: {
      readonly id: TerritoryId;
      readonly kind: TerritoryPointerKind;
      readonly shiftKey?: boolean;
    }) => void
  >();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNDC = new THREE.Vector2();
  private readonly activeEffects: ActiveEffect[] = [];
  private readonly territoryShakes = new Map<TerritoryId, TerritoryShake>();

  private lastView: MapViewModel | null = null;
  private hoveredId: TerritoryId | null = null;
  private pointerDownPos: { x: number; y: number } | null = null;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  private readonly onPointerMove = (event: PointerEvent) => {
    this.pendingPointerMove = event;
    this.requestRender();
  };
  private readonly onPointerDown = (event: PointerEvent) => {
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
    this.isDraggingCamera = true;
  };
  private readonly onPointerUp = (event: PointerEvent) => {
    this.isDraggingCamera = false;
    this.handlePointerUp(event);
  };
  private readonly onPointerLeave = () => this.clearHover();
  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
  };
  private readonly onContextRestored = () => {
    if (this.disposed) return;
    if (this.renderer && this.graphicsQuality === 'quality') {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.labelsDirty = true;
    this.requestRender();
  };
  private readonly onVisibilityChange = () => {
    if (!document.hidden && !this.disposed && this.graphicsQuality === 'quality') {
      this.requestRender();
    }
  };

  async mount(container: HTMLElement): Promise<void> {
    this.container = container;
    const { geo, meta } = await loadBoardGeoAssets();
    if (this.disposed) return;

    this.geo = geo;
    this.meta = meta;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = this.oceanBgColor;
    scene.fog = new THREE.Fog('#082942', 145, 250);
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(38, width / height, 1, 320);
    camera.position.copy(DEFAULT_CAMERA_POS);
    this.camera = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    const isEco = this.graphicsQuality === 'performance';
    renderer.setPixelRatio(isEco ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isEco;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.position = 'relative';
    renderer.domElement.style.zIndex = '1';
    renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer = renderer;

    // Blurred snapshot canvas displayed behind the sharp focused continent during spotlight mode.
    const backdropCanvas = document.createElement('canvas');
    backdropCanvas.width = renderer.domElement.width;
    backdropCanvas.height = renderer.domElement.height;
    backdropCanvas.style.position = 'absolute';
    backdropCanvas.style.inset = '0';
    backdropCanvas.style.width = '100%';
    backdropCanvas.style.height = '100%';
    backdropCanvas.style.zIndex = '0';
    backdropCanvas.style.pointerEvents = 'none';
    backdropCanvas.style.filter = 'blur(5.5px) brightness(0.62)';
    backdropCanvas.style.display = 'none';
    this.backdropCanvas = backdropCanvas;
    this.backdropCtx = backdropCanvas.getContext('2d');

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(width, height);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0';
    labelRenderer.domElement.style.left = '0';
    labelRenderer.domElement.style.zIndex = '2';
    labelRenderer.domElement.style.pointerEvents = 'none';
    this.labelRenderer = labelRenderer;

    container.style.position = container.style.position || 'relative';
    container.innerHTML = '';
    container.append(backdropCanvas, renderer.domElement, labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 26;
    controls.maxDistance = 155;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = 1.15;
    controls.addEventListener('change', () => {
      this.clampControlsTarget();
      this.labelsDirty = true;
      this.requestRender();
    });
    this.controls = controls;

    scene.add(buildTableLighting());

    const decor = buildWarTableDecor(geo, () => this.requestRender());
    const seaRoutes = buildSeaRoutesLayer(meta, geo.bounds);
    const ambientVehicles = buildAmbientVehiclesLayer();
    const ambientParticles = buildAmbientParticlesLayer(geo.bounds);
    ambientVehicles.group.visible = this.graphicsQuality === 'quality';
    ambientParticles.group.visible = this.graphicsQuality === 'quality';
    this.ambientVehiclesGroup = ambientVehicles.group;
    this.ambientParticlesGroup = ambientParticles.group;
    decor.group.add(seaRoutes.group, ambientVehicles.group, ambientParticles.group);
    scene.add(decor.group);
    this.decorGroup = decor.group;
    this.updateOcean = decor.updateOcean;
    this.setOceanQuality = decor.setQuality;
    this.setOceanQuality(this.graphicsQuality);
    this.updateAmbientVehicles = ambientVehicles.update;
    this.updateAmbientParticles = ambientParticles.update;
    this.oceanStartAt = performance.now();
    this.reducedMotion = Boolean(
      typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.disposables.push(
      ...decor.disposables,
      ...seaRoutes.disposables,
      ...ambientVehicles.disposables,
      ...ambientParticles.disposables
    );

    const territoryLayer = buildTerritoryLayer(geo, () => this.requestRender());
    scene.add(territoryLayer.group);
    this.territoryLayer = territoryLayer;
    this.disposables.push(...territoryLayer.disposables);

    const tokensLayer = buildArmyTokensLayer(meta);
    scene.add(tokensLayer.group);
    this.tokensLayer = tokensLayer;
    this.disposables.push(...tokensLayer.disposables);

    const effectsGroup = new THREE.Group();
    scene.add(effectsGroup);
    this.effectsGroup = effectsGroup;
    this.particleBursts = new ParticleBurstSystem(effectsGroup);
    this.labelsDirty = true;
    this.cameraBlurInitialized = false;
    this.cameraMotionBlur = 0;

    // Static shadow map baked once after scene creation.
    renderer.shadowMap.needsUpdate = true;

    const canvas = renderer.domElement;
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (this.lastView) {
      this.applyViewToScene(this.lastView);
    }

    this.requestRender();
  }

  update(view: MapViewModel): void {
    this.lastView = view;
    this.applyViewToScene(view);
    this.requestRender();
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
    if (!this.effectsGroup || !this.meta) return;

    const now = performance.now();

    if (effect.type === 'attack') {
      const [fx, fz] = this.meta.territories[effect.from].anchor;
      const [tx, tz] = this.meta.territories[effect.to].anchor;
      const start = new THREE.Vector3(fx, TERRITORY_TOP_Y + 0.6, fz);
      const end = new THREE.Vector3(tx, TERRITORY_TOP_Y + 0.6, tz);
      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
      mid.y += Math.max(3.5, start.distanceTo(end) * 0.25);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

      // Dramatic attack choreography: attacker recoils, artillery + ember trail arcs across, then heavy defender impact.
      const impactAt = now + 560;
      this.territoryShakes.set(effect.from, {
        startedAt: now,
        durationMs: 650,
        intensity: 0.42,
        isDefender: false,
      });
      this.territoryShakes.set(effect.to, {
        startedAt: impactAt,
        durationMs: 950,
        intensity: 0.88,
        isDefender: true,
      });

      const trailSpecs = [
        { delay: 0, radius: 0.62, color: TABLE_THEME.attackHighlight },
        { delay: 55, radius: 0.44, color: '#fb923c' },
        { delay: 110, radius: 0.3, color: '#fde047' },
      ];
      for (const spec of trailSpecs) {
        const orbGeo = new THREE.SphereGeometry(spec.radius, 12, 12);
        const orbMat = new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: spec.delay === 0 ? 1 : 0.78,
        });
        const orb = new THREE.Mesh(orbGeo, orbMat);
        orb.visible = spec.delay === 0;
        this.effectsGroup.add(orb);

        this.activeEffects.push({
          object: orb,
          startedAt: now + spec.delay,
          durationMs: 680,
          update: (t) => {
            orb.position.copy(curve.getPoint(t));
            orb.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.6);
            orbMat.opacity = (spec.delay === 0 ? 1 : 0.78) * (1 - t * 0.25);
          },
          dispose: () => {
            orbGeo.dispose();
            orbMat.dispose();
          },
        });
      }

      // Velocity-aligned motion-blur tracer streak following the ballistic arc.
      const streakGeo = new THREE.CylinderGeometry(0.08, 0.24, 3.1, 8);
      const streakMat = new THREE.MeshBasicMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const streak = new THREE.Mesh(streakGeo, streakMat);
      this.effectsGroup.add(streak);
      const tanVec = new THREE.Vector3();

      this.activeEffects.push({
        object: streak,
        startedAt: now,
        durationMs: 680,
        update: (t) => {
          streak.position.copy(curve.getPoint(t));
          curve.getTangent(t, tanVec);
          streak.quaternion.setFromUnitVectors(this.upAxis, tanVec);
          streak.scale.set(1, 0.65 + Math.sin(t * Math.PI) * 0.85, 1);
          streakMat.opacity = (1 - t * 0.45) * 0.72;
        },
        dispose: () => {
          streakGeo.dispose();
          streakMat.dispose();
        },
      });

      if (this.graphicsQuality === 'quality') {
        this.particleBursts?.spawnAttackBurst(start, end, now);
      }
      // Impact flash sphere bursting when shell hits the defender.
      const flashGeo = new THREE.SphereGeometry(1.15, 16, 16);
      const flashMat = new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0.92,
      });
      const flash = new THREE.Mesh(flashGeo, flashMat);
      flash.position.set(tx, TERRITORY_TOP_Y + 0.55, tz);
      flash.visible = false;
      this.effectsGroup.add(flash);

      this.activeEffects.push({
        object: flash,
        startedAt: impactAt,
        durationMs: 420,
        update: (t) => {
          flash.scale.setScalar(0.5 + t * 2.2);
          flashMat.opacity = (1 - t) * 0.9;
        },
        dispose: () => {
          flashGeo.dispose();
          flashMat.dispose();
        },
      });

      // Double concentric shockwave blast rings expanding on impact.
      const ringSpecs = [
        { delay: 0, durationMs: 820, color: '#f97316', maxScale: 3.6 },
        { delay: 140, durationMs: 740, color: '#ef4444', maxScale: 2.9 },
      ];
      for (const spec of ringSpecs) {
        const blastGeo = new THREE.RingGeometry(0.65, 1.4, 28);
        blastGeo.rotateX(-Math.PI / 2);
        const blastMat = new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        });
        const blast = new THREE.Mesh(blastGeo, blastMat);
        blast.position.set(tx, TERRITORY_TOP_Y + 0.32, tz);
        blast.visible = false;
        this.effectsGroup.add(blast);

        this.activeEffects.push({
          object: blast,
          startedAt: impactAt + spec.delay,
          durationMs: spec.durationMs,
          update: (t) => {
            blast.scale.setScalar(0.75 + t * spec.maxScale);
            blastMat.opacity = (1 - t) * 0.88;
          },
          dispose: () => {
            blastGeo.dispose();
            blastMat.dispose();
          },
        });
      }
    } else {
      const [ax, az] = this.meta.territories[effect.territoryId].anchor;
      const ringGeo = new THREE.RingGeometry(0.8, 1.3, 28);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: effect.type === 'conquest' ? ARMY_PALETTE[effect.color].emblem : TABLE_THEME.brass,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(ax, TERRITORY_TOP_Y + 0.25, az);
      this.effectsGroup.add(ring);

      if (this.graphicsQuality === 'quality') {
        const burstOrigin = new THREE.Vector3(ax, TERRITORY_TOP_Y + 0.35, az);
        if (effect.type === 'conquest') {
          this.particleBursts?.spawnConquestBurst(burstOrigin, ARMY_PALETTE[effect.color].emblem, now);
        } else {
          this.particleBursts?.spawnReinforceBurst(burstOrigin, ARMY_PALETTE[effect.color].emblem, now);
        }
      }

      this.activeEffects.push({
        object: ring,
        startedAt: now,
        durationMs: effect.type === 'conquest' ? 620 : 420,
        update: (t) => {
          const scale = 1 + t * (effect.type === 'conquest' ? 3.4 : 2.1);
          ring.scale.setScalar(scale);
          ringMat.opacity = (1 - t) * 0.9;
        },
        dispose: () => {
          ringGeo.dispose();
          ringMat.dispose();
        },
      });
    }

    this.requestRender();
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    const isEco = quality === 'performance';
    this.setOceanQuality?.(quality);
    if (this.ambientVehiclesGroup) {
      this.ambientVehiclesGroup.visible = !isEco;
    }
    if (this.ambientParticlesGroup) {
      this.ambientParticlesGroup.visible = !isEco;
    }
    if (this.renderer) {
      this.renderer.setPixelRatio(isEco ? 1 : Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = !isEco;
      if (isEco) {
        this.cameraMotionBlur = 0;
        if (this.renderer.domElement.style.filter) {
          this.renderer.domElement.style.filter = '';
        }
      } else {
        this.renderer.shadowMap.needsUpdate = true;
      }
      if (this.container) {
        this.renderer.setSize(
          Math.max(1, this.container.clientWidth),
          Math.max(1, this.container.clientHeight)
        );
      }
    }
    if (isEco && this.oceanIdleTimer !== null) {
      window.clearTimeout(this.oceanIdleTimer);
      this.oceanIdleTimer = null;
    }
    this.labelsDirty = true;
    this.requestRender();
  }

  resetCamera(): void {
    if (!this.camera || !this.controls) return;
    this.camera.position.copy(DEFAULT_CAMERA_POS);
    this.controls.target.copy(DEFAULT_TARGET);
    this.controls.update();
    this.labelsDirty = true;
    this.requestRender();
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.oceanIdleTimer !== null) {
      window.clearTimeout(this.oceanIdleTimer);
      this.oceanIdleTimer = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.updateOcean = null;
    this.setOceanQuality = null;
    this.updateAmbientVehicles = null;
    this.updateAmbientParticles = null;
    this.ambientVehiclesGroup = null;
    this.ambientParticlesGroup = null;
    this.pendingPointerMove = null;
    this.particleBursts?.dispose();
    this.particleBursts = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    const canvas = this.renderer?.domElement;
    if (canvas) {
      canvas.removeEventListener('pointermove', this.onPointerMove);
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('pointerup', this.onPointerUp);
      canvas.removeEventListener('pointerleave', this.onPointerLeave);
      canvas.removeEventListener('webglcontextlost', this.onContextLost);
      canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }

    for (const eff of this.activeEffects) {
      this.effectsGroup?.remove(eff.object);
      eff.dispose();
    }
    this.activeEffects.length = 0;
    this.territoryShakes.clear();

    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;

    this.controls?.dispose();
    this.renderer?.dispose();
    this.backdropCanvas = null;
    this.backdropCtx = null;
    this.decorGroup = null;
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.pointerListeners.clear();
  }

  private applyViewToScene(view: MapViewModel): void {
    if (!this.territoryLayer || !this.tokensLayer) return;

    const focusedContinent: ContinentId | null = view.focusedContinentId ?? null;

    for (const territory of CLASSIC_BOARD.territories) {
      const entry = this.territoryLayer.entries[territory.id];
      const visual = view.territories[territory.id];
      const palette = ARMY_PALETTE[visual.ownerColor];
      const inFocusedContinent =
        focusedContinent !== null && territory.continent === focusedContinent;

      entry.material.color.set(palette.fill);
      if (visual.dimmed && !inFocusedContinent) {
        entry.material.color.multiplyScalar(0.68);
      }

      // Crisp black border on every territory.
      entry.borderMaterial.opacity = visual.dimmed && !inFocusedContinent ? 0.46 : 0.85;

      const isHovered = this.hoveredId === territory.id;
      if (inFocusedContinent) {
        entry.targetLift = isHovered ? 0.92 : 0.72;
        entry.material.emissive.set(palette.emblem);
        entry.material.emissiveIntensity = isHovered ? 0.3 : 0.2;
      } else if (visual.highlight === 'selected') {
        entry.targetLift = 0.55;
        entry.material.emissive.set('#ffffff');
        entry.material.emissiveIntensity = 0.16;
      } else if (visual.highlight === 'attackTarget') {
        entry.targetLift = isHovered ? 0.45 : 0.2;
        entry.material.emissive.set(TABLE_THEME.attackHighlight);
        entry.material.emissiveIntensity = 0.22;
      } else if (visual.highlight === 'fortifyTarget') {
        entry.targetLift = isHovered ? 0.45 : 0.2;
        entry.material.emissive.set(TABLE_THEME.fortifyHighlight);
        entry.material.emissiveIntensity = 0.22;
      } else {
        entry.targetLift = isHovered ? 0.34 : 0;
        entry.material.emissive.set(palette.emblem);
        entry.material.emissiveIntensity = isHovered ? 0.16 : 0;
      }
    }

    this.tokensLayer.update(view, this.getCurrentLifts());
    this.labelsDirty = true;
    if (this.renderer && this.graphicsQuality === 'quality') {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  // Fast-path hover update: modifies only the affected territory instead of rebuilding all 42 labels.
  private updateHoverVisual(territoryId: TerritoryId | null): void {
    if (!territoryId || !this.territoryLayer || !this.lastView) return;
    const entry = this.territoryLayer.entries[territoryId];
    const visual = this.lastView.territories[territoryId];
    const palette = ARMY_PALETTE[visual.ownerColor];
    const focusedContinent: ContinentId | null = this.lastView.focusedContinentId ?? null;
    const inFocusedContinent =
      focusedContinent !== null &&
      CLASSIC_BOARD.territories.find((t) => t.id === territoryId)?.continent === focusedContinent;
    const isHovered = this.hoveredId === territoryId;

    if (inFocusedContinent) {
      entry.targetLift = isHovered ? 0.92 : 0.72;
      entry.material.emissive.set(palette.emblem);
      entry.material.emissiveIntensity = isHovered ? 0.3 : 0.2;
    } else if (visual.highlight === 'selected') {
      entry.targetLift = 0.55;
      entry.material.emissive.set('#ffffff');
      entry.material.emissiveIntensity = 0.16;
    } else if (visual.highlight === 'attackTarget') {
      entry.targetLift = isHovered ? 0.45 : 0.2;
      entry.material.emissive.set(TABLE_THEME.attackHighlight);
      entry.material.emissiveIntensity = 0.22;
    } else if (visual.highlight === 'fortifyTarget') {
      entry.targetLift = isHovered ? 0.45 : 0.2;
      entry.material.emissive.set(TABLE_THEME.fortifyHighlight);
      entry.material.emissiveIntensity = 0.22;
    } else {
      entry.targetLift = isHovered ? 0.34 : 0;
      entry.material.emissive.set(palette.emblem);
      entry.material.emissiveIntensity = isHovered ? 0.16 : 0;
    }
  }

  private getCurrentLifts(): Record<TerritoryId, number> {
    const lifts = {} as Record<TerritoryId, number>;
    if (!this.territoryLayer) return lifts;
    for (const territory of CLASSIC_BOARD.territories) {
      lifts[territory.id] = this.territoryLayer.entries[territory.id].currentLift;
    }
    return lifts;
  }

  private clampControlsTarget(): void {
    if (!this.controls || !this.geo) return;
    const { minX, maxX, minZ, maxZ } = this.geo.bounds;
    this.controls.target.x = Math.max(minX + 4, Math.min(maxX - 4, this.controls.target.x));
    this.controls.target.z = Math.max(minZ + 4, Math.min(maxZ - 4, this.controls.target.z));
    this.controls.target.y = 0;
  }

  private handleResize(): void {
    if (!this.container || !this.renderer || !this.labelRenderer || !this.camera) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
    if (this.backdropCanvas) {
      this.backdropCanvas.width = this.renderer.domElement.width;
      this.backdropCanvas.height = this.renderer.domElement.height;
    }
    this.labelsDirty = true;
    this.requestRender();
  }

  private pickTerritory(event: PointerEvent): TerritoryId | null {
    if (!this.renderer || !this.camera || !this.territoryLayer) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.territoryLayer.pickMeshes, false);
    const hitId = hits[0]?.object.userData['territoryId'] as TerritoryId | undefined;
    return hitId ?? null;
  }

  private handlePointerMove(event: PointerEvent): void {
    if (this.isDraggingCamera) return;
    const picked = this.pickTerritory(event);
    if (picked === this.hoveredId) return;

    const prev = this.hoveredId;
    if (prev) {
      this.emitPointer(prev, 'leave');
    }
    this.hoveredId = picked;
    if (this.renderer) {
      this.renderer.domElement.style.cursor = picked ? 'pointer' : 'grab';
    }
    if (picked) {
      this.emitPointer(picked, 'hover');
    }
    this.updateHoverVisual(prev);
    this.updateHoverVisual(picked);
  }

  private handlePointerUp(event: PointerEvent): void {
    if (!this.pointerDownPos) return;
    const dist = Math.hypot(
      event.clientX - this.pointerDownPos.x,
      event.clientY - this.pointerDownPos.y
    );
    this.pointerDownPos = null;
    if (dist >= 6) return; // Ignore camera orbit drags.

    const picked = this.pickTerritory(event);
    if (picked) {
      this.emitPointer(picked, 'click', event.shiftKey);
    }
  }

  private clearHover(): void {
    this.isDraggingCamera = false;
    this.pendingPointerMove = null;
    if (!this.hoveredId) return;
    const prev = this.hoveredId;
    this.hoveredId = null;
    this.emitPointer(prev, 'leave');
    this.updateHoverVisual(prev);
    this.requestRender();
  }

  private emitPointer(id: TerritoryId, kind: TerritoryPointerKind, shiftKey = false): void {
    for (const listener of this.pointerListeners) {
      listener(shiftKey ? { id, kind, shiftKey } : { id, kind });
    }
  }

  // On-demand render loop: runs ONLY while animating lifts, pulsing targets, effects, or damping.
  private requestRender(): void {
    if (this.disposed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => this.renderFrame());
  }

  private renderFrame(): void {
    this.rafId = null;
    if (this.disposed || !this.renderer || !this.labelRenderer || !this.scene || !this.camera) {
      return;
    }

    let needsMoreFrames = false;

    // Throttle raycasting to at most once per animation frame (skipped while dragging camera).
    if (this.pendingPointerMove) {
      const moveEvent = this.pendingPointerMove;
      this.pendingPointerMove = null;
      this.handlePointerMove(moveEvent);
    }

    if (this.controls) {
      const moved = this.controls.update();
      if (moved) {
        this.labelsDirty = true;
        needsMoreFrames = true;
      }
    }

    const now = performance.now();
    const isEco = this.graphicsQuality === 'performance';
    // Respect OS reduced-motion only for camera blur; explicit Quality mode always animates ambient life.
    const oceanElapsedSec = isEco ? 0 : (now - this.oceanStartAt) * 0.001;
    if (!isEco) {
      this.updateOcean?.(oceanElapsedSec, this.camera.position);
      this.updateAmbientVehicles?.(oceanElapsedSec);
      this.updateAmbientParticles?.(oceanElapsedSec);
    } else {
      this.updateOcean?.(0, this.camera.position);
    }

    if (this.particleBursts?.update(now)) {
      needsMoreFrames = true;
    }

    // Smooth camera velocity motion blur in Quality mode (disabled in Performance/spotlight/reduced-motion).
    const focusedNow: ContinentId | null = this.lastView?.focusedContinentId ?? null;
    if (this.controls) {
      if (!this.cameraBlurInitialized) {
        this.prevCamPos.copy(this.camera.position);
        this.prevTargetPos.copy(this.controls.target);
        this.cameraBlurInitialized = true;
      }
      const speed =
        this.camera.position.distanceTo(this.prevCamPos) +
        this.controls.target.distanceTo(this.prevTargetPos);
      this.prevCamPos.copy(this.camera.position);
      this.prevTargetPos.copy(this.controls.target);

      const targetBlur =
        isEco || this.reducedMotion || focusedNow !== null
          ? 0
          : Math.min(1.35, Math.max(0, (speed - 0.55) * 0.24));
      this.cameraMotionBlur +=
        (targetBlur - this.cameraMotionBlur) * (targetBlur > this.cameraMotionBlur ? 0.35 : 0.2);

      if (this.cameraMotionBlur > 0.06) {
        this.renderer.domElement.style.filter = `blur(${this.cameraMotionBlur.toFixed(2)}px) saturate(1.04)`;
        needsMoreFrames = true;
      } else {
        this.cameraMotionBlur = 0;
        if (this.renderer.domElement.style.filter) {
          this.renderer.domElement.style.filter = '';
        }
      }
    }

    if (this.territoryLayer && this.lastView) {
      let liftChanged = false;
      for (const territory of CLASSIC_BOARD.territories) {
        const entry = this.territoryLayer.entries[territory.id];
        const delta = entry.targetLift - entry.currentLift;
        if (Math.abs(delta) > 0.006) {
          entry.currentLift += delta * 0.22;
          entry.group.position.y = entry.currentLift;
          liftChanged = true;
          needsMoreFrames = true;
        } else if (delta !== 0) {
          entry.currentLift = entry.targetLift;
          entry.group.position.y = entry.currentLift;
          liftChanged = true;
        }

        const visual = this.lastView.territories[territory.id];
        if (visual.highlight === 'attackTarget' || visual.highlight === 'fortifyTarget') {
          entry.material.emissiveIntensity = 0.16 + Math.sin(now * 0.006) * 0.14;
          needsMoreFrames = true;
        }
      }

      if (this.territoryShakes.size > 0) {
        let restoreView = false;
        for (const [tid, shake] of this.territoryShakes.entries()) {
          if (now < shake.startedAt) {
            needsMoreFrames = true;
            continue;
          }
          const entry = this.territoryLayer.entries[tid];
          const progress = Math.min(1, (now - shake.startedAt) / shake.durationMs);
          if (progress >= 1) {
            entry.group.position.x = 0;
            entry.group.position.z = 0;
            this.territoryShakes.delete(tid);
            restoreView = true;
          } else {
            const decay = 1 - progress;
            entry.group.position.x = Math.sin(progress * 44) * shake.intensity * decay;
            entry.group.position.z = Math.cos(progress * 52) * shake.intensity * decay;
            entry.material.emissive.set(shake.isDefender ? '#ef4444' : '#f97316');
            entry.material.emissiveIntensity = 0.25 + Math.abs(Math.sin(progress * 26)) * 0.35 * decay;
            needsMoreFrames = true;
          }
        }
        if (restoreView) {
          this.applyViewToScene(this.lastView);
        }
      }

      if (liftChanged && this.tokensLayer) {
        this.tokensLayer.update(this.lastView, this.getCurrentLifts());
        this.labelsDirty = true;
      }
    }

    for (let i = this.activeEffects.length - 1; i >= 0; i--) {
      const effect = this.activeEffects[i];
      if (!effect) continue;
      if (now < effect.startedAt) {
        effect.object.visible = false;
        needsMoreFrames = true;
        continue;
      }
      effect.object.visible = true;
      const progress = Math.min(1, (now - effect.startedAt) / effect.durationMs);
      effect.update(progress);
      if (progress >= 1) {
        this.effectsGroup?.remove(effect.object);
        effect.dispose();
        this.activeEffects.splice(i, 1);
      } else {
        needsMoreFrames = true;
      }
    }

    const focusedContinent: ContinentId | null = this.lastView?.focusedContinentId ?? null;

    if (
      focusedContinent &&
      this.territoryLayer &&
      this.decorGroup &&
      this.backdropCanvas &&
      this.backdropCtx &&
      this.tokensLayer
    ) {
      // Pass 1: render ocean + non-focused continents, copy to blurred backdrop canvas.
      this.scene.background = this.oceanBgColor;
      this.renderer.setClearAlpha(1);
      this.decorGroup.visible = true;
      if (this.effectsGroup) this.effectsGroup.visible = false;
      for (const territory of CLASSIC_BOARD.territories) {
        this.territoryLayer.entries[territory.id].group.visible =
          territory.continent !== focusedContinent;
      }
      this.tokensLayer.setPassFilter(focusedContinent, 'background');
      this.renderer.render(this.scene, this.camera);

      this.backdropCtx.clearRect(0, 0, this.backdropCanvas.width, this.backdropCanvas.height);
      this.backdropCtx.drawImage(this.renderer.domElement, 0, 0);
      this.backdropCanvas.style.display = 'block';

      // Pass 2: render ONLY the focused continent sharply on a transparent canvas above the blur.
      this.scene.background = null;
      this.renderer.setClearAlpha(0);
      this.decorGroup.visible = false;
      if (this.effectsGroup) this.effectsGroup.visible = true;
      for (const territory of CLASSIC_BOARD.territories) {
        this.territoryLayer.entries[territory.id].group.visible =
          territory.continent === focusedContinent;
      }
      this.tokensLayer.setPassFilter(focusedContinent, 'foreground');
      this.renderer.render(this.scene, this.camera);

      // Restore visibility immediately so Raycaster picking sees all territories.
      this.decorGroup.visible = true;
      if (this.effectsGroup) this.effectsGroup.visible = true;
      for (const territory of CLASSIC_BOARD.territories) {
        this.territoryLayer.entries[territory.id].group.visible = true;
      }
      this.tokensLayer.setPassFilter(focusedContinent, 'all');
    } else {
      if (this.backdropCanvas) {
        this.backdropCanvas.style.display = 'none';
      }
      this.scene.background = this.oceanBgColor;
      this.renderer.setClearAlpha(1);
      if (this.decorGroup) this.decorGroup.visible = true;
      if (this.effectsGroup) this.effectsGroup.visible = true;
      if (this.territoryLayer) {
        for (const territory of CLASSIC_BOARD.territories) {
          this.territoryLayer.entries[territory.id].group.visible = true;
        }
      }
      this.tokensLayer?.setPassFilter(null, 'all');
      this.renderer.render(this.scene, this.camera);
    }

    if (this.labelsDirty) {
      this.labelRenderer.render(this.scene, this.camera);
      this.labelsDirty = false;
    }

    if (needsMoreFrames) {
      this.requestRender();
    } else if (this.graphicsQuality === 'quality' && !this.disposed && !document.hidden) {
      if (this.oceanIdleTimer === null) {
        this.oceanIdleTimer = window.setTimeout(() => {
          this.oceanIdleTimer = null;
          if (!this.disposed && this.graphicsQuality === 'quality' && !document.hidden) {
            this.requestRender();
          }
        }, 33);
      }
    }
  }
}

