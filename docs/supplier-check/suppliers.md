# All Suppliers — registry (K's setup, Dec 22, 2026)
Codes K uses in RS OS / notes. Chat = where offers + orders happen.

| Code | Supplier | App | Chat name | Contact | Order flow |
|---|---|---|---|---|---|
| S-JEFF | Jefferson Ong | Viber + Google Sheet | "Jefferson Ong" | Jeff | auto col H (Apps Script) — see sjeff-auto-sync |
| S-JOY | Joy | WhatsApp | "Joy" | Joy | one running batch list (sjoy-batches) |
| To Summer | Tracy | WhatsApp | "TO SUMMER ORDERS…" | Tracy | per order list, costing via Wasi |
| S-MEI | Meiko (Yuyaslo Trading) | WhatsApp | "YUYASLO x Verstyle PH-KN" (+ direct "MEIKO YUYASLO TRADING CO") | MEIKO | Excel lists 香水 perfume / 普货 beauty / 小样 minis, cols: barcode, CN name, EN name, stock, HK$ |
| S-LINZ | DHBM | WhatsApp | "DHBM & VERSTYLE TRADING" | Linze, Daniele, Ivan Wang, Vanessa Guo | Excel niche lists EXW HK. MOQ 25 pcs |
| S-BAI | Baisheng | WhatsApp | "N136 Baisheng & PH-VERSTYLE" | Ariel (+86 193 9688 7222), emma, Maybee, Silvia | posts barcode · item · stock · HK$/US$ · lead time in chat |
| S-JC | DRLAMY | WhatsApp | "VERSTYLE x DRLAMY" | Jackie Chen, Kiki, Winnie, Mia | min US$5,000 per batch, 5 pcs per scent; Kiki sends stock list |
| S-100 | 100 Marks | WeChat | "Kristine (100 Marks #18)" | Kristine | asks "What brand?" — send brand wish list |
| S-ROM | Romantic Cat | WeChat | "Dave (Romantic Cat #40)" | Dave | no list yet |
| S-JENNIE | Jennie (HK Lenjoy Fashion) | WhatsApp | "Jennie-Lejoy" | Jennie | Excel stock list (UPC, item, US$, qty, batch). MOQ 20 pcs total, 5 per model. US$×7.86=HK$. Skip 'decode' and testers |
| Cargo | Wasi | WhatsApp | "Wasi" (also SSS82 group) | Wasi | rate = peso per HK$ ("8.36 boss") |

## Pricing (K approved Dec 22, 2026) — HK suppliers S-MEI, S-LINZ, S-BAI, S-JC, S-100, S-ROM
landed = (HK$ goods + kg × HK$90) × Wasi rate + Lalamove share (₱200 ÷ pcs, use ₱40)
SRP = (landed + ₱2,500) ÷ 0.93, rounded UP to nearest ₱50
- ₱2,500 = ₱1,050 shop+loans · ₱950 investors · ₱500 RS Fund
- ÷0.93 = payment fees (~3.5%) + 3% tax + loss buffer
- Weight guess: ≥75ml 0.6 kg · 50ml 0.4 · 30ml 0.25 · ≤15ml/minis 0.1 · makeup 0.2
- US$ prices: use the HK$ figure the supplier gives; else ×7.8
- ALWAYS use today's Wasi rate (auto-asked daily). Last known: 8.36 (Fri Dec 18).
Calculator: price.py in this folder.

## Rules
- Supplier ORDER messages: draft → K taps OK → I send. Never send an order without K's OK on the exact text.
- Wasi rule (K, Dec 22): NEVER hold other tasks waiting for Wasi. Ask, keep working with the last known rate, check his reply 30 min after asking, then re-price anything priced with the old rate.
- Wasi rate question: auto-send daily, no approval (K, Dec 22): "Good morning Boss. How much is the rate for cargo today?" (once a day, only if not asked yet today).
- Before any order draft: re-check each RS order is not cancelled + paid (supplier-list-recheck).
- New offers: ONE approval from K → website pre-order listings + Telegram staff (GENERAL) + Viber channel + FB/IG/TikTok (no brand names in captions).

- ETA for HK supplier pre-orders: "January" (K, Dec 22) until K changes it.

- SEALED ONLY (K, Dec 23): upload only Sealed items from HK supplier offers. Testers come with a target ratio (must buy enough sealed first to get testers), so never list testers from offers until K says.

## PRICE CAP (K, Dec 23)
Formula price may exceed our old prices, but NEVER above PH local retail (Rustan's, mall, brand PH site). Check local retail before listing.
