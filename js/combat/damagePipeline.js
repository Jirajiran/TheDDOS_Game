/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getDamageMult } from '../defs/damageResolver.js';

/**
 * Computes armor mitigation and resistance percentage.
 * Armor / Damage Multiplier Matrix is primary; Resist % is secondary (clamped 0% to 200%).
 */
export function scaledHitDamage(amount, damageType, armorType, resistPercentMap) {
  if (!(amount > 0)) return amount;
  
  // 1. Primary: Armor / Damage Multiplier Matrix
  const baseMult = getDamageMult(damageType || 'DEFAULT', armorType || 'DEFAULT');
  let finalDamage = amount * baseMult;

  // 2. Secondary: Resist % (supports preset / clear percentages: 0, 10, 25, 50, 80, 99, 200)
  if (resistPercentMap && typeof resistPercentMap === 'object') {
    const rawResist = resistPercentMap[damageType || 'DEFAULT'] != null
      ? resistPercentMap[damageType || 'DEFAULT']
      : resistPercentMap.DEFAULT != null
        ? resistPercentMap.DEFAULT
        : 0;
    
    // Clamp bounds 0 to 200%
    const resistPct = Math.max(0, Math.min(200, Number(rawResist) || 0));
    // Resist reduces damage: damage * (1 - resist / 100)
    const resistMult = 1 - (resistPct / 100);
    finalDamage *= resistMult;
  }

  return Math.max(0, finalDamage);
}
