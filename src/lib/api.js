// ─── API ENDPOINTS ────────────────────────────────────────────────────────────
// Direct browser calls — both domains support CORS, no proxy needed.
export const BAPI = path => `https://api.binance.com${path}`;
export const FAPI = path => `https://fapi.binance.com${path}`;
