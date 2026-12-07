# DocTheDDoss — สารบัญหลักเอกสารพัฒนาเกม (Master Index)

> เอกสารฉบับปรับปรุงหลังทำ Audit & Streamlining (ลดความซ้ำซ้อน คงสเปก Set A)  
> **กฎ:** อ่านเฉพาะไฟล์ที่เกี่ยวกับงาน · เปิดจากสารบัญนี้ก่อน · สถานะส่งมอบ → `01_blueprint/LIVING_STATE.md`

---

## โครงสร้างเอกสารทั้งหมด

| โฟลเดอร์ / ไฟล์ | หน้าที่และขอบเขต |
|---|---|
| **`01_blueprint/แผนงานและสถาปัตยกรรมระบบพัฒนาเกม.md`** | Master Blueprint: 5 คติ, Set A (`1024/512/256/64`), BaseChunk, combat/craft, Game Loop |
| **`01_blueprint/LIVING_STATE.md`** | สถานะส่งมอบ · โดเมนที่เปลี่ยน · บัคค้าง (อัปเดตหลังงานใหญ่) |
| **`../DESIGN.md`** (repo root) | UI/UX governance — Tactical Red tokens · Editor layout locks · better-design workflow |
| **`.cursor/rules/theddos-editor-ui.mdc`** | Always-apply agent rule สำหรับ Editor CSS/HTML/JS |
| **`02_Systems_Mechanics/01_Map_Blocks_WorldGen.md`** | Map-Path, `data/pack/`, L3 Snap, World-Gen (Deferred) |
| **`02_Systems_Mechanics/02_Unit_Weapon_Turret_Input.md`** | ClassUnit, WEAPON_REGISTRY, turret `infiniteAmmo`, Unified Input |
| **`02_Systems_Mechanics/03_Data_Pack_Spine.md`** | `pack_manifest.json`, pack JSON, Runtime API (`js/defs/api.js`) |
| **`02_Systems_Mechanics/AI/01_AI_Stage_Engine.md`** | Event → Blackboard → Mediator → Stage → Unified Input |
| **`02_Systems_Mechanics/AI/02_AI_Unit_Archetypes.md`** | Archetypes, allowedGoals, Morale/Boss |
| **`02_Systems_Mechanics/AI/03_AI_Prerequisites.md`** | Skill Timeline, Areas, Shield/Taunt, Repair |
| **`02_Systems_Mechanics/AI/04_AI_Future_Plans.md`** | แผนอนาคต AI (ยังไม่ลงโค้ด) |
| **`03_domains/ai/`** | Stage records, combat damage pipeline, debug class notes |
| **`03_domains/editor/`** | Editor architecture + `DocEditor.txt` verification log |
| **`03_domains/unit/`** · **`map-path/`** | Spawn/loadout · pathing / chunks |
| **`03_domains/weapon-item/`** · **`turret/`** | Art Id vs Icon · pivot anchors |
| **`04_UI_UX/01_UI_HUD_Menu.md`** | DOM HUD, inventory, menu-net เฟสหน้า |
| **`06_Tech_Shell_Editor/01_WebShell_Bootstrap.md`** | Two-Gate boot, cache, จอดำ |
| **`06_Tech_Shell_Editor/02_Editor.md`** | `editor.html`, Art Pool, Test Play, multi-map queue |
| **`99_log/README.md`** | ตัวชี้บันทึกที่รวมเข้าเล่มหลักแล้ว |
| **`99_Archive/`** | ของเก่า + `studio_knowledge/` (GOAP/plugin essays จากสตูดิโอ) |

---

## กฎหลัก (Set A Truth)

1. **สเกล:** Path 1024 · L1 512 · L2 256 · L3 64  
2. **หนึ่งความจริงต่อหัวข้อ:** บาลานซ์ที่ `data/pack/` ผ่าน `js/defs/api.js`  
3. **Unified Input:** Player / AI / Turret ท่อเดียวกัน  
4. **ไม่ปนของเก่า:** ย้อนเหตุผลเฉพาะใน `99_Archive/`

---

## ทางลัดโฟกัสงาน

- ภาพรวม & กฎเกม → `01_blueprint/แผนงานและสถาปัตยกรรมระบบพัฒนาเกม.md`
- สถานะส่งมอบ / บัคค้าง → `01_blueprint/LIVING_STATE.md`
- แผนที่ / บล็อก → `02_Systems_Mechanics/01_Map_Blocks_WorldGen.md`
- ยูนิต / ปืน / ป้อม / Input → `02_Systems_Mechanics/02_Unit_Weapon_Turret_Input.md`
- pack → `02_Systems_Mechanics/03_Data_Pack_Spine.md`
- AI → `02_Systems_Mechanics/AI/` (+ รายละเอียด `03_domains/ai/`)
- UI / HUD → `04_UI_UX/01_UI_HUD_Menu.md`
- Boot / จอดำ → `06_Tech_Shell_Editor/01_WebShell_Bootstrap.md`
- Map Editor → `06_Tech_Shell_Editor/02_Editor.md` · `03_domains/editor/`
- Studio tools / modes → `.agents/SkillsToolForGame/STUDIO_INDEX.md`
