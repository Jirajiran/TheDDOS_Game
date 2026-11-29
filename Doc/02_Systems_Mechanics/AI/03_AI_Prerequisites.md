# AI Prerequisites (Skill · Collider · Local Group)

> **สารบัญสรุปประจำไฟล์:** สเปกโครงสร้างพื้นฐานของ Engine เพื่อรองรับระบบสกิล (Active/Passive), Area Trigger (กับดัก/ฮีล/ออร่า), Local Group Manager, โล่กันกระสุน/Taunt และระบบซ่อมสิ่งก่อสร้าง  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/ai/NextPlan/03_1_prerequisites_spec_part1.md`, `03_2_prerequisites_spec_part2.md`

## สารบัญ
1. ระบบ Skill & Passive Component
2. ระบบ Area Collider & Trigger Engine
3. ระบบ Local Group General Manager
4. ระบบ Shield Interception, Taunt & Repair Pipeline

---

## 1. ระบบ Skill & Passive Component

- **Active Skill (`ActionType: "CAST_SKILL"`):** ส่ง Payload `{ skillId, targetPosVec2, targetEntityId }` ผ่าน Unified Input
- **วงจร Active Skill (4 เฟส):** `READY` → `CASTING` (ถูกขัดได้) → `ACTIVE EFFECT` (`activeTimer`) → `COOLDOWN` (`cooldownTimer`) → `READY`
- **Passive Component Matrix:**
  - *Static Passive:* คูณค่า Stat ทันทีเมื่อเกิด (เช่น Speed × 1.15)
  - *Conditional Passive:* ตรวจสอบเงื่อนไขต่อเฟรม (เช่น HP < 50% ได้ `speedBuff = 1.3`)

---

## 2. ระบบ Area Collider & Trigger Engine

ใช้ตัวสะสมเวลา (`accumulator += dt` ≥ `intervalSec`) เพื่อประหยัด CPU:

| โหมด Trigger | ตัวอย่าง | การทำงานเมื่อเข้าเงื่อนไข |
|---|---|---|
| `ONE_SHOT` | Landmine | ทำ AoE Damage ใส่ศัตรู + ทำลายตัวเอง 100% `maxHp` |
| `CONTINUOUS_TICK` | Heal Pad / Morale Aura | ส่งผลฟื้นฟู/บัฟทุกๆ `intervalSec` (ไม่เสีย HP ตัวเอง) |
| `DURABILITY_TRAP` | กับดักหนาม/ไฟฟ้า | ทำดาเมจใส่เป้าหมาย + หัก HP ตัวเองตาม % (พังเมื่อครบโควตา) |

---

## 3. ระบบ Local Group General Manager (`js/ai/local_group_manager.js`)

1. **Detection:** ใช้พัด Raycast ด้านหน้า 45° (1 → 3 → 5 เส้น) + วง Pi-radius เล็กกันประชิดหลัง
2. **Steering Budget:** มีโควตาหักเลี้ยวหลบสิ่งกีดขวาง (~10 จุด); หากหมดงบและยังติดทาง ให้สั่งโจมตีสิ่งกีดขวางทันที
3. **Detach & Rejoin:** หากแยกจากกลุ่มหลัก Local General จะสร้างทางโอบ/หลบเฉพาะกลุ่ม แล้วสลายตัวเมื่อกลับถึงจุดหมาย
4. **Commander Aura:** ลดอัตราเสีย Morale 50% และล็อกกันหนี (`lockRetreat: true`)

---

## 4. ระบบ Shield Interception, Taunt & Repair Pipeline

- **CCD Shield Collider:** ตรวจ Raycast/Projectile ชน `ShieldCollider` ด้านหน้าก่อนถึง Unit Main Collider เพื่อหักล้างดาเมจตาม `armorType`
- **Taunt Engine (`TAUNT_ROAR`):** สร้าง Pulse Collider ส่ง Event `TAUNT_TRIGGERED` บังคับเขียนเป้าหมายให้ศัตรู/ป้อมหันมาล็อก Shield Vanguard
- **Unified Melee & Repair Matrix:** ใช้ท่อ Melee เดียวกันแยกผลตามเครื่องมือ:
  - **Axe:** ทำดาเมจปกติใส่ยูนิต + แรงพิเศษใส่สิ่งก่อสร้างศัตรู
  - **Wrench:** ซ่อมแซม (`+HP`) เฉพาะสิ่งก่อสร้างฝ่ายเดียวกันผ่าน `INTERACT_OBJECT { interactType: "REPAIR" }` (ไม่ฮีลยูนิตสิ่งมีชีวิต)
  - **AI Placement:** ใช้ Stage `PLACE_BLOCK` วาง `BLOCK_TURRET` / `BLOCK_TRAP_MINE` บนกริด L3 ที่ว่าง
