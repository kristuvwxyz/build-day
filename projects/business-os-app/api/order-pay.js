// Order page payments for buyers (regalspritz.com): balance due, receipt upload, refund status.
// Who may see an order: the signed-in buyer (login token checked by the website backend, order must be in their own list),
// or whoever holds the private link from the balance email (k = signature of the order number). Never the order number alone.
// Returns no names, addresses, phones or emails. Receipts wait for staff in RS OS; nothing here marks an order paid.
const SITES = /^https:\/\/([a-z0-9-]+\.)*regalspritz\.com$/i;
const BACKEND = "https://script.google.com/macros/s/AKfycby15yiWGn93Y6R826l_gT1R0IW9VTrv3CblFl5Plc7OYvEiWC_OOfdRuybAWyfrS2C0Ww/exec";
export const cleanRef = v => { const m = /^#?\s*(?:RS)?-?(\d{4,7})$/i.exec(String(v || "").trim()); return m ? "RS" + m[1] : ""; };

export async function payKey(ref, secret) {
  const te = new TextEncoder(), k = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode("order-pay:" + ref)))].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

// What the buyer sees for one order: due | checking | refunding | refunded | null (nothing to show).
// Same rules as RS OS (webAsOrders): for website orders the website decides paid / cancelled. Whenever it isn't clear, show nothing.
const ARRIVED = ["arrived", "sorted", "arrived_hold"], paidish = p => p === "paid" || p === "partial";
export function stateOf(o, site) {
  if (!o) return null;
  if (o.payment === "refunded") return { state: "refunded" };
  if (o.payment === "to_refund") return { state: "refunding" };
  let pay = o.payment || "pending", ful = o.fulfillment || "";
  if (!o.own) {
    if (!site || typeof site.paid !== "boolean" || /cancel|ship|deliver|complete/i.test(site.status || "")) return null;
    const half = (site.items || []).some(i => /50%\s*down/i.test((i && (i.v || i.variant)) || ""));
    const sitePay = site.paid ? (half || (Number(site.due) > 0 && Number(site.due) < Number(site.total) - 1) ? "partial" : "paid") : "pending";
    pay = o.payment === "paid" ? "paid" : paidish(o.payment) === paidish(sitePay) && o.payment ? o.payment : sitePay;
  }
  const b = o.bill, amt = Number(b && b.amt) || 0, at = Number(b && b.at) || 0;
  if (o.forfeit || !(amt > 0) || !at || ["cancelled", "fulfilled", "delivered"].includes(ful) || (pay !== "pending" && pay !== "partial")) return null;
  // A bill sent before arrival was for the down payment: once that is paid, wait for the arrival bill.
  if (pay === "partial" && (!ARRIVED.includes(ful) || Number(o.paidLogAt) > at)) return null;
  const up = Number(o.receiptAt) || 0, no = Number(o.notReflectedAt) || 0, base = { amt, sf: Number(b.sf) || 0, due: Number(b.due) || 0 };
  if (up && up > no && up > at) return { state: "checking", at: up, ...base };
  return { state: "due", again: no > at, ...base };
}

export default async function handler(req, res) {
  const SB = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, KEY = process.env.RS_BACKEND_KEY, origin = req.headers.origin || "";
  if (SITES.test(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin"); res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "POST"); res.setHeader("Access-Control-Allow-Headers", "Content-Type"); return res.status(204).end(); }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  if (!SITES.test(origin)) return res.status(403).json({ ok: false, error: "Not allowed." });
  if (!SB || !ANON || !KEY) return res.status(503).json({ ok: false, error: "Not available right now." });
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b || "{}"); } catch (e) { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false, error: "Send JSON." });
  const rpc = async (fn, args) => { const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + ANON, "Content-Type": "application/json" }, body: JSON.stringify(args) }); if (!r.ok) throw new Error(fn + " " + r.status); return r.json(); };
  try {
    // Health check: runs the real lookup for a made-up order. Answers only working / not working, never any details.
    if (b.action === "ping") { const d = await rpc("order_pay_read", { p_key: KEY, p_refs: ["RS9900001"] }); return res.status(200).json({ ok: !!(d && d.orders && Array.isArray(d.methods) && d.methods.length) }); }
    const ref = cleanRef(b.ref), site = {}; let refs = [];
    const ask = body => fetch(BACKEND, { method: "POST", body: JSON.stringify(body) }).then(r => r.json()).catch(() => null);
    if (typeof b.k === "string" && b.k) {
      if (!ref || !same(b.k, await payKey(ref, KEY))) return res.status(403).json({ ok: false, error: "Please use the link in your email, or sign in." });
      refs = [ref];
    } else if (typeof b.token === "string" && b.token.length > 8 && b.token.length < 400) {
      const me = await ask({ action: "me", token: b.token });
      if (!me || !me.ok) return res.status(401).json({ ok: false, error: "Please sign in again." });
      for (const o of me.orders || []) { const r = cleanRef(o && o.ref); if (r) site[r] = o; }
      refs = [...new Set((me.orders || []).map(o => cleanRef(o && o.ref)).filter(Boolean))].slice(0, 60);
      if (ref) { if (!refs.includes(ref)) return res.status(403).json({ ok: false, error: "We couldn't find that order in your account." }); refs = [ref]; }
    } else return res.status(401).json({ ok: false, error: "Please sign in." });

    const read = async () => { const d = await rpc("order_pay_read", { p_key: KEY, p_refs: refs }); if (!d) throw new Error("no access"); const orders = {};
      // Private link: ask the website for this one order's paid / cancelled status, using the email address the bill was sent to.
      const x = (d.orders || {})[ref]; if (b.k && x && !x.own && x.bill && x.bill.to && !site[ref]) { const t = await ask({ action: "track", ref, contact: x.bill.to }); if (!t || !t.ok) throw new Error("no status"); site[ref] = t.order; }
      for (const r of refs) { const s = stateOf((d.orders || {})[r], site[r]); if (s) orders[r] = s; } return { orders, methods: Object.values(orders).some(s => s.state === "due") ? d.methods || [] : [] }; };
    if (b.action === "view") return res.status(200).json({ ok: true, ...(await read()) });
    if (b.action === "receipt") {
      if (!ref) return res.status(400).json({ ok: false, error: "Missing order number." });
      const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+=*)$/.exec(String(b.photo || ""));
      const magic = m && (m[1] === "image/jpeg" ? m[2].startsWith("/9j/") : m[2].startsWith("iVBORw0KGgo"));
      if (!m || !magic || m[2].length > 3000000) return res.status(400).json({ ok: false, error: "Please choose a photo or screenshot of your receipt." });
      const cur = (await read()).orders[ref];
      if (!cur || (cur.state !== "due" && cur.state !== "checking")) return res.status(409).json({ ok: false, error: "This order has no balance to pay." });
      const r = await rpc("order_pay_receipt", { p_key: KEY, p_ref: ref, p_mime: m[1], p_data: m[2] });
      if (r === "limit") return res.status(429).json({ ok: false, error: "We already have your receipts. Our team is checking them." });
      if (r !== "ok") return res.status(400).json({ ok: false, error: "That photo didn't work. Please try another one." });
      return res.status(200).json({ ok: true, ...(await read()) });
    }
    return res.status(400).json({ ok: false, error: "Unknown request." });
  } catch (e) { return res.status(502).json({ ok: false, error: "We couldn't load this right now. Please try again." }); }
}
