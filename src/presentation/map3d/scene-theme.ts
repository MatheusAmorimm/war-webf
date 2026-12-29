import * as THREE from 'three';
import type { GraphicsQuality } from '@/application/ports/map-renderer-port';
import type { BoardGeoData } from '@/presentation/map/geo-types';
import { TABLE_THEME } from '@/presentation/map/palette';
import {
  createBrushedBrassTextures,
  createOceanWaterFallbackTexture,
  createWalnutWoodTextures,
} from './procedural-textures';

export interface TableDecor {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
  readonly updateOcean: (elapsedSec: number, cameraPos: THREE.Vector3) => void;
  readonly setQuality: (quality: GraphicsQuality) => void;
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

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = width;
  shadowCanvas.height = height;
  const shdCtx = shadowCanvas.getContext('2d');

  if (!sCtx || !shCtx || !oCtx || !shdCtx) {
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

  shdCtx.fillStyle = '#000000';
  shdCtx.fillRect(0, 0, width, height);
  shdCtx.save();
  shdCtx.filter = 'blur(0.6px)';
  shdCtx.fillStyle = '#ffffff';
  traceLand(shdCtx);
  shdCtx.fill();
  shdCtx.restore();

  const sImg = sCtx.getImageData(0, 0, width, height).data;
  const shImg = shCtx.getImageData(0, 0, width, height).data;
  const shdImg = shdCtx.getImageData(0, 0, width, height).data;
  const outImg = oCtx.createImageData(width, height);
  for (let i = 0; i < outImg.data.length; i += 4) {
    outImg.data[i] = sImg[i] ?? 0; // R = shelf depth
    outImg.data[i + 1] = shImg[i] ?? 0; // G = tight shoreline
    outImg.data[i + 2] = shdImg[i] ?? 0; // B = sharp land mask for crisp continent shadows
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

// Mixed boardgame + military war table: dark walnut frame, brushed brass trim, dual-layer textured ocean with waves & surf foam.
export function buildWarTableDecor(
  geo: BoardGeoData,
  onTextureLoaded?: () => void
): TableDecor {
  const bounds = geo.bounds;
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const padX = 7;
  const padZ = 6;
  const tableW = bounds.width + padX * 2;
  const tableH = bounds.height + padZ * 2;

  const coastMap = buildCoastalBathymetryTexture(geo, tableW, tableH);
  const fallbackWaterTex = createOceanWaterFallbackTexture();
  disposables.push(coastMap, fallbackWaterTex);

  // Subdivided ocean surface for smooth animated wave swells (strictly above wooden base y=-0.46 and below territories).
  const oceanGeo = new THREE.PlaneGeometry(tableW, tableH, 110, 64);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanUniforms = {
    uTime: { value: 0 },
    uHighQuality: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
    uCameraPos: { value: new THREE.Vector3(0, 74, 58) },
    uCoastMap: { value: coastMap },
    uWaterTex: { value: fallbackWaterTex as THREE.Texture },
    uDeep: { value: new THREE.Color('#0a3659') },
    uShallow: { value: new THREE.Color('#1c80a8') },
    uTurquoise: { value: new THREE.Color('#2cb3c4') },
    uFoam: { value: new THREE.Color('#e2f6ff') },
    uGrid: { value: new THREE.Color('#4a86a8') },
    uHalfSize: { value: new THREE.Vector2(tableW / 2, tableH / 2) },
  };

  let sceneDisposed = false;
  let loadedWaterTex: THREE.Texture | null = null;
  disposables.push({
    dispose: () => {
      sceneDisposed = true;
      loadedWaterTex?.dispose();
      loadedWaterTex = null;
    },
  });

  if (typeof Image !== 'undefined') {
    const loader = new THREE.TextureLoader();
    loader.load(
      '/images/ocean-water.jpg',
      (tex) => {
        if (sceneDisposed) {
          tex.dispose();
          return;
        }
        tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.wrapT = THREE.MirroredRepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        loadedWaterTex = tex;
        oceanUniforms.uWaterTex.value = tex;
        onTextureLoaded?.();
      },
      undefined,
      () => {
        // Keep procedural fallback texture if image cannot be fetched.
      }
    );
  }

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
        float edgeDamp = (1.0 - smoothstep(0.86, 1.0, edge.x)) * (1.0 - smoothstep(0.84, 1.0, edge.y));

        // Four layered directional ocean swells + analytical slopes (total max ±0.082).
        float p1 = dot(p, vec2(0.32, 0.16)) - uTime * 1.1;
        float p2 = dot(p, vec2(-0.22, 0.36)) - uTime * 0.88;
        float p3 = dot(p, vec2(0.52, -0.3)) + uTime * 1.38;
        float p4 = dot(p, vec2(-0.44, -0.5)) - uTime * 1.6;

        float a1 = 0.036;
        float a2 = 0.024;
        float a3 = 0.014;
        float a4 = 0.008;

        float h = (sin(p1) * a1 + sin(p2) * a2 + sin(p3) * a3 + sin(p4) * a4) * edgeDamp;
        float dhdx = (cos(p1) * a1 * 0.32 + cos(p2) * a2 * -0.22 + cos(p3) * a3 * 0.52 + cos(p4) * a4 * -0.44) * edgeDamp;
        float dhdz = (cos(p1) * a1 * 0.16 + cos(p2) * a2 * 0.36 + cos(p3) * a3 * -0.3 + cos(p4) * a4 * -0.5) * edgeDamp;

        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;
        vWaveNormal = normalize(vec3(-dhdx * 2.8, 1.0, -dhdz * 2.8));

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHighQuality;
      uniform vec3 uSunDir;
      uniform vec3 uCameraPos;
      uniform sampler2D uCoastMap;
      uniform sampler2D uWaterTex;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uTurquoise;
      uniform vec3 uFoam;
      uniform vec3 uGrid;
      uniform vec2 uHalfSize;
      varying vec3 vWorldPos;
      varying float vWaveHeight;
      varying vec3 vWaveNormal;
      varying vec2 vTableUv;

      float lum(vec3 c) {
        return dot(c, vec3(0.299, 0.587, 0.114));
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        vec2 uv = xz / uHalfSize;

        // Sample coastal bathymetry & land silhouette mask (R=shelf, G=shore, B=land).
        vec3 coast = texture2D(uCoastMap, clamp(vTableUv, 0.0, 1.0)).rgb;
        float shelf = smoothstep(0.04, 0.65, coast.r);
        float shore = smoothstep(0.08, 0.72, coast.g);

        // Dual rotated, cross-scrolling ocean water texture layers to eliminate repetition.
        vec2 uvA = xz * 0.052 + vec2(uTime * 0.011, uTime * 0.006);
        mat2 rotB = mat2(0.9205, -0.3907, 0.3907, 0.9205); // ~23° rotation
        vec2 uvB = (rotB * xz) * 0.037 + vec2(-uTime * 0.008, uTime * 0.0095) + vec2(0.37, 0.61);

        vec3 texA = texture2D(uWaterTex, uvA).rgb;
        vec3 texB = texture2D(uWaterTex, uvB).rgb;
        vec3 waterTex = mix(texA, texB, 0.44);

        float lA = lum(texA);
        float lB = lum(texB);
        float overWater = 1.0 - smoothstep(0.45, 0.85, coast.b);
        vec2 sunStep = vec2(uSunDir.x, uSunDir.z) * vec2(0.015, 0.024);

        vec3 N;
        float continentShadow;
        if (uHighQuality > 0.5) {
          // High-fidelity Quality path (exact d88fefd look): 6-tap luminance-gradient bump normals + 2-tap soft continent penumbra.
          float shNear = texture2D(uCoastMap, clamp(vTableUv + sunStep * 0.6, 0.0, 1.0)).b;
          float shFar = texture2D(uCoastMap, clamp(vTableUv + sunStep * 1.15, 0.0, 1.0)).b;
          continentShadow = clamp((shNear * 0.62 + shFar * 0.38) * overWater, 0.0, 1.0);

          float eps = 0.006;
          float lAx = lum(texture2D(uWaterTex, uvA + vec2(eps, 0.0)).rgb);
          float lAy = lum(texture2D(uWaterTex, uvA + vec2(0.0, eps)).rgb);
          float lBx = lum(texture2D(uWaterTex, uvB + vec2(eps, 0.0)).rgb);
          float lBy = lum(texture2D(uWaterTex, uvB + vec2(0.0, eps)).rgb);
          vec3 texNormalOffset = vec3(
            ((lA - lAx) * 0.65 + (lB - lBx) * 0.45) * 4.2,
            0.0,
            ((lA - lAy) * 0.65 + (lB - lBy) * 0.45) * 4.2
          );
          N = normalize(vWaveNormal + texNormalOffset);
        } else {
          // Lightweight Performance path: analytical wave normal + single-tap shadow.
          float shMid = texture2D(uCoastMap, clamp(vTableUv + sunStep * 0.85, 0.0, 1.0)).b;
          continentShadow = clamp(shMid * overWater, 0.0, 1.0);
          N = vWaveNormal;
        }
        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 H = normalize(uSunDir + V);

        // Start from rich textured nautical water with soft depth vignette (never near-black).
        float vignette = smoothstep(0.0, 1.48, length(uv * vec2(0.84, 1.04))) * 0.42;
        vec3 col = mix(waterTex * 1.12, uDeep, vignette);

        // Lift wave swells softly & transition toward luminous turquoise along coastal shelves.
        float swellMask = smoothstep(-0.05, 0.065, vWaveHeight);
        col = mix(col, mix(col, uShallow, 0.48), swellMask * 0.42);
        col = mix(col, uShallow * (0.72 + lA * 0.56), shelf * 0.48);
        col = mix(col, uTurquoise * (0.78 + lB * 0.44), smoothstep(0.18, 0.85, shelf) * 0.46);

        // Animated shoreline surf rings pulsing softly along every coastline and island.
        float surfWave = sin(shore * 22.0 - uTime * 2.2 + lA * 4.0) * 0.5 + 0.5;
        float surfBand = smoothstep(0.06, 0.28, shore) * (1.0 - smoothstep(0.68, 0.95, shore));
        float surfFoam = surfBand * smoothstep(0.48, 0.92, surfWave);
        float tightEdgeFoam = smoothstep(0.34, 0.64, shore) * smoothstep(0.36, 0.72, lB);
        col = mix(col, uFoam, clamp(surfFoam * 0.56 + tightEdgeFoam * 0.36, 0.0, 0.76));

        // Darken ocean water beneath projected continent cliff shadows.
        col *= 1.0 - continentShadow * 0.5;

        // Fresnel sky sheen + crisp Blinn-Phong sunlit specular glints (attenuated inside shadow).
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.3);
        col = mix(col, vec3(0.56, 0.84, 0.98), fresnel * 0.26 * (1.0 - continentShadow * 0.55));
        float specBroad = pow(max(dot(N, H), 0.0), 26.0);
        float specCrisp = pow(max(dot(N, H), 0.0), 96.0);
        col += vec3(0.9, 0.97, 1.0) * (specBroad * 0.14 + specCrisp * 0.48) * (1.0 - continentShadow * 0.85);

        // Subtle nautical latitude/longitude graticule.
        vec2 gridCoord = abs(fract(xz / 10.0 - 0.5) - 0.5) / fwidth(xz / 10.0);
        float line = 1.0 - min(min(gridCoord.x, gridCoord.y), 1.0);
        col = mix(col, uGrid, line * 0.14);

        // Equator & prime meridian faint cartographic accents.
        float axisX = smoothstep(0.14, 0.02, abs(xz.x));
        float axisZ = smoothstep(0.14, 0.02, abs(xz.y));
        col = mix(col, uShallow, max(axisX, axisZ) * 0.2);

        // Faint compass-rose rhumb lines radiating from center.
        float dist = length(xz);
        float angle = atan(xz.y, xz.x);
        float rhumb = smoothstep(0.015, 0.002, abs(sin(angle * 4.0))) * smoothstep(5.0, 12.0, dist) * (1.0 - smoothstep(28.0, 62.0, dist));
        col = mix(col, vec3(0.62, 0.88, 0.98), rhumb * 0.09);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.08;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);
  disposables.push(oceanGeo, oceanMat);

  // Procedural wood & brushed brass PBR textures.
  const walnut = createWalnutWoodTextures();
  const brassTex = createBrushedBrassTextures();
  disposables.push(walnut.map, walnut.bumpMap, brassTex.roughnessMap, brassTex.bumpMap);

  // Dark walnut wood war-table base safely below all wave troughs (top face at y = -0.46).
  const baseGeo = new THREE.BoxGeometry(tableW + 4.4, 2.0, tableH + 4.4);
  const baseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8b099'),
    map: walnut.map,
    bumpMap: walnut.bumpMap,
    bumpScale: 0.09,
    roughness: 0.76,
    metalness: 0.08,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -1.46;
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

  const setQuality = (quality: GraphicsQuality): void => {
    oceanUniforms.uHighQuality.value = quality === 'quality' ? 1.0 : 0.0;
  };

  return { group, disposables, updateOcean, setQuality };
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
  key.shadow.radius = 2.6;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  lights.add(key);

  const rim = new THREE.DirectionalLight('#7cc0ea', 0.45);
  rim.position.set(-48, 30, -45);
  lights.add(rim);

  return lights;
}
