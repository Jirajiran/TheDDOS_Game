# Turret & Anchor Architecture

## Stage 3: Decoupled Pivot & Anchor Resolution (`*_n`)
- Turret and block anchors (`*_n`) resolve independently from SVG art assets (`BlockArt.svg`, `VehicleArt.svg`, `ItemHold.svg`).
- Visual art acts as a decoupled mock-up layer ensuring logic, collision, and firing anchors remain robust even during asynchronous asset loading.
