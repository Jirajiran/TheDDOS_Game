# Unit / Weapon / Turret / Input

> **สารบัญสรุปประจำไฟล์:** อธิบายโครงสร้างร่วมของ `ClassUnit`, ระบบอาวุธและแคชกราฟิก (`WEAPON_REGISTRY`), การใช้ Registry ร่วมกับป้อมปืน (`Turret`), และท่อรับคำสั่งกลาง `Unified Input Pipeline`  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/unit/`, `weapon-item/`, `turret/`, `input/`

## สารบัญ
1. Unit — ClassUnit
2. Weapon · Item & Art Cache
3. Turret
4. Input — Unified Pipeline & INTERACT

---

## 1. Unit — ClassUnit

- **แหล่งข้อมูล:** ระเบียนยูนิตทั้งหมดอยู่ที่ `data/pack/units.json` (HP, ความเร็ว, สกิล, ชุดเริ่ม, เป้าหมาย, ธงพฤติกรรม) และอ้างอิงโมเดลจาก `js/assets/closedCatalog.js`
- **โครงร่วม (Shared Architecture):** `PLAYER`, `ENEMY_DEFAULT`, `GRUNT_BASIC` ใช้โครง `ClassUnit` เดียวกัน — ระเบียนยูนิตไม่ผูกติดกับทีมหรือคน/บอท (กำหนดตอน Spawn)
- **การสวมใส่ (`startingLoadout`):** `currentSlot` ระบุปืนที่ถืออยู่; เกราะและโล่เปิด `active` ได้อย่างละ 1 ชิ้นเท่านั้น
- **ชั้นปิดศิลป์/เสียง:** ไฟล์ภาพ/เสียง (`data/pack/audio.json`) จัดเตรียมโดยผู้สร้าง เอดิเตอร์จัดได้เฉพาะ ID ที่มีอยู่

---

## 2. Weapon · Item & Art Cache

- **Single Registry:** ใช้ `WEAPON_REGISTRY` ร่วมกันทั้งการยิง, Craft และ Hotbar
- **กติกา Cache กราฟิกปืน (`Asset/AssetSVG/Unit/Unit_Template.svg`):**
  1. ช่วง Boot/Loading (`equip_art_cache` timeout 60s) เรียก `preloadEquipArtCache` → แรสเตอร์ภาพ `Weapon_*` ลง Map ครั้งเดียว
  2. ตอนวาดในเกมอ่านจาก Map ทันที (ห้ามแรสเตอร์ใหม่ทุกเฟรม)
  3. ปืนในมือและป้อมใช้ `getWeaponBtnImage` (`Weapon_*`), ฮอตบาร์ใช้ `getWeaponIconHref` (`Icon_*`) แต่ Logic ยังอ้างอิง Weapon ID (เช่น `M1991`)

---

## 3. Turret

- **กฎเหล็ก:** **ห้ามแยก JSON อาวุธของป้อมออกจาก Registry กลาง** — ป้อมปืนและ Base ใช้ `weaponId` เดียวกับปืนผู้เล่น พร้อมเปิด `infiniteAmmo: true`
- **การวาด:** ฐานบล็อกคงที่ ส่วนชั้นปืนหมุนตาม `turretAimRad` ใน `drawTurretGun` (`js/view/render.js`) โดยดึงภาพจาก `getWeaponBtnImage(weaponId)`

---

## 4. Input — Unified Pipeline & INTERACT

- **หลักการ:** ทั้งคนและ AI ส่ง Action เข้าท่อเดียวกัน; UI/Hub ห้ามหักไอเทมเอง ต้องให้ Simulation หักหลัง Action สำเร็จ (เช่น `tryPlace` → `consume`)
- **High-Level INTERACT Flow:**
  1. กดปุ่ม `E` หรือ `btn_interactive` → `dispatchUi('interact')` ตั้งค่า `state.pendingInteract`
  2. เฟรมถัดไป (`js/app/playSession.js`) ส่ง `ActionType.INTERACT` เข้า `tickMatch`
  3. Simulation (`tryInteract` ใน `js/sim/block.js`) เลือกบล็อกใกล้สุดใน `interactRadius`:
     - **ประตู:** สลับสถานะเปิด/ปิด
     - **Generator / Base:** ตั้ง `pendingUi` เปิดแผงรับทรัพยากร (กดซ้ำขณะเปิด = ปิดแผง ไม่ส่ง Action ซ้ำ)
     - **Factory (`FACTORY_WEAPON`):** ตั้ง `pendingUi` ชนิด `upgrade`
  4. ปุ่ม Take เข้า `pendingTake` → ส่ง `TAKE_FACTORY` เฟรมถัดไปเพื่อฝาก/รับปืน (ไม่รับเพิ่มระหว่างกำลังอัปเกรด) · การรีโหลดใช้ปุ่ม `R`
