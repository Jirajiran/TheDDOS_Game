# Debug Class & Observability Record

## 1. Overview
- **Source File:** `js/debug/debugClass.js`
- **Purpose:** Provide a centralized, togglable observational debug logging and snapshot system (`GameDebugSystem` / `gameDebug`) across Combat, AI, Spawn, Loadout, Editor, and Pack domains.
- **Observational Safety:** Strictly read-only event recording. Never mutates gameplay state, HP, damage multipliers, positions, or pool structures.

## 2. Categories & Ring Buffers
- `COMBAT`: Damage pipeline, armor multiplier evaluations, bullet hits.
- `AI`: Blackboard updates, goal scoring, stage transitions (`GoalToStage`).
- `SPAWN`: Staggered wave spawns, placement seeds.
- `LOADOUT`: Start loadout validation and inventory sync.
- `EDITOR`: Map creation, template loading (`nope` vs JSON), tool states.
- `PACK`: Pack manifest reading, unit/vehicle/block art pool building.

## 3. API Contract
- `gameDebug.enabled = true / false`: Toggle logging.
- `gameDebug.log(category, eventName, payload)`: Record telemetry observation.
- `gameDebug.getSnapshot(category)`: Retrieve structured JSON-safe telemetry array for AI diagnostics.
- `gameDebug.clear(category)`: Reset ring buffer entries.
