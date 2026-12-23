// Reads and updates regalspritz.com website orders for signed-in team members only.
// Also hands out RS order numbers from the one shared counter (website backend with the key, or signed-in staff).
// The website backend key (RS_BACKEND_KEY) stays here on the server, never in the browser.
// Customer details pass straight through: nothing is saved or logged here.
import { sendOrderMail } from "./_mail.js";
import { cleanRef, payKey } from "./order-pay.js";
const DEFAULT_URL = "https://script.google.com/macros/s/AKfycbz7R17lKloaq_VaFMK-nDge-9AUXNFmNgaH7WZr2gWJjxRLMn1hEa6HubmeaDbaPzdU4g/exec";
const STATUSES = new Set(["Placed", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled", "Refunded"]);

// Speed (K, Dec 23, 2026: dashboard slow for the team). In memory only, never stored anywhere else:
//  - signed-in team members are remembered for 60 s (saves two database calls on every request),
//  - the website order list is shared for 10 s between devices (every device asked Apps Script separately, which is slow),
//    and dropped the moment anyone changes something through this route.
const AUTH_OK = new Map(), LIST_MEMO = { key: "", at: 0, json: null, flight: null }, AUTH_MS = 60e3, LIST_MS = 10e3, STALE_MS = 120e3;
let floorSent = 0;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  const SB = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, KEY = process.env.RS_BACKEND_KEY;
  if (!SB || !ANON) return res.status(503).json({ ok: false, error: "Supabase isn't set up in Vercel yet." });
  if (!KEY) return res.status(503).json({ ok: false, error: "Website orders aren't connected yet. Add RS_BACKEND_KEY in Vercel." });

  let body; try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}); } catch (e) { return res.status(400).json({ ok: false, error: "Send JSON." }); }
  const rpc = (fn, args) => fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + ANON, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const nextNumber = async () => {
    // The website passes the last number it used (min). If it ever numbered an order itself (RS OS didn't answer in time),
    // the counter jumps past it first, so the next order can't get the same number (K, Dec 17, 2026: two RS10410s, two RS10244s).
    const min = Math.floor(Number(body.min) || 0);
    if (min > 0 && min < 10000000) await rpc("rs_counter_floor", { p_key: KEY, p_min: min }).catch(() => {});
    const r = await rpc("next_rs_number", { p_key: KEY });
    const j = await r.json().catch(() => null);
    if (!r.ok || typeof j !== "string" || !/^RS\d+$/.test(j)) return res.status(502).json({ ok: false, error: "Couldn't get the next RS number." });
    return res.status(200).json({ ok: true, ref: j });
  };
  // The website backend (no staff session) asks for a number with the shared key.
  if (body.action === "nextOrderNumber" && body.key !== undefined) {
    if (typeof body.key !== "string" || body.key !== KEY) return res.status(403).json({ ok: false, error: "Not allowed." });
    return nextNumber();
  }

  // 1. Who is asking? Must be signed in and in the team directory.
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return res.status(401).json({ ok: false, error: "Sign in again." });
  const head = { Authorization: auth, apikey: ANON, "Content-Type": "application/json" };
  // Both checks run at the same time (saves a round trip on every load).
  const tokKey = auth.slice(7, 60) + auth.slice(-40);
  if (!(AUTH_OK.get(tokKey) > Date.now())) {
    const [who, mem] = await Promise.all([fetch(`${SB}/auth/v1/user`, { headers: head }), fetch(`${SB}/rest/v1/rpc/is_member`, { method: "POST", headers: head, body: "{}" })]);
    if (!who.ok) return res.status(401).json({ ok: false, error: "Sign in again." });
    if (!mem.ok || (await mem.json()) !== true) return res.status(403).json({ ok: false, error: "Only team members can see website orders." });
    if (AUTH_OK.size > 200) AUTH_OK.clear();
    AUTH_OK.set(tokKey, Date.now() + AUTH_MS);
  }

  // Staff creating an order in RS OS take the next number from the same counter.
  if (body.action === "nextOrderNumber") return nextNumber();

  // 2. Build the backend request. Only these actions and these fields are allowed.
  let call;
  if (body.action === "list") {
    call = { action: "opsOrders", key: KEY, limit: Math.min(2000, Math.max(1, Number(body.limit) || 200)) };
    if (/^\d{4}-\d{2}-\d{2}$/.test(body.since || "")) call.since = body.since;
  } else if (body.action === "update") {
    const ref = String(body.ref || "").trim();
    if (!/^[A-Za-z0-9#_-]{1,40}$/.test(ref)) return res.status(400).json({ ok: false, error: "Missing order number." });
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    // Looked up here, not reused from the sign-in check above: that check is skipped while the sign-in is remembered.
    const user = me ? {} : await fetch(`${SB}/auth/v1/user`, { headers: head }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    call = { action: "opsUpdate", key: KEY, ref };
    // "by" makes the backend add " | Updated in RS OS by <name>" to the order note each time (a huge note, K Dec 23, 2026), so it is only sent for a cancellation decision, which records who decided.
    if (body.cancel === "Approved" || body.cancel === "Declined") call.by = String((me && (me.nickname || me.name)) || user.email || "RS OS").slice(0, 60);
    if (typeof body.paid === "boolean") call.paid = body.paid;
    if (STATUSES.has(body.status)) call.status = body.status;
    if (typeof body.tracking === "string") call.tracking = body.tracking.trim().slice(0, 80);
    if (body.cancel === "Approved" || body.cancel === "Declined") call.cancel = body.cancel;
    // BDO Checkout link pasted by staff (empty clears it). The website backend checks it again.
    if (typeof body.bdoLink === "string") { const l = body.bdoLink.trim(); if (l && !/^https:\/\/([a-z0-9-]+\.)*bdo\.com\.ph\/\S*$/i.test(l)) return res.status(400).json({ ok: false, error: "That doesn’t look like a BDO Checkout link." }); call.bdoLink = l.slice(0, 1000); }
    if (!("paid" in call) && !("status" in call) && !("tracking" in call) && !("cancel" in call) && !("bdoLink" in call)) return res.status(400).json({ ok: false, error: "Nothing to change." });
  } else if (body.action === "pushProducts") {
    // The full product catalog from RS OS Listings (same list the old WebCake code had). The website replaces its list.
    if (!Array.isArray(body.products) || body.products.length > 3000) return res.status(400).json({ ok: false, error: "Send the product list." });
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    call = { action: "opsSetProducts", key: KEY, products: body.products, by: String((me && (me.nickname || me.name)) || "RS OS").slice(0, 60) };
  } else if (body.action === "statuses") {
    // Many order statuses at once (RS OS / old-shop orders shown in customers' accounts). Website backend v22+ (opsStatuses).
    if (!Array.isArray(body.orders) || !body.orders.length || body.orders.length > 5000) return res.status(400).json({ ok: false, error: "Send 1 to 5000 orders." });
    const orders = body.orders.map(o => ({ ref: String((o && o.ref) || "").trim().replace(/^#/, ""), status: o && o.status })).filter(o => /^[A-Za-z0-9_-]{1,40}$/.test(o.ref) && STATUSES.has(o.status));
    if (!orders.length) return res.status(400).json({ ok: false, error: "Nothing to change." });
    call = { action: "opsStatuses", key: KEY, orders };
  } else if (body.action === "email") {
    // Royal Receipt / update email to one buyer: Brevo first, else the store Gmail via the website backend (opsEmail). Team members only (checked above).
    const to = String(body.to || "").trim().toLowerCase();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(to) || to.length > 120) return res.status(400).json({ ok: false, error: "That email address doesn't look right." });
    const subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200); let html = String(body.html || ""), text = String(body.text || "").slice(0, 20000);
    // Balance bills carry the buyer's private order page link (signed here, so the key never reaches the browser).
    const payRef = cleanRef(body.payRef), payUrl = payRef ? `https://www.regalspritz.com/#/account?pay=${payRef}&k=${await payKey(payRef, KEY)}` : "https://www.regalspritz.com/#/account";
    html = html.split("__ORDER_PAY_LINK__").join(payUrl.replace(/&/g, "&amp;")); text = text.split("__ORDER_PAY_LINK__").join(payUrl);
    if (!subject || !html || html.length > 150000) return res.status(400).json({ ok: false, error: "The receipt is empty or too big." });
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    // kind: receipt | update | review | announce | test (announce = marketing: the backend skips buyers marked "No Emails").
    const kind = ["receipt", "update", "review", "announce", "test"].includes(body.kind) ? body.kind : "update";
    call = { action: "opsEmail", key: KEY, to, subject, html, text, kind, by: String((me && (me.nickname || me.name)) || "RS OS").slice(0, 60) };
  } else if (body.action === "returnSet") {
    // Return / refund request decision (website backend v31 opsReturnSet). The refund itself is done by the team.
    const ref = String(body.ref || "").trim().replace(/^#/, "");
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(ref)) return res.status(400).json({ ok: false, error: "Missing order number." });
    if (!["Approved", "Declined", "Pending"].includes(body.status)) return res.status(400).json({ ok: false, error: "Pick Approve or Decline." });
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    call = { action: "opsReturnSet", key: KEY, ref, status: body.status, note: String(body.note || "").trim().slice(0, 500), by: String((me && (me.nickname || me.name)) || "RS OS").slice(0, 60) };
  } else if (body.action === "voucherList" || body.action === "voucherAdd" || body.action === "voucherSet") {
    // Voucher generator (RS OS Marketing > Vouchers). Vouchers live in the website backend's Vouchers sheet (website backend v40).
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    const by = String((me && (me.nickname || me.name)) || "RS OS").slice(0, 60), s = v => String(v || "").replace(/[\r\n<>]+/g, " ").trim();
    if (body.action === "voucherList") call = { action: "opsVouchers", key: KEY };
    else if (body.action === "voucherAdd") {
      const email = s(body.email).toLowerCase(), amount = Math.round(Number(body.amount)), min = Math.max(0, Math.round(Number(body.min) || 0));
      if (!/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(email) || email.length > 120) return res.status(400).json({ ok: false, error: "Enter the customer's email (the one on their website account)." });
      if (!(amount >= 1 && amount <= 50000)) return res.status(400).json({ ok: false, error: "The amount must be ₱1 to ₱50,000." });
      const d = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
      call = { action: "opsVoucherAdd", key: KEY, email, amount, min, from: d(body.from), until: d(body.until), code: s(body.code).toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24), type: s(body.type).slice(0, 30) || "Voucher", note: s(body.note).slice(0, 200), by };
    } else {
      const row = Math.floor(Number(body.row)), code = s(body.code).toUpperCase().slice(0, 30);
      if (!(row >= 2) || !code || !["Cancelled", "Active"].includes(body.status)) return res.status(400).json({ ok: false, error: "Nothing to change." });
      call = { action: "opsVoucherSet", key: KEY, row, code, status: body.status, by };
    }
  } else if (body.action === "promoList" || body.action === "promoAdd" || body.action === "promoSet") {
    // Shared promo codes (RS OS Marketing > Vouchers > Shared codes). Website backend v41.
    const me = await fetch(`${SB}/rest/v1/rpc/my_member`, { method: "POST", headers: head, body: "{}" }).then(r => r.ok ? r.json() : null).catch(() => null);
    const by = String((me && (me.nickname || me.name)) || "RS OS").slice(0, 60), s = v => String(v || "").replace(/[\r\n<>]+/g, " ").trim(), d = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
    if (body.action === "promoList") call = { action: "opsPromos", key: KEY };
    else if (body.action === "promoAdd") {
      const code = s(body.code).toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24), pct = body.type === "Percent", value = Math.round(Number(body.value));
      if (code.length < 3) return res.status(400).json({ ok: false, error: "The code needs at least 3 letters or numbers." });
      if (!(value >= 1 && value <= (pct ? 90 : 50000))) return res.status(400).json({ ok: false, error: pct ? "Percent must be 1 to 90." : "The amount must be ₱1 to ₱50,000." });
      if (!d(body.until)) return res.status(400).json({ ok: false, error: "Every code needs an end date." });
      call = { action: "opsPromoAdd", key: KEY, code, type: pct ? "Percent" : "Peso", value, min: Math.max(0, Math.round(Number(body.min) || 0)), max: Math.max(0, Math.round(Number(body.max) || 0)), from: d(body.from), until: d(body.until), limit: Math.max(0, Math.round(Number(body.limit) || 0)), once: body.once !== false, note: s(body.note).slice(0, 200), by };
    } else {
      const row = Math.floor(Number(body.row)), code = s(body.code).toUpperCase().slice(0, 30);
      if (!(row >= 2) || !code || !["Active", "Paused", "Cancelled"].includes(body.status)) return res.status(400).json({ ok: false, error: "Nothing to change." });
      call = { action: "opsPromoSet", key: KEY, row, code, status: body.status };
    }
  } else if (body.action === "requests") {
    // "Request a Perfume" form entries from regalspritz.com (website backend v42, opsRequests). Read-only, passed straight through.
    call = { action: "opsRequests", key: KEY, limit: Math.min(1000, Math.max(1, Number(body.limit) || 300)) };
  } else if (body.action === "maya") {
    // Maya Checkout (cards / Maya wallet) link for an RS OS order. With MAYA_PUBLIC_KEY in Vercel the link is made here;
    // otherwise the website backend makes it with its own Maya key (opsMayaCheckout, see docs/handoffs/rs-os-maya-link.md).
    const ref = String(body.ref || "").trim().replace(/^#/, ""), amount = Math.round(Number(body.amount) * 100) / 100;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(ref)) return res.status(400).json({ ok: false, error: "Missing order number." });
    if (!(amount >= 1 && amount <= 500000)) return res.status(400).json({ ok: false, error: "The amount must be ₱1 to ₱500,000." });
    const s = v => String(v || "").replace(/[\r\n<>]+/g, " ").trim();
    const name = s(body.name).slice(0, 80), email = s(body.email).slice(0, 120), phone = s(body.phone).slice(0, 20);
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map(i => ({ name: s(i && i.name).slice(0, 120) || "Item", quantity: Math.max(1, Math.round(Number(i && i.qty) || 1)), totalAmount: { value: Math.round((Number(i && i.qty) || 1) * (Number(i && i.price) || 0) * 100) / 100 } }));
    const back = "https://www.regalspritz.com/account";
    // Maya public key: Vercel MAYA_PUBLIC_KEY, else the one saved in Supabase (supabase/maya-key.sql).
    let MAYA = process.env.MAYA_PUBLIC_KEY || "";
    if (!MAYA) { const mk = await rpc("maya_key", { p_key: KEY }).then(r => r.ok ? r.json() : null).catch(() => null); if (typeof mk === "string" && /^pk-/.test(mk)) MAYA = mk; }
    if (MAYA) {
      const [first, ...rest] = name.split(" ");
      const mb = { totalAmount: { value: amount, currency: "PHP" }, requestReferenceNumber: ref,
        buyer: { firstName: first || "Customer", lastName: rest.join(" ") || "-", contact: { ...(email ? { email } : {}), ...(phone ? { phone } : {}) } },
        items: items.length ? items : [{ name: "Order " + ref, quantity: 1, totalAmount: { value: amount } }],
        redirectUrl: { success: back + "?paid=" + ref, failure: back, cancel: back } };
      try {
        const r = await fetch((process.env.MAYA_BASE_URL || "https://pg.maya.ph") + "/checkout/v1/checkouts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Basic " + Buffer.from(MAYA + ":").toString("base64") }, body: JSON.stringify(mb) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.redirectUrl) return res.status(502).json({ ok: false, error: "Maya didn't make the link: " + String(j.message || j.error || r.status).slice(0, 160) });
        return res.status(200).json({ ok: true, url: j.redirectUrl, id: j.checkoutId || "" });
      } catch (e) { return res.status(502).json({ ok: false, error: "Couldn't reach Maya." }); }
    }
    call = { action: "opsMayaCheckout", key: KEY, ref, amount, name, email, phone, items: items.map(i => ({ name: i.name, qty: i.quantity, total: i.totalAmount.value })) };
  } else return res.status(400).json({ ok: false, error: "That request isn't allowed." });

  // Order emails go through Brevo first (api/_mail.js), the store Gmail only as the fallback.
  if (call.action === "opsEmail") {
    const askGmail = () => fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(call), redirect: "follow" })
      .then(r => r.json()).then(j => j || { ok: false, error: "The website backend didn't answer." })
      .then(j => !j.ok && /unknown|action/i.test(j.error || "") ? { ok: false, error: "the website backend can't send emails yet (needs the opsEmail update). Backend said: " + String(j.error || "").slice(0, 120) } : j)
      .catch(() => ({ ok: false, error: "Couldn't reach the website backend." }));
    const j = await sendOrderMail(call, askGmail);
    return res.status(j.ok ? 200 : 502).json(j);
  }

  // 3. Ask the website backend (Apps Script answers with a redirect, which fetch follows).
  const isList = call.action === "opsOrders", memoKey = isList ? JSON.stringify(call) : "";
  if (!isList) { LIST_MEMO.at = 0; LIST_MEMO.json = null; }   // anything else may change an order: next list is fresh
  if (isList && LIST_MEMO.json && LIST_MEMO.key === memoKey && Date.now() - LIST_MEMO.at < LIST_MS) {
    res.setHeader("Server-Timing", "memo;dur=0"); return res.status(200).json(LIST_MEMO.json);
  }
  // Older than 10 s but under 2 min: send the last list at once and refresh it in the background (no waiting for Apps Script).
  const ctx = globalThis.__rsCtx;
  if (isList && ctx && ctx.waitUntil && LIST_MEMO.json && LIST_MEMO.key === memoKey && Date.now() - LIST_MEMO.at < STALE_MS) {
    if (!LIST_MEMO.flight) {
      let done; LIST_MEMO.flight = new Promise(r => { done = r; });
      ctx.waitUntil(fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(call), redirect: "follow" })
        .then(r => r.json()).then(j => { if (j && j.ok) { LIST_MEMO.json = j; LIST_MEMO.at = Date.now(); done(j); } else done(null); }).catch(() => done(null)).finally(() => { LIST_MEMO.flight = null; }));
    }
    res.setHeader("Server-Timing", "stale;dur=0"); return res.status(200).json(LIST_MEMO.json);
  }
  if (isList && LIST_MEMO.flight && LIST_MEMO.key === memoKey) {   // another device is already asking: share its answer
    const j = await LIST_MEMO.flight.catch(() => null); if (j) return res.status(200).json(j);
  }
  try {
    const t0 = Date.now();
    let done; if (isList) { LIST_MEMO.key = memoKey; LIST_MEMO.flight = new Promise(r => { done = r; }); }
    const r = await fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(call), redirect: "follow" }).catch(e => { if (done) { LIST_MEMO.flight = null; done(null); } throw e; });
    const j = await r.json().catch(() => null);
    if (isList) { LIST_MEMO.flight = null; if (j && j.ok) { LIST_MEMO.json = j; LIST_MEMO.at = Date.now(); } done(j && j.ok ? j : null); }
    res.setHeader("Server-Timing", `backend;dur=${Date.now() - t0}`);
    if (j && call.action === "opsOrders") j.backendMs = Date.now() - t0;
    if (!j) return res.status(502).json({ ok: false, error: "The website backend didn't answer (" + r.status + ")." });
    if (!j.ok && call.action === "opsSetProducts" && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "The website can't receive listings yet. Update the website backend to v15 (see the setup guide)." });
    if (!j.ok && call.action === "opsMayaCheckout" && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "Maya links aren't set up yet (add MAYA_PUBLIC_KEY in Vercel)." });
    if (!j.ok && call.action === "opsEmail" && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "the website backend can't send emails yet (needs the opsEmail update). Backend said: " + String(j.error || "").slice(0, 120) });
    if (!j.ok && /^opsPromo/.test(call.action) && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "The website backend can't make shared codes yet (needs v41, see docs/handoffs/promo-codes-backend.gs)." });
    if (!j.ok && /^opsVoucher/.test(call.action) && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "The website backend can't make vouchers yet (needs v40, see docs/handoffs/voucher-backend.md)." });
    if (!j.ok && call.action === "opsReturnSet" && /unknown|action/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "The website backend can't take return decisions yet (needs v31)." });
    if (!j.ok && /not allowed/i.test(j.error || "")) return res.status(502).json({ ok: false, error: "The website key in Vercel is wrong. Make a new one with newOpsKey and update RS_BACKEND_KEY." });
    // Keep the shared counter above every website order number seen (covers numbers the website made on its own).
    if (call.action === "opsOrders" && j.ok && Array.isArray(j.orders)) {
      const max = j.orders.reduce((m, o) => { const x = /^RS(\d+)$/i.exec(String(o.ref || "")); return x ? Math.max(m, Number(x[1])) : m; }, 0);
      if (max > floorSent) { floorSent = max; await rpc("rs_counter_floor", { p_key: KEY, p_min: max }).catch(() => { floorSent = 0; }); }
    }
    return res.status(200).json(j);
  } catch (e) {
    return res.status(502).json({ ok: false, error: "Couldn't reach the website backend." });
  }
}
