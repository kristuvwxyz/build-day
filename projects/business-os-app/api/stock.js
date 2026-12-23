// Live stock check for the website checkout: GET /api/stock?ids=id1,id2 (website product ids, up to 50).
// Answers { ok, items: { id: { ok, stock, soldOut } } }; ok false = can't be bought now (sold out or not listed).
// Public on purpose: only stock numbers, no keys, no customer data. Never cached.
import { liveStock, QTY_CAP } from "./_stock.js";
import { webProducts } from "./_webfeed.js";
// GET /api/stock?hk=1 → { ok, ids: [...] }: website ids of HK supplier pre-orders (Manual Processing + BDO only at checkout,
// K Dec 23, 2026; site-addons/hk-pay.html). Read straight from the listings so it never depends on the cached product list.
async function hkIds(res) {
  const SB = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, KEY = process.env.RS_BACKEND_KEY;
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=600");
  if (!SB || !ANON || !KEY) return res.status(503).json({ ok: false, error: "not set up" });
  const docs = await fetch(`${SB}/rest/v1/rpc/web_push_docs`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + ANON, "Content-Type": "application/json" }, body: JSON.stringify({ p_key: KEY }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  if (!Array.isArray(docs)) return res.status(502).json({ ok: false, error: "listings unavailable" });
  const ids = webProducts(docs.map(d => ({ ...(d.data || {}), id: d.id }))).filter(p => p.hk).map(p => p.id);
  return res.status(200).json({ ok: true, ids });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!req.query.hk) res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "GET"); return res.status(204).end(); }
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "GET only" });
  if (req.query.hk) return hkIds(res);
  const ids = String(req.query.ids || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 50);
  if (!ids.length) return res.status(400).json({ ok: false, error: "Add ?ids=" });
  const map = await liveStock(0);
  if (!map) return res.status(503).json({ ok: false, error: "Stock check unavailable" });
  const items = {};
  for (const id of ids) {
    const s = map.get(id);
    items[id] = s ? { ok: !s.soldOut, stock: s.kind === "preorder" ? null : s.stock, max: s.stock > 0 ? Math.min(QTY_CAP, Math.floor(s.stock)) : QTY_CAP, soldOut: s.soldOut, kind: s.kind } : { ok: false, stock: 0, soldOut: true, kind: null };
  }
  return res.status(200).json({ ok: true, items });
}
