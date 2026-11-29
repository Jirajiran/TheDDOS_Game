# Map / Block / World-gen

> **สารบัญสรุปประจำไฟล์:** กำหนดกฎโครงสร้างแผนที่ระดับ Path/L1–L3, การวางบล็อกแบบ L3 Snap (`PlaceHold` / `BaseBlock`), ข้อมูลพื้นที่/ทีมใน `data/pack/` และสถานะของระบบ World-gen  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/map-path/`, `block/`, `world-gen/`

## สารบัญ
1. Map-Path & Spatial Hierarchy
2. Block / PlaceHold / BaseBlock
3. World-gen (สถานะปัจจุบัน)

---

## 1. Map-Path & Spatial Hierarchy

- **สเกลจริง (Set A):** `Path = 1024px` | `L1 = 512px` | `L2 = 256px` | `L3 = 64px` (16×16 ช่องวางต่อ 1 Path)
- **หนึ่งแมปหนึ่งชุดข้อมูล (`data/pack/`):**
  - `game_pack.json` — ข้อมูลหลักของแมป
  - `presentation.json` — ค่ากล้อง มุมภาพ และของดรอป
  - `rules.json` — กติกาคลื่นศัตรู (Wave)
  - `areas.json` — พื้นที่สี่เหลี่ยมและคำสั่ง (เช่น `EnterArea` → `MoveTo` ไป `target` · ซิมตรวจทีมแรกใน `area.teams`)
  - `spawns.json` — ตารางเกิดของบอท (Wave, เวลา, ทีม, พื้นที่, `ชนิดยูนิต:จำนวน`)
- **ระบบทีม:** สูงสุด 6 ทีม + แถว `Nature` แยกต่างหาก (แต่ละทีมระบุ `hostileTo`; `seatCap = 12` สำหรับโหมด PvP ในอนาคต)
- **จุดเกิดในเอดิเตอร์:** แยกแถว `Host` และ `Player` จากตารางเวฟ หากยังไม่ระบุพื้นที่ให้เกิดกลางตาราง `Path` (ดูรายละเอียดเพิ่มใน `06_Tech_Shell_Editor/02_Editor.md`)

---

## 2. Block / PlaceHold / BaseBlock

- **สถานะ V1:** รองรับการวางแบบ Snap ลงกริด **L3 (64×64)**, `BaseBlock (3×3)`, และ `Interact` ประตู/เจน/โรงงาน
- **High-Level Placement Flow:**
  1. ผู้เล่นเลือกบล็อกบน Hotbar → แสดง Ghost Grid Snap L3 (เขียว = วางได้ / แดง = ชน Unit หรือสิ่งก่อสร้าง)
  2. คลิกวาง → ส่ง `ActionType.PLACE` เข้า Unified Input Pipeline
  3. Simulation (`tryPlace`) ตรวจสอบสิทธิ์และพื้นที่ว่าง → วางบล็อกลง `occupancy` → หักไอเทมจาก Inventory (`consume`)
- **ข้อจำกัดปัจจุบัน:** Dictionary สิ่งก่อสร้างขนาดใหญ่แบบ Preset (L1/L2) ยังไม่เปิดใช้งานใน V1

---

## 3. World-gen

- **สถานะ:** แนวคิดเบื้องต้น (Deferred หลัง V1) — ปัจจุบันใช้แมพโล่ง (`Flat World`) เพื่อให้ผู้เล่นสร้างฐานและรับทรัพยากรจาก `BaseBlock` / `Generator` เป็นหลัก
- **แนวทางอนาคต:** สุ่มทรัพยากร (ต้นไม้, หิน, แร่) ตามโควตาต่อ 1 Path และใช้สูตรความเสียหายแบบ `ToolTier × ObjectType`
