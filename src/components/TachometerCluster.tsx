import React from 'react';
import { BIKE_MODELS, type BikeModelId } from '../game/bikes';
import { EXHAUST_SPECS, type ExhaustUpgrade, type TransmissionMode } from '../game/types';

interface TachometerClusterProps {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  minUpshiftRpm: number;
  shiftRejectedLowRpm: boolean;
  gear: number;
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  brakeWear?: number;
  brakeEfficiency?: number;
  transmission: TransmissionMode;
  bikeModel?: BikeModelId;
  exhaust?: ExhaustUpgrade;
  leanDeg?: number;
  tcsEnabled?: boolean;
  launchControlEnabled?: boolean;
  tcsActive?: boolean;
  absActive?: boolean;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onToggleTransmission: () => void;
}

const BRAND_TFT_THEME: Record<
  BikeModelId,
  {
    accent: string;
    border: string;
    shiftHigh: string;
    gearBg: string;
    tag: string;
  }
> = {
  ducati_v4s: {
    accent: '#ef4444',
    border: 'rgba(239,68,68,0.42)',
    shiftHigh: '#ef4444',
    gearBg: 'rgba(220,38,38,0.16)',
    tag: 'DESMO V4',
  },
  yamaha_r1: {
    accent: '#38bdf8',
    border: 'rgba(56,189,248,0.42)',
    shiftHigh: '#38bdf8',
    gearBg: 'rgba(14,165,233,0.16)',
    tag: 'CP4 CROSSPLANE',
  },
  bmw_s1000rr: {
    accent: '#3b82f6',
    border: 'rgba(59,130,246,0.45)',
    shiftHigh: '#ef4444',
    gearBg: 'rgba(0,102,177,0.2)',
    tag: 'M SHIFTCAM',
  },
  honda_cbr1000rrr: {
    accent: '#f97316',
    border: 'rgba(249,115,22,0.44)',
    shiftHigh: '#ef4444',
    gearBg: 'rgba(217,28,34,0.18)',
    tag: 'HRC SCREAMER',
  },
};

export const TachometerCluster: React.FC<TachometerClusterProps> = ({
  speedKmh,
  rpm,
  maxRpm,
  redlineRpm,
  minUpshiftRpm,
  shiftRejectedLowRpm,
  gear,
  throttle,
  frontBrake,
  rearBrake,
  brakeWear = 0,
  brakeEfficiency = 100,
  transmission,
  bikeModel = 'ducati_v4s',
  exhaust = 'stock',
  leanDeg = 0,
  tcsEnabled = true,
  launchControlEnabled = true,
  tcsActive = false,
  absActive = false,
  onShiftUp,
  onShiftDown,
  onToggleTransmission,
}) => {
  const spec = BIKE_MODELS[bikeModel];
  const theme = BRAND_TFT_THEME[bikeModel];
  const exhSpec = EXHAUST_SPECS[exhaust] ?? EXHAUST_SPECS.stock;

  const rpmFrac = Math.min(1, Math.max(0, rpm / maxRpm));
  const redline = rpm >= redlineRpm;
  const canUpshift = gear < 6 && rpm >= minUpshiftRpm;
  const totalSegs = 32;
  const litSegs = Math.round(rpmFrac * totalSegs);
  const shiftLedCount = 12;
  const shiftStart = 0.62;
  const litLeds =
    rpmFrac <= shiftStart
      ? 0
      : Math.min(
          shiftLedCount,
          Math.ceil(((rpmFrac - shiftStart) / (1 - shiftStart)) * shiftLedCount)
        );

  // Realistic coolant temperature drifting smoothly from ~84°C to ~99°C with RPM load
  const waterTempC = Math.round(84 + rpmFrac * 13 + (speedKmh > 250 ? -2 : 2));
  const absLean = Math.round(Math.abs(leanDeg));
  const leanSide = leanDeg < -1.2 ? 'L' : leanDeg > 1.2 ? 'R' : '·';
  const leanBarPct = Math.min(100, (absLean / 58) * 100);

  // Scale ticks evenly up to maxRpm (rounded to nearest 15K/16K display)
  const scaleMarks = [0, 3, 6, 9, 12, Math.round(maxRpm / 1000)];

  return (
    <div
      className="hud-panel rounded-xl px-3.5 py-2.5 w-[352px] pointer-events-auto select-none border"
      style={{ borderColor: redline ? '#ef4444' : theme.border }}
    >
      {/* Manufacturer TFT Header Strip */}
      <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-white/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-1.5 h-3.5 rounded-[1px] shrink-0"
            style={{ backgroundColor: theme.accent }}
          />
          <span className="font-display font-bold text-[11px] tracking-[0.14em] text-white truncate">
            {spec.brand} {spec.shortName.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="px-1.5 py-[1px] rounded text-[9px] font-telemetry font-bold tracking-wider"
            style={{ backgroundColor: exhSpec.badgeBg, color: exhSpec.badgeFg }}
          >
            {exhSpec.brand === 'AUSTIN RACING'
              ? 'AR GP1R'
              : exhSpec.brand === 'SC-PROJECT'
                ? 'SC CR-T'
                : exhSpec.brand === 'TERMIGNONI'
                  ? 'TERMI'
                  : exhSpec.brand === 'AKRAPOVIČ'
                    ? 'AKRA'
                    : 'OEM'}
          </span>
          <span className="text-[9px] font-telemetry text-slate-400 tracking-wider">
            RACE
          </span>
        </div>
      </div>

      {/* Top Shift-Light LED Strip */}
      <div className="grid grid-cols-12 gap-1 mb-1.5" aria-hidden="true">
        {Array.from({ length: shiftLedCount }).map((_, i) => {
          const lit = i < litLeds;
          const color =
            i < 5 ? '#22c55e' : i < 9 ? '#f59e0b' : theme.shiftHigh;
          return (
            <div
              key={i}
              className="h-[5px] rounded-[1px] transition-opacity duration-75"
              style={{
                backgroundColor: lit ? color : 'rgba(255,255,255,0.1)',
                boxShadow: lit ? `0 0 6px ${color}` : 'none',
              }}
            />
          );
        })}
      </div>

      {/* High-Resolution Segmented RPM Bar */}
      <div className="flex items-end gap-[2px] h-7 mb-1" aria-label="RPM Tachometer">
        {Array.from({ length: totalSegs }).map((_, i) => {
          const frac = i / (totalSegs - 1);
          const lit = i < litSegs;
          const isRed = frac >= redlineRpm / maxRpm;
          const isAmber = frac >= minUpshiftRpm / maxRpm;
          const color = isRed
            ? '#ef4444'
            : isAmber
              ? '#f59e0b'
              : frac >= 0.35
                ? theme.accent
                : '#e2e8f0';
          const h = 11 + Math.round(frac * 16);
          return (
            <div
              key={i}
              style={{
                height: `${h}px`,
                backgroundColor: lit ? color : 'rgba(255,255,255,0.11)',
              }}
              className="flex-1 rounded-[1px]"
            />
          );
        })}
      </div>

      {/* Clear Numbered RPM Scale + Exact Readout */}
      <div className="flex items-center justify-between text-[10px] font-telemetry leading-none mb-2">
        <div className="flex items-center gap-3.5 text-slate-400">
          {scaleMarks.map((mark) => (
            <span
              key={mark}
              className={mark >= Math.floor(redlineRpm / 1000) ? 'text-red-400 font-bold' : ''}
            >
              {mark}
            </span>
          ))}
        </div>
        <span
          className={`font-bold text-[11px] tracking-wide ${
            shiftRejectedLowRpm
              ? 'text-amber-300'
              : redline
                ? 'text-red-400'
                : canUpshift
                  ? 'text-amber-300'
                  : 'text-white'
          }`}
        >
          {shiftRejectedLowRpm
            ? 'RPM THẤP!'
            : `${(rpm / 1000).toFixed(1)}K`}
        </span>
      </div>

      {/* Core Telemetry Row: Speed + Electronics + Gear Selector */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col leading-none">
          <div className="flex items-baseline gap-1.5">
            <span className="font-telemetry font-bold text-[44px] tracking-tight text-white tabular-nums">
              {Math.round(speedKmh).toString().padStart(3, '0')}
            </span>
            <span className="text-[10px] font-display tracking-[0.18em] text-slate-400">
              KM/H
            </span>
          </div>

          <div className="flex items-center gap-1.5 mt-1.5">
            <button
              type="button"
              onClick={onToggleTransmission}
              title="Chuyển chế độ số Auto / Manual"
              className={`px-1.5 py-[2px] rounded text-[10px] font-telemetry font-bold border transition-colors ${
                transmission === 'manual'
                  ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                  : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/20'
              }`}
            >
              {transmission === 'manual' ? 'MAN' : 'AUTO'}
            </button>

            <span
              className={`px-1.5 py-[2px] rounded text-[9px] font-telemetry font-bold border ${
                tcsActive
                  ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                  : tcsEnabled
                    ? 'bg-white/5 border-white/10 text-slate-300'
                    : 'bg-red-500/15 border-red-400/40 text-red-300/80 line-through'
              }`}
            >
              TCS
            </span>
            <span
              className={`px-1.5 py-[2px] rounded text-[9px] font-telemetry font-bold border ${
                launchControlEnabled
                  ? 'bg-white/5 border-white/10 text-slate-300'
                  : 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 line-through'
              }`}
            >
              LC
            </span>
            <span
              className={`px-1.5 py-[2px] rounded text-[9px] font-telemetry font-bold border ${
                absActive
                  ? 'bg-red-500/30 border-red-400 text-red-200'
                  : 'bg-white/5 border-white/10 text-slate-400'
              }`}
            >
              ABS
            </span>
            <span className="text-[9px] font-telemetry text-slate-400 ml-0.5">
              H2O <strong className={waterTempC >= 96 ? 'text-amber-300' : 'text-slate-200'}>{waterTempC}°</strong>
            </span>
          </div>
        </div>

        {/* Framed Gear Box with Down / Up controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onShiftDown}
            disabled={gear <= 1}
            title="Giảm số (Q / Ctrl)"
            className="w-7 h-16 rounded-lg bg-white/10 hover:bg-white/20 active:bg-white/30 disabled:opacity-30 border border-white/15 font-telemetry font-bold text-base text-white flex items-center justify-center transition-colors"
          >
            -
          </button>

          <div
            className={`w-14 h-16 rounded-lg flex flex-col items-center justify-center border ${
              redline ? 'bg-red-600 border-red-300 text-white' : 'text-white'
            }`}
            style={
              redline
                ? undefined
                : {
                    backgroundColor: theme.gearBg,
                    borderColor: theme.border,
                  }
            }
          >
            <span className="text-[9px] tracking-[0.18em] text-white/75 font-display">
              GEAR
            </span>
            <span className="font-telemetry font-bold text-[36px] leading-none mt-0.5 tabular-nums">
              {gear}
            </span>
          </div>

          <button
            type="button"
            onClick={onShiftUp}
            disabled={gear >= 6}
            title={`Tăng số (E / Shift) · Cần ≥ ${(minUpshiftRpm / 1000).toFixed(1)}K RPM`}
            className={`w-7 h-16 rounded-lg border font-telemetry font-bold text-base flex items-center justify-center transition-colors disabled:opacity-30 ${
              shiftRejectedLowRpm
                ? 'bg-red-500/35 border-red-400 text-red-100'
                : canUpshift
                  ? 'bg-amber-500/25 hover:bg-amber-500/35 border-amber-400/70 text-amber-200'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-400'
            }`}
          >
            +
          </button>
        </div>
      </div>

      {/* Live Lean Angle + Throttle, Combined Brake & Pad Wear Telemetry Bars */}
      <div className="mt-2 pt-2 border-t border-white/10 grid grid-cols-[84px_1fr_1fr_1.35fr] gap-2 items-end">
        <div>
          <div className="flex justify-between text-[9px] font-telemetry mb-1">
            <span className="text-slate-400">LEAN</span>
            <span className={absLean >= 48 ? 'text-amber-300 font-bold' : 'text-white font-bold'}>
              {leanSide} {absLean}°
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-white/10 relative overflow-hidden">
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
            <div
              className="absolute top-0 bottom-0 transition-all duration-75"
              style={{
                backgroundColor: absLean >= 48 ? '#f59e0b' : theme.accent,
                width: `${leanBarPct / 2}%`,
                left: leanDeg >= 0 ? '50%' : `${50 - leanBarPct / 2}%`,
              }}
            />
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[9px] text-slate-400 mb-1">
            <span>THR</span>
            <span className="font-telemetry text-emerald-300 font-bold">
              {Math.round(throttle * 100)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-white/10 overflow-hidden">
            <div
              className="h-full bg-emerald-400"
              style={{ width: `${Math.round(throttle * 100)}%` }}
            />
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[9px] text-slate-400 mb-1">
            <span>BRK</span>
            <span className="font-telemetry text-red-300 font-bold">
              {Math.round(Math.max(frontBrake, rearBrake) * 100)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-white/10 overflow-hidden">
            <div
              className="h-full bg-red-500"
              style={{ width: `${Math.round(Math.max(frontBrake, rearBrake) * 100)}%` }}
            />
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[9px] text-slate-400 mb-1" title="Độ hao mòn má phanh (tối đa giảm 15% lực phanh, còn 85% hiệu quả)">
            <span>MÒN</span>
            <span
              className={`font-telemetry font-bold ${
                brakeWear >= 75
                  ? 'text-red-400'
                  : brakeWear >= 40
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              {brakeWear}% · {brakeEfficiency}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                brakeWear >= 75
                  ? 'bg-red-500'
                  : brakeWear >= 40
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, brakeWear))}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
