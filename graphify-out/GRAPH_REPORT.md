# Graph Report - TheDDOS_Game  (2026-12-08)

## Corpus Check
- 265 files · ~606,779 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 14 file(s) not represented in the graph (top: .fla 5, .mdc 3, .bat 2)

## Summary
- 2756 nodes · 8437 edges · 160 communities (109 shown, 51 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 168 edges (avg confidence: 0.84)
- Token cost: unavailable (semantic extraction agents did not expose usage telemetry).

## Community Hubs (Navigation)
- Inventory and Item Drops
- Editor Sheet Rendering
- Map View and Rendering
- Editor Record Forms
- Editor Panels and Economy
- Menu and Lobby UI
- Block Placement and Occupancy
- Vehicles and Movement
- Unit Visual Assets
- Editor Unit Art
- AI Blackboard and Mediation
- Unit Behavior and Match State
- Combat and Projectiles
- Editor Map Application
- World Rendering
- OOP Review Skills
- Cosmetics and Weapon Art
- Gameplay Art Pool
- AI Planning and Stages
- Application Shell
- Editor Initialization and Tools
- Simulation Match Tick
- Player Input Actions
- Weapon Button Artwork
- Asset Catalog
- Map Document Parsing
- Weapon Mount Editor
- Gameplay UI Panels
- Catalog Live Preview
- Weapon Combat and Sound
- Editor Panels and Sheets
- Structure and Vehicle Art
- AI Navigation Planning
- Definitions and Registry
- Menu State and Views
- Main Subsystem
- Vehicle Drive Subsystem
- Play Loop Subsystem
- Panels Subsystem
- Workspace Split Subsystem
- Config Subsystem
- Read Svg Text Subsystem
- Wave Subsystem
- Melee Subsystem
- Default Map Factory Subsystem
- Sense Index Subsystem
- Vehicle Art Subsystem
- Mermaid desktop app Subsystem
- Panels Subsystem
- Day Cycle Subsystem
- Loading Subsystem
- Main Subsystem
- Main Subsystem
- Closed Catalog Subsystem
- Game Pack Subsystem
- Editor Test Play Subsystem
- Sorted Word Subsystem
- Local group manager Subsystem
- Block Art Subsystem
- Player Ui Game Play Subsystem
- Loading Ui Subsystem
- Theme scanner Subsystem
- Memento Subsystem
- Teams Subsystem
- Unit Visual Subsystem
- Closed Catalog Subsystem
- Sfx Subsystem
- Skills Subsystem
- Api Subsystem
- Tactical Baker Subsystem
- Unit Art Subsystem
- Mobile Controller Subsystem
- Fire Subsystem
- Art Pool Subsystem
- 00 Doc Index Subsystem
- Cheat View Subsystem
- Load Pack Subsystem
- Area Triggers Subsystem
- Unit Visual Subsystem
- Unit Art Subsystem
- Mermaid desktop app Subsystem
- Place Subsystem
- Unit Subsystem
- Pools Subsystem
- Panels Subsystem
- Idea Subsystem
- Drive Subsystem
- File Store Subsystem
- Ui Dialog Subsystem
- 01 AI Stage Engine Subsystem
- Tips Subsystem
- Game Pack Subsystem
- Debug Class Subsystem
- Page Route Subsystem
- Openai Subsystem
- Debug Class Record Subsystem
- Serve nocache Subsystem
- 02 Unit Weapon Turret Input Subsystem
- Stage1 Combat Damage Pipeline Record Subsystem
- 01 1 core architecture Subsystem
- Oop dop definition spine Subsystem
- Editor Subsystem
- Sfx Subsystem
- DESIGN Subsystem
- SKILL Subsystem
- AI Stage Goals and Actions Subsystem
- Oop code structure README Subsystem
- Index Subsystem
- Main Subsystem
- Playtest bot Subsystem
- Openai Subsystem
- Openai Subsystem
- 02 Unit Weapon Turret Input Subsystem
- 01 UI HUD Menu Subsystem
- 01 Master Plan Legacy Scale800 Subsystem
- Idea Subsystem
- Main Menu Subsystem
- 03 Data Pack Spine Subsystem
- 01 Web Shell Bootstrap Subsystem
- 02 Editor Subsystem
- README Subsystem
- SKILL Subsystem
- DESIGN Subsystem
- Main Menu Subsystem
- 02 AI Unit Archetypes Subsystem
- Stage1 Combat Damage Pipeline Record Subsystem
- 01 Master Plan Legacy Scale800 Subsystem
- 01 1 core architecture Subsystem
- Game plugin extension architect Subsystem
- README Subsystem
- SKILL Subsystem
- SKILL Subsystem
- SKILL Subsystem
- SKILL Subsystem
- SKILL Subsystem
- 01 Map Blocks World Gen Subsystem
- 02 Unit Weapon Turret Input Subsystem
- 03 AI Prerequisites Subsystem
- 03 AI Prerequisites Stage1 Record Subsystem
- Doc Editor Subsystem
- README Subsystem
- README Subsystem
- README Subsystem
- README Subsystem
- 02 1 unit archetypes part1 Subsystem
- 02 1 unit archetypes part1 Subsystem
- 02 1 unit archetypes part1 Subsystem
- 02 1 unit archetypes part1 Subsystem
- 02 1 unit archetypes part1 Subsystem
- Doc Editor Subsystem

## God Nodes (most connected - your core abstractions)
1. `mountMapView()` - 50 edges
2. `getItem()` - 49 edges
3. `bindWork()` - 46 edges
4. `createInput()` - 43 edges
5. `tickMatch()` - 41 edges
6. `createApp()` - 40 edges
7. `getWeapon()` - 38 edges
8. `api()` - 34 edges
9. `renderSheet()` - 33 edges
10. `applyActions()` - 32 edges

## Surprising Connections (you probably didn't know these)
- `Adjacent-Scope Audit` --semantically_similar_to--> `Workflow Spec`  [INFERRED] [semantically similar]
  .agents/SkillsToolForGame/skills/adjacent-scope-prompt-advisor/SKILL.md → .cursor/skills/loop-me/SKILL.md
- `Design Tree` --semantically_similar_to--> `Game Studio Modes A Through H`  [INFERRED] [semantically similar]
  .cursor/skills/grilling/SKILL.md → .agents/SkillsToolForGame/skills/game-studio-orchestrator/SKILL.md
- `Unified Input Action Output` --semantically_similar_to--> `Project AI Stage Reality`  [INFERRED] [semantically similar]
  js/ai/stages/CONTRACT.md → Doc/99_Archive/studio_knowledge/game-ai-bot-architect.md
- `Game Studio Modes A Through H` --conceptually_related_to--> `Domain Modeling`  [INFERRED]
  .agents/SkillsToolForGame/skills/game-studio-orchestrator/SKILL.md → .cursor/skills/domain-modeling/SKILL.md
- `ColdWar UI Catalog` --conceptually_related_to--> `Tactical Red Obsidian Design`  [INFERRED]
  Asset/Theme/ColdWar/README.md → DESIGN.md

## Import Cycles
- 2-file cycle: `js/sim/block.js -> js/sim/drops.js -> js/sim/block.js`
- 2-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/block.js`
- 2-file cycle: `js/sim/block.js -> js/sim/unit.js -> js/sim/block.js`
- 2-file cycle: `js/editor/sheetForm.js -> js/editor/unitArt.js -> js/editor/sheetForm.js`
- 2-file cycle: `js/sim/place.js -> js/sim/unit.js -> js/sim/place.js`
- 3-file cycle: `js/sim/block.js -> js/sim/unit.js -> js/sim/place.js -> js/sim/block.js`
- 3-file cycle: `js/ai/mediator.js -> js/ai/stages/engage.js -> js/sim/unit.js -> js/ai/mediator.js`
- 3-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/drops.js -> js/sim/block.js`
- 3-file cycle: `js/sim/block.js -> js/sim/drops.js -> js/sim/unit.js -> js/sim/block.js`
- 3-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/unit.js -> js/sim/block.js`
- 3-file cycle: `js/editor/sheetForm.js -> js/editor/weaponMountForm.js -> js/editor/unitArt.js -> js/editor/sheetForm.js`
- 4-file cycle: `js/sim/block.js -> js/sim/drops.js -> js/sim/unit.js -> js/sim/place.js -> js/sim/block.js`
- 4-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/unit.js -> js/sim/place.js -> js/sim/block.js`
- 4-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/drops.js -> js/sim/unit.js -> js/sim/block.js`
- 5-file cycle: `js/sim/block.js -> js/sim/fire.js -> js/sim/drops.js -> js/sim/unit.js -> js/sim/place.js -> js/sim/block.js`

## Hyperedges (group relationships)
- **OOP Review Workflow** — cursor_skills_class_responsibility_checker_skill_class_responsibility_checker, cursor_skills_constructor_sanity_checker_skill_constructor_sanity_checker, cursor_skills_encapsulation_reviewer_skill_encapsulation_reviewer, cursor_skills_method_cohesion_checker_skill_method_cohesion_checker, cursor_skills_naming_and_abstraction_reviewer_skill_naming_and_abstraction_reviewer, cursor_skills_object_lifecycle_reviewer_skill_object_lifecycle_reviewer [INFERRED 0.75]
- **Domain Decision Workflow** — cursor_skills_grilling_skill_relentless_design_grilling, cursor_skills_grilling_skill_design_tree, cursor_skills_domain_modeling_skill_domain_modeling, cursor_skills_domain_modeling_glossary_format_glossary_format, cursor_skills_domain_modeling_adr_format_architecture_decision_record_format [INFERRED 0.75]
- **Studio Routing System** — agents_skillstoolforgame_studio_index_development_studio_master_index, agents_skillstoolforgame_studio_index_intent_routing, agents_skillstoolforgame_skills_game_studio_orchestrator_skill_game_studio_orchestrator, agents_skillstoolforgame_studio_architecture_studio_architecture, agents_skillstoolforgame_studio_architecture_activation_matrix [EXTRACTED 1.00]
- **Set A Game Architecture** — doc_01_blueprint_แผนงานและสถาป_ตยกรรมระบบพ_ฒนาเกม_set_a_spatial_scale, doc_01_blueprint_แผนงานและสถาป_ตยกรรมระบบพ_ฒนาเกม_graph_over_grid, doc_01_blueprint_แผนงานและสถาป_ตยกรรมระบบพ_ฒนาเกม_unified_input_pipeline [EXTRACTED 1.00]
- **Data Driven AI Loop** — doc_02_systems_mechanics_ai_01_ai_stage_engine_ai_stage_engine, doc_02_systems_mechanics_ai_01_ai_stage_engine_ai_blackboard, doc_02_systems_mechanics_ai_01_ai_stage_engine_mediator_argmax_goal_selection, doc_02_systems_mechanics_ai_02_ai_unit_archetypes_archetype_allowed_goals, doc_01_blueprint_แผนงานและสถาป_ตยกรรมระบบพ_ฒนาเกม_unified_input_pipeline [EXTRACTED 1.00]
- **Tactical Editor UI** — design_tactical_red_obsidian_design, design_vanilla_html_css_js_stack, design_asset_svg_lock, design_editor_layout_locks, design_ui_workflow [EXTRACTED 1.00]
- **Combat Damage & Resist Pipeline** — doc_03_domains_ai_stage1_combat_damage_pipeline_record_damage_pipeline, doc_03_domains_ai_stage1_combat_damage_pipeline_record_armor_damage_multiplier, doc_03_domains_ai_stage1_combat_damage_pipeline_record_resist_percent, doc_03_domains_ai_stage1_combat_damage_pipeline_record_game_debug [EXTRACTED 1.00]
- **Boot to First World Paint** — doc_06_tech_shell_editor_01_webshell_bootstrap_web_shell, doc_06_tech_shell_editor_01_webshell_bootstrap_gate_1_boot_menu, doc_06_tech_shell_editor_01_webshell_bootstrap_gate_2_loading_playing, doc_06_tech_shell_editor_01_webshell_bootstrap_gate_2b_first_paint [EXTRACTED 1.00]
- **Legacy Survival Architecture** — doc_99_archive_01_master_plan_legacy_scale800_flat_world_survival, doc_99_archive_01_master_plan_legacy_scale800_base_core, doc_99_archive_01_master_plan_legacy_scale800_spatial_hierarchy, doc_99_archive_01_master_plan_legacy_scale800_weapon_registry, doc_99_archive_01_master_plan_legacy_scale800_turret_registry, doc_99_archive_01_master_plan_legacy_scale800_crafting_recipes, doc_99_archive_01_master_plan_legacy_scale800_ai_stage_machine, doc_99_archive_01_master_plan_legacy_scale800_object_pooling, doc_99_archive_01_master_plan_legacy_scale800_host_authority [INFERRED 0.95]
- **AI Decision Pipeline** — doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_perception_event_mediator_stage_pipeline, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_mediator, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_blackboard, doc_99_archive_03_domains_raw_ai_nextplan_01_2_core_dictionaries_stages_dictionary, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_stage_library, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_unified_input_actions [EXTRACTED 1.00]
- **Unit Archetype Runtime** — doc_99_archive_03_domains_raw_ai_nextplan_02_1_unit_archetypes_part1_unit_archetypes_bridge, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_mediator, doc_99_archive_03_domains_raw_ai_nextplan_01_1_core_architecture_blackboard, doc_99_archive_03_domains_raw_ai_nextplan_01_2_core_dictionaries_stages_dictionary [INFERRED 0.85]
- **AI Stage Architecture** — doc_99_archive_studio_knowledge_game_ai_bot_architect_project_reality, js_ai_stages_contract_stage_contract, js_ai_stages_contract_single_job_stages, js_ai_stages_contract_unified_input_actions [EXTRACTED 1.00]
- **Vehicle Movement and Collision Design** — idea_txt_vehicle_turret_system, idea_txt_velocity_aware_spline, idea_txt_pure_pursuit_spline, idea_txt_obstacle_avoidance, idea_txt_collision_repathing, idea_txt_hybrid_vehicle_movement [EXTRACTED 1.00]
- **Map Editor Workspaces** — editor_html_map_editor, editor_html_map_mode, editor_html_objects_mode, editor_html_rules_mode [EXTRACTED 1.00]

## Communities (160 total, 51 thin omitted)

### Community 0 - "Inventory and Item Drops"
Cohesion: 0.06
Nodes (96): createHotbarDrag(), beginHotbarDrag(), clearHotbarDragGhost(), endHotbarDrag(), ensureHotbarDragGhost(), moveHotbarDragGhost(), queueFactoryTake(), refreshHotbar() (+88 more)

### Community 1 - "Editor Sheet Rendering"
Cohesion: 0.06
Nodes (66): appendDivider(), applyEffect(), applyItem(), applyWeapon(), applyWearKind(), ARMOR_TAB_KINDS, BLOCK_TAB_KINDS, categorySelect() (+58 more)

### Community 2 - "Map View and Rendering"
Cohesion: 0.08
Nodes (62): sensePathToBlocks(), clampRect(), nextAreaId(), PATH_SIZE, worldSize(), appendHpBar(), clampCamera(), clientToWorld() (+54 more)

### Community 3 - "Editor Record Forms"
Cohesion: 0.07
Nodes (62): blocksToSensePath(), appendAiCheckbox(), appendAiNumberField(), appendAiSelect(), appendCollapsible(), armorMatrixHelpLine(), blankLike(), blankRecord() (+54 more)

### Community 4 - "Editor Panels and Economy"
Cohesion: 0.07
Nodes (63): allowedTabIndices(), ammoItemIds(), appendSeatAreaRow(), appendTabBar(), appendWaveSpawnPoints(), appendWaveUnitRows(), bindFieldHelpHover(), BLOCK_RAIL_SECTIONS (+55 more)

### Community 5 - "Menu and Lobby UI"
Cohesion: 0.07
Nodes (49): createMainMenuUi(), applyHashInputPlacement(), findDisplayNode(), initGlobals(), getBase(), getDesign(), snap(), snapAll() (+41 more)

### Community 6 - "Block Placement and Occupancy"
Cohesion: 0.10
Nodes (47): clearBaseChunkL1Mask(), getBlock(), playerTeamId(), consumeSlotItem(), getActiveSlot(), applyBaseChunkPipeMask(), buildBaseChunk(), depositFactoryWeapon() (+39 more)

### Community 7 - "Vehicles and Movement"
Cohesion: 0.08
Nodes (50): aabbOverlap(), applyDamageToVehicle(), applyMobilityKill(), applyVehicleTankControl(), approachScalar(), beginTween(), breakVehicle(), canRamHit() (+42 more)

### Community 8 - "Unit Visual Assets"
Cohesion: 0.10
Nodes (50): listClosedModelGroupIds(), parseCustomUnitSkinKey(), resolvePartsFromSkinGroupId(), artPoolKeyLayer(), ensureEntryImage(), setGameplayArtPool(), yieldPaint(), ACTION_ARM_IDS (+42 more)

### Community 9 - "Editor Unit Art"
Cohesion: 0.08
Nodes (48): applyArtColorTint(), armPoseWhich(), ART_POOL_CELL, ART_POOL_PIXEL, artPoolByPack, artPoolKeyArtGroup(), blueprintPointInSizeView(), buildCustomArmsRoot() (+40 more)

### Community 10 - "AI Blackboard and Mediation"
Cohesion: 0.10
Nodes (40): getAllowedGoalSet(), addEventBoost(), clearEventBoosts(), createBlackboard(), DRIVE_STAGE_LEGACY, emptyPriorityMap(), ensureBlackboard(), Goal (+32 more)

### Community 11 - "Unit Behavior and Match State"
Cohesion: 0.09
Nodes (45): advanceUnitAlongChain(), writeGeneralPathToBlackboard(), seedShieldFromArchetype(), TURRET_DOGPILE_K, pickPlayerSpawnPoint(), equipArmorOnUnit(), equipShieldOnUnit(), restorePassiveOrClearShield() (+37 more)

### Community 12 - "Combat and Projectiles"
Cohesion: 0.10
Nodes (44): defaultProjectileHitMask(), getBlockPierceCost(), getEntityPierceCost(), getPierceUnitBudget(), layerHitsMask(), applyDamageToBlock(), blockHitSfx(), applyPendingBulletHits() (+36 more)

### Community 13 - "Editor Map Application"
Cohesion: 0.13
Nodes (40): applyEffectiveArchetypeToUnit(), GOAL_ALIASES, IMPLICIT_GOALS, normalizeAllowedGoals(), pickDynamicPhase(), resolveEffectiveArchetype(), tickArchetypePhase(), ensureMeleeSwing() (+32 more)

### Community 14 - "World Rendering"
Cohesion: 0.10
Nodes (41): vehicleTurretWorldPoints(), vehicleAnchorWorld(), vehicleEnterAnchor(), vehicleExitAnchor(), vehicleVisualState(), artPoolKeyStructure(), drawArtPoolEntry(), applyEntityTint() (+33 more)

### Community 15 - "OOP Review Skills"
Cohesion: 0.08
Nodes (42): Adjacent-Scope Audit, Adjacent-Scope Prompt Advisor, Execution Brief, Reference Verification, Game Studio Modes A Through H, Game Studio Orchestrator, Agent CLI Wrapper, Document Index Hub (+34 more)

### Community 16 - "Cosmetics and Weapon Art"
Cohesion: 0.09
Nodes (41): artPoolKeyWeapon(), buildArmorPlatePath(), buildShieldDiscPath(), buildShieldKitePath(), buildToolPath(), buildWeaponPath(), coreTarget(), DEFAULT_ARMOR (+33 more)

### Community 17 - "Gameplay Art Pool"
Cohesion: 0.11
Nodes (40): customUnitSkinKey(), resolveUnitParts(), add(), shownWeaponModel(), weaponPreviewSpec(), artPoolKeyUnit(), artPoolKeyVehicle(), artPoolKeyWeapon() (+32 more)

### Community 18 - "AI Planning and Stages"
Cohesion: 0.05
Nodes (27): Mediator, Stage Library, Unified Input Actions, Actions Dictionary, Entity Snapshot, Goal and Priority Dictionary, Stages Dictionary, Target and Unit Kind Dictionary (+19 more)

### Community 19 - "Application Shell"
Cohesion: 0.13
Nodes (31): createApp(), dispatchUi(), handleSvgGenTake(), buildRouteHash(), initRouteListener(), parseRouteFromUrl(), syncUrlRoute(), createScreen() (+23 more)

### Community 20 - "Editor Initialization and Tools"
Cohesion: 0.10
Nodes (37): unlockAudio(), activeFlyoutKind(), applyPaletteUiIcons(), boot(), ensureFlyoutTooltip(), fetchJson(), fileSession, fillToolFlyoutGrid() (+29 more)

### Community 21 - "Simulation Match Tick"
Cohesion: 0.11
Nodes (37): getEffectiveSpeedMult(), tickMoralePassives(), tickShields(), tickTauntFlags(), applyActions(), applyFactoryTake(), areaById(), areas() (+29 more)

### Community 22 - "Player Input Actions"
Cohesion: 0.12
Nodes (31): makeCancelReloadAction(), makeDriveAction(), makeEquipWornAction(), makeFireAction(), makeHarvestAction(), makePlaceAction(), makeReloadAction(), makeToggleVehicleTurretAction() (+23 more)

### Community 23 - "Weapon Button Artwork"
Cohesion: 0.12
Nodes (38): ACTION_GROUPS, applyCoreState(), armPoseLocalFromAction(), ART_ALIAS, CORE_IDS, firstArm(), firstArmPoseInner(), hideEl() (+30 more)

### Community 24 - "Asset Catalog"
Cohesion: 0.06
Nodes (28): ARMOR_TOP_ART_IDS, ARMOR_VEST_ART_IDS, BULLET_ART_IDS, CLOSED_MODELS, CUSTOM_UNIT_ARM_ART_IDS, CUSTOM_UNIT_ASSET_SLOTS, CUSTOM_UNIT_BODY_ART_IDS, CUSTOM_UNIT_BOTTOM_ART_IDS (+20 more)

### Community 25 - "Map Document Parsing"
Cohesion: 0.12
Nodes (33): packagedExportText(), CACHE_KEY, CACHE_META_KEY, clampSide(), clearPageCache(), cloneDamageMatrix(), cloneData(), createMapDoc() (+25 more)

### Community 26 - "Weapon Mount Editor"
Cohesion: 0.13
Nodes (33): attachTooltip(), clamp(), ensurePopover(), hideEditorTooltip(), hideTooltip(), installTooltipDelegation(), makeHelpBadge(), positionNear() (+25 more)

### Community 27 - "Gameplay UI Panels"
Cohesion: 0.11
Nodes (31): BTN_SVG_URL, CATALOG_TO_CATEGORY, CATEGORY_TO_CATALOG, CHAT_CAP, CHAT_LINE_H, CHAT_VISIBLE, CRAFT_SLOT_COUNT, CURRENT_SLOT_ICON (+23 more)

### Community 28 - "Catalog Live Preview"
Cohesion: 0.09
Nodes (34): claimLivePreview(), claimTrailPreview(), clearPlacedSelection(), controlsBarBusy(), ensureStatsPopover(), expandRecordToObjects(), fillCatalogPreview(), fitPreviewArt() (+26 more)

### Community 29 - "Weapon Combat and Sound"
Cohesion: 0.15
Nodes (31): playReloadSfx(), playSfx(), playWeaponSfx(), beginReload(), canFireAmmo(), consumeAmmoForShot(), finishReload(), ignoresMagConsume() (+23 more)

### Community 30 - "Editor Panels and Sheets"
Cohesion: 0.15
Nodes (32): appendBlockRail(), appendGearRail(), appendKindRail(), appendRailSearch(), appendSkillRail(), blockDisplayType(), gearLists(), idsOfKind() (+24 more)

### Community 31 - "Structure and Vehicle Art"
Cohesion: 0.14
Nodes (32): artPoolKeyStructure(), composeStructureLayers(), composeVehicleLayerNodes(), countSizeViewMarkers(), defsForArtGroup(), ensureStructurePoolEntry(), bakeStructure(), extractLightOverlay() (+24 more)

### Community 32 - "AI Navigation Planning"
Cohesion: 0.13
Nodes (30): applyLocalGeneralStub(), applyMaskReroute(), attachUnitToGroup(), bookLane(), buildBaseChunkNavPoints(), buildPivotChain(), createGeneralState(), deployPreparedGroups() (+22 more)

### Community 33 - "Definitions and Registry"
Cohesion: 0.13
Nodes (29): ACTOR_REGISTRY, ARCHETYPE_ALIASES, _armorItems, _armorTypes, BLOCK_REGISTRY, clearPlayItemOverlay(), cloneFreeze(), CRAFT_CATEGORIES (+21 more)

### Community 34 - "Menu State and Views"
Cohesion: 0.10
Nodes (17): bindHashInput(), getArtElement(), getInRoomMc(), getListMc(), getPreviewMc(), getSortMc(), getTargetText(), handleWheel() (+9 more)

### Community 35 - "Main Subsystem"
Cohesion: 0.24
Nodes (27): listThemes(), bindCreate(), bindCreateDrop(), clearEditorIdleSelection(), clearFileSession(), doOpenMap(), enterEditor(), fillSheets() (+19 more)

### Community 36 - "Vehicle Drive Subsystem"
Cohesion: 0.19
Nodes (26): applyVehicleHybridMovement(), approachScalar(), buildVelocityAwareSpline(), checkVehicleClearance(), clamp(), clearDriveSpline(), cubicBezier(), driveCfg() (+18 more)

### Community 37 - "Play Loop Subsystem"
Cohesion: 0.18
Nodes (22): ensureFreeFlyCamera(), createPlayLoop(), bind(), drawPlaying(), ensureCanvasSize(), frame(), onPlayGesture(), onPlayTouchMove() (+14 more)

### Community 38 - "Panels Subsystem"
Cohesion: 0.15
Nodes (26): artIdsForCategory(), listIconArtIds(), listWeaponShotFrameArtIds(), listWeaponTurretArtIds(), armorTypeNames(), damageTypeNames(), addArmorType(), addDamageType() (+18 more)

### Community 39 - "Workspace Split Subsystem"
Cohesion: 0.18
Nodes (21): applyCols(), applyWindowGeom(), bindWindowChrome(), clamp(), DEFAULT_WIN, DEFAULTS, ensureResizeHandles(), hideEditorWindow() (+13 more)

### Community 40 - "Config Subsystem"
Cohesion: 0.11
Nodes (22): resolveSpawnArchetypeId(), ArmorType, CollisionLayer, collisionLayerBit(), CollisionLayerBits, DamageType, getArchetypeForWave(), HIT_MASK (+14 more)

### Community 41 - "Read Svg Text Subsystem"
Cohesion: 0.17
Nodes (21): ACTIVE_THEME, loadThemesManifest(), normalizeThemeId(), setActiveTheme(), UNIT_TEMPLATE_FILE(), cancelBody(), MAX_SVG_RESPONSE_BYTES, oversizedError() (+13 more)

### Community 42 - "Wave Subsystem"
Cohesion: 0.15
Nodes (23): GAME_PACK, buildBaseSpawnMask(), perimeterPoint(), pickEdgeSpawnPosition(), pointInArea(), pointInRect(), pushOutsideMask(), triggerAreas() (+15 more)

### Community 43 - "Melee Subsystem"
Cohesion: 0.17
Nodes (19): applyBlockRepair(), createMeleeSwingState(), getMeleeToolRole(), MeleeToolRole, resolveFistVsUnit(), resolveMeleeVsBlock(), resolveMeleeVsUnit(), tickMeleeSwing() (+11 more)

### Community 44 - "Default Map Factory Subsystem"
Cohesion: 0.14
Nodes (23): AI_ARCHETYPES, AI_ROLES, allGoalIds(), applyAiArchetype(), blocksToWorld(), clampSide(), clone(), createDefaultGoalEntry() (+15 more)

### Community 45 - "Sense Index Subsystem"
Cohesion: 0.24
Nodes (22): classifyBlockTargetKind(), classifyUnitTargetKind(), cmpX(), createSenseIndex(), emptyHostileCache(), ensureSenseIndex(), hostileTeamIds(), installSenseTeams() (+14 more)

### Community 46 - "Vehicle Art Subsystem"
Cohesion: 0.19
Nodes (20): normalizeVehicleArtBase(), VEHICLE_ART_STATES, collectAnchors(), DEFAULT_VEHICLE_ART_BASE, findAllByBase(), findFirstByBase(), getVehicleStateArt(), hideEl() (+12 more)

### Community 48 - "Panels Subsystem"
Cohesion: 0.24
Nodes (21): artGroupPoolPreview(), attachPoolPreview(), colorPreview(), drawDetectRadiusGizmo(), emptyPreviewFrame(), mountEntryIntoPreviewBox(), previewCaption(), previewExpandOpts() (+13 more)

### Community 49 - "Day Cycle Subsystem"
Cohesion: 0.25
Nodes (17): factorScores(), maybeFireWhileApproaching(), runApproach(), runEngage(), getPreferredStandoffPx(), getWeaponAiFireRangePx(), getWeaponMaxRangePx(), getDayConfig() (+9 more)

### Community 50 - "Loading Subsystem"
Cohesion: 0.23
Nodes (17): boot(), startMatch(), warmSfxPool(), BOOT_ASSETS, fetchAsset(), fetchWithTimeout(), runBootPreload(), assertMatchPlayReady() (+9 more)

### Community 51 - "Main Subsystem"
Cohesion: 0.19
Nodes (20): playUiClick(), playUiDenial(), api(), applyRestoredDoc(), commitHistory(), duplicateMapSelection(), historyEntryLabel(), historyEntrySnap() (+12 more)

### Community 52 - "Main Subsystem"
Cohesion: 0.17
Nodes (19): playUiSelect(), applyFlyoutTileSize(), bindMenubar(), bindToolFlyout(), bindWork(), clearHoverPreviewClaims(), closeAllMenus(), closeToolFlyout() (+11 more)

### Community 53 - "Closed Catalog Subsystem"
Cohesion: 0.25
Nodes (19): artFileForGroupId(), resolvePreviewArtGroupId(), vehicleStateArtGroupId(), buildBlueprintArmsLayer(), cloneArtGroup(), cloneWeaponFromPack(), cloneWearArt(), composeOnTemplate() (+11 more)

### Community 54 - "Game Pack Subsystem"
Cohesion: 0.18
Nodes (18): L2_SIZE, PATH_DEBUG_COLORS, PATH_GRID_N, PATH_SIZE, getBalancePack(), initMatchGameplay(), applyEditorPlayerSpawn(), bindHostSeatFromDoc() (+10 more)

### Community 55 - "Editor Test Play Subsystem"
Cohesion: 0.21
Nodes (16): clampSide(), consumeEditorTestPlay(), EDITOR_TESTPLAY_KEY, hasPendingEditorTestPlay(), pathDimsFromEditorDoc(), pathGridNFromEditorDoc(), peekEditorTestPlay(), clampSide() (+8 more)

### Community 56 - "Sorted Word Subsystem"
Cohesion: 0.24
Nodes (10): extract_js_like(), extract_python(), extract_symbols(), generate_mermaid_and_xml(), iter_text_files(), layer_of(), main(), search_symbols() (+2 more)

### Community 57 - "Local group manager Subsystem"
Cohesion: 0.17
Nodes (13): applyChunkDodge(), applyLocalPathLayer(), castFanLines(), castRay(), castRaycastFan(), DEFAULT_LOCAL_PATH, ensureSteeringState(), findRearThreat() (+5 more)

### Community 58 - "Block Art Subsystem"
Cohesion: 0.22
Nodes (17): BLOCK_ART_IDS, _anchors, boxInSpace(), collectGroupArt(), drawBlockHull(), findAllByBase(), getBlockHullArt(), getBlockTurretAnchors() (+9 more)

### Community 59 - "Player Ui Game Play Subsystem"
Cohesion: 0.20
Nodes (14): createPlayerUiGamePlay(), installPlayButtons(), installPlayChat(), ANCHOR_PRESETS, ART_CX, ART_CY, ART_H, ART_W (+6 more)

### Community 60 - "Loading Ui Subsystem"
Cohesion: 0.22
Nodes (15): createLoadingUi(), escapeHtml(), hide(), hideReadyHint(), mapMeta(), setFill(), setMeta(), setProgress() (+7 more)

### Community 61 - "Theme scanner Subsystem"
Cohesion: 0.23
Nodes (5): main(), validate_json_configs(), main(), scan_themes(), write_manifest()

### Community 62 - "Memento Subsystem"
Cohesion: 0.31
Nodes (14): createSaveFlow(), applyImportedSaveFile(), bind(), manualExportSave(), tryAutosave(), AUTOSAVE_INTERVAL_SEC, FEATURE_SNAPSHOT, downloadSnapshotJson() (+6 more)

### Community 63 - "Teams Subsystem"
Cohesion: 0.41
Nodes (14): asRows(), clampTeamId(), findTeamRow(), firstTeamId(), normalizeTeamRows(), TEAM_ROW_CAP, teamIdByRole(), teamIdList() (+6 more)

### Community 64 - "Unit Visual Subsystem"
Cohesion: 0.18
Nodes (16): currentArmPose(), drawArm(), drawLocalLayer(), drawUnitSprite(), drawUnitVisualBack(), drawUnitVisualFront(), easeOutCubic(), facingOffset() (+8 more)

### Community 65 - "Closed Catalog Subsystem"
Cohesion: 0.20
Nodes (15): BLOCK_ART_FILE(), getThemeAssetPath(), GIMMICK_ART_FILE(), ICON_ITEM_FILE(), ITEM_HOLD_FILE(), UI_CATALOG_FILE(), VEHICLE_ART_FILE(), fetchTextLogged() (+7 more)

### Community 66 - "Sfx Subsystem"
Cohesion: 0.18
Nodes (12): blobUrls, buildPool(), fetchBlobUrl(), fileFor(), loopFor(), muted(), RELOAD_KEY, replay() (+4 more)

### Community 67 - "Skills Subsystem"
Cohesion: 0.31
Nodes (13): tryBeginMeleeSwing(), applySkillOnActivate(), clearSkillEffects(), createSkillRuntime(), enterActivePhase(), enterCooldownPhase(), resolveActivationMode(), resolveSkillId() (+5 more)

### Community 68 - "Api Subsystem"
Cohesion: 0.14
Nodes (14): resolveDamage(), getActor(), getArmorItem(), getArmorTypes(), getCraftCategories(), getCraftRecipeById(), getCraftRecipes(), getCraftRecipesByCategory() (+6 more)

### Community 69 - "Tactical Baker Subsystem"
Cohesion: 0.24
Nodes (14): BLOCK_SIZE, PATH_SIZE, assessNavGraphQuality(), bakeTacticalData(), buildSolidGrids(), coverQuality(), DIRS, footprintBlocks() (+6 more)

### Community 70 - "Unit Art Subsystem"
Cohesion: 0.25
Nodes (15): affineToAttr(), applyModelArmPose(), armDeltaPoseMatrix(), armPoseLocalMatrix(), armPoseTransform(), armSocketLocalMatrix(), findArmPoseInner(), findPrimarySizeViewEl() (+7 more)

### Community 71 - "Mobile Controller Subsystem"
Cohesion: 0.23
Nodes (11): api, createMobileController(), bindStick(), apply(), onDown(), onMove(), onUp(), localOf() (+3 more)

### Community 72 - "Fire Subsystem"
Cohesion: 0.22
Nodes (15): clampAimToMountArc(), decideTurretActions(), decideVehicleTurretActions(), ensureHostMounts(), mountAimOf(), releaseTurretShot(), scheduleTurretShot(), spawnMountVolley() (+7 more)

### Community 73 - "Art Pool Subsystem"
Cohesion: 0.24
Nodes (12): ART_POOL_CELL, ART_POOL_MAX_EDGE, ART_POOL_PIXEL, boundedPixelSize(), downsampleToPixelArt(), loadImageFromUrl(), pixelFrameForBounds(), pixelizeImageData() (+4 more)

### Community 74 - "00 Doc Index Subsystem"
Cohesion: 0.15
Nodes (7): Set A Truth, Editor Delivery Queue, Living Delivery State, BaseChunk Multiplexing, Set A Spatial Scale, BaseBlock 3x3, L3 Block Placement

### Community 75 - "Cheat View Subsystem"
Cohesion: 0.38
Nodes (12): createCheatView(), bind(), closeCheat(), getMatchZoom(), isCheatOpen(), nudgeZoom(), openCheat(), setMatchZoom() (+4 more)

### Community 76 - "Load Pack Subsystem"
Cohesion: 0.24
Nodes (11): installAudioPack(), cloneFreeze(), installAiPack(), DAMAGE_MULT_TABLE, installDamageMatrix(), _matrix, seedDamageMatrixFromTable(), fetchJson() (+3 more)

### Community 77 - "Area Triggers Subsystem"
Cohesion: 0.27
Nodes (11): applyExplosionAoE(), AreaMode, attachAreaTriggerFromDef(), createAreaTriggerState(), damageAreaOwner(), spawnExplosionVfx(), tickAreaTriggers(), tryProjectileExplosion() (+3 more)

### Community 78 - "Unit Visual Subsystem"
Cohesion: 0.21
Nodes (13): isMeleeSwingOpen(), weaponPoseFamily(), armTweenSec(), cutUnitVisualAction(), heldAmmoState(), heldWeaponId(), placeBlockVisualSec(), playReloadClip() (+5 more)

### Community 79 - "Unit Art Subsystem"
Cohesion: 0.19
Nodes (13): boxInSpace(), cellSnapSvg(), expandCellForFootprint(), isIconRedPlateId(), measureMountedArt(), measureSizeViewBox(), measureStructureHost(), mergeDefs() (+5 more)

### Community 81 - "Place Subsystem"
Cohesion: 0.41
Nodes (11): clearPlaceIntent(), clearRepairIntent(), fallbackPathMove(), findAliveBlock(), findSlotWithItem(), findWrenchSlot(), runPlace(), runRepair() (+3 more)

### Community 82 - "Unit Subsystem"
Cohesion: 0.23
Nodes (10): isHostileTeam(), absorbDamageWithShield(), createShieldState(), ensureUnitShield(), getShieldWorldPos(), segmentHitsShield(), shieldPersistsWhenBroken(), ejectBrokenWearShield() (+2 more)

### Community 83 - "Pools Subsystem"
Cohesion: 0.26
Nodes (11): POOL_DROPS, POOL_PROJECTILES, POOL_UNITS, allocatePools(), clearMuzzleQueue(), deactivateUnit(), makeInactiveDrop(), makeInactiveProjectile() (+3 more)

### Community 84 - "Panels Subsystem"
Cohesion: 0.29
Nodes (11): installPlayPanels(), bindTakePress(), dressOneTakeButton(), paintHotbarPanel(), paintUpgradeSlot(), resolveSlotIconId(), getShieldWearSlotIconHref(), getTopWearSlotIconHref() (+3 more)

### Community 85 - "Idea Subsystem"
Cohesion: 0.20
Nodes (5): Autonomous Perception, GOAP Dynamic Goal Shifting, Archived GOAP Bot Architecture, AI Stage Contract, Unified Input Action Output

### Community 86 - "Drive Subsystem"
Cohesion: 0.49
Nodes (10): driveWeapon(), maybeFireDrive(), pushAimAt(), pushSplineDrive(), runDrive(), runDriveApproach(), runDriveEngage(), runDriveRetreat() (+2 more)

### Community 87 - "File Store Subsystem"
Cohesion: 0.36
Nodes (10): baseFileName(), canUseFilePicker(), downloadText(), MAP_ACCEPT, openMapFile(), pickFileViaInput(), saveMapFile(), saveMapFileAs() (+2 more)

### Community 88 - "Ui Dialog Subsystem"
Cohesion: 0.27
Nodes (10): askClear(), askNotice(), confirmDiscardIfDirty(), askAlert(), askConfirm(), askPrompt(), ensureNoticeDom(), ensureToastDom() (+2 more)

### Community 89 - "01 AI Stage Engine Subsystem"
Cohesion: 0.22
Nodes (6): Unified Input Pipeline, AI Blackboard, General Unit Two Layer AI, Mediator Argmax Goal Selection, Archetype Allowed Goals, AI Stage Group Spawn Record

### Community 90 - "Tips Subsystem"
Cohesion: 0.31
Nodes (7): BUTTON_TIPS, installPlayTips(), resolve(), slotTip(), itemLore(), skillLore(), SLOT_INDEX

### Community 91 - "Game Pack Subsystem"
Cohesion: 0.32
Nodes (7): closedModelGroupId(), getClosedModel(), cloneFreeze(), installGamePack(), WAVE_COUNTDOWN_STUB_SEC, getRulesConfig(), enemySkinGroupId()

### Community 93 - "Page Route Subsystem"
Cohesion: 0.36
Nodes (5): hashMapName(), mapToken(), PAGE_MAP_KEY, readPageHandoff(), writePageHandoff()

### Community 94 - "Openai Subsystem"
Cohesion: 0.29
Nodes (6): interface, default_prompt, display_name, short_description, policy, allow_implicit_invocation

### Community 97 - "02 Unit Weapon Turret Input Subsystem"
Cohesion: 0.33
Nodes (5): Vehicle Art Contract, Turret Infinite Ammo, Weapon Registry, Runtime Definition API, Shield Taunt Repair Pipeline

### Community 98 - "Stage1 Combat Damage Pipeline Record Subsystem"
Cohesion: 0.33
Nodes (4): gameDebug Combat Telemetry, AI Unit Stage Machine, Turret Registry, Weapon Registry

### Community 99 - "01 1 core architecture Subsystem"
Cohesion: 0.33
Nodes (5): Blackboard, Support Medic, Shield Vanguard, Aggro and Threat Taunt Engine, Raycast Interception Shield

### Community 100 - "Oop dop definition spine Subsystem"
Cohesion: 0.33
Nodes (4): Definitions API, Pack Manifest v1.2, 99 Log Archive Status, Documentation Index

### Community 101 - "Editor Subsystem"
Cohesion: 0.40
Nodes (6): Damage and Armor Matrix, Map Editor, Map Editing Mode, Map and Scenario Setup, Objects Workspace, Rules and Waves Workspace

### Community 102 - "Sfx Subsystem"
Cohesion: 0.67
Nodes (5): createMatchEnd(), endMatch(), forceResult(), stopAmbience(), clearLocalSnapshot()

### Community 103 - "DESIGN Subsystem"
Cohesion: 0.40
Nodes (3): ColdWar UI Catalog, Vanilla HTML CSS JS Stack, Editor UX Delivery

### Community 105 - "AI Stage Goals and Actions Subsystem"
Cohesion: 0.50
Nodes (4): AI Blackboard, AI Goals and Events, AI Mediator, AI Stages

### Community 106 - "Oop code structure README Subsystem"
Cohesion: 0.40
Nodes (5): OOP Code Structure Pack, Class Responsibility Checker, Encapsulation Reviewer, Inheritance Versus Composition Advisor, Object-Oriented Code Structure Skill Pack

### Community 107 - "Index Subsystem"
Cohesion: 0.40
Nodes (4): Loading UI, Main Menu, Playing Screen, TheDDOS Game

### Community 110 - "Openai Subsystem"
Cohesion: 0.50
Nodes (3): interface, display_name, short_description

### Community 111 - "Openai Subsystem"
Cohesion: 0.50
Nodes (3): interface, display_name, short_description

### Community 112 - "02 Unit Weapon Turret Input Subsystem"
Cohesion: 0.50
Nodes (4): ClassUnit Shared Architecture, Unified Interact Pipeline, Active and Passive Skills, Area Trigger Engine

### Community 113 - "01 UI HUD Menu Subsystem"
Cohesion: 0.50
Nodes (4): Gameplay HUD Overlay, MainMenu Hash Display, Menu-Net, Menu Shell Mock

### Community 114 - "01 Master Plan Legacy Scale800 Subsystem"
Cohesion: 0.67
Nodes (3): BASE_CORE_3X3, Crafting Recipes, L0 L1 L2 L3 Spatial Hierarchy

### Community 117 - "Main Menu Subsystem"
Cohesion: 0.67
Nodes (3): MainMenu Adobe Animate Shell, Room State Bus, UIBus Event Infrastructure

### Community 119 - "01 Web Shell Bootstrap Subsystem"
Cohesion: 0.67
Nodes (3): Gate 1 BOOT to MENU, Gate 2 LOADING to PLAYING, Gate 2b First World Paint

## Ambiguous Edges - Review These
- `Map Path L1 L2 L3 Hierarchy` → `Menu and Lobby Hash Join`  [AMBIGUOUS]
  Doc/99_Archive/03_domains_raw/menu-net/README.md · relation: conceptually_related_to
- `World Object Generation` → `Boot Failure Export Token Log`  [AMBIGUOUS]
  Doc/99_Archive/99_log_legacy/SeeLog.txt · relation: conceptually_related_to

## Knowledge Gaps
- **99 isolated node(s):** `Document Index Hub`, `Architecture Decision Record Format`, `Glossary Format`, `Grill Me`, `Recurring Loop` (+94 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 425 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **51 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `GAME_PACK` connect `Wave Subsystem` to `Inventory and Item Drops`, `Editor Panels and Economy`, `Block Placement and Occupancy`, `Vehicles and Movement`, `Unit Visual Assets`, `AI Blackboard and Mediation`, `Unit Behavior and Match State`, `Combat and Projectiles`, `Editor Map Application`, `World Rendering`, `Cosmetics and Weapon Art`, `Simulation Match Tick`, `Player Input Actions`, `Vehicle Drive Subsystem`, `Play Loop Subsystem`, `Config Subsystem`, `Melee Subsystem`, `Sense Index Subsystem`, `Vehicle Art Subsystem`, `Day Cycle Subsystem`, `Mobile Controller Subsystem`, `Cheat View Subsystem`, `Tips Subsystem`, `Game Pack Subsystem`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `mountMapView()` (e.g. with `endDrag()` and `resetView()`) actually correct?**
  _`mountMapView()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Document Index Hub`, `Architecture Decision Record Format`, `Glossary Format` to the rest of the system?**
  _99 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Inventory and Item Drops` be split into smaller, more focused modules?**
  _Cohesion score 0.055451829723674385 - nodes in this community are weakly interconnected._
- **Why does `mountMapView()` connect `Map View and Rendering` to `Editor Initialization and Tools`, `Structure and Vehicle Art`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Map Path L1 L2 L3 Hierarchy` and `Menu and Lobby Hash Join`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `World Object Generation` and `Boot Failure Export Token Log`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._

## Scope and limitations

This graph covers 166 code files and 99 documentation files. It excludes 31 SVG assets and 35 audio files; those media inputs were not fully processed. Audio transcription could not run because `faster-whisper` is not installed. Treat relationships involving those assets as absent, not disproven.

The graph health check found 43 dangling-endpoint edges and 23 self-loop edges in the merged extraction. Review these before relying on fine-grained edge counts.

Semantic extraction agents did not provide token-usage telemetry, so actual token usage and cost are unknown.