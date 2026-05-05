// api/binance.js
// Vercel Serverless Function - 代理幣安 API 請求

export default async function handler(req, res) {
  // 允許跨域
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET");

  const { path, ...params } = req.query;
  if (!path) return res.status(400).json({ error: "missing path" });

  try {
    const query  = new URLSearchParams(params).toString();
    const url    = `https://api.binance.com${path}${query ? "?" + query : ""}`;
    const result = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: "Binance API error" });
    }

    const data = await result.json();
    // 快取 10 秒，減少打到幣安的頻率
    res.setHeader("Cache-Control", "s-maxage=10");
    return res.json(data);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
