---
name: token-safe-work
description: >-
  Caps Doc reads, stops on junk/secrets, and avoids wide repo scans to save
  tokens. Use when starting work, reading Doc/, exploring folders, merging
  branches, touching API keys/env, or when the user asks for safe/cheap token
  use, INDEX-only Doc reads, or to stop and ask before opening a file.
---

# Token-safe work

อ่าน skill นี้ก่อนสำรวจหรือลงมืองานที่กินบริบทง่าย

## Doc

- ห้ามอ่านเอกสารทั้งโฟลเดอร์ `Doc` พร้อมกัน
- ตรวจสารบัญ **`Doc/00_Doc_Index.md`** ก่อน แล้วเปิดอ่านเฉพาะไฟล์ที่จำเป็น
- สูงสุด **1–2 ไฟล์ Doc ต่อรอบ**
- สถานะส่งมอบ / บัคค้าง → **`Doc/01_blueprint/LIVING_STATE.md`** (ไม่ใช้ AskKeep)
- `Doc/99_Archive/` อ่านเฉพาะตอนต้องย้อนเหตุผล

## หยุดถามก่อน

หยุดทันที แล้วถามผู้ใช้ก่อนดำเนินการต่อ เมื่อเจออย่างใดอย่างหนึ่ง:

- ชื่อไฟล์ที่ดูเป็นระบบปกป้อง / secret / key dump
- เนื้อหาขยะที่กินโทเคนโดยไม่ช่วยงาน
- API key / Bearer / `.env` จริง
- กิ่ง/โฟลเดอร์สำรองทั้งก้อนที่ยังไม่สมบูรณ์

อย่าคัดลอกคีย์เต็มลงแชท · บอกให้ revoke + ใช้ `.env` ที่ gitignore

## สำรวจโค้ด

- ชี้พาธ/บรรทัดที่รู้แล้วก่อน · อย่า glob ทั้ง repo
- ไม่รู้สัญลักษณ์ → `SortedWord.py --search` / `--symbol` ก่อนเปิดหลายไฟล์
- grep แคบด้วย `glob` / `path` / `head_limit`
- อย่าอ่าน SVG/asset ใหญ่ทั้งไฟล์ถ้าต้องการแค่ `id`

## ลงมือ

- ล็อกความเข้าใจ (reply-understanding) ก่อนโค้ดเมื่อเป็นงานออกแบบ/หลายข้อ
- แก้เฉพาะจุดที่ยืนยัน
- งานใหญ่จบ → อัปเดต `LIVING_STATE.md` สั้นๆ

## แชท

- แชทยาวหรืองานใหญ่ชุดใหม่ → แนะนำแชทใหม่ + อ้าง `00_Doc_Index` / `LIVING_STATE`
