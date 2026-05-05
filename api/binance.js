// api/binance.js
// Vercel Serverless Function - 代理幣安 API 請求

export default async function handler(req, res) {
  // CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  // Handle preflight
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const { path, ...params } = req.query;
  if (!path) return res.status(400).json({ error: "missing path" });

  // 根據路徑選擇正確的幣安 API
  const baseUrl = path.startsWith("/fapi") ? "https://fapi.binance.com" : "https://api.binance.com";

  try {
    const query  = new URLSearchParams(params).toString();
    const url    = `${baseUrl}${path}${query ? "?" + query : ""}`;

    const result = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Accept"    : "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });

    const text = await result.text();
    if (!result.ok) {
      return res.status(result.status).json({ error: `Binance ${result.status}`, raw: text });
    }

    const data = JSON.parse(text);
    res.setHeader("Cache-Control", "s-maxage=5");
    return res.status(200).json(data);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
