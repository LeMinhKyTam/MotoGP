import * as THREE from 'three';
import { BIKE_MODELS, type BikeModelId, type EngineArch } from './bikes';
import type { CircuitData, TrackQueryResult } from './track';
import {
  ASSIST_PRESETS,
  computeBikePerfStats,
  DEFAULT_LOADOUT,
  type AssistPreset,
  type BikeLoadout,
  type ControlInput,
  type TrackSurface,
  type TransmissionMode,
} from './types';

export const ENGINE_IDLE_RPM = 1750;
export const ENGINE_REDLINE_RPM = 13800;
export const ENGINE_MAX_RPM = 14800;
// Minimum RPM required for manual upshift (matches yellow/amber shift zone)
export const MIN_UPSHIFT_RPM = 9800;

// Effective speed (m/s) per 1000 RPM for each gear (1..6)
// Hits ~115 (1st), ~157 (2nd), ~195 (3rd), ~232 (4th), ~268 (5th), ~315+ (6th) at redline
const GEAR_MS_PER_1000_RPM = [0, 2.26, 3.08, 3.82, 4.54, 5.24, 6.08];

// Torque multiplier by gear (realistic superbike gear leverage — 5th & 6th still pull strongly past 250 km/h!)
const GEAR_ACCEL_MULT = [0, 1.92, 1.50, 1.24, 1.05, 0.90, 0.78];

// Gear-weighted engine braking strength (lower gear = much stronger drag)
const GEAR_ENGINE_BRAKE = [0, 6.4, 5.0, 3.85, 2.9, 2.25, 1.75];

export interface BikePhysicsState {
  id: string;
  name: string;
  isPlayer: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number; // rad (0 = +Z)
  speed: number; // m/s forward speed
  lateralSlip: number; // m/s sideways drift
  leanRad: number; // + = right lean, - = left lean
  leanVel: number; // rad/s
  pitchRad: number; // + = nose dive, - = wheelie/squat
  pitchVel: number;
  wheelieRad: number; // >= 0 front wheel lift
  wheelieVel: number; // rad/s angular velocity of manual/power wheelie
  wheelieLocked: boolean; // true if user tries to wheelie while TCS or Launch Control is ON
  steerVisualRad: number; // handlebar visual angle
  wheelSpinRad: number;
  suspensionY: number;
  rpm: number;
  gear: number; // 1..6
  throttle: number;
  steerSmoothed: number;
  frontBrake: number;
  rearBrake: number;
  brakeWear: number; // 0..1 (0 = fresh, 1 = max worn -> 85% brake efficiency)
  surface: TrackSurface;
  tcsActive: boolean;
  absActive: boolean;
  lowsideWarning: boolean;
  isSliding: boolean;
  slideTimer: number;
  limiterTimer: number;
  shiftCooldown: number;
  redlineHoldTimer: number;
  trackIndex: number;
  trackS: number;
  lap: number; // 1-indexed during race
  startedFromGrid: boolean; // true until bike crosses S/F line for the first time after launch
  maxSReachedInLap: number;
  lapProgress: number; // monotonic total distance for standings
  currentLapTime: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  totalTime: number;
  sectorIndex: number; // 0, 1, 2
  sectorStartTime: number;
  bestSectorTimes: [number | null, number | null, number | null];
  sectorDelta: number | null;
  sectorDeltaTimer: number;
  finished: boolean;
  wrongWay: boolean;
  // Crash & respawn state
  crashed: boolean;
  crashTimer: number; // seconds left in tumble
  crashDuration: number;
  crashSide: number; // +1 right, -1 left
  crashVelX: number;
  crashVelZ: number;
  invulnTimer: number; // brief grace window after respawn
  // Events emitted for particles & audio
  justShiftedUp: boolean;
  justShiftedDown: boolean;
  justShiftRejectedLowRpm: boolean;
  justLiftedOffPop: boolean;
  overRevBraking: boolean;
  scrapingCurb: boolean;
  barrierImpactIntensity: number; // >0 on frame of barrier bump/crash
  barrierImpactHeavy: boolean;
  // AI properties
  aiSkill: number;
  aiBaseLaneOffset: number;
  aiLaneTimer: number;
  aiCurrentLaneOffset: number;
  prevThrottle: number;
  groundNormal: THREE.Vector3;
}

export function createInitialBikeState(
  id: string,
  name: string,
  isPlayer: boolean,
  circuit: CircuitData,
  startS: number,
  startLateral: number,
  aiSkill = 1.0
): BikePhysicsState {
  const wp = circuit.getWorldPosAtSD(startS, startLateral);
  const smp = circuit.sampleAtS(startS);
  const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);

  return {
    id,
    name,
    isPlayer,
    x: wp.x,
    y: wp.y,
    z: wp.z,
    yaw,
    speed: 0,
    lateralSlip: 0,
    leanRad: 0,
    leanVel: 0,
    pitchRad: 0,
    pitchVel: 0,
    wheelieRad: 0,
    wheelieVel: 0,
    wheelieLocked: false,
    steerVisualRad: 0,
    wheelSpinRad: 0,
    suspensionY: 0,
    rpm: ENGINE_IDLE_RPM,
    gear: 1,
    throttle: 0,
    steerSmoothed: 0,
    frontBrake: 0,
    rearBrake: 0,
    brakeWear: 0,
    surface: 'asphalt',
    tcsActive: false,
    absActive: false,
    lowsideWarning: false,
    isSliding: false,
    slideTimer: 0,
    limiterTimer: 0,
    shiftCooldown: 0,
    redlineHoldTimer: 0,
    trackIndex: smp.index,
    trackS: startS,
    lap: 1,
    startedFromGrid: circuit.isClosed && startS > circuit.totalLength * 0.75,
    maxSReachedInLap: 0,
    lapProgress: -(circuit.totalLength - startS),
    currentLapTime: 0,
    bestLapTime: null,
    lastLapTime: null,
    totalTime: 0,
    sectorIndex: 0,
    sectorStartTime: 0,
    bestSectorTimes: [null, null, null],
    sectorDelta: null,
    sectorDeltaTimer: 0,
    finished: false,
    wrongWay: false,
    crashed: false,
    crashTimer: 0,
    crashDuration: 1.9,
    crashSide: 1,
    crashVelX: 0,
    crashVelZ: 0,
    invulnTimer: 0,
    justShiftedUp: false,
    justShiftedDown: false,
    justShiftRejectedLowRpm: false,
    justLiftedOffPop: false,
    overRevBraking: false,
    scrapingCurb: false,
    barrierImpactIntensity: 0,
    barrierImpactHeavy: false,
    aiSkill,
    aiBaseLaneOffset: startLateral,
    aiLaneTimer: 5.0 + Math.random() * 4.5,
    aiCurrentLaneOffset: startLateral,
    prevThrottle: 0,
    groundNormal: smp.normal.clone(),
  };
}

function getSurfaceGrip(surface: TrackSurface): { grip: number; drag: number; rumbleAmp: number } {
  switch (surface) {
    case 'rubber':
      return { grip: 1.24, drag: 0.0, rumbleAmp: 0.0 };
    case 'asphalt':
      return { grip: 1.18, drag: 0.0, rumbleAmp: 0.0 };
    case 'curb':
      return { grip: 0.94, drag: 0.02, rumbleAmp: 0.022 };
    case 'runoff':
      return { grip: 0.96, drag: 0.015, rumbleAmp: 0.004 };
    case 'gravel':
      return { grip: 0.50, drag: 1.55, rumbleAmp: 0.036 };
    case 'grass':
      return { grip: 0.58, drag: 0.95, rumbleAmp: 0.028 };
  }
}

// Distinct torque curve shaped by engine architecture (stays strong through high RPM so gears 4-6 scream right to redline!)
function getEngineTorqueCurve(rpm: number, maxRpm: number, arch: EngineArch): number {
  const n = rpm / maxRpm;
  if (arch === 'v4') {
    // Ducati 90° V4: monster mid-range punch, strong top-end carry all the way to redline
    if (n < 0.25) return 0.56 + n * 1.1;
    if (n < 0.78) return 0.86 + Math.sin(((n - 0.25) / 0.53) * Math.PI) * 0.20;
    return Math.max(0.76, 0.98 - (n - 0.78) * 0.88);
  }
  if (arch === 'cp4') {
    // Yamaha CP4: linear MotoGP drive right up to 14,200+ RPM redline
    if (n < 0.25) return 0.52 + n * 1.05;
    if (n < 0.84) return 0.82 + Math.sin(((n - 0.25) / 0.59) * Math.PI) * 0.18;
    return Math.max(0.74, 0.96 - (n - 0.84) * 1.05);
  }
  if (arch === 'shiftcam_i4') {
    // BMW ShiftCam I4: big cam kick above ~9,000 RPM carries fiercely to redline
    const camKick = n > 0.61 ? 0.10 : 0.0;
    if (n < 0.25) return 0.48 + n * 1.1;
    if (n < 0.88) return 0.74 + (n - 0.25) * 0.30 + camKick;
    return Math.max(0.78, 1.0 - (n - 0.88) * 1.15);
  }
  // screamer_i4 (Honda Fireblade SP): builds fiercely all the way to peak 14,500+ RPM!
  if (n < 0.30) return 0.44 + n * 0.95;
  if (n < 0.93) return 0.70 + Math.pow((n - 0.30) / 0.63, 0.78) * 0.36;
  return Math.max(0.80, 1.04 - (n - 0.93) * 1.55);
}

function wrapAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function stepBikePhysics(
  bike: BikePhysicsState,
  input: ControlInput,
  circuit: CircuitData,
  dt: number,
  options: {
    assist: AssistPreset;
    transmission: TransmissionMode;
    tcsEnabled: boolean;
    absEnabled: boolean;
    launchControlEnabled?: boolean;
    raceStarted: boolean;
    totalLaps: number;
    bikeModel?: BikeModelId;
    loadout?: BikeLoadout;
    otherBikes?: BikePhysicsState[];
  }
): TrackQueryResult {
  bike.justShiftedUp = false;
  bike.justShiftedDown = false;
  bike.justShiftRejectedLowRpm = false;
  bike.justLiftedOffPop = false;
  bike.overRevBraking = false;
  bike.scrapingCurb = false;
  bike.barrierImpactIntensity = 0;
  bike.barrierImpactHeavy = false;

  if (bike.sectorDeltaTimer > 0) {
    bike.sectorDeltaTimer = Math.max(0, bike.sectorDeltaTimer - dt);
  }
  if (bike.invulnTimer > 0) {
    bike.invulnTimer = Math.max(0, bike.invulnTimer - dt);
  }

  const assistCfg = ASSIST_PRESETS[options.assist];
  const modelSpec = BIKE_MODELS[options.bikeModel ?? 'ducati_v4s'];
  const perf = computeBikePerfStats(options.loadout ?? DEFAULT_LOADOUT);
  const maxLeanRad = THREE.MathUtils.degToRad(assistCfg.maxLeanDeg);
  const effectiveMaxRpm = modelSpec.maxRpm;
  const effectiveRedlineRpm = modelSpec.redlineRpm;
  const effectiveMinUpshiftRpm = modelSpec.minUpshiftRpm;

  // Decay shift cooldown
  if (bike.shiftCooldown > 0) bike.shiftCooldown -= dt;

  // Before lights out, allow free revving in neutral/clutch on the grid
  if (!options.raceStarted) {
    const targetThrottle = input.throttle ? 1 : 0;
    bike.throttle = THREE.MathUtils.damp(bike.throttle, targetThrottle, 12, dt);
    const targetRpm = ENGINE_IDLE_RPM + bike.throttle * 11200;
    bike.rpm = THREE.MathUtils.damp(bike.rpm, targetRpm, bike.throttle > 0.2 ? 9 : 5, dt);
    bike.frontBrake = input.frontBrake ? 1 : 0;
    bike.rearBrake = input.rearBrake ? 1 : 0;
    bike.suspensionY = Math.sin(performance.now() * 0.03) * 0.002;
    return circuit.queryAt(bike.x, bike.z, bike.trackIndex);
  }

  // --- High-speed crash tumble & automatic nearby track respawn ---
  if (bike.crashed) {
    bike.crashTimer -= dt;
    bike.currentLapTime += dt;
    bike.totalTime += dt;
    bike.throttle = 0;
    bike.frontBrake = 0;
    bike.rearBrake = 0;
    bike.rpm = THREE.MathUtils.damp(bike.rpm, ENGINE_IDLE_RPM, 8, dt);

    // Slide & decelerate naturally along crash velocity
    bike.x += bike.crashVelX * dt;
    bike.z += bike.crashVelZ * dt;
    const dampFactor = Math.exp(-3.4 * dt);
    bike.crashVelX *= dampFactor;
    bike.crashVelZ *= dampFactor;
    bike.speed = Math.hypot(bike.crashVelX, bike.crashVelZ);
    bike.yaw += bike.crashSide * bike.speed * 0.08 * dt;
    bike.leanRad = THREE.MathUtils.damp(bike.leanRad, bike.crashSide * 1.45, 7, dt);

    // Keep tumbling bike inside the barrier envelope & grounded on spline height
    const cq = circuit.queryAt(bike.x, bike.z, bike.trackIndex);
    bike.trackIndex = cq.index;
    bike.y = cq.groundY;
    bike.surface = cq.surface;
    bike.groundNormal.copy(cq.normal);
    if (Math.abs(cq.lateral) > cq.barrierLimit - 0.5) {
      const sign = Math.sign(cq.lateral);
      const excess = Math.abs(cq.lateral) - (cq.barrierLimit - 0.5);
      bike.x -= cq.right.x * sign * excess;
      bike.z -= cq.right.z * sign * excess;
      const vn = bike.crashVelX * cq.right.x * sign + bike.crashVelZ * cq.right.z * sign;
      if (vn > 0) {
        bike.crashVelX -= cq.right.x * sign * vn * 1.35;
        bike.crashVelZ -= cq.right.z * sign * vn * 1.35;
      }
    }

    // Respawn cleanly inside the track at the nearest safe point once tumble ends
    if (bike.crashTimer <= 0) {
      const safeLat = THREE.MathUtils.clamp(cq.idealOffset * 0.35, -circuit.roadHalfWidth * 0.4, circuit.roadHalfWidth * 0.4);
      const wp = circuit.getWorldPosAtSD(cq.s, safeLat);
      bike.x = wp.x;
      bike.y = wp.y;
      bike.z = wp.z;
      bike.yaw = Math.atan2(cq.tangent.x, cq.tangent.z);
      bike.speed = 6.5; // gentle rolling restart so player never stalls awkwardly
      bike.lateralSlip = 0;
      bike.leanRad = 0;
      bike.leanVel = 0;
      bike.pitchRad = 0;
      bike.pitchVel = 0;
      bike.wheelieRad = 0;
      bike.wheelieVel = 0;
      bike.wheelieLocked = false;
      bike.gear = 1;
      bike.crashed = false;
      bike.isSliding = false;
      bike.slideTimer = 0;
      bike.crashVelX = 0;
      bike.crashVelZ = 0;
      bike.invulnTimer = 2.0;
    }

    return cq;
  }

  // Track query at current pos
  const query = circuit.queryAt(bike.x, bike.z, bike.trackIndex);
  bike.trackIndex = query.index;
  bike.surface = query.surface;
  bike.groundNormal.copy(query.normal);

  // Smooth input ramps (supports optional analog values for smooth AI)
  const rawThrottle = input.throttleAmount !== undefined ? input.throttleAmount : input.throttle ? 1 : 0;
  const rawFrontBrake = input.frontBrakeAmount !== undefined ? input.frontBrakeAmount : input.frontBrake ? 1 : 0;
  const rawRearBrake = input.rearBrake ? 1 : 0;
  const rawSteerInput =
    input.steerAmount !== undefined
      ? THREE.MathUtils.clamp(input.steerAmount, -1, 1)
      : (input.steerRight ? 1 : 0) - (input.steerLeft ? 1 : 0); // +1 right, -1 left

  // Smooth steering ramp prevents violent instant whips when tapping A/D on keyboard!
  const steerLambda = rawSteerInput === 0 ? 5.6 : (Math.sign(rawSteerInput) !== Math.sign(bike.steerSmoothed) && Math.abs(bike.steerSmoothed) > 0.1 ? 4.4 : 5.2);
  bike.steerSmoothed = THREE.MathUtils.damp(bike.steerSmoothed, rawSteerInput, steerLambda, dt);
  const steerInput = input.steerAmount !== undefined ? rawSteerInput : bike.steerSmoothed;

  // Detect throttle lift-off for unmistakable dedicated exhaust backfire bursts ("pặc pặc pặc pặc"!)
  if (bike.prevThrottle > 0.45 && rawThrottle < 0.24 && bike.rpm > 5200 && bike.speed > 5) {
    bike.justLiftedOffPop = true;
  }
  bike.prevThrottle = rawThrottle;

  bike.throttle = THREE.MathUtils.damp(bike.throttle, rawThrottle, 10, dt);
  bike.frontBrake = THREE.MathUtils.damp(bike.frontBrake, rawFrontBrake, 12, dt);
  bike.rearBrake = THREE.MathUtils.damp(bike.rearBrake, rawRearBrake, 14, dt);

  // --- Lowside slide recovery ---
  if (bike.slideTimer > 0) {
    bike.slideTimer = Math.max(0, bike.slideTimer - dt);
    bike.isSliding = true;
    bike.throttle *= 0.25;
    if (bike.slideTimer === 0) bike.isSliding = false;
  }

  // --- Transmission (ratios scale with bike model AND exhaust/ECU/wheel loadout so upgrades unlock real vmax!) ---
  const modelRatioScale = Math.max(0.95, Math.min(1.06, modelSpec.topSpeedMs / 89.2));
  const upgradeRatioScale = Math.max(0.96, Math.min(1.16, perf.finalDriveScale));
  const gearRatioScale = modelRatioScale * upgradeRatioScale;
  const wheelRpmForGear = (g: number) =>
    Math.max(ENGINE_IDLE_RPM, (bike.speed / (GEAR_MS_PER_1000_RPM[g] * gearRatioScale)) * 1000);

  if (bike.isPlayer && (input.shiftUpPressed || input.shiftDownPressed) && bike.shiftCooldown <= 0) {
    // Manual shift override: upshift requires reaching yellow/amber RPM band (>= effectiveMinUpshiftRpm)
    if (input.shiftUpPressed && bike.gear < 6) {
      if (bike.rpm >= effectiveMinUpshiftRpm) {
        bike.gear++;
        bike.shiftCooldown = 0.07 * perf.shiftSpeedMult;
        bike.redlineHoldTimer = 0;
        bike.justShiftedUp = true;
      } else {
        bike.shiftCooldown = 0.08;
        bike.justShiftRejectedLowRpm = true;
      }
    } else if (input.shiftDownPressed && bike.gear > 1) {
      bike.gear--;
      bike.shiftCooldown = 0.07 * perf.shiftSpeedMult;
      bike.redlineHoldTimer = 0;
      bike.justShiftedDown = true;
      // Dropping a gear at high speed kicks an aggressive exhaust pop
      if (wheelRpmForGear(bike.gear) > 10500) {
        bike.justLiftedOffPop = true;
      }
    }
  } else if (options.transmission === 'auto' || !bike.isPlayer) {
    // Race-tuned automatic transmission: screams on redline for ~0.42s before snapping up!
    const currRpm = wheelRpmForGear(bike.gear);
    const prevGearRpm = bike.gear > 1 ? wheelRpmForGear(bike.gear - 1) : 99999;
    const isBraking = bike.frontBrake > 0.12 || bike.rearBrake > 0.12;
    const isDecel = isBraking || bike.throttle < 0.2;

    if (bike.gear < 6 && bike.throttle > 0.3 && Math.max(currRpm, bike.rpm) >= effectiveRedlineRpm) {
      bike.redlineHoldTimer += dt;
    } else {
      bike.redlineHoldTimer = Math.max(0, bike.redlineHoldTimer - dt * 3.5);
    }

    if (bike.shiftCooldown <= 0) {
      const holdDone = bike.redlineHoldTimer >= (bike.isPlayer ? 0.44 : 0.28);
      const forcedOverRev = currRpm >= effectiveMaxRpm + 260;
      if (bike.gear < 6 && bike.throttle > 0.3 && (holdDone || forcedOverRev)) {
        bike.gear++;
        bike.shiftCooldown = 0.18;
        bike.redlineHoldTimer = 0;
        bike.justShiftedUp = true;
      } else if (bike.gear > 1 && bike.speed > 4) {
        // Under braking: drop down eagerly as soon as lower gear stays safely below 12,450 RPM (unchanged)
        const shouldDownshiftBrake = isBraking && prevGearRpm <= 12450;
        // Coasting off-throttle (no braking): downshift ~10% earlier (10,600 -> 11,660 RPM) for stronger re-acceleration!
        const shouldDownshiftCoast = isDecel && !isBraking && prevGearRpm <= 11660;
        const shouldDownshiftLug = currRpm < 6800;

        if (shouldDownshiftBrake || shouldDownshiftCoast || shouldDownshiftLug) {
          bike.gear--;
          bike.shiftCooldown = isBraking ? 0.13 : 0.18;
          bike.redlineHoldTimer = 0;
          bike.justShiftedDown = true;
        }
      }
    }
  }

  // Engine RPM coupling (unclamped wheel RPM used for realistic over-rev engine braking!)
  const rawWheelRpm = wheelRpmForGear(bike.gear);
  const targetRpm = Math.max(ENGINE_IDLE_RPM + bike.throttle * 1800, rawWheelRpm);
  const rpmLambda = bike.justShiftedDown ? 30 : 18;
  bike.rpm = THREE.MathUtils.damp(bike.rpm, Math.min(effectiveMaxRpm, targetRpm), rpmLambda, dt);

  // Rev limiter bounce (softer cut while holding redline so audio screams & speed keeps nudging up!)
  let limiterCut = 1.0;
  if (bike.rpm >= effectiveMaxRpm - 180 && bike.throttle > 0.3) {
    bike.limiterTimer += dt;
    if (Math.sin(bike.limiterTimer * 56) > 0.15) {
      limiterCut = 0.48;
    }
  }

  // --- Surface grip & natural weighted lean physics (eliminates dizzy instant side-snapping!) ---
  const surf = getSurfaceGrip(bike.surface);
  const absLean = Math.abs(bike.leanRad);
  const leanFrac = Math.min(1, absLean / maxLeanRad);
  const speedNorm = THREE.MathUtils.clamp(bike.speed / 72, 0, 1);

  const maxAllowedLean = bike.speed < 2.2 ? 0.1 : maxLeanRad;
  // Natural superbike roll inertia scaled by real wheelbase agility/stability
  const flippingDirection = steerInput !== 0 && bike.leanRad !== 0 && Math.sign(steerInput) !== Math.sign(bike.leanRad);
  const flipBoost = flippingDirection ? 1.12 : 1.0;
  const leanResponse = THREE.MathUtils.lerp(4.6, 3.3, speedNorm) * assistCfg.leanStability * modelSpec.agilityMult * flipBoost * perf.agilityMult;
  const targetLean = steerInput * maxAllowedLean * (bike.isSliding ? 1.04 : 1.0);

  // Second-order spring damping tuned for smooth, weighty, planted cornering transitions
  const leanErr = targetLean - bike.leanRad;
  const stiffness = leanResponse * leanResponse * 1.42;
  const damping = 2.0 * leanResponse * 1.24;
  bike.leanVel += (leanErr * stiffness - bike.leanVel * damping) * dt;
  bike.leanRad = THREE.MathUtils.clamp(bike.leanRad + bike.leanVel * dt, -maxLeanRad * 1.04, maxLeanRad * 1.04);

  // Counter-steering visual feel: brief gentle opposite bar flick when initiating lean
  const desiredSteer = -THREE.MathUtils.clamp(bike.leanVel * 0.14, -0.22, 0.22) + (bike.speed < 12 ? -steerInput * 0.2 : 0);
  bike.steerVisualRad = THREE.MathUtils.damp(bike.steerVisualRad, desiredSteer, 12, dt);

  // --- Longitudinal Forces: Brand Engine Torque + Exhaust Band (Thiên Đề vs Thiên Hậu) + Front/Rear Brake + Aero ---
  const torque = getEngineTorqueCurve(bike.rpm, effectiveMaxRpm, modelSpec.engineArch);
  const gearMult = GEAR_ACCEL_MULT[bike.gear];
  // Blend launch/mid-range torque (lowEndMult) in gears 1-3 -> top-end flow (topEndMult) in gears 4-6 & high RPM
  const gearBlend = THREE.MathUtils.clamp((bike.gear - 1.4) / 3.8, 0, 1);
  const rpmBlend = THREE.MathUtils.clamp((bike.rpm - 7200) / 6200, 0, 1);
  const topEndWeight = THREE.MathUtils.clamp(gearBlend * 0.68 + rpmBlend * 0.32, 0, 1);
  const exhaustBandMult = THREE.MathUtils.lerp(perf.lowEndMult, perf.topEndMult, topEndWeight);
  let driveAccel = bike.throttle * torque * gearMult * 8.4 * modelSpec.powerMult * exhaustBandMult * limiterCut;

  // TCS modulation when leaning hard or on low-grip surfaces
  bike.tcsActive = false;
  const effectiveGrip = surf.grip * modelSpec.gripMult * perf.gripMult;
  const tractionBudget = effectiveGrip * 10.6 * (1.0 - leanFrac * 0.42);
  if (driveAccel > tractionBudget) {
    if (options.tcsEnabled && assistCfg.tcsStrength > 0.1) {
      driveAccel = THREE.MathUtils.lerp(driveAccel, tractionBudget * 0.98, assistCfg.tcsStrength);
      if (bike.throttle > 0.4 && bike.speed > 6) bike.tcsActive = true;
    } else {
      bike.lateralSlip += Math.sign(bike.leanRad || 1) * (driveAccel - tractionBudget) * 0.18 * dt;
    }
  }

  bike.absActive = false;
  bike.lowsideWarning = false;

  // Brake pad wear: accumulates under braking & slightly lowers bite down to a 85% floor (max -15%!)
  const brakeWearEff = 1.0 - bike.brakeWear * 0.15;
  const frontBrakeBase =
    bike.frontBrake * 15.2 * modelSpec.brakeMult * perf.brakeMult * brakeWearEff * (1.0 - leanFrac * 0.22);
  const rearBrakeBase =
    bike.rearBrake * 5.8 * Math.sqrt(modelSpec.brakeMult * perf.brakeMult) * brakeWearEff;

  // Check combined friction circle under heavy corner braking
  const combinedBrake = frontBrakeBase + rearBrakeBase * 0.65;
  const brakeGripLimit = effectiveGrip * 11.4 * Math.sqrt(Math.max(0.18, 1.0 - leanFrac * leanFrac * 0.72));

  let appliedFrontBrake = frontBrakeBase;
  let appliedRearBrake = rearBrakeBase;
  let widenFactor = 0;

  if (combinedBrake > brakeGripLimit && bike.speed > 8) {
    if (options.absEnabled && assistCfg.absStrength > 0.15) {
      const scale = brakeGripLimit / combinedBrake;
      appliedFrontBrake *= THREE.MathUtils.lerp(1, scale, assistCfg.absStrength);
      appliedRearBrake *= THREE.MathUtils.lerp(1, scale, assistCfg.absStrength);
      bike.absActive = true;
    }
    if (bike.frontBrake > 0.6 && absLean > 0.62) {
      bike.lowsideWarning = true;
      // Front braking while deeply leaned gently resists lean without throwing the rider completely wide
      widenFactor = bike.frontBrake * leanFrac * 0.30;
      bike.leanVel -= Math.sign(bike.leanRad) * widenFactor * 1.9 * dt;
      // In Pro Sim, extreme over-braking while leaned risks a brief lowside slide
      if (assistCfg.lowsideRisk > 0.5 && bike.frontBrake > 0.88 && absLean > 0.86 && bike.slideTimer <= 0) {
        bike.slideTimer = 0.6;
        bike.lateralSlip += Math.sign(bike.leanRad) * 3.4;
      }
    }
  }

  // Accumulate realistic brake wear when braking at speed (more heat/force = faster wear)
  if ((appliedFrontBrake > 0.2 || appliedRearBrake > 0.2) && bike.speed > 4) {
    const heatLoad = (appliedFrontBrake + appliedRearBrake * 0.6) * (0.28 + bike.speed / 58);
    bike.brakeWear = Math.min(1, bike.brakeWear + heatLoad * 0.00048 * dt);
  }

  // Aerodynamic drag (~v^2) calibrated so top-end exhausts (Akra/AR) genuinely stretch past stock vmax!
  const aeroDrag = 0.00053 * bike.speed * bike.speed;
  const gearEbBase = GEAR_ENGINE_BRAKE[bike.gear];
  const rpmRatio = Math.min(1.65, rawWheelRpm / effectiveRedlineRpm);
  let overRevDrag = 0;
  if (rawWheelRpm > effectiveRedlineRpm + 250 && bike.speed > 6 && (bike.gear < 6 || bike.throttle < 0.6)) {
    const excessRatio = (rawWheelRpm - effectiveRedlineRpm) / 2800;
    overRevDrag = excessRatio * excessRatio * gearEbBase * 2.4;
    bike.overRevBraking = true;
    // Slight rear-tire chatter/hop when slamming into too low a gear at high speed
    bike.lateralSlip += Math.sin(performance.now() * 0.09) * Math.min(1.8, excessRatio * 1.4) * dt * 10;
  }
  // ZERO parasitic engine braking at 100% wide-open throttle!
  const engineBrake =
    Math.max(0, 1 - bike.throttle * 1.15) * rpmRatio * gearEbBase + overRevDrag;
  const slopeGravity = -query.tangent.y * 5.2; // uphill slows slightly, downhill speeds up

  const netAccel =
    driveAccel - appliedFrontBrake - appliedRearBrake - aeroDrag - engineBrake - surf.drag * (0.4 + bike.speed * 0.18) + slopeGravity;

  // Match GaragePanel formula so real in-game top speed obeys exhaust + windscreen + aero + ECU upgrades!
  const effectiveTopSpeed = perf.topSpeedMs * (modelSpec.topSpeedMs / 86.2);
  bike.speed = Math.max(0, bike.speed + netAccel * dt);
  if (bike.speed > effectiveTopSpeed) bike.speed = effectiveTopSpeed;

  // --- Cornering Yaw Rate (Agile Superbike Geometry + Rear Trail Brake Tightening + Wheelie Authority Loss) ---
  const effectiveLean = bike.leanRad;
  const absTan = Math.abs(Math.tan(effectiveLean * 0.96));
  // Rear brake subtly tightens/stabilizes mid-corner line (trail braking!)
  const trailTighten = 1.0 + bike.rearBrake * (absLean > 0.2 ? 0.22 : 0.0);
  const frontWiden = 1.0 - widenFactor * 0.32;
  const gripCornerScale = Math.min(1.18, effectiveGrip / 1.08);
  const lowSpeedScale = Math.min(1, bike.speed / 5.5);
  // Lifting the front tire reduces steering turn-in authority!
  const wheelieSteerFactor = 1.0 - THREE.MathUtils.clamp(bike.wheelieRad / 0.85, 0, 0.72);
  // Crisp, authoritative cornering G-force so hairpins and S-curves feel razor-sharp
  const latAccel = Math.min(20.5 * gripCornerScale, 9.81 * absTan * 1.48) * trailTighten * frontWiden * wheelieSteerFactor;
  const yawRate = bike.speed > 1.0 ? (latAccel / Math.max(bike.speed, 8.2)) * lowSpeedScale : 0;

  // Turning right decreases yaw (matches right-handed track convention)
  bike.yaw -= Math.sign(effectiveLean) * yawRate * dt;

  // --- Weight Transfer, Dive, Squat & Full Wheelie Physics ---
  // Front braking pitches nose DOWN (+pitchRad); acceleration pitches nose UP (-pitchRad)
  let targetPitch = (appliedFrontBrake * 0.0115 + appliedRearBrake * 0.0025) - driveAccel * 0.0085;
  targetPitch = THREE.MathUtils.clamp(targetPitch, -0.14, 0.14);

  const launchControlOn = options.launchControlEnabled ?? true;
  const canManualWheelie = !options.tcsEnabled && !launchControlOn;
  const wantWheelieUp = Boolean(input.wheelieUp);
  const wantWheelieDown = Boolean(input.wheelieDown);
  bike.wheelieLocked = bike.isPlayer && wantWheelieUp && !canManualWheelie;

  if (canManualWheelie && bike.isPlayer) {
    // Authentic rotational wheelie dynamics with balance point, gravity, throttle lift & loop-out!
    const balanceAngle = 0.80; // ~46° balance point
    const loopOutAngle = 1.08; // ~62° loop-out crash!
    const isBrakingNow = bike.frontBrake > 0.1 || bike.rearBrake > 0.1;

    // Gravity torque: pulls nose down below balance point, gently tips backward PAST balance point!
    let angularAccel = -4.2 * Math.sin(balanceAngle - bike.wheelieRad);

    // Engine drive torque lifts front (strongest in lower gears, still possible up to gear 4 with manual pull!)
    const gearLiftScale = bike.gear === 1 ? 1.0 : bike.gear === 2 ? 0.82 : bike.gear === 3 ? 0.62 : bike.gear === 4 ? 0.42 : 0.2;
    const uprightFactor = Math.max(0, 1.0 - absLean / 0.56);
    if (bike.speed > 5 && surf.grip > 0.85 && !bike.isSliding && !isBrakingNow) {
      const powerLift = Math.max(0, driveAccel - 7.5) * 0.28 * gearLiftScale * uprightFactor;
      angularAccel += powerLift;
      if (wantWheelieUp) {
        // Rider actively pulls handlebars back & shifts weight rearward to hoist the front wheel!
        const speedWindow = THREE.MathUtils.clamp((bike.speed - 4) / 14, 0.35, 1.0);
        const pullThrottleBoost = 0.45 + bike.throttle * 0.95;
        angularAccel += 5.4 * pullThrottleBoost * speedWindow * uprightFactor;
      }
    }

    // Active nose-down control ('G' key) or braking slams front wheel down cleanly
    if (wantWheelieDown) {
      angularAccel -= 7.8;
    }
    if (isBrakingNow) {
      angularAccel -= 6.5 * Math.max(bike.frontBrake, bike.rearBrake);
    }

    // Angular damping keeps wheelie buttery controllable around the balance point
    const damp = wantWheelieUp || bike.wheelieRad > 0.08 ? 2.6 : 4.2;
    bike.wheelieVel += (angularAccel - bike.wheelieVel * damp) * dt;
    bike.wheelieRad += bike.wheelieVel * dt;

    // Ground contact on landing (fork compression + mild speed scrub if slammed down!)
    if (bike.wheelieRad <= 0) {
      if (bike.wheelieVel < -1.15) {
        const impact = Math.min(1, (-bike.wheelieVel - 1.0) / 2.8);
        bike.pitchVel += impact * 2.4; // fork dives on touchdown!
        bike.suspensionY -= impact * 0.025;
        bike.speed = Math.max(0, bike.speed - impact * 1.4);
      }
      bike.wheelieRad = 0;
      bike.wheelieVel = 0;
    }

    // Loop-out crash if pulled too far past the balance point!
    if (bike.wheelieRad > loopOutAngle && bike.invulnTimer <= 0) {
      bike.crashed = true;
      bike.crashDuration = 1.9;
      bike.crashTimer = 1.9;
      bike.crashSide = Math.random() < 0.5 ? -1 : 1;
      bike.crashVelX = Math.sin(bike.yaw) * bike.speed * 0.72;
      bike.crashVelZ = Math.cos(bike.yaw) * bike.speed * 0.72;
      bike.wheelieRad = 0;
      bike.wheelieVel = 0;
      bike.barrierImpactIntensity = 0.9;
      bike.barrierImpactHeavy = true;
    }
  } else {
    // TCS or Launch Control ON: electronic anti-wheelie keeps front planted (only slight mild lift on arcade/standard/pro)
    let targetWheelie = 0;
    if (
      !launchControlOn &&
      bike.gear <= 2 &&
      bike.throttle > 0.8 &&
      absLean < 0.28 &&
      bike.speed > 9 &&
      bike.speed < 48 &&
      surf.grip > 0.95 &&
      !bike.isSliding
    ) {
      const excessLift = (driveAccel - 8.2) * 0.032;
      if (excessLift > 0) {
        targetWheelie = Math.min(assistCfg.wheelieLimitRad, excessLift);
      }
    }
    const dropLambda = wantWheelieDown ? 14 : targetWheelie > bike.wheelieRad ? 5.2 : 7.5;
    bike.wheelieRad = THREE.MathUtils.damp(bike.wheelieRad, wantWheelieDown ? 0 : targetWheelie, dropLambda, dt);
    bike.wheelieVel = 0;
  }

  const pitchTarget = targetPitch - bike.wheelieRad;
  bike.pitchVel += ((pitchTarget - bike.pitchRad) * 65 - bike.pitchVel * 11) * dt;
  bike.pitchRad += bike.pitchVel * dt;

  // --- Integrate World Position ---
  const fx = Math.sin(bike.yaw);
  const fz = Math.cos(bike.yaw);
  const rx = -Math.cos(bike.yaw);
  const rz = Math.sin(bike.yaw);

  bike.lateralSlip = THREE.MathUtils.damp(bike.lateralSlip, 0, surf.grip > 0.9 ? 6.5 : 2.8, dt);

  bike.x += (fx * bike.speed + rx * bike.lateralSlip) * dt;
  bike.z += (fz * bike.speed + rz * bike.lateralSlip) * dt;

  // Wheel rotation
  bike.wheelSpinRad += (bike.speed / 0.31) * dt;

  // Suspension rumble feedback on curbs / gravel / grass
  const rumblePhase = bike.wheelSpinRad * 2.4;
  bike.suspensionY =
    surf.rumbleAmp > 0 && bike.speed > 4
      ? Math.sin(rumblePhase) * surf.rumbleAmp
      : THREE.MathUtils.damp(bike.suspensionY, 0, 12, dt);

  // Knee / peg scrape spark trigger at extreme lean!
  if (absLean > THREE.MathUtils.degToRad(49) && bike.speed > 18 && (bike.surface === 'curb' || bike.surface === 'asphalt' || bike.surface === 'rubber')) {
    bike.scrapingCurb = true;
  }

  // --- Bike-to-Bike Collision (Realistic Momentum Push on Bumps; Crash Only on Violent Closing Impacts) ---
  if (options.otherBikes && bike.invulnTimer <= 0) {
    for (const other of options.otherBikes) {
      if (other.id === bike.id || other.crashed || other.invulnTimer > 0) continue;
      const dx = bike.x - other.x;
      const dz = bike.z - other.z;
      const d2 = dx * dx + dz * dz;
      const minDist = 1.48;
      if (d2 > 0.0001 && d2 < minDist * minDist) {
        const d = Math.sqrt(d2);
        const nx = dx / d; // points from other -> bike
        const nz = dz / d;
        const overlap = minDist - d;

        // World-space velocities of both riders
        const bvx = fx * bike.speed + rx * bike.lateralSlip;
        const bvz = fz * bike.speed + rz * bike.lateralSlip;
        const ofx = Math.sin(other.yaw);
        const ofz = Math.cos(other.yaw);
        const orx = -Math.cos(other.yaw);
        const orz = Math.sin(other.yaw);
        const ovx = ofx * other.speed + orx * other.lateralSlip;
        const ovz = ofz * other.speed + orz * other.lateralSlip;

        // Relative closing speed along contact normal (>0 = moving toward each other)
        const dvx = bvx - ovx;
        const dvz = bvz - ovz;
        const vClose = -(dvx * nx + dvz * nz);
        const speedGap = Math.abs(bike.speed - other.speed);

        // Only trigger crashes on genuinely VIOLENT closing speed impacts!
        // Bumping someone from behind at matching speed (e.g. both ~120-150 km/h) will NEVER cause a fall.
        const violentCrash =
          vClose >= 15.5 ||
          (speedGap >= 18.5 && Math.max(bike.speed, other.speed) >= 44 && vClose >= 10.5);

        // Separate riders cleanly without snagging
        const push = overlap * 0.58 + (violentCrash ? 0.35 : 0.08);
        bike.x += nx * push;
        bike.z += nz * push;
        other.x -= nx * push;
        other.z -= nz * push;

        if (violentCrash) {
          const triggerRiderCrash = (victim: BikePhysicsState, vx0: number, vz0: number, dirX: number, dirZ: number) => {
            const side = (dirX * (-Math.cos(victim.yaw)) + dirZ * Math.sin(victim.yaw)) >= 0 ? -1 : 1;
            victim.crashed = true;
            victim.crashDuration = 1.85;
            victim.crashTimer = 1.85;
            victim.crashSide = side;
            victim.crashVelX = vx0 * 0.58 + dirX * Math.max(4.5, Math.abs(vClose) * 0.35);
            victim.crashVelZ = vz0 * 0.58 + dirZ * Math.max(4.5, Math.abs(vClose) * 0.35);
            victim.speed = Math.hypot(victim.crashVelX, victim.crashVelZ);
            victim.lateralSlip = 0;
            victim.leanVel = 0;
            victim.barrierImpactIntensity = 1.0;
            victim.barrierImpactHeavy = true;
          };
          triggerRiderCrash(bike, bvx, bvz, nx, nz);
          triggerRiderCrash(other, ovx, ovz, -nx, -nz);
          break;
        } else {
          // Physical push / deflection: if bike hits the rear of `other`, shove `other` forward & aside naturally!
          const bikeIsBehind = (other.x - bike.x) * fx + (other.z - bike.z) * fz > 0.35;
          if (vClose > 0.2) {
            const impulse = Math.min(4.8, vClose * 0.55 + 0.6);
            if (bikeIsBehind) {
              // Rear-end nudge: front rider gets pushed forward cleanly, rear rider slows gently
              other.speed = Math.min(88, other.speed + impulse * 0.85);
              bike.speed = Math.max(2, bike.speed - impulse * 0.72);
            } else {
              // Side-to-side fairing rub
              bike.speed = Math.max(2, bike.speed - impulse * 0.18);
              other.speed = Math.max(2, other.speed - impulse * 0.18);
            }
          }
          // Lateral push apart so bikes never stick together
          const latPush = Math.min(3.4, 1.15 + Math.max(0, vClose) * 0.25);
          const bLocal = nx * rx + nz * rz;
          const oLocal = -nx * orx - nz * orz;
          bike.lateralSlip += (bLocal >= 0 ? 1 : -1) * latPush * 0.85;
          other.lateralSlip += (oLocal >= 0 ? 1 : -1) * latPush * 1.15;
          // Mild lean jolt for tactile contact feedback
          bike.leanVel += (bLocal >= 0 ? -1 : 1) * 0.45;
          other.leanVel += (oLocal >= 0 ? -1 : 1) * 0.55;

          const bumpStrength = THREE.MathUtils.clamp(Math.max(0, vClose) / 14 + 0.14, 0.14, 0.5);
          bike.barrierImpactIntensity = Math.max(bike.barrierImpactIntensity, bumpStrength);
          other.barrierImpactIntensity = Math.max(other.barrierImpactIntensity, bumpStrength);
        }
      }
    }
  }

  // --- Post-move Track Query & Outer Barrier Containment ---
  const afterQ = circuit.queryAt(bike.x, bike.z, bike.trackIndex);
  bike.trackIndex = afterQ.index;
  bike.y = afterQ.groundY;
  bike.surface = afterQ.surface;
  bike.groundNormal.copy(afterQ.normal);

  if (!bike.crashed && Math.abs(afterQ.lateral) > afterQ.barrierLimit) {
    const sign = Math.sign(afterQ.lateral); // +1 = right barrier, -1 = left barrier
    const excess = Math.abs(afterQ.lateral) - afterQ.barrierLimit;

    // Velocity components in world space
    const vx = fx * bike.speed + rx * bike.lateralSlip;
    const vz = fz * bike.speed + rz * bike.lateralSlip;
    // Speed directed perpendicularly into the barrier (>0 means hitting wall)
    const vIntoWall = vx * afterQ.right.x * sign + vz * afterQ.right.z * sign;
    const trackYaw = Math.atan2(afterQ.tangent.x, afterQ.tangent.z);

    // Push cleanly inside barrier with small rebound clearance so bike NEVER gets stuck
    const safeClearance = 0.65;
    bike.x -= afterQ.right.x * sign * (excess + safeClearance);
    bike.z -= afterQ.right.z * sign * (excess + safeClearance);

    // Determine whether this is a heavy crash or a recoverable low-speed/glancing rebound (applies to ALL racers)
    const isHighSpeedCrash =
      bike.invulnTimer <= 0 &&
      ((bike.speed > 26 && vIntoWall > 7.5) || (bike.speed > 36 && vIntoWall > 4.2));

    if (isHighSpeedCrash) {
      // Trigger dramatic bike + rider crash tumble and automatic nearby respawn
      bike.crashed = true;
      bike.crashDuration = 1.85;
      bike.crashTimer = 1.85;
      bike.crashSide = sign; // fall away/off toward wall side then slide back
      // Bounce back into gravel/runoff along track tangent
      const tx = afterQ.tangent.x;
      const tz = afterQ.tangent.z;
      const vAlong = Math.max(8, vx * tx + vz * tz);
      bike.crashVelX = tx * vAlong * 0.55 - afterQ.right.x * sign * Math.max(4.5, vIntoWall * 0.45);
      bike.crashVelZ = tz * vAlong * 0.55 - afterQ.right.z * sign * Math.max(4.5, vIntoWall * 0.45);
      bike.speed = Math.hypot(bike.crashVelX, bike.crashVelZ);
      bike.lateralSlip = 0;
      bike.leanVel = 0;
      bike.barrierImpactIntensity = 1.0;
      bike.barrierImpactHeavy = true;
    } else {
      // Natural low-speed / glancing barrier rebound so the bike smoothly deflects back onto track!
      // Nudge heading slightly INWARD toward the center of the track (sign=+1 right wall -> turn left -> +yaw)
      const inwardAngle = sign * 0.20;
      const desiredEscapeYaw = trackYaw + inwardAngle;
      bike.yaw += wrapAngleDiff(desiredEscapeYaw, bike.yaw) * 0.68;

      // Lateral push back toward track center (in bike local right coords)
      const wallLocalSign =
        (afterQ.right.x * rx + afterQ.right.z * rz) >= 0 ? sign : -sign;
      const bounceSpeed = Math.max(2.4, Math.min(6.5, Math.abs(vIntoWall) * 0.65 + 1.8));
      bike.lateralSlip = -wallLocalSign * bounceSpeed;

      // Upright/tilt bike slightly away from wall so steering doesn't immediately pin it back
      bike.leanRad = -wallLocalSign * Math.min(0.18, Math.abs(bike.leanRad) * 0.35 + 0.08);
      bike.leanVel = -wallLocalSign * 1.1;

      // Keep manageable momentum so player naturally rides out of the barrier
      if (bike.speed > 5.0) {
        const angleFactor = THREE.MathUtils.clamp(vIntoWall / Math.max(bike.speed, 1), 0, 1);
        bike.speed *= 0.88 - angleFactor * 0.28;
      } else if (bike.throttle > 0.15) {
        bike.speed = Math.max(bike.speed, 3.8);
      }

      bike.barrierImpactIntensity = THREE.MathUtils.clamp(Math.abs(vIntoWall) / 10 + 0.22, 0.22, 0.85);
      bike.barrierImpactHeavy = false;
    }
  }

  // Wrong-way check
  const dotForward = fx * afterQ.tangent.x + fz * afterQ.tangent.z;
  bike.wrongWay = dotForward < -0.35 && bike.speed > 3;

  // --- Lap, Sector & Progress Tracking ---
  const prevS = bike.trackS;
  const newS = afterQ.s;
  bike.trackS = newS;

  bike.currentLapTime += dt;
  bike.totalTime += dt;

  // Track max S reached to prevent reverse start-line cheating
  // Ignore positions behind the S/F line while still launching from the starting grid!
  if (!bike.startedFromGrid && newS > bike.maxSReachedInLap && newS - prevS < 180) {
    bike.maxSReachedInLap = newS;
  }

  // Sector split check (0 -> 1 -> 2) — only after Lap 1 officially crosses the start line
  const sIdx = newS < circuit.sectorLengths[0] ? 0 : newS < circuit.sectorLengths[1] ? 1 : 2;
  if (
    !bike.startedFromGrid &&
    sIdx > bike.sectorIndex &&
    bike.maxSReachedInLap > circuit.sectorLengths[bike.sectorIndex] * 0.85
  ) {
    const splitTime = bike.currentLapTime - bike.sectorStartTime;
    const prevBest = bike.bestSectorTimes[bike.sectorIndex];
    if (prevBest !== null) {
      bike.sectorDelta = splitTime - prevBest;
      bike.sectorDeltaTimer = 3.2;
    }
    if (prevBest === null || splitTime < prevBest) {
      bike.bestSectorTimes[bike.sectorIndex] = splitTime;
    }
    bike.sectorIndex = sIdx;
    bike.sectorStartTime = bike.currentLapTime;
  }

  // End-of-runway safety shutdown zone for open straight strip
  if (!circuit.isClosed && bike.trackS >= circuit.totalLength - 60) {
    bike.speed = Math.max(0, bike.speed - 32 * dt);
    if (bike.z < -(circuit.totalLength - 2)) {
      bike.z = -(circuit.totalLength - 2);
      bike.speed = 0;
    }
  }

  // Finish line crossing detection (closed circuits only)
  const crossedStartFinish =
    circuit.isClosed && prevS > circuit.totalLength * 0.82 && newS < circuit.totalLength * 0.18;

  if (crossedStartFinish && bike.startedFromGrid) {
    // First crossing right off the starting grid: officially START Lap 1 (do NOT jump to Lap 2/3!)
    bike.startedFromGrid = false;
    bike.currentLapTime = 0;
    bike.sectorIndex = 0;
    bike.sectorStartTime = 0;
    bike.maxSReachedInLap = newS;
  } else if (crossedStartFinish && bike.maxSReachedInLap > circuit.totalLength * 0.75) {
    // Completed a genuine full lap!
    const splitTime = bike.currentLapTime - bike.sectorStartTime;
    const prevBestS3 = bike.bestSectorTimes[2];
    if (prevBestS3 !== null) {
      bike.sectorDelta = splitTime - prevBestS3;
      bike.sectorDeltaTimer = 3.2;
    }
    if (prevBestS3 === null || splitTime < prevBestS3) {
      bike.bestSectorTimes[2] = splitTime;
    }

    bike.lastLapTime = bike.currentLapTime;
    if (bike.bestLapTime === null || bike.currentLapTime < bike.bestLapTime) {
      bike.bestLapTime = bike.currentLapTime;
    }
    bike.currentLapTime = 0;
    bike.sectorIndex = 0;
    bike.sectorStartTime = 0;
    bike.maxSReachedInLap = newS;

    if (!bike.finished) {
      if (bike.lap >= options.totalLaps) {
        bike.finished = true;
      } else {
        bike.lap++;
      }
    }
  }

  // Monotonic race progress for real-time P1..P5 standings
  if (bike.startedFromGrid && bike.lap === 1 && newS > circuit.totalLength * 0.75) {
    // Still on starting grid behind S/F line
    bike.lapProgress = -(circuit.totalLength - newS);
  } else {
    bike.lapProgress = (bike.lap - 1) * circuit.totalLength + newS + (bike.finished ? circuit.totalLength : 0);
  }

  return afterQ;
}

export function computeAiInput(
  bike: BikePhysicsState,
  circuit: CircuitData,
  allBikes: BikePhysicsState[],
  dt: number
): ControlInput {
  const currSample = circuit.samples[bike.trackIndex];
  const isStraight = Math.abs(currSample.curvature) < 0.0020;

  // Hold calm, planted lines on straights; vary lane subtly & infrequently
  bike.aiLaneTimer -= dt;
  if (bike.aiLaneTimer <= 0) {
    bike.aiLaneTimer = 6.5 + Math.random() * 5.5;
    bike.aiBaseLaneOffset = (Math.random() - 0.5) * 2.4;
  }

  // Longer look-ahead on straights eliminates micro-hunting & nervous oscillation
  const lookAheadDist = THREE.MathUtils.clamp(
    (isStraight ? 34 : 20) + bike.speed * (isStraight ? 0.85 : 0.52),
    22,
    72
  );
  const targetSample = circuit.sampleAtS(bike.trackS + lookAheadDist);
  const brakeSample = circuit.sampleAtS(bike.trackS + Math.max(26, bike.speed * 1.2));

  // Smooth bike-to-bike avoidance nudge (only when genuinely close)
  let avoidOffset = 0;
  for (const other of allBikes) {
    if (other.id === bike.id) continue;
    let ds = other.trackS - bike.trackS;
    if (ds < -circuit.totalLength * 0.5) ds += circuit.totalLength;
    if (ds > circuit.totalLength * 0.5) ds -= circuit.totalLength;
    if (ds > 1.0 && ds < 18) {
      const otherQ = circuit.queryAt(other.x, other.z, other.trackIndex);
      const selfQ = circuit.queryAt(bike.x, bike.z, bike.trackIndex);
      const latDiff = selfQ.lateral - otherQ.lateral;
      if (Math.abs(latDiff) < 2.1) {
        const pushStrength = (1 - ds / 18) * 2.4;
        avoidOffset += (latDiff >= 0 ? 1 : -1) * pushStrength;
      }
    }
  }

  const desiredLane = THREE.MathUtils.clamp(
    targetSample.idealOffset + bike.aiBaseLaneOffset * (isStraight ? 0.35 : 0.25) + avoidOffset,
    -circuit.roadHalfWidth + 1.6,
    circuit.roadHalfWidth - 1.6
  );
  // Smoothly damp lane transitions so bikes glide naturally rather than darting
  bike.aiCurrentLaneOffset = THREE.MathUtils.damp(bike.aiCurrentLaneOffset, desiredLane, isStraight ? 1.4 : 2.6, dt);

  const aimPos = circuit.getWorldPosAtSD(bike.trackS + lookAheadDist, bike.aiCurrentLaneOffset);
  const desiredYaw = Math.atan2(aimPos.x - bike.x, aimPos.z - bike.z);
  const yawErr = wrapAngleDiff(desiredYaw, bike.yaw);

  // Smooth analog PD steering controller (eliminates bang-bang straight-line wobble!)
  // Remember: negative yawErr => steer RIGHT (+steerAmount)
  const deadband = isStraight ? 0.018 : 0.008;
  const effectiveErr = Math.abs(yawErr) < deadband ? 0 : yawErr;
  const kp = isStraight ? 3.2 : 4.4;
  const kd = 0.28; // damp existing roll rate so AI holds steady leans
  const steerAmount = THREE.MathUtils.clamp(-effectiveErr * kp - bike.leanVel * kd, -1, 1);

  const targetSpeed = Math.min(targetSample.targetSpeedMs, brakeSample.targetSpeedMs) * bike.aiSkill;
  const speedDiff = targetSpeed - bike.speed;
  const throttleAmount = THREE.MathUtils.clamp(0.35 + speedDiff * 0.22, 0, 1);
  const frontBrakeAmount = speedDiff < -2.2 ? THREE.MathUtils.clamp((-speedDiff - 2.2) * 0.28, 0, 1) : 0;
  const rearBrake = speedDiff < -1.8 && Math.abs(bike.leanRad) > 0.42;

  return {
    throttle: throttleAmount > 0.08,
    frontBrake: frontBrakeAmount > 0.08,
    rearBrake,
    steerLeft: steerAmount < -0.1,
    steerRight: steerAmount > 0.1,
    steerAmount,
    throttleAmount,
    frontBrakeAmount,
    shiftUpPressed: false,
    shiftDownPressed: false,
  };
}
