# Studio Architecture & Activation

## Directory Architecture

```text
.agents/SkillsToolForGame/
├── STUDIO_INDEX.md
├── studio-architecture.md
├── tools/
│   ├── SortedWord.py          # text + JS/TS/Py symbol search
│   ├── agent_cli.py           # scan | mermaid | xml | search | symbol
│   ├── asset_validator.py
│   ├── playtest_bot.py
│   └── mermaid_desktop_app.py
└── skills/
    ├── game-studio-orchestrator/SKILL.md   # Mode A–H router
    ├── SkillSortWord/SKILL.md              # how to run the tool
    └── adjacent-scope-prompt-advisor/SKILL.md # single-agent plan → code → diff → tests

.cursor/
├── rules/     # always / glob guardrails (incl. living-documentation, game-studio-core)
└── skills/    # token-safe-work, reply-understanding, OOP pack

Doc/
├── 00_Doc_Index.md
├── 01_blueprint/LIVING_STATE.md
└── 99_Archive/studio_knowledge/   # moved domain essays (not skills)
```

## Activation Matrix (สั้น)

| Need | Activate |
| :--- | :--- |
| ไม่รู้สัญลักษณ์อยู่ไหน | SortedWord tool |
| บัคจุดเดียวรู้พาธ | ไม่บังคับ tool · แก้ตรง |
| วางแผนและลงมือแก้ด้วย agent เดิม | `skills/adjacent-scope-prompt-advisor` |
| อัปเดตความจำโปรเจกต์ | living-documentation rule → LIVING_STATE |
| OOP audit | `.cursor/skills/*` |
| Deploy / SVG / Bitmap / Audio | rules คู่ชื่อ |
