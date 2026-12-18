/**
 * Area commands. EnterArea + MoveTo sends a unit of that area's team toward target.
 * The player keeps input control.
 *
 * Sources: pack areas (GAME_PACK.areas) plus the match's own areas
 * (match.mapAreas, installed from the Editor doc). A match area wins over a
 * pack area with the same id — both when claiming and when resolving target.
 */

import { GAME_PACK } from '../config.js';

function packAreas() {
  return Array.isArray(GAME_PACK.areas) ? GAME_PACK.areas : [];
}

function matchAreas(match) {
  return match && Array.isArray(match.mapAreas) ? match.mapAreas : [];
}

/** Claim order list for a match: match areas first, then pack-only ids. */
function allAreas(match) {
  const fromMatch = matchAreas(match);
  // Cached per match.mapAreas array identity — claimAreaOrder runs per unit
  // per step, so rebuilding (Set + array) every call multiplied the work.
  if (match && match._areasCache && match._areasCache.src === match.mapAreas) {
    return match._areasCache.list;
  }
  let list;
  if (!fromMatch.length) {
    list = packAreas();
  } else {
    const seen = new Set();
    const out = [];
    for (let i = 0; i < fromMatch.length; i++) {
      const a = fromMatch[i];
      if (!a) continue;
      seen.add(a.id);
      out.push(a);
    }
    const pack = packAreas();
    for (let i = 0; i < pack.length; i++) {
      const a = pack[i];
      if (!a || seen.has(a.id)) continue;
      out.push(a);
    }
    list = out;
  }
  if (match) match._areasCache = { src: match.mapAreas, list };
  return list;
}

function areaById(match, id) {
  const fromMatch = matchAreas(match);
  for (let i = 0; i < fromMatch.length; i++) {
    if (fromMatch[i] && fromMatch[i].id === id) return fromMatch[i];
  }
  const pack = packAreas();
  for (let i = 0; i < pack.length; i++) {
    if (pack[i] && pack[i].id === id) return pack[i];
  }
  return null;
}

function inside(unit, area) {
  return (
    unit.x >= area.x &&
    unit.y >= area.y &&
    unit.x <= area.x + area.w &&
    unit.y <= area.y + area.h
  );
}

/** Pack areas carry a single `team`; Editor areas carry `teams` (+team = first). */
function areaTeamMatches(area, team) {
  if (Array.isArray(area.teams) && area.teams.length) {
    for (let i = 0; i < area.teams.length; i++) {
      if ((area.teams[i] | 0) === (team | 0)) return true;
    }
    return false;
  }
  if (area.team == null) return false;
  return (team | 0) === (area.team | 0);
}

/** If the unit is inside an EnterArea command and has no order yet, take it. */
export function claimAreaOrder(unit, match) {
  if (!unit || unit.role === 'player' || unit.areaOrder) return;
  const list = allAreas(match);
  for (let i = 0; i < list.length; i++) {
    const area = list[i];
    if (!area || area.condition !== 'EnterArea' || area.action !== 'MoveTo') {
      continue;
    }
    if (!areaTeamMatches(area, unit.team)) continue;
    if (!inside(unit, area)) continue;
    const target = areaById(match, area.target);
    if (!target) return;
    unit.areaOrder = {
      fromId: area.id,
      targetId: target.id,
      x: target.x + target.w * 0.5,
      y: target.y + target.h * 0.5,
    };
    return;
  }
}

/**
 * The claimed order as a plain path goal for the shared bot pipeline.
 * Area/Block spawns send no special behaviour — this is just one more goal
 * source feeding decideEnemyActions, exactly like a march/chain goal.
 * Radius matches steerAreaOrder's arrival distance; arrival itself is
 * cleared by steerAreaOrder when the unit next checks, or the order simply
 * stops being fed once dist < radius (stage holds position).
 */
export function areaOrderGoal(unit) {
  const order = unit && unit.areaOrder;
  if (!order) return null;
  if (Math.hypot(order.x - unit.x, order.y - unit.y) < 48) return null;
  return { x: order.x, y: order.y, radius: 48 };
}

/** Unit direction toward the order. Clears the order on arrival. */
export function steerAreaOrder(unit) {
  const order = unit && unit.areaOrder;
  if (!order) return null;
  const dx = order.x - unit.x;
  const dy = order.y - unit.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 48) {
    unit.areaOrder = null;
    return null;
  }
  return { dx: dx / dist, dy: dy / dist };
}
