/**
 * engine_movement.js - Movement, Navigation & Forced Crowd-Control Engine
 *
 * Sole authority for voluntary unit navigation, target pathfinding, multi-ray whisker
 * blocker avoidance steering, lateral clearance waypoint / tangent steering around
 * stationary or combat-engaged allies, dual-side clearance scoring with outer-edge
 * flanking bias, sidestep hysteresis commitment timers, lateral march sub-corridor
 * spreading, circumferential melee flanking approach points, movement speed normalization,
 * movement CC gate checks, attached-unit host synchronization, and forced crowd-control
 * displacement (Forced Pull/Drag, Charm, Fear) in virtual coordinates (1000 x 1250).
 *
 * Delegates arena geometry, spatial metrics & lane clamping to EngineArena, unit
 * vitality checks to EngineUnit, effective speed computation to EngineCombat,
 * barricade lifecycles to EngineHazards, and repulsive collision separation & wall
 * clamping to EnginePhysics.
 */

(function (root, factory) {
  const moduleExport = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleExport; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = moduleExport;
  }

  // Universal Global Scope Registration (UMD Fix)
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) {
    globalScope.EngineMovement = moduleExport;
  }
  if (typeof globalThis !== 'undefined') globalThis.EngineMovement = moduleExport;
  if (typeof window !== 'undefined') window.EngineMovement = moduleExport;
  if (typeof self !== 'undefined') self.EngineMovement = moduleExport;
  if (typeof global !== 'undefined') global.EngineMovement = moduleExport;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PEER SUBSYSTEM RESOLUTION & INTERNAL HELPERS
     ========================================================================== */

  const WHISKER_RAY_OFFSETS = Object.freeze([
    0,
    -Math.PI / 8,
    Math.PI / 8,
    -Math.PI / 4,
    Math.PI / 4
  ]);

  const CANDIDATE_STEER_OFFSETS = Object.freeze([
    -Math.PI / 6,
    Math.PI / 6,
    -Math.PI / 3,
    Math.PI / 3,
    -Math.PI / 2,
    Math.PI / 2
  ]);

  const DEFAULT_AVOIDANCE_COMMIT_DURATION = 0.42;

  /**
   * Resolves a peer engine subsystem from simulation state, global scopes, or CommonJS.
   *
   * @param {string} engineName - Subsystem global identifier.
   * @param {string} modulePath - Relative CommonJS fallback path.
   * @param {Object} [state] - Optional simulation state object.
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveSubsystem(engineName, modulePath, state) {
    if (state && typeof state === 'object') {
      if (state[engineName] && typeof state[engineName] === 'object') {
        return state[engineName];
      }
      if (state.engines && typeof state.engines === 'object' && state.engines[engineName]) {
        return state.engines[engineName];
      }
    }

    if (typeof globalThis !== 'undefined' && globalThis[engineName]) return globalThis[engineName];
    if (typeof window !== 'undefined' && window[engineName]) return window[engineName];
    if (typeof self !== 'undefined' && self[engineName]) return self[engineName];
    if (typeof global !== 'undefined' && global[engineName]) return global[engineName];

    if (typeof require === 'function' && modulePath) {
      try {
        return require(modulePath);
      } catch (e) {
        return null;
      }
    }

    return null;
  }

  /**
   * Resolves the global EngineArena subsystem.
   *
   * @returns {Object} EngineArena module reference.
   */
  function getEngineArena() {
    return resolveSubsystem('EngineArena', './engine_arena.js');
  }

  /**
   * Resolves the global EngineUnit subsystem.
   *
   * @returns {Object} EngineUnit module reference.
   */
  function getEngineUnit() {
    return resolveSubsystem('EngineUnit', './engine_unit.js');
  }

  /**
   * Resolves the global EngineCombat subsystem.
   *
   * @returns {Object|null} EngineCombat module reference or null.
   */
  function getEngineCombat() {
    return resolveSubsystem('EngineCombat', './engine_combat.js');
  }

  /**
   * Resolves the global EnginePhysics subsystem.
   *
   * @returns {Object|null} EnginePhysics module reference or null.
   */
  function getEnginePhysics() {
    return resolveSubsystem('EnginePhysics', './engine_physics.js');
  }

  /**
   * Resolves the global EngineHazards subsystem.
   *
   * @param {Object} [state] - Optional simulation state object.
   * @returns {Object|null} EngineHazards module reference or null.
   */
  function getEngineHazards(state) {
    return resolveSubsystem('EngineHazards', './engine_hazards.js', state);
  }

  /**
   * Unwraps polymorphic { unit, ... } wrappers when present.
   *
   * @param {Object} unit - Candidate unit or wrapper object.
   * @returns {Object|null} Inner unit object or null.
   */
  function getInnerUnit(unit) {
    if (!unit || typeof unit !== 'object') return null;
    if (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit) && unit.unit !== unit) {
      return unit.unit;
    }
    return null;
  }

  /**
   * Checks whether a boolean/truthy flag is active on either `unit` or `unit.unit`.
   *
   * @param {Object} unit - Outer unit entity.
   * @param {Object|null} inner - Optional inner wrapped unit entity.
   * @param {string} flagName - Flag property name.
   * @returns {boolean} True if truthy on either entity layer.
   */
  function hasCompositeFlag(unit, inner, flagName) {
    return Boolean((unit && unit[flagName]) || (inner && inner[flagName]));
  }

  /**
   * Normalizes any angle in radians into [-Math.PI, Math.PI].
   *
   * @param {number} angle - Input angle in radians.
   * @returns {number} Normalized angle in radians.
   */
  function normalizeAngle(angle) {
    if (typeof angle !== 'number' || !Number.isFinite(angle)) return 0;
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  }

  /**
   * Synchronizes updated (x, y) coordinates across `unit`, `unit.position`, and `unit.unit` when present.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   */
  function syncWrappedPosition(unit) {
    if (!unit || typeof unit !== 'object') return;
    const inner = getInnerUnit(unit);
    if (typeof unit.x !== 'number' && inner && typeof inner.x === 'number') {
      unit.x = inner.x;
    }
    if (typeof unit.y !== 'number' && inner && typeof inner.y === 'number') {
      unit.y = inner.y;
    }
    if (unit.position && typeof unit.position === 'object') {
      unit.position.x = unit.x;
      unit.position.y = unit.y;
    }
    if (inner) {
      inner.x = unit.x;
      inner.y = unit.y;
      if (inner.position && typeof inner.position === 'object') {
        inner.position.x = unit.x;
        inner.position.y = unit.y;
      }
    }
  }

  /**
   * Synchronizes locked flank state (`_hasLockedFlankSide` and `_lockedFlankSide`)
   * across `unit` and `unit.unit` when wrapped.
   *
   * @param {Object} unit - Target unit entity.
   * @param {boolean} hasLock - Whether a circumferential flank side is currently locked.
   * @param {number} lockedSide - Locked avoidance side (-1, 0, or +1).
   */
  function syncLockedFlankState(unit, hasLock, lockedSide) {
    if (!unit || typeof unit !== 'object') return;
    const cleanLock = Boolean(hasLock && lockedSide);
    const cleanSide = cleanLock ? (lockedSide > 0 ? 1 : -1) : 0;

    unit._hasLockedFlankSide = cleanLock;
    unit._lockedFlankSide = cleanSide;

    const inner = getInnerUnit(unit);
    if (inner) {
      inner._hasLockedFlankSide = cleanLock;
      inner._lockedFlankSide = cleanSide;
    }
  }

  /**
   * Reads locked flank state from `unit` (or `unit.unit`).
   *
   * @param {Object} unit - Target unit entity.
   * @returns {{ hasLock: boolean, side: number }} Current locked flank state.
   */
  function getLockedFlankState(unit) {
    if (!unit || typeof unit !== 'object') return { hasLock: false, side: 0 };
    const inner = getInnerUnit(unit);

    const hasLock = Boolean(
      unit._hasLockedFlankSide === true ||
      (inner && inner._hasLockedFlankSide === true)
    );

    const rawSide = (typeof unit._lockedFlankSide === 'number' && Number.isFinite(unit._lockedFlankSide) && unit._lockedFlankSide !== 0)
      ? unit._lockedFlankSide
      : ((inner && typeof inner._lockedFlankSide === 'number' && Number.isFinite(inner._lockedFlankSide))
          ? inner._lockedFlankSide
          : 0);

    if (!hasLock || rawSide === 0) {
      return { hasLock: false, side: 0 };
    }

    return {
      hasLock: true,
      side: rawSide > 0 ? 1 : -1
    };
  }

  /**
   * Synchronizes per-unit sidestep hysteresis state (`avoidanceSide` and `avoidanceTimer`)
   * across `unit` and `unit.unit` when wrapped.
   *
   * @param {Object} unit - Target unit entity.
   * @param {number} side - Lateral commitment direction (-1, 0, or +1).
   * @param {number} timer - Remaining commitment duration in seconds (>= 0).
   */
  function syncAvoidanceState(unit, side, timer) {
    if (!unit || typeof unit !== 'object') return;
    const cleanTimer = (typeof timer === 'number' && Number.isFinite(timer) && timer > 0) ? timer : 0;
    const cleanSide = (cleanTimer <= 0 || !side) ? 0 : (side > 0 ? 1 : -1);

    unit.avoidanceSide = cleanSide;
    unit.avoidanceTimer = cleanTimer;

    const inner = getInnerUnit(unit);
    if (inner) {
      inner.avoidanceSide = cleanSide;
      inner.avoidanceTimer = cleanTimer;
    }
  }

  /**
   * Synchronizes the tracked lateral clearance blocker reference (`_avoidanceBlocker`)
   * across `unit` and `unit.unit` when wrapped.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object|null} blocker - Tracked blocker entity or null to clear.
   */
  function syncAvoidanceBlocker(unit, blocker) {
    if (!unit || typeof unit !== 'object') return;
    const cleanBlocker = (blocker && typeof blocker === 'object') ? blocker : null;
    unit._avoidanceBlocker = cleanBlocker;

    const inner = getInnerUnit(unit);
    if (inner) {
      inner._avoidanceBlocker = cleanBlocker;
    }
  }

  /**
   * Reads the tracked lateral clearance blocker reference (`_avoidanceBlocker`) from `unit` or `unit.unit`.
   *
   * @param {Object} unit - Target unit entity.
   * @returns {Object|null} Tracked blocker entity or null.
   */
  function getAvoidanceBlocker(unit) {
    if (!unit || typeof unit !== 'object') return null;
    if (unit._avoidanceBlocker && typeof unit._avoidanceBlocker === 'object') {
      return unit._avoidanceBlocker;
    }
    const inner = getInnerUnit(unit);
    if (inner && inner._avoidanceBlocker && typeof inner._avoidanceBlocker === 'object') {
      return inner._avoidanceBlocker;
    }
    return null;
  }

  /**
   * Reads current sidestep hysteresis state from `unit` (or `unit.unit`).
   *
   * @param {Object} unit - Target unit entity.
   * @returns {{ side: number, timer: number }} Current avoidance commitment state.
   */
  function getAvoidanceState(unit) {
    if (!unit || typeof unit !== 'object') return { side: 0, timer: 0 };
    const inner = getInnerUnit(unit);

    const rawTimer = (typeof unit.avoidanceTimer === 'number' && Number.isFinite(unit.avoidanceTimer))
      ? unit.avoidanceTimer
      : ((inner && typeof inner.avoidanceTimer === 'number' && Number.isFinite(inner.avoidanceTimer))
          ? inner.avoidanceTimer
          : 0);

    const rawSide = (typeof unit.avoidanceSide === 'number' && Number.isFinite(unit.avoidanceSide))
      ? unit.avoidanceSide
      : ((inner && typeof inner.avoidanceSide === 'number' && Number.isFinite(inner.avoidanceSide))
          ? inner.avoidanceSide
          : 0);

    if (rawTimer <= 0) {
      return { side: 0, timer: 0 };
    }

    return {
      side: rawSide > 0 ? 1 : (rawSide < 0 ? -1 : 0),
      timer: rawTimer
    };
  }

  /**
   * Advances and normalizes `unit.avoidanceTimer` by `dt` seconds.
   * Clears `_avoidanceBlocker` if the commitment timer expires.
   *
   * @param {Object} unit - Target unit entity.
   * @param {number} dt - Frame delta time in seconds.
   * @returns {{ side: number, timer: number }} Updated avoidance state.
   */
  function tickAvoidanceTimer(unit, dt) {
    const current = getAvoidanceState(unit);
    const delta = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0;
    const nextTimer = Math.max(0, current.timer - delta);
    const nextSide = nextTimer <= 0 ? 0 : current.side;
    syncAvoidanceState(unit, nextSide, nextTimer);
    if (nextTimer <= 0) {
      syncAvoidanceBlocker(unit, null);
    }
    return { side: nextSide, timer: nextTimer };
  }

  /**
   * Evaluates whether two entity references resolve to the same underlying unit.
   *
   * @param {Object} a - First entity.
   * @param {Object} b - Second entity.
   * @returns {boolean} True if both references identify the same entity.
   */
  function isSameUnitRef(a, b) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (a === b) return true;
    const innerA = getInnerUnit(a) || a;
    const innerB = getInnerUnit(b) || b;
    if (innerA === innerB) return true;
    const idA = a.instanceId ?? a.id ?? innerA.instanceId ?? innerA.id;
    const idB = b.instanceId ?? b.id ?? innerB.instanceId ?? innerB.id;
    return idA !== undefined && idA !== null && idB !== undefined && idB !== null && String(idA) === String(idB);
  }

  /**
   * Evaluates whether an entity is excluded from physical ground collision avoidance
   * (e.g., host-attached units, visual-effect-only entities, or suspended/exiled units).
   *
   * @param {Object} entity - Candidate entity.
   * @returns {boolean} True if entity should be ignored as a physical blocker.
   */
  function isNonCollidingUnit(entity) {
    if (!entity || typeof entity !== 'object') return true;
    const inner = getInnerUnit(entity);

    if (
      entity.isAttached === true ||
      (entity.attachedTo && typeof entity.attachedTo === 'object') ||
      (entity.attachedTarget && typeof entity.attachedTarget === 'object') ||
      (inner && (
        inner.isAttached === true ||
        (inner.attachedTo && typeof inner.attachedTo === 'object') ||
        (inner.attachedTarget && typeof inner.attachedTarget === 'object')
      ))
    ) {
      return true;
    }

    if (
      hasCompositeFlag(entity, inner, 'isVisualEffectOnly') ||
      hasCompositeFlag(entity, inner, 'isUnaffectedByEffects') ||
      hasCompositeFlag(entity, inner, 'isExiled') ||
      hasCompositeFlag(entity, inner, 'isSuspended') ||
      hasCompositeFlag(entity, inner, 'isHidden')
    ) {
      return true;
    }

    return false;
  }

  /**
   * Safely resolves a unit's collision radius via EngineArena with inline fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {Object} entity - Unit or obstacle entity.
   * @returns {number} Collision radius in virtual pixels.
   */
  function safeGetUnitRadius(arena, entity) {
    const defaultRadius = (arena && typeof arena.DEFAULT_UNIT_RADIUS === 'number') ? arena.DEFAULT_UNIT_RADIUS : 55;
    if (arena && typeof arena.getUnitRadius === 'function') {
      const r = arena.getUnitRadius(entity, defaultRadius);
      if (typeof r === 'number' && Number.isFinite(r) && r > 0) return r;
    }
    if (!entity || typeof entity !== 'object') return defaultRadius;
    const inner = getInnerUnit(entity);
    const base = (entity.model_config && typeof entity.model_config.radius === 'number' && entity.model_config.radius > 0)
      ? entity.model_config.radius
      : ((typeof entity.radius === 'number' && entity.radius > 0)
        ? entity.radius
        : ((inner && typeof inner.radius === 'number' && inner.radius > 0) ? inner.radius : defaultRadius));
    const scale = (entity.model_config && typeof entity.model_config.scale === 'number' && entity.model_config.scale > 0)
      ? entity.model_config.scale
      : ((typeof entity.scale === 'number' && entity.scale > 0)
        ? entity.scale
        : ((inner && typeof inner.scale === 'number' && inner.scale > 0) ? inner.scale : 1));
    return base * scale;
  }

  /**
   * Safely resolves Euclidean distance via EngineArena with Math.hypot fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {number} x1 - Start X.
   * @param {number} y1 - Start Y.
   * @param {number} x2 - End X.
   * @param {number} y2 - End Y.
   * @returns {number} Euclidean distance.
   */
  function safeGetDistance(arena, x1, y1, x2, y2) {
    if (arena && typeof arena.getDistance === 'function') {
      return arena.getDistance(x1, y1, x2, y2);
    }
    return Math.hypot(x2 - x1, y2 - y1);
  }

  /**
   * Safely resolves grid-to-pixel range via EngineArena with 35px/grid fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {number} gridRange - Grid attack range.
   * @returns {number} Range in virtual pixels.
   */
  function safeGetPixelRange(arena, gridRange) {
    if (arena && typeof arena.getPixelRange === 'function') {
      return arena.getPixelRange(gridRange);
    }
    if (typeof gridRange !== 'number' || !Number.isFinite(gridRange) || gridRange <= 0) return 0;
    const pxPerGrid = (arena && typeof arena.GRID_UNIT_PX === 'number') ? arena.GRID_UNIT_PX : 35;
    return gridRange * pxPerGrid;
  }

  /**
   * Safely resolves a unit's standardized lane (`'left'` or `'right'`).
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {Object} entity - Entity or lane identifier.
   * @param {number} arenaWidth - Virtual arena width.
   * @returns {'left'|'right'} Standardized lane identifier.
   */
  function safeGetStandardizedLane(arena, entity, arenaWidth) {
    if (arena && typeof arena.getStandardizedLane === 'function') {
      return arena.getStandardizedLane(entity, arenaWidth);
    }
    const rawLane = (entity && typeof entity === 'object') ? String(entity.lane || '').toLowerCase() : String(entity || '').toLowerCase();
    if (rawLane.includes('left') || rawLane === '1') return 'left';
    if (rawLane.includes('right') || rawLane === '2') return 'right';
    const x = (entity && typeof entity === 'object' && typeof entity.x === 'number') ? entity.x : arenaWidth * 0.75;
    return x < arenaWidth * 0.5 ? 'left' : 'right';
  }

  /**
   * Resolves horizontal lane bounds (`minX`, `maxX`, `midX`, `centerX`, `outerWallX`, `innerWallX`)
   * using `EngineArena.getLaneBounds` if available, with safe inline fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {'left'|'right'} lane - Standardized lane identifier.
   * @param {number} radius - Unit collision radius.
   * @param {number} arenaWidth - Virtual arena width.
   * @returns {{ lane: 'left'|'right', minX: number, maxX: number, midX: number, centerX: number, outerWallX: number, innerWallX: number, width: number }}
   */
  function resolveLaneBoundsSafe(arena, lane, radius, arenaWidth) {
    if (arena && typeof arena.getLaneBounds === 'function') {
      const bounds = arena.getLaneBounds(lane, radius, arenaWidth);
      if (bounds && typeof bounds.minX === 'number' && typeof bounds.maxX === 'number') {
        return bounds;
      }
    }

    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : 1000;
    const midX = width * 0.5;
    const r = Math.max(0, typeof radius === 'number' && Number.isFinite(radius) ? radius : 0);
    const resolvedLane = lane === 'right' ? 'right' : 'left';

    if (resolvedLane === 'left') {
      const centerX = width * 0.25;
      let minX = r;
      let maxX = midX - r;
      if (minX > maxX) {
        minX = centerX;
        maxX = centerX;
      }
      return {
        lane: 'left',
        minX: minX,
        maxX: maxX,
        midX: midX,
        centerX: centerX,
        outerWallX: minX,
        innerWallX: maxX,
        width: midX
      };
    }

    const centerX = width * 0.75;
    let minX = midX + r;
    let maxX = width - r;
    if (minX > maxX) {
      minX = centerX;
      maxX = centerX;
    }
    return {
      lane: 'right',
      minX: minX,
      maxX: maxX,
      midX: midX,
      centerX: centerX,
      outerWallX: maxX,
      innerWallX: minX,
      width: midX
    };
  }

  /**
   * Resolves a unit's grid attack range (`main_stats.attack_range ?? attack_range ?? 1`).
   *
   * @param {Object} unit - Unit entity or wrapper.
   * @returns {number} Grid attack range.
   */
  function getUnitAttackRangeGrid(unit) {
    if (!unit || typeof unit !== 'object') return 1;
    const inner = getInnerUnit(unit);
    if (unit.main_stats && typeof unit.main_stats.attack_range === 'number' && Number.isFinite(unit.main_stats.attack_range)) {
      return unit.main_stats.attack_range;
    }
    if (typeof unit.attack_range === 'number' && Number.isFinite(unit.attack_range)) {
      return unit.attack_range;
    }
    if (inner && inner.main_stats && typeof inner.main_stats.attack_range === 'number' && Number.isFinite(inner.main_stats.attack_range)) {
      return inner.main_stats.attack_range;
    }
    if (inner && typeof inner.attack_range === 'number' && Number.isFinite(inner.attack_range)) {
      return inner.attack_range;
    }
    return 1;
  }

  /**
   * Determines whether an allied unit is stationary (CC-locked, casting, channeling, attached)
   * or actively engaged in combat (active attack cooldown, mid-swing, or locked onto a living
   * target within melee reach), warranting extended lookahead and higher avoidance priority.
   *
   * @param {Object} ally - Same-lane allied unit entity.
   * @returns {boolean} True if `ally` is a stationary or combat-engaged blocker.
   */
  function isStationaryOrEngagedBlocker(ally) {
    if (!ally || typeof ally !== 'object') return false;

    if (isMovementRestricted(ally)) {
      return true;
    }

    const inner = getInnerUnit(ally);

    if (
      (typeof ally.attackCooldown === 'number' && ally.attackCooldown > 0) ||
      (inner && typeof inner.attackCooldown === 'number' && inner.attackCooldown > 0) ||
      ally.isAttacking === true ||
      (inner && inner.isAttacking === true)
    ) {
      return true;
    }

    const allyTarget =
      ally.activeTarget ||
      ally.target ||
      ally.currentTarget ||
      (inner && (inner.activeTarget || inner.target || inner.currentTarget)) ||
      null;

    if (allyTarget && typeof allyTarget === 'object') {
      const unitMod = getEngineUnit();
      const targetInactive = (unitMod && typeof unitMod.isUnitInactive === 'function')
        ? unitMod.isUnitInactive(allyTarget)
        : Boolean(allyTarget.isDead || allyTarget.despawned || allyTarget.breached || allyTarget.hasReachedZone);

      if (
        !targetInactive &&
        typeof ally.x === 'number' && Number.isFinite(ally.x) &&
        typeof ally.y === 'number' && Number.isFinite(ally.y) &&
        typeof allyTarget.x === 'number' && Number.isFinite(allyTarget.x) &&
        typeof allyTarget.y === 'number' && Number.isFinite(allyTarget.y)
      ) {
        const arena = getEngineArena();
        const allyRadius = safeGetUnitRadius(arena, ally);
        const targetRadius = safeGetUnitRadius(arena, allyTarget);
        const meleeReach = Math.max(allyRadius + targetRadius + 8, safeGetPixelRange(arena, 1) + targetRadius);
        const dist = safeGetDistance(arena, ally.x, ally.y, allyTarget.x, allyTarget.y);
        if (Number.isFinite(dist) && dist <= meleeReach) {
          return true;
        }
      }
    }

    return false;
  }

  /* ==========================================================================
     SECTION 2: VOLUNTARY MOVEMENT GATES, SPEED & STEERING NAVIGATION
     ========================================================================== */

  /**
   * Evaluates standard movement execution gates.
   * Halts voluntary movement if the unit is inactive (via EngineUnit.isUnitInactive),
   * attached to a host ally (isAttached / attachedTo / attachedTarget), or afflicted
   * by canonical CC / action-lock boolean flags maintained by EngineStatus.updateControlFlags
   * and active casting/channeling states across both `unit` and `unit.unit`.
   *
   * @param {Object} unit - Target player unit entity.
   * @returns {boolean} True if voluntary movement is blocked.
   */
  function isMovementRestricted(unit) {
    if (!unit || typeof unit !== 'object') {
      return true;
    }

    const unitMod = getEngineUnit();
    if (unitMod && typeof unitMod.isUnitInactive === 'function') {
      if (unitMod.isUnitInactive(unit)) {
        return true;
      }
    } else if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
      return true;
    }

    const inner = getInnerUnit(unit);

    // Attached units remain bound to their host ally and do not march or pursue independently
    if (
      unit.isAttached === true ||
      (inner && inner.isAttached === true) ||
      (unit.attachedTo && typeof unit.attachedTo === 'object') ||
      (unit.attachedTarget && typeof unit.attachedTarget === 'object') ||
      (inner && inner.attachedTo && typeof inner.attachedTo === 'object') ||
      (inner && inner.attachedTarget && typeof inner.attachedTarget === 'object')
    ) {
      return true;
    }

    // Active Wave-Drag Forced Pull restricts voluntary pathfinding movement
    if (
      (unit.forcedPull && typeof unit.forcedPull === 'object' && unit.forcedPull.isWaveDrag) ||
      (inner && inner.forcedPull && typeof inner.forcedPull === 'object' && inner.forcedPull.isWaveDrag)
    ) {
      return true;
    }

    // Composite Action & CC Flags
    if (
      hasCompositeFlag(unit, inner, 'isMoveRestricted') ||
      hasCompositeFlag(unit, inner, 'isHardCC') ||
      hasCompositeFlag(unit, inner, 'isIncapacitated') ||
      hasCompositeFlag(unit, inner, 'isControlRestricted')
    ) {
      return true;
    }

    // Hard CC Restraints (Incapacitates)
    if (
      hasCompositeFlag(unit, inner, 'isStunned') ||
      hasCompositeFlag(unit, inner, 'isFrozen') ||
      hasCompositeFlag(unit, inner, 'isSleeping') ||
      hasCompositeFlag(unit, inner, 'isSlept') ||
      hasCompositeFlag(unit, inner, 'isAsleep') ||
      hasCompositeFlag(unit, inner, 'isCharmed') ||
      hasCompositeFlag(unit, inner, 'isFeared')
    ) {
      return true;
    }

    // Soft CC Restraints
    if (hasCompositeFlag(unit, inner, 'isRooted')) {
      return true;
    }

    // Active Action Locks (including isCastRestricted while casting or channeling)
    const isCastingOrChanneling =
      hasCompositeFlag(unit, inner, 'isCasting') ||
      hasCompositeFlag(unit, inner, 'isChanneling');

    if (
      isCastingOrChanneling ||
      hasCompositeFlag(unit, inner, 'actionLocked') ||
      hasCompositeFlag(unit, inner, 'isActionLocked') ||
      (hasCompositeFlag(unit, inner, 'isCastRestricted') && isCastingOrChanneling)
    ) {
      return true;
    }

    return false;
  }

  /**
   * Movement Speed Normalization Calculation.
   * Resolves baseMovespeed and movespeedMult and delegates calculation to
   * EngineCombat.getEffectiveSpeed(baseMovespeed, movespeedMult).
   *
   * Base movespeed lookup order: main_stats.movespeed -> movespeed -> 100
   * Multiplier lookup order: main_stats.movespeedMult -> movespeedMult -> 1.0
   *
   * @param {Object} unit - Target player unit entity.
   * @returns {number} Effective movement velocity in virtual space units per second.
   */
  function calculateEffectiveSpeed(unit) {
    if (!unit || typeof unit !== 'object') return 0;

    const inner = getInnerUnit(unit);

    let baseMovespeed = 100;
    if (unit.main_stats && typeof unit.main_stats.movespeed === 'number' && Number.isFinite(unit.main_stats.movespeed)) {
      baseMovespeed = unit.main_stats.movespeed;
    } else if (typeof unit.movespeed === 'number' && Number.isFinite(unit.movespeed)) {
      baseMovespeed = unit.movespeed;
    } else if (inner && inner.main_stats && typeof inner.main_stats.movespeed === 'number' && Number.isFinite(inner.main_stats.movespeed)) {
      baseMovespeed = inner.main_stats.movespeed;
    } else if (inner && typeof inner.movespeed === 'number' && Number.isFinite(inner.movespeed)) {
      baseMovespeed = inner.movespeed;
    }

    let movespeedMult = 1.0;
    if (unit.main_stats && typeof unit.main_stats.movespeedMult === 'number' && Number.isFinite(unit.main_stats.movespeedMult)) {
      movespeedMult = unit.main_stats.movespeedMult;
    } else if (typeof unit.movespeedMult === 'number' && Number.isFinite(unit.movespeedMult)) {
      movespeedMult = unit.movespeedMult;
    } else if (inner && inner.main_stats && typeof inner.main_stats.movespeedMult === 'number' && Number.isFinite(inner.main_stats.movespeedMult)) {
      movespeedMult = inner.main_stats.movespeedMult;
    } else if (inner && typeof inner.movespeedMult === 'number' && Number.isFinite(inner.movespeedMult)) {
      movespeedMult = inner.movespeedMult;
    }

    const combat = getEngineCombat();
    if (combat && typeof combat.getEffectiveSpeed === 'function') {
      const resolved = combat.getEffectiveSpeed(baseMovespeed, movespeedMult);
      return Number.isFinite(resolved) ? Math.max(0, resolved) : 0;
    }

    const fallback = baseMovespeed * movespeedMult;
    return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
  }

  /**
   * Evaluates accumulated blocker overlap weight and optional boundary wall occlusion along a
   * single ray direction `rayAngle` cast from `(ux, uy)`. Also identifies the closest stationary
   * or combat-engaged ally intersecting the center whisker ray (`trackCenterBlocker === true`).
   *
   * @param {Object} params - Ray evaluation context.
   * @returns {{ blockerWeight: number, wallWeight: number, totalWeight: number, closestCenterEngagedBlocker: Object|null }}
   */
  function evaluateWhiskerRay(params) {
    const ux = params.ux;
    const uy = params.uy;
    const rayAngle = params.rayAngle;
    const unitRadius = params.unitRadius;
    const unitTeam = params.unitTeam;
    const allies = params.allies;
    const obstacles = params.obstacles;
    const bounds = params.bounds;
    const arenaHeight = params.arenaHeight;
    const targetX = params.targetX;
    const targetY = params.targetY;
    const includeWalls = params.includeWalls;
    const trackCenterBlocker = Boolean(params.trackCenterBlocker);

    const rayCos = Math.cos(rayAngle);
    const raySin = Math.sin(rayAngle);

    let blockerWeight = 0;
    let closestCenterEngagedBlocker = null;
    let closestCenterBlockerProj = Infinity;

    for (let i = 0; i < allies.length; i++) {
      const entry = allies[i];
      const relX = entry.x - ux;
      const relY = entry.y - uy;
      const proj = relX * rayCos + relY * raySin;

      if (proj > 0 && proj <= entry.effectiveLookahead + entry.radius) {
        const perpDist = Math.abs(-relX * raySin + relY * rayCos);
        const clearanceEnvelope = unitRadius + entry.radius + 6;
        if (perpDist < clearanceEnvelope) {
          const distFactor = 1 - (proj / (entry.effectiveLookahead + entry.radius + 1));
          const lateralFactor = 1 - (perpDist / clearanceEnvelope);
          blockerWeight += distFactor * lateralFactor * entry.priorityMult;

          if (
            trackCenterBlocker &&
            entry.isStationaryOrEngaged &&
            proj <= unitRadius * 3.5 + entry.radius &&
            perpDist <= unitRadius + entry.radius + 4 &&
            proj < closestCenterBlockerProj
          ) {
            closestCenterBlockerProj = proj;
            closestCenterEngagedBlocker = entry.entity;
          }
        }
      }
    }

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      let bx = obs.x;
      let by = obs.y;
      const obsRadius = obs.radius;

      // Support horizontal barricade segments if passed in obstacles
      if (obs.isSegment) {
        const projX = ux + rayCos * Math.min(unitRadius * 2.5, Math.max(0, (by - uy) / (Math.abs(raySin) > 1e-4 ? raySin : 1)));
        bx = Math.max(obs.minX, Math.min(obs.maxX, projX));
      }

      if (Math.hypot(bx - targetX, by - targetY) < 1e-6) {
        continue;
      }

      const relX = bx - ux;
      const relY = by - uy;
      const proj = relX * rayCos + relY * raySin;
      const obsLookahead = unitRadius * 2.5;

      if (proj > 0 && proj <= obsLookahead + obsRadius) {
        const perpDist = Math.abs(-relX * raySin + relY * rayCos);
        const clearanceEnvelope = unitRadius + obsRadius + 6;
        if (perpDist < clearanceEnvelope) {
          const distFactor = 1 - (proj / (obsLookahead + obsRadius + 1));
          const lateralFactor = 1 - (perpDist / clearanceEnvelope);
          blockerWeight += distFactor * lateralFactor * 1.0;
        }
      }
    }

    let wallWeight = 0;
    if (includeWalls) {
      const tipDist = unitRadius * 2.5;
      const tipX = ux + rayCos * tipDist;
      const tipY = uy + raySin * tipDist;
      const denom = Math.max(1, unitRadius);

      if (tipX < bounds.minX) {
        wallWeight += 0.8 + ((bounds.minX - tipX) / denom) * 1.25;
      } else if (tipX > bounds.maxX) {
        wallWeight += 0.8 + ((tipX - bounds.maxX) / denom) * 1.25;
      }

      if (tipY < unitRadius) {
        wallWeight += 0.6 + ((unitRadius - tipY) / denom);
      } else if (tipY > arenaHeight - unitRadius) {
        wallWeight += 0.6 + ((tipY - (arenaHeight - unitRadius)) / denom);
      }
    }

    void unitTeam;

    return {
      blockerWeight: blockerWeight,
      wallWeight: wallWeight,
      totalWeight: blockerWeight + wallWeight,
      closestCenterEngagedBlocker: closestCenterEngagedBlocker
    };
  }

  /**
   * Resolves a committed lateral X side (`-1` for `-X` left, `+1` for `+X` right) for steering
   * around `blocker` onto a lateral clearance waypoint outside `blockerRadius + unitRadius + 4`.
   *
   * @param {Object} params - Waypoint side resolution context.
   * @returns {number} Lateral X sign (`-1` or `+1`).
   */
  function resolveLateralWaypointSideX(params) {
    const unitX = params.unitX;
    const blockerX = params.blockerX;
    const clearanceDist = params.clearanceDist;
    const bounds = params.bounds;
    const isLeftLane = params.isLeftLane;
    const wallEdgeX = params.wallEdgeX;
    const unitRadius = params.unitRadius;
    const blockerRadius = params.blockerRadius;
    const lockedFlank = params.lockedFlank;
    const avoidance = params.avoidance;
    const isUser = params.isUser;

    const minX = bounds.minX;
    const maxX = bounds.maxX;

    // 1. Prefer locked circumferential flank side when active
    if (lockedFlank.hasLock && lockedFlank.side !== 0) {
      // Map rotational avoidanceSide (-1/+1) into lateral X direction (-1 for -X, +1 for +X)
      // User marches -Y (theta ~ -PI/2 -> +1 is +X, -1 is -X); Enemy marches +Y (theta ~ +PI/2 -> +1 is -X, -1 is +X)
      const lockedXSign = isUser ? lockedFlank.side : -lockedFlank.side;
      const lockedTargetX = blockerX + lockedXSign * clearanceDist;
      const lockedFits = lockedXSign < 0 ? (lockedTargetX >= minX - 1e-3) : (lockedTargetX <= maxX + 1e-3);
      if (lockedFits) {
        return lockedXSign;
      }
    }

    // 2. Preserve existing committed avoidanceSide while avoidanceTimer > 0 unless it breaches the lane wall
    if (avoidance.timer > 0 && avoidance.side !== 0) {
      const committedXSign = isUser ? avoidance.side : -avoidance.side;
      const committedTargetX = blockerX + committedXSign * clearanceDist;
      const committedFits = committedXSign < 0
        ? (committedTargetX >= minX - 1e-3)
        : (committedTargetX <= maxX + 1e-3);
      if (committedFits) {
        return committedXSign;
      }
    }

    // 3. Evaluate valid lane clearance on left (-1, -X) vs right (+1, +X)
    const leftWaypointX = blockerX - clearanceDist;
    const rightWaypointX = blockerX + clearanceDist;

    const leftAvailableSpace = blockerX - minX;
    const rightAvailableSpace = maxX - blockerX;
    const leftFits = leftWaypointX >= minX - 1e-3;
    const rightFits = rightWaypointX <= maxX + 1e-3;

    // Outer-wall pinch suppression when outerGap < unitRadius * 3.0
    const blockerOuterGap = Math.abs(blockerX - wallEdgeX) - blockerRadius;
    const isOuterPinched = blockerOuterGap < unitRadius * 3.0;
    const outerXSign = isLeftLane ? -1 : 1;
    const innerXSign = -outerXSign;

    if (isOuterPinched) {
      const innerFits = innerXSign < 0 ? leftFits : rightFits;
      if (innerFits) {
        return innerXSign;
      }
    }

    if (leftFits && !rightFits) return -1;
    if (rightFits && !leftFits) return 1;

    if (leftFits && rightFits) {
      // Bias toward the outer flank when open and unconstrained; otherwise choose wider clearance
      const outerSpace = outerXSign < 0 ? leftAvailableSpace : rightAvailableSpace;
      const innerSpace = innerXSign < 0 ? leftAvailableSpace : rightAvailableSpace;
      if (!isOuterPinched && outerSpace >= clearanceDist) {
        return outerXSign;
      }
      if (Math.abs(leftAvailableSpace - rightAvailableSpace) > 1e-3) {
        return leftAvailableSpace > rightAvailableSpace ? -1 : 1;
      }
      return unitX <= blockerX ? -1 : 1;
    }

    // Fallback when lane is narrower than 2 * clearanceDist: pick side with larger available gap
    if (Math.abs(leftAvailableSpace - rightAvailableSpace) > 1e-3) {
      return leftAvailableSpace > rightAvailableSpace ? -1 : 1;
    }
    return innerXSign;
  }

  /**
   * Calculates directional navigation angle using a 5-ray whisker fan, stationary/engaged
   * blocker detection with Lateral Clearance Waypoint / Tangent Steering (`blockerRadius + unitRadius + 4`)
   * until clearing the blocker's Y-plane, dual-side clearance scoring with outer-edge flanking weight
   * (suppressed when an intervening stationary/engaged blocker pinches the outer wall gap),
   * and per-unit sidestep hysteresis commitment timers.
   *
   * @param {Object} unit - Navigating player unit entity.
   * @param {number} targetX - Destination X coordinate.
   * @param {number} targetY - Destination Y coordinate.
   * @param {Array<Object>} [allies=[]] - Same-lane allies to evaluate for collision avoidance.
   * @param {Array<Object>} [obstacles=[]] - Obstacles in same lane.
   * @returns {number} Direct or adjusted navigation angle theta in radians.
   */
  function getNavigatedTargetAngle(unit, targetX, targetY, allies = [], obstacles = []) {
    if (!unit || typeof unit !== 'object') return 0;

    const fallbackAngle = (typeof unit.facingAngle === 'number' && Number.isFinite(unit.facingAngle))
      ? unit.facingAngle
      : 0;

    if (
      typeof unit.x !== 'number' || !Number.isFinite(unit.x) ||
      typeof unit.y !== 'number' || !Number.isFinite(unit.y) ||
      typeof targetX !== 'number' || !Number.isFinite(targetX) ||
      typeof targetY !== 'number' || !Number.isFinite(targetY)
    ) {
      return fallbackAngle;
    }

    const dx = targetX - unit.x;
    const dy = targetY - unit.y;
    const distToTarget = Math.hypot(dx, dy);
    if (distToTarget < 1e-6) {
      return fallbackAngle;
    }

    const arena = getEngineArena();
    const unitMod = getEngineUnit();

    const arenaWidth = (arena && arena.VIRTUAL_BOUNDS && typeof arena.VIRTUAL_BOUNDS.WIDTH === 'number')
      ? arena.VIRTUAL_BOUNDS.WIDTH
      : 1000;
    const arenaHeight = (arena && arena.VIRTUAL_BOUNDS && typeof arena.VIRTUAL_BOUNDS.HEIGHT === 'number')
      ? arena.VIRTUAL_BOUNDS.HEIGHT
      : 1250;

    const theta = Math.atan2(dy, dx);
    const thetaCos = Math.cos(theta);
    const thetaSin = Math.sin(theta);

    const unitRadius = safeGetUnitRadius(arena, unit);
    const unitLane = safeGetStandardizedLane(arena, unit, arenaWidth);
    const unitTeam = (arena && typeof arena.getNormalizedTeam === 'function')
      ? arena.getNormalizedTeam(unit)
      : String(unit.team || unit.side || '').toLowerCase();
    const isUser = (arena && typeof arena.isUserSide === 'function')
      ? arena.isUserSide(unit)
      : (unitTeam === 'user' || unitTeam === 'player' || unitTeam === 'blue' || unitTeam === 'ally');

    const bounds = resolveLaneBoundsSafe(arena, unitLane, unitRadius, arenaWidth);
    const avoidance = getAvoidanceState(unit);
    const lockedFlank = getLockedFlankState(unit);
    const isLeftLane = unitLane === 'left';
    const wallEdgeX = isLeftLane ? 0 : arenaWidth;

    const safeAllies = Array.isArray(allies) ? allies : [];
    const safeObstacles = Array.isArray(obstacles) ? obstacles : [];

    // Pre-filter active same-lane colliding allies, identify stationary/engaged blockers,
    // check forward corridor presence for hysteresis retention, and inspect outer-wall gap pinching
    const activeAllyBlockers = [];
    const forwardCorridorRange = unitRadius * 2.5;
    let hasForwardBlockerWithinHysteresisRange = false;
    let isOuterFlankPinchedByBlocker = false;

    for (let i = 0; i < safeAllies.length; i++) {
      const other = safeAllies[i];
      if (!other || isSameUnitRef(other, unit)) continue;
      if (unitMod && typeof unitMod.isUnitInactive === 'function' && unitMod.isUnitInactive(other)) continue;
      if (other.isDead || other.despawned || other.breached || other.hasReachedZone) continue;
      if (isNonCollidingUnit(other)) continue;
      if (typeof other.x !== 'number' || !Number.isFinite(other.x) || typeof other.y !== 'number' || !Number.isFinite(other.y)) {
        continue;
      }

      if (arena && typeof arena.isSameLane === 'function') {
        if (!arena.isSameLane(unitLane, safeGetStandardizedLane(arena, other, arenaWidth))) {
          continue;
        }
      }

      const dist = safeGetDistance(arena, unit.x, unit.y, other.x, other.y);
      if (!Number.isFinite(dist) || dist < 1e-6) continue;

      const blockerRadius = safeGetUnitRadius(arena, other);
      const stationaryOrEngaged = isStationaryOrEngagedBlocker(other);

      activeAllyBlockers.push({
        entity: other,
        x: other.x,
        y: other.y,
        radius: blockerRadius,
        isStationaryOrEngaged: stationaryOrEngaged,
        effectiveLookahead: stationaryOrEngaged ? (unitRadius * 3.5) : (unitRadius * 2.5),
        priorityMult: stationaryOrEngaged ? 1.5 : 1.0
      });

      if (stationaryOrEngaged) {
        const relX = other.x - unit.x;
        const relY = other.y - unit.y;
        const longitudinalProj = relX * thetaCos + relY * thetaSin;
        const lateralOffset = Math.abs(-relX * thetaSin + relY * thetaCos);

        // Check whether stationary/engaged ally remains within unitRadius * 2.5 of the forward path
        if (
          longitudinalProj >= 0 &&
          longitudinalProj <= forwardCorridorRange &&
          lateralOffset <= forwardCorridorRange
        ) {
          hasForwardBlockerWithinHysteresisRange = true;
        }

        // Check whether an intervening stationary/engaged ally lies between unit and target
        // and pinches the unobstructed gap between its outer edge and the outer arena wall
        const lateralCorridorEnvelope = unitRadius + blockerRadius + 12;
        if (
          longitudinalProj > 0 &&
          longitudinalProj < distToTarget + blockerRadius &&
          lateralOffset <= lateralCorridorEnvelope
        ) {
          const blockerOuterWallGap = Math.abs(other.x - wallEdgeX) - blockerRadius;
          if (blockerOuterWallGap < unitRadius * 3.0) {
            isOuterFlankPinchedByBlocker = true;
          }
        }
      }
    }

    // Pre-filter active same-lane obstacles/barricades
    const activeObstacleBlockers = [];
    for (let i = 0; i < safeObstacles.length; i++) {
      const obs = safeObstacles[i];
      if (!obs || isSameUnitRef(obs, unit) || obs.isDead === true || obs.expired === true || obs.active === false) {
        continue;
      }
      if (
        (obs.main_stats || typeof obs.health_current === 'number') &&
        unitMod &&
        typeof unitMod.isUnitInactive === 'function' &&
        unitMod.isUnitInactive(obs)
      ) {
        continue;
      }

      if (arena && typeof arena.isSameLane === 'function' && obs.lane) {
        if (!arena.isSameLane(unitLane, obs)) {
          continue;
        }
      }

      // Check barricade segment vs circular obstacle
      if (typeof obs.x === 'number' && Number.isFinite(obs.x) && typeof obs.y === 'number' && Number.isFinite(obs.y)) {
        const dist = safeGetDistance(arena, unit.x, unit.y, obs.x, obs.y);
        if (!Number.isFinite(dist) || dist < 1e-6) continue;
        activeObstacleBlockers.push({
          isSegment: false,
          x: obs.x,
          y: obs.y,
          radius: safeGetUnitRadius(arena, obs)
        });
      } else if (
        typeof obs.y === 'number' && Number.isFinite(obs.y) &&
        ((typeof obs.startX === 'number' && typeof obs.endX === 'number') ||
         (typeof obs.x1 === 'number' && typeof obs.x2 === 'number'))
      ) {
        const rawPassTeam = obs.passableByTeam || obs.ownerTeam || obs.team;
        const normPassTeam = (arena && typeof arena.normalizeTeam === 'function')
          ? arena.normalizeTeam(rawPassTeam)
          : String(rawPassTeam || '').toLowerCase();
        if (normPassTeam && unitTeam && normPassTeam === unitTeam) {
          continue;
        }
        const sX = typeof obs.startX === 'number' ? obs.startX : obs.x1;
        const eX = typeof obs.endX === 'number' ? obs.endX : obs.x2;
        activeObstacleBlockers.push({
          isSegment: true,
          x: (sX + eX) * 0.5,
          y: obs.y,
          minX: Math.min(sX, eX),
          maxX: Math.max(sX, eX),
          radius: ((typeof obs.thickness === 'number' && obs.thickness > 0) ? obs.thickness : 24) * 0.5
        });
      }
    }

    // Cast 5-ray whisker fan centered on direct heading theta
    const rayAngles = new Array(WHISKER_RAY_OFFSETS.length);
    const rayBlockWeights = new Array(WHISKER_RAY_OFFSETS.length);
    const rayBlockerOnlyWeights = new Array(WHISKER_RAY_OFFSETS.length);

    let blendX = 0;
    let blendY = 0;
    let centerEngagedBlocker = null;

    for (let rIdx = 0; rIdx < WHISKER_RAY_OFFSETS.length; rIdx++) {
      const rAngle = theta + WHISKER_RAY_OFFSETS[rIdx];
      rayAngles[rIdx] = rAngle;

      const evalRes = evaluateWhiskerRay({
        ux: unit.x,
        uy: unit.y,
        rayAngle: rAngle,
        unitRadius: unitRadius,
        unitTeam: unitTeam,
        allies: activeAllyBlockers,
        obstacles: activeObstacleBlockers,
        bounds: bounds,
        arenaHeight: arenaHeight,
        targetX: targetX,
        targetY: targetY,
        includeWalls: true,
        trackCenterBlocker: rIdx === 0
      });

      if (rIdx === 0 && evalRes.closestCenterEngagedBlocker) {
        centerEngagedBlocker = evalRes.closestCenterEngagedBlocker;
      }

      rayBlockWeights[rIdx] = evalRes.totalWeight;
      rayBlockerOnlyWeights[rIdx] = evalRes.blockerWeight;

      const openWeight = 1 / (1 + evalRes.totalWeight * 3);
      blendX += Math.cos(rAngle) * openWeight;
      blendY += Math.sin(rAngle) * openWeight;
    }

    // ========================================================================
    // LATERAL CLEARANCE WAYPOINT / TANGENT STEERING FOR ENGAGED/STATIONARY BLOCKER
    // ========================================================================
    let trackedBlocker = centerEngagedBlocker || null;

    if (!trackedBlocker && avoidance.timer > 0) {
      const storedBlocker = getAvoidanceBlocker(unit);
      if (storedBlocker && typeof storedBlocker === 'object') {
        const isStoredInactive = Boolean(
          (unitMod && typeof unitMod.isUnitInactive === 'function' && unitMod.isUnitInactive(storedBlocker)) ||
          storedBlocker.isDead ||
          storedBlocker.despawned ||
          storedBlocker.breached ||
          storedBlocker.hasReachedZone ||
          isNonCollidingUnit(storedBlocker)
        );

        if (
          !isStoredInactive &&
          typeof storedBlocker.x === 'number' && Number.isFinite(storedBlocker.x) &&
          typeof storedBlocker.y === 'number' && Number.isFinite(storedBlocker.y)
        ) {
          trackedBlocker = storedBlocker;
        } else {
          syncAvoidanceBlocker(unit, null);
        }
      }
    }

    if (trackedBlocker) {
      const blockerX = trackedBlocker.x;
      const blockerY = trackedBlocker.y;
      const blockerRadius = safeGetUnitRadius(arena, trackedBlocker);

      const unitDistY = Math.abs(unit.y - targetY);
      const blockerDistY = Math.abs(blockerY - targetY);
      const hasClearedBlockerYPlane = unitDistY <= blockerDistY;

      if (hasClearedBlockerYPlane) {
        // Unit has cleared the blocker's Y-plane: release lateral waypoint and close onto target
        syncAvoidanceBlocker(unit, null);
        if (!lockedFlank.hasLock) {
          syncAvoidanceState(unit, 0, 0);
        }
        return theta;
      }

      // Compute committed lateral X sign (-1 for -X left, +1 for +X right)
      const clearanceDist = blockerRadius + unitRadius + 4;
      const committedSideX = resolveLateralWaypointSideX({
        unitX: unit.x,
        blockerX: blockerX,
        clearanceDist: clearanceDist,
        bounds: bounds,
        isLeftLane: isLeftLane,
        wallEdgeX: wallEdgeX,
        unitRadius: unitRadius,
        blockerRadius: blockerRadius,
        lockedFlank: lockedFlank,
        avoidance: avoidance,
        isUser: isUser
      });

      // Map lateral X sign back into rotational avoidanceSide convention for hysteresis synchronization
      const committedRotationalSide = isUser ? committedSideX : -committedSideX;
      const nextTimer = (avoidance.timer > 0 && avoidance.side === committedRotationalSide)
        ? avoidance.timer
        : DEFAULT_AVOIDANCE_COMMIT_DURATION;

      syncAvoidanceBlocker(unit, trackedBlocker);
      syncAvoidanceState(unit, committedRotationalSide, nextTimer);

      const rawWaypointX = blockerX + committedSideX * clearanceDist;
      let clampedWaypointX = Math.max(bounds.minX, Math.min(bounds.maxX, rawWaypointX));
      if (arena && typeof arena.clampToLane === 'function') {
        const clampedPt = arena.clampToLane(rawWaypointX, blockerY, unitRadius, unitLane, arenaWidth, arenaHeight);
        if (clampedPt && typeof clampedPt.x === 'number' && Number.isFinite(clampedPt.x)) {
          clampedWaypointX = clampedPt.x;
        }
      }
      const waypointY = blockerY;

      const distToWaypoint = Math.hypot(clampedWaypointX - unit.x, waypointY - unit.y);
      if (distToWaypoint > 1e-4) {
        return Math.atan2(waypointY - unit.y, clampedWaypointX - unit.x);
      }

      return theta;
    }

    const centerBlockerWeight = rayBlockerOnlyWeights[0];

    // Enforce locked circumferential flank side while timer is active
    let activeAvoidanceTimer = avoidance.timer;
    let activeAvoidanceSide = avoidance.side;
    if (lockedFlank.hasLock && lockedFlank.side !== 0) {
      if (activeAvoidanceTimer > 0) {
        activeAvoidanceSide = lockedFlank.side;
        syncAvoidanceState(unit, activeAvoidanceSide, activeAvoidanceTimer);
      } else if (centerBlockerWeight > 1e-4 || hasForwardBlockerWithinHysteresisRange) {
        activeAvoidanceSide = lockedFlank.side;
        activeAvoidanceTimer = DEFAULT_AVOIDANCE_COMMIT_DURATION;
        syncAvoidanceState(unit, activeAvoidanceSide, activeAvoidanceTimer);
      }
    }

    const hasActiveHysteresis = activeAvoidanceTimer > 0 && activeAvoidanceSide !== 0;

    // Fast path when center ray is clear: only clear hysteresis if timer expired AND no
    // stationary/combat-engaged ally remains within unitRadius * 2.5 of the forward path
    if (centerBlockerWeight <= 1e-4) {
      if (activeAvoidanceTimer <= 0 && !hasForwardBlockerWithinHysteresisRange) {
        syncAvoidanceState(unit, 0, 0);
        return theta;
      }
      if (!hasActiveHysteresis) {
        syncAvoidanceState(unit, 0, 0);
        return theta;
      }
      // Keep avoidanceSide locked and steer along the committed sidestep direction
      // rather than snapping prematurely back onto direct centerline theta
      syncAvoidanceState(unit, activeAvoidanceSide, activeAvoidanceTimer);
    }

    const blendedAngle = (Math.hypot(blendX, blendY) > 1e-6)
      ? Math.atan2(blendY, blendX)
      : theta;

    // Evaluate dual-side candidate angles plus the 5-ray blended angle
    const candidates = new Array(CANDIDATE_STEER_OFFSETS.length + 1);
    for (let cIdx = 0; cIdx < CANDIDATE_STEER_OFFSETS.length; cIdx++) {
      candidates[cIdx] = theta + CANDIDATE_STEER_OFFSETS[cIdx];
    }
    candidates[CANDIDATE_STEER_OFFSETS.length] = blendedAngle;

    const probeDist = unitRadius * 2.5;
    const midX = bounds.midX;
    const usableHalfWidth = Math.max(1, bounds.maxX - bounds.minX);
    const outerFlankWeight = isOuterFlankPinchedByBlocker ? 0.55 : 1.45;
    const innerCorridorWeight = isOuterFlankPinchedByBlocker ? 1.15 : 0.75;
    const pinchThreshold = 0.35 * unitRadius;
    const committedSide = hasActiveHysteresis ? activeAvoidanceSide : 0;

    // Determine whether the committed avoidanceSide directly breaches a hard arena/lane boundary
    let committedSideHitsHardBoundary = false;
    if (committedSide !== 0) {
      const checkAngle = theta + committedSide * (Math.PI / 6);
      const checkPx = unit.x + Math.cos(checkAngle) * probeDist;
      const checkPy = unit.y + Math.sin(checkAngle) * probeDist;
      const checkClampedPx = Math.max(bounds.minX, Math.min(bounds.maxX, checkPx));
      const checkOuterClearance = isLeftLane
        ? Math.max(0, checkClampedPx - bounds.minX)
        : Math.max(0, bounds.maxX - checkClampedPx);
      const checkInnerClearance = isLeftLane
        ? Math.max(0, bounds.maxX - checkClampedPx)
        : Math.max(0, checkClampedPx - bounds.minX);

      if (
        checkPx < bounds.minX ||
        checkPx > bounds.maxX ||
        checkPy < unitRadius ||
        checkPy > arenaHeight - unitRadius ||
        checkOuterClearance < pinchThreshold ||
        checkInnerClearance < pinchThreshold
      ) {
        committedSideHitsHardBoundary = true;
      }
    }

    let bestAngle = blendedAngle;
    let bestScore = -Infinity;
    let bestSide = 0;

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const candAngle = candidates[cIdx];
      const deltaFromTheta = normalizeAngle(candAngle - theta);
      const side = Math.abs(deltaFromTheta) < 1e-4 ? 0 : (Math.sin(deltaFromTheta) >= 0 ? 1 : -1);

      // While avoidanceTimer > 0 and avoidanceSide !== 0, never flip to -avoidanceSide
      // unless the committed side directly breaches a hard arena/lane boundary (< unitRadius * 0.35)
      if (
        committedSide !== 0 &&
        side !== 0 &&
        side !== committedSide &&
        !committedSideHitsHardBoundary
      ) {
        continue;
      }

      const px = unit.x + Math.cos(candAngle) * probeDist;
      const py = unit.y + Math.sin(candAngle) * probeDist;

      let score = 0;
      let isHardBlockedByWall = false;

      // 1. Wall & Midline Trap Penalty
      if (px < bounds.minX) {
        isHardBlockedByWall = true;
        score -= 130 + (bounds.minX - px) * 2.5;
      } else if (px > bounds.maxX) {
        isHardBlockedByWall = true;
        score -= 130 + (px - bounds.maxX) * 2.5;
      }

      if (py < unitRadius) {
        isHardBlockedByWall = true;
        score -= 90 + (unitRadius - py) * 2.0;
      } else if (py > arenaHeight - unitRadius) {
        isHardBlockedByWall = true;
        score -= 90 + (py - (arenaHeight - unitRadius)) * 2.0;
      }

      // Midline trap zone penalty
      if (isLeftLane) {
        const trapDepth = px - (midX - 1.25 * unitRadius);
        if (trapDepth > 0) {
          score -= 35 + (trapDepth / Math.max(1, unitRadius)) * 45;
        }
      } else {
        const trapDepth = (midX + 1.25 * unitRadius) - px;
        if (trapDepth > 0) {
          score -= 35 + (trapDepth / Math.max(1, unitRadius)) * 45;
        }
      }

      // 2. Explicit Outer-Edge Flanking Space Weighting (1.45x outer flank when open;
      // suppressed & penalized when an intervening stationary/engaged blocker pinches the outer wall gap)
      const clampedPx = Math.max(bounds.minX, Math.min(bounds.maxX, px));
      const outerWallClearance = isLeftLane
        ? Math.max(0, clampedPx - bounds.minX)
        : Math.max(0, bounds.maxX - clampedPx);
      const innerWallClearance = isLeftLane
        ? Math.max(0, bounds.maxX - clampedPx)
        : Math.max(0, clampedPx - bounds.minX);

      // Outer flank corridor ratio is highest on the open outer flank and lowest near the midline
      const outerFlankRatio = innerWallClearance / usableHalfWidth;
      const innerCorridorRatio = outerWallClearance / usableHalfWidth;
      score += 28 * (outerFlankWeight * outerFlankRatio + innerCorridorWeight * innerCorridorRatio);

      // When the outer corridor is pinched by a stationary/engaged blocker, penalize candidate
      // angles steering toward the outer wall and reward steering toward the open inner side
      if (isOuterFlankPinchedByBlocker) {
        const lateralDeltaX = px - unit.x;
        const movesTowardOuterWall = isLeftLane ? (lateralDeltaX < -1e-3) : (lateralDeltaX > 1e-3);
        const preferredInnerSide = isUser
          ? (isLeftLane ? 1 : -1)
          : (isLeftLane ? -1 : 1);
        const isOuterSideTurn = (side !== 0 && side !== preferredInnerSide);

        if (movesTowardOuterWall || isOuterSideTurn) {
          score -= 95;
        } else if (side === preferredInnerSide) {
          score += 32;
        }
      }

      // Pinch guard if candidate presses directly into the outer boundary wall
      if (outerWallClearance < pinchThreshold) {
        score -= (1 - (outerWallClearance / Math.max(1, pinchThreshold))) * 24;
      }

      // 3. Corridor Density Penalty along candidate ray
      const candRay = evaluateWhiskerRay({
        ux: unit.x,
        uy: unit.y,
        rayAngle: candAngle,
        unitRadius: unitRadius,
        unitTeam: unitTeam,
        allies: activeAllyBlockers,
        obstacles: activeObstacleBlockers,
        bounds: bounds,
        arenaHeight: arenaHeight,
        targetX: targetX,
        targetY: targetY,
        includeWalls: false
      });
      score -= candRay.blockerWeight * 55;

      // 4. Mild angular deviation penalty so units do not over-steer unnecessarily
      score -= Math.abs(deltaFromTheta) * 8;

      // 5. Sidestep Hysteresis Commitment Bonus & Locked Flank Enforcement
      if (hasActiveHysteresis) {
        if (side === committedSide && !isHardBlockedByWall) {
          score += lockedFlank.hasLock ? 60 : 28;
        } else if (side !== 0 && side !== committedSide) {
          score -= 220;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestAngle = candAngle;
        bestSide = side;
      }
    }

    // Commit or maintain sidestep hysteresis side & timer without reversing committed avoidanceSide
    if (centerBlockerWeight > 1e-4) {
      let resolvedSide;
      if (hasActiveHysteresis && !committedSideHitsHardBoundary) {
        resolvedSide = committedSide;
      } else if (lockedFlank.hasLock && lockedFlank.side !== 0 && !committedSideHitsHardBoundary) {
        resolvedSide = lockedFlank.side;
      } else {
        resolvedSide = bestSide !== 0
          ? bestSide
          : (Math.sin(normalizeAngle(bestAngle - theta)) >= 0 ? 1 : -1);
      }

      if (!hasActiveHysteresis) {
        syncAvoidanceState(unit, resolvedSide, DEFAULT_AVOIDANCE_COMMIT_DURATION);
      } else {
        syncAvoidanceState(unit, resolvedSide, activeAvoidanceTimer);
      }
    } else if (hasActiveHysteresis && (hasForwardBlockerWithinHysteresisRange || activeAvoidanceTimer > 0)) {
      const lockedSide = committedSide;
      if (bestSide !== lockedSide) {
        let lockedBestAngle = theta + lockedSide * (Math.PI / 6);
        let lockedBestScore = -Infinity;
        for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
          const candAngle = candidates[cIdx];
          const deltaFromTheta = normalizeAngle(candAngle - theta);
          const side = Math.abs(deltaFromTheta) < 1e-4 ? 0 : (Math.sin(deltaFromTheta) >= 0 ? 1 : -1);
          if (side !== lockedSide) continue;
          const candRay = evaluateWhiskerRay({
            ux: unit.x,
            uy: unit.y,
            rayAngle: candAngle,
            unitRadius: unitRadius,
            unitTeam: unitTeam,
            allies: activeAllyBlockers,
            obstacles: activeObstacleBlockers,
            bounds: bounds,
            arenaHeight: arenaHeight,
            targetX: targetX,
            targetY: targetY,
            includeWalls: true
          });
          const lockedScore = -candRay.totalWeight * 55 - Math.abs(deltaFromTheta) * 8;
          if (lockedScore > lockedBestScore) {
            lockedBestScore = lockedScore;
            lockedBestAngle = candAngle;
          }
        }
        bestAngle = lockedBestAngle;
      }
      syncAvoidanceState(unit, lockedSide, activeAvoidanceTimer);
    }

    return bestAngle;
  }

  /**
   * Calculates movement step vector toward target coordinates using pathfinding and sidestepping.
   *
   * @param {Object} unit - Navigating player unit entity.
   * @param {number} targetX - Target destination X coordinate.
   * @param {number} targetY - Target destination Y coordinate.
   * @param {number} dt - Frame delta time in seconds.
   * @param {Array<Object>} [allies=[]] - Same-lane allies for blocker avoidance.
   * @param {Array<Object>} [obstacles=[]] - Same-lane obstacles.
   * @returns {{ dx: number, dy: number, theta: number }} Spatial step displacement vector.
   */
  function getNavigatedTarget(unit, targetX, targetY, dt, allies = [], obstacles = []) {
    if (!unit || typeof unit !== 'object') return { dx: 0, dy: 0, theta: 0 };

    const fallbackTheta = (typeof unit.facingAngle === 'number' && Number.isFinite(unit.facingAngle))
      ? unit.facingAngle
      : 0;

    if (
      typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0 ||
      typeof unit.x !== 'number' || !Number.isFinite(unit.x) ||
      typeof unit.y !== 'number' || !Number.isFinite(unit.y) ||
      typeof targetX !== 'number' || !Number.isFinite(targetX) ||
      typeof targetY !== 'number' || !Number.isFinite(targetY)
    ) {
      return { dx: 0, dy: 0, theta: fallbackTheta };
    }

    // Decrement per-unit sidestep commitment timer for this frame step
    tickAvoidanceTimer(unit, dt);

    const effectiveSpeed = calculateEffectiveSpeed(unit);
    if (!Number.isFinite(effectiveSpeed) || effectiveSpeed <= 0) {
      return { dx: 0, dy: 0, theta: fallbackTheta };
    }

    const frameDistance = effectiveSpeed * dt;
    if (!Number.isFinite(frameDistance) || frameDistance <= 0) {
      return { dx: 0, dy: 0, theta: fallbackTheta };
    }

    const arena = getEngineArena();
    const distToTarget = safeGetDistance(arena, unit.x, unit.y, targetX, targetY);
    if (!Number.isFinite(distToTarget) || distToTarget < 1e-6) {
      return { dx: 0, dy: 0, theta: fallbackTheta };
    }

    if (distToTarget <= frameDistance) {
      const dx = targetX - unit.x;
      const dy = targetY - unit.y;
      const theta = Math.atan2(dy, dx);
      return {
        dx: dx,
        dy: dy,
        theta: theta
      };
    }

    const theta = getNavigatedTargetAngle(unit, targetX, targetY, allies, obstacles);
    const dx = frameDistance * Math.cos(theta);
    const dy = frameDistance * Math.sin(theta);

    return { dx, dy, theta };
  }

  /**
   * Resolves a dynamic lateral march X coordinate within the unit's half-arena lane
   * (`25%`, `50%`, or `75%` sub-corridors) via `EngineArena.getLaneCorridorX` with inline fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {Object} unit - Marching unit entity.
   * @param {Array<Object>} allies - Same-lane allies.
   * @param {number} arenaWidth - Virtual arena width.
   * @returns {number} Clamped target X coordinate for damage-zone march.
   */
  function resolveMarchCorridorX(arena, unit, allies, arenaWidth) {
    if (arena && typeof arena.getLaneCorridorX === 'function') {
      const corridorX = arena.getLaneCorridorX(unit, allies, arenaWidth);
      if (typeof corridorX === 'number' && Number.isFinite(corridorX)) {
        return corridorX;
      }
    }

    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : 1000;
    const halfWidth = width * 0.5;
    const lane = safeGetStandardizedLane(arena, unit, width);
    const radius = safeGetUnitRadius(arena, unit);
    const bounds = resolveLaneBoundsSafe(arena, lane, radius, width);

    const baseOffset = lane === 'left' ? 0 : halfWidth;
    const fractions = [0.25, 0.50, 0.75];
    const corridors = fractions.map(function (f) {
      return Math.max(bounds.minX, Math.min(bounds.maxX, baseOffset + halfWidth * f));
    });

    const safeAllies = Array.isArray(allies) ? allies : [];
    const proximityThreshold = radius * 1.35;
    let bestCorridorX = corridors[0];
    let lowestCongestion = Infinity;

    for (let c = 0; c < corridors.length; c++) {
      const cx = corridors[c];
      let count = 0;
      for (let i = 0; i < safeAllies.length; i++) {
        const ally = safeAllies[i];
        if (!ally || isSameUnitRef(ally, unit) || isNonCollidingUnit(ally)) continue;
        if (typeof ally.x === 'number' && Math.abs(ally.x - cx) <= proximityThreshold) {
          count++;
        }
      }
      if (count < lowestCongestion) {
        lowestCongestion = count;
        bestCorridorX = cx;
      }
    }

    return bestCorridorX;
  }

  /**
   * Computes the signed `avoidanceSide` (-1 or +1) steering `unit` toward `approachPoint`
   * relative to the direct vector `(targetX - unit.x, targetY - unit.y)`, matching the exact
   * sign convention `Math.sin(normalizeAngle(candAngle - theta)) >= 0 ? 1 : -1` used in
   * `getNavigatedTargetAngle` (cross product `dx * (approachY - unit.y) - dy * (approachX - unit.x)`).
   *
   * @param {Object} unit - Pursuing unit entity.
   * @param {number} targetX - Engaged enemy target X coordinate.
   * @param {number} targetY - Engaged enemy target Y coordinate.
   * @param {number} approachX - Circumferential approach X coordinate.
   * @param {number} approachY - Circumferential approach Y coordinate.
   * @param {boolean} isUser - True if unit belongs to `'user'` side marching `-Y`.
   * @returns {number} Signed flanking side (-1 or +1).
   */
  function computeFlankAvoidanceSide(unit, targetX, targetY, approachX, approachY, isUser) {
    const dx = targetX - unit.x;
    const dy = targetY - unit.y;
    const apDx = approachX - unit.x;
    const apDy = approachY - unit.y;

    // 2D cross product (directVec x approachVec) has the exact sign of sin(thetaApproach - thetaDirect)
    const cross = dx * apDy - dy * apDx;
    if (Math.abs(cross) > 1e-4) {
      return cross > 0 ? 1 : -1;
    }

    // Fallback using lateral X offset mapped into team march heading
    // User marches -Y (theta ~ -PI/2 -> +X is +1); Enemy marches +Y (theta ~ +PI/2 -> +X is -1)
    const lateralX = approachX - unit.x;
    if (Math.abs(lateralX) > 1e-4) {
      return isUser ? (lateralX > 0 ? 1 : -1) : (lateralX > 0 ? -1 : 1);
    }

    return isUser ? 1 : -1;
  }

  /**
   * Resolves a circumferential flanking approach point around an engaged enemy target
   * when `>= 2` same-team, same-lane melee allies (`attack_range <= 1`) pursue the same target.
   * Delegates to `EngineArena.getCircumferentialApproachPoint` when available, with inline fallback.
   *
   * @param {Object} arena - Resolved EngineArena module or null.
   * @param {Object} unitMod - Resolved EngineUnit module or null.
   * @param {Object} unit - Pursuing melee unit entity.
   * @param {Object} activeTarget - Engaged enemy target entity.
   * @param {Array<Object>} allies - Same-lane allies list.
   * @param {number} arenaWidth - Virtual arena width.
   * @param {number} arenaHeight - Virtual arena height.
   * @returns {{ isFlanking: boolean, x: number, y: number, angle: number, slotIndex: number }} Resolved approach coordinates.
   */
  function resolveMeleeFlankApproach(arena, unitMod, unit, activeTarget, allies, arenaWidth, arenaHeight) {
    const targetX = activeTarget.x;
    const targetY = activeTarget.y;
    const directAngle = Math.atan2(targetY - unit.y, targetX - unit.x);

    const unitTeam = (arena && typeof arena.getNormalizedTeam === 'function')
      ? arena.getNormalizedTeam(unit)
      : String(unit.team || unit.side || '').toLowerCase();
    const unitLane = safeGetStandardizedLane(arena, unit, arenaWidth);

    const safeAllies = Array.isArray(allies) ? allies : [];
    const pursuingMeleeAllies = [unit];

    for (let i = 0; i < safeAllies.length; i++) {
      const ally = safeAllies[i];
      if (!ally || isSameUnitRef(ally, unit)) continue;
      if (unitMod && typeof unitMod.isUnitInactive === 'function' && unitMod.isUnitInactive(ally)) continue;
      if (ally.isDead || ally.despawned || ally.breached || ally.hasReachedZone) continue;
      if (isNonCollidingUnit(ally)) continue;

      if (arena && typeof arena.getNormalizedTeam === 'function' && unitTeam) {
        if (arena.getNormalizedTeam(ally) !== unitTeam) continue;
      }
      if (arena && typeof arena.isSameLane === 'function') {
        if (!arena.isSameLane(unitLane, safeGetStandardizedLane(arena, ally, arenaWidth))) continue;
      }
      if (getUnitAttackRangeGrid(ally) > 1) continue;

      const innerAlly = getInnerUnit(ally);
      const allyTarget =
        ally.activeTarget ||
        ally.target ||
        ally.currentTarget ||
        (innerAlly && (innerAlly.activeTarget || innerAlly.target || innerAlly.currentTarget)) ||
        null;

      if (allyTarget && isSameUnitRef(allyTarget, activeTarget)) {
        pursuingMeleeAllies.push(ally);
      }
    }

    if (pursuingMeleeAllies.length < 2) {
      return { isFlanking: false, x: targetX, y: targetY, angle: directAngle, slotIndex: 0 };
    }

    if (arena && typeof arena.getCircumferentialApproachPoint === 'function') {
      const pt = arena.getCircumferentialApproachPoint(unit, activeTarget, pursuingMeleeAllies, arenaWidth, arenaHeight);
      if (pt && typeof pt.x === 'number' && Number.isFinite(pt.x) && typeof pt.y === 'number' && Number.isFinite(pt.y)) {
        const resolvedSlot = (typeof pt.slotIndex === 'number' && Number.isFinite(pt.slotIndex)) ? pt.slotIndex : 0;
        const resolvedAngle = (typeof pt.angle === 'number' && Number.isFinite(pt.angle))
          ? pt.angle
          : Math.atan2(pt.y - targetY, pt.x - targetX);
        return { isFlanking: true, x: pt.x, y: pt.y, angle: resolvedAngle, slotIndex: resolvedSlot };
      }
    }

    // Inline fallback: slot pursuers around outer-half ring of radius (r_attacker + r_target + 5)
    pursuingMeleeAllies.sort(function (a, b) {
      const distA = (typeof a.x === 'number' && typeof a.y === 'number') ? Math.hypot(targetX - a.x, targetY - a.y) : Infinity;
      const distB = (typeof b.x === 'number' && typeof b.y === 'number') ? Math.hypot(targetX - b.x, targetY - b.y) : Infinity;
      return distA - distB;
    });

    const slotIndex = Math.max(0, pursuingMeleeAllies.findIndex(function (m) {
      return isSameUnitRef(m, unit);
    }));

    const rAttacker = safeGetUnitRadius(arena, unit);
    const rTarget = safeGetUnitRadius(arena, activeTarget);
    const ringRadius = rAttacker + rTarget + 5;

    const candidateAngles = unitLane === 'left'
      ? [Math.PI, (2 * Math.PI) / 3, -(2 * Math.PI) / 3, Math.PI / 2, -Math.PI / 2, 0]
      : [0, Math.PI / 3, -Math.PI / 3, Math.PI / 2, -Math.PI / 2, Math.PI];

    const chosenAngle = candidateAngles[slotIndex % candidateAngles.length];
    const rawX = targetX + Math.cos(chosenAngle) * ringRadius;
    const rawY = targetY + Math.sin(chosenAngle) * ringRadius;

    if (arena && typeof arena.clampToLane === 'function') {
      const clamped = arena.clampToLane(rawX, rawY, rAttacker, unitLane, arenaWidth, arenaHeight);
      if (clamped && typeof clamped.x === 'number' && typeof clamped.y === 'number') {
        return { isFlanking: true, x: clamped.x, y: clamped.y, angle: chosenAngle, slotIndex: slotIndex };
      }
    }

    return { isFlanking: true, x: rawX, y: rawY, angle: chosenAngle, slotIndex: slotIndex };
  }

  /* ==========================================================================
     SECTION 3: FORCED CROWD-CONTROL DISPLACEMENT
     ========================================================================== */

  /**
   * Applies Forced Crowd-Control Movement Vectors.
   * Ignores visual-effect-only / effect-immune units (such as an attached Seraph) and
   * clears any stale forced-movement references on them.
   * Supports external forced pull/drag (`unit.forcedPull`, which displaces units even while stunned/rooted)
   * as well as EngineStatus properties (`forcedMoveTarget`, `forcedMoveDirection`).
   *
   * - Forced Pull/Drag: Displaces unit directly toward pull target/caster or (targetX, targetY) at pull speed,
   *   clamping cleanly at stopDistance without overwriting combat facingAngle. Supports `stopDistance: 0`
   *   and continuous wave-drag pulls (`isWaveDrag` / `keepAliveUntilCleared`), where `EngineHazards.updateLaneWaves`
   *   already displaces caught units by the wave's per-frame `waveDeltaY` so `applyForcedCCMovement` acts
   *   solely as a crowd-control lock without double-translating `unit.x` or `unit.y`.
   * - Charm: Forces unit to move directly toward caster coordinates (X_caster, Y_caster).
   *   Clamps to caster position upon reaching destination rather than overshooting or oscillating.
   * - Fear: Forces unit to move directly away from fear source angle.
   *   Falls back to default lane march angle if distance to source is zero.
   *
   * @param {Object} unit - Target player unit entity under CC.
   * @param {number} dt - Frame delta time in seconds.
   * @returns {boolean} True if forced CC movement was applied.
   */
  function applyForcedCCMovement(unit, dt) {
    if (!unit || typeof unit !== 'object') return false;

    const inner = getInnerUnit(unit);
    if (
      unit.isVisualEffectOnly === true ||
      unit.isUnaffectedByEffects === true ||
      (inner && (inner.isVisualEffectOnly === true || inner.isUnaffectedByEffects === true))
    ) {
      unit.forcedPull = null;
      unit.forcedMoveTarget = null;
      unit.forcedMoveDirection = null;
      if (inner) {
        inner.forcedPull = null;
        inner.forcedMoveTarget = null;
        inner.forcedMoveDirection = null;
      }
      return false;
    }

    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0) return false;

    const unitMod = getEngineUnit();
    if (unitMod && unitMod.isUnitInactive(unit)) {
      if ((unit.forcedPull && unit.forcedPull.isWaveDrag === true) || (inner && inner.forcedPull && inner.forcedPull.isWaveDrag === true)) {
        unit.forcedPull = null;
        if (inner) inner.forcedPull = null;
      }
      return false;
    }

    const arena = getEngineArena();
    const defaultRadius = arena.DEFAULT_UNIT_RADIUS;

    // 1. External Physical Forced Pull / Drag (executes even while stunned, frozen, sleeping, or rooted)
    const activePull = (unit.forcedPull && typeof unit.forcedPull === 'object')
      ? unit.forcedPull
      : ((inner && inner.forcedPull && typeof inner.forcedPull === 'object') ? inner.forcedPull : null);

    if (activePull) {
      const pull = activePull;

      // Lane-sweeping waves (EngineHazards.updateLaneWaves) already displace caught units
      // by the wave's exact per-frame waveDeltaY; do NOT translate a second time here.
      if (pull.isWaveDrag === true) {
        if (typeof pull.remainingDuration === 'number' && Number.isFinite(pull.remainingDuration)) {
          pull.remainingDuration = Math.max(0, pull.remainingDuration - dt);
        }
        if (inner && inner.forcedPull && typeof inner.forcedPull === 'object' && inner.forcedPull !== pull) {
          if (typeof inner.forcedPull.remainingDuration === 'number' && Number.isFinite(inner.forcedPull.remainingDuration)) {
            inner.forcedPull.remainingDuration = Math.max(0, inner.forcedPull.remainingDuration - dt);
          }
        }
        syncWrappedPosition(unit);
        return true;
      }

      const keepAlive = Boolean(pull.keepAliveUntilCleared === true);

      let destX = null;
      let destY = null;
      const activeTargetEntity = (pull.target && (!unitMod || !unitMod.isUnitInactive(pull.target)))
        ? pull.target
        : null;
      const activeCasterEntity = (pull.caster && (!unitMod || !unitMod.isUnitInactive(pull.caster)))
        ? pull.caster
        : null;
      const hasStaticCoords = (
        typeof pull.targetX === 'number' && Number.isFinite(pull.targetX) &&
        typeof pull.targetY === 'number' && Number.isFinite(pull.targetY)
      );
      const pullTarget = activeTargetEntity || (hasStaticCoords ? null : activeCasterEntity);

      if (activeTargetEntity && typeof activeTargetEntity.x === 'number' && Number.isFinite(activeTargetEntity.x) &&
          typeof activeTargetEntity.y === 'number' && Number.isFinite(activeTargetEntity.y)) {
        destX = activeTargetEntity.x;
        destY = activeTargetEntity.y;
      } else if (hasStaticCoords) {
        destX = pull.targetX;
        destY = pull.targetY;
      } else if (activeCasterEntity && typeof activeCasterEntity.x === 'number' && Number.isFinite(activeCasterEntity.x) &&
                 typeof activeCasterEntity.y === 'number' && Number.isFinite(activeCasterEntity.y)) {
        destX = activeCasterEntity.x;
        destY = activeCasterEntity.y;
      }

      if (typeof destX !== 'number' || typeof destY !== 'number') {
        unit.forcedPull = null;
        if (inner) inner.forcedPull = null;
      } else {
        let expired = false;
        if (typeof pull.remainingDuration === 'number' && Number.isFinite(pull.remainingDuration)) {
          pull.remainingDuration -= dt;
          if (pull.remainingDuration <= 0) {
            expired = true;
          }
        } else if (typeof pull.duration === 'number' && Number.isFinite(pull.duration)) {
          pull.duration -= dt;
          if (pull.duration <= 0) {
            expired = true;
          }
        }

        if (expired) {
          unit.forcedPull = null;
          if (inner) inner.forcedPull = null;
        } else {
          const dx = destX - unit.x;
          const dy = destY - unit.y;
          const dist = arena.getDistance(unit.x, unit.y, destX, destY);

          const unitRadius = arena.getUnitRadius(unit);
          const targetRadius = pullTarget ? arena.getUnitRadius(pullTarget) : defaultRadius;
          const stopDist = (typeof pull.stopDistance === 'number' && Number.isFinite(pull.stopDistance) && pull.stopDistance >= 0)
            ? pull.stopDistance
            : (unitRadius + targetRadius + 4);

          if (dist <= stopDist) {
            if (dist >= 1e-6) {
              unit.x = destX - (dx / dist) * stopDist;
              unit.y = destY - (dy / dist) * stopDist;
            } else if (stopDist === 0) {
              unit.x = destX;
              unit.y = destY;
            }
            syncWrappedPosition(unit);
            if (!keepAlive) {
              unit.forcedPull = null;
              if (inner) inner.forcedPull = null;
            }
            return true;
          }

          const pullSpeed = (typeof pull.speed === 'number' && Number.isFinite(pull.speed) && pull.speed > 0) ? pull.speed : 650;
          const step = Math.min(dist - stopDist, pullSpeed * dt);
          if (step > 0) {
            const theta = Math.atan2(dy, dx);
            unit.x += step * Math.cos(theta);
            unit.y += step * Math.sin(theta);
          }
          syncWrappedPosition(unit);
          return true;
        }
      }
    }

    // 2. Hard action locks like Freeze/Stun/Sleep/Root take precedence over Charm/Fear forced movement
    if (
      hasCompositeFlag(unit, inner, 'isStunned') ||
      hasCompositeFlag(unit, inner, 'isFrozen') ||
      hasCompositeFlag(unit, inner, 'isSleeping') ||
      hasCompositeFlag(unit, inner, 'isSlept') ||
      hasCompositeFlag(unit, inner, 'isAsleep') ||
      hasCompositeFlag(unit, inner, 'isRooted')
    ) {
      return false;
    }

    const effectiveSpeed = calculateEffectiveSpeed(unit);
    const step = effectiveSpeed * dt;
    if (!Number.isFinite(step) || step <= 0) return false;

    // 3. Charm forced movement toward caster
    const isCharmedActive =
      hasCompositeFlag(unit, inner, 'isCharmed') ||
      hasCompositeFlag(unit, inner, 'forcedMoveTarget') ||
      hasCompositeFlag(unit, inner, 'charmSource') ||
      hasCompositeFlag(unit, inner, 'charmCaster');

    if (isCharmedActive) {
      let casterX = null;
      let casterY = null;

      const charmRef =
        unit.forcedMoveTarget || (inner && inner.forcedMoveTarget) ||
        unit.charmSource || (inner && inner.charmSource) ||
        unit.charmCaster || (inner && inner.charmCaster) ||
        null;

      if (charmRef && typeof charmRef.x === 'number' && Number.isFinite(charmRef.x) &&
          typeof charmRef.y === 'number' && Number.isFinite(charmRef.y)) {
        casterX = charmRef.x;
        casterY = charmRef.y;
      } else if (typeof unit.charmCasterX === 'number' && Number.isFinite(unit.charmCasterX) &&
                 typeof unit.charmCasterY === 'number' && Number.isFinite(unit.charmCasterY)) {
        casterX = unit.charmCasterX;
        casterY = unit.charmCasterY;
      } else if (inner && typeof inner.charmCasterX === 'number' && Number.isFinite(inner.charmCasterX) &&
                 typeof inner.charmCasterY === 'number' && Number.isFinite(inner.charmCasterY)) {
        casterX = inner.charmCasterX;
        casterY = inner.charmCasterY;
      }

      if (typeof casterX === 'number' && typeof casterY === 'number') {
        const dx = casterX - unit.x;
        const dy = casterY - unit.y;
        const dist = arena.getDistance(unit.x, unit.y, casterX, casterY);

        if (!Number.isFinite(dist) || dist < 1e-6) {
          unit.x = casterX;
          unit.y = casterY;
        } else if (dist <= step) {
          unit.x = casterX;
          unit.y = casterY;
          unit.facingAngle = Math.atan2(dy, dx);
        } else {
          const theta = Math.atan2(dy, dx);
          unit.x += step * Math.cos(theta);
          unit.y += step * Math.sin(theta);
          unit.facingAngle = theta;
        }

        syncWrappedPosition(unit);
        return true;
      }
    }

    // 4. Fear forced movement away from fear source
    const isFearedActive =
      hasCompositeFlag(unit, inner, 'isFeared') ||
      hasCompositeFlag(unit, inner, 'forcedMoveDirection') ||
      hasCompositeFlag(unit, inner, 'fearSource');

    if (isFearedActive) {
      let sourceX = null;
      let sourceY = null;

      const fearRef =
        unit.forcedMoveDirection || (inner && inner.forcedMoveDirection) ||
        unit.fearSource || (inner && inner.fearSource) ||
        null;

      if (fearRef && typeof fearRef.x === 'number' && Number.isFinite(fearRef.x) &&
          typeof fearRef.y === 'number' && Number.isFinite(fearRef.y)) {
        sourceX = fearRef.x;
        sourceY = fearRef.y;
      } else if (typeof unit.fearSourceX === 'number' && Number.isFinite(unit.fearSourceX) &&
                 typeof unit.fearSourceY === 'number' && Number.isFinite(unit.fearSourceY)) {
        sourceX = unit.fearSourceX;
        sourceY = unit.fearSourceY;
      } else if (inner && typeof inner.fearSourceX === 'number' && Number.isFinite(inner.fearSourceX) &&
                 typeof inner.fearSourceY === 'number' && Number.isFinite(inner.fearSourceY)) {
        sourceX = inner.fearSourceX;
        sourceY = inner.fearSourceY;
      }

      if (typeof sourceX === 'number' && typeof sourceY === 'number') {
        const dx = unit.x - sourceX;
        const dy = unit.y - sourceY;
        const dist = arena.getDistance(sourceX, sourceY, unit.x, unit.y);

        let thetaFear;
        if (!Number.isFinite(dist) || dist < 1e-6 || (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6)) {
          // Zero-distance edge case: fallback to default lane march angle
          thetaFear = arena.isUserSide(unit) ? -Math.PI / 2 : Math.PI / 2;
        } else {
          thetaFear = Math.atan2(dy, dx);
        }

        unit.x += step * Math.cos(thetaFear);
        unit.y += step * Math.sin(thetaFear);
        unit.facingAngle = thetaFear;
        syncWrappedPosition(unit);
        return true;
      }
    }

    return false;
  }

  /* ==========================================================================
     SECTION 4: ATTACHED UNIT SYNCHRONIZATION & MOVEMENT CONTROLLERS
     ========================================================================== */

  /**
   * Expires an active VFX reference (halo telegraph or tether beam) when detaching or dying with host.
   *
   * @param {Object|null} ref - Visual effect object reference.
   */
  function expireAttachmentVfx(ref) {
    if (!ref || typeof ref !== 'object') return;
    ref.active = false;
    ref.expired = true;
    ref.isDead = true;
    ref.isPermanent = false;
    ref.duration = 0;
    ref.life = 0;
  }

  /**
   * Synchronizes all attached units (such as Seraph) to their host ally's post-movement
   * and post-separation coordinates in the host ally's lane. If the host ally is missing,
   * dead, or inactive, kills lethal/visual-effect-only attachments (`dieWithHost` or
   * `isVisualEffectOnly`) alongside the host, or detaches non-lethal attachments alive.
   *
   * @param {Array<Object>} units - Active simulation entity list.
   * @param {number} arenaWidth - Virtual arena width.
   * @param {number} arenaHeight - Virtual arena height.
   * @param {Object|null} [state] - Optional master simulation state object for death events.
   */
  function syncAttachedUnits(units, arenaWidth, arenaHeight, state) {
    if (!Array.isArray(units) || units.length === 0) return;

    const arena = getEngineArena();
    const unitMod = getEngineUnit();

    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0)
      ? arenaWidth
      : arena.VIRTUAL_BOUNDS.WIDTH;
    const height = (typeof arenaHeight === 'number' && Number.isFinite(arenaHeight) && arenaHeight > 0)
      ? arenaHeight
      : arena.VIRTUAL_BOUNDS.HEIGHT;

    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit || typeof unit !== 'object') continue;

      if (unitMod && typeof unitMod.isUnitInactive === 'function') {
        if (unitMod.isUnitInactive(unit)) continue;
      } else if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
        continue;
      }

      const inner = getInnerUnit(unit);
      const unwrappedUnit = (unitMod && typeof unitMod.unwrapUnit === 'function')
        ? unitMod.unwrapUnit(unit)
        : (inner || unit);

      const isAttachedUnit = Boolean(
        unit.isAttached === true ||
        (unit.attachedTo && typeof unit.attachedTo === 'object') ||
        (unit.attachedTarget && typeof unit.attachedTarget === 'object') ||
        (inner && (
          inner.isAttached === true ||
          (inner.attachedTo && typeof inner.attachedTo === 'object') ||
          (inner.attachedTarget && typeof inner.attachedTarget === 'object')
        )) ||
        (unwrappedUnit && unwrappedUnit !== unit && (
          unwrappedUnit.isAttached === true ||
          (unwrappedUnit.attachedTo && typeof unwrappedUnit.attachedTo === 'object') ||
          (unwrappedUnit.attachedTarget && typeof unwrappedUnit.attachedTarget === 'object')
        ))
      );

      if (!isAttachedUnit) continue;

      const host =
        unit.attachedTo ||
        unit.attachedTarget ||
        (inner && (inner.attachedTo || inner.attachedTarget)) ||
        (unwrappedUnit && (unwrappedUnit.attachedTo || unwrappedUnit.attachedTarget)) ||
        null;

      const isHostAlive = Boolean(
        host &&
        typeof host === 'object' &&
        (
          (unitMod && typeof unitMod.isUnitInactive === 'function')
            ? !unitMod.isUnitInactive(host)
            : !(host.isDead || host.despawned || host.breached || host.hasReachedZone)
        )
      );

      if (!isHostAlive) {
        const graceState =
          (unwrappedUnit && unwrappedUnit._guardianGraceState) ||
          unit._guardianGraceState ||
          (inner && inner._guardianGraceState) ||
          null;
        const hasOriginalScale = Boolean(
          graceState &&
          typeof graceState.originalScale === 'number' &&
          Number.isFinite(graceState.originalScale)
        );
        const restoredScale = hasOriginalScale ? graceState.originalScale : null;
        const restoredZIndex = graceState ? graceState.originalZIndex : undefined;
        const restoredRenderAboveHost = graceState ? graceState.originalRenderAboveHost : undefined;

        if (graceState && typeof graceState === 'object') {
          graceState.active = false;
          graceState.detached = true;
          expireAttachmentVfx(graceState.haloTelegraph);
          expireAttachmentVfx(graceState.tetherBeam);
          graceState.haloTelegraph = null;
          graceState.tetherBeam = null;
        }

        const shouldDieWithHost = Boolean(
          unit.dieWithHost === true ||
          unit.isVisualEffectOnly === true ||
          (unwrappedUnit && (unwrappedUnit.dieWithHost === true || unwrappedUnit.isVisualEffectOnly === true)) ||
          (inner && (inner.dieWithHost === true || inner.isVisualEffectOnly === true))
        );

        if (shouldDieWithHost) {
          // Host is missing or dead/inactive: kill attached unit alongside host
          unit._seraphHostDeathHandled = true;
          if (unwrappedUnit) unwrappedUnit._seraphHostDeathHandled = true;
          if (inner) inner._seraphHostDeathHandled = true;

          const clearLethalAttachmentFlags = function (obj) {
            if (!obj || typeof obj !== 'object') return;
            obj.isAttached = false;
            obj.attachedTo = null;
            obj.attachedTarget = null;
            obj.attachedAllyId = null;
            obj.isVisualEffectOnly = false;
            obj.isUnaffectedByEffects = false;
            obj.dieWithHost = false;
            obj.isUntargetable = false;
            obj.untargetable = false;
            obj.isInvulnerable = false;
            obj.invulnerable = false;
            obj.isMoveRestricted = false;
            if (restoredZIndex !== undefined) {
              obj.zIndex = restoredZIndex;
            } else if ('zIndex' in obj) {
              obj.zIndex = undefined;
              delete obj.zIndex;
            }
            if (restoredRenderAboveHost !== undefined) {
              obj.renderAboveHost = restoredRenderAboveHost;
            } else if ('renderAboveHost' in obj) {
              obj.renderAboveHost = false;
            }
            if (restoredScale !== null) {
              obj.scale = restoredScale;
              if (obj.model_config && typeof obj.model_config === 'object') {
                obj.model_config.scale = restoredScale;
              }
            }
            if (obj.main_stats && typeof obj.main_stats === 'object') {
              if ('isUntargetable' in obj.main_stats) obj.main_stats.isUntargetable = false;
              if ('untargetable' in obj.main_stats) obj.main_stats.untargetable = false;
              if ('isInvulnerable' in obj.main_stats) obj.main_stats.isInvulnerable = false;
              if ('invulnerable' in obj.main_stats) obj.main_stats.invulnerable = false;
            }
            if (obj.stats && typeof obj.stats === 'object') {
              if ('isUntargetable' in obj.stats) obj.stats.isUntargetable = false;
              if ('untargetable' in obj.stats) obj.stats.untargetable = false;
              if ('isInvulnerable' in obj.stats) obj.stats.isInvulnerable = false;
              if ('invulnerable' in obj.stats) obj.stats.invulnerable = false;
            }
          };

          clearLethalAttachmentFlags(unit);
          if (unwrappedUnit && unwrappedUnit !== unit) {
            clearLethalAttachmentFlags(unwrappedUnit);
          }
          if (inner && inner !== unit && inner !== unwrappedUnit) {
            clearLethalAttachmentFlags(inner);
          }

          if (unitMod && typeof unitMod.syncHealth === 'function') {
            unitMod.syncHealth(unwrappedUnit, 0);
            if (unit !== unwrappedUnit) {
              unitMod.syncHealth(unit, 0);
            }
          }

          const markUnitDead = function (obj) {
            if (!obj || typeof obj !== 'object') return;
            obj.health_current = 0;
            obj.isDead = true;
            if (obj.main_stats && typeof obj.main_stats === 'object') {
              obj.main_stats.health_current = 0;
              obj.main_stats.isDead = true;
            }
            if (obj.stats && typeof obj.stats === 'object') {
              obj.stats.health_current = 0;
              obj.stats.isDead = true;
            }
          };

          markUnitDead(unwrappedUnit);
          if (unit !== unwrappedUnit) {
            markUnitDead(unit);
          }
          if (inner && inner !== unwrappedUnit && inner !== unit) {
            markUnitDead(inner);
          }

          const alreadyEmitted = Boolean(
            (unwrappedUnit && unwrappedUnit._deathEventEmitted) ||
            unit._deathEventEmitted ||
            (inner && inner._deathEventEmitted)
          );

          if (!alreadyEmitted) {
            if (unwrappedUnit) unwrappedUnit._deathEventEmitted = true;
            unit._deathEventEmitted = true;
            if (inner) inner._deathEventEmitted = true;

            if (state && typeof state === 'object') {
              if (!Array.isArray(state.events)) {
                state.events = [];
              }
              const deathX = (unwrappedUnit && typeof unwrappedUnit.x === 'number') ? unwrappedUnit.x : unit.x;
              const deathY = (unwrappedUnit && typeof unwrappedUnit.y === 'number') ? unwrappedUnit.y : unit.y;
              state.events.push({
                type: 'unit_death',
                unit: unwrappedUnit,
                target: unwrappedUnit,
                attacker: null,
                x: deathX,
                y: deathY
              });
            }
          }
        } else {
          // Non-lethal attachment: immediately detach and restore unit state
          const clearAttachmentFlags = function (obj) {
            if (!obj || typeof obj !== 'object') return;
            obj.isAttached = false;
            obj.attachedTo = null;
            obj.attachedTarget = null;
            obj.attachedAllyId = null;
            obj.isUntargetable = false;
            obj.untargetable = false;
            obj.isMoveRestricted = false;
            if (restoredScale !== null) {
              obj.scale = restoredScale;
              if (obj.model_config && typeof obj.model_config === 'object') {
                obj.model_config.scale = restoredScale;
              }
            }
            if (obj.main_stats && typeof obj.main_stats === 'object') {
              if ('isUntargetable' in obj.main_stats) obj.main_stats.isUntargetable = false;
              if ('untargetable' in obj.main_stats) obj.main_stats.untargetable = false;
            }
          };

          clearAttachmentFlags(unit);
          clearAttachmentFlags(inner);

          if (arena && typeof arena.clampToLane === 'function') {
            arena.clampToLane(unit, width, height);
          }
          syncWrappedPosition(unit);
        }
      } else {
        // Host is alive: synchronize lane, offset position, and facing angle
        const innerHost = getInnerUnit(host);
        const hostLane = host.lane !== undefined ? host.lane : (innerHost ? innerHost.lane : undefined);

        if (hostLane !== undefined) {
          unit.lane = hostLane;
          if (inner) {
            inner.lane = hostLane;
          }
        }

        const hostX = (typeof host.x === 'number' && Number.isFinite(host.x))
          ? host.x
          : ((innerHost && typeof innerHost.x === 'number' && Number.isFinite(innerHost.x)) ? innerHost.x : 0);
        const hostY = (typeof host.y === 'number' && Number.isFinite(host.y))
          ? host.y
          : ((innerHost && typeof innerHost.y === 'number' && Number.isFinite(innerHost.y)) ? innerHost.y : 0);

        let nextX = hostX + 22;
        let nextY = hostY - 24;

        if (arena && typeof arena.clampToLane === 'function') {
          const clamped = arena.clampToLane(nextX, nextY, 20, hostLane, width, height);
          if (clamped && typeof clamped === 'object' && typeof clamped.x === 'number' && typeof clamped.y === 'number') {
            nextX = clamped.x;
            nextY = clamped.y;
          }
        }

        unit.x = nextX;
        unit.y = nextY;
        syncWrappedPosition(unit);

        const hostFacing = (typeof host.facingAngle === 'number' && Number.isFinite(host.facingAngle))
          ? host.facingAngle
          : ((innerHost && typeof innerHost.facingAngle === 'number' && Number.isFinite(innerHost.facingAngle))
              ? innerHost.facingAngle
              : undefined);

        if (hostFacing !== undefined) {
          unit.facingAngle = hostFacing;
          if (inner) {
            inner.facingAngle = hostFacing;
          }
        }
      }
    }
  }

  /**
   * Main Movement Controller Method for an Individual Unit.
   * Evaluates CC gates, stopping distance against targets using physical radii & main_stats grid attack range,
   * circumferential melee flanking points when multiple melee allies pursue a shared target,
   * lateral sub-corridor march offsets during enemy damage zone advancement, forced CC movement,
   * and navigation, then delegates one-way barricade wall constraints to EnginePhysics and lane clamping to EngineArena.
   *
   * @param {Object} unit - Target player unit entity.
   * @param {Object} [target] - Target enemy or point entity containing x, y coordinates.
   * @param {number} dt - Delta time in seconds.
   * @param {Array<Object>} [allies=[]] - Same-lane allies for blocker avoidance.
   * @param {Array<Object>} [obstacles=[]] - Same-lane obstacles.
   * @param {number} [arenaWidth] - Canvas virtual width (defaults to EngineArena.VIRTUAL_BOUNDS.WIDTH).
   * @param {number} [arenaHeight] - Canvas virtual height (defaults to EngineArena.VIRTUAL_BOUNDS.HEIGHT).
   * @param {Array<Object>} [barricades=[]] - Active one-way barricade walls.
   */
  function updateUnitMovement(unit, target, dt, allies = [], obstacles = [], arenaWidth, arenaHeight, barricades = []) {
    const unitMod = getEngineUnit();
    if (!unit || (unitMod && unitMod.isUnitInactive(unit))) return;

    const arena = getEngineArena();
    const physics = getEnginePhysics();
    const inner = getInnerUnit(unit);

    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0)
      ? arenaWidth
      : ((arena && arena.VIRTUAL_BOUNDS) ? arena.VIRTUAL_BOUNDS.WIDTH : 1000);
    const height = (typeof arenaHeight === 'number' && Number.isFinite(arenaHeight) && arenaHeight > 0)
      ? arenaHeight
      : ((arena && arena.VIRTUAL_BOUNDS) ? arena.VIRTUAL_BOUNDS.HEIGHT : 1250);

    // Capture valid pre-displacement vertical position for barricade constraints
    const startY = (typeof unit.y === 'number' && Number.isFinite(unit.y))
      ? unit.y
      : ((inner && typeof inner.y === 'number' && Number.isFinite(inner.y)) ? inner.y : 0);

    // Evaluate Forced CC Movement (Forced Pull / Charm / Fear)
    if (applyForcedCCMovement(unit, dt)) {
      tickAvoidanceTimer(unit, dt);
      if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
        physics.enforceBarricadeConstraints(unit, startY, barricades, width, height);
      }
      arena.clampToLane(unit, width, height);
      syncWrappedPosition(unit);
      return;
    }

    // Evaluate Voluntary Movement Execution Gates
    if (isMovementRestricted(unit)) {
      tickAvoidanceTimer(unit, dt);
      return;
    }

    // Resolve active target entity reference
    const activeTarget = target || unit.activeTarget || unit.target || unit.currentTarget;

    // Extract attack targeting rules from main_stats schema or root property
    const attackTargetAllowed = (unit.main_stats && unit.main_stats.attack_target_allowed !== undefined)
      ? unit.main_stats.attack_target_allowed
      : unit.attack_target_allowed;

    const isTargetUnitEntity = Boolean(
      activeTarget &&
      typeof activeTarget === 'object' &&
      (activeTarget.main_stats || typeof activeTarget.health_current === 'number' || typeof activeTarget.health_max === 'number')
    );

    const isActiveTargetDeadOrInactive = Boolean(
      !activeTarget ||
      typeof activeTarget !== 'object' ||
      activeTarget.isDead ||
      activeTarget.despawned ||
      activeTarget.breached ||
      activeTarget.hasReachedZone ||
      (isTargetUnitEntity && unitMod && unitMod.isUnitInactive(activeTarget))
    );

    if (
      !isActiveTargetDeadOrInactive &&
      typeof activeTarget.x === 'number' && Number.isFinite(activeTarget.x) &&
      typeof activeTarget.y === 'number' && Number.isFinite(activeTarget.y)
    ) {
      // --- Target Active Path ---
      const targetX = activeTarget.x;
      const targetY = activeTarget.y;

      const dist = safeGetDistance(arena, unit.x, unit.y, targetX, targetY);

      const r_attacker = safeGetUnitRadius(arena, unit);
      const r_target = safeGetUnitRadius(arena, activeTarget);
      const minPhysicalDist = r_attacker + r_target;
      const attackRangeGrid = getUnitAttackRangeGrid(unit);
      const pixelRange = safeGetPixelRange(arena, attackRangeGrid);

      let steerX = targetX;
      let steerY = targetY;
      let stoppingDistance = (attackRangeGrid <= 1)
        ? Math.max(minPhysicalDist + 2, pixelRange)
        : pixelRange;

      // Resolve circumferential outer-arc approach point when >= 2 melee allies pursue the same target
      if (attackRangeGrid <= 1) {
        const flankApproach = resolveMeleeFlankApproach(arena, unitMod, unit, activeTarget, allies, width, height);
        if (flankApproach.isFlanking && flankApproach.slotIndex >= 1) {
          steerX = flankApproach.x;
          steerY = flankApproach.y;
          const meleeEffectiveReach = Math.max(pixelRange + r_target, r_attacker + r_target + 5);
          stoppingDistance = Math.max(stoppingDistance, meleeEffectiveReach);

          const isUser = (arena && typeof arena.isUserSide === 'function')
            ? arena.isUserSide(unit)
            : (String(unit.team || unit.side || '').toLowerCase() === 'user');
          const alignedSide = computeFlankAvoidanceSide(unit, targetX, targetY, flankApproach.x, flankApproach.y, isUser);
          const curAvoidance = getAvoidanceState(unit);
          const refreshedTimer = curAvoidance.timer <= 0
            ? Math.max(curAvoidance.timer || 0, DEFAULT_AVOIDANCE_COMMIT_DURATION)
            : curAvoidance.timer;

          syncLockedFlankState(unit, true, alignedSide);
          syncAvoidanceState(unit, alignedSide, refreshedTimer);
        } else {
          if (flankApproach.isFlanking) {
            steerX = flankApproach.x;
            steerY = flankApproach.y;
            const meleeEffectiveReach = Math.max(pixelRange + r_target, r_attacker + r_target + 5);
            stoppingDistance = Math.max(stoppingDistance, meleeEffectiveReach);
          }
          syncLockedFlankState(unit, false, 0);
        }
      } else {
        syncLockedFlankState(unit, false, 0);
      }

      if (dist <= stoppingDistance) {
        tickAvoidanceTimer(unit, dt);
        syncAvoidanceBlocker(unit, null);

        if (dist >= 1e-6) {
          unit.facingAngle = Math.atan2(targetY - unit.y, targetX - unit.x);
        }

        if (dist < minPhysicalDist) {
          let nx;
          let ny;
          if (dist < 1e-6) {
            nx = 0;
            ny = arena.isUserSide(unit) ? 1 : -1;
          } else {
            nx = (unit.x - targetX) / dist;
            ny = (unit.y - targetY) / dist;
          }
          unit.x = targetX + nx * (minPhysicalDist + 2);
          unit.y = targetY + ny * (minPhysicalDist + 2);
          syncWrappedPosition(unit);
        }

        if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
          physics.enforceBarricadeConstraints(unit, startY, barricades, width, height);
        }
        arena.clampToLane(unit, width, height);
        return;
      } else {
        const step = getNavigatedTarget(unit, steerX, steerY, dt, allies, obstacles);
        unit.x += step.dx;
        unit.y += step.dy;
        syncWrappedPosition(unit);

        if (step.dx !== 0 || step.dy !== 0) {
          unit.facingAngle = step.theta;
        }

        if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
          physics.enforceBarricadeConstraints(unit, startY, barricades, width, height);
        }
        arena.clampToLane(unit, width, height);
        return;
      }
    } else if (attackTargetAllowed === 'enemy_damage_zone' || isActiveTargetDeadOrInactive) {
      // --- Damage Zone Fallback Path ---
      syncLockedFlankState(unit, false, 0);
      const isUser = arena.isUserSide(unit);
      const damageZoneY = isUser ? 40 : (height - 40);
      const attackRangeGrid = getUnitAttackRangeGrid(unit);
      const pixelRange = safeGetPixelRange(arena, attackRangeGrid);
      const distToZone = Math.abs(unit.y - damageZoneY);

      if (distToZone <= pixelRange) {
        tickAvoidanceTimer(unit, dt);
        syncAvoidanceBlocker(unit, null);
        unit.facingAngle = isUser ? -Math.PI / 2 : Math.PI / 2;
        if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
          physics.enforceBarricadeConstraints(unit, startY, barricades, width, height);
        }
        arena.clampToLane(unit, width, height);
        return;
      } else {
        const marchTargetX = resolveMarchCorridorX(arena, unit, allies, width);
        const step = getNavigatedTarget(unit, marchTargetX, damageZoneY, dt, allies, obstacles);
        unit.x += step.dx;
        unit.y += step.dy;
        syncWrappedPosition(unit);

        if (step.dx !== 0 || step.dy !== 0) {
          unit.facingAngle = step.theta;
        }

        if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
          physics.enforceBarricadeConstraints(unit, startY, barricades, width, height);
        }
        arena.clampToLane(unit, width, height);
        return;
      }
    }
  }

  /**
   * Master Movement Entry Point.
   * Delegates barricade lifecycle ticks to EngineHazards.updateBarricades, updates voluntary/forced
   * movement for all units, delegates intra-lane/opposing separation pushes to EnginePhysics.applySeparation,
   * delegates post-separation barricade wall clamping & lane clamping to EnginePhysics & EngineArena,
   * and synchronizes attached units to their host ally's final coordinates & lane.
   * Accepts either the master simulation state object (`simulationState`) or an array of active entities (`units`).
   *
   * @param {Object|Array<Object>} stateOrUnits - Master simulation state object OR array of active entities.
   * @param {number} dt - Frame delta time step in seconds.
   * @param {Object} [arenaConfig] - Arena layout configuration object.
   */
  function updateMovement(stateOrUnits, dt, arenaConfig = {}) {
    let units = [];
    let state = null;

    if (Array.isArray(stateOrUnits)) {
      units = stateOrUnits;
    } else if (stateOrUnits && typeof stateOrUnits === 'object') {
      state = stateOrUnits;
      units = stateOrUnits.entities || stateOrUnits.units || [];
      if (!arenaConfig || Object.keys(arenaConfig).length === 0) {
        arenaConfig = stateOrUnits.arenaConfig || stateOrUnits.arena || stateOrUnits.config || {};
      }
    }

    const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0;

    const arena = getEngineArena();
    const unitMod = getEngineUnit();
    const hazards = getEngineHazards(state);
    const physics = getEnginePhysics();

    // Canonical virtual resolution of arena dimensions from EngineArena
    const width = arena.VIRTUAL_BOUNDS.WIDTH;
    const height = arena.VIRTUAL_BOUNDS.HEIGHT;

    // Advance and retrieve active barricades via EngineHazards
    const activeBarricades = state
      ? ((hazards && typeof hazards.updateBarricades === 'function')
          ? hazards.updateBarricades(state, frameDt)
          : (Array.isArray(state.barricades) ? state.barricades : []))
      : ((arenaConfig && Array.isArray(arenaConfig.barricades)) ? arenaConfig.barricades : []);

    if (!Array.isArray(units) || units.length === 0) return;

    // Capture pre-frame vertical position for each unit before movement & separation
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (unit && (!unitMod || !unitMod.isUnitInactive(unit))) {
        unit._preMoveY = unit.y;
      }
    }

    // Step 1: Update individual unit displacement and forced CC movement
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit || (unitMod && unitMod.isUnitInactive(unit))) continue;

      // Filter allies in same team and lane for sidestepping
      const team = arena.getNormalizedTeam(unit);
      const lane = arena.getStandardizedLane(unit, width);

      const sameLaneAllies = units.filter(u =>
        u && u !== unit && (!unitMod || !unitMod.isUnitInactive(u)) &&
        arena.getNormalizedTeam(u) === team &&
        arena.isSameLane(lane, arena.getStandardizedLane(u, width))
      );

      const target = unit.activeTarget || unit.target || unit.currentTarget || null;
      updateUnitMovement(unit, target, frameDt, sameLaneAllies, [], width, height, activeBarricades);
    }

    // Step 2: Delegate repulsive collision separation between overlapping allies and opposing units
    if (physics && typeof physics.applySeparation === 'function') {
      physics.applySeparation(units, width, height);
    }

    // Step 3: Re-enforce barricade wall constraints and lane clamping post-separation
    if (activeBarricades.length > 0) {
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || (unitMod && unitMod.isUnitInactive(u))) continue;
        if (physics && typeof physics.enforceBarricadeConstraints === 'function') {
          const prevY = (typeof u._preMoveY === 'number' && Number.isFinite(u._preMoveY)) ? u._preMoveY : u.y;
          physics.enforceBarricadeConstraints(u, prevY, activeBarricades, width, height);
        }
        arena.clampToLane(u, width, height);
        syncWrappedPosition(u);
      }
    }

    // Step 4: Synchronize attached units to their host ally's post-movement & post-separation coordinates
    syncAttachedUnits(units, width, height, state);
  }

  // ============================================================================
  // PUBLIC MODULE API EXPORTS
  // ============================================================================
  return {
    isMovementRestricted: isMovementRestricted,
    calculateEffectiveSpeed: calculateEffectiveSpeed,
    getNavigatedTargetAngle: getNavigatedTargetAngle,
    getNavigatedTarget: getNavigatedTarget,
    applyForcedCCMovement: applyForcedCCMovement,
    updateUnitMovement: updateUnitMovement,
    updateMovement: updateMovement
  };
}));