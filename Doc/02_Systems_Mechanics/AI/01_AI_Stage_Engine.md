# AI Stage Engine (Goal → Stage → Action)

> **สารบัญสรุปประจำไฟล์:** สถาปัตยกรรมหลักของระบบ AI แบบ Two-Layer (General + Unit Stage) ครอบคลุม 7 กฎเหล็ก, High-Level Logic Flow (`Event → Blackboard → Mediator → Stage → Unified Input`), Sense Field, พจนานุกรม Goals/Stages/Actions และสรุป Refactor ปี 2026  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/ai/` (`AI-Stage-Goals-and-Actions.txt`, `NextPlan/01_*.md`, `AI_Refactor_Summary_2026.md`)

## สารบัญ
1. สถาปัตยกรรมหลักและกฎเหล็ก 7 ข้อ
2. High-Level Logic Flow & Mediator
3. Sense Field & Data-Driven Rules (อัปเดต 2026-11)
4. พจนานุกรมกลาง (TargetKind · Goals · Events · Stages · Actions)
5. Refactor Summary 2026 (ไฟล์ Runtime จริง)

---

## 1. สถาปัตยกรรมหลักและกฎเหล็ก 7 ข้อ

- **สูตรจำสั้น:** `Input → Event (+Δpriority) → Mediator (argmax Goal) → GoalToStage → Stage (Blackboard → Action List) → Unified Input`
- **แยก 2 ชั้น:**
  - **General Layer (`js/ai/general.js`):** ปูเส้นทางระดับกลุ่ม (Path / L1 pivots + Sector) ไม่ให้ทุกยูนิตค้นทั้งแมพซ้ำซ้อน
  - **Unit Stage Layer (`js/ai/stages/*`):** อ่านเป้าจาก Blackboard แล้วออกคำสั่ง Action รายตัว

### กฎเหล็ก (MUST)
1. **Stages ห้ามรู้จักกัน:** Stage A ห้ามเรียก Stage B โดยตรง (Single Job Only)
2. **Mediator สลับ Stage:** เปลี่ยน Stage จากการเปรียบเทียบ Priority Integer ของ Goal เท่านั้น
3. **คืนค่าเป็น Actions เท่านั้น:** ห้ามแก้ไข HP, วาร์ป หรือข้าม Cooldown นอก `applyActions`
4. **แยก Goal ≠ Stage:** Goal = "สิ่งที่อยากได้ (+int)" / Stage = "วิธีทำตอนนี้"
5. **แยก Event ≠ Stage:** Event เขียน `Δpriority`, Target, หรือ Flags ลง Blackboard เท่านั้น
6. **Deterministic 100%:** Input/State เดิมต้องได้ Action เดิม (สุ่มได้เฉพาะ noise เบาๆ เช่น `strafe sign`)
7. **ไม่ Hardcode บทบาทใน Stage:** Stage รู้เพียงพิกัด/ID บน Blackboard (ไม่รู้ว่าจุดนั้นคือ Medic หรือ Cover)

---

## 2. High-Level Logic Flow & Mediator

1. **Perception:** ตรวจจับ Entity ใน `Sense Field` → แปลงเป็น `TargetKind + id`
2. **Event Processing:** คำนวณ `Δpriority` + จอง `combatTargetId` / `seekX,Y` ลง `Blackboard`
3. **Mediator Scoring (`js/ai/mediator.js`):** คำนวณ $\text{Priority[Goal]} = \text{baseWeight} + \text{eventBoost} + \text{factors}$ (เฉพาะ Goal ที่ Archetype อนุญาต) แล้วเลือก `activeGoal = argmax`
4. **Stage Execution:** แม็ป `GoalToStage[activeGoal]` → รัน Stage เดียว → ส่งคืน `Actions[]` เข้า **Unified Input Pipeline**

---

## 3. Sense Field & Data-Driven Rules (อัปเดต 2026-11)

- **Sense Field (`js/ai/senseIndex.js`):** จัดกลุ่มเฉพาะทีมที่มี `Team` (ไม่รวม Neutral) เรียงตามแกน X เพื่อ Query ด้วย Binary Search เฉพาะทีมใน `hostileTo`
- **Unlock Hard Gates:** `decideEnemyActions` ไม่หยุดทำงานเมื่อ `!basePlaced`; ฐานเป็นเพียงเป้าหมายคะแนนสูงไม่ใช่สวิตช์เปิด/ปิด AI
- **Area ≠ Shoot Target:** `ENGAGE` ยิงได้เมื่อมี `combatTarget` จริงเท่านั้น (`pathGoal` / `Area` ใช้เดินอย่างเดียว; ไม่มีเป้าให้เคลียร์ Aggro แล้วกลับ `REACH_PATH_GOAL`)
- **Visual & Separation:** ใช้ `skinGroupId` จากชีต `model`; กระสุนออกที่ `Arm_1` pivot

---

## 4. พจนานุกรมกลาง (TargetKind · Goals · Events · Stages · Actions)

- **TargetKind:** `PLAYER`, `ENEMY_UNIT`, `ALLY_UNIT`, `BLOCK_BASE`, `BLOCK_TURRET`, `BLOCK_OTHER`, `POINT_SEEK`
- **Actions (Unified Input):** `MOVE(dx, dy)`, `AIM(aimRad)`, `FIRE`, `RELOAD`, `PLACE`, `INTERACT`, `HARVEST`

| Goal (น้ำหนักตัวอย่าง) | Goal → Stage | หน้าที่หลักของ Stage |
|---|---|---|
| `SURVIVE_RETREAT` (900) | `RETREAT` | ถอยออกจากระยะคุกคาม (รอ Mediator จบถอย) |
| `SEEK_HEAL_POINT` (700) | `SEEK_POINT` | เดินไปพิกัด `seekX/Y` แล้วส่ง Event เมื่อถึง |
| `ELIMINATE_PLAYER` (500) | `ENGAGE` | เล็ง/ยิง `combatTarget*` และรักษาระยะ |
| `ELIMINATE_TARGET` | `ENGAGE` | โจมตียูนิตหรือป้อม/บล็อกที่จองบน Blackboard |
| `DESTROY_BASE` (400) | `ENGAGE` | โจมตี `BLOCK_BASE` เมื่ออยู่ในโซนฐาน |
| `REGROUP_ALLIES` | `REGROUP` | เดินเข้าหาจุดรวมกลุ่ม / Centroid ของเพื่อน |
| `REACH_PATH_GOAL` (100) | `APPROACH_PATH` | เดินตาม Pivots / `pathGoal` ของ General (Default) |

- **Events หลัก:** `HIT_BY_PLAYER_BULLET`, `HIT_BY_ENEMY_BULLET`, `LOW_HP`, `LEFT_GENERAL_SECTOR`, `SPOTTED_PLAYER`, `BASE_IN_RANGE`, `PATH_GOAL_REACHED`, `HEAL_POINT_AVAILABLE`

---

## 5. Refactor Summary 2026 (ไฟล์ Runtime จริง)

- `js/ai/blackboard.js`: แบ่งสัญญา 3 แกน (**Decision**, **Navigation**, **Survival**) และ `ensureBlackboard` ป้องกันค่า `NaN`
- `js/ai/mediator.js`: เคลียร์เป้าที่ตายแล้วก่อนให้คะแนน, ระบาย `eventQueue` **หลัง** `processUnitEvents`, ใช้ LOD (Combat คิดทุกเฟรม / นอกเหนือจากนั้นคิดทุก 4 `match.aiTick`)
- `js/ai/general.js`: กระจายวงกลมกลุ่มตาม `navigation.slotAngle` บน Pivot Chain
- **ข้อควรระวัง:** ใช้ `match.aiTick` เป็นตัวนับหลัก (ห้ามเคลียร์ `bb.events` ก่อน `processUnitEvents`)
