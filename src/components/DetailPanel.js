import { useState, useEffect } from "react";
import { FAPI } from "../lib/api";
import { fp, frColor, frLabel, pd, DIR, QUALITY } from "../lib/format";
import LeverageCalc from "./LeverageCalc";
import MiniChart from "./MiniChart";
// ─── DETAIL PANEL ──────────────────────────────────────────────────────────────
export default function DetailPanel({ coin, onClose }) {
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
