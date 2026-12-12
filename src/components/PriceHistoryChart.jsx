import { useMemo, useState } from 'react';
import { formatTWD } from '../api.js';

export function PriceHistoryChart({ history = [], avgPrice = 0, isPriceError = false }) {
  const [range, setRange] = useState('all');
  const [hoverIdx, setHoverIdx] = useState(null);

  const filtered = useMemo(() => {
    if (!history || history.length === 0) return [];
    if (range === '7d') {
      const cutoff = Date.now() - 7 * 86400 * 1000;
      const subset = history.filter((h) => new Date(h.recorded_at).getTime() >= cutoff);
      return subset.length >= 2 ? subset : history.slice(-10);
    }
    return history;
  }, [history, range]);

  if (filtered.length < 2) {
    return (
      <div className="chart-section">
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
          尚在累積歷史價格紀錄，下一次每 30 分鐘掃描後將自動繪製完整趨勢圖。
        </p>
      </div>
    );
  }

  const width = 760;
  const height = 240;
  const padLeft = 64;
  const padRight = 22;
  const padTop = 22;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const prices = filtered.map((d) => d.price);
  const rawMin = Math.min(...prices, avgPrice || Infinity);
  const rawMax = Math.max(...prices, avgPrice || 0);
  const margin = Math.max(40, Math.round((rawMax - rawMin) * 0.14));
  const yMin = Math.max(0, rawMin - margin);
  const yMax = rawMax + margin;
  const ySpan = Math.max(1, yMax - yMin);

  const toX = (i) => padLeft + (i / (filtered.length - 1)) * plotW;
  const toY = (p) => padTop + (1 - (p - yMin) / ySpan) * plotH;

  const coords = filtered.map((d, i) => ({
    x: toX(i),
    y: toY(d.price),
    ...d,
  }));

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(
    padTop + plotH
  ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const minPriceVal = Math.min(...prices);
  const minPoint = coords.find((c) => c.price === minPriceVal);
  const avgY = avgPrice > 0 ? toY(avgPrice) : null;
  const active = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];
  const lineColor = isPriceError ? '#dc2626' : '#059669';

  const yTicks = [0, 0.33, 0.66, 1].map((t) => Math.round(yMin + t * ySpan));

  return (
    <div className="chart-section">
      <div className="chart-header">
        <div>
          <h3 className="chart-title">歷史價格走勢圖</h3>
          <div className="chart-legend" style={{ marginTop: 4 }}>
            <span>
              <span className="legend-dot" style={{ background: lineColor }} />
              實際售價
            </span>
            <span>
              <span className="legend-dot" style={{ background: '#64748b' }} />
              30 日均價 ({formatTWD(avgPrice)})
            </span>
            <span>
              <span className="legend-dot" style={{ background: '#059669' }} />
              歷史新低 ({formatTWD(minPriceVal)})
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${range === '7d' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setRange('7d')}
          >
            近 7 天
          </button>
          <button
            type="button"
            className={`btn btn-sm ${range === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setRange('all')}
          >
            完整紀錄
          </button>
        </div>
      </div>

      <div className="chart-container">
        {active && (
          <div className="chart-tooltip">
            <div style={{ opacity: 0.78, fontSize: 11 }}>
              {new Date(active.recorded_at).toLocaleString('zh-TW', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
            <div className="tabular" style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
              {formatTWD(active.price)}
            </div>
            {avgPrice > 0 && (
              <div style={{ fontSize: 11, color: active.price < avgPrice ? '#6ee7b7' : '#fca5a5' }}>
                {active.price < avgPrice
                  ? `低於均價 ${Math.round(((avgPrice - active.price) / avgPrice) * 100)}%`
                  : `高於均價 ${Math.round(((active.price - avgPrice) / avgPrice) * 100)}%`}
              </div>
            )}
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={lineColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid & Y Axis */}
          {yTicks.map((tick) => {
            const y = toY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="#e7e4dd"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#7f8a96"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${tick.toLocaleString('zh-TW')}
                </text>
              </g>
            );
          })}

          {/* 30-day average dashed line */}
          {avgY !== null && avgY >= padTop && avgY <= padTop + plotH && (
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={avgY}
              y2={avgY}
              stroke="#64748b"
              strokeWidth="1.4"
              strokeDasharray="5 5"
            />
          )}

          {/* Area & Line */}
          <path d={areaPath} fill="url(#priceAreaGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Historical Low Marker */}
          {minPoint && (
            <circle
              cx={minPoint.x}
              cy={minPoint.y}
              r="5"
              fill="#059669"
              stroke="#ffffff"
              strokeWidth="2"
            />
          )}

          {/* Active hover vertical guide & dot */}
          {active && (
            <g>
              <line
                x1={active.x}
                x2={active.x}
                y1={padTop}
                y2={padTop + plotH}
                stroke="#94a3b8"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={active.x}
                cy={active.y}
                r="6"
                fill={lineColor}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
            </g>
          )}

          {/* X-axis sample date labels */}
          {[0, Math.floor(coords.length / 2), coords.length - 1].map((idx) => {
            const pt = coords[idx];
            if (!pt) return null;
            return (
              <text
                key={idx}
                x={pt.x}
                y={height - 10}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                fontSize="11"
                fill="#7f8a96"
              >
                {new Date(pt.recorded_at).toLocaleDateString('zh-TW', {
                  month: 'numeric',
                  day: 'numeric',
                })}
              </text>
            );
          })}

          {/* Invisible hover columns for silky scrubbing */}
          {coords.map((pt, i) => {
            const colW = plotW / Math.max(1, coords.length - 1);
            return (
              <rect
                key={pt.recorded_at + i}
                x={pt.x - colW / 2}
                y={padTop}
                width={colW}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'crosshair' }}
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}
