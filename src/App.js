import { useState, useEffect, useCallback } from "react";

// ─── ANALYSIS v4（含追高過濾 + 回調確認）────────────────────────────────────
function analyze(t) {
  const price     = parseFloat(t.lastPrice);
  const high      = parseFloat(t.highPrice);
  const low       = parseFloat(t.lowPrice);
  const open      = parseFloat(t.openPrice);
  const pct       = parseFloat(t.priceChangePercent);
  const vol       = parseFloat(t.quoteVolume);
  const range     = high - low;
  const highRatio = price / high;  // 目前價距日高
  const lowRatio  = price / low;   // 目前價距日低
  const bodyPct   = ((price - open) / open) * 100; // 目前 K 棒實體漲跌

  // ── 追高偵測 ────────────────────────────────────────────────────────────────
  // 如果目前價格仍非常貼近日高（>97%）且漲幅大，代表還沒回調
  const isChasing    = pct >= 15 && highRatio >= 0.95;
  // 已暴漲但開始回調中（日高後拉回超過 5%）
  const isPulledBack = pct >= 10 && highRatio < 0.92 && highRatio >= 0.80;
  // 回調充分，貼近日低後反彈（底部反彈型）
  const isRecovering = pct >= 5 && lowRatio < 1.08 && highRatio < 0.90;

  // ── 方向判斷（更嚴格）────────────────────────────────────────────────────────
  // 做多：有動能、量能 2x+、不在頂部追高、回調後才進
  const longCond  = pct >= 5 && pct < 25
                 && highRatio >= 0.82 && highRatio <= 0.95
                 && vol >= 8_000_000
                 && !isChasing;

  // 做空：極度過熱 Pump & Dump
  const cond1     = pct >= 18 && highRatio >= 0.97;
  const cond2     = pct >= 25;
  const cond3     = pct >= 15 && vol >= 50_000_000 && highRatio >= 0.98;
  const shortCond = cond1 || cond2 || cond3;

  const isLong  = longCond && !shortCond;
  const isShort = shortCond;

  // ── 進場品質評級 ─────────────────────────────────────────────────────────────
  // A級：完美回調，從高點拉回 8-18%，量縮後止跌
  // B級：合理位置，未到頂未追高
  // C級：勉強符合，謹慎操作
  // WAIT：已漲過，等回調
  let quality = "C", qualityNote = "";
  if (isChasing) {
    quality = "WAIT"; qualityNote = "⏳ 已追高，等回調";
  } else if (isLong) {
    if (isPulledBack && vol >= 20_000_000) {
      quality = "A"; qualityNote = "✅ 回調充分，最佳進場";
    } else if (highRatio >= 0.85 && highRatio <= 0.93 && vol >= 15_000_000) {
      quality = "A"; qualityNote = "✅ 位置理想";
    } else if (highRatio <= 0.95 && vol >= 10_000_000) {
      quality = "B"; qualityNote = "👀 位置尚可";
    } else {
      quality = "C"; qualityNote = "⚠️ 謹慎，量能偏低";
    }
  } else if (isShort) {
    if (highRatio >= 0.98 && vol >= 30_000_000) {
      quality = "A"; qualityNote = "✅ 頂部放量，強烈做空";
    } else {
      quality = "B"; qualityNote = "👀 做空訊號";
    }
  }

  // ── Sykes 評分 ────────────────────────────────────────────────────────────────
  let score = 0, tags = [];
  if (pct >= 15)      { score += 4; tags.push("🚀 +15%+"); }
  else if (pct >= 10) { score += 3; tags.push("📈 +10%+"); }
  else if (pct >= 5)  { score += 2; tags.push("↑ +5%+"); }
  else if (pct >= 2)  { score += 1; }
  else if (pct < -8)  { score -= 1; }

  if (highRatio >= 0.97)         { score += 3; tags.push("🔝 觸頂"); }
  else if (highRatio >= 0.90)    { score += 1; tags.push("↗ 近頂"); }

  if (vol >= 100_000_000)        { score += 3; tags.push("💧 超高量"); }
  else if (vol >= 20_000_000)    { score += 2; tags.push("💧 高量"); }
  else if (vol >= 5_000_000)     { score += 1; }

  const rng = (range / low) * 100;
  if (rng >= 20)                 { score += 2; tags.push("📊 大波動"); }
  else if (rng >= 10)            { score += 1; }

  if (isPulledBack)              { score += 1; tags.push("↩ 回調中"); }
  if (isChasing)                 { score -= 2; tags.push("🚫 追高"); }

  // ── TP/SL（基於日內波動 ATR）─────────────────────────────────────────────────
  const atr = range > 0 ? range : price * 0.05;
  let sl, tp1, tp2;
  if (isLong) {
    sl  = Math.max(low * 0.998, price - atr * 0.06);
    tp1 = price + atr * 0.12;
    tp2 = price + atr * 0.25;
  } else if (isShort) {
    sl  = Math.min(high * 1.002, price + atr * 0.06);
    tp1 = price - atr * 0.12;
    tp2 = price - atr * 0.25;
  }
  const slPct  = sl  ? Math.abs(((sl  - price) / price) * 100) : 0;
  const tp1Pct = tp1 ? Math.abs(((tp1 - price) / price) * 100) : 0;
  const tp2Pct = tp2 ? Math.abs(((tp2 - price) / price) * 100) : 0;
  const rr1 = slPct > 0 ? (tp1Pct / slPct).toFixed(1) : "-";
  const rr2 = slPct > 0 ? (tp2Pct / slPct).toFixed(1) : "-";

  const direction = isLong ? "LONG" : isShort ? "SHORT" : "NEUTRAL";
  return {
    price, high, low, open, pct, vol, bodyPct,
    direction, score, tags, quality, qualityNote,
    sl, tp1, tp2, slPct, tp1Pct, tp2Pct, rr1, rr2,
    highRatio, isPulledBack, isChasing, isRecovering,
  };
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fp = n => {
  const v = parseFloat(n);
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

const DIR = {
  LONG:    { color:"#00e87a", bg:"rgba(0,232,122,0.07)",    border:"rgba(0,232,122,0.2)",    label:"▲ LONG"  },
  SHORT:   { color:"#ff3d6b", bg:"rgba(255,61,107,0.07)",   border:"rgba(255,61,107,0.2)",   label:"▼ SHORT" },
  NEUTRAL: { color:"#3a5a7a", bg:"transparent",             border:"transparent",            label:"─"       },
};

const QUALITY = {
  A:    { color:"#00e87a", bg:"rgba(0,232,122,0.15)",  label:"A 級" },
  B:    { color:"#ffd700", bg:"rgba(255,215,0,0.12)",  label:"B 級" },
  C:    { color:"#7eb8f7", bg:"rgba(126,184,247,0.08)",label:"C 級" },
  WAIT: { color:"#ff6633", bg:"rgba(255,102,51,0.10)", label:"等待" },
};

// ─── LEVERAGE CALC ─────────────────────────────────────────────────────────────
function LeverageCalc({ a, onClose }) {
  const [capital, setCapital]   = useState(1000);
  const [leverage, setLeverage] = useState(3);
  const position  = capital * leverage;
  const slLoss    = capital * (a.slPct / 100) * leverage;
  const tp1Gain   = capital * (a.tp1Pct / 100) * leverage;
  const tp2Gain   = capital * (a.tp2Pct / 100) * leverage;
  const liqPct    = 100 / leverage * 0.9;
  const ds        = DIR[a.direction];

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(2,5,10,0.92)", zIndex:200, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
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
        <input type="range" min={1} max={20} value={leverage} onChange={e=>setLeverage(+e.target.value)}
          style={{ width:"100%", accentColor:ds.color, marginBottom:4 }} />
        <div style={{ display:"flex", justifyContent:"space-between", fontSize:9, color:"#1e3a5f", marginBottom:16 }}>
          {[1,3,5,10,15,20].map(v=><span key={v} style={{color:leverage===v?ds.color:"#1e3a5f"}}>{v}x</span>)}
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:14 }}>
          {[
            { label:"持倉規模",   val:`$${fv(position)}`,           color:"#ddeeff" },
            { label:"爆倉距離",   val:`-${liqPct.toFixed(1)}%`,     color:"#ff6688" },
            { label:"止損虧損",   val:`-$${slLoss.toFixed(2)}`,     color:"#ff3d6b" },
            { label:"占資金比",   val:`${((slLoss/capital)*100).toFixed(1)}%`, color:(slLoss/capital)*100>10?"#ff3d6b":"#ffd700" },
            { label:"TP1 獲利",   val:`+$${tp1Gain.toFixed(2)}`,    color:"#ffd700" },
            { label:"TP2 獲利",   val:`+$${tp2Gain.toFixed(2)}`,    color:"#00e87a" },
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

// ─── DETAIL PANEL ──────────────────────────────────────────────────────────────
function DetailPanel({ coin, onClose }) {
  const [showCalc, setShowCalc] = useState(false);
  if (!coin) return null;
  const a   = coin._a;
  const ds  = DIR[a.direction];
  const qs  = QUALITY[a.quality];
  const base = coin.symbol.replace("USDT","");
  const hasTrade = a.direction !== "NEUTRAL";

  const levels = hasTrade ? [
    { label:"SL",   val:a.sl,    color:"#ff3d6b", pct:pd(a.price,a.sl),  type:"sl"    },
    { label:"進場", val:a.price, color:"#ffffff",  pct:"0.00",            type:"entry" },
    { label:"TP1",  val:a.tp1,   color:"#ffd700",  pct:pd(a.price,a.tp1), type:"tp"    },
    { label:"TP2",  val:a.tp2,   color:"#00e87a",  pct:pd(a.price,a.tp2), type:"tp2"   },
  ].sort((a,b) => b.val - a.val) : [];

  return (
    <>
      {showCalc && <LeverageCalc a={a} onClose={()=>setShowCalc(false)} />}
      <div style={{ position:"fixed", inset:0, background:"rgba(2,5,10,0.88)", zIndex:100, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
        <div style={{ background:"#080d14", border:`1px solid ${ds.border}`, borderRadius:12, width:"100%", maxWidth:540, padding:24, boxShadow:`0 0 60px ${ds.color}18`, maxHeight:"92vh", overflowY:"auto" }} onClick={e=>e.stopPropagation()}>
          <button onClick={onClose} style={{ position:"absolute", top:14, right:16, background:"none", border:"none", color:"#3a5a7a", fontSize:18, cursor:"pointer" }}>✕</button>

          {/* Header */}
          <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:16 }}>
            <div>
              <div style={{ fontSize:22, fontWeight:700, color:"#e0f0ff" }}>{base}<span style={{color:"#2a4a6a",fontSize:14}}>/USDT</span></div>
              <div style={{ fontSize:12, color:"#4a7a9a", marginTop:2 }}>
                ${fp(a.price)} &nbsp;·&nbsp; <span style={{color:a.pct>=0?"#00cc66":"#ff4466"}}>{a.pct>=0?"+":""}{a.pct.toFixed(2)}%</span>
              </div>
            </div>
            <div style={{ flex:1 }} />
            <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:6 }}>
              <div style={{ background:ds.bg, border:`1px solid ${ds.border}`, borderRadius:8, padding:"5px 14px", color:ds.color, fontSize:15, fontWeight:700 }}>{ds.label}</div>
              <div style={{ background:qs.bg, borderRadius:6, padding:"3px 10px", color:qs.color, fontSize:11, fontWeight:600 }}>{qs.label} &nbsp;{a.qualityNote}</div>
            </div>
          </div>

          {/* 追高警告 */}
          {a.isChasing && (
            <div style={{ background:"rgba(255,102,51,0.10)", border:"1px solid rgba(255,102,51,0.3)", borderRadius:8, padding:14, marginBottom:16, fontSize:12, color:"#ff8855" }}>
              <div style={{ fontWeight:700, marginBottom:6 }}>⏳ 追高警告 — 建議等待回調</div>
              目前價格仍貼近日高 <b>{(a.highRatio*100).toFixed(1)}%</b>，漲幅已達 <b>+{a.pct.toFixed(1)}%</b><br/>
              <span style={{color:"#8a5a3a",fontSize:11}}>等價格回調至日高的 80–90% 位置，再確認止跌後進場更安全。</span>
            </div>
          )}

          {/* 回調確認提示 */}
          {a.isPulledBack && !a.isChasing && (
            <div style={{ background:"rgba(0,232,122,0.06)", border:"1px solid rgba(0,232,122,0.2)", borderRadius:8, padding:12, marginBottom:16, fontSize:11, color:"#00aa55" }}>
              ↩ 已從高點回調，位置較佳，確認止跌後可考慮進場
            </div>
          )}

          {/* Levels */}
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

          {/* Strategy note */}
          {hasTrade && (
            <div style={{ background:`${ds.color}08`, border:`1px solid ${ds.color}20`, borderRadius:8, padding:14, marginBottom:16, fontSize:11, color:"#8aaac8", lineHeight:1.9 }}>
              {a.direction === "LONG" ? (
                <>
                  <div style={{color:"#00e87a",fontWeight:600,marginBottom:4}}>▲ 做多策略 · 永續合約</div>
                  開倉：<b style={{color:"#00e87a"}}>Buy/Long</b> &nbsp;·&nbsp; 建議槓桿 3–5x<br/>
                  止損 SL <span style={{color:"#ff3d6b"}}>${fp(a.sl)}</span> — 跌破立即平倉，不猶豫<br/>
                  TP1 <span style={{color:"#ffd700"}}>${fp(a.tp1)}</span> — 到達平 50% 倉位<br/>
                  TP2 <span style={{color:"#00e87a"}}>${fp(a.tp2)}</span> — 剩餘全部平倉<br/>
                  <span style={{color:"#3a5a7a",fontSize:10}}>賽克斯原則：紀律止損 &gt; 一切，不隔夜持倉</span>
                </>
              ) : (
                <>
                  <div style={{color:"#ff3d6b",fontWeight:600,marginBottom:4}}>▼ 做空策略 · Pump & Dump</div>
                  開倉：<b style={{color:"#ff3d6b"}}>Sell/Short</b> &nbsp;·&nbsp; 確認量縮上影線後進場<br/>
                  止損 SL <span style={{color:"#ff3d6b"}}>${fp(a.sl)}</span> — 創新高立即認錯<br/>
                  TP1 <span style={{color:"#ffd700"}}>${fp(a.tp1)}</span> — 平 50% 倉位<br/>
                  TP2 <span style={{color:"#00e87a"}}>${fp(a.tp2)}</span> — 全平<br/>
                  <span style={{color:"#3a5a7a",fontSize:10}}>做空風險高於做多，建議 3x 以下槓桿</span>
                </>
              )}
            </div>
          )}

          {/* Buttons */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginBottom:10 }}>
            <a href={`https://www.binance.com/zh-TC/futures/${base}USDT`} target="_blank" rel="noreferrer"
              style={{ padding:"10px 8px", background:"rgba(240,185,11,0.12)", border:"1px solid rgba(240,185,11,0.3)", color:"#f0b90b", fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
              幣安合約 ↗
            </a>
            <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT.P`} target="_blank" rel="noreferrer"
              style={{ padding:"10px 8px", background:"rgba(33,150,243,0.10)", border:"1px solid rgba(33,150,243,0.25)", color:"#64b5f6", fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
              TV 合約圖 ↗
            </a>
            <button onClick={()=>setShowCalc(true)}
              style={{ padding:"10px 8px", background:`${ds.color}15`, border:`1px solid ${ds.color}40`, color:ds.color, fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, cursor:"pointer" }}>
              槓桿計算 ⚡
            </button>
          </div>
          <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT`} target="_blank" rel="noreferrer"
            style={{ width:"100%", padding:"9px", background:"rgba(30,58,95,0.3)", border:"1px solid #1e3a5f", color:"#5a8aaa", fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
            TV 現貨圖 ↗
          </a>
        </div>
      </div>
    </>
  );
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function SykesScanner() {
  const [coins, setCoins]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState(null);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [countdown, setCountdown]   = useState(30);
  const [filter, setFilter]         = useState("long");
  const [search, setSearch]         = useState("");
  const [sortBy, setSortBy]         = useState("score");
  const [selected, setSelected]     = useState(null);

  const fetchData = useCallback(async () => {
    try {
      const res  = await fetch("https://api.binance.com/api/v3/ticker/24hr");
      if (!res.ok) throw new Error();
      const data = await res.json();
      const usdt = data
        .filter(t =>
          t.symbol.endsWith("USDT") &&
          !/UP|DOWN|BEAR|BULL/.test(t.symbol) &&
          parseFloat(t.quoteVolume) >= 500_000 &&   // 過濾下架/死幣（成交量幾乎為零）
          parseFloat(t.lastPrice) > 0 &&             // 有實際成交價
          parseFloat(t.count) >= 100                 // 至少有 100 筆交易
        )
        .map(t => ({ ...t, _a: analyze(t) }));
      setCoins(usdt);
      setLastUpdate(new Date());
      setCountdown(30);
      setError(null);
    } catch { setError("無法連接幣安 API"); }
    finally   { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); const iv = setInterval(fetchData, 30000); return ()=>clearInterval(iv); }, [fetchData]);
  useEffect(() => { const t = setInterval(()=>setCountdown(c=>c>0?c-1:30),1000); return ()=>clearInterval(t); }, [lastUpdate]);

  const filtered = coins
    .filter(c => {
      if (filter === "A")     return c._a.quality === "A";
      if (filter === "long")  return c._a.direction === "LONG" && c._a.quality !== "WAIT";
      if (filter === "short") return c._a.direction === "SHORT";
      if (filter === "wait")  return c._a.quality === "WAIT";
      if (filter === "watch") return c._a.score >= 4 && c._a.score < 7;
      return true;
    })
    .filter(c => !search || c.symbol.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) =>
      sortBy === "score" ? b._a.score - a._a.score :
      sortBy === "pct"   ? b._a.pct   - a._a.pct   :
      sortBy === "vol"   ? b._a.vol   - a._a.vol   : 0
    )
    .slice(0, 50);

  const counts = {
    A:     coins.filter(c=>c._a.quality==="A" && c._a.direction!=="NEUTRAL").length,
    long:  coins.filter(c=>c._a.direction==="LONG"  && c._a.quality!=="WAIT").length,
    short: coins.filter(c=>c._a.direction==="SHORT").length,
    wait:  coins.filter(c=>c._a.quality==="WAIT").length,
  };

  return (
    <div style={{ background:"#04070d", minHeight:"100vh", width:"100%", fontFamily:"'JetBrains Mono','Courier New',monospace", color:"#c8d8e8" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;600;700&display=swap');
        *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
        html, body, #root { background:#04070d !important; min-height:100%; width:100%; }
        body { overflow-x:hidden; }
        ::-webkit-scrollbar { width:3px; } ::-webkit-scrollbar-track { background:#040710; } ::-webkit-scrollbar-thumb { background:#1a3050; }
        .row { transition:background 0.12s; cursor:pointer; }
        .row:hover { background:rgba(20,45,80,0.45) !important; }
        .pill { padding:4px 12px; border-radius:20px; font-size:10px; font-weight:600; letter-spacing:0.5px; cursor:pointer; border:1px solid transparent; transition:all 0.15s; font-family:inherit; }
        .srt { background:none; border:none; color:#2a4a6a; font-family:inherit; font-size:9px; cursor:pointer; padding:2px 4px; letter-spacing:1px; text-transform:uppercase; }
        .srt:hover,.srt.on { color:#7eb8f7; }
        input[type=search] { background:rgba(255,255,255,0.03); border:1px solid #0e2030; color:#c8d8e8; padding:6px 12px; border-radius:6px; font-family:inherit; font-size:11px; outline:none; }
        input:focus { border-color:#1e3a5f; }
        .fut-btn { background:rgba(240,185,11,0.1); border:1px solid rgba(240,185,11,0.25); color:#f0b90b; padding:3px 8px; border-radius:4px; font-family:inherit; font-size:9px; cursor:pointer; text-decoration:none; display:flex; align-items:center; }
        .tv-btn  { background:rgba(33,150,243,0.08); border:1px solid rgba(33,150,243,0.2); color:#64b5f6; padding:3px 7px; border-radius:4px; font-family:inherit; font-size:9px; cursor:pointer; text-decoration:none; display:flex; align-items:center; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }
      `}</style>

      {selected && <DetailPanel coin={selected} onClose={()=>setSelected(null)} />}

      {/* Header */}
      <div style={{ background:"#020508", borderBottom:"1px solid #080f18", padding:"14px 20px", display:"flex", alignItems:"center", gap:14, flexWrap:"wrap" }}>
        <div>
          <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:4, textTransform:"uppercase" }}>Binance Futures · Sykes Method v4</div>
          <div style={{ fontSize:19, fontWeight:700, color:"#ddeeff", letterSpacing:1.5 }}>永續合約掃描器</div>
        </div>
        <div style={{ flex:1 }} />
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          {coins.length > 0 && <>
            <span style={{ display:"inline-block", width:7, height:7, borderRadius:"50%", background:"#00cc66", animation:"blink 2s infinite" }} />
            <span style={{ color:"#2a5a7a", fontSize:10 }}>{lastUpdate?.toLocaleTimeString()} · {countdown}s</span>
          </>}
          <button onClick={fetchData} style={{ background:"rgba(20,45,80,0.5)", border:"1px solid #0e2030", color:"#5a8aaa", padding:"5px 14px", borderRadius:5, fontFamily:"inherit", fontSize:11, cursor:"pointer" }}>↻</button>
        </div>
      </div>

      {/* Stat bar */}
      <div style={{ padding:"8px 20px", borderBottom:"1px solid #060b12", display:"flex", gap:16, alignItems:"center", flexWrap:"wrap" }}>
        <div style={{ fontSize:10, color:"#00e87a" }}>A級 <span style={{fontSize:14,fontWeight:700}}>{counts.A}</span></div>
        <div style={{ fontSize:10, color:"#00cc66" }}>▲ 做多 <span style={{fontSize:14,fontWeight:700}}>{counts.long}</span></div>
        <div style={{ fontSize:10, color:"#ff3d6b" }}>▼ 做空 <span style={{fontSize:14,fontWeight:700}}>{counts.short}</span></div>
        <div style={{ fontSize:10, color:"#ff6633" }}>⏳ 等回調 <span style={{fontSize:14,fontWeight:700}}>{counts.wait}</span></div>
        <div style={{ fontSize:10, color:"#1e3a5f" }}>共 {coins.length}</div>
      </div>

      {/* Filters */}
      <div style={{ padding:"10px 20px", borderBottom:"1px solid #060c14", display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
        {[
          { k:"A",     l:"⭐ A級最佳", c:"#00e87a" },
          { k:"long",  l:"▲ 做多",    c:"#00cc66" },
          { k:"short", l:"▼ 做空",    c:"#ff3d6b" },
          { k:"wait",  l:"⏳ 等回調",  c:"#ff6633" },
          { k:"watch", l:"觀察",      c:"#7eb8f7" },
          { k:"all",   l:"全部",      c:"#4a6a8a" },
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

      {/* Table header */}
      <div style={{ padding:"7px 20px", display:"grid", gridTemplateColumns:"160px 75px 50px 55px 60px 90px 90px 85px 75px 100px", gap:6, fontSize:9, color:"#1e3a5f", letterSpacing:1.5, textTransform:"uppercase", borderBottom:"1px solid #06101a" }}>
        <span>幣種</span>
        <button className={`srt ${sortBy==="pct"?"on":""}`} onClick={()=>setSortBy("pct")}>漲跌 ↕</button>
        <button className={`srt ${sortBy==="score"?"on":""}`} onClick={()=>setSortBy("score")}>分 ↕</button>
        <span>品質</span>
        <span>方向</span>
        <span>止損 SL</span>
        <span>止盈 TP1</span>
        <span>止盈 TP2</span>
        <button className={`srt ${sortBy==="vol"?"on":""}`} onClick={()=>setSortBy("vol")}>量 ↕</button>
        <span>操作</span>
      </div>

      {/* Rows */}
      {filtered.map(c => {
        const a    = c._a;
        const ds   = DIR[a.direction];
        const qs   = QUALITY[a.quality];
        const base = c.symbol.replace("USDT","");
        const hasTrade = a.direction !== "NEUTRAL";
        return (
          <div key={c.symbol} className="row" onClick={()=>setSelected(c)}
            style={{ padding:"9px 20px", display:"grid", gridTemplateColumns:"160px 75px 50px 55px 60px 90px 90px 85px 75px 100px", gap:6, alignItems:"center", borderBottom:"1px solid #050c14", background:ds.bg }}>

            <div style={{ display:"flex", alignItems:"center", gap:7 }}>
              <span style={{ width:6, height:6, borderRadius:"50%", background:ds.color, display:"inline-block", opacity:a.direction==="NEUTRAL"?0.15:1 }} />
              <div>
                <div style={{ fontSize:12, fontWeight:700, color:"#ddeeff" }}>{base}</div>
                <div style={{ fontSize:9, color:"#1e3a5f" }}>${fp(a.price)}</div>
              </div>
            </div>

            <div style={{ fontSize:12, fontWeight:600, color:a.pct>=0?"#00cc66":"#ff4466" }}>
              {a.pct>=0?"+":""}{a.pct.toFixed(2)}%
            </div>

            <div style={{ fontSize:13, fontWeight:700, color:a.score>=9?"#ffd700":a.score>=6?"#7eb8f7":"#3a5a7a" }}>
              {a.score}
            </div>

            {/* Quality badge */}
            <div style={{ fontSize:10, fontWeight:700, color:qs.color, background:qs.bg, padding:"2px 6px", borderRadius:4, textAlign:"center" }}>
              {a.quality}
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
        <span>A級 = 最佳進場機會 · B級 = 可考慮 · 等待 = 已追高請勿進場</span>
        <span>⚠️ 僅供參考，合約交易可能損失全部本金</span>
      </div>
    </div>
  );
}