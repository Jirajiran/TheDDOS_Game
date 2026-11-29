# AI Unit Archetypes

> **สารบัญสรุปประจำไฟล์:** กำหนดการเชื่อมโยงพฤติกรรม AI ทั้ง 10 ประเภทผ่านข้อมูลใน `unit_archetypes.json` / `archetypes.json` โดยไม่ต้องแก้ไขโค้ด Stage กลาง พร้อมกลไกกันรุมป้อมและ Live-time Weapon Override  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/ai/NextPlan/02_1_unit_archetypes_part1.md`, `02_2_unit_archetypes_part2.md`

## สารบัญ
1. กลไกเชื่อมโยงข้อมูล (Bridge Architecture)
2. ตารางสรุป AI Archetypes (ยูนิต 1–10)
3. กฎพิเศษและป้องกันการรุมป้อม (Prevent Dogpiling)

---

## 1. กลไกเชื่อมโยงข้อมูล (Bridge Architecture)

1. `archetypes.json` กำหนด `allowedGoals`, `targetPriorityList` และ `behaviorFlags` ต่อชนิดยูนิต
2. **Event / Perception** สแกนเป้าหมายตามลำดับใน `targetPriorityList`
3. **Mediator** คำนวณคะแนนเฉพาะ Goal ที่อยู่ใน `allowedGoals` (เช่น ไม่มี `SURVIVE_RETREAT` = สู้จนตาย)
4. **Stage Execution** อ่าน Blackboard แล้วส่ง Action มาตรฐานเข้า Unified Input Pipeline

---

## 2. ตารางสรุป AI Archetypes (ยูนิต 1–10)

| ID | บทบาท | Allowed Goals หลัก | เป้าหมาย & พฤติกรรมสำคัญ (`behaviorFlags`) |
|---|---|---|---|
| `GRUNT_BASIC` | 1. ทหารพื้นฐาน | Destroy, Eliminate, Retreat, Heal, Regroup | ระยะกลาง · ถอยเมื่อ HP ≤ 25% |
| `SUICIDE_BERSERKER` | 2. หน่วยกล้าตาย | Destroy, Eliminate | ประชิดสุด (`relentless: true`) · ไม่ถอยไม่ฮีล |
| `STEALTH_SNIPER` | 3.1 ซุ่มยิงระยะไกล | Eliminate Player, Retreat | เน้น `PLAYER` · หนีเมื่อเข้าใกล้ (`fleeOnApproach`) · ถอย HP ≤ 50% |
| `STEALTH_SHADOW_MELEE` | 3.2 นินจาดาบประชิด | Eliminate Player, Target | ประชิด `PLAYER` · ตีเฉพาะบล็อกที่ขวางทาง (`ignoreNonPathObstacles`) |
| `STEALTH_ASSAULT_HEAVY` | 3.3 เกราะหนักตีป้อม | Eliminate Target, Destroy | เน้น `BLOCK_TURRET` → `BLOCK_OTHER` ระยะใกล้ |
| `STEALTH_DEMOLITION_SIEGE` | 3.4 ยิงถล่มป้อมไกล | Eliminate Target, Destroy | เน้น `BLOCK_TURRET` จากระยะไกล (`LONG_RANGE`) |
| `SUPPORT_MEDIC` | 4.1 หน่วยพยาบาล | Seek Heal, Regroup, Retreat | รักษา `ALLY_UNIT` เลือดต่ำสุดในกลุ่มเดียว (`stayInBackline`) |
| `COWARD_UNIT` | 5. หน่วยขี้ขลาด | Eliminate Target, Retreat, Regroup | ใช้ระบบ **Morale**: โดนยิงลด 40 · <30 หนี/แตกแถว · ฟื้น +15/s |
| `COMMANDER_LEADER` | 6. ผู้บัญชาการกลุ่ม | Hold Sector, Regroup, Eliminate | เป็น `Local General` + Centroid รวมพล · ออร่า 300px ลดเสีย Morale 50% (ตาย = ลูกน้องเสีย Morale 50%) |
| `COMBAT_ENGINEER` | 7. ช่างเทคนิค | Repair, Place Trap, Eliminate | ซ่อม `BLOCK_TURRET`/`BLOCK_OTHER` ฝ่ายเดียวกัน · วางป้อม/กับดักที่ทางแคบ |
| `SHIELD_VANGUARD` | 8. แท็งก์ถือโล่ | Protect Ally, Engage, Hold | มี `ShieldCollider` (60px) + สกิล `TAUNT_ROAR` ดึง Aggro · ถอย HP ≤ 5% |
| `FLANK_SKIRMISHER` | 9. หน่วยโฉบฉวย | Eliminate, Flank, Retreat | ยิง Burst 2.0s → Trigger `FLANK_POSITION` โอบข้าง |
| `DYNAMIC_PHASE_BOSS` | 10. บอสสลับเฟส | Phase 1: Eliminate/Hold · Phase 2: Suicide | HP >50%: `LAZER` + `SPEED_BOOST` (ไกล) → HP ≤50%: `MELEE_SAW` + `MELEE_DASH` |

---

## 3. กฎพิเศษและป้องกันการรุมป้อม (Prevent Dogpiling)

- **สูตรเลือกป้อม (Prevent Dogpiling):** $\text{Score} = \text{distanceToTurret} + (\text{currentAttackersCount} \times K) - \text{turretPriorityScore}$ (ค่ามาก = น่าสนใจน้อยลง ยูนิตจึงกระจายไปตีป้อมอื่น)
- **Live-time Weapon Override:** หากยูนิตเก็บปืนใหม่ (เช่น Sniper) ตัวปืนจะ Override `preferredRange` และ Stage Behavior ทันทีโดยไม่ต้องสร้าง Class ใหม่
- **Unified Action Payload:** ทุกยูนิตส่ง Action รูปแบบ `{ tick, unitId, actionType, payload }` รองรับ Deterministic & Memento 100%
