# Handoff Dec 18, 2026 (~7:30 PM) — from kristinsumiran session to kristinhernan

Full transcript: ~/.claude/projects/-Users-kristuvwxyz-Documents-AI-Projects/6c16afad-be02-4247-979d-9f5281b91f97.jsonl
Rules: memory/supplier-list-recheck.md (re-check every order live before any supplier update), short replies, AskUserQuestion options, staff/supplier text needs K's OK on exact text.

## DONE today (all pushed except this file)
- Emails: balance/arrived emails say 1 week unpaid = DP forfeited + order cancelled (live).
- S-JEFF: RS10423 (cancelled duplicate of RS10424) removed from sheet (H17/H20/H98 → 1); sync now takes back H for cancelled unconfirmed orders (sjeff.js, live).
- Photos: 29 listings moved off old swirl stand onto real-marble template; 0 old-stand listings left.
- Bai/Gigi schedules set from K's Oct 12 chats (Bai 10–2 & 6–9, Gigi 9–2, ₱350).
- S-JOY Batch 2 sent to Joy 3:03 PM: Y Iced, Bleu EDT, Dior Homme Cologne, Power Of You = ₱18,000 (RS10398 Night Elixir removed, cancelled). Joy: ships Dec 23.
- To Summer: sent Tracy 6:30 PM updated 8 pcs (added RS10413 Cedarwood, no engraving). Tracy said stock not arrived yet, will update Fri Dec 19. Notes: docs/to-summer-order-2026-12-10.md
- Refunds: RS10399 (₱1,880 Aaron Paul Torres) and RS10409 (₱1,630 Freda Pascua) marked Refunded in RS OS (webmeta payment=refunded) — proof = Ate Gi's InstaPay screenshots Dec 17 in TG "FOR REFUND" group.

## IN PROGRESS
- RS10381 (Venie Ray Ramos, paid ₱11,980): partial refund ₱2,300 owed (Banila Primer Classic 550 + Setting Fixer 550 + YSL Tatouage #216 600 + #211 600; S-JEFF removed them). Was checking TG "FOR REFUND" group (search "2,300" / "Venie") for proof. If paid → log it on the order; if not → tell K.
  → Checked 7:16 PM (kristinhernan): NO proof found. TG FOR REFUND + GENERAL searched for "Venie", "Ramos", "10381", "2,300", "2300" = no results. Refund not yet requested/sent → told K.
  New in FOR REFUND Dec 18 7:04 PM (Bai): ₱750 refund request, reason "Oos OH", BDO QR (KalboPogi) — no order # shown.
  Claude in Chrome not connected on kristinhernan → S-JEFF col H check not done.
  Also docs/sjeff-removed-paid-2026-12-16.md says 3 of those makeup rows were still in S-JEFF col H — check & clear if Jeff can't supply.

## LEFT / waiting
- S-JEFF 3 paid orders Jeff can't supply: RS10240 Guilty Pour Femme EDP Intense, RS10147 Born In Roma Intense Uomo, RS10033 Born In Roma Intense Donna. K chose "Offer replacement" but said DON'T send the drafted Bai message — ask K how.
- RS10410: no reply from Bai yet (RS OS = cancelled; website has Placed + Cancelled copies).
- Gigi: GCash 0946 OK for refunds? + missing BIR drive bookmark — unanswered.
- Website Apps Script: add `min: +(p.getProperty('ORDER_SEQ')||0)` to nextOrderNumber payload, K deploys BOTH deployments.
- RS9614 To Summer reseller (unpaid) — Bai checking buyer.
- Power Fabric foundation listings (sjmwt4m1wxc204–207, sh7260440920197-0) show a Luminous Silk photo — possibly wrong product.
- Push from kristinhernan failed before (no GitHub login); push via GitHub Desktop (Repository › Push) with computer use.

---

## Website thread ("RS Website" session, from kristinsumiran)

Transcript: ~/.claude/projects/-Users-kristuvwxyz-Documents-AI-Projects/9df3a546-db0f-4d8e-b485-2c0334febdb4.jsonl
Site add-ons: projects/business-os-app/site-addons/*.html → `python3 projects/business-os-app/cloudflare/build_pages.py` → commit → push (GitHub Desktop) → live in ~1-2 min.

### Done and live
- Home reviews: one auto-sliding swipeable row (reviews-tidy.html).
- Christmas look (christmas.html): green top strip, green+red berry garland, gold snow; off after Dec 26. K liked this quiet version (no extra banners).
- Product page: ETA tag only while an available pre-order option is picked (eta-pill.html).
- To Summer: Exclusive badge on all 31 pre-order options, Best seller on Triple Tea + Osmanthus, ETA December, first on Pre-order page (best sellers not confirmed at the very front).

### Pending (re-check first, may be handled by newer To Summer work above)
- To Summer prices: Triple Tea 100/30ml and Osmanthus 100ml sold below cost after discounts. K was going to get Tracy's price list from WhatsApp ("TO SUMMER ORDERS" chat) to compare; no price change without K's OK.
- Google Merchant Center: account made (Regal Spritz PH, ID 5924317267, store Gmail); stopped at business address (K's to give). Then product feed (sealed on-hand first).
