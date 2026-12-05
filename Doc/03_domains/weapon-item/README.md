# Weapon & Item Domain (Art Id vs Icon)

## Stage 3: Decoupled Pivot Lookup & Art/Icon Separation
- Separates `Art Id` (rendering/mock-up group identifier) and `Icon` (inventory/UI display icon) cleanly across Editor, Gameplay, and Craft.
- Pivot/Anchor IDs (`*_n`) are resolved independently from visual art loading/rendering so art acts as a robust mock-up without blocking or corrupting game logic.
- Target `.js` files: `js/view/blockArt.js`, `js/view/vehicleArt.js`, `js/view/cosmetics.js`, `js/view/artPool.js`, `js/view/render.js`, `js/assets/closedCatalog.js`, `js/session/boot.js`, `js/session/loading.js`.
