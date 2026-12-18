/**
 * Canvas size, world draw, and the play animation loop.
 * updatePlaying stays on the play session; this head only paints and schedules frames.
 */
import { AppState, GAME_PACK } from '../config.js';
import { stopAmbience } from '../audio/sfx.js';
import {
  easeLookToward,
  followPoint,
  panCamera,
  snapCameraTo,
} from '../view/camera.js';
import { getNightCameraZoomMul } from '../view/dayCycle.js';
import { clearCanvas, renderWorld } from '../view/render.js';
import { getPlayerUnit } from '../sim.js';

export function createPlayLoop(hub) {
  const { state, canvas, ctx } = hub;
  const perf = {
    show: false,
    updateMs: 0,
    drawMs: 0,
    worst: 0,
    over16: 0,
    over32: 0,
    frames: 0,
    // Display smoothing: sampled every frame, painted at most every 200ms
    // with the interval average — repainting raw per-frame values at 60Hz
    // made the numbers flicker too fast to read.
    accUpdate: 0,
    accDraw: 0,
    accN: 0,
    lastPaintAt: 0,
  };

  function paintPerfDebug(force = false) {
    const el = document.getElementById('play-perf-debug');
    if (!el) return;
    el.hidden = !perf.show;
    if (!perf.show) return;
    const now = performance.now();
    if (!force && perf.lastPaintAt && now - perf.lastPaintAt < 200) return;
    perf.lastPaintAt = now;
    const n = Math.max(1, perf.accN);
    const avgUpdate = perf.accN ? perf.accUpdate / n : perf.updateMs;
    const avgDraw = perf.accN ? perf.accDraw / n : perf.drawMs;
    perf.accUpdate = 0;
    perf.accDraw = 0;
    perf.accN = 0;
    const frameMs = avgUpdate + avgDraw;
    let text =
      `frame ${frameMs.toFixed(2)} ms   update ${avgUpdate.toFixed(2)}   draw ${avgDraw.toFixed(2)}\n` +
      `worst ${perf.worst.toFixed(2)} ms   over16 ${perf.over16}   over32 ${perf.over32}   frames ${perf.frames}   F3 hide`;
    // Per-subsystem sim breakdown (accumulated by timed() in tickMatch while
    // the flag is on; consumed + reset here so each paint shows fresh ms).
    const match = state.match;
    const bd = match && match._perfBreakdown;
    if (bd) {
      const rows = Object.keys(bd)
        .map((k) => ({ k, ms: bd[k].ms / Math.max(1, bd[k].n) }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 6);
      if (rows.length) {
        text += '\n' + rows.map((r) => `${r.k} ${r.ms.toFixed(2)}`).join('  ');
      }
      match._perfBreakdown = null;
    }
    el.textContent = text;
  }

  function frame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function setPlayTrayLock(enabled) {
    document.documentElement.classList.toggle('is-playing-lock', enabled);
    document.body.classList.toggle('is-playing-lock', enabled);
  }

  function onPlayTouchMove(e) {
    if (state.appState !== AppState.PLAYING) return;
    const el = e.target;
    if (el && el.closest && el.closest('.game-panel-card')) return;
    e.preventDefault();
  }

  function onPlayGesture(e) {
    if (state.appState !== AppState.PLAYING) return;
    e.preventDefault();
  }

  function releasePlayFullscreen() {
    const active =
      document.fullscreenElement || document.webkitFullscreenElement;
    if (!active) return;
    const exit =
      document.exitFullscreen ||
      document.webkitExitFullscreen ||
      document.webkitCancelFullScreen ||
      document.msExitFullscreen;
    if (typeof exit !== 'function') return;
    try {
      const p = exit.call(document);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      /* ignore */
    }
  }

  function resizeCanvas() {
    const parent = canvas.parentElement;
    let w = parent ? parent.clientWidth : 0;
    let h = parent ? parent.clientHeight : 0;
    if (w < 2 || h < 2) {
      w = Math.max(w, window.innerWidth || 800);
      h = Math.max(h, window.innerHeight || 600);
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.floor(w * dpr));
    const bh = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { cssW: w, cssH: h, dpr };
  }

  function ensureCanvasSize() {
    const parent = canvas.parentElement;
    const w = parent ? parent.clientWidth : 0;
    const h = parent ? parent.clientHeight : 0;
    if (w < 2 || h < 2) return resizeCanvas();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.floor(w * dpr));
    const bh = Math.max(1, Math.floor(h * dpr));
    if (
      canvas.width !== bw ||
      canvas.height !== bh ||
      canvas.clientWidth !== w ||
      canvas.clientHeight !== h
    ) {
      return resizeCanvas();
    }
    return {
      cssW: w,
      cssH: h,
      dpr: canvas.width / Math.max(1, w),
    };
  }

  function drawPlaying(opts = {}) {
    try {
      const size = ensureCanvasSize();
      const cssW = size.cssW;
      const cssH = size.cssH;
      const dpr = size.dpr > 0 ? size.dpr : 1;

      clearCanvas(ctx, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!state.match) return false;
      const match = state.match;
      if (!match.world) return false;

      const baseZoom = hub.getMatchZoom(match);
      const nightMul = getNightCameraZoomMul(match.nightBlend || 0, match.dayConfig);
      state.camera.zoom = baseZoom * nightMul;
      if (!Number.isFinite(state.camera.zoom) || state.camera.zoom <= 0) {
        state.camera.zoom = 1;
      }

      if (match.cameraFreeFly || match.playerDead) {
        hub.ensureFreeFlyCamera(match, cssW, cssH);
        panCamera(state.camera, 0, 0, match.world.worldW, match.world.worldH, cssW, cssH);
      } else {
        const player = getPlayerUnit(match);
        // Anchor on the interpolated draw position when available so the
        // camera glides with the drawn body instead of stepping with the sim.
        const anchorX = player
          ? player._rInit
            ? player._rx
            : player.x
          : match.base
            ? match.base.x + match.base.w / 2
            : match.world.worldW / 2;
        const anchorY = player
          ? player._rInit
            ? player._ry
            : player.y
          : match.base
            ? match.base.x + match.base.w / 2
            : match.world.worldH / 2;
        if (match.cameraSnapPending && player) {
          state.camera.lookX = anchorX;
          state.camera.lookY = anchorY;
          snapCameraTo(
            state.camera,
            anchorX,
            anchorY,
            match.world.worldW,
            match.world.worldH,
            cssW,
            cssH
          );
          match.cameraSnapPending = false;
          match._freeFlyBooted = false;
        } else {
          const dt = opts.dt > 0 ? opts.dt : 0;
          easeLookToward(
            state.camera,
            anchorX,
            anchorY,
            state.mouseScreenX || 0,
            state.mouseScreenY || 0,
            cssW,
            cssH,
            dt,
            GAME_PACK.cameraLeadFrac,
            GAME_PACK.cameraLeadTweenSec
          );
          followPoint(
            state.camera,
            state.camera.lookX,
            state.camera.lookY,
            match.world.worldW,
            match.world.worldH,
            cssW,
            cssH
          );
        }
      }

      if (!Number.isFinite(state.camera.x)) state.camera.x = 0;
      if (!Number.isFinite(state.camera.y)) state.camera.y = 0;

      renderWorld(ctx, match.world, state.camera, match, dpr, cssW, cssH, opts.alpha);
      paintPerfDebug();
      return true;
    } catch (err) {
      console.error('[TheDDOS] drawPlaying failed', err);
      if (opts.throwOnError) throw err;
      return false;
    }
  }

  async function warmFirstWorldPaint(match) {
    const { screens, progressLabel } = hub.dom;
    if (!match || !match.world) {
      throw new Error('First paint: match/world missing');
    }
    if (!match.world.paths || !match.world.paths.length) {
      throw new Error('First paint: world paths empty');
    }
    if (match.playerUnitId < 0 || !getPlayerUnit(match)) {
      throw new Error('First paint: player not spawned');
    }

    screens.menu.hidden = true;
    screens.menu.classList.remove('is-active');
    screens.playing.hidden = false;
    screens.playing.classList.add('is-active', 'is-warming');
    screens.loading.hidden = false;
    screens.loading.classList.add('is-active');

    await frame();
    let size = resizeCanvas();
    if (size.cssW < 2 || size.cssH < 2 || canvas.width < 2 || canvas.height < 2) {
      await frame();
      size = resizeCanvas();
    }
    if (canvas.width < 2 || canvas.height < 2) {
      throw new Error(
        `First paint: canvas buffer ${canvas.width}×${canvas.height} (layout 0×0)`
      );
    }

    match.cameraSnapPending = true;
    let ok = false;
    try {
      ok = drawPlaying({ throwOnError: true });
    } catch (e) {
      throw new Error(`First paint: draw failed — ${e.message || e}`);
    }
    await frame();
    try {
      ok = drawPlaying({ throwOnError: true }) && ok;
    } catch (e) {
      throw new Error(`First paint: draw failed — ${e.message || e}`);
    }
    if (!ok) {
      throw new Error('First paint: draw returned empty (no match/world)');
    }

    const probes = [
      [0.5, 0.5],
      [0.35, 0.35],
      [0.65, 0.65],
      [0.5, 0.4],
    ];
    let painted = false;
    let lastRgb = 'n/a';
    try {
      for (let i = 0; i < probes.length; i++) {
        const px = Math.min(
          canvas.width - 1,
          Math.max(0, Math.floor(canvas.width * probes[i][0]))
        );
        const py = Math.min(
          canvas.height - 1,
          Math.max(0, Math.floor(canvas.height * probes[i][1]))
        );
        const sample = ctx.getImageData(px, py, 1, 1).data;
        const r = sample[0];
        const g = sample[1];
        const b = sample[2];
        lastRgb = `${r},${g},${b}`;
        if (r > 24 || g > 26 || b > 28) {
          painted = true;
          break;
        }
      }
    } catch (e) {
      throw new Error(`First paint: getImageData failed — ${e.message || e}`);
    }
    if (!painted) {
      throw new Error(
        `First paint: canvas still clear-color (last rgb(${lastRgb})) — world not drawn`
      );
    }

    if (progressLabel) progressLabel.textContent = '100% — World paint OK';
    await frame();
  }

  function stopLoop() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  function startLoop() {
    stopLoop();
    if (state.appState !== AppState.PLAYING) {
      console.error('[TheDDOS] startLoop refused — not PLAYING');
      return;
    }
    if (!state.match || !state.match.world || !state.match.pools) {
      console.error('[TheDDOS] startLoop refused — match not ready');
      return;
    }
    state.lastTs = 0;
    state.frameAcc = 0;
    // Fixed 30fps lock for the SIMULATION only: it advances in exact 1/30s
    // steps. Rendering runs on every rAF tick; renderWorld blends mover
    // positions toward the latest sim state by `alpha` (fraction of the
    // current step elapsed), so 60Hz+ displays show smooth motion instead
    // of the old step-step-step judder. Draw cost stays the same per
    // step-count budget — the sim never runs faster than 30Hz.
    const STEP_MS = 1000 / 30;
    const STEP_DT = STEP_MS / 1000;
    const MAX_STEPS = 3;
    const tick = (ts) => {
      if (state.appState !== AppState.PLAYING) {
        stopAmbience();
        return;
      }
      if (!state.match || !state.match.world) {
        stopAmbience();
        stopLoop();
        return;
      }
      if (!state.lastTs) {
        state.lastTs = ts;
        state.frameAcc = STEP_MS;
      }
      state.frameAcc += Math.min(250, ts - state.lastTs);
      state.lastTs = ts;
      let steps = Math.floor(state.frameAcc / STEP_MS);
      if (steps > MAX_STEPS) steps = MAX_STEPS;
      state.frameAcc -= steps * STEP_MS;
      if (state.frameAcc >= STEP_MS) state.frameAcc = 0;
      const updateAt = performance.now();
      if (steps > 0) {
        try {
          for (let i = 0; i < steps; i++) hub.updatePlaying(STEP_DT);
        } catch (err) {
          console.error('[TheDDOS] updatePlaying failed (loop kept alive)', err);
        }
      }
      perf.updateMs = performance.now() - updateAt;
      perf.accUpdate += perf.updateMs;
      // alpha: share of the *next* step already elapsed — the draw blends
      // toward positions that are exactly this old, so motion lands on the
      // current sim state as the step boundary is crossed.
      const alpha = Math.min(1, Math.max(0, state.frameAcc / STEP_MS));
      state._renderAlpha = alpha;
      const drawAt = performance.now();
      try {
        drawPlaying({ dt: STEP_DT * Math.max(1, steps), alpha });
      } catch (err) {
        console.error('[TheDDOS] drawPlaying failed (loop kept alive)', err);
      }
      perf.drawMs = performance.now() - drawAt;
      perf.accDraw += perf.drawMs;
      perf.accN += 1;
      const frameMs = perf.updateMs + perf.drawMs;
      perf.frames += 1;
      if (frameMs > perf.worst) perf.worst = frameMs;
      if (frameMs > 16) perf.over16 += 1;
      if (frameMs > 32) perf.over32 += 1;
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function bind() {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'F3' && e.code !== 'F3') return;
      if (state.appState !== AppState.PLAYING) return;
      const playerUi = hub.playerUi;
      if (playerUi && playerUi.isChatOpen && playerUi.isChatOpen()) return;
      perf.show = !perf.show;
      // Breakdown timing only runs while the HUD is up (zero cost otherwise).
      if (state.match) state.match._perfBreakdownOn = perf.show;
      paintPerfDebug(true);
    });
    window.addEventListener('resize', () => {
      if (
        state.appState === AppState.PLAYING ||
        state.appState === AppState.RESULT
      ) {
        resizeCanvas();
      }
    });
    const onFullscreenChange = () => {
      if (
        state.appState === AppState.PLAYING ||
        state.appState === AppState.BOOT ||
        state.appState === AppState.LOADING ||
        state.appState === AppState.RESULT
      ) {
        resizeCanvas();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('touchmove', onPlayTouchMove, { passive: false });
    document.addEventListener('gesturestart', onPlayGesture, { passive: false });
    document.addEventListener('gesturechange', onPlayGesture, { passive: false });
  }

  return {
    resizeCanvas,
    warmFirstWorldPaint,
    drawPlaying,
    startLoop,
    stopLoop,
    setPlayTrayLock,
    releasePlayFullscreen,
    bind,
  };
}
