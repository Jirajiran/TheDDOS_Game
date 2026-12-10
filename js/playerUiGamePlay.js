/**
 * Play HUD — pure HTML DOM panels (no SVG UI).
 *
 * The #app stage is locked to 16:9 by CSS (`aspect-ratio` + stage vars in
 * main.css); every box below is positioned with %/clamp inside that stage,
 * so the HUD scales with the window without any anchor/matrix math.
 *
 * Public API is unchanged from the old SVG HUD: app.js / ui/panels.js /
 * playSession keep calling mountSvg(), syncHud(), syncInventoryBar(),
 * syncCraftSlots(), syncGenPanel(), syncUpgrade(), the set*Open setters
 * and hitUpgradeSlot(). All opts callbacks (onCraftToggle, onHotbarDown,
 * onGenTake, …) fire from ordinary DOM events.
 */
import { createMobileController } from './ui/mobileController.js';
import { playSfx } from './audio/sfx.js';
import { CRAFT_CATEGORIES, getItemDef } from './config.js';
import { formatClockFromSim, getDayBarPhase } from './view/dayCycle.js';
import { getWeaponIconHref } from './view/weaponBtnArt.js';

export const SLOT_COUNT = 12;
export const HOTBAR_MAIN = 6;
const BAG_BY_TIER = [0, 2, 4, 6]; // extra bag slots per backpackTier 0..3
const CHAT_CAP = 12;
const CHAT_VISIBLE = 9;
const RESOURCE_COLORS = { WOOD: '#8b6914', STONE: '#8a8a8a', IRON: '#5a6a8a' };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function ratio(v, max) {
  const m = Number(max) || 0;
  return m <= 0 ? 0 : Math.max(0, Math.min(1, (Number(v) || 0) / m));
}
function slotIcon(slot) {
  if (!slot || !slot.itemId) return null;
  return getWeaponIconHref(slot.weaponId || slot.itemId) || null;
}
function slotColor(slot) {
  if (!slot) return '';
  if (slot.color) return String(slot.color);
  const def = slot.itemId ? getItemDef(slot.itemId) : null;
  return (def && def.color) || RESOURCE_COLORS[slot.itemId] || '#4a5a6a';
}

export function createPlayerUiGamePlay(opts) {
  const mount = opts.mount;
  const state = {
    ready: false,
    stick: null,
    craftOpen: false,
    settingOpen: false,
    genOpen: false,
    upgradeOpen: false,
    upgradeBlockId: null,
    endOpen: false,
    objectiveOpen: true,
    chatOpen: false,
    audioMuted: false,
    backpackTier: 0,
    catalogCategory: 'Gun',
    selectedCraftIndex: -1,
    craftRecipes: [],
    chatLines: [],
    chatScroll: 0,
    interactiveVisible: false,
    genCtx: null,
    wornArmorTopSlot: -1,
    wornArmorVestSlot: -1,
    wornArmorSlot: -1,
    wornShieldSlot: -1,
    hudSkills: [],
  };
  try { state.audioMuted = localStorage.getItem('theddos_mute') === '1'; } catch (_) {}

  const ui = {}; // element refs, filled by buildDom()

  function clickSfx() { try { playSfx('ui.click'); } catch (_) {} }
  function toolBtn(label, title, onClick) {
    const b = el('button', 'hud-dom__btn', label);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); clickSfx(); onClick(); });
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    return b;
  }
  function modal(id, title, onClose) {
    const box = el('section', 'hud-dom__modal');
    box.id = id;
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const head = el('div', 'hud-dom__modal-head');
    const x = toolBtn('×', 'Close ' + title, onClose);
    head.append(el('span', '', title), x);
    const body = el('div', 'hud-dom__modal-body');
    box.append(head, body);
    ui.root.appendChild(box);
    return { box, body };
  }

  function buildDom() {
    const root = el('div', 'hud-dom');
    root.id = 'hud-dom';
    root.setAttribute('aria-label', 'HUD panels');
    ui.root = root;

    // —— Top-left: wave / clock+day / objective ——
    const topLeft = el('div', 'hud-dom__topleft');
    ui.waveEl = el('div', 'hud-chip', 'WAVE 0');
    ui.clockEl = el('div', 'hud-chip', '00:00');
    const dayBar = el('div', 'hud-dom__bar hud-dom__daybar');
    ui.dayFill = el('i', 'hud-dom__fill is-day');
    dayBar.appendChild(ui.dayFill);
    ui.objectiveEl = el('div', 'hud-dom__objective', 'Do not lose your Base.');
    const objClose = toolBtn('×', 'Hide objective', () => { state.objectiveOpen = false; syncModals(); });
    objClose.className += ' hud-dom__obj-close';
    ui.objectiveEl.appendChild(objClose);
    ui.objShowBtn = toolBtn('OBJECTIVE', 'Show objective', () => { state.objectiveOpen = true; syncModals(); });
    ui.objShowBtn.className += ' hud-dom__obj-show';
    ui.objShowBtn.hidden = true;
    topLeft.append(ui.waveEl, ui.clockEl, dayBar, ui.objectiveEl, ui.objShowBtn);
    root.appendChild(topLeft);

    // —— Top-right toolbar ——
    const toolbar = el('div', 'hud-dom__toolbar');
    toolbar.append(
      toolBtn('CRAFT', 'Open / close crafting (Tab/C)', () => opts.onCraftToggle && opts.onCraftToggle()),
      toolBtn('CHAT', 'Open chat (Enter)', () => toggleChat()),
      toolBtn('SETTINGS', 'Open settings / leave game', () => opts.onSettingOpen && opts.onSettingOpen()),
    );
    ui.audioBtn = toolBtn('AUDIO', 'Mute / unmute', toggleAudio);
    toolbar.appendChild(ui.audioBtn);
    root.appendChild(toolbar);

    // —— Bottom-left vitals ——
    const vitals = el('div', 'hud-dom__vitals');
    const mkBar = (label, fillCls) => {
      const fill = el('i', 'hud-dom__fill ' + fillCls);
      const bar = el('div', 'hud-dom__bar'); bar.appendChild(fill);
      return { label: el('span', '', label), bar, fill };
    };
    const hp = mkBar('HP', 'is-hp');
    const base = mkBar('BASE', 'is-base');
    ui.hpFill = hp.fill; ui.baseFill = base.fill;
    ui.ammoLine = el('div', 'hud-dom__ammo', 'AMMO : —');
    ui.gunName = el('div', 'hud-dom__gun', '(EMPTY)');
    vitals.append(hp.label, hp.bar, base.label, base.bar, ui.gunName, ui.ammoLine);
    root.appendChild(vitals);

    // —— Skills + effects (right of vitals) ——
    ui.skillsEl = el('div', 'hud-dom__skills');
    ui.skillBtns = [0, 1, 2].map((i) => {
      const b = toolBtn('—', 'Skill', () => {
        if (opts.onCastSkillSlot) opts.onCastSkillSlot(i);
        else if (i === 0 && opts.onCastFist) opts.onCastFist();
        else if (i === 1 && opts.onCastHeal) opts.onCastHeal();
      });
      b.hidden = true;
      ui.skillsEl.appendChild(b);
      return b;
    });
    ui.effectsEl = el('div', 'hud-dom__effects');
    root.append(ui.skillsEl, ui.effectsEl);

    // —— Interact button (above hotbar) ——
    ui.interactBtn = toolBtn('USE (E)', 'Interact', () => opts.onInteractive && opts.onInteractive());
    ui.interactBtn.className += ' hud-dom__interact';
    ui.interactBtn.hidden = true;
    root.appendChild(ui.interactBtn);

    // —— Bottom-center hotbar: 6 main + bag slots by tier ——
    const hotbar = el('div', 'hud-dom__hotbar');
    hotbar.setAttribute('role', 'toolbar');
    hotbar.setAttribute('aria-label', 'Hotbar');
    ui.slotEls = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
      const b = el('button', 'hud-dom__slot');
      b.type = 'button';
      b.dataset.slotIndex = String(i);
      b.setAttribute('data-slot-index', String(i));
      b.title = 'Slot ' + (i + 1) + ' — click select · drag swap/throw · double-click factory';
      const icon = el('span', 'hud-dom__slot-icon');
      const count = el('span', 'hud-dom__slot-count');
      const key = el('span', 'hud-dom__slot-key', String((i + 1) % 10));
      b.append(icon, count, key);
      b.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation(); clickSfx();
        if (opts.onHotbarDown) opts.onHotbarDown(i, e);
        else if (opts.onHotbarSelect) opts.onHotbarSelect(i);
      });
      b.addEventListener('dblclick', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (opts.onHotbarDouble) opts.onHotbarDouble(i);
      });
      hotbar.appendChild(b);
      ui.slotEls.push({ btn: b, icon, count });
    }
    root.appendChild(hotbar);

    // —— Chat (left, above vitals) ——
    const chat = el('div', 'hud-dom__chat');
    ui.chatLinesEl = el('div', 'hud-dom__chat-lines');
    ui.chatLinesEl.addEventListener('wheel', (e) => {
      if (state.chatLines.length <= CHAT_VISIBLE) return;
      e.preventDefault();
      state.chatScroll += e.deltaY > 0 ? 1 : -1;
      renderChat();
    }, { passive: false });
    ui.chatInput = el('input', 'hud-dom__chat-input');
    ui.chatInput.type = 'text';
    ui.chatInput.maxLength = 80;
    ui.chatInput.autocomplete = 'off';
    ui.chatInput.placeholder = 'Chat… (Enter to send)';
    ui.chatInput.hidden = true;
    ui.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); submitChat(); }
      else if (e.key === 'Escape') closeChat();
    });
    ui.chatInput.addEventListener('mousedown', (e) => e.stopPropagation());
    const chatToggleBtn = toolBtn('CHAT', 'Open chat', () => toggleChat());
    chat.append(ui.chatLinesEl, ui.chatInput, chatToggleBtn);
    root.appendChild(chat);

    // —— Modals ——
    const craft = modal('hud-modal-craft', 'CRAFTING', () => {
      if (opts.onCraftClose) opts.onCraftClose(); else setCraftOpen(false);
    });
    ui.craftModal = craft.box;
    ui.craftTabs = el('div', 'hud-dom__tabs');
    ui.craftGrid = el('div', 'hud-dom__craft-grid');
    ui.craftDetail = el('div', 'hud-dom__craft-detail');
    ui.craftNotice = el('div', 'hud-dom__notice');
    const craftCols = el('div', 'hud-dom__craft-cols');
    const craftLeft = el('div', '');
    craftLeft.append(ui.craftTabs, ui.craftGrid);
    ui.craftConfirmBtn = toolBtn('CRAFT', 'Craft selected recipe', () => opts.onConfirmCraft && opts.onConfirmCraft());
    craftLeft.appendChild(ui.craftConfirmBtn);
    craftCols.append(craftLeft, ui.craftDetail);
    craft.body.append(craftCols, ui.craftNotice);
    ui.craftSlotEls = [];
    for (let s = 0; s < 20; s++) {
      const b = el('button', 'hud-dom__craft-slot');
      b.type = 'button';
      b.hidden = true;
      const idx = s;
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation(); clickSfx();
        state.selectedCraftIndex = idx;
        if (opts.onCraftSlotSelect) opts.onCraftSlotSelect(idx);
      });
      ui.craftGrid.appendChild(b);
      ui.craftSlotEls.push(b);
    }
    const cats = (CRAFT_CATEGORIES && CRAFT_CATEGORIES.length ? CRAFT_CATEGORIES : ['Gun', 'Block', 'Turret', 'Ammo', 'Gen', 'Other']);
    ui.craftTabBtns = cats.map((cat) => {
      const b = toolBtn(cat.toUpperCase(), 'Craft category ' + cat, () => {
        state.catalogCategory = cat;
        if (opts.onCatalog) opts.onCatalog(cat);
        syncCatalogVisual(cat);
      });
      b.dataset.category = cat;
      ui.craftTabs.appendChild(b);
      return b;
    });

    const gen = modal('hud-modal-gen', 'GENERATOR / BASE', () => {
      if (opts.onGenClose) opts.onGenClose(); else setGenOpen(false);
    });
    ui.genModal = gen.box;
    ui.genLabel = el('div', 'hud-dom__gen-label', 'Gen');
    ui.genHp = el('div', 'hud-dom__gen-hp', '0/0');
    ui.genTakeBtns = {};
    const genRow = el('div', 'hud-dom__gen-row');
    for (const res of ['WOOD', 'STONE', 'IRON']) {
      const b = toolBtn(res + ' ×0', 'Take ' + res, () => opts.onGenTake && opts.onGenTake(res));
      ui.genTakeBtns[res] = b;
      genRow.appendChild(b);
    }
    gen.body.append(ui.genLabel, ui.genHp, genRow);

    const up = modal('hud-modal-upgrade', 'UPGRADE FACTORY', () => {
      if (opts.onUpgradeClose) opts.onUpgradeClose(); else setUpgradeOpen(false);
    });
    ui.upgradeModal = up.box;
    ui.upgradeName = el('div', 'hud-dom__gen-label', 'Upgrade');
    ui.upgradeState = el('div', 'hud-dom__gen-hp', '');
    const upBar = el('div', 'hud-dom__bar hud-dom__upgrade-bar');
    ui.upgradeFill = el('i', 'hud-dom__fill is-upgrade');
    upBar.appendChild(ui.upgradeFill);
    const upSlots = el('div', 'hud-dom__upgrade-slots');
    const mkUpSlot = (id, role, label) => {
      const b = el('button', 'hud-dom__slot hud-dom__upgrade-slot', label);
      b.type = 'button';
      b.id = id;
      b.dataset.upgradeRole = role;
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation(); clickSfx();
        if (opts.onFactoryTake) opts.onFactoryTake(role);
      });
      const icon = el('span', 'hud-dom__slot-icon');
      b.appendChild(icon);
      upSlots.appendChild(b);
      return { btn: b, icon };
    };
    ui.upgradeCurrent = mkUpSlot('hud-upgrade-slot-current', 'deposit', '');
    ui.upgradeDone = mkUpSlot('hud-upgrade-slot-done', 'collect', '');
    ui.upgradeTakeBtn = toolBtn('TAKE / UPGRADE', 'Factory take', () => opts.onFactoryTake && opts.onFactoryTake());
    up.body.append(ui.upgradeName, ui.upgradeState, upBar, upSlots, ui.upgradeTakeBtn);

    const set = modal('hud-modal-settings', 'SETTINGS', () => {
      if (opts.onSettingClose) opts.onSettingClose(); else setSettingOpen(false);
    });
    ui.settingModal = set.box;
    ui.settingAudioBtn = toolBtn('AUDIO', 'Mute / unmute', toggleAudio);
    const leaveBtn = toolBtn('LEAVE GAME', 'Back to menu', () => opts.onLeaveGame && opts.onLeaveGame());
    set.body.append(ui.settingAudioBtn, leaveBtn);

    const end = modal('hud-modal-end', 'MATCH END', () => setEndOpen(false));
    ui.endModal = end.box;
    ui.endTitle = el('div', 'hud-dom__end-title', '');
    ui.endDetail = el('div', 'hud-dom__end-detail', '');
    ui.endLines = el('div', 'hud-dom__end-lines', '');
    const endLeave = toolBtn('LEAVE GAME', 'Back to menu', () => opts.onLeaveGame && opts.onLeaveGame());
    end.body.append(ui.endTitle, ui.endDetail, ui.endLines, endLeave);

    mount.replaceChildren();
    mount.appendChild(root);
  }

  function toggleAudio() {
    state.audioMuted = !state.audioMuted;
    try { localStorage.setItem('theddos_mute', state.audioMuted ? '1' : '0'); } catch (_) {}
    syncAudioButtons();
    if (opts.onAudioToggle) opts.onAudioToggle(state.audioMuted);
  }
  function syncAudioButtons() {
    const label = state.audioMuted ? 'MUTED' : 'AUDIO';
    if (ui.audioBtn) ui.audioBtn.textContent = label;
    if (ui.settingAudioBtn) ui.settingAudioBtn.textContent = label;
  }

  function syncModals() {
    if (ui.craftModal) ui.craftModal.hidden = !state.craftOpen;
    if (ui.settingModal) ui.settingModal.hidden = !state.settingOpen;
    if (ui.genModal) ui.genModal.hidden = !state.genOpen;
    if (ui.upgradeModal) ui.upgradeModal.hidden = !state.upgradeOpen;
    if (ui.endModal) ui.endModal.hidden = !state.endOpen;
    if (ui.objectiveEl) ui.objectiveEl.hidden = !state.objectiveOpen;
    if (ui.objShowBtn) ui.objShowBtn.hidden = state.objectiveOpen;
    if (ui.interactBtn) ui.interactBtn.hidden = !state.interactiveVisible;
    if (ui.chatInput) ui.chatInput.hidden = !state.chatOpen;
  }
  function closeOthers(keep) {
    if (keep !== 'craft') state.craftOpen = false;
    if (keep !== 'setting') state.settingOpen = false;
    if (keep !== 'gen') state.genOpen = false;
    if (keep !== 'upgrade') state.upgradeOpen = false;
  }

  // —— Setters (same names/semantics as the old SVG HUD) ——
  function setCraftOpen(on) { state.craftOpen = !!on; if (on) closeOthers('craft'); syncModals(); }
  function setSettingOpen(on) { state.settingOpen = !!on; if (on) closeOthers('setting'); syncModals(); }
  function setGenOpen(on, ctx) {
    state.genOpen = !!on;
    state.genCtx = on ? ctx || state.genCtx : null;
    if (on) closeOthers('gen');
    syncModals();
  }
  function setUpgradeOpen(on, ctx) {
    state.upgradeOpen = !!on;
    state.upgradeBlockId = on && ctx ? ctx.blockId : null;
    if (on) closeOthers('upgrade');
    syncModals();
  }
  function setEndOpen(on, title, payload) {
    state.endOpen = !!on;
    if (on && ui.endTitle) {
      ui.endTitle.textContent = title || (payload && payload.title) || '';
      ui.endDetail.textContent = (payload && payload.detail) || '';
      ui.endLines.textContent = ((payload && payload.lines) || []).join('\n');
    }
    syncModals();
  }
  function setBackpackTier(tier) {
    state.backpackTier = [0, 1, 2, 3].includes(tier) ? tier : 0;
    paintHotbar();
  }
  function setInteractiveVisible(on) { state.interactiveVisible = !!on; if (ui.interactBtn) ui.interactBtn.hidden = !on; }

  // —— Chat ——
  function renderChat() {
    if (!ui.chatLinesEl) return;
    const maxScroll = Math.max(0, state.chatLines.length - CHAT_VISIBLE);
    state.chatScroll = Math.max(0, Math.min(state.chatScroll, maxScroll));
    const slice = state.chatLines.slice(state.chatScroll, state.chatScroll + CHAT_VISIBLE);
    ui.chatLinesEl.replaceChildren(...slice.map((l) => el('div', 'hud-dom__chat-line', 'You: ' + l)));
  }
  function openChat() {
    state.chatOpen = true; syncModals();
    if (ui.chatInput) ui.chatInput.focus();
    if (opts.onChatOpen) opts.onChatOpen(true);
  }
  function closeChat() {
    state.chatOpen = false;
    if (ui.chatInput) { ui.chatInput.value = ''; ui.chatInput.blur(); }
    syncModals();
    if (opts.onChatOpen) opts.onChatOpen(false);
  }
  function submitChat() {
    const text = ui.chatInput ? ui.chatInput.value.trim() : '';
    if (text) {
      state.chatLines.push(text);
      while (state.chatLines.length > CHAT_CAP) state.chatLines.shift();
      state.chatScroll = Math.max(0, state.chatLines.length - CHAT_VISIBLE);
      renderChat();
      if (opts.onChatSend) opts.onChatSend(text);
    }
    closeChat();
  }
  function toggleChat() { if (state.chatOpen) submitChat(); else openChat(); }
  function clearChat() { state.chatLines.length = 0; state.chatScroll = 0; renderChat(); closeChat(); }

  // —— Hotbar / HUD sync ——
  let lastSlots = [];
  let lastActive = 0;
  function paintHotbar() {
    if (!ui.slotEls) return;
    const visible = HOTBAR_MAIN + (BAG_BY_TIER[state.backpackTier] || 0);
    const worn = new Set([state.wornArmorTopSlot, state.wornArmorVestSlot, state.wornArmorSlot, state.wornShieldSlot]);
    ui.slotEls.forEach((s, i) => {
      const slot = lastSlots[i];
      s.btn.hidden = i >= visible;
      s.btn.classList.toggle('is-active', i === lastActive);
      s.btn.classList.toggle('is-worn', worn.has(i) && !!(slot && slot.itemId));
      s.btn.classList.toggle('is-empty', !slot || !slot.itemId);
      const href = slotIcon(slot);
      s.icon.style.backgroundImage = href ? `url("${href}")` : '';
      s.icon.style.backgroundColor = colorOrEmpty(slot);
      s.icon.textContent = href ? '' : (slot && slot.itemId ? String(slot.label || slot.itemId).slice(0, 4).toUpperCase() : '');
      s.count.textContent = slot && slot.itemId && slot.kind !== 'WEAPON' && slot.count > 1 ? String(slot.count) : '';
    });
  }
  function colorOrEmpty(slot) { return slot && slot.itemId ? slotColor(slot) : '#4a5a6a'; }

  function syncHud(hud) {
    if (!state.ready || !hud) return;
    if (ui.hpFill) ui.hpFill.style.width = (ratio(hud.playerHp, hud.playerMaxHp) * 100).toFixed(1) + '%';
    if (ui.baseFill) ui.baseFill.style.width = (ratio(hud.baseHp, hud.baseMaxHp) * 100).toFixed(1) + '%';
    if (ui.ammoLine) ui.ammoLine.textContent = hud.ammoLine || 'AMMO : —';
    if (ui.gunName) ui.gunName.textContent = hud.factoryNotice ? hud.factoryNotice.join(' ') : `(${hud.gunName || 'EMPTY'})`;
    if (ui.waveEl) {
      ui.waveEl.textContent = 'WAVE ' + (hud.waveIndex != null ? hud.waveIndex : 0);
      ui.waveEl.classList.toggle('is-active', !!hud.waveActive);
    }
    if (ui.clockEl) ui.clockEl.textContent = formatClockFromSim(hud.simTimeSec || 0);
    if (ui.objectiveEl) {
      const hp = Math.ceil(Math.max(0, hud.baseHp || 0));
      const max = Math.ceil(Math.max(0, hud.baseMaxHp || 0));
      const line = hud.baseAlive === false && hud.baseMaxHp ? 'Base destroyed' : `Base Hp ${hp}/${max || hp}`;
      // Keep the hide button; replace only the text node content.
      ui.objectiveEl.childNodes.forEach((n) => { if (n.nodeType === 3) n.textContent = 'Do not lose your. ' + line + ' '; });
    }
    const phase = getDayBarPhase(hud.simTimeSec || 0);
    if (ui.dayFill) ui.dayFill.style.width = (Math.max(0, Math.min(1, phase.progress || 0)) * 100).toFixed(1) + '%';
    state.wornArmorTopSlot = hud.wornArmorTopSlot != null ? hud.wornArmorTopSlot : -1;
    state.wornArmorVestSlot = hud.wornArmorVestSlot != null ? hud.wornArmorVestSlot : (hud.wornArmorSlot != null ? hud.wornArmorSlot : -1);
    state.wornArmorSlot = state.wornArmorVestSlot;
    state.wornShieldSlot = hud.wornShieldSlot != null ? hud.wornShieldSlot : -1;
    if (hud.backpackTier != null) state.backpackTier = hud.backpackTier;
    lastSlots = hud.slots || [];
    lastActive = hud.activeHotbar || 0;
    paintHotbar();
    syncSkills(hud.skills || []);
    syncEffects(hud.effects || []);
    if (hud.interactiveVisible != null) setInteractiveVisible(!!hud.interactiveVisible);
    // Critical pulse (was on #app / SVG root).
    const baseMax = Math.max(0, hud.baseMaxHp || 0);
    const baseCritical = baseMax > 0 && (hud.baseHp || 0) / baseMax < 0.25;
    const magEmpty = hud.hasWeapon ? Number(hud.ammoInMag) <= 0 : /AMMO\s*:\s*0(?:\s|\/|$)/i.test(String(hud.ammoLine || ''));
    const app = document.getElementById('app');
    if (app) app.classList.toggle('is-critical-pulse', !!(baseCritical || magEmpty));
  }
  function syncInventoryBar(slots, activeHotbar, backpackTier) {
    lastSlots = slots || [];
    lastActive = activeHotbar || 0;
    if (backpackTier != null) setBackpackTier(backpackTier);
    else paintHotbar();
  }
  function syncSkills(skills) {
    state.hudSkills = Array.isArray(skills) ? skills : [];
    ui.skillBtns.forEach((b, i) => {
      const sk = state.hudSkills[i];
      b.hidden = !sk || !sk.id;
      if (sk && sk.id) {
        const cd = sk.cooldownSec || 0;
        b.textContent = sk.id + (cd > 0.05 ? ' ' + Math.ceil(cd) + 's' : '');
      }
    });
  }
  function syncEffects(effects) {
    if (!ui.effectsEl) return;
    const list = (Array.isArray(effects) ? effects : []).slice(0, 4);
    ui.effectsEl.replaceChildren(...list.map((e) => el('span', 'hud-chip hud-dom__effect', String(e.label || e.id || '').slice(0, 8))));
  }

  // —— Craft ——
  function syncCatalogVisual(category) {
    state.catalogCategory = category || state.catalogCategory;
    ui.craftTabBtns?.forEach((b) => b.classList.toggle('is-selected', b.dataset.category === state.catalogCategory));
  }
  function syncCraftSlots(recipes, selectedIndex) {
    state.craftRecipes = recipes || [];
    if (selectedIndex !== undefined) state.selectedCraftIndex = selectedIndex == null ? -1 : selectedIndex | 0;
    if (state.selectedCraftIndex >= state.craftRecipes.length) state.selectedCraftIndex = -1;
    ui.craftSlotEls?.forEach((b, s) => {
      const r = state.craftRecipes[s];
      b.hidden = !r;
      if (!r) return;
      const href = getWeaponIconHref(r.itemId);
      b.style.backgroundImage = href ? `url("${href}")` : '';
      b.textContent = '';
      b.append(
        el('span', 'hud-dom__craft-slot-label', String(r._label || r.itemId).slice(0, 10)),
        el('span', 'hud-dom__craft-slot-count', r.category === 'Gun' ? '' : '×' + (r.resultCount || 1)),
      );
      b.classList.toggle('is-selected', s === state.selectedCraftIndex);
      b.title = (r._label || r.itemId) + (r._costText ? ' · ' + r._costText : '');
    });
    const recipe = state.selectedCraftIndex >= 0 ? state.craftRecipes[state.selectedCraftIndex] : null;
    if (ui.craftDetail) {
      ui.craftDetail.replaceChildren();
      if (recipe) {
        ui.craftDetail.append(
          el('div', 'hud-dom__craft-name', recipe._label || recipe.itemId || ''),
          el('div', 'hud-dom__craft-cost', recipe._costText || ''),
        );
      } else {
        ui.craftDetail.append(el('div', 'hud-dom__craft-name', 'Select a recipe'));
      }
    }
    if (ui.craftNotice) ui.craftNotice.textContent = (state.craftRecipes[0] && state.craftRecipes[0]._status) || '';
    syncCatalogVisual(state.catalogCategory);
  }

  // —— Generator / Base receive ——
  function syncGenPanel(info) {
    if (!info || !ui.genTakeBtns) return;
    if (ui.genLabel) ui.genLabel.textContent = info.label || 'Gen';
    if (ui.genHp) ui.genHp.textContent = `${Math.ceil(info.hp || 0)}/${Math.ceil(info.maxHp || 0)}`;
    const counts = info.counts || { WOOD: 0, STONE: 0, IRON: 0 };
    for (const res of ['WOOD', 'STONE', 'IRON']) {
      ui.genTakeBtns[res].textContent = res + ' ×' + (counts[res] || 0);
    }
  }

  // —— Upgrade factory ——
  function hitUpgradeSlot(clientX, clientY) {
    if (!state.upgradeOpen) return '';
    let node = document.elementFromPoint(clientX, clientY);
    while (node && node !== document) {
      if (node.id === 'hud-upgrade-slot-current') return 'deposit';
      if (node.id === 'hud-upgrade-slot-done') return 'collect';
      node = node.parentNode;
    }
    return '';
  }
  function paintUpgradeSlot(slotUi, weaponId) {
    if (!slotUi) return;
    const href = weaponId ? getWeaponIconHref(weaponId) : null;
    slotUi.icon.style.backgroundImage = href ? `url("${href}")` : '';
    slotUi.icon.textContent = href ? '' : (weaponId ? String(weaponId).slice(0, 4).toUpperCase() : '');
    slotUi.btn.classList.toggle('is-empty', !weaponId);
  }
  function syncUpgrade(match) {
    if (!state.ready || !state.upgradeOpen) return;
    const blocks = match && match.blocks;
    let factory = null;
    if (blocks) for (const b of blocks) if (b && b.id === state.upgradeBlockId) { factory = b; break; }
    if (!factory || !factory.alive) { setUpgradeOpen(false); return; }
    const busy = !!factory.factoryBusy;
    const ready = !busy && !!factory.factoryWeaponId;
    const dur = factory.factoryDuration || 0;
    const t = ready ? 1 : dur > 0 ? 1 - Math.max(0, factory.factoryTimer) / dur : 0;
    if (ui.upgradeFill) ui.upgradeFill.style.width = (t * 100).toFixed(1) + '%';
    if (ui.upgradeTakeBtn) ui.upgradeTakeBtn.textContent = ready ? 'TAKE RESULT' : busy ? 'WORKING…' : 'UPGRADE (deposit)';
    if (ui.upgradeState) ui.upgradeState.textContent = ready ? 'Ready' : busy ? `${Math.max(0, Math.ceil(factory.factoryTimer))}s` : 'Upgrade';
    if (ui.upgradeName) ui.upgradeName.textContent = ready ? factory.factoryWeaponId || '' : busy ? factory._pendingResult || '' : 'Upgrade Factory';
    paintUpgradeSlot(ui.upgradeCurrent, busy ? factory.factorySourceId || factory._pendingResult : null);
    paintUpgradeSlot(ui.upgradeDone, ready ? factory.factoryWeaponId : null);
  }

  function layout() { /* DOM/% layout — nothing to measure. */ }

  function mountController() {
    return createMobileController(mount).then((stick) => {
      state.stick = stick;
      if (stick && stick.setShown) stick.setShown(window.matchMedia('(pointer: coarse)').matches);
    }).catch(() => { state.stick = null; });
  }

  async function mountSvg() {
    if (!mount) return false;
    if (!ui.root) buildDom();
    mount.replaceChildren(ui.root);
    state.craftOpen = state.settingOpen = state.genOpen = state.upgradeOpen = state.endOpen = false;
    state.chatOpen = false;
    state.objectiveOpen = true;
    state.catalogCategory = 'Gun';
    state.selectedCraftIndex = -1;
    state.backpackTier = 0;
    syncAudioButtons();
    syncCatalogVisual('Gun');
    syncCraftSlots([], -1);
    renderChat();
    syncModals();
    paintHotbar();
    state.ready = true;
    await mountController();
    return true;
  }

  return {
    state,
    mountSvg,
    mountDom: mountSvg,
    layout,
    syncHud,
    syncInventoryBar,
    syncCraftSlots,
    syncCatalogVisual,
    syncGenPanel,
    setCraftOpen,
    setSettingOpen,
    setGenOpen,
    setUpgradeOpen,
    isUpgradeOpen: () => !!state.upgradeOpen,
    getUpgradeBlockId: () => (state.upgradeOpen ? state.upgradeBlockId : null),
    hitUpgradeSlot,
    syncUpgrade,
    setEndOpen,
    setBackpackTier,
    setInteractiveVisible,
    getSelectedCraftIndex: () => state.selectedCraftIndex,
    toggleChat,
    openChat,
    closeChat,
    clearChat,
    isChatOpen: () => state.chatOpen,
    isReady: () => state.ready,
    isCraftOpen: () => state.craftOpen,
    isSettingOpen: () => state.settingOpen,
    isGenOpen: () => state.genOpen,
    isEndOpen: () => state.endOpen,
    getStickPose: () => (state.stick ? state.stick.pose : null),
  };
}
