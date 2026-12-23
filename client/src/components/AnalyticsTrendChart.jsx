import { useState } from 'react';

const PERIODS = [
  { key: 'daily', label: 'Daily (30d)' },
  { key: 'weekly', label: 'Weekly (12w)' },
  { key: 'monthly', label: 'Monthly (12m)' },
];

export function AnalyticsTrendChart({ analytics }) {
  const [period, setPeriod] = useState('daily');
  const rows = Array.isArray(analytics?.[period]) ? analytics[period] : [];

  const totals = rows.reduce(
    (acc, r) => ({
      chatsStarted: acc.chatsStarted + (r.chatsStarted || 0),
      uniqueVisitors: acc.uniqueVisitors + (r.uniqueVisitors || 0),
      visits: acc.visits + (r.visits || 0),
    }),
    { chatsStarted: 0, uniqueVisitors: 0, visits: 0 }
  );

  // SVG chart geometry
  const width = 640;
  const height = 200;
  const padX = 36;
  const padY = 22;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const maxVal = Math.max(
    1,
    ...rows.map((r) => Math.max(r.chatsStarted || 0, r.uniqueVisitors || 0))
  );

  const pointX = (idx) => {
    if (rows.length <= 1) return padX + plotW / 2;
    return padX + (idx / (rows.length - 1)) * plotW;
  };
  const pointY = (val) => padY + plotH - (val / maxVal) * plotH;

  const buildPolyline = (field) =>
    rows.map((r, idx) => `${pointX(idx).toFixed(1)},${pointY(r[field] || 0).toFixed(1)}`).join(' ');

  return (
    <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Chats & Visitors</h2>
          <p className="text-xs hw-text-muted">
            Chats started and approximate unique visitors by anonymous cookie ID.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full hw-surface-muted p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-opacity ${
                period === p.key ? 'hw-btn-primary' : 'hw-text-muted hover:opacity-80'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period totals (essential 3 metrics only) */}
      <div className="grid grid-cols-3 gap-3">
        <div className="hw-surface-muted rounded-2xl p-3">
          <div className="text-[11px] hw-text-muted">Chats</div>
          <div className="mt-0.5 text-lg font-bold" style={{ color: 'var(--hw-accent)' }}>
            {totals.chatsStarted}
          </div>
        </div>
        <div className="hw-surface-muted rounded-2xl p-3">
          <div className="text-[11px] hw-text-muted">Approx. Unique</div>
          <div className="mt-0.5 text-lg font-bold">{totals.uniqueVisitors}</div>
        </div>
        <div className="hw-surface-muted rounded-2xl p-3">
          <div className="text-[11px] hw-text-muted">Visits</div>
          <div className="mt-0.5 text-lg font-bold">{totals.visits}</div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="hw-surface-muted rounded-2xl p-6 text-center text-sm hw-text-muted">
          No activity data recorded for this period yet.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Clean 2-line SVG trend chart */}
          <div className="hw-surface-muted overflow-x-auto rounded-2xl p-3">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`Chats and unique visitors chart for ${period} period`}
              className="w-full min-w-[420px] h-auto"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padY + plotH * (1 - frac);
                const val = Math.round(maxVal * frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padX}
                      x2={width - padX}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.12"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padX - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="currentColor"
                      opacity="0.55"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Unique visitors line */}
              {rows.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildPolyline('uniqueVisitors')}
                />
              )}

              {/* Chats started line */}
              {rows.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#0d9488"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildPolyline('chatsStarted')}
                />
              )}

              {rows.map((r, idx) => (
                <g key={r.label}>
                  <circle cx={pointX(idx)} cy={pointY(r.uniqueVisitors || 0)} r="3.2" fill="#f59e0b">
                    <title>{`${r.label}: ${r.uniqueVisitors} approx. unique visitors`}</title>
                  </circle>
                  <circle cx={pointX(idx)} cy={pointY(r.chatsStarted || 0)} r="3.8" fill="#0d9488">
                    <title>{`${r.label}: ${r.chatsStarted} chats started`}</title>
                  </circle>
                  {(idx === 0 ||
                    idx === rows.length - 1 ||
                    idx === Math.floor(rows.length / 2)) && (
                    <text
                      x={pointX(idx)}
                      y={height - 4}
                      textAnchor="middle"
                      fontSize="10"
                      fill="currentColor"
                      opacity="0.65"
                    >
                      {r.label}
                    </text>
                  )}
                </g>
              ))}
            </svg>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-4 text-xs hw-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#0d9488' }} />
                Chats Started
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#f59e0b' }} />
                Approx. Unique Visitors
              </span>
            </div>
          </div>

          {/* Compact breakdown table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b hw-text-muted" style={{ borderColor: 'var(--hw-border)' }}>
                  <th className="py-2 pr-3 font-semibold">Period</th>
                  <th className="py-2 pr-3 font-semibold">Chats</th>
                  <th className="py-2 pr-3 font-semibold">Approx. Unique</th>
                  <th className="py-2 font-semibold">Visits</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().slice(0, 10).map((r) => (
                  <tr
                    key={r.label}
                    className="border-b"
                    style={{ borderColor: 'var(--hw-border)' }}
                  >
                    <td className="py-2 pr-3 font-medium">{r.label}</td>
                    <td className="py-2 pr-3 font-semibold" style={{ color: 'var(--hw-accent)' }}>
                      {r.chatsStarted}
                    </td>
                    <td className="py-2 pr-3">{r.uniqueVisitors}</td>
                    <td className="py-2">{r.visits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
