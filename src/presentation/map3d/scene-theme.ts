import * as THREE from 'three';
import type { BoardGeoData } from '@/presentation/map/geo-types';
import { TABLE_THEME } from '@/presentation/map/palette';
import { createBrushedBrassTextures, createWalnutWoodTextures } from './procedural-textures';

export interface TableDecor {
  readonly group: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
}

// Mixed boardgame + military war table: dark walnut frame, brushed brass trim, nautical ocean shader.
export function buildWarTableDecor(bounds: BoardGeoData['bounds']): TableDecor {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const padX = 7;
  const padZ = 6;
  const tableW = bounds.width + padX * 2;
  const tableH = bounds.height + padZ * 2;

  // Nautical tactical ocean plane with subtle bathymetric depth gradient & lat/lon grid.
  const oceanGeo = new THREE.PlaneGeometry(tableW, tableH, 1, 1);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanUniforms = {
    uDeep: { value: new THREE.Color(TABLE_THEME.oceanDeep) },
    uMid: { value: new THREE.Color(TABLE_THEME.oceanMid) },
    uShallow: { value: new THREE.Color(TABLE_THEME.oceanShallow) },
    uGrid: { value: new THREE.Color('#2c5876') },
    uHalfSize: { value: new THREE.Vector2(tableW / 2, tableH / 2) },
  };
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vWorldXZ;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldXZ = worldPos.xz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uShallow;
      uniform vec3 uGrid;
      uniform vec2 uHalfSize;
      varying vec2 vWorldXZ;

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

      void main() {
        vec2 uv = vWorldXZ / uHalfSize;
        float vignette = smoothstep(0.0, 1.2, length(uv * vec2(0.85, 1.05)));
        vec3 base = mix(uMid, uDeep, vignette);

        // Layered sunlit ocean wave swells and subtle water caustics.
        float waveA = sin(vWorldXZ.x * 0.24 + vWorldXZ.y * 0.12) * 0.5 + 0.5;
        float waveB = sin(vWorldXZ.x * -0.17 + vWorldXZ.y * 0.28) * 0.5 + 0.5;
        float swell = waveA * 0.55 + waveB * 0.45;
        float n1 = vnoise(vWorldXZ * 0.16);
        float n2 = vnoise(vWorldXZ * 0.55 + vec2(17.3, 9.1));
        float caustics = smoothstep(0.58, 0.92, n1 * 0.5 + n2 * 0.5);

        vec3 col = mix(base, uShallow, swell * 0.26);
        col = mix(col, vec3(0.28, 0.72, 0.88), caustics * 0.16);

        // Subtle nautical latitude/longitude graticule.
        vec2 gridCoord = abs(fract(vWorldXZ / 10.0 - 0.5) - 0.5) / fwidth(vWorldXZ / 10.0);
        float line = 1.0 - min(min(gridCoord.x, gridCoord.y), 1.0);
        col = mix(col, uGrid, line * 0.22);

        // Equator & prime meridian faint cartographic accents.
        float axisX = smoothstep(0.14, 0.02, abs(vWorldXZ.x));
        float axisZ = smoothstep(0.14, 0.02, abs(vWorldXZ.y));
        col = mix(col, uShallow, max(axisX, axisZ) * 0.34);

        // Faint nautical compass-rose rhumb lines radiating from map center.
        float dist = length(vWorldXZ);
        float angle = atan(vWorldXZ.y, vWorldXZ.x);
        float rhumb = smoothstep(0.015, 0.002, abs(sin(angle * 4.0))) * smoothstep(5.0, 12.0, dist) * (1.0 - smoothstep(28.0, 62.0, dist));
        col = mix(col, vec3(0.55, 0.82, 0.94), rhumb * 0.14);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.02;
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
  baseMesh.position.y = -1.16;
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

  return { group, disposables };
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

