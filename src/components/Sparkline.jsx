export function Sparkline({ points = [], isPriceError = false }) {
  if (!points || points.length < 2) return null;

  const width = 76;
  const height = 28;
  const pad = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(1, max - min);

  const coords = points.map((val, idx) => {
    const x = pad + (idx / (points.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (val - min) / span) * (height - pad * 2);
    return [x, y];
  });

  const linePath = coords
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
  const last = coords[coords.length - 1];
  const stroke = isPriceError ? '#dc2626' : '#059669';

  return (
    <div className="sparkline-wrap" title="近期價格走勢">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={last[0]} cy={last[1]} r="2.8" fill={stroke} />
      </svg>
      <span className="sparkline-label">近期走勢</span>
    </div>
  );
}
