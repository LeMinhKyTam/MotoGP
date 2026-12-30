import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createAtmosphereRig, type AtmosphereRig } from './atmosphere';
import { SuperbikeAudio } from './audio';
import { BIKE_MODELS, type BikeModelId } from './bikes';
import { createSuperbikeRig, type SuperbikeRig } from './bikeModel';
import { ParticlePool } from './particles';
import {
  computeAiInput,
  createInitialBikeState,
  stepBikePhysics,
  type BikePhysicsState,
} from './physics';
import { createColorGradePass, createMotionBlurPass } from './postfx';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildCircuit, type CircuitData } from './track';
import {
  ASSIST_PRESETS,
  TRACK_INFO,
  WEATHER_PRESETS,
  type CameraMode,
  type ControlInput,
  type CornerHint,
  type GamePhase,
  type GameSettings,
  type HudSnapshot,
  type LiveryId,
  type MinimapDot,
  type RaceStanding,
  type TrackMapPoint,
  type WeatherPreset,
  type WeatherReport,
} from './types';

const STORAGE_BEST_LAP_KEY = 'apex1000_best_lap_v1';

interface RacerEntity {
  state: BikePhysicsState;
  rig: SuperbikeRig;
  liveryId: LiveryId;
  modelId: BikeModelId;
}

const AI_ROSTER: Array<{ id: string; name: string; livery: LiveryId; modelId: BikeModelId; skill: number }> = [
  { id: 'ai_1', name: 'F. Bagnaia', livery: 'racing_red', modelId: 'ducati_v4s', skill: 0.96 },
  { id: 'ai_2', name: 'F. Quartararo', livery: 'electric_blue', modelId: 'yamaha_r1', skill: 0.93 },
  { id: 'ai_3', name: 'T. Razgatlioglu', livery: 'midnight_carbon', modelId: 'bmw_s1000rr', skill: 0.91 },
  { id: 'ai_4', name: 'M. Márquez', livery: 'racing_red', modelId: 'honda_cbr1000rrr', skill: 0.89 },
];

// Reusable math temporaries (zero GC in render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _eulerA = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SuperbikeGameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer | null = null;
  private readonly composerRT: THREE.WebGLRenderTarget | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly motionBlurPass: ShaderPass | null = null;
  private readonly colorGradePass: ShaderPass | null = null;
  private readonly smaaPass: SMAAPass | null = null;
  private readonly textures: ProceduralTextureSet;
  private readonly atmosphere: AtmosphereRig;
  private circuit: CircuitData;
  private readonly particles: ParticlePool;
  private readonly audio: SuperbikeAudio;
  private peakSpeedKmh = 0;
  private straightRunFinished = false;
  private prevPlayerLap = 1;
  private prevPlayerPos = 1;

  private settings: GameSettings;
  private phase: GamePhase = 'menu';
  private cameraMode: CameraMode = 'chase';
  private racers: RacerEntity[] = [];
  private playerRacer!: RacerEntity;

  private totalLaps = 3;
  private countdownTimer = 0;
  private countdownValue = 5;
  private lastBeepedCount = 6;
  private goFlashTimer = 0;
  private menuOrbitAngle = 0.6;
  // Interactive 360° Garage inspection camera state
  private garageYaw = 1.05;
  private garagePitch = 0.24;
  private garageDist = 3.05;
  private garageTargetYaw = 1.05;
  private garageTargetPitch = 0.24;
  private garageTargetDist = 3.05;
  private garageDragging = false;
  private garageLastX = 0;
  private garageLastY = 0;
  private garageShowRider = false;
  private elapsed = 0;
  private lastTime = 0;
  private physicsAccum = 0;
  private hudEmitAccum = 0;
  private frameId = 0;
  private disposed = false;

  // Smoothed camera state
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camBank = 0;
  private camFov = 58;
  private camDistance = 2.95;
  private camForward = new THREE.Vector2(0, 1);
  private camLateral = 0;
  private camSnapNext = true;

  // Saved global best lap for Time Attack
  private savedBestLap: number | null = null;

  // Keyboard state & timed manual shift input buffers (prevents dropped shifts across substeps)
  private keys = new Set<string>();
  private shiftUpBuffer = 0;
  private shiftDownBuffer = 0;
  private shiftRejectFlashTimer = 0;
  private backfireTimer = 0;
  private backfireScale = 1.0;
  private backfireQueue: Array<{ delay: number; intensity: number; scale?: number }> = [];
  private overrunPopCooldown = 0;
  private countdownPrevThrottle = 0;
  private contextLost = false;
  private weatherReport: WeatherReport | null = null;
  private weatherBannerTimer = 0;
  private hudToast: string | null = null;
  private hudToastTimer = 0;

  // Bound event listeners
  private readonly handleResizeBound: () => void;
  private readonly handleKeyDownBound: (e: KeyboardEvent) => void;
  private readonly handleKeyUpBound: (e: KeyboardEvent) => void;
  private readonly handleContextLostBound: (e: Event) => void;
  private readonly handleContextRestoredBound: () => void;
  private readonly handlePointerDownBound: (e: PointerEvent) => void;
  private readonly handlePointerMoveBound: (e: PointerEvent) => void;
  private readonly handlePointerUpBound: () => void;
  private readonly handleWheelBound: (e: WheelEvent) => void;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    onHudUpdate: (snapshot: HudSnapshot) => void
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareWebGL();

    try {
      const saved = localStorage.getItem(STORAGE_BEST_LAP_KEY);
      if (saved) {
        const parsed = parseFloat(saved);
        if (Number.isFinite(parsed) && parsed > 15 && parsed < 600) {
          this.savedBestLap = parsed;
        }
      }
    } catch {
      // ignore storage errors
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.08, 1300);

    // Post-processing with 4x MSAA HDR render target + UnrealBloom + Smooth Motion Blur + Color Grade + SMAA
    if (!this.isSoftwareGl) {
      const pixelRatio = this.renderer.getPixelRatio();
      const samples = this.renderer.capabilities.isWebGL2 ? 4 : 0;
      const composerRT = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      const composer = new EffectComposer(this.renderer, composerRT);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width * 0.5), Math.floor(height * 0.5)),
        0.24,
        0.38,
        0.95
      );
      composer.addPass(bloom);
      const motionBlur = createMotionBlurPass();
      composer.addPass(motionBlur);
      const colorGrade = createColorGradePass();
      colorGrade.uniforms.resolution.value.set(Math.floor(width * pixelRatio), Math.floor(height * pixelRatio));
      composer.addPass(colorGrade);
      const smaa = new SMAAPass();
      composer.addPass(smaa);
      this.composer = composer;
      this.composerRT = composerRT;
      this.bloomPass = bloom;
      this.motionBlurPass = motionBlur;
      this.colorGradePass = colorGrade;
      this.smaaPass = smaa;
    }

    const maxAniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.atmosphere = createAtmosphereRig(this.scene, this.renderer, this.isSoftwareGl);
    const weatherCfg = this.atmosphere.applyPreset(this.settings.weather, this.scene, this.renderer);
    if (this.bloomPass) {
      this.bloomPass.strength = weatherCfg.bloomStrength;
      this.bloomPass.threshold = weatherCfg.bloomThreshold;
    }
    this.applyWeatherColorGrade(this.settings.weather);

    this.circuit = buildCircuit(this.textures, this.isSoftwareGl, this.settings.trackId);
    this.circuit.setNightLights(this.settings.weather === 'overcast_dusk');
    this.scene.add(this.circuit.group);

    this.particles = new ParticlePool(this.textures.particleSoft);
    this.scene.add(this.particles.points);

    this.audio = new SuperbikeAudio();
    this.audio.setEngineProfile(BIKE_MODELS[this.settings.bikeModel].engineArch);
    this.audio.setExhaustProfile(this.settings.loadout.exhaust);

    this.spawnRacers();
    this.playerRacer.rig.setHeadlightOn(this.settings.weather === 'overcast_dusk');

    // Place camera cleanly for initial menu showroom view
    this.updateCamera(0.016, true);
    this.atmosphere.updateSunFollow(this.playerRacer.rig.root.position);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Attach event listeners
    this.handleResizeBound = this.handleResize.bind(this);
    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handleKeyUpBound = this.handleKeyUp.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.handleContextRestoredBound = () => {
      this.contextLost = false;
    };
    this.handlePointerDownBound = (e: PointerEvent) => {
      if (this.phase !== 'garage') return;
      this.garageDragging = true;
      this.garageLastX = e.clientX;
      this.garageLastY = e.clientY;
    };
    this.handlePointerMoveBound = (e: PointerEvent) => {
      if (!this.garageDragging || this.phase !== 'garage') return;
      const dx = e.clientX - this.garageLastX;
      const dy = e.clientY - this.garageLastY;
      this.garageLastX = e.clientX;
      this.garageLastY = e.clientY;
      this.garageTargetYaw -= dx * 0.009;
      this.garageTargetPitch = THREE.MathUtils.clamp(this.garageTargetPitch + dy * 0.006, 0.04, 1.15);
    };
    this.handlePointerUpBound = () => {
      this.garageDragging = false;
    };
    this.handleWheelBound = (e: WheelEvent) => {
      if (this.phase !== 'garage') return;
      e.preventDefault();
      this.garageTargetDist = THREE.MathUtils.clamp(this.garageTargetDist + e.deltaY * 0.0022, 1.65, 5.4);
    };

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDownBound);
    this.renderer.domElement.addEventListener('wheel', this.handleWheelBound, { passive: false });
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.emitHud();
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  public getTrackMinimapData(): {
    points: TrackMapPoint[];
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  } {
    return {
      points: this.circuit.minimapPoints,
      bounds: this.circuit.minimapBounds,
    };
  }

  private applyWeatherColorGrade(preset: WeatherPreset) {
    if (!this.colorGradePass) return;
    const tint = this.colorGradePass.uniforms.tint.value as THREE.Color;
    if (preset === 'golden_hour') {
      tint.setRGB(1.05, 1.01, 0.96);
      this.colorGradePass.uniforms.contrast.value = 1.05;
      this.colorGradePass.uniforms.saturation.value = 1.12;
      this.colorGradePass.uniforms.vignette.value = 0.16;
    } else if (preset === 'sunny_midday') {
      tint.setRGB(1.03, 1.03, 1.02);
      this.colorGradePass.uniforms.contrast.value = 1.04;
      this.colorGradePass.uniforms.saturation.value = 1.12;
      this.colorGradePass.uniforms.vignette.value = 0.08;
    } else {
      tint.setRGB(0.96, 1.0, 1.07);
      this.colorGradePass.uniforms.contrast.value = 1.07;
      this.colorGradePass.uniforms.saturation.value = 1.0;
      this.colorGradePass.uniforms.vignette.value = 0.24;
    }
  }

  private clearRacers() {
    for (const r of this.racers) {
      this.scene.remove(r.rig.root);
      r.rig.dispose();
    }
    this.racers = [];
  }

  private spawnRacers() {
    this.clearRacers();
    this.peakSpeedKmh = 0;
    this.straightRunFinished = false;
    const isSolo = TRACK_INFO[this.settings.trackId].soloOnly || this.settings.mode === 'time_attack';
    this.totalLaps = isSolo ? 99 : 3;

    const L = this.circuit.totalLength;
    const gridSlots: Array<[number, number]> = this.circuit.isClosed
      ? [
          [L - 8, 2.2],
          [L - 13.5, -2.2],
          [L - 19, 2.2],
          [L - 24.5, -2.2],
          [L - 30, 0.0],
        ]
      : [[12, 0.0]];

    if (!isSolo) {
      // Spawn 4 AI opponents ahead on grid, player starts P5 for exciting overtakes
      for (let i = 0; i < AI_ROSTER.length; i++) {
        const ai = AI_ROSTER[i];
        const [gs, gl] = gridSlots[i];
        const st = createInitialBikeState(ai.id, ai.name, false, this.circuit, gs, gl, ai.skill);
        const rig = createSuperbikeRig(this.textures, ai.livery, false, undefined, ai.modelId);
        this.scene.add(rig.root);
        this.racers.push({ state: st, rig, liveryId: ai.livery, modelId: ai.modelId });
      }
      const [ps, pl] = gridSlots[4];
      const pState = createInitialBikeState('player', 'YOU', true, this.circuit, ps, pl, 1.0);
      pState.bestLapTime = this.savedBestLap;
      const pRig = createSuperbikeRig(
        this.textures,
        this.settings.livery,
        true,
        this.settings.loadout,
        this.settings.bikeModel
      );
      this.scene.add(pRig.root);
      this.playerRacer = {
        state: pState,
        rig: pRig,
        liveryId: this.settings.livery,
        modelId: this.settings.bikeModel,
      };
      this.racers.push(this.playerRacer);
    } else {
      // Practice / Time Attack / Straight Strip: solo bike right at launch line
      const [ps] = gridSlots[0];
      const pState = createInitialBikeState('player', 'YOU', true, this.circuit, ps, 0.0, 1.0);
      pState.bestLapTime = this.circuit.trackId === 'gp_circuit' ? this.savedBestLap : null;
      const pRig = createSuperbikeRig(
        this.textures,
        this.settings.livery,
        true,
        this.settings.loadout,
        this.settings.bikeModel
      );
      this.scene.add(pRig.root);
      this.playerRacer = {
        state: pState,
        rig: pRig,
        liveryId: this.settings.livery,
        modelId: this.settings.bikeModel,
      };
      this.racers.push(this.playerRacer);
    }

    if (this.phase === 'garage') {
      this.playerRacer.rig.setRiderVisible(this.garageShowRider);
    }
    this.syncRacerVisuals();
  }

  public updateSettings(partial: Partial<GameSettings>) {
    const prevWeather = this.settings.weather;
    const prevLivery = this.settings.livery;
    const prevLoadout = this.settings.loadout;
    const prevModel = this.settings.bikeModel;
    const prevTrack = this.settings.trackId;
    this.settings = { ...this.settings, ...partial };

    if (partial.trackId && partial.trackId !== prevTrack) {
      this.scene.remove(this.circuit.group);
      this.circuit.dispose();
      this.circuit = buildCircuit(this.textures, this.isSoftwareGl, this.settings.trackId);
      this.circuit.setNightLights(this.settings.weather === 'overcast_dusk');
      this.scene.add(this.circuit.group);
      this.spawnRacers();
      this.camSnapNext = true;
    }

    if (partial.weather && partial.weather !== prevWeather) {
      const cfg = this.atmosphere.applyPreset(this.settings.weather, this.scene, this.renderer);
      if (this.bloomPass) {
        this.bloomPass.strength = cfg.bloomStrength;
        this.bloomPass.threshold = cfg.bloomThreshold;
      }
      this.applyWeatherColorGrade(this.settings.weather);
      const isNight = this.settings.weather === 'overcast_dusk';
      this.circuit.setNightLights(isNight);
      this.playerRacer?.rig.setHeadlightOn(isNight || Boolean(this.weatherReport?.hasColdFog));
    }
    if (partial.bikeModel && partial.bikeModel !== prevModel && this.playerRacer) {
      this.playerRacer.modelId = partial.bikeModel;
      this.playerRacer.rig.setBikeModel(partial.bikeModel);
      this.audio.setEngineProfile(BIKE_MODELS[partial.bikeModel].engineArch);
    }
    if (partial.livery && partial.livery !== prevLivery && this.playerRacer) {
      this.playerRacer.liveryId = partial.livery;
      this.playerRacer.rig.setLivery(partial.livery);
    }
    if (partial.loadout && partial.loadout !== prevLoadout && this.playerRacer) {
      this.playerRacer.rig.setLoadout(this.settings.loadout);
      this.audio.setExhaustProfile(this.settings.loadout.exhaust);
    }
    if (this.phase === 'menu' && partial.mode && !partial.trackId) {
      this.spawnRacers();
    }
    this.emitHud();
  }

  public openGarage() {
    this.audio.unlock();
    this.phase = 'garage';
    this.garageShowRider = false;
    this.garageTargetYaw = 1.05;
    this.garageTargetPitch = 0.24;
    this.garageTargetDist = 2.95;
    this.playerRacer?.rig.setRiderVisible(false);
    this.camSnapNext = true;
    this.emitHud();
  }

  public closeGarage() {
    this.phase = 'menu';
    this.garageDragging = false;
    this.playerRacer?.rig.setRiderVisible(true);
    this.camSnapNext = true;
    this.emitHud();
  }

  public setGarageShowRider(show: boolean) {
    this.garageShowRider = show;
    this.playerRacer?.rig.setRiderVisible(show);
  }

  public resetGarageCamera() {
    this.garageTargetYaw = 1.05;
    this.garageTargetPitch = 0.24;
    this.garageTargetDist = 2.95;
  }

  private generateWeatherReport(): WeatherReport {
    const preset = this.settings.weather;
    const cfg = WEATHER_PRESETS[preset];
    const roll = Math.random();
    let ambientTempC = 24;
    if (preset === 'sunny_midday') {
      ambientTempC = roll < 0.22 ? Math.floor(9 + Math.random() * 6) : Math.floor(21 + Math.random() * 14);
    } else if (preset === 'golden_hour') {
      ambientTempC = roll < 0.38 ? Math.floor(7 + Math.random() * 8) : Math.floor(16 + Math.random() * 11);
    } else {
      ambientTempC = roll < 0.55 ? Math.floor(5 + Math.random() * 10) : Math.floor(15 + Math.random() * 7);
    }
    const trackOffset = preset === 'sunny_midday' ? 10 : preset === 'golden_hour' ? 4 : -1;
    const trackTempC = Math.max(4, ambientTempC + trackOffset);
    const hasColdFog = ambientTempC <= 14;
    const fogLevel: WeatherReport['fogLevel'] = !hasColdFog ? 'none' : ambientTempC <= 9 ? 'dense' : 'light';
    const fogLabel = fogLevel === 'dense' ? 'Sương mù dày' : fogLevel === 'light' ? 'Sương mù nhẹ' : 'Trời quang';
    const windKmh = Math.floor(4 + Math.random() * 18);
    const humidityPct = hasColdFog ? Math.floor(82 + Math.random() * 15) : Math.floor(42 + Math.random() * 34);

    return {
      presetName: cfg.name,
      ambientTempC,
      trackTempC,
      windKmh,
      humidityPct,
      hasColdFog,
      fogLevel,
      fogLabel,
    };
  }

  private applySessionWeatherFog(report: WeatherReport) {
    const baseCfg = WEATHER_PRESETS[this.settings.weather];
    const isNight = this.settings.weather === 'overcast_dusk';
    if (report.fogLevel === 'dense') {
      const fogCol = isNight ? 0x62738c : 0xcdd8e3;
      this.scene.fog = new THREE.FogExp2(fogCol, 0.0092);
      this.scene.background = new THREE.Color(fogCol);
    } else if (report.fogLevel === 'light') {
      const fogCol = isNight ? 0x4f6078 : 0xcbd8e6;
      this.scene.fog = new THREE.FogExp2(fogCol, 0.0048);
      this.scene.background = new THREE.Color(fogCol);
    } else {
      this.scene.fog = new THREE.FogExp2(baseCfg.fogColor, baseCfg.fogDensity);
      this.scene.background = new THREE.Color(baseCfg.fogColor);
    }
    this.circuit.setNightLights(isNight);
    this.playerRacer?.rig.setHeadlightOn(isNight || report.hasColdFog);
  }

  /** Schedules a dedicated rhythmic "pặc pặc pặc pặc" exhaust backfire burst with flame flashes! */
  private queueBackfireBurst(count: number, baseIntensity = 1.0) {
    if (count <= 0) return;
    // First pop hits instantly
    this.backfireTimer = Math.max(this.backfireTimer, 0.085);
    this.backfireScale = Math.min(1.15, 0.88 + baseIntensity * 0.14);
    this.audio.triggerBackfireBang(baseIntensity);
    this.playerRacer.rig.exhaustAnchor.getWorldPosition(_vecA);
    _vecB.set(-Math.sin(this.playerRacer.state.yaw), 0.05, -Math.cos(this.playerRacer.state.yaw));
    this.particles.emitExhaustPuff(_vecA, _vecB);
    let t = 0.082 + Math.random() * 0.032;
    for (let k = 1; k < count; k++) {
      this.backfireQueue.push({
        delay: t,
        intensity: Math.max(0.55, baseIntensity * (0.98 - k * 0.08) + (Math.random() - 0.5) * 0.14),
        scale: Math.max(0.62, 0.96 - k * 0.07),
      });
      // Rhythmic machine-gun overrun cadence (~85..135ms between each "pặc")
      t += 0.085 + Math.random() * 0.05;
    }
  }

  private showToast(msg: string) {
    this.hudToast = msg;
    this.hudToastTimer = 1.6;
    this.emitHud();
  }

  public startRace() {
    this.audio.unlock();
    this.garageDragging = false;
    this.phase = 'countdown';
    this.spawnRacers();
    this.playerRacer?.rig.setRiderVisible(true);
    this.weatherReport = this.generateWeatherReport();
    this.weatherBannerTimer = 6.0;
    this.applySessionWeatherFog(this.weatherReport);
    this.circuit.gantryLights.setLitCount(5);
    this.countdownValue = 5;
    this.lastBeepedCount = 6;
    this.countdownTimer = 0;
    this.goFlashTimer = 0;
    this.camSnapNext = true;
    this.emitHud();
  }

  public returnToMenu() {
    this.phase = 'menu';
    this.garageDragging = false;
    this.weatherReport = null;
    this.weatherBannerTimer = 0;
    this.atmosphere.applyPreset(this.settings.weather, this.scene, this.renderer);
    this.circuit.setNightLights(this.settings.weather === 'overcast_dusk');
    this.circuit.gantryLights.setLitCount(0);
    this.spawnRacers();
    this.playerRacer?.rig.setHeadlightOn(this.settings.weather === 'overcast_dusk');
    this.playerRacer?.rig.setRiderVisible(true);
    this.emitHud();
  }

  public togglePause() {
    if (this.phase === 'racing') {
      this.phase = 'paused';
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = 'racing';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public setMuted(muted: boolean) {
    this.audio.setMuted(muted);
    this.emitHud();
  }

  public setCrowdMuted(muted: boolean) {
    this.audio.setCrowdMuted(muted);
    this.emitHud();
  }

  public toggleCrowdMute() {
    this.audio.unlock();
    this.audio.setCrowdMuted(!this.audio.isCrowdMuted());
    this.emitHud();
  }

  public cycleCamera() {
    const order: CameraMode[] = ['chase', 'tail', 'cockpit', 'front'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.camSnapNext = true;
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    this.camSnapNext = true;
    this.emitHud();
  }

  public resetBikeOnTrack() {
    if (!this.playerRacer || (this.phase !== 'racing' && this.phase !== 'paused')) return;
    const p = this.playerRacer.state;
    const resetS = this.circuit.isClosed ? p.trackS : 12;
    if (!this.circuit.isClosed) {
      this.peakSpeedKmh = 0;
      this.straightRunFinished = false;
      p.trackS = resetS;
      p.currentLapTime = 0;
    }
    const smp = this.circuit.sampleAtS(resetS);
    const wp = this.circuit.getWorldPosAtSD(resetS, 0);
    p.x = wp.x;
    p.y = wp.y;
    p.z = wp.z;
    p.yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
    p.speed = 0;
    p.lateralSlip = 0;
    p.leanRad = 0;
    p.leanVel = 0;
    p.pitchRad = 0;
    p.pitchVel = 0;
    p.wheelieRad = 0;
    p.wheelieVel = 0;
    p.wheelieLocked = false;
    p.brakeWear = 0;
    p.gear = 1;
    p.isSliding = false;
    p.slideTimer = 0;
    p.crashed = false;
    p.crashTimer = 0;
    p.crashVelX = 0;
    p.crashVelZ = 0;
    p.invulnTimer = 1.5;
    this.camSnapNext = true;
    this.emitHud();
  }

  public setTouchInput(key: string, pressed: boolean) {
    if (pressed) {
      this.audio.unlock();
      this.keys.add(key);
    } else {
      this.keys.delete(key);
    }
  }

  public shiftUp() {
    this.audio.unlock();
    this.shiftUpBuffer = 0.2;
  }

  public shiftDown() {
    this.audio.unlock();
    this.shiftDownBuffer = 0.2;
  }

  public toggleTransmission() {
    this.audio.unlock();
    this.updateSettings({
      transmission: this.settings.transmission === 'auto' ? 'manual' : 'auto',
    });
  }

  private handleKeyDown(e: KeyboardEvent) {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (e.repeat) return;

    this.audio.unlock();
    this.keys.add(code);

    if (code === 'KeyV') {
      this.cycleCamera();
    } else if (code === 'KeyT') {
      const next = !this.settings.tcsEnabled;
      this.updateSettings({ tcsEnabled: next });
      this.showToast(`TCS: ${next ? 'BẬT' : 'TẮT'}`);
    } else if (code === 'KeyR') {
      const next = !this.settings.launchControlEnabled;
      this.updateSettings({ launchControlEnabled: next });
      this.showToast(`LAUNCH CONTROL (LC): ${next ? 'BẬT' : 'TẮT'}`);
    } else if (code === 'KeyX' || code === 'Backspace') {
      this.resetBikeOnTrack();
    } else if (code === 'KeyM') {
      this.toggleMute();
    } else if (code === 'KeyB') {
      this.updateSettings({ showBrakingAssist: !this.settings.showBrakingAssist });
    } else if (code === 'Escape' || code === 'KeyP') {
      this.togglePause();
    } else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE') {
      this.shiftUpBuffer = 0.2;
    } else if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyQ') {
      this.shiftDownBuffer = 0.2;
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private getPlayerInput(): ControlInput {
    const braking = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    return {
      throttle: this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      frontBrake: braking,
      rearBrake: braking, // Combined front + rear brake on 'S'
      steerLeft: this.keys.has('KeyA') || this.keys.has('ArrowLeft'),
      steerRight: this.keys.has('KeyD') || this.keys.has('ArrowRight'),
      wheelieUp: this.keys.has('KeyF'),
      wheelieDown: this.keys.has('KeyG'),
      shiftUpPressed: this.shiftUpBuffer > 0,
      shiftDownPressed: this.shiftDownBuffer > 0,
    };
  }

  private handleResize() {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    if (this.composer && this.bloomPass) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
      this.bloomPass.resolution.set(Math.floor(width * 0.5), Math.floor(height * 0.5));
      if (this.colorGradePass) {
        this.colorGradePass.uniforms.resolution.value.set(
          Math.floor(width * pixelRatio),
          Math.floor(height * pixelRatio)
        );
      }
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick() {
    if (this.disposed) return;

    const now = performance.now();
    // Clamp dt strictly <= 0.05s for rock-solid fixed-timestep simulation
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (!this.contextLost) {
      this.elapsed += rawDt;
      this.atmosphere.updateTime(this.elapsed);

      const playerSpec = BIKE_MODELS[this.settings.bikeModel];
      if (this.backfireTimer > 0) this.backfireTimer = Math.max(0, this.backfireTimer - rawDt);
      if (this.overrunPopCooldown > 0) this.overrunPopCooldown = Math.max(0, this.overrunPopCooldown - rawDt);
      if (this.weatherBannerTimer > 0) this.weatherBannerTimer = Math.max(0, this.weatherBannerTimer - rawDt);
      if (this.hudToastTimer > 0) {
        this.hudToastTimer = Math.max(0, this.hudToastTimer - rawDt);
        if (this.hudToastTimer === 0) this.hudToast = null;
      }

      // Process staggered exhaust backfire pops (compact flash right at exhaust bore)
      if (this.backfireQueue.length > 0) {
        const remaining: Array<{ delay: number; intensity: number; scale?: number }> = [];
        for (const pop of this.backfireQueue) {
          pop.delay -= rawDt;
          if (pop.delay <= 0) {
            this.backfireTimer = Math.max(this.backfireTimer, 0.045 + pop.intensity * 0.038);
            this.backfireScale = pop.scale ?? 0.86;
            this.audio.triggerBackfireBang(pop.intensity);
            this.playerRacer.rig.exhaustAnchor.getWorldPosition(_vecA);
            _vecB.set(-Math.sin(this.playerRacer.state.yaw), 0.05, -Math.cos(this.playerRacer.state.yaw));
            this.particles.emitExhaustPuff(_vecA, _vecB);
          } else {
            remaining.push(pop);
          }
        }
        this.backfireQueue = remaining;
      }

      if (this.phase === 'menu' || this.phase === 'garage') {
        if (this.phase === 'menu') {
          this.menuOrbitAngle += rawDt * 0.22;
        }
        this.playerRacer.state.rpm = 1850 + Math.sin(this.elapsed * 3.1) * 140;
        this.playerRacer.state.suspensionY = Math.sin(this.elapsed * 22) * 0.002;
        if (this.motionBlurPass) this.motionBlurPass.uniforms.strength.value = 0;
        this.syncRacerVisuals();
        this.updateCamera(rawDt, false);
        this.audio.update(rawDt, 1850, playerSpec.maxRpm, 0, 0, 'asphalt', false);
      } else if (this.phase === 'countdown') {
        this.countdownTimer += rawDt;
        const step = Math.floor(this.countdownTimer / 0.78);
        const newCount = Math.max(0, 5 - step);
        if (newCount !== this.lastBeepedCount) {
          this.lastBeepedCount = newCount;
          this.countdownValue = newCount;
          if (newCount > 0) {
            this.circuit.gantryLights.setLitCount(6 - newCount);
            this.audio.triggerCountdownBeep(false);
          } else {
            this.circuit.gantryLights.setGoFlash(true);
            this.audio.triggerCountdownBeep(true);
            this.audio.triggerCrowdCheer(0.95);
            this.prevPlayerLap = this.playerRacer.state.lap;
            this.prevPlayerPos = this.buildStandings().find((s) => s.isPlayer)?.position ?? 1;
            this.goFlashTimer = 1.4;
            this.phase = 'racing';
          }
          this.emitHud();
        }
        const pInput = this.getPlayerInput();
        stepBikePhysics(this.playerRacer.state, pInput, this.circuit, rawDt, {
          assist: this.settings.assist,
          transmission: this.settings.transmission,
          tcsEnabled: this.settings.tcsEnabled,
          absEnabled: this.settings.absEnabled,
          raceStarted: false,
          totalLaps: this.totalLaps,
          bikeModel: this.settings.bikeModel,
        });
        // Allow unmistakable backfire "pặc pặc pặc pặc" when blipping and releasing throttle on the starting grid!
        const cThr = this.playerRacer.state.throttle;
        if (this.countdownPrevThrottle > 0.45 && cThr < 0.25 && this.playerRacer.state.rpm > 4500 && this.overrunPopCooldown <= 0) {
          this.queueBackfireBurst(3, 0.95);
          this.overrunPopCooldown = 0.52;
        }
        this.countdownPrevThrottle = cThr;
        if (this.motionBlurPass) this.motionBlurPass.uniforms.strength.value = 0;
        this.syncRacerVisuals();
        this.updateCamera(rawDt, false);
        this.audio.update(rawDt, this.playerRacer.state.rpm, playerSpec.maxRpm, this.playerRacer.state.throttle, 0, 'asphalt', true, 0.52);
      } else if (this.phase === 'racing' || this.phase === 'finished') {
        if (this.goFlashTimer > 0) {
          this.goFlashTimer = Math.max(0, this.goFlashTimer - rawDt);
          if (this.goFlashTimer === 0) this.circuit.gantryLights.setGoFlash(false);
        }

        if (this.shiftUpBuffer > 0) this.shiftUpBuffer = Math.max(0, this.shiftUpBuffer - rawDt);
        if (this.shiftDownBuffer > 0) this.shiftDownBuffer = Math.max(0, this.shiftDownBuffer - rawDt);
        if (this.shiftRejectFlashTimer > 0) this.shiftRejectFlashTimer = Math.max(0, this.shiftRejectFlashTimer - rawDt);

        // Fixed-timestep sub-stepping (1/120s)
        this.physicsAccum += rawDt;
        const fixedDt = 1 / 120;
        const allStates = this.racers.map((r) => r.state);
        const playerInput = this.phase === 'finished' ? computeAiInput(this.playerRacer.state, this.circuit, allStates, rawDt) : this.getPlayerInput();

        let subSteps = 0;
        while (this.physicsAccum >= fixedDt && subSteps < 6) {
          // Track who is already crashed BEFORE sub-stepping so mutual bike-to-bike crashes ALWAYS fire VFX/audio
          const wasCrashed = allStates.map((st) => st.crashed);

          for (const racer of this.racers) {
            const inp = racer.state.isPlayer
              ? {
                  ...playerInput,
                  shiftUpPressed: this.shiftUpBuffer > 0,
                  shiftDownPressed: this.shiftDownBuffer > 0,
                }
              : computeAiInput(racer.state, this.circuit, allStates, fixedDt);

            stepBikePhysics(racer.state, inp, this.circuit, fixedDt, {
              assist: this.settings.assist,
              transmission: this.settings.transmission,
              tcsEnabled: racer.state.isPlayer ? this.settings.tcsEnabled : true,
              absEnabled: racer.state.isPlayer ? this.settings.absEnabled : true,
              launchControlEnabled: racer.state.isPlayer ? this.settings.launchControlEnabled : true,
              raceStarted: true,
              totalLaps: this.totalLaps,
              bikeModel: racer.modelId,
              loadout: racer.state.isPlayer ? this.settings.loadout : undefined,
              otherBikes: allStates,
            });

            if (racer.state.isPlayer) {
              if (racer.state.justShiftedUp) {
                this.shiftUpBuffer = 0;
                // Pure quickshifter ignition cut click (distinct from backfire!)
                this.audio.triggerShiftBeep(true);
                const exType = this.settings.loadout.exhaust;
                if (exType === 'austin_racing' || exType === 'sc_project') {
                  this.queueBackfireBurst(racer.state.rpm > 11800 ? 2 : 1, 0.72);
                } else if (exType === 'termignoni' || exType === 'akrapovic') {
                  if (Math.random() < 0.75) this.queueBackfireBurst(1, 0.62);
                }
              }
              if (racer.state.justShiftedDown) {
                this.shiftDownBuffer = 0;
                // Pure quickshifter downshift blip + dedicated backfire "pặc pặc pặc!" burst
                this.audio.triggerShiftBeep(false);
                const exType = this.settings.loadout.exhaust;
                const burstCount =
                  exType === 'austin_racing'
                    ? 3
                    : exType === 'sc_project' || exType === 'termignoni' || exType === 'akrapovic'
                      ? 2
                      : 1;
                this.queueBackfireBurst(burstCount, 1.0);
              }
              if (racer.state.justShiftRejectedLowRpm) {
                this.shiftUpBuffer = 0;
                this.shiftRejectFlashTimer = 0.65;
                this.audio.triggerShiftReject();
              }
              if (racer.state.justLiftedOffPop) {
                // Dedicated rhythmic "pặc pặc pặc" overrun backfire chain (~25% reduced)
                const exType = this.settings.loadout.exhaust;
                const baseCount =
                  exType === 'austin_racing' || exType === 'sc_project'
                    ? 4
                    : exType === 'termignoni' || exType === 'akrapovic'
                      ? 3
                      : 1;
                this.queueBackfireBurst(baseCount, exType === 'stock' ? 0.65 : 1.08);
                this.overrunPopCooldown = 0.48;
              } else if (
                racer.state.throttle < 0.16 &&
                racer.state.rpm > 5800 &&
                racer.state.speed > 8 &&
                this.overrunPopCooldown <= 0
              ) {
                // Continuous overrun crackle bursts while coasting off-throttle (~25% reduced)
                const exType = this.settings.loadout.exhaust;
                const rpmFactor = THREE.MathUtils.clamp((racer.state.rpm - 5800) / 7200, 0, 1);
                const count =
                  exType === 'stock'
                    ? 1
                    : Math.random() < 0.45 + rpmFactor * 0.45
                      ? 2
                      : 1;
                this.queueBackfireBurst(count, (exType === 'stock' ? 0.5 : 0.72) + rpmFactor * 0.32);
                this.overrunPopCooldown = 0.38 + Math.random() * 0.28;
              }
              if (racer.state.barrierImpactIntensity > 0 && !racer.state.crashed) {
                this.audio.triggerImpact(racer.state.barrierImpactIntensity, false);
                _vecA.set(racer.state.x, racer.state.y + 0.45, racer.state.z);
                _vecB.set(Math.sin(racer.state.yaw) * racer.state.speed, 0, Math.cos(racer.state.yaw) * racer.state.speed);
                this.particles.emitSpark(_vecA, _vecB, 6);
              }
              // Track peak top speed & straight strip 4.5km finish trap
              const curKmh = racer.state.speed * 3.6;
              if (curKmh > this.peakSpeedKmh) this.peakSpeedKmh = curKmh;
              if (!this.circuit.isClosed && racer.state.trackS >= 4500) {
                this.straightRunFinished = true;
              }
              // Persist Time Attack best lap (GP circuit only)
              if (
                this.circuit.trackId === 'gp_circuit' &&
                racer.state.bestLapTime !== null &&
                (this.savedBestLap === null || racer.state.bestLapTime < this.savedBestLap)
              ) {
                this.savedBestLap = racer.state.bestLapTime;
                try {
                  localStorage.setItem(STORAGE_BEST_LAP_KEY, String(this.savedBestLap));
                } catch {
                  // ignore storage errors
                }
              }
              // Transition to finished in Quick Race on GP circuit
              if (
                this.circuit.trackId === 'gp_circuit' &&
                this.settings.mode === 'quick_race' &&
                racer.state.finished &&
                this.phase === 'racing'
              ) {
                this.phase = 'finished';
                this.audio.triggerCrowdCheer(1.25);
                this.emitHud();
              }
            }
          }

          // Emit dramatic crash VFX & audio for EVERY racer (player or AI) that newly crashed this substep
          const pPos = this.playerRacer.state;
          for (let i = 0; i < this.racers.length; i++) {
            const st = allStates[i];
            if (!wasCrashed[i] && st.crashed) {
              _vecA.set(st.x, st.y + 0.45, st.z);
              _vecB.set(st.crashVelX, 0, st.crashVelZ);
              this.particles.emitSpark(_vecA, _vecB, 18);
              this.particles.emitDust(_vecA, true, 1.0);
              const dist = Math.hypot(st.x - pPos.x, st.z - pPos.z);
              if (st.isPlayer) {
                this.audio.triggerImpact(1.0, true);
              } else if (dist < 48) {
                this.audio.triggerImpact(Math.max(0.2, 1 - dist / 52), true);
              }
            }
          }

          this.physicsAccum -= fixedDt;
          subSteps++;
        }

        this.syncRacerVisuals();
        this.emitSurfaceParticles();
        this.particles.update(rawDt);
        this.updateCamera(rawDt, false);

        const ps = this.playerRacer.state;
        const speedKmh = ps.speed * 3.6;
        if (this.motionBlurPass) {
          const targetBlur =
            !this.settings.motionBlurEnabled || ps.crashed
              ? 0
              : THREE.MathUtils.clamp((speedKmh - 120) / 200, 0, 1) * 0.55;
          this.motionBlurPass.uniforms.strength.value = THREE.MathUtils.damp(
            this.motionBlurPass.uniforms.strength.value,
            targetBlur,
            6.5,
            rawDt
          );
        }
        // Crowd cheer swells when passing a rival or starting a new lap
        if (ps.lap > this.prevPlayerLap) {
          this.prevPlayerLap = ps.lap;
          this.audio.triggerCrowdCheer(0.85);
        }
        const curPos = this.buildStandings().findIndex((s) => s.isPlayer) + 1;
        if (curPos > 0 && curPos < this.prevPlayerPos && this.phase === 'racing') {
          this.audio.triggerCrowdCheer(0.75);
        }
        this.prevPlayerPos = curPos > 0 ? curPos : this.prevPlayerPos;

        // Compute proximity to ALL grandstands around the circuit for rich spatial crowd cheering!
        let crowdProx = 0.08;
        const gsList = this.circuit.grandstandS;
        if (gsList && gsList.length > 0) {
          const s = ps.trackS;
          const L = this.circuit.totalLength;
          let minDist = Infinity;
          for (let i = 0; i < gsList.length; i++) {
            const gS = gsList[i];
            const d = this.circuit.isClosed
              ? Math.min(Math.abs(s - gS), Math.abs(s - (gS + L)), Math.abs(s + L - gS))
              : Math.abs(s - gS);
            if (d < minDist) minDist = d;
          }
          crowdProx = THREE.MathUtils.clamp(1 - minDist / 260, 0.14, 1.0);
        }
        this.audio.update(rawDt, ps.rpm, playerSpec.maxRpm, ps.throttle, speedKmh, ps.surface, true, crowdProx);
      } else if (this.phase === 'paused') {
        if (this.motionBlurPass) this.motionBlurPass.uniforms.strength.value = 0;
        this.audio.update(rawDt, 1750, playerSpec.maxRpm, 0, 0, 'asphalt', false);
      }

      this.atmosphere.updateSunFollow(this.playerRacer.rig.root.position);

      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private emitSurfaceParticles() {
    for (const r of this.racers) {
      const s = r.state;
      // Gravel / grass dust plumes behind rear tire
      if ((s.surface === 'gravel' || s.surface === 'grass') && s.speed > 7) {
        if (Math.random() < (s.isPlayer ? 0.85 : 0.45)) {
          r.rig.rearTireAnchor.getWorldPosition(_vecA);
          this.particles.emitDust(_vecA, s.surface === 'gravel', Math.min(1, s.speed / 35));
        }
      }
      // Subtle road dust puffs when dragging knee slider (no sparks!)
      if (s.scrapingCurb && Math.random() < (s.isPlayer ? 0.55 : 0.2)) {
        const anchor = s.leanRad > 0 ? r.rig.rightKneeAnchor : r.rig.leftKneeAnchor;
        anchor.getWorldPosition(_vecA);
        _vecB.set(Math.sin(s.yaw) * s.speed, 0, Math.cos(s.yaw) * s.speed);
        this.particles.emitKneeDust(_vecA, _vecB);
      }
      // Tire smoke during heavy lowside slide or aggressive over-rev engine braking
      if ((s.isSliding || s.overRevBraking) && s.speed > 10 && Math.random() < (s.isSliding ? 0.7 : 0.45)) {
        r.rig.rearTireAnchor.getWorldPosition(_vecA);
        this.particles.emitTireSmoke(_vecA);
      }
      // Dramatic sparks & dust trail while bike and rider tumble in a crash
      if (s.crashed && s.speed > 2.5) {
        _vecA.set(s.x, s.y + 0.15, s.z);
        _vecB.set(s.crashVelX, 0, s.crashVelZ);
        if (Math.random() < 0.8) this.particles.emitSpark(_vecA, _vecB, 2);
        if (Math.random() < 0.75) this.particles.emitDust(_vecA, true, Math.min(1, s.speed / 22));
      }
    }
  }

  private syncRacerVisuals() {
    for (const r of this.racers) {
      const s = r.state;
      r.rig.root.position.set(s.x, s.y, s.z);

      // Align bike gently to terrain slope normal while preserving heading yaw
      _eulerA.set(0, s.yaw, 0);
      _quatA.setFromEuler(_eulerA);
      _quatB.setFromUnitVectors(_up, s.groundNormal);
      // Blend 65% slope alignment for natural hill crests & valleys
      _quatB.slerp(new THREE.Quaternion(), 0.35);
      r.rig.root.quaternion.multiplyQuaternions(_quatB, _quatA);

      const spec = BIKE_MODELS[r.modelId];
      const isCockpit =
        s.isPlayer &&
        this.cameraMode === 'cockpit' &&
        !s.crashed &&
        (this.phase === 'racing' || this.phase === 'countdown');
      const crashProgress = s.crashed ? THREE.MathUtils.clamp(1 - s.crashTimer / Math.max(0.01, s.crashDuration), 0, 1) : 0;
      const bfIntensity = s.isPlayer ? Math.min(1, this.backfireTimer * 7.5) * this.backfireScale : 0;
      r.rig.updateVisuals(
        {
          leanRad: s.leanRad,
          pitchRad: s.pitchRad,
          steerRad: s.steerVisualRad,
          wheelSpinRad: s.wheelSpinRad,
          suspensionY: s.suspensionY,
          speedKmh: s.speed * 3.6,
          rpm: s.rpm,
          maxRpm: spec.maxRpm,
          redlineRpm: spec.redlineRpm,
          gear: s.gear,
          brakeIntensity: Math.min(1, s.frontBrake + s.rearBrake * 0.65),
          throttle: s.throttle,
          backfireIntensity: bfIntensity,
          time: this.elapsed,
          crashed: s.crashed,
          crashProgress,
          crashSide: s.crashSide,
          invulnTimer: s.invulnTimer,
        },
        isCockpit,
        s.isPlayer
      );
    }
  }

  private updateCamera(dt: number, snap: boolean) {
    const p = this.playerRacer.state;
    const forceSnap = snap || this.camSnapNext;
    this.camSnapNext = false;

    if (this.phase === 'garage') {
      // Smooth user-controlled 360° orbit & zoom around the superbike
      const k = 1 - Math.exp(-10 * dt);
      this.garageYaw = THREE.MathUtils.lerp(this.garageYaw, this.garageTargetYaw, k);
      this.garagePitch = THREE.MathUtils.lerp(this.garagePitch, this.garageTargetPitch, k);
      this.garageDist = THREE.MathUtils.lerp(this.garageDist, this.garageTargetDist, k);

      const horiz = Math.cos(this.garagePitch) * this.garageDist;
      const vert = Math.sin(this.garagePitch) * this.garageDist;
      // Offset look center slightly rightward visually so bike stays centered left of right-side Garage drawer
      const lookTarget = _vecA.set(p.x, p.y + 0.62, p.z);
      const desiredX = p.x + Math.sin(p.yaw + this.garageYaw) * horiz;
      const desiredZ = p.z + Math.cos(p.yaw + this.garageYaw) * horiz;
      const desiredY = Math.max(p.y + 0.25, p.y + 0.62 + vert);

      if (forceSnap) {
        this.camPos.set(desiredX, desiredY, desiredZ);
        this.camLook.copy(lookTarget);
      } else {
        this.camPos.set(desiredX, desiredY, desiredZ);
        this.camLook.lerp(lookTarget, 1 - Math.exp(-12 * dt));
      }
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.phase === 'menu') {
      // Smooth heroic orbiting showroom camera on the starting grid
      const dist = 4.5;
      const elev = 1.45;
      const targetPos = _vecA.set(p.x, p.y + 0.82, p.z);
      const desiredX = p.x + Math.sin(p.yaw + this.menuOrbitAngle) * dist;
      const desiredZ = p.z + Math.cos(p.yaw + this.menuOrbitAngle) * dist;
      const desiredY = p.y + elev;

      if (forceSnap) {
        this.camPos.set(desiredX, desiredY, desiredZ);
        this.camLook.copy(targetPos);
      } else {
        this.camPos.lerp(_vecB.set(desiredX, desiredY, desiredZ), 1 - Math.exp(-5 * dt));
        this.camLook.lerp(targetPos, 1 - Math.exp(-7 * dt));
      }
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 46, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    const speedKmh = p.speed * 3.6;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const rx = -Math.cos(p.yaw);
    const rz = Math.sin(p.yaw);

    // During a high-speed crash, pull out to a cinematic tracking cam so bike & rider tumble is clearly visible
    if (p.crashed) {
      const dist = 6.2;
      _vecA.set(p.x - fx * dist, p.y + 2.7, p.z - fz * dist);
      _vecB.set(p.x, p.y + 0.45, p.z);
      const camQ = this.circuit.queryAt(_vecA.x, _vecA.z, p.trackIndex);
      if (_vecA.y < camQ.groundY + 1.0) _vecA.y = camQ.groundY + 1.0;
      this.camPos.lerp(_vecA, 1 - Math.exp(-5 * dt));
      this.camLook.lerp(_vecB, 1 - Math.exp(-9 * dt));
      this.camBank = THREE.MathUtils.damp(this.camBank, 0, 5, dt);
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.camFov = THREE.MathUtils.damp(this.camFov, 58, 4, dt);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.cameraMode === 'cockpit') {
      this.playerRacer.rig.cockpitAnchor.getWorldPosition(_vecA);
      // Look forward along bike heading + subtle lean look-into-turn
      const lookYaw = p.yaw - p.leanRad * 0.16;
      _vecB.set(
        _vecA.x + Math.sin(lookYaw) * 28,
        _vecA.y - 0.8 + p.pitchRad * 6,
        _vecA.z + Math.cos(lookYaw) * 28
      );
      this.camera.position.copy(_vecA);

      // Natural head banking (gentler horizon tilt avoids motion sickness / dizziness)
      const headBank = p.leanRad * 0.26;
      this.camBank = THREE.MathUtils.damp(this.camBank, headBank, 7.5, dt);
      this.camera.up.set(rx * Math.sin(this.camBank), Math.cos(this.camBank), rz * Math.sin(this.camBank)).normalize();
      this.camera.lookAt(_vecB);

      const targetFov = 65 + Math.min(9.5, (speedKmh / 300) * 9.5);
      this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 5, dt);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.cameraMode === 'front') {
      // Front-facing inspection camera (straight ahead of bike nose looking back at front wheel, forks, fairings & rider!)
      const dist = 2.65;
      const height = 0.88 + Math.abs(p.leanRad) * 0.14;
      _vecA.set(p.x + fx * dist, p.y + height, p.z + fz * dist);
      _vecB.set(p.x, p.y + 0.44 + p.wheelieRad * 0.35, p.z);
      const camQ = this.circuit.queryAt(_vecA.x, _vecA.z, p.trackIndex);
      if (_vecA.y < camQ.groundY + 0.35) _vecA.y = camQ.groundY + 0.35;
      this.camPos.copy(_vecA);
      this.camLook.copy(_vecB);
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.camFov = THREE.MathUtils.damp(this.camFov, 50, 6, dt);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.cameraMode === 'tail') {
      if (forceSnap) {
        this.camForward.set(fx, fz);
        this.camLateral = 0;
      } else {
        const fAlpha = 1 - Math.exp(-13 * dt);
        this.camForward.x += (fx - this.camForward.x) * fAlpha;
        this.camForward.y += (fz - this.camForward.y) * fAlpha;
        this.camForward.normalize();
      }
      const cfx = this.camForward.x;
      const cfz = this.camForward.y;
      const speedRatio = Math.pow(Math.min(1.1, speedKmh / 310), 1.15);
      const dist = 2.32 + p.throttle * 0.16 - p.frontBrake * 0.16 + speedRatio * 0.48;
      const height = 1.14 + Math.max(0, -p.pitchRad * 0.35);
      _vecA.set(p.x - cfx * dist, p.y + height, p.z - cfz * dist);
      _vecB.set(p.x + cfx * 16, p.y + 0.9, p.z + cfz * 16);

      // Prevent ground clip
      const camQ = this.circuit.queryAt(_vecA.x, _vecA.z, p.trackIndex);
      if (_vecA.y < camQ.groundY + 0.6) _vecA.y = camQ.groundY + 0.6;

      this.camPos.copy(_vecA);
      this.camLook.copy(_vecB);
      this.camBank = THREE.MathUtils.damp(this.camBank, p.leanRad * 0.15, 6.2, dt);
      this.camera.position.copy(this.camPos);
      this.camera.up.set(rx * Math.sin(this.camBank), Math.cos(this.camBank), rz * Math.sin(this.camBank)).normalize();
      this.camera.lookAt(this.camLook);

      const targetFov = 60 + Math.min(9.5, Math.pow(speedKmh / 300, 1.2) * 9.5);
      this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    // Default: Dynamic Chase Cam — balanced height & distance so BOTH rear tire and front wheel remain visible in corners!
    const speedPull = Math.pow(Math.min(1.1, speedKmh / 310), 1.15) * 0.72;
    const desiredDist = 3.25 + p.throttle * 0.22 - p.frontBrake * 0.22 + speedPull;
    this.camDistance = forceSnap ? desiredDist : THREE.MathUtils.damp(this.camDistance, desiredDist, 5.5, dt);
    const leanHeightBoost = Math.abs(p.leanRad) * 0.05;
    const wheelieHeightBoost = p.wheelieRad * 0.22;
    const height = 1.32 + (this.camDistance - 3.25) * 0.14 + leanHeightBoost + wheelieHeightBoost;
    const targetLateral = p.leanRad * 0.44;

    if (forceSnap) {
      this.camForward.set(fx, fz);
      this.camLateral = targetLateral;
    } else {
      const fAlpha = 1 - Math.exp(-9.5 * dt);
      this.camForward.x += (fx - this.camForward.x) * fAlpha;
      this.camForward.y += (fz - this.camForward.y) * fAlpha;
      this.camForward.normalize();
      this.camLateral = THREE.MathUtils.damp(this.camLateral, targetLateral, 7.2, dt);
    }

    const cfx = this.camForward.x;
    const cfz = this.camForward.y;
    const crx = -cfz;
    const crz = cfx;

    _vecA.set(
      p.x - cfx * this.camDistance - crx * this.camLateral * 0.12,
      p.y + height,
      p.z - cfz * this.camDistance - crz * this.camLateral * 0.12
    );
    _vecB.set(
      p.x + cfx * 11.0 + crx * this.camLateral * 0.68,
      p.y + 0.78 + p.wheelieRad * 0.32,
      p.z + cfz * 11.0 + crz * this.camLateral * 0.68
    );

    // Guarantee camera never clips below undulating track / terrain height
    const camQ = this.circuit.queryAt(_vecA.x, _vecA.z, p.trackIndex);
    if (_vecA.y < camQ.groundY + 0.78) _vecA.y = camQ.groundY + 0.78;

    this.camPos.copy(_vecA);
    this.camLook.copy(_vecB);

    // Subtle horizon banking into turns (smooth & nausea-free)
    const targetBank = p.leanRad * 0.085;
    this.camBank = THREE.MathUtils.damp(this.camBank, targetBank, 4.5, dt);

    // Subtle micro-shake at high speed or on rumble curbs
    let shake = 0;
    if (p.surface === 'curb' && speedKmh > 25) shake = 0.028;
    else if (p.surface === 'gravel' && speedKmh > 15) shake = 0.04;
    else if (speedKmh > 245) shake = ((speedKmh - 245) / 85) * 0.012;

    _vecC.copy(this.camPos);
    if (shake > 0) {
      _vecC.x += (Math.random() - 0.5) * shake;
      _vecC.y += (Math.random() - 0.5) * shake;
    }

    this.camera.position.copy(_vecC);
    this.camera.up.set(rx * Math.sin(this.camBank), Math.cos(this.camBank), rz * Math.sin(this.camBank)).normalize();
    this.camera.lookAt(this.camLook);

    // Crisp balanced speed-based FOV expansion (58° stopped -> 68.5° flat-out)
    const targetFov = 58 + Math.min(10.5, Math.pow(speedKmh / 300, 1.2) * 10.5);
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();
  }

  private computeCornerHint(): CornerHint {
    const p = this.playerRacer.state;
    if (!this.settings.showBrakingAssist || this.phase !== 'racing') {
      return { active: false, suggestedGear: p.gear, brakingIntensity: 0, direction: 'straight', distanceM: 0 };
    }

    let minTargetV = p.speed;
    let worstGear = p.gear;
    let peakCurv = 0;
    let bestDist = 0;

    for (let d = 25; d <= 155; d += 15) {
      const smp = this.circuit.sampleAtS(p.trackS + d);
      if (smp.targetSpeedMs < minTargetV) {
        minTargetV = smp.targetSpeedMs;
        worstGear = smp.suggestedGear;
        peakCurv = smp.curvature;
        bestDist = d;
      }
    }

    const speedDiff = p.speed - minTargetV;
    if (speedDiff > 8.5 && worstGear < p.gear + 1) {
      return {
        active: true,
        suggestedGear: worstGear,
        brakingIntensity: THREE.MathUtils.clamp((speedDiff - 6) / 26, 0.15, 1),
        direction: peakCurv > 0.002 ? 'right' : peakCurv < -0.002 ? 'left' : 'straight',
        distanceM: bestDist,
      };
    }

    return { active: false, suggestedGear: p.gear, brakingIntensity: 0, direction: 'straight', distanceM: 0 };
  }

  private buildStandings(): RaceStanding[] {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.state.finished && b.state.finished) return a.state.totalTime - b.state.totalTime;
      if (a.state.finished) return -1;
      if (b.state.finished) return 1;
      return b.state.lapProgress - a.state.lapProgress;
    });

    const leaderProg = sorted[0]?.state.lapProgress ?? 0;
    return sorted.map((r, i) => {
      const spec = BIKE_MODELS[r.modelId];
      const gapM = Math.max(0, leaderProg - r.state.lapProgress);
      const gapSec = gapM / Math.max(22, r.state.speed || 42);
      return {
        id: r.state.id,
        name: r.state.name,
        number: spec.number,
        color: spec.primaryHex,
        isPlayer: r.state.isPlayer,
        position: i + 1,
        lap: r.state.lap,
        totalTime: r.state.totalTime,
        bestLap: r.state.bestLapTime,
        gap: i === 0 ? 'LEAD' : `+${gapSec.toFixed(1)}s`,
        finished: r.state.finished,
      };
    });
  }

  private emitHud() {
    const p = this.playerRacer.state;
    const pSpec = BIKE_MODELS[this.settings.bikeModel];
    const assistCfg = ASSIST_PRESETS[this.settings.assist];
    const standings = this.buildStandings();
    const myStanding = standings.find((s) => s.isPlayer);

    const minimapDots: MinimapDot[] = this.racers.map((r) => ({
      id: r.state.id,
      x: r.state.x,
      z: r.state.z,
      color: r.state.isPlayer ? BIKE_MODELS[r.modelId].accentHex : BIKE_MODELS[r.modelId].primaryHex,
      isPlayer: r.state.isPlayer,
      label: r.state.isPlayer ? 'YOU' : r.state.name,
    }));

    this.onHudUpdate({
      phase: this.phase,
      mode: this.settings.mode,
      trackId: this.settings.trackId,
      peakSpeedKmh: this.peakSpeedKmh,
      distanceM: this.circuit.isClosed ? 0 : p.trackS,
      straightRunFinished: this.straightRunFinished,
      transmission: this.settings.transmission,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      crowdMuted: this.audio.isCrowdMuted(),
      countdownValue: this.countdownValue,
      goFlash: this.goFlashTimer > 0,
      speedKmh: p.speed * 3.6,
      rpm: p.rpm,
      maxRpm: pSpec.maxRpm,
      redlineRpm: pSpec.redlineRpm,
      minUpshiftRpm: pSpec.minUpshiftRpm,
      shiftRejectedLowRpm: this.shiftRejectFlashTimer > 0,
      gear: p.gear,
      throttle: p.throttle,
      frontBrake: p.frontBrake,
      rearBrake: p.rearBrake,
      brakeWear: Math.round(p.brakeWear * 100),
      brakeEfficiency: Math.round((1 - p.brakeWear * 0.15) * 100),
      leanDeg: THREE.MathUtils.radToDeg(p.leanRad),
      maxLeanDeg: assistCfg.maxLeanDeg,
      surface: p.surface,
      wheelieDeg: THREE.MathUtils.radToDeg(p.wheelieRad),
      wheelieLocked: p.wheelieLocked,
      tcsEnabled: this.settings.tcsEnabled,
      launchControlEnabled: this.settings.launchControlEnabled,
      tcsActive: p.tcsActive,
      absActive: p.absActive,
      lowsideWarning: p.lowsideWarning,
      isSliding: p.isSliding,
      position: myStanding?.position ?? 1,
      totalRacers: this.racers.length,
      lap: Math.min(p.lap, this.totalLaps),
      totalLaps: this.settings.mode === 'quick_race' ? this.totalLaps : 0,
      currentLapTime: p.currentLapTime,
      bestLapTime: p.bestLapTime,
      lastLapTime: p.lastLapTime,
      sectorDelta: p.sectorDelta,
      sectorIndex: p.sectorIndex,
      sectorDeltaTimer: p.sectorDeltaTimer,
      wrongWay: p.wrongWay,
      crashed: p.crashed,
      crashRespawnIn: p.crashed ? p.crashTimer : 0,
      cornerHint: this.computeCornerHint(),
      minimapDots,
      standings,
      totalRaceTime: p.totalTime,
      weatherReport: this.weatherReport,
      showWeatherBanner: this.weatherBannerTimer > 0,
      hudToast: this.hudToast,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDownBound);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheelBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.clearRacers();
    this.particles.dispose();
    this.circuit.dispose();
    this.atmosphere.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.smaaPass?.dispose();
    this.composer?.dispose();
    this.composerRT?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
