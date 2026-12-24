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
export function analyze(t, frDecimal) {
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
