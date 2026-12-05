# LIVING_STATE — สถานะส่งมอบ (bootstrap)

อัปเดตหลังงานใหญ่ · อ่านก่อนดีบักข้ามเซสชัน  
Hub: `Doc/00_Doc_Index.md`

## สถานะโดยรวม
- เกมเว็บ static (HTML/CSS/JS) · deploy itch / Netlify / Pages
- ใกล้เล่นจบเฟส portfolio · **บัคชุด Editor↔Gameplay รอบนี้ปิดแล้วส่วนใหญ่**
- AskKeep ตัดแล้ว → ใช้ไฟล์นี้ + `00_Doc_Index.md`

## โดเมนที่เปลี่ยนล่าสุด (สรุป)
| โดเมน | สิ่งที่ทำแล้ว | หมายเหตุ |
|-------|--------------|----------|
| Editor | sanitize / defaultMapFactory · tacticalBaker · AI modal · Skills form · Detect gizmo · Bake/Check/Edit Cover tools | ลองที่ `/editor.html` |
| Packaging | Export / Test Play bake nav+cover · `applyEditorMap` fallback | Graph bake ตอน packaging ไม่กวาดทุกติ๊ก runtime |
| Studio tooling | SkillSortWord → `tools/SortedWord.py` (JS+text) · ยุบสกิลซ้ำ · living-doc rule | `.agents/skills` OOP ซ้ำถูกลบแนวทางแล้ว |
| Doc | `00_Doc_Index` เป็น hub · knowledge สตูดิโออยู่ `99_Archive/studio_knowledge/` | |
| Menu UX | Step-1 DOM shell (`js/ui/shell/menuShell.js` + `css/menu-shell.css`) · `USE_CREATEJS_MENU=false` · flow Menu→Browser→Lobby→Loading B→Play · skin = preview mock · Theme ยังไม่โหลดที่เมนู | CreateJS/MainMenu.svg ทางเลือก · hash→browser เฉพาะเมื่อมีห้อง |
| Theme registry | `data/themes/themes.json` จาก `theme_scanner.py` · `closedCatalog.loadThemesManifest` · boot ไม่ prefetch Theme SVG · match Loading B / editor Create ยืนยันธีมแล้วค่อยโหลด | `*_FILE()` callers แก้แล้ว (เลิก coerce ฟังก์ชันเป็น URL) |
| Vehicle art | สัญญา `Vehicle_<Name>_<State>` · `artId=Vehicle_ArmorCar` ตรง SVG · เลิก hardcode `ArmorCar_1_Driven` · `waitBake` ไม่ hang เมื่อ miss | legacy `Vehicle_ArmorCar_1` → normalize เป็น `Vehicle_ArmorCar` |
| Editor theme gate | ธีม incomplete (`themes.ok`) หรือ load พัง → lock ใน select · ปิด CREATE · log URL ตอน Failed to fetch | ไม่ให้กดซ้ำธีมที่พิสูจน์แล้วว่าเสียในเซสชัน |
| Editor enter | ไม่ auto-resume draft · เข้า create ก่อน · Resume/CREATE ถึงโหลด Theme art · fail หลัง Ready กลับ create ไม่ค้าง loading | Icon catalog โหลดใน gameplay slot path |
| Art pool stack | `schedulePoolBake` ห้ามเรียก onReady ตอน cache hit — กัน `renderTemplateThumb`↔`ensureStructure` recursion | ทดสอบ create ColdWar → work OK |
| Blank create teams | Create / `sanitizeMapDocCore` ใส่ 2 ทีมเสมอ (Team 1 Player, Team 2 Enemy) · catalogs ยังว่างเมื่อ None/NOPE | Rules ยังยอมแก้ทีมหลังสร้าง |
| Backpack form | แผง Backpack โชว์แค่ `artId` (ล็อก T1–T3 แก้ art ได้ · ไม่โชว์ tier/slot/stack ที่เคยซ้อน) | ข้อมูล tier/slots ยังอยู่ใน JSON |
| Add item freeze | Editor-wide: ไม่ sync-onReady(null) · bake ว่างไม่ notify · `renderPanel` กัน nest/คิวรอบเดียว · `refreshWhenReady` defer+coalesce (กันซ้อน bench หลายร้อย) · paint/trail guard · Vehicle ไม่มี art → swatch | ค้าง/DOM bloat ทั้งแผง ไม่ใช่แค่ Block |
| Art reference | คืน compose unit/weapon/block ตาม HEAD (เลิก snap/stretch ที่เลื่อน art) · startingLoadout รวม weapons+items ตั้งแต่แถวว่าง · คง freeze-guard | หน้าเดิม + backend กันค้าง |
| Editor art flow | Create → โหลด SVG/JSON อย่างเดียว · pool ว่างตอน Ready · **Preview Pool** (Draft) แยกจาก **Main Draw** · lazy `ensure*` เฉพาะ current · Apply/map ถึง promote Main + gameplay · ไม่ pre-bake ทั้งธีม | คง z-order `modelHoldNodes` |
| Settings preview | `ensureUnit/Weapon*` ใช้ `schedulePoolBake`+waiters · `previewGeneration` เปลี่ยนเฉพาะตอนสลับ owner · trail claim ยัง mount Settings box · Unit `model` = catalog picker + `Default_skin`→`Defalult_Skin` resolve | |
| Unit compose | SizeView-origin normalize (unit/weapon/wear) · strip SizeView/Collider/Pivot_* ก่อน raster · layer = `Asset_Unit_Arm_*` ล่าง body · `Outfit_*_Bottom/Top` + `Art_Head` · settings=trail pipeline เดียว | |
| Art sync EG | Editor+Gameplay: SizeView normalize · strip Action/Sensor/Acton · detach `Grimmick?_(Barrel|PreBullet|…)` · `Pivot_turrent_*` + Layer_1 · `Pivot_Fire` muzzle · `unitVisual`/`weaponBtnArt` arm ids = Asset_Unit_Arm_* | |
| Arm pose | pose = `inv(SizeView)*Asset_Unit_Arm*Art_1_Arm|SizeViewArm` · ห้ามทับ outer catalog offset · bake arm = identity inners · draw/apply ใช้ pose local | |
| Vest arms | Vest อยู่แค่ใน `ArmWrap` เดียวกับ Arm (Blueprint 0,0) · ลบ sibling vest layer / applyVestArm* เก่า · แสดงเฉพาะ `active===true` | Wear On ครบ Settings/Map/Play |
| Turret fire | mount = `Pivot_turrent_*` (SizeView space) · muzzle = mount + `Pivot_Fire` หมุนตาม `aimRad` (unit/block/vehicle ชุดเดียวกัน) | `idMatchesBase` รองรับ `_N` |
| Weapon gameplay sync | `weaponArtSpec` อ่าน `artId`/`iconId` จาก `getWeaponDef` · `drawHeldWeapon` fallback `getGameplayArtPool`/`artPoolKeyWeapon` · loadout อ่าน Weapons-sheet id + `defaultWeapon` | Placed / Host / Vehicle driver |
| AI unarmed | ไม่มี `weaponId` → ดัน `SURVIVE_RETREAT` · ปิด melee want | ไม่เข้าปะทะด้วยหมัด |
| Editor UX | `EDITOR_EDGE_MARGIN=480` · ลบ grid readout · version overlay opacity 0.5 | |
| Block footprint | W/H min 1 (ไม่ clamp 4) · single-SizeView art ขยายตาม W×H ใน bake/compose · FIELD_HELP `w`/`h` | Multi SizeView_1..N ไม่ scale ซ้ำ |
| iconId | แยกจาก `artId` · picker จาก `Icon_Catalog.svg` · slot HUD ใช้ `iconId` | `x_8px.png` ไม่มีใน repo |
| Wear On + Vest parent | `Wear / active` → `touch(true)` รีเฟรช preview · Vest `Asset_Arm_*` parent ใต้ `Asset_Unit_Arm_*` | ไม่คัดลอกพิกัด sibling |
| Icon preview | hover/select `iconId` → Trail + Settings ผ่าน lazy bake `ensureArtGroupPoolEntry` + `normalizeIconClone` | ไม่ remount structural |
| Unit rig | `Template_PlaceHold` · split `Asset_Arm_1|2` snap ใต้ `Art_1_Arm` (ไม่ใช่ SizeViewArm) · held @ Pivot offset 0.75 · strip markers หลัง attach | currentSlot ว่าง = มือว่าง |
| Arm display | Gameplay `findArmChild`/`readActionArmPoses` รู้จัก `Asset_Unit_Arm_1|2` · attach host แยกจาก pose inner · empty `armArtId` → `Asset_Arm_Default_1` | ห้าม parent ใต้ SizeViewArm |
| Arm Blueprint | `Template_PlaceHold` = พิกัดอย่างเดียว · `ArmWrap_*` + `Asset_Arm_1|2` ทั้งก้อน · delta = pose·inv(idle) ที่ wrapper · Art_1_Arm scale ชั้นเดียว | Editor ตรง Gameplay |
| Unit Extended | Expand → full Identity/Stats/Loadout/Resist/Skills/AI/Custom Parts · แผงข้าง = Quick Inspector sync สด | ไม่ force model.custom |
| Vehicle pivots | `Pivot_Unit` = driver · `Pivot_turrent` = gun เท่านั้น (ไม่ fallback 0,0 ที่ที่นั่ง) · lookup startUnitDriven แบบ findDocUnit | Editor + gameplay |

| Unarmed spawn | Editor `[]` loadout ไม่ถูก pack/GRUNT ทับ · ไม่ sync `defaultWeapon` · Host ไม่ fallback `sheet.defaultWeapon` | ไม่มีปืนล่องหน |
| Editor Phase 1 | In-app alert/confirm/prompt/toast (`uiDialog.js`) · File System Access Open/Save/Save As (`fileStore.js`) · Dirty `*` · Ctrl+O/S/Shift+S · คง localStorage/sessionStorage recovery + Test Play | |
| Editor Phase 2 | Top menu File/Edit/View · mode Map/Objects/Rules · left palette · tray fade · Objects 3-col · F3/F4/F5 | |
| Editor Phase 3 | weaponMounts[] + fireSync/infiniteAmmo · Shared/Per-Mount UI · legacy weaponId→[0] · multi-pivot fire/render | Gate 3 รอทดสอบ · ยังไม่เริ่ม Phase 4 |

## บัค / คิวสั้น (เติมเองเมื่อเจอ)
- [ ] Menu shell = mock UX (join list / ready % / skin drawer) — ยังไม่ใช่ menu-net จริง
- [ ] ขยายธีม: เพิ่มโฟลเดอร์ใต้ `Asset/Theme/` แล้วรัน `agent_cli.py themes`
- [ ] ตรวจ Create ColdWar → Ready เร็ว · preview ว่างจนเลือก record · Apply แล้ว map วาดได้ · Test Play ถือปืนตาม loadout/iconId
- [ ] **Gate 1 (Phase 1):** Open/Save/Save As ทับไฟล์จริง · ไม่มี `alert/confirm/prompt` · Dirty `*` + Auto-Recovery หลังรีเฟรช
- [ ] **Gate 2 (Phase 2):** สลับ Map/Objects/Rules (ปุ่ม+F3/F4) ไม่เสีย state · tray พับ/เฟดได้ · Test Play ไป-กลับข้อมูลครบ · ไม่มีปุ่ม Terrain/Layer
- [ ] **Gate 3 (Phase 3):** Block/Vehicle multi-pivot detect · Shared/Per-Mount · fireArc/fireSync ใน Test Play

## ห้าม
- อ่านทั้ง `Doc/99_Archive` เป็นค่าเริ่ม
- hardcode กติกาใน UI / Stage
- สร้างสารบัญ Doc ชุดที่สอง
