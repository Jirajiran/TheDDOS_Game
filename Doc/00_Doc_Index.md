# DocTheDDoss — สารบัญหลักเอกสารพัฒนาเกม (Master Index)

> เอกสารฉบับปรับปรุงหลังทำ Audit & Streamlining (ลดความซ้ำซ้อนและเนื้อหายาวเกินจำเป็น คงเฉพาะสเปกที่พร้อมใช้งานจริงตามสเกล **Set A**)  
> **กฎการใช้งาน:** อ่านเฉพาะไฟล์ที่เกี่ยวกับงาน และเปิดอ่านหัวข้อจาก **สารบัญสรุปประจำไฟล์** ด้านบนสุดของแต่ละไฟล์

---

## โครงสร้างเอกสารทั้งหมด

| โฟลเดอร์ / ไฟล์ | หน้าที่และขอบเขตของเอกสาร |
|---|---|
| **`01_blueprint/แผนงานและสถาปัตยกรรมระบบพัฒนาเกม.md`** | Master Blueprint v1.0.0: 5 คติหลัก, สเกล Set A (`1024/512/256/64`), BaseChunk Masking, ระบบต่อสู้/คราฟต์, และ Game Loop |
| **`02_Systems_Mechanics/01_Map_Blocks_WorldGen.md`** | โครงสร้าง Map-Path, ไฟล์แมปใน `data/pack/`, ระบบวางบล็อก L3 Snap, และขอบเขต World-Gen (Deferred) |
| **`02_Systems_Mechanics/02_Unit_Weapon_Turret_Input.md`** | โครงสร้าง `ClassUnit`, `WEAPON_REGISTRY` + แคชกราฟิกปืน, กฎป้อมปืน (`infiniteAmmo`), และ `Unified Input / INTERACT` |
| **`02_Systems_Mechanics/03_Data_Pack_Spine.md`** | สัญญาข้อมูล `pack_manifest.json` (v1.2), หน้าที่ไฟล์ JSON ใน `data/pack/`, และ Runtime API (`js/defs/api.js`) |
| **`02_Systems_Mechanics/AI/01_AI_Stage_Engine.md`** | สถาปัตยกรรม AI (`Event → Blackboard → Mediator → Stage → Unified Input`), Sense Field, 7 กฎเหล็ก, และ Refactor 2026 |
| **`02_Systems_Mechanics/AI/02_AI_Unit_Archetypes.md`** | ตารางพฤติกรรม AI Archetypes 1–10 (`allowedGoals`, `targetPriorityList`, Morale/Boss) และสูตรกระจายเป้าป้อม |
| **`02_Systems_Mechanics/AI/03_AI_Prerequisites.md`** | สเปกโครงสร้างพื้นฐาน Engine: Skill Timeline, Area Triggers, Local Group Manager, Shield/Taunt, และ Repair Pipeline |
| **`02_Systems_Mechanics/AI/04_AI_Future_Plans.md`** | แผนอนาคต AI (ยังไม่ลงโค้ด): Navigation ด้วย Area ขอบ + DFS ใน Chuck และระบบ `Record-Goal` สำหรับ Mod |
| **`04_UI_UX/01_UI_HUD_Menu.md`** | สเปก DOM HUD (`FACTORY_WEAPON` upgrade panel, แถบเลือดบล็อก, Inventory UI), งาน `menu-net` เฟสหน้า, และ `Hash Display` ที่พักไว้ |
| **`06_Tech_Shell_Editor/01_WebShell_Bootstrap.md`** | วงจร Bootstrap (`Two-Gate + Gate 2b First Paint`), การจัดการ Cache/HTTP, และตารางดีบักอาการจอดำ/โหลดค้าง |
| **`06_Tech_Shell_Editor/02_Editor.md`** | สเปก Map/Object Editor (`editor.html`), 7 แท็บข้อมูล, `Art Pool 64×64` Pipeline, Test Play Handoff, และคิว Multi-Map |
| **`99_log/README.md`** | สรุปตัวชี้บันทึกงานเก่าและคิวงานที่ถูกย้ายไปรวมในเอกสารหลักแล้ว |
| **`99_Archive/`** | คลังเก็บต้นฉบับประวัติแชท, สเกลเก่า 800/400/200/100 (`01_Master_Plan_Legacy_Scale800.md`), และเอกสารโดเมน/Shell/Log ดิบก่อนรวมเล่ม |

---

## กฎหลักประจำโปรเจกต์ (Set A Truth)
1. **สเกลพื้นที่จริง:** `Path = 1024px` · `L1 = 512px` · `L2 = 256px` · `L3 = 64px` (16×16 ช่องวางต่อ Path)
2. **หนึ่งความจริงต่อหัวข้อ:** ตัวเลขบาลานซ์และสเปกของเกมอยู่ที่ `data/pack/` เรียกผ่าน `js/defs/api.js` เท่านั้น
3. **Unified Input Pipeline:** ทั้ง Player, AI Unit และ Turret ส่ง Action ผ่านท่อกลางเดียวกัน
4. **ไม่ปนเอกสารเก่า:** หากต้องการอ้างเหตุผลเบื้องหลังหรือแชทเดิม ให้เปิดดูใน `99_Archive/` เท่านั้น

---

## ทางลัดโฟกัสงาน (`@` เฉพาะไฟล์ที่ต้องใช้)
- ภาพรวมระบบ & กฎเกม → `@DocTheDDoss/01_blueprint/แผนงานและสถาปัตยกรรมระบบพัฒนาเกม.md`
- แผนที่ / บล็อก / วางของ → `@DocTheDDoss/02_Systems_Mechanics/01_Map_Blocks_WorldGen.md`
- ยูนิต / ปืน / ป้อม / Input → `@DocTheDDoss/02_Systems_Mechanics/02_Unit_Weapon_Turret_Input.md`
- สัญญา `data/pack/` → `@DocTheDDoss/02_Systems_Mechanics/03_Data_Pack_Spine.md`
- ระบบ AI ทั้งหมด → `@DocTheDDoss/02_Systems_Mechanics/AI/`
- UI / HUD / Menu → `@DocTheDDoss/04_UI_UX/01_UI_HUD_Menu.md`
- Boot / Cache / จอดำ → `@DocTheDDoss/06_Tech_Shell_Editor/01_WebShell_Bootstrap.md`
- Map Editor / Art Pool → `@DocTheDDoss/06_Tech_Shell_Editor/02_Editor.md`
