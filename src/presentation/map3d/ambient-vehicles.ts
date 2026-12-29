import * as THREE from 'three';
import { PLANE_ROUTES, SHIP_ROUTES } from '@/presentation/map/ambient-routes';
import { TABLE_THEME } from '@/presentation/map/palette';

export interface AmbientVehiclesLayer {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
  readonly update: (elapsedSec: number) => void;
}

interface AnimatedShip {
  readonly root: THREE.Group;
  readonly wake: THREE.Mesh;
  readonly wakeMat: THREE.MeshBasicMaterial;
  readonly curve: THREE.CatmullRomCurve3;
  readonly durationSec: number;
  readonly initialPhase: number;
  readonly waveOffset: number;
}

interface AnimatedPlane {
  readonly root: THREE.Group;
  readonly shadow: THREE.Mesh;
  readonly contrailL: THREE.Mesh;
  readonly contrailR: THREE.Mesh;
  readonly propLeft: THREE.Mesh;
  readonly propRight: THREE.Mesh;
  readonly curve: THREE.CatmullRomCurve3;
  readonly altitude: number;
  readonly durationSec: number;
  readonly initialPhase: number;
  readonly bobOffset: number;
}

interface SharedMaterials {
  readonly hullMat: THREE.MeshStandardMaterial;
  readonly keelMat: THREE.MeshStandardMaterial;
  readonly deckMat: THREE.MeshStandardMaterial;
  readonly brassMat: THREE.MeshStandardMaterial;
  readonly fuselageMat: THREE.MeshStandardMaterial;
  readonly wingMat: THREE.MeshStandardMaterial;
  readonly tailMat: THREE.MeshStandardMaterial;
  readonly propMat: THREE.MeshBasicMaterial;
  readonly contrailMat: THREE.MeshBasicMaterial;
  readonly shipShadowMat: THREE.MeshBasicMaterial;
  readonly shadowMat: THREE.MeshBasicMaterial;
}

interface SharedGeometries {
  readonly hullGeo: THREE.ExtrudeGeometry;
  readonly keelGeo: THREE.ExtrudeGeometry;
  readonly bridgeGeo: THREE.BoxGeometry;
  readonly upperBridgeGeo: THREE.BoxGeometry;
  readonly funnelGeo: THREE.CylinderGeometry;
  readonly mastGeo: THREE.CylinderGeometry;
  readonly wakeGeo: THREE.PlaneGeometry;
  readonly shipShadowGeo: THREE.PlaneGeometry;
  readonly fuselageGeo: THREE.CylinderGeometry;
  readonly noseGeo: THREE.ConeGeometry;
  readonly wingGeo: THREE.ExtrudeGeometry;
  readonly tailWingGeo: THREE.ExtrudeGeometry;
  readonly finGeo: THREE.BoxGeometry;
  readonly nacelleGeo: THREE.CylinderGeometry;
  readonly propGeo: THREE.CircleGeometry;
  readonly contrailGeo: THREE.PlaneGeometry;
  readonly shadowGeo: THREE.PlaneGeometry;
}

function createSharedGeometries(): SharedGeometries {
  // Sleek ship hull in XZ plane, pointed bow along +Z, flat stern at -Z.
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 1.05);
  hullShape.quadraticCurveTo(0.32, 0.52, 0.34, -0.35);
  hullShape.lineTo(0.28, -0.95);
  hullShape.lineTo(-0.28, -0.95);
  hullShape.lineTo(-0.34, -0.35);
  hullShape.quadraticCurveTo(-0.32, 0.52, 0, 1.05);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.24,
    bevelEnabled: false,
    curveSegments: 8,
  });
  hullGeo.rotateX(Math.PI / 2);

  const keelGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.1,
    bevelEnabled: false,
    curveSegments: 6,
  });
  keelGeo.rotateX(Math.PI / 2);
  keelGeo.scale(1.03, 1, 1.02);

  const bridgeGeo = new THREE.BoxGeometry(0.36, 0.24, 0.62);
  const upperBridgeGeo = new THREE.BoxGeometry(0.26, 0.18, 0.34);
  const funnelGeo = new THREE.CylinderGeometry(0.085, 0.105, 0.26, 8);
  const mastGeo = new THREE.CylinderGeometry(0.018, 0.024, 0.42, 6);

  // V-wake flat plane trailing behind the ship stern (-Z).
  const wakeGeo = new THREE.PlaneGeometry(1.15, 2.5);
  wakeGeo.rotateX(-Math.PI / 2);

  const shipShadowGeo = new THREE.PlaneGeometry(1.25, 2.45);
  shipShadowGeo.rotateX(-Math.PI / 2);

  // Airplane fuselage aligned along +Z (nose forward).
  const fuselageGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.55, 8);
  fuselageGeo.rotateX(Math.PI / 2);

  const noseGeo = new THREE.ConeGeometry(0.11, 0.38, 8);
  noseGeo.rotateX(Math.PI / 2);

  // Swept main wing silhouette extruded cleanly.
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.32);
  wingShape.lineTo(1.22, -0.2);
  wingShape.lineTo(1.16, -0.44);
  wingShape.lineTo(0, -0.22);
  wingShape.lineTo(-1.16, -0.44);
  wingShape.lineTo(-1.22, -0.2);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.055,
    bevelEnabled: false,
  });
  wingGeo.rotateX(-Math.PI / 2);

  const tailWingShape = new THREE.Shape();
  tailWingShape.moveTo(0, 0.16);
  tailWingShape.lineTo(0.46, -0.1);
  tailWingShape.lineTo(0.42, -0.22);
  tailWingShape.lineTo(0, -0.1);
  tailWingShape.lineTo(-0.42, -0.22);
  tailWingShape.lineTo(-0.46, -0.1);
  tailWingShape.closePath();

  const tailWingGeo = new THREE.ExtrudeGeometry(tailWingShape, {
    depth: 0.04,
    bevelEnabled: false,
  });
  tailWingGeo.rotateX(-Math.PI / 2);

  const finGeo = new THREE.BoxGeometry(0.05, 0.34, 0.28);
  const nacelleGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.34, 6);
  nacelleGeo.rotateX(Math.PI / 2);

  const propGeo = new THREE.CircleGeometry(0.13, 8);
  const contrailGeo = new THREE.PlaneGeometry(0.065, 3.6);
  contrailGeo.rotateX(-Math.PI / 2);

  const shadowGeo = new THREE.PlaneGeometry(2.65, 2.25);
  shadowGeo.rotateX(-Math.PI / 2);

  return {
    hullGeo,
    keelGeo,
    bridgeGeo,
    upperBridgeGeo,
    funnelGeo,
    mastGeo,
    wakeGeo,
    shipShadowGeo,
    fuselageGeo,
    noseGeo,
    wingGeo,
    tailWingGeo,
    finGeo,
    nacelleGeo,
    propGeo,
    contrailGeo,
    shadowGeo,
  };
}

function buildShip(
  geo: SharedGeometries,
  mat: SharedMaterials,
  wakeMat: THREE.MeshBasicMaterial,
  scale: number
): { root: THREE.Group; wake: THREE.Mesh } {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const keel = new THREE.Mesh(geo.keelGeo, mat.keelMat);
  keel.position.y = 0.06;

  const hull = new THREE.Mesh(geo.hullGeo, mat.hullMat);
  hull.position.y = 0.24;
  hull.castShadow = true;

  const bridge = new THREE.Mesh(geo.bridgeGeo, mat.deckMat);
  bridge.position.set(0, 0.34, -0.18);
  bridge.castShadow = true;

  const upper = new THREE.Mesh(geo.upperBridgeGeo, mat.deckMat);
  upper.position.set(0, 0.52, -0.22);

  const funnel = new THREE.Mesh(geo.funnelGeo, mat.brassMat);
  funnel.position.set(0, 0.58, -0.44);

  const mast = new THREE.Mesh(geo.mastGeo, mat.hullMat);
  mast.position.set(0, 0.72, -0.12);

  const wake = new THREE.Mesh(geo.wakeGeo, wakeMat);
  wake.position.set(0, 0.015, -1.78);
  wake.renderOrder = 1;

  const contactShadow = new THREE.Mesh(geo.shipShadowGeo, mat.shipShadowMat);
  contactShadow.position.set(-0.22, -0.01, -0.2);
  contactShadow.renderOrder = 0;

  root.add(contactShadow, wake, keel, hull, bridge, upper, funnel, mast);
  return { root, wake };
}

function buildPlane(
  geo: SharedGeometries,
  mat: SharedMaterials,
  scale: number
): {
  root: THREE.Group;
  shadow: THREE.Mesh;
  contrailL: THREE.Mesh;
  contrailR: THREE.Mesh;
  propLeft: THREE.Mesh;
  propRight: THREE.Mesh;
} {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const fuselage = new THREE.Mesh(geo.fuselageGeo, mat.fuselageMat);
  const nose = new THREE.Mesh(geo.noseGeo, mat.tailMat);
  nose.position.set(0, 0, 0.94);

  const wing = new THREE.Mesh(geo.wingGeo, mat.wingMat);
  wing.position.set(0, 0.02, 0.08);

  const tailWing = new THREE.Mesh(geo.tailWingGeo, mat.wingMat);
  tailWing.position.set(0, 0.04, -0.64);

  const fin = new THREE.Mesh(geo.finGeo, mat.tailMat);
  fin.position.set(0, 0.2, -0.64);

  const stripe = new THREE.Mesh(geo.finGeo, mat.brassMat);
  stripe.scale.set(1.15, 0.22, 1.04);
  stripe.position.set(0, 0.24, -0.64);

  const nacelleL = new THREE.Mesh(geo.nacelleGeo, mat.hullMat);
  nacelleL.position.set(-0.46, -0.05, 0.06);
  const nacelleR = new THREE.Mesh(geo.nacelleGeo, mat.hullMat);
  nacelleR.position.set(0.46, -0.05, 0.06);

  const propLeft = new THREE.Mesh(geo.propGeo, mat.propMat);
  propLeft.position.set(-0.46, -0.05, 0.25);
  const propRight = new THREE.Mesh(geo.propGeo, mat.propMat);
  propRight.position.set(0.46, -0.05, 0.25);

  const contrailL = new THREE.Mesh(geo.contrailGeo, mat.contrailMat);
  contrailL.position.set(-0.46, -0.02, -2.05);
  contrailL.renderOrder = 2;
  const contrailR = new THREE.Mesh(geo.contrailGeo, mat.contrailMat);
  contrailR.position.set(0.46, -0.02, -2.05);
  contrailR.renderOrder = 2;

  root.add(fuselage, nose, wing, tailWing, fin, stripe, nacelleL, nacelleR, propLeft, propRight, contrailL, contrailR);

  const shadow = new THREE.Mesh(geo.shadowGeo, mat.shadowMat);
  shadow.scale.setScalar(scale);
  shadow.renderOrder = 1;

  return { root, shadow, contrailL, contrailR, propLeft, propRight };
}

function createPlaneShadowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);
  ctx.filter = 'blur(4px)';
  ctx.fillStyle = 'rgba(2, 8, 18, 0.9)';
  ctx.beginPath();
  // Nose pointing toward -Y (maps to +Z in world after rotateX(-PI/2)).
  ctx.moveTo(0, -48);
  ctx.lineTo(8, -14);
  ctx.lineTo(52, 8);
  ctx.lineTo(50, 18);
  ctx.lineTo(8, 6);
  ctx.lineTo(7, 30);
  ctx.lineTo(24, 42);
  ctx.lineTo(22, 48);
  ctx.lineTo(0, 42);
  ctx.lineTo(-22, 48);
  ctx.lineTo(-24, 42);
  ctx.lineTo(-7, 30);
  ctx.lineTo(-8, 6);
  ctx.lineTo(-50, 18);
  ctx.lineTo(-52, 8);
  ctx.lineTo(-8, -14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createWakeTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 64, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(224, 242, 254, 0.85)');
  grad.addColorStop(0.35, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0.0)');

  ctx.strokeStyle = grad;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(28, 6);
  ctx.lineTo(6, 118);
  ctx.moveTo(36, 6);
  ctx.lineTo(58, 118);
  ctx.stroke();

  const innerGrad = ctx.createLinearGradient(0, 4, 0, 96);
  innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  innerGrad.addColorStop(1, 'rgba(224, 242, 254, 0.0)');
  ctx.strokeStyle = innerGrad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.lineTo(32, 92);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createShipShadowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 128);
  const grad = ctx.createRadialGradient(32, 64, 4, 32, 64, 30);
  grad.addColorStop(0, 'rgba(2, 8, 18, 0.72)');
  grad.addColorStop(1, 'rgba(2, 8, 18, 0)');
  ctx.save();
  ctx.translate(32, 64);
  ctx.scale(0.85, 1.85);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function buildAmbientVehiclesLayer(): AmbientVehiclesLayer {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const geo = createSharedGeometries();
  disposables.push(...Object.values(geo));

  const wakeTex = createWakeTexture();
  if (wakeTex) disposables.push(wakeTex);
  const shipShadowTex = createShipShadowTexture();
  if (shipShadowTex) disposables.push(shipShadowTex);
  const planeShadowTex = createPlaneShadowTexture();
  if (planeShadowTex) disposables.push(planeShadowTex);

  const mat: SharedMaterials = {
    hullMat: new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.58,
      metalness: 0.42,
    }),
    keelMat: new THREE.MeshStandardMaterial({
      color: '#7f1d1d',
      roughness: 0.72,
      metalness: 0.16,
    }),
    deckMat: new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.55,
      metalness: 0.25,
    }),
    brassMat: new THREE.MeshStandardMaterial({
      color: TABLE_THEME.brass,
      roughness: 0.38,
      metalness: 0.78,
    }),
    fuselageMat: new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.34,
      metalness: 0.56,
    }),
    wingMat: new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.42,
      metalness: 0.46,
    }),
    tailMat: new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      roughness: 0.45,
      metalness: 0.38,
    }),
    propMat: new THREE.MeshBasicMaterial({
      color: '#f8fafc',
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    contrailMat: new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    shipShadowMat: new THREE.MeshBasicMaterial({
      color: '#020812',
      map: shipShadowTex,
      transparent: true,
      opacity: shipShadowTex ? 0.55 : 0.24,
      depthWrite: false,
    }),
    shadowMat: new THREE.MeshBasicMaterial({
      color: '#020812',
      map: planeShadowTex,
      transparent: true,
      opacity: planeShadowTex ? 0.36 : 0.18,
      depthWrite: false,
    }),
  };
  disposables.push(...Object.values(mat));

  const ships: AnimatedShip[] = SHIP_ROUTES.map((spec, idx) => {
    const curve = new THREE.CatmullRomCurve3(
      spec.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      true,
      'catmullrom',
      0.5
    );
    const wakeMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      map: wakeTex,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(wakeMat);

    const { root, wake } = buildShip(geo, mat, wakeMat, spec.scale);
    group.add(root);
    return {
      root,
      wake,
      wakeMat,
      curve,
      durationSec: spec.durationSec,
      initialPhase: spec.initialPhase,
      waveOffset: idx * 1.37,
    };
  });

  const planes: AnimatedPlane[] = PLANE_ROUTES.map((spec, idx) => {
    const curve = new THREE.CatmullRomCurve3(
      spec.points.map(([x, z]) => new THREE.Vector3(x, spec.altitude, z)),
      true,
      'catmullrom',
      0.5
    );
    const { root, shadow, contrailL, contrailR, propLeft, propRight } = buildPlane(geo, mat, spec.scale);
    group.add(root, shadow);
    return {
      root,
      shadow,
      contrailL,
      contrailR,
      propLeft,
      propRight,
      curve,
      altitude: spec.altitude,
      durationSec: spec.durationSec,
      initialPhase: spec.initialPhase,
      bobOffset: idx * 1.91,
    };
  });

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const tanAhead = new THREE.Vector3();
  const crossVec = new THREE.Vector3();

  const update = (elapsedSec: number): void => {
    for (const ship of ships) {
      const u = (ship.initialPhase + elapsedSec / ship.durationSec) % 1;
      ship.curve.getPointAt(u, pos);
      ship.curve.getTangentAt(u, tan);

      const waveY = Math.sin(elapsedSec * 2.1 + ship.waveOffset) * 0.028;
      ship.root.position.set(pos.x, 0.02 + waveY, pos.z);
      ship.root.rotation.set(
        Math.sin(elapsedSec * 1.8 + ship.waveOffset) * 0.045,
        Math.atan2(tan.x, tan.z),
        Math.cos(elapsedSec * 1.45 + ship.waveOffset) * 0.055
      );

      const wakePulse = 0.9 + Math.sin(elapsedSec * 3.1 + ship.waveOffset) * 0.14;
      ship.wake.scale.set(0.95 + (wakePulse - 0.9) * 0.6, 1, wakePulse);
      ship.wakeMat.opacity = 0.5 + Math.sin(elapsedSec * 2.6 + ship.waveOffset) * 0.16;
    }

    for (const plane of planes) {
      const u = (plane.initialPhase + elapsedSec / plane.durationSec) % 1;
      plane.curve.getPointAt(u, pos);
      plane.curve.getTangentAt(u, tan);
      plane.curve.getTangentAt((u + 0.025) % 1, tanAhead);

      crossVec.crossVectors(tan, tanAhead);
      const bank = THREE.MathUtils.clamp(-crossVec.y * 2.4, -0.42, 0.42);
      const bobY = Math.sin(elapsedSec * 1.7 + plane.bobOffset) * 0.14;

      plane.root.position.set(pos.x, plane.altitude + bobY, pos.z);
      plane.root.rotation.set(0, Math.atan2(tan.x, tan.z), bank);

      plane.shadow.position.set(pos.x - 1.65, 1.16, pos.z - 1.55);
      plane.shadow.rotation.set(0, Math.atan2(tan.x, tan.z), 0);

      const propSpin = elapsedSec * 26 + plane.bobOffset;
      plane.propLeft.rotation.z = propSpin;
      plane.propRight.rotation.z = -propSpin;

      const trailScale = 0.92 + Math.sin(elapsedSec * 4.2 + plane.bobOffset) * 0.1;
      plane.contrailL.scale.z = trailScale;
      plane.contrailR.scale.z = trailScale;
    }
  };

  // Position all vehicles cleanly before first frame.
  update(0);

  return { group, disposables, update };
}

