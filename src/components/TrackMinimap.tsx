import React, { useMemo } from 'react';
import type { MinimapDot, TrackMapPoint } from '../game/types';

interface TrackMinimapProps {
  points: TrackMapPoint[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  dots: MinimapDot[];
}

export const TrackMinimap: React.FC<TrackMinimapProps> = ({ points, bounds, dots }) => {
  const size = 148;
  const pad = 16;

  const { pathD, mapX, mapZ, startPt } = useMemo(() => {
    const spanX = Math.max(1, bounds.maxX - bounds.minX);
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
    const scale = (size - pad * 2) / Math.max(spanX, spanZ);
    const offX = (size - spanX * scale) * 0.5;
    const offZ = (size - spanZ * scale) * 0.5;

    const mx = (x: number) => offX + (x - bounds.minX) * scale;
    const mz = (z: number) => offZ + (z - bounds.minZ) * scale;

    if (points.length === 0) {
      return { pathD: '', mapX: mx, mapZ: mz, startPt: { x: 0, y: 0 } };
    }

    const d = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mx(p.x).toFixed(1)} ${mz(p.z).toFixed(1)}`)
      .join(' ') + ' Z';

    return {
      pathD: d,
      mapX: mx,
      mapZ: mz,
      startPt: { x: mx(points[0].x), y: mz(points[0].z) },
    };
  }, [points, bounds]);

  return (
    <div className="hud-panel rounded-lg p-2.5 flex flex-col items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label="Circuit Minimap">
        <path
          d={pathD}
          fill="none"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={7}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke="rgba(226,232,240,0.72)"
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Start / Finish tick */}
        <circle cx={startPt.x} cy={startPt.y} r={3.5} fill="#ffffff" stroke="#090b0f" strokeWidth={1.5} />

        {/* AI Dots first */}
        {dots
          .filter((d) => !d.isPlayer)
          .map((d) => (
            <circle
              key={d.id}
              cx={mapX(d.x)}
              cy={mapZ(d.z)}
              r={4}
              fill={d.color}
              stroke="#090b0f"
              strokeWidth={1.5}
            />
          ))}

        {/* Player Dot on top */}
        {dots
          .filter((d) => d.isPlayer)
          .map((d) => (
            <g key={d.id}>
              <circle
                cx={mapX(d.x)}
                cy={mapZ(d.z)}
                r={7}
                fill="rgba(255,255,255,0.28)"
              />
              <circle
                cx={mapX(d.x)}
                cy={mapZ(d.z)}
                r={4.8}
                fill={d.color}
                stroke="#ffffff"
                strokeWidth={1.8}
              />
            </g>
          ))}
      </svg>
    </div>
  );
};
