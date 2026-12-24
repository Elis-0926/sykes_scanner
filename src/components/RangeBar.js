
// ─── RANGE BAR (inline day-range sparkline, no extra API needed) ──────────────
// Shows where current price sits within the day's high-low range.
// Green/red fill from open→close gives instant candle body read.
export default function RangeBar({ a }) {
  const W = 52, H = 10;
  const rng   = a.high - a.low || a.price * 0.01;
  const pos   = Math.max(0, Math.min(1, (a.price - a.low) / rng));
  const openP = Math.max(0, Math.min(1, (a.open  - a.low) / rng));
  const isUp  = a.price >= a.open;
  const color = isUp ? "#00e87a" : "#ff3d6b";
  const bodyX = Math.min(pos, openP) * W;
  const bodyW = Math.max(1, Math.abs(pos - openP) * W);
  return (
    <svg width={W} height={H} style={{ display:"block", marginTop:3 }}>
      {/* full range track */}
      <rect x={0} y={4} width={W} height={2} fill="#0e1e2e" rx={1}/>
      {/* open→close body */}
      <rect x={bodyX} y={3} width={bodyW} height={4} fill={color} opacity={0.5} rx={1}/>
      {/* current price dot */}
      <circle cx={pos * W} cy={5} r={2.5} fill={color}/>
    </svg>
  );
}
