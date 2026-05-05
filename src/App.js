import { useState, useEffect, useCallback } from "react";

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchWithRetry(url, retries=3) {
  for (let i=0;i<retries;i++) {
    try {
      const res = await fetch(url,{headers:{"Accept":"application/json"}});
      if (res.status===429){await sleep(2000);continue;}
      if (!res.ok) return null;
      return await res.json();
    } catch { if(i<retries-1) await sleep(1000); }
  }
  return null;
}

function calcEMAArr(values, period) {
  const k=2/(period+1), out=new Array(values.length).fill(null);
  if(values.length<period) return out;
  let ema=values.slice(0,period).reduce((a,b)=>a+b,0)/period;
  out[period-1]=ema;
  for(let i=period;i<values.length;i++){ema=values[i]*k+ema*(1-k);out[i]=ema;}
  return out;
}

function calcRSI(closes, period=7) {
  if(closes.length<=period) return null;
  let gains=0,losses=0;
  for(let i=closes.length-period;i<closes.length;i++){
    const d=closes[i]-closes[i-1];
    if(d>0) gains+=d; else losses-=d;
  }
  const ag=gains/period,al=losses/period;
  return al===0?100:100-100/(1+ag/al);
}

function calcATR(klines,period=14){
  const s=klines.slice(-period);
  return s.map(k=>k.high-k.low).reduce((a,b)=>a+b,0)/s.length;
}

function analyzeSykes(klines) {
  if(!klines||klines.length<25) return null;
  const closes=klines.map(k=>k.close), highs=klines.map(k=>k.high),
        lows=klines.map(k=>k.low), volumes=klines.map(k=>k.volume), n=closes.length;
  const price=closes[n-1];
  const e5=calcEMAArr(closes,5), e10=calcEMAArr(closes,10), e20=calcEMAArr(closes,20);
  const ema5=e5[n-1],ema10=e10[n-1],ema20=e20[n-1];
  if(!ema5||!ema10||!ema20) return null;
  const emaBull=ema5>ema10&&ema10>ema20, emaBear=ema5<ema10&&ema10<ema20;
  const emaMixed=!emaBull&&!emaBear;
  const emaTrend=emaBull?"多頭▲":emaBear?"空頭▼":"整理─";
  const atr=calcATR(klines);
  const lb=Math.min(20,n-1);
  const rHigh=Math.max(...highs.slice(-lb-1,-1)), rLow=Math.min(...lows.slice(-lb-1,-1));
  const rRange=rHigh-rLow, pricePos=rRange>0?(price-rLow)/rRange:0.5;
  const mLen=Math.min(10,n-1), momentum=((price-closes[n-1-mLen])/closes[n-1-mLen])*100;
  const vLen=Math.min(20,n-1), avgVol=volumes.slice(-vLen-1,-1).reduce((a,b)=>a+b,0)/vLen;
  const volMult=avgVol>0?volumes[n-1]/avgVol:1;
  const rsi=calcRSI(closes,7);
  if(rsi===null) return null;
  const prevHigh=Math.max(...highs.slice(-21,-1)), longBreak=price>prevHigh;
  const cur=klines[n-1],prev=klines[n-2];
  const shortExhaust=cur.high>prev.high&&cur.close<cur.open;
  const longT1=momentum>=0.3&&momentum<5.0&&pricePos>=0.35&&pricePos<=0.80&&volMult>=1.5&&emaBull&&rsi<75;
  const longT2=longBreak&&volMult>=1.5&&emaBull&&rsi<80;
  const shortSigA=momentum>=3.0&&pricePos>=0.85&&rsi>=72&&(emaBear||emaMixed);
  const shortSigB=shortExhaust&&volMult>=2.0;
  const isShort=shortSigA||shortSigB, isLong=(longT1||longT2)&&!isShort;
  if(!isLong&&!isShort) return null;
  let quality="B";
  if(isLong&&((longT2&&volMult>=2.5)||(longT1&&volMult>=2.0&&emaBull))) quality="A";
  if(isShort&&shortExhaust&&volMult>=2.0) quality="A";
  const sl=isLong?price-atr*1.5:price+atr*1.5;
  const tp1=isLong?price+atr*2.0:price-atr*2.0;
  const tp2=isLong?price+atr*4.0:price-atr*4.0;
  const slPct=Math.abs((sl-price)/price*100), tp1Pct=Math.abs((tp1-price)/price*100), tp2Pct=Math.abs((tp2-price)/price*100);
  const rr1=slPct>0?(tp1Pct/slPct).toFixed(1):"-", rr2=slPct>0?(tp2Pct/slPct).toFixed(1):"-";
  return {direction:isLong?"LONG":"SHORT",quality,price,sl,tp1,tp2,slPct,tp1Pct,tp2Pct,rr1,rr2,momentum,volMult,rsi,atr,emaBull,emaBear,emaTrend,pricePos,longBreak,shortExhaust};
}

const fp=n=>{const v=parseFloat(n);if(v>=100)return v.toFixed(2);if(v>=1)return v.toFixed(4);if(v>=0.01)return v.toFixed(5);return v.toFixed(6);};
const fv=n=>n>=1e9?(n/1e9).toFixed(1)+"B":n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(1)+"K":n.toFixed(0);
const pd=(a,b)=>(((b-a)/a)*100).toFixed(2);

const DIR={
  LONG: {color:"#00e87a",bg:"rgba(0,232,122,0.07)",border:"rgba(0,232,122,0.2)",label:"▲ LONG"},
  SHORT:{color:"#ff3d6b",bg:"rgba(255,61,107,0.07)",border:"rgba(255,61,107,0.2)",label:"▼ SHORT"},
};
const QUALITY={
  A:{color:"#00e87a",bg:"rgba(0,232,122,0.15)",label:"A"},
  B:{color:"#ffd700",bg:"rgba(255,215,0,0.12)",label:"B"},
};

function DetailPanel({coin,onClose}){
  const [cap,setCap]=useState(1000), [lev,setLev]=useState(3);
  if(!coin) return null;
  const a=coin._a,ds=DIR[a.direction],qs=QUALITY[a.quality],base=coin.symbol.replace("USDT","");
  const levels=[
    {label:"SL",val:a.sl,color:"#ff3d6b",pct:pd(a.price,a.sl)},
    {label:"進場",val:a.price,color:"#ffffff",pct:"0.00"},
    {label:"TP1",val:a.tp1,color:"#ffd700",pct:pd(a.price,a.tp1)},
    {label:"TP2",val:a.tp2,color:"#00e87a",pct:pd(a.price,a.tp2)},
  ].sort((x,y)=>y.val-x.val);
  return (
    <div style={{position:"fixed",inset:0,background:"rgba(2,5,10,0.9)",zIndex:100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}} onClick={onClose}>
      <div style={{background:"#080d14",border:`1px solid ${ds.border}`,borderRadius:12,width:"100%",maxWidth:540,padding:24,maxHeight:"92vh",overflowY:"auto"}} onClick={e=>e.stopPropagation()}>
        <button onClick={onClose} style={{position:"absolute",top:14,right:16,background:"none",border:"none",color:"#3a5a7a",fontSize:18,cursor:"pointer"}}>✕</button>
        <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
          <div>
            <div style={{fontSize:22,fontWeight:700,color:"#e0f0ff"}}>{base}<span style={{color:"#2a4a6a",fontSize:14}}>/USDT</span></div>
            <div style={{fontSize:11,color:"#4a7a9a",marginTop:3}}>
              ${fp(a.price)} · 動能<span style={{color:a.momentum>=0?"#00cc66":"#ff4466"}}>{a.momentum>=0?"+":""}{a.momentum?.toFixed(2)}%</span>
              &nbsp;·&nbsp;EMA<span style={{color:a.emaBull?"#00e87a":a.emaBear?"#ff3d6b":"#ffd700"}}>{a.emaTrend}</span>
            </div>
          </div>
          <div style={{flex:1}}/>
          <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:6}}>
            <div style={{background:ds.bg,border:`1px solid ${ds.border}`,borderRadius:8,padding:"5px 14px",color:ds.color,fontSize:15,fontWeight:700}}>{ds.label}</div>
            <div style={{background:qs.bg,borderRadius:6,padding:"3px 10px",color:qs.color,fontSize:11}}>{qs.label}級 {a.longBreak?"🚀突破":""}{a.shortExhaust?"⚠️衝高回落":""}</div>
          </div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8,marginBottom:16}}>
          {[{label:"RSI",val:a.rsi?.toFixed(1),color:a.rsi>=72?"#ff4466":a.rsi<=30?"#00cc66":"#7eb8f7"},
            {label:"量能",val:`${a.volMult?.toFixed(1)}x`,color:a.volMult>=2?"#00e87a":a.volMult>=1.5?"#ffd700":"#5a7a9a"},
            {label:"位置",val:`${(a.pricePos*100).toFixed(0)}%`,color:a.pricePos>=0.85?"#ff6633":"#c8d8e8"},
            {label:"ATR",val:fp(a.atr),color:"#5a8aaa"}
          ].map((b,i)=>(
            <div key={i} style={{background:"rgba(255,255,255,0.02)",border:"1px solid #0e1e2e",borderRadius:8,padding:"8px 10px"}}>
              <div style={{fontSize:9,color:"#3a5a7a",marginBottom:3}}>{b.label}</div>
              <div style={{fontSize:13,fontWeight:700,color:b.color}}>{b.val}</div>
            </div>
          ))}
        </div>
        <div style={{marginBottom:16}}>
          {levels.map((lv,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:10,marginBottom:7}}>
              <div style={{width:40,fontSize:9,color:lv.color,textAlign:"right"}}>{lv.label}</div>
              <div style={{flex:1,height:2,background:`${lv.color}${lv.label==="進場"?"ff":"40"}`,borderRadius:2}}/>
              <div style={{fontSize:12,color:lv.color,fontWeight:lv.label==="進場"?"700":"400",minWidth:90,textAlign:"right"}}>${fp(lv.val)}</div>
              <div style={{fontSize:10,color:lv.color,minWidth:56,textAlign:"right"}}>{lv.label!=="進場"?`${parseFloat(lv.pct)>=0?"+":""}${lv.pct}%`:""}</div>
            </div>
          ))}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginTop:12}}>
            {[{label:"風險 SL",val:`${a.slPct?.toFixed(2)}%`,color:"#ff3d6b"},{label:"R:R TP1",val:`1:${a.rr1}`,color:"#ffd700"},{label:"R:R TP2",val:`1:${a.rr2}`,color:"#00e87a"}].map((b,i)=>(
              <div key={i} style={{background:"rgba(255,255,255,0.02)",border:"1px solid #0e1e2e",borderRadius:8,padding:"10px 12px"}}>
                <div style={{fontSize:9,color:"#3a5a7a",marginBottom:4}}>{b.label}</div>
                <div style={{fontSize:14,fontWeight:700,color:b.color}}>{b.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{background:"rgba(255,255,255,0.02)",border:"1px solid #0e1e2e",borderRadius:8,padding:14,marginBottom:14}}>
          <div style={{fontSize:10,color:"#3a5a7a",marginBottom:10}}>槓桿計算</div>
          <div style={{display:"flex",gap:10,marginBottom:10}}>
            <div style={{flex:1}}>
              <div style={{fontSize:9,color:"#3a5a7a",marginBottom:4}}>資金 USDT</div>
              <input type="number" value={cap} onChange={e=>setCap(+e.target.value)} style={{width:"100%",background:"rgba(255,255,255,0.04)",border:"1px solid #1e3a5f",color:"#ddeeff",padding:"6px 10px",borderRadius:6,fontFamily:"inherit",fontSize:13,outline:"none"}}/>
            </div>
            <div style={{flex:1}}>
              <div style={{fontSize:9,color:"#3a5a7a",marginBottom:4}}>槓桿 {lev}x</div>
              <input type="range" min={1} max={10} value={lev} onChange={e=>setLev(+e.target.value)} style={{width:"100%",marginTop:8,accentColor:ds.color}}/>
            </div>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6}}>
            {[{label:"止損虧損",val:`-$${(cap*(a.slPct/100)*lev).toFixed(2)}`,color:"#ff3d6b"},{label:"TP1獲利",val:`+$${(cap*(a.tp1Pct/100)*lev).toFixed(2)}`,color:"#ffd700"},{label:"TP2獲利",val:`+$${(cap*(a.tp2Pct/100)*lev).toFixed(2)}`,color:"#00e87a"}].map((b,i)=>(
              <div key={i} style={{background:"rgba(255,255,255,0.02)",borderRadius:6,padding:"8px 10px"}}>
                <div style={{fontSize:9,color:"#3a5a7a",marginBottom:3}}>{b.label}</div>
                <div style={{fontSize:13,fontWeight:700,color:b.color}}>{b.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
          <a href={`https://www.binance.com/zh-TC/futures/${base}USDT`} target="_blank" rel="noreferrer" style={{padding:"10px",background:"rgba(240,185,11,0.12)",border:"1px solid rgba(240,185,11,0.3)",color:"#f0b90b",fontFamily:"inherit",fontSize:11,borderRadius:8,textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center"}}>幣安合約 ↗</a>
          <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT`} target="_blank" rel="noreferrer" style={{padding:"10px",background:"rgba(33,150,243,0.10)",border:"1px solid rgba(33,150,243,0.25)",color:"#64b5f6",fontFamily:"inherit",fontSize:11,borderRadius:8,textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center"}}>TradingView ↗</a>
        </div>
      </div>
    </div>
  );
}

const INTERVALS=[{key:"1m",label:"1分"},{key:"5m",label:"5分"},{key:"15m",label:"15分"},{key:"1h",label:"1小時"},{key:"4h",label:"4小時"}];
const EXCLUDE=["BTCUSDT","ETHUSDT","USDCUSDT","BUSDUSDT","TUSDUSDT","FDUSDUSDT"];

export default function SykesScanner(){
  const [coins,setCoins]=useState([]), [loading,setLoading]=useState(true);
  const [scanning,setScanning]=useState(false), [progress,setProgress]=useState(0);
  const [error,setError]=useState(null), [lastUpdate,setLastUpdate]=useState(null);
  const [countdown,setCountdown]=useState(30), [tfKey,setTfKey]=useState("1m");
  const [filter,setFilter]=useState("all"), [search,setSearch]=useState("");
  const [sortBy,setSortBy]=useState("quality"), [selected,setSelected]=useState(null);

  const runScan=useCallback(async(tf)=>{
    if(scanning) return;
    setScanning(true);setProgress(0);setError(null);
    try{
      const tickers=await fetchWithRetry("https://api.binance.com/api/v3/ticker/24hr");
      if(!tickers||!Array.isArray(tickers)) throw new Error("幣安 API 暫時無法連接");
      const candidates=tickers
        .filter(t=>t.symbol.endsWith("USDT")&&!/UP|DOWN|BEAR|BULL/.test(t.symbol)&&!EXCLUDE.includes(t.symbol)&&parseFloat(t.quoteVolume)>=2_000_000)
        .sort((a,b)=>parseFloat(b.quoteVolume)-parseFloat(a.quoteVolume))
        .slice(0,120);
      const results=[];
      for(let i=0;i<candidates.length;i+=5){
        const batch=candidates.slice(i,i+5);
        const batchRes=await Promise.all(batch.map(async t=>{
          try{
            const raw=await fetchWithRetry(`https://api.binance.com/api/v3/klines?symbol=${t.symbol}&interval=${tf}&limit=30`);
            if(!raw||!Array.isArray(raw)||raw.length<25) return null;
            const klines=raw.map(k=>({open:parseFloat(k[1]),high:parseFloat(k[2]),low:parseFloat(k[3]),close:parseFloat(k[4]),volume:parseFloat(k[5])}));
            const sig=analyzeSykes(klines);
            if(!sig) return null;
            return {symbol:t.symbol,vol24:parseFloat(t.quoteVolume),_a:sig};
          }catch{return null;}
        }));
        results.push(...batchRes.filter(Boolean));
        setProgress(Math.round(((i+5)/candidates.length)*100));
        await sleep(80);
      }
      setCoins(results);setLastUpdate(new Date());setCountdown(30);
    }catch(e){setError(e.message);}
    finally{setLoading(false);setScanning(false);}
  },[scanning]);

  useEffect(()=>{
    runScan(tfKey);
    const iv=setInterval(()=>{if(document.visibilityState==="visible")runScan(tfKey);},30000);
    return()=>clearInterval(iv);
  },[tfKey]); // eslint-disable-line

  useEffect(()=>{
    if(!lastUpdate) return;
    const t=setInterval(()=>setCountdown(c=>c>0?c-1:0),1000);
    return()=>clearInterval(t);
  },[lastUpdate]);

  const qOrd={A:0,B:1};
  const filtered=coins
    .filter(c=>filter==="A"?c._a.quality==="A":filter==="long"?c._a.direction==="LONG":filter==="short"?c._a.direction==="SHORT":filter==="break"?c._a.longBreak:true)
    .filter(c=>!search||c.symbol.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b)=>sortBy==="quality"?(qOrd[a._a.quality]||1)-(qOrd[b._a.quality]||1):sortBy==="vol"?b.vol24-a.vol24:b._a.momentum-a._a.momentum);

  const cnt={A:coins.filter(c=>c._a.quality==="A").length,long:coins.filter(c=>c._a.direction==="LONG").length,short:coins.filter(c=>c._a.direction==="SHORT").length,brk:coins.filter(c=>c._a.longBreak).length};

  return(
    <div style={{background:"#04070d",minHeight:"100vh",width:"100%",fontFamily:"'JetBrains Mono','Courier New',monospace",color:"#c8d8e8"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&display=swap');
        *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
        html,body,#root{background:#04070d!important;min-height:100%;width:100%}
        body{overflow-x:hidden}
        ::-webkit-scrollbar{width:3px}::-webkit-scrollbar-track{background:#040710}::-webkit-scrollbar-thumb{background:#1a3050}
        .row{transition:background 0.12s;cursor:pointer}.row:hover{background:rgba(20,45,80,0.5)!important}
        .pill{padding:4px 12px;border-radius:20px;font-size:10px;font-weight:600;cursor:pointer;border:1px solid transparent;transition:all 0.15s;font-family:inherit}
        .srt{background:none;border:none;color:#2a4a6a;font-family:inherit;font-size:9px;cursor:pointer;padding:2px 4px;letter-spacing:1px;text-transform:uppercase}
        .srt:hover,.srt.on{color:#7eb8f7}
        input[type=search]{background:rgba(255,255,255,0.03);border:1px solid #0e2030;color:#c8d8e8;padding:6px 12px;border-radius:6px;font-family:inherit;font-size:11px;outline:none}
        .fut{background:rgba(240,185,11,0.1);border:1px solid rgba(240,185,11,0.25);color:#f0b90b;padding:3px 8px;border-radius:4px;font-size:9px;text-decoration:none;display:flex;align-items:center;font-family:inherit}
        .tv{background:rgba(33,150,243,0.08);border:1px solid rgba(33,150,243,0.2);color:#64b5f6;padding:3px 7px;border-radius:4px;font-size:9px;text-decoration:none;display:flex;align-items:center;font-family:inherit}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.3}}
      `}</style>

      {selected&&<DetailPanel coin={selected} onClose={()=>setSelected(null)}/>}

      <div style={{background:"#020508",borderBottom:"1px solid #080f18",padding:"14px 20px",display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:9,color:"#1e3a5f",letterSpacing:4,textTransform:"uppercase"}}>Binance · Sykes Signal Scanner v6</div>
          <div style={{fontSize:19,fontWeight:700,color:"#ddeeff"}}>賽克斯訊號掃描器</div>
          <div style={{fontSize:9,color:"#2a4a6a",marginTop:2}}>Pine Script 相同邏輯 · EMA5/10/20 + RSI7 + 量能倍數</div>
        </div>
        <div style={{flex:1}}/>
        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          {INTERVALS.map(iv=>(
            <button key={iv.key} onClick={()=>{setTfKey(iv.key);setCoins([]);}}
              style={{background:tfKey===iv.key?"rgba(126,184,247,0.15)":"transparent",border:`1px solid ${tfKey===iv.key?"#7eb8f7":"#1e3a5f"}`,color:tfKey===iv.key?"#7eb8f7":"#3a5a7a",padding:"4px 10px",borderRadius:4,fontFamily:"inherit",fontSize:10,cursor:"pointer"}}>
              {iv.label}
            </button>
          ))}
          {!loading&&lastUpdate&&<>
            <span style={{display:"inline-block",width:7,height:7,borderRadius:"50%",background:scanning?"#ffd700":"#00cc66",animation:"blink 2s infinite"}}/>
            <span style={{color:"#2a5a7a",fontSize:10}}>{lastUpdate.toLocaleTimeString()} · {countdown}s</span>
          </>}
          <button onClick={()=>runScan(tfKey)} disabled={scanning}
            style={{background:"rgba(20,45,80,0.5)",border:"1px solid #0e2030",color:scanning?"#2a4a6a":"#5a8aaa",padding:"5px 14px",borderRadius:5,fontFamily:"inherit",fontSize:11,cursor:scanning?"not-allowed":"pointer"}}>
            {scanning?`掃描中 ${progress}%`:"↻ 掃描"}
          </button>
        </div>
      </div>

      {scanning&&<div style={{height:2,background:"#0a1520"}}><div style={{height:2,background:"#00e87a",width:`${progress}%`,transition:"width 0.3s"}}/></div>}

      <div style={{padding:"8px 20px",borderBottom:"1px solid #060b12",display:"flex",gap:16,alignItems:"center",flexWrap:"wrap"}}>
        <div style={{fontSize:10,color:"#00e87a"}}>⭐ A級 <b style={{fontSize:14}}>{cnt.A}</b></div>
        <div style={{fontSize:10,color:"#00cc66"}}>▲ 做多 <b style={{fontSize:14}}>{cnt.long}</b></div>
        <div style={{fontSize:10,color:"#ff3d6b"}}>▼ 做空 <b style={{fontSize:14}}>{cnt.short}</b></div>
        <div style={{fontSize:10,color:"#ffd700"}}>🚀 突破 <b style={{fontSize:14}}>{cnt.brk}</b></div>
        <div style={{fontSize:10,color:"#1e3a5f"}}>共 {coins.length} 個</div>
      </div>

      <div style={{padding:"10px 20px",borderBottom:"1px solid #060c14",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        {[{k:"A",l:"⭐ A級",c:"#00e87a"},{k:"long",l:"▲ 做多",c:"#00cc66"},{k:"short",l:"▼ 做空",c:"#ff3d6b"},{k:"break",l:"🚀 突破",c:"#ffd700"},{k:"all",l:"全部",c:"#4a6a8a"}].map(f=>(
          <button key={f.k} className="pill" onClick={()=>setFilter(f.k)}
            style={{color:f.c,background:filter===f.k?`${f.c}18`:"transparent",borderColor:filter===f.k?`${f.c}60`:"transparent"}}>{f.l}</button>
        ))}
        <div style={{flex:1}}/>
        <input type="search" placeholder="搜尋..." value={search} onChange={e=>setSearch(e.target.value)} style={{width:120}}/>
      </div>

      {error&&<div style={{margin:"12px 20px",padding:12,background:"rgba(255,60,60,0.07)",border:"1px solid rgba(255,60,60,0.15)",borderRadius:6,color:"#ff6060",fontSize:11}}>⚠️ {error}</div>}
      {loading&&<div style={{textAlign:"center",color:"#2a5a7a",padding:60,fontSize:12}}>分析 K 線資料中...<br/><span style={{fontSize:10,color:"#1a3a5a"}}>約 30–60 秒</span></div>}

      {!loading&&<div style={{padding:"7px 20px",display:"grid",gridTemplateColumns:"155px 80px 50px 50px 95px 95px 90px 55px 55px 55px 95px",gap:6,fontSize:9,color:"#1e3a5f",letterSpacing:1.5,textTransform:"uppercase",borderBottom:"1px solid #06101a"}}>
        <span>幣種</span>
        <button className={`srt ${sortBy==="mom"?"on":""}`} onClick={()=>setSortBy("mom")}>動能 ↕</button>
        <button className={`srt ${sortBy==="quality"?"on":""}`} onClick={()=>setSortBy("quality")}>品質 ↕</button>
        <span>方向</span><span>止損 SL</span><span>止盈 TP1</span><span>止盈 TP2</span>
        <span>RSI</span><span>量能</span><span>EMA</span>
        <button className={`srt ${sortBy==="vol"?"on":""}`} onClick={()=>setSortBy("vol")}>操作 ↕</button>
      </div>}

      {filtered.map(c=>{
        const a=c._a,ds=DIR[a.direction],qs=QUALITY[a.quality],base=c.symbol.replace("USDT","");
        return(
          <div key={c.symbol} className="row" onClick={()=>setSelected(c)}
            style={{padding:"9px 20px",display:"grid",gridTemplateColumns:"155px 80px 50px 50px 95px 95px 90px 55px 55px 55px 95px",gap:6,alignItems:"center",borderBottom:"1px solid #050c14",background:ds.bg}}>
            <div style={{display:"flex",alignItems:"center",gap:7}}>
              <span style={{width:6,height:6,borderRadius:"50%",background:ds.color,display:"inline-block"}}/>
              <div>
                <div style={{fontSize:12,fontWeight:700,color:"#ddeeff",display:"flex",alignItems:"center",gap:4}}>
                  {base}
                  {a.longBreak&&<span style={{fontSize:8,background:"rgba(255,215,0,0.15)",color:"#ffd700",padding:"1px 4px",borderRadius:3}}>突破</span>}
                </div>
                <div style={{fontSize:9,color:"#1e3a5f"}}>${fp(a.price)} · {fv(c.vol24)}</div>
              </div>
            </div>
            <div style={{fontSize:11,fontWeight:600,color:a.momentum>=0?"#00cc66":"#ff4466"}}>{a.momentum>=0?"+":""}{a.momentum?.toFixed(2)}%</div>
            <div style={{fontSize:11,fontWeight:700,color:qs.color,background:qs.bg,padding:"2px 6px",borderRadius:4,textAlign:"center"}}>{a.quality}</div>
            <div style={{fontSize:10,fontWeight:700,color:ds.color}}>{a.direction==="LONG"?"▲":"▼"}</div>
            <div style={{fontSize:10,color:"#ff3d6b"}}>${fp(a.sl)}<br/><span style={{fontSize:8,color:"#5a2a3a"}}>{pd(a.price,a.sl)}%</span></div>
            <div style={{fontSize:10,color:"#ffd700"}}>${fp(a.tp1)}<br/><span style={{fontSize:8,color:"#5a4a1a"}}>{pd(a.price,a.tp1)}%</span></div>
            <div style={{fontSize:10,color:"#00e87a"}}>${fp(a.tp2)}<br/><span style={{fontSize:8,color:"#1a4a2a"}}>{pd(a.price,a.tp2)}%</span></div>
            <div style={{fontSize:10,color:a.rsi>=72?"#ff4466":a.rsi<=30?"#00cc66":"#7eb8f7"}}>{a.rsi?.toFixed(1)}</div>
            <div style={{fontSize:10,color:a.volMult>=2?"#00e87a":a.volMult>=1.5?"#ffd700":"#3a5a7a"}}>{a.volMult?.toFixed(1)}x</div>
            <div style={{fontSize:9,color:a.emaBull?"#00e87a":a.emaBear?"#ff3d6b":"#ffd700"}}>{a.emaTrend}</div>
            <div style={{display:"flex",gap:4}} onClick={e=>e.stopPropagation()}>
              <a href={`https://www.binance.com/zh-TC/futures/${c.symbol}`} target="_blank" rel="noreferrer" className="fut">合約 ↗</a>
              <a href={`https://www.tradingview.com/chart/?symbol=BINANCE:${base}USDT`} target="_blank" rel="noreferrer" className="tv">TV ↗</a>
            </div>
          </div>
        );
      })}

      {!loading&&filtered.length===0&&!scanning&&<div style={{textAlign:"center",color:"#1e3a5f",padding:40,fontSize:12}}>目前無賽克斯訊號</div>}

      <div style={{padding:"14px 20px",borderTop:"1px solid #060c14",color:"#1a3050",fontSize:9,display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
        <span>Pine Script 相同邏輯 · EMA5/10/20 + RSI7 · 每20秒自動更新</span>
        <span>⚠️ 合約交易風險極高，可能損失全部本金</span>
      </div>
    </div>
  );
}