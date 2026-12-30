export type BikeModelId = 'ducati_v4s' | 'yamaha_r1' | 'bmw_s1000rr' | 'honda_cbr1000rrr';
export type EngineArch = 'v4' | 'cp4' | 'shiftcam_i4' | 'screamer_i4';

export interface BikeModelSpec {
  id: BikeModelId;
  brand: string;
  name: string;
  shortName: string;
  engineArch: EngineArch;
  engineLabel: string;
  displacementCc: number;
  horsepower: number; // real manufacturer peak HP
  torqueNm: number; // real manufacturer peak Nm
  torqueRpm: number;
  wetWeightKg: number;
  wheelbaseMm: number;
  redlineRpm: number;
  maxRpm: number;
  minUpshiftRpm: number;
  // Derived authentic handling & physics multipliers
  powerMult: number;
  topSpeedMs: number;
  agilityMult: number; // shorter wheelbase = quicker flick-in
  stabilityMult: number; // longer wheelbase = calmer high-speed stability
  brakeMult: number;
  gripMult: number;
  // Visual identity colors
  primary: number;
  secondary: number;
  accent: number;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  frameColor: number;
  forkColor: number;
  suitPrimary: number;
  suitAccent: number;
  number: string;
  // Short Vietnamese character note
  feelNote: string;
  dashThemeName: string;
}

export const BIKE_MODELS: Record<BikeModelId, BikeModelSpec> = {
  ducati_v4s: {
    id: 'ducati_v4s',
    brand: 'DUCATI',
    name: 'Panigale V4 S',
    shortName: 'Panigale V4 S',
    engineArch: 'v4',
    engineLabel: '1,103cc 90° V4 Desmo',
    displacementCc: 1103,
    horsepower: 216,
    torqueNm: 123.6,
    torqueRpm: 9500,
    wetWeightKg: 187,
    wheelbaseMm: 1485,
    redlineRpm: 14000,
    maxRpm: 14900,
    minUpshiftRpm: 9600,
    powerMult: 1.07, // highest hp/kg + monster mid-range torque
    topSpeedMs: 91.2, // ~328 km/h
    agilityMult: 0.96, // slightly longer 1485mm wheelbase
    stabilityMult: 1.12, // rock-solid straight-line & heavy braking stability
    brakeMult: 1.06, // Brembo Hypure / Stylema
    gripMult: 1.04,
    primary: 0xcc1116, // Ducati Rosso Corsa
    secondary: 0x1a1c20,
    accent: 0xf4f5f7,
    primaryHex: '#cc1116',
    secondaryHex: '#1a1c20',
    accentHex: '#f4f5f7',
    frameColor: 0x8f96a0,
    forkColor: 0xdca538, // Öhlins Smart EC gold
    suitPrimary: 0x1c191a,
    suitAccent: 0xcc1116,
    number: '01',
    feelNote: 'Mô-men xoắn trung cực mạnh, ổn định tốc độ cao, tiếng V4 rền lực.',
    dashThemeName: '6.9" Panigale V4 Telemetry TFT',
  },
  yamaha_r1: {
    id: 'yamaha_r1',
    brand: 'YAMAHA',
    name: 'YZF-R1',
    shortName: 'YZF-R1',
    engineArch: 'cp4',
    engineLabel: '998cc CP4 Crossplane',
    displacementCc: 998,
    horsepower: 200,
    torqueNm: 113.3,
    torqueRpm: 11500,
    wetWeightKg: 199,
    wheelbaseMm: 1405,
    redlineRpm: 13800,
    maxRpm: 14600,
    minUpshiftRpm: 9800,
    powerMult: 0.97,
    topSpeedMs: 86.8, // ~312 km/h
    agilityMult: 1.12, // ultra-short 1405mm wheelbase!
    stabilityMult: 0.94,
    brakeMult: 1.0,
    gripMult: 1.03,
    primary: 0x0a49d6, // Team Yamaha Racing Blue
    secondary: 0x111827,
    accent: 0x38bdf8,
    primaryHex: '#0a49d6',
    secondaryHex: '#111827',
    accentHex: '#38bdf8',
    frameColor: 0x363b42, // Deltabox dark aluminum
    forkColor: 0xc2a15a, // KYB gold/bronze
    suitPrimary: 0x0f1a33,
    suitAccent: 0x0a49d6,
    number: '20',
    feelNote: 'Chiều dài cơ sở ngắn nhất, ôm cua cực ngọt, tiếng CP4 gầm MotoGP.',
    dashThemeName: 'YZF-R1 Full-Color Track TFT',
  },
  bmw_s1000rr: {
    id: 'bmw_s1000rr',
    brand: 'BMW',
    name: 'S 1000 RR',
    shortName: 'S 1000 RR',
    engineArch: 'shiftcam_i4',
    engineLabel: '999cc ShiftCam I4',
    displacementCc: 999,
    horsepower: 210,
    torqueNm: 113.0,
    torqueRpm: 11000,
    wetWeightKg: 197,
    wheelbaseMm: 1457,
    redlineRpm: 14000,
    maxRpm: 14800,
    minUpshiftRpm: 9800,
    powerMult: 1.03,
    topSpeedMs: 89.6, // ~322 km/h
    agilityMult: 1.02,
    stabilityMult: 1.03,
    brakeMult: 1.04,
    gripMult: 1.05, // large M downforce winglets
    primary: 0xf1f5f9, // M Motorsport Light White
    secondary: 0x0066b1, // BMW M Blue
    accent: 0xe11d2f, // BMW M Red
    primaryHex: '#f1f5f9',
    secondaryHex: '#0066b1',
    accentHex: '#e11d2f',
    frameColor: 0x262a31, // FlexFrame dark alloy
    forkColor: 0x2d3238, // Marzocchi DDC dark legs
    suitPrimary: 0x161c26,
    suitAccent: 0x0066b1,
    number: '54',
    feelNote: 'Cân bằng toàn diện, ShiftCam bốc ở tua giữa, cánh gió bám đường tốt.',
    dashThemeName: '6.5" BMW M Core Track TFT',
  },
  honda_cbr1000rrr: {
    id: 'honda_cbr1000rrr',
    brand: 'HONDA',
    name: 'CBR1000RR-R SP',
    shortName: 'CBR1000RR-R',
    engineArch: 'screamer_i4',
    engineLabel: '1,000cc I4 Screamer',
    displacementCc: 1000,
    horsepower: 215,
    torqueNm: 113.0,
    torqueRpm: 12000,
    wetWeightKg: 201,
    wheelbaseMm: 1455,
    redlineRpm: 14300,
    maxRpm: 15200,
    minUpshiftRpm: 10200,
    powerMult: 1.05,
    topSpeedMs: 90.8, // ~327 km/h
    agilityMult: 1.01,
    stabilityMult: 1.04,
    brakeMult: 1.05,
    gripMult: 1.04,
    primary: 0xd91c22, // HRC Grand Prix Red
    secondary: 0x0c3da3, // HRC Blue
    accent: 0xffffff,
    primaryHex: '#d91c22',
    secondaryHex: '#0c3da3',
    accentHex: '#ffffff',
    frameColor: 0xaab2bd, // silver aluminum twin-spar
    forkColor: 0xdca538, // Öhlins NPX Smart-EC gold
    suitPrimary: 0x151922,
    suitAccent: 0xd91c22,
    number: '93',
    feelNote: 'Hét tua cực cao 15.200 RPM, rút hậu mạnh, cảm giác chính xác kiểu HRC.',
    dashThemeName: '5" HRC Fireblade Track TFT',
  },
};

export const BIKE_MODEL_LIST: BikeModelId[] = [
  'ducati_v4s',
  'yamaha_r1',
  'bmw_s1000rr',
  'honda_cbr1000rrr',
];
