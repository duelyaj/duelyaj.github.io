==========================================
ENTER THIS TO UPDATE THIS FILE BEFORE CREATING OR UPDATING NEW UNIT MODULES
==========================================
!!! WHEN UPDATING THE API AND SCHEMA USE THE FOLLOWING PROMPT !!!!!
==========================================
* extract the uploaded engine files public API and schemas and store them to _engine_status_vfx_api_schema.md
* if the engine file public API and schemas already exist inside _engine_status_vfx_api_schema.md then
* just update it instead but if it does not contain any then add it instead
* remember to update the time and date of the engine file added/updated inside _engine_status_vfx_api_schema.md
* Please provide a downloadable updated _engine_status_vfx_api_schema.md only 
==========================================

# The Game Engine Files — Public API & Schemas Reference

> **Purpose:** Authoritative API and schema reference extracted from engine subsystem source files. Consult this document before creating or updating unit modules.

### Document Update Log

| Engine File | Exported Symbol | Last Added / Updated |
| :--- | :--- | :--- |
| `engine_status.js` | `EngineStatus` | 2026-11-22  --> 7:55 PM |
| `engine_summon.js` | `EngineSummon` | 2026-11-22  --> 2:12 PM |
| `engine_targeting.js` | `EngineTargeting` | 2026-11-22  --> 7:55 PM |
| `engine_unit.js` | `EngineUnit` | 2026-11-22  --> 4:47 PM |
| `engine_vfx.js` | `EngineVFX` | 2026-11-22  --> 7:55 PM |

---

## Table of Contents

1. [`engine_status.js` (`EngineStatus`)](#1-engine_statusjs-enginestatus)
   - [Constants & Enums](#11-constants--enums)
   - [Public Methods](#12-public-methods)
   - [Data Schemas](#13-data-schemas)
   - [Subsystem Delegations](#14-subsystem-delegations)
2. [`engine_summon.js` (`EngineSummon`)](#2-engine_summonjs-enginesummon)
   - [Public Methods](#21-public-methods)
   - [Data Schemas](#22-data-schemas)
   - [Subsystem Delegations](#23-subsystem-delegations)
3. [`engine_targeting.js` (`EngineTargeting`)](#3-engine_targetingjs-enginetargeting)
   - [Constants & State Rules](#31-constants--state-rules)
   - [Public Methods](#32-public-methods)
   - [Data Schemas](#33-data-schemas)
   - [Subsystem Delegations](#34-subsystem-delegations)
4. [`engine_unit.js` (`EngineUnit`)](#4-engine_unitjs-engineunit)
   - [Default Stat & Flag Specifications](#41-default-stat--flag-specifications)
   - [Public Methods](#42-public-methods)
   - [Data Schemas](#43-data-schemas)
   - [Subsystem Delegations](#44-subsystem-delegations)
5. [`engine_vfx.js` (`EngineVFX`)](#5-engine_vfxjs-enginevfx)
   - [Constants & Object Pool](#51-constants--object-pool)
   - [Public Methods](#52-public-methods)
   - [Data Schemas](#53-data-schemas)
   - [Subsystem Delegations](#54-subsystem-delegations)

---

## 1. `engine_status.js` (`EngineStatus`)

* **Source File:** `engine_status.js`
* **Global / UMD Export:** `EngineStatus` (`globalThis.EngineStatus`, `window.EngineStatus`, `self.EngineStatus`, `global.EngineStatus`, CommonJS, AMD)
* **Last Added / Updated:** 2026-11-22  --> 7:55 PM
* **Responsibilities:**
  * Status effect application, static definition template resolution (`STATUS_DEFINITIONS`), stacking (`REFRESH`, `STACK_INTENSITY`, `INDEPENDENT`, `OVERWRITE`), finite and permanent (`isPermanent: true` / `duration: Infinity`) duration lifecycles, and `cleanse` / `purge` / `dispel` routines.
  * Host-death status cleanup (`clearStatusesOnDeath`), source-death expiration (`requiresLivingSource`), and single-shot `onRemove` callback invocation guarding (`_onRemoveCalled`) so host-bound effects such as attachment abilities detach cleanly.
  * Visual-effect-only (`isVisualEffectOnly`, `isUnaffectedByEffects`) and exiled/suspended/hidden (`isExiled`, `isSuspended`, `isHidden`) unit exclusion guards rejecting status applications, purging residual statuses without affecting attached host units, and skipping tick progression on non-combat entities.
  * Crowd control action restrictions, full active-ability silence tracking (`isArcaneSilenced`, `isSilenced`, `isCastRestricted`), shield state synchronization (`isShielded`), unit attachment state synchronization (`isAttached`, `attachedTo`, `attachedTarget`), and boolean status flag synchronization across unit entities and nested wrappers.
  * Diminishing returns (DR) recast tracking (`6000ms` window) and tenacity duration mitigation (`90%` cap), with `Infinity * 0` (`NaN`) protection for permanent statuses.
  * Pre-HP damage-taken status intercepts (evasion/dodge, custom `status.onDamageTaken` interceptors, finite & invulnerable status shields, sleep awakening, freeze shatter, thorns reflection, and undying damage capping).
  * Dynamic stat modifier aggregation and `target.activeModifiers` registry updates.

### 1.1 Constants & Enums

#### `EngineStatus.StackingModes` (Frozen Enum)
| Key | Value | Behavior |
| :--- | :--- | :--- |
| `REFRESH` | `'REFRESH'` | Resets duration to `maxDuration` without increasing `stacks`. |
| `STACK_INTENSITY` | `'STACK_INTENSITY'` | Increments `stacks` up to `maxStacks` and resets duration. |
| `INDEPENDENT` | `'INDEPENDENT'` | Maintains discrete duration timers for each applied instance. |
| `OVERWRITE` | `'OVERWRITE'` | Purges existing matching status instance (invoking `onRemove` once) and replaces it with new parameters. |

#### `EngineStatus.DispelTags` (Frozen Enum)
| Key | Value | Description |
| :--- | :--- | :--- |
| `BUFF` | `'Buff'` | Positive status effect tag (targeted by `purge`). |
| `DEBUFF` | `'Debuff'` | Negative status effect tag (targeted by `cleanse`). |
| `MAGIC` | `'Magic'` | Magical status classification tag. |
| `PHYSICAL` | `'Physical'` | Physical status classification tag. |
| `CURSE` | `'Curse'` | Curse classification tag (targeted by `cleanse`). |
| `BLEED` | `'Bleed'` | Bleed classification tag (targeted by `cleanse`; deals $2\times$ tick damage while moving). |
| `CROWD_CONTROL` | `'CrowdControl'` | Crowd control classification tag (targeted by `cleanse`). |

#### `EngineStatus.CrowdControlTypes` (Frozen Registry)
| Key | `id` | `isHard` | `restrictions` | Extra Properties |
| :--- | :--- | :--- | :--- | :--- |
| `STUN` | `'stun'` | `true` | `{ move: true, attack: true, cast: true }` | — |
| `FREEZE` | `'freeze'` | `true` | `{ move: true, attack: true, cast: true }` | `wakeOnShatter: true` ($1.5\times$ physical hit breaks freeze) |
| `CHARM` | `'charm'` | `true` | `{ move: true, attack: true, cast: true }` | `forcedMove: 'caster'` |
| `FEAR` | `'fear'` | `true` | `{ move: true, attack: true, cast: true }` | `forcedMove: 'away'` |
| `SLEEP` | `'sleep'` | `true` | `{ move: true, attack: true, cast: true }` | `wakeOnDamage: true` (any damage $> 0$ breaks sleep) |
| `ROOT` | `'root'` | `false` | `{ move: true, attack: false, cast: false }` | — |
| `SILENCE` | `'silence'` | `false` | `{ move: false, attack: false, cast: true }` | — |
| `DISARM` | `'disarm'` | `false` | `{ move: false, attack: true, cast: false }` | — |
| `BLIND` | `'blind'` | `false` | `{ move: false, attack: false, cast: false }` | `missRate: 1.0` |

#### `EngineStatus.STATUS_DEFINITIONS` (Frozen Registry)
Predefined static templates merged when `applyStatusEffect` receives a matching string ID or `config.id`:
* `fortress_bulwark_buff`:
  ```javascript
  {
    id: 'fortress_bulwark_buff',
    name: 'Fortress Bulwark',
    type: 'buff',
    isBuff: true,
    isPassiveBuff: true,
    abilityId: 'fortress_bulwark',
    tags: ['Buff', 'FortressBulwark', 'passive_fortress_bulwark', 'Defense'],
    duration: 0.2,
    stackingMode: 'REFRESH',
    modifiers: {
      damageTakenMult: 0.50,
      defenseMult: 1.30,
      bonusArmor: 30
    }
  }
  ```
* `arcane_silence`:
  ```javascript
  {
    id: 'arcane_silence',
    name: 'Arcane Silence',
    type: 'debuff',
    isDebuff: true,
    isCrowdControl: true,
    ccType: 'silence',
    tags: ['Debuff', 'Magic', 'CrowdControl', 'Silence'],
    duration: 5.0,
    stackingMode: 'REFRESH',
    isSilenced: true,
    preventAllActiveAbilities: true
  }
  ```

#### Numeric Constants
| Constant | Value | Description |
| :--- | :--- | :--- |
| `EngineStatus.DR_RECAST_WINDOW_MS` | `6000` | Diminishing Returns recast tracking window in milliseconds. |
| `EngineStatus.MAX_TENACITY_CAP` | `0.90` | Maximum tenacity duration reduction cap ($90\%$). |

---

### 1.2 Public Methods

| Method Signature | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `calculateDRMultiplier(target, categoryKey, currentTimeMs)` | `target: Object`<br>`categoryKey: string`<br>`currentTimeMs?: number \| Object` | `number` | Pure query returning the DR multiplier (`1.0`, `0.5`, `0.25`, or `0.0`) based on `target._drHistory[categoryKey]` within `6000ms` without mutating history. Prefers deterministic `state.currentTimeMs` when passed a simulation state object. |
| `applyStatusEffect(target, config, source, state)` | `target: Object`<br>`config: StatusEffectConfig \| string`<br>`source?: Object`<br>`state?: Object` | `StatusEffectInstance \| null` | Applies a status effect to `target`. Immediately returns `null` if `target` (or `target.unit`) is visual-effect-only (`isVisualEffectOnly`, `isUnaffectedByEffects`), exiled/suspended/hidden (`isExiled`, `isSuspended`, `isHidden`), or inactive. Detects permanence (`isPermanent === true`, `duration === Infinity`, or `baseDuration === Infinity`) before merging static defaults from `STATUS_DEFINITIONS`, evaluates DR & tenacity on CC (`finalDuration = baseDuration * drMultiplier * (1 - min(0.90, tenacity))`, guarding against `Infinity * 0`), spawns `"IMMUNE!"` if CC reduces to $\le 0$, commits `_drHistory` on valid CC, applies stacking rules (preserving lifecycle metadata such as `requiresLivingSource`, `triggerOnTargetDeath`, and `attachedCaster`), invokes `onApply`, and updates control flags & stat modifiers. |
| `cleanse(target, state)` | `target: Object`<br>`state?: Object` | `number` | Removes all statuses matching `['Debuff', 'CrowdControl', 'Curse', 'Bleed']`. Returns count of removed effects. |
| `purge(target, state)` | `target: Object`<br>`state?: Object` | `number` | Removes all statuses matching `'Buff'`. Returns count of removed effects. |
| `dispel(target, tagFilter, state)` | `target: Object`<br>`tagFilter: string \| string[] \| Function`<br>`state?: Object` | `number` | Case-insensitively removes statuses (including permanent statuses) matching `tagFilter` against `tags`, `type`, `ccType` (also matches `'crowdcontrol'`/`'cc'`), `id`, or predicate `fn(status)`. Clears status-bound `forcedPull`, invokes `onRemove` once (`_onRemoveCalled`), and refreshes flags/modifiers. |
| `clearStatusesOnDeath(unit, state)` | `unit: Object`<br>`state?: Object` | `number` | Clears all active and lingering status effects from a dead/dying unit (or `{ unit }` deployment wrapper) upon its death, clears status-bound `forcedPull`, invokes each status's `onRemove(unit, status, state)` hook once (guarded by `_onRemoveCalled`) so host-bound effects (such as attachment abilities) detach immediately, and refreshes control flags and stat modifiers. Returns count of cleared status effects. |
| `processOnDamageTaken(target, damageDetails, state)` | `target: Object`<br>`damageDetails: DamageDetails`<br>`state?: Object` | `DamageDetails` | Intercepts pre-HP damage: returns immediately if `isBlocked`, evaluates dodge (`"DODGED!"`), runs custom `status.onDamageTaken` interceptors prior to generic shield zeroing, depletes finite `shieldAmount` or blocks invulnerable shields (`"BLOCKED!"`), wakes `sleep` (`"WOKE UP!"`), shatters `freeze` on physical hits ($1.5\times$ damage, `"SHATTER!"`), reflects `thornsPercent` via `EngineCombat`, and caps lethal damage to `currentHp - 1` if `isUndying` (`"UNDYING!"`). |
| `updateStatusEffects(targetOrState, dt, state)` | `targetOrState: Object`<br>`dt?: number` *(default `0.016`)*<br>`state?: Object` | `void` | Overloaded frame update:<br>1. `(simulationState, dt)`: purges any residual statuses on visual-effect-only units without affecting their host, updates all non-exiled/non-suspended/non-hidden alive entities in `entities`/`units`, and calls `EngineHazards.updateGroundHazards(simulationState, dt)`.<br>2. `(targetUnit, dt, state)`: purges residual statuses on visual-effect-only units and skips exiled/suspended/hidden units; immediately expires and removes statuses with `requiresLivingSource === true` when their `source` unit dies/becomes inactive (invoking `onRemove` once); keeps permanent statuses (`isPermanent === true` or `duration === Infinity`) pinned at `Infinity` without auto-expiring and invokes `onTick` every frame; ticks finite durations, processes multi-tick DoT/HoT (`bleed` deals $2\times$ while moving), runs `onTick` on tick intervals for finite statuses, purges expired (`duration <= 0`) finite statuses with single-shot `onRemove`, and refreshes flags/modifiers. |
| `recalculateStatModifiers(target)` | `target: Object` | `NetModifiers` | Aggregates active `statusEffects[].modifiers` into net multipliers/bonuses and writes them to `target`, `target.activeModifiers`, and `target.main_stats`. Skips Fortress Bulwark defense/DR modifiers when `EnginePassives.getPassiveFortressBulwarkData` is present. |
| `updateControlFlags(target)` | `target: Object` | `void` | Evaluates active/unexpired statuses (including permanent statuses) across `target.statusEffects` and wrapped `target.unit.statusEffects`, recomputes all boolean CC, full-active-ability silence (`isArcaneSilenced`), stealth, shield (`isShielded`), taunt, undying, forced-movement, attachment (`isAttached`, `attachedTo`, `attachedTarget`), and composite action restriction flags (`isMoveRestricted`, `isAttackRestricted`, `isCastRestricted`), and mirrors silence, shield, attachment, and cast-restriction flags onto `main_stats`, `stats`, and `target.unit`. |

---

### 1.3 Data Schemas

#### `StatusEffectConfig` (Input to `applyStatusEffect`)
```javascript
{
  id: string,                          // Required (unless passed as string key in STATUS_DEFINITIONS)
  name?: string,                       // Display name (defaults to id)
  type?: 'buff' | 'debuff' | 'generic' | string,
  isBuff?: boolean,
  isDebuff?: boolean,
  isCrowdControl?: boolean,
  ccType?: 'stun' | 'freeze' | 'charm' | 'fear' | 'sleep' | 'root' | 'silence' | 'disarm' | 'blind' | string,
  tags?: string[],                     // e.g., ['Debuff', 'Magic', 'CrowdControl', 'Bleed', 'DivineShield', 'Taunt', 'Undying', 'Stealth']
  stackingMode?: 'REFRESH' | 'STACK_INTENSITY' | 'INDEPENDENT' | 'OVERWRITE', // Default: 'REFRESH'
  duration?: number,                   // Duration in seconds (or Infinity for permanent; fallback: baseDuration, default: 0)
  baseDuration?: number,
  isPermanent?: boolean,               // Pins duration & maxDuration to Infinity; never expires on frame ticks and invokes onTick every frame
  stacks?: number,                     // Initial stack count (default: 1)
  maxStacks?: number,                  // Max stack cap for STACK_INTENSITY (default: 1)

  // Source, Host & Attachment Lifecycle Coupling
  requiresLivingSource?: boolean,      // Automatically expires and removes status on frame tick when source dies/becomes inactive
  triggerOnTargetDeath?: boolean,      // Metadata flag indicating status triggers behavior when host target dies
  attachedCaster?: Object | null,      // Reference to attached caster entity for host-bound attachment statuses
  isAttached?: boolean,                // Marks unit as attached to attachedTo/attachedTarget (restricts movement)
  attachedTo?: Object | null,          // Host target reference when isAttached is true
  attachedTarget?: Object | null,      // Alias for attachedTo

  // Special Behavioral & CC Flags
  isUndying?: boolean,                 // Prevents HP from dropping below 1
  isStealthed?: boolean,               // Also triggered by stealth: true or id 'stealth' / 'ghostly_form_stealth'
  breakOnAttack?: boolean,             // Default: true
  isTaunting?: boolean,
  isShielded?: boolean,                // Also triggered by id 'divine_shield' or shieldAmount > 0
  isGlacialSlow?: boolean,             // Also triggered by id 'glacial_slow'
  isSilenced?: boolean,                // Also triggered by ccType === 'silence' or full-active-silence flags
  preventAllActiveAbilities?: boolean, // Blocks all active abilities (auto-true for id === 'arcane_silence')
  blockAllActiveAbilities?: boolean,   // Alias flag blocking all active abilities
  shieldAmount?: number,               // Finite damage absorption pool (undefined = infinite block on divine_shield)
  thornsPercent?: number,              // Fraction of post-mitigation incoming damage reflected to attacker
  forcedPull?: {                       // Forced displacement descriptor attached to target.forcedPull
    remainingDuration?: number,
    [key: string]: any
  },

  // Periodic DoT / HoT Configuration
  tickInterval?: number,               // Seconds per tick (default: 1.0)
  tickValue?: number,                  // Base damage or healing per tick per stack (fallbacks: damagePerTick, healPerTick, 0)
  damagePerTick?: number,
  healPerTick?: number,
  isDoT?: boolean,
  isHoT?: boolean,

  // Stat Modifiers & Lifecycle Callbacks
  modifiers?: StatusModifiers,
  onApply?: (target, status, source, state) => void,
  onTick?: (target, status, dt, state) => void,
  onDamageTaken?: (target, status, damageDetailsCopy, state) => { damage?: number, isBlocked?: boolean } | void,
  onRemove?: (target, status, state) => void
}
```

#### `StatusModifiers` (Modifier Map inside `StatusEffectConfig` / `StatusEffectInstance`)
Each property accepts either a `number` or a dynamic callback `(target, status) => number`. Multiplicative stats compound via $\text{val}^{\text{stacks}}$; additive stats scale via $\text{val} \times \text{stacks}$.
```javascript
{
  movespeedMult?: number | Function,       // Multiplicative
  attack_speedMult?: number | Function,    // Multiplicative (alias: attackSpeedMult)
  defenseMult?: number | Function,         // Multiplicative (alias: armorMult)
  bonusArmor?: number | Function,          // Additive flat armor (aliases: armor, bonusDefense)
  damageOutputMult?: number | Function,    // Multiplicative
  damageTakenMult?: number | Function,     // Multiplicative incoming damage scaling
  lifesteal?: number | Function            // Additive lifesteal rating (aliases: lifestealMult, lifestealRatio)
}
```

#### `StatusEffectInstance` (Runtime Entry in `target.statusEffects[]`)
```javascript
{
  instanceId: string,                  // Generated: 'status_<rand>_<timestamp>'
  id: string,
  name: string,
  type: string,
  ccType: string | null,
  tags: string[],
  stackingMode: string,
  duration: number,                    // Remaining duration in seconds (Infinity when isPermanent is true)
  maxDuration: number,                 // Effective applied duration in seconds (Infinity when isPermanent is true)
  isPermanent: boolean,                // True when permanent status (never expires on frame ticks)
  stacks: number,
  maxStacks: number,
  source: Object | null,
  requiresLivingSource: boolean,       // True when status auto-expires if source unit dies/becomes inactive
  triggerOnTargetDeath: boolean,       // True when status triggers behavior upon target death
  attachedCaster: Object | null,       // Attached caster reference for host-bound attachment statuses
  _onRemoveCalled: boolean,            // Internal guard ensuring onRemove fires at most once per instance
  isUndying: boolean,
  isStealthed: boolean,
  breakOnAttack: boolean,
  isTaunting: boolean,
  isShielded: boolean,
  isGlacialSlow: boolean,
  isSilenced: boolean,
  preventAllActiveAbilities: boolean,
  blockAllActiveAbilities: boolean,
  shieldAmount: number | undefined,
  thornsPercent: number | undefined,
  forcedPull: Object | null,           // Cloned with _fromStatus: true when present
  tickInterval: number,
  tickTimer: number,
  tickValue: number,
  isDoT: boolean,
  isHoT: boolean,
  modifiers: Object,
  onApply: Function | null,
  onTick: Function | null,
  onDamageTaken: Function | null,
  onRemove: Function | null
}
```

#### `NetModifiers` (Output of `recalculateStatModifiers` & Written to `target`, `target.activeModifiers`, `target.main_stats`)
```javascript
{
  movespeedMult: number,               // Default baseline: 1.0
  attack_speedMult: number,            // Default baseline: 1.0
  defenseMult: number,                 // Default baseline: 1.0
  armorMult: number,                   // Default baseline: 1.0 (mirrored with defenseMult)
  damageOutputMult: number,            // Default baseline: 1.0
  damageTakenMult: number,             // Default baseline: 1.0
  bonusArmor: number,                  // Default baseline: 0
  lifesteal: number                    // Default baseline: target.secondary_stats.lifesteal ?? target.baseLifesteal ?? 0.0
}
```

#### `TargetControlFlags` (Written onto `target` by `updateControlFlags`)
* **Hard CC & Incapacitation:** `isStunned`, `isFrozen`, `isCharmed`, `isFeared`, `isAsleep`, `isSleeping`, `isSlept`, `isIncapacitated`, `isHardCC`, `isControlRestricted` (`boolean`)
* **Soft CC:** `isRooted`, `isSilenced`, `isArcaneSilenced`, `isDisarmed`, `isBlinded`, `isBlind`, `isGlacialSlow`, `isSlowed` (`boolean`)
* **Defensive & Utility:** `isShielded` (also synced across `main_stats`, `stats`, and wrapped `target.unit`), `isStealthed`, `stealth` (also synced to `main_stats` & `stats`), `isTaunting`, `isTaunt`, `isUndying` (`boolean`)
* **Attachment State:** `isAttached` (`boolean`), `attachedTo` (`Object | null`), `attachedTarget` (`Object | null`) — preserved and synchronized across root `target` and wrapped `target.unit`
* **Composite Action Gates:** `isMoveRestricted` (includes `isAttached`), `isAttackRestricted`, `isCastRestricted` (`boolean`; `isArcaneSilenced`, `isSilenced`, and `isCastRestricted` are also mirrored onto `main_stats`, `stats`, and wrapped `target.unit` / `target.unit.main_stats`)
* **Forced Movement References:** `forcedMoveTarget` (`Object | null` when charmed), `forcedMoveDirection` (`Object | null` when feared), `forcedPull` (`Object | null`)
* **Visual-Effect-Only & Exile / Suspension Guards (Inspected by `applyStatusEffect` & `updateStatusEffects`):** `isVisualEffectOnly`, `isUnaffectedByEffects`, `isExiled`, `isSuspended`, `isHidden` (`boolean` on root or wrapped `target.unit`)

#### `DamageDetails` (Input / Output of `processOnDamageTaken`)
```javascript
{
  damage: number,                      // Mutated in-place with post-intercept damage
  attacker?: Object,                   // Required for Thorns reflection
  isPhysical?: boolean,                // Triggers Freeze Shatter (1.5x)
  damageType?: string,                 // Checked for 'physical'
  type?: string,                       // Checked for 'physical'
  cannotDodge?: boolean,               // Bypasses dodgeChance roll when true
  isRedirectedDamage?: boolean,        // Prevents recursive Thorns reflection
  isThorns?: boolean,                  // Prevents recursive Thorns reflection
  isDodged?: boolean,                  // Set to true if dodged
  isBlocked?: boolean                  // Set to true if absorbed by invulnerable shield or custom onDamageTaken interceptor
}
```

---

### 1.4 Subsystem Delegations

| Target Subsystem | Method Called | Trigger Context |
| :--- | :--- | :--- |
| `EngineHazards` | `updateGroundHazards(simulationState, frameDt)` | Called at the end of `updateStatusEffects(simulationState, dt)`. |
| `EngineUnit` | `isUnitInactive(unit)` / `isUnitAlive(unit)` / `getHealthCurrent(target)` | Unit vitality checks, `requiresLivingSource` source vitality checks in `updateStatusEffects`, and Undying HP cap calculation. |
| `EngineVFX` | `spawnFloatingText(state, { text, x, y, color })` | Spawns `"IMMUNE!"`, `"DODGED!"`, `"BLOCKED!"`, `"WOKE UP!"`, `"SHATTER!"`, `"<N> THORN"`, `"UNDYING!"`, and DoT/HoT tick numbers. |
| `EngineCombat` | `calculateAndApplyDamage(source, target, opts, state)`<br>`applyHeal(target, amount)` | Resolves Thorns reflected damage (`isThorns: true`), periodic DoT damage (`isDoT: true`), and periodic HoT healing. |
| `EnginePassives` | `getPassiveFortressBulwarkData` | Checked in `recalculateStatModifiers` to avoid double-counting lane-locked Fortress Bulwark mitigation. |

---

## 2. `engine_summon.js` (`EngineSummon`)

* **Source File:** `engine_summon.js`
* **Global / UMD Export:** `EngineSummon` (`globalThis.EngineSummon`, `window.EngineSummon`, `self.EngineSummon`, `global.EngineSummon`, CommonJS, AMD)
* **Last Added / Updated:** 2026-11-22  --> 2:12 PM
* **Responsibilities:**
  * Minion ownership tracking (`getActiveMinionsForMaster`).
  * Minion entity instantiation, template resolution & ability cloning, dynamic master stat scaling (`hpScalingRatio`, `atkScalingRatio`, `defScalingRatio`), $+15\%$ default size scaling, explicit/target/master lane resolution, 6-ring radial anti-overlap spawn placement, and dead-master spawn allowance (`allowDeadMaster` / `UNTETHER`) (`spawnMinion`).
  * Master minion capacity enforcement (`REPLACE_OLDEST`, `SACRIFICE_EXPLODE`, `BLOCK_CAST`).
  * Behavioral movement & combat tethers (`LANE_MARCH`, `BODYGUARD`, `TETHERED`).
  * Finite minion lifespan countdowns (ignoring infinite-duration `null` / `Infinity` summons) and master death cascades (`DESPAWN`, `WEAKEN`, `UNTETHER`) verified against `EngineUnit.isUnitInactive` / `EngineUnit.isUnitAlive`, active entity arrays (`state.entities` / `state.units`), and exiled/suspended master states (`state._suspendedUnits`, `isSuspended === true`, `isExiled === true`).
  * Sacrifice AoE explosion orchestration and minion despawn lifecycle.

### 2.1 Public Methods

| Method Signature | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `getActiveMinionsForMaster(state, master)` | `state: Object`<br>`master: Object \| string \| number` | `MinionEntity[]` | Returns all living, non-despawned entities (`isMinion === true`) in `state.entities` / `state.units` owned by `master`. |
| `spawnMinion(state, master, config)` | `state: Object`<br>`master: Object`<br>`config: MinionSpawnConfig` | `MinionEntity \| null` | Spawns and registers a minion owned by `master` into `state.entities` and/or `state.units`. Blocks when `master` is inactive unless `allowDeadMaster === true` or `deathCascadeBehavior === 'UNTETHER'`. Enforces `maxMinions` via `minionCapBehavior` (or returns `null` when `maxMinions <= 0`), applies $+15\%$ scale, scales HP/damage/defense off master stats, resolves explicit `lane` / `targetX` / master lane and anti-overlap lane coordinates, and returns the created entity (or `null` if blocked/invalid). |
| `updateSummons(state, dt)` | `state: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Frame tick update for all active minions: clears stale/stealthed target references, decrements finite `lifespan` (skipping `null` / `Infinity` infinite-duration summons), evaluates master vitality and match presence across `state.entities`, `state.units`, and `state._suspendedUnits` (preserving exiled/suspended masters flagged `isSuspended` / `isExiled`), executes `deathCascadeBehavior` (`DESPAWN`, `WEAKEN`, `UNTETHER`), and updates tether behavior. |
| `updateMinionTetherBehavior(state, minion, master, dt)` | `state: Object`<br>`minion: MinionEntity`<br>`master: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Enforces `LANE_MARCH`, `BODYGUARD`, and `TETHERED` behaviors. Scans threats via `EngineTargeting.findBodyguardThreat` in `BODYGUARD` mode and pulls the minion back toward `master` when distance exceeds `tetherRadius`. |
| `sacrificeExplode(state, minion, config)` | `state: Object`<br>`minion: MinionEntity`<br>`config?: ExplosionConfig` | `void` | Triggers a one-time AoE explosion (`minion._sacrificeExploded = true`) centered on `minion`, dealing damage to same-lane enemies via `EngineCombat.calculateAndApplyDamage` and spawning shockwave + `'BOOM!'` VFX. |
| `despawnMinion(state, minion, reason)` | `state: Object`<br>`minion: MinionEntity`<br>`reason?: string` *(default `'DESPAWN'`)* | `void` | Marks `minion` as dead and despawned (`health_current = 0` via `EngineUnit.syncHealth`), pushes a `'minion_despawn'` event to `state.events`, and safely invokes `minion.onDeath` and `minion.onDespawn`. |

---

### 2.2 Data Schemas

#### `MinionSpawnConfig` (Input to `spawnMinion`)
*Note: Properties may also be nested inside `config.summonParams` or `config.ability[abilityId].summonParams`.*
```javascript
{
  // Template / Identity
  template?: Object,                   // Direct unit template object
  minionType?: string,                 // Registry lookup key in state.unitRegistry / SystemUnitRegistry / EngineUnit
  id?: string,                         // Default: template.id || minionType || 'minion'
  name?: string,                       // Automatically suffixed with ' (Summon)' if not already present
  icon?: string,                       // Default: '👾'
  role?: string,                       // Default: 'swarm'
  description?: string,

  // Capacity, Cap Behavior & Dead-Master Allowance
  maxMinions?: number,                 // Max concurrent minions per master (default: 30; <= 0 blocks spawn)
  minionCapBehavior?: 'REPLACE_OLDEST' | 'SACRIFICE_EXPLODE' | 'BLOCK_CAST', // Default: 'REPLACE_OLDEST'
  explosionConfig?: ExplosionConfig,   // Used when minionCapBehavior === 'SACRIFICE_EXPLODE'
  allowDeadMaster?: boolean,           // Allows spawning even when master is dead/inactive (auto-true when deathCascadeBehavior === 'UNTETHER')

  // Master Stat Scaling
  hpScalingRatio?: number,             // Adds Math.round(masterMaxHP * hpScalingRatio) to base HP (default: 0)
  atkScalingRatio?: number,            // Adds Math.round(masterAtk * atkScalingRatio) to base attack (default: 0)
  defScalingRatio?: number,            // Adds Math.round(masterDefense * defScalingRatio) to base defense (default: 0)

  // Stat Overrides (fall back to template.main_stats / template.secondary_stats / defaults)
  health_max?: number,                 // Default fallback: 50
  health_current?: number,             // Default fallback: health_max
  attack_damage?: number,              // Default fallback: 10
  attack_speed?: number,               // Default fallback: 1.0
  attack_range?: number,               // Inherits config -> template -> master -> 1
  defense?: number,                    // Default fallback: 0
  movespeed?: number,                  // Default fallback: 100
  attack_target_count?: number,        // Default fallback: 1
  attack_target_allowed?: string,      // Default fallback: 'anything'
  tenacity?: number,                   // Default fallback: 0
  critChance?: number,                 // Default fallback: 0
  critMultiplier?: number,             // Default fallback: 1.5
  dodgeChance?: number,                // Default fallback: 0
  lifesteal?: number,                  // Default fallback: 0
  siegeMultiplier?: number,            // Default fallback: 1.0

  // Spatial, Lane, Scale & Placement
  lane?: string | number,              // Explicit lane override ('Left Lane' | 'Right Lane' | '1' | '2'); falls back to targetX side or master lane
  radius?: number,                     // Base radius before 1.15x scaling (default: 18)
  scale?: number,                      // Base scale; final scale = baseScale * 1.15 (default: 1.0 -> 1.15)
  targetX?: number,                    // Explicit spawn X (skips radial search when paired with targetY)
  targetY?: number,                    // Explicit spawn Y
  spawnOffset?: { x?: number, y?: number }, // Directional offset seed for radial placement

  // Tether, Lifespan & Death Cascade
  tetherMode?: 'LANE_MARCH' | 'BODYGUARD' | 'TETHERED', // Default: 'LANE_MARCH'
  tetherRadius?: number,               // Max leash radius in pixels (default: 150)
  behavior?: any,                      // Custom behavior override
  deathCascadeBehavior?: 'DESPAWN' | 'WEAKEN' | 'UNTETHER', // Default: 'DESPAWN'
  infiniteDuration?: boolean,          // Forces lifespan & maxLifespan to null (infinite duration)
  lifespan?: number | null,            // Duration in seconds before auto-despawn (null / undefined / Infinity = permanent)

  // Visuals, Projectiles & Abilities
  projectile?: Object | null,
  ability?: Object | null,             // Deep-cloned via EngineUnit.cloneAbilityDefinitions
  showHealthBar?: boolean,             // Default: true
  hasShadow?: boolean                  // Default: true
}
```

#### `ExplosionConfig` (Input to `sacrificeExplode`)
```javascript
{
  radius?: number,                     // AoE explosion radius in pixels (default: 80)
  damage?: number,                     // Override damage (default: Math.round(minion.attack_damage * 2.0))
  color?: string                       // Shockwave hex color (default: '#f97316')
}
```

#### `MinionEntity` (Spawned Runtime Unit Object)
```javascript
{
  instanceId: string,                  // 'minion_<id>_<team>_<timestamp>_<spawnSeq>'
  id: string,
  name: string,                        // '<Name> (Summon)'
  icon: string,
  role: string,
  description: string,

  // Ownership & Identity
  isMinion: true,
  summonerId: string | number | null,
  masterId: string | number | null,
  masterRef: Object | null,
  master: Object | null,
  team: 'user' | 'enemy' | string,
  side: 'user' | 'enemy' | string,
  lane: string | number,

  // Spatial & Scale
  x: number,
  y: number,
  facingAngle: number,                 // -Math.PI / 2 for 'user', Math.PI / 2 for 'enemy'
  radius: number,                      // baseRadius * (baseScale * 1.15)
  scale: number,                       // baseScale * 1.15

  // Primary & Secondary Stats (mirrored in main_stats, secondary_stats, model_config, and stats)
  health_max: number,
  health_current: number,
  attack_damage: number,
  attack_speed: number,
  attack_range: number,
  defense: number,
  movespeed: number,
  baseMovespeed: number,
  attack_target_count: number,
  attack_target_allowed: string,
  tenacity: number,
  critChance: number,
  critMultiplier: number,
  dodgeChance: number,
  lifesteal: number,
  siegeMultiplier: number,

  // Multipliers & Status Flags
  movespeedMult: 1.0,
  attack_speedMult: 1.0,
  damageOutputMult: 1.0,
  damageTakenMult: 1.0,
  defenseMult: 1.0,
  isDead: boolean,
  despawned: boolean,
  despawnReason?: string,
  breached: boolean,
  isCasting: boolean,
  isChanneling: boolean,
  isStunned: boolean,
  isFrozen: boolean,
  isSilenced: boolean,
  isDisarmed: boolean,
  isStealthed: boolean,
  isTaunting: boolean,
  isShielded: boolean,
  shieldAmount: number,
  statusEffects: Array<Object>,

  // Summon Lifecycle & Tether State
  tetherMode: 'LANE_MARCH' | 'BODYGUARD' | 'TETHERED',
  tetherRadius: number,
  behavior: any,
  deathCascadeBehavior: 'DESPAWN' | 'WEAKEN' | 'UNTETHER',
  lifespan: number | null,             // Remaining duration in seconds (null = infinite duration)
  maxLifespan: number | null,          // Initial duration in seconds (null = infinite duration)
  spawnSeq: number,
  isWeakened: boolean,                 // Set true when master dies under deathCascadeBehavior === 'WEAKEN'
  isUntethered: boolean,               // Set true when master dies under deathCascadeBehavior === 'UNTETHER'
  attackCooldown: number,
  target: Object | null,
  currentTarget: Object | null,
  activeTarget: Object | null,

  // Abilities, Lifecycle Hooks, Visuals & Nested Stat Maps
  projectile: Object | null,
  ability: Object | null,
  abilityState: Object,
  onDeath?: (state, minion, reason) => void,
  onDespawn?: (state, minion, reason) => void,
  showHealthBar: boolean,
  hasShadow: boolean,
  main_stats: Object,
  secondary_stats: Object,
  model_config: { radius: number, scale: number },
  stats: Object
}
```

#### `MinionDespawnEvent` (Emitted to `state.events[]` in `despawnMinion`)
```javascript
{
  type: 'minion_despawn',
  unit: MinionEntity,
  minion: MinionEntity,
  reason: string,                      // e.g. 'DESPAWN', 'LIFESPAN_EXPIRED', 'MASTER_DIED', 'REPLACE_OLDEST', 'SACRIFICE_EXPLODE'
  x: number,
  y: number
}
```

---

### 2.3 Subsystem Delegations

| Target Subsystem | Method Called | Trigger Context |
| :--- | :--- | :--- |
| `EngineUnit` | `unwrapUnit`, `getUnitId`, `isUnitInactive`, `isUnitAlive`, `cloneAbilityDefinitions`, `getHealthMax`, `getHealthCurrent`, `syncHealth` | Entity unwrapping, vitality checks, ability cloning, master stat scaling, and zeroing HP on despawn. |
| `EngineArena` | `getUnitRadius`, `getDistance`, `getNormalizedTeam`, `normalizeTeam`, `getStandardizedLane`, `clampToLane`, `isSameLane` | Standardized lane resolution, radial anti-overlap spawn checks, lane clamping, distance calculations, and AoE explosion lane filtering. |
| `EngineTargeting` | `clearStaleTargetReferences(minion)`<br>`findBodyguardThreat(state, minion, master)` | Clears invalid/stealthed target locks and scans for master threats in `BODYGUARD` tether mode. |
| `EngineMovement` | `isMovementRestricted(minion)` | Gates tether pull movement in `updateMinionTetherBehavior` when CC/action-restricted. |
| `EngineCombat` | `calculateAndApplyDamage(minion, enemy, { baseDamageOverride, isAoE: true, isExplosion: true }, state)` | Applies AoE damage during `sacrificeExplode`. |
| `EngineVFX` | `spawnShockwave(state, shockwaveConfig)`<br>`spawnFloatingText(state, boomTextConfig)` | Spawns explosion shockwave ring and `'BOOM!'` floating combat text in `sacrificeExplode`. |

---

## 3. `engine_targeting.js` (`EngineTargeting`)

* **Source File:** `engine_targeting.js`
* **Global / UMD Export:** `EngineTargeting` (`globalThis.EngineTargeting`, `window.EngineTargeting`, `self.EngineTargeting`, `global.EngineTargeting`, CommonJS, AMD)
* **Last Added / Updated:** 2026-11-22  --> 7:55 PM
* **Responsibilities:**
  * Targetability evaluation (vitality, exiled/suspended/hidden state, visual-effect-only state exclusion across all teams, team affiliation, stealth, untargetable, and invulnerable exclusion).
  * Lane-locked enemy target acquisition with Taunt priority and Target Hysteresis ($30\text{px}$ default margin).
  * Projectile homing and ricochet target selection ($200\text{px}$ default search radius) within assigned lanes.
  * Bodyguard minion threat scanning against enemies targeting a master unit.
  * Clearing stale, exiled/suspended/hidden, visual-effect-only, dead, stealthed, self, or same-team target lock references without mutating HP, coordinates, or cooldowns.

### 3.1 Constants & State Rules

* **Default Thresholds:**
  * Target-switch hysteresis margin: $30\text{px}$ (`DEFAULT_HYSTERESIS_THRESHOLD = 30`).
  * Ricochet search radius: $200\text{px}$ (`DEFAULT_RICOCHET_RADIUS = 200`).
* **Inspected Target Reference Keys:** `['target', 'currentTarget', 'activeTarget']` (inspected across both root entity and unwrapped `entity.unit`).
* **State Flag & Status Effect Matching Rules:**
  * **Exiled / Suspended / Hidden (untargetable by ALL teams — opposing and allied):** Boolean props `isExiled === true`, `isSuspended === true`, `isHidden === true` (checked across root and up to 4 nested `.unit` wrappers).
  * **Visual-Effect-Only / Unaffected-By-Effects (untargetable by ALL teams — opposing and allied):** Boolean props `isVisualEffectOnly === true`, `isUnaffectedByEffects === true` (checked across root, `main_stats`, `stats`, and up to 4 nested `.unit` wrappers).
  * **Stealth (untargetable by opposing team):** Boolean props `isStealthed`, `stealth`; unexpired status IDs `'stealth'`, `'ghostly_form_stealth'`; tag `'stealth'`.
  * **Untargetable (untargetable by opposing team):** Boolean props `isUntargetable`, `untargetable`; unexpired status ID `'untargetable'`; tag `'untargetable'`.
  * **Invulnerable (untargetable by opposing team):** Boolean props `isInvulnerable`, `invulnerable`; unexpired status IDs `'invulnerable'`, `'divine_shield'`; tag `'invulnerable'`.
  * **Taunt (priority target in `findLaneTarget`):** Boolean props `isTaunting`, `isTaunt`; unexpired status ID `'taunt'`; tag `'taunt'`.
  * **Passive / Zone Protection (excluded in `findLaneTarget`):** `isProtected`, `passiveProtected`, `isZoneProtected`, `untargetableByPassives`.
  * **Status Expiration Validation:** Entries in `statusEffects` / `statuses` are only treated as active when `!expired`, `!isDead`, `active !== false`, `duration > 0`, and `remainingDuration > 0`.

---

### 3.2 Public Methods

| Method Signature | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `isTargetable(candidate, observerTeam)` | `candidate: Object`<br>`observerTeam?: string \| Object` | `boolean` | Single source of truth evaluating whether `candidate` can be targeted by `observerTeam`. Immediately excludes null/dead/inactive units, exiled/suspended/hidden units (`isExiled`, `isSuspended`, `isHidden`), and visual-effect-only units (`isVisualEffectOnly`, `isUnaffectedByEffects`) for ALL teams (both opposing and allied), as well as opposing-team units that are stealthed, untargetable, or invulnerable. Non-exiled, combat-active same-team units remain targetable. |
| `isTargetCloserForHysteresis(newTargetDistance, currentTargetDistance, threshold)` | `newTargetDistance: number`<br>`currentTargetDistance: number`<br>`threshold?: number` *(default `30`)* | `boolean` | Evaluates target-switch hysteresis to prevent oscillation, returning `true` only when $\text{newTargetDistance} + \text{threshold} < \text{currentTargetDistance}$. |
| `findLaneTarget(unit, entities, arenaWidth, arenaHeight, targetOverride)` | `unit: Object`<br>`entities: Array<Object> \| Object`<br>`arenaWidth?: number` *(default `1000`)*<br>`arenaHeight?: number` *(default `1250`)*<br>`targetOverride?: Object \| null` *(default `null`)* | `Object \| null` | Clears any locked `target`, `currentTarget`, or `activeTarget` references pointing to visual-effect-only or untargetable units immediately, validates `targetOverride` first, filters opposing-team, targetable, unprotected enemy units in the same lane (`EngineArena.isSameLane`), prioritizes `isTaunting` units, selects closest via `EngineArena.getDistance`, and retains `activeTarget` / `target` / `currentTarget` unless switching from non-taunt to taunt or passing hysteresis (`threshold = 30`). |
| `findClosestEnemyInLane(state, originOrProj, excludeIds)` | `state: Object \| Array<Object>`<br>`originOrProj: TargetQueryOrigin`<br>`excludeIds?: Array<string \| number> \| Set<string \| number> \| string \| number` | `Object \| null` | Finds the nearest living, targetable opposing-team unit in the same lane as `originOrProj` whose `id`, `instanceId`, or `_projUid` is not in `excludeIds` or `originOrProj._hitUnitIds`. |
| `findRicochetTarget(state, proj)` | `state: Object \| Array<Object>`<br>`proj: RicochetProjectileQuery` | `Object \| null` | Searches within `proj.ricochetRadius \|\| 200` pixels for the nearest unhit (not in `proj._hitUnitIds`), living, targetable enemy unit in the same lane as `proj`. |
| `findBodyguardThreat(state, minion, master)` | `state: Object \| Array<Object>`<br>`minion: Object`<br>`master: Object` | `Object \| null` | Returns `null` if `minion` or `master` is dead or exiled/suspended/hidden. Otherwise scans living, targetable enemy units whose active non-exiled, non-visual-only target lock (`target`, `currentTarget`, or `activeTarget`) references `master`, `master.unit`, `masterId`, or a minion belonging to `master`, returning the threat closest to `minion`. |
| `clearStaleTargetReferences(unit)` | `unit: Object` | `boolean` | Clears stale, exiled/suspended/hidden (`isExiled`, `isSuspended`, `isHidden`), visual-effect-only (`isVisualEffectOnly`, `isUnaffectedByEffects`), dead, stealthed, self-referencing, or same-team target lock references (`target`, `currentTarget`, `activeTarget`) on `unit` and `unit.unit` without mutating HP, coordinates, or cooldowns. Returns `true` if at least one reference was cleared. |

---

### 3.3 Data Schemas

#### `TargetQueryOrigin` (Input `originOrProj` to `findClosestEnemyInLane`)
```javascript
{
  x: number,                                     // Required finite X coordinate (or nested position.x)
  y: number,                                     // Required finite Y coordinate (or nested position.y)
  team?: 'user' | 'enemy' | string,              // Normalized via EngineArena.getNormalizedTeam
  side?: 'user' | 'enemy' | string,
  lane?: string | number,                        // Normalized via EngineArena.isSameLane
  source?: Object,                               // Optional source unit fallback for team resolution
  _hitUnitIds?: Array<string | number> | Set<string | number> // Optional auto-excluded entity IDs
}
```

#### `RicochetProjectileQuery` (Input `proj` to `findRicochetTarget`)
```javascript
{
  x: number,                                     // Current projectile X coordinate
  y: number,                                     // Current projectile Y coordinate
  team?: 'user' | 'enemy' | string,
  side?: 'user' | 'enemy' | string,
  lane?: string | number,
  ricochetRadius?: number,                       // Search radius in virtual pixels (default: 200)
  _hitUnitIds?: Array<string | number> | Set<string | number> // Already-hit entity IDs excluded from bounce
}
```

#### `TargetableEntityCandidate` (Properties Inspected on Candidate Units)
```javascript
{
  id?: string | number,
  instanceId?: string | number,
  _projUid?: string | number,
  unit?: Object,                                 // Optional deployment wrapper unwrapping (up to 4 levels)
  team?: 'user' | 'enemy' | string,
  side?: 'user' | 'enemy' | string,
  lane?: string | number,
  x: number,
  y: number,

  // Vitality, Exile, Visual-Effect-Only & Protection Flags
  isDead?: boolean,
  despawned?: boolean,
  breached?: boolean,
  hasReachedZone?: boolean,
  isExiled?: boolean,                            // Untargetable by ALL teams when true
  isSuspended?: boolean,                         // Untargetable by ALL teams when true
  isHidden?: boolean,                            // Untargetable by ALL teams when true
  isVisualEffectOnly?: boolean,                  // Untargetable by ALL teams when true (also checked in main_stats, stats, and .unit)
  isUnaffectedByEffects?: boolean,               // Untargetable by ALL teams when true (also checked in main_stats, stats, and .unit)
  isProtected?: boolean,
  passiveProtected?: boolean,
  isZoneProtected?: boolean,
  untargetableByPassives?: boolean,

  // Targetability & Priority Flags (also checked in main_stats, stats, and statusEffects[]/statuses[])
  isStealthed?: boolean,
  stealth?: boolean,
  isUntargetable?: boolean,
  untargetable?: boolean,
  isInvulnerable?: boolean,
  invulnerable?: boolean,
  isTaunting?: boolean,
  isTaunt?: boolean,
  statusEffects?: Array<Object>,
  statuses?: Array<Object>,

  // Target Locks (inspected on enemy threats in findBodyguardThreat)
  target?: Object | string | number | null,
  currentTarget?: Object | string | number | null,
  activeTarget?: Object | string | number | null
}
```

---

### 3.4 Subsystem Delegations

| Target Subsystem | Method Called | Trigger Context |
| :--- | :--- | :--- |
| `EngineUnit` | `unwrapUnit(obj)`<br>`getUnitId(obj)`<br>`isUnitAlive(unit)` | Unwrapping `{ unit }` wrappers, resolving canonical `instanceId`/`id`, and checking vitality. |
| `EngineArena` | `getNormalizedTeam(entity)`<br>`normalizeTeam(raw)`<br>`isSameLane(laneA, laneB)`<br>`getDistance(a, b)` | Team normalization, same-lane filtering, and Euclidean distance computation. |

---

## 4. `engine_unit.js` (`EngineUnit`)

* **Source File:** `engine_unit.js`
* **Global / UMD Export:** `EngineUnit` (`globalThis.EngineUnit`, `window.EngineUnit`, `self.EngineUnit`, `global.EngineUnit`, CommonJS, AMD)
* **Last Added / Updated:** 2026-11-22  --> 4:47 PM
* **Responsibilities:**
  * Instantiating standardized combat unit entities (`EntityInstance`) via `createUnit`.
  * Normalizing and bidirectionally synchronizing root stats with `main_stats`, `secondary_stats`, `model_config` (including dynamic scale/radius updates across nested wrappers), `damageBar` state (`damageBar`, `damageBarCurrent`, `damageBarMax`), and legacy `stats`.
  * Unwrapping polymorphic `{ unit, position/slot }` deployment wrappers (`unwrapUnit`) and resolving canonical IDs (`getUnitId`).
  * Deep-cloning inline ability and projectile definitions while preserving function references (`cloneAbilityDefinitions`).
  * Providing canonical unit vitality, health synchronization, and alive/inactive queries.

### 4.1 Default Stat & Flag Specifications

#### Primary, Secondary & Resource Bar Defaults (`syncStats` / `createUnit`)
| Category | Property | Default Value | Notes |
| :--- | :--- | :--- | :--- |
| `main_stats` | `health_max` | `100` | Synchronized across root, `main_stats`, and `stats`. |
| `main_stats` | `health_current` | `health_max` | Defaults to resolved `health_max`. |
| `main_stats` | `attack_damage` | `15` | Base physical/standard attack damage. |
| `main_stats` | `attack_speed` | `1.0` | Attacks per second. |
| `main_stats` | `attack_range` | `1` | Attack range (`1` = melee grid/proximity, $> 1$ = ranged pixels). |
| `main_stats` | `attack_target_count` | `1` | Number of simultaneous attack targets. |
| `main_stats` | `attack_target_allowed` | `'anything'` | Target filter string. |
| `main_stats` | `movespeed` | `40` | Movement speed in virtual pixels per second. |
| `main_stats` | `baseMovespeed` | `movespeed` | Baseline unbuffed movement speed. |
| `main_stats` | `defense` | `0` | Base flat defense/armor. |
| `secondary_stats` | `tenacity` | `0.0` | CC duration reduction ratio ($0.0\text{--}0.90$). |
| `secondary_stats` | `critChance` | `0.0` | Critical strike probability ($0.0\text{--}1.0$). |
| `secondary_stats` | `critMultiplier` | `1.5` | Critical strike damage multiplier. |
| `secondary_stats` | `dodgeChance` | `0.0` | Evasion probability ($0.0\text{--}1.0$). |
| `secondary_stats` | `lifesteal` | `0.0` | Damage-to-healing ratio (mirrored to `main_stats.lifesteal`). |
| `secondary_stats` | `siegeMultiplier` | `1.0` | Breach/siege damage multiplier. |
| `model_config` | `radius` / `scale` | `45` / `1.0` | `unit.radius` is computed as $\text{baseRadius} \times \text{modelScale}$ and mirrored across nested wrappers. |
| `damageBar` | `damageBar` / `damageBarCurrent` / `damageBarMax` | `null` / `0` / `0` | Secondary resource/transformation gauge (e.g., Draconic Awakening) synchronized across root and wrapped `unit.unit`. |

#### Synchronized Combat Multipliers & Cross-Engine Boolean Flags
* **Multipliers & Resource Values (synchronized across root and `main_stats`):** `movespeedMult` (`1.0`), `attack_speedMult` (`1.0`), `damageOutputMult` (`1.0`), `damageTakenMult` (`1.0`), `defenseMult` (`1.0`), `armorMult` (`1.0`), `bonusArmor` (`0`), `healPowerMult` (`1.0`), `healReceivedMult` (`1.0`), `shieldAmount` (`0`).
* **Boolean Flags (synchronized across root and `main_stats`):** `stealth`, `isStealthed`, `isUndying`, `isRooted`, `isBlinded`, `isBlind`, `isCharmed`, `isFeared`, `isAsleep`, `isSleeping`, `isSlept`, `isSlowed`, `isGlacialSlow`, `isStunned`, `isFrozen`, `isSilenced`, `isDisarmed`, `isTaunting`, `isTaunt`, `isShielded`.

---

### 4.2 Public Methods

| Method Signature | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `unwrapUnit(obj)` | `obj: *` | `Object \| *` | Unwraps `{ unit, position/slot }` deployment wrappers. Returns `obj.unit` if `obj && typeof obj.unit === 'object' && !Array.isArray(obj.unit)`, otherwise returns `obj`. |
| `getUnitId(obj)` | `obj: *` | `string \| number \| null` | Resolves `instanceId` or `id` across root and unwrapped `obj.unit` (or returns primitive string/number directly). |
| `cloneAbilityDefinitions(source)` | `source: Object \| *` | `Object \| *` | Recursively deep-clones inline ability/projectile objects, arrays, `Date`, `RegExp`, `Map`, and `Set` instances (with `WeakMap` cycle tracking) while preserving all function references (`canCast`, `execute`, `onActivate`, `onUpdate`, `onDeactivate`, `onInterrupt`, `onComplete`, etc.). |
| `isUnitAlive(unit)` | `unit: Object` | `boolean` | Evaluates `!isUnitInactive(unit)` — returns `true` if `unit` is active and has `health_current > 0`. |
| `isUnitInactive(unit)` | `unit: Object` | `boolean` | Returns `true` if `unit` is null/invalid, flagged `isDead`, `despawned`, `breached`, or `hasReachedZone` (on root, `stats`, or wrapped `.unit`), or has non-finite / $\le 0$ current health. |
| `getHealthCurrent(unit)` | `unit: Object` | `number` | Reads current health from `unit.main_stats.health_current` first, falling back to `unit.health_current`, `unit.stats.health_current`, and wrapped `unit.unit` (default `0`). |
| `getHealthMax(unit)` | `unit: Object` | `number` | Reads maximum health from `unit.main_stats.health_max` first, falling back to `unit.health_max`, `unit.stats.health_max`, and wrapped `unit.unit` (default `0`). |
| `syncHealth(unit, newCurrent, newMax)` | `unit: Object`<br>`newCurrent: number`<br>`newMax?: number` | `Object \| null` | Updates optional `health_max` ($\ge 0$), clamps `newCurrent` within $[0, \text{effectiveMax}]$, and synchronizes `health_current`, `health_max`, and `isDead = (clampedCurrent <= 0)` across root, `main_stats`, `stats`, and wrapped `unit.unit` (including resetting `isDead = false` on heal/revive). |
| `syncStats(unit)` | `unit: Object` | `Object \| null` | Bidirectionally synchronizes root stats, `main_stats`, `secondary_stats`, dynamic model scale & radius (`unit.radius = baseRadius * modelScale` across `unit`, `main_stats`, `stats`, and `unit.unit`), `damageBar` state (`damageBar`, `damageBarCurrent`, `damageBarMax` across `unit` and `unit.unit`), combat multipliers, boolean flags, `shieldAmount`, `facingAngle`, target locks, and legacy `unit.stats`. |
| `createUnit(unitDefOrWrapper, context)` | `unitDefOrWrapper: UnitDefinitionOrWrapper`<br>`context?: UnitCreateContext \| string` | `EntityInstance` | Instantiates a standardized `EntityInstance` from a unit template or `{ unit, position/slot }` wrapper. Supports both `(unitDefOrWrapper, context = {})` and positional `(unitDefOrWrapper, team, lane, x, y, extraContext)`. Normalizes team via `EngineArena`, resolves coordinates/lane, deep-clones abilities/projectiles/damageBar, synchronizes stats, and initializes `abilityState`. |

---

### 4.3 Data Schemas

#### `UnitDefinitionOrWrapper` (Input to `createUnit`)
```javascript
{
  // Optional Deployment Wrapper Form:
  unit?: Object,                       // Inner unit template when passed as { unit, position/slot }
  position?: string | { x: number, y: number, lane?: string },
  slot?: string | number,

  // Identity & Metadata
  id?: string,                         // Default: 'unit'
  name?: string,                       // Default: 'Combatant'
  icon?: string,                       // Default: '⚔️'
  role?: string,                       // Default: 'bruiser'
  description?: string,
  team?: 'user' | 'enemy' | string,
  side?: 'user' | 'enemy' | string,
  lane?: string,
  x?: number,
  y?: number,
  facingAngle?: number,

  // Primary, Secondary & Model Configs (may be provided at root or nested)
  main_stats?: {
    health_max?: number,
    health_current?: number,
    attack_damage?: number,
    attack_speed?: number,
    attack_range?: number,
    attack_target_count?: number,
    attack_target_allowed?: string,
    movespeed?: number,
    baseMovespeed?: number,
    defense?: number
  },
  secondary_stats?: {
    tenacity?: number,
    critChance?: number,
    critMultiplier?: number,
    dodgeChance?: number,
    lifesteal?: number,
    siegeMultiplier?: number
  },
  model_config?: {
    radius?: number,                   // Unscaled base radius (default: 45)
    scale?: number                     // Model scale factor (default: 1.0)
  },

  // Optional Damage / Transformation Bar State
  damageBar?: {
    current?: number,
    max?: number,
    [key: string]: any
  } | null,
  damageBarCurrent?: number,           // Default: 0
  damageBarMax?: number,               // Default: 0

  // Abilities, Projectiles & Rendering Flags
  projectile?: Object | null,
  ability?: Object | null,             // Alias: abilities
  abilities?: Object | null,
  showHealthBar?: boolean,             // Default: true
  hasShadow?: boolean                  // Default: true
}
```

#### `UnitCreateContext` (Second Argument to `createUnit`)
```javascript
{
  team?: 'user' | 'enemy' | string,
  side?: 'user' | 'enemy' | string,
  slot?: string | number,              // e.g. 'Left-Front', 'Left-Back', 'Right-Front', 'Right-Back'
  position?: string | { x: number, y: number, lane?: string },
  lane?: string,
  x?: number,
  y?: number,
  facingAngle?: number,
  index?: number,                      // Deployment slot index fallback
  instanceId?: string,                 // Custom instanceId override
  arenaWidth?: number,                 // Default: 1000
  arena?: { width?: number },
  simulationState?: Object,
  engines?: { EngineArena?: Object, EngineAbilities?: Object }
}
```

#### `EntityInstance` (Output of `createUnit`)
```javascript
{
  instanceId: string,                  // 'ent_<team>_<id>_<timestamp>_<rand>_<seq>'
  id: string,
  name: string,
  icon: string,
  role: string,
  description: string,

  team: 'user' | 'enemy',
  side: 'user' | 'enemy',
  lane: string,                        // 'Left Lane' | 'Right Lane' | custom lane string
  x: number,
  y: number,
  vx: number,                          // Initialized to 0
  vy: number,                          // Initialized to 0
  facingAngle: number,                 // -Math.PI / 2 for 'user', Math.PI / 2 for 'enemy'

  // Cross-Engine Target Lock References
  target: Object | null,
  currentTarget: Object | null,
  activeTarget: Object | null,

  // Synchronized Primary & Secondary Stats
  health_max: number,
  health_current: number,
  attack_damage: number,
  attack_speed: number,
  attack_range: number,
  attack_target_count: number,
  attack_target_allowed: string,
  movespeed: number,
  baseMovespeed: number,
  defense: number,
  tenacity: number,
  critChance: number,
  critMultiplier: number,
  dodgeChance: number,
  lifesteal: number,
  siegeMultiplier: number,

  // Synchronized Multipliers & Model Dimensions
  movespeedMult: number,
  attack_speedMult: number,
  damageOutputMult: number,
  damageTakenMult: number,
  defenseMult: number,
  armorMult: number,
  bonusArmor: number,
  healPowerMult: number,
  healReceivedMult: number,
  radius: number,                      // model_config.radius * model_config.scale
  scale: number,

  main_stats: Object,
  secondary_stats: Object,
  model_config: { radius: number, scale: number },

  // Damage Bar State (populated by passives/transformations such as Draconic Awakening)
  damageBar: Object | null,
  damageBarCurrent: number,            // Default: 0
  damageBarMax: number,                // Default: 0

  // Abilities, Passives & Frame Timers
  projectile: Object | null,
  ability: Object | null,
  abilityState: Record<string, AbilityStateEntry>,
  passiveState: Object,
  attackCooldown: number,
  damageFlashTimer: number,
  jitterTimer: number,
  jitterDuration: number,              // Default: 0.15

  // Vitality, CC & Composite Action Flags
  isDead: boolean,
  despawned: boolean,
  breached: boolean,
  hasReachedZone: boolean,
  isCasting: boolean,
  isChanneling: boolean,
  stealth: boolean,
  isStealthed: boolean,
  isUndying: boolean,
  isRooted: boolean,
  isBlinded: boolean,
  isBlind: boolean,
  isCharmed: boolean,
  isFeared: boolean,
  isAsleep: boolean,
  isSleeping: boolean,
  isSlept: boolean,
  isSlowed: boolean,
  isGlacialSlow: boolean,
  isStunned: boolean,
  isFrozen: boolean,
  isSilenced: boolean,
  isDisarmed: boolean,
  isTaunting: boolean,
  isTaunt: boolean,
  isShielded: boolean,
  shieldAmount: number,
  isIncapacitated: boolean,
  isHardCC: boolean,
  isControlRestricted: boolean,
  isMoveRestricted: boolean,
  isAttackRestricted: boolean,
  isCastRestricted: boolean,
  forcedMoveTarget: Object | null,
  forcedMoveDirection: Object | null,
  forcedPull: Object | null,

  showHealthBar: boolean,
  hasShadow: boolean,
  statusEffects: Array<Object>
}
```

#### `AbilityStateEntry` (Fallback Initialized Per Ability in `abilityState`)
```javascript
{
  cooldownRemaining: 0,
  remainingCooldownMs: 0,
  cooldownMs: number,                  // 0 for passives, otherwise def.cooldownMs or def.cooldown * 1000
  charges: number,                     // Math.max(1, Math.floor(maxCharges || charges || 1))
  rechargeTimer: 0,
  isGlobalOnCooldown: false
}
```

---

### 4.4 Subsystem Delegations

| Target Subsystem | Method Called | Trigger Context |
| :--- | :--- | :--- |
| `EngineArena` | `normalizeTeam(rawTeam)`<br>`getSlotCoordinates(team, slotInput)`<br>`VIRTUAL_BOUNDS` / `ARENA_SLOTS_VIRTUAL` | Team normalization and initial deployment slot/coordinate resolution inside `createUnit`. |
| `EngineAbilities` | `initAbilityState(entityInstance)` | Initializes `entityInstance.abilityState` at the end of `createUnit` (with built-in fallback). |

---

## 5. `engine_vfx.js` (`EngineVFX`)

* **Source File:** `engine_vfx.js`
* **Global / UMD Export:** `EngineVFX` (`globalThis.EngineVFX`, `window.EngineVFX`, `self.EngineVFX`, `global.EngineVFX`, CommonJS, AMD)
* **Last Added / Updated:** 2026-11-22  --> 7:55 PM
* **Responsibilities:**
  * Sole authority for creating, pooling, updating, and expiring transient visual effect collections in `simulationState`: `telegraphs`, `abilityBanners` (and `banners`), `shockwaves`, `beams`, `tacticalWaves` (and `waves`), `particles`, `decals`, and `floatingTexts`.
  * Managing a pre-allocated $128$-node floating text object pool (`POOL_SIZE = 128`) with automatic recycling and duplicate reference cleanup.
  * Supporting permanent telegraphs and permanent beams (`isPermanent: true` / `duration: Infinity`), continuous target tracking (`followTarget: true` with `offsetX`/`offsetY`), and foreground render layer hints (`renderAboveUnits: true` / `layer: 'top'`).
  * Automatically purging orphaned VFX (telegraphs when bound target dies or without `persistWithoutUnit` when caster dies, banners, beams when caster or target dies, unit-bound floating texts) when their owning or target unit becomes inactive/dead while excluding barricades, and invoking `telegraph.onExpire(telegraph, simulationData)` once when a finite telegraph expires naturally by timer.
  * Clearing all transient VFX arrays (`telegraphs`, `abilityBanners`, `banners`, `shockwaves`, `beams`, `tacticalWaves`, `waves`, `particles`, `decals`, `floatingTexts`), `simulationData.laneWaves`, and `simulationData.weathers` in place, and resetting the $128$-node floating text pool between battle rounds (`clearAllVFX` / `reset`) without invoking `onExpire` callbacks and while preserving `simulationData.barricades`.

### 5.1 Constants & Object Pool

| Constant / Pool | Value / Capacity | Description |
| :--- | :--- | :--- |
| `EngineVFX.POOL_SIZE` | `128` | Pre-allocated floating text node pool size (`textPool`). When all $128$ nodes are active, `acquireTextNode` recycles index `0`. |

---

### 5.2 Public Methods

| Method Signature | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `init()` | — | `void` | No-op subsystem initialization hook. |
| `updateVFX(simulationData, dt)` | `simulationData: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Master frame lifecycle entry point. Executes `purgeLingeringEffects`, `updateFloatingTexts`, and `updateParticles` in sequence. |
| `purgeLingeringEffects(simulationData, dt)` | `simulationData: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Decrements timers and purges expired or owner/target-inactive `telegraphs` (immediately purging target-bound telegraphs when `target`/`targetId` becomes inactive, updating `x`/`y` coordinates for `followTarget: true` telegraphs, keeping `isPermanent: true` / `duration === Infinity` telegraphs alive until target/source dies, respecting `persistWithoutUnit: true`, and invoking `onExpire` once upon natural timer expiration), `abilityBanners`/`banners`, `tacticalWaves`/`waves`, `shockwaves` (circular & rectangular), `beams` (keeping `isPermanent: true` / `duration === Infinity` beams alive until source or target dies), timed `decals`, and unit-bound `floatingTexts` (releasing pooled text nodes). Excludes barricades. |
| `updateFloatingTexts(simulationData, dt)` | `simulationData: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Claims pool nodes for unpooled entries in `simulationData.floatingTexts` or `unit._floatingTexts`, updates positions and alpha fade, releases expired nodes, and deduplicates arrays. |
| `updateParticles(simulationData, dt)` | `simulationData: Object`<br>`dt?: number` *(default `0.016`)* | `void` | Advances particle kinematics (`x += vx * dt`, `y += vy * dt`), progresses lifetime/elapsed time, evaluates linear alpha fade, and filters expired particles. |
| `clearAllVFX(simulationData)` | `simulationData?: Object` | `void` | Resets the $128$-node floating text pool (`resetPool()`), empties all transient VFX arrays (`telegraphs`, `abilityBanners`, `banners`, `shockwaves`, `beams`, `tacticalWaves`, `waves`, `particles`, `decals`, `floatingTexts`) in place (marking unpooled items `expired = true` / `active = false` and `telegraphs` `isDead = true`), and empties `simulationData.laneWaves` and `simulationData.weathers` in place (marking items `expired = true` / `active = false` / `isDead = true`) between battle rounds without invoking `onExpire` callbacks. Safely ignores read-only array length errors and never clears or modifies `simulationData.barricades`. |
| `reset(simulationData)` | `simulationData?: Object` | `void` | Public alias for `clearAllVFX(simulationData)`. |
| `acquireTextNode(params)` | `params?: FloatingTextParams` | `FloatingTextNode` | Acquires an inactive node from the $128$-node `textPool` (recycling node `0` if full) and configures its position, text, color, velocity, scale, and lifespan. |
| `releaseTextNode(node)` | `node: FloatingTextNode` | `void` | Releases an active text pool node back to `textPool` (`active = false`, `_pooled = false`, clears `unitId`/`targetId`). |
| `getTextPool()` | — | `FloatingTextNode[]` | Returns the underlying $128$-node pre-allocated floating text pool array. |
| `resetPool()` | — | `void` | Releases all $128$ nodes in `textPool` back to inactive state. |
| `spawnFloatingText(stateOrTarget, paramsOrText, color, state)` | `stateOrTarget: Object`<br>`paramsOrText?: FloatingTextParams \| string \| number`<br>`color?: string`<br>`state?: Object` | `FloatingTextNode \| null` | Spawns a pooled floating combat text node. Supports 3 signatures:<br>1. `(state, { text, x, y, color, ... })` or `(state, text, color)`<br>2. `(targetUnit, text, color?, state?)`<br>3. `({ text, x, y, simulationState, ... })` |
| `createTelegraph(simulationStateOrParams, params, fallbackState)` | `simulationStateOrParams: Object`<br>`params?: TelegraphConfig`<br>`fallbackState?: Object` | `TelegraphVFX \| null` | Creates and pushes telegraph indicators (`'circle'`, `'rectangle'`, `'cone'`, `'line'`, `'corridor'`) into `state.telegraphs`. Supports whole-lane (`coverage: 'caster_lane' \| 'left_lane' \| 'right_lane'`, `coverLane`) and whole-arena (`coverage: 'arena'`, `coverArena: true`) coverage modes, permanent duration (`isPermanent: true` or `duration: Infinity`), continuous unit tracking (`followTarget: true` with `offsetX`/`offsetY`), foreground render layers (`renderAboveUnits: true` / `layer: 'top'`), icon overlays (`icon`/`symbol`, `pulseIcon`), detached persistence (`persistWithoutUnit`), expiration callbacks (`onExpire`), and polymorphic `(state, params)` / `(params, undefined, fallbackState)` calls. |
| `createBanner(simulationStateOrParams, params, fallbackState)` | `simulationStateOrParams: Object`<br>`params?: AbilityBannerConfig`<br>`fallbackState?: Object` | `AbilityBannerVFX \| null` | Creates and pushes floating ability cast banners into `state.abilityBanners` (and `state.banners` alias). Supports polymorphic `(state, params)` / `(params, undefined, fallbackState)` calls. |
| `spawnShockwave(state, params)` | `state: Object`<br>`params?: ShockwaveConfig` | `ShockwaveVFX \| null` | Creates and pushes expanding circular (`shape: 'circle'`) or rectangular (`shape: 'rectangle'`) shockwaves into `state.shockwaves`. |
| `spawnBeam(state, params)` | `state: Object`<br>`params?: BeamConfig` | `BeamVFX \| null` | Creates and pushes laser, lightning (`jitter: true`), chain (`isChain: true`), or tether (`isTether: true`) beam descriptors into `state.beams`. Supports permanent beams (`isPermanent: true` or `duration: Infinity`). |
| `spawnTacticalWave(state, params)` | `state: Object`<br>`params?: TacticalWaveConfig` | `TacticalWaveVFX \| null` | Creates and pushes expanding tactical wave rings/crosses into `state.tacticalWaves` (and `state.waves` alias). |
| `spawnParticle(state, params)` | `state: Object`<br>`params?: ParticleConfig` | `ParticleVFX \| null` | Creates and pushes a generic visual particle node into `state.particles`. |
| `spawnDecal(state, params)` | `state: Object`<br>`params?: DecalConfig` | `DecalVFX \| null` | Creates and pushes a ground scorch/crater/impact decal descriptor into `state.decals`. |
| `emitTrailParticle(state, proj, customX, customY)` | `state: Object`<br>`proj: Object`<br>`customX?: number`<br>`customY?: number` | `ParticleVFX \| null` | Emits a backward-drifting trail particle (`type: 'trail'`) along a projectile's position (`renderX/renderY` or `x, y - z`) and trajectory angle into `state.particles`. |
| `spawnImpactVisualEffects(state, proj, hitUnit)` | `state: Object`<br>`proj: Object`<br>`hitUnit?: Object \| null` | `void` | Spawns $8\text{--}15$ radial `'impact_burst'` particles into `state.particles` and an expanding circular shockwave into `state.shockwaves` at projectile impact coordinates. |

---

### 5.3 Data Schemas

#### `FloatingTextParams` & `FloatingTextNode`
```javascript
// Input Params to spawnFloatingText / acquireTextNode
{
  x?: number,                          // World X coordinate (defaults to targetUnit.x or 0)
  y?: number,                          // World Y coordinate (defaults to targetUnit.y - 30 or 0)
  text: string | number,               // Display string
  color?: string,                      // Default: '#ff4d4d' (crit), '#2ecc71' (heal), or '#ffffff'
  fontSize?: number,                   // Default: 22 (crit) or 16
  isCrit?: boolean,                    // Default: false
  isHeal?: boolean,                    // Default: false
  scale?: number,                      // Default: 1.4 (crit) or 1.0
  strokeColor?: string,                // Default: '#000000'
  vx?: number,                         // Horizontal drift velocity (default: random [-7.5, 7.5])
  vy?: number,                         // Vertical drift velocity (default: -35)
  duration?: number,                   // Aliases: life, lifespan (min clamped to 0.016, default: 1.0)
  unitId?: string | number | null,     // Optional owner unit ID (purged if owner dies)
  targetId?: string | number | null,   // Optional target unit ID (purged if target dies)
  simulationState?: Object             // Used when calling single-object signature
}

// Runtime Pooled Node in textPool[0..127]
{
  id: number,                          // Pool slot index (0..127)
  active: boolean,
  _pooled: boolean,
  x: number,
  y: number,
  text: string,
  color: string,
  fontSize: number,
  alpha: number,                       // Linearly decays from 1.0 -> 0.0 over maxLife
  life: number,
  maxLife: number,
  vx: number,
  vy: number,
  isCrit: boolean,
  scale: number,
  strokeColor: string,
  unitId: string | number | null,
  targetId: string | number | null
}
```

#### `TelegraphConfig` & `TelegraphVFX`
```javascript
{
  id?: string,                         // Generated: 'telegraph_<rand>_<timestamp>'
  shape?: 'circle' | 'rectangle' | 'cone' | 'line' | 'corridor' | string, // Default: 'circle'
  type?: string,                       // Defaults to shape
  coverage?: 'arena' | 'caster_lane' | 'left_lane' | 'right_lane' | string,
  coverArena?: boolean,                // Full-arena rectangle override
  coverLane?: boolean | 'left' | 'right' | 'caster', // Full-lane rectangle override
  x?: number,
  y?: number,
  radius?: number,                     // Default: 50
  width?: number,                      // Default: 40 (rectangle) or radius * 2
  height?: number,                     // Default: 150 (rectangle) or radius * 2
  angle?: number,                      // Radians (auto-computed from caster -> target if omitted)
  fov?: number,                        // Cone field-of-view in radians (default: Math.PI / 4)
  color?: string,                      // Default: 'rgba(239, 68, 68, 0.35)'
  strokeColor?: string,                // Default: '#ef4444'
  icon?: string | null,                // Optional icon/glyph rendered in telegraph (alias: symbol)
  symbol?: string | null,              // Mirrored alias for icon
  pulseIcon?: boolean,                 // Enables icon pulsing animation (default: false)
  persistWithoutUnit?: boolean,        // Detaches caster/owner references so telegraph survives caster death (default: false)
  isPermanent?: boolean,               // Pins duration, maxDuration, and life to Infinity until target/source dies or clearAllVFX (default: false)
  followTarget?: boolean,              // Continuously updates x/y to follow target/targetId + offsetX/offsetY (default: false)
  offsetX?: number,                    // Horizontal tracking offset in virtual pixels when followTarget is true (default: 0)
  offsetY?: number,                    // Vertical tracking offset in virtual pixels when followTarget is true (default: 0)
  renderAboveUnits?: boolean,          // Foreground render layer flag; true if layer is 'top' or 'above_units' (default: false)
  layer?: 'ground' | 'top' | 'above_units' | string, // Render layer hint (default: 'top' when renderAboveUnits is true, else 'ground')
  onExpire?: (telegraph, simulationData) => void, // Invoked once when finite telegraph expires naturally by timer (not called on clearAllVFX)
  _onExpireCalled?: boolean,           // Runtime guard flag preventing duplicate onExpire calls (default: false)
  duration?: number,                   // Seconds (min clamped to 0.016, or Infinity for permanent; default: 1.0)
  maxDuration?: number,                // Runtime initialized to duration (Infinity when permanent)
  life?: number,                       // Runtime remaining lifetime in seconds (Infinity when permanent)
  elapsed?: number,                    // Runtime elapsed time (default: 0)
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  caster?: Object | null,              // Aliases: owner, source, unit (nulled when persistWithoutUnit is true)
  owner?: Object | null,
  target?: Object | null,
  casterId?: string | number | null,   // Auto-resolved from casterId/ownerId/sourceId/unitId (nulled when persistWithoutUnit is true)
  ownerId?: string | number | null,
  targetId?: string | number | null
}
```

#### `AbilityBannerConfig` & `AbilityBannerVFX`
```javascript
{
  id?: string,                         // Generated: 'banner_<rand>_<timestamp>'
  x?: number,                          // Defaults to caster.x or 500
  y?: number,                          // Defaults to caster.y - radius - 30 or 100
  hasExplicitPosition?: boolean,
  text?: string,                       // Fallback: abilityName || name || 'ABILITY CAST'
  abilityName?: string,
  icon?: string,                       // Defaults to caster.icon or '⚡'
  alpha?: number,                      // Default: 1.0
  duration?: number,                   // Seconds (min clamped to 0.016, default: 1.5)
  maxDuration?: number,                // Runtime initialized to duration
  life?: number,                       // Runtime remaining lifetime in seconds
  elapsed?: number,                    // Runtime elapsed time (default: 0)
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  unit?: Object | null,
  caster?: Object | null,              // Aliases: unit, owner
  unitId?: string | number | null      // Auto-resolved via EngineUnit.getUnitId(caster)
}
```

#### `ShockwaveConfig` & `ShockwaveVFX`
```javascript
{
  id?: string,                         // Generated: 'shockwave_<rand>_<timestamp>'
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  shape?: 'circle' | 'rectangle',      // Default: 'circle'
  type?: string,                       // Default: 'shockwave'
  x?: number,                          // Default: 0
  y?: number,                          // Default: 0

  // Circular Variant (shape !== 'rectangle')
  radius?: number,                     // Initial radius (default: 10)
  maxRadius?: number,                  // Max radius before removal (default: 100)

  // Rectangular Variant (shape === 'rectangle')
  width?: number,                      // Initial width (default: 40)
  maxWidth?: number,                   // Max width before removal (default: width * 2.5)
  height?: number,                     // Initial height (default: 16)
  maxHeight?: number,                  // Default: height
  angle?: number,                      // Rotation in radians (default: 0)
  fillColor?: string | null,

  // Common Expansion & Fade Properties
  expandSpeed?: number,                // Pixels/sec (auto-derived from max - start / duration if omitted)
  expansionSpeed?: number,             // Mirrored alias for expandSpeed
  color?: string,                      // Default: '#f3d078'
  lineWidth?: number,                  // Default: 2.5
  alpha?: number,                      // Default: 0.85
  maxAlpha?: number,                   // Runtime initialized to alpha
  fadeSpeed?: number,                  // Optional alpha decay per second
  duration?: number,                   // Aliases: lifespan, maxLife (default: 0.35)
  maxLife?: number,                    // Runtime initialized to duration
  life?: number,                       // Runtime remaining lifetime in seconds
  elapsed?: number                     // Runtime elapsed time (default: 0)
}
```

#### `BeamConfig` & `BeamVFX`
```javascript
{
  id?: string,                         // Generated: 'beam_<rand>_<timestamp>'
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  type?: 'laser' | 'lightning' | 'chain' | 'tether' | string,
  caster?: Object | null,              // Aliases: source, owner
  source?: Object | null,
  owner?: Object | null,
  target?: Object | null,
  casterId?: string | number | null,
  sourceId?: string | number | null,
  ownerId?: string | number | null,
  targetId?: string | number | null,
  startX?: number,                     // Alias: fromX (defaults to caster.x or 0)
  startY?: number,                     // Alias: fromY (defaults to caster.y or 0)
  fromX?: number,
  fromY?: number,
  endX?: number,                       // Alias: toX (defaults to target.x or startX)
  endY?: number,                       // Alias: toY (defaults to target.y or startY)
  toX?: number,
  toY?: number,
  color?: string,                      // Default: '#cbd5e1' (chain), '#facc15' (tether), '#38bdf8' (laser)
  width?: number,                      // Default: 4
  alpha?: number,                      // Default: 1.0
  isChain?: boolean,
  isTether?: boolean,
  jitter?: boolean,                    // Enabled automatically when type === 'lightning'
  isPermanent?: boolean,               // Pins duration, maxDuration, and life to Infinity until source/target dies or clearAllVFX (default: false)
  duration?: number,                   // Alias: life (or Infinity for permanent; default: 0.25)
  maxDuration?: number,                // Runtime initialized to duration (Infinity when permanent)
  life?: number,                       // Runtime remaining lifetime in seconds (Infinity when permanent)
  elapsed?: number                     // Runtime elapsed time (default: 0)
}
```

#### `TacticalWaveConfig`, `ParticleConfig` & `DecalConfig`
```javascript
// TacticalWaveConfig (spawnTacticalWave -> state.tacticalWaves & state.waves)
{
  id?: string,                         // Generated: 'wave_<rand>_<timestamp>'
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  x?: number,
  y?: number,
  radius?: number,                     // Default: 15
  maxRadius?: number,                  // Default: 120
  expandSpeed?: number,                // Auto-derived if omitted
  expansionSpeed?: number,             // Mirrored alias for expandSpeed
  color?: string,                      // Default: '#22c55e' (heal/cross) or '#f3d078'
  symbol?: string | null,              // e.g. '+'
  shape?: string,                      // e.g. 'circle' | 'cross'
  duration?: number,                   // Aliases: lifespan, life (default: 0.6)
  maxLife?: number,                    // Runtime initialized to duration
  life?: number,                       // Runtime remaining lifetime in seconds
  elapsed?: number                     // Runtime elapsed time (default: 0)
}

// ParticleConfig (spawnParticle -> state.particles)
{
  id?: string,                         // Generated: 'part_<rand>_<timestamp>'
  active?: boolean,                    // Runtime flag (default: true)
  type?: string,                       // Default: 'particle' (also 'trail', 'impact_burst')
  x?: number,
  y?: number,
  vx?: number,
  vy?: number,
  color?: string,                      // Default: '#f3d078'
  radius?: number,                     // Alias: size (default: 4)
  size?: number,                       // Mirrored alias for radius
  alpha?: number,                      // Default: 1.0
  lifespan?: number,                   // Aliases: maxLife, life (default: 0.5)
  elapsed?: number                     // Runtime elapsed time (default: 0.0)
}

// DecalConfig (spawnDecal -> state.decals)
{
  id?: string,                         // Generated: 'decal_<rand>_<timestamp>'
  active?: boolean,                    // Runtime flag (default: true)
  expired?: boolean,                   // Runtime flag (default: false)
  x?: number,
  y?: number,
  radius?: number,                     // Default: 18
  rotation?: number,                   // Default: random [0, 2 * Math.PI)
  alpha?: number,                      // Default: 0.4
  color?: string,                      // Default: '#1e1b18'
  duration?: number                    // Optional timed lifespan (persistent if omitted)
}
```

---

### 5.4 Subsystem Delegations

| Target Subsystem | Method Called | Trigger Context |
| :--- | :--- | :--- |
| `EngineUnit` | `isUnitInactive(entity)`<br>`isUnitAlive(entity)`<br>`getUnitId(entity)` | Indexing active units, tracking `followTarget` telegraphs, and purging orphaned telegraphs, banners, beams, and unit-bound floating texts in `purgeLingeringEffects`. |
| `EngineArena` | `VIRTUAL_BOUNDS`<br>`normalizeLane(lane)`<br>`getStandardizedLane(caster, arenaWidth)`<br>`getUnitRadius(caster, fallback)` | Resolving arena dimensions, caster lanes for whole-lane telegraphs, and caster radii for banner placement. |