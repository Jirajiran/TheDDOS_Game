# Archive — Game AI Bot / GOAP / Perception (studio knowledge)

> ย้ายจาก `.agents/SkillsToolForGame/skills/game-ai-bot-architect`  
> **ไม่ใช่สเปกบังคับของ THE DDOS** — เกมนี้ใช้ Stage / Mediator / Blackboard / Unified Input ตาม `Doc/02_Systems_Mechanics/AI/`

## Overview
แนวคิดทั่วไป: Autonomous Perception, GOAP, Chunk Node Tree, hybrid bot pool

## 1. Autonomous AI Perception
- Active Scanning (FOV / distance)
- Blackboard Memory (`last_known_player_position`, `target_unit_id`, `threat_level`)
- Autonomous Decision จากสิ่งที่รับรู้

## 2. GOAP & Dynamic Goal Shifting
- เปลี่ยนเป้าเมื่อสภาพแวดล้อมเปลี่ยน (เช่น Patrol → Engage)

## ความจริงในโปรเจกต์นี้
อ่าน `Doc/02_Systems_Mechanics/AI/01_AI_Stage_Engine.md` และ `02_AI_Unit_Archetypes.md` ก่อนนำแนว GOAP ทั่วไปมาใช้
