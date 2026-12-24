import { frColor } from "../lib/format";
// ─── MARKET SENTIMENT BAR ─────────────────────────────────────────────────────
export default function SentimentBar({ coins }) {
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
