==========================================
ENTER THIS TO UPDATE THIS FILE BEFORE CREATING OR UPDATING NEW UNIT MODULES
==========================================
!!! WHEN UPDATING THE API AND SCHEMA USE THE FOLLOWING PROMPT !!!!!
==========================================
* extract the uploaded engine files public API and schemas and store them to _engine_abilities_hazards_api_schema.md
* if the engine file public API and schemas already exist inside _engine_abilities_hazards_api_schema.md then
* just update it instead but if it does not contain any then add it instead
* remember to update the time and date of the engine file added/updated inside _engine_abilities_hazards_api_schema.md
* # Please provide a downloadable updated _engine_abilities_hazards_api_schema.md only
==========================================

# The Game Engine Files — Public API & Schemas Reference

> **Purpose:** Authoritative API and schema reference extracted from engine subsystem source files. Consult this document before creating or updating unit modules.

### Document Update Log

| Engine File | Exported Symbol | Last Added / Updated |
| :--- | :--- | :--- |
| `engine_abilities.js` | `EngineAbilities` | 2026-11-22  --> 7:44 PM |
| `engine_arena.js` | `EngineArena` | 2026-11-26  --> 3:32 PM |
| `engine_audio.js` | `EngineAudio` | 2026-11-21  --> 1:25 PM |
| `engine_combat.js` | `EngineCombat` | 2026-11-26  --> 1:47 PM |
| `engine_core.js` | `EngineCore` | 2026-11-23  --> 5:27 AM |
| `engine_hazards.js` | `EngineHazards` | 2026-11-23  --> 10:23 AM |

---

## Table of Contents

- [1. EngineAbilities (`engine_abilities.js`)](#1-engineabilities-engine_abilitiesjs)
  - [1.1 Public API Summary](#11-public-api-summary)
  - [1.2 Detailed Method Reference](#12-detailed-method-reference)
  - [1.3 Data & Event Schemas](#13-data--event-schemas)
- [2. EngineArena (`engine_arena.js`)](#2-enginearena-engine_arenajs)
  - [2.1 Constants & Virtual Bounds](#21-constants--virtual-bounds)
  - [2.2 Public API Summary](#22-public-api-summary)
  - [2.3 Detailed Method Reference](#23-detailed-method-reference)
  - [2.4 Data & Geometry Schemas](#24-data--geometry-schemas)
- [3. EngineAudio (`engine_audio.js`)](#3-engineaudio-engine_audiojs)
  - [3.1 Constants, Priorities & Default Event Mappings](#31-constants-priorities--default-event-mappings)
  - [3.2 Public API Summary](#32-public-api-summary)
  - [3.3 Detailed Method Reference](#33-detailed-method-reference)
  - [3.4 Data & Configuration Schemas](#34-data--configuration-schemas)
- [4. EngineCombat (`engine_combat.js`)](#4-enginecombat-engine_combatjs)
  - [4.1 Public API Summary](#41-public-api-summary)
  - [4.2 Detailed Method Reference](#42-detailed-method-reference)
  - [4.3 Combat Formulas & Rules](#43-combat-formulas--rules)
  - [4.4 Data, Report & Event Schemas](#44-data-report--event-schemas)
- [5. EngineCore (`engine_core.js`)](#5-enginecore-engine_corejs)
  - [5.1 Public API Summary](#51-public-api-summary)
  - [5.2 Detailed Method Reference & Frame Pipeline](#52-detailed-method-reference--frame-pipeline)
  - [5.3 Data, State & Log Schemas](#53-data-state--log-schemas)
- [6. EngineHazards (`engine_hazards.js`)](#6-enginehazards-engine_hazardsjs)
  - [6.1 Default Constants & Limits](#61-default-constants--limits)
  - [6.2 Public API Summary](#62-public-api-summary)
  - [6.3 Detailed Method Reference](#63-detailed-method-reference)
  - [6.4 Data & Configuration Schemas](#64-data--configuration-schemas)

---

## 1. EngineAbilities (`engine_abilities.js`)

**Last Updated:** 2026-11-22  --> 7:44 PM  
**Exported Symbol:** `EngineAbilities` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Active Ability System Library & Inline Unit Dispatcher. Manages ability configuration resolution and deep merging, cast validation (cooldowns, Hard/Soft CC locks, full active-ability Arcane Silence, visual-effect-only targetability checks, stealth detection, range reach, lane boundaries), wind-up/channel progression, support/ally autonomous ability triggers (excluding visual-effect-only allies), subsystem context injection, and single-trigger spatial audio/event emission.

### 1.1 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `updateAbilities` | `(simulationState, dt)` | `void` | Frame tick entry point called by `EngineCore.run()`. Progresses cooldowns, wind-ups, channels, autonomous support casts (excluding visual-effect-only allies), and delegates passives to `EnginePassives`. |
| `resolveConfig` | `(abilityDef, unitAbilityConfig?, optionsOverride?)` | `Object` | Deep-merges inline ability definitions with defaults and runtime overrides; normalizes passive flags and fallback defaults. |
| `initAbilityState` | `(unitOrAbilityConfig)` | `Object` | Builds a pre-initialized `abilityState` dictionary (`{ [abilityId]: AbilityRuntimeState }`) for a unit entity during instantiation. |
| `canCastDetailed` | `(caster, abilityIdentifier, target, simulationState, options?)` | `{ canCast: boolean, reason: string \| null, mergedConfig: Object }` | Performs full cast readiness validation and returns a structured diagnostic result. |
| `canCast` | `(caster, abilityIdentifier, target, simulationState, options?)` | `boolean` | Boolean shorthand returning `canCastDetailed(...).canCast`. |
| `triggerCooldown` | `(caster, abilityId, mergedConfig, simulationState?)` | `void` | Starts or resets local cooldown timers on `caster.abilityState[abilityId]`. |
| `updateCooldowns` | `(unit, deltaTime)` | `void` | Ticks down `cooldownRemaining` (seconds) and `remainingCooldownMs` (ms) on all abilities in `unit.abilityState`. |
| `logReadyAbilities` | `(unit)` | `void` | Logs abilities whose `cooldownRemaining <= 0` when `ENABLE_CONSOLE_WARNING_ABILITY_CASTING` is enabled. |
| `executeAbility` | `(caster, abilityIdentifier, target, simulationState, options?)` | `{ success: boolean, reason: string \| null, result: any, mergedConfig?: Object }` | Validates, resolves config, handles wind-up cast delays, triggers cooldowns, injects execution context, invokes `abilityDef.execute(...)`, and emits audio/events. |
| `buildExecutionContext` | `(caster, target, simulationState, options?, subsystemsOverride?)` | `ExecutionContext` | Builds the 4th argument (`context`) passed into inline `abilityDef.execute(...)`, injecting engine subsystems and `EngineVFX` helpers. |
| `resolveEngineSubsystems` | `(simulationState)` | `SubsystemMap` | Safely resolves all 16 core engine subsystems from `simulationState.engines`, `simulationState`, or global scope. |

---

### 1.2 Detailed Method Reference

#### `EngineAbilities.updateAbilities(simulationState, dt)`
- **`simulationState`** (`Object`): Master battle simulation state containing `entities` (or `units`) and `events`.
- **`dt`** (`number`): Frame time delta in seconds (defaults to `0.016` when `dt <= 0` or non-numeric).
- **Execution Pipeline:**
  1. Checks unit vitality via `EngineUnit.isUnitInactive(unit)` (fallback checks `isDead`, `despawned`, `breached`, `hasReachedZone`, `main_stats.health_current <= 0`, `health_current <= 0`). Dead units have active casts/channels cleared atomically before invoking `onInterrupt(unit, 'CASTER_DEAD')` and pushing `'ability_interrupt'` to `simulationState.events`.
  2. Ticks cooldowns via `CooldownEngine.updateCooldowns(unit, deltaTime)`.
  3. Evaluates active Wind-Up Casts (`unit.isCasting`): interrupts on `HARD_CC_RESTRICTED`, full active-ability silence (`!isCastPassive && isFullSilenced` $\rightarrow$ `'SILENCED'`), `SILENCED` (if `!isPhysical`), or `DISARMED` (if `isPhysical`). Otherwise decrements `unit.castTimer` and invokes `castData.onComplete(unit, simulationState)` or re-enters `executeAbility(..., { ...castData.options, ignoreCooldown: true })`.
  4. Evaluates active Channeled Sequences (`unit.isChanneling`): interrupts on `HARD_CC_RESTRICTED`, full active-ability silence (`!isChannelPassive && isFullSilenced` $\rightarrow$ `'SILENCED'`), `SILENCED` (if `!isPhysical`), or `DISARMED` (if `isPhysical`). Otherwise decrements `unit.channelTimer`, fires `channelData.onTick(unit, simulationState)` and emits `'ability_channel'` every `tickInterval`, and invokes `channelData.onComplete(unit, simulationState)` on finish.
  5. Evaluates Autonomous Support / Ally / Self Abilities: for units not under hard CC, full active-ability silence (`isFullSilenced`), casting, or channeling, scans `unit.ability` (excluding passives, CC-blocked skills, on-cooldown skills, and explicit enemy-targeted abilities `targetType` in `['enemy', 'enemies', 'hostile', 'opponent']`). Builds candidate target lists (`[caster, null]` for `'self'`; injured-first sorted living non-visual-effect-only allies in `castRange` + `null` for `'ally'`/`'allies'`/`'friendly'`/`'team'`; `[null, ...allies]` for `isSupport: true` or custom `canCast`), explicitly filtering out visual-effect-only / unaffected allies (`isVisualEffectOnly` / `isUnaffectedByEffects`, such as an attached Seraph) so support units never waste buffs or heals on them, and executes the first valid ability.
  6. Delegates passive ability evaluation, passive cleanup, and position-tracking passive zone updates to `EnginePassives.updatePassives(simulationState, deltaTime)`.

#### `EngineAbilities.resolveConfig(abilityDef, unitAbilityConfig, optionsOverride)`
- **Merge Precedence (lowest to highest):**
  1. `abilityDef.defaultConfig` / `abilityDef.defaults`
  2. `abilityDef`
  3. `abilityDef.configOverride`
  4. `unitAbilityConfig`
  5. `optionsOverride.configOverride` (or `unitAbilityConfig.configOverride`)
- **Deep-Merged Nested Objects (up to 2 levels deep, prototype-pollution safe):**
  `statusParams`, `projectileParams`, `summonParams`, `hazardParams`, `aoeParams`, `waveParams`, `bannerParams`, `explosionConfig`.
- **Normalization Rules:**
  - If `type === 'passive'` (case-insensitive) or `isPassive === true` (`'true'`), sets `merged.isPassive = true`, `merged.cooldown = 0`, and `merged.cooldownMs = 0`.
  - `merged.cooldown`: defaults to `0`.
  - `merged.castRange`: defaults to `merged.range`, then `0`.
  - `merged.sameLaneOnly`: defaults to `true`.
  - `merged.isPhysical`: coerced via `Boolean(merged.isPhysical)`.

#### `EngineAbilities.canCastDetailed(caster, abilityIdentifier, target, simulationState, options)`
- **`options`** (`Object`, optional):
  - `bypassValidation` (`boolean`): Skips all checks after config resolution and returns `{ canCast: true, reason: null, mergedConfig }`.
  - `isPassiveEvaluation` / `allowPassiveCast` (`boolean`): Permits evaluating passive abilities via `EnginePassives.evaluatePassiveCondition(...)`.
  - `ignoreCooldown` (`boolean`): Bypasses active cooldown check.
  - `canTargetStealth` (`boolean`): Allows targeting stealthed units.
- **Validation Reason Codes (`reason`):**

| Reason Code | Trigger Condition |
| :--- | :--- |
| `null` | Validation succeeded (`canCast: true`). |
| `'NO_CASTER'` | `caster` is `null` or `undefined`. |
| `'CASTER_DEAD'` | `isUnitInactive(caster, simulationState)` returns `true`. |
| `'ABILITY_NOT_FOUND'` | Ability definition could not be resolved on `caster.ability` or `abilityIdentifier`. |
| `'PASSIVE_ABILITY'` | Ability is passive and neither `options.isPassiveEvaluation` nor `options.allowPassiveCast` is set. |
| `'CONDITION_NOT_MET'` | `EnginePassives.evaluatePassiveCondition(...)` returned `false`. |
| `'HARD_CC_RESTRICTED'` | Caster is affected by stun, freeze, charm, fear, sleep, or hard CC / incapacitate flags. |
| `'CURRENTLY_ACTING'` | `caster.isCasting` or `caster.isChanneling` is `true`. |
| `'SILENCED'` | Caster is affected by full active-ability silence (`isArcaneSilenced` or active status with `preventAllActiveAbilities` / `blockAllActiveAbilities` / `id === 'arcane_silence'`, which blocks both magical and physical active abilities without affecting passives or basic attacks), OR caster is standard-silenced (`isSilenced`) and `!mergedConfig.isPhysical`. |
| `'DISARMED'` | Caster is disarmed and `mergedConfig.isPhysical` is `true`. |
| `'ON_COOLDOWN'` | `cooldownRemaining > 0` or `remainingCooldownMs > 0` (and `!options.ignoreCooldown`). |
| `'TARGET_UNTARGETABLE'` | Target is a unit entity `!== caster` and `isVisualEffectOnly` or `isUnaffectedByEffects` is `true` (on root or `target.unit`). |
| `'TARGET_STEALTHED'` | Target is a unit entity `!== caster`, caster lacks stealth detection, and `EngineTargeting.isTargetable(target, caster)` returns `false`. |
| `'TARGET_IN_DIFFERENT_LANE'` | `mergedConfig.sameLaneOnly` is `true`, target is a unit entity, and `EngineArena.isSameLane(caster, target)` is `false`. |
| `'OUT_OF_LANE_COORDINATES'` | `mergedConfig.sameLaneOnly` is `true`, target is a coordinate object/array, and `target.x` lies outside `[margin, midX - margin]` (left) or `[midX + margin, arenaWidth - margin]` (right), where `margin = casterRadius + 4`. |
| `'OUT_OF_RANGE'` | `mergedConfig.castRange > 0` and Euclidean distance exceeds `effectiveReach`. Grid ranges `<= 15` convert via `EngineArena.getPixelRange(castRange)` (`castRange * 35`). Melee ranges (`castRange <= 1.5` or `isPhysical && castRange <= 2`) use `Math.max(baseRangeInPixels + targetRadius, casterRadius + targetRadius + 10)`; ranged uses `baseRangeInPixels + targetRadius`. |
| `'CUSTOM_VALIDATION_FAILED'` | Inline `abilityDef.canCast(...)` returned `false` or `{ canCast: false }` (or custom `reason` string if provided). |
| `'CUSTOM_VALIDATION_ERROR'` | Inline `abilityDef.canCast(...)` threw an exception. |

#### `EngineAbilities.executeAbility(caster, abilityIdentifier, target, simulationState, options)`
- **`options`** (`Object`, optional): Supports all `canCastDetailed` options plus `isWindupComplete`, `isInitialActivation`, `isInitialPassiveActivation`, and `configOverride`.
- **Execution Lifecycle:**
  1. Validates via `canCastDetailed(...)`.
  2. Verifies `typeof abilityDef.execute === 'function'` (returns `{ success: false, reason: 'ABILITY_NOT_FOUND', result: null }` if missing).
  3. Updates `caster.facingAngle = Math.atan2(targetY - casterY, targetX - casterX)` when target coordinates differ from caster coordinates.
  4. **Wind-Up Handling:** If `castDuration` (`mergedConfig.castDuration || mergedConfig.windupDuration || mergedConfig.castDelay || 0`) `> 0`, `!options.isWindupComplete`, and `!mergedConfig.isPassive`, triggers cooldown, sets `caster.isCasting = true`, populates `caster.currentCast` / `caster.castState`, and returns `{ success: true, reason: 'CAST_STARTED', result: null, mergedConfig }`.
  5. Triggers cooldown (unless `options.ignoreCooldown` or `mergedConfig.isPassive`).
  6. Builds `ExecutionContext` via `buildExecutionContext(...)` and invokes `abilityDef.execute(caster, target, simulationState, executionContext, mergedConfig)` (returning `{ success: false, reason: 'EXECUTION_ERROR', result: err }` if `execute` throws).
  7. Plays SFX once via `EngineAudio.playSpatialSFX(soundEffect, caster.x, volume)` (or `EngineAudio.triggerEvent`) unless explicitly muted (`soundEffect`/`sfxKey`/`sound` is `null`, `false`, or `''`), and pushes `'ability_cast'` to `simulationState.events` with `sfxKey: null` when already played directly or muted.

---

### 1.3 Data & Event Schemas

#### Unit Ability Definition Schema (`unit.ability[abilityId]`)
```javascript
{
  id: 'ability_id',                    // Optional string (defaults to object key in unit.ability)
  type: 'active',                      // Optional string: 'active' | 'passive'
  isPassive: false,                    // Optional boolean (auto-set true when type === 'passive')
  isPhysical: false,                   // Optional boolean (true = blocked by Disarm; false = blocked by Silence)
  isSupport: false,                    // Optional boolean (enables autonomous support casting in updateAbilities)
  targetType: 'enemy',                 // Optional string: 'enemy' | 'ally' | 'self' | 'friendly' | 'team'
  excludeSelf: false,                  // Optional boolean (or canTargetSelf: false)
  cooldown: 6.0,                       // Optional number (seconds, default 0)
  cooldownMs: 6000,                    // Optional number (milliseconds)
  charges: 0,                          // Optional number (or maxCharges)
  castRange: 5,                        // Optional number (<= 15 treated as grid units * 35px; > 15 as pixels)
  sameLaneOnly: true,                  // Optional boolean (default true)
  castDuration: 0,                     // Optional number (wind-up delay in seconds; aliases: windupDuration, castDelay)
  castAnimation: 'full_rotation',      // Optional string (default 'full_rotation')
  canTargetStealth: false,             // Optional boolean (alias: detectsStealth)
  soundEffect: 'sfx_key',              // Optional string | null | false (aliases: sfxKey, sound)
  volume: 1.0,                         // Optional number (default 1.0)

  // Optional nested parameter blocks (deep-merged up to 2 levels)
  defaultConfig: {},
  configOverride: {},
  statusParams: {},
  projectileParams: {},
  summonParams: {},
  hazardParams: {},
  aoeParams: {},
  waveParams: {},
  bannerParams: {},
  explosionConfig: {},

  // Optional custom validation hook
  canCast: function (caster, target, simulationState, options, mergedConfig) {
    return true; // boolean | { canCast: boolean, reason?: string }
  },

  // Required execution handler
  execute: function (caster, target, simulationState, context, mergedConfig) {
    // Inline ability logic using context subsystems & helpers
  }
}
```

#### Unit Ability Runtime State Schema (`unit.abilityState[abilityId]`)
```javascript
{
  cooldownRemaining: 0,       // number: remaining cooldown in seconds
  remainingCooldownMs: 0,     // number: remaining cooldown in milliseconds
  cooldownMs: 6000,           // number: full cooldown duration in milliseconds
  charges: 0,                 // number: available charges
  rechargeTimer: 0,           // number: charge recharge timer in seconds
  isGlobalOnCooldown: false   // boolean: true while cooldownRemaining > 0 or remainingCooldownMs > 0
}
```

#### Full Active-Ability Silence Recognition Schema (e.g., Arcane Silence)
`EngineAbilities` blocks all active abilities (both magical and physical) while leaving passive abilities and basic attacks unaffected when any of the following are present on `caster` (or `caster.unit`):
```javascript
// Direct unit flag:
caster.isArcaneSilenced = true;

// Or an active, unexpired entry in caster.statusEffects[] / caster.statuses[]:
{
  id: 'arcane_silence',               // Recognized automatically by id
  preventAllActiveAbilities: true,    // Or blockAllActiveAbilities: true
  duration: 3.0,                      // Must be > 0 (or undefined) with active !== false, !expired, !isDead
  active: true
}
```

#### Unit Cast Wind-Up & Channel State Schemas
```javascript
// Active Wind-Up Cast (unit.currentCast / unit.castState when unit.isCasting === true)
{
  abilityId: 'ability_id',
  target: Object | Array | null,
  duration: 0.5,
  maxDuration: 0.5,
  timer: 0.5,
  castAnimation: 'full_rotation',
  mergedConfig: Object,
  options: Object,
  isPhysical: false,                       // Optional boolean
  isPassive: false,                        // Optional boolean (exempts passive sequences from Arcane Silence)
  onComplete: function (unit, simState) {}, // Optional callback overriding default re-dispatch
  onInterrupt: function (unit, reason) {}  // Optional callback invoked on death or CC lock
}

// Active Channel (unit.currentChannel / unit.channelState when unit.isChanneling === true)
{
  abilityId: 'ability_id',
  duration: 3.0,
  timer: 3.0,
  tickTimer: 0.5,
  tickInterval: 0.5,
  isPhysical: false,
  isPassive: false,                        // Optional boolean (exempts passive sequences from Arcane Silence)
  mergedConfig: Object,
  onTick: function (unit, simState) {},
  onComplete: function (unit, simState) {},
  onInterrupt: function (unit, reason) {}
}

// Passive Runtime State (unit.passiveState[abilityId])
{
  active: true,
  appliedBuffs: [],
  triggerTimer: 0,
  zone: null,
  aura: null
}
```

#### `ExecutionContext` Schema (4th parameter to `abilityDef.execute`)
```javascript
{
  ...options,
  engines: {
    EngineCombat, EngineMovement, EngineStatus, EngineProjectile,
    EngineSummon, EngineRendering, EngineAudio, EngineArena,
    EngineUnit, EngineLogger, EngineVFX, EngineTargeting,
    EngineHazards, EnginePhysics, EnginePassives, SystemAudio
  },
  // All 16 subsystems above + EngineAbilities also exposed as top-level properties:
  EngineCombat, EngineMovement, EngineStatus, EngineProjectile,
  EngineSummon, EngineRendering, EngineAudio, EngineArena,
  EngineUnit, EngineLogger, EngineVFX, EngineTargeting,
  EngineHazards, EnginePhysics, EnginePassives, EngineAbilities, SystemAudio,

  // Visual helper delegates bound to EngineVFX with automatic caster/target injection:
  createTelegraph: function (simStateOrParams, params) {},
  createBanner: function (simStateOrParams, params) {},
  addFloatingText: function (arg1, arg2, arg3, arg4) {}
}
```

#### Simulation Event Payloads (`simulationState.events`)
```javascript
// Emitted on ability execution (active abilities & initial passive activation)
{
  type: 'ability_cast',
  unit: caster,
  caster: caster,
  abilityId: string,
  target: Object | Array | null,
  sfxKey: string | null | undefined, // null when already played directly or muted
  x: number,
  y: number
}

// Emitted when a wind-up cast or channel is interrupted by death or CC
{
  type: 'ability_interrupt',
  unit: unit,
  caster: unit,
  abilityId: string | null,
  reason: 'CASTER_DEAD' | 'HARD_CC_RESTRICTED' | 'SILENCED' | 'DISARMED',
  x: number,
  y: number
}

// Emitted on each periodic tick of an active channeled ability
{
  type: 'ability_channel',
  unit: unit,
  caster: unit,
  abilityId: string | null,
  x: number,
  y: number
}
```

---

## 2. EngineArena (`engine_arena.js`)

**Last Updated:** 2026-11-26  --> 3:32 PM  
**Exported Symbol:** `EngineArena` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Virtual Arena Geometry, Slot & Normalization Engine. Sole authority for virtual arena geometry (`1000 x 1250`), deployment slot coordinates, team and lane identifier normalization, scaled unit collision radius calculation, grid-to-pixel range conversion (`35px` per grid unit), Euclidean distance helpers, strict lane/arena boundary clamping, pure lane horizontal boundary descriptors (`getLaneBounds`), dynamic half-arena lane sub-corridors (`getLaneCorridorX`), and circumferential melee flanking approach points around engaged targets with line-of-approach occlusion avoidance, persistent flank side/angle locking, and distance-advantage hysteresis (`getCircumferentialApproachPoint`).

### 2.1 Constants & Virtual Bounds

| Constant | Value | Description |
| :--- | :--- | :--- |
| `VIRTUAL_BOUNDS` | `Object.freeze({ WIDTH: 1000, HEIGHT: 1250, ASPECT_RATIO: 0.8 })` | Canonical virtual battlefield dimensions in pixels. |
| `GRID_UNIT_PX` | `35` | Conversion factor: 1 grid unit = `35` virtual pixels. |
| `DEFAULT_UNIT_RADIUS` | `55` | Fallback unit collision radius in virtual pixels when unspecified on a unit. |
| `ARENA_SLOTS_VIRTUAL` | Frozen map of `user` and `enemy` deployment slots (`Left-Front`, `Left-Back`, `Right-Front`, `Right-Back`) | Canonical `{ x, y, lane }` deployment coordinates for both teams. |

---

### 2.2 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `normalizeTeam` | `(rawTeam)` | `string` | Maps `'user'`/`'player'` $\rightarrow$ `'user'` and `'enemy'`/`'ai'` $\rightarrow$ `'enemy'`. |
| `getNormalizedTeam` | `(unit)` | `string` | Extracts and normalizes `unit.team \|\| unit.side` (supports wrapped `{ unit }` objects and raw strings). |
| `isSameTeam` | `(teamA, teamB)` | `boolean` | Returns `true` when both inputs normalize to the same non-empty team string. |
| `isUserSide` | `(unit)` | `boolean` | Returns `getNormalizedTeam(unit) === 'user'`. |
| `normalizeLane` | `(lane)` | `string` | Maps strings containing `'left'` or `'1'` $\rightarrow$ `'left'`, `'right'` or `'2'` $\rightarrow$ `'right'`, or `''`. |
| `getStandardizedLane` | `(unit, arenaWidth = 1000)` | `'left' \| 'right'` | Resolves standardized lane from `unit.lane` / `unit.position`, falling back to `x < arenaWidth / 2`. |
| `isSameLane` | `(laneA, laneB)` | `boolean` | Compares normalized lanes; returns `true` if either lane is empty/unspecified. |
| `getUnitRadius` | `(unit, fallbackRadius = 55)` | `number` | Computes scaled collision radius (`baseRadius * scale`) from `model_config` or root unit properties. |
| `getDistance` | `(a, b, x2?, y2?)` | `number` | Computes Euclidean distance (`Math.hypot`) for either `(entityA, entityB)` or `(x1, y1, x2, y2)`. |
| `getPixelRange` | `(attackRange)` | `number` | Converts grid range units into virtual pixels (`attackRange * 35`). |
| `getSlotCoordinates` | `(team, slotName?)` | `{ x: number, y: number, lane: string }` | Resolves virtual `{ x, y, lane }` deployment coordinates for a team and slot name/index/object. |
| `clampToLane` | `(unitOrX, yOrWidth?, radiusOrHeight?, lane?, arenaWidth?, arenaHeight?)` | `{ x: number, y: number }` | Clamps a unit entity (mutating coordinates in place) or `(x, y)` pair strictly inside its lane and arena bounds. |
| `getLaneBounds` | `(lane = 'left', radius = 0, arenaWidth = 1000)` | `LaneBoundsDescriptor` | Computes pure horizontal boundary metrics (`minX`, `maxX`, `midX`, `centerX`, `outerWallX`, `innerWallX`, `width`) for a normalized lane and collision radius. |
| `getLaneCorridorX` | `(unit, entitiesOrIndex = [], arenaWidth = 1000)` | `number` | Computes a clamped horizontal sub-corridor X coordinate (`25%`, `50%`, or `75%` of half-arena width) to spread marching units across uncongested outer/inner lane corridors. |
| `getCircumferentialApproachPoint` | `(attacker, target, allies = [], arenaWidth = 1000, arenaHeight = 1250)` | `CircumferentialApproachPoint` | Computes a clamped melee flanking approach point `{ x, y, angle, slotIndex }` around an engaged target's collision ring with line-of-approach occlusion avoidance, persistent flank locking (`_flankSlotAngle`, `_flankSide`, `_flankTargetId`), and distance hysteresis (`25px`). |

---

### 2.3 Detailed Method Reference

#### Team & Lane Normalization
- **`EngineArena.normalizeTeam(rawTeam)`**: Trims and lowercases `rawTeam`. Returns `'user'` for `'user'` or `'player'`, `'enemy'` for `'enemy'` or `'ai'`, the lowercased string for other non-empty values, or `''` for `null`/`undefined`/empty.
- **`EngineArena.getNormalizedTeam(unit)`**: Accepts a unit entity, wrapped `{ unit }` object, or raw team string; checks `unit.team`, `unit.side`, `unit.unit.team`, and `unit.unit.side` in order, returning the first non-empty `normalizeTeam(...)` result.
- **`EngineArena.isSameTeam(teamA, teamB)`**: Accepts either raw team strings or unit entities; returns `false` if either resolves to `''`.
- **`EngineArena.isUserSide(unit)`**: Shorthand for `getNormalizedTeam(unit) === 'user'`.
- **`EngineArena.normalizeLane(lane)`**: Trims and lowercases `lane`. Returns `'left'` if it includes `'left'` or equals `'1'`; `'right'` if it includes `'right'` or equals `'2'`; `''` if `null`/`undefined`/empty.
- **`EngineArena.getStandardizedLane(unit, arenaWidth = 1000)`**:
  - Checks `unit.lane`, string `unit.position`, and wrapped `unit.unit.lane` / `unit.unit.position`.
  - Falls back to horizontal coordinate check: `x < arenaWidth / 2 ? 'left' : 'right'`. Defaults to `'right'` when no lane or `x` coordinate is available.
- **`EngineArena.isSameLane(laneA, laneB)`**: Extracts raw lanes from strings or entities; returns `true` if either normalized lane is `''`, otherwise returns `normA === normB`.

#### Geometry, Distance & Collision Radius
- **`EngineArena.getUnitRadius(unit, fallbackRadius = 55)`**:
  - Rejects `NaN`, `<= 0`, and non-finite numbers; supports `{ unit: { ... } }` wrappers.
  - **`baseRadius` lookup order:** `unit.model_config.radius` $\rightarrow$ `unit.radius` $\rightarrow$ `unit.unit.model_config.radius` $\rightarrow$ `unit.unit.radius` $\rightarrow$ `fallbackRadius`.
  - **`scale` lookup order:** `unit.model_config.scale` $\rightarrow$ `unit.scale` $\rightarrow$ `unit.unit.model_config.scale` $\rightarrow$ `unit.unit.scale` $\rightarrow$ `1.0`.
  - Returns `baseRadius * scale`.
- **`EngineArena.getDistance(a, b, x2, y2)`**:
  - **Scalar signature:** `getDistance(x1, y1, x2, y2)` $\rightarrow$ `Math.hypot(x2 - x1, y2 - y1)`.
  - **Entity signature:** `getDistance(entityA, entityB)` $\rightarrow$ extracts `{ x, y }` from `obj.{x,y}`, `obj.position.{x,y}`, or `obj.unit.{x,y}` (preserving `0` coordinates) and returns `Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y)`.
- **`EngineArena.getPixelRange(attackRange)`**: Returns `attackRange * 35` when `attackRange` is a finite positive number, or `0` otherwise.

#### Deployment Slots, Boundary Clamping, Lane Sub-Corridors & Flanking Geometry
- **`EngineArena.getSlotCoordinates(team, slotName)`**:
  - `team`: `'user'`/`'player'` or `'enemy'`/`'ai'` (defaults to `ARENA_SLOTS_VIRTUAL.user`).
  - `slotName` resolution modes:
    1. **Custom coordinate object** `{ x, y, lane? }`: returns `{ x, y, lane }` (auto-infers `'Left Lane'` vs `'Right Lane'` from `x < 500` if `lane` is omitted).
    2. **Exact slot key**: `'Left-Front'`, `'Left-Back'`, `'Right-Front'`, `'Right-Back'`.
    3. **Fuzzy string**: matches `'left'`/`'right'` combined with `'front'`/`'back'` (defaults to `'Front'` when depth is omitted).
    4. **Numeric index**: wraps modulo 4 across `['Left-Front', 'Left-Back', 'Right-Front', 'Right-Back']`.
    5. **Fallback**: returns `'Left-Front'` for the resolved team.
- **`EngineArena.clampToLane(unitOrX, yOrWidth?, radiusOrHeight?, lane?, arenaWidth?, arenaHeight?)`**:
  - **Overload 1 (Object Signature):** `clampToLane(unit, arenaWidth = 1000, arenaHeight = 1250)`
    - Resolves `radius` via `getUnitRadius(unit, 55)` and `lane` via `getStandardizedLane(unit, width)`.
    - Mutates `unit.x`, `unit.y`, `unit.position.{x,y}` (if present), and `unit.unit.{x,y}` (if present) in place.
  - **Overload 2 (Coordinate Signature):** `clampToLane(x, y, radius = 55, lane, arenaWidth = 1000, arenaHeight = 1250)`
    - Pure calculation without mutation.
  - **Clamping Boundaries:**
    - **Left Lane (`'left'`):** $x \in [\text{radius},\ \frac{\text{width}}{2} - \text{radius}]$
    - **Right Lane (`'right'`):** $x \in [\frac{\text{width}}{2} + \text{radius},\ \text{width} - \text{radius}]$
    - **Vertical (`y`):** $y \in [\text{radius},\ \text{height} - \text{radius}]$
    - If over-constrained ($\min > \max$), collapses deterministically to `laneMidX` (`width * 0.25` for left, `width * 0.75` for right) and `height * 0.5`.
  - **Returns:** `{ x: number, y: number }`.
- **`EngineArena.getLaneBounds(lane = 'left', radius = 0, arenaWidth = 1000)`**:
  - Resolves normalized lane (`'left'` or `'right'`) from a lane string/number or entity object (falling back to `x >= midX ? 'right' : 'left'`), with `midX = width * 0.5` and `r = Math.max(0, radius)`.
  - For `'left'`: `centerX = width * 0.25`, `minX = r`, `maxX = midX - r`, `outerWallX = r`, `innerWallX = midX - r`.
  - For `'right'`: `centerX = width * 0.75`, `minX = midX + r`, `maxX = width - r`, `outerWallX = width - r`, `innerWallX = midX + r`.
  - If `minX > maxX`, collapses `minX`, `maxX`, `outerWallX`, and `innerWallX` to `centerX`.
- **`EngineArena.getLaneCorridorX(unit, entitiesOrIndex = [], arenaWidth = 1000)`**:
  - Builds 3 horizontal sub-corridor X positions across the unit's half-arena lane at fractions `[0.25, 0.50, 0.75]`, each clamped to `[bounds.minX, bounds.maxX]`.
  - **Numeric index mode:** If `entitiesOrIndex` is a finite number, returns `corridors[Math.abs(Math.floor(entitiesOrIndex)) % 3]`.
  - **Entity list / state mode:** Filters living, same-team, same-lane, non-attached, non-visual-only allies, sorts the squad deterministically (by canonical ID, `y`, `x`) to obtain `unitSortedIndex`, scores each corridor by counting nearby allies within `radius * 1.35` (tie-breaking by proximity to `bounds.outerWallX` and lower index), and selects `bestTiedCorridors[unitSortedIndex % bestTiedCorridors.length]`.
  - **Fallback mode:** Deterministically hashes `unit.instanceId` / `unit.id` (or `Math.round(unit.x)`) modulo `3`.
- **`EngineArena.getCircumferentialApproachPoint(attacker, target, allies = [], arenaWidth = 1000, arenaHeight = 1250)`**:
  - Clears stored flank lock properties (`_flankSlotAngle`, `_flankSide`, `_flankTargetId`) on `attacker` (and `attacker.unit`) when `target` is dead/invalid, when `attacker`'s target key changes, or when `attacker` is the sole melee pursuer (`pursuingGroup.length <= 1`, returning `{ x: targetX, y: targetY, angle: Math.atan2(targetY - attackerY, targetX - attackerX), slotIndex: 0 }`).
  - Collects all living, same-team, same-lane, non-attached, non-visual-only melee allies (`attack_range <= 1`) currently pursuing `target` (matching `activeTarget`, `target`, or `currentTarget` by reference or canonical ID), while also tracking all living same-team, same-lane, non-attached, non-visual-only `laneAllies` for line-of-approach occlusion checks.
  - Sorts pursuers ascending by Euclidean distance to `target` (tie-breaking by canonical ID), then applies a `25px` (`SLOT_SWAP_DISTANCE_HYSTERESIS_PX`) distance-advantage hysteresis between adjacent secondary pursuers (`i >= 1`) when the trailing pursuer already holds a valid target lock (`hasValidLock`) so minor separation nudges do not flip `slotIndex` ordering mid-maneuver.
  - Evaluates candidate angles on each pursuer's melee collision ring (`pursuerRadius + targetRadius + 5`), prioritizing angles in the open outer half of the lane (`x < targetX - 1e-3` in Left Lane starting at $\pi$; `x > targetX + 1e-3` in Right Lane starting at $0$) unless a frontline melee ally pinches the outer corridor against `wallEdgeX` (`outerGap < pursuerRadius * 3.0 || outerGap < pursuerRadius + allyRadius + 24`, adding `+1400` penalty to outer-half angles so secondary pursuers `slotIndex >= 1` route to the unobstructed inner flank).
  - **Line-of-Approach Occlusion Check (`pointToSegmentDistance`):** Checks the straight-line approach segment from `(pursuerX, pursuerY)` to `(clamped.x, clamped.y)` against stationary/combat-engaged frontline allies (`attackCooldown > 0`, `isAttacking === true`, or closer to `target` by `> 4px` when `pIdx >= 1`) and higher-priority assigned pursuers. Any candidate ring point whose segment passes within `pursuerRadius + occ.radius` is marked `isOccluded = true` and penalized by `+1600 + (clearanceThreshold - segDist) * 25`.
  - **Scoring Penalties & Persistent Lock Override:** Inner-lane angles (`+60`), horizontal lane wall clamping (`+250`), vertical arena wall clamping (`+150`), overlap (`distToPrev < pursuerRadius + prev.radius`) or identical angle with already-assigned pursuers (`+1000 + overlap * 20`), travel distance (`+0.05 * dist`), and persistent flank lock hysteresis (`-350` when `pursuerLock.side === candidateSide` and the locked side is neither pinched, hitting a horizontal wall, nor occluded — automatically overriding the lock if `isOccluded` becomes true — plus an additional `-150` when `getAngularDifference(alpha, pursuerLock.angle) <= 0.45`).
  - Writes the winning `{ angle, side, targetId }` lock onto `attacker` (and `attacker.unit`) before returning `{ x, y, angle, slotIndex }`.

---

### 2.4 Data & Geometry Schemas

#### Virtual Arena Deployment Slots (`EngineArena.ARENA_SLOTS_VIRTUAL`)
```javascript
{
  user: {
    'Left-Front':  { x: 250, y: 750,  lane: 'Left Lane' },
    'Left-Back':   { x: 250, y: 1000, lane: 'Left Lane' },
    'Right-Front': { x: 750, y: 750,  lane: 'Right Lane' },
    'Right-Back':  { x: 750, y: 1000, lane: 'Right Lane' }
  },
  enemy: {
    'Left-Front':  { x: 250, y: 500,  lane: 'Left Lane' },
    'Left-Back':   { x: 250, y: 250,  lane: 'Left Lane' },
    'Right-Front': { x: 750, y: 500,  lane: 'Right Lane' },
    'Right-Back':  { x: 750, y: 250,  lane: 'Right Lane' }
  }
}
```

#### `LaneBoundsDescriptor` Schema (returned by `EngineArena.getLaneBounds`)
```javascript
{
  lane: 'left' | 'right',   // Standardized lane identifier
  minX: number,             // Minimum valid center X inside lane for collision radius r
  maxX: number,             // Maximum valid center X inside lane for collision radius r
  midX: number,             // Arena horizontal centerline (arenaWidth * 0.5)
  centerX: number,          // Lane horizontal midpoint (0.25 * arenaWidth or 0.75 * arenaWidth)
  outerWallX: number,       // Outer arena boundary for radius r (r for left, arenaWidth - r for right)
  innerWallX: number,       // Center divider boundary for radius r (midX - r for left, midX + r for right)
  width: number             // Half-arena lane width (arenaWidth * 0.5)
}
```

#### `CircumferentialApproachPoint` Schema (returned by `EngineArena.getCircumferentialApproachPoint`)
```javascript
{
  x: number,                // Clamped target approach X coordinate on melee collision ring
  y: number,                // Clamped target approach Y coordinate on melee collision ring
  angle: number,            // Approach angle in radians relative to target center
  slotIndex: number         // Zero-based pursuer priority index (0 = closest melee pursuer)
}
```

#### Unit Flank Lock State Fields (persisted on `attacker` and `attacker.unit`)
```javascript
{
  _flankSlotAngle: number | null,           // Assigned approach angle in radians, or null when unlocked
  _flankSide: 'outer' | 'inner' | null,     // Assigned flank side relative to target center, or null
  _flankTargetId: string | number | Object | null // Canonical ID or reference of the engaged target
}
```

#### Supported Unit / Coordinate Entity Shapes
`EngineArena` geometry methods (`getUnitRadius`, `getDistance`, `getStandardizedLane`, `clampToLane`, `getLaneBounds`, `getLaneCorridorX`, `getCircumferentialApproachPoint`) accept flat entities, nested `position` objects, or wrapped `{ unit: ... }` structures:
```javascript
// Flat Entity
{
  id: '001',
  instanceId: 'unit_user_001_0',
  x: 250,
  y: 750,
  team: 'user',           // or side: 'player' | 'enemy' | 'ai'
  lane: 'Left Lane',      // or 'left' | 'right' | 1 | 2
  radius: 55,             // optional fallback if model_config.radius is unset
  scale: 1.0,             // optional fallback if model_config.scale is unset
  main_stats: {
    health_current: 500,
    attack_range: 1
  },
  model_config: {
    radius: 55,
    scale: 1.0
  }
}

// Nested Position / Wrapped Entity
{
  position: { x: 250, y: 750 },
  unit: {
    x: 250,
    y: 750,
    team: 'user',
    lane: 'left',
    model_config: { radius: 55, scale: 1.0 }
  }
}
```

---

## 3. EngineAudio (`engine_audio.js`)

**Last Updated:** 2026-11-21  --> 1:25 PM  
**Exported Symbol:** `EngineAudio` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Combat Audio Bridge & Spatial Sound Coordinator. Direct bridge between `EngineCore` battle simulation loop events and the `SystemAudio` engine. Translates combat simulation events into priority-ranked, category-throttled, stereo-panned audio triggers and dispatches SFX calls to `SystemAudio` without coupling to unit internal schemas.

### 3.1 Constants, Priorities & Default Event Mappings

#### Internal Throttling & Spatial Constants
- **Default Arena Width (`DEFAULT_ARENA_WIDTH`):** `1000` pixels.
- **Max Events Per Frame (`MAX_EVENTS_PER_FRAME`):** `8` total audio dispatches per `processFrameEvents` call.
- **Max Events Per Category (`MAX_EVENTS_PER_CATEGORY`):** `3` dispatches per event type within a single frame (or within a `16.6 ms` wall-clock window for standalone `triggerEvent` calls).
- **Pitch Clamp Range:** `[0.1, 2.0]` (defaults to a subtle random jitter in `[0.95, 1.05]` if `event.pitch` is unspecified).

#### Built-in Event SFX, Volume Weight & Priority Table

| Event Type | Default SFX Key | Volume Weight | Priority |
| :--- | :--- | :--- | :--- |
| `victory` | `'victory'` | `1.0` | `3` (Highest) |
| `defeat` | `'defeat'` | `1.0` | `3` (Highest) |
| `stage_breach` | `'warning'` | `1.0` | `3` (Highest) |
| `execution_strike` | `'error'` | `1.0` | `3` (Highest) |
| `ability_cast` | `'confirm'` | `0.9` | `3` (Highest) |
| `ability_interrupt` | `'error'` | `0.85` | `3` (Highest) |
| `unit_death` | `'defeat'` | `0.85` | `3` (Highest) |
| `critical_hit` | `'confirm'` | `0.95` | `2` (Medium) |
| `shield_break` | `'error'` | `0.85` | `2` (Medium) |
| `freeze_shatter` | `'error'` | `0.85` | `2` (Medium) |
| `stun_applied` | `'error'` | `0.8` | `2` (Medium) |
| `taunt_applied` | `'warning'` | `0.75` | `2` (Medium) |
| `charm_applied` | `'warning'` | `0.75` | `2` (Medium) |
| `shield_absorb` | `'toggleon'` | `0.7` | `2` (Medium) |
| `heal_applied` | `'purchase'` | `0.65` | `2` (Medium) |
| `lifesteal_trigger` | `'purchase'` | `0.6` | `2` (Medium) |
| `projectile_impact` | `'uiclick'` | `0.6` | `2` (Medium) |
| `projectile_bounce` | `'tab'` | `0.55` | `2` (Medium) |
| `ability_telegraph` | `'warning'` | `0.85` | `1` (Standard) |
| `ability_channel` | `'hover'` | `0.7` | `1` (Standard) |
| `melee_attack` | `'uiclick'` | `0.55` | `1` (Standard) |
| `basic_attack` | `'uiclick'` | `0.5` | `1` (Standard) |
| `projectile_launch` | `'hover'` | `0.5` | `1` (Standard) |
| `status_apply` | `'toggleon'` | `0.5` | `1` (Standard) |
| `minion_despawn` | `'back'` | `0.5` | `1` (Standard) |
| `ranged_attack` | `'hover'` | `0.45` | `1` (Standard) |
| `status_remove` | `'toggleoff'` | `0.45` | `1` (Standard) |
| `attack_miss` | `'hover'` | `0.4` | `1` (Standard) |
| `status_tick` | `'hover'` | `0.3` | `1` (Standard) |

---

### 3.2 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `init` | `(config?)` | `void` | Initializes the combat audio bridge, sets master volume/arena width, registers custom `SystemAudio` reference and SFX overrides, and resets throttle counters. |
| `processFrameEvents` | `(arg1, arg2?)` | `void` | Priority-sorts (`3 > 2 > 1`) and dispatches combat events from an `EngineCore` frame tick using an isolated per-frame budget (`MAX_EVENTS_PER_FRAME = 8`, `MAX_EVENTS_PER_CATEGORY = 3`). |
| `triggerEvent` | `(eventType, payload?)` | `void` | Triggers an individual combat audio event directly, subject to a `16.6 ms` wall-clock category throttle window. |
| `calculatePan` | `(xUnit, customArenaWidth?)` | `number` | Computes stereo panning scalar in `[-1.0, 1.0]` from a horizontal X coordinate. |
| `playSpatialSFX` | `(sfxName, xUnit = 500, volume = 1.0)` | `void` | Plays a specific `SystemAudio` SFX key directly with stereo panning calculated from `xUnit`. |
| `registerSFXMap` | `(map)` | `void` | Merges custom event-type-to-SFX-key overrides into the active mapping table. |
| `setVolumeMultiplier` | `(multiplier)` | `void` | Sets the master volume multiplier clamped to `[0.0, 1.0]`. |
| `setEnabled` | `(enabled)` | `void` | Enables or disables all audio event dispatching. |
| `reset` | `()` | `void` | Clears standalone event throttle counters and resets the cached throttle timestamp. |

---

### 3.3 Detailed Method Reference

#### `EngineAudio.init(config = {})`
- **`config`** (`Object`, optional):
  - `enabled` (`boolean`): Sets active enablement state.
  - `masterVolume` (`number`): Clamped to `[0.0, 1.0]`.
  - `arenaWidth` / `arena_width` (`number`): Sets active arena width in pixels (must be `> 0`).
  - `systemAudio` / `audioEngine` / `systemAudioRef` (`Object`): Injects a custom `SystemAudio` instance (takes precedence over global `SystemAudio`).
  - `sfxMap` (`Object.<string, string>`): Replaces `customSfxMap` with a shallow copy of the provided mapping.

#### `EngineAudio.processFrameEvents(arg1, arg2)`
- **Polymorphic Signatures Supported:**
  - `processFrameEvents(eventsArray)`
  - `processFrameEvents(simulationState, eventsArray)`
  - `processFrameEvents(simulationState)` (reads `simulationState.events` or `simulationState.combatEvents`)
- **Behavior:**
  - Dynamically updates `currentArenaWidth` if `stateObj.arenaWidth`, `stateObj.arena.width`, or `stateObj.arenaConfig.width` is present.
  - Performs a stable descending sort by event priority (`3` $\rightarrow$ `2` $\rightarrow$ `1`), preserving arrival order within identical priority tiers.
  - Uses a fresh per-frame `Map` for category caps (`MAX_EVENTS_PER_CATEGORY = 3`) and stops after dispatching `MAX_EVENTS_PER_FRAME = 8` sounds.

#### `EngineAudio.triggerEvent(eventType, payload = {})`
- **`eventType`** (`string`): Combat event identifier (e.g. `'basic_attack'`, `'unit_death'`).
- **`payload`** (`Object | number | string | boolean`, optional):
  - If `number`: interpreted as `{ x: payload }`.
  - If `string` or `false`: interpreted as `{ sfxKey: payload }` (`false` explicitly mutes the event).
  - If `Object`: shallow-cloned and merged with `type = eventType`.
- **Throttling:** Resets `standaloneCategoryCounts` whenever elapsed time since `lastThrottleResetTime` is $\ge 16.6\text{ ms}$.

#### `EngineAudio.calculatePan(xUnit, customArenaWidth)`
- **Formula:**
  $$\text{centerX} = \frac{\text{width}}{2}, \quad \text{clampedX} = \min(\max(0, x_{\text{unit}}), \text{width}), \quad \text{Pan} = \frac{\text{clampedX} - \text{centerX}}{\text{centerX}}$$
- Returns `0.0` when `xUnit` is non-finite. Output is strictly within `[-1.0, 1.0]`.

#### `EngineAudio.playSpatialSFX(sfxName, xUnit = 500, volume = 1.0)`
- Resolves `pan = calculatePan(xUnit, currentArenaWidth)` and scales `volume` by `masterVolumeMultiplier` (clamped to `[0.0, 1.0]`), then dispatches directly to `SystemAudio` without category throttling.

#### SFX Key & `SystemAudio` Bridge Resolution Rules
- **SFX Key Resolution Order (`resolveSFXKey`):**
  1. **Explicit Mute Check:** If `event.sfxKey` or `event.soundEffect` is `null`, `false`, or an empty/whitespace string, returns `null` immediately without falling back to maps.
  2. **Direct Event SFX:** Uses `event.sfxKey || event.soundEffect` if non-empty string.
  3. **Custom Map Override:** Checks `customSfxMap[eventType]`.
  4. **Default Event Map:** Falls back to `DEFAULT_EVENT_SFX_MAP[eventType]` (unmapped events default to `0.6` volume weight when called with explicit `sfxKey`, or are skipped if unmapped).
- **Spatial Coordinate Extraction (`extractXPosition` / `extractYPosition`):**
  - Checks `event.x` / `event.y`, `event.posX` / `event.posY`, `event.position.{x,y}`, and then inspects `[event.unit, event.caster, event.attacker, event.target, event.source, event.minion]` (supporting `.position.{x,y}`, `.{x,y}`, `.posX`/`.posY`, and nested `.unit`). Preserves `0` coordinates via `Number.isFinite`.
- **`SystemAudio` Dispatch Targets:** Resolves `customSystemAudio` $\rightarrow$ `root.SystemAudio` $\rightarrow$ `window.SystemAudio` $\rightarrow$ `globalThis.SystemAudio` $\rightarrow$ `self.SystemAudio` $\rightarrow$ `global.SystemAudio`, and invokes the first available method among `playSFX`, `play`, `playSound`, or `trigger`, catching both synchronous errors and rejected Promises.

---

### 3.4 Data & Configuration Schemas

#### `EngineAudio.init(config)` Configuration Schema
```javascript
{
  enabled: true,                  // Optional boolean
  masterVolume: 1.0,              // Optional number in [0.0, 1.0]
  arenaWidth: 1000,               // Optional number > 0 (alias: arena_width)
  systemAudio: SystemAudioRef,    // Optional SystemAudio reference (aliases: audioEngine, systemAudioRef)
  sfxMap: {                       // Optional event-type -> sfxKey overrides
    basic_attack: 'custom_slash'
  }
}
```

#### Combat Audio Event Payload Schema
```javascript
{
  type: 'basic_attack',           // Event identifier (aliases: eventType, name)
  sfxKey: 'custom_sfx',           // Optional direct SFX key; set null, false, or '' to mute
  soundEffect: 'custom_sfx',      // Optional alias for sfxKey
  volume: 0.8,                    // Optional explicit volume override (aliases: vol, sfxVolume)
  pitch: 1.0,                     // Optional playback pitch clamped to [0.1, 2.0]
  x: 250,                         // Optional horizontal coordinate (aliases: posX, position.x)
  y: 600,                         // Optional vertical coordinate (aliases: posY, position.y)
  // Optional entity references used as coordinate fallbacks if x/y are omitted:
  unit: Object,
  caster: Object,
  attacker: Object,
  target: Object,
  source: Object,
  minion: Object
}
```

#### `SystemAudio` Dispatch Options Schema
Payload passed as the 2nd argument to `SystemAudio.playSFX(sfxName, sfxOptions)`:
```javascript
{
  pan: -0.5,                      // number in [-1.0, 1.0]
  volume: 0.85,                   // number in [0.0, 1.0]
  pitch: 1.02,                    // number in [0.1, 2.0]
  position: {
    x: 250,                       // number (defaults to currentArenaWidth / 2)
    y: 600                        // number (defaults to 400)
  }
}
```

---

## 4. EngineCombat (`engine_combat.js`)

**Last Updated:** 2026-11-26  --> 1:47 PM  
**Exported Symbol:** `EngineCombat` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Combat Calculations & Formulas Engine. Sole authority for defense mitigation math (positive defense & negative shred), compound damage multipliers (delegating passive Fortress Bulwark mitigation lookup to `EnginePassives` without double-counting status modifiers), critical strike rolls, execution thresholds, healing calculations, shield absorption & Undying minimum HP capping, visual-effect-only / unaffected entity immunity (`isVisualEffectOnly`, `isUnaffectedByEffects`), exiled/suspended/hidden unit protection (`isExiled`, `isSuspended`, `isHidden`), barrier damage negation (`isBlocked`), immediate lethal on-death passive triggers, passive cleanup, lethal status clearing & host-attachment separation (including `dieWithHost` / `isVisualEffectOnly` termination when an attached unit's host dies), whole-integer stage breach damage calculations (`Math.max(0, Math.round(attack_damage * siegeMultiplier))`), attached-unit lane synchronization & attached damage zone attacks (permitting attached units like Seraph `id: '040'` unless explicitly opted out via `canAttackDamageZoneWhileAttached === false`, and synchronizing whole-integer rounded `user_life`, `user_max_life`, `enemy_life`, and `enemy_max_life` across flat and nested team objects), stealth break rules, and the master `updateCombat` frame loop (delegating target acquisition to `EngineTargeting`, vitality/health checks to `EngineUnit`, CC/control flags to `EngineStatus`, and lane/distance/range helpers to `EngineArena`).

### 4.1 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `calculateDefenseMitigation` | `(rawDamage, defense, defenseMult?)` | `number` | Applies positive defense mitigation or negative defense shred (accepts numeric defense or a target entity). |
| `calculateNetDamage` | `(damageReceived, attacker?, target?, simulationState?, options?)` | `number` | Multiplies mitigated damage by `attacker.damageOutputMult`, `target.damageTakenMult`, and `EnginePassives` Bulwark mitigation without double-counting status modifiers. |
| `rollCrit` | `(critChance)` | `boolean` | Rolls `Math.random() <= clampedCritChance` (`[0.0, 1.0]`). |
| `calculateCritDamage` | `(baseDamage, critMultiplier = 1.5)` | `number` | Scales `baseDamage` by `critMultiplier` (defaults to `1.5`). |
| `checkExecution` | `(target, executionThreshold = 0.20)` | `boolean` | Returns `true` if living target's `health_current / health_max <= executionThreshold`. |
| `calculateEffectiveHeal` | `(baseHeal, caster?, target?)` | `number` | Computes `baseHeal * caster.healPowerMult * target.healReceivedMult`. |
| `applyHeal` | `(target, effectiveHeal)` | `number` | Restores HP clamped to `health_max` (returns `0` if visual-effect-only/unaffected, exiled/suspended/hidden, or inactive), syncs via `EngineUnit.syncHealth`, and returns actual HP restored. |
| `applyShieldAndDamage` | `(target, netDamage, options?)` | `{ damageToShield: number, damageToHP: number, isExecuted: boolean, isDead: boolean }` | Single source of truth for deducting damage from shields first, enforcing Undying (`HP >= 1`), and syncing health/death state via `EngineUnit.syncHealth`. |
| `calculateStageDamage` | `(unit, siegeMultiplier?)` | `number` | Computes whole-integer non-negative stage breach damage: `Math.max(0, Math.round(attack_damage * siegeMultiplier))` (unwrapping `unit.unit` if nested). |
| `calculateAndApplyDamage` | `(attacker, target, optionsOrDamage?, stateOrOptions?, extraOptions?)` | `DamageResolutionReport` | Full polymorphic damage pipeline (visual-effect-only & exiled/suspended target guards, reactive passive init guard, blind/dodge, defense or `ignoreDefense` bypass, crit, multipliers, `EngineStatus.processOnDamageTaken` & `isBlocked` barrier negation, execution, shields, lethal on-death passive triggers, passive deactivation, status clearing & attached-caster separation, lifesteal, events, floating text). |
| `getAttackInterval` | `(attackSpeed, attackSpeedMult = 1.0)` | `number` | Computes seconds between basic attacks: `1.0 / (attackSpeed * attackSpeedMult)` (accepts numeric `attackSpeed` or a unit entity). |
| `getEffectiveSpeed` | `(pixelSpeed, movespeedMult = 1.0)` | `number` | Computes effective velocity in px/s: `pixelSpeed * movespeedMult` (accepts numeric `pixelSpeed` or a unit entity). |
| `isUnitUnableToAttack` | `(unit)` | `boolean` | Returns `true` if unit is exiled/suspended/hidden, inactive/dead, or affected by Hard CC, Disarm, or active cast/channel locks. |
| `attackDamageZone` | `(unit, simulationState)` | `boolean` | Executes melee stage breach (`range <= 1`) or ranged stage-breach projectile (`range > 1`) against the opposing damage zone when the unit has no living non-stealthed enemy unit target (including attached units synced to a living host ally unless opted out via `canAttackDamageZoneWhileAttached === false`). |
| `updateCombat` | `(simulationState, dt, engineRefs?)` | `void` | Master combat frame loop called by `EngineCore.run()`. |

---

### 4.2 Detailed Method Reference

#### `EngineCombat.calculateAndApplyDamage(attacker, target, optionsOrDamage, stateOrOptions, extraOptions)`
- **Polymorphic Signatures Supported:**
  - `calculateAndApplyDamage(attacker, target, options)`
  - `calculateAndApplyDamage(attacker, target, damageOverride, state, options)`
  - `calculateAndApplyDamage(attacker, target, damageOverride, options)`
  - `calculateAndApplyDamage(attacker, target, damageOverride)`
- **Step-by-Step Resolution Pipeline:**
  1. **Visual-Effect-Only, Exiled/Suspended Protection, Target Vitality & Null-Attacker Safety:** Allows `attacker` to be `null`/`undefined` (e.g., hazard/environmental damage), but exits immediately (`hit: false`) if `target` (or `target.unit`) has `isVisualEffectOnly`, `isUnaffectedByEffects`, `isExiled`, `isSuspended`, or `isHidden` set to `true`, or is dead/inactive (`EngineUnit.isUnitAlive(target)`).
  2. **Reactive Always-On Passive Initialization Guard:** Ensures inactive passive abilities on `target` (and `target.unit`) are initialized via `EngineAbilities.canCast(..., { isPassiveEvaluation: true })` and `EngineAbilities.executeAbility(..., { isPassiveEvaluation: true, isInitialActivation: true })` prior to `EngineStatus.processOnDamageTaken`, even if `calculateAndApplyDamage` is invoked directly before the first `EnginePassives.updatePassives` tick.
  3. **Blind Check:** If `attacker` has `isBlinded` or `isBlind` and `!opts.cannotMiss`, emits `'attack_miss'` and `'MISS!'` floating text, returning `{ hit: false, dodged: false, missed: true, ... }`.
  4. **Defense Mitigation:** When `opts.ignoreDefense` or `opts.ignoreDefenses` is `true`, skips mitigation (`damageReceived = Math.max(0, rawAtk || 0)`). Otherwise sums `baseDefense + unitBonusArmor + zoneData.bonusArmor` (from `EnginePassives.getPassiveFortressBulwarkData`) and multiplies `targetDefMult * zoneData.defenseMult` before applying `calculateDefenseMitigation`.
  5. **Critical Strike:** Unless `opts.cannotCrit` is `true`, rolls `critChance` and applies `calculateCritDamage(..., critMultiplier)`.
  6. **Compound Net Damage:** Calls `calculateNetDamage` (deferring status-based `damageTakenMult` to `EngineStatus.processOnDamageTaken` via internal `_skipStatusDamageTakenMult` when active and avoiding duplicate application of `fortress_bulwark_buff` so vulnerability/reduction is never applied twice).
  7. **Status Interceptors, Barrier Negation & Evasion:** Calls `EngineStatus.processOnDamageTaken(target, damageDetails, state)` if available:
     - Handles `isDodged` (unless `opts.cannotDodge`), emitting `'attack_miss'` and returning `{ hit: false, dodged: true, missed: false, ... }`.
     - Handles `isBlocked` (on either the return object or `damageDetails`), setting `isBlocked = true` and `netDamage = 0` (suppressing crit, execution, lifesteal, `damageFlashTimer`, and floating damage text).
     - Otherwise applies modified `processed.damage`. Falls back to `target.dodgeChance` roll when `EngineStatus` is absent and `!opts.cannotDodge`.
  8. **Execution Threshold:** Skipped when `isBlocked` is `true`. Otherwise evaluates `opts.executionThreshold ?? attacker.executionThreshold ?? attacker.secondary_stats?.executionThreshold`; if triggered, sets `netDamage` to full remaining HP (`opts.instantExecution`) or multiplies by `opts.executionBonusMultiplier || 2.0`.
  9. **Shield, HP, Lethal Passive & Status/Attachment Cleanup:** Calls `applyShieldAndDamage(target, netDamage, { ...opts, isExecution })`. If `result.isDead === true`:
     - Immediately invokes `EnginePassives.triggerOnDeathPassives` and then `EnginePassives.deactivatePassive` for all active passives on `target` (and `target.unit`).
     - Clears status effects immediately via `EngineStatus.clearStatusesOnDeath` (with fallback splicing `statusEffects` / `statuses`, invoking `onRemove`, and calling `updateControlFlags` and `recalculateStatModifiers`).
     - Separates any attached caster hosted by `target` (e.g., `id === 'guardian_grace'`, `attachedCaster`, or `triggerOnTargetDeath`) by invoking `hostStatus.onRemove(target, hostStatus, state)` and clears `isAttached` / `attachedTo` if `target` itself was attached, before `EngineCore.cleanupDeadEntities` purges the unit.
  10. **Lifesteal, Callbacks & Events:** Triggers `target.damageFlashTimer = 0.15` (when `!isBlocked` and damage > 0), computes effective lifesteal from base stats + active status modifiers + `opts.lifestealRatio`/`opts.lifesteal` (preventing double-counting when `optLifesteal` matches `statusLifesteal`), heals `attacker` via `applyHeal` (when `!isBlocked`), invokes `target.onDamageTaken(...)`, pushes simulation events (`'basic_attack'`, `'critical_hit'`, `'execution_strike'`, `'lifesteal_trigger'`, `'unit_death'` with `target._deathEventEmitted = true`), and spawns floating combat text (when `!isBlocked`).

#### `EngineCombat.attackDamageZone(unit, simulationState)`
- Guards against `isUnitUnableToAttack(unit)` and exits (`false`) if `unit` currently holds an active living non-stealthed unit target.
- **Attached-Unit Permission & Host Lane Sync:** When `unit` (or `unit.unit`) is attached (`isAttached === true`, `attachedTo != null`, or `attachedTarget != null`):
  - If `attachedHost` is present, requires `EngineUnit.isUnitAlive(attachedHost)` (returning `false` if the host has died/become inactive).
  - Permits attacking the damage zone if `canAttackDamageZoneWhileAttached === true`, the unit is Seraph (`id: '040'` / `name: 'Seraph'`), or `canAttackDamageZoneWhileAttached` is not explicitly `false` across `unit`, `unit.unit`, `main_stats`, or `stats`.
  - Synchronizes `unit.lane` (and `unit.unit.lane`) with the living host's lane (`EngineArena.getStandardizedLane`) prior to resolving the opposing damage zone.
- Resolves opposing damage zone vertical boundary (`targetZoneY = isUser ? 40 : (arenaHeight - 40)`, where `isUser` matches `'user'`, `'player'`, `'blue'`, or `'ally'`).
- When `Math.abs(unitY - targetZoneY) <= pixelRange` and `unit.attackCooldown <= 0`:
  - Computes rounded whole-number stage breach damage: `stageDamage = Math.max(0, Math.round(this.calculateStageDamage(unit)))`.
  - **Melee (`range <= 1`):** Rounds and synchronizes `user_max_life` / `enemy_max_life` across `simulationState` and `simulationState.user` / `simulationState.enemy`, deducts `stageDamage` from `simulationState.enemy_life` (or `simulationState.user_life`) clamped and rounded to `Math.max(0, Math.round(currentLife - stageDamage))`, mirrors onto `simulationState.enemy.current_life` (or `simulationState.user.current_life`), resets `attackCooldown`, sets `jitterTimer = 0.15` / `jitterDuration = 0.15`, calls `handleAttackStealthBreak(unit, simulationState)`, pushes `'stage_breach'` to `simulationState.events`, and spawns red floating damage text.
  - **Ranged (`range > 1`):** Resets `attackCooldown` and jitter timers, calls `handleAttackStealthBreak(unit, simulationState)`, spawns a stage-breach projectile via `EngineProjectile.spawnProjectile(unit, { x: targetX, y: targetZoneY }, stageBreachSpec, simulationState)` (propagating `resolvedLane` onto `stageBreachSpec.lane` when unset), and pushes both `'ranged_attack'` and `'projectile_launch'` events.

#### `EngineCombat.updateCombat(simulationState, dt, engineRefs)`
- **Per-Frame Execution Flow:**
  1. Calls `EngineAbilities.updateAbilities(simulationState, deltaTime)`.
  2. Iterates all living units (`EngineUnit.isUnitAlive(unit)`) to decrement `damageFlashTimer`, `jitterTimer`, and `attackCooldown`.
  3. **Passive Abilities:** Evaluates inactive passive abilities via `EngineAbilities.canCast(..., { isPassiveEvaluation: true })` and activates them via `EngineAbilities.executeAbility(..., { isPassiveEvaluation: true, isInitialActivation: true, isInitialPassiveActivation: true, ignoreCooldown: true, bypassValidation: true })` independently of basic attack cooldowns or CC locks.
  4. **Action Lock Gate:** Skips basic attacks and active abilities if `isUnitUnableToAttack(unit)` is `true` (including exiled, suspended, or hidden units).
  5. **Attached Unit Host Sync / Detach or Die-With-Host Check:** If `unit` (or `unit.unit`) has `isAttached === true` and `attachedTo != null`:
     - When `attachedTo` is alive (`EngineUnit.isUnitAlive(attachedHost)`), marks `isActivelyAttachedToLivingHost = true` and synchronizes `unit.lane` (and `unwrappedUnit.lane`) with the host's lane prior to target acquisition.
     - When `attachedTo` has died/become inactive:
       - If `unit.dieWithHost === true` or `unit.isVisualEffectOnly === true` (on root or `unit.unit`), cleans up `_guardianGraceState` (`active = false`, `detached = true`, marks `haloTelegraph` and `tetherBeam` inactive/expired/isDead with `isPermanent = false`, `duration = 0`, `life = 0` and nulls them), clears attachment/immunity/untargetable flags (`isAttached`, `attachedTo`, `attachedTarget`, `attachedAllyId`, `isVisualEffectOnly`, `isUnaffectedByEffects`, `dieWithHost`, `isUntargetable`, `untargetable`, `isInvulnerable`, `invulnerable`, `isMoveRestricted`), sets HP to `0` and `isDead = true` via `EngineUnit.syncHealth`, emits `'unit_death'` once (`_deathEventEmitted = true`), and skips the remainder of the tick for that unit.
       - Otherwise, clears attachment flags (`isAttached = false`, `attachedTo = null`, `attachedTarget = null`, `attachedAllyId = null`, `isUntargetable = false`, `untargetable = false`, `isMoveRestricted = false`), restores `scale` / `model_config.scale` from `_guardianGraceState.originalScale`, and expires/clears `_guardianGraceState.haloTelegraph` and `_guardianGraceState.tetherBeam`.
  6. **Target Acquisition:** If `attack_target_allowed === 'enemy_damage_zone'`, clears target locks (`syncUnitTargetLock(unit, null)`). Otherwise clears stale/stealthed target references (`EngineTargeting.clearStaleTargetReferences` and vitality/stealth checks) and delegates lane target acquisition to `EngineTargeting.findLaneTarget(unit, entities, arenaWidth, arenaHeight, targetOverride)`, synchronizing `unit.target`, `unit.currentTarget`, and `unit.activeTarget` across `unit` and `unit.unit`.
  7. **Active Abilities:** Evaluates non-passive abilities in `unit.ability`; if one executes (`result.success`), skips basic attack on that frame to prevent overlapping actions.
  8. **Basic Attack vs. Damage Zone:**
     - If a living non-stealthed `target` exists and `dist <= effectiveReach` (where `effectiveReach = pixelRange + targetRadius`, or `Math.max(pixelRange + targetRadius, attackerRadius + targetRadius + 12)` for melee `range <= 1`), resets `attackCooldown`, triggers `jitterTimer = 0.15` / `jitterDuration = 0.15`, resolves stealth break (`handleAttackStealthBreak`), and either applies direct melee damage (separating overlapping units by `minCollisionDist + 2` only when `!isActivelyAttachedToLivingHost`) or spawns a ranged projectile via `EngineProjectile.spawnProjectile`.
     - Only when `target` is `null` (no living non-stealthed enemies remain in lane), calls `attackDamageZone(unit, simulationState)`.

#### Stealth Break Rules (`handleAttackStealthBreak`)
- When a unit initiates a basic attack or damage zone attack:
  - Standard breakable stealth statuses (`id === 'stealth'` or tag `'stealth'`) are dispelled via `EngineStatus.dispel` and stealth flags (`isStealthed`, `stealth`) are cleared across `unit`, `main_stats`, `stats`, and `unit.unit`.
  - **Persistent Stealth Preservation:** If the attacker has an active stealth status with `breakOnAttack === false` or `id === 'ghostly_form_stealth'` (or is Wraith `id: '021'` without breakable-only stealth), stealth remains active through the attack.

---

### 4.3 Combat Formulas & Rules

- **Defense Mitigation (`calculateDefenseMitigation`):**
  $$\text{effectiveDefense} = \text{baseDef} \times \text{defenseMult}$$
  $$\text{DamageReceived} = \begin{cases} \text{RawDamage} \times \dfrac{100}{100 + \text{effectiveDefense}}, & \text{if } \text{effectiveDefense} \ge 0 \\[10pt] \text{RawDamage} \times \left(2.0 - \dfrac{100}{100 - \text{effectiveDefense}}\right), & \text{if } \text{effectiveDefense} < 0 \end{cases}$$

- **Net Damage Scaling (`calculateNetDamage`):**
  $$\text{NetDamage} = \max\left(0,\ \text{DamageReceived} \times \text{damageOutputMult}_{\text{attacker}} \times \text{damageTakenMult}_{\text{target}}\right)$$
  *(When `ignoreDefense` / `ignoreDefenses` is `true`, defensive reductions `< 1.0` on `damageTakenMult` are clamped to `1.0` while vulnerability multipliers `> 1.0` still apply.)*

- **Critical Damage (`calculateCritDamage`):**
  $$\text{CritDamage} = \text{BaseDamage} \times \text{critMultiplier} \quad (\text{default } \text{critMultiplier} = 1.5)$$

- **Execution Threshold (`checkExecution`):**
  $$\text{Triggers if } \frac{\text{health\_current}}{\text{health\_max}} \le \text{executionThreshold} \quad (\text{default } \text{executionThreshold} = 0.20)$$

- **Effective Healing (`calculateEffectiveHeal`):**
  $$\text{EffectiveHeal} = \text{BaseHeal} \times \text{healPowerMult}_{\text{caster}} \times \text{healReceivedMult}_{\text{target}}$$

- **Stage Breach Damage (`calculateStageDamage`):**
  $$\text{StageDamage} = \max\left(0,\ \text{round}\left(\text{attack\_damage} \times \text{siegeMultiplier}\right)\right) \quad (\text{default } \text{siegeMultiplier} = 1.0)$$

- **Attack Interval & Effective Movement Speed:**
  $$\text{AttackInterval} = \frac{1.0}{\text{attack\_speed} \times \text{attack\_speedMult}}, \qquad \text{EffectiveSpeed} = \text{pixelSpeed} \times \text{movespeedMult}$$

---

### 4.4 Data, Report & Event Schemas

#### `calculateAndApplyDamage` Options Schema
```javascript
{
  baseDamageOverride: 120,          // Optional number overriding attacker.attack_damage
  isPhysical: true,                 // Optional boolean (defaults to !opts.isMagic)
  isMagic: false,                   // Optional boolean
  damageType: 'physical',           // Optional string: 'physical' | 'magic' | custom
  isRedirectedDamage: false,        // Optional boolean forwarded to processOnDamageTaken
  ignoreDefense: false,             // Optional boolean (alias: ignoreDefenses)
  ignoreShield: false,              // Optional boolean bypassing target shieldAmount
  cannotMiss: false,                // Optional boolean bypassing attacker Blind
  cannotDodge: false,               // Optional boolean bypassing target Evasion/Dodge
  cannotCrit: false,                // Optional boolean disabling critical strike rolls
  executionThreshold: 0.20,         // Optional number in [0.0, 1.0]
  instantExecution: false,          // Optional boolean (deals 100% remaining HP on execute)
  executionBonusMultiplier: 2.0,    // Optional number (default 2.0x on execute)
  lifestealRatio: 0.15              // Optional number (alias: lifesteal)
}
```

#### `calculateAndApplyDamage` Return Report Schema
```javascript
// Returned on Hit (hit: true)
{
  hit: true,                        // boolean: true if attack connected (not missed or dodged)
  dodged: false,                    // boolean: true if evaded by target
  missed: false,                    // boolean: true if missed due to Blind
  rawDamage: 100,                   // number: pre-mitigation damage
  netDamage: 85,                    // number: post-mitigation/multiplier damage (0 if isBlocked)
  damageDealt: 85,                  // number: damageToShield + damageToHP
  damageToShield: 30,               // number: damage absorbed by target shields
  damageToHP: 55,                   // number: damage deducted from target health_current
  isCrit: false,                    // boolean: true if critical strike triggered (false if isBlocked)
  isExecuted: false,                // boolean: true if execution threshold triggered (false if isBlocked)
  isDead: false,                    // boolean: true if target died from this hit
  lifestealHealed: 12.75            // number: actual HP restored to attacker via lifesteal
}

// Returned on Miss, Dodge, or Visual-Effect-Only/Exiled/Suspended/Dead/Inactive Target (hit: false)
{
  hit: false,
  dodged: boolean,                  // true if dodged
  missed: boolean,                  // true if blinded miss
  damageDealt: 0,
  isCrit: false,
  isExecuted: false,
  damageToShield: 0,
  damageToHP: 0
}
```

#### Unit Attachment, Visual-Only & Host Separation State Schema
Used by `EngineCombat` (`calculateAndApplyDamage`, `applyHeal`, `attackDamageZone`, `updateCombat`) and `EngineCore` (`cleanupDeadEntities`) to protect visual-effect-only entities, keep attached units synchronized with their host ally, permit attached damage zone breaches when eligible, and cleanly separate or terminate them when the host dies:
```javascript
// Attached Caster / Visual-Effect-Only Unit Fields
{
  isAttached: true,                 // boolean: prevents melee collision separation while host lives; still permits damage zone attacks unless opted out
  attachedTo: hostUnitEntity,       // Object | null: living host ally reference (lane synced each tick)
  attachedTarget: hostUnitEntity,   // Optional alias cleared on detach/death
  attachedAllyId: string | null,    // Optional host ID cleared on detach/death
  canAttackDamageZoneWhileAttached: true, // Optional boolean (default allowed when attached, e.g., Seraph '040'; set false to forbid)
  isVisualEffectOnly: false,        // boolean: makes unit immune to damage/healing/hazards & dies when host dies
  isUnaffectedByEffects: false,     // boolean: makes unit immune to damage/healing/hazards
  dieWithHost: false,               // boolean: kills unit and emits 'unit_death' immediately when attachedTo dies
  isUntargetable: true,             // Reset to false upon host death/detachment
  isInvulnerable: false,            // Reset to false upon die-with-host termination
  isMoveRestricted: true,           // Reset to false upon host death/detachment
  _guardianGraceState: {            // Optional Guardian Grace attachment state
    active: true,
    detached: false,
    originalScale: 1.0,
    haloTelegraph: Object | null,
    tetherBeam: Object | null
  }
}

// Host Status Entry Fields (on hostUnitEntity.statusEffects[])
{
  id: 'guardian_grace',
  attachedCaster: casterUnitEntity, // Separated via onRemove(host, status, state) when host dies
  triggerOnTargetDeath: true,
  onRemove: function (host, status, state) {}
}
```

#### Stage Breach Projectile Spec Schema (passed to `EngineProjectile.spawnProjectile` in `attackDamageZone`)
```javascript
{
  ...unit.projectile,
  isStageBreach: true,
  stageDamage: number,              // Whole-integer rounded stage breach damage
  damage: number,                   // Whole-integer rounded stage breach damage
  isDamageZoneTarget: true,
  targetZoneY: number,              // 40 for user team, arenaHeight - 40 for enemy team
  targetX: number,
  targetY: number,
  team: string,
  lane?: string
}
```

#### `EngineStatus.processOnDamageTaken` Interception Payload Schema
Passed as `damageDetails` to `EngineStatus.processOnDamageTaken(target, damageDetails, state)`:
```javascript
{
  damage: number,
  rawDamage: number,
  attacker: Object | null,
  target: Object,
  isPhysical: boolean,
  isMagic: boolean,
  isRedirectedDamage: boolean,
  type: string,                     // 'physical' | 'magic' | opts.damageType
  cannotDodge: boolean | undefined,
  ignoreDefense: boolean,
  options: Object
}
// Expected optional return shape from processOnDamageTaken:
// { isDodged?: boolean, isBlocked?: boolean, damage?: number }
// Note: Setting isBlocked: true zeros netDamage and suppresses crit, execution, lifesteal, flash, and damage floating text.
```

#### `target.onDamageTaken` Hook Payload Schema
```javascript
{
  attacker: Object | null,
  damageDealt: number,
  isCrit: boolean,
  isExecuted: boolean
}
```

#### Combat Simulation Events Emitted (`simulationState.events`)
```javascript
// Standard / Crit / Execution Hit
{
  type: 'basic_attack' | 'critical_hit' | 'execution_strike',
  attacker: Object | null,
  target: Object,
  damage: number,
  x: number,
  y: number
}

// Miss or Dodge
{
  type: 'attack_miss',
  attacker: Object | null,
  target: Object,
  x: number,
  y: number
}

// Lifesteal Healing Triggered
{
  type: 'lifesteal_trigger',
  attacker: Object,
  target: Object,
  amount: number,
  x: number,
  y: number
}

// Lethal Damage or Die-With-Host Death Event (also sets target._deathEventEmitted = true)
{
  type: 'unit_death',
  unit: Object,
  target: Object,
  attacker: Object | null,
  x: number,
  y: number
}

// Melee Damage Zone Breach
{
  type: 'stage_breach',
  attacker: Object,
  damage: number,
  x: number,
  y: number
}

// Ranged Basic Attack & Projectile Launch (unit or damage zone)
{
  type: 'ranged_attack' | 'projectile_launch',
  attacker: Object,
  target: Object | null,
  targetX?: number,
  targetY?: number,
  x: number,
  y: number
}
```

---

## 5. EngineCore (`engine_core.js`)

**Last Updated:** 2026-11-23  --> 5:27 AM  
**Exported Symbol:** `EngineCore` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Battle Simulation Orchestrator. Sole authority for master simulation state initialization (`init`), deterministic frame tick orchestration (`run`), sudden-death periodic life decay, whole-integer team life/max_life clamping and synchronization (`user_life`, `user_max_life`, `enemy_life`, `enemy_max_life` across flat fields and nested `user`/`enemy` objects), victory/defeat evaluation, dead entity/projectile/hazard/lane-wave/weather cleanup (including on-death passive triggers, passive deactivation, death status clearing & attached-unit separation, cascading cleanup for attached units killed during host death callbacks, active cast/channel interruption, preservation of newly spawned living entities from death passives, and `_suspendedUnits` isolation), physical canvas & VFX pool cleanup across rounds/resets, event-to-log translation via `EngineLogger`, and simulation state access/reset.

### 5.1 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `init` | `(initData?)` | `Object` (`activeBattleData`) | Clears any leftover `_suspendedUnits` from a previous round, initializes the master battle simulation state (including normalized whole-integer `user_life`, `user_max_life`, `enemy_life`, `enemy_max_life` mirrored onto `user` and `enemy`, `_suspendedUnits`, `laneWaves`, and `weathers`), spawns all deployed user and enemy units via `EngineUnit.createUnit`, binds logging/VFX helpers, syncs viewport metrics, clears residual canvas/VFX/lane-wave/weather pools, and runs the initial pre-combat render pass. |
| `run` | `()` | `{ user_life: number, enemy_life: number, isFinished: boolean, battle_logs: Array }` | Executes one deterministic battle simulation frame tick across all subsystems in strict order, synchronizes and rounds team lives to whole integers, clears `_suspendedUnits`, `laneWaves`, and `weathers` upon match finish, and returns current life/completion status. |
| `log` | `(entry)` | `string \| Object \| null \| undefined` | Delegates battle log recording to `EngineLogger.log(activeBattleData, entry)`. |
| `getBattleData` | `()` | `Object \| null` | Returns a direct reference to the active master simulation state (`activeBattleData`). |
| `reset` | `()` | `void` | Clears `_suspendedUnits`, `laneWaves`, `weathers`, VFX pools, and the physical `<canvas>` backing buffer, clears `activeBattleData` and cached canvas/context references, and resets internal diagnostic flags. |

---

### 5.2 Detailed Method Reference & Frame Pipeline

#### `EngineCore.init(initData = {})`
- **Initialization Sequence:**
  1. Clears any leftover `activeBattleData._suspendedUnits` (`length = 0`) from a previous round before reconstructing simulation state.
  2. Resolves `canvas` (from `initData.canvas` or `document.getElementById(canvasId)`, defaulting `canvasId` to `'battleCanvas'`) and `2d` rendering `ctx`, caching both in private `lastCanvas` and `lastCtx` references for cleanup fallback.
  3. Resolves `arenaWidth` and `arenaHeight` from `initData` (`arenaWidth` / `arena_width`), `canvas` dimensions, or `EngineArena.VIRTUAL_BOUNDS` (`1000 x 1250`).
  4. Normalizes, clamps (`[0, max_life]`), and rounds `user_life`, `user_max_life`, `enemy_life`, `enemy_max_life` to whole integers (all default to `1000`), mirrors them onto nested `activeBattleData.user` and `activeBattleData.enemy` objects (`current_life` and `max_life`), sets `round` (default `1`), and loads initial `battle_logs` (from `initData.battle_logs`, `initData.battle_data.battle_logs`, or `SystemGameData.battle_logs`).
  5. Constructs `activeBattleData` with entity/VFX/hazard collections (`entities`, `_suspendedUnits`, `projectiles`, `hazards`, `barricades`, `laneWaves`, `weathers`, `particles`, `abilityBanners`, `telegraphs`, `beams`, `tacticalWaves`, `shockwaves`, `floatingTexts`, `decals`, `events`), defines enumerable getter/setter aliases (`units` $\leftrightarrow$ `entities`, `groundHazards` $\leftrightarrow$ `hazards`), and attaches `.log(...)` and `.addFloatingText(...)` helpers directly on `activeBattleData`.
  6. Instantiates all deployed user units (`team: 'user'`) and enemy units (`team: 'enemy'`) exclusively via `EngineUnit.createUnit(unitDef, { team, round, arenaWidth, arenaHeight })` (supporting both array and single-object return values).
  7. Synchronizes viewport metrics with `EngineRendering.setViewportMetrics({ cssWidth, cssHeight, dpr })` when `canvas` has valid positive `width` and `height` (`cssWidth = canvas.clientWidth || canvas.width`, `cssHeight = canvas.clientHeight || canvas.height`, `dpr = canvas.width / canvas.clientWidth` or `initData.dpr || 1`).
  8. Calls `clearPhysicalCanvasAndVFX(activeBattleData)` (clearing `state.laneWaves` (`length = 0`), clearing `state.weathers` (`length = 0`), invoking `EngineVFX.clearAllVFX`, `EngineVFX.resetPool`, `EngineRendering.clearCanvas`, and resetting transform + `ctx.clearRect` on the full canvas backing buffer) to wipe residual pixels and pooled VFX from any previous round, then executes `EngineRendering.renderAllLayers(activeBattleData)` once to draw the static deployment battlefield.

#### `EngineCore.run()` — Deterministic Frame Tick Pipeline
- **Guard Clauses:**
  - Returns `{ user_life: 0, enemy_life: 0, isFinished: true, battle_logs: [] }` if `!activeBattleData || !activeBattleData.isInitialized`.
  - If `activeBattleData.isFinished === true`, synchronizes and rounds team lives and immediately returns current `{ user_life, enemy_life, isFinished: true, battle_logs }`.
  - Ensures `activeBattleData._suspendedUnits` is initialized as an array (`[]`) if missing.
- **Delta Time Clamping:** Computes $\Delta t = \text{clamp}\left(\frac{\text{now} - \text{lastTimestamp}}{1000},\ 0.001,\ 0.1\right)$ in seconds, updates `lastTimestamp` and `currentTimeMs`, and clears `activeBattleData.events = []`.
- **Strict 10-Step Execution Order:**
  1. **Sudden-Death Periodic Life Decay:** Evaluates whether any living unit exists across `activeBattleData.entities`, `activeBattleData.units`, or `activeBattleData._suspendedUnits` via `EngineUnit.isUnitAlive(unit)`. When no active or suspended living units remain, increments `emptyArenaTimer += dt` and sets `emptyArenaExtraDecay = Math.floor(emptyArenaTimer)` (otherwise resets both to `0`). Every `0.1s` (`periodicLifeTimer >= 0.1`), deducts $\text{tickDecay} = \text{round}(1 + \text{emptyArenaExtraDecay} \times 10)$ from both `user_life` and `enemy_life` (clamped at `0`) and synchronizes rounded whole-integer life/max_life values across `activeBattleData`, `activeBattleData.user`, and `activeBattleData.enemy`.
  2. **Status Effects & Crowd Control:** `EngineStatus.updateStatusEffects(activeBattleData, dt)`
  3. **Environmental Ground Hazards, Lane Waves, Arena Weathers & Barricades:** `EngineHazards.updateHazards(activeBattleData, dt)`
  4. **Ability Cooldowns, Casts, Channels & Passives:** `EngineAbilities.updateAbilities(activeBattleData, dt)` (emits a single `console.warn` if `EngineAbilities` is missing).
  5. **Movement, Pursuit & Boundary Clamping:** `EngineMovement.updateMovement(activeBattleData, dt)`
  6. **Basic Attacks & Combat Calculations:** `EngineCombat.updateCombat(activeBattleData, dt)`
  7. **Projectile Trajectories & Impact Payloads:** `EngineProjectile.updateProjectiles(activeBattleData, dt)`
  8. **Minion Lifespans & Summon Tethers:** `EngineSummon.updateSummons(activeBattleData, dt)`
  9. **Visual Effects, Floating Texts & Particle Pools:** `EngineVFX.updateVFX(activeBattleData, dt)`
  10. **Victory/Defeat Evaluation, Cleanup, Logging, Audio & Rendering:**
      - Normalizes, clamps, and rounds `user_life` / `enemy_life` / `user_max_life` / `enemy_max_life` across flat state fields and `user` / `enemy` objects, then evaluates match end when `!isFinished`: `enemy_life <= 0` sets `isFinished = true` (`justFinished = true`) and emits `{ type: 'victory' }`; else `user_life <= 0` sets `isFinished = true` (`justFinished = true`) and emits `{ type: 'defeat' }`.
      - **Dead Entity Cleanup (`cleanupDeadEntities`):** Captures a deduplicated snapshot of active battlefield entities (`entities` / `units`) while ignoring units present in `_suspendedUnits` (omitting suspended units from `entities` / `units` without deactivating or killing them):
        - **Initial Pass:** For every active dead unit (`unit.isDead === true` or `unit.unit.isDead === true`):
          - Triggers on-death passives via `EnginePassives.triggerOnDeathPassives(unit, battleData)` unless the unit died due to despawn or breach (`unit.despawned || unit.breached`).
          - Deactivates active passives via `EnginePassives.deactivatePassive`.
          - Clears status effects via `EngineStatus.clearStatusesOnDeath(unit, battleData)` (with fallback splicing `statusEffects`, invoking `status.onRemove(unit, status, battleData)` once via `_onRemoveCalled`, and calling `EngineStatus.updateControlFlags(unit)`) so attached units separate/die immediately on host death, and clears `isAttached` / `attachedTo` / `attachedTarget` / `attachedAllyId` if the dead unit itself was attached.
          - Interrupts active wind-up casts (`isCasting` / `currentCast` / `castState`) and channels (`isChanneling` / `currentChannel` / `channelState`), invoking `onInterrupt(unit, 'CASTER_DEAD')` and emitting `'ability_interrupt'`.
          - Emits `'unit_death'` once (`_deathEventEmitted`).
        - **Secondary Cascading Pass:** Iteratively scans `preCleanupUnits` (`while (foundNewlyDeadUnit)`) for any attached unit that became dead (`u.isDead === true` or `u.unit.isDead === true`) during the on-death / `onRemove` callbacks, deactivating its passives, clearing its remaining statuses and attachment refs, interrupting its casts/channels, and emitting `'unit_death'` once in the same tick.
        - **Collection Rebuild & Purge:** Rebuilds `entities` / `units` retaining surviving pre-cleanup units **and** any new living entities spawned during on-death passive callbacks while excluding all dead units (including attached units killed during host death), purges expired/dead projectiles from `projectiles`, purges expired/dead/zero-duration hazards from `groundHazards` and `hazards`, purges expired/dead/inactive/zero-duration lane waves in-place from `laneWaves`, and purges expired/dead/inactive/zero-duration weather effects in-place from `weathers`.
      - **Battle Log Recording (`recordFrameEvents`):** Translates `'ability_cast'`, `'unit_death'` (excluding `unit.isMinion`), `'stage_breach'`, `'critical_hit'`, and `'execution_strike'` events into formatted log lines via `EngineLogger.log`.
      - **Suspended Units, Lane Waves, Weathers & Lingering VFX Purge on Match End:** When `justFinished === true`, clears `activeBattleData._suspendedUnits` (`length = 0`), clears `activeBattleData.laneWaves` (`length = 0`), clears `activeBattleData.weathers` (`length = 0`), and calls `EngineVFX.purgeLingeringEffects(activeBattleData, 0)` if available.
      - **Audio & Rendering:** Calls `EngineAudio.processFrameEvents(activeBattleData)` followed by `EngineRendering.renderAllLayers(activeBattleData, dt)` and final `syncAndRoundTeamLives(activeBattleData)`.

---

### 5.3 Data, State & Log Schemas

#### `EngineCore.init(initData)` Input Configuration Schema
```javascript
{
  canvasId: 'battleCanvas',               // Optional string (alias: canvas_id)
  canvas: HTMLCanvasElement,              // Optional direct canvas element reference
  ctx: CanvasRenderingContext2D,          // Optional direct 2D context reference
  dpr: 1,                                 // Optional device pixel ratio fallback when clientWidth/clientHeight are unavailable
  arenaWidth: 1000,                       // Optional number (alias: arena_width; defaults to canvas.width or 1000)
  arenaHeight: 1250,                      // Optional number (alias: arena_height; defaults to canvas.height or 1250)
  round: 1,                               // Optional number (aliases: current_round, roundNumber)
  battle_logs: [],                        // Optional initial log array (or battle_data.battle_logs)

  // User team life & roster (also supports flat user_life / user_max_life / user_deployed_units / user_units)
  user: {
    current_life: 1000,
    max_life: 1000,
    deployed_units: []
  },

  // Enemy team life & roster (also supports flat enemy_life / enemy_max_life / enemy_deployed_units / enemy_units)
  enemy: {
    current_life: 1000,
    max_life: 1000,
    deployed_units: []
  }
}
```

#### Master Simulation State Schema (`activeBattleData`)
```javascript
{
  round: 1,
  canvasId: 'battleCanvas',
  canvas: HTMLCanvasElement | null,
  ctx: CanvasRenderingContext2D | null,
  arenaWidth: 1000,
  arenaHeight: 1250,
  arena: { width: 1000, height: 1250 },
  arenaConfig: { width: 1000, height: 1250 },
  user_life: 1000,                        // Whole integer clamped to [0, user_max_life]
  user_max_life: 1000,                    // Whole integer >= 0
  enemy_life: 1000,                       // Whole integer clamped to [0, enemy_max_life]
  enemy_max_life: 1000,                   // Whole integer >= 0
  user: { current_life: 1000, max_life: 1000 },   // Synchronized with flat user_life / user_max_life
  enemy: { current_life: 1000, max_life: 1000 },  // Synchronized with flat enemy_life / enemy_max_life
  periodicLifeTimer: 0,
  emptyArenaTimer: 0,
  emptyArenaExtraDecay: 0,

  // Active simulation collections & property aliases
  entities: [],                           // Aliased via getter/setter `units`
  _suspendedUnits: [],                    // Off-field/suspended unit references preserved across cleanup ticks
  projectiles: [],
  hazards: [],                            // Aliased via getter/setter `groundHazards`
  barricades: [],
  laneWaves: [],                          // Active lane-sweeping wave hazards managed by EngineHazards
  weathers: [],                           // Active arena-wide environmental weather effects managed by EngineHazards
  particles: [],
  abilityBanners: [],
  telegraphs: [],
  beams: [],
  tacticalWaves: [],
  shockwaves: [],
  floatingTexts: [],
  decals: [],
  events: [],
  battle_logs: [],

  // Timing & lifecycle state
  lastTimestamp: number,
  currentTimeMs: number,
  isInitialized: true,
  isFinished: false,

  // Bound helper methods
  log: function (entry) {},
  addFloatingText: function (arg1, arg2, arg3, arg4) {}
}
```

#### `EngineCore.run()` Return Summary Schema
```javascript
{
  user_life: 950,
  enemy_life: 820,
  isFinished: false,
  battle_logs: Array
}
```

#### Formatted Log Entries Dispatched to `EngineLogger.log`
```text
[Ability Cast] [User] Knight casted shield_bash
[Unit Kill] [User] Knight killed [Enemy] Goblin
[Unit Kill] [Enemy] Goblin was killed
[Stage Breach] [User] Knight breached the enemy defense zone for 85 damage
[Stage Breach] [Enemy] Goblin breached the user defense zone for 40 damage
[Critical Hit] [User] Archer landed a critical hit on [Enemy] Orc for 150 damage
[Execution Strike] [User] Assassin executed [Enemy] Mage for 210 damage
```

---

## 6. EngineHazards (`engine_hazards.js`)

**Last Updated:** 2026-11-23  --> 10:23 AM  
**Exported Symbol:** `EngineHazards` (UMD: AMD, CommonJS `module.exports`, `globalThis`, `window`, `self`, `global`)  
**Role:** Environmental Ground Hazards, Lane-Sweeping Waves, Arena Weathers & One-Way Barricade Walls Engine. Sole authority for creating, ticking, applying periodic AoE damage from, and expiring environmental ground hazard pools (`state.groundHazards` / `state.hazards`), creating, advancing, serving as the single positional authority for sweeping damage/forced drag/destination impact from, and expiring lane-sweeping waves (`state.laneWaves`), creating, ticking, applying arena-wide periodic percentage/flat damage from, and expiring environmental weather effects (`state.weathers`), as well as creating, ticking, and expiring temporary one-way barricade walls (`state.barricades`). Excludes visual-effect-only / unaffected entities (`isVisualEffectOnly`, `isUnaffectedByEffects`) from hazard, wave, and weather interactions; delegates team/lane normalization to `EngineArena`, vitality/health checks to `EngineUnit`, damage resolution to `EngineCombat`, and floating combat text to `EngineVFX`.

### 6.1 Default Constants & Limits

| Constant | Value | Description |
| :--- | :--- | :--- |
| `DEFAULT_HAZARD_RADIUS` | `60` | Default ground hazard pool radius in pixels. |
| `DEFAULT_HAZARD_DAMAGE_PER_TICK` | `10` | Fallback AoE damage per tick when unspecified. |
| `DEFAULT_HAZARD_DURATION` | `4.0` | Default ground hazard lifetime in seconds. |
| `DEFAULT_HAZARD_TICK_INTERVAL` | `0.5` | Default interval between AoE damage ticks in seconds. |
| `DEFAULT_HAZARD_BORDER_WIDTH` | `2` | Default stroke width in pixels for hazard pool borders. |
| `DEFAULT_HAZARD_COLOR` | `'#ef4444'` | Default primary hex color for hazard pools and floating damage text. |
| `DEFAULT_WAVE_SPEED` | `420` | Default lane-sweeping wave travel speed in pixels per second. |
| `DEFAULT_WAVE_HEIGHT` | `72` | Default lane-sweeping wave vertical hitbox height in pixels. |
| `DEFAULT_WAVE_DAMAGE` | `0` | Default first-hit magic damage dealt by a lane-sweeping wave during sweep. |
| `DEFAULT_WAVE_DESTINATION_DAMAGE` | `0` | Default magic impact damage dealt to caught/overlapping enemy units when a wave reaches `endY`. |
| `DEFAULT_WAVE_COLOR` | `'rgba(14, 165, 233, 0.42)'` | Default body fill color for lane-sweeping waves. |
| `DEFAULT_WAVE_CREST_COLOR` | `'#e0f2fe'` | Default leading crest highlight color for lane-sweeping waves. |
| `DEFAULT_WAVE_STROKE_COLOR` | `'#0284c7'` | Default border stroke color for lane-sweeping waves. |
| `DEFAULT_WAVE_SYMBOL` | `'🌊'` | Default center glyph/emoji rendered on lane-sweeping waves. |
| `DEFAULT_DAMAGE_ZONE_INSET` | `40` | Default vertical inset in pixels from top/bottom arena edges for wave start/end damage zones. |
| `DEFAULT_WEATHER_DURATION` | `10.0` | Default arena-wide weather effect lifetime in seconds. |
| `DEFAULT_WEATHER_TICK_INTERVAL` | `1.0` | Default interval between periodic weather ticks in seconds. |
| `DEFAULT_WEATHER_COLOR` | `'rgba(217, 119, 6, 0.22)'` | Default overlay fill color for arena weather effects. |
| `DEFAULT_WEATHER_ACCENT_COLOR` | `'#f59e0b'` | Default accent and floating damage text color for arena weather effects. |
| `DEFAULT_WEATHER_SYMBOL` | `'🏜️'` | Default center glyph/emoji for arena weather effects. |
| `DEFAULT_BARRICADE_THICKNESS` | `24` | Default wall thickness in pixels for temporary one-way barricades. |
| `DEFAULT_BARRICADE_DURATION` | `5.0` | Default barricade lifetime in seconds (`duration` & `life`). |
| `DEFAULT_ARENA_WIDTH` | `1000` | Fallback virtual arena width in pixels when `EngineArena` bounds are unavailable. |
| `DEFAULT_ARENA_HEIGHT` | `1250` | Fallback virtual arena height in pixels when `EngineArena` bounds are unavailable. |
| `MIN_HAZARD_TICK_INTERVAL` | `0.01` | Minimum clamped tick interval in seconds to prevent infinite loops. |
| `MAX_HAZARD_TICKS_PER_FRAME` | `10` | Maximum periodic damage ticks processed per hazard or weather effect in a single frame. |

---

### 6.2 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `createGroundHazard` | `(state, hazardConfig)` | `Object \| null` | Creates and registers an environmental ground hazard pool in `state.groundHazards` (and keeps `state.hazards` synchronized without duplicating shared references). |
| `updateGroundHazards` | `(state, dt)` | `void` | Decrements hazard lifetimes, ticks periodic AoE damage against opposing-team living, non-visual-only units within `radius`, spawns floating damage text, and purges expired hazards in place. |
| `createLaneWave` | `(state, waveConfig)` | `Object \| null` | Creates and registers a lane-sweeping moving wave in `state.laneWaves` traveling from the owner's damage zone toward the opposing damage zone. |
| `updateLaneWaves` | `(state, dt)` | `void` | Advances active lane waves across their assigned lane, serves as the single positional authority translating caught opposing units vertically along the wave visual band (`unit.forcedPull` with `isWaveDrag: true`), applies first-hit magic damage and destination impact damage, invokes `onReachDestination` at `endY`, releases drag pulls, and prunes expired waves in place. |
| `createWeather` | `(state, weatherConfig)` | `Object \| null` | Creates and registers an arena-wide environmental weather effect in `state.weathers` (optionally replacing active weather of the same `weatherType` and `team`). |
| `updateWeathers` | `(state, dt)` | `void` | Advances active arena-wide weather effects, applies periodic percentage-of-max-health and/or flat magic DoT damage to living non-exiled/non-hidden/non-visual-only opposing units across both lanes, invokes `onTick`/`onExpire` hooks, and prunes expired weathers in place. |
| `createBarricade` | `(state, config)` | `Object \| null` | Creates and registers a temporary one-way barricade wall in `state.barricades`. |
| `updateBarricades` | `(state, dt)` | `Array<Object>` | Advances barricade lifetimes (`duration` and `life` synchronized), expires walls reaching $\le 0$, updates `state.barricades`, and returns active walls. |
| `updateHazards` | `(state, dt)` | `Array<Object>` | Master frame tick entry point called by `EngineCore.run()`. Runs `updateGroundHazards(state, dt)`, `updateLaneWaves(state, dt)`, `updateWeathers(state, dt)`, and returns `updateBarricades(state, dt)`. |

---

### 6.3 Detailed Method Reference

#### `EngineHazards.createGroundHazard(state, hazardConfig)`
- **`state`** (`Object`): Active battle simulation state (`state.groundHazards` / `state.hazards`).
- **`hazardConfig`** (`Object`): Descriptor for the ground hazard (also supports nested `hazardConfig.hazardParams` and projectile impact fields such as `aoeRadius`, `behavior: 'aoe_hazard'`, and `damage`).
- **Resolution & Normalization Rules:**
  - Normalizes `team` via `EngineArena.normalizeTeam` (falls back to `source.team` / `source.side`, then `'user'`).
  - Resolves `lane` via `EngineArena.getStandardizedLane({ lane: explicitLane, x: posX }, arenaBounds.width)` (defaults to `'Left Lane'` / `'Right Lane'`).
  - Clamps `radius` to $\ge 0$ (checks `radius`, `aoeRadius`, `hazardParams.radius`, default `60`).
  - Resolves `damagePerTick`: uses explicit `damagePerTick` / `hazardParams.damagePerTick`; if omitted on a projectile AoE hazard (`aoeRadius !== undefined`, `hazardParams`, or `behavior === 'aoe_hazard'`) with numeric `damage`, computes `Math.max(1, Math.round(hazardConfig.damage * 0.4))`; otherwise defaults to `10`.
  - Initializes `state.groundHazards` and `state.hazards` if absent (sharing the same array reference) and avoids duplicate pushes when both already point to the same array.

#### `EngineHazards.updateGroundHazards(state, dt)`
- **Tick & Damage Pipeline:**
  1. Deduplicates all active hazard objects across `state.groundHazards` and `state.hazards`.
  2. Clamps active frame progression to the hazard's remaining lifetime ($\text{activeDt} = \min(\text{frameDt}, \max(0, \text{prevDuration}))$), decrementing `hazard.duration` and incrementing `elapsed` and `tickTimer`.
  3. While `tickTimer >= tickInterval` (up to `MAX_HAZARD_TICKS_PER_FRAME = 10`), iterates `state.entities || state.units`:
     - Skips dead/inactive units (`!EngineUnit.isUnitAlive(unit)`).
     - Skips visual-effect-only or unaffected entities (`isVisualEffectOnly === true` or `isUnaffectedByEffects === true` on root or wrapped unit).
     - Skips allied units (`EngineArena.isSameTeam(hazardTeam, unitTeam)`).
     - If `hazard.sameLaneOnly === true && Boolean(hazard.lane)`, skips units in other lanes (`!EngineArena.isSameLane(hazard.lane, unit)`).
     - Checks circular collision (`dx * dx + dy * dy <= radius * radius`), applies damage via `EngineCombat.calculateAndApplyDamage(hazard.source, unit, { baseDamageOverride: damage, cannotDodge: true, isDoT: true }, state)`, and emits `'-<damage>'` floating text via `EngineVFX.spawnFloatingText`.
  4. Marks expired hazards (`duration <= 0`) with `isDead = true`, `expired = true`, `tickTimer = 0`, and filters arrays in place (`arr.length = 0; arr.push(...)`) to preserve shared array aliases.

#### `EngineHazards.createLaneWave(state, waveConfig)`
- **`state`** (`Object`): Active battle simulation state (`state.laneWaves`).
- **`waveConfig`** (`Object`): Descriptor for the lane-sweeping wave (also supports nested `waveConfig.waveParams`).
- **Resolution & Normalization Rules:**
  - Normalizes `team` from `waveConfig.team`, `waveConfig.side`, `waveParams.team`, or `source` (`waveConfig.source || waveConfig.caster`) via `EngineArena.getNormalizedTeam` / `normalizeTeam` (defaults to `'user'`).
  - Resolves `standardizedLane` (`'left'` or `'right'`) via `EngineArena.getStandardizedLane` from `standardizedLane`, `lane`, `waveParams.lane`, `source.lane`, or horizontal `x` coordinate.
  - Computes half-arena lane bounds: `laneWidth = arenaWidth * 0.5`, `laneStartX = standardizedLane === 'left' ? 0 : laneWidth`, `laneEndX = laneStartX + laneWidth`, `laneCenterX = laneStartX + laneWidth * 0.5`.
  - Sets default travel trajectory from the owner's damage zone to the opposing damage zone (`DEFAULT_DAMAGE_ZONE_INSET = 40`):
    - `'user'`: `startY = arenaHeight - 40`, `endY = 40`, `dirY = -1`
    - `'enemy'`: `startY = 40`, `endY = arenaHeight - 40`, `dirY = 1`
  - Resolves `destinationDamage` (`waveConfig.destinationDamage`, `waveConfig.endDamage`, `waveParams.destinationDamage`, `waveParams.endDamage`, default `0`) and optional callback `onReachDestination` (`waveConfig.onReachDestination` or `waveParams.onReachDestination`).
  - Computes `duration = Math.max(0.25, Math.abs(endY - startY) / speed)` and registers the wave object in `state.laneWaves`.

#### `EngineHazards.updateLaneWaves(state, dt)`
- **Sweep, Damage, Single-Authority Forced-Drag & Destination Impact Pipeline:**
  1. Advances each active wave in `state.laneWaves`: records `wave.prevY = wave.y`, increments `wave.elapsed += frameDt`, decrements `wave.duration -= frameDt`, and translates `wave.y += dirY * speed * frameDt` (clamping `wave.y = endY` and setting `reachedDestination = true` upon reaching `endY` or `duration <= 0`).
  2. Prunes stale, dead, out-of-lane, same-team, visual-effect-only, or untargetable/invulnerable entries from `wave._caughtUnits` before overlap detection, immediately clearing `forcedPull` (`isWaveDrag === true`) on any unit no longer eligible.
  3. Computes swept vertical overlap $[ \min(\text{prevY}, y) - \frac{\text{height}}{2},\ \max(\text{prevY}, y) + \frac{\text{height}}{2} ]$ to prevent tunneling at high speeds, scanning living opposing-team units (`EngineUnit.isUnitAlive(unit)`) in the same lane (`EngineArena.isSameLane(waveLane, unit)`), skipping visual-effect-only/unaffected entities (`isVisualEffectOnly`, `isUnaffectedByEffects`), untargetable/invulnerable units (`isUntargetable`, `untargetable`, `isInvulnerable`, `invulnerable`), and stealthed units when `wave.catchStealthed === false`.
  4. **First-Hit Sweep Damage:** Records hit unit IDs in `wave._hitUnitIds`. On first contact, if `wave.damage > 0`, applies magic damage via `EngineCombat.calculateAndApplyDamage(wave.source || wave.caster || null, unit, { baseDamageOverride: wave.damage, isMagic: true, isPhysical: false, cannotDodge: true }, state)`.
  5. **Single-Authority Forced Wave Drag:** When `wave.dragEnemies === true` and the unit remains alive, adds the unit to `wave._caughtUnits`, translates `unit.y` (and nested `position.y` / `unit.y`) vertically by `waveDeltaY` clamped inside the wave's visual band $[ \text{wave.y} - 0.35 \times \text{height},\ \text{wave.y} + 0.35 \times \text{height} ]$ and within $[ \min(\text{startY}, \text{endY}),\ \max(\text{startY}, \text{endY}) ]$, clamps to lane bounds via `EngineArena.clampToLane`, and sets `unit.forcedPull` (`isWaveDrag: true`, `keepAliveUntilCleared: true`) as a crowd-control lock so `EngineMovement` does not double-move the dragged target.
  6. **Destination Impact & Cleanup (`reachedDestination === true`):**
     - Deduplicates `wave._caughtUnits` (and performs a final overlap sweep within $[ \text{endY} - \frac{\text{height}}{2},\ \text{endY} + \frac{\text{height}}{2} ]$ to include any opposing lane units standing at `endY`), filtering down to `livingCaughtUnits` (excluding visual-effect-only/unaffected or untargetable/invulnerable entities).
     - If `wave.destinationDamage > 0`, applies magic damage (`baseDamageOverride: wave.destinationDamage, isMagic: true, isPhysical: false, cannotDodge: true`) via `EngineCombat.calculateAndApplyDamage` to each unit in `livingCaughtUnits` and spawns sky-blue floating damage text (`color: '#38bdf8'`, `y - 24`) via `EngineVFX.spawnFloatingText` (or `state.addFloatingText`) whenever actual `appliedDamage > 0`.
     - If `typeof wave.onReachDestination === 'function'`, invokes `wave.onReachDestination(wave, livingCaughtUnits, state)` inside a `try/catch` block.
     - Clears `forcedPull` (`isWaveDrag === true`) on all caught units, marks `wave.active = false`, `wave.expired = true`, `wave.isDead = true`, and prunes inactive waves from `state.laneWaves` in place.

#### `EngineHazards.createWeather(state, weatherConfig)`
- **`state`** (`Object`): Active battle simulation state (`state.weathers`).
- **`weatherConfig`** (`Object`): Descriptor for the arena-wide environmental weather effect.
- **Resolution & Normalization Rules:**
  - Normalizes `team` from `weatherConfig.team`, `weatherConfig.side`, or `source` (`weatherConfig.source || weatherConfig.caster`) via `EngineArena.getNormalizedTeam` / `normalizeTeam` (defaults to `'user'`).
  - Resolves `weatherType = weatherConfig.weatherType || weatherConfig.type || 'sandstorm'`.
  - When `weatherConfig.replaceExisting === true`, expires any active weather in `state.weathers` matching the same `weatherType` and normalized `team` (`active = false`, `expired = true`, `isDead = true`, `duration = 0`).
  - Centers the weather overlay across the entire arena (`x = arenaWidth * 0.5`, `y = arenaHeight * 0.5`, `width = arenaWidth`, `height = arenaHeight`), resolves `duration` (default `10.0`), `tickInterval` (clamped to $\ge 0.01\text{s}$, default `1.0`), `maxHealthDamagePercent` (default `0`), `damagePerTick` (default `0`), optional callbacks `onTick` / `onExpire`, and pushes the instance into `state.weathers`.

#### `EngineHazards.updateWeathers(state, dt)`
- **Tick, Damage & Lifecycle Pipeline:**
  1. Advances each active weather effect `w` in `state.weathers`: clamps `activeDt = Math.min(frameDt, Math.max(0, w.duration))`, decrements `w.duration = Math.max(0, w.duration - activeDt)`, and increments `w.elapsed` and `w.tickTimer`.
  2. While `w.tickTimer >= tickInterval` (up to `MAX_HAZARD_TICKS_PER_FRAME = 10`):
     - Deduplicates `state.entities || state.units` via `EngineUnit.getUnitId(unit)` (or object reference).
     - Skips dead/inactive units (`!EngineUnit.isUnitAlive(unit)`), exiled/suspended/hidden units (`isExiled`, `isSuspended`, `isHidden`), visual-effect-only/unaffected entities (`isVisualEffectOnly`, `isUnaffectedByEffects`), and allied units (`EngineArena.isSameTeam(weatherTeam, unit)`).
     - Calculates `tickDamage = (pct > 0 ? Math.max(1, Math.round(maxHp * pct)) : 0) + flatDmg` using `EngineUnit.getHealthMax(unit)`.
     - When `tickDamage > 0`, applies magic DoT damage via `EngineCombat.calculateAndApplyDamage(w.source || null, unit, { baseDamageOverride: tickDamage, isMagic: true, isPhysical: false, cannotDodge: true, isDoT: true }, state)` and emits `'-<tickDamage>'` floating text (`color: w.accentColor || '#f59e0b'`, `y - 24`, plus `unitId` when resolved) via `EngineVFX.spawnFloatingText` (or `state.addFloatingText`).
     - Invokes `w.onTick(w, state)` if configured.
  3. When `w.duration <= 0`, marks `w.active = false`, `w.expired = true`, `w.isDead = true`, `w.tickTimer = 0`, invokes `w.onExpire(w, state)` if configured, and prunes expired weather entries from `state.weathers` in place.

#### `EngineHazards.createBarricade(state, config)`
- **Resolution & Normalization Rules:**
  - Normalizes `team`, `ownerTeam`, and `passableByTeam` via `EngineArena.normalizeTeam` (defaults to `'user'`).
  - **Horizontal Span (`[startX, endX]`):** Defaults to full arena width `[0, arenaWidth]`. If `config.lane` is specified, defaults to `[0, arenaWidth / 2]` for `'left'` or `[arenaWidth / 2, arenaWidth]` for `'right'`. Ensures `startX <= endX`.
  - **Vertical Position (`y`):** Defaults to `arenaHeight / 2`.
  - **Lifetime Synchronization:** If both `config.duration` and `config.life` are finite numbers, uses `Math.min(config.duration, config.life)`; otherwise uses whichever is finite, defaulting to `5.0` seconds. Sets both `barricadeObj.duration` and `barricadeObj.life` to the resolved lifetime.
  - **Default Team Styling:** `'user'` defaults to `fillColor: 'rgba(59, 130, 246, 0.35)'`, `strokeColor: '#3b82f6'`; `'enemy'` defaults to `fillColor: 'rgba(239, 68, 68, 0.35)'`, `strokeColor: '#ef4444'`. Default `symbol` is `'🛡️'`.

#### `EngineHazards.updateBarricades(state, dt)`
- Decrements remaining lifetime (`Math.min(b.duration, b.life) - frameDt`) while keeping `b.duration` and `b.life` synchronized and incrementing `b.elapsed += frameDt`.
- When either `duration <= 0` or `life <= 0` (or `expired` / `isDead` / `active === false`), sets `expired = true`, `isDead = true`, `active = false`, and zeroes positive remaining timers.
- Replaces `state.barricades` with the filtered active array and returns it.

---

### 6.4 Data & Configuration Schemas

#### `createGroundHazard` Input Configuration Schema
```javascript
{
  id: 'hazard_custom_id',           // Optional string (auto-generated if omitted)
  source: unitEntity,               // Optional caster/source unit reference
  team: 'user',                     // Optional string: 'user' | 'enemy' (alias: side; defaults to source.team or 'user')
  lane: 'Left Lane',                // Optional string (auto-inferred from x if omitted)
  sameLaneOnly: false,              // Optional boolean (restricts AoE ticks to matching lane when true)
  x: 250,                           // Optional number (defaults to source.x or 0)
  y: 600,                           // Optional number (defaults to source.y or 0)
  radius: 60,                       // Optional number >= 0 (alias: aoeRadius; default 60)
  damagePerTick: 15,                // Optional number (default 10, or 40% of projectile damage on AoE hazards)
  duration: 4.0,                    // Optional number in seconds (alias: hazardDuration; default 4.0)
  tickInterval: 0.5,                // Optional number > 0 in seconds (alias: hazardTickInterval; default 0.5)
  color: '#ef4444',                 // Optional hex/CSS color (default '#ef4444')
  borderColor: '#ef4444',           // Optional border color (defaults to color)
  borderWidth: 2,                   // Optional stroke width (alias: borderLineWidth; default 2)
  fillColor: 'rgba(239,68,68,0.2)', // Optional custom fill color
  symbol: '🔥',                     // Optional center glyph/emoji (default '')
  type: 'burn_pool',                // Optional hazard type identifier
  hazardType: 'fire',               // Optional secondary hazard category
  hazardParams: {}                  // Optional nested parameter block (checked as fallback for all fields above)
}
```

#### Ground Hazard Instance Schema (`state.groundHazards[]` / `state.hazards[]`)
```javascript
{
  id: 'hazard_...',
  source: Object | null,
  team: 'user' | 'enemy',
  lane: 'Left Lane' | 'Right Lane' | string,
  sameLaneOnly?: boolean,
  x: 250,
  y: 600,
  radius: 60,
  damagePerTick: 15,
  duration: 4.0,                    // Decrements each frame; expired when <= 0
  elapsed: 0,                       // Accumulates active lifetime in seconds
  tickInterval: 0.5,
  tickTimer: 0,
  color: '#ef4444',
  borderColor: '#ef4444',
  borderWidth: 2,
  fillColor?: string,
  symbol: '🔥',
  type?: string,
  hazardType?: string,
  isDead: false,
  expired?: boolean
}
```

#### `createLaneWave` Input Configuration Schema
```javascript
{
  id: 'wave_custom_id',             // Optional string (auto-generated if omitted)
  source: unitEntity,               // Optional source unit reference (alias: caster)
  caster: unitEntity,               // Optional caster unit reference (alias: source)
  team: 'user',                     // Optional string: 'user' | 'enemy' (alias: side; defaults to source team or 'user')
  lane: 'Left Lane',                // Optional string (alias: standardizedLane; auto-inferred from source/x if omitted)
  x: 250,                           // Optional horizontal coordinate used for lane inference
  startY: 1210,                     // Optional start Y (alias: y; defaults to arenaHeight - 40 for user, 40 for enemy)
  endY: 40,                         // Optional destination Y (defaults to 40 for user, arenaHeight - 40 for enemy)
  speed: 420,                       // Optional speed > 0 in px/s (default 420)
  height: 72,                       // Optional vertical hitbox thickness > 0 in px (default 72)
  damage: 80,                       // Optional first-hit magic damage during sweep (default 0)
  destinationDamage: 120,           // Optional magic impact damage on reaching endY (alias: endDamage; default 0)
  onReachDestination: function (wave, livingCaughtUnits, state) {}, // Optional callback invoked at endY
  dragEnemies: true,                // Optional boolean (drags caught enemy units to endY; default true)
  catchStealthed: true,             // Optional boolean (whether wave catches stealthed units; default true)
  color: 'rgba(14, 165, 233, 0.42)', // Optional wave fill color
  crestColor: '#e0f2fe',            // Optional wave crest highlight color
  strokeColor: '#0284c7',           // Optional wave border color
  symbol: '🌊',                     // Optional center glyph/emoji (default '🌊')
  waveParams: {}                    // Optional nested parameter block (checked as fallback for fields above)
}
```

#### Lane Wave Instance Schema (`state.laneWaves[]`) & Wave Drag State (`unit.forcedPull`)
```javascript
// Lane Wave Instance (state.laneWaves[])
{
  id: 'wave_...',
  source: Object | null,
  caster: Object | null,
  team: 'user' | 'enemy',
  lane: 'Left Lane' | 'Right Lane',
  standardizedLane: 'left' | 'right',
  x: 250,                           // Horizontal center of assigned half-arena lane
  y: 1210,                          // Current vertical position
  prevY: 1210,                      // Previous frame vertical position (for swept collision)
  startX: 0,
  endX: 500,
  width: 500,                       // arenaWidth * 0.5
  height: 72,
  startY: 1210,
  endY: 40,
  dirY: -1,                         // -1 (upward) or 1 (downward)
  speed: 420,
  duration: 2.785,                  // Remaining travel time in seconds
  maxDuration: 2.785,
  elapsed: 0,
  damage: 80,
  destinationDamage: 120,
  onReachDestination: Function | null,
  dragEnemies: true,
  catchStealthed: true,
  color: 'rgba(14, 165, 233, 0.42)',
  crestColor: '#e0f2fe',
  strokeColor: '#0284c7',
  symbol: '🌊',
  active: true,
  expired: false,
  isDead: false,
  _hitUnitIds: [],                  // Tracks unit IDs that have already taken first-hit damage
  _caughtUnits: []                  // Tracks currently dragged unit references
}

// Forced Pull State Applied to Caught Units (unit.forcedPull)
{
  caster: Object | null,
  casterId: string | number | null,
  targetX: number,
  targetY: number,                  // Current synced target Y position
  speed: number,                    // Wave speed in px/s
  stopDistance: 0,
  remainingDuration: number,
  duration: number,
  isWaveDrag: true,
  keepAliveUntilCleared: true
}
```

#### `createWeather` Input Configuration Schema
```javascript
{
  id: 'weather_custom_id',          // Optional string (auto-generated if omitted)
  weatherType: 'sandstorm',         // Optional string (alias: type; default 'sandstorm')
  type: 'sandstorm',                // Optional alias for weatherType
  name: 'Sandstorm',                // Optional display name (default 'Weather')
  source: unitEntity,               // Optional source unit reference (alias: caster)
  caster: unitEntity,               // Optional caster unit reference (alias: source)
  team: 'user',                     // Optional string: 'user' | 'enemy' (alias: side; defaults to source team or 'user')
  replaceExisting: false,           // Optional boolean (expires active weather with matching weatherType & team when true)
  duration: 10.0,                   // Optional number > 0 in seconds (default 10.0)
  tickInterval: 1.0,                // Optional number > 0 in seconds (default 1.0)
  maxHealthDamagePercent: 0.05,     // Optional fractional max HP damage per tick in [0, 1] (default 0)
  damagePerTick: 0,                 // Optional flat magic damage per tick >= 0 (default 0)
  affectAllEnemies: true,           // Optional boolean (default true)
  color: 'rgba(217, 119, 6, 0.22)', // Optional overlay fill color
  accentColor: '#f59e0b',           // Optional accent & floating damage text color
  symbol: '🏜️',                     // Optional glyph/emoji (default '🏜️')
  onTick: function (weather, state) {},   // Optional callback invoked after each damage tick
  onExpire: function (weather, state) {}  // Optional callback invoked when duration reaches 0
}
```

#### Arena Weather Instance Schema (`state.weathers[]`)
```javascript
{
  id: 'weather_sandstorm_...',
  weatherType: 'sandstorm',
  type: 'sandstorm',
  name: 'Sandstorm',
  source: Object | null,
  team: 'user' | 'enemy',
  x: 500,                           // arenaWidth * 0.5
  y: 625,                           // arenaHeight * 0.5
  width: 1000,                      // arenaWidth
  height: 1250,                     // arenaHeight
  duration: 10.0,                   // Decrements each frame; expired when <= 0
  maxDuration: 10.0,
  elapsed: 0,
  tickInterval: 1.0,
  tickTimer: 0,
  maxHealthDamagePercent: 0.05,
  damagePerTick: 0,
  affectAllEnemies: true,
  color: 'rgba(217, 119, 6, 0.22)',
  accentColor: '#f59e0b',
  symbol: '🏜️',
  onTick: Function | null,
  onExpire: Function | null,
  active: true,
  expired: false,
  isDead: false
}
```

#### `createBarricade` Input Configuration Schema
```javascript
{
  id: 'barricade_custom_id',        // Optional string (auto-generated if omitted)
  source: unitEntity,               // Optional caster/source unit reference
  team: 'user',                     // Optional string: 'user' | 'enemy' (alias: side)
  ownerTeam: 'user',                // Optional string (defaults to normalized team)
  passableByTeam: 'user',           // Optional string (team allowed to pass through; defaults to normalized team)
  lane: 'Left Lane',                // Optional string (auto-sets default [startX, endX] to lane half-width)
  y: 625,                           // Optional number (vertical center; defaults to arenaHeight / 2)
  startX: 0,                        // Optional number (alias: x1; normalized so startX <= endX)
  endX: 500,                        // Optional number (alias: x2; normalized so startX <= endX)
  thickness: 24,                    // Optional number > 0 (default 24)
  duration: 5.0,                    // Optional number in seconds (synchronized with life; default 5.0)
  life: 5.0,                        // Optional number in seconds (synchronized with duration; default 5.0)
  fillColor: 'rgba(59, 130, 246, 0.35)', // Optional fill color (alias: color)
  strokeColor: '#3b82f6',           // Optional border color (alias: borderColor)
  symbol: '🛡️'                      // Optional icon/emoji (default '🛡️')
}
```

#### One-Way Barricade Instance Schema (`state.barricades[]`)
```javascript
{
  id: 'barricade_...',
  source?: Object,
  lane?: string,
  y: 625,
  startX: 0,
  endX: 500,
  thickness: 24,
  passableByTeam: 'user' | 'enemy',
  ownerTeam: 'user' | 'enemy',
  team: 'user' | 'enemy',
  duration: 5.0,                    // Synchronized with life; decrements by dt each frame
  life: 5.0,                        // Synchronized with duration; decrements by dt each frame
  elapsed: 0,
  fillColor: 'rgba(59, 130, 246, 0.35)',
  strokeColor: '#3b82f6',
  symbol: '🛡️',
  active: true,
  expired: false,
  isDead: false
}
```