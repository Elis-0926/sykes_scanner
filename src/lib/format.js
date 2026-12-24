// ─── HELPERS ──────────────────────────────────────────────────────────────────
export const fp = n => {
  const v = parseFloat(n);
  if (isNaN(v)) return "─";
  if (v >= 100)  return v.toFixed(2);
  if (v >= 1)    return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toFixed(6);
};
export const fv = n => {
  if (n >= 1e9) return (n/1e9).toFixed(1)+"B";
  if (n >= 1e6) return (n/1e6).toFixed(1)+"M";
  if (n >= 1e3) return (n/1e3).toFixed(1)+"K";
  return n.toFixed(0);
};
export const pd = (a, b) => (((b-a)/a)*100).toFixed(2);

// Funding rate color: negative = green (good squeeze setup), positive = red (crowded)
export const frColor = frPct => {
  if (frPct < -0.05) return "#00e87a";
  if (frPct < -0.01) return "#66cc88";
  if (frPct < 0.02)  return "#7eb8f7";
  if (frPct < 0.08)  return "#ffd700";
  return "#ff3d6b";
};
export const frLabel = frPct => {
  if (frPct < -0.05) return "空擠";
  if (frPct < -0.01) return "偏空";
  if (frPct < 0.02)  return "中性";
  if (frPct < 0.08)  return "偏多";
  return "多擠";
};

export const DIR = {
  LONG:    { color:"#00e87a", bg:"rgba(0,232,122,0.06)",  border:"rgba(0,232,122,0.18)",  label:"▲ LONG"  },
  SHORT:   { color:"#ff3d6b", bg:"rgba(255,61,107,0.06)", border:"rgba(255,61,107,0.18)", label:"▼ SHORT" },
  NEUTRAL: { color:"#2a4a6a", bg:"transparent",           border:"transparent",           label:"─"       },
};
export const QUALITY = {
  A:    { color:"#00e87a", bg:"rgba(0,232,122,0.13)",  label:"A" },
  B:    { color:"#ffd700", bg:"rgba(255,215,0,0.10)",  label:"B" },
  C:    { color:"#4a7a9a", bg:"rgba(74,122,154,0.08)", label:"C" },
  WAIT: { color:"#ff7733", bg:"rgba(255,119,51,0.10)", label:"等" },
};
