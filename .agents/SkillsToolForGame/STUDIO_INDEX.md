# Development Studio Master Index & Intent Routing

## Layout (ความจริงบนดิสก์)

```text
.agents/SkillsToolForGame/
  STUDIO_INDEX.md
  studio-architecture.md
  tools/          ← SortedWord.py, agent_cli.py, validators, …
  skills/         ← orchestrator + SkillSortWord + IDE prompt advisor

.cursor/skills/   ← token-safe, reply-understanding, OOP reviewers
.cursor/rules/    ← web-game-architect, game-studio-core, living-documentation, Deploy, AssetSVG, …
Doc/00_Doc_Index.md
Doc/01_blueprint/LIVING_STATE.md
```

## 1. Mode Router → skill / tool

| Intent | Route | Notes |
| :--- | :--- | :--- |
| **A** สเปกยาว / dump | `skills/game-studio-orchestrator` | เขียนลง `Doc/` |
| **B** บัคจุดเดียว (รู้พาธ) | แก้ตรง · `token-safe-work` | ไม่บังคับ SortedWord |
| **B+** ไม่รู้ชั้น/สัญลักษณ์ | `tools/SortedWord.py` + orchestrator | `--search` / `--symbol` |
| วางแผนและแก้โค้ด | `skills/adjacent-scope-prompt-advisor` | agent/model เดิม · ตรวจ sibling → แก้ → review diff → tests |
| **C** trade-off | orchestrator Mode C | |
| **D** บาลานซ์ | pack JSON + defs API | |
| **E** รีแฟค | `.cursor/skills/*-reviewer` | |
| **F–H** | orchestrator | |
| Living Doc | `.cursor/rules/living-documentation.mdc` | อัปเดต `LIVING_STATE.md` |

## 2. Tools

| Command | Path |
| :--- | :--- |
| Text / symbol / mermaid | `.agents/SkillsToolForGame/tools/SortedWord.py` |
| CLI wrapper | `.agents/SkillsToolForGame/tools/agent_cli.py` |
| Theme folder → `data/themes/themes.json` | `tools/theme_scanner.py` · `agent_cli.py themes` |
| Asset validate / playtest / mermaid UI | `tools/*.py` อื่นในโฟลเดอร์เดียวกัน |

## 3. Knowledge (ไม่ใช่ skill บังคับ)

| Topic | Path |
| :--- | :--- |
| GOAP / perception ทั่วไป | `Doc/99_Archive/studio_knowledge/game-ai-bot-architect.md` |
| Plugin / mod | `Doc/99_Archive/studio_knowledge/game-plugin-extension-architect.md` |
| AI จริงของเกม | `Doc/02_Systems_Mechanics/AI/` |

## 4. OOP reviewers (Cursor)

อยู่ที่ `.cursor/skills/<name>/SKILL.md` เท่านั้น — **ไม่มี** สำเนาใต้ `.agents/skills/`
