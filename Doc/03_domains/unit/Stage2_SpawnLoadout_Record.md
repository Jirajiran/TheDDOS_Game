# Stage 2 — Staggered Spawn & startLoadout Reliability Record

## 1. Overview & Verified Files
- **Target `.js` Files:** `js/sim/wave.js`, `js/defs/spawnPolicy.js`, `js/sim.js`, `js/app/playSession.js`, `js/ai/general.js`, `js/ai/local_group_manager.js`
- **Paired Doc References:** `Doc/03_domains/unit/README.md`, `Doc/03_domains/map-path/README.md`, `Doc/03_domains/ai/01_AI_Stage_Engine.md`

## 2. Architecture & Implementation Summary
- **Folder & Legacy Prep:** Verified spawn/pack/asset folder readiness and isolated legacy spawn routes before wiring.
- **Staggered & Queued Spawning (`wave.js`):**
  - Managed via `spawnWave`, `tickPendingSpawns`, and `timeStart` delays (`due` timestamps on `pendingSpawns`), ensuring units spawn sequentially without dropping entries.
- **Loadout & Initialization Integrity (`startLoadout`):**
  - Units correctly parse archetype starting loadout (`readLoadoutOrders`), equip weapons, ammo states (`createAmmoState`), armor top/vest, and shields before AI activation and movement.
- **Observational Debug & Version Badge:**
  - Integrated `gameDebug.log('SPAWN', ...)` and `gameDebug.log('LOADOUT', ...)`.
  - Updated version overlay to `v1.0.5-DDOS-Stage2`.

## 3. Remaining Checks
- Verify wave timings and loadout persistence across play sessions.
- Await explicit user confirmation before proceeding to **Stage 3 (Decoupled Pivot Lookup, Mock-up Art, Art Id vs. Icon & SVG Catalog Rules)**.
