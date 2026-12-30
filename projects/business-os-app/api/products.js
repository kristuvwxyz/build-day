// Fast copy of the website's product list (the same products.js the Apps Script backend makes), served from Vercel's CDN.
// Apps Script is slow to answer (often 1-3 s, more when it wakes up), so regalspritz.com loads this instead:
//   https://os.regalspritz.com/api/products
// The CDN answers at once and refreshes in the background, so a listing edit shows within about 15 seconds.
// Public on purpose (it is the public product list); no keys, no customer data.
// Before sending, every piece is checked against live RS OS stock: on-hand pieces with stock 0 are left out and
// sold-out pre-orders are marked soldOut: true, even if the backend copy is a little behind.
import { liveStock, applyStock } from "./_stock.js";
import { serveImg } from "./_img.js";
const DEFAULT_URL = "https://script.google.com/macros/s/AKfycbz7R17lKloaq_VaFMK-nDge-9AUXNFmNgaH7WZr2gWJjxRLMn1hEa6HubmeaDbaPzdU4g/exec";
let last = { body: "", type: "", at: 0, photos: [] };

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).send("GET only");
  if (req.query && req.query.img) return serveImg(req, res);  // /img/* listing photos (api/_img.js)
  try {
    const r = await fetch((process.env.RS_BACKEND_URL || DEFAULT_URL) + "?action=products.js", { redirect: "follow" });
    const body = await r.text();
    if (!r.ok || body.length < 20) throw new Error("backend " + r.status);
    const split = splitPhotos(viaCdn(body));
    last = { body: split.body, photos: split.photos, type: (r.headers.get("content-type") || "application/javascript").split(";")[0], at: Date.now() };
  } catch (e) {
    // Backend down or slow: keep the site working with the last good copy.
    if (!last.body) { res.setHeader("Cache-Control", "no-store"); return res.status(502).send("/* product list unavailable */"); }
  }
  // ?photos=1: the order-photo lookup table on its own (the product list no longer carries it).
  if (req.query && req.query.photos) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).send(JSON.stringify(last.photos || []));
  }
  let out = last.body;
  try {
    const map = await liveStock();
    const m = map && map.size > 50 && /RS_PRODUCTS\s*=\s*\[/.exec(out);
    if (m) {
      const start = m.index + m[0].length - 1, { list, end } = readArray(out, start);
      const kept = list && applyStock(list, map), oh = l => l.filter(p => p.kind !== "preorder").length;
      // Safety: if the check would hide more than a third of the on-hand pieces, something is off; send the backend copy.
      if (kept && oh(kept) >= oh(list) * 2 / 3) out = out.slice(0, start) + JSON.stringify(kept) + out.slice(end);
    }
  } catch (e) { /* stock check failed: send the backend copy as is */ }
  // ?feed=google: Google Merchant Center product feed (RSS 2.0), on-hand Sealed + Tester pieces in stock only.
  if (req.query && req.query.feed === "google") {
    const m = /RS_PRODUCTS\s*=\s*\[/.exec(out);
    const list = (m && readArray(out, m.index + m[0].length - 1).list) || [];
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=600, s-maxage=600");
    return res.status(200).send(googleFeed(list));
  }
  // A live listing always wins over an old sold-out copy with the same id (soldout.js); SOLDOUT is filtered whenever soldout.js sets it, even an old cached copy.
  if (!/json/.test(last.type)) out += ";" + DROP_SOLD_DUPES;
  res.setHeader("Content-Type", (/json/.test(last.type) ? "application/json" : "application/javascript") + "; charset=utf-8");
  // Browsers keep it briefly; Place Order re-checks stock with a no-store fetch, so sold-out items still can't be bought.
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=15, stale-while-revalidate=86400");
  return res.status(200).send(out);
}

const DROP_SOLD_DUPES = "(function(){var P=window.RS_PRODUCTS;if(!P)return;var l=new Set(P.map(function(p){return p.id})),k=function(a){return a.map(function(x){return String(x||\"\").toLowerCase().replace(/[^a-z0-9]/g,\"\")}).join(\"|\")},m=new Set(P.map(function(p){return k([p.brand,p.name,p.size,p.cond])})),f=function(S){return S&&S.filter?S.filter(function(r){return !l.has(r[0])&&!m.has(k([r[1],r[2],r[3],r[4]]))}):S},v=f(window.SOLDOUT);try{Object.defineProperty(window,\"SOLDOUT\",{configurable:true,get:function(){return v},set:function(S){v=f(S)}})}catch(e){window.SOLDOUT=v}})();";

// Listing photos go through /img (api/img.js, cached a year on Vercel) instead of straight from Supabase, which sends them
// with "no-cache" (every page view downloaded them again and used up the Supabase free quota).
function viaCdn(body) {
  const SB = process.env.SUPABASE_URL;
  return SB ? body.split(SB.replace(/\/+$/, "") + "/storage/v1/object/public/listing-photos/").join(process.env.RS_IMG_BASE || "https://os.regalspritz.com/img/") : body;
}

// Takes RS_PRODUCTS[0]._photos (about 530 KB of order-photo rows) out of the product list; returns it separately.
function splitPhotos(body) {
  const m = /RS_PRODUCTS\s*=\s*\[/.exec(body);
  if (!m) return { body, photos: [] };
  const start = m.index + m[0].length - 1, { list, end } = readArray(body, start);
  if (!list || !list[0] || !("_photos" in list[0])) return { body, photos: [] };
  const photos = list[0]._photos || [];
  delete list[0]._photos;
  return { body: body.slice(0, start) + JSON.stringify(list) + body.slice(end), photos };
}

// Reads the JSON array that starts at body[start] ("["); returns the list and where it ends.
function readArray(body, start) {
  let depth = 0, str = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === "[" || c === "{") depth++;
    else if ((c === "]" || c === "}") && --depth === 0) return { list: JSON.parse(body.slice(start, i + 1)), end: i + 1 };
  }
  return { list: null, end: start };
}

// Google Merchant Center feed: https://os.regalspritz.com/api/products?feed=google (fetched daily by Google).
// Only on-hand Sealed and Tester pieces that are not sold out (owner's choice, Dec 12 2026).
const FEED_CONDS = new Set(["Sealed", "Tester"]);
// Google allows 50 characters in an id: longer ones become the first 40 + "-" + a fixed code made from the full id (same every day).
function feedId(id) {
  const s = String(id);
  if (s.length <= 50) return s;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return s.slice(0, 40).replace(/-+$/, "") + "-" + (h >>> 0).toString(36);
}
function googleFeed(list) {
  const x = v => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const peso = n => Number(n).toFixed(2) + " PHP";
  const items = list.filter(p => p && p.kind !== "preorder" && !p.soldOut && FEED_CONDS.has(p.cond) && Number(p.price) > 0 && p.imgs && p.imgs.length)
    .map(p => {
      const title = [p.brand, p.name, p.size, p.cond].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 150);
      const desc = (p.desc && String(p.desc).trim()) ||
        `${title}. 100% authentic, ${p.cond === "Tester" ? "tester bottle" : "brand new and sealed"}. On-hand at Regal Spritz PH, ships within 24 hours.`;
      const was = Number(p.was) > Number(p.price) ? Number(p.was) : 0;
      const gender = p.cat === "her" ? "female" : p.cat === "him" ? "male" : p.cat === "beauty" ? "" : "unisex";
      return "<item>" +
        `<g:id>${x(feedId(p.id))}</g:id><title>${x(title)}</title><description>${x(desc.slice(0, 4900))}</description>` +
        `<link>https://www.regalspritz.com/p/${encodeURIComponent(p.id)}</link>` +
        `<g:image_link>${x(p.imgs[0])}</g:image_link>` + p.imgs.slice(1, 10).map(u => `<g:additional_image_link>${x(u)}</g:additional_image_link>`).join("") +
        `<g:availability>in_stock</g:availability>` +
        (was ? `<g:price>${peso(was)}</g:price><g:sale_price>${peso(p.price)}</g:sale_price>` : `<g:price>${peso(p.price)}</g:price>`) +
        `<g:condition>new</g:condition><g:brand>${x(p.brand || "Regal Spritz")}</g:brand><g:identifier_exists>no</g:identifier_exists>` +
        (p.cat === "beauty" ? "" : `<g:google_product_category>479</g:google_product_category>`) +
        (gender ? `<g:gender>${gender}</g:gender><g:age_group>adult</g:age_group>` : "") +
        (p.size ? `<g:size>${x(p.size)}</g:size>` : "") +
        `<g:custom_label_0>${x(p.cond)}</g:custom_label_0>` +
        "</item>";
    });
  return '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>' +
    "<title>Regal Spritz PH</title><link>https://www.regalspritz.com/</link><description>On-hand sealed and tester fragrances</description>\n" +
    items.join("\n") + "\n</channel></rss>\n";
}
