import React from 'react';

interface LeanGaugeProps {
  leanDeg: number; // negative = left, positive = right
  maxLeanDeg: number;
  wheelieDeg: number;
  wheelieLocked?: boolean;
  tcsActive: boolean;
  absActive: boolean;
  lowsideWarning: boolean;
}

export const LeanGauge: React.FC<LeanGaugeProps> = ({
  leanDeg,
  maxLeanDeg,
  wheelieDeg,
  wheelieLocked = false,
  tcsActive,
  absActive,
  lowsideWarning,
}) => {
  const absLean = Math.min(65, Math.abs(leanDeg));
  const clampedAngle = Math.max(-65, Math.min(65, leanDeg));

  const cx = 100;
  const cy = 92;
  const r = 74;

  // Map -65..+65 deg into SVG arc centered at top (-90 deg)
  const polar = (degFromTop: number, radius = r) => {
    const rad = ((degFromTop - 90) * Math.PI) / 180;
    return {
      x: cx + Math.cos(rad) * radius,
      y: cy + Math.sin(rad) * radius,
    };
  };

  const arcStart = polar(-65);
  const arcEnd = polar(65);
  const trackD = `M ${arcStart.x.toFixed(1)} ${arcStart.y.toFixed(1)} A ${r} ${r} 0 0 1 ${arcEnd.x.toFixed(1)} ${arcEnd.y.toFixed(1)}`;

  const fillStart = polar(clampedAngle >= 0 ? 0 : clampedAngle);
  const fillEnd = polar(clampedAngle >= 0 ? clampedAngle : 0);
  const fillD =
    absLean > 0.5
      ? `M ${fillStart.x.toFixed(1)} ${fillStart.y.toFixed(1)} A ${r} ${r} 0 0 1 ${fillEnd.x.toFixed(1)} ${fillEnd.y.toFixed(1)}`
      : '';

  const pointer = polar(clampedAngle, r);
  const arcColor =
    lowsideWarning || absLean >= maxLeanDeg - 3
      ? '#ef4444'
      : absLean >= 42
        ? '#f59e0b'
        : '#38bdf8';

  return (
    <div className="flex flex-col items-center pointer-events-none">
      <div className="hud-panel rounded-lg px-3.5 pt-2 pb-1.5 flex flex-col items-center">
        <svg width={200} height={96} viewBox="0 0 200 104" aria-label="Lean Angle Gauge">
          {/* Background arc */}
          <path d={trackD} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={7} strokeLinecap="round" />

          {/* Tick marks at -60, -45, -30, 0, +30, +45, +60 */}
          {[-60, -45, -30, 0, 30, 45, 60].map((t) => {
            const p1 = polar(t, r - 8);
            const p2 = polar(t, r + 6);
            return (
              <line
                key={t}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={t === 0 ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.28)'}
                strokeWidth={t === 0 ? 2 : 1.2}
              />
            );
          })}

          {/* Dynamic fill arc */}
          {fillD && (
            <path d={fillD} fill="none" stroke={arcColor} strokeWidth={7} strokeLinecap="round" />
          )}

          {/* Needle indicator dot */}
          <circle cx={pointer.x} cy={pointer.y} r={5} fill="#ffffff" stroke={arcColor} strokeWidth={2} />

          {/* Degree readout */}
          <text
            x={cx}
            y={cy - 20}
            textAnchor="middle"
            className="font-telemetry"
            fill="#f8fafc"
            fontSize={30}
            fontWeight={700}
          >
            {Math.round(absLean)}°
          </text>
          <text
            x={cx}
            y={cy - 2}
            textAnchor="middle"
            fill="rgba(203,213,225,0.8)"
            fontSize={10}
            fontWeight={600}
            letterSpacing="0.14em"
          >
            {absLean < 2 ? 'LEAN' : leanDeg > 0 ? 'RIGHT' : 'LEFT'}
          </text>
        </svg>

        {/* Electronic Aids inline unboxed text */}
        <div className="flex items-center gap-3 text-[11px] font-telemetry font-semibold tracking-wider -mt-1">
          <span className={tcsActive ? 'text-amber-400' : 'text-slate-500'}>TCS</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={absActive ? 'text-amber-400' : 'text-slate-500'}>ABS</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={wheelieDeg > 3.5 ? 'text-cyan-400' : 'text-slate-500'}>
            {wheelieDeg > 3.5 ? `WHL ${Math.round(wheelieDeg)}°` : 'WHL'}
          </span>
        </div>
      </div>

      {wheelieLocked && (
        <div className="mt-1.5 px-2.5 py-0.5 rounded bg-cyan-600/90 text-[10px] font-display font-bold tracking-wider text-white">
          TẮT TCS &amp; LC ĐỂ BỐC ĐẦU
        </div>
      )}

      {!wheelieLocked && wheelieDeg >= 42 && (
        <div className="mt-1.5 px-2.5 py-0.5 rounded bg-amber-500/95 text-[10px] font-display font-bold tracking-widest text-slate-950">
          {wheelieDeg >= 52 ? 'CẢNH BÁO LẬT XE!' : 'ĐIỂM CÂN BẰNG'}
        </div>
      )}

      {lowsideWarning && (
        <div className="mt-1.5 px-2.5 py-0.5 rounded bg-red-600/90 text-[11px] font-display font-bold tracking-widest text-white">
          GRIP LIMIT
        </div>
      )}
    </div>
  );
};
