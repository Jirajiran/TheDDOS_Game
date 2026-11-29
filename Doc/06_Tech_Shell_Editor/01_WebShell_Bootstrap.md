# WebShell — Bootstrap & Load Path

> **สารบัญสรุปประจำไฟล์:** อธิบายวงจรชีวิตการโหลดเกม Static ตั้งแต่เปิดเว็บ → โมดูลพร้อม → เมนู → โหลดแมตช์ → วาดเฟรมแรก (`Two-Gate + Gate 2b`) รวมถึงการจัดการ Cache และตารางดีบักอาการโหลดพัง  
> **เอกสารอ้างอิงเดิม:** `99_Archive/02_shell_legacy/WebShell-Bootstrap-and-LoadPath.txt`, `สถาปัตยกรรมระบบเว็บเกมโฮสต์.md`

## สารบัญ
1. Shell vs Engine
2. High-Level Boot & Load Flow (Two Gates + Gate 2b)
3. Cache, HTTP & เช็คลิสต์ดีบักอาการพัง

---

## 1. Shell vs Engine

- **Shell (ก่อนเข้าเล่น):** `index.html`, `css/main.css`, `js/main.js`, `js/boot.js` — คุมหน้า Loading, Menu, Watchdog, และตั้ง Debug Flags (`window.__theDdos`)
- **Engine (หลัง Gate):** `js/app.js` + `sim/`, `render/`, `input/`, `world/` — คุม `AppState`, Match Loop, และ HUD
- **กฎเหล็ก:** แยก `DOM HUD` (HTML/CSS) ออกจาก `World Canvas` (พิกัดโลก/DPR) — Shell พร้อมไม่ได้แปลว่าโลกวาดได้

---

## 2. High-Level Boot & Load Flow (Two Gates + Gate 2b)

1. **Gate 1 (`BOOT → MENU`):**
   - ล็อกเมนูจนกว่า `bootReady = true`
   - `dynamic import()` กราฟโมดูล → ตรวจ DOM → Prefetch Asset (มี Timeout ต่อไฟล์; Optional Asset พลาดไม่บล็อก) → Sanitize Autosave
2. **Gate 2 (`LOADING → PLAYING`):**
   - กดเริ่มแมตช์ → ล็อกสถานะ `AppState.LOADING` → เรียก `await runLoading()` (`js/loading.js` + `loadPipeline.js`)
   - โหลดขนาน `pools + world` → คำนวณ `occupancy + placeSlots` (หาก Timeout ต้องแจ้ง Label ชัดเจน ห้ามค้างเงียบ)
3. **Gate 2b (`First World Paint` — ทำแล้วใน `warmFirstWorldPaint()`):**
   - เปิด `#screen-playing` ใต้ Loading Overlay (`is-warming`) เพื่อ Layout จริง
   - `resizeCanvas` (คูณ `devicePixelRatio`) → วาดโลก ≥ 2 เฟรม → Sample พิกเซลยืนยันว่าไม่ใช่สีเคลียร์จอดำ → จึงซ่อนหน้า Loading และเริ่ม `startLoop()`

---

## 3. Cache, HTTP & เช็คลิสต์ดีบักอาการพัง

- **ข้อกำหนด HTTP:** ต้องรันผ่าน `http://` (ใช้ `play-local.bat` → `serve_nocache.py` ส่ง `Cache-Control: no-store` ห้ามเปิดผ่าน `file://`) และ Bump `?v=...` บน `js/main.js` / `app.js` เมื่อเปลี่ยนกราฟโมดูล

| อาการที่พบ | สาเหตุระดับสถาปัตยกรรม | แนวทางแก้ไข |
|---|---|---|
| `Boot failed / Modules not ready` | `dynamic import()` ค้างหรือ Watchdog ตัด | เช็ก Network Tab หาไฟล์ที่ Status ≠ 200/304 |
| `Unexpected token 'export'` | Syntax Error ในโมดูล หรือแคชไฟล์เก่าปนใหม่ | แก้ Syntax + Hard Refresh (`Ctrl+Shift+R`) + ตรวจ `?v=` |
| เมนูช้า / ค้าง 0% | ปัญหาในชั้น BOOT, Network หรือ Cache | ดีบักท่อ HTTP ก่อนเข้าไปแก้ใน `sim/` |
| **จอดำใน PLAYING แต่ HUD/Craft กดได้** | Canvas ขนาด 0×0, DPR/Transform ผิด หรือ Render Loop พัง | ตรวจ `canvas.width/height`, Console Error ใน `tickMatch`, และ Gate 2b |
| ค้างที่ `"Wave 0"` / `"Place Base..."` | `tickMatch` หรือ `syncBaseStorageFromGenerators` throw | ตรวจ Console Error ในลูป `updatePlaying` |

- **สิ่งที่ยังอยู่นอกเฟสนี้:** WebRTC/Lobby API, Server คลัง Pack, Service Worker Production, และ Bundler
