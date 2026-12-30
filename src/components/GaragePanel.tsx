import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Play, RotateCcw, Wrench } from 'lucide-react';
import { BIKE_MODELS, BIKE_MODEL_LIST, type BikeModelId } from '../game/bikes';
import {
  computeBikePerfStats,
  EXHAUST_LIST,
  EXHAUST_SPECS,
  LIVERIES,
  WINDSCREEN_LIST,
  WINDSCREEN_SPECS,
  type AeroUpgrade,
  type BikeLoadout,
  type BrakeUpgrade,
  type EcuUpgrade,
  type LiveryId,
  type WheelUpgrade,
} from '../game/types';

interface GaragePanelProps {
  bikeModel: BikeModelId;
  livery: LiveryId;
  loadout: BikeLoadout;
  onChangeBikeModel: (id: BikeModelId) => void;
  onChangeLivery: (id: LiveryId) => void;
  onChangeLoadout: (next: BikeLoadout) => void;
  onToggleRider: (show: boolean) => void;
  onResetCamera: () => void;
  onBack: () => void;
  onStartRace: () => void;
}

function OptionGroup<T extends string>({
  title,
  value,
  options,
  onSelect,
}: {
  title: string;
  value: T;
  options: Array<{ id: T; label: string; tag: string }>;
  onSelect: (id: T) => void;
}) {
  return (
    <div>
      <div className="text-[11px] font-medium text-slate-400 tracking-wider mb-1.5">{title}</div>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelect(opt.id)}
              className={`rounded-lg border px-2 py-2 text-left transition-colors ${
                active
                  ? 'bg-red-600/25 border-red-400 text-white'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <div className="text-[11px] font-semibold leading-tight">{opt.label}</div>
              <div className={`text-[9px] mt-0.5 font-telemetry ${active ? 'text-red-200' : 'text-slate-400'}`}>
                {opt.tag}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StatBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className="flex justify-between text-[10px] mb-1">
        <span className="text-slate-300">{label}</span>
        <span className="font-telemetry font-bold text-white">{value}</span>
      </div>
      <div className="h-1.5 rounded bg-white/10 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${color}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

export const GaragePanel: React.FC<GaragePanelProps> = ({
  bikeModel,
  livery,
  loadout,
  onChangeBikeModel,
  onChangeLivery,
  onChangeLoadout,
  onToggleRider,
  onResetCamera,
  onBack,
  onStartRace,
}) => {
  const [showRider, setShowRider] = useState(false);
  const spec = BIKE_MODELS[bikeModel];
  const stats = computeBikePerfStats(loadout);
  const combinedMaxKmh = Math.round(
    stats.topSpeedMs * (spec.topSpeedMs / 86.2) * 3.6
  );
  const liveryIds = Object.keys(LIVERIES) as LiveryId[];

  const setPart = <K extends keyof BikeLoadout>(key: K, val: BikeLoadout[K]) => {
    onChangeLoadout({ ...loadout, [key]: val });
  };

  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex justify-between p-4 md:p-6">
      {/* Left side: clean header & 360° viewer hints, leaving bike fully open for dragging */}
      <div className="flex flex-col justify-between">
        <div className="flex items-center gap-3 pointer-events-auto">
          <button
            type="button"
            onClick={onBack}
            className="hud-panel rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/15 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            Quay lại
          </button>
          <div>
            <h2 className="font-display font-bold text-2xl tracking-wider text-white flex items-center gap-2 drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
              <Wrench className="w-5 h-5 text-amber-400" />
              GARAGE &amp; ĐỘ XE
            </h2>
            <p className="text-[11px] text-slate-200/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
              Kéo chuột để xoay 360° · Cuộn để phóng to / thu nhỏ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              const next = !showRider;
              setShowRider(next);
              onToggleRider(next);
            }}
            className="hud-panel rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/15 flex items-center gap-1.5"
          >
            {showRider ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            {showRider ? 'Ẩn người lái' : 'Hiện người lái'}
          </button>
          <button
            type="button"
            onClick={onResetCamera}
            className="hud-panel rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/15 flex items-center gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            Đặt lại góc nhìn
          </button>
        </div>
      </div>

      {/* Right side: compact scrollable tuning drawer */}
      <div className="hud-panel rounded-xl p-4 w-full max-w-[368px] pointer-events-auto flex flex-col max-h-full overflow-y-auto space-y-3.5">
        {/* Manufacturer Superbike Picker */}
        <div className="pb-3 border-b border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-display font-bold tracking-[0.16em] text-amber-400">
              CHỌN DÒNG XE
            </span>
            <span className="text-[10px] font-telemetry text-slate-300">{spec.brand} #{spec.number}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {BIKE_MODEL_LIST.map((id) => {
              const m = BIKE_MODELS[id];
              const active = id === bikeModel;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeBikeModel(id)}
                  className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'bg-white/15 border-white text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-display font-bold tracking-wider">{m.brand}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: m.primaryHex }}
                    />
                  </div>
                  <div className="text-[11px] font-semibold leading-tight mt-0.5">{m.shortName}</div>
                  <div className="text-[9px] font-telemetry text-slate-400 mt-0.5">
                    {m.horsepower} HP · {m.wetWeightKg} kg
                  </div>
                </button>
              );
            })}
          </div>
          <div className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-2 space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-telemetry text-slate-200">
              <span>{spec.engineLabel}</span>
              <span>{spec.torqueNm} Nm</span>
              <span>{spec.wheelbaseMm} mm</span>
              <span>{(spec.maxRpm / 1000).toFixed(1)}k RPM</span>
            </div>
            <p className="text-[10px] text-slate-300 leading-snug">{spec.feelNote}</p>
            <div className="text-[9px] text-amber-300/90 font-telemetry">TFT: {spec.dashThemeName}</div>
          </div>
        </div>

        {/* Live Performance Bars */}
        <div className="pb-3 border-b border-white/10 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-display font-bold tracking-[0.16em] text-amber-400">
              THÔNG SỐ HIỆU NĂNG
            </span>
            <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
              {stats.hpDelta > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  +{stats.hpDelta.toFixed(1)} HP
                </span>
              )}
              {stats.weightSavedKg > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30">
                  -{stats.weightSavedKg.toFixed(1)} kg
                </span>
              )}
              <span className="text-slate-300">{combinedMaxKmh} KM/H</span>
            </div>
          </div>
          <StatBar label="Nước đề (Launch)" value={stats.launchRating} color="bg-orange-500" />
          <StatBar label="Công suất" value={stats.powerRating} color="bg-emerald-500" />
          <StatBar label="Tốc độ tối đa (Hậu)" value={stats.speedRating} color="bg-sky-500" />
          <StatBar label="Lực phanh" value={stats.brakeRating} color="bg-red-500" />
          <StatBar label="Bám đường / Aero" value={stats.aeroRating} color="bg-amber-500" />
          <StatBar label="Độ linh hoạt" value={stats.agilityRating} color="bg-violet-400" />
        </div>

        {/* Livery */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wider">Tem &amp; Màu sơn</span>
            <span className="text-[11px] text-white">{LIVERIES[livery].name}</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {liveryIds.map((id) => {
              const l = LIVERIES[id];
              const active = id === livery;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeLivery(id)}
                  className={`h-8 rounded-lg border-2 flex items-center justify-center ${
                    active ? 'border-white scale-[1.03]' : 'border-white/15 hover:border-white/50'
                  }`}
                  style={{ backgroundColor: l.hex }}
                >
                  <span className="w-5 h-1.5 rounded-sm" style={{ backgroundColor: l.accentHex }} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Real-Brand Exhaust Selector */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wider">
              Ống xả (Exhaust Brand)
            </span>
            <span className="text-[10px] font-telemetry text-amber-300">
              {EXHAUST_SPECS[loadout.exhaust]?.soundTag ?? EXHAUST_SPECS.stock.soundTag}
            </span>
          </div>
          <div className="space-y-1.5">
            {EXHAUST_LIST.map((id) => {
              const ex = EXHAUST_SPECS[id];
              const active = loadout.exhaust === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPart('exhaust', id)}
                  className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-red-600/20 border-red-400 text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="px-1.5 py-[1px] rounded text-[8px] font-telemetry font-bold tracking-wider shrink-0"
                        style={{ backgroundColor: ex.badgeBg, color: ex.badgeFg }}
                      >
                        {ex.brand}
                      </span>
                      <span className="text-[11px] font-semibold truncate">{ex.label}</span>
                      <span
                        className={`px-1 py-[1px] rounded text-[8px] font-telemetry font-bold shrink-0 ${
                          ex.role === 'low_end'
                            ? 'bg-orange-500/20 text-orange-300 border border-orange-400/30'
                            : ex.role === 'top_end'
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                              : 'bg-white/10 text-slate-300 border border-white/15'
                        }`}
                      >
                        {ex.roleLabel}
                      </span>
                    </div>
                    <div className="text-[9px] text-slate-400 mt-0.5 truncate">
                      {ex.styleTag} · {ex.soundTag}
                    </div>
                  </div>
                  <div className="text-right font-telemetry text-[9px] shrink-0 leading-tight">
                    <div className={ex.hpDelta > 0 ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
                      {ex.hpDelta > 0 ? `+${ex.hpDelta} HP` : 'OEM'}
                    </div>
                    <div className={ex.topSpeedDeltaMs > 0 ? 'text-sky-300' : 'text-slate-500'}>
                      {ex.topSpeedDeltaMs > 0 ? `+${Math.round(ex.topSpeedDeltaMs * 3.6)} km/h` : 'Chuẩn'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <OptionGroup<AeroUpgrade>
          title="Cánh gió (Aero)"
          value={loadout.aero}
          onSelect={(v) => setPart('aero', v)}
          options={[
            { id: 'stock', label: 'Trơn', tag: 'Nhẹ cản' },
            { id: 'biplane', label: 'Cánh đơn', tag: '+5% Grip' },
            { id: 'gp_full', label: 'Full GP Aero', tag: '+11% Grip' },
          ]}
        />

        <OptionGroup<BrakeUpgrade>
          title="Hệ thống phanh"
          value={loadout.brakes}
          onSelect={(v) => setPart('brakes', v)}
          options={[
            { id: 'stock', label: 'Đĩa thép', tag: 'Tiêu chuẩn' },
            { id: 'brembo_gold', label: 'Heo vàng', tag: '+12% BRK' },
            { id: 'carbon_ceramic', label: 'Carbon-Gốm', tag: '+24% BRK' },
          ]}
        />

        <OptionGroup<WheelUpgrade>
          title="Mâm xe (Wheels)"
          value={loadout.wheels}
          onSelect={(v) => setPart('wheels', v)}
          options={[
            { id: 'stock', label: 'Đúc 5 chấu', tag: 'Tiêu chuẩn' },
            { id: 'forged_mag', label: 'Magie vàng', tag: '+11% AGI' },
            { id: 'carbon_aero', label: 'Carbon Aero', tag: '+19% AGI' },
          ]}
        />

        {/* Double-Bubble Windscreen Tint Color Swatches */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wider">
              Kính chắn gió (Double-Bubble)
            </span>
            <span className="text-[11px] text-white font-medium">
              {WINDSCREEN_SPECS[loadout.windscreen]?.label ?? WINDSCREEN_SPECS.smoked.label}
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {WINDSCREEN_LIST.map((id) => {
              const ws = WINDSCREEN_SPECS[id];
              const active = loadout.windscreen === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={ws.label}
                  onClick={() => setPart('windscreen', id)}
                  className={`h-8 rounded-lg border-2 flex items-center justify-center transition-transform relative overflow-hidden ${
                    active ? 'border-white scale-[1.06]' : 'border-white/20 hover:border-white/60'
                  }`}
                  style={{ backgroundColor: ws.swatchHex }}
                >
                  <span
                    className="absolute inset-0 opacity-45"
                    style={{
                      background:
                        'linear-gradient(135deg, rgba(255,255,255,0.65) 0%, rgba(255,255,255,0) 55%)',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <OptionGroup<EcuUpgrade>
          title="Tuning ECU"
          value={loadout.ecu}
          onSelect={(v) => setPart('ecu', v)}
          options={[
            { id: 'street', label: 'Street', tag: 'Tiêu chuẩn' },
            { id: 'track', label: 'Track Map', tag: '+7% PWR' },
            { id: 'race_spec', label: 'Race Spec', tag: '+15% PWR' },
          ]}
        />

        <button
          type="button"
          onClick={onStartRace}
          className="w-full py-2.5 mt-1 rounded-lg bg-red-600 hover:bg-red-500 active:scale-[0.99] transition-all font-display font-bold text-sm tracking-[0.14em] text-white flex items-center justify-center gap-2"
        >
          <Play className="w-4 h-4 fill-current" />
          VÀO ĐUA NGAY
        </button>
      </div>
    </div>
  );
};
