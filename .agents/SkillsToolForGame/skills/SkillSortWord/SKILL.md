---
name: SkillSortWord
description: >-
  Text/symbol search aid for Agents (JS/TS/Python/md/json). Use when the
  symbol or layer is unknown — not required for single-file bugs with a known path.
---

# SkillSortWord — Search Aid (ไม่แทนการอ่านของ AI)

เครื่องมือค้นหาคำ / สัญลักษณ์ เพื่อลดการเปิดไฟล์ทั้งก้อน  
ผลลัพธ์ = `path:line` + kind → Agent ค่อยอ่านช่วงที่จำเป็น

## Tool path (ความจริง)

```text
.agents/SkillsToolForGame/tools/SortedWord.py
.agents/SkillsToolForGame/tools/agent_cli.py
```

## เมื่อไหร่ใช้

- ไม่รู้ว่าสัญลักษณ์อยู่ไฟล์/ชั้นไหน
- ต้องการความสัมพันธ์ class / function / export ข้ามโมดูล

## เมื่อไหร่ข้ามได้

- รู้พาธ+บรรทัดชัด (บัคจุดเดียว) → grep / อ่านช่วงนั้นพอ

## คำสั่ง

```bash
# ค้นข้อความ (รวม .js)
python .agents/SkillsToolForGame/tools/SortedWord.py . --search bakeTacticalData

# ค้นชื่อ function/class/const
python .agents/SkillsToolForGame/tools/SortedWord.py . --symbol sanitizeMapDoc

# CLI ห่อ
python .agents/SkillsToolForGame/tools/agent_cli.py search --dir . -q allowedGoals
python .agents/SkillsToolForGame/tools/agent_cli.py symbol --dir . -q applyEditorMap
python .agents/SkillsToolForGame/tools/agent_cli.py mermaid --dir .
```

Hub Doc: `Doc/00_Doc_Index.md` · สถานะส่งมอบ: `Doc/01_blueprint/LIVING_STATE.md`
