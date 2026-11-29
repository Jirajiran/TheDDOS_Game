# Data Pack Definition Spine (OOP / DOP)

> **สารบัญสรุปประจำไฟล์:** กำหนดขอบเขตความรับผิดชอบระหว่าง Engine, ไฟล์ข้อมูล `data/pack/` (`pack_manifest.json` v1.2) และ Runtime API (`js/defs/api.js`) เพื่อไม่ให้โค้ดอ่าน Registry กระจัดกระจาย  
> **เอกสารอ้างอิงเดิม:** `99_Archive/99_log_legacy/oop-dop-definition-spine.md`

## สารบัญ
1. หลักการแยกชั้นข้อมูล (Engine vs Pack vs API)
2. รายการไฟล์ใน `data/pack/` (v1.2)
3. Runtime API & Combat Constraints

---

## 1. หลักการแยกชั้นข้อมูล

- **Engine:** จัดการ Capacity (Object Pools, Hit Tests, Unified Input)
- **Pack JSON (`data/pack/`):** เก็บ Definitions และตัวเลขบาลานซ์ทั้งหมด
- **API (`js/defs/api.js`):** จุดเข้าถึงข้อมูลกลาง (ต้องเรียกผ่าน API นี้แทนการดึง Config ตรงๆ)

---

## 2. รายการไฟล์ใน `data/pack/` (`pack_manifest.json` v1.2)

| ไฟล์ | เนื้อหาหลัก |
|---|---|
| `weapons.json` | นิยามอาวุธ (`burstIntervalSec`, Beam ไม่มีค่าความเร็วหลอก) |
| `armor.json` | ชนิดและไอเทมเกราะ |
| `damage_matrix.json` | ตารางตัวคูณ `damageType × armorType` |
| `blocks.json` | บล็อกที่วางได้และป้อมปืน (ยิงผ่าน `weaponId`) |
| `items.json` | ไอเทมใน Hotbar / Inventory |
| `skills.json` | นิยามสกิล (`CAST_SKILL`) |
| `archetypes.json` | AI Archetypes, ตาราง Wave และ `allowedGoals` |
| `actors.json` | ค่า Player และระยะรับรู้ศัตรู (`senseRadiusPath`) |
| `weapon_upgrades.json` | สูตรอัปเกรดปืนใน Factory |
| `craft.json` | หมวดหมู่และสูตรคราฟต์ |

---

## 3. Runtime API & Combat Constraints

- **Lookup API (`js/defs`):** `getWeapon`, `getBlock`, `getItem`, `getSkill`, `getArchetype`, `getActor`, `getWeaponUpgrade`, `resolveDamage`, `getDamageMult`, `getCraftRecipeById`, `pickEdgeSpawnPosition`, `loadDefinitionPack` (มี Compat Adapters รองรับ)
- **กฎการต่อสู้ที่ล็อกแล้ว:**
  - **Burst:** ยิงเรียงนัด (`burstCount × burstIntervalSec`) ไม่ใช่หักหลายนัดในเฟรมเดียว
  - **Shotgun:** กระจายเม็ดลูกปรายแบบ Deterministic ต่อเม็ด
  - **Hotbar Swap:** ดีเลย์ ≤ 0.1s (ล็อกห้ามสลับระหว่างยิง Burst หรือ Laser Beam)
  - **Sense vs Range:** การรับรู้ AI ใช้ `senseRadiusPath` ส่วนระยะยิงใช้ `maxDistancePath`
- **นอกขอบเขตเฟสนี้:** Terrain Rule47, BulletSkin Catalog, Pack แยกตามโหมด, และระบบอัปโหลด Asset ของผู้เล่น
