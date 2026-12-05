# AI Stage Engine & Group Spawning

## Stage 2: Staggered Spawn & Group Deployment
- AI general state (`createGeneralState`) and group path preparation (`prepareGroupPathsSequential`, `deployPreparedGroups`) integrate with staggered spawns (`tickPendingSpawns`).
- Ensures unit state, loadout wear, and AI stages (`approach`, `engage`, etc.) initialize correctly without dropping units.
