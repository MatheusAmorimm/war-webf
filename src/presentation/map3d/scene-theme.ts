import * as THREE from 'three';
import type { BoardGeoData } from '@/presentation/map/geo-types';
import { TABLE_THEME } from '@/presentation/map/palette';
import { createBrushedBrassTextures, createWalnutWoodTextures } from './procedural-textures';

export interface TableDecor {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
  readonly updateOcean: (elapsedSec: number, cameraPos: THREE.Vector3) => void;
}

// Bakes a lightweight coastal bathymetry mask once at mount:
// R channel = wide shallow turquoise continental shelf, G channel = tight shoreline surf/foam band.
function buildCoastalBathymetryTexture(
  geo: BoardGeoData,
  tableW: number,
  tableH: number
): THREE.Texture {
  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }

  const width = 256;
  const height = 128;
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = width;
  shelfCanvas.height = height;
  const sCtx = shelfCanvas.getContext('2d');

  const shoreCanvas = document.createElement('canvas');
  shoreCanvas.width = width;
  shoreCanvas.height = height;
  const shCtx = shoreCanvas.getContext('2d');

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const oCtx = outCanvas.getContext('2d');

  if (!sCtx || !shCtx || !oCtx) {
    const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }

  const cx = (geo.bounds.minX + geo.bounds.maxX) / 2;
  const cz = (geo.bounds.minZ + geo.bounds.maxZ) / 2;
  const minX = cx - tableW / 2;
  const minZ = cz - tableH / 2;

  const traceLand = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    for (const mp of Object.values(geo.territories)) {
      for (const poly of mp) {
        for (const ring of poly) {
          if (ring.length < 3) continue;
          ring.forEach(([x, z], idx) => {
            const px = ((x - minX) / tableW) * width;
            const py = ((z - minZ) / tableH) * height;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
        }
      }
    }
  };

  sCtx.fillStyle = '#000000';
  sCtx.fillRect(0, 0, width, height);
  sCtx.save();
  sCtx.filter = 'blur(6px)';
  sCtx.fillStyle = '#ffffff';
  traceLand(sCtx);
  sCtx.fill();
  sCtx.restore();

  shCtx.fillStyle = '#000000';
  shCtx.fillRect(0, 0, width, height);
  shCtx.save();
  shCtx.filter = 'blur(1.8px)';
  shCtx.fillStyle = '#ffffff';
  traceLand(shCtx);
  shCtx.fill();
  shCtx.restore();

  const sImg = sCtx.getImageData(0, 0, width, height).data;
  const shImg = shCtx.getImageData(0, 0, width, height).data;
  const outImg = oCtx.createImageData(width, height);
  for (let i = 0; i < outImg.data.length; i += 4) {
    outImg.data[i] = sImg[i] ?? 0; // R = shelf depth
    outImg.data[i + 1] = shImg[i] ?? 0; // G = tight shoreline
    outImg.data[i + 2] = 0;
    outImg.data[i + 3] = 255;
  }
  oCtx.putImageData(outImg, 0, 0);

  const texture = new THREE.CanvasTexture(outCanvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

// Mixed boardgame + military war table: dark walnut frame, brushed brass trim, animated ocean with waves & surf foam.
export function buildWarTableDecor(geo: BoardGeoData): TableDecor {
  const bounds = geo.bounds;
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const padX = 7;
  const padZ = 6;
  const tableW = bounds.width + padX * 2;
  const tableH = bounds.height + padZ * 2;

  const coastMap = buildCoastalBathymetryTexture(geo, tableW, tableH);
  disposables.push(coastMap);

  // Subdivided ocean surface for smooth animated wave swells (kept safely beneath territories at y=0).
  const oceanGeo = new THREE.PlaneGeometry(tableW, tableH, 72, 40);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
    uCameraPos: { value: new THREE.Vector3(0, 74, 58) },
    uCoastMap: { value: coastMap },
    uDeep: { value: new THREE.Color('#041a2e') },
    uMid: { value: new THREE.Color('#0a3b5c') },
    uShallow: { value: new THREE.Color('#156f8f') },
    uTurquoise: { value: new THREE.Color('#24a3b5') },
    uFoam: { value: new THREE.Color('#d9f4ff') },
    uGrid: { value: new THREE.Color('#2c5876') },
    uHalfSize: { value: new THREE.Vector2(tableW / 2, tableH / 2) },
  };
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uHalfSize;
      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying vec3 vWaveNormal;
      varying vec2 vTableUv;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec2 p = worldPos.xz;
        vTableUv = vec2(p.x / (uHalfSize.x * 2.0) + 0.5, p.y / (uHalfSize.y * 2.0) + 0.5);

        // Damp wave amplitude near the wooden rails so water never clips the table frame.
        vec2 edge = abs(p / uHalfSize);
        float edgeDamp = (1.0 - smoothstep(0.84, 1.0, edge.x)) * (1.0 - smoothstep(0.82, 1.0, edge.y));

        // Four layered directional ocean swells + analytical slopes for crisp lighting.
        float p1 = dot(p, vec2(0.32, 0.16)) - uTime * 1.15;
        float p2 = dot(p, vec2(-0.24, 0.34)) - uTime * 0.92;
        float p3 = dot(p, vec2(0.54, -0.32)) + uTime * 1.45;
        float p4 = dot(p, vec2(-0.46, -0.52)) - uTime * 1.72;

        float a1 = 0.055;
        float a2 = 0.042;
        float a3 = 0.025;
        float a4 = 0.016;

        float h = (sin(p1) * a1 + sin(p2) * a2 + sin(p3) * a3 + sin(p4) * a4) * edgeDamp;
        float dhdx = (cos(p1) * a1 * 0.32 + cos(p2) * a2 * -0.24 + cos(p3) * a3 * 0.54 + cos(p4) * a4 * -0.46) * edgeDamp;
        float dhdz = (cos(p1) * a1 * 0.16 + cos(p2) * a2 * 0.34 + cos(p3) * a3 * -0.32 + cos(p4) * a4 * -0.52) * edgeDamp;

        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;
        vWaveNormal = normalize(vec3(-dhdx * 2.2, 1.0, -dhdz * 2.2));

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uCameraPos;
      uniform sampler2D uCoastMap;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uShallow;
      uniform vec3 uTurquoise;
      uniform vec3 uFoam;
      uniform vec3 uGrid;
      uniform vec2 uHalfSize;
      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying vec3 vWaveNormal;
      varying vec2 vTableUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.52;
        for (int i = 0; i < 3; i++) {
          val += vnoise(p) * amp;
          p = p * 2.07 + vec2(11.3, 5.7);
          amp *= 0.48;
        }
        return val;
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        vec2 uv = xz / uHalfSize;

        // Sample coastal bathymetry mask (R = wide turquoise shelf, G = tight shoreline).
        vec2 coast = texture2D(uCoastMap, clamp(vTableUv, 0.0, 1.0)).rg;
        float shelf = smoothstep(0.04, 0.65, coast.r);
        float shore = smoothstep(0.08, 0.72, coast.g);

        // Layered cross-scrolling micro-ripples for lively water surface normals & caustics.
        float rA = fbm(xz * 0.28 + vec2(uTime * 0.14, uTime * 0.08));
        float rB = fbm(xz * 0.44 + vec2(-uTime * 0.11, uTime * 0.15) + vec2(19.2, 7.4));
        float rAx = fbm(xz * 0.28 + vec2(0.18 + uTime * 0.14, uTime * 0.08));
        float rAz = fbm(xz * 0.28 + vec2(uTime * 0.14, 0.18 + uTime * 0.08));
        float rippleCombined = rA * 0.52 + rB * 0.48;

        vec3 microOffset = vec3((rA - rAx) * 0.58, 0.0, (rA - rAz) * 0.58);
        vec3 N = normalize(vWaveNormal + microOffset);
        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 H = normalize(uSunDir + V);

        // Rich ocean depth gradient transitioning to glowing turquoise along continental shelves.
        float vignette = smoothstep(0.0, 1.28, length(uv * vec2(0.84, 1.04)));
        vec3 base = mix(uMid, uDeep, vignette);
        float swellMask = smoothstep(-0.08, 0.11, vWaveHeight);
        vec3 col = mix(base, uShallow, swellMask * 0.36);
        col = mix(col, uShallow, shelf * 0.55);
        col = mix(col, uTurquoise, smoothstep(0.18, 0.85, shelf) * 0.58);

        // Sunlit underwater caustics intensified in shallow coastal waters.
        float caustics = smoothstep(0.54, 0.90, rippleCombined);
        col = mix(col, vec3(0.45, 0.86, 0.96), caustics * (0.14 + shelf * 0.22));

        // Animated shoreline surf rings pulsing softly along every coastline and island.
        float surfWave = sin(shore * 24.0 - uTime * 2.4 + rA * 2.2) * 0.5 + 0.5;
        float surfBand = smoothstep(0.06, 0.28, shore) * (1.0 - smoothstep(0.68, 0.95, shore));
        float surfFoam = surfBand * smoothstep(0.46, 0.92, surfWave);
        float tightEdgeFoam = smoothstep(0.32, 0.62, shore) * smoothstep(0.38, 0.82, rB);
        col = mix(col, uFoam, clamp(surfFoam * 0.62 + tightEdgeFoam * 0.42, 0.0, 0.82));

        // Subtle whitecap foam on the highest open-ocean wave crests.
        float whitecap = smoothstep(0.055, 0.125, vWaveHeight) * smoothstep(0.58, 0.86, rippleCombined);
        col = mix(col, uFoam, whitecap * 0.38);

        // Fresnel sky sheen + crisp Blinn-Phong sunlit specular glints dancing on wave crests.
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        col = mix(col, vec3(0.52, 0.80, 0.96), fresnel * 0.34);
        float specBroad = pow(max(dot(N, H), 0.0), 28.0);
        float specCrisp = pow(max(dot(N, H), 0.0), 110.0);
        col += vec3(0.85, 0.95, 1.0) * (specBroad * 0.16 + specCrisp * 0.48);

        // Subtle nautical latitude/longitude graticule (kept delicate beneath the waves).
        vec2 gridCoord = abs(fract(xz / 10.0 - 0.5) - 0.5) / fwidth(xz / 10.0);
        float line = 1.0 - min(min(gridCoord.x, gridCoord.y), 1.0);
        col = mix(col, uGrid, line * 0.16);

        // Equator & prime meridian faint cartographic accents.
        float axisX = smoothstep(0.14, 0.02, abs(xz.x));
        float axisZ = smoothstep(0.14, 0.02, abs(xz.y));
        col = mix(col, uShallow, max(axisX, axisZ) * 0.24);

        // Faint compass-rose rhumb lines radiating from center.
        float dist = length(xz);
        float angle = atan(xz.y, xz.x);
        float rhumb = smoothstep(0.015, 0.002, abs(sin(angle * 4.0))) * smoothstep(5.0, 12.0, dist) * (1.0 - smoothstep(28.0, 62.0, dist));
        col = mix(col, vec3(0.62, 0.88, 0.98), rhumb * 0.1);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.18;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);
  disposables.push(oceanGeo, oceanMat);

  // Procedural wood & brushed brass PBR textures.
  const walnut = createWalnutWoodTextures();
  const brassTex = createBrushedBrassTextures();
  disposables.push(walnut.map, walnut.bumpMap, brassTex.roughnessMap, brassTex.bumpMap);

  // Dark walnut wood war-table base under the ocean.
  const baseGeo = new THREE.BoxGeometry(tableW + 4.4, 2.2, tableH + 4.4);
  const baseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8b099'),
    map: walnut.map,
    bumpMap: walnut.bumpMap,
    bumpScale: 0.09,
    roughness: 0.76,
    metalness: 0.08,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -1.32;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);
  disposables.push(baseGeo, baseMat);

  // Raised wooden frame rails around the map.
  const railMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dfc4a4'),
    map: walnut.map,
    bumpMap: walnut.bumpMap,
    bumpScale: 0.08,
    roughness: 0.6,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TABLE_THEME.brass),
    roughnessMap: brassTex.roughnessMap,
    bumpMap: brassTex.bumpMap,
    bumpScale: 0.03,
    roughness: 0.36,
    metalness: 0.84,
  });
  disposables.push(railMat, brassMat);

  const railThickness = 2.0;
  const railHeight = 1.65;
  const hRailGeo = new THREE.BoxGeometry(tableW + railThickness * 2, railHeight, railThickness);
  const vRailGeo = new THREE.BoxGeometry(railThickness, railHeight, tableH);
  disposables.push(hRailGeo, vRailGeo);

  const northRail = new THREE.Mesh(hRailGeo, railMat);
  northRail.position.set(0, 0.35, -tableH / 2 - railThickness / 2);
  const southRail = new THREE.Mesh(hRailGeo, railMat);
  southRail.position.set(0, 0.35, tableH / 2 + railThickness / 2);
  const westRail = new THREE.Mesh(vRailGeo, railMat);
  westRail.position.set(-tableW / 2 - railThickness / 2, 0.35, 0);
  const eastRail = new THREE.Mesh(vRailGeo, railMat);
  eastRail.position.set(tableW / 2 + railThickness / 2, 0.35, 0);
  group.add(northRail, southRail, westRail, eastRail);

  // Inner brushed brass inlay border.
  const trimHeight = 0.28;
  const trimThick = 0.34;
  const hTrimGeo = new THREE.BoxGeometry(tableW + trimThick * 2, trimHeight, trimThick);
  const vTrimGeo = new THREE.BoxGeometry(trimThick, trimHeight, tableH);
  disposables.push(hTrimGeo, vTrimGeo);

  const nTrim = new THREE.Mesh(hTrimGeo, brassMat);
  nTrim.position.set(0, 0.14, -tableH / 2 - trimThick / 2);
  const sTrim = new THREE.Mesh(hTrimGeo, brassMat);
  sTrim.position.set(0, 0.14, tableH / 2 + trimThick / 2);
  const wTrim = new THREE.Mesh(vTrimGeo, brassMat);
  wTrim.position.set(-tableW / 2 - trimThick / 2, 0.14, 0);
  const eTrim = new THREE.Mesh(vTrimGeo, brassMat);
  eTrim.position.set(tableW / 2 + trimThick / 2, 0.14, 0);
  group.add(nTrim, sTrim, wTrim, eTrim);

  const updateOcean = (elapsedSec: number, cameraPos: THREE.Vector3): void => {
    oceanUniforms.uTime.value = elapsedSec;
    oceanUniforms.uCameraPos.value.copy(cameraPos);
  };

  return { group, disposables, updateOcean };
}

export function buildTableLighting(): THREE.Group {
  const lights = new THREE.Group();

  const hemi = new THREE.HemisphereLight('#dcebf7', '#2b2016', 0.92);
  lights.add(hemi);

  const key = new THREE.DirectionalLight('#fff2d6', 1.55);
  key.position.set(34, 68, 42);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 10;
  key.shadow.camera.far = 180;
  const d = 76;
  key.shadow.camera.left = -d;
  key.shadow.camera.right = d;
  key.shadow.camera.top = d * 0.65;
  key.shadow.camera.bottom = -d * 0.65;
  key.shadow.bias = -0.0006;
  lights.add(key);

  const rim = new THREE.DirectionalLight('#7cc0ea', 0.45);
  rim.position.set(-48, 30, -45);
  lights.add(rim);

  return lights;
}
