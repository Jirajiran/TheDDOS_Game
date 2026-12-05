# Unit Domain & Spawning Architecture

## Stage 2: Staggered Spawn & startLoadout Reliability
- Staggered and queued wave spawns (`tickPendingSpawns`, `spawnWave`) ensure correct initialization of units, group partitioning, path preparation, and setup phase readiness before movement/action.
- Unit loadouts (`readLoadoutOrders`, `equipArmorOnUnit`, `equipShieldOnUnit`) maintain full integrity without dropping units or skipping setup phase state.
- Target `.js` files: `js/sim/wave.js`, `js/defs/spawnPolicy.js`, `js/sim.js`, `js/app/playSession.js`, `js/ai/general.js`, `js/ai/local_group_manager.js`.
