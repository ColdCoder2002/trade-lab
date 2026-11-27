# Update checklist

NSE, SEBI, the Budget and brokers change their rules. Trade-Lab keeps these values in dated reference data (`effective_from`), so a backtest uses the rate that applied on each trade date. This file lists what has to be checked by hand, when, where, and what to change.

## How reminders reach you
- **Monthly GitHub issue** (`.github/workflows/update-checklist.yml`, 09:00 IST on the 1st): automatic checks plus a checkbox per item below, with the last verified date. It is assigned to the repo owner, so GitHub sends an email and an app notification. Run it any time from the Actions tab ("Run workflow").
- **`/system` page**: "Last checked against the source" shows how many days ago each item was verified; amber once it is overdue (broker and statutory charges: after 30 days).
- Telegram copy of the monthly issue: Phase 3.

## Automatic checks (in the issue)
| Check | Fails when |
|---|---|
| Holiday calendar | the list does not cover this year, or next year from November on (CI also fails a month before it runs out) |
| Database size | less than 200 MB of Neon's 500 MB is free |
| Reference data checked recently | any item below is past its limit |
| Nifty 50 weights | older than 200 days |
| Daily candle sync | no sync in the last 5 days (it needs the owner's Angel login that day) |

## Items
After checking a source, **set its date in `backend/reference/verified.py`** (even if nothing changed). When a rate changes, **add a new dated entry; never edit an old one**, so past backtests keep their old rates. Each change is a small commit with its test.

| What | When | Where to check | Code | Request to make |
|---|---|---|---|---|
| Broker charges (Angel One, Zerodha, Groww, others) | monthly (limit 30 days) | each broker's pricing / charges page | `backend/reference/brokers.py` | "Zerodha delivery brokerage is now ₹X from DD MMM YYYY: add it to the broker profile" |
| Statutory charges: STT, stamp duty, NSE transaction fee, SEBI fee, GST, DP charge | monthly (30 days); big changes come with the Budget or an NSE / SEBI circular | NSE circulars, SEBI press releases, broker charge pages | `backend/reference/charges.py` (+ DP in `brokers.py`) | "STT on delivery sell is X% from DD MMM YYYY: add a dated entry" |
| Income tax: STCG, LTCG, exemption, cess, carry-forward | Budget on 1 Feb; confirm in April (Finance Act) (120 days) | Budget speech, Finance Act | `backend/reference/tax.py` | "From DD MMM YYYY STCG is X% and the LTCG exemption ₹Y: add dated rates" |
| NSE holiday calendar | December, when NSE publishes next year (120 days) | NSE circular "Trading holidays for YYYY" | `backend/services/holidays.py` + `lib/nse-holidays.json` (a test keeps them equal) | "Add NSE holidays for YYYY: dates ..." |
| Special sessions (Muhurat, Saturday sessions) | when announced | NSE circulars | `backend/reference/session.py` | "Muhurat session on DD MMM YYYY, HH:MM-HH:MM" |
| Index member lists (incl. Nifty Total Market for industries, Nifty India Defence / bank lists for theme sectors) + Nifty 50 weights | after rebalancing in March and September (200 days) | niftyindices.com (index CSVs, factsheet weights) | `data/indices/*.csv`, `backend/services/weights.py` | "Refresh index lists and Nifty 50 weights from the latest niftyindices files" |
| MTF rates (interest a day, pledge fee, leverage cap, eligibility rule) | when Angel One changes its MTF page | angelone.in/margin-trading-facility | `backend/reference/paper.py` (`MTF_*`) | "Angel One changed MTF interest / pledge / leverage to ..." |
| Corporate actions (splits, bonuses Angel did not adjust) | when a backtest shows a "possible split" note (60 days) | NSE corporate actions page | `backend/reference/corporate_actions.py` | "SYMBOL had a 1:5 split on DD MMM YYYY that the data does not adjust: add it" |
| Angel SmartAPI changes | every two months, or when something breaks (60 days) | SmartAPI forum and docs | `backend/integrations/angel.py` | "Angel changed endpoint / field X: update the client" |
| Free-tier limits: Vercel Hobby, Neon, GitHub Actions | quarterly (90 days) | Vercel, Neon and GitHub pricing pages | `docs/PLAN.md` (stack), `backend/services/storage.py` (500 MB / keep 200 MB) | "Neon free storage is now X MB: update the storage guard" |
| Instrument master (symbols, renames, new listings) | automatic, monthly (`instruments.yml`) | none | `backend/services/instruments.py` | only if the job fails |

## Other reminders
- GitHub turns off scheduled workflows after 60 days without a commit; make a small commit if the repo has been quiet.
- Enable 2FA on GitHub and Vercel (secrets live there).
