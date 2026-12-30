import * as THREE from 'three';
import { WEATHER_PRESETS, type WeatherConfig, type WeatherPreset } from './types';

export interface AtmosphereRig {
  skyMesh: THREE.Mesh;
  skyMaterial: THREE.ShaderMaterial;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  sunDirection: THREE.Vector3;
  applyPreset: (preset: WeatherPreset, scene: THREE.Scene, renderer: THREE.WebGLRenderer) => WeatherConfig;
  updateSunFollow: (targetPos: THREE.Vector3) => void;
  updateTime: (elapsed: number) => void;
  dispose: () => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudTint;
  uniform float uCloudOpacity;
  uniform float uTime;
  uniform float uIsEnvBake;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;
    vec3 sunDirN = normalize(uSunDir);
    float sunCos = max(dot(dir, sunDirN), 0.0);

    // Rich Rayleigh sky gradient with warm horizon atmospheric band
    vec3 col;
    if (y >= 0.0) {
      float t = pow(clamp(y, 0.0, 1.0), 0.46);
      col = mix(uHorizonColor, uTopColor, t);
    } else {
      float t = pow(clamp(-y, 0.0, 1.0), 0.42);
      col = mix(uHorizonColor, uBottomColor, t);
    }

    // Subtle Mie forward scattering glow around the sun (warm & controlled, no blinding glare)
    float horizonMask = exp(-abs(y) * 4.6);
    col += uSunColor * pow(sunCos, 3.5) * 0.34 * horizonMask;
    col += uSunColor * pow(sunCos, 24.0) * 0.38;

    // Solar disc & soft corona
    float disc = smoothstep(0.9984, 0.99945, sunCos);
    col += uSunColor * disc * 2.2;

    // Layered clouds: broad sunlit cumulus + high wispy cirrus streaks
    if (y > 0.015) {
      vec2 baseUv = dir.xz / (y + 0.24);
      vec2 cumulusUv = baseUv * 1.15 + vec2(uTime * 0.006, -uTime * 0.003);
      float cBase = fbm(cumulusUv);
      float cShade = fbm(cumulusUv + sunDirN.xz * 0.14);
      float cumulusMask = smoothstep(0.45, 0.78, cBase);
      float lit = clamp((cBase - cShade) * 2.6 + 0.62, 0.28, 1.0);
      vec3 shadowCol = mix(uTopColor * 0.62, uHorizonColor * 0.72, 0.55);
      vec3 litCol = mix(uCloudTint, uSunColor * 1.12, 0.28 + pow(sunCos, 3.0) * 0.48);
      vec3 cloudCol = mix(shadowCol, litCol, lit);

      float fade = smoothstep(0.015, 0.19, y) * (1.0 - smoothstep(0.76, 1.0, y) * 0.32);
      col = mix(col, cloudCol, cumulusMask * fade * uCloudOpacity);

      // High wispy cirrus layer for sky depth
      vec2 cirrusUv = baseUv * vec2(2.6, 0.9) + vec2(uTime * 0.003, 4.2);
      float cirrus = smoothstep(0.56, 0.86, fbm(cirrusUv));
      col = mix(col, mix(uCloudTint, uSunColor, 0.22), cirrus * fade * uCloudOpacity * 0.32);
    }

    // Distant layered alpine mountain silhouettes nestled along the horizon (skip during PMREM bake)
    if (uIsEnvBake < 0.5 && y > -0.02 && y < 0.11) {
      float ang = atan(dir.z, dir.x);
      float farRidge = 0.032 + 0.022 * sin(ang * 3.0 + 0.6) + 0.016 * fbm(vec2(ang * 4.5, 1.3));
      float nearRidge = 0.016 + 0.014 * sin(ang * 5.0 - 1.1) + 0.01 * fbm(vec2(ang * 9.0, 5.7));
      float farMask = 1.0 - smoothstep(farRidge - 0.004, farRidge + 0.003, y);
      float nearMask = 1.0 - smoothstep(nearRidge - 0.003, nearRidge + 0.002, y);
      vec3 farCol = mix(uTopColor * 0.45, uHorizonColor * 0.78, 0.68);
      vec3 nearCol = mix(uBottomColor * 0.65, uHorizonColor * 0.56, 0.48);
      col = mix(col, farCol, farMask * 0.62);
      col = mix(col, nearCol, nearMask * 0.78);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createAtmosphereRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): AtmosphereRig {
  const skyGeo = new THREE.SphereGeometry(950, 40, 24);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(0x234078) },
      uHorizonColor: { value: new THREE.Color(0xf4a86c) },
      uBottomColor: { value: new THREE.Color(0x5c4638) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.25, 0.85).normalize() },
      uSunColor: { value: new THREE.Color(0xffd2a0) },
      uCloudTint: { value: new THREE.Color(0xffddb5) },
      uCloudOpacity: { value: 0.35 },
      uTime: { value: 0 },
      uIsEnvBake: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMaterial);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -100;
  scene.add(skyMesh);

  // Separate miniature sky dome for real-time PMREM HDR reflection baking (fairings, chrome, visors!)
  const envScene = new THREE.Scene();
  const envSkyGeo = new THREE.SphereGeometry(20, 24, 16);
  const envSkyMat = skyMaterial.clone();
  envSkyMat.uniforms.uIsEnvBake.value = 1.0;
  const envSkyMesh = new THREE.Mesh(envSkyGeo, envSkyMat);
  envScene.add(envSkyMesh);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let currentEnvRT: THREE.WebGLRenderTarget | null = null;

  const rebuildEnvMap = (targetScene: THREE.Scene) => {
    envSkyMat.uniforms.uTopColor.value.copy(skyMaterial.uniforms.uTopColor.value);
    envSkyMat.uniforms.uHorizonColor.value.copy(skyMaterial.uniforms.uHorizonColor.value);
    envSkyMat.uniforms.uBottomColor.value.copy(skyMaterial.uniforms.uBottomColor.value);
    envSkyMat.uniforms.uSunDir.value.copy(skyMaterial.uniforms.uSunDir.value);
    envSkyMat.uniforms.uSunColor.value.copy(skyMaterial.uniforms.uSunColor.value);
    envSkyMat.uniforms.uCloudTint.value.copy(skyMaterial.uniforms.uCloudTint.value);
    envSkyMat.uniforms.uCloudOpacity.value = skyMaterial.uniforms.uCloudOpacity.value;

    const nextRT = pmrem.fromScene(envScene, isSoftwareGl ? 0.06 : 0.025);
    targetScene.environment = nextRT.texture;
    currentEnvRT?.dispose();
    currentEnvRT = nextRT;
  };

  const sunLight = new THREE.DirectionalLight(0xffc686, 3.1);
  sunLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    // Tighter shadow frustum (~3.3cm texel resolution around hero bike & close pack!)
    const d = 34;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.00038;
    sunLight.shadow.normalBias = 0.022;
    sunLight.shadow.radius = 2.6;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x6f8ec9, 0x4d3d2f, 0.85);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x9ec5ff, 1.0);
  rimLight.castShadow = false;
  scene.add(rimLight);

  const sunDirection = new THREE.Vector3(0.4, 0.25, 0.85).normalize();

  const applyPreset = (
    preset: WeatherPreset,
    targetScene: THREE.Scene,
    targetRenderer: THREE.WebGLRenderer
  ): WeatherConfig => {
    const cfg = WEATHER_PRESETS[preset];
    const cosEl = Math.cos(cfg.sunElevation);
    sunDirection.set(
      Math.cos(cfg.sunAzimuth) * cosEl,
      Math.sin(cfg.sunElevation),
      Math.sin(cfg.sunAzimuth) * cosEl
    ).normalize();

    skyMaterial.uniforms.uTopColor.value.setHex(cfg.skyTop);
    skyMaterial.uniforms.uHorizonColor.value.setHex(cfg.skyHorizon);
    skyMaterial.uniforms.uBottomColor.value.setHex(cfg.skyBottom);
    skyMaterial.uniforms.uSunDir.value.copy(sunDirection);
    skyMaterial.uniforms.uSunColor.value.setHex(cfg.sunColor);
    skyMaterial.uniforms.uCloudTint.value.setHex(cfg.cloudTint);
    skyMaterial.uniforms.uCloudOpacity.value = cfg.cloudOpacity;

    // Bake realistic outdoor sky/sun/horizon HDR reflection map for fairings, chrome & visors!
    rebuildEnvMap(targetScene);

    sunLight.color.setHex(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;

    hemiLight.color.setHex(cfg.hemiSky);
    hemiLight.groundColor.setHex(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    rimLight.color.setHex(cfg.hemiSky);
    rimLight.intensity = cfg.rimIntensity;
    rimLight.position.set(-sunDirection.x * 80, 35, -sunDirection.z * 80);

    targetScene.background = new THREE.Color(cfg.fogColor);
    targetScene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    targetRenderer.toneMappingExposure = cfg.exposure;

    return cfg;
  };

  const updateSunFollow = (targetPos: THREE.Vector3) => {
    skyMesh.position.set(targetPos.x, 0, targetPos.z);
    sunLight.position.set(
      targetPos.x + sunDirection.x * 96,
      targetPos.y + Math.max(sunDirection.y, 0.25) * 96,
      targetPos.z + sunDirection.z * 96
    );
    sunLight.target.position.copy(targetPos);
    sunLight.target.updateMatrixWorld();
  };

  const updateTime = (elapsed: number) => {
    skyMaterial.uniforms.uTime.value = elapsed;
  };

  const dispose = () => {
    scene.remove(skyMesh);
    scene.remove(sunLight);
    scene.remove(sunLight.target);
    scene.remove(hemiLight);
    scene.remove(rimLight);
    skyGeo.dispose();
    skyMaterial.dispose();
    envSkyGeo.dispose();
    envSkyMat.dispose();
    currentEnvRT?.dispose();
    pmrem.dispose();
  };

  return {
    skyMesh,
    skyMaterial,
    sunLight,
    hemiLight,
    rimLight,
    sunDirection,
    applyPreset,
    updateSunFollow,
    updateTime,
    dispose,
  };
}
