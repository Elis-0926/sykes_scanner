import { useState, useEffect, useCallback, useRef } from "react";
import { BAPI, FAPI } from "./lib/api";
import { analyze } from "./lib/analyze";
import { fp, fv, pd, frColor, frLabel, DIR, QUALITY } from "./lib/format";
import RangeBar from "./components/RangeBar";
import SentimentBar from "./components/SentimentBar";
import DetailPanel from "./components/DetailPanel";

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
