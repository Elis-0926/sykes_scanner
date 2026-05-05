import { useState, useEffect, useCallback, useRef } from "react";

// ─── 抓單幣 1小時 K 線（最近 8 根）────────────────────────────────────────────
async function fetchWithRetry(url, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        // 被限速，等 2 秒再試
        await new Promise(r => setTimeout(r, 2000));
        continue;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      if (i < retries - 1) await new Promise(r => setTimeout(r, 1000));
    }
  }
  return null;
}

async function fetchKlines(symbol) {
  try {
    const data = await fetchWithRetry(
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1h&limit=8`
    );
    if (!data || !Array.isArray(data)) return null;
    // [openTime, open, high, low, close, volume, ...]
    return data.map(k => ({
      open:   parseFloat(k[1]),
      high:   parseFloat(k[2]),
      low:    parseFloat(k[3]),
      close:  parseFloat(k[4]),
      volume: parseFloat(k[5]),
    }));
  } catch { return null; }
}

// ─── 早期動能分析 ─────────────────────────────────────────────────────────────
function analyzeEarly(ticker, klines) {
  const price  = parseFloat(ticker.lastPrice);
  const pct24  = parseFloat(ticker.priceChangePercent);
  const vol24  = parseFloat(ticker.quoteVolume);

  if (!klines || klines.length < 4) return null;

  // 計算各時段漲跌
  const cur  = klines[klines.length - 1];
  const h1   = klines[klines.length - 2];
  const h4   = klines[klines.length - 5];

  const pct1h  = ((cur.close - h1.close) / h1.close) * 100;  // 近1小時漲幅
  const pct4h  = ((cur.close - h4.close) / h4.close) * 100;  // 近4小時漲幅

  // 量能加速偵測（近2根量 vs 前4根平均量）
  const recentVol = (klines[klines.length-1].volume + klines[klines.length-2].volume) / 2;
  const prevVol   = (klines[klines.length-3].volume + klines[klines.length-4].volume +
                     klines[klines.length-5].volume + klines[klines.length-6].volume) / 4;
  const volAccel  = prevVol > 0 ? recentVol / prevVol : 1;

  // 近4根 K 棒是否連漲
  const rising = klines.slice(-3).every((k, i, arr) => i === 0 || k.close > arr[i-1].close);

  // ── 早期做多判斷 ─────────────────────────────────────────────────────────────
  // 核心：1小時內剛開始動，24小時還沒大漲（代表起漲初期）
  const earlyLong =
    pct1h >= 1.5 && pct1h <= 8    // 1小時漲幅在合理範圍
    && pct4h >= 2 && pct4h <= 15  // 4小時有趨勢但未過熱
    && pct24 < 20                  // 24小時還沒漲太多（不是追高）
    && volAccel >= 1.5             // 量能加速
    && vol24 >= 5_000_000;         // 基本流動性

  // 突破型：本根 K 棒突破近8根最高點
  const recent8High = Math.max(...klines.slice(0,-1).map(k => k.high));
  const breakout    = cur.close > recent8High && volAccel >= 2.0;

  // ── 早期做空判斷 ─────────────────────────────────────────────────────────────
  // 急漲後開始衰竭
  const earlyShort =
    pct1h <= -1.5              // 最近1小時開始跌
    && pct4h >= 5              // 4小時前有漲
    && pct24 >= 10             // 24小時已漲不少
    && cur.high > h1.high      // 先衝高
    && cur.close < cur.open;   // 但收陰線（衝高回落）

  // ── 方向 ─────────────────────────────────────────────────────────────────────
  const isLong  = (earlyLong || breakout) && !earlyShort;
  const isShort = earlyShort;

  // ── 品質評級 ─────────────────────────────────────────────────────────────────
  let quality = "C", qualityNote = "";
  if (isLong) {
    if (breakout && volAccel >= 2.5) {
      quality = "A"; qualityNote = "🚀 突破 + 爆量";
    } else if (pct1h >= 2 && volAccel >= 2.0 && rising) {
      quality = "A"; qualityNote = "✅ 連漲 + 量增";
    } else if (pct1h >= 1.5 && volAccel >= 1.5) {
      quality = "B"; qualityNote = "👀 動能初現";
    } else {
      quality = "C"; qualityNote = "⚠️ 訊號偏弱";
    }
  } else if (isShort) {
    if (volAccel >= 2.0) {
      quality = "A"; qualityNote = "✅ 衝高回落放量";
    } else {
      quality = "B"; qualityNote = "👀 衰竭訊號";
    }
  }

  // ── ATR 代理 + TP/SL ─────────────────────────────────────────────────────────
  const range4h = Math.max(...klines.slice(-4).map(k=>k.high)) - Math.min(...klines.slice(-4).map(k=>k.low));
  const atr     = range4h > 0 ? range4h : price * 0.03;

  let sl, tp1, tp2;
  if (isLong) {
    sl  = Math.max(cur.low * 0.998, price - atr * 0.5);
    tp1 = price + atr * 1.0;
    tp2 = price + atr * 2.0;
  } else if (isShort) {
    sl  = Math.min(cur.high * 1.002, price + atr * 0.5);
    tp1 = price - atr * 1.0;
    tp2 = price - atr * 2.0;
  }

  const slPct  = sl  ? Math.abs(((sl  - price) / price) * 100) : 0;
  const tp1Pct = tp1 ? Math.abs(((tp1 - price) / price) * 100) : 0;
  const tp2Pct = tp2 ? Math.abs(((tp2 - price) / price) * 100) : 0;
  const rr1 = slPct > 0 ? (tp1Pct / slPct).toFixed(1) : "-";
  const rr2 = slPct > 0 ? (tp2Pct / slPct).toFixed(1) : "-";

  return {
    price, pct24, pct1h, pct4h, vol24, volAccel, rising, breakout,
    direction: isLong ? "LONG" : isShort ? "SHORT" : "NEUTRAL",
    quality, qualityNote,
    sl, tp1, tp2, slPct, tp1Pct, tp2Pct, rr1, rr2,
  };
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────
const fp = n => {
  const v = parseFloat(n);
  if (v >= 100)  return v.toFixed(2);
  if (v >= 1)    return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toFixed(6);
};
const pd = (a,b) => (((b-a)/a)*100).toFixed(2);

const DIR = {
  LONG:    { color:"#00e87a", bg:"rgba(0,232,122,0.07)",  border:"rgba(0,232,122,0.2)",  label:"▲ LONG"  },
  SHORT:   { color:"#ff3d6b", bg:"rgba(255,61,107,0.07)", border:"rgba(255,61,107,0.2)", label:"▼ SHORT" },
  NEUTRAL: { color:"#3a5a7a", bg:"transparent",           border:"transparent",          label:"─"       },
};
const QUALITY = {
  A:    { color:"#00e87a", bg:"rgba(0,232,122,0.15)",  label:"A" },
  B:    { color:"#ffd700", bg:"rgba(255,215,0,0.12)",  label:"B" },
  C:    { color:"#5a7a9a", bg:"rgba(90,122,154,0.08)", label:"C" },
};

// ─── DETAIL PANEL ─────────────────────────────────────────────────────────────
function DetailPanel({ coin, onClose }) {
  const [cap, setCap] = useState(1000);
  const [lev, setLev] = useState(3);
  if (!coin) return null;
  const a    = coin._a;
  const ds   = DIR[a.direction];
  const qs   = QUALITY[a.quality] || QUALITY.C;
  const base = coin.symbol.replace("USDT","");
  const hasTrade = a.direction !== "NEUTRAL";

  const levels = hasTrade ? [
    { label:"SL",   val:a.sl,    color:"#ff3d6b", pct:pd(a.price,a.sl)  },
    { label:"進場", val:a.price, color:"#ffffff",  pct:"0.00"            },
    { label:"TP1",  val:a.tp1,   color:"#ffd700",  pct:pd(a.price,a.tp1) },
    { label:"TP2",  val:a.tp2,   color:"#00e87a",  pct:pd(a.price,a.tp2) },
  ].sort((x,y) => y.val - x.val) : [];

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(2,5,10,0.9)", zIndex:100, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
      <div style={{ background:"#080d14", border:`1px solid ${ds.border}`, borderRadius:12, width:"100%", maxWidth:540, padding:24, maxHeight:"92vh", overflowY:"auto" }} onClick={e=>e.stopPropagation()}>
        <button onClick={onClose} style={{ position:"absolute", top:14, right:16, background:"none", border:"none", color:"#3a5a7a", fontSize:18, cursor:"pointer" }}>✕</button>

        {/* Header */}
        <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:16 }}>
          <div>
            <div style={{ fontSize:22, fontWeight:700, color:"#e0f0ff" }}>{base}<span style={{color:"#2a4a6a",fontSize:14}}>/USDT</span></div>
            <div style={{ fontSize:11, color:"#4a7a9a", marginTop:3 }}>
              1h <span style={{color:a.pct1h>=0?"#00cc66":"#ff4466",fontWeight:600}}>{a.pct1h>=0?"+":""}{a.pct1h?.toFixed(2)}%</span>
              &nbsp;·&nbsp; 4h <span style={{color:a.pct4h>=0?"#00cc66":"#ff4466"}}>{a.pct4h>=0?"+":""}{a.pct4h?.toFixed(2)}%</span>
              &nbsp;·&nbsp; 24h <span style={{color:"#5a8aaa"}}>{a.pct24>=0?"+":""}{a.pct24?.toFixed(2)}%</span>
            </div>
          </div>
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:6 }}>
            <div style={{ background:ds.bg, border:`1px solid ${ds.border}`, borderRadius:8, padding:"5px 14px", color:ds.color, fontSize:15, fontWeight:700 }}>{ds.label}</div>
            <div style={{ background:qs.bg, borderRadius:6, padding:"3px 10px", color:qs.color, fontSize:11 }}>{qs.label} &nbsp;{a.qualityNote}</div>
          </div>
        </div>

        {/* 動能指標 */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginBottom:16 }}>
          {[
            { label:"量能加速", val:`${a.volAccel?.toFixed(1)}x`, color: a.volAccel>=2?"#00e87a":a.volAccel>=1.5?"#ffd700":"#5a7a9a" },
            { label:"連漲型態", val: a.rising?"✅ 是":"─ 否",  color: a.rising?"#00e87a":"#5a7a9a" },
            { label:"突破進場", val: a.breakout?"✅ 突破":"─",  color: a.breakout?"#ffd700":"#5a7a9a" },
          ].map((b,i)=>(
            <div key={i} style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:"8px 10px" }}>
              <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:3 }}>{b.label}</div>
              <div style={{ fontSize:13, fontWeight:700, color:b.color }}>{b.val}</div>
            </div>
          ))}
        </div>

        {/* Levels */}
        {hasTrade && (
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:10, color:"#2a4a6a", letterSpacing:2, marginBottom:10, textTransform:"uppercase" }}>點位分析</div>
            {levels.map((lv,i)=>(
              <div key={i} style={{ display:"flex", alignItems:"center", gap:10, marginBottom:7 }}>
                <div style={{ width:40, fontSize:9, color:lv.color, textAlign:"right" }}>{lv.label}</div>
                <div style={{ flex:1, height:2, background:`${lv.color}${lv.label==="進場"?"ff":"40"}`, borderRadius:2 }} />
                <div style={{ fontSize:12, color:lv.color, fontWeight:lv.label==="進場"?"700":"400", minWidth:90, textAlign:"right" }}>${fp(lv.val)}</div>
                <div style={{ fontSize:10, color:lv.color, minWidth:56, textAlign:"right" }}>
                  {lv.label!=="進場"?`${parseFloat(lv.pct)>=0?"+":""}${lv.pct}%`:""}
                </div>
              </div>
            ))}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginTop:12 }}>
              {[
                { label:"風險 SL",  val:`${a.slPct?.toFixed(2)}%`, color:"#ff3d6b" },
                { label:"R:R TP1",  val:`1 : ${a.rr1}`,            color:"#ffd700" },
                { label:"R:R TP2",  val:`1 : ${a.rr2}`,            color:"#00e87a" },
              ].map((b,i)=>(
                <div key={i} style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:"10px 12px" }}>
                  <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:4 }}>{b.label}</div>
                  <div style={{ fontSize:14, fontWeight:700, color:b.color }}>{b.val}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 槓桿計算（內嵌）*/}
        {hasTrade && (
          <div style={{ background:"rgba(255,255,255,0.02)", border:"1px solid #0e1e2e", borderRadius:8, padding:14, marginBottom:14 }}>
            <div style={{ fontSize:10, color:"#3a5a7a", marginBottom:10 }}>槓桿計算機</div>
            <div style={{ display:"flex", gap:10, marginBottom:10 }}>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:4 }}>資金 USDT</div>
                <input type="number" value={cap} onChange={e=>setCap(+e.target.value)}
                  style={{ width:"100%", background:"rgba(255,255,255,0.04)", border:"1px solid #1e3a5f", color:"#ddeeff", padding:"6px 10px", borderRadius:6, fontFamily:"inherit", fontSize:13, outline:"none" }} />
              </div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:4 }}>槓桿 {lev}x</div>
                <input type="range" min={1} max={10} value={lev} onChange={e=>setLev(+e.target.value)}
                  style={{ width:"100%", marginTop:8, accentColor:ds.color }} />
              </div>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:6 }}>
              {[
                { label:"止損虧損",  val:`-$${(cap * (a.slPct/100) * lev).toFixed(2)}`,  color:"#ff3d6b" },
                { label:"TP1 獲利",  val:`+$${(cap * (a.tp1Pct/100) * lev).toFixed(2)}`, color:"#ffd700" },
                { label:"TP2 獲利",  val:`+$${(cap * (a.tp2Pct/100) * lev).toFixed(2)}`, color:"#00e87a" },
              ].map((b,i)=>(
                <div key={i} style={{ background:"rgba(255,255,255,0.02)", borderRadius:6, padding:"8px 10px" }}>
                  <div style={{ fontSize:9, color:"#3a5a7a", marginBottom:3 }}>{b.label}</div>
                  <div style={{ fontSize:13, fontWeight:700, color:b.color }}>{b.val}</div>
                </div>
              ))}
            </div>
            {lev >= 7 && <div style={{ marginTop:8, fontSize:10, color:"#ff6633" }}>⚠️ {lev}x 風險極高，建議 3–5x 以內</div>}
          </div>
        )}

        {/* Buttons */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
          <a href={`https://www.binance.com/zh-TC/futures/${base}USDT`} target="_blank" rel="noreferrer"
            style={{ padding:"10px", background:"rgba(240,185,11,0.12)", border:"1px solid rgba(240,185,11,0.3)", color:"#f0b90b", fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
            幣安合約 ↗
          </a>
          <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT.P`} target="_blank" rel="noreferrer"
            style={{ padding:"10px", background:"rgba(33,150,243,0.10)", border:"1px solid rgba(33,150,243,0.25)", color:"#64b5f6", fontFamily:"'JetBrains Mono',monospace", fontSize:11, borderRadius:8, textDecoration:"none", display:"flex", alignItems:"center", justifyContent:"center" }}>
            TV 合約圖 ↗
          </a>
        </div>
      </div>
    </div>
  );
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function SykesScanner() {
  const [coins, setCoins]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [scanning, setScanning]     = useState(false);
  const [progress, setProgress]     = useState(0);
  const [error, setError]           = useState(null);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [filter, setFilter]         = useState("A");
  const [search, setSearch]         = useState("");
  const [sortBy, setSortBy]         = useState("quality");
  const [selected, setSelected]     = useState(null);

  // 用 ref 追蹤掃描狀態，避免 stale closure 問題
  const scanningRef = useRef(false);
  const coinsRef    = useRef([]);

  const runScan = useCallback(async () => {
    if (scanningRef.current) return;
    scanningRef.current = true;
    setScanning(true);
    setProgress(0);

    try {
      const data = await fetchWithRetry("https://api.binance.com/api/v3/ticker/24hr");
      if (!data || !Array.isArray(data)) throw new Error("API error");

      const candidates = data
        .filter(t =>
          t.symbol.endsWith("USDT") &&
          !/UP|DOWN|BEAR|BULL/.test(t.symbol) &&
          parseFloat(t.quoteVolume) >= 5_000_000 &&
          Math.abs(parseFloat(t.priceChangePercent)) >= 1
        )
        .sort((a,b) => Math.abs(parseFloat(b.priceChangePercent)) - Math.abs(parseFloat(a.priceChangePercent)))
        .slice(0, 60);

      const results = [];
      const batchSize = 4;
      for (let i = 0; i < candidates.length; i += batchSize) {
        const batch = candidates.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          batch.map(async t => {
            try {
              const klines = await fetchKlines(t.symbol);
              const a = analyzeEarly(t, klines);
              if (!a || a.direction === "NEUTRAL") return null;
              return { ...t, _a: a };
            } catch { return null; }
          })
        );
        results.push(...batchResults.filter(Boolean));
        setProgress(Math.min(99, Math.round(((i + batchSize) / candidates.length) * 100)));
        if (results.length > 0) {
          coinsRef.current = [...results];
          setCoins([...results]);
        }
        await new Promise(r => setTimeout(r, 400));
      }

      coinsRef.current = results;
      setCoins(results);
      setLastUpdate(new Date());
      setError(null);
    } catch {
      if (coinsRef.current.length === 0) {
        setError("幣安 API 暫時無法連接，將自動重試");
      }
    } finally {
      setLoading(false);
      setProgress(100);
      setScanning(false);
      scanningRef.current = false;
    }
  }, []); // 空依賴，不會因狀態變化重新創建

  // 分頁在背景時暫停掃描
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") runScan();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [runScan]);

  // 啟動掃描 + 每 30 秒自動掃
  useEffect(() => {
    runScan(); // 立即執行第一次
    const iv = setInterval(() => {
      if (document.visibilityState === "visible") runScan();
    }, 30000);
    return () => clearInterval(iv);
  }, [runScan]);

  // 倒數計時（掃完後從 30 開始倒）
  const [countdown, setCountdown] = useState(30);
  useEffect(() => {
    if (lastUpdate) setCountdown(30);
  }, [lastUpdate]);
  useEffect(() => {
    const t = setInterval(() => setCountdown(c => c > 0 ? c - 1 : 0), 1000);
    return () => clearInterval(t);
  }, []);

  const qualityOrder = { A:0, B:1, C:2 };
  const filtered = coins
    .filter(c => {
      if (filter === "A")     return c._a.quality === "A";
      if (filter === "long")  return c._a.direction === "LONG";
      if (filter === "short") return c._a.direction === "SHORT";
      if (filter === "break") return c._a.breakout;
      return true;
    })
    .filter(c => !search || c.symbol.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => {
      if (sortBy === "quality") return (qualityOrder[a._a.quality]||2) - (qualityOrder[b._a.quality]||2);
      if (sortBy === "1h")      return b._a.pct1h - a._a.pct1h;
      if (sortBy === "accel")   return b._a.volAccel - a._a.volAccel;
      if (sortBy === "vol")     return b._a.vol24 - a._a.vol24;
      return 0;
    });

  const counts = {
    A:     coins.filter(c=>c._a.quality==="A").length,
    long:  coins.filter(c=>c._a.direction==="LONG").length,
    short: coins.filter(c=>c._a.direction==="SHORT").length,
    break: coins.filter(c=>c._a.breakout).length,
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
        .row:hover { background:rgba(20,45,80,0.5) !important; }
        .pill { padding:4px 12px; border-radius:20px; font-size:10px; font-weight:600; cursor:pointer; border:1px solid transparent; transition:all 0.15s; font-family:inherit; }
        .srt { background:none; border:none; color:#2a4a6a; font-family:inherit; font-size:9px; cursor:pointer; padding:2px 4px; letter-spacing:1px; text-transform:uppercase; }
        .srt:hover,.srt.on { color:#7eb8f7; }
        input[type=search] { background:rgba(255,255,255,0.03); border:1px solid #0e2030; color:#c8d8e8; padding:6px 12px; border-radius:6px; font-family:inherit; font-size:11px; outline:none; }
        .fut { background:rgba(240,185,11,0.1); border:1px solid rgba(240,185,11,0.25); color:#f0b90b; padding:3px 8px; border-radius:4px; font-size:9px; text-decoration:none; display:flex; align-items:center; font-family:inherit; }
        .tv  { background:rgba(33,150,243,0.08); border:1px solid rgba(33,150,243,0.2); color:#64b5f6; padding:3px 7px; border-radius:4px; font-size:9px; text-decoration:none; display:flex; align-items:center; font-family:inherit; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }
        @keyframes scan  { 0%{width:0%} 100%{width:100%} }
      `}</style>

      {selected && <DetailPanel coin={selected} onClose={()=>setSelected(null)} />}

      {/* Header */}
      <div style={{ background:"#020508", borderBottom:"1px solid #080f18", padding:"14px 20px", display:"flex", alignItems:"center", gap:14, flexWrap:"wrap" }}>
        <div>
          <div style={{ fontSize:9, color:"#1e3a5f", letterSpacing:4, textTransform:"uppercase" }}>Binance Futures · Early Momentum v5</div>
          <div style={{ fontSize:19, fontWeight:700, color:"#ddeeff" }}>起漲偵測掃描器</div>
          <div style={{ fontSize:9, color:"#2a4a6a", marginTop:2 }}>抓 1h 動能剛啟動的幣 — 不追高，找起漲</div>
        </div>
        <div style={{ flex:1 }} />
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          {scanning ? (
            <span style={{ color:"#ffd700", fontSize:10 }}>掃描中 {progress}%</span>
          ) : coins.length > 0 ? <>
            <span style={{ display:"inline-block", width:7, height:7, borderRadius:"50%", background:"#00cc66", animation:"blink 2s infinite" }} />
            <span style={{ color:"#2a5a7a", fontSize:10 }}>{lastUpdate?.toLocaleTimeString()} · {countdown}s</span>
          </> : null}
          <button onClick={runScan} disabled={scanning}
            style={{ background:"rgba(20,45,80,0.5)", border:"1px solid #0e2030", color: scanning?"#2a4a6a":"#5a8aaa", padding:"5px 14px", borderRadius:5, fontFamily:"inherit", fontSize:11, cursor: scanning?"not-allowed":"pointer" }}>
            {scanning ? "掃描中..." : "↻ 掃描"}
          </button>
        </div>
      </div>

      {/* Progress bar */}
      {scanning && (
        <div style={{ height:2, background:"#0a1520" }}>
          <div style={{ height:2, background:"#00e87a", width:`${progress}%`, transition:"width 0.3s" }} />
        </div>
      )}

      {/* Stat bar */}
      <div style={{ padding:"8px 20px", borderBottom:"1px solid #060b12", display:"flex", gap:16, alignItems:"center", flexWrap:"wrap" }}>
        <div style={{ fontSize:10, color:"#00e87a" }}>⭐ A級 <span style={{fontSize:14,fontWeight:700}}>{counts.A}</span></div>
        <div style={{ fontSize:10, color:"#00cc66" }}>▲ 做多 <span style={{fontSize:14,fontWeight:700}}>{counts.long}</span></div>
        <div style={{ fontSize:10, color:"#ff3d6b" }}>▼ 做空 <span style={{fontSize:14,fontWeight:700}}>{counts.short}</span></div>
        <div style={{ fontSize:10, color:"#ffd700" }}>🚀 突破 <span style={{fontSize:14,fontWeight:700}}>{counts.break}</span></div>
        <div style={{ flex:1 }} />
        <div style={{ fontSize:9, background:"rgba(0,232,122,0.06)", border:"1px solid rgba(0,232,122,0.15)", padding:"3px 10px", borderRadius:20, color:"#00aa55" }}>
          偵測 1h 動能剛啟動 · 非追高訊號
        </div>
      </div>

      {/* Filters */}
      <div style={{ padding:"10px 20px", borderBottom:"1px solid #060c14", display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
        {[
          { k:"A",     l:"⭐ A級優先", c:"#00e87a" },
          { k:"long",  l:"▲ 做多",    c:"#00cc66" },
          { k:"short", l:"▼ 做空",    c:"#ff3d6b" },
          { k:"break", l:"🚀 突破型",  c:"#ffd700" },
          { k:"all",   l:"全部",      c:"#4a6a8a" },
        ].map(f=>(
          <button key={f.k} className="pill" onClick={()=>setFilter(f.k)}
            style={{ color:f.c, background:filter===f.k?`${f.c}18`:"transparent", borderColor:filter===f.k?`${f.c}60`:"transparent" }}>
            {f.l}
          </button>
        ))}
        <div style={{ flex:1 }} />
        <input type="search" placeholder="搜尋..." value={search} onChange={e=>setSearch(e.target.value)} style={{width:120}} />
      </div>

      {error && <div style={{ margin:"12px 20px", padding:12, background:"rgba(255,60,60,0.07)", border:"1px solid rgba(255,60,60,0.15)", borderRadius:6, color:"#ff6060", fontSize:11 }}>⚠️ {error}</div>}

      {/* Loading state */}
      {loading && (
        <div style={{ textAlign:"center", color:"#2a5a7a", padding:60, fontSize:12 }}>
          正在抓取 1小時 K 線資料分析動能...<br/>
          <span style={{fontSize:10,color:"#1a3a5a"}}>首次載入需要約 30–60 秒</span>
        </div>
      )}

      {/* Table header */}
      {!loading && (
        <div style={{ padding:"7px 20px", display:"grid", gridTemplateColumns:"155px 65px 65px 50px 55px 90px 90px 85px 70px 100px", gap:6, fontSize:9, color:"#1e3a5f", letterSpacing:1.5, textTransform:"uppercase", borderBottom:"1px solid #06101a" }}>
          <span>幣種</span>
          <button className={`srt ${sortBy==="1h"?"on":""}`} onClick={()=>setSortBy("1h")}>1h ↕</button>
          <span>4h</span>
          <button className={`srt ${sortBy==="quality"?"on":""}`} onClick={()=>setSortBy("quality")}>品質 ↕</button>
          <span>方向</span>
          <span>止損 SL</span>
          <span>止盈 TP1</span>
          <span>止盈 TP2</span>
          <button className={`srt ${sortBy==="accel"?"on":""}`} onClick={()=>setSortBy("accel")}>量加速 ↕</button>
          <span>操作</span>
        </div>
      )}

      {/* Rows */}
      {filtered.map(c => {
        const a    = c._a;
        const ds   = DIR[a.direction];
        const qs   = QUALITY[a.quality] || QUALITY.C;
        const base = c.symbol.replace("USDT","");
        const hasTrade = a.direction !== "NEUTRAL";
        return (
          <div key={c.symbol} className="row" onClick={()=>setSelected(c)}
            style={{ padding:"9px 20px", display:"grid", gridTemplateColumns:"155px 65px 65px 50px 55px 90px 90px 85px 70px 100px", gap:6, alignItems:"center", borderBottom:"1px solid #050c14", background:ds.bg }}>

            <div style={{ display:"flex", alignItems:"center", gap:7 }}>
              <span style={{ width:6, height:6, borderRadius:"50%", background:ds.color, display:"inline-block" }} />
              <div>
                <div style={{ fontSize:12, fontWeight:700, color:"#ddeeff", display:"flex", alignItems:"center", gap:5 }}>
                  {base}
                  {a.breakout && <span style={{fontSize:8,background:"rgba(255,215,0,0.15)",color:"#ffd700",padding:"1px 4px",borderRadius:3}}>突破</span>}
                </div>
                <div style={{ fontSize:9, color:"#1e3a5f" }}>${fp(a.price)}</div>
              </div>
            </div>

            <div style={{ fontSize:12, fontWeight:600, color:a.pct1h>=0?"#00cc66":"#ff4466" }}>
              {a.pct1h>=0?"+":""}{a.pct1h?.toFixed(2)}%
            </div>

            <div style={{ fontSize:11, color:a.pct4h>=0?"#5aaa7a":"#aa5a7a" }}>
              {a.pct4h>=0?"+":""}{a.pct4h?.toFixed(2)}%
            </div>

            <div style={{ fontSize:11, fontWeight:700, color:qs.color, background:qs.bg, padding:"2px 6px", borderRadius:4, textAlign:"center" }}>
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

            <div style={{ fontSize:10, color: a.volAccel>=2?"#00e87a":a.volAccel>=1.5?"#ffd700":"#3a5a7a", fontWeight:600 }}>
              {a.volAccel?.toFixed(1)}x
            </div>

            <div style={{ display:"flex", gap:4 }} onClick={e=>e.stopPropagation()}>
              <a href={`https://www.binance.com/zh-TC/futures/${c.symbol}`} target="_blank" rel="noreferrer" className="fut">合約 ↗</a>
              <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT.P`} target="_blank" rel="noreferrer" className="tv">TV ↗</a>
            </div>
          </div>
        );
      })}

      {!loading && filtered.length === 0 && (
        <div style={{ textAlign:"center", color:"#1e3a5f", padding:40, fontSize:12 }}>
          {scanning ? "掃描中..." : "目前無起漲幣種，市場平靜"}
        </div>
      )}

      <div style={{ padding:"14px 20px", borderTop:"1px solid #060c14", color:"#1a3050", fontSize:9, display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
        <span>A級 = 1h剛啟動+量能加速 · 突破型 = 突破近8小時高點 · 每60秒更新</span>
        <span>⚠️ 合約交易風險極高，可能損失全部本金</span>
      </div>
    </div>
  );
}
