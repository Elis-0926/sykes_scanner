import { useState } from "react";
import { fv, DIR } from "../lib/format";
// ─── LEVERAGE CALC ─────────────────────────────────────────────────────────────
export default function LeverageCalc({ a, onClose }) {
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
