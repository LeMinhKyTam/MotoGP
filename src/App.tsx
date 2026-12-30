import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  AlertTriangle,
  CornerUpLeft,
  CornerUpRight,
  ArrowDown,
  Wrench,
  Users,
} from 'lucide-react';
import { GaragePanel } from './components/GaragePanel';
import { LeanGauge } from './components/LeanGauge';
import { TachometerCluster } from './components/TachometerCluster';
import { TrackMinimap } from './components/TrackMinimap';
import { BIKE_MODELS, BIKE_MODEL_LIST, type BikeModelId } from './game/bikes';
import { SuperbikeGameEngine } from './game/engine';
import {
  ASSIST_PRESETS,
  DEFAULT_LOADOUT,
  EXHAUST_SPECS,
  LIVERIES,
  TRACK_INFO,
  TRACK_LIST,
  WEATHER_PRESETS,
  WINDSCREEN_SPECS,
  type AssistPreset,
  type BikeLoadout,
  type ExhaustUpgrade,
  type GameMode,
  type GameSettings,
  type HudSnapshot,
  type LiveryId,
  type TrackId,
  type TrackMapPoint,
  type TransmissionMode,
  type WeatherPreset,
  type WindscreenUpgrade,
} from './game/types';

function formatLapTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--.---';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec - Math.floor(sec)) * 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

const STORAGE_LOADOUT_KEY = 'apex1000_loadout_v1';
const STORAGE_BIKE_MODEL_KEY = 'apex1000_bike_model_v1';
const STORAGE_MOTION_BLUR_KEY = 'apex1000_motion_blur_v1';
const STORAGE_MUTED_KEY = 'apex1000_muted_v1';
const STORAGE_CROWD_MUTED_KEY = 'apex1000_crowd_muted_v1';

function loadSavedLoadout(): BikeLoadout {
  try {
    const raw = localStorage.getItem(STORAGE_LOADOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<keyof BikeLoadout, string>>;
      let exhaust = parsed.exhaust ?? DEFAULT_LOADOUT.exhaust;
      if (exhaust === 'twin_underseat') exhaust = 'termignoni';
      else if (exhaust === 'gp_shorty') exhaust = 'sc_project';
      if (!(exhaust in EXHAUST_SPECS)) exhaust = DEFAULT_LOADOUT.exhaust;

      let windscreen = parsed.windscreen ?? DEFAULT_LOADOUT.windscreen;
      if (windscreen === 'iridium') windscreen = 'iridium_blue';
      if (!(windscreen in WINDSCREEN_SPECS)) windscreen = DEFAULT_LOADOUT.windscreen;

      return {
        ...DEFAULT_LOADOUT,
        ...(parsed as Partial<BikeLoadout>),
        exhaust: exhaust as ExhaustUpgrade,
        windscreen: windscreen as WindscreenUpgrade,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_LOADOUT };
}

function loadSavedBikeModel(): BikeModelId {
  try {
    const raw = localStorage.getItem(STORAGE_BIKE_MODEL_KEY);
    if (raw && raw in BIKE_MODELS) {
      return raw as BikeModelId;
    }
  } catch {
    // ignore storage errors
  }
  return 'ducati_v4s';
}

function loadSavedMotionBlur(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_MOTION_BLUR_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

function loadSavedMuted(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_MUTED_KEY);
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

function loadSavedCrowdMuted(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_CROWD_MUTED_KEY);
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

const INITIAL_SETTINGS: GameSettings = {
  mode: 'quick_race',
  trackId: 'gp_circuit',
  weather: 'golden_hour',
  assist: 'standard',
  transmission: 'auto',
  bikeModel: loadSavedBikeModel(),
  livery: 'racing_red',
  loadout: loadSavedLoadout(),
  tcsEnabled: true,
  absEnabled: true,
  launchControlEnabled: true,
  showBrakingAssist: true,
  motionBlurEnabled: loadSavedMotionBlur(),
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SuperbikeGameEngine | null>(null);

  const [settings, setSettings] = useState<GameSettings>(INITIAL_SETTINGS);
  const [muted, setMuted] = useState<boolean>(loadSavedMuted);
  const [crowdMuted, setCrowdMuted] = useState<boolean>(loadSavedCrowdMuted);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [minimap, setMinimap] = useState<{
    points: TrackMapPoint[];
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  }>({
    points: [],
    bounds: { minX: 0, maxX: 1, minZ: 0, maxZ: 1 },
  });

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new SuperbikeGameEngine(el, INITIAL_SETTINGS, (snap) => {
      setHud(snap);
      setMuted(snap.muted);
      setCrowdMuted(snap.crowdMuted);
    });
    engine.setMuted(loadSavedMuted());
    engine.setCrowdMuted(loadSavedCrowdMuted());
    engineRef.current = engine;
    setMinimap(engine.getTrackMinimapData());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const applySetting = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'loadout') {
        try {
          localStorage.setItem(STORAGE_LOADOUT_KEY, JSON.stringify(value));
        } catch {
          // ignore storage errors
        }
      } else if (key === 'bikeModel') {
        try {
          localStorage.setItem(STORAGE_BIKE_MODEL_KEY, String(value));
        } catch {
          // ignore storage errors
        }
      } else if (key === 'motionBlurEnabled') {
        try {
          localStorage.setItem(STORAGE_MOTION_BLUR_KEY, value ? '1' : '0');
        } catch {
          // ignore storage errors
        }
      }
      engineRef.current?.updateSettings({ [key]: value });
      if (key === 'trackId' && engineRef.current) {
        setMinimap(engineRef.current.getTrackMinimapData());
      }
      return next;
    });
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem(STORAGE_MUTED_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    engineRef.current?.setMuted(next);
  };

  const handleToggleCrowdMute = () => {
    const next = !crowdMuted;
    setCrowdMuted(next);
    try {
      localStorage.setItem(STORAGE_CROWD_MUTED_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    engineRef.current?.setCrowdMuted(next);
  };

  const phase = hud?.phase ?? 'menu';
  const liveryIds = Object.keys(LIVERIES) as LiveryId[];
  const weatherIds = Object.keys(WEATHER_PRESETS) as WeatherPreset[];
  const assistIds = Object.keys(ASSIST_PRESETS) as AssistPreset[];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090b0f] text-white">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* MENU / GARAGE TITLE OVERLAY — Positioned left so the live 3D orbiting bike stays clear in center-right */}
      {phase === 'menu' && (
        <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-10">
          {/* Top Brand Wordmark */}
          <div className="flex items-start justify-between">
            <div>
              <h1 className="font-display font-bold text-4xl md:text-6xl tracking-wider leading-none text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.75)]">
                APEX 1000
              </h1>
              <p className="mt-1.5 text-sm text-slate-200/85 tracking-wide drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
                Vale International Circuit · 1000cc Superbike Championship
              </p>
            </div>

            {hud?.bestLapTime !== null && hud?.bestLapTime !== undefined && (
              <div className="hud-panel rounded-lg px-4 py-2 text-right pointer-events-auto">
                <div className="text-[11px] text-slate-400 tracking-wider">Personal Best</div>
                <div className="font-telemetry font-bold text-xl text-white">
                  {formatLapTime(hud.bestLapTime)}
                </div>
              </div>
            )}
          </div>

          {/* Left-aligned sleek configuration panel leaving the hero bike clearly visible */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="hud-panel rounded-xl p-4 w-full max-w-[405px] max-h-[calc(100vh-150px)] overflow-y-auto pointer-events-auto space-y-2.5">
              {/* Manufacturer Superbike Model Picker */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-slate-400 tracking-wider">Superbike</span>
                  <span className="text-[10px] font-telemetry text-amber-300">
                    {BIKE_MODELS[settings.bikeModel].horsepower} HP · {BIKE_MODELS[settings.bikeModel].engineLabel}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {BIKE_MODEL_LIST.map((id) => {
                    const m = BIKE_MODELS[id];
                    const active = settings.bikeModel === id;
                    return (
                      <button
                        key={id}
                        onClick={() => applySetting('bikeModel', id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'bg-white/15 border-white text-white'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-display font-bold tracking-wider">{m.brand}</span>
                          <span className="w-2.5 h-2 rounded-sm" style={{ backgroundColor: m.primaryHex }} />
                        </div>
                        <div className="text-[11px] font-semibold leading-tight">{m.shortName}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Track / Map Selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-slate-400 tracking-wider">Chọn Map</span>
                  <span className="text-[10px] font-telemetry text-slate-300">
                    {TRACK_INFO[settings.trackId].lengthLabel}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-lg">
                  {TRACK_LIST.map((tid: TrackId) => {
                    const active = settings.trackId === tid;
                    return (
                      <button
                        key={tid}
                        onClick={() => applySetting('trackId', tid)}
                        className={`py-1.5 px-1.5 rounded-md text-[10px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-red-600 text-white'
                            : 'text-slate-300 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {TRACK_INFO[tid].shortName}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-300/85 mt-1 leading-snug">
                  {TRACK_INFO[settings.trackId].description}
                </div>
              </div>

              {/* Mode (only shown on GP circuit; practice & straight strip are always solo) */}
              {!TRACK_INFO[settings.trackId].soloOnly && (
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5 tracking-wider">Session Mode</div>
                  <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-lg">
                    {(['quick_race', 'time_attack'] as GameMode[]).map((m) => (
                      <button
                        key={m}
                        onClick={() => applySetting('mode', m)}
                        className={`py-1.5 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                          settings.mode === m
                            ? 'bg-red-600 text-white'
                            : 'text-slate-300 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {m === 'quick_race' ? 'Đua 3 Vòng (AI)' : 'Time Attack'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Weather / Lighting */}
              <div>
                <div className="text-[11px] text-slate-400 mb-1.5 tracking-wider">Time & Weather</div>
                <div className="grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-lg">
                  {weatherIds.map((w) => (
                    <button
                      key={w}
                      onClick={() => applySetting('weather', w)}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        settings.weather === w
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {WEATHER_PRESETS[w].name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Physics Assist with clear Vietnamese explanation */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-slate-400 tracking-wider">
                    Physics Preset (Độ khó vật lý)
                  </span>
                  <span className="text-[10px] font-telemetry text-amber-300">
                    Nghiêng max {ASSIST_PRESETS[settings.assist].maxLeanDeg}°
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-lg">
                  {assistIds.map((a) => (
                    <button
                      key={a}
                      onClick={() => applySetting('assist', a)}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        settings.assist === a
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {ASSIST_PRESETS[a].name.replace(' Assist', '')}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-slate-300/85 mt-1 leading-snug">
                  {settings.assist === 'arcade'
                    ? 'Dễ lái: tự giữ thăng bằng, bám đường cao, hầu như không trượt ngã.'
                    : settings.assist === 'standard'
                      ? 'Cân bằng: cho phép bốc đầu nhẹ & phanh ôm cua như thực tế.'
                      : 'Mô phỏng Pro: ga/phanh trần, nghiêng 58°, dễ văng đuôi nếu thốc ga gắt.'}
                </div>
              </div>

              {/* Transmission + Electronics */}
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="text-[11px] text-slate-400 mb-1.5 tracking-wider">Transmission</div>
                  <div className="grid grid-cols-2 gap-1 bg-white/5 p-1 rounded-lg">
                    {(['auto', 'manual'] as TransmissionMode[]).map((t) => (
                      <button
                        key={t}
                        onClick={() => applySetting('transmission', t)}
                        className={`py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                          settings.transmission === t
                            ? 'bg-white text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {t === 'auto' ? 'Auto' : 'Manual'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5 tracking-wider">Rider Aids</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => applySetting('tcsEnabled', !settings.tcsEnabled)}
                      title="Traction Control (Tắt TCS & LC để bốc đầu)"
                      className={`px-2 py-1.5 rounded-md text-[11px] font-telemetry font-bold border transition-colors ${
                        settings.tcsEnabled
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                          : 'bg-white/5 border-white/10 text-slate-500'
                      }`}
                    >
                      TCS
                    </button>
                    <button
                      onClick={() => applySetting('launchControlEnabled', !settings.launchControlEnabled)}
                      title="Launch Control / Anti-Wheelie (Tắt cả TCS & LC để bốc đầu)"
                      className={`px-2 py-1.5 rounded-md text-[11px] font-telemetry font-bold border transition-colors ${
                        settings.launchControlEnabled
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                          : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                      }`}
                    >
                      LC
                    </button>
                    <button
                      onClick={() => applySetting('absEnabled', !settings.absEnabled)}
                      className={`px-2 py-1.5 rounded-md text-[11px] font-telemetry font-bold border transition-colors ${
                        settings.absEnabled
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                          : 'bg-white/5 border-white/10 text-slate-500'
                      }`}
                    >
                      ABS
                    </button>
                    <button
                      onClick={() => applySetting('motionBlurEnabled', !settings.motionBlurEnabled)}
                      title="Bật / tắt hiệu ứng nhòe chuyển động (Motion Blur)"
                      className={`px-2 py-1.5 rounded-md text-[11px] font-telemetry font-bold border transition-colors ${
                        settings.motionBlurEnabled
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                          : 'bg-white/5 border-white/10 text-slate-500'
                      }`}
                    >
                      BLUR
                    </button>
                    <button
                      onClick={handleToggleMute}
                      title={muted ? 'Bật âm thanh (M)' : 'Tắt âm thanh (M)'}
                      className={`px-2 py-1.5 rounded-md border transition-colors flex items-center justify-center ${
                        muted
                          ? 'bg-red-500/20 border-red-400/60 text-red-300'
                          : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                      }`}
                    >
                      {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Crowd Audio Independent Toggle Row */}
              <div className="flex items-center justify-between bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <Users className="w-3.5 h-3.5 text-amber-300" />
                  <span>Tiếng hò reo khán giả</span>
                </div>
                <button
                  onClick={handleToggleCrowdMute}
                  className={`px-2.5 py-1 rounded text-[10px] font-telemetry font-bold border transition-colors ${
                    crowdMuted
                      ? 'bg-red-500/20 border-red-400/60 text-red-300'
                      : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                  }`}
                >
                  {crowdMuted ? 'TẮT' : 'BẬT'}
                </button>
              </div>

              {/* Bike Livery Picker */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-slate-400 tracking-wider">Bike Livery</span>
                  <span className="text-[11px] text-slate-200">{LIVERIES[settings.livery].name}</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {liveryIds.map((id) => {
                    const l = LIVERIES[id];
                    const active = settings.livery === id;
                    return (
                      <button
                        key={id}
                        onClick={() => applySetting('livery', id)}
                        title={l.name}
                        className={`h-9 rounded-lg border-2 flex items-center justify-center transition-transform ${
                          active ? 'border-white scale-[1.03]' : 'border-white/15 hover:border-white/50'
                        }`}
                        style={{ backgroundColor: l.hex }}
                      >
                        <span
                          className="w-5 h-1.5 rounded-sm"
                          style={{ backgroundColor: l.accentHex }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary CTAs */}
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <button
                  onClick={() => engineRef.current?.startRace()}
                  className="py-3 rounded-lg bg-red-600 hover:bg-red-500 active:scale-[0.99] transition-all font-display font-bold text-base tracking-[0.14em] text-white flex items-center justify-center gap-2 shadow-lg shadow-red-900/40"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {settings.trackId === 'straight_strip'
                    ? 'TEST TỐC ĐỘ'
                    : settings.trackId === 'practice'
                      ? 'VÀO TẬP LÁI'
                      : settings.mode === 'quick_race'
                        ? 'START RACE'
                        : 'TIME ATTACK'}
                </button>
                <button
                  onClick={() => engineRef.current?.openGarage()}
                  title="Xem 360° & Độ xe"
                  className="px-4 py-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 font-display font-bold text-xs tracking-wider flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Wrench className="w-4 h-4" />
                  ĐỘ XE 360°
                </button>
              </div>
            </div>

            {/* Quiet controls reference at bottom-right */}
            <div className="hud-panel rounded-lg px-4 py-2.5 text-xs text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1 pointer-events-auto">
              <span><strong className="text-white font-telemetry">W/S</strong> Ga &amp; Phanh</span>
              <span><strong className="text-white font-telemetry">A/D</strong> Nghiêng</span>
              <span><strong className="text-white font-telemetry">F/G</strong> Bốc/Hạ đầu</span>
              <span><strong className="text-white font-telemetry">T/R</strong> TCS/LC</span>
              <span><strong className="text-white font-telemetry">E/Q</strong> Số</span>
              <span><strong className="text-white font-telemetry">V</strong> Cam</span>
              <span><strong className="text-white font-telemetry">X</strong> Reset</span>
            </div>
          </div>
        </div>
      )}

      {/* INTERACTIVE 360° GARAGE & TUNING VIEWER */}
      {phase === 'garage' && (
        <GaragePanel
          bikeModel={settings.bikeModel}
          livery={settings.livery}
          loadout={settings.loadout}
          onChangeBikeModel={(id) => applySetting('bikeModel', id)}
          onChangeLivery={(id) => applySetting('livery', id)}
          onChangeLoadout={(next) => applySetting('loadout', next)}
          onToggleRider={(show) => engineRef.current?.setGarageShowRider(show)}
          onResetCamera={() => engineRef.current?.resetGarageCamera()}
          onBack={() => engineRef.current?.closeGarage()}
          onStartRace={() => engineRef.current?.startRace()}
        />
      )}

      {/* IN-GAME MINIMALIST HUD */}
      {hud && (phase === 'countdown' || phase === 'racing' || phase === 'paused') && (
        <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
          {/* TOP ROW: Position & Timing (left) | Minimap & Quick Buttons (right) */}
          <div className="flex items-start justify-between gap-4">
            {/* Top-Left Timing / Straight Strip Speed Cluster */}
            <div className="hud-panel rounded-lg px-4 py-2.5 flex items-center gap-5">
              {hud.trackId === 'straight_strip' ? (
                <>
                  <div className="leading-none">
                    <div className="text-[10px] tracking-[0.18em] text-amber-400">TOP SPEED</div>
                    <div className="font-telemetry font-bold text-3xl text-white mt-0.5 tabular-nums">
                      {Math.round(hud.peakSpeedKmh)}
                      <span className="text-xs text-slate-400 font-normal ml-1">KM/H</span>
                    </div>
                  </div>
                  <div className="leading-none border-l border-white/10 pl-4">
                    <div className="text-[10px] tracking-[0.18em] text-slate-400">QUÃNG ĐƯỜNG</div>
                    <div className="font-telemetry font-bold text-2xl text-white mt-0.5 tabular-nums">
                      {Math.round(hud.distanceM)}
                      <span className="text-xs text-slate-400 font-normal ml-1">/ 4500 M</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {hud.mode === 'quick_race' && hud.trackId === 'gp_circuit' && (
                    <div className="leading-none">
                      <div className="text-[10px] tracking-[0.18em] text-slate-400">POS</div>
                      <div className="font-telemetry font-bold text-3xl text-white mt-0.5">
                        P{hud.position}
                        <span className="text-sm text-slate-400 font-normal">/{hud.totalRacers}</span>
                      </div>
                    </div>
                  )}

                  <div className="leading-none border-l border-white/10 pl-4 first:border-l-0 first:pl-0">
                    <div className="text-[10px] tracking-[0.18em] text-slate-400">
                      {hud.trackId === 'practice' ? 'TẬP LÁI' : 'LAP'}
                    </div>
                    <div className="font-telemetry font-bold text-2xl text-white mt-0.5">
                      {hud.lap}
                      {hud.totalLaps > 0 && hud.trackId === 'gp_circuit' && (
                        <span className="text-sm text-slate-400 font-normal">/{hud.totalLaps}</span>
                      )}
                    </div>
                  </div>

                  <div className="leading-none border-l border-white/10 pl-4">
                    <div className="text-[10px] tracking-[0.18em] text-slate-400">CURRENT</div>
                    <div className="font-telemetry font-bold text-xl text-white mt-0.5">
                      {formatLapTime(hud.currentLapTime)}
                    </div>
                    <div className="text-[11px] font-telemetry text-slate-400 mt-1">
                      BEST {formatLapTime(hud.bestLapTime)}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Center-Top: Countdown Lights / GO Flash / Sector Delta / Braking Suggestion */}
            <div className="flex flex-col items-center gap-2 pt-1">
              {phase === 'countdown' && (
                <div className="hud-panel rounded-xl px-6 py-3 flex items-center gap-3">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const lit = 6 - hud.countdownValue >= n;
                    return (
                      <div
                        key={n}
                        className={`w-6 h-6 rounded-full border-2 ${
                          lit
                            ? 'bg-red-500 border-red-300 shadow-[0_0_16px_rgba(239,68,68,0.85)]'
                            : 'bg-zinc-900 border-zinc-700'
                        }`}
                      />
                    );
                  })}
                  <span className="ml-2 font-telemetry font-bold text-xl text-white">
                    {hud.countdownValue > 0 ? hud.countdownValue : 'GO'}
                  </span>
                </div>
              )}

              {hud.goFlash && phase === 'racing' && (
                <div className="px-6 py-2 rounded-lg bg-emerald-600/90 font-display font-bold text-2xl tracking-[0.2em] text-white shadow-lg">
                  LIGHTS OUT
                </div>
              )}

              {/* Race Start Weather Report Card (auto-shows when starting race, fades cleanly after 6s) */}
              {hud.showWeatherBanner && hud.weatherReport && (
                <div className="hud-panel rounded-xl px-4 py-2.5 border border-sky-400/35 text-center min-w-[270px]">
                  <div className="text-[10px] font-display tracking-[0.2em] text-sky-300 mb-1">
                    THỜI TIẾT TRƯỜNG ĐUA · {hud.weatherReport.presetName.toUpperCase()}
                  </div>
                  <div className="flex items-center justify-center gap-4 text-xs font-telemetry">
                    <span>
                      <span className="text-slate-400 mr-1">Không khí</span>
                      <strong className={hud.weatherReport.ambientTempC <= 14 ? 'text-cyan-300' : 'text-amber-300'}>
                        {hud.weatherReport.ambientTempC}°C
                      </strong>
                    </span>
                    <span>
                      <span className="text-slate-400 mr-1">Mặt đường</span>
                      <strong className="text-white">{hud.weatherReport.trackTempC}°C</strong>
                    </span>
                    <span>
                      <span className="text-slate-400 mr-1">Gió</span>
                      <strong className="text-white">{hud.weatherReport.windKmh} km/h</strong>
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-center gap-3 text-[11px] font-telemetry">
                    <span className="text-slate-300">Độ ẩm {hud.weatherReport.humidityPct}%</span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        hud.weatherReport.fogLevel === 'dense'
                          ? 'bg-cyan-500/30 text-cyan-200'
                          : hud.weatherReport.fogLevel === 'light'
                            ? 'bg-sky-500/25 text-sky-200'
                            : 'bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {hud.weatherReport.fogLabel}
                    </span>
                  </div>
                </div>
              )}

              {hud.hudToast && (
                <div className="px-4 py-1 rounded-full bg-slate-900/90 border border-white/25 text-xs font-telemetry font-bold tracking-wider text-amber-200 shadow-lg">
                  {hud.hudToast}
                </div>
              )}

              {hud.straightRunFinished && hud.trackId === 'straight_strip' && phase === 'racing' && (
                <div className="hud-panel rounded-xl px-5 py-2.5 border border-emerald-400/60 text-center">
                  <div className="text-[10px] font-display tracking-[0.2em] text-emerald-300">
                    ĐÃ QUA VẠCH 4.5 KM
                  </div>
                  <div className="font-telemetry font-bold text-xl text-white">
                    MAX SPEED: {Math.round(hud.peakSpeedKmh)} KM/H
                  </div>
                  <div className="text-[10px] text-slate-300">Nhấn R để xuất phát lại từ đầu</div>
                </div>
              )}

              {hud.crashed && phase === 'racing' && (
                <div className="px-5 py-2 rounded-lg bg-red-600/95 text-white font-display font-bold text-sm tracking-[0.16em] flex items-center gap-2 shadow-lg">
                  <AlertTriangle className="w-4 h-4" />
                  CRASHED · RESPAWNING IN {Math.max(0.1, hud.crashRespawnIn).toFixed(1)}S
                </div>
              )}

              {hud.wrongWay && !hud.crashed && phase === 'racing' && (
                <div className="px-4 py-1.5 rounded-lg bg-red-600/95 text-white font-display font-bold text-sm tracking-wider flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  WRONG WAY · PRESS X
                </div>
              )}

              {hud.sectorDeltaTimer > 0 && hud.sectorDelta !== null && (
                <div
                  className={`hud-panel rounded-lg px-4 py-1.5 font-telemetry font-bold text-sm ${
                    hud.sectorDelta <= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  SECTOR SPLIT {hud.sectorDelta <= 0 ? '' : '+'}
                  {hud.sectorDelta.toFixed(3)}s
                </div>
              )}

              {hud.cornerHint.active && !hud.wrongWay && !hud.goFlash && (
                <div className="hud-panel rounded-lg px-3.5 py-1.5 flex items-center gap-2.5">
                  {hud.cornerHint.direction === 'left' ? (
                    <CornerUpLeft className="w-5 h-5 text-red-400" />
                  ) : hud.cornerHint.direction === 'right' ? (
                    <CornerUpRight className="w-5 h-5 text-red-400" />
                  ) : (
                    <ArrowDown className="w-5 h-5 text-red-400" />
                  )}
                  <span className="font-display font-bold text-xs tracking-[0.16em] text-red-400">
                    BRAKE
                  </span>
                  <span className="font-telemetry font-bold text-lg text-white leading-none bg-white/10 px-2 py-0.5 rounded">
                    G{hud.cornerHint.suggestedGear}
                  </span>
                </div>
              )}
            </div>

            {/* Top-Right Minimap & Action Controls */}
            <div className="flex flex-col items-end gap-2">
              <TrackMinimap
                points={minimap.points}
                bounds={minimap.bounds}
                dots={hud.minimapDots}
              />

              {hud.weatherReport && (
                <div className="hud-panel rounded-md px-2.5 py-1 text-[10px] font-telemetry flex items-center gap-2 text-slate-200">
                  <span className={hud.weatherReport.ambientTempC <= 14 ? 'text-cyan-300 font-bold' : 'text-amber-300 font-bold'}>
                    {hud.weatherReport.ambientTempC}°C
                  </span>
                  <span className="text-slate-500">·</span>
                  <span>{hud.weatherReport.fogLabel}</span>
                </div>
              )}

              <div className="flex items-center gap-1.5 pointer-events-auto">
                <button
                  onClick={() => applySetting('tcsEnabled', !settings.tcsEnabled)}
                  title="Bật / Tắt TCS (Phím T)"
                  className={`hud-panel rounded-md px-2 py-1.5 text-[10px] font-telemetry font-bold border transition-colors ${
                    settings.tcsEnabled
                      ? 'border-amber-400/50 text-amber-300'
                      : 'border-cyan-400/50 text-cyan-300 bg-cyan-500/15'
                  }`}
                >
                  TCS (T)
                </button>
                <button
                  onClick={() => applySetting('launchControlEnabled', !settings.launchControlEnabled)}
                  title="Bật / Tắt Launch Control (Phím R)"
                  className={`hud-panel rounded-md px-2 py-1.5 text-[10px] font-telemetry font-bold border transition-colors ${
                    settings.launchControlEnabled
                      ? 'border-amber-400/50 text-amber-300'
                      : 'border-cyan-400/50 text-cyan-300 bg-cyan-500/15'
                  }`}
                >
                  LC (R)
                </button>
                <button
                  onClick={() => engineRef.current?.cycleCamera()}
                  title="Switch Camera (V)"
                  className="hud-panel rounded-md px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/15 flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {hud.cameraMode === 'chase'
                    ? 'Chase'
                    : hud.cameraMode === 'tail'
                      ? 'Tail'
                      : hud.cameraMode === 'cockpit'
                        ? 'Cockpit'
                        : 'Front'}
                </button>
                <button
                  onClick={handleToggleMute}
                  title="Toggle Audio (M)"
                  className="hud-panel rounded-md p-1.5 text-slate-200 hover:bg-white/15"
                >
                  {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => engineRef.current?.resetBikeOnTrack()}
                  title="Reset on Track (X)"
                  className="hud-panel rounded-md p-1.5 text-slate-200 hover:bg-white/15"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  onClick={() => engineRef.current?.togglePause()}
                  title="Pause (Esc)"
                  className="hud-panel rounded-md p-1.5 text-slate-200 hover:bg-white/15"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* BOTTOM ROW: Compact Controls Strip (left) | Lean Angle Gauge (center) | RPM/Speed/Gear Cluster (right) */}
          <div className="flex items-end justify-between gap-4">
            <div className="hidden sm:flex hud-panel rounded-lg px-3 py-1.5 items-center gap-3 text-[11px] text-slate-300">
              <span><strong className="text-white font-telemetry">WASD</strong> Lái &amp; Phanh</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-white font-telemetry">F/G</strong> Bốc/Hạ đầu</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-white font-telemetry">T/R</strong> TCS/LC</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-white font-telemetry">E/Q</strong> Số</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-white font-telemetry">V</strong> Cam</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-white font-telemetry">X</strong> Reset</span>
            </div>

            <LeanGauge
              leanDeg={hud.leanDeg}
              maxLeanDeg={hud.maxLeanDeg}
              wheelieDeg={hud.wheelieDeg}
              wheelieLocked={hud.wheelieLocked}
              tcsActive={hud.tcsActive}
              absActive={hud.absActive}
              lowsideWarning={hud.lowsideWarning}
            />

            <TachometerCluster
              speedKmh={hud.speedKmh}
              rpm={hud.rpm}
              maxRpm={hud.maxRpm}
              redlineRpm={hud.redlineRpm}
              minUpshiftRpm={hud.minUpshiftRpm}
              shiftRejectedLowRpm={hud.shiftRejectedLowRpm}
              gear={hud.gear}
              throttle={hud.throttle}
              frontBrake={hud.frontBrake}
              rearBrake={hud.rearBrake}
              brakeWear={hud.brakeWear}
              brakeEfficiency={hud.brakeEfficiency}
              transmission={hud.transmission}
              bikeModel={settings.bikeModel}
              exhaust={settings.loadout.exhaust}
              leanDeg={hud.leanDeg}
              tcsEnabled={hud.tcsEnabled}
              launchControlEnabled={hud.launchControlEnabled}
              tcsActive={hud.tcsActive}
              absActive={hud.absActive}
              onShiftUp={() => engineRef.current?.shiftUp()}
              onShiftDown={() => engineRef.current?.shiftDown()}
              onToggleTransmission={() => {
                const next = hud.transmission === 'auto' ? 'manual' : 'auto';
                applySetting('transmission', next);
              }}
            />
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {phase === 'paused' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55">
          <div className="hud-panel rounded-xl p-6 w-[320px] space-y-3 text-center">
            <h2 className="font-display font-bold text-2xl tracking-[0.16em] text-white">PAUSED</h2>
            <p className="text-xs text-slate-400">
              Lap {hud?.lap} · {formatLapTime(hud?.currentLapTime ?? 0)}
            </p>
            <div className="pt-2 space-y-2">
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-500 font-display font-bold tracking-wider text-sm"
              >
                RESUME
              </button>
              <button
                onClick={() => applySetting('motionBlurEnabled', !settings.motionBlurEnabled)}
                className={`w-full py-2 rounded-lg border text-xs font-telemetry font-bold tracking-wider transition-colors ${
                  settings.motionBlurEnabled
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 hover:bg-sky-500/30'
                    : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                }`}
              >
                MOTION BLUR: {settings.motionBlurEnabled ? 'BẬT' : 'TẮT'}
              </button>
              <button
                onClick={handleToggleMute}
                className={`w-full py-2 rounded-lg border text-xs font-telemetry font-bold tracking-wider transition-colors flex items-center justify-center gap-2 ${
                  muted
                    ? 'bg-red-500/20 border-red-400/60 text-red-200 hover:bg-red-500/30'
                    : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/30'
                }`}
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                ÂM THANH: {muted ? 'TẮT' : 'BẬT'}
              </button>
              <button
                onClick={handleToggleCrowdMute}
                className={`w-full py-2 rounded-lg border text-xs font-telemetry font-bold tracking-wider transition-colors flex items-center justify-center gap-2 ${
                  crowdMuted
                    ? 'bg-red-500/20 border-red-400/60 text-red-200 hover:bg-red-500/30'
                    : 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                KHÁN GIẢ: {crowdMuted ? 'TẮT' : 'BẬT'}
              </button>
              <button
                onClick={() => engineRef.current?.startRace()}
                className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/20 font-medium text-sm"
              >
                Restart Session
              </button>
              <button
                onClick={() => engineRef.current?.returnToMenu()}
                className="w-full py-2.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 text-sm"
              >
                Back to Garage
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RACE FINISH OVERLAY */}
      {hud && phase === 'finished' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4">
          <div className="hud-panel rounded-xl p-6 w-full max-w-[480px]">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="flex items-center gap-2 text-amber-400 text-xs font-display tracking-[0.18em]">
                  <Flag className="w-4 h-4" />
                  CHECKERED FLAG
                </div>
                <h2 className="font-display font-bold text-3xl text-white mt-0.5">
                  FINISHED P{hud.position}
                </h2>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400">Best Lap</div>
                <div className="font-telemetry font-bold text-lg text-white">
                  {formatLapTime(hud.bestLapTime)}
                </div>
              </div>
            </div>

            <div className="divide-y divide-white/10 border-y border-white/10 mb-5">
              {hud.standings.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between py-2.5 px-2 text-sm ${
                    s.isPlayer ? 'bg-white/10 rounded' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-telemetry font-bold w-6 text-slate-300">P{s.position}</span>
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
                    <span className={`font-medium ${s.isPlayer ? 'text-white' : 'text-slate-300'}`}>
                      {s.name} #{s.number}
                    </span>
                  </div>
                  <div className="font-telemetry text-xs text-slate-300 flex items-center gap-4">
                    <span>{formatLapTime(s.bestLap)}</span>
                    <span className="w-14 text-right text-slate-400">{s.gap}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => engineRef.current?.startRace()}
                className="py-2.5 rounded-lg bg-red-600 hover:bg-red-500 font-display font-bold tracking-wider text-sm"
              >
                RACE AGAIN
              </button>
              <button
                onClick={() => engineRef.current?.returnToMenu()}
                className="py-2.5 rounded-lg bg-white/10 hover:bg-white/20 font-medium text-sm"
              >
                Back to Garage
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
