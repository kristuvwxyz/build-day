// Review invitation emails from the server (K, Dec 3, 2026: "make it automatic").
// Before, only an open RS OS device sent them (reviewInvites() in index.html), so emails waited when nobody had RS OS open.
// Now the database calls this every hour from 9 AM to 8 PM Manila time (supabase/review-mail.sql, pg_cron).
// Same rules and the same email as RS OS:
//   - orders shipped from Oct 8, 2026, never cancelled / refunded, with an email, not emailed before (mailed.review);
//   - send after 3 days (NCR / Luzon), 5 (Visayas), 7 (Mindanao / no province), or right away if the buyer tapped "Order received";
//   - one email per order, max 15 per run, through Brevo (api/_mail.js), else the store Gmail (website backend opsEmail, kind "review");
//   - stops when Gmail has 16 or fewer emails left today (kept for order emails).
// Shares RS OS's 2-minute lock (webmeta/_reviewmail) so an open RS OS and the server never send the same email.
// Body { dry: true } = list who would get it, send nothing.
import { sendOrderMail } from "./_mail.js";
const DEFAULT_URL = "https://script.google.com/macros/s/AKfycbz7R17lKloaq_VaFMK-nDge-9AUXNFmNgaH7WZr2gWJjxRLMn1hEa6HubmeaDbaPzdU4g/exec";
const SITE = "https://www.regalspritz.com/";
const REVIEW_FROM = Date.parse("2026-10-08T00:00:00+08:00");
const REVIEW_DAYS = { luzon: 3, visayas: 5, mindanao: 7, "": 7 };
const MAX_PER_RUN = 15, KEEP_FOR_ORDERS = 16;
const VISAYAS = /aklan|antique|capiz|guimaras|iloilo|negros|bohol|cebu|siquijor|biliran|samar|leyte/i;
const MINDANAO = /zamboanga|bukidnon|camiguin|lanao|misamis|davao|compostela|cotabato|sarangani|sultan kudarat|agusan|dinagat|surigao|basilan|maguindanao|sulu|tawi|bangsamoro|barmm|soccsksargen|caraga|general santos|cagayan de oro|iligan|butuan/i;
const shipRegion = prov => { const p = String(prov || "").trim(); return !p ? "" : MINDANAO.test(p) ? "mindanao" : VISAYAS.test(p) ? "visayas" : "luzon"; };
const WEB_FUL = { placed: "to_confirm", confirmed: "unfulfilled", packed: "unfulfilled", completed: "fulfilled", shipped: "fulfilled", delivered: "fulfilled", cancelled: "cancelled" };
const RR = { brand: "#3d1a6e", gold: "#b8913a", ink: "#2a2230", muted: "#7a6f80", line: "#e8e1ec", bg: "#faf7fb" };
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 90);
const webIdOf = p => p.webId || slug([p.kind === "preorder" ? "preorder" : "", p.brand, p.name, p.size, p.ptype].filter(Boolean).join(" "));
const webUrl0 = p => { const u = String((p && p.url) || "").trim(), m = /^(?:https?:\/\/)?(?:www\.)?regal\.famcoventures\.com\/?(.*)$/i.exec(u); return m ? SITE + m[1] : u; };
const webUrl = p => { const u = webUrl0(p); return !u || u.replace(/\/+$/, "") === SITE.replace(/\/+$/, "") || /^https?:\/\/(www\.)?regalspritz\.com\/?(#\/?)?$/i.test(u) ? SITE + "#/p/" + encodeURIComponent(webIdOf(p)) : u; };
const kindKey = x => String(x || "").toLowerCase().replace(/\(.*?\)|pre-?order|[^a-z0-9]/g, "");
const squash = x => String(x || "").toLowerCase().replace(/[\s#\-]/g, "");
const isFreeItem = i => /^\(free!?\)/i.test(String(i.name || ""));
const ms = v => { if (v == null || v === "") return 0; if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) { const x = Number(v); return x < 1e12 ? x * 1000 : x; }
  const s = String(v).trim(), t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(" ", "T") + "+08:00"); return isNaN(t) ? 0 : t; };
const onum = o => [o.num, ...(o.merged || [])].map(n => "#" + n).join(" ");

function reviewItems(o, products, idx) {
  const seen = new Set(), out = [];
  for (const i of o.items || []) { if (isFreeItem(i)) continue;
    const p = (i.productId && products.find(x => x.id === i.productId)) || idx.get(kindKey(String(i.name || "").split("|")[0])) || null;
    const name = String(i.name || "").replace(/^\(.*?\)\s*/, "").split("|")[0].trim() || "Your item", url = p ? webUrl(p) : SITE;
    if (seen.has(url + name)) continue; seen.add(url + name); out.push({ name, url }); }
  return out.slice(0, 12);
}

// Same email as RS OS (custMailMsg "review" + custMailHTML).
function reviewMail(o, its) {
  const n = esc((o.customer || "").split(" ")[0] || "there"), num = esc(onum(o)), c = RR;
  const subject = `How do you like your order ${onum(o)}?`, title = "How do you like your perfume?";
  const lines = [`Hi ${n}, we hope order <b>${num}</b> arrived safely and that you're loving it!`, "Would you take a minute to review what you got? Tap an item below to leave a review on its page. It helps other buyers choose, and it means a lot to our small team. 💜"];
  const block = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px">${its.map(i => `<tr><td style="padding:10px 0;border-top:1px solid ${c.line};font-size:14px;color:${c.ink}">${esc(i.name)}</td><td align="right" style="padding:10px 0;border-top:1px solid ${c.line}"><a href="${esc(i.url)}" target="_blank" style="display:inline-block;background:${c.brand};color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:9px 16px;border-radius:8px;white-space:nowrap">★ Review</a></td></tr>`).join("")}</table>`;
  const sans = "Jost,'Helvetica Neue',Arial,sans-serif", serif = "'Cormorant Garamond',Georgia,serif";
  const rule = `<tr><td style="padding:0 32px"><div style="border-top:1px solid ${c.line};font-size:0;line-height:0">&nbsp;</div></td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;1,500&family=Jost:wght@300;400;500&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${c.bg};font-family:${sans};color:${c.ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.bg}"><tr><td align="center" style="padding:28px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:430px;background:#ffffff;border:1px solid ${c.line};border-top:4px solid ${c.brand};font-family:${sans};font-weight:300">
<tr><td align="center" style="padding:38px 24px 24px;text-align:center"><div style="font-family:${serif};font-size:24px;font-weight:500;letter-spacing:7px;color:${c.brand}">REGAL SPRITZ PH</div>
  <div style="margin-top:12px;font-size:10px;letter-spacing:3px;text-transform:uppercase;font-weight:500;color:${c.gold}">${esc(title)}</div></td></tr>
${rule}
<tr><td align="center" style="padding:20px 32px;text-align:center;font-size:13px;line-height:1.8">${lines.join("<br><br>")}</td></tr>
<tr><td style="padding:0 32px 14px">${block}</td></tr>
${rule}
<tr><td align="center" style="padding:24px 32px 34px;text-align:center"><div style="font-family:${serif};font-style:italic;font-size:18px">Thank you for your order.</div>
  <div style="font-size:12px;color:${c.muted};line-height:2;margin-top:8px">Questions? Simply reply to this email.<br><a href="https://m.me/regalspritzph2" style="color:${c.brand};font-weight:500">Message us on Messenger</a><br>Call us<br>Sales: <a href="tel:09468156130" style="color:${c.brand};text-decoration:none;font-weight:500;white-space:nowrap">0946 815 6130</a><br>Admin: <a href="tel:+639462022915" style="color:${c.brand};text-decoration:none;font-weight:500;white-space:nowrap">+63 946 202 2915</a><br><a href="https://regalspritz.com" style="color:${c.brand};text-decoration:none;letter-spacing:2px">REGALSPRITZ.COM</a></div></td></tr>
</table></td></tr></table></body></html>`;
  const text = [title, ...lines.map(l => l.replace(/<[^>]+>/g, "")), ...its.map(i => `★ ${i.name}: ${i.url}`)].join("\n\n");
  return { subject, html, text, title };
}

export default async function handler(req, res) {
  try { return await run(req, res); }
  catch (e) { return res.status(500).json({ ok: false, error: "review mail crashed: " + String((e && e.message) || e).slice(0, 200) }); }
}

async function run(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  const SB = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, KEY = process.env.RS_BACKEND_KEY;
  if (!SB || !ANON || !KEY) return res.status(503).json({ ok: false, error: "Server keys missing." });
  if ((req.headers["x-rs-push-key"] || "") !== KEY) return res.status(403).json({ ok: false, error: "Not allowed." });
  let body; try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}); } catch (e) { body = {}; }
  const dry = body.dry === true;
  const rpc = (fn, args) => fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + ANON, "Content-Type": "application/json" }, body: JSON.stringify({ p_key: KEY, ...args }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  const backend = call => fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ key: KEY, ...call }), redirect: "follow" }).then(r => r.json()).catch(() => null);

  const db = await rpc("review_read", {});
  if (!db) return res.status(502).json({ ok: false, error: "Couldn't read the database (is supabase/review-mail.sql run?)." });
  const now = Date.now(), lock = db.lock || null;
  if (!dry && lock && now - (Number(lock.at) || 0) < 120e3 && lock.uid !== "server") return res.status(200).json({ ok: true, skipped: "RS OS is sending review emails right now" });

  const products = (db.products || []).map(d => ({ ...(d.data || {}), id: d.id }));
  const idx = new Map(); for (const p of products) for (const k of [kindKey(p.name), kindKey((p.brand || "") + p.name)]) if (k.length > 4 && !idx.has(k)) idx.set(k, p);
  const byWebId = new Map(products.map(p => [webIdOf(p), p]));
  const webProduct = i => { const k = i.id || i.h || i.handle || i.pid || ""; if (k && byWebId.has(k)) return byWebId.get(k);
    const t = squash(i.title || i.name), v = squash(i.variant), pre = /pre-?order/i.test(i.variant || ""); if (!t) return null;
    const hits = products.filter(x => x.name && (squash((x.brand || "") + x.name) === t || squash(x.name) === t));
    const score = x => (x.size && (v + t).includes(squash(x.size)) ? 2 : 0) + ((x.kind === "preorder") === pre ? 1 : 0) + ((x.status || "active") === "active" ? 1 : 0);
    return hits.sort((a, b) => score(b) - score(a))[0] || null; };

  // RS OS orders (the database already left out ones emailed before / shipped before Oct 8).
  const due = [];
  for (const d of db.orders || []) { const o = { ...(d.data || {}), id: d.id };
    if (!["fulfilled", "delivered"].includes(o.fulfillment) || ["refunded", "voided"].includes(o.payment) || !o.email || (o.mailed || {}).review) continue;
    const shipped = ms(o.fulfilledAt); if (!shipped || shipped < REVIEW_FROM) continue;
    const prov = (o.ship && o.ship.province) || o.province || "", rec = ms(o.receivedAt);
    if ((rec && rec >= REVIEW_FROM) || now - shipped >= REVIEW_DAYS[shipRegion(prov)] * 864e5) due.push({ kind: "rs", o, shipped }); }

  // Website orders: live list from the website backend + the team's fields (webmeta, by order number).
  const w = await backend({ action: "opsOrders", limit: 500 });
  if (!w || !w.ok) return res.status(502).json({ ok: false, error: "Couldn't read website orders." });
  const meta = new Map((db.webmeta || []).map(d => [String((d.data || {}).ref || ""), { ...(d.data || {}), _id: d.id }]));
  for (const x of w.orders || []) {
    const m = meta.get(String(x.ref)) || {}, cancel = /cancel/i.test(x.status || ""), siteFul = WEB_FUL[String(x.status || "placed").toLowerCase()] || "unfulfilled";
    const ful = ["fulfilled", "delivered", "cancelled"].includes(siteFul) || !m.fulfillment ? siteFul : m.fulfillment;
    if (ful !== "fulfilled" || cancel || !x.email || (m.mailed || {}).review) continue;
    const shipped = Number(m.shippedAt) || ms(x.shippedAt) || (((m.log || []).find(l => /Fulfillment Status → Shipped/.test(l.msg || "")) || {}).at || 0);
    if (!shipped || shipped < REVIEW_FROM) continue;
    const rec = ms(x.receivedAt);
    if (!((rec && rec >= REVIEW_FROM) || now - shipped >= REVIEW_DAYS[shipRegion(x.province)] * 864e5)) continue;
    due.push({ kind: "web", shipped, o: { ref: x.ref, num: String(x.ref || "").replace(/^#/, ""), customer: x.name || "", email: x.email,
      items: (x.items || []).map(i => ({ productId: (webProduct(i) || {}).id || "", name: [i.title, i.variant].filter(Boolean).join(" | ") })) } });
  }
  due.sort((a, b) => a.shipped - b.shipped);
  const batch = due.slice(0, MAX_PER_RUN);
  if (dry) return res.status(200).json({ ok: true, dry: true, due: due.length, next: batch.map(b => ({ order: onum(b.o), kind: b.kind, items: reviewItems(b.o, products, idx).length, shipped: new Date(b.shipped).toISOString() })) });
  if (!batch.length) return res.status(200).json({ ok: true, sent: 0, due: 0 });

  await rpc("review_mark", { p: { lock: { at: now } } });
  const marks = { orders: [], webmeta: [] }, sent = [], failed = [];
  let brevoError = "";
  let stop = "";
  for (const b of batch) {
    const its = reviewItems(b.o, products, idx); if (!its.length) continue;
    const m = reviewMail(b.o, its);
    const mail = { action: "opsEmail", to: String(b.o.email).trim().toLowerCase(), subject: m.subject, html: m.html, text: m.text, kind: "review", by: "Auto · review mail" };
    const r = await sendOrderMail(mail, () => backend(mail));
    if (!r || !r.ok) { const err = String((r && r.error) || "no answer"); failed.push({ order: onum(b.o), error: err.slice(0, 120) }); if (/limit|quota|too many/i.test(err)) { stop = "Gmail limit"; break; } continue; }
    const msg = `emailed the customer: ${m.title}`;
    if (b.kind === "rs") marks.orders.push({ id: b.o.id, msg }); else marks.webmeta.push({ id: String(b.o.ref).replace(/[^A-Za-z0-9_-]/g, "_"), ref: b.o.ref, msg });
    sent.push(onum(b.o)); if (r.brevoError) brevoError = r.brevoError;
    if (typeof r.remaining === "number" && r.remaining <= KEEP_FOR_ORDERS) { stop = "Gmail almost used up"; break; }
    await new Promise(z => setTimeout(z, 800));
  }
  if (marks.orders.length || marks.webmeta.length) await rpc("review_mark", { p: marks });
  return res.status(200).json({ ok: true, sent: sent.length, orders: sent, failed, due: due.length, stop, ...(brevoError ? { brevoError } : {}) });
}
