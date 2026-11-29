# Editor (`editor.html`)

> **สารบัญสรุปประจำไฟล์:** สเปก Map & Object Editor (แนวคิด Warcraft Editor) สำหรับจัดวางพื้นที่, ตารางเกิด, ยูนิต, อาวุธ, บล็อก, กติกาทีม และการส่งออกแมพ JSON รวมถึง Pipeline `Art Pool (64×64)` และคิวงานรองรับหลายแมพ  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/editor/` (`README.md`, `DocEditor.txt`), `99_Archive/99_log_legacy/editor-multi-map-queue.md`

## สารบัญ
1. สถานะหน้า Editor และโครงสร้าง 3 ชั้น
2. ฟังก์ชันหลัก: แผนที่ (ซ้าย) และแผงชนิดข้อมูล (ขวา)
3. Art Pool (64×64 Lineless Pixel Art) & Test Play Handoff
4. คิวงานพัฒนาต่อ (Multi-Map Queue)

---

## 1. สถานะหน้า Editor และโครงสร้าง 3 ชั้น

- **ขอบเขต:** อยู่ที่ `editor.html` (แยกจาก `index.html`); **แพ็กความจริงอยู่ที่ `data/pack/` เท่านั้น** (`CLoneEditor/vanilla/data/pack/` ไม่ใช่ความจริง)
- **การทำงานพื้นฐาน:** เปิดผ่าน HTTP เท่านั้น · สร้าง/Import/Export แมพ JSON แบบ `1 ไฟล์ = 1 แมพ` · ใช้แคชเฉพาะแท็บ (`New map` ล้างแคช)

| ชั้นของ Editor | ไฟล์ที่เกี่ยวข้อง | สิ่งที่ทำได้ |
|---|---|---|
| **ชั้นปิด (Import)** | `js/assets/closedCatalog.js`, `data/pack/audio.json` | เลือกใช้ ID ที่มีอยู่เท่านั้น (ไม่เพิ่มไฟล์ศิลป์ในหน้านี้) |
| **คลังชนิด (Object)** | `units.json`, `items.json`, `skills.json`, `weapons.json` | ตั้งค่าระเบียนแต่ละ ID |
| **แมป (Terrain/Areas)** | `game_pack.json`, `areas.json`, `spawns.json` | วาง Area, ตารางเกิด, และทีมของแมป |
| **การแสดงผลร่วม** | `presentation.json` | ใช้ร่วมทุกแมป (ไม่แก้จากแผงแมป) |

---

## 2. ฟังก์ชันหลัก: แผนที่ (ซ้าย) และแผงชนิดข้อมูล (ขวา)

- **แผนที่ (ซ้าย):** กริด Path ช่องละ `1024px` (ตั้งได้ 1–8 ช่องต่อด้านตอนสร้าง) · ซูม/แพนกล้อง, ลากสี่เหลี่ยม Area ตั้ง `Condition` (`EnterArea` + ทีม 1–6) และ `MoveTo` · รองรับ Multi-select, Marquee, Drag-place vector A→B และ Bake/Check Graph
- **แผงขวา (7 แท็บ):**
  1. **พื้นที่ (Areas)** และ **ตารางเกิด (Spawns):** แถวเวฟบอทล็อกเลข Wave ตามราง; แยกแถว `Host` (ลบไม่ได้) และ `Player` (เพิ่มตามทีมได้)
  2. **ยูนิต (Unit):** ตั้ง `id`, `model`, `startingLoadout`, `skills` (3 ช่อง), `currentSlot`, `hpRange`, `drops` (ไม่กำหนดทีมในแท็บนี้)
  3. **ปืน (Weapons):** รวม Gun และ Melee (`TOOL`); พรีวิวแสดง `Default_skin_1` ถือปืนตามท่า `hold_Gun` / `hold_Gun_2`
  4. **ชนิดไอเท็ม:** แยกกลุ่ม `Block` (รวม Door/Gen/Factory/Base), `Turret` (`weaponId`), `Resource` (รวม `AMMO_*`), `Item` (Armor/Shield) · รองรับสวิตช์ `editorCraft`
  5. **สกิล (Skills):** รวม `WIRE`, `HEAL` และหัวชั้นปิด `BACKPACK_T1–T3`
  6. **กติกา (Rules):** ตั้งทีม 1–6 (`hostileTo` / `allyTo` · `Nature` อยู่นอกทีม), `seatCap = 12`, และตาราง `ArmorType`

---

## 3. Art Pool (64×64 Lineless Pixel Art) & Test Play Handoff

- **Art Pool Pipeline (ตอน Loading):**
  1. Parse SVG ต้นฉบับครั้งเดียวต่อ Pack → วัด `SizeView` และ Overflow
  2. Rasterize แล้ว Downsample เป็น **64×64 ต่อช่อง SizeView** (สไตล์ Lineless Pixel Art + Hard Alpha + Quantize สี)
  3. **เกมหลัก:** Bake แยกชั้น (`body/arm/top/bottom`) เพื่อคงแอนิเมชัน ส่วน Editor ใช้รูป Composite สำหรับ Thumbnails ได้
- **Test Play Pipe:** ใช้ `resolvePlayMap` ท่อเดียวกับเมนูกลาง ส่งผ่าน `sessionStorage` (`theddos_editor_testplay`) → `index.html` สร้างโลกด้วย `createWorld({ skipEdgeAreas })`

---

## 4. คิวงานพัฒนาต่อ (Multi-Map Queue)

1. ปรับ UX หน้า `editor.html` ให้วางของและนำทางชัดเจนขึ้น
2. วาด/วางตำแหน่ง Unit & Block ตามชั้น `map-path` (Set A)
3. ทดสอบเล่นใน Editor ด้วยกฎ Engine ชุดเดียวกับเกมหลัก *(ดำเนินการหลักแล้วผ่าน `sessionStorage`)*
4. Export แมพ JSON → ลงทะเบียนใน List เมนูให้เลือกเล่นได้หลายแมพแบบ Data-driven
5. รองรับค่าตั้งจาก Editor ในโหมด Multiplayer `alone`
6. **Multiplayer Database (ภายหลัง/ต้องมี Server):** ทำเฉพาะหลัง Static หลายแมพสมบูรณ์แล้วเท่านั้น
