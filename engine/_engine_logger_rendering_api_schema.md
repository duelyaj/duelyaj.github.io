# ==========================================

ENTER THIS TO UPDATE THIS FILE BEFORE CREATING OR UPDATING NEW UNIT MODULES

# !!! WHEN UPDATING THE API AND SCHEMA USE THE FOLLOWING PROMPT !!!!!

* extract the uploaded engine files public API and schemas and store them to \_engine_logger_rendering_api_schema.md

* if the engine file public API and schemas already exist inside \_engine_logger_rendering_api_schema.md then

* just update it instead but if it does not contain any then add it instead

* remember to update the time and date of the engine file added/updated inside \_engine_logger_rendering_api_schema.md

* # Please provide a downloadable updated \_engine_logger_rendering_api_schema.md only

# The Game Engine Files — Public API & Schemas Reference

> **Purpose:** Authoritative API and schema reference extracted from engine subsystem source files. Consult this document before creating or updating unit modules.

### Document Update Log

| Engine File | Exported Symbol | Last Added / Updated | 
| ----- | ----- | ----- | 
| `engine_logger.js` | `EngineLogger` | 2026-11-21  --> 1:32 PM | 
| `engine_movement.js` | `EngineMovement` | 2026-11-26  --> 3:42 PM | 
| `engine_passives.js` | `EnginePassives` | 2026-11-22  --> 1:36 PM | 
| `engine_physics.js` | `EnginePhysics` | 2026-11-26  --> 3:29 PM | 
| `engine_projectile.js` | `EngineProjectile` | 2026-11-23  --> 5:29 AM | 
| `engine_rendering.js` | `EngineRendering` | 2026-11-28  --> 9:31 AM | 

## Table of Contents

1. [EngineLogger (`core/engine_logger.js`)](#1-enginelogger-coreengine_loggerjs)

   * [Public API](#11-public-api)

   * [Schemas & Data Contracts](#12-schemas--data-contracts)

2. [EngineMovement (`engine_movement.js`)](#2-enginemovement-enginemovementjs)

   * [Public API](#21-public-api)

   * [Schemas & Data Contracts](#22-schemas--data-contracts)

3. [EnginePassives (`engine_passives.js`)](#3-enginepassives-engine_passivesjs)

   * [Public API](#31-public-api)

   * [Schemas & Data Contracts](#32-schemas--data-contracts)

4. [EnginePhysics (`engine_physics.js`)](#4-enginephysics-engine_physicsjs)

   * [Public API](#41-public-api)

   * [Schemas & Data Contracts](#42-schemas--data-contracts)

5. [EngineProjectile (`engine_projectile.js`)](#5-engineprojectile-engine_projectilejs)

   * [Public API](#51-public-api)

   * [Schemas & Data Contracts](#52-schemas--data-contracts)

6. [EngineRendering (`engine_rendering.js`)](#6-enginerendering-engine_renderingjs)

   * [Public API](#61-public-api)

   * [Schemas & Data Contracts](#62-schemas--data-contracts)

## 1. EngineLogger (`core/engine_logger.js`)

* **Exported Global / UMD Symbol:** `EngineLogger` (`globalThis.EngineLogger`, `window.EngineLogger`, `self.EngineLogger`, `global.EngineLogger`, `module.exports`, AMD)

* **Subsystem Role:** Sole authority for formatting, round-prefixing, recording, retrieving, and clearing combat and simulation log entries in `battle_logs`.

* **Peer Dependencies:** None (standalone utility module).

### 1.1 Public API

#### `EngineLogger.formatEntry(entry, round = 1)`

Formats a raw combat or simulation log entry with round context and metadata.

* **Parameters:**

  * `entry` (`string | Object`): Raw log message string or structured event object.

  * `round` (`number`, optional, default `1`): Current simulation round number. Normalized via `resolveRound` (preserves `0` and finite numbers/numeric strings; falls back to `1` if `NaN` or non-finite).

* **Returns:** `string | Object`

  * If `entry` is a `string`: Returns `entry` unchanged if it already starts with `'[Round '`; otherwise returns `` `[Round ${resolvedRound}] ${entry}` ``.

  * If `entry` is a non-null, non-array `Object`: Shallow-clones `entry` and sets normalized `round` (preferring `entry.round` if valid) and `timestamp` (`entry.timestamp ?? Date.now()`).

  * For any other type: Returns `entry` unchanged.

#### `EngineLogger.log(stateOrLogs, entry, roundOverride)`

Formats and appends a log entry to `battle_logs` on a simulation state object or directly into a `battle_logs` array.

* **Parameters:**

  * `stateOrLogs` (`Object | Array`): Simulation state object containing `battle_logs` (and optional `round`), or a direct `battle_logs` array.

  * `entry` (`string | Object`): Log message string or structured event object.

  * `roundOverride` (`number`, optional): Explicit round number overriding `state.round`.

* **Returns:** `string | Object | null` — The formatted log entry, or `null` if `entry` is `undefined` or `null`.

* **Safety Guarantees:** Initializes `state.battle_logs = []` if missing on an extensible state object; silently ignores assignment/push errors on frozen, sealed, or read-only objects/arrays.

#### `EngineLogger.getLogs(state)`

Safely retrieves the `battle_logs` array from a simulation state object.

* **Parameters:**

  * `state` (`Object`): Simulation state object.

* **Returns:** `Array<string | Object>` — `state.battle_logs` if it is an array, otherwise `[]`.

#### `EngineLogger.clearLogs(state)`

Clears `battle_logs` in-place for an array or resets `state.battle_logs = []` on a simulation state object.

* **Parameters:**

  * `state` (`Object | Array`): Simulation state object or `battle_logs` array.

* **Returns:** `Array` — The cleared `battle_logs` array (or `[]` if `state` is invalid). Falls back to in-place truncation (`length = 0`) if `state.battle_logs` property reassignment is blocked.

### 1.2 Schemas & Data Contracts

```
/**
 * SimulationState (Logger Slice)
 * Accepted by EngineLogger.log, EngineLogger.getLogs, and EngineLogger.clearLogs.
 */
{
  round: Number,                         // Optional; defaults to 1 if missing/non-finite
  battle_logs: Array<String | LogObject> // Initialized automatically if extensible
}

/**
 * Structured LogObject (Output of EngineLogger.formatEntry when passed an Object)
 */
{
  round: Number,       // Resolved finite round number (preserves 0)
  timestamp: Number,   // Epoch milliseconds (defaults to Date.now())
  ...customFields      // All enumerable properties preserved from input entry
}


```

## 2. EngineMovement (`engine_movement.js`)

* **Exported Global / UMD Symbol:** `EngineMovement` (`globalThis.EngineMovement`, `window.EngineMovement`, `self.EngineMovement`, `global.EngineMovement`, `module.exports`, AMD)

* **Subsystem Role:** Sole authority for voluntary unit navigation, target pathfinding, multi-ray whisker blocker avoidance steering, lateral clearance waypoint / tangent steering (`blockerRadius + unitRadius + 4` until clearing the blocker's Y-plane, tracked via `_avoidanceBlocker`), dual-side clearance scoring with outer-edge flanking bias and outer-wall pinch suppression, sidestep hysteresis commitment timers (`avoidanceSide` / `avoidanceTimer` with anti-reversal boundary enforcement and locked circumferential flank state `_hasLockedFlankSide` / `_lockedFlankSide`), lateral march sub-corridor spreading, circumferential melee flanking approach points, movement speed normalization, movement CC gate checks, attached-unit host synchronization (including lethal `dieWithHost` / `isVisualEffectOnly` host-linked death handling), and forced crowd-control displacement (`Forced Pull/Drag`, `Charm`, `Fear`) in virtual coordinates ($1000 \times 1250$).

* **Peer Subsystems Resolved (via `state`, `state.engines`, global scope, or CommonJS):**

  * `EngineArena`: `VIRTUAL_BOUNDS`, `DEFAULT_UNIT_RADIUS`, `GRID_UNIT_PX`, `normalizeTeam`, `getNormalizedTeam`, `getStandardizedLane`, `isSameLane`, `getLaneBounds`, `getLaneCorridorX`, `getCircumferentialApproachPoint`, `getUnitRadius`, `getDistance`, `getPixelRange`, `isUserSide`, `clampToLane`

  * `EngineUnit`: `isUnitInactive`, `unwrapUnit`, `syncHealth`

  * `EngineCombat`: `getEffectiveSpeed`

  * `EnginePhysics`: `enforceBarricadeConstraints`, `applySeparation`

  * `EngineHazards`: `updateBarricades`

### 2.1 Public API

#### `EngineMovement.isMovementRestricted(unit)`

Evaluates standard voluntary movement execution gates across both `unit` and polymorphic `unit.unit` wrappers.

* **Parameters:**

  * `unit` (`Object`): Target player/combat unit entity.

* **Returns:** `boolean` — `true` if voluntary movement is blocked.

* **Gate Evaluation Order:**

  1. Null/non-object check or inactive check via `EngineUnit.isUnitInactive(unit)` (fallback: `isDead`, `despawned`, `breached`, `hasReachedZone`).

  2. Host-attached unit check (`isAttached === true`, `attachedTo`, or `attachedTarget` on `unit` or `unit.unit`): attached units remain bound to their host ally and do not march or pursue independently.

  3. Active wave-drag forced pull check (`unit.forcedPull.isWaveDrag` or `unit.unit.forcedPull.isWaveDrag`).

  4. Composite flags: `isMoveRestricted`, `isHardCC`, `isIncapacitated`, `isControlRestricted`.

  5. Hard CC restraints: `isStunned`, `isFrozen`, `isSleeping`, `isSlept`, `isAsleep`, `isCharmed`, `isFeared`.

  6. Soft CC restraints: `isRooted`.

  7. Active action locks: `isCasting`, `isChanneling`, `actionLocked`, `isActionLocked`, or `isCastRestricted` while casting/channeling.

#### `EngineMovement.calculateEffectiveSpeed(unit)`

Resolves `baseMovespeed` and `movespeedMult` and computes effective movement velocity.

* **Parameters:**

  * `unit` (`Object`): Target unit entity.

* **Returns:** `number` — Effective movement velocity in virtual space units per second (clamped $\ge 0$).

* **Resolution Order:**

  * `baseMovespeed`: `unit.main_stats.movespeed` $\rightarrow$ `unit.movespeed` $\rightarrow$ `unit.unit.main_stats.movespeed` $\rightarrow$ `unit.unit.movespeed` $\rightarrow$ `100`.

  * `movespeedMult`: `unit.main_stats.movespeedMult` $\rightarrow$ `unit.movespeedMult` $\rightarrow$ `unit.unit.main_stats.movespeedMult` $\rightarrow$ `unit.unit.movespeedMult` $\rightarrow$ `1.0`.

  * Delegates to `EngineCombat.getEffectiveSpeed(baseMovespeed, movespeedMult)` (fallback: `baseMovespeed * movespeedMult`).

#### `EngineMovement.getNavigatedTargetAngle(unit, targetX, targetY, allies = [], obstacles = [])`

Calculates directional navigation angle toward `(targetX, targetY)` using a 5-ray whisker fan, stationary/combat-engaged blocker detection with lateral clearance waypoint / tangent steering, dual-side clearance scoring with outer-edge flanking weight and outer-wall pinch suppression, locked circumferential flank enforcement, and per-unit sidestep hysteresis commitment timers.

* **Parameters:**

  * `unit` (`Object`): Navigating unit entity.

  * `targetX` (`number`): Destination X coordinate.

  * `targetY` (`number`): Destination Y coordinate.

  * `allies` (`Array<Object>`, optional, default `[]`): Same-lane allies for collision avoidance.

  * `obstacles` (`Array<Object>`, optional, default `[]`): Same-lane circular obstacles or barricade wall segments (`startX`/`endX` or `x1`/`x2`).

* **Returns:** `number` — Direct or adjusted navigation angle $\theta$ in radians.

* **Steering & Avoidance Pipeline:**

  1. Excludes non-colliding entities (`isAttached`, `attachedTo`, `attachedTarget`, `isVisualEffectOnly`, `isUnaffectedByEffects`, `isExiled`, `isSuspended`, `isHidden`) and team-passable barricades.

  2. Casts a 5-ray whisker fan at offsets $[0, -\pi/8, +\pi/8, -\pi/4, +\pi/4]$ around direct heading $\theta$ out to `unitRadius * 2.5` (extended to `unitRadius * 3.5` with $1.5\times$ priority weight for stationary or combat-engaged allies). Identifies the closest stationary/combat-engaged ally intersecting the center ray (`centerEngagedBlocker`), tracks whether any stationary/engaged ally remains within `unitRadius * 2.5` of the forward corridor (`hasForwardBlockerWithinHysteresisRange`), and detects whether an intervening stationary/engaged blocker between `unit` and `(targetX, targetY)` pinches the outer-wall gap below `unitRadius * 3.0` (`isOuterFlankPinchedByBlocker`).

  3. **Lateral Clearance Waypoint / Tangent Steering for Engaged/Stationary Blockers:** If `centerEngagedBlocker` is detected on the center ray (or an active `_avoidanceBlocker` remains tracked while `avoidanceTimer > 0`):
     * Checks whether `unit` has cleared the blocker's Y-plane (`Math.abs(unit.y - targetY) <= Math.abs(blockerY - targetY)`). Once cleared, clears `_avoidanceBlocker` (and resets `avoidanceSide`/`avoidanceTimer` unless `_hasLockedFlankSide` is active) and returns direct $\theta$.
     * Otherwise commits a lateral X offset (`-1` or `+1` via `resolveLateralWaypointSideX`, prioritizing `_lockedFlankSide`, active `avoidanceSide`, inner corridor if outer gap `< unitRadius * 3.0`, or open outer flank), stores `_avoidanceBlocker = trackedBlocker` and `avoidanceTimer = 0.42`s across `unit` and `unit.unit`, and steers directly toward the lane-clamped lateral clearance waypoint `(clampedWaypointX, blockerY)` where `rawWaypointX = blockerX + committedSideX * (blockerRadius + unitRadius + 4)`.

  4. **Locked Circumferential Flank & Fast Path:** If `_hasLockedFlankSide === true` with non-zero `_lockedFlankSide`, synchronizes `avoidanceSide` to `_lockedFlankSide` (re-arming `avoidanceTimer = 0.42`s if the center ray is obstructed or a stationary/engaged blocker is in the forward corridor). Returns direct $\theta$ immediately when the center ray has no blocker overlap (`centerBlockerWeight <= 1e-4`) AND either no active sidestep hysteresis commitment exists or no stationary/combat-engaged ally remains within `unitRadius * 2.5` of the forward path (resetting `avoidanceSide = 0` and `avoidanceTimer = 0`). If an active hysteresis commitment exists while a stationary/engaged blocker remains in the forward corridor, locks `avoidanceSide` and steers along the committed sidestep candidate rather than snapping prematurely back to $\theta$.

  5. **Dual-Side Clearance, Anti-Reversal Hysteresis & Pinch Suppression Scoring:** Evaluates candidate offsets $[\pm \pi/6, \pm \pi/3, \pm \pi/2]$ plus the open-weight blended whisker angle at probe distance `unitRadius * 2.5` against lane boundary walls, the midline trap zone ($1.25 \cdot \text{unitRadius}$ from `midX`), outer-edge flanking corridor space ($1.45\times$ outer flank weight vs $0.75\times$ inner corridor weight when open, inverted to $0.55\times$ outer vs $1.15\times$ inner with a `-95` outer-turn penalty and `+32` inner-turn bonus when `isOuterFlankPinchedByBlocker` is true, plus a pinch guard within $0.35 \cdot \text{unitRadius}$ of the outer wall), blocker density, angular deviation, and active sidestep commitment (`+60` bonus when `_hasLockedFlankSide` is active, `+28` otherwise, `-220` opposite-side penalty, and hard candidate filtering preventing reversal to `-avoidanceSide` while `avoidanceTimer > 0` unless `committedSide` directly breaches a hard lane/arena boundary within $0.35 \cdot \text{unitRadius}$). Commits `avoidanceSide` (`-1` or `+1`) and `avoidanceTimer = 0.42`s across `unit` and `unit.unit` when sidestepping triggers.

#### `EngineMovement.getNavigatedTarget(unit, targetX, targetY, dt, allies = [], obstacles = [])`

Ticks per-unit sidestep hysteresis (`avoidanceTimer`, clearing `_avoidanceBlocker` on expiry) and calculates the per-frame spatial displacement vector toward target coordinates using pathfinding and blocker sidestepping.

* **Parameters:**

  * `unit` (`Object`): Navigating unit entity.

  * `targetX` (`number`): Target destination X coordinate.

  * `targetY` (`number`): Target destination Y coordinate.

  * `dt` (`number`): Frame delta time in seconds.

  * `allies` (`Array<Object>`, optional, default `[]`): Same-lane allies for blocker avoidance.

  * `obstacles` (`Array<Object>`, optional, default `[]`): Same-lane obstacles.

* **Returns:** `{ dx: number, dy: number, theta: number }` — Spatial step displacement vector and heading angle in radians. Snaps directly to `(targetX, targetY)` if remaining distance $\le \text{effectiveSpeed} \cdot dt$.

#### `EngineMovement.applyForcedCCMovement(unit, dt)`

Applies forced crowd-control displacement vectors and synchronizes `unit.position`, `unit.unit`, and `unit.unit.position` coordinates.

* **Parameters:**

  * `unit` (`Object`): Target unit entity under CC.

  * `dt` (`number`): Frame delta time in seconds.

* **Returns:** `boolean` — `true` if forced CC movement was applied.

* **Resolution & Precedence Rules:**
  0. **Visual-Effect-Only / Effect-Immune Guard:** If `isVisualEffectOnly === true` or `isUnaffectedByEffects === true` on `unit` or `unit.unit` (e.g., an attached Seraph), clears any stale `forcedPull`, `forcedMoveTarget`, and `forcedMoveDirection` references across both layers and returns `false`.

  1. **Forced Pull / Drag (`unit.forcedPull` or `unit.unit.forcedPull`):**

     * **Wave-Drag Lock (`pull.isWaveDrag === true`):** If `unit` becomes inactive (`EngineUnit.isUnitInactive(unit)`), clears `forcedPull` and returns `false`. While active, because `EngineHazards.updateLaneWaves` already translates caught units by the wave's exact per-frame `waveDeltaY`, `applyForcedCCMovement` does **not** double-translate `unit.x` or `unit.y`; instead it decrements `pull.remainingDuration` by `dt`, synchronizes wrapped positions, and returns `true` as a crowd-control lock.

     * **Point / Entity Pull:** Displaces unit directly toward active `pull.target`, static `(pull.targetX, pull.targetY)`, or active `pull.caster` at `pull.speed` (default `650`), stopping cleanly at `stopDistance` ($\ge 0$, snapping directly to `(destX, destY)` when `stopDistance === 0`) without overwriting `facingAngle`. Executes even while stunned, frozen, sleeping, or rooted. Clears `forcedPull` upon missing/inactive target, expiry, or arrival unless `pull.keepAliveUntilCleared === true`.

  2. **Hard Action Lock Gate:** If `isStunned`, `isFrozen`, `isSleeping`, `isSlept`, `isAsleep`, or `isRooted` is active, halts and returns `false` (preventing Charm/Fear movement).

  3. **Charm (`isCharmed`, `forcedMoveTarget`, `charmSource`, `charmCaster`, `charmCasterX/Y`):** Moves unit toward caster coordinates at `calculateEffectiveSpeed(unit)` (clamping without overshoot) and updates `facingAngle`.

  4. **Fear (`isFeared`, `forcedMoveDirection`, `fearSource`, `fearSourceX/Y`):** Moves unit directly away from fear source at `calculateEffectiveSpeed(unit)` (falls back to default lane march angle $-\pi/2$ for user side or $+\pi/2$ for enemy side at zero distance) and updates `facingAngle`.

#### `EngineMovement.updateUnitMovement(unit, target, dt, allies = [], obstacles = [], arenaWidth, arenaHeight, barricades = [])`

Main movement controller for an individual unit. Evaluates forced CC, voluntary movement gates, circumferential melee flanking approach points (when $\ge 2$ same-team, same-lane melee allies pursue the same target via `EngineArena.getCircumferentialApproachPoint` with outer-half ring fallback at radius $r_{\text{attacker}} + r_{\text{target}} + 5$; for `slotIndex >= 1`, aligns and locks `_hasLockedFlankSide` / `_lockedFlankSide` and `avoidanceSide` toward the circumferential approach point so whisker steering reinforces the flank without oscillating, clearing the lock and `_avoidanceBlocker` when within stopping distance, switching targets, or falling back to damage zone march), target range stopping distances, lateral march sub-corridor spreading (`25%`, `50%`, `75%` lane corridors via `EngineArena.getLaneCorridorX`) during enemy damage zone advancement, one-way barricade constraints (`EnginePhysics.enforceBarricadeConstraints`), and lane clamping (`EngineArena.clampToLane`).

* **Parameters:**

  * `unit` (`Object`): Target unit entity.

  * `target` (`Object`, optional): Target enemy or point entity with `{ x, y }` (falls back to `unit.activeTarget || unit.target || unit.currentTarget`).

  * `dt` (`number`): Delta time in seconds.

  * `allies` (`Array<Object>`, optional, default `[]`): Same-lane allies for blocker avoidance, melee flanking coordination, and march sub-corridor spreading.

  * `obstacles` (`Array<Object>`, optional, default `[]`): Same-lane obstacles.

  * `arenaWidth` (`number`, optional): Virtual arena width (defaults to `EngineArena.VIRTUAL_BOUNDS.WIDTH`).

  * `arenaHeight` (`number`, optional): Virtual arena height (defaults to `EngineArena.VIRTUAL_BOUNDS.HEIGHT`).

  * `barricades` (`Array<Object>`, optional, default `[]`): Active one-way barricade walls.

* **Returns:** `void`

#### `EngineMovement.updateMovement(stateOrUnits, dt, arenaConfig = {})`

Master simulation movement tick entry point.

* **Parameters:**

  * `stateOrUnits` (`Object | Array<Object>`): Master simulation state object (`state.entities` or `state.units`) OR an array of active unit entities.

  * `dt` (`number`): Frame delta time step in seconds.

  * `arenaConfig` (`Object`, optional, default `{}`): Arena layout configuration (used for `arenaConfig.barricades` when called with a raw unit array).

* **Returns:** `void`

* **Execution Pipeline:**

  1. Updates and retrieves active barricades via `EngineHazards.updateBarricades(state, frameDt)`.

  2. Records `unit._preMoveY = unit.y` for all active units.

  3. Runs `updateUnitMovement` per active unit with filtered same-team, same-lane allies.

  4. Delegates overlapping unit repulsion to `EnginePhysics.applySeparation(units, width, height)`.

  5. Re-enforces `EnginePhysics.enforceBarricadeConstraints` and `EngineArena.clampToLane` post-separation when barricades are active.

  6. Synchronizes attached units (`syncAttachedUnits`) to their host ally's post-movement and post-separation lane, offset coordinates (`hostX + 22, hostY - 24`, clamped to the host's lane), and `facingAngle`. If the host ally is missing, dead, or inactive:

     * **Lethal / visual-effect-only attachments (`dieWithHost === true` or `isVisualEffectOnly === true`):** Clears attachment/untargetable/invulnerable/overlay flags, restores `_guardianGraceState.{originalScale, originalZIndex, originalRenderAboveHost}`, expires `haloTelegraph` / `tetherBeam` VFX, syncs health to `0` (`EngineUnit.syncHealth`), marks `isDead = true`, and pushes a `'unit_death'` event to `state.events` (guarded by `_deathEventEmitted`).

     * **Non-lethal attachments:** Immediately detaches alive, clears attachment/untargetable/movement flags, restores `_guardianGraceState.originalScale`, expires `haloTelegraph` / `tetherBeam` VFX, and clamps to lane.

### 2.2 Schemas & Data Contracts

```
/**
 * UnitEntity (Movement & Crowd-Control Schema)
 * Supports flat entities as well as polymorphic `{ unit: InnerUnit, ... }` wrappers.
 */
{
  x: Number,                          // Virtual arena X coordinate [0..1000]
  y: Number,                          // Virtual arena Y coordinate [0..1250]
  position: { x: Number, y: Number }, // Optional position sub-object synced alongside x, y
  facingAngle: Number,                // Heading angle in radians
  _preMoveY: Number,                  // Internal pre-frame Y snapshot for barricade checks
  unit: Object,                       // Optional inner wrapped unit entity

  // Whisker Steering, Lateral Clearance Waypoint, Hysteresis & Locked Circumferential Flank State
  avoidanceSide: Number,              // Committed lateral sidestep direction (-1 | 0 | 1)
  avoidanceTimer: Number,             // Remaining sidestep hysteresis timer in seconds (default 0.42s)
  _avoidanceBlocker: Object | null,   // Tracked stationary/engaged blocker entity for lateral clearance waypoint steering
  _hasLockedFlankSide: Boolean,       // True when circumferential melee flanking locks avoidanceSide
  _lockedFlankSide: Number,           // Locked circumferential flanking direction (-1 | 0 | 1)
  attackCooldown: Number,             // > 0 identifies combat-engaged blocker for extended lookahead
  isAttacking: Boolean,               // True identifies combat-engaged blocker for extended lookahead

  // Stats & Targeting
  main_stats: {
    movespeed: Number,                // Base speed (default 100)
    movespeedMult: Number,            // Speed multiplier (default 1.0)
    attack_range: Number,             // Attack range in grid units (default 1; <= 1 enables melee flanking)
    attack_target_allowed: String     // e.g., 'enemy_damage_zone'
  },
  movespeed: Number,                  // Root-level fallback for base speed
  movespeedMult: Number,              // Root-level fallback for speed multiplier
  attack_range: Number,               // Root-level fallback for grid attack range
  attack_target_allowed: String,      // Root-level fallback for targeting mode
  activeTarget: Object,               // Primary target entity (aliases: target, currentTarget)

  // Host Attachment & Effect-Immunity State (e.g., Guardian Grace / Seraph)
  isAttached: Boolean,                // True when bound to a host ally (blocks voluntary movement)
  attachedTo: Object | null,          // Host ally entity reference
  attachedTarget: Object | null,      // Host ally entity alias
  attachedAllyId: String | Number | null,
  dieWithHost: Boolean,               // When true, attached unit dies alongside host if host dies/despawns
  isVisualEffectOnly: Boolean,        // When true, ignores forced CC and dies alongside host if host dies
  isUnaffectedByEffects: Boolean,     // When true, ignores forced CC and clears stale CC vectors
  isExiled: Boolean,                  // Excluded as physical collision blocker during whisker avoidance
  isSuspended: Boolean,               // Excluded as physical collision blocker during whisker avoidance
  isHidden: Boolean,                  // Excluded as physical collision blocker during whisker avoidance
  isUntargetable: Boolean,
  untargetable: Boolean,
  isInvulnerable: Boolean,
  invulnerable: Boolean,
  zIndex: Number,                     // Optional render Z-order restored on host-linked death
  renderAboveHost: Boolean,           // Optional host-overlay flag restored on host-linked death
  _seraphHostDeathHandled: Boolean,   // Internal guard flag set on host-linked death
  _deathEventEmitted: Boolean,        // Internal guard flag preventing duplicate unit_death events
  _guardianGraceState: {              // Optional attachment runtime state cleared/restored on detach/death
    active: Boolean,
    detached: Boolean,
    originalScale: Number,
    originalZIndex: Number,
    originalRenderAboveHost: Boolean,
    haloTelegraph: Object | null,
    tetherBeam: Object | null
  },

  // Vitality & Despawn Flags
  isDead: Boolean,
  despawned: Boolean,
  breached: Boolean,
  hasReachedZone: Boolean,

  // Voluntary Movement & CC Lock Flags
  isMoveRestricted: Boolean,
  isHardCC: Boolean,
  isIncapacitated: Boolean,
  isControlRestricted: Boolean,
  isStunned: Boolean,
  isFrozen: Boolean,
  isSleeping: Boolean,
  isSlept: Boolean,
  isAsleep: Boolean,
  isCharmed: Boolean,
  isFeared: Boolean,
  isRooted: Boolean,
  isCasting: Boolean,
  isChanneling: Boolean,
  actionLocked: Boolean,
  isActionLocked: Boolean,
  isCastRestricted: Boolean,

  // Forced CC Sources & Vectors
  forcedPull: ForcedPullSchema | null,
  forcedMoveTarget: { x: Number, y: Number },    // Charm source entity/point
  charmSource: { x: Number, y: Number },         // Charm source alias
  charmCaster: { x: Number, y: Number },         // Charm source alias
  charmCasterX: Number,
  charmCasterY: Number,
  forcedMoveDirection: { x: Number, y: Number }, // Fear source entity/point
  fearSource: { x: Number, y: Number },          // Fear source alias
  fearSourceX: Number,
  fearSourceY: Number
}

/**
 * ForcedPullSchema (unit.forcedPull)
 */
{
  target: Object,                 // Optional destination entity with { x, y }
  caster: Object,                 // Optional fallback destination entity with { x, y }
  targetX: Number,                // Optional static destination X
  targetY: Number,                // Optional static destination Y
  remainingDuration: Number,      // Optional remaining pull duration in seconds
  duration: Number,               // Optional fallback pull duration in seconds
  stopDistance: Number,           // Optional stop buffer (>= 0; defaults to r_unit + r_target + 4)
  speed: Number,                  // Pull velocity in units/sec (defaults to 650)
  isWaveDrag: Boolean,            // When true, restricts voluntary movement and ticks remainingDuration without double-translating coordinates (EngineHazards.updateLaneWaves handles translation)
  keepAliveUntilCleared: Boolean  // Optional flag keeping pull active after reaching stopDistance until cleared
}

/**
 * StepVector (Return type of EngineMovement.getNavigatedTarget)
 */
{
  dx: Number,    // X displacement for the frame
  dy: Number,    // Y displacement for the frame
  theta: Number  // Navigation angle in radians
}

/**
 * SimulationState (Movement Slice accepted by EngineMovement.updateMovement)
 */
{
  entities: Array<UnitEntity>, // Primary unit list (alias: units)
  units: Array<UnitEntity>,
  barricades: Array<Object>,   // Active one-way barricade objects
  events: Array<Object>,       // Optional event queue receiving 'unit_death' on lethal host-attachment death
  arenaConfig: Object,         // Optional arena config (aliases: arena, config)
  engines: Object              // Optional subsystem registry map
}


```

## 3. EnginePassives (`engine_passives.js`)

* **Exported Global / UMD Symbol:** `EnginePassives` (`globalThis.EnginePassives`, `window.EnginePassives`, `self.EnginePassives`, `global.EnginePassives`, `module.exports`, AMD)

* **Subsystem Role:** Sole authority for evaluating passive ability activation conditions (`'always-on'`, `'hp_below_threshold'`, `'enemy_in_range'`, `'allies_nearby'`, `'on_take_damage'`, `'out_of_combat'`, `'on_kill'`, `'on_death'`, custom functions), managing per-unit runtime passive state (`unit.passiveState`), activating newly satisfied passives, running `onUpdate`/`maintain` ticks, synchronizing position-tracking passive zones/auras/telegraphs to owner coordinates, triggering one-time `'on_death'` passives and deactivating active passives on battle death (`triggerOnDeathPassives`), deactivating expired/invalidated passives (including status dispels via `EngineStatus.dispel`), and resolving lane-locked passive mitigation rules (such as Fortress Bulwark).

* **Peer Subsystems Resolved (via `simulationState.engines`, `simulationState`, or global scope):**

  * `EngineUnit`: `unwrapUnit`, `getUnitId`, `isUnitInactive`, `getHealthCurrent`, `getHealthMax`

  * `EngineAbilities`: `resolveConfig`, `buildExecutionContext`

  * `EngineArena`: `getNormalizedTeam`, `isSameLane`, `getPixelRange`, `getUnitRadius`, `getDistance`

  * `EngineTargeting`: `isTargetable`

  * `EngineStatus`: `dispel`, `updateControlFlags`, `recalculateStatModifiers`

  * `EngineAudio`: `playSpatialSFX`, `triggerEvent`

  * `EngineVFX`: `createTelegraph`, `createBanner`, `spawnFloatingText`

### 3.1 Public API

#### `EnginePassives.evaluatePassiveCondition(caster, abilityDef, mergedConfig, simulationState, passiveState, dt = 0.016)`

Evaluates whether a passive ability's activation condition is currently satisfied for `caster`.

* **Parameters:**

  * `caster` (`Object`): Casting unit entity.

  * `abilityDef` (`Object`): Raw or merged ability definition.

  * `mergedConfig` (`Object`, optional): Fully merged configuration parameters (falls back to `EngineAbilities.resolveConfig`).

  * `simulationState` (`Object`): Master battle simulation context state.

  * `passiveState` (`Object`): Runtime state tracking dictionary (`unit.passiveState[abilityId]`) for this passive ability.

  * `dt` (`number`, optional, default `0.016`): Frame delta time step in seconds.

* **Returns:** `boolean` — `true` if the passive activation condition is currently satisfied; `false` if `caster` is null, condition fails, or `caster` is inactive (except for `'on_death'`, which evaluates on battle death before the inactive check).

* **Supported Condition Schemas (`condition`, `conditionType`, `trigger`, `passiveCondition`, case- and delimiter-normalized):**

  * `'always-on'` (`'always'`): Always returns `true` while `caster` is active.

  * `'hp_below_threshold'` (`'hpThreshold'`, `'low_hp'`, `'health_below_threshold'`): Returns `true` when `maxHP > 0 && (curHP / maxHP) <= threshold` (default `threshold = 0.30`).

  * `'enemy_in_range'` (`'enemies_in_range'`, `'enemy_nearby'`): Scans same-lane active opposing units within `rangePx` (converts grid ranges $\le 15$ via `EngineArena.getPixelRange`, preserves pixel ranges $> 15$, and checks `dist <= rangePx + targetRadius || dist <= rangePx`). Respects stealth detection (`canTargetStealth`, `detectsStealth`, `EngineTargeting.isTargetable`).

  * `'allies_nearby'` (`'ally_nearby'`, `'allies_in_range'`): Counts same-lane active allied units (excluding self) within `radiusPx` (`dist <= radiusPx + targetRadius || dist <= radiusPx`) and returns `true` when `allyCount >= minAllies` (default `1`).

  * `'on_take_damage'` (`'take_damage'`, `'on_damage'`, `'damage_taken'`): Triggers when `caster.damageFlashTimer > 0` or `simulationState.events` contains a damage event (`'basic_attack'`, `'critical_hit'`, `'execution_strike'`, `'stage_breach'`, `'unit_damage'`, `'damage_taken'`) targeting `caster`. Sets `passiveState.triggerTimer = duration` (default `1.0`s) and counts down by `dt`.

  * `'out_of_combat'` (`'ooc'`): Tracks `caster._timeSinceCombat` (initialized to `reqTime`, default `5.0`s). Resets to `0` on combat events (`'basic_attack'`, `'critical_hit'`, `'execution_strike'`, `'stage_breach'`, `'ranged_attack'`, `'ability_cast'`) involving `caster`; otherwise increments by `dt` and returns `caster._timeSinceCombat >= reqTime`.

  * `'on_kill'` (`'kill'`): Triggers when `simulationState.events` contains a `'unit_death'` event where `attacker`, `killer`, or `source` matches `caster`. Sets `passiveState.triggerTimer = duration` (default `3.0`s) and counts down by `dt`.

  * `'on_death'` (`'death'`): Returns `true` when `caster` died in battle (`isDead === true` or explicit `health_current <= 0`, and not `despawned`, `breached`, or `hasReachedZone`) and `!passiveState._deathTriggered`.

  * Custom function `cfg.condition(caster, simulationState, passiveState, mergedConfig)`: Invoked safely inside `try/catch`, returning coerced boolean (`false` on error).

#### `EnginePassives.triggerOnDeathPassives(unit, simulationState)`

Triggers one-time `'on_death'` / `'death'` passives and deactivates active passives on a unit that died in battle (`isDead === true` or explicit `health_current <= 0`, and not `despawned`, `breached`, or `hasReachedZone`).

* **Parameters:**

  * `unit` (`Object`): Dead unit entity or polymorphic wrapper.

  * `simulationState` (`Object`): Master battle simulation state.

* **Returns:** `number` — Total count of `'on_death'` passives triggered plus active passives deactivated (`0` if `unit` is invalid, has no passives, or exited via despawn/breach/zone arrival rather than battle death).

* **Execution Pipeline:**

  1. Verifies battle death (`didUnitDieInBattle`) and synchronizes `passiveState` across polymorphic `unit` / `unit.unit` wrappers.

  2. **Pass 1 (`'on_death'` execution):** Iterates passive abilities with normalized condition `'on_death'` where `!pState._deathTriggered`. Sets `pState._deathTriggered = true`, builds `executionContext` via `EngineAbilities.buildExecutionContext`, invokes `abilityDef.execute(...)` and `abilityDef.onActivate(...)`, attaches any returned zone/aura to `pState`, and emits activation audio/`'ability_cast'` event.

  3. **Pass 2 (Active passive teardown):** Iterates any remaining active passives (`pState.active === true`) and calls `deactivatePassive(...)` so always-on passives with `onDeactivate` / `onRemove` death hooks run immediately.

#### `EnginePassives.deactivatePassive(caster, abilityId, abilityDef, mergedConfig, simulationState, passiveState)`

Deactivates an active passive ability (or flushes pending `'on_death'` execution if `caster` died in battle with an un-triggered `'on_death'` passive), runs lifecycle teardown hooks, marks owned zones/auras/telegraphs expired, and dispels passive-applied status effects.

* **Parameters:**

  * `caster` (`Object`): Passive owner unit entity.

  * `abilityId` (`string`): Passive ability ID key.

  * `abilityDef` (`Object`): Ability definition object.

  * `mergedConfig` (`Object`, optional): Resolved merged passive config (falls back to `EngineAbilities.resolveConfig` if omitted).

  * `simulationState` (`Object`): Master battle simulation context state.

  * `passiveState` (`Object`): Runtime state tracking dictionary for this passive ability.

* **Returns:** `void`

* **Teardown & Cleanup Pipeline:**

  1. If `passiveState` holds a pending `'on_death'` passive for a battle-dead `caster`, executes it once before deactivation. Returns immediately if `!passiveState || (!passiveState.active && !isPendingOnDeath)`.

  2. Sets `passiveState.active = false` and `passiveState.triggerTimer = 0`.

  3. Invokes `abilityDef.onDeactivate(caster, simulationState, passiveState, resolvedConfig, executionContext)` or fallback `abilityDef.onRemove(caster, simulationState, passiveState, resolvedConfig, executionContext)`.

  4. Marks `passiveState.{zone, aura, telegraph}`, matching caster references (`fortressBulwark`, `passiveZone`, `aura`, `zone`), and matching entries in `simulationState.{telegraphs, groundHazards, hazards, auras}` with `expired = true`, `isDead = true`, `active = false`. Nulls `passiveState.{zone, aura, telegraph}`.

  5. Removes passive-sourced status effects (`passive_${abilityId}`, `passive_${abilityId}_${casterId}`, `fortress_bulwark_buff`, or matching `abilityId` + caster source) from `passiveState.appliedBuffs` targets and sweeps all simulation entities using `EngineStatus.dispel(targetUnit, predicate, simulationState)` (with inline fallback updating control flags and stat modifiers).

#### `EnginePassives.updatePassives(simulationState, dt = 0.016)`

Master per-frame tick entry point for all unit passive abilities.

* **Parameters:**

  * `simulationState` (`Object | Array<Object>`): Master battle simulation state (`simulationState.entities` or `simulationState.units`) or a direct array of unit entities.

  * `dt` (`number`, optional, default `0.016`): Frame delta time in seconds.

* **Returns:** `void`

* **Execution Pipeline:**

  1. Iterates entities and inspects `unit.ability || unit.abilities` for definitions where `type === 'passive'` or `isPassive === true`.

  2. If `isUnitInactive(unit, simulationState)` is true: invokes `triggerOnDeathPassives(unit, simulationState)` when the unit died in battle, deactivates any remaining active passives on that unit via `deactivatePassive`, and skips further evaluation.

  3. Evaluates `evaluatePassiveCondition(...)`:

     * **On newly satisfied (`!pState.active`):** Checks optional `abilityDef.canCast(unit, null, simulationState, activationOptions, mergedConfig)`. Sets `pState.active = true`, builds `executionContext` via `EngineAbilities.buildExecutionContext`, executes `abilityDef.execute(...)` and `abilityDef.onActivate(...)`, stores returned object in `pState.zone` (and `pState.aura` if `isAura`), plays spatial SFX via `EngineAudio` (unless explicitly muted with `null`, `false`, or `""`), and pushes an `'ability_cast'` event to `simulationState.events`.

     * **While active (`pState.active`):** Syncs coordinates of owned zones/auras/telegraphs to `(unit.x, unit.y)` and invokes `abilityDef.onUpdate(...)` or `abilityDef.maintain(...)`.

     * **When condition becomes false while `pState.active`:** Calls `deactivatePassive(...)`.

#### `EnginePassives.getPassiveFortressBulwarkData(target, simulationState)`

Evaluates passive Fortress Bulwark mitigation (such as Castellan's Fortress Bulwark aura) for a target unit while strictly enforcing lane locking (`EngineArena.isSameLane`) and preventing double-counting of modifiers already aggregated onto `target` by `EngineStatus.recalculateStatModifiers`.

* **Parameters:**

  * `target` (`Object`): Target unit entity or polymorphic wrapper.

  * `simulationState` (`Object`, optional): Active battle simulation context (falls back to global `simulationState`).

* **Returns:** `{ bonusArmor: number, defenseMult: number, damageTakenMult: number, isProtected: boolean }`

  * Returns neutral multipliers (`bonusArmor: 0`, `defenseMult: 1.0`, `damageTakenMult: 1.0`, `isProtected: true`) when `target.activeModifiers` or pre-aggregated stat fields are already present from `EngineStatus.recalculateStatModifiers`.

  * Otherwise aggregates active same-lane `fortress_bulwark_buff` status effects or scans same-team, same-lane living Castellan entities (`name === 'Castellan'`, `id === '013'`, `unitId === '013'`, `ability.fortress_bulwark`, `fortressBulwark`, or `_fortressBulwarkTelegraph`) within `radius` (default `175`px; defaults: `bonusArmor: 30`, `defenseMult: 1.30`, `damageReduction: 0.50` $\rightarrow$ `damageTakenMult: 0.50`).

### 3.2 Schemas & Data Contracts

```
/**
 * PassiveAbilityDefinition
 * Defined inside unit.ability[abilityId] or unit.abilities[abilityId].
 */
{
  type: 'passive',                        // Or isPassive: true
  isPassive: Boolean,
  condition: String | Object | Function,  // 'always-on' | 'hp_below_threshold' | 'enemy_in_range' |
                                          // 'allies_nearby' | 'on_take_damage' | 'out_of_combat' |
                                          // 'on_kill' | 'on_death' | { type, threshold, radius, minAllies, outOfCombatTime } | fn
  threshold: Number,                      // Optional HP ratio threshold for 'hp_below_threshold' (default 0.30)
  castRange: Number,                      // Optional range (grid units <= 15 or px > 15; aliases: range, radius)
  minAllies: Number,                      // Optional minimum ally count for 'allies_nearby' (default 1)
  duration: Number,                       // Optional active window in seconds for 'on_take_damage' (1.0s) / 'on_kill' (3.0s)
  outOfCombatTime: Number,                // Optional OOC threshold in seconds for 'out_of_combat' (default 5.0s)
  canTargetStealth: Boolean,              // Optional stealth detection override for 'enemy_in_range'
  soundEffect: String | null | false,     // Optional SFX key on activation; null/false/"" suppresses audio
  volume: Number,                         // Optional SFX volume multiplier (default 1.0)
  defaultConfig: Object,                  // Optional base defaults (alias: defaults)
  configOverride: Object,                 // Optional runtime overrides

  // Optional Lifecycle Hooks
  canCast: Function,                      // (unit, null, simulationState, activationOptions, mergedConfig) => Boolean | { canCast }
  execute: Function,                      // (unit, null, simulationState, executionContext, mergedConfig) => ZoneOrAuraObject | null
  onActivate: Function,                   // (unit, simulationState, passiveState, mergedConfig, executionContext) => ZoneOrAuraObject | void
  onUpdate: Function,                     // (unit, simulationState, passiveState, mergedConfig) => void (alias: maintain)
  onDeactivate: Function                  // (unit, simulationState, passiveState, mergedConfig, executionContext) => void (alias: onRemove)
}

/**
 * PassiveRuntimeState (unit.passiveState[abilityId])
 */
{
  active: Boolean,                        // Whether the passive is currently active
  appliedBuffs: Array<Object>,            // Applied buff entries ({ target, statusId, id } or target unit refs) dispelled on deactivation
  triggerTimer: Number,                   // Countdown timer in seconds for event-triggered passives
  zone: Object | null,                    // Owned spatial zone/telegraph object synced to (unit.x, unit.y)
  aura: Object | null,                    // Owned aura object synced to (unit.x, unit.y)
  telegraph: Object | null,               // Optional telegraph reference cleaned up on deactivation
  _deathTriggered: Boolean                // True once a one-time 'on_death' passive has fired for this unit
}

/**
 * FortressBulwarkMitigationData
 * Return contract of EnginePassives.getPassiveFortressBulwarkData(target, simulationState).
 */
{
  bonusArmor: Number,                     // Additional flat armor (0 if already aggregated onto target)
  defenseMult: Number,                    // Multiplicative defense factor (1.0 if already aggregated onto target)
  damageTakenMult: Number,                // Multiplicative incoming damage factor (1.0 if already aggregated onto target)
  isProtected: Boolean                    // True if target is within an active same-lane Fortress Bulwark aura/buff
}

/**
 * SimulationState (Passives Slice)
 */
{
  entities: Array<Object>,                // Primary unit list (alias: units)
  units: Array<Object>,
  events: Array<Object>,                  // Frame combat/death/cast events inspected by event conditions & appended on cast
  telegraphs: Array<Object>,              // Optional telegraph zones synced/expired on passive lifecycle
  groundHazards: Array<Object>,           // Optional ground hazard zones synced/expired on passive lifecycle
  hazards: Array<Object>,                 // Optional hazard zones synced/expired on passive lifecycle
  auras: Array<Object>,                   // Optional aura zones synced/expired on passive lifecycle
  engines: Object                         // Optional subsystem registry map
}


```

## 4. EnginePhysics (`engine_physics.js`)

* **Exported Global / UMD Symbol:** `EnginePhysics` (`globalThis.EnginePhysics`, `window.EnginePhysics`, `self.EnginePhysics`, `global.EnginePhysics`, `module.exports`, AMD)

* **Subsystem Role:** Sole authority for spatial collision resolution, repulsive entity separation (with asymmetric master/pulling-caster immobility protection, strictly asymmetric $0\% / 100\%$ pure lateral tangential sliding for rear same-lane allies behind combat-engaged frontline allies with automatic inward tangent redirect when the outer corridor is pinched, melee reach-preserving opposing separation, midline trap-zone lateral biasing, and host-attached unit exclusion), midline ($x = 500$) soft barrier repulsion, and one-way physical barricade wall collision clamping in virtual coordinates ($1000 \times 1250$).

* **Peer Subsystems Resolved (via global scope):**

  * `EngineUnit`: `unwrapUnit`, `getUnitId`, `isUnitInactive`

  * `EngineArena`: `VIRTUAL_BOUNDS`, `DEFAULT_UNIT_RADIUS`, `normalizeTeam`, `getNormalizedTeam`, `getStandardizedLane`, `getUnitRadius`, `clampToLane`

  * `EngineCombat`: `getEffectiveSpeed`

### 4.1 Public API

#### `EnginePhysics.isMasterOrCaster(unit, otherUnit)`

Determines whether `unit` qualifies as a master or casting entity relative to `otherUnit`.

* **Parameters:**

  * `unit` (`Object`): Entity to inspect.

  * `otherUnit` (`Object`, optional): Optional second entity to check direct ownership relations (`masterRef`, `master`, `masterId`, `summonerId`).

* **Returns:** `boolean` — `true` if `otherUnit` directly references `unit` as master/summoner, `unit` has `isMaster`/`isCaster`/`isCasting`/`isChanneling` flags, or `unit` is a non-minion while `otherUnit` is a minion/summon.

#### `EnginePhysics.isMinionOrSummon(unit, otherUnit)`

Determines whether `unit` qualifies as a minion or summoned entity relative to `otherUnit`.

* **Parameters:**

  * `unit` (`Object`): Entity to inspect.

  * `otherUnit` (`Object`, optional): Optional second entity to check direct ownership relations (`masterRef`, `master`, `masterId`, `summonerId`).

* **Returns:** `boolean` — `true` if `unit` directly references `otherUnit` as master/summoner or carries `isMinion`/`isSummoned`/`isSummon` flags.

#### `EnginePhysics.applySeparation(units, arenaWidth = 1000, arenaHeight = 1250)`

Resolves overlapping between same-lane allies and opposing units in melee range ($d < r_A + r_B$) using a single-pass accumulated offset buffer to prevent order-dependent loop bias.

* **Parameters:**

  * `units` (`Array<Object>`): List of active unit entities in battle.

  * `arenaWidth` (`number`, optional, default `1000`): Arena width for lane filtering, midline calculation ($\text{width} / 2$), and lane clamping.

  * `arenaHeight` (`number`, optional, default `1250`): Arena height for vertical bounds clamping.

* **Returns:** `void`

* **Physics & Resolution Rules:**

  1. Skips inactive entities (`EngineUnit.isUnitInactive`) and host-attached units (`isAttached === true`, `attachedTo != null`, or `attachedTarget != null` across root, `unit.unit`, or unwrapped entity, plus attachment pairs `isAttachmentPair`) so attached units ride their host ally without midline nudges, without pushing their host ally apart, and without exerting repulsive forces on surrounding units.

  2. Applies midline ($x = 500$) soft barrier repulsion within trap boundary $\text{midX} \pm 1.25 \cdot r_A$: pushes `-(2.5 + penetration * 0.35)` px for left-lane units exceeding $\text{midX} - 1.25 \cdot r_A$, and `+(2.5 + penetration * 0.35)` px for right-lane units below $\text{midX} + 1.25 \cdot r_A$.

  3. Filters same-team pairs strictly within the same lane (`laneA === laneB`), while opposing teams collide regardless of lane tag.

  4. **Opposing-Team Melee Reach Preservation:** For opposing-team pairs (`!isSameTeamPair`), only activates separation on genuine inner collision overlap ($d < \max(0, r_A + r_B - 1.0)$) and caps separation displacement at $\max(0, (r_A + r_B + 1.0) - d)$ so secondary melee flankers touching at $r_A + r_B$ are never pushed past `EngineCombat`'s melee `effectiveReach` ($r_A + r_B + 5$).

  5. Uses deterministic golden-angle / $\pi/3$ fallback normal vectors when $d < 10^{-6}$ to prevent `NaN` singularities.

  6. **Asymmetric Caster/Master Immobility:** If one unit is a master/caster relative to a minion/summon, OR is actively pulling the other via `forcedPull` (`pull.target`, `pull.caster`, `pull.targetId`, `pull.casterId`), the anchor unit takes $0\%$ displacement and the minion/pulled target takes $100\%$ of the separation vector.

  7. **Same-Team, Same-Lane Asymmetric Engaged-Frontline Flanking & Tangential Sliding:** For same-team, same-lane pairs, identifies the front vs. rear unit along the team's forward axis (`'user'` advances toward `-Y`, `'enemy'` toward `+Y`, ties broken via forward heading projection) and checks if the frontline ally is stationary/combat-engaged (`attackCooldown > 0` or `isAttacking === true`):

     * **Asymmetric Engaged-Frontline Separation (`frontIsEngaged`):** When a rear unit collides with a stationary/combat-engaged frontline ally, separation becomes strictly asymmetric ($0\%$ displacement on the frontline ally, $100\%$ lateral tangential displacement on the rear unit). If the rear unit's effective speed is positive (`effectiveSpeed > 0`, resolving movement-restriction/CC/casting flags and `movespeed * movespeedMult` via `EngineCombat.getEffectiveSpeed`), selects the unit tangent strictly perpendicular ($\pm 90^\circ$) to `(fwdX, fwdY)`:
       - Forces the inward tangent toward `midX` and syncs `avoidanceSide` across `unit` and `unit.unit` when the frontline ally pinches the outer corridor (`frontOuterClearance < 3.0 * rearRadius` or `frontOuterClearance < rearRadius + frontRadius + 24`).
       - Otherwise honors `rearUnit.avoidanceSide` if non-zero and clear (`tangentClearance >= rearRadius`), biases toward the open outer wall (`outerWallX`) when clear, or falls back to the side with greater horizontal lane clearance inside `[laneMinX, laneMaxX]`.
       - Projects $100\%$ of `fullSeparationMag` strictly along the chosen perpendicular tangent vector with zero backward component along `-facingAngle` (`radialBackwardPush = 0`), allowing rear melee units to slide cleanly around the engaged frontline tank's circumference without vibrating behind them.

     * **Standard Non-Engaged Same-Team Separation (`!frontIsEngaged`):** Splits displacement $50\% / 50\%$, projects $70\%$ (`TANGENTIAL_SLIDE_SHARE = 0.70`) of any opposing radial repulsion onto the lateral tangent biased toward the outer arena wall (unless outer wall clearance is tight, $< \max(0.75 \cdot r, 24)$, or an inward `avoidanceSide` hint applies with wider midline clearance), and flips inward lateral ally repulsion outward inside or near the midline trap zone ($\text{midX} \pm 1.25 \cdot r$, or applies a $0.35 \cdot \text{fullSeparationMag}$ outward nudge when lateral push is near zero).

  8. Applies accumulated offsets in a single pass (skipping inactive and attached units), clamps each entity via `EngineArena.clampToLane(u, width, height)`, and synchronizes wrapped `unit.unit.{x, y}` coordinates.

#### `EnginePhysics.enforceBarricadeConstraints(unit, prevY, barricades, arenaWidth = 1000, arenaHeight = 1250)`

Enforces one-way physical wall collision constraints for active barricades.

* **Parameters:**

  * `unit` (`Object`): Unit entity to constrain.

  * `prevY` (`number`): Vertical Y coordinate prior to frame displacement.

  * `barricades` (`Array<Object>`): List of active barricade wall objects.

  * `arenaWidth` (`number`, optional, default `1000`): Arena virtual width.

  * `arenaHeight` (`number`, optional, default `1250`): Arena virtual height.

* **Returns:** `void`

* **Constraint Rules:**

  1. Ignores inactive units and inactive/expired/dead/zero-duration barricades.

  2. **Same-Team Pass-Through:** Units whose normalized team matches `b.passableByTeam || b.ownerTeam || b.team` pass through freely in either direction.

  3. **Horizontal Span Overlap Check:** Verifies $[\text{unitX} - \text{unitRadius}, \text{unitX} + \text{unitRadius}]$ overlaps $[\text{spanMinX}, \text{spanMaxX}]$ (derived from `startX`/`endX`, `x1`/`x2`, or `b.lane`).

  4. **Opposing-Team Hard Block:** Using $\text{halfThickness} = (b.\text{thickness} || 24) \cdot 0.5$, clamps $\text{unit.y} \le b.y - \text{halfThickness} - \text{unitRadius}$ when approaching from above ($\text{prevY} \le b.y$) or $\text{unit.y} \ge b.y + \text{halfThickness} + \text{unitRadius}$ when approaching from below ($\text{prevY} > b.y$), and synchronizes wrapped `unit.unit` coordinates.

#### `EnginePhysics.checkCircleOverlap(x1, y1, r1, x2, y2, r2)`

Evaluates whether two circles overlap or touch in 2D virtual space.

* **Parameters:**

  * `x1` (`number`): Center X coordinate of the first circle.

  * `y1` (`number`): Center Y coordinate of the first circle.

  * `r1` (`number`): Radius of the first circle.

  * `x2` (`number`): Center X coordinate of the second circle.

  * `y2` (`number`): Center Y coordinate of the second circle.

  * `r2` (`number`): Radius of the second circle.

* **Returns:** `boolean` — `true` if all inputs are finite numbers and $\sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2} \le \max(0, r_1) + \max(0, r_2)$.

### 4.2 Schemas & Data Contracts

```
/**
 * UnitEntity (Physics, Separation & Barricade Schema)
 * Supports flat entities as well as polymorphic `{ unit: InnerUnit, ... }` wrappers.
 */
{
  x: Number,                          // Virtual arena X coordinate [0..1000]
  y: Number,                          // Virtual arena Y coordinate [0..1250]
  facingAngle: Number,                // Optional heading angle in radians used for perpendicular tangential ally sliding
  avoidanceSide: Number,              // Lateral steering hint (-1 | 0 | 1); synced across unit and unit.unit when forced inward during outer-corridor pinch
  team: String,                       // Normalized team ('user' | 'enemy'; alias: side)
  lane: String,                       // Lane identifier ('left' | 'right' | '1' | '2')
  unit: Object,                       // Optional inner wrapped unit entity

  // Combat Engagement & Effective Speed Metadata (used for asymmetric 0% / 100% rear-ally flanking slide)
  attackCooldown: Number,             // > 0 marks frontline ally as stationary/combat-engaged
  isAttacking: Boolean,               // True marks frontline ally as stationary/combat-engaged
  main_stats: {
    movespeed: Number,                // Base speed (root fallback: unit.movespeed)
    movespeedMult: Number             // Speed multiplier (root fallback: unit.movespeedMult)
  },
  movespeed: Number,
  movespeedMult: Number,

  // Movement Restriction & Hard-CC Flags (effectiveSpeed evaluates to 0 when any is true)
  isMoveRestricted: Boolean,
  isRooted: Boolean,
  isStunned: Boolean,
  isFrozen: Boolean,
  isSleeping: Boolean,
  isSlept: Boolean,
  isAsleep: Boolean,
  isHardCC: Boolean,
  isIncapacitated: Boolean,
  isCasting: Boolean,
  isChanneling: Boolean,

  // Collision Geometry
  model_config: {
    radius: Number,                   // Base collision radius (default 55)
    scale: Number                     // Visual/collision scale multiplier (default 1.0)
  },
  radius: Number,                     // Root-level fallback radius
  scale: Number,                      // Root-level fallback scale

  // Host Attachment Exclusion Metadata (skipped during separation & midline nudges)
  isAttached: Boolean,
  attachedTo: Object | null,
  attachedTarget: Object | null,

  // Master / Caster / Summon Anchoring Metadata
  isMaster: Boolean,
  isCaster: Boolean,
  isMinion: Boolean,
  isSummoned: Boolean,
  isSummon: Boolean,
  masterRef: Object,                  // Direct reference to owning master entity (alias: master)
  masterId: String | Number,          // Canonical ID of owning master (alias: summonerId)
  forcedPull: {                       // Active forced pull binding (grants caster 0% separation displacement)
    target: Object,
    caster: Object,
    targetId: String | Number,
    casterId: String | Number
  },

  // Vitality & Despawn Flags
  isDead: Boolean,
  despawned: Boolean,
  breached: Boolean,
  hasReachedZone: Boolean
}

/**
 * BarricadeWallSchema
 * Accepted inside the `barricades` array passed to EnginePhysics.enforceBarricadeConstraints.
 */
{
  y: Number,                          // Vertical center Y position of the horizontal barricade
  startX: Number,                     // Horizontal span start X (alias: x1; inferred from `lane` if omitted)
  endX: Number,                       // Horizontal span end X (alias: x2; inferred from `lane` if omitted)
  lane: String,                       // Optional lane fallback ('left' | 'right') when startX/endX are omitted
  thickness: Number,                  // Wall thickness in virtual pixels (default 24)
  passableByTeam: String,             // Team allowed free pass-through (aliases: ownerTeam, team)
  active: Boolean,                    // Wall skipped if false
  expired: Boolean,                   // Wall skipped if true
  isDead: Boolean,                    // Wall skipped if true
  duration: Number,                   // Wall skipped if <= 0 (alias: life)
  life: Number
}


```

## 5. EngineProjectile (`engine_projectile.js`)

* **Exported Global / UMD Symbol:** `EngineProjectile` (`globalThis.EngineProjectile`, `window.EngineProjectile`, `self.EngineProjectile`, `global.EngineProjectile`, `module.exports`, AMD)

* **Subsystem Role:** Sole authority for projectile instantiation (`spawnProjectile`, `spawnClusterSubProjectiles`), trajectory kinematics (`linear`, `homing`, `lobbed`, `piercing`, `orbital`), Euclidean collision hit detection (ignoring visual-effect-only, effect-immune, or untargetable entities), and impact payload dispatch (`direct`, `ricochet`, `cluster`, `aoe_hazard`, stage breach / damage zone impact).

* **Peer Subsystems Resolved (via `state`, `state.engines`, or global scope):**

  * `EngineArena`: `VIRTUAL_BOUNDS`, `getNormalizedTeam`, `normalizeTeam`, `isSameTeam`, `normalizeLane`, `getStandardizedLane`, `isSameLane`, `getUnitRadius`

  * `EngineUnit`: `isUnitAlive`, `isUnitInactive`, `getUnitId`

  * `EngineTargeting`: `isTargetable`, `findRicochetTarget`, `findClosestEnemyInLane`

  * `EngineCombat`: `calculateAndApplyDamage`

  * `EngineHazards`: `createGroundHazard`

  * `EngineVFX`: `spawnImpactVisualEffects`, `spawnFloatingText`, `emitTrailParticle`

### 5.1 Public API

#### `EngineProjectile.spawnProjectile(source, target, spec = {}, state = null)`

Instantiates a projectile with origin coordinates, initial velocity vector, team/lane normalization, visual/ribbon styling, `sfxKey` metadata, trajectory profile, and impact behavior, optionally registering it into `state.projectiles`.

* **Parameters:**

  * `source` (`Object | null`): Attacker unit entity (`x`, `y`, `team`/`side`, `lane`, `projectile`, `main_stats.attack_damage` / `attack_damage`).

  * `target` (`Object | Array<number> | null`): Target unit entity, point object (`{ x, y }` or `{ position: { x, y } }`), `[x, y]` coordinate tuple, or `null` (falls back to `spec.targetX`, `spec.targetY`).

  * `spec` (`Object`, optional, default `{}`): Projectile configuration parameters (see `ProjectileSpec` schema below).

  * `state` (`Object | null`, optional, default `null`): Battle simulation state object; if provided, initializes `state.projectiles = []` if missing/non-array and pushes the new projectile.

* **Returns:** `Object` — Instantiated `ProjectileEntity` object.

#### `EngineProjectile.spawnClusterSubProjectiles(proj, state)`

Spawns radial or fan-spread sub-projectiles upon a `cluster` projectile impact.

* **Parameters:**

  * `proj` (`Object`): Parent projectile instance (`x`, `y`, `angle`, `speed`, `damage`, `clusterCount` default `5`, `clusterSpread` default `2 * Math.PI / 5`, `team`, `lane`, visual styling, `sfxKey`/`soundEffect`).

  * `state` (`Object`): Battle simulation state object to register spawned sub-projectiles.

* **Returns:** `void`

* **Behavior:** Emits `clusterCount` linear/direct sub-projectiles across either a full $360^\circ$ circle (`arc >= Math.PI * 1.9`) or a symmetric fan arc centered on `proj.angle`, each dealing `Math.max(1, Math.round(proj.damage * 0.5))` damage at `proj.speed * 0.8` with `maxLifespan: 1.5`.

#### `EngineProjectile.resolveImpact(proj, hitUnit, state)`

Dispatches impact payloads when a projectile collides with a unit, reaches a damage zone, or completes a `lobbed` arc.

* **Parameters:**

  * `proj` (`Object`): Active projectile instance (no-op if `!proj || proj.isDead`).

  * `hitUnit` (`Object | null`): Unit entity impacted by collision, or `null` (e.g., damage zone breach or lobbed ground impact with no unit hit).

  * `state` (`Object`): Battle simulation state object.

* **Returns:** `void`

* **Impact Dispatch Rules:**

  1. **Visual-Effect-Only / Untargetable Guard:** For non-breach impacts, if `hitUnit` is a unit entity marked `isVisualEffectOnly`, `isUnaffectedByEffects`, `isUntargetable`, or `untargetable` (on `hitUnit` or `hitUnit.unit`), returns immediately without applying impact.

  2. **Stage Breach / Damage Zone (`isStageBreach`, `isDamageZoneTarget`, or `hitUnit === null && targetZoneY != null`):** Normalizes `user_max_life`/`enemy_max_life` if finite, deducts `stageDamage ?? damage` from `state.enemy_life` (`state.enemy.current_life`) when `team === 'user'` or `state.user_life` (`state.user.current_life`) when `team === 'enemy'`, pushes a `'stage_breach'` event to `state.events`, renders floating damage text (`'-' + breachDamage` in `#ff4d4d`) via `EngineVFX.spawnFloatingText` (or `state.addFloatingText`), runs `proj.onImpact(hitUnit, state)` if defined, triggers `EngineVFX.spawnImpactVisualEffects(state, proj, null)`, and sets `proj.isDead = true`.

  3. **Standard Impact:** Triggers `EngineVFX.spawnImpactVisualEffects(state, proj, hitUnit)` and invokes `proj.onImpact(hitUnit, state)` if defined (suppressing default `EngineCombat.calculateAndApplyDamage` when a custom `onImpact` callback is provided). Then branches on `proj.behavior`:

     * `'direct'` (and `default`): Applies damage to `hitUnit`, emits `'projectile_impact'` with `sfxKey`, and sets `proj.isDead = true`.

     * `'ricochet'`: Applies damage to `hitUnit`, emits `'projectile_impact'`, and records canonical string unit ID in `proj._hitUnitIds`. While `proj.bounceCount > 0`, decrements `bounceCount` and finds an unhit, hittable (`!isVisualEffectOnly && !isUnaffectedByEffects && !isUntargetable && !untargetable`), targetable (`EngineTargeting.isTargetable`), same-lane opposing target within `ricochetRadius` (default `200`) via `EngineTargeting.findRicochetTarget` (falling back to local Euclidean scan). Retargets `proj` toward the secondary target, resets `lobbed` flight timers if applicable, and emits `'projectile_bounce'`; otherwise sets `proj.isDead = true`.

     * `'cluster'`: Applies damage to `hitUnit`, emits `'projectile_impact'`, calls `this.spawnClusterSubProjectiles(proj, state)`, and sets `proj.isDead = true`.

     * `'aoe_hazard'`: Applies damage to `hitUnit`, emits `'projectile_impact'`, spawns a ground pool via `EngineHazards.createGroundHazard(state, hazardSpec)`, and sets `proj.isDead = true`.

#### `EngineProjectile.updateProjectiles(state, dt = 0.016)`

Master per-frame projectile tick advancing kinematics, recording ribbon trail snapshots, emitting distance-interpolated trail particles, performing Euclidean collision detection, and pruning dead projectiles.

* **Parameters:**

  * `state` (`Object`): Battle simulation state object containing `projectiles` and `units`/`entities`.

  * `dt` (`number`, optional, default `0.016`): Frame delta time in seconds.

* **Returns:** `void`

* **Execution Pipeline:**

  1. Records `prevX`, `prevY` and appends `{ x, y, renderX, renderY, z }` snapshots to `proj.trailHistory` (capped at `ribbonLength`, default `12`).

  2. Advances `proj.lifespan`; sets `proj.isDead = true` when `lifespan >= maxLifespan`.

  3. Updates coordinates per `proj.profile`:

     * `'linear'` / `'piercing'` / `default`: `x += vx * dt`, `y += vy * dt`, `shadowX = renderX = x`, `shadowY = renderY = y`, `z = 0`.

     * `'homing'`: Validates `proj.target` (alive, hittable, opposing team, same lane, targetable via `EngineTargeting.isTargetable`); reacquires closest hittable enemy in lane via `EngineTargeting.findClosestEnemyInLane(state, proj, proj._hitUnitIds)` if invalid, then steers velocity toward `target.{x, y}`.

     * `'lobbed'`: Advances `progress = Math.min(1, elapsedTime / flightTime)` (`flightTime >= 0.05`), linearly interpolates ground shadow `(shadowX, shadowY)`, and computes parabolic elevation $z = \text{maxHeight} \cdot 4 p (1 - p)$ (`renderX = shadowX`, `renderY = shadowY - z`).

     * `'orbital'`: Despawns if unit `anchor` becomes inactive (`EngineUnit.isUnitInactive`); otherwise orbits `anchor.{x, y}` at `orbitalRadius` with angular velocity `omega` (default $2\pi$ rad/s) and sets `angle = orbitalAngle + Math.PI / 2`.

  4. Emits interpolated trail particles via `EngineVFX.emitTrailParticle(state, proj, trailX, trailY)` spaced at `Math.max(4, radius * 0.75)`.

  5. Checks damage zone arrival (`targetZoneY`: `y <= targetZoneY` for `'user'`, `y >= targetZoneY` for `'enemy'`, or distance $\le r + 15$) and arena boundary exit (`[-50, arenaW + 50] x [-50, arenaH + 50]`).

  6. Executes Euclidean collision checks ($\text{dist} \le r_{\text{proj}} + r_{\text{unit}}$), skipping any unit marked `isVisualEffectOnly`, `isUnaffectedByEffects`, `isUntargetable`, or `untargetable` (on `unit` or `unit.unit`):

     * `'lobbed'` evaluates upon `progress >= 1.0` (selecting closest colliding hittable enemy, falling back to `proj.target` if alive & hittable or closest hittable same-lane enemy within `60`px landing radius, then calling `resolveImpact` even when `hitTarget` is `null`).

     * `'piercing'` hits each unique enemy once (tracked via `proj._hitUnitIds`), decrements `pierceCount`, and triggers `cluster` or `aoe_hazard` effects per hit until `pierceCount <= 0`.

     * All other profiles delegate immediately to `this.resolveImpact(proj, unit, state)`.

  7. Filters out dead projectiles (`state.projectiles = state.projectiles.filter(p => !p.isDead)`).

### 5.2 Schemas & Data Contracts

```
/**
 * ProjectileSpec
 * Configuration object accepted by EngineProjectile.spawnProjectile(source, target, spec, state).
 */
{
  id: String,                      // Optional explicit projectile ID
  x: Number,                       // Optional spawn X (defaults to source.x || 0)
  y: Number,                       // Optional spawn Y (defaults to source.y || 0)
  targetX: Number,                 // Optional fallback target X when `target` is null
  targetY: Number,                 // Optional fallback target Y when `target` is null
  angle: Number,                   // Optional initial angle in radians when origin == target
  team: String,                    // Optional team override ('user' | 'enemy'; alias: side)
  lane: String,                    // Optional lane override ('Left Lane' | 'Right Lane')

  // Kinematics & Trajectory Profile
  profile: String,                 // 'linear' | 'homing' | 'lobbed' | 'piercing' | 'orbital' (default 'linear')
  speed: Number,                   // Speed in virtual px/sec (default source.projectile.speed || 400)
  maxLifespan: Number,             // Maximum lifetime in seconds (default 5.0)
  flightTime: Number,              // Lobbed flight duration in seconds (default max(0.2, dist / speed), clamped >= 0.05)
  maxHeight: Number,               // Lobbed peak Z arc height in px (default 80)
  anchor: Object,                  // Orbital center unit or { x, y } point (defaults to source)
  orbitalRadius: Number,           // Orbital radius in px (default radius || 60)
  omega: Number,                   // Orbital angular velocity in rad/sec (default 2 * Math.PI)
  initialAngle: Number,            // Orbital starting angle in radians (alias: orbitalAngle)

  // Impact Behavior & Payload
  behavior: String,                // 'direct' | 'ricochet' | 'cluster' | 'aoe_hazard' (default 'direct')
  damage: Number,                  // Base damage (defaults to source.main_stats.attack_damage || 10)
  onImpact: Function,              // Optional callback (hitUnit, state) => void (overrides default damage)
  pierceCount: Number,             // Max hits for 'piercing' profile (default 1)
  bounceCount: Number,             // Max bounces for 'ricochet' behavior (default 3)
  ricochetRadius: Number,          // Max bounce search radius in px (default 200)
  clusterCount: Number,            // Sub-projectile count for 'cluster' behavior (default 5)
  clusterSpread: Number,           // Sub-projectile arc in radians (default 2 * Math.PI / 5)
  aoeRadius: Number,               // Ground pool radius for 'aoe_hazard' (default 60)
  hazardDuration: Number,          // Ground pool duration in seconds (default 2.0)
  hazardTickInterval: Number,      // Ground pool tick interval in seconds (default 0.5)
  damagePerTick: Number,           // Optional per-tick damage for 'aoe_hazard'
  hazardParams: Object,            // Optional nested hazard configuration overrides
  _hitUnitIds: Array<String>,      // Optional pre-populated canonical unit IDs to ignore

  // Stage Breach / Damage Zone Targeting
  isStageBreach: Boolean,
  stageDamage: Number,
  isDamageZoneTarget: Boolean,
  targetZoneY: Number,

  // Visuals, Ribbon Trail & Audio
  radius: Number,                  // Collision radius in px (default 6)
  size: Number,                    // Render glyph size in px (default 8)
  color: String,                   // Primary color hex/CSS (default '#f59e0b')
  trailColor: String,              // Particle/simple trail color (default '#fbbf24')
  particleColor: String,           // Impact particle color (default '#f59e0b')
  symbol: String,                  // Render glyph/emoji
  hasRibbon: Boolean,              // Enables tapered ribbon trail rendering
  trailType: String,               // 'ribbon' | 'particles'
  ribbonColor: String,             // Ribbon gradient color (default '#dc2626')
  ribbonWidth: Number,             // Ribbon head width in px (default radius * 1.1)
  ribbonLength: Number,            // Max trailHistory sample count (default 12)
  sfxKey: String                   // Audio key attached to impact/bounce events (alias: soundEffect)
}

/**
 * ProjectileEntity
 * Runtime projectile instance created by spawnProjectile and stored in state.projectiles.
 */
{
  id: String,
  source: Object | null,
  sourceId: String | null,
  target: Object | null,
  targetId: String | null,
  team: String,                    // Normalized 'user' | 'enemy'
  lane: String,                    // Normalized 'Left Lane' | 'Right Lane'
  sfxKey: String | undefined,
  isStageBreach: Boolean,
  stageDamage: Number,
  isDamageZoneTarget: Boolean,
  targetZoneY: Number | null,
  x: Number,
  y: Number,
  prevX: Number,
  prevY: Number,
  originX: Number,
  originY: Number,
  targetX: Number,
  targetY: Number,
  vx: Number,
  vy: Number,
  speed: Number,
  angle: Number,
  damage: Number,
  color: String,
  trailColor: String,
  particleColor: String,
  symbol: String,
  radius: Number,
  size: Number,
  profile: String,
  behavior: String,
  onImpact: Function | null,
  pierceCount: Number,
  bounceCount: Number,
  ricochetRadius: Number,
  clusterCount: Number,
  clusterSpread: Number,
  aoeRadius: Number,
  hazardDuration: Number,
  hazardTickInterval: Number,
  damagePerTick: Number | undefined,
  hazardParams: Object | null,
  lifespan: Number,
  maxLifespan: Number,
  _hitUnitIds: Array<String>,
  isDead: Boolean,
  flightTime: Number,
  elapsedTime: Number,
  progress: Number,
  maxHeight: Number,
  shadowX: Number,
  shadowY: Number,
  renderX: Number,
  renderY: Number,
  z: Number,
  hasRibbon: Boolean,
  trailType: String,
  ribbonColor: String,
  ribbonWidth: Number,
  ribbonLength: Number,
  trailHistory: Array<{ x: Number, y: Number, renderX: Number, renderY: Number, z: Number }>,
  anchor: Object,
  orbitalRadius: Number,
  omega: Number,
  orbitalAngle: Number
}

/**
 * SimulationState (Projectile Slice)
 */
{
  projectiles: Array<ProjectileEntity>, // Initialized automatically by spawnProjectile if missing
  units: Array<Object>,                 // Primary unit list (alias: entities; units with isVisualEffectOnly, isUnaffectedByEffects, isUntargetable, or untargetable are ignored by collision/impacts)
  entities: Array<Object>,
  events: Array<Object>,                // Receives 'projectile_impact', 'projectile_bounce', and 'stage_breach' events
  arena: { width: Number, height: Number }, // Optional dimensions (aliases: arenaWidth, arenaHeight; default 1000x1250)
  user_life: Number,                    // Decremented on enemy stage breach (synced to state.user.current_life)
  enemy_life: Number,                   // Decremented on user stage breach (synced to state.enemy.current_life)
  user_max_life: Number,                // Optional max life normalized & synced to state.user.max_life on breach
  enemy_max_life: Number,               // Optional max life normalized & synced to state.enemy.max_life on breach
  user: { current_life: Number, max_life: Number },
  enemy: { current_life: Number, max_life: Number },
  addFloatingText: Function,            // Optional fallback floating text handler when EngineVFX.spawnFloatingText is absent
  engines: Object                       // Optional subsystem registry map
}


```

## 6. EngineRendering (`engine_rendering.js`)

* **Exported Global / UMD Symbol:** `EngineRendering` (`globalThis.EngineRendering`, `window.EngineRendering`, `module.exports`)

* **Subsystem Role:** Sole authority for Canvas 2D 7-layer battle rendering, DPR-aware virtual-to-screen coordinate scaling ($1000 \times 1250$ virtual arena), canonical entity deduplication and painter's depth sorting (prioritizing host-overlay units `isAttached` / `renderAboveHost`, explicit `zIndex`, direct parent-child attachment order, and ascending `y`), Unicode/emoji safe glyph fallback rendering, ground/foreground telegraph and weather layering, and unit/VFX/HUD visual overlays (health bars, damage/charge bars, status badges, attachment tethers/halos, and banners).

* **Peer Subsystems Resolved (via `globalThis`):**

  * `EngineArena`: `VIRTUAL_BOUNDS`, `getNormalizedTeam`, `isUserSide`, `getUnitRadius`

  * `EngineUnit`: `unwrapUnit`, `getUnitId`

  * `EngineVFX`: `getTextPool`

### 6.1 Public API

#### Lifecycle, Viewport & Entity Helpers

* **`EngineRendering.init()`**

  * **Parameters:** None.

  * **Returns:** `void` — Initialization lifecycle hook.

* **`EngineRendering.setViewportMetrics(metrics)`**

  * **Parameters:** `metrics` (`{ cssWidth?: number, cssHeight?: number, dpr?: number }`): Canvas CSS dimensions and device pixel ratio (ignores non-positive or non-finite values; defaults: `800 x 1000`, `dpr: 1`).

  * **Returns:** `void`

* **`EngineRendering.clearCanvas(ctxOrCanvas)`**

  * **Parameters:** `ctxOrCanvas` (`CanvasRenderingContext2D | HTMLCanvasElement`): Target 2D rendering context or `<canvas>` element.

  * **Returns:** `void` — Resets the canvas transform to identity (`setTransform(1, 0, 0, 1, 0, 0)`) and clears the full physical pixel buffer (`clearRect(0, 0, clearWidth, clearHeight)`).

* **`EngineRendering.getNormalizedEntities(simulationData)`**

  * **Parameters:** `simulationData` (`Object`): Simulation state containing `entities` or `units`.

  * **Returns:** `Array<Object>` — Deduplicated, unwrapped (`EngineUnit.unwrapUnit`) living unit entities sorted for painter's depth ordering:

    1. Host-overlay entities (`isAttached === true` or `renderAboveHost === true`) render above standard units.

    2. Explicit numeric `zIndex` ascending (default `0`).

    3. Direct attachment child-over-host tie-breaker (`isAttachedToHost`).

    4. Ascending `y` coordinate.

* **`EngineRendering.extractUnitIcon(entity)`**

  * **Parameters:** `entity` (`Object`): Unit entity.

  * **Returns:** `string` — `entity?.icon || '⚔️'`.

#### Master Rendering Entry Point & 7-Layer Pipeline

* **`EngineRendering.renderAllLayers(arg1, arg2)`**

  * **Parameters:**

    * Signature A: `(ctxOrCanvas, simulationData)` where `ctxOrCanvas` is a `CanvasRenderingContext2D` or `<canvas>` element.

    * Signature B: `(simulationData)` where `simulationData.ctx` or `simulationData.canvas` supplies the rendering context.

  * **Returns:** `void`

  * **Pipeline:** Reconciles viewport CSS dimensions against physical canvas pixel size (`canvas.width / dpr`, `canvas.height / dpr` when diverging), resets canvas transform, clears the full physical canvas, applies `ctx.scale(dpr, dpr)` and a viewport clip rect `[0, 0, renderWidth, renderHeight]`, normalizes and depth-sorts entities via `getNormalizedEntities`, computes `(scaleX, scaleY, uniformScale)`, and executes `renderLayer1` through `renderLayer7` sequentially inside `ctx.save()` / `ctx.restore()`.

* **`EngineRendering.renderLayer1(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 1 (Ground Decals & Shadows):** Draws `simulationData.decals`, unit ground shadow ellipses (hidden for enemy stealthed units, `hasShadow === false`, or `isVisualEffectOnly === true`), and ground shadow ellipses for lobbed/elevated (`z > 0` or `shadowX !== undefined`) projectiles.

* **`EngineRendering.renderLayer2(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 2 (Tactical Waves, Unit Ground Auras, Ground Hazards & Lane Waves):** Draws deduplicated `tacticalWaves`/`waves`, pulsing dashed unit ground auras (`auraColor`, `isCommandAura`, or `status.layerFilter === 'ground'`), deduplicated `hazards`/`groundHazards`, and `simulationData.laneWaves`.

* **`EngineRendering.renderLayer3(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 3 (Minion Tethers, Attachment Tethers, Ground Telegraphs & Barricades):** Draws animated dashed purple tethers connecting `isMinion` units to their resolved master (`masterRef`, `master`, or `summonerId`/`masterId` lookup, hidden if either is a stealthed enemy), golden dashed tethers connecting `isAttached === true` units to their living host ally (`attachedTo`, `attachedTarget`, or `attachedAllyId` lookup), ground-level `simulationData.telegraphs` (excluding foreground telegraphs where `renderAboveUnits === true`, `layer === 'top'`, or `layer === 'above_units'`), and `simulationData.barricades`.

* **`EngineRendering.renderLayer4(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 4 (Units, Status Overlays & Beams):** Depth-sorts entities via painter's sort (`isAttached` / `renderAboveHost`, `zIndex`, child-over-host, ascending `y`) and draws unit medallions (navy `#0F2C59` user / crimson `#7A0C0C` enemy fill, double gold trim, pulsing golden outer halo ring when `entity.isAttached === true`, stealth alpha pulse, vertical hit jitter, `full_rotation` / `half_left_right_rotation` cast spins, center icon, optional `entity.drawCustom(ctx, entity, scaleX, scaleY, uniformScale)` hook) and `simulationData.beams`. Enemy units with `isStealthed === true` are omitted; entities with `isVisualEffectOnly === true` omit combat `damageFlashTimer` flashes and status overlays (haste aura, shield dome, ice block, stun stars).

* **`EngineRendering.renderLayer5(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 5 (Projectiles, Shockwaves & Particles):** Draws `simulationData.projectiles`, circular or rotated rectangular `simulationData.shockwaves`, and `simulationData.particles`.

* **`EngineRendering.renderLayer6(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 6 (Weather Overlays, Foreground Telegraphs & Unit HUD):** Draws active `simulationData.weathers` via `drawWeather`, followed by active foreground `simulationData.telegraphs` (`renderAboveUnits === true`, `layer === 'top'`, or `layer === 'above_units'`, hiding telegraphs bound to a stealthed enemy via `target`, `targetId`, `unit`, `caster`, or `owner`), and `drawHealthBar`, `drawDamageBar`, and `drawStatusIndicators` above each living, visible combat unit (skipping `isVisualEffectOnly === true` or `showHealthBar === false` units, and resolving method overrides on `this` if present).

* **`EngineRendering.renderLayer7(ctx, simulationData, entities, sX, sY, uScale)`** — **Layer 7 (Screen-Space / Top-Layer UI):** Draws pooled (`EngineVFX.getTextPool()`) and `simulationData.floatingTexts`, followed by deduplicated `abilityBanners`/`banners`.

#### Individual Drawing Primitives

All drawing primitives accept optional scale parameters `(sX, sY, uScale)`, automatically fall back to viewport scale when omitted, and guard against expired/inactive entities (`expired === true`, `isDead === true`, `active === false`, `duration <= 0` unless `isPermanent === true` on supported primitives, `alpha <= 0`).

* **`EngineRendering.drawSafeIcon(ctx, iconStr, x, y, size, fallbackColor)`** — Renders centered emoji/glyph text (with glyph-support memoization in `fontCache`), falling back to a colored circular badge with initial character if unsupported.

* **`EngineRendering.drawDecal(ctx, decal, sX, sY, uScale)`** — Renders a rotated ground ellipse decal with outline.

* **`EngineRendering.drawTacticalWaves(ctx, wave, sX, sY, uScale)`** — Renders an expanding dashed tactical ring with orbiting dots or heal crosses (`symbol === '+'` or `shape === 'cross'`).

* **`EngineRendering.drawLaneWave(ctx, wave, sX, sY, uScale)`** — Renders a full-lane sweeping water wave (`[startX, startX + width]` centered vertically at `y` with `height`), featuring a linear gradient surge fill oriented along `dirY`, outer border, sinusoidal foaming leading-edge crest driven by `elapsed`, centered icon (`wave.symbol || '🌊'`), and smooth fade-out when `duration < 0.25`.

* **`EngineRendering.drawGroundHazard(ctx, hazard, sX, sY, uScale)`** — Renders a pulsing dashed circular ground pool (`poison`, `frost`, `void`, or custom colors).

* **`EngineRendering.drawWeather(ctx, weather, sX, sY, uScale)`** — Renders a full-arena atmospheric weather overlay (defaulting to virtual arena bounds `1000 x 1250` when `width`/`height` are omitted) with smooth `elapsed` fade-in (`0.4s`) and `duration` fade-out (`0.6s`), comprising: (1) an amber/ochre linear gradient tint, (2) 22 animated diagonal wind-driven sand streaks, (3) 28 drifting swirling dust motes across both lanes, (4) a glowing arena perimeter border (`accentColor || '#f59e0b'`), and (5) a non-intrusive top-center circular weather badge displaying `weather.symbol || '🏜️'`.

* **`EngineRendering.drawMinionTethers(ctx, minion, master, sX, sY, uScale)`** — Renders a purple dashed tether line with a traveling energy orb between `minion` and `master`.

* **`EngineRendering.drawAttachmentTethers(ctx, entity, host, sX, sY, uScale)`** — Renders an animated golden dashed tether line (`rgba(250, 204, 21, 0.85)`) with a pulsing traveling golden energy orb (`#fde047`) between an attached unit (`entity`) and its living host ally (`host`), hidden if either is dead/inactive or a stealthed enemy.

* **`EngineRendering.drawTelegraph(ctx, telegraph, sX, sY, uScale)`** — Renders `'circle'` (with optional `radialGradient`), `'rectangle'`/`'corridor'`, `'line'`, or `'cone'` telegraph shapes with animated dashed or solid strokes, optional `fadeOut` (bypassed when `isPermanent === true` or `duration === Infinity`), live target position tracking when `followTarget === true` (`target.{x, y}` or `target.position.{x, y}` + `offsetX`/`offsetY`), and an optional centered `icon` / `symbol` glyph (supporting custom `iconSize` and `pulseIcon` scale pulsing).

* **`EngineRendering.drawBarricade(ctx, barricade, sX, sY, uScale)`** — Renders a stone masonry barricade wall with drop shadow, mortar seams, crest border, and center icon (`barricade.symbol || '🧱'`), fading smoothly when `duration < 0.4`.

* **`EngineRendering.drawHasteAura(ctx, unit, sX, sY, uScale)`** — Renders a golden dashed ground ellipse and speed lines when `unit.isHasted`, `movespeedMult > 1.05`, or `movespeed > baseMovespeed`.

* **`EngineRendering.drawShieldDome(ctx, unit, sX, sY, uScale)`** — Renders a pulsing translucent cyan dome with specular highlight arc when `unit.isShielded` or `unit.shieldAmount > 0`.

* **`EngineRendering.drawIceBlock(ctx, unit, sX, sY, uScale)`** — Renders a translucent frost cube with corner shine lines when `unit.isFrozen`.

* **`EngineRendering.drawStunStars(ctx, unit, sX, sY, uScale)`** — Renders 3 orbiting gold/white stars above a unit when `unit.isStunned`.

* **`EngineRendering.drawBeam(ctx, beam, sX, sY, uScale)`** — Renders glowing beams (with optional `jitter` lightning segments), yellow tethers (`isTether` or `#facc15`/`#eab308`/`'yellow'`), or metallic chain links (`isChain`).

* **`EngineRendering.drawProjectile(ctx, proj, sX, sY, uScale)`** — Renders either a tapered gradient ribbon (`hasRibbon` / `trailType === 'ribbon'` using `trailHistory`) or linear velocity trail (`prevX`, `prevY`, `prevZ`), plus rotated glyph (`proj.symbol`) or bordered circle at `(x, y - z)`.

* **`EngineRendering.drawParticles(ctx, particles, sX, sY, uScale)`** — Renders lifecycle-fading circle particles, heal crosses (`shape === 'cross'` / `type === 'heal_cross'`), optional outlines, and velocity motion streaks for fast sparks/bursts.

* **`EngineRendering.drawHealthBar(ctx, unit, sX, sY, uScale)`** — Renders unit HP bar (blue `#3b82f6` for healthy user units, red `#e74c3c` for low HP or enemy units), cyan shield overlay (`unit.shieldAmount`), and gold border (skipped if `unit.showHealthBar === false` or `unit.isVisualEffectOnly === true`; scaled to `0.75x` width and lifted vertically via `getAttachedHudLift` when `unit.isAttached === true`).

* **`EngineRendering.drawDamageBar(ctx, unit, sX, sY, uScale)`** — Renders a secondary rounded damage/charge progress bar stacked `3 * uniformScale` above the unit's health bar when `damageBar` (`barObj.max` or `damageBarMax` > 0 and `visible !== false && active !== false`) is active (hidden for dead units, `isVisualEffectOnly === true`, `showHealthBar === false`, or enemy stealthed units; scaled down and lifted when `unit.isAttached === true`), using a dark slate backdrop (`rgba(15, 23, 42, 0.88)`), linear gradient fill (`color` `#f97316` $\rightarrow$ `fillColor` `#facc15`), and `borderColor` (`#fbbf24`).

* **`EngineRendering.drawStatusIndicators(ctx, unit, sX, sY, uScale)`** — Renders centered row of status emoji badges above the health bar (shifted upward by `dmgBarHeight + 4 * uniformScale` when a visible `damageBar` is present, skipped if `unit.isVisualEffectOnly === true`, and lifted via `getAttachedHudLift` when `unit.isAttached === true`; badges: `💫` stunned, `❄️` frozen, `🤐` silenced, `🚫` disarmed, `🛡️` taunting, `👤` friendly stealth, `⚓` rooted, `🙈` blind, `💖` charmed, `😱` feared, `💤` asleep, `🧊` slowed/glacial slow, `⚠️` $\le 20\%$ HP).

* **`EngineRendering.drawFloatingTexts(ctx, simulationData, sX, sY, uScale)`** — Deduplicates and renders active floating text nodes from `EngineVFX.getTextPool()` and `simulationData.floatingTexts`.

* **`EngineRendering.drawAbilityBanner(ctx, banner, sX, sY, uScale)`** — Renders a rounded dark pill banner with gold border, unit/ability icon, and bold Cinzel text (auto-anchored above `banner.unit || banner.caster` unless `banner.hasExplicitPosition` is true).

### 6.2 Schemas & Data Contracts

```
/**
 * ViewportMetrics
 * Passed to EngineRendering.setViewportMetrics(metrics).
 */
{
  cssWidth: Number,   // Canvas CSS width in logical pixels (default 800)
  cssHeight: Number,  // Canvas CSS height in logical pixels (default 1000)
  dpr: Number         // Device pixel ratio (default 1)
}

/**
 * SimulationRenderState
 * Top-level state object passed to EngineRendering.renderAllLayers.
 */
{
  ctx: CanvasRenderingContext2D,       // Optional when ctx/canvas is passed as 1st argument
  canvas: HTMLCanvasElement,           // Optional canvas element alternative to ctx
  entities: Array<RenderableUnit>,     // Primary unit list (alias: units)
  units: Array<RenderableUnit>,
  decals: Array<DecalSchema>,
  tacticalWaves: Array<WaveSchema>,    // Alias: waves
  waves: Array<WaveSchema>,
  hazards: Array<GroundHazardSchema>,  // Alias: groundHazards
  groundHazards: Array<GroundHazardSchema>,
  laneWaves: Array<LaneWaveSchema>,
  weathers: Array<WeatherSchema>,
  telegraphs: Array<TelegraphSchema>,
  barricades: Array<BarricadeSchema>,
  beams: Array<BeamSchema>,
  projectiles: Array<RenderableProjectileSchema>,
  shockwaves: Array<ShockwaveSchema>,
  particles: Array<ParticleSchema>,
  floatingTexts: Array<FloatingTextSchema>,
  abilityBanners: Array<BannerSchema>, // Alias: banners
  banners: Array<BannerSchema>
}

/**
 * DamageBarSchema (unit.damageBar)
 * Secondary gauge rendered above the health bar by EngineRendering.drawDamageBar.
 */
{
  current: Number,                     // Current progress value (root fallback: unit.damageBarCurrent)
  max: Number,                         // Maximum threshold value > 0 (root fallback: unit.damageBarMax)
  color: String,                       // Gradient start color (default '#f97316')
  fillColor: String,                   // Gradient end color (default '#facc15')
  borderColor: String,                 // Outline color (default '#fbbf24')
  visible: Boolean,                    // Set false to hide bar
  active: Boolean                      // Set false to hide bar
}

/**
 * RenderableUnit (Entity fields inspected across Layers 1–6)
 */
{
  x: Number,
  y: Number,
  team: String,                        // 'user' | 'enemy' (alias: side)
  icon: String,                        // Unit glyph/emoji (default '⚔️')
  isDead: Boolean,
  isVisualEffectOnly: Boolean,         // Suppresses ground shadow, combat flash/status overlays, and HUD bars
  renderAboveHost: Boolean,            // Elevates entity in painter depth sort above standard units
  zIndex: Number,                      // Explicit painter depth sort priority (default 0)
  hasShadow: Boolean,                  // Set false to suppress ground shadow
  showHealthBar: Boolean,              // Set false to suppress health bar and damage bar
  model_config: { radius: Number, scale: Number }, // Optional geometry overrides
  radius: Number,                      // Root-level fallback radius
  scale: Number,                       // Root-level fallback scale
  main_stats: { health_max: Number, health_current: Number, movespeed: Number, baseMovespeed: Number, isStealthed: Boolean, stealth: Boolean },
  health_max: Number,                  // Root-level fallback max HP
  health_current: Number,              // Root-level fallback current HP
  movespeed: Number,                   // Root-level fallback movement speed
  baseMovespeed: Number,               // Root-level fallback base movement speed (default 40)
  movespeedMult: Number,               // > 1.05 triggers haste aura
  shieldAmount: Number,                // Renders shield dome and health bar shield extension
  damageBar: DamageBarSchema,          // Optional secondary damage/charge progress bar
  damageBarCurrent: Number,            // Root-level fallback for damageBar.current
  damageBarMax: Number,                // Root-level fallback for damageBar.max
  damageFlashTimer: Number,            // > 0 renders white flash overlay (fades over 0.15s)
  jitterTimer: Number,                 // > 0 applies upward vertical attack/hit jitter
  jitterDuration: Number,              // Jitter normalization window (default 0.15s)
  isCasting: Boolean,
  castAnimation: String,               // 'full_rotation' spins medallion $360^\circ$ over cast duration; 'half_left_right_rotation' oscillates $\pm 90^\circ$ sinusoidally over cast duration
  castTimer: Number,
  castDuration: Number,
  currentCast: { abilityId: String, timer: Number, duration: Number, maxDuration: Number, castAnimation: String },
  castState: { abilityId: String, timer: Number, duration: Number, maxDuration: Number, castAnimation: String },
  auraColor: String,                   // Enables ground aura ring (default '#f3d078')
  isCommandAura: Boolean,
  isMinion: Boolean,
  masterRef: Object,                   // Direct master reference for minion tether (alias: master)
  summonerId: String | Number,         // Canonical master ID lookup (alias: masterId)
  isAttached: Boolean,                 // Draws golden attachment tether, pulsing halo, child-over-host sort, and scaled/lifted HUD
  attachedTo: Object | null,           // Direct host reference for attachment tether & HUD lift
  attachedTarget: Object | null,       // Host reference alias
  attachedAllyId: String | Number | null, // Canonical host ID lookup
  drawCustom: Function,                // Optional custom hook (ctx, entity, scaleX, scaleY, uniformScale) => void

  // Status Flags & Badges
  isStealthed: Boolean,                // Alias: stealth; hides enemy unit/HUD; pulses alpha + shows '👤' for user side
  stealth: Boolean,
  isHasted: Boolean,
  isShielded: Boolean,
  isFrozen: Boolean,
  isStunned: Boolean,
  isSilenced: Boolean,
  isDisarmed: Boolean,
  isTaunting: Boolean,
  isRooted: Boolean,
  isBlind: Boolean,                    // Alias: isBlinded
  isCharmed: Boolean,
  isFeared: Boolean,
  isAsleep: Boolean,                   // Aliases: isSleeping, isSlept
  isGlacialSlow: Boolean,              // Alias: isSlowed
  statusEffects: Array<{ id: String, isGlacialSlow: Boolean, layerFilter: String }>
}

/**
 * Visual Primitives Schemas (Layers 1, 2, 3, 4, 5, 6, 7)
 */
// DecalSchema (Layer 1)
{ x: Number, y: Number, radius: Number, rotation: Number, alpha: Number, color: String, duration: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// WaveSchema (Layer 2)
{ x: Number, y: Number, radius: Number, maxRadius: Number, symbol: String, shape: String, color: String, duration: Number, alpha: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// LaneWaveSchema (Layer 2)
{ startX: Number, x: Number, y: Number, width: Number, height: Number, dirY: Number, color: String, crestColor: String, strokeColor: String, symbol: String, elapsed: Number, duration: Number, alpha: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// GroundHazardSchema (Layer 2)
{ x: Number, y: Number, radius: Number, type: 'poison' | 'frost' | 'void' | String, fillColor: String, borderColor: String, color: String, borderWidth: Number, duration: Number, alpha: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// WeatherSchema (Layer 6)
{ width: Number, height: Number, accentColor: String, symbol: String, elapsed: Number, duration: Number, alpha: Number, expired: Boolean, isDead: Boolean, active: Boolean }

// TelegraphSchema (Layer 3 for ground telegraphs; Layer 6 when renderAboveUnits === true or layer === 'top' | 'above_units')
{ x: Number, y: Number, endX: Number, endY: Number, targetX: Number, targetY: Number, offsetX: Number, offsetY: Number, angle: Number, shape: 'circle' | 'rectangle' | 'corridor' | 'line' | 'cone', layer: 'ground' | 'top' | 'above_units' | String, renderAboveUnits: Boolean, followTarget: Boolean, isPermanent: Boolean, radius: Number, width: Number, height: Number, length: Number, fov: Number, color: String, strokeColor: String, solidStroke: Boolean, radialGradient: Boolean, fadeOut: Boolean, duration: Number, maxDuration: Number, alpha: Number, caster: Object, unit: Object, owner: Object, target: Object, targetId: String | Number, icon: String, symbol: String, iconSize: Number, pulseIcon: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// BarricadeSchema (Layer 3)
{ startX: Number, endX: Number, width: Number, y: Number, thickness: Number, height: Number, fillColor: String, strokeColor: String, color: String, symbol: String, duration: Number, alpha: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// BeamSchema (Layer 4)
{ caster: Object, target: Object, startX: Number, startY: Number, fromX: Number, fromY: Number, endX: Number, endY: Number, toX: Number, toY: Number, color: String, width: Number, alpha: Number, isChain: Boolean, isTether: Boolean, jitter: Boolean, duration: Number, isPermanent: Boolean, active: Boolean, expired: Boolean, isDead: Boolean }

// RenderableProjectileSchema (Layers 1 & 5)
{ x: Number, y: Number, z: Number, prevX: Number, prevY: Number, prevZ: Number, shadowX: Number, shadowY: Number, shadowRadius: Number, profile: String, radius: Number, size: Number, angle: Number, vx: Number, vy: Number, targetX: Number, targetY: Number, color: String, trailColor: String, ribbonColor: String, ribbonWidth: Number, hasRibbon: Boolean, trailType: String, trailHistory: Array<{ x: Number, y: Number, z: Number }>, symbol: String, isDead: Boolean, expired: Boolean }

// ShockwaveSchema (Layer 5)
{ x: Number, y: Number, z: Number, shape: 'circle' | 'rectangle', radius: Number, width: Number, height: Number, maxHeight: Number, angle: Number, color: String, fillColor: String, lineWidth: Number, alpha: Number, elapsed: Number, life: Number, maxLife: Number, duration: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }

// ParticleSchema (Layer 5)
{ x: Number, y: Number, z: Number, vx: Number, vy: Number, radius: Number, color: String, shape: String, type: String, strokeColor: String, stroke: Boolean, strokeWidth: Number, alpha: Number, elapsed: Number, life: Number, lifespan: Number, isBurst: Boolean, isImpact: Boolean, trail: Boolean, active: Boolean, expired: Boolean, isDead: Boolean }

// FloatingTextSchema (Layer 7)
{ text: String, x: Number, y: Number, fontSize: Number, color: String, strokeColor: String, alpha: Number, life: Number, maxLife: Number, lifespan: Number, active: Boolean }

// BannerSchema (Layer 7)
{ text: String, abilityName: String, icon: String, x: Number, y: Number, alpha: Number, unit: Object, caster: Object, hasExplicitPosition: Boolean, duration: Number, isPermanent: Boolean, expired: Boolean, isDead: Boolean, active: Boolean }


```