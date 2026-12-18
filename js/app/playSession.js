import {
  makeCastSkillAction,
  makeInteractAction,
  makeSelectHotbarAction,
  makeTakeBaseAction,
  makeTakeFactoryAction,
  makeTakeGenAction,
} from '../player/actions.js';
import { GAME_PACK, getWeaponDef } from '../config.js';
import { panCamera } from '../view/camera.js';
import { tickNightBlend } from '../view/dayCycle.js';
import { tickAmbience } from '../audio/sfx.js';
import { hostBuildSnapshot, hostIngestActions } from '../session/host.js';
import {
  countItem,
  getActiveSlot,
  isWeaponSlot,
} from '../player/inventory.js';
import {
  blockHasGenSkill,
  blockHasUpgradeSkill,
  findInteractTarget,
  findNearbyBackpackDrop,
  getEquippedBackpackTier,
  getPlayerUnit,
  tickMatch,
  tryUnequipBackpackToDrop,
  updatePlaceGhost,
} from '../sim.js';
import { SkillPhase } from '../combat/skills.js';
import { formatAmmoHud } from '../combat/weapons.js';

/**
 * Play frame: poll input, send the same actions into the sim, refresh the HUD.
 * The hub owns screen changes and the animation loop.
 */
// Segment timing for the F3 HUD — the sim breakdown (timed() in sim.js)
// only covers tickMatch; the untimed wrapper work (input poll, panels,
// hotbar, HUD DOM sync, autosave) was where ms hid. Same flag/drop-in
// pattern: accumulated counters consumed by paintPerfDebug.
function segTimed(match, name, fn) {
  if (!match || !match._perfBreakdownOn) {
    fn();
    return;
  }
  const t0 = performance.now();
  fn();
  const ms = performance.now() - t0;
  const b = match._perfBreakdown || (match._perfBreakdown = Object.create(null));
  const e = b[name] || (b[name] = { ms: 0, n: 0 });
  e.ms += ms;
  e.n += 1;
}

export function createPlaySession(hub) {
  /** Live room connection (null when Alone / offline). */
  function onlineConnection() {
    const ui = hub.mainMenuUi;
    if (!ui || typeof ui.getRoomConnection !== 'function') return null;
    const conn = ui.getRoomConnection();
    return conn && conn.online ? conn : null;
  }

  function inventoryFingerprint(inv) {
    const { state } = hub;
    if (!inv) return '';
    let s = `${state.match && state.match.equippedBackpackId}|`;
    for (let i = 0; i < inv.length; i++) {
      const slot = inv[i];
      s += `${slot.itemId || ''}:${slot.count}:${slot.ammoInMag || 0}:${slot.mags || 0}|`;
    }
    return s;
  }

  function blockHasConfiguredOutputs(match, block) {
    if (!block) return false;
    // Base storage feed (inherent BaseBlock generators) counts as outputs.
    if (block.generatorList && block.generatorList.length) {
      for (let i = 0; i < block.generatorList.length; i++) {
        if (block.generatorList[i] && block.generatorList[i].itemId) return true;
      }
    }
    // Panels follow attached work skills only — record kind/flags never do.
    return blockHasGenSkill(match, block);
  }

  function syncInteractiveUi(match) {
    const { state, playerUi } = hub;
    if (!playerUi || !playerUi.isReady()) return;
    const player = getPlayerUnit(match);
    if (!player) {
      playerUi.setInteractiveVisible(false);
      return;
    }
    const best = findInteractTarget(match, player);
    // Gen / Base: only when outputs are configured — not merely because it is a Base.
    const nearGenOrBase = !!(best && blockHasConfiguredOutputs(match, best));
    const nearFactory = !!(best && blockHasUpgradeSkill(match, best));
    playerUi.setInteractiveVisible(nearGenOrBase || nearFactory);

    if (playerUi.isGenOpen && playerUi.isGenOpen() && !nearGenOrBase) {
      playerUi.setGenOpen(false);
      if (state.panels) state.panels.close();
    }
    if (playerUi.isUpgradeOpen && playerUi.isUpgradeOpen() && !nearFactory) {
      playerUi.setUpgradeOpen(false);
      if (state.panels) state.panels.close();
    }
  }

  function handleCraftOrBackpackF(polled, match, dt) {
    const { state, playerUi } = hub;
    const fDown = !!(state.input && state.input.keys && state.input.keys.KeyF);
    const craftOpen = state.panels && state.panels.getOpenKind() === 'craft';
    const settingOpen = playerUi && playerUi.isSettingOpen();

    if (!fDown || craftOpen || settingOpen) {
      state.fHoldAcc = 0;
    } else if (match.equippedBackpackId && !findNearbyBackpackDrop(match)) {
      state.fHoldAcc += dt;
      if (state.fHoldAcc >= 3) {
        state.fHoldAcc = 0;
        tryUnequipBackpackToDrop(match);
        hub.refreshHotbar();
        return;
      }
    } else {
      state.fHoldAcc = 0;
    }

    if (!polled.craftTogglePressed) return;
    if (settingOpen) return;
    hub.dispatchUi('craftToggle');
  }

  function updateHud(match) {
    const { state, playerUi } = hub;
    // HUD text/state changes at human timescale — running the full DOM sync
    // at 30Hz made layout thrash show up as update spikes (the breakdown
    // rows stayed tiny while update read 6ms+). Half rate (15Hz) keeps HP
    // tween and labels indistinguishable, at half the DOM cost.
    state._hudTick = (state._hudTick | 0) + 1;
    if (state._hudTick & 1) return;
    const player = getPlayerUnit(match);
    let gunName = 'EMPTY';
    let ammoLine = 'AMMO : —';
    const slot = getActiveSlot(match.inventory, match.activeHotbar);
    if (isWeaponSlot(slot)) {
      const wdef = getWeaponDef(slot.weaponId || slot.itemId);
      const reserve =
        wdef && wdef.ammoTypeId
          ? countItem(match.inventory, wdef.ammoTypeId)
          : null;
      gunName = slot.label || slot.itemId;
      ammoLine = `AMMO : ${formatAmmoHud(slot, wdef, reserve)}`;
    } else if (slot && slot.itemId) {
      gunName = slot.label || slot.itemId;
      ammoLine = `×${slot.count}`;
    }
    hub.syncDebugHudButtons(match);

    if (playerUi && playerUi.isReady()) {
      const skills = [];
      // Sheet only — empty list hides Skill_Show (no pack invent).
      const skillIds =
        player && Array.isArray(player.skillIds) ? player.skillIds : [];
      for (let si = 0; si < skillIds.length; si++) {
        const sid = skillIds[si];
        const rt = player && player.skills ? player.skills[sid] : null;
        const cd =
          rt && rt.phase === SkillPhase.COOLDOWN
            ? rt.cooldownTimer || 0
            : rt && rt.phase === SkillPhase.ACTIVE
              ? rt.activeTimer || 0
              : 0;
        skills.push({ id: sid, cooldownSec: cd });
      }
      const effects = Array.isArray(match.playerEffects)
        ? match.playerEffects
        : player && Array.isArray(player.effects)
          ? player.effects
          : [];
      playerUi.syncHud({
        waveIndex: match.waveIndex || 0,
        waveActive: !!(match.waveActive && match.enemiesAlive > 0),
        baseHp: match.base ? match.base.hp : 0,
        baseMaxHp: match.base ? match.base.maxHp : 0,
        baseAlive: !!(match.base && match.base.alive),
        playerHp: player ? player.hp : 0,
        playerMaxHp: player ? player.maxHp : 1,
        gunName,
        ammoLine,
        hasWeapon: isWeaponSlot(slot),
        ammoInMag: isWeaponSlot(slot) ? (slot.ammoInMag != null ? slot.ammoInMag : 0) : null,
        simTimeSec: match.simTime != null ? match.simTime : match.time || 0,
        dayConfig: match.dayConfig || null,
        enemiesPresent: (match.enemiesAlive || 0) > 0,
        slots: match.inventory || [],
        activeHotbar: match.activeHotbar || 0,
        wornArmorSlot: match.wornArmorVestSlot != null
          ? match.wornArmorVestSlot
          : match.wornArmorSlot != null
            ? match.wornArmorSlot
            : -1,
        wornArmorTopSlot:
          match.wornArmorTopSlot != null ? match.wornArmorTopSlot : -1,
        wornArmorVestSlot: match.wornArmorVestSlot != null
          ? match.wornArmorVestSlot
          : match.wornArmorSlot != null
            ? match.wornArmorSlot
            : -1,
        wornShieldSlot: match.wornShieldSlot != null ? match.wornShieldSlot : -1,
        backpackTier: getEquippedBackpackTier(match),
        skills,
        effects,
        interactPrompt: match.interactPrompt || '',
        factoryNotice:
          match.factoryNotice &&
          (match.simTime || 0) < match.factoryNotice.until
            ? match.factoryNotice.lines
            : null,
        dt: state._hudDt || 1 / 60,
      });
      if (playerUi.syncUpgrade) playerUi.syncUpgrade(match);
    }
  }

  function updatePlaying(dt) {
    const { state, canvas, playerUi } = hub;
    const match = state.match;
    if (!match) return;
    state._hudDt = dt;
    tickNightBlend(match, dt);
    tickAmbience(match.nightBlend || 0);

    try {
      state.autosaveAcc += dt;
      segTimed(match, 'autosave', () => hub.tryAutosave(false));

      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      const playerId = match.playerUnitId >= 0 ? match.playerUnitId : 0;
      const anchor = getPlayerUnit(match);
      if (anchor && state.input.setAimAnchor) {
        state.input.setAimAnchor(anchor.x, anchor.y);
      }
      const playerUnit =
        match.pools && match.pools.units
          ? match.pools.units[playerId]
          : null;
      let polled;
      segTimed(match, 'input', () => {
        polled = state.input.poll(
          playerId,
          state.camera,
          cssW,
          cssH,
          match.activeHotbar,
          match.inventory,
          {
            driving: !!(
              playerUnit &&
              playerUnit.vehicleId != null &&
              playerUnit.hiddenInVehicle &&
              !playerUnit.vehicleTween
            ),
          }
        );
      });
      state.mouseScreenX = polled.mouseScreenX;
      state.mouseScreenY = polled.mouseScreenY;

      if (polled.escapePressed) {
        if (playerUi && playerUi.isChatOpen && playerUi.isChatOpen()) {
          playerUi.closeChat();
        } else if (hub.isCheatOpen()) hub.closeCheat();
        else if (playerUi && playerUi.isSettingOpen()) {
          playerUi.setSettingOpen(false);
          if (state.input) state.input.setUiBlocked(false);
        } else if (playerUi && playerUi.isGenOpen && playerUi.isGenOpen()) {
          playerUi.setGenOpen(false);
          if (state.panels) state.panels.close();
        } else if (state.panels && state.panels.isOpen()) state.panels.close();
      }

      if (polled.chatTogglePressed) {
        hub.dispatchUi('chatToggle');
      }

      segTimed(match, 'interactUi', () => {
        syncInteractiveUi(match);
        handleCraftOrBackpackF(polled, match, dt);
      });
      if (polled.interactTogglePressed) hub.dispatchUi('interact');
      if (polled.fistTogglePressed) hub.dispatchUi('castFist');
      if (match.playerDead || match.cameraFreeFly) {
        state.pendingInteract = false;
        hub.ensureFreeFlyCamera(match, cssW, cssH);
        const speed = GAME_PACK.cameraFreeFlySpeed || 520;
        panCamera(
          state.camera,
          (polled.moveDx || 0) * speed * dt,
          (polled.moveDy || 0) * speed * dt,
          match.world.worldW,
          match.world.worldH,
          cssW,
          cssH
        );
        const outcome = tickMatch(match, [], polled.mouseWorld, dt);
        if (state.panels) {
          segTimed(match, 'panels', () => {
            state.panels.consumePendingUi(match);
            state.panels.tick(dt);
          });
        }
        if (outcome === 'win' || outcome === 'lose') {
          hub.endMatch(outcome);
        }
        return;
      }

      const prevHotbar = match.activeHotbar;
      const invFingerprint = inventoryFingerprint(match.inventory);
      let actions = hostIngestActions(state.host, polled.actions, null) || [];
      if (state.pendingHotbarSelect >= 0) {
        const slot = state.pendingHotbarSelect;
        state.pendingHotbarSelect = -1;
        actions = [
          makeSelectHotbarAction(playerId, slot),
          ...actions.filter((a) => a.type !== 'SELECT_HOTBAR'),
        ];
      }
      if (state.pendingFistCast) {
        state.pendingFistCast = false;
        const sid0 =
          player && Array.isArray(player.skillIds) ? player.skillIds[0] : null;
        if (sid0) {
          actions = actions.concat([makeCastSkillAction(playerId, sid0)]);
        }
      }
      if (state.pendingHealCast) {
        state.pendingHealCast = false;
        const sid1 =
          player && Array.isArray(player.skillIds) ? player.skillIds[1] : null;
        if (sid1) {
          actions = actions.concat([makeCastSkillAction(playerId, sid1)]);
        }
      }
      if (state.pendingInteract) {
        state.pendingInteract = false;
        actions = actions.concat([makeInteractAction(playerId)]);
      }
      if (state.pendingTake) {
        const pend = state.pendingTake;
        state.pendingTake = null;
        if (pend.kind === 'gen') {
          actions = actions.concat([
            makeTakeGenAction(playerId, pend.blockId, Infinity, pend.itemId || undefined),
          ]);
        } else if (pend.kind === 'base') {
          actions = actions.concat([
            makeTakeBaseAction(playerId, pend.itemId),
          ]);
        } else if (pend.kind === 'factory') {
          actions = actions.concat([
            makeTakeFactoryAction(playerId, pend.blockId, pend.slotIndex, pend.role),
          ]);
        }
      }
      updatePlaceGhost(match, polled.mouseWorld);
      const conn = onlineConnection();
      // Guest → Host: forward this frame's actions; Host applies them next tick.
      if (conn && !conn.isHost && conn.socket && actions.length) {
        conn.socket.send({ type: 'action', actions });
      }
      const outcome = tickMatch(match, actions, polled.mouseWorld, dt);

      // Host → clients: throttled snapshot of the authoritative state.
      if (conn && conn.isHost && conn.socket && state.host && state.host.isHost) {
        state._roomSnapAcc = (state._roomSnapAcc || 0) + dt;
        if (state._roomSnapAcc >= 0.2) {
          state._roomSnapAcc = 0;
          conn.socket.send({ type: 'snapshot', snapshot: hostBuildSnapshot(match) });
        }
      }

      if (state.panels) {
        segTimed(match, 'panels', () => {
          state.panels.consumePendingUi(match);
          state.panels.tick(dt);
        });
      }

      if (
        match.activeHotbar !== prevHotbar ||
        inventoryFingerprint(match.inventory) !== invFingerprint
      ) {
        hub.refreshHotbar();
        if (state.panels) state.panels.refreshCraftIfOpen();
      }

      if (outcome === 'win' || outcome === 'lose') {
        hub.endMatch(outcome);
      }
    } finally {
      segTimed(match, 'hud', () => updateHud(match));
    }
  }

  return { updatePlaying };
}
