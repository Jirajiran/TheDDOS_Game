# Stage 3 — Decoupled Pivot Lookup, Mock-up Art, Art Id vs. Icon & SVG Catalog Rules Record

## 1. Overview & Verified Files
- **Target `.js` Files:** `js/view/blockArt.js`, `js/view/vehicleArt.js`, `js/view/cosmetics.js`, `js/view/artPool.js`, `js/view/render.js`, `js/assets/closedCatalog.js`, `js/session/boot.js`, `js/session/loading.js`
- **Paired Doc References:** `Doc/03_domains/weapon-item/README.md`, `Doc/03_domains/turret/README.md`, `Doc/03_domains/editor/DocEditor.txt`, `Doc/03_domains/editor/README.md`

## 2. Architecture & Implementation Summary
- **Folder & Legacy Prep:** Verified theme folder structure (`Asset/Theme/ColdWar`, `Asset/Theme/ColdeWar`), isolating legacy placeholder paths and removing obsolete loading gates.
- **Theme Folder Resolution & Typo Normalization:** Added helper resolution mapping theme directories and normalizing spelling variants (e.g. `ColdeWar` -> `ColdWar`) without polluting neutral category prefixes (`Weapon_n`, `Block_n`, `Default_Skin_n`).
- **2-Stage Loading & Art Pipeline:** Critical reference structures loaded first, followed by skippable progressive background art loading (`pending` -> `ready` states in `artPool.js`), decoupled Pivot/Anchor lookup (`*_n`), and separation of `Art Id` vs `Icon`.
- **Typo Guard & Orientation:** Normalized common spelling variations (`Gimmick`, `Action`, `Turret`, `Default_Skin_`, `Outfit_`) and standardized base asset orientation to facing down (`Down`).
- **Version Badge:** Updated version overlay to `v1.0.5-DDOS-Stage3`.

## 3. Remaining Checks
- Verify asset loading and rendering correctness across themes.
- Await explicit user confirmation before proceeding to **Stage 4 (Craft Sync, Save/Load/Reload, Pool/Reset Reference & ZIP Pack Import/Export)**.
