import type { BikeModelId } from './bikes';
export type GameMode = 'quick_race' | 'time_attack';
export type WeatherPreset = 'golden_hour' | 'sunny_midday' | 'overcast_dusk';
export type AssistPreset = 'arcade' | 'standard' | 'pro';
export type TransmissionMode = 'auto' | 'manual';
export type CameraMode = 'chase' | 'tail' | 'cockpit' | 'front';

export interface WeatherReport {
  presetName: string;
  ambientTempC: number;
  trackTempC: number;
  windKmh: number;
  humidityPct: number;
  hasColdFog: boolean;
  fogLevel: 'none' | 'light' | 'dense';
  fogLabel: string;
}
export type GamePhase = 'menu' | 'garage' | 'countdown' | 'racing' | 'paused' | 'finished';
export type TrackId = 'gp_circuit' | 'practice' | 'straight_strip';

export interface TrackMeta {
  id: TrackId;
  name: string;
  shortName: string;
  lengthLabel: string;
  soloOnly: boolean;
  description: string;
}

export const TRACK_INFO: Record<TrackId, TrackMeta> = {
  gp_circuit: {
    id: 'gp_circuit',
    name: 'Vale International GP',
    shortName: 'GP Circuit',
    lengthLabel: '2.1 km',
    soloOnly: false,
    description: 'Đường đua GP đầy đủ cua gắt, chicanes và 4 đối thủ AI.',
  },
  practice: {
    id: 'practice',
    name: 'Sân Tập Lái (1 Mình)',
    shortName: 'Tập Luyện',
    lengthLabel: '1.8 km',
    soloOnly: true,
    description: 'Đường rộng rãi 18m chạy một mình, cua mượt để tập ôm cua và phanh.',
  },
  straight_strip: {
    id: 'straight_strip',
    name: 'Đường Thẳng Tốc Độ',
    shortName: 'Đường Thẳng',
    lengthLabel: '5.0 km',
    soloOnly: true,
    description: 'Đường thẳng tắp 5km test max speed, đá số và nghe tiếng pô.',
  },
};

export const TRACK_LIST: TrackId[] = ['gp_circuit', 'practice', 'straight_strip'];

export type ExhaustUpgrade =
  | 'stock'
  | 'akrapovic'
  | 'termignoni'
  | 'sc_project'
  | 'austin_racing';
export type AeroUpgrade = 'stock' | 'biplane' | 'gp_full';
export type BrakeUpgrade = 'stock' | 'brembo_gold' | 'carbon_ceramic';
export type WheelUpgrade = 'stock' | 'forged_mag' | 'carbon_aero';
export type WindscreenUpgrade =
  | 'clear'
  | 'smoked'
  | 'iridium_blue'
  | 'iridium_gold'
  | 'ruby_red'
  | 'emerald';
export type EcuUpgrade = 'street' | 'track' | 'race_spec';

export type ExhaustRole = 'balanced' | 'low_end' | 'top_end';

export interface ExhaustSpec {
  id: ExhaustUpgrade;
  brand: string;
  label: string;
  role: ExhaustRole;
  roleLabel: string;
  styleTag: string;
  soundTag: string;
  hpDelta: number; // real peak HP gain
  weightSavedKg: number; // kg shaved vs heavy OEM cat box
  powerMultDelta: number;
  lowEndMult: number; // launch & corner-exit torque (nước đề)
  topEndMult: number; // high-RPM pulling power (nước hậu)
  finalDriveScale: number; // gearing stretch unlocked by high-flow exhaust (real vmax!)
  topSpeedDeltaMs: number;
  agilityDelta: number;
  // Acoustic characteristics (long can = deep bassy, short can = high raspy scream)
  cutoffOffset: number;
  midFreqOffset: number;
  volumeMult: number;
  popPitchMult: number;
  popGainMult: number;
  // Multi-stage muffler resonance (keeps exhausts unmistakably distinct at high RPM!)
  hpCutHz: number; // cuts low mud on open short pipes
  bassShelfDb: number; // deep chest-thump warmth (long cans + underseat)
  canResFreq: number; // muffler body formant frequency at idle->high RPM base
  canResHighFreq: number; // muffler formant frequency at redline
  canResQ: number; // sharper Q = more metallic hollow pipe bite
  canResGainDb: number; // resonance peak boost
  lpMaxHz: number; // hard upper acoustic ceiling (OEM muffled vs open AR scream)
  driveAmount: number; // waveshaper rasp intensity
  noiseJetGain: number; // raw turbulent exhaust gas roar at high RPM
  popCount: number; // burst pops on lift-off / downshift
  badgeBg: string;
  badgeFg: string;
}

export const EXHAUST_SPECS: Record<ExhaustUpgrade, ExhaustSpec> = {
  stock: {
    id: 'stock',
    brand: 'OEM',
    label: 'Zin OEM',
    role: 'balanced',
    roleLabel: 'CÂN BẰNG',
    styleTag: 'Tiêu chuẩn · Hãm tua nhẹ',
    soundTag: 'Êm, trầm nhẹ',
    hpDelta: 0,
    weightSavedKg: 0,
    powerMultDelta: 0,
    lowEndMult: 1.0,
    topEndMult: 1.0,
    finalDriveScale: 0.955,
    topSpeedDeltaMs: 0,
    agilityDelta: 0,
    cutoffOffset: -380,
    midFreqOffset: -200,
    volumeMult: 0.78,
    popPitchMult: 0.8,
    popGainMult: 0.35,
    hpCutHz: 45,
    bassShelfDb: 4,
    canResFreq: 260,
    canResHighFreq: 780,
    canResQ: 0.9,
    canResGainDb: 3,
    lpMaxHz: 2100,
    driveAmount: 5,
    noiseJetGain: 0.015,
    popCount: 1,
    badgeBg: '#334155',
    badgeFg: '#e2e8f0',
  },
  termignoni: {
    id: 'termignoni',
    brand: 'TERMIGNONI',
    label: 'Termignoni Đôi',
    role: 'low_end',
    roleLabel: 'THIÊN ĐỀ',
    styleTag: 'Pô đôi Ý · Đề bốc lực',
    soundTag: 'Rền gầm, dày lực',
    hpDelta: 9.0,
    weightSavedKg: 4.9,
    powerMultDelta: 0.09,
    lowEndMult: 1.24,
    topEndMult: 1.03,
    finalDriveScale: 0.975,
    topSpeedDeltaMs: 1.6,
    agilityDelta: 0.025,
    cutoffOffset: -200,
    midFreqOffset: -180,
    volumeMult: 1.1,
    popPitchMult: 0.76,
    popGainMult: 1.25,
    hpCutHz: 42,
    bassShelfDb: 13,
    canResFreq: 280,
    canResHighFreq: 900,
    canResQ: 2.0,
    canResGainDb: 10,
    lpMaxHz: 4200,
    driveAmount: 20,
    noiseJetGain: 0.06,
    popCount: 2,
    badgeBg: '#991b1b',
    badgeFg: '#ffffff',
  },
  sc_project: {
    id: 'sc_project',
    brand: 'SC-PROJECT',
    label: 'SC-Project CR-T',
    role: 'low_end',
    roleLabel: 'SIÊU ĐỀ',
    styleTag: 'Lon ngắn GP · Bứt tốc cực gắt',
    soundTag: 'Ré kim loại MotoGP',
    hpDelta: 10.5,
    weightSavedKg: 6.2,
    powerMultDelta: 0.11,
    lowEndMult: 1.30,
    topEndMult: 1.06,
    finalDriveScale: 0.99,
    topSpeedDeltaMs: 2.8,
    agilityDelta: 0.05,
    cutoffOffset: 980,
    midFreqOffset: 760,
    volumeMult: 1.18,
    popPitchMult: 1.38,
    popGainMult: 1.35,
    hpCutHz: 145,
    bassShelfDb: -3,
    canResFreq: 980,
    canResHighFreq: 2450,
    canResQ: 3.4,
    canResGainDb: 10.5,
    lpMaxHz: 6800,
    driveAmount: 30,
    noiseJetGain: 0.13,
    popCount: 2,
    badgeBg: '#0f172a',
    badgeFg: '#38bdf8',
  },
  akrapovic: {
    id: 'akrapovic',
    brand: 'AKRAPOVIČ',
    label: 'Akra Evo Ti',
    role: 'top_end',
    roleLabel: 'THIÊN HẬU',
    styleTag: 'Full Ti lon dài · Rút hậu sâu',
    soundTag: 'Trầm ấm, rỗng sâu',
    hpDelta: 14.0,
    weightSavedKg: 5.8,
    powerMultDelta: 0.13,
    lowEndMult: 1.07,
    topEndMult: 1.20,
    finalDriveScale: 1.035,
    topSpeedDeltaMs: 5.2,
    agilityDelta: 0.03,
    cutoffOffset: -520,
    midFreqOffset: -360,
    volumeMult: 1.06,
    popPitchMult: 0.68,
    popGainMult: 1.05,
    hpCutHz: 32,
    bassShelfDb: 11,
    canResFreq: 220,
    canResHighFreq: 680,
    canResQ: 2.2,
    canResGainDb: 8.5,
    lpMaxHz: 3400,
    driveAmount: 12,
    noiseJetGain: 0.04,
    popCount: 1,
    badgeBg: '#1e293b',
    badgeFg: '#facc15',
  },
  austin_racing: {
    id: 'austin_racing',
    brand: 'AUSTIN RACING',
    label: 'AR GP1R Inconel',
    role: 'top_end',
    roleLabel: 'SIÊU HẬU',
    styleTag: 'Inconel thoáng · Max speed cao nhất',
    soundTag: 'Thoáng gắt, cực rát',
    hpDelta: 17.5,
    weightSavedKg: 7.4,
    powerMultDelta: 0.17,
    lowEndMult: 1.11,
    topEndMult: 1.29,
    finalDriveScale: 1.07,
    topSpeedDeltaMs: 7.4,
    agilityDelta: 0.06,
    cutoffOffset: 1650,
    midFreqOffset: 1240,
    volumeMult: 1.24,
    popPitchMult: 1.68,
    popGainMult: 1.55,
    hpCutHz: 175,
    bassShelfDb: -4,
    canResFreq: 1180,
    canResHighFreq: 2950,
    canResQ: 3.6,
    canResGainDb: 11,
    lpMaxHz: 9400,
    driveAmount: 38,
    noiseJetGain: 0.19,
    popCount: 3,
    badgeBg: '#b91c1c',
    badgeFg: '#fde047',
  },
};

export const EXHAUST_LIST: ExhaustUpgrade[] = [
  'stock',
  'akrapovic',
  'termignoni',
  'sc_project',
  'austin_racing',
];

export interface WindscreenSpec {
  id: WindscreenUpgrade;
  label: string;
  swatchHex: string;
  colorHex: number;
  opacity: number;
  metalness: number;
  roughness: number;
  emissiveTint: number;
  heightScale: number;
  topSpeedDeltaMs: number;
}

export const WINDSCREEN_SPECS: Record<WindscreenUpgrade, WindscreenSpec> = {
  clear: {
    id: 'clear',
    label: 'Trong suốt',
    swatchHex: '#dbeafe',
    colorHex: 0xdce8f4,
    opacity: 0.34,
    metalness: 0.08,
    roughness: 0.04,
    emissiveTint: 0x000000,
    heightScale: 0.96,
    topSpeedDeltaMs: 0,
  },
  smoked: {
    id: 'smoked',
    label: 'Khói đen',
    swatchHex: '#1e293b',
    colorHex: 0x10161e,
    opacity: 0.64,
    metalness: 0.22,
    roughness: 0.05,
    emissiveTint: 0x000000,
    heightScale: 1.04,
    topSpeedDeltaMs: 0.8,
  },
  iridium_blue: {
    id: 'iridium_blue',
    label: 'Xanh Iridium',
    swatchHex: '#2563eb',
    colorHex: 0x1d4ed8,
    opacity: 0.78,
    metalness: 0.88,
    roughness: 0.06,
    emissiveTint: 0x08215c,
    heightScale: 1.12,
    topSpeedDeltaMs: 1.8,
  },
  iridium_gold: {
    id: 'iridium_gold',
    label: 'Vàng Gold',
    swatchHex: '#eab308',
    colorHex: 0xd99b16,
    opacity: 0.78,
    metalness: 0.92,
    roughness: 0.06,
    emissiveTint: 0x3b2600,
    heightScale: 1.12,
    topSpeedDeltaMs: 1.9,
  },
  ruby_red: {
    id: 'ruby_red',
    label: 'Đỏ Ruby',
    swatchHex: '#dc2626',
    colorHex: 0xc21426,
    opacity: 0.74,
    metalness: 0.82,
    roughness: 0.06,
    emissiveTint: 0x38050b,
    heightScale: 1.1,
    topSpeedDeltaMs: 1.7,
  },
  emerald: {
    id: 'emerald',
    label: 'Lục bảo',
    swatchHex: '#10b981',
    colorHex: 0x059669,
    opacity: 0.74,
    metalness: 0.84,
    roughness: 0.06,
    emissiveTint: 0x033021,
    heightScale: 1.1,
    topSpeedDeltaMs: 1.7,
  },
};

export const WINDSCREEN_LIST: WindscreenUpgrade[] = [
  'clear',
  'smoked',
  'iridium_blue',
  'iridium_gold',
  'ruby_red',
  'emerald',
];

export interface BikeLoadout {
  exhaust: ExhaustUpgrade;
  aero: AeroUpgrade;
  brakes: BrakeUpgrade;
  wheels: WheelUpgrade;
  windscreen: WindscreenUpgrade;
  ecu: EcuUpgrade;
}

export const DEFAULT_LOADOUT: BikeLoadout = {
  exhaust: 'akrapovic',
  aero: 'biplane',
  brakes: 'brembo_gold',
  wheels: 'stock',
  windscreen: 'smoked',
  ecu: 'street',
};

export interface BikePerfStats {
  powerMult: number;
  lowEndMult: number;
  topEndMult: number;
  finalDriveScale: number;
  topSpeedMs: number;
  brakeMult: number;
  gripMult: number;
  agilityMult: number;
  shiftSpeedMult: number;
  hpDelta: number;
  weightSavedKg: number;
  // UI rating bars (0..100)
  powerRating: number;
  launchRating: number;
  speedRating: number;
  brakeRating: number;
  aeroRating: number;
  agilityRating: number;
}

export function computeBikePerfStats(l: BikeLoadout): BikePerfStats {
  const exh = EXHAUST_SPECS[l.exhaust] ?? EXHAUST_SPECS.stock;
  const ws = WINDSCREEN_SPECS[l.windscreen] ?? WINDSCREEN_SPECS.smoked;
  let powerMult = 1.0 + exh.powerMultDelta;
  let lowEndMult = exh.lowEndMult;
  let topEndMult = exh.topEndMult;
  let finalDriveScale = exh.finalDriveScale;
  let topSpeedMs = 82.5 + exh.topSpeedDeltaMs + ws.topSpeedDeltaMs;
  let brakeMult = 1.0;
  let gripMult = 1.0;
  let agilityMult = 1.0 + exh.agilityDelta;
  let shiftSpeedMult = 1.0;
  const hpDelta = exh.hpDelta;
  let weightSavedKg = exh.weightSavedKg;

  if (l.aero === 'biplane') {
    gripMult += 0.05;
  } else if (l.aero === 'gp_full') {
    gripMult += 0.11;
    topSpeedMs -= 0.9;
    finalDriveScale -= 0.01;
    agilityMult += 0.05;
    weightSavedKg += 0.9;
  }

  if (l.brakes === 'brembo_gold') {
    brakeMult += 0.12;
  } else if (l.brakes === 'carbon_ceramic') {
    brakeMult += 0.24;
    agilityMult += 0.04;
    weightSavedKg += 1.6;
  }

  if (l.wheels === 'forged_mag') {
    agilityMult += 0.11;
    powerMult += 0.03;
    lowEndMult += 0.04;
    weightSavedKg += 2.4;
  } else if (l.wheels === 'carbon_aero') {
    agilityMult += 0.19;
    powerMult += 0.05;
    lowEndMult += 0.07;
    topEndMult += 0.04;
    topSpeedMs += 1.4;
    finalDriveScale += 0.012;
    weightSavedKg += 3.9;
  }

  if (l.ecu === 'track') {
    powerMult += 0.07;
    lowEndMult += 0.04;
    topEndMult += 0.08;
    topSpeedMs += 2.4;
    finalDriveScale += 0.025;
    shiftSpeedMult = 0.82;
  } else if (l.ecu === 'race_spec') {
    powerMult += 0.15;
    lowEndMult += 0.08;
    topEndMult += 0.16;
    topSpeedMs += 4.8;
    finalDriveScale += 0.05;
    shiftSpeedMult = 0.65;
  }

  const clampPct = (v: number) => Math.max(15, Math.min(100, Math.round(v)));
  return {
    powerMult,
    lowEndMult,
    topEndMult,
    finalDriveScale,
    topSpeedMs,
    brakeMult,
    gripMult,
    agilityMult,
    shiftSpeedMult,
    hpDelta,
    weightSavedKg,
    powerRating: clampPct(((powerMult - 0.96) / 0.45) * 100),
    launchRating: clampPct(((lowEndMult - 0.92) / 0.52) * 100),
    speedRating: clampPct(((topSpeedMs - 80) / 18) * 100),
    brakeRating: clampPct(((brakeMult - 0.9) / 0.36) * 100),
    aeroRating: clampPct(((gripMult - 0.94) / 0.20) * 100),
    agilityRating: clampPct(((agilityMult - 0.92) / 0.36) * 100),
  };
}

export type LiveryId = 'racing_red' | 'midnight_carbon' | 'electric_blue' | 'matte_emerald';

export interface LiveryConfig {
  id: LiveryId;
  name: string;
  primary: number;
  secondary: number;
  accent: number;
  hex: string;
  accentHex: string;
  suitPrimary: number;
  suitAccent: number;
  wheelRim: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  number: string;
}

export const LIVERIES: Record<LiveryId, LiveryConfig> = {
  racing_red: {
    id: 'racing_red',
    name: 'Racing Red',
    primary: 0xd91c22,
    secondary: 0xf4f5f7,
    accent: 0xffb300,
    hex: '#d91c22',
    accentHex: '#ffb300',
    suitPrimary: 0x1a1c20,
    suitAccent: 0xd91c22,
    wheelRim: 0x181a1f,
    metalness: 0.25,
    roughness: 0.22,
    clearcoat: 1.0,
    number: '01',
  },
  midnight_carbon: {
    id: 'midnight_carbon',
    name: 'Midnight Carbon',
    primary: 0x1c2026,
    secondary: 0x2f3540,
    accent: 0xf59e0b,
    hex: '#1c2026',
    accentHex: '#f59e0b',
    suitPrimary: 0x15181c,
    suitAccent: 0xf59e0b,
    wheelRim: 0xd99b26,
    metalness: 0.45,
    roughness: 0.34,
    clearcoat: 0.85,
    number: '44',
  },
  electric_blue: {
    id: 'electric_blue',
    name: 'Electric Blue',
    primary: 0x0b6ef6,
    secondary: 0xe6eefc,
    accent: 0x00d2ff,
    hex: '#0b6ef6',
    accentHex: '#00d2ff',
    suitPrimary: 0x14223d,
    suitAccent: 0x00d2ff,
    wheelRim: 0x0b6ef6,
    metalness: 0.38,
    roughness: 0.2,
    clearcoat: 1.0,
    number: '27',
  },
  matte_emerald: {
    id: 'matte_emerald',
    name: 'Matte Emerald',
    primary: 0x0d7a52,
    secondary: 0x15221d,
    accent: 0xa3e635,
    hex: '#0d7a52',
    accentHex: '#a3e635',
    suitPrimary: 0x121916,
    suitAccent: 0x22c55e,
    wheelRim: 0x1c2220,
    metalness: 0.2,
    roughness: 0.56,
    clearcoat: 0.18,
    number: '88',
  },
};

export interface WeatherConfig {
  id: WeatherPreset;
  name: string;
  sunElevation: number;
  sunAzimuth: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  skyTop: number;
  skyHorizon: number;
  skyBottom: number;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  cloudTint: number;
  cloudOpacity: number;
  rimIntensity: number;
}

export const WEATHER_PRESETS: Record<WeatherPreset, WeatherConfig> = {
  golden_hour: {
    id: 'golden_hour',
    name: 'Hoàng Hôn',
    sunElevation: 0.42,
    sunAzimuth: 1.25,
    sunColor: 0xffd6ad,
    sunIntensity: 2.75,
    hemiSky: 0x99b8eb,
    hemiGround: 0x6b5c4d,
    hemiIntensity: 1.32,
    fogColor: 0xe3b896,
    fogDensity: 0.00095,
    skyTop: 0x315ca8,
    skyHorizon: 0xf4be8c,
    skyBottom: 0x6e5b4e,
    exposure: 1.06,
    bloomStrength: 0.14,
    bloomThreshold: 1.1,
    cloudTint: 0xffe4c4,
    cloudOpacity: 0.36,
    rimIntensity: 0.85,
  },
  sunny_midday: {
    id: 'sunny_midday',
    name: 'Trời Nắng Sáng',
    sunElevation: 1.02,
    sunAzimuth: 0.78,
    sunColor: 0xfffaf0,
    sunIntensity: 3.15,
    hemiSky: 0xb2d8ff,
    hemiGround: 0x6c7c5b,
    hemiIntensity: 1.62,
    fogColor: 0xcce2f5,
    fogDensity: 0.00065,
    skyTop: 0x2b7de9,
    skyHorizon: 0xd0e6f8,
    skyBottom: 0x768a6b,
    exposure: 1.14,
    bloomStrength: 0.08,
    bloomThreshold: 1.2,
    cloudTint: 0xffffff,
    cloudOpacity: 0.42,
    rimIntensity: 0.68,
  },
  overcast_dusk: {
    id: 'overcast_dusk',
    name: 'Trời Tối (Đèn)',
    sunElevation: 0.18,
    sunAzimuth: -0.9,
    sunColor: 0x9bb4e0,
    sunIntensity: 1.05,
    hemiSky: 0x5c7299,
    hemiGround: 0x2e3440,
    hemiIntensity: 1.18,
    fogColor: 0x3b485e,
    fogDensity: 0.00145,
    skyTop: 0x111a2c,
    skyHorizon: 0x455570,
    skyBottom: 0x1f2530,
    exposure: 1.06,
    bloomStrength: 0.28,
    bloomThreshold: 0.92,
    cloudTint: 0x64758f,
    cloudOpacity: 0.55,
    rimIntensity: 0.9,
  },
};

export interface AssistConfig {
  id: AssistPreset;
  name: string;
  description: string;
  maxLeanDeg: number;
  tcsStrength: number;
  absStrength: number;
  leanStability: number;
  wheelieLimitRad: number;
  lowsideRisk: number;
}

export const ASSIST_PRESETS: Record<AssistPreset, AssistConfig> = {
  arcade: {
    id: 'arcade',
    name: 'Arcade Assist',
    description: 'High grip · Auto-balance · Full TCS & ABS',
    maxLeanDeg: 49,
    tcsStrength: 0.95,
    absStrength: 0.95,
    leanStability: 1.35,
    wheelieLimitRad: 0.08,
    lowsideRisk: 0.0,
  },
  standard: {
    id: 'standard',
    name: 'Standard',
    description: 'Balanced sim · Corner ABS · Mild wheelie',
    maxLeanDeg: 55,
    tcsStrength: 0.65,
    absStrength: 0.72,
    leanStability: 1.0,
    wheelieLimitRad: 0.18,
    lowsideRisk: 0.35,
  },
  pro: {
    id: 'pro',
    name: 'Pro Sim',
    description: '58° lean · Trail braking · Raw throttle',
    maxLeanDeg: 58,
    tcsStrength: 0.2,
    absStrength: 0.25,
    leanStability: 0.78,
    wheelieLimitRad: 0.32,
    lowsideRisk: 1.0,
  },
};

export interface GameSettings {
  mode: GameMode;
  trackId: TrackId;
  weather: WeatherPreset;
  assist: AssistPreset;
  transmission: TransmissionMode;
  bikeModel: BikeModelId;
  livery: LiveryId;
  loadout: BikeLoadout;
  tcsEnabled: boolean;
  absEnabled: boolean;
  launchControlEnabled: boolean;
  showBrakingAssist: boolean;
  motionBlurEnabled: boolean;
}

export type TrackSurface = 'asphalt' | 'rubber' | 'curb' | 'runoff' | 'gravel' | 'grass';

export interface MinimapDot {
  id: string;
  x: number;
  z: number;
  color: string;
  isPlayer: boolean;
  label: string;
}

export interface RaceStanding {
  id: string;
  name: string;
  number: string;
  color: string;
  isPlayer: boolean;
  position: number;
  lap: number;
  totalTime: number;
  bestLap: number | null;
  gap: string;
  finished: boolean;
}

export interface CornerHint {
  active: boolean;
  suggestedGear: number;
  brakingIntensity: number; // 0..1
  direction: 'left' | 'right' | 'straight';
  distanceM: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  trackId: TrackId;
  peakSpeedKmh: number;
  distanceM: number;
  straightRunFinished: boolean;
  transmission: TransmissionMode;
  cameraMode: CameraMode;
  muted: boolean;
  crowdMuted: boolean;
  countdownValue: number; // 5..1 lights on, 0 = GO
  goFlash: boolean;
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  minUpshiftRpm: number;
  shiftRejectedLowRpm: boolean;
  gear: number; // 1..6
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  brakeWear: number; // 0..100 (% worn)
  brakeEfficiency: number; // 85..100 (% remaining bite)
  leanDeg: number; // negative = left, positive = right
  maxLeanDeg: number;
  surface: TrackSurface;
  wheelieDeg: number;
  wheelieLocked: boolean;
  tcsEnabled: boolean;
  launchControlEnabled: boolean;
  tcsActive: boolean;
  absActive: boolean;
  lowsideWarning: boolean;
  isSliding: boolean;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  currentLapTime: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  sectorDelta: number | null;
  sectorIndex: number;
  sectorDeltaTimer: number;
  wrongWay: boolean;
  crashed: boolean;
  crashRespawnIn: number;
  cornerHint: CornerHint;
  minimapDots: MinimapDot[];
  standings: RaceStanding[];
  totalRaceTime: number;
  weatherReport: WeatherReport | null;
  showWeatherBanner: boolean;
  hudToast: string | null;
}

export interface ControlInput {
  throttle: boolean;
  frontBrake: boolean;
  rearBrake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  wheelieUp?: boolean;
  wheelieDown?: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
  steerAmount?: number; // optional analog -1 (left) to +1 (right)
  throttleAmount?: number; // optional analog 0..1
  frontBrakeAmount?: number; // optional analog 0..1
}

export interface TrackMapPoint {
  x: number;
  z: number;
}
