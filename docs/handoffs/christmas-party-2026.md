# Christmas Party 2026 · handoff (K, Dec 17, 2026)

Read this first to continue the Christmas party project from any Claude account (e.g. kristinhernan@gmail.com).
Talk to K in Taglish, short and plain. K is the CEO of Regal Spritz.

## The event
- Overnight Christmas party, **Regal Spritz × Llamas Accounting** (partner group: facebook.com/llamasaccounting).
- 20–25 guests, nature resort with a pool in Laguna / Rizal / Cavite / Batangas. Venue **not chosen yet** (K liked Diwata Nature Resort, San Pablo; no inquiry sent).
- Date options (check-in, out next morning): **Sat Dec 26, Sun Dec 27, Mon Dec 28, Tue Dec 29** (Dec 28 added Dec 17 night). December only. Voting is open; all old votes were deleted on Dec 17.
- Food: potluck. Transport: rented van / coaster, pickup points not set. Activities: games, raffle, karaoke, awards (**no Kris Kringle**).
- The CEOs pay for everything: **never show a budget, cost per person or cost split to staff.**
- Regal Spritz team (8): K, Vivian, Gigi, Bai, Eve, Yany, Esnay, Hya. Llamas Accounting names: not given yet.

## Where things live
| What | Link | Source |
|---|---|---|
| Party plan page (public, view-only for staff) | https://claude.ai/artifact/6Mhpf9CfFKvE7b13rBQach | `projects/christmas-party-2026/index.html` + 2 logos |
| RS OS Home card (RS team votes, once per login) | https://os.regalspritz.com (Home) | `projects/business-os/index.html`: `PARTY`, `partyCard()`, `viewPartyGuest()`, actions `pv-pick` / `pv-send` / `pv-reset` |
| Llamas Accounting card (they vote here; embeddable) | https://os.regalspritz.com/party/card.html | `projects/business-os-app/public/party/card.html` |
| Database functions for votes | — | `projects/business-os-app/supabase/party.sql` |

Embed for Llamas' own dashboard:
```html
<iframe src="https://os.regalspritz.com/party/card.html" width="100%" height="820" style="border:0;border-radius:20px" title="Christmas Party 2026"></iframe>
```

## How voting works
- All votes = RS OS database docs `webmeta/_pv_<id>` `{ name, company, picks: { d20261226|d20261227|d20261229: yes|maybe|no }, at }`.
- RS team: vote on RS OS Home with their login. Submit = tap twice; then final. CEO can reset a vote (× next to the name).
- **Former employees** (team record set inactive): sign in to RS OS with the email code; they see only the party (no operations) and vote through `party_state()` / `party_vote()`.
- Llamas Accounting: vote on the public card by name, once per name (`party_public()` / `party_vote_public()`, max 80).
- K does **not** want votes sent to her. Never route votes through K.
- Leading date + countdown are computed from the votes (target = 12 AM Manila of the leading check-in day).

## Not done yet
1. **Run `supabase/party.sql` once** in Supabase → SQL Editor (paste all, Run). Until then the Llamas card shows no votes and former employees see the normal "not in the team directory" screen. A Dec 17 attempt stopped at the GitHub sign-in page of the Supabase dashboard (Claude can't type passwords).
2. The Claude party page doesn't sync with RS OS votes (artifact pages can't fetch os.regalspritz.com). Its date cards show 0; update it by hand when the date is final.
3. Venue, van quotes / pickup points, final headcount per company, potluck list, prizes, program host.
4. When the date is final: set `PARTY` in RS OS (or leave the vote-based leading date), and update the party page.

## Look and feel (K's choices)
- Evergreen Christmas green base, **Regal Spritz purple + Llamas yellow** accents (not black), realistic twinkling C9 string lights, light snow, countdown flip tiles, fonts Outfit + Plus Jakarta Sans, English copy (professional and friendly), mobile-first with a bottom tab bar.
- Logos: Regal Spritz round seal + Llamas triangle mark in two overlapping white circles, "Hosted by Regal Spritz & Llamas Accounting".

## Republishing the Claude party page from another account
The artifact belongs to K's first Claude account. From the other account either:
- ask K's first account to invite the other email as **Editor** (artifact → Share → type email → Editor → Invite), then edit it there; or
- publish `projects/christmas-party-2026/` as a new artifact (index.html + logo-rs.jpg + logo-llamas-mark.jpg). Its tasks/votes database starts empty: seed `dates/d20261226`, `dates/d20261227`, `dates/d20261229` and the tasks again.
