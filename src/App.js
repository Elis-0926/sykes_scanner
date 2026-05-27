import { useState, useEffect, useCallback, useRef } from "react";

// ─── API ENDPOINTS ────────────────────────────────────────────────────────────
// Direct browser calls — both domains support CORS, no proxy needed.
const BAPI = path => `https://api.binance.com${path}`;
const FAPI = path => `https://fapi.binance.com${path}`;

// ─── ANALYSIS v5（4 Factor · Anti-Overfitting · Funding Rate Emotion）────────
// 4 scoring pillars:
//   1. Momentum  (price change %)
//   2. Volume    (absolute quote volume tier)
//   3. Position  (where price sits in day range)
//   4. Sentiment (funding rate — the "emotion" variable)
//
// Anti-overfitting design:
//   • Each pillar is additive, NOT chained with AND/OR conditionals
//   • Thresholds are round numbers grounded in market convention
//   • Direction uses 2 simple rules, not 9 nested conditions
//   • Quality is derived from total score, not a separate decision tree
function analyze(t, frDecimal) {
  const price     = parseFloat(t.lastPrice);
  const high      = parseFloat(t.highPrice);
  const low       = parseFloat(t.lowPrice);
  const open      = parseFloat(t.openPrice);
  const pct       = parseFloat(t.priceChangePercent);
  const vol       = parseFloat(t.quoteVolume);
  const range     = high - low;
  const highRatio = high > 0 ? price / high : 1;   // closeness to day high
  const fr        = frDecimal ?? 0;                  // 8h funding rate (decimal)
  const frPct     = fr * 100;                        // in percent

  // ── 1. DIRECTION (2 theory-grounded rules) ────────────────────────────────
  // LONG: price has momentum but hasn't peaked — in pullback zone, vol confirms
  // pct < 20: >20% is either chasing territory or a SHORT setup, never a clean LONG
  const isLong  = pct >= 3 && pct < 20
               && highRatio >= 0.72 && highRatio <= 0.94
               && vol >= 3_000_000;

  // SHORT: extreme pump, price still at/near top, volume confirms distribution
  const isShort = pct >= 15 && highRatio >= 0.93 && vol >= 10_000_000;

  const direction = isShort ? "SHORT"
                 : (isLong && !isShort) ? "LONG"
                 : "NEUTRAL";

  // ── 2. SCORING (4 pillars, max ~12) ──────────────────────────────────────
  let score = 0, tags = [];

  // Pillar 1 — Momentum
  if      (pct >= 25) { score += 4; tags.push("🚀 +25%"); }
  else if (pct >= 15) { score += 3; tags.push("🚀 +15%"); }
  else if (pct >= 8)  { score += 2; tags.push("📈 +8%");  }
  else if (pct >= 3)  { score += 1; }
  else if (pct < -5)  { score -= 1; }

  // Pillar 2 — Volume (confirms conviction)
  if      (vol >= 50_000_000) { score += 3; tags.push("💧 超高量"); }
  else if (vol >= 15_000_000) { score += 2; tags.push("💧 高量");  }
  else if (vol >= 3_000_000)  { score += 1; }

  // Pillar 3 — Position in day range
  // Near top → pump candidate (for SHORT)
  // Pullback zone (82–94%) → ideal LONG entry
  // Too far from high → losing momentum
  if      (highRatio >= 0.94)                          { score += 2; tags.push("🔝 頂部"); }
  else if (highRatio >= 0.82 && highRatio < 0.94)      { score += 2; tags.push("↩ 回調區"); }
  else if (highRatio >= 0.72)                          { score += 1; }

  // Pillar 4 — Funding rate (market emotion)
  // Very negative FR: shorts paying longs → market is heavily short → squeeze potential
  // Very positive FR: longs paying shorts → crowded → fade risk
  if      (frPct < -0.05)  { score += 2; tags.push("🔋 空方過擠"); }
  else if (frPct < -0.01)  { score += 1; tags.push("📉 偏空資金"); }
  else if (frPct > 0.10)   { score -= 1; tags.push("⚠️ 多方擁擠"); }
  else if (frPct > 0.20)   { score -= 2; tags.push("🚨 極度多擁"); }

  // ── 3. QUALITY (from score, not a separate tree) ──────────────────────────
  // Chasing warning: surged but still glued to top → wait for pullback
  const isChasing    = pct >= 15 && highRatio >= 0.96;
  const isPulledBack = pct >= 8  && highRatio < 0.90 && highRatio >= 0.78;

  let quality, qualityNote;
  if (isChasing) {
    quality = "WAIT"; qualityNote = "⏳ 貼頂，等回調 80–90%";
  } else if (direction === "NEUTRAL") {
    quality = "C"; qualityNote = "無明確訊號";
  } else if (score >= 7) {
    quality = "A";
    qualityNote = direction === "LONG"
      ? (isPulledBack ? "✅ 強動能 + 充分回調" : "✅ 強動能")
      : "✅ 頂部放量，Pump 結構";
  } else if (score >= 5) {
    quality = "B"; qualityNote = "👀 可觀察，等確認";
  } else {
    quality = "C"; qualityNote = "⚠️ 謹慎，信號弱";
  }

  // ── 4. TP / SL (ATR-based, direction-aware) ───────────────────────────────
  const atr = range > 0 ? range : price * 0.05;
  let sl, tp1, tp2;
  if (direction === "LONG") {
    sl  = Math.max(low  * 0.999, price - atr * 0.08);
    tp1 = price + atr * 0.16;
    tp2 = price + atr * 0.32;
  } else if (direction === "SHORT") {
    sl  = Math.min(high * 1.001, price + atr * 0.08);
    tp1 = price - atr * 0.16;
    tp2 = price - atr * 0.32;
  }
  const slPct  = sl  ? Math.abs(((sl  - price) / price) * 100) : 0;
  const tp1Pct = tp1 ? Math.abs(((tp1 - price) / price) * 100) : 0;
  const tp2Pct = tp2 ? Math.abs(((tp2 - price) / price) * 100) : 0;
  const rr1 = slPct > 0 ? (tp1Pct / slPct).toFixed(1) : "─";
  const rr2 = slPct > 0 ? (tp2Pct / slPct).toFixed(1) : "─";

  return {
    price, high, low, open, pct, vol,
    direction, score, tags, quality, qualityNote,
    sl, tp1, tp2, slPct, tp1Pct, tp2Pct, rr1, rr2,
    highRatio, isPulledBack, isChasing,
    fr, frPct,
    hasFutures: frDecimal !== null,   // false = spot-only, no OI/FR data
  };
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fp = n => {
  const v = parseFloat(n);
  if (isNaN(v)) return "─";
  if (v >= 100)  return v.toFixed(2);
  if (v >= 1)    return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toFixed(6);
};
const fv = n => {
  if (n >= 1e9) return (n/1e9).toFixed(1)+"B";
  if (n >= 1e6) return (n/1e6).toFixed(1)+"M";
  if (n >= 1e3) return (n/1e3).toFixed(1)+"K";
  return n.toFixed(0);
};
const pd = (a, b) => (((b-a)/a)*100).toFixed(2);

// Funding rate color: negative = green (good squeeze setup), positive = red (crowded)
const frColor = frPct => {
  if (frPct < -0.05) return "#00e87a";
  if (frPct < -0.01) return "#66cc88";
  if (frPct < 0.02)  return "#7eb8f7";
  if (frPct < 0.08)  return "#ffd700";
  return "#ff3d6b";
};
const frLabel = frPct => {
  if (frPct < -0.05) return "空擠";
  if (frPct < -0.01) return "偏空";
  if (frPct < 0.02)  return "中性";
  if (frPct < 0.08)  return "偏多";
  return "多擠";
};

const DIR = {
  LONG:    { color:"#00e87a", bg:"rgba(0,232,122,0.06)",  border:"rgba(0,232,122,0.18)",  label:"▲ LONG"  },
  SHORT:   { color:"#ff3d6b", bg:"rgba(255,61,107,0.06)", border:"rgba(255,61,107,0.18)", label:"▼ SHORT" },
  NEUTRAL: { color:"#2a4a6a", bg:"transparent",           border:"transparent",           label:"─"       },
};
const QUALITY = {
  A:    { color:"#00e87a", bg:"rgba(0,232,122,0.13)",  label:"A" },
  B:    { color:"#ffd700", bg:"rgba(255,215,0,0.10)",  label:"B" },
  C:    { color:"#4a7a9a", bg:"rgba(74,122,154,0.08)", label:"C" },
  WAIT: { color:"#ff7733", bg:"rgba(255,119,51,0.10)", label:"等" },
};

// ─── RANGE BAR (inline day-range sparkline, no extra API needed) ──────────────
// Shows where current price sits within the day's high-low range.
// Green/red fill from open→close gives instant candle body read.
function RangeBar({ a }) {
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

// ─── MARKET SENTIMENT BAR ─────────────────────────────────────────────────────
function SentimentBar({ coins }) {
  if (!coins.length) return null;
  const frs = coins.map(c => c._a.frPct).filter(f => f !== 0);
  if (!frs.length) return null;

  const avg       = frs.reduce((s,f)=>s+f,0) / frs.length;
  const crowded   = frs.filter(f => f > 0.08).length;
  const squeezed  = frs.filter(f => f < -0.03).length;
  const neutral   = frs.length - crowded - squeezed;
  const sentiment = avg < -0.02 ? { label:"恐懼/空方過擠", color:"#00e87a", note:"短空擠兌風險高 · 有利做多" }
                  : avg > 0.08  ? { label:"貪婪/多方擁擠", color:"#ff3d6b", note:"多頭擁擠 · 回調風險增加" }
                  : avg > 0.03  ? { label:"偏多謹慎",     color:"#ffd700", note:"多頭略擁 · 謹慎追高"     }
                  :               { label:"情緒中性",     color:"#7eb8f7", note:"資金費率均衡 · 訊號較乾淨" };
  const barW = Math.min(100, Math.max(0, ((avg + 0.15) / 0.30) * 100));

  return (
    <div style={{ padding:"8px 20px", background:"rgba(4,10,18,0.8)", borderBottom:"1px solid #06101a", display:"flex", alignItems:"center", gap:16, flexWrap:"wrap" }}>
      <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:2, textTransform:"uppercase", minWidth:60 }}>市場情緒</div>
      <div style={{ flex:1, minWidth:120 }}>
        <div style={{ height:4, background:"#0a1a2a", borderRadius:4, overflow:"hidden", position:"relative" }}>
          {/* gradient bar: green left (fear/short-squeeze) → red right (greed/crowded) */}
          <div style={{ position:"absolute", inset:0, background:"linear-gradient(to right, #00e87a, #7eb8f7 50%, #ff3d6b)" }} />
          {/* needle */}
          <div style={{ position:"absolute", top:-2, width:8, height:8, borderRadius:"50%", background:"#fff", border:"2px solid #000", transform:"translateX(-50%)", left:`${barW}%`, transition:"left 0.8s ease" }} />
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", fontSize:8, color:"#1a3a5a", marginTop:2 }}>
          <span>空方過擠↗</span><span>中性</span><span>↗多方過擠</span>
        </div>
      </div>
      <div>
        <span style={{ fontSize:11, fontWeight:700, color:sentiment.color }}>{sentiment.label}</span>
        <span style={{ fontSize:9, color:"#2a4a6a", marginLeft:8 }}>{sentiment.note}</span>
      </div>
      <div style={{ display:"flex", gap:12, fontSize:9 }}>
        <span style={{ color:"#ff3d6b" }}>多擠 <b>{crowded}</b></span>
        <span style={{ color:"#7eb8f7" }}>中性 <b>{neutral}</b></span>
        <span style={{ color:"#00e87a" }}>空擠 <b>{squeezed}</b></span>
        <span style={{ color:"#3a5a7a" }}>均 FR: <b style={{color:frColor(avg)}}>{avg >= 0?"+":""}{avg.toFixed(3)}%</b></span>
      </div>
    </div>
  );
}

// ─── LEVERAGE CALC ─────────────────────────────────────────────────────────────
function LeverageCalc({ a, onClose }) {
  const [capital,  setCapital]  = useState(1000);
  const [leverage, setLeverage] = useState(3);
  const position = capital * leverage;
  const slLoss   = capital * (a.slPct / 100) * leverage;
  const tp1Gain  = capital * (a.tp1Pct / 100) * leverage;
  const tp2Gain  = capital * (a.tp2Pct / 100) * leverage;
  const liqPct   = (100 / leverage) * 0.9;
  const ds       = DIR[a.direction];

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(2,5,10,0.94)", zIndex:200, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
      <div style={{ background:"#080d14", border:`1px solid ${ds.border}`, borderRadius:12, width:"100%", maxWidth:460, padding:24, boxShadow:`0 0 60px ${ds.color}20` }} onClick={e=>e.stopPropagation()}>
        <div style={{ display:"flex", justifyContent:"space-between", marginBottom:20 }}>
          <div style={{ fontSize:14, fontWeight:700, color:"#ddeeff" }}>槓桿計算機</div>
          <button onClick={onClose} style={{ background:"none", border:"none", color:"#3a5a7a", fontSize:18, cursor:"pointer" }}>✕</button>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:16 }}>
          <div>
            <div style={{ fontSize:10, color:"#3a5a7a", marginBottom:6 }}>投入資金 (USDT)</div>
            <input type="number" value={capital} onChange={e=>setCapital(+e.target.value)}
              style={{ width:"100%", background:"rgba(255,255,255,0.04)", border:"1px solid #1e3a5f", color:"#ddeeff", padding:"8px 12px", borderRadius:6, fontFamily:"inherit", fontSize:14, outline:"none" }} />
          </div>
          <div>
            <div style={{ fontSize:10, color:"#3a5a7a", marginBottom:6 }}>槓桿倍數</div>
            <input type="number" value={leverage} min={1} max={20} onChange={e=>setLeverage(Math.min(20,Math.max(1,+e.target.value)))}
              style={{ width:"100%", background:"rgba(255,255,255,0.04)", border:"1px solid #1e3a5f", color:"#ddeeff", padding:"8px 12px", borderRadius:6, fontFamily:"inherit", fontSize:14, outline:"none" }} />
          </div>
        </div>
        <input type="range" min={1} max={20} value={leverage} onChange={e=>setLeverage(+e.target.value)} style={{ width:"100%", accentColor:ds.color, marginBottom:4 }} />
        <div style={{ display:"flex", justifyContent:"space-between", fontSize:9, color:"#1e3a5f", marginBottom:16 }}>
          {[1,3,5,10,15,20].map(v=><span key={v} style={{color:leverage===v?ds.color:"#1e3a5f"}}>{v}x</span>)}
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:14 }}>
          {[
            { label:"持倉規模", val:`$${fv(position)}`,                            color:"#ddeeff" },
            { label:"爆倉距離", val:`-${liqPct.toFixed(1)}%`,                      color:"#ff6688" },
            { label:"止損虧損", val:`-$${slLoss.toFixed(2)}`,                      color:"#ff3d6b" },
            { label:"占資金比", val:`${((slLoss/capital)*100).toFixed(1)}%`,       color:(slLoss/capital)*100>10?"#ff3d6b":"#ffd700" },
            { label:"TP1 獲利", val:`+$${tp1Gain.toFixed(2)}`,                     color:"#ffd700" },
            { label:"TP2 獲利", val:`+$${tp2Gain.toFixed(2)}`,                     color:"#00e87a" },
          ].map((b,i)=>(
            <div key={i} style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:"10px 12px" }}>
              <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:4 }}>{b.label}</div>
              <div style={{ fontSize:15, fontWeight:700, color:b.color }}>{b.val}</div>
            </div>
          ))}
        </div>
        {leverage >= 10 && (
          <div style={{ background:"rgba(255,61,107,0.08)", border:"1px solid rgba(255,61,107,0.2)", borderRadius:8, padding:12, fontSize:11, color:"#ff6688", marginBottom:12 }}>
            ⚠️ {leverage}x 槓桿極度危險，Sykes 建議新手最多 3–5x
          </div>
        )}
        <div style={{ fontSize:10, color:"#1e3a5f", textAlign:"center" }}>⚠️ 僅供參考，合約交易可能損失全部本金</div>
      </div>
    </div>
  );
}

// ─── MINI CHART (SVG, pure) ───────────────────────────────────────────────────
function MiniChart({ klines1h, oiHistory, direction }) {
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

// ─── DETAIL PANEL ──────────────────────────────────────────────────────────────
function DetailPanel({ coin, onClose }) {
  const [showCalc,     setShowCalc]     = useState(false);
  const [extraData,    setExtraData]    = useState(null);
  const [extraLoading, setExtraLoading] = useState(true);

  // Fetch chart + OI + daily klines + BTC when coin changes
  useEffect(() => {
    if (!coin) return;
    let cancelled = false;
    setExtraData(null);
    setExtraLoading(true);
    const sym = coin.symbol; // e.g. "SOLUSDT"

    Promise.all([
      // 72 × 1h candles for mini chart
      fetch(FAPI(`/fapi/v1/klines?symbol=${sym}&interval=1h&limit=72`)).then(r => r.json()).catch(() => null),
      // 48 × 1h OI history
      fetch(FAPI(`/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=48`)).then(r => r.json()).catch(() => null),
      // 370 daily candles for ROC (up to 12M)
      fetch(FAPI(`/fapi/v1/klines?symbol=${sym}&interval=1d&limit=370`)).then(r => r.json()).catch(() => null),
      // 8 BTC daily candles for 5-day RS
      sym !== "BTCUSDT"
        ? fetch(FAPI("/fapi/v1/klines?symbol=BTCUSDT&interval=1d&limit=8")).then(r => r.json()).catch(() => null)
        : Promise.resolve(null),
    ]).then(([klines1h, oiHistory, dailyKlines, btcDaily]) => {
      if (!cancelled) {
        setExtraData({
          klines1h:    Array.isArray(klines1h)    ? klines1h    : null,
          oiHistory:   Array.isArray(oiHistory)   ? oiHistory   : null,
          dailyKlines: Array.isArray(dailyKlines) ? dailyKlines : null,
          btcDaily:    Array.isArray(btcDaily)    ? btcDaily    : null,
        });
        setExtraLoading(false);
      }
    });

    return () => { cancelled = true; };
  }, [coin?.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!coin) return null;
  const a    = coin._a;
  const ds   = DIR[a.direction];
  const qs   = QUALITY[a.quality];
  const base = coin.symbol.replace("USDT","");
  const hasTrade = a.direction !== "NEUTRAL";

  const levels = hasTrade ? [
    { label:"SL",   val:a.sl,    color:"#ff3d6b", pct:pd(a.price,a.sl),  type:"sl"    },
    { label:"進場", val:a.price, color:"#ffffff",  pct:"0.00",            type:"entry" },
    { label:"TP1",  val:a.tp1,   color:"#ffd700",  pct:pd(a.price,a.tp1), type:"tp"    },
    { label:"TP2",  val:a.tp2,   color:"#00e87a",  pct:pd(a.price,a.tp2), type:"tp2"   },
  ].sort((x,y) => y.val - x.val) : [];

  const frc = frColor(a.frPct);
  const frl = frLabel(a.frPct);

  // ── OI analysis ──────────────────────────────────────────────────────────────
  const oiVals   = (extraData?.oiHistory || []).map(o => parseFloat(o.sumOpenInterest)).filter(v => !isNaN(v));
  const oiCurr   = oiVals[oiVals.length - 1] || 0;
  const oiPrev24 = oiVals[Math.max(0, oiVals.length - 25)] || oiCurr;
  const oiPrev1h = oiVals.length > 1 ? oiVals[oiVals.length - 2] : oiCurr;
  const oiChg24  = oiPrev24 > 0 ? ((oiCurr - oiPrev24) / oiPrev24) * 100 : 0;
  const oiChg1h  = oiPrev1h > 0 ? ((oiCurr - oiPrev1h) / oiPrev1h) * 100 : 0;
  // Price × OI signal matrix
  const priceUp = a.pct > 0;
  const oiUp    = oiChg24 > 0.5;
  const OI_MATRIX = {
    "11": { text:"強多建倉", color:"#00e87a", desc:"價漲 + OI增 · 真實新多單進場，動能可持續" },
    "10": { text:"軋空反彈", color:"#7eb8f7", desc:"價漲 + OI縮 · 空頭被動平倉，動能偏弱注意回頭" },
    "01": { text:"強空建倉", color:"#ff3d6b", desc:"價跌 + OI增 · 真實新空單進場，下跌可持續" },
    "00": { text:"多殺出場", color:"#ff9966", desc:"價跌 + OI縮 · 多頭被迫平倉，短線可能反彈" },
  };
  const oiSig = oiVals.length > 5 ? OI_MATRIX[`${priceUp?1:0}${oiUp?1:0}`] : null;

  // ── ROC ──────────────────────────────────────────────────────────────────────
  const calcROC = (nDays) => {
    const d = extraData?.dailyKlines;
    if (!d || d.length <= nDays) return null;
    const cur  = parseFloat(d[d.length - 1][4]);
    const past = parseFloat(d[d.length - 1 - nDays][4]);
    return past > 0 ? ((cur - past) / past) * 100 : null;
  };
  const rocs = [
    { label:"1W",  days:7   },
    { label:"3M",  days:90  },
    { label:"6M",  days:180 },
    { label:"9M",  days:270 },
    { label:"12M", days:365 },
  ].map(r => ({ ...r, val: calcROC(r.days) }));

  // ── RS vs BTC (5 day) ─────────────────────────────────────────────────────
  const rs5d = (() => {
    const d = extraData?.dailyKlines;
    const b = extraData?.btcDaily;
    if (!d || d.length < 7 || !b || b.length < 7) return null;
    const coinNow = parseFloat(d[d.length-1][4]), coin5d = parseFloat(d[d.length-6][4]);
    const btcNow  = parseFloat(b[b.length-1][4]), btc5d  = parseFloat(b[b.length-6][4]);
    const coinRet = ((coinNow - coin5d) / coin5d) * 100;
    const btcRet  = ((btcNow  - btc5d)  / btc5d)  * 100;
    const excess  = coinRet - btcRet;
    const ratio   = Math.abs(btcRet) > 0.1 ? (coinRet / btcRet) : null;
    return { coinRet, btcRet, excess, ratio };
  })();

  const pctColor = v => v == null ? "#3a5a7a" : v >= 0 ? "#00e87a" : "#ff3d6b";
  const pctFmt   = v => v == null ? "─" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;

  return (
    <>
      {showCalc && <LeverageCalc a={a} onClose={()=>setShowCalc(false)} />}
      <div style={{ position:"fixed", inset:0, background:"rgba(2,5,10,0.88)", zIndex:100, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
        <div style={{ background:"#080d14", border:`1px solid ${ds.border}`, borderRadius:12, width:"100%", maxWidth:560, padding:24, boxShadow:`0 0 60px ${ds.color}18`, maxHeight:"92vh", overflowY:"auto" }} onClick={e=>e.stopPropagation()}>
          <button onClick={onClose} style={{ position:"absolute", top:14, right:16, background:"none", border:"none", color:"#3a5a7a", fontSize:18, cursor:"pointer" }}>✕</button>

          {/* ── Header ── */}
          <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:16 }}>
            <div>
              <div style={{ fontSize:22, fontWeight:700, color:"#e0f0ff" }}>{base}<span style={{color:"#2a4a6a",fontSize:14}}>/USDT</span></div>
              <div style={{ fontSize:12, color:"#4a7a9a", marginTop:2 }}>
                ${fp(a.price)} &nbsp;·&nbsp;
                <span style={{color:a.pct>=0?"#00cc66":"#ff4466"}}>{a.pct>=0?"+":""}{a.pct.toFixed(2)}%</span>
                &nbsp;·&nbsp;
                <span style={{color:"#2a4a6a",fontSize:10}}>日高 {(a.highRatio*100).toFixed(1)}%</span>
              </div>
            </div>
            <div style={{ flex:1 }} />
            <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:6 }}>
              <div style={{ background:ds.bg, border:`1px solid ${ds.border}`, borderRadius:8, padding:"5px 14px", color:ds.color, fontSize:15, fontWeight:700 }}>{ds.label}</div>
              <div style={{ background:qs.bg, borderRadius:6, padding:"3px 10px", color:qs.color, fontSize:11, fontWeight:600 }}>{qs.label} · {a.qualityNote}</div>
            </div>
          </div>

          {/* ── Mini Chart ── */}
          <div style={{ background:"rgba(255,255,255,0.015)", border:"1px solid #0d1c2c", borderRadius:10, padding:"10px 10px 8px", marginBottom:16 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
              <span style={{ fontSize:9, color:"#1e3a5f", letterSpacing:2, textTransform:"uppercase" }}>近 72h 走勢 · 1h K</span>
              {!extraLoading && extraData?.klines1h && (
                <span style={{ fontSize:9, color:"#2a5a7a" }}>
                  72h: <span style={{color:pctColor(extraData.klines1h.length > 1 ?
                    ((parseFloat(extraData.klines1h[extraData.klines1h.length-1][4]) - parseFloat(extraData.klines1h[0][4])) / parseFloat(extraData.klines1h[0][4])) * 100
                    : null)}}>
                    {extraData.klines1h.length > 1
                      ? pctFmt(((parseFloat(extraData.klines1h[extraData.klines1h.length-1][4]) - parseFloat(extraData.klines1h[0][4])) / parseFloat(extraData.klines1h[0][4])) * 100)
                      : "─"}
                  </span>
                </span>
              )}
            </div>
            <MiniChart klines1h={extraData?.klines1h} oiHistory={extraData?.oiHistory} direction={a.direction} />
          </div>

          {/* ── OI Analysis ── */}
          <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:10, padding:"12px 14px", marginBottom:16 }}>
            <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>未平倉合約 OI</div>
            {extraLoading ? (
              <div style={{ fontSize:10, color:"#1a3050" }}>載入中…</div>
            ) : oiVals.length < 2 ? (
              <div style={{ fontSize:10, color:"#1a3050" }}>OI 資料不可用（此幣種可能無永續合約）</div>
            ) : (
              <>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr 1fr", gap:8, marginBottom:10 }}>
                  {[
                    { label:"當前 OI",    val: oiCurr > 1e6 ? `${(oiCurr/1e6).toFixed(2)}M` : oiCurr.toFixed(0), color:"#c8d8e8" },
                    { label:"1h 變化",    val: `${oiChg1h >= 0?"+":""}${oiChg1h.toFixed(3)}%`, color: oiChg1h >= 0 ? "#7eb8f7" : "#ff9966" },
                    { label:"24h 變化",   val: `${oiChg24 >= 0?"+":""}${oiChg24.toFixed(2)}%`, color: oiChg24 >= 0 ? "#7eb8f7" : "#ff9966" },
                    { label:"OI 趨勢",    val: oiChg24 > 1 ? "↑ 增加" : oiChg24 < -1 ? "↓ 減少" : "→ 持平", color: oiChg24 > 1 ? "#7eb8f7" : oiChg24 < -1 ? "#ff9966" : "#3a5a7a" },
                  ].map((b,i) => (
                    <div key={i} style={{ background:"rgba(0,0,0,0.2)", borderRadius:6, padding:"8px 10px" }}>
                      <div style={{ fontSize:8, color:"#2a4a6a", marginBottom:3 }}>{b.label}</div>
                      <div style={{ fontSize:12, fontWeight:700, color:b.color }}>{b.val}</div>
                    </div>
                  ))}
                </div>
                {oiSig && (
                  <div style={{ background:`${oiSig.color}10`, border:`1px solid ${oiSig.color}30`, borderRadius:7, padding:"9px 12px", fontSize:11, display:"flex", alignItems:"center", gap:10 }}>
                    <span style={{ fontWeight:700, color:oiSig.color, minWidth:60 }}>{oiSig.text}</span>
                    <span style={{ color:"#6a8aaa" }}>{oiSig.desc}</span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* ── Funding Rate ── */}
          <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:10, padding:"12px 16px", marginBottom:12, display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
            <div>
              <div style={{ fontSize:9, color:"#2a4a6a", marginBottom:4 }}>資金費率 (8h)</div>
              <div style={{ fontSize:16, fontWeight:700, color:frc }}>{a.frPct >= 0 ? "+" : ""}{a.frPct.toFixed(4)}%</div>
            </div>
            <div>
              <div style={{ fontSize:9, color:"#2a4a6a", marginBottom:4 }}>情緒狀態</div>
              <div style={{ fontSize:14, fontWeight:700, color:frc }}>{frl}</div>
            </div>
            <div>
              <div style={{ fontSize:9, color:"#2a4a6a", marginBottom:4 }}>年化費率</div>
              <div style={{ fontSize:14, fontWeight:700, color:frc }}>{(a.frPct * 3 * 365).toFixed(1)}%</div>
            </div>
          </div>
          <div style={{ background:frc==="#ff3d6b"?"rgba(255,61,107,0.07)":frc==="#00e87a"?"rgba(0,232,122,0.06)":"rgba(126,184,247,0.04)", border:`1px solid ${frc}20`, borderRadius:8, padding:"10px 14px", marginBottom:16, fontSize:11, color:"#8aaac8", lineHeight:1.8 }}>
            {a.frPct < -0.03
              ? <><span style={{color:"#00e87a",fontWeight:600}}>🔋 空方擠兌風險</span> — 空頭大量支付費率，若行情反彈可觸發軋空，對多方有利。</>
              : a.frPct > 0.10
              ? <><span style={{color:"#ff3d6b",fontWeight:600}}>⚠️ 多方擁擠警告</span> — 多頭大量支付費率，若行情走弱將觸發多殺多，追高風險高。</>
              : <><span style={{color:"#7eb8f7",fontWeight:600}}>✦ 資金費率中性</span> — 多空方向均衡，訊號較乾淨，方向主要由動能決定。</>
            }
          </div>

          {/* ── Warnings ── */}
          {a.isChasing && (
            <div style={{ background:"rgba(255,102,51,0.10)", border:"1px solid rgba(255,102,51,0.3)", borderRadius:8, padding:14, marginBottom:16, fontSize:12, color:"#ff8855" }}>
              <div style={{ fontWeight:700, marginBottom:6 }}>⏳ 追高警告</div>
              貼頂 {(a.highRatio*100).toFixed(1)}%，漲幅 +{a.pct.toFixed(1)}%。等回調至日高 80–90% 位置再考慮。
            </div>
          )}
          {a.isPulledBack && !a.isChasing && (
            <div style={{ background:"rgba(0,232,122,0.05)", border:"1px solid rgba(0,232,122,0.18)", borderRadius:8, padding:12, marginBottom:16, fontSize:11, color:"#00aa55" }}>
              ↩ 已從高點充分回調，位置佳 — 確認止跌後可考慮進場
            </div>
          )}

          {/* ── Level chart ── */}
          {hasTrade && (
            <div style={{ marginBottom:18 }}>
              <div style={{ fontSize:10, color:"#2a4a6a", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>點位分析</div>
              {levels.map((lv,i) => (
                <div key={i} style={{ display:"flex", alignItems:"center", gap:10, marginBottom:8 }}>
                  <div style={{ width:40, fontSize:9, color:lv.color, textAlign:"right" }}>{lv.label}</div>
                  <div style={{ flex:1, height:2, background:`${lv.color}${lv.type==="entry"?"ff":"40"}`, borderRadius:2 }} />
                  <div style={{ fontSize:12, color:lv.color, fontWeight:lv.type==="entry"?"700":"400", minWidth:90, textAlign:"right" }}>${fp(lv.val)}</div>
                  <div style={{ fontSize:10, color:lv.color, minWidth:56, textAlign:"right" }}>
                    {lv.type!=="entry" ? `${parseFloat(lv.pct)>=0?"+":""}${lv.pct}%` : ""}
                  </div>
                </div>
              ))}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginTop:12 }}>
                {[
                  { label:"風險 SL",  val:`${a.slPct.toFixed(2)}%`, color:"#ff3d6b" },
                  { label:"R:R TP1",  val:`1 : ${a.rr1}`,           color:"#ffd700" },
                  { label:"R:R TP2",  val:`1 : ${a.rr2}`,           color:"#00e87a" },
                ].map((b,i)=>(
                  <div key={i} style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:"10px 12px" }}>
                    <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:4 }}>{b.label}</div>
                    <div style={{ fontSize:14, fontWeight:700, color:b.color }}>{b.val}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── ROC Table ── */}
          <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:10, padding:"12px 14px", marginBottom:16 }}>
            <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>ROC 漲跌幅</div>
            {extraLoading ? (
              <div style={{ fontSize:10, color:"#1a3050" }}>載入中…</div>
            ) : (
              <div style={{ display:"grid", gridTemplateColumns:"repeat(5,1fr)", gap:6 }}>
                {rocs.map(r => (
                  <div key={r.label} style={{ background:"rgba(0,0,0,0.2)", borderRadius:7, padding:"9px 8px", textAlign:"center" }}>
                    <div style={{ fontSize:8, color:"#2a4a6a", marginBottom:5, letterSpacing:1 }}>{r.label}</div>
                    <div style={{ fontSize:13, fontWeight:700, color:pctColor(r.val) }}>{pctFmt(r.val)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── RS vs BTC (5 day) ── */}
          {coin.symbol !== "BTCUSDT" && (
            <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:10, padding:"12px 14px", marginBottom:16 }}>
              <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>相對強度 RS · 近 5 日 vs BTC</div>
              {extraLoading ? (
                <div style={{ fontSize:10, color:"#1a3050" }}>載入中…</div>
              ) : !rs5d ? (
                <div style={{ fontSize:10, color:"#1a3050" }}>RS 資料不足</div>
              ) : (
                <>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr 1fr", gap:8, marginBottom:10 }}>
                    {[
                      { label:`${base} 5日`, val: rs5d.coinRet, fmt: pctFmt(rs5d.coinRet) },
                      { label:"BTC 5日",     val: rs5d.btcRet,  fmt: pctFmt(rs5d.btcRet)  },
                      { label:"超額回報",    val: rs5d.excess,  fmt: pctFmt(rs5d.excess)   },
                      { label:"RS 比值",     val: rs5d.ratio != null ? rs5d.ratio - 1 : null,
                        fmt: rs5d.ratio != null ? rs5d.ratio.toFixed(2) + "x" : "─" },
                    ].map((b,i) => (
                      <div key={i} style={{ background:"rgba(0,0,0,0.2)", borderRadius:6, padding:"8px 10px" }}>
                        <div style={{ fontSize:8, color:"#2a4a6a", marginBottom:3 }}>{b.label}</div>
                        <div style={{ fontSize:12, fontWeight:700, color:pctColor(b.val) }}>{b.fmt}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ background: rs5d.excess >= 0 ? "rgba(0,232,122,0.06)" : "rgba(255,61,107,0.06)", border:`1px solid ${rs5d.excess >= 0 ? "rgba(0,232,122,0.2)" : "rgba(255,61,107,0.2)"}`, borderRadius:7, padding:"8px 12px", fontSize:11, color:"#6a8aaa" }}>
                    {rs5d.excess >= 3
                      ? <><span style={{color:"#00e87a",fontWeight:600}}>🔥 強勢領漲</span> — 近 5 日跑贏 BTC {rs5d.excess.toFixed(2)}%，動能強於大盤</>
                      : rs5d.excess >= 0
                      ? <><span style={{color:"#7eb8f7",fontWeight:600}}>✦ 略優大盤</span> — 近 5 日微幅跑贏 BTC {rs5d.excess.toFixed(2)}%</>
                      : rs5d.excess >= -3
                      ? <><span style={{color:"#ffd700",fontWeight:600}}>↓ 略弱大盤</span> — 近 5 日落後 BTC {Math.abs(rs5d.excess).toFixed(2)}%，注意相對弱勢</>
                      : <><span style={{color:"#ff3d6b",fontWeight:600}}>⚠️ 明顯弱勢</span> — 近 5 日大幅落後 BTC {Math.abs(rs5d.excess).toFixed(2)}%，慎入</>
                    }
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── Strategy note ── */}
          {hasTrade && (
            <div style={{ background:`${ds.color}08`, border:`1px solid ${ds.color}20`, borderRadius:8, padding:14, marginBottom:16, fontSize:11, color:"#8aaac8", lineHeight:1.9 }}>
              {a.direction === "LONG" ? (
                <>
                  <div style={{color:"#00e87a",fontWeight:600,marginBottom:4}}>▲ 做多策略 · 永續合約</div>
                  開倉：<b style={{color:"#00e87a"}}>Buy/Long</b> &nbsp;·&nbsp; 建議槓桿 3–5x<br/>
                  止損 SL <span style={{color:"#ff3d6b"}}>${fp(a.sl)}</span> — 跌破立即平倉，不猶豫<br/>
                  TP1 <span style={{color:"#ffd700"}}>${fp(a.tp1)}</span> — 到達平 50% 倉位<br/>
                  TP2 <span style={{color:"#00e87a"}}>${fp(a.tp2)}</span> — 剩餘全部平倉<br/>
                  <span style={{color:"#3a5a7a",fontSize:10}}>Sykes 原則：紀律止損 &gt; 一切，日內交易不隔夜</span>
                </>
              ) : (
                <>
                  <div style={{color:"#ff3d6b",fontWeight:600,marginBottom:4}}>▼ 做空策略 · Pump & Dump</div>
                  開倉：<b style={{color:"#ff3d6b"}}>Sell/Short</b> &nbsp;·&nbsp; 確認量縮上影線後進場<br/>
                  止損 SL <span style={{color:"#ff3d6b"}}>${fp(a.sl)}</span> — 創新高立即認錯<br/>
                  TP1 <span style={{color:"#ffd700"}}>${fp(a.tp1)}</span> — 平 50% 倉位<br/>
                  TP2 <span style={{color:"#00e87a"}}>${fp(a.tp2)}</span> — 全平<br/>
                  <span style={{color:"#3a5a7a",fontSize:10}}>做空風險高，建議 3x 以下槓桿</span>
                </>
              )}
            </div>
          )}

          {/* ── Tags ── */}
          {a.tags.length > 0 && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:16 }}>
              {a.tags.map((tag,i) => (
                <span key={i} style={{ fontSize:10, color:"#4a7a9a", background:"rgba(74,122,154,0.08)", border:"1px solid rgba(74,122,154,0.15)", borderRadius:4, padding:"3px 8px" }}>{tag}</span>
              ))}
            </div>
          )}

          {/* ── Buttons ── */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginBottom:10 }}>
            <a href={`https://www.binance.com/zh-TC/futures/${base}USDT`} target="_blank" rel="noreferrer"
              style={{ padding:"10px 8px", background:"rgba(240,185,11,0.12)", border:"1px solid rgba(240,185,11,0.3)", color:"#f0b90b", fontFamily:"inherit", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
              幣安合約 ↗
            </a>
            <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT.P`} target="_blank" rel="noreferrer"
              style={{ padding:"10px 8px", background:"rgba(33,150,243,0.10)", border:"1px solid rgba(33,150,243,0.25)", color:"#64b5f6", fontFamily:"inherit", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
              TV 合約圖 ↗
            </a>
            <button onClick={()=>setShowCalc(true)}
              style={{ padding:"10px 8px", background:`${ds.color}15`, border:`1px solid ${ds.color}40`, color:ds.color, fontFamily:"inherit", fontSize:11, borderRadius:8, cursor:"pointer" }}>
              槓桿計算 ⚡
            </button>
          </div>
          <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT`} target="_blank" rel="noreferrer"
            style={{ width:"100%", padding:"9px", background:"rgba(30,58,95,0.3)", border:"1px solid #1e3a5f", color:"#5a8aaa", fontFamily:"inherit", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
            TV 現貨圖 ↗
          </a>
        </div>
      </div>
    </>
  );
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function SykesScanner() {
  const [coins,      setCoins]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [countdown,  setCountdown]  = useState(15);
  const [filter,     setFilter]     = useState("long");
  const [search,     setSearch]     = useState("");
  const [sortBy,     setSortBy]     = useState("score");
  const [selected,   setSelected]   = useState(null);
  const timerRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      // Parallel fetch: spot ticker + funding rates (premiumIndex = all symbols, one call)
      const [tickerRes, fundingRes] = await Promise.all([
        fetch(BAPI("/api/v3/ticker/24hr")),
        fetch(FAPI("/fapi/v1/premiumIndex")),
      ]);

      if (!tickerRes.ok) throw new Error("ticker fail");

      const tickerData  = await tickerRes.json();
      // Build funding rate map: symbol → frDecimal
      const frMap = {};
      if (fundingRes.ok) {
        const frData = await fundingRes.json();
        if (Array.isArray(frData)) {
          frData.forEach(item => {
            if (item.symbol && item.lastFundingRate != null) {
              frMap[item.symbol] = parseFloat(item.lastFundingRate);
            }
          });
        }
      }

      const usdt = tickerData
        .filter(t =>
          t.symbol.endsWith("USDT") &&
          !/UP|DOWN|BEAR|BULL/.test(t.symbol) &&
          parseFloat(t.quoteVolume) >= 500_000 &&
          parseFloat(t.lastPrice)   > 0 &&
          parseFloat(t.count)       >= 100
        )
        .map(t => ({
          ...t,
          _a: analyze(t, frMap[t.symbol] ?? null),
        }));

      setCoins(usdt);
      setLastUpdate(new Date());
      setCountdown(15);
      setError(null);
    } catch (e) {
      setError("無法連接 API — " + (e.message || "請檢查代理設定"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const iv = setInterval(fetchData, 15000);
    return () => clearInterval(iv);
  }, [fetchData]);

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setCountdown(c => c > 0 ? c - 1 : 15), 1000);
    return () => clearInterval(timerRef.current);
  }, [lastUpdate]);

  const filtered = coins
    .filter(c => {
      if (filter === "A")     return c._a.quality === "A";
      if (filter === "long")  return c._a.direction === "LONG" && c._a.quality !== "WAIT";
      if (filter === "short") return c._a.direction === "SHORT";
      if (filter === "wait")  return c._a.quality === "WAIT";
      if (filter === "watch") return c._a.score >= 4 && c._a.score < 7;
      if (filter === "fr")    return Math.abs(c._a.frPct) > 0.05; // extreme FR
      return true;
    })
    .filter(c => !search || c.symbol.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) =>
      sortBy === "score" ? b._a.score - a._a.score :
      sortBy === "pct"   ? b._a.pct   - a._a.pct   :
      sortBy === "vol"   ? b._a.vol   - a._a.vol   :
      sortBy === "fr"    ? a._a.frPct - b._a.frPct  : 0  // most negative FR first
    )
    .slice(0, 60);

  const counts = {
    A:     coins.filter(c => c._a.quality === "A" && c._a.direction !== "NEUTRAL").length,
    long:  coins.filter(c => c._a.direction === "LONG"  && c._a.quality !== "WAIT").length,
    short: coins.filter(c => c._a.direction === "SHORT").length,
    wait:  coins.filter(c => c._a.quality === "WAIT").length,
    fr:    coins.filter(c => Math.abs(c._a.frPct) > 0.05).length,
  };

  return (
    <div style={{ background:"#04070d", minHeight:"100vh", width:"100%", fontFamily:"'JetBrains Mono','Courier New',monospace", color:"#c8d8e8" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;600;700&display=swap');
        *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
        html, body, #root { background:#04070d !important; min-height:100%; width:100%; }
        body { overflow-x:hidden; }
        ::-webkit-scrollbar { width:3px; } ::-webkit-scrollbar-track { background:#040710; } ::-webkit-scrollbar-thumb { background:#1a3050; }
        .row { transition:background 0.1s; cursor:pointer; }
        .row:hover { background:rgba(20,45,80,0.4) !important; }
        .pill { padding:4px 12px; border-radius:20px; font-size:10px; font-weight:600; letter-spacing:0.5px; cursor:pointer; border:1px solid transparent; transition:all 0.15s; font-family:inherit; }
        .srt  { background:none; border:none; color:#2a4a6a; font-family:inherit; font-size:9px; cursor:pointer; padding:2px 4px; letter-spacing:1px; text-transform:uppercase; }
        .srt:hover,.srt.on { color:#7eb8f7; }
        input[type=search] { background:rgba(255,255,255,0.03); border:1px solid #0e2030; color:#c8d8e8; padding:6px 12px; border-radius:6px; font-family:inherit; font-size:11px; outline:none; }
        input:focus { border-color:#1e3a5f; }
        .fut-btn { background:rgba(240,185,11,0.1);  border:1px solid rgba(240,185,11,0.25); color:#f0b90b; padding:3px 8px; border-radius:4px; font-family:inherit; font-size:9px; cursor:pointer; text-decoration:none; display:flex; align-items:center; }
        .tv-btn  { background:rgba(33,150,243,0.08); border:1px solid rgba(33,150,243,0.2);  color:#64b5f6; padding:3px 7px; border-radius:4px; font-family:inherit; font-size:9px; cursor:pointer; text-decoration:none; display:flex; align-items:center; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }
        @keyframes pulse { 0%,100%{transform:scale(1)} 50%{transform:scale(1.15)} }
      `}</style>

      {selected && <DetailPanel coin={selected} onClose={()=>setSelected(null)} />}

      {/* Header */}
      <div style={{ background:"#020508", borderBottom:"1px solid #080f18", padding:"14px 20px", display:"flex", alignItems:"center", gap:14, flexWrap:"wrap" }}>
        <div>
          <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:4, textTransform:"uppercase" }}>Binance · Sykes Method v5 · FR-Enhanced</div>
          <div style={{ fontSize:19, fontWeight:700, color:"#ddeeff", letterSpacing:1.5 }}>永續合約掃描器</div>
        </div>
        {/* BTC live price */}
        {(() => {
          const btc = coins.find(c => c.symbol === "BTCUSDT");
          if (!btc) return null;
          const bp = btc._a, isUp = bp.pct >= 0;
          return (
            <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:"6px 14px", display:"flex", alignItems:"center", gap:10 }}>
              <span style={{ fontSize:9, color:"#1e3a5f", letterSpacing:1 }}>BTC</span>
              <span style={{ fontSize:14, fontWeight:700, color:"#ddeeff" }}>${fp(bp.price)}</span>
              <span style={{ fontSize:11, fontWeight:600, color:isUp?"#00cc66":"#ff4466" }}>{isUp?"+":""}{bp.pct.toFixed(2)}%</span>
            </div>
          );
        })()}
        <div style={{ flex:1 }} />
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          {coins.length > 0 && (
            <>
              <span style={{ width:7, height:7, borderRadius:"50%", background:"#00cc66", display:"inline-block", animation:"blink 2s infinite" }} />
              <span style={{ color:"#2a5a7a", fontSize:10 }}>
                {lastUpdate?.toLocaleTimeString()} · <span style={{color:countdown<=5?"#ff6633":"#2a5a7a"}}>{countdown}s</span>
              </span>
            </>
          )}
          <button onClick={fetchData} style={{ background:"rgba(20,45,80,0.5)", border:"1px solid #0e2030", color:"#5a8aaa", padding:"5px 14px", borderRadius:5, fontFamily:"inherit", fontSize:11, cursor:"pointer" }}>↻</button>
        </div>
      </div>

      {/* Market Sentiment Bar */}
      <SentimentBar coins={coins} />

      {/* Stat bar */}
      <div style={{ padding:"8px 20px", borderBottom:"1px solid #060b12", display:"flex", gap:16, alignItems:"center", flexWrap:"wrap" }}>
        <div style={{ fontSize:10, color:"#00e87a" }}>A級 <span style={{fontSize:14,fontWeight:700}}>{counts.A}</span></div>
        <div style={{ fontSize:10, color:"#00cc66" }}>▲ 做多 <span style={{fontSize:14,fontWeight:700}}>{counts.long}</span></div>
        <div style={{ fontSize:10, color:"#ff3d6b" }}>▼ 做空 <span style={{fontSize:14,fontWeight:700}}>{counts.short}</span></div>
        <div style={{ fontSize:10, color:"#ff7733" }}>⏳ 等回調 <span style={{fontSize:14,fontWeight:700}}>{counts.wait}</span></div>
        <div style={{ fontSize:10, color:"#7eb8f7" }}>⚡ 極端FR <span style={{fontSize:14,fontWeight:700}}>{counts.fr}</span></div>
        <div style={{ fontSize:10, color:"#1e3a5f" }}>共 {coins.length}</div>
      </div>

      {/* Filters */}
      <div style={{ padding:"10px 20px", borderBottom:"1px solid #060c14", display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
        {[
          { k:"A",     l:"⭐ A級最佳", c:"#00e87a" },
          { k:"long",  l:"▲ 做多",    c:"#00cc66" },
          { k:"short", l:"▼ 做空",    c:"#ff3d6b" },
          { k:"wait",  l:"⏳ 等回調",  c:"#ff7733" },
          { k:"fr",    l:"⚡ 極端FR",  c:"#7eb8f7" },
          { k:"watch", l:"觀察",      c:"#4a6a8a"  },
          { k:"all",   l:"全部",      c:"#2a4a6a"  },
        ].map(f => (
          <button key={f.k} className="pill" onClick={()=>setFilter(f.k)}
            style={{ color:f.c, background:filter===f.k?`${f.c}18`:"transparent", borderColor:filter===f.k?`${f.c}60`:"transparent" }}>
            {f.l}
          </button>
        ))}
        <div style={{ flex:1 }} />
        <input type="search" placeholder="搜尋..." value={search} onChange={e=>setSearch(e.target.value)} style={{width:130}} />
      </div>

      {error && <div style={{ margin:"12px 20px", padding:12, background:"rgba(255,60,60,0.07)", border:"1px solid rgba(255,60,60,0.15)", borderRadius:6, color:"#ff6060", fontSize:11 }}>⚠️ {error}</div>}
      {loading && <div style={{ textAlign:"center", color:"#1e3a5f", padding:40, fontSize:12 }}>掃描中...</div>}

      {/* Table header */}
      <div style={{ padding:"7px 20px", display:"grid", gridTemplateColumns:"150px 70px 46px 50px 58px 86px 86px 80px 68px 80px 96px", gap:4, fontSize:9, color:"#1e3a5f", letterSpacing:1.5, textTransform:"uppercase", borderBottom:"1px solid #06101a" }}>
        <span>幣種</span>
        <button className={`srt ${sortBy==="pct"?"on":""}`}   onClick={()=>setSortBy("pct")}>漲跌 ↕</button>
        <button className={`srt ${sortBy==="score"?"on":""}`} onClick={()=>setSortBy("score")}>分 ↕</button>
        <span>品質</span>
        <span>方向</span>
        <span>止損 SL</span>
        <span>止盈 TP1</span>
        <span>止盈 TP2</span>
        <button className={`srt ${sortBy==="vol"?"on":""}`}   onClick={()=>setSortBy("vol")}>量 ↕</button>
        <button className={`srt ${sortBy==="fr"?"on":""}`}    onClick={()=>setSortBy("fr")}>資金費 ↕</button>
        <span>操作</span>
      </div>

      {/* Rows */}
      {filtered.map(c => {
        const a    = c._a;
        const ds   = DIR[a.direction];
        const qs   = QUALITY[a.quality];
        const base = c.symbol.replace("USDT","");
        const hasTrade = a.direction !== "NEUTRAL";
        const frc  = frColor(a.frPct);
        return (
          <div key={c.symbol} className="row" onClick={()=>setSelected(c)}
            style={{ padding:"8px 20px", display:"grid", gridTemplateColumns:"150px 70px 46px 50px 58px 86px 86px 80px 68px 80px 96px", gap:4, alignItems:"center", borderBottom:"1px solid #050c14", background:ds.bg }}>

            <div style={{ display:"flex", alignItems:"center", gap:7 }}>
              <span style={{ width:5, height:5, borderRadius:"50%", background:ds.color, display:"inline-block", opacity:a.direction==="NEUTRAL"?0.15:1, flexShrink:0 }} />
              <div>
                <div style={{ display:"flex", alignItems:"center", gap:5 }}>
                  <span style={{ fontSize:12, fontWeight:700, color:"#ddeeff" }}>{base}</span>
                  {!a.hasFutures && <span style={{ fontSize:7, color:"#3a5a7a", background:"rgba(58,90,122,0.15)", border:"1px solid #1a3050", borderRadius:3, padding:"0 4px", letterSpacing:0.5 }}>現貨</span>}
                </div>
                <div style={{ fontSize:9, color:"#1e3a5f" }}>${fp(a.price)}</div>
                <RangeBar a={a} />
              </div>
            </div>

            <div style={{ fontSize:12, fontWeight:600, color:a.pct>=0?"#00cc66":"#ff4466" }}>
              {a.pct>=0?"+":""}{a.pct.toFixed(2)}%
            </div>

            <div style={{ fontSize:13, fontWeight:700, color:a.score>=7?"#ffd700":a.score>=5?"#7eb8f7":"#3a5a7a" }}>
              {a.score}
            </div>

            <div style={{ fontSize:10, fontWeight:700, color:qs.color, background:qs.bg, padding:"2px 5px", borderRadius:4, textAlign:"center" }}>
              {qs.label}
            </div>

            <div style={{ fontSize:10, fontWeight:700, color:ds.color }}>
              {a.direction==="LONG"?"▲":a.direction==="SHORT"?"▼":"─"}
            </div>

            {hasTrade ? <>
              <div style={{ fontSize:10, color:"#ff3d6b" }}>${fp(a.sl)}<br/><span style={{fontSize:8,color:"#5a2a3a"}}>{pd(a.price,a.sl)}%</span></div>
              <div style={{ fontSize:10, color:"#ffd700" }}>${fp(a.tp1)}<br/><span style={{fontSize:8,color:"#5a4a1a"}}>{pd(a.price,a.tp1)}%</span></div>
              <div style={{ fontSize:10, color:"#00e87a" }}>${fp(a.tp2)}<br/><span style={{fontSize:8,color:"#1a4a2a"}}>{pd(a.price,a.tp2)}%</span></div>
            </> : <>
              <div style={{color:"#1a2a3a",fontSize:10}}>─</div>
              <div style={{color:"#1a2a3a",fontSize:10}}>─</div>
              <div style={{color:"#1a2a3a",fontSize:10}}>─</div>
            </>}

            <div style={{ fontSize:10, color:"#3a5a7a" }}>${fv(a.vol)}</div>

            {/* Funding rate cell */}
            <div>
              {a.hasFutures ? (
                <>
                  <div style={{ fontSize:10, fontWeight:600, color:frc }}>
                    {a.frPct !== 0 ? `${a.frPct >= 0 ? "+" : ""}${a.frPct.toFixed(3)}%` : "+0.000%"}
                  </div>
                  <div style={{ fontSize:8, color:frc, opacity:0.7 }}>{frLabel(a.frPct)}</div>
                </>
              ) : (
                <div style={{ fontSize:9, color:"#1e3a5f" }}>現貨<br/><span style={{fontSize:8,color:"#1a3050"}}>無合約</span></div>
              )}
            </div>

            <div style={{ display:"flex", gap:4 }} onClick={e=>e.stopPropagation()}>
              <a href={`https://www.binance.com/zh-TC/futures/${c.symbol}`} target="_blank" rel="noreferrer" className="fut-btn">合約 ↗</a>
              <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT.P`} target="_blank" rel="noreferrer" className="tv-btn">TV ↗</a>
            </div>
          </div>
        );
      })}

      {filtered.length === 0 && !loading && (
        <div style={{ textAlign:"center", color:"#1e3a5f", padding:40, fontSize:12 }}>目前無符合條件的幣種</div>
      )}

      <div style={{ padding:"14px 20px", borderTop:"1px solid #060c14", color:"#1a3050", fontSize:9, display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
        <span>v5 · 4-Factor Anti-Overfitting · Funding Rate Emotion · 15s Refresh</span>
        <span>⚠️ 僅供參考，合約交易可能損失全部本金</span>
      </div>
    </div>
  );
}
