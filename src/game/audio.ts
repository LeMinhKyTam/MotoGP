import type { EngineArch } from './bikes';
import { EXHAUST_SPECS, type ExhaustUpgrade, type TrackSurface } from './types';

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

const CYCLE_SAMPLES = 2048;

/**
 * Generates an authentic 720-degree (2 crank revolutions) 4-stroke exhaust pressure waveform
 * using REAL manufacturer crankshaft firing intervals:
 *  - Ducati V4 Desmo (Twin-Pulse):  0°,  90°, 290°, 380°
 *  - Yamaha R1 CP4 (Crossplane):    0°, 270°, 450°, 540° (deep explosive lumpy chop + raw mid-rasp!)
 *  - BMW S1000RR ShiftCam I4:       0°, 180°, 360°, 540° (+ bright high-cam lobe layer)
 *  - Honda CBR1000RR-R Screamer I4: 0°, 180°, 360°, 540° (ultra-tight high-frequency turbine)
 */
function buildCrankCycleBuffer(
  ctx: AudioContext,
  arch: EngineArch,
  highCam = false
): AudioBuffer {
  const buf = ctx.createBuffer(1, CYCLE_SAMPLES, ctx.sampleRate);
  const ch = buf.getChannelData(0);

  let anglesDeg: number[];
  let decay: number;
  let bodyHarm: number;
  let barkHarm: number;
  let barkAmt: number;
  let subThump = 0;

  if (arch === 'v4') {
    anglesDeg = [0, 90, 290, 380];
    decay = 20.5;
    bodyHarm = 3.2;
    barkHarm = 8.0;
    barkAmt = 0.34;
    subThump = 0.24;
  } else if (arch === 'cp4') {
    // Yamaha R1 Crossplane: razor-distinct uneven firing gaps (270°-180°-90°-180°)
    // Sharp decay creates dramatic audible valleys so it NEVER blurs into a smooth I4!
    anglesDeg = [0, 270, 450, 540];
    decay = 28.0;
    bodyHarm = 2.8;
    barkHarm = 9.2; // authentic raw crossplane "ré ré" mid-bark!
    barkAmt = 0.44;
    subThump = 0.30;
  } else if (arch === 'shiftcam_i4') {
    anglesDeg = [0, 180, 360, 540];
    decay = highCam ? 22.0 : 17.5;
    bodyHarm = highCam ? 5.2 : 3.8;
    barkHarm = highCam ? 11.4 : 6.8;
    barkAmt = highCam ? 0.38 : 0.18;
    subThump = highCam ? 0.04 : 0.10;
  } else {
    // screamer_i4 (Honda Fireblade SP RC213V-style even screamer)
    anglesDeg = [0, 180, 360, 540];
    decay = 25.0;
    bodyHarm = 6.2;
    barkHarm = 13.0;
    barkAmt = 0.34;
    subThump = 0.02;
  }

  for (let i = 0; i < CYCLE_SAMPLES; i++) {
    const u = i / CYCLE_SAMPLES; // 0..1 across 720 degrees
    let s = 0;

    for (let c = 0; c < anglesDeg.length; c++) {
      const fireU = anglesDeg[c] / 720;
      let d = u - fireU;
      if (d < 0) d += 1;

      // Pronounced cylinder pulse asymmetry on CP4 & V4 so each firing cluster slams hard!
      const cylGain =
        arch === 'v4'
          ? c % 2 === 0 ? 1.0 : 0.80
          : arch === 'cp4'
            ? c === 0 ? 1.15 : c === 2 ? 1.05 : c === 3 ? 0.72 : 0.86
            : 0.96 + (c % 2) * 0.04;

      const env = Math.exp(-d * decay);
      const attack = 1 - Math.exp(-d * (arch === 'cp4' ? 260 : 185));
      const pulse =
        Math.sin(d * Math.PI * 2 * bodyHarm) * 0.58 +
        Math.sin(d * Math.PI * 2 * barkHarm) * barkAmt +
        Math.cos(d * Math.PI * 2 * 1.0) * subThump;

      // CP4 gets a sharp explosive exhaust crack transient on every ignition stroke
      const crack = arch === 'cp4' ? Math.exp(-d * 95) * Math.sin(d * Math.PI * 2 * 15.5) * 0.34 : 0;
      s += cylGain * attack * (env * (0.48 + pulse) + crack);
    }

    // Uneven crossplane crank cadence modulation baked straight into the 720° waveform
    if (arch === 'cp4') {
      const chop = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.cos((u - 0.14) * Math.PI * 2), 1.4);
      s = s * chop + Math.sin(u * Math.PI * 2 * 1) * 0.16;
    } else if (arch === 'v4') {
      const chop = 0.72 + 0.28 * (0.5 + 0.5 * Math.cos(u * Math.PI * 4));
      s = s * chop + Math.sin(u * Math.PI * 2 * 2) * 0.14;
    }

    ch[i] = s;
  }

  let maxAbs = 0.001;
  for (let i = 0; i < CYCLE_SAMPLES; i++) {
    const a = Math.abs(ch[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = 0.88 / maxAbs;
  for (let i = 0; i < CYCLE_SAMPLES; i++) {
    ch[i] *= scale;
  }
  return buf;
}

/** Per-architecture acoustic EQ profile keeping CP4 explosive & raspy even on deep Akra/Termi pipes! */
function getArchAudioProfile(arch: EngineArch) {
  if (arch === 'cp4') {
    return {
      hpScale: 0.52,
      bassBoostDb: 3.5, // punchy chest thump WITHOUT drowning the crossplane bark!
      resFreqScale: 0.84, // keeps the unmistakable raw mid-bark ("ré ré") alive on Akra/Termi!
      resQScale: 1.02,
      lpScale: 1.02, // NEVER suffocate CP4 into a smooth muffled hum
      subLevel: 0.14, // low enough that sine wave never masks the uneven explosions!
      whineLevel: 0.02,
      driveScale: 1.06, // extra raw explosive grit!
      jetScale: 0.92,
      pulseModDepth: 0.36, // audible rhythmic crossplane "đùng đùng" modulation
    };
  }
  if (arch === 'v4') {
    return {
      hpScale: 0.58,
      bassBoostDb: 4.5,
      resFreqScale: 0.72,
      resQScale: 0.92,
      lpScale: 0.88,
      subLevel: 0.22,
      whineLevel: 0.08,
      driveScale: 0.94,
      jetScale: 0.90,
      pulseModDepth: 0.28,
    };
  }
  if (arch === 'shiftcam_i4') {
    return {
      hpScale: 1.08,
      bassBoostDb: -1.5,
      resFreqScale: 1.14,
      resQScale: 1.1,
      lpScale: 1.15,
      subLevel: 0.06,
      whineLevel: 0.28,
      driveScale: 0.9,
      jetScale: 1.15,
      pulseModDepth: 0.02,
    };
  }
  // screamer_i4 (Honda CBR1000RR-R)
  return {
    hpScale: 1.24,
    bassBoostDb: -3.5,
    resFreqScale: 1.34,
    resQScale: 1.14,
    lpScale: 1.3,
    subLevel: 0.03,
    whineLevel: 0.35,
    driveScale: 0.8,
    jetScale: 1.22,
    pulseModDepth: 0.0,
  };
}

export class SuperbikeAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private backfireBus: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineHpFilter: BiquadFilterNode | null = null;
  private engineBassShelf: BiquadFilterNode | null = null;
  private engineCanRes: BiquadFilterNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private shaperCurves = new Map<string, Float32Array<ArrayBuffer>>();

  // Real 720° firing-order crank loop sources
  private cycleBuffers = new Map<string, AudioBuffer>();
  private cycleSrc: AudioBufferSourceNode | null = null;
  private cycleGain: GainNode | null = null;
  private highCamSrc: AudioBufferSourceNode | null = null;
  private highCamGain: GainNode | null = null;

  // Dynamic crank chop AM modulator (makes CP4 & V4 burst unmistakably even on Akrapovic/Termignoni!)
  private chopGain: GainNode | null = null;
  private chopOsc: OscillatorNode | null = null;
  private chopDepth: GainNode | null = null;

  // Clean harmonic support (sub chest thump for V4/CP4, turbine howl for I4)
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private whineOsc: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;

  // Turbulent exhaust gas jet roar
  private jetGain: GainNode | null = null;
  private jetFilter: BiquadFilterNode | null = null;

  private engineArch: EngineArch = 'v4';
  private exhaustType: ExhaustUpgrade = 'akrapovic';
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;
  private curbLfo: OscillatorNode | null = null;
  private gravelGain: GainNode | null = null;
  private crowdMasterGain: GainNode | null = null;
  private crowdRumbleGain: GainNode | null = null;
  private crowdCheerGain: GainNode | null = null;
  private crowdAirGain: GainNode | null = null;
  private crowdBoost = 0;
  private crowdMuted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private initialized = false;
  private muted = false;
  private popCooldown = 0;

  private applyCombinedFilterTuning() {
    if (!this.initialized || !this.ctx) return;
    const exh = EXHAUST_SPECS[this.exhaustType] ?? EXHAUST_SPECS.stock;
    const ap = getArchAudioProfile(this.engineArch);
    const now = this.ctx.currentTime;

    const curveKey = `${this.exhaustType}:${this.engineArch}`;
    let curve = this.shaperCurves.get(curveKey);
    if (!curve) {
      curve = makeDistortionCurve(Math.max(4, exh.driveAmount * ap.driveScale));
      this.shaperCurves.set(curveKey, curve);
    }
    if (this.shaper) this.shaper.curve = curve;

    this.engineHpFilter?.frequency.setTargetAtTime(Math.max(28, exh.hpCutHz * ap.hpScale), now, 0.04);
    this.engineBassShelf?.gain.setTargetAtTime(exh.bassShelfDb + ap.bassBoostDb, now, 0.04);
    this.engineCanRes?.Q.setTargetAtTime(Math.max(0.8, exh.canResQ * ap.resQScale), now, 0.04);
    this.engineCanRes?.gain.setTargetAtTime(exh.canResGainDb, now, 0.04);
  }

  private restartCycleSources() {
    if (!this.initialized || !this.ctx || !this.cycleGain || !this.highCamGain) return;

    try {
      this.cycleSrc?.stop();
      this.cycleSrc?.disconnect();
    } catch {
      // ignore already stopped
    }
    try {
      this.highCamSrc?.stop();
      this.highCamSrc?.disconnect();
    } catch {
      // ignore already stopped
    }

    const mainBuf = this.cycleBuffers.get(this.engineArch);
    if (mainBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = mainBuf;
      src.loop = true;
      src.connect(this.cycleGain);
      src.start();
      this.cycleSrc = src;
    }

    const hiKey = this.engineArch === 'shiftcam_i4' ? 'shiftcam_i4_hi' : this.engineArch === 'screamer_i4' ? 'screamer_i4' : '';
    const hiBuf = hiKey ? this.cycleBuffers.get(hiKey) : undefined;
    if (hiBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = hiBuf;
      src.loop = true;
      src.connect(this.highCamGain);
      src.start();
      this.highCamSrc = src;
    } else {
      this.highCamSrc = null;
      this.highCamGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    }
  }

  setExhaustProfile(exhaust: ExhaustUpgrade) {
    this.exhaustType = exhaust in EXHAUST_SPECS ? exhaust : 'stock';
    this.applyCombinedFilterTuning();
  }

  setEngineProfile(arch: EngineArch) {
    const changed = this.engineArch !== arch;
    this.engineArch = arch;
    if (!this.initialized) return;
    if (changed || !this.cycleSrc) {
      this.restartCycleSources();
    }
    this.applyCombinedFilterTuning();
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.46;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Dedicated Backfire ("PẶC PẶC PẶC") bus with soft compressor so rapid bangs punch cleanly over the engine!
      const bfComp = ctx.createDynamicsCompressor();
      bfComp.threshold.value = -10;
      bfComp.knee.value = 10;
      bfComp.ratio.value = 4;
      bfComp.attack.value = 0.002;
      bfComp.release.value = 0.08;
      const backfireBus = ctx.createGain();
      backfireBus.gain.value = 1.0;
      backfireBus.connect(bfComp);
      bfComp.connect(master);
      this.backfireBus = backfireBus;

      // Precompute real 720° firing-order crank waveforms for all 4 engine architectures
      this.cycleBuffers.set('v4', buildCrankCycleBuffer(ctx, 'v4'));
      this.cycleBuffers.set('cp4', buildCrankCycleBuffer(ctx, 'cp4'));
      this.cycleBuffers.set('shiftcam_i4', buildCrankCycleBuffer(ctx, 'shiftcam_i4', false));
      this.cycleBuffers.set('shiftcam_i4_hi', buildCrankCycleBuffer(ctx, 'shiftcam_i4', true));
      this.cycleBuffers.set('screamer_i4', buildCrankCycleBuffer(ctx, 'screamer_i4'));

      // Shared white noise buffer
      const bufSize = ctx.sampleRate * 2;
      const nBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = nBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nBuf;

      // --- Engine Acoustic Chain ---
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      // Uneven crank-pulse chopper stage (preserves CP4/V4 "đùng đùng" throb on long bassy cans!)
      const chopGain = ctx.createGain();
      chopGain.gain.value = 1.0;
      const chopOsc = ctx.createOscillator();
      chopOsc.type = 'sawtooth';
      chopOsc.frequency.value = 28;
      const chopDepth = ctx.createGain();
      chopDepth.gain.value = 0.0;
      chopOsc.connect(chopDepth);
      chopDepth.connect(chopGain.gain);
      chopOsc.start();
      this.chopGain = chopGain;
      this.chopOsc = chopOsc;
      this.chopDepth = chopDepth;

      const shaper = ctx.createWaveShaper();
      shaper.oversample = '2x';
      this.shaper = shaper;

      const hpFilter = ctx.createBiquadFilter();
      hpFilter.type = 'highpass';
      hpFilter.frequency.value = 60;
      hpFilter.Q.value = 0.75;
      this.engineHpFilter = hpFilter;

      const bassShelf = ctx.createBiquadFilter();
      bassShelf.type = 'lowshelf';
      bassShelf.frequency.value = 165;
      bassShelf.gain.value = 4;
      this.engineBassShelf = bassShelf;

      const canRes = ctx.createBiquadFilter();
      canRes.type = 'peaking';
      canRes.frequency.value = 680;
      canRes.Q.value = 2.4;
      canRes.gain.value = 8.0;
      this.engineCanRes = canRes;

      const lpFilter = ctx.createBiquadFilter();
      lpFilter.type = 'lowpass';
      lpFilter.frequency.value = 2800;
      lpFilter.Q.value = 1.4;
      this.engineFilter = lpFilter;

      engineGain.connect(chopGain);
      chopGain.connect(shaper);
      shaper.connect(hpFilter);
      hpFilter.connect(bassShelf);
      bassShelf.connect(canRes);
      canRes.connect(lpFilter);
      lpFilter.connect(master);

      this.engineGain = engineGain;

      const cycleGain = ctx.createGain();
      cycleGain.gain.value = 0.9;
      cycleGain.connect(engineGain);
      this.cycleGain = cycleGain;

      const highCamGain = ctx.createGain();
      highCamGain.gain.value = 0.0;
      highCamGain.connect(engineGain);
      this.highCamGain = highCamGain;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      const subGain = ctx.createGain();
      subGain.gain.value = 0.16;
      subOsc.connect(subGain);
      subGain.connect(engineGain);
      subOsc.start();
      this.subOsc = subOsc;
      this.subGain = subGain;

      const whineOsc = ctx.createOscillator();
      whineOsc.type = 'triangle';
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0.0;
      whineOsc.connect(whineGain);
      whineGain.connect(engineGain);
      whineOsc.start();
      this.whineOsc = whineOsc;
      this.whineGain = whineGain;

      // Turbulent Exhaust Gas Jet Noise
      const jetSrc = ctx.createBufferSource();
      jetSrc.buffer = nBuf;
      jetSrc.loop = true;
      const jetFilter = ctx.createBiquadFilter();
      jetFilter.type = 'bandpass';
      jetFilter.frequency.value = 1600;
      jetFilter.Q.value = 1.6;
      const jetGain = ctx.createGain();
      jetGain.gain.value = 0;
      jetSrc.connect(jetFilter);
      jetFilter.connect(jetGain);
      jetGain.connect(master);
      jetSrc.start();
      this.jetFilter = jetFilter;
      this.jetGain = jetGain;

      // --- Wind Rush ---
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = nBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.7;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      // --- Curb Rumble ---
      const curbSrc = ctx.createBufferSource();
      curbSrc.buffer = nBuf;
      curbSrc.loop = true;
      const curbFilter = ctx.createBiquadFilter();
      curbFilter.type = 'lowpass';
      curbFilter.frequency.value = 180;
      const curbGain = ctx.createGain();
      curbGain.gain.value = 0;
      const curbMod = ctx.createGain();
      curbMod.gain.value = 1;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 26;
      const lfoAmt = ctx.createGain();
      lfoAmt.gain.value = 0.5;
      lfo.connect(lfoAmt);
      lfoAmt.connect(curbMod.gain);
      lfo.start();

      curbSrc.connect(curbFilter);
      curbFilter.connect(curbMod);
      curbMod.connect(curbGain);
      curbGain.connect(master);
      curbSrc.start();
      this.curbGain = curbGain;
      this.curbLfo = lfo;

      // --- Gravel / Grass Crunch ---
      const gravelSrc = ctx.createBufferSource();
      gravelSrc.buffer = nBuf;
      gravelSrc.loop = true;
      const gFilter = ctx.createBiquadFilter();
      gFilter.type = 'bandpass';
      gFilter.frequency.value = 1400;
      gFilter.Q.value = 1.1;
      const gravelGain = ctx.createGain();
      gravelGain.gain.value = 0;
      gravelSrc.connect(gFilter);
      gFilter.connect(gravelGain);
      gravelGain.connect(master);
      gravelSrc.start();
      this.gravelGain = gravelGain;

      // --- Stadium Crowd Ambience & Cheer Swell (Independent Mute Channel!) ---
      const crowdMaster = ctx.createGain();
      crowdMaster.gain.value = this.crowdMuted ? 0 : 1.0;
      crowdMaster.connect(master);
      this.crowdMasterGain = crowdMaster;

      const crowdSrc = ctx.createBufferSource();
      crowdSrc.buffer = nBuf;
      crowdSrc.loop = true;

      // Slow organic LFO shimmer so the crowd breathes and chants naturally
      const crowdMod = ctx.createGain();
      crowdMod.gain.value = 0.82;
      const crowdLfo = ctx.createOscillator();
      crowdLfo.type = 'sine';
      crowdLfo.frequency.value = 0.42;
      const crowdLfoAmt = ctx.createGain();
      crowdLfoAmt.gain.value = 0.22;
      crowdLfo.connect(crowdLfoAmt);
      crowdLfoAmt.connect(crowdMod.gain);
      crowdLfo.start();
      crowdSrc.connect(crowdMod);

      // Layer 1: Low-mid stadium roar body
      const crowdLowFilter = ctx.createBiquadFilter();
      crowdLowFilter.type = 'bandpass';
      crowdLowFilter.frequency.value = 340;
      crowdLowFilter.Q.value = 0.65;
      const crowdRumbleGain = ctx.createGain();
      crowdRumbleGain.gain.value = 0;
      crowdMod.connect(crowdLowFilter);
      crowdLowFilter.connect(crowdRumbleGain);
      crowdRumbleGain.connect(crowdMaster);

      // Layer 2: Vocal crowd cheer formant
      const crowdMidFilter = ctx.createBiquadFilter();
      crowdMidFilter.type = 'bandpass';
      crowdMidFilter.frequency.value = 980;
      crowdMidFilter.Q.value = 1.05;
      const crowdCheerGain = ctx.createGain();
      crowdCheerGain.gain.value = 0;
      crowdMod.connect(crowdMidFilter);
      crowdMidFilter.connect(crowdCheerGain);
      crowdCheerGain.connect(crowdMaster);

      // Layer 3: Clapping / cheering air texture during big cheer swells
      const crowdAirHP = ctx.createBiquadFilter();
      crowdAirHP.type = 'highpass';
      crowdAirHP.frequency.value = 2100;
      const crowdAirLP = ctx.createBiquadFilter();
      crowdAirLP.type = 'lowpass';
      crowdAirLP.frequency.value = 4100;
      const crowdAirGain = ctx.createGain();
      crowdAirGain.gain.value = 0;
      crowdMod.connect(crowdAirHP);
      crowdAirHP.connect(crowdAirLP);
      crowdAirLP.connect(crowdAirGain);
      crowdAirGain.connect(crowdMaster);

      crowdSrc.start();
      this.crowdRumbleGain = crowdRumbleGain;
      this.crowdCheerGain = crowdCheerGain;
      this.crowdAirGain = crowdAirGain;

      this.initialized = true;
      this.restartCycleSources();
      this.applyCombinedFilterTuning();
    } catch {
      // AudioContext unavailable in restricted environments
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.46, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setCrowdMuted(muted: boolean) {
    this.crowdMuted = muted;
    if (this.crowdMasterGain && this.ctx) {
      this.crowdMasterGain.gain.setTargetAtTime(muted ? 0 : 1.0, this.ctx.currentTime, 0.06);
    }
  }

  isCrowdMuted(): boolean {
    return this.crowdMuted;
  }

  /** Trigger a stadium crowd cheer swell (race start, overtake, new lap, finish) */
  triggerCrowdCheer(intensity = 1.0) {
    this.crowdBoost = Math.min(1.4, Math.max(this.crowdBoost, intensity));
  }

  update(
    dt: number,
    rpm: number,
    maxRpm: number,
    throttle: number,
    speedKmh: number,
    surface: TrackSurface,
    active: boolean,
    crowdProximity = 0
  ) {
    if (!this.initialized || !this.ctx || !this.engineGain) return;
    if (this.popCooldown > 0) this.popCooldown -= dt;
    if (this.crowdBoost > 0) this.crowdBoost = Math.max(0, this.crowdBoost - dt * 0.42);

    const now = this.ctx.currentTime;
    const normRpm = Math.max(0.08, Math.min(1.08, rpm / maxRpm));
    const arch = this.engineArch;
    const exh = EXHAUST_SPECS[this.exhaustType] ?? EXHAUST_SPECS.stock;
    const ap = getArchAudioProfile(arch);

    const revHz = Math.max(24, rpm / 60);
    const cycleHz = revHz * 0.5;
    const rate = cycleHz * (CYCLE_SAMPLES / this.ctx.sampleRate);

    this.cycleSrc?.playbackRate.setTargetAtTime(rate, now, 0.016);
    if (this.highCamSrc) {
      this.highCamSrc.playbackRate.setTargetAtTime(rate, now, 0.016);
    }

    // Uneven firing-order chopper keeps CP4 "đùng đùng" & V4 thunder unmistakable even on Akra/Termi!
    const chopFreq = arch === 'cp4' ? cycleHz * 1.0 : cycleHz * 1.5;
    this.chopOsc?.frequency.setTargetAtTime(Math.max(12, Math.min(165, chopFreq)), now, 0.02);
    this.chopDepth?.gain.setTargetAtTime(active ? ap.pulseModDepth : ap.pulseModDepth * 0.7, now, 0.04);

    if (arch === 'shiftcam_i4') {
      const camBlend = Math.max(0, Math.min(1, (rpm - 8600) / 1000));
      this.cycleGain?.gain.setTargetAtTime(0.88 - camBlend * 0.42, now, 0.03);
      this.highCamGain?.gain.setTargetAtTime(camBlend * 0.78, now, 0.03);
    } else if (arch === 'screamer_i4') {
      this.cycleGain?.gain.setTargetAtTime(0.75, now, 0.03);
      this.highCamGain?.gain.setTargetAtTime(0.32 + normRpm * 0.34, now, 0.03);
    } else {
      this.cycleGain?.gain.setTargetAtTime(1.0, now, 0.03);
      this.highCamGain?.gain.setTargetAtTime(0, now, 0.03);
    }

    const subHz = arch === 'cp4' ? cycleHz * 1.0 : arch === 'v4' ? cycleHz * 1.5 : revHz;
    this.subOsc?.frequency.setTargetAtTime(Math.min(260, Math.max(28, subHz)), now, 0.02);
    const subPipeScale =
      arch === 'cp4'
        ? 0.9 // NEVER let smooth sine sub swallow CP4 uneven bark on Akra/Termi!
        : this.exhaustType === 'akrapovic' || this.exhaustType === 'termignoni'
          ? 1.25
          : 0.82;
    this.subGain?.gain.setTargetAtTime(ap.subLevel * subPipeScale, now, 0.04);

    const howlMult = arch === 'screamer_i4' ? 4.0 : arch === 'shiftcam_i4' ? (rpm > 9000 ? 4.0 : 2.0) : 2.0;
    const howlActive = arch === 'shiftcam_i4' ? 0.5 + Math.max(0, Math.min(1, (rpm - 8600) / 1200)) * 0.85 : 1.0;
    this.whineOsc?.frequency.setTargetAtTime(Math.min(3400, revHz * howlMult), now, 0.02);
    this.whineGain?.gain.setTargetAtTime(
      ap.whineLevel * Math.pow(Math.min(1, normRpm), 1.3) * howlActive * (0.55 + throttle * 0.45),
      now,
      0.04
    );

    const engVol = (active ? (0.18 + throttle * 0.22 + normRpm * 0.16) : 0.09) * exh.volumeMult;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.035);

    // Exhaust formant tracks RPM; keep minimum 1.15kHz mid-bite floor on CP4 Akra/Termi so "ré ré" stays crisp!
    const baseRes = exh.canResFreq * ap.resFreqScale;
    const highResRaw = exh.canResHighFreq * ap.resFreqScale;
    const highRes = arch === 'cp4' ? Math.max(1380, highResRaw) : highResRaw;
    const resFreq = Math.max(160, Math.min(5200, baseRes + (highRes - baseRes) * Math.min(1, normRpm)));
    this.engineCanRes?.frequency.setTargetAtTime(resFreq, now, 0.04);

    // Guarantee CP4 never gets muffled under 4.2kHz on Akrapovic/Termignoni
    const lpMinCeiling = arch === 'cp4' ? 4600 : 0;
    const maxLp = Math.min(11500, Math.max(lpMinCeiling, exh.lpMaxHz * ap.lpScale));
    const rawCut =
      420 +
      normRpm * (maxLp * 0.82) +
      throttle * (maxLp * 0.22) +
      (arch === 'shiftcam_i4' && rpm > 9000 ? 680 : 0);
    const cutoff = Math.min(maxLp, Math.max(320, rawCut));
    this.engineFilter?.frequency.setTargetAtTime(cutoff, now, 0.04);

    const jetAmt = active
      ? exh.noiseJetGain * ap.jetScale * (0.24 + throttle * 0.76) * Math.pow(Math.min(1, normRpm), 1.25)
      : exh.noiseJetGain * ap.jetScale * 0.08;
    this.jetGain?.gain.setTargetAtTime(jetAmt, now, 0.05);
    this.jetFilter?.frequency.setTargetAtTime(resFreq * 1.2 + normRpm * (arch === 'cp4' ? 880 : 980), now, 0.05);

    const windAmt = active ? Math.pow(Math.min(1, speedKmh / 310), 1.6) * 0.22 : 0;
    this.windGain?.gain.setTargetAtTime(windAmt, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(320 + speedKmh * 4.5, now, 0.08);

    const onCurb = active && surface === 'curb' && speedKmh > 18;
    this.curbGain?.gain.setTargetAtTime(onCurb ? Math.min(0.28, speedKmh / 320) : 0, now, 0.03);
    if (onCurb) {
      this.curbLfo?.frequency.setTargetAtTime(16 + speedKmh * 0.14, now, 0.05);
    }

    const offTrack = active && (surface === 'gravel' || surface === 'grass') && speedKmh > 8;
    this.gravelGain?.gain.setTargetAtTime(
      offTrack ? (surface === 'gravel' ? 0.28 : 0.16) * Math.min(1, speedKmh / 90) : 0,
      now,
      0.04
    );

    // Dynamic stadium crowd cheering scaled by grandstand proximity + event burst swells
    // Boosted clearly so spectators are vividly audible past every grandstand around the circuit!
    const crowdLevel = active
      ? Math.min(1.65, 0.14 + crowdProximity * 0.95 + this.crowdBoost * 1.1)
      : 0;
    this.crowdRumbleGain?.gain.setTargetAtTime(crowdLevel * 0.34, now, 0.12);
    this.crowdCheerGain?.gain.setTargetAtTime(crowdLevel * 0.38, now, 0.10);
    this.crowdAirGain?.gain.setTargetAtTime(Math.max(0, crowdLevel - 0.08) * 0.14, now, 0.12);
  }

  /**
   * Dedicated standalone exhaust backfire "PẶC!" detonation — completely distinct from engine/shift sound!
   * Layered acoustic model:
   *  1. Tight explosive chest thump (rapid pitch drop)
   *  2. Hollow muffler pipe cavity pop (bandpass noise burst scaled by pipe length)
   *  3. Sharp supersonic snap crack transient cutting cleanly ABOVE the engine note!
   */
  triggerBackfireBang(intensity = 1.0) {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const out = this.backfireBus ?? this.masterGain;
    const exType = this.exhaustType;
    const exh = EXHAUST_SPECS[exType] ?? EXHAUST_SPECS.stock;
    const archPitch =
      this.engineArch === 'cp4'
        ? 0.84
        : this.engineArch === 'v4'
          ? 0.88
          : this.engineArch === 'screamer_i4'
            ? 1.16
            : 1.06;
    const t0 = this.ctx.currentTime;
    const jitter = 0.9 + Math.random() * 0.22; // organic per-pop variation so pặc-pặc-pặc-pặc feels alive!
    const amp = Math.max(0.3, Math.min(1.35, intensity));
    const pipeVol =
      exType === 'austin_racing'
        ? 1.25
        : exType === 'sc_project'
          ? 1.18
          : exType === 'termignoni'
            ? 1.15
            : exType === 'akrapovic'
              ? 1.05
              : 0.62;
    const attack = 0.0018;

    // 1. Punchy low detonation body (gives real "PẶC!" weight & impact)
    const bodyStartHz =
      (exType === 'austin_racing' ? 285 : exType === 'sc_project' ? 245 : exType === 'termignoni' ? 195 : exType === 'akrapovic' ? 165 : 145) *
      archPitch *
      jitter;
    const bodyDur = exType === 'akrapovic' || exType === 'termignoni' ? 0.115 : 0.072;
    const thump = this.ctx.createOscillator();
    thump.type = exType === 'austin_racing' || exType === 'sc_project' ? 'sawtooth' : 'triangle';
    thump.frequency.setValueAtTime(bodyStartHz, t0);
    thump.frequency.exponentialRampToValueAtTime(42, t0 + bodyDur);
    const thumpLP = this.ctx.createBiquadFilter();
    thumpLP.type = 'lowpass';
    thumpLP.frequency.value = exType === 'austin_racing' ? 1350 : exType === 'sc_project' ? 1100 : 720;
    const thumpG = this.ctx.createGain();
    const tPeak = Math.min(0.85, 0.56 * pipeVol * amp);
    thumpG.gain.setValueAtTime(0.001, t0);
    thumpG.gain.linearRampToValueAtTime(tPeak, t0 + attack);
    thumpG.gain.exponentialRampToValueAtTime(0.001, t0 + bodyDur + 0.015);
    thump.connect(thumpLP);
    thumpLP.connect(thumpG);
    thumpG.connect(out);
    thump.onended = () => {
      thump.disconnect();
      thumpLP.disconnect();
      thumpG.disconnect();
    };
    thump.start(t0);
    thump.stop(t0 + bodyDur + 0.03);

    // 2. Hollow exhaust-pipe cavity blast (the signature "PẶC" tone!)
    const cavityHz =
      (exType === 'austin_racing' ? 1620 : exType === 'sc_project' ? 1280 : exType === 'termignoni' ? 760 : exType === 'akrapovic' ? 600 : 540) *
      archPitch *
      jitter;
    const cavityDur = exType === 'austin_racing' ? 0.068 : exType === 'sc_project' ? 0.078 : 0.115;
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    const cavityBP = this.ctx.createBiquadFilter();
    cavityBP.type = 'bandpass';
    cavityBP.frequency.setValueAtTime(cavityHz, t0);
    cavityBP.frequency.exponentialRampToValueAtTime(cavityHz * 0.55, t0 + cavityDur);
    cavityBP.Q.value = exType === 'austin_racing' ? 3.4 : exType === 'sc_project' ? 2.8 : 1.9;
    const cavityG = this.ctx.createGain();
    const cPeak = Math.min(0.95, 0.72 * pipeVol * amp * (0.75 + exh.popGainMult * 0.2));
    cavityG.gain.setValueAtTime(0.001, t0);
    cavityG.gain.linearRampToValueAtTime(cPeak, t0 + attack);
    cavityG.gain.exponentialRampToValueAtTime(0.001, t0 + cavityDur);
    noiseSrc.connect(cavityBP);
    cavityBP.connect(cavityG);
    cavityG.connect(out);
    noiseSrc.onended = () => {
      noiseSrc.disconnect();
      cavityBP.disconnect();
      cavityG.disconnect();
    };
    noiseSrc.start(t0, Math.random() * 1.2, cavityDur + 0.02);

    // 3. Sharp dry supersonic crack transient ("ẶC!") — cuts straight ABOVE the engine drone!
    const snapSrc = this.ctx.createBufferSource();
    snapSrc.buffer = this.noiseBuffer;
    const snapBP = this.ctx.createBiquadFilter();
    snapBP.type = 'bandpass';
    snapBP.frequency.setValueAtTime((exType === 'austin_racing' ? 3400 : exType === 'sc_project' ? 2850 : 2150) * jitter, t0);
    snapBP.Q.value = exType === 'austin_racing' || exType === 'sc_project' ? 2.2 : 1.6;
    const snapG = this.ctx.createGain();
    const sPeak = Math.min(0.88, (exType === 'stock' ? 0.22 : 0.62) * pipeVol * amp);
    snapG.gain.setValueAtTime(0.001, t0);
    snapG.gain.linearRampToValueAtTime(sPeak, t0 + 0.001);
    snapG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.032);
    snapSrc.connect(snapBP);
    snapBP.connect(snapG);
    snapG.connect(out);
    snapSrc.onended = () => {
      snapSrc.disconnect();
      snapBP.disconnect();
      snapG.disconnect();
    };
    snapSrc.start(t0, Math.random() * 1.2, 0.045);
  }

  triggerExhaustPop() {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.popCooldown > 0) return;
    this.popCooldown = 0.04;
    this.triggerBackfireBang(1.0);
  }

  /** Pure mechanical quickshifter cut/click (kept cleanly separate from exhaust backfire pops!) */
  triggerShiftBeep(isUp: boolean) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isUp ? 190 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(isUp ? 95 : 220, now + 0.048);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.068);
  }

  triggerShiftReject() {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.08);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  triggerCountdownBeep(isGo: boolean) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isGo ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    const dur = isGo ? 0.42 : 0.16;
    g.gain.setValueAtTime(isGo ? 0.2 : 0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = isGo ? 2200 : 1400;

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  triggerImpact(intensity: number, isHeavyCrash: boolean) {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const amt = Math.max(0.15, Math.min(1, intensity));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isHeavyCrash ? 140 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (isHeavyCrash ? 0.34 : 0.14));
    g.gain.setValueAtTime(amt * (isHeavyCrash ? 0.65 : 0.32), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isHeavyCrash ? 0.36 : 0.16));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isHeavyCrash ? 0.38 : 0.18));

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isHeavyCrash ? 750 : 1150, now);
    bp.frequency.exponentialRampToValueAtTime(260, now + (isHeavyCrash ? 0.65 : 0.18));
    bp.Q.value = 1.0;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(amt * (isHeavyCrash ? 0.48 : 0.22), now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (isHeavyCrash ? 0.72 : 0.2));
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + (isHeavyCrash ? 0.75 : 0.22));
  }

  dispose() {
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // ignore close errors
      }
      this.ctx = null;
    }
    this.initialized = false;
  }
}
