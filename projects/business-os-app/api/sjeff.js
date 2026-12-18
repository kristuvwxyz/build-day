// S-JEFF sheet sync (K, Nov 25, 2026). A Google Apps Script in K's account reads S-JEFF's "Nov '26" tab every 30 minutes,
// POSTs the rows here (header x-sjeff-key) and writes back what this returns (column H only).
// What one run does:
//   1. New S-JEFF items in open orders (RS OS + website) that were never placed: add their qty to the row's column H,
//      up to what the supplier still has free. Orders placed in earlier runs are remembered (state.placed), never placed twice.
//   2. Orders in To Confirm whose S-JEFF items are all placed: To Bill.
//   3. Listing qty = what the supplier still has free (AVAILABLE − H). Not on the sheet / 0 = sold out.
//   4. If a row's Orders + Additional (F + H) goes down since the last run and no longer matches our open orders (too few or
//      too many), alert on RS OS Home. Removals that still match are fine (no alert), and old alerts clear once a row matches.
//   5. Items we couldn't place (sold out / not on the sheet): alert with the order numbers.
// First run (no state yet): records what is already open as placed and only watches (no sheet writes).
const DEFAULT_URL = "https://script.google.com/macros/s/AKfycbz7R17lKloaq_VaFMK-nDge-9AUXNFmNgaH7WZr2gWJjxRLMn1hEa6HubmeaDbaPzdU4g/exec";
const norm = s => String(s || "").toUpperCase().normalize("NFKD").replace(/[^A-Z0-9]/g, "");
const sq = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const DONE_FUL = new Set(["fulfilled", "delivered", "cancelled"]);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  const SB = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, KEY = process.env.RS_BACKEND_KEY;
  if (!SB || !ANON || !KEY) return res.status(503).json({ ok: false, error: "Server keys missing." });
  const secret = String(req.headers["x-sjeff-key"] || "");
  let body; try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}); } catch (e) { return res.status(400).json({ ok: false, error: "Send JSON." }); }
  const rpc = (fn, args) => fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + ANON, "Content-Type": "application/json" }, body: JSON.stringify({ p_key: KEY, p_secret: secret, ...args }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);

  let db = await rpc("sjeff_read", {});
  if (!db) { await new Promise(r => setTimeout(r, 1500)); db = await rpc("sjeff_read", {}); }   // one retry (database can be briefly busy)
  if (!db) return res.status(403).json({ ok: false, error: "Not allowed or database busy (wrong key, or supabase/sjeff-sync.sql not run)." });
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length < 50) return res.status(400).json({ ok: false, error: `Only ${rows.length} sheet rows (safety check).` });
  const dry = body.dry === true;

  // Sheet rows by key: "SECTION|barcode" and "SECTION|DESCRIPTION" (the sheet repeats barcodes across Testers / Sealed sections).
  // One key per row: SECTION|barcode, or SECTION|DESCRIPTION|PRICE when the barcode is missing, not a real barcode (e.g. "PFM")
  // or repeated in the same section. RS OS listings store this key in sjeffKey (same rule in RS OS).
  const goodBc = b => /^\d{8,14}$/.test(String(b || "").trim());
  const bcCount = new Map(); for (const r of rows) if (goodBc(r.barcode)) { const k = norm(r.section) + "|" + norm(r.barcode); bcCount.set(k, (bcCount.get(k) || 0) + 1); }
  const keyOf = r => { const sec = norm(r.section), kb = sec + "|" + norm(r.barcode); return goodBc(r.barcode) && bcCount.get(kb) === 1 ? kb : sec + "|" + norm(r.desc) + "|" + Math.round(Number(r.price) || 0); };
  const byKey = new Map(); for (const r of rows) byKey.set(keyOf(r), r);
  const rowKey = r => keyOf(r);

  const products = (db.products || []).map(d => ({ ...d.data, id: d.id }));
  const pById = new Map(products.map(p => [p.id, p]));
  const rowOf = p => p.sjeffKey ? byKey.get(p.sjeffKey) || null : null;

  // Website orders (live) + their team fields.
  let web = [];
  try { const r = await fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "opsOrders", key: KEY, limit: 500 }), redirect: "follow" }); const j = await r.json(); if (j && j.ok) web = j.orders || []; else throw 0; }
  catch (e) { return res.status(502).json({ ok: false, error: "Couldn't read website orders." }); }
  const meta = new Map((db.webmeta || []).map(d => [d.id, d.data]));
  const byWebId = new Map(products.filter(p => p.webId).map(p => [p.webId, p]));
  const webProduct = i => { const k = i.id || i.h || i.handle || i.pid || ""; if (k && byWebId.has(k)) return byWebId.get(k);
    const t = sq(i.title || i.name); if (!t) return null; const v = sq(i.variant), pre = /pre-?order/i.test(i.variant || "");
    const hits = products.filter(p => p.name && (sq((p.brand || "") + p.name) === t || sq(p.name) === t));
    const score = p => (p.size && (v + t).includes(sq(p.size)) ? 2 : 0) + ((p.kind === "preorder") === pre ? 1 : 0) + (sq(p.ptype) && v.includes(sq(p.ptype)) ? 2 : 0);
    return hits.sort((a, b) => score(b) - score(a))[0] || null; };

  // Open orders → S-JEFF lines.
  const lines = [];   // { ref, kind: "rs"|"web", id, ful, pid, qty }
  for (const d of db.orders || []) { const o = d.data || {}; if (["voided", "refunded"].includes(o.payment)) continue;
    for (const i of o.items || []) { const p = pById.get(i.productId); if (p && p.kind === "preorder") lines.push({ ref: o.num || d.id, kind: "rs", id: d.id, ful: o.fulfillment || "", pid: p.id, qty: Number(i.qty) || 1, cust: o.customer || "", paid: ["paid", "partial"].includes(o.payment) }); } }
  for (const o of web) { if (/cancel|refund|ship|complete|deliver|receiv/i.test(o.status || "")) continue; const m = meta.get(o.ref) || {};
    if (DONE_FUL.has(m.fulfillment)) continue; const ful = m.fulfillment || (o.status === "Placed" ? "to_confirm" : "");
    for (const i of o.items || []) { if (!/pre-?order/i.test(i.variant || "")) continue;   // on-hand sale with the same name as a pre-order (RS10264, RS10331)
      const p = webProduct(i); if (p && p.kind === "preorder") lines.push({ ref: o.ref, kind: "web", id: o.ref, ful, pid: p.id, qty: Number(i.qty) || 1, cust: o.name || "", paid: o.paid === true || o.paid === "TRUE" || Number(o.paid) > 0, site: o.status || "" }); } }

  const prev = db.state || {}, first = !prev.placed;
  const st = { placed: { ...(prev.placed || {}) }, seen: { ...(prev.seen || {}) }, alerts: [...(prev.alerts || [])].slice(0, 200), log: [...(prev.log || [])].slice(0, 100),
    rowQ: JSON.parse(JSON.stringify(prev.rowQ || {})) };   // rowQ: per row, our placed lines still waiting in column H (S-JEFF hasn't moved them to Orders F yet)
  const mig = !prev.rowQ;   // first run with the FWD / In Transit flow (K, Nov 26, 2026)
  const now = Date.now(), alerts = [], writes = [], placedNow = [];
  const lk = l => l.ref + "|" + l.pid;

  // 4. Removed orders: F + H went down since we last saw it. Checked against our open orders after placing (below):
  //    K (Dec 17, 2026): no alert when the sheet still matches what our open orders need; only too few or too many.
  const removedRows = [];
  for (const r of rows) { const k = rowKey(r), tot = (Number(r.F) || 0) + (Number(r.H) || 0), was = st.seen[k];
    if (was != null && tot < was) removedRows.push({ r, k, was }); }

  // S-JEFF confirms our orders by moving them from Additional (H) into Orders (F). Units still in H = unconfirmed.
  if (mig) {   // one time: the newest placed lines on each row fill whatever is in H now
    const byRow = {};
    for (const [k, v] of Object.entries(st.placed)) { const p = pById.get(k.split("|")[1]), r = p && rowOf(p); if (!r) continue;
      (byRow[rowKey(r)] = byRow[rowKey(r)] || []).push({ k, qty: Number(v.qty) || 1, ref: k.split("|")[0] }); }
    for (const [rk, ls] of Object.entries(byRow)) { let h = Number((byKey.get(rk) || {}).H) || 0; const q = [];
      for (const l of ls.sort((a, b) => String(b.ref).localeCompare(String(a.ref)))) { if (h <= 0) break; q.unshift({ k: l.k, qty: Math.min(l.qty, h) }); h -= l.qty; }
      if (q.length) st.rowQ[rk] = q; }
  } else for (const [rk, q] of Object.entries(st.rowQ)) {
    const r = byKey.get(rk); if (!r) continue;
    let conf = q.reduce((a, x) => a + x.qty, 0) - (Number(r.H) || 0);
    while (conf > 0 && q.length) { if (q[0].qty <= conf) { conf -= q[0].qty; q.shift(); } else { q[0].qty -= conf; conf = 0; } }
    if (!q.length) delete st.rowQ[rk];
  }

  // K (Dec 18, 2026): an order cancelled while its qty is still unconfirmed in H gives that qty back to the sheet
  // (RS10423, a cancelled duplicate of RS10424, held 1 extra on 3 rows). A ref that also has an open order is left alone.
  const cancelled = new Set(), openRefs = new Set(lines.map(l => l.ref)), origH = new Map(), takeH = new Map(), takeLog = [];
  for (const o of web) if (/cancel|refund/i.test(o.status || "") || (meta.get(o.ref) || {}).fulfillment === "cancelled") cancelled.add(o.ref);
  for (const d of db.orders || []) { const o = d.data || {}; if (["voided", "refunded"].includes(o.payment) || o.fulfillment === "cancelled") cancelled.add(o.num || d.id); }
  if (!first && !mig) for (const [rk, q] of Object.entries(st.rowQ)) { const r = byKey.get(rk); if (!r) continue;
    for (const x of [...q]) { const ref = x.k.split("|")[0]; if (!cancelled.has(ref) || openRefs.has(ref)) continue;
      const h = Number(r.H) || 0, back = Math.min(x.qty, h); if (back <= 0) continue;
      if (!origH.has(rk)) origH.set(rk, h);
      r.H = h - back; takeH.set(rk, (takeH.get(rk) || 0) + back); q.splice(q.indexOf(x), 1);
      st.placed[x.k] = { ...(st.placed[x.k] || {}), undone: true, undoneWhy: "order cancelled before S-JEFF confirmed it: qty taken back from H" };
      takeLog.push(`${ref} ${r.desc} −${back}`); }
    if (!q.length) delete st.rowQ[rk]; }

  // 1. Place new lines.
  const need = new Map();   // rowKey -> { row, lines: [] }
  const blocked = [];        // lines we can't place
  for (const l of lines) { if (st.placed[lk(l)]) continue; if (first) { st.placed[lk(l)] = { qty: l.qty, at: now, baseline: true }; continue; }
    // Only new orders (To Confirm) are placed. One already past that goes to the alert for K to check, never skipped silently.
    if (l.ful !== "to_confirm") { const q = pById.get(l.pid); blocked.push({ ...l, why: `not placed: order is already past To Confirm (${l.ful || l.site || "no status"})`, name: `${q.brand || ""} ${q.name || ""}`.trim() }); continue; }
    const p = pById.get(l.pid), r = rowOf(p);
    if (!p.sjeffKey) { blocked.push({ ...l, why: "listing isn't linked to a sheet row", name: `${p.brand || ""} ${p.name || ""}`.trim() }); continue; }
    if (!r) { blocked.push({ ...l, why: "not on S-JEFF's sheet anymore", name: `${p.brand || ""} ${p.name || ""}`.trim() }); continue; }
    const k = rowKey(r); if (!need.has(k)) need.set(k, { row: r, lines: [] }); need.get(k).lines.push(l); }
  const addH = new Map();   // rowKey -> qty added this run
  for (const [k, { row, lines: ls }] of need) {
    let free = Math.max(0, (Number(row.avail) || 0) - (Number(row.H) || 0)), add = 0;
    for (const l of ls.sort((a, b) => String(a.ref).localeCompare(String(b.ref)))) {
      if (l.qty <= free) { free -= l.qty; add += l.qty; st.placed[lk(l)] = { qty: l.qty, at: now, row: row.row }; placedNow.push(l); (st.rowQ[k] = st.rowQ[k] || []).push({ k: lk(l), qty: l.qty }); }
      else blocked.push({ ...l, why: `S-JEFF has only ${free} free`, name: row.desc }); }
    if (add) { addH.set(k, add); writes.push({ row: row.row, desc: row.desc, col: "H", value: (Number(row.H) || 0) + add, was: origH.has(k) ? origH.get(k) : Number(row.H) || 0 }); }
  }
  for (const [k] of takeH) { if (addH.has(k)) continue; const r = byKey.get(k); writes.push({ row: r.row, desc: r.desc, col: "H", value: Number(r.H) || 0, was: origH.get(k) }); }
  if (blocked.length) {
    const seenB = new Set((prev.blockedSeen || []));
    const fresh = blocked.filter(b => !seenB.has(lk(b)));
    if (fresh.length) alerts.push({ at: now, type: "soldout", text: `${fresh.length} item${fresh.length > 1 ? "s" : ""} couldn't be placed with S-JEFF (sold out / not on the sheet). Check and decide.`,
      items: fresh.map(b => ({ ref: b.ref, cust: b.cust, item: b.name, qty: b.qty, why: b.why })) });
    st.blockedSeen = [...new Set([...(prev.blockedSeen || []), ...blocked.map(lk)])].slice(-1000);
  } else st.blockedSeen = prev.blockedSeen || [];

  // 3. Listing qty from the sheet (linked listings only).
  const prodSet = [];
  // Pre-orders only: an on-hand listing's qty is our own count (the Nov 25 run zeroed Autumn Vibes / Precious Oud by mistake).
  // K (Dec 17, 2026): "mga soldout sa S-Jeff items ay always synced din satin at wala na sa listings": a linked pre-order
  // with 0 free on the sheet goes to the Archive (status hidden, off the website, sjeffHidden stamp). If S-JEFF restocks it,
  // the next run puts it back on the shop. Listings archived by hand (no sjeffHidden) are never touched.
  for (const p of products) { if (!p.sjeffKey || !((p.status || "active") === "active" || (p.status === "hidden" && p.sjeffHidden)) || p.kind !== "preorder") continue;
    const r = rowOf(p), sheetFree = r ? Math.max(0, (Number(r.avail) || 0) - (Number(r.H) || 0) - (addH.get(rowKey(r)) || 0)) : 0;
    // K (Dec 15, 2026): when staff set a pre-order to 0 by hand (stockSetVal 0), it stays 0 even if S-JEFF's sheet still shows some.
    // Staff typing a number above 0 again hands the qty back to the sheet.
    const free = p.stockSetAt && Number(p.stockSetVal) === 0 ? 0 : sheetFree;
    const hide = free === 0 && (p.status || "active") === "active", back = free > 0 && p.status === "hidden" && !!p.sjeffHidden;
    if (Number(p.stock) !== free || !!p.soldOut !== (free === 0) || hide || back) prodSet.push({ id: p.id, set: { stock: free, soldOut: free === 0, ...(hide ? { status: "hidden", sjeffHidden: now } : back ? { status: "active", sjeffHidden: null } : {}) }, from: p.stock, ...(hide ? { hid: 1 } : back ? { back: 1 } : {}) }); }
  const hidN = prodSet.filter(x => x.hid).length, backN = prodSet.filter(x => x.back).length;

  // 2. Status flow (K, Nov 26, 2026): placed on the sheet → FWD; S-JEFF confirmed (moved to Orders F) →
  //    paid / partly paid (Maya) → In Transit, unpaid (BDO / Manual) → To Bill (staff bill the buyer and move it on themselves).
  const byOrder = new Map(); for (const l of lines) { const k = l.kind + "|" + l.id; if (!byOrder.has(k)) byOrder.set(k, []); byOrder.get(k).push(l); }
  const unconf = new Set(Object.values(st.rowQ).flat().map(x => x.k));
  const ordSet = [], webSet = [], webStatus = [], changes = [];
  const NAME = { fwd: "FWD", in_transit: "In Transit", to_bill: "To Bill" };
  if (!first) for (const [k, ls] of byOrder) { const l0 = ls[0]; if (!ls.every(l => st.placed[lk(l)])) continue;
    const cur = l0.ful, allConf = ls.every(l => !unconf.has(lk(l)));
    const want = !allConf ? "fwd" : (l0.paid ? "in_transit" : "to_bill");
    const ok = cur === "to_confirm" || (cur === "fwd" && want !== "fwd") || (mig && cur === "to_bill" && (l0.paid || want === "fwd"));
    if (!ok || cur === want) continue;
    const msg = want === "fwd" ? "S-JEFF items placed on the supplier sheet → FWD" : want === "in_transit" ? "S-JEFF confirmed the order (moved to Orders) → In Transit" : "S-JEFF confirmed the order → To Bill (bill the buyer)";
    changes.push(`${l0.ref} ${NAME[cur] || cur} → ${NAME[want]}`);
    if (l0.kind === "rs") ordSet.push({ id: l0.id, set: { fulfillment: want }, log: msg });
    else { webSet.push({ id: l0.ref, set: { ref: l0.ref, fulfillment: want }, log: msg }); if (l0.site === "Placed") webStatus.push(l0.ref); } }

  // Remember F + H after our writes.
  for (const r of rows) st.seen[rowKey(r)] = (Number(r.F) || 0) + (Number(r.H) || 0) + (addH.get(rowKey(r)) || 0);
  // What our open orders need on each row: lines placed on the sheet whose order isn't shipped / delivered / cancelled.
  const needQ = new Map(), needRefs = new Map();
  for (const l of lines) { if (!st.placed[lk(l)] || DONE_FUL.has(l.ful)) continue; const p = pById.get(l.pid), r = p && rowOf(p); if (!r) continue;
    const k = rowKey(r); needQ.set(k, (needQ.get(k) || 0) + l.qty); needRefs.set(k, [...(needRefs.get(k) || []), l.ref]); }
  const gap = k => (st.seen[k] || 0) - (needQ.get(k) || 0);   // > 0 extra, < 0 short
  for (const { r, k, was } of removedRows) { const g = gap(k), tot = st.seen[k] || 0, nq = needQ.get(k) || 0; if (!g) continue;
    alerts.push({ at: now, type: "removed", rk: k, row: r.row, item: r.desc, was, now: tot, need: nq,
      text: `S-JEFF removed ${was - tot}: ${r.desc} (row ${r.row}) was ${was}, now ${tot}, but our open orders need ${nq}: ${g < 0 ? `${-g} short` : `${g} extra`}.`,
      orders: needRefs.get(k) || [] }); }
  // Older "removed" alerts clear themselves once that row matches our open orders again.
  const rkOfAlert = a => a.rk || (rows.find(x => x.desc === a.item) ? rowKey(rows.find(x => x.desc === a.item)) : "");
  st.alerts = st.alerts.filter(a => { if (a.type !== "removed") return true; const k = rkOfAlert(a); return !k || gap(k) !== 0; });
  st.alerts = [...alerts, ...st.alerts].slice(0, 200);
  st.log = [{ at: now, first, placed: placedNow.map(l => `${l.ref} ${pById.get(l.pid).name} ×${l.qty}`), takenBack: takeLog, status: changes, stock: prodSet.length, archived: hidN, restocked: backN, alerts: alerts.length, writes: writes.length }, ...st.log].slice(0, 100);
  st.lastRun = now; st.rows = rows.length;

  if (!dry) {
    const n = await rpc("sjeff_write", { p: { products: prodSet.map(({ id, set }) => ({ id, set })), orders: ordSet, webmeta: webSet, state: st } });
    if (n == null) return res.status(502).json({ ok: false, error: "Couldn't save." });
    for (const ref of webStatus) { try { await fetch(process.env.RS_BACKEND_URL || DEFAULT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "opsUpdate", key: KEY, ref, status: "Confirmed", by: "S-JEFF sync" }), redirect: "follow" }); } catch (e) {} }
  }
  return res.status(200).json({ ok: true, dry, first, writes, placed: placedNow.length, status: changes, stock: prodSet.length, archived: hidN, restocked: backN, alerts: alerts.map(a => a.text),
    ...(dry ? { preview: { prodSet: prodSet.slice(0, 60).map(x => ({ id: x.id, from: x.from, to: x.set.stock })), ordSet, webSet, blocked: blocked.map(b => ({ ref: b.ref, item: b.name, why: b.why })) } } : {}) });
}
