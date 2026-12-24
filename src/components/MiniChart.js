
// ─── MINI CHART (SVG, pure) ───────────────────────────────────────────────────
export default function MiniChart({ klines1h, oiHistory, direction }) {
  const W = 492, PH = 108, OH = 36, GAP = 10, PAD = 6;
  const totalH = PH + GAP + OH;

  if (!klines1h || klines1h.length < 2) {
    return (
      <div style={{ height:totalH, display:"flex", alignItems:"center", justifyContent:"center", color:"#1a3050", fontSize:10 }}>
        載入走勢圖…
      </div>
    );
  }

  const closes = klines1h.map(k => parseFloat(k[4]));
  const n = closes.length;
  const minC = Math.min(...closes), maxC = Math.max(...closes);
  const rangeC = maxC - minC || maxC * 0.01;
  const isUp = closes[n-1] >= closes[0];
  const lc = direction === "LONG" ? "#00e87a" : direction === "SHORT" ? "#ff3d6b" : (isUp ? "#00e87a" : "#ff3d6b");

  const px = i => PAD + (i / (n-1)) * (W - PAD*2);
  const py = v => PAD + (1 - (v - minC) / rangeC) * (PH - PAD*2);

  const pricePath = closes.map((v,i) => `${i===0?"M":"L"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
  const fillPath  = `${pricePath} L${px(n-1).toFixed(1)},${PH} L${PAD},${PH} Z`;

  const oiVals  = (oiHistory || []).map(o => parseFloat(o.sumOpenInterest)).filter(v => !isNaN(v));
  const maxOI   = Math.max(...oiVals, 1);
  const minOI   = Math.min(...oiVals, 0);
  const oiRange = maxOI - minOI || 1;
  const oiIsUp  = oiVals.length > 1 && oiVals[oiVals.length-1] >= oiVals[0];
  const oiC     = oiIsUp ? "#7eb8f7" : "#ff9966";
  const m       = oiVals.length;

  return (
    <svg viewBox={`0 0 ${W} ${totalH}`} width="100%" style={{ display:"block" }}>
      <defs>
        <linearGradient id="pgd" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={lc} stopOpacity="0.28"/>
          <stop offset="100%" stopColor={lc} stopOpacity="0"/>
        </linearGradient>
      </defs>
      {/* grid */}
      {[0.25,0.5,0.75].map(t => (
        <line key={t} x1={PAD} x2={W-PAD} y1={PAD + t*(PH-PAD*2)} y2={PAD + t*(PH-PAD*2)} stroke="#0a1a2a" strokeWidth="1"/>
      ))}
      {/* price fill + line */}
      <path d={fillPath}   fill="url(#pgd)" />
      <path d={pricePath}  fill="none" stroke={lc} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>
      {/* current dot */}
      <circle cx={px(n-1)} cy={py(closes[n-1])} r="6"   fill={lc} opacity="0.18"/>
      <circle cx={px(n-1)} cy={py(closes[n-1])} r="3.2" fill={lc}/>
      {/* divider + OI label */}
      <line x1={PAD} x2={W-PAD} y1={PH+GAP/2} y2={PH+GAP/2} stroke="#0d1c2c" strokeWidth="1"/>
      <text x={PAD} y={PH+GAP+9} fontSize="7.5" fill="#1e3a5f" fontFamily="monospace">OI</text>
      {/* OI bars */}
      {oiVals.map((v, i) => {
        const bw = Math.max(2, (W - PAD*2) / m - 1);
        const bx = PAD + (i / m) * (W - PAD*2);
        const bh = Math.max(1, ((v - minOI) / oiRange) * (OH - 12));
        return (
          <rect key={i} x={bx} y={PH+GAP+OH-bh} width={bw} height={bh}
                fill={oiC} opacity={i === m-1 ? 0.85 : 0.35}/>
        );
      })}
    </svg>
  );
}
