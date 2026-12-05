# AI Prerequisites & Combat Pipeline

## Stage 1: Combat Damage & Resist Pipeline
- Primary Layer: Armor / Damage Multiplier Matrix (`getDamageMult`).
- Secondary Layer: Resist % (`clampResistPercent`, presets `0, 10, 25, 50, 80, 99, 200`).
- Target files updated: `js/config.js`, `js/sim/fire.js`, `js/sim/bulletHits.js`, `js/combat/areaTriggers.js`, `js/sim.js`.
