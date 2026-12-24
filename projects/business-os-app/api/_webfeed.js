// Builds the website's product list from the RS OS listings, the same way the RS OS app does (webProducts() and the
// _photos extra in projects/business-os/index.html). Keep the two in step: a change to one needs the same change in the other.
// Used by /api/push-listings, which sends the list to the website backend without the RS OS app being open.

const slug = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 90);
const webIdOf = p => p.webId || slug([p.kind === "preorder" ? "preorder" : "", p.brand, p.name, p.size, p.ptype].filter(Boolean).join(" "));
const poOut = p => p.kind === "preorder" && !!p.soldOut;
const isOutW = p => p.kind === "preorder" ? !!p.soldOut : !((Number(p.stock) || 0) > 0);
const badgesOf = p => { const b = Array.isArray(p.badges) ? p.badges : []; return p.isNew && !b.includes("New arrival") ? ["New arrival", ...b] : b; };

// HK suppliers (K, Dec 23, 2026): their pre-orders are Manual Processing + BDO only at checkout (no Maya): we gather orders, confirm with the supplier, then bill.
const HK_SUP = /^S-(MEI|LINZ|BAI|JC|100|ROM|JENNIE)$/i;

// Second copies of a swatch or notes card already in the same listing (K, Dec 23, 2026). Hidden on the site only; the photos stay in RS OS.
const TWIN = new Set(["161c84e8fce179d8ad4f0b97b0caab37.jpg", "3fd48a681ff86c0f5788c3b981502c15.jpg", "73b85b90fb267aed0336e1041fb84312.jpg", "9f8460d4d84aec4fa90da8d0483a8300.jpg", "c64a453d8003909a63722d3e5bdf4a30.jpg", "d44b47917b341ff49074128238afe385.jpg", "nars-210_2-0a0pz4.jpg", "nars-224_3-9rl7n6.jpg", "nars-233_2-pyg33c.jpg", "nars-235_2-9eivmr.jpg", "nars-237_2-8k59km.jpg", "nars-239_2-27s3qi.jpg", "nars-dg_2-ymv6qw.jpg", "nars-gl_2-o12p91.jpg"]);

// Barakkat Rouge 540 50ml stays 180 always (K, Dec 24, 2026). From Jan 1, 2027 it is a normal item: no crossed-out price, no Clearance badge.
const saleOver = p => Date.now() >= Date.parse("2027-01-01T00:00:00+08:00") && webIdOf(p) === "fragrance-world-barakkat-rouge-540-eau-de-parfum-50ml-sealed";

// products: every listing record in RS OS (each with its doc id as p.id).
export function webProducts(products) {
  // Every active listing goes to the site (K, Oct 14, 2026): on-hand options with no stock show there as Sold out.
  const live = products.filter(p => (p.status || "active") === "active" && p.name);
  return live.sort((a, b) => (a.kind === "preorder") - (b.kind === "preorder") || isOutW(a) - isOutW(b) || (a.webOrder ?? -1) - (b.webOrder ?? -1) || (b.createdAt || 0) - (a.createdAt || 0))
    .map(p => ({
      id: webIdOf(p), kind: p.kind === "preorder" ? "preorder" : "onhand", rank: p.rank ?? 9999, brand: p.brand || "", name: p.name, size: p.size || "", cond: p.ptype || "", cat: (p.category === "secondreign" ? "beauty" : p.category) || "unisex",
      price: Number(p.price) || 0, was: saleOver(p) ? null : Number(p.compareAt) > 0 ? Number(p.compareAt) : p.wasNull === false ? 0 : null,
      imgs: (p.imgs && p.imgs.length ? p.imgs : p.photo && !p.photo.startsWith("data:") ? [p.photo] : []).filter((u, i, all) => all.indexOf(u) === i && !(i && TWIN.has(String(u).split("/").pop()))), notes: p.notes || {}, accords: p.accords || [],
      isNew: !!p.isNew || badgesOf(p).includes("New arrival"), badges: saleOver(p) ? badgesOf(p).filter(b => !/clearance/i.test(b)) : badgesOf(p), eta: p.eta || "", ...(isOutW(p) ? { soldOut: true } : {}), vac: !!p.vac, ...(HK_SUP.test(String(p.supplier || "").trim()) && p.kind === "preorder" ? { hk: true } : {}),
      ...(p.inspiredBy ? { insp: p.inspiredBy } : {}), ...(p.ptype === "Set" && String(p.inclusions || "").trim() ? { inc: String(p.inclusions).trim().slice(0, 1500) } : {}), ...(p.category === "arabian" && ["him", "her", "unisex"].includes(p.gender) ? { gd: p.gender } : {}), ...(p.category === "secondreign" && String(p.description || "").trim() ? { desc: String(p.description).trim().slice(0, 3000) } : {}), created: p.webCreated || new Date(p.createdAt || Date.now()).toISOString().replace(/\.\d+Z$/, "+00:00"),
    }));
}

// Photos of listings not on the site (sold out, inactive) go on the first item, so past orders can still show their picture.
// Each row is [brand, name, size, photo], all lowercase letters/digits.
export function webPhotoExtra(products, list) {
  const nk = x => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const live = new Set(list.map(x => nk(x.brand) + "|" + nk(x.name) + "|" + nk(x.size)));
  return products.map(p => [nk(p.brand), nk(p.name), nk(p.size), (p.imgs && p.imgs[0]) || (p.photo && !String(p.photo).startsWith("data:") ? p.photo : "")])
    .filter(x => x[3] && x[1] && !live.has(x.slice(0, 3).join("|")));
}
