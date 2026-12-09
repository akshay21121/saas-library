import { useState } from 'react';
import type { OccupancyPointDto } from '@/lib/ownerApi';

export function MiniSparkline({
  values,
  strokeColor,
  height = 28,
}: {
  values: number[];
  strokeColor: string;
  height?: number;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);
  const width = 96;
  const stepX = width / Math.max(1, values.length - 1);

  const pts = values
    .map((v, i) => {
      const x = Number((i * stepX).toFixed(1));
      const y = Number((height - 4 - ((v - min) / span) * (height - 8)).toFixed(1));
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-24 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function OccupancyAreaChart({
  data,
  primaryColor,
  accentColor,
}: {
  data: OccupancyPointDto[];
  primaryColor: string;
  accentColor: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0 || data.every((d) => d.capacity === 0 && d.occupied === 0)) {
    return (
      <div className="flex h-52 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
        Configure shifts &amp; seats to view occupancy trends.
      </div>
    );
  }

  const W = 520;
  const H = 200;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepX = data.length > 1 ? plotW / (data.length - 1) : 0;

  const points = data.map((d, idx) => {
    const x = padL + idx * stepX;
    const clampedRate = Math.min(100, Math.max(0, d.rate));
    const y = padT + plotH - (clampedRate / 100) * plotH;
    return { x, y, ...d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1]!.x} ${padT + plotH} L ${points[0]!.x} ${padT + plotH} Z`
      : '';

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="relative w-full">
      {activePoint && (
        <div
          className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg border bg-white/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur-xs"
        >
          <p className="font-semibold text-slate-900">{activePoint.label}</p>
          <p className="text-slate-600">
            Occupied: <strong>{activePoint.occupied}</strong> / {activePoint.capacity} ({activePoint.rate}%)
          </p>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible">
        <defs>
          <linearGradient id="occAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primaryColor} stopOpacity="0.30" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {[0, 25, 50, 75, 100].map((tick) => {
          const y = padT + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                {tick}%
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#occAreaGrad)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={primaryColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((p, idx) => (
          <g
            key={p.label}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="cursor-pointer"
          >
            <rect
              x={p.x - Math.max(18, stepX / 2)}
              y={padT}
              width={Math.max(36, stepX)}
              height={plotH + padB}
              fill="transparent"
            />
            <circle
              cx={p.x}
              cy={p.y}
              r={hoveredIdx === idx ? 5 : 3.5}
              fill={hoveredIdx === idx ? accentColor : '#ffffff'}
              stroke={primaryColor}
              strokeWidth="2"
            />
            <text x={p.x} y={H - 8} textAnchor="middle" fontSize="10" fill="#64748b">
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function RevenueBarChart({
  data,
  currency,
  primaryColor,
  accentColor,
}: {
  data: Array<{ key: string; label: string; collected: number; expenses: number }>;
  currency: string;
  primaryColor: string;
  accentColor: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(...data.map((d) => Math.max(d.collected, d.expenses)), 0);

  if (data.length === 0 || maxVal === 0) {
    return (
      <div className="flex h-52 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
        No fee collections recorded in the last 6 months yet.
      </div>
    );
  }

  const W = 520;
  const H = 200;
  const padL = 44;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const groupW = plotW / data.length;
  const barW = Math.min(26, Math.max(12, groupW * 0.34));
  const activeItem = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="relative w-full">
      {activeItem && (
        <div className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg border bg-white/95 px-2.5 py-1.5 text-xs shadow-md">
          <p className="font-semibold text-slate-900">{activeItem.label}</p>
          <p className="text-slate-700">
            Collected: <strong>{currency} {activeItem.collected.toLocaleString()}</strong>
          </p>
          <p className="text-slate-500">
            Expenses: {currency} {activeItem.expenses.toLocaleString()}
          </p>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible">
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH - frac * plotH;
          const val = Math.round(maxVal * frac);
          const label = val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : String(val);
          return (
            <g key={frac}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                {label}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padL + idx * groupW + groupW / 2;
          const cH = (d.collected / maxVal) * plotH;
          const eH = (d.expenses / maxVal) * plotH;
          return (
            <g
              key={d.key}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={cx - barW - 2}
                y={padT + plotH - cH}
                width={barW}
                height={Math.max(2, cH)}
                rx="4"
                fill={primaryColor}
                opacity={hoveredIdx === null || hoveredIdx === idx ? 0.95 : 0.45}
              />
              <rect
                x={cx + 2}
                y={padT + plotH - eH}
                width={barW}
                height={Math.max(2, eH)}
                rx="4"
                fill={accentColor}
                opacity={hoveredIdx === null || hoveredIdx === idx ? 0.85 : 0.4}
              />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="10" fill="#64748b">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center justify-end gap-4 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: primaryColor }} />
          Fee Collections
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: accentColor }} />
          Expenses
        </span>
      </div>
    </div>
  );
}

export interface DoughnutSlice {
  label: string;
  value: number;
  sublabel?: string;
  color: string;
}

export function DoughnutBreakdownChart({
  slices,
  centerValue,
  centerLabel,
  emptyText,
}: {
  slices: DoughnutSlice[];
  centerValue: string;
  centerLabel: string;
  emptyText: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = slices.reduce((sum, s) => sum + s.value, 0);

  if (slices.length === 0 || total === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-lg border border-dashed px-4 text-center text-xs text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  const size = 148;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative shrink-0">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth={strokeWidth}
          />
          {slices.map((s, idx) => {
            const frac = s.value / total;
            const dash = frac * circumference;
            const dashOffset = -offsetAcc;
            offsetAcc += dash;
            return (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={s.color}
                strokeWidth={hoveredIdx === idx ? strokeWidth + 3 : strokeWidth}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={dashOffset}
                className="cursor-pointer transition-all"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-bold text-slate-900">
            {hoveredIdx !== null ? slices[hoveredIdx]!.value : centerValue}
          </span>
          <span className="max-w-[78px] truncate text-[10px] text-muted-foreground">
            {hoveredIdx !== null ? slices[hoveredIdx]!.label : centerLabel}
          </span>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-2 w-full">
        {slices.map((s, idx) => {
          const pct = Math.round((s.value / total) * 100);
          return (
            <div
              key={s.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs transition-colors hover:bg-slate-50"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                <span className="truncate font-medium text-slate-700">{s.label}</span>
              </div>
              <div className="shrink-0 text-right">
                <span className="font-semibold text-slate-900">{s.value}</span>
                <span className="ml-1 text-[11px] text-muted-foreground">
                  ({s.sublabel ?? `${pct}%`})
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
