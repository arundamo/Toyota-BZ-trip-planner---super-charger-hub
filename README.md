# Toyota bZ Supercharge Hub

Toyota bZ Supercharge Hub is a TypeScript web app for planning EV trips and finding compatible Tesla Superchargers for Toyota bZ models, with route analysis, charging-stop recommendations, and battery telemetry.

## Features

- Plan one-way or round-trip routes between two locations
- Search locations with autocomplete and current-location support
- Real driving routes (OpenRouteService) and real Tesla V3/V4 Superchargers along them (NREL/NLR Alternative Fuels Data Center, US + Canada)
- Clear charging-gap warning when a stretch has no compatible charger in range (the app never invents a charger)
- Filter stations by Plug & Charge, connector type, and charging power
- Tune route assumptions with vehicle selection, state-of-charge targets, trip mode, weather, and cargo load
- View route map, elevation profile, and charging telemetry
- Gemini writes up to 3 short tips from the computed plan (it never changes numbers); deterministic tips are used when Gemini is unavailable

## Tech Stack

- React 19 + TypeScript
- Vite
- Express
- Tailwind CSS
- Google GenAI SDK (`@google/genai`)

## Project Structure

- `src/` — React application, components, utilities, and shared types
- `src/server/corridorService.ts` — backend handlers for route analysis and location services
- `src/server/routingService.ts` — real driving routes (OpenRouteService)
- `src/server/stationService.ts` — real Superchargers along the route (NREL/NLR API)
- `src/utils/routeCalculator.ts` + `src/utils/routeGeometry.ts` — charging plan engine and route geometry
- `server.ts` — Express server bootstrapping API routes and Vite/static hosting
- `tests/` — engine and API tests (`npm test`, no network needed)

## Prerequisites

- Node.js 18+ (recommended: latest LTS)
- npm

## Environment Variables

Copy `.env.example` to `.env` and update values:

- `GEMINI_API_KEY` — Gemini tips (optional; deterministic tips are used without it)
- `NREL_API_KEY` — **required**, real charger locations (https://developer.nlr.gov/signup/)
- `ORS_API_KEY` — **required**, real driving routes (https://openrouteservice.org/dev/#/signup)
- `APP_URL` — app base URL (used by hosting/runtime environments)

In production these are set in Google AI Studio → Settings → Secrets. Never commit real keys.

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

## Build and Run

```bash
npm run build
npm run start
```

## Available Scripts

- `npm run dev` — start Express + Vite middleware development server
- `npm run build` — build frontend and bundle backend server to `dist/server.cjs`
- `npm run start` — run production build
- `npm run lint` — run TypeScript type-check (`tsc --noEmit`)
- `npm test` — run engine and API tests
- `npm run clean` — remove build artifacts

## API Endpoints

- `GET /api/health` (reports whether Gemini, routing and charger data are configured)
- `GET /api/address-lookup?q=<query>`
- `GET /api/reverse-geocode?lat=<lat>&lng=<lng>`
- `POST /api/analyze-route`

## Notes

- Hosting: Google AI Studio → Cloud Run (served by `server.ts`). Deploy loop: push to GitHub → AI Studio Settings → GitHub → pull → redeploy.
- If routing or charger data is unavailable, the app shows an error instead of a plan. It never falls back to straight lines or invented chargers.
- Live stall availability and prices are not shown unless the data source provides them; check the Tesla app before you go.
