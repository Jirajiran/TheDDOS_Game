---
name: game-studio-orchestrator
description: >-
  Game studio intent router (Modes A–H). Classify user intent then open the
  matching Doc hub / tool — not a dump of all domain knowledge.
---

# Game Studio Orchestrator (8-Mode Router)

อ่าน `Doc/00_Doc_Index.md` ก่อนงาน Doc · สถานะส่งมอบดู `Doc/01_blueprint/LIVING_STATE.md`

## Mode Router

| Mode | Trigger | Action |
|------|---------|--------|
| **A** | วางสเปกยาว / ข้อความ LLM อื่น | แยกสาระ → อัปเดต `Doc/01_blueprint` หรือ `02_Systems_Mechanics` |
| **B** | บัคจุดเดียว / รู้พาธ | แก้ตรงจุด · **ไม่บังคับ** SortedWord |
| **B+** | บัคแต่ไม่รู้ชั้น/สัญลักษณ์ | รัน SkillSortWord (`tools/SortedWord.py --search` / `--symbol`) แล้วค่อยเปิดไฟล์ |
| **C** | เสนอฟีเจอร์ / trade-off | Pros/Cons ก่อนโค้ด · เทียบ 5 คติใน blueprint |
| **D** | บาลานซ์ | แก้ `data/pack/*.json` ผ่าน defs API · ไม่ hardcode |
| **E** | รีแฟค / หนี้เทคนิค | OOP skills ใน `.cursor/skills/` + mermaid ถ้าต้องการภาพรวม |
| **F** | mock / placeholder | stub ตามสัญญา pack · ไม่ฝังกติกาใน UI |
| **G** | schema / migration | mapDoc sanitize + version-safe fields |
| **H** | อาการขัดแย้ง / เดา UI | ตรวจ runtime / Inspector ก่อนแก้สุ่ม |

## Tools

```bash
python .agents/SkillsToolForGame/tools/SortedWord.py . --search <word>
python .agents/SkillsToolForGame/tools/agent_cli.py symbol --dir . -q <name>
```

## Rules (บังคับแยกไฟล์)

- `.cursor/rules/web-game-architect.mdc` · `Deploy` · `AssetSVG` · `Bitmap` · `Audio`
- `.cursor/rules/game-studio-core.mdc` — ค้นหาเมื่อไม่รู้ชั้น + ไม่ซ้ำ asset

## ไม่เก็บในสกิลนี้

- ความรู้ AI/GOAP กว้าง → `Doc/99_Archive/studio_knowledge/`
- โปรโตคอลอัปเดต Doc → rule `living-documentation` + `LIVING_STATE.md`
