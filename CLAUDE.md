# EV Charge Stops — notes for Claude Code

Live at https://evchargestops.com. It's a trip planner for Toyota bZ owners charging at Tesla Superchargers (NACS).

## How this project runs
- **Hosting:** Google AI Studio → Cloud Run, served by `server.ts` (Express + Vite). `vercel.json` and `api/` are leftovers; don't edit them (ticket P1-01 deletes them).
- **Deploy loop:** develop + test locally → push to GitHub `main` → in AI Studio, Settings → GitHub → **pull** → redeploy. Don't edit in AI Studio while a local change is in flight.
- **Secrets:** AI Studio Settings → Secrets in production; `.env` locally (git-ignored). `.env.example` holds placeholders only. **Never commit a real key.** Keys: `GEMINI_API_KEY`, `NREL_API_KEY`, `ORS_API_KEY`, optional `GOOGLE_MAPS_API_KEY`.
- **Commands:** `npm run dev` (port 3000), `npm run lint` (tsc), `npm run build`.

## Product rules (non-negotiable)
1. **Never invent a charger.** Every station must come from real data (NREL/NLR AFDC). If there's a gap, show a gap warning.
2. **Never show fake live data** (available stalls, busy status, prices) unless it came from a real source, and label the source.
3. **Distances come from a real driving route**, not straight lines.
4. The AI (Gemini) only writes tips from computed facts; it must never change or invent numbers.
5. NREL moved to **developer.nlr.gov**. Use that domain, and pass `country=all` so Canadian stations come back.

## Where things are
- `src/utils/routeCalculator.ts`: charging plan engine (SoC, charge curve, stops)
- `src/server/corridorService.ts`: API handlers (`/api/analyze-route`, address lookup, reverse geocode, elevation)
- `src/data/toyotaModels.ts`: vehicle specs
- `src/App.tsx`: main client; it also computes the plan client-side

## Work tickets
Tickets live in `docs/tickets/`. Do one ticket at a time, meet its acceptance criteria and test cases, and keep `npm run lint` green. The product roadmap is kept in the claude.ai Project "EvChargeStop App" (product/assessment-and-roadmap.md).
