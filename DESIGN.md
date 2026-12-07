# DESIGN.md — TheDDOS (Editor + Game UI)

> The shared source of interface values. Read this whole file before UI work.
> Use values by role/token name. Add a missing role here and in code tokens together.
> Do not introduce undocumented interface values.
>
> Product: HTML5 / Vanilla JS / CSS / SVG top-down tactical survival + built-in Map Editor.
> Surfaces: localhost browser testing; future desktop `.exe` packaging.
> Primary skill workflow: **better-design** (Inspect → Define → Build → Verify → Report).
> Reflow / hit-area checks: **ui-ux-pro-max** (wrapping, zoom/clipping, pre-delivery only).

Updated: 2026-12-07

## Direction

- **Concept:** Tactical Red + Obsidian Dark + Classic Sharp Bevel — WC3/RTS tool density, military terminal chrome, zero soft UI fluff.
- **Qualities:** dense, precise, sharp, high-contrast accent on dark panels, content-fit forms, measurable hit targets.
- **Avoid:** React / Tailwind / Bootstrap / any CSS framework; purple-glow SaaS; cream+serif marketing; rounded pill dashboards; inventing Asset SVG; dead controls for unimplemented systems.
- **Motion:** short press/inset bevel feedback; no decorative parallax; Live Preview pan/zoom only inside the square stage.
- **Signature details:** `#FF2F14` accent borders/headers; 0px radii; raised/inset `.ui-bevel`; map-style 64px preview grid.

## Hard locks (non-negotiable)

| Lock | Rule |
| --- | --- |
| Stack | Vanilla HTML5 + Vanilla CSS + Vanilla JS + inline SVG only. Never introduce React, Vue, Svelte, Tailwind, Bootstrap, or external CSS frameworks. |
| Assets | Never edit, rename, or restructure any `.svg` under `Asset/`. Visual / pivot / plate / tint fixes happen in JS/CSS only. |
| Theme | Tactical Red `#FF2F14` + Obsidian `#0a0d10` / `#121519` + classic sharp bevel (`--theme-radius: 0px`). |
| Dead UI | Do not render controls for unimplemented features (e.g. Fog of War / Shared Vision) until the sim contract exists. |
| Workflow | Every UI task: Inspect sibling styles → Define selectors/files → Build minimal scoped edits → Verify geometry/hit areas/zoom/reflow/siblings → Report files + checks. |

## Code tokens

| Platform | File | Naming |
| --- | --- | --- |
| Web (shared) | `css/main.css` `:root` | `--ui-*`, `--theme-*` |
| Web (Editor) | `css/editor.css` | `.editor-*` selectors; prefer tokens over raw hex |
| Markup | `editor.html`, game shells | semantic ids `#editor-*` |
| Behavior | `js/editor/*.js` | DOM classes must match DESIGN selectors |

Units: CSS `px` (UI chrome). World/grid: L3 `64` (see Blueprint Set A).

### Canonical token map

| Role | Token | Value | Usage |
| --- | --- | --- | --- |
| canvas | `--ui-bg-base` | `#0a0d10` | page / map chrome |
| surface | `--ui-bg-panel` | `#121519` | panels, cards, windows |
| tray | `--ui-bg-tray` | `#161a1f` | trays, dropdowns |
| text | `--ui-text` / `--theme-text-primary` | `#f0e6d6` | primary copy |
| text-muted | `--ui-text-muted` | `#9aa3ad` | hints, captions |
| border / bevel light | `--ui-bevel-light` / `--theme-border-color` | `#3a424c` | panel edges |
| bevel dark | `--ui-bevel-dark` | `#050607` | inset bevel edge |
| action / accent | `--ui-accent` / `--theme-accent-color` | `#ff2f14` | active tabs, modal headers, selection borders |
| on-action | (literal) | `#0a0d10` | text/icons on solid accent fills |
| danger | `--ui-danger` | `#ff2f14` | destructive confirms |
| radius | `--theme-radius` | `0px` | all chrome (no pill cards unless explicitly requested) |

## Fonts

| Role | Family | Fallback | Weights | Loading | Notes |
| --- | --- | --- | --- | --- | --- |
| UI / text | Trebuchet MS | Segoe UI, Tahoma, sans-serif | 400, 600, 700 | system | Editor + HUD; no Inter/Roboto/Arial as design default |
| Mono / numerals | inherit UI | ui-monospace optional | 400 | system | tabular where comparing HP/scores |

No webfont CDN dependency for Editor chrome.

## Type scale

| Role | Token / class | Size | Line height | Weight | Usage |
| --- | --- | --- | --- | --- | --- |
| h1 / map title | `#editor-title`, `.editor-create-title` | 14–18px | 1.2 | 600–700 | menubar / create |
| section | `.editor-section-title` | ~12–13px | 1.2 | 700 | Settings spine headers |
| body | base | 16px | 1.4 | 400 | forms |
| label | `.editor-field > span`, create labels | 11–13px | 1.2 | 500–600 | field captions |
| caption / note | `.editor-note`, `.editor-ai-sublabel` | 11–12px | 1.35 | 400–600 | muted helpers |
| badge | `.editor-dirty-badge` | 10px | 1.4 | 700 | UNSAVED |

## Color

Editor is **dark-only** for tool chrome (no light theme required for Map Editor).

Measured contrast pairs (targets):

| Pair | Theme | Ratio | Requirement |
| --- | --- | --- | --- |
| text `#f0e6d6` / canvas `#0a0d10` | dark | ≥ 4.5 | body text |
| on-action `#0a0d10` / accent `#ff2f14` | dark | ≥ 4.5 | selected tabs, primary fills |
| accent `#ff2f14` / canvas `#0a0d10` | dark | ≥ 3 | non-text borders / focus |

State never relies on color alone (pair with bevel inset, `aria-pressed`, text).

## Spacing

Scale: `0, 4, 6, 8, 10, 12, 14, 16, 24`. Prefer `8 / 10 / 12 / 14` for form gaps.

- Within a group (label/control): `4–8`
- Between fields: `10px 14px` (see `.editor-fields`, Settings flex wrap)
- Between sections: divider + `8–12`
- Container padding: preview body `12px`; panels `10–16`
- Siblings of one kind share one gap; no hand `margin-left` indentation for nested groups

## Alignment and keylines

- Settings / Rules forms: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 14px`
- Full-width blocks use `.is-full-row` (`flex: 1 0 100%` / equivalent)
- Mixed-width rows (Teams, Spawns, Forces): **never** `grid-template-columns: 1fr 1fr` — use `.editor-team-row` / flex-wrap with explicit `flex` tracks
- Sub-groups (`GOALS`, `BEHAVIOR FLAGS`, loot lists): full row via `.is-full-row`, `.editor-ai-goals`, `.editor-ai-checks { grid-column: 1 / -1 }`, or `flex: 1 0 100%`
- Live Preview: controls bar above square; square stays `aspect-ratio: 1 / 1`

## Radii

| Role | Token | Value | Usage |
| --- | --- | --- | --- |
| control | `--theme-radius` | `0px` | buttons, fields, panels |
| container | `--theme-radius` | `0px` | windows, trays |
| overlay | `0px` | dialogs, tooltips, stats popover |
| pill | **forbidden** by default | — | only if user explicitly requests |

## Borders and depth

- Hairline: `1px` `--ui-bevel-light` / accent `#ff2f14` for selected/focus/window chrome
- Classic bevel: `.ui-bevel` — light top/left, dark bottom/right; invert on `:active` / `.is-active`
- Overlays: `#editor-tooltip-popover`, `#editor-preview-stats-popover` — `1px solid #ff2f14`, bg `#0a0d10`, `border-radius: 0`, `z-index: 9999`

## Icons

- Source: theme `UI_Catalog.svg` / `Icon_Catalog.svg` via JS bake — **do not edit Asset SVG**
- Editor chrome close glyphs: small inline SVG paths in HTML/JS (allowed)
- Slot icons: `iconId` → `Icon_*` → `Icon_Catalog.svg` + `Icon_Red_*` plate bounds

## Components

### Button

| Size | Height | Notes |
| --- | --- | --- |
| dense | ~28–32px | `.editor-preview-zoom-btn`, rail tools |
| default | inherits padding `8px 10–12px` | Settings / menubar |
| primary accent | fill `#ff2f14`, text `#0a0d10` | selected mode tabs, Test Play accents |

Variants: default bevel, dark (`.editor-btn-dark`), danger (`.is-delete-record`), ghost (rare).
States: default, hover, active/pressed (inset bevel), disabled (`opacity ~0.65`), focus-visible (accent outline).

### Input / Select

- Text/number/select: bg `#0e1116`, border `#5c6774`, padding `8px 10px`
- **Color swatch (locked):** `input[type='color']` → fixed **`36px × 32px`**, never `width: 100%`
- Checkboxes: `label.is-check` / `.editor-ai-check` → `display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;`

### Locked selectors (Editor chrome)

| Concern | Selector(s) | Rule |
| --- | --- | --- |
| Square preview | `.editor-live-preview-square` | `aspect-ratio: 1 / 1; width: 100%; max-height: 100%; flex: 0 0 auto; overflow: hidden; position: relative; z-index: 1` |
| Preview stage | `.editor-preview-zoom-stage` | pan/zoom transforms only; never cover controls bar |
| Controls bar | `.editor-preview-controls-bar` | `position: relative; z-index: 10; pointer-events: auto` |
| Host / Hold | `.editor-preview-host-wrap`, `.editor-preview-hold-wrap`, nested `select` | `pointer-events: auto`; clicks must not start pan |
| Stats popover | `#editor-preview-stats-popover` / `.editor-preview-stats-popover` | fixed, `#ff2f14` border, `#0a0d10` fill, clamp to viewport |
| Team rows | `.editor-team-row` | flex-wrap + explicit flex; no equal `1fr 1fr` |
| Force cards | `.editor-force-cards` | `display: flex; flex-wrap: wrap; gap: 12px` |
| Settings wrap | `.editor-work[data-mode='objects\|rules'] .editor-settings`, `.editor-fields:not(.editor-list-grid)` | flex-wrap content-fit |
| Full-row blocks | `.is-full-row`, `.editor-ai-panel`, `.editor-ai-goals`, `.editor-list-grid` | own row; no side-float beside prior field |
| Checkbox rows | `.editor-settings label.is-check`, `.editor-ai-check` | inline-flex + nowrap |
| Color picker | `.editor-settings input[type='color']` | **36×32** compact swatch |
| Tooltip | `#editor-tooltip-popover` / `.editor-tooltip-popover` | same Tactical Red shell as stats |

## Layout (Editor)

- Shell: `#editor-work` modes Map / Objects / Rules
- Objects workspace: ~`20 | 60 | 20` with splitters (`.editor-objects-workspace`)
- Live Preview column: flex column — controls → **1:1 square** → notes (no squashed strip)
- Single-scroll: `.editor-settings` scrolls; nested `.editor-ai-panel` / `.editor-list-grid` → `overflow: visible; max-height: none`
- Breakpoints: desktop-first tool UI; keep usable ≥ ~1280×720 for Editor

## Motion

| Role | Guidance |
| --- | --- |
| press | bevel inset / bg shift ≤ ~120ms |
| preview pan/zoom | CSS vars `--preview-pan-x/y`, `--preview-zoom` on stage only |
| reduced motion | keep press feedback without large transforms |

## Voice and copy

- Tone: terse tool UI (WC3-like). Buttons name actions: `Apply`, `Duplicate`, `Delete`, `Test Play`.
- Prefer English UI labels in Editor chrome (existing codebase).
- Avoid filler (“manage your…”, “simply…”) and duplicate section narration.
- Unimplemented systems: omit the control entirely (no disabled tease).

## Mandatory workflow (every UI task)

1. **Inspect** — Read `DESIGN.md`, sibling selectors in `css/editor.css` / `css/main.css`, and nearby `js/editor/*` that emit the DOM.
2. **Define** — List affected selectors, files, states (hover/focus/disabled), and acceptance checks.
3. **Build** — Minimal scoped Vanilla CSS/JS only; no Asset SVG edits; no new frameworks.
4. **Verify** (ui-ux-pro-max style) — layout geometry; wrapping; color swatch size; checkbox alignment; full-row subgroups; Live Preview 1:1 + control hit areas under zoom; no sibling panel regression; no dead UI.
5. **Report** — Exact files changed + what was verified (and what was not).

## Prohibited in this project

- React / Tailwind / Bootstrap / CSS-in-JS frameworks / component libraries
- Editing `Asset/**/*.svg`
- `border-radius` pills / soft cards as default chrome
- `grid-template-columns: 1fr 1fr` on mixed Team/Spawn/Force control rows
- Stretching `input[type='color']` to full row width
- Nested vertical scroll inside Settings AI / list grids
- Rendering Fog of War / Shared Vision / other unimplemented feature controls
- Generic AI “purple glow SaaS” restyles that fight Tactical Red + Obsidian

## Discrepancies and exceptions

| Rule | Scope | Reason | Source |
| --- | --- | --- | --- |
| Color swatch should be 36×32 | `.editor-settings input[type='color']` currently `width: 100%; height: 2.4rem` | Legacy stretch — next UI pass must shrink to locked size | Inspect 2026-12-07 |
| Shared Vision checkbox still rendered | `js/editor/panels.js` Forces card | Feature not sim-complete — hide/remove on next Forces UI pass per Dead UI lock | Inspect 2026-12-07 |
| Occasional `border-radius: 2px` on menu items | `.editor-menu-dropdown button` | Minor legacy; do not spread; prefer `0` on new chrome | `css/editor.css` |
| Gameplay HUD may reuse tokens | `css/main.css` | Same Tactical Red system; Editor rules still apply when touching shared tokens | shared `:root` |

## File map (Editor UI)

| Path | Role |
| --- | --- |
| `DESIGN.md` | This governance source |
| `.cursor/rules/theddos-editor-ui.mdc` | Always-on agent rule for Editor UI |
| `editor.html` | Editor shell markup |
| `css/main.css` | Shared tokens + `.ui-bevel` |
| `css/editor.css` | Editor layout / forms / preview |
| `js/editor/panels.js` | Settings / Rules / Live Preview DOM |
| `js/editor/recordForm.js` / `sheetForm.js` | Field rendering |
| `js/editor/uiDialog.js` / `uiTooltip.js` | Overlays |
| `Doc/01_blueprint/LIVING_STATE.md` | Delivery status after large UI rounds |
