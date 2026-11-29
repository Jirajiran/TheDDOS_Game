# 04_UI_UX — HUD, Menu & Parked Net Features

> **สารบัญสรุปประจำไฟล์:** รวมสเปก UI overlay ในหน้าเล่นเกม (แผงอัปเกรดโรงงาน, แถบเลือดบล็อก, ระบบ HUD ย่อย) สถานะงาน `menu-net` เฟสถัดไป และรายการที่พักงานชั่วคราว (`Hash Display`)  
> **เอกสารอ้างอิงเดิม:** `99_Archive/03_domains_raw/ui/`, `menu-net/`, `99_Archive/99_log_legacy/menu-hash-display-parked.md`

## สารบัญ
1. UI / HUD Overlay (GamePlay)
2. Menu-Net (เฟสถัดไป)
3. Parked — MainMenu Hash Display

---

## 1. UI / HUD Overlay (GamePlay)

- **หลักการ:** HUD เป็นเพียงกระจกสะท้อน State (DOM/CSS Placeholder + Gameplay First) ห้ามคำนวณกฎเกมเอง
- **แผงอัปเกรด (`FACTORY_WEAPON`):**
  1. ซิมส่ง `pendingUi` ชนิด `upgrade` → `consumePendingUi` เปิดแผง (`Panel_Upgrate`) และซ่อนอัตโนมัติเมื่อเดินออกห่าง
  2. รับเฉพาะช่องที่ `kind` เป็นอาวุธและมีสูตรใน `weapon_upgrades.json`
  3. ปุ่ม Take (`Btn_Press_false_TakeWeapon`) รับคืนผลเมื่อเสร็จ หรือฝากปืนปัจจุบัน; ลากใส่ `Slot_CurrentWeapon` (ฝาก) / `Slot_Done_Upgrate` (รับคืน); `GunDetail` แสดงสถานะได้/ไม่ได้ค้าง `gunDetailDwellSec` วินาที
- **ลำดับการวาดโลก & แถบเลือดบล็อก:** วาดแยก 3 รอบ (บล็อก → ปืนป้อม → แถบเลือดหลังยูนิต/กระสุน) แสดงแถบเลือดเฉพาะบล็อกที่เลือดไม่เต็มและอยู่ในระยะ `blockHpBarRadiusL3` (จำกัดจำนวนด้วย `blockHpBarCap`)
- **ระบบ HUD ย่อยที่ล็อกแล้ว:**
  - กด `F3` เปิด/ปิด Debug Frame; กด `E` ขณะแผง Gen/Base/Factory เปิดอยู่ = ปิดแผง
  - ผลคราฟต์แสดงสีแดงที่ `notification_AlignCenter` จนกว่าจะเปลี่ยนสูตร/หมวด/ปิดแผง
  - เกราะและโล่สวม/ถอดด้วยการคลิกช่อง (`wornArmorSlot` / `wornShieldSlot` — กดซ้ำเพื่อถอด); กระเป๋าใส่ได้เฉพาะใบที่ Tier สูงกว่าปัจจุบัน
  - `Skill_Show_2` แสดงสกิลฮีลอัตโนมัติ (กดไม่ได้ ซิมทำงานตาม `cooldownSec` และ `amount`)

---

## 2. Menu-Net (เฟสถัดไป)

- **สถานะ:** ยังไม่พัฒนาในเฟส Static Portfolio (ต้องรองรับระบบห้อง / WebRTC / Lobby ภายหลัง)
- **ชั้น Boot ก่อนเข้าแมตช์:** ดูที่ `06_Tech_Shell_Editor/01_WebShell_Bootstrap.md`

---

## 3. Parked — MainMenu Hash Display

- **สถานะ:** พักงานชั่วคราว (ห้ามแก้จนกว่าจะเปิดเฟส `menu-net`)
- **ปัญหาเดิม:** `HashingOutPut` (`Design/MainMenu.js`) ยังแสดงรหัสแบบมี prefix `#RM-` จาก `UIRoom.generateHash()` (`js/mainMenuUi.js`) แม้จะลบ preview ออกจาก `InputHash` แล้ว
- **สิ่งที่ต้องทำเมื่อเปิดงานใหม่:** ตกลงรูปแบบรหัสห้อง (เลขล้วน vs prefix) แล้วปรับ `generateHash`, `normalizeHash` และ `joinByHash` ให้ตรงกันพร้อมทดสอบข้ามแท็บจริง
