# Progress

| Phase | Status |
|---|---|
| Planning | ✅ Done (2026-11-23) |
| 0 Demo (single stock, deployed) | ⏳ Next |
| 1 Foundation + Data | — |
| 2 Backtesting | — |
| 3 Paper trading | — |
| 4 Hardening + Patterns | — |
| 5 F&O | — |

## Environment (owner PC)
- Node 22.19 ✅, Git 2.51 ✅, winget ✅
- Python 3.12.10 ✅, pip 25.0.1 ✅, GitHub CLI 2.105 ✅, Vercel CLI 66.6 ✅ (installed 2026-11-23)
- `gh` logged in as GitHub user `ColdCoder2002` (scopes: repo, workflow) ✅
- `vercel` logged in as `coldcoder2002` ✅
- Angel: MPIN reset ✅, TOTP enabled (owner saved the secret offline) ✅
- Setup complete 2026-11-23

## Accounts / config decided
- Vercel project name: `trade-lab-nse` → https://trade-lab-nse.vercel.app (subdomain was free on 2026-11-23)
- SmartAPI app "Trade-Lab" (Trading API) created; redirect URL `https://trade-lab-nse.vercel.app/api/auth/callback` (Angel rejects localhost). Static IP set to the owner's current mobile IP (it doesn't matter for data APIs; IP can be changed once a week).
- No secret key was shown; Trading API login needs only the API key + client code + MPIN + TOTP.

## Pending reminders
- Owner to enable 2FA on GitHub + Vercel (deferred by the owner; remind before Phase 4 hardening).

## Security notes
- Credentials go only in `.env` (local), Vercel env or GitHub Secrets.
