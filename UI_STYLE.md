# THE DDOS — UI Style Guide (window frames, icon-first)

Researched principles: game HUD should keep a small always-visible core in fixed
positions, surface the rest on demand, give instant feedback (~0.1s), never rely
on color alone, and use one visual language everywhere. Icons lead; text only
where it earns its place. Sources: NN/g (recognition vs recall), Wandr HUD
guide, Justinmind game UI guide.

## Frame / panel ("window" style)
- Sharp corners (`border-radius: 0`), thick bevelled border 2px `#7a211a`.
- Bevel: `inset 1px 1px 0 rgba(255,190,120,.35)` top-left light,
  `inset -1px -1px 0 rgba(0,0,0,.75)` bottom-right dark, `0 0 0 1px #000` outer.
- Panel fill: `linear-gradient(180deg, #40100c, #1c0505 55%, #120303)` (dark red → near-black).
- Title bars (`.shell-header`, `.shell-settings-title`, `.hud-dom__modal-head`):
  `linear-gradient(90deg, #8c1d12, #4a0f08)`.

## Buttons — icon-only, red base → gold hover
- Default: `linear-gradient(180deg, #4a1710, #220806)`, text/icon `#ffd9a8`.
- Hover: `linear-gradient(180deg, #ffcf4d, #e8a313)`, border `#ffe08a`,
  glow `0 0 10px rgba(255,180,40,.55)`.
- Active/pressed: `linear-gradient(180deg, #c47d0a, #8a5606)`.
- Implemented as appended override blocks at the end of `css/menu-shell.css`
  (menu) and `css/main.css` (HUD), prefixed `#menu-shell-root` /
  `#player-ui-mount` for specificity. Per-button color classes
  (`.is-blue/.is-grey/.is-gold`) are unified to the same base.

## Icon-first rule
- Static-label buttons carry `data-icon="<emoji>"` (+ `aria-label`/`title`);
  CSS hides the text node (`font-size: 0`) and shows `::before { content: attr(data-icon) }`.
  The text node stays in HTML for a11y and any JS that reads it.
- Icons are the existing emoji set (already used for items) — no new artwork.
- **Keep text** (no `data-icon`) on buttons whose label JS rewrites at runtime:
  audio state (`AUDIO`/`MUTE`), upgrade state (`WORKING…`/`TAKE RESULT`),
  generator counts (`WOOD ×3`), skill cooldowns. Those are the "text in a few
  places" — numbers and live state.
- Text also stays for: player name input, room hash, chat, HP/ammo/wave/clock
  numbers, log/objective prose (in panels, off the fighting HUD).

## Stage
- `#app` is a fixed 1280×720 box on the game page, absolutely centred;
  `fitStage()` (js/main.js) translates it by half its scaled size and scales
  it down to fit the window (origin 0 0). Do NOT size `#app` from the
  viewport, and do NOT rely on grid/flex centring for it (an oversized item
  start-aligns and clips) — the 1280×720 HUD mount and the canvas must share
  one coordinate space. (`--stage-*` vars remain for editor.html only.)

## HUD skin (authored SVG)
- HUD + Menu UI reverted to the deployed snapshot (`415a4ef` FixDoc, same
  as theddos.netlify.app): `PlayerUIGamePlay.svg` / `MainMenu.svg` mount
  via `js/ui/svgDom.js` + `js/ui/play/*` / `js/ui/menu/*`. Edit art in
  Animate only — no HTML conversion, no DOM overlay.
- The DOM-era HUD (static `#hud-dom`, `hudSkin.js` pinning) was removed;
  its files are backed up in /tmp/ddos-ui-backup-415/. Game systems
  (sim, net/server, session boot/skip) were NOT reverted.
- `#app` stays fixed 1280×720 scaled by `fitStage()` in js/main.js —
  the only CSS adaptation carried over from the DOM era.

## Placement (fixed every match — players learn positions)
- Top-left: wave, clock, day bar, objective.
- Top-right: toolbar (craft/chat/settings/audio icons).
- Bottom-left: HP + Base bars, gun, ammo.
- Bottom-center: hotbar 12 slots (icon + count + key number).
- Bottom-right: chat. Center: modals only when open.

## Recovery
Zaemit can overwrite `css/main.css` with junk on save. Restore with:
`git checkout HEAD -- css/main.css css/menu-shell.css` then re-append the
"THE DDOS window style" blocks (they are also the last section of each file).
