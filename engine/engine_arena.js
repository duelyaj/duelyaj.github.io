/**
 * engine_arena.js - Virtual Arena Geometry, Slot & Normalization Engine
 *
 * Sole authority for virtual arena geometry (1000 x 1250), deployment slot coordinates,
 * team and lane identifier normalization, scaled unit collision radius calculation,
 * grid-to-pixel range conversion (35px per grid unit), Euclidean distance helpers,
 * strict lane/arena boundary clamping, dynamic half-arena lane sub-corridors,
 * and circumferential melee flanking approach points around engaged targets.
 */

(function (root, factory) {
  const moduleExport = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleExport; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = moduleExport;
  }

  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) {
    globalScope.EngineArena = moduleExport;
  }
  if (typeof globalThis !== 'undefined') globalThis.EngineArena = moduleExport;
  if (typeof window !== 'undefined') window.EngineArena = moduleExport;
  if (typeof self !== 'undefined') self.EngineArena = moduleExport;
  if (typeof global !== 'undefined') global.EngineArena = moduleExport;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: VIRTUAL ARENA CONSTANTS
     ========================================================================== */

  const VIRTUAL_BOUNDS = Object.freeze({
    WIDTH: 1000,
    HEIGHT: 1250,
    ASPECT_RATIO: 0.8
  });

  const GRID_UNIT_PX = 35;

  const DEFAULT_UNIT_RADIUS = 55;

  const ARENA_SLOTS_VIRTUAL = Object.freeze({
    user: Object.freeze({
      'Left-Front':  Object.freeze({ x: 250, y: 750,  lane: 'Left Lane' }),
      'Left-Back':   Object.freeze({ x: 250, y: 1000, lane: 'Left Lane' }),
      'Right-Front': Object.freeze({ x: 750, y: 750,  lane: 'Right Lane' }),
      'Right-Back':  Object.freeze({ x: 750, y: 1000, lane: 'Right Lane' })
    }),
    enemy: Object.freeze({
      'Left-Front':  Object.freeze({ x: 250, y: 500,  lane: 'Left Lane' }),
      'Left-Back':   Object.freeze({ x: 250, y: 250,  lane: 'Left Lane' }),
      'Right-Front': Object.freeze({ x: 750, y: 500,  lane: 'Right Lane' }),
      'Right-Back':  Object.freeze({ x: 750, y: 250,  lane: 'Right Lane' })
    })
  });

  const DEFAULT_SLOT_KEYS = Object.freeze(['Left-Front', 'Left-Back', 'Right-Front', 'Right-Back']);

  const LANE_CORRIDOR_FRACTIONS = Object.freeze([0.25, 0.50, 0.75]);

  /* ==========================================================================
     SECTION 2: INTERNAL GEOMETRY & UNWRAPPING HELPERS
     ========================================================================== */

  /**
   * Checks whether a value is a finite number (explicitly preserving `0`).
   *
   * @param {*} value - Candidate numeric value.
   * @returns {boolean} True when value is a finite number.
   */
  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  /**
   * Unwraps polymorphic `{ unit: { ... } }` structural wrappers when present.
   *
   * @param {*} obj - Candidate entity or wrapper object.
   * @returns {Object|null} Unwrapped unit object or null.
   */
  function getWrappedUnit(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit) && obj.unit !== obj) {
      return obj.unit;
    }
    return null;
  }

  /**
   * Extracts a finite `{ x, y }` coordinate pair from an entity, coordinate object, or wrapper.
   * Preserves valid `0` coordinates and returns `null` when no finite coordinates exist.
   *
   * @param {*} obj - Entity or point object.
   * @returns {{ x: number, y: number }|null} Extracted coordinate pair or null.
   */
  function extractCoordinates(obj) {
    if (!obj || typeof obj !== 'object') return null;

    if (isFiniteNumber(obj.x) && isFiniteNumber(obj.y)) {
      return { x: obj.x, y: obj.y };
    }

    const pos = (obj.position && typeof obj.position === 'object') ? obj.position : null;
    if (pos && isFiniteNumber(pos.x) && isFiniteNumber(pos.y)) {
      return { x: pos.x, y: pos.y };
    }

    const wrapped = getWrappedUnit(obj);
    const wrappedCoords = wrapped ? extractCoordinates(wrapped) : null;

    const resolvedX = isFiniteNumber(obj.x)
      ? obj.x
      : (pos && isFiniteNumber(pos.x)
        ? pos.x
        : (wrappedCoords ? wrappedCoords.x : null));

    const resolvedY = isFiniteNumber(obj.y)
      ? obj.y
      : (pos && isFiniteNumber(pos.y)
        ? pos.y
        : (wrappedCoords ? wrappedCoords.y : null));

    if (resolvedX === null && resolvedY === null) {
      return null;
    }

    return {
      x: resolvedX !== null ? resolvedX : 0,
      y: resolvedY !== null ? resolvedY : 0
    };
  }

  /**
   * Resolves a positive finite numeric dimension with fallback.
   *
   * @param {*} value - Candidate dimension value.
   * @param {number} fallback - Default dimension value.
   * @returns {number} Validated positive finite dimension.
   */
  function resolvePositiveDimension(value, fallback) {
    return (isFiniteNumber(value) && value > 0) ? value : fallback;
  }

  /**
   * Extracts a raw lane string or number from a lane identifier or entity/wrapper object.
   *
   * @param {*} laneOrEntity - Lane value or entity object.
   * @returns {string|number} Raw lane identifier or `''`.
   */
  function extractRawLane(laneOrEntity) {
    if (laneOrEntity === undefined || laneOrEntity === null) return '';
    if (typeof laneOrEntity === 'string' || typeof laneOrEntity === 'number') {
      return laneOrEntity;
    }
    if (typeof laneOrEntity !== 'object') return '';

    const candidates = [
      laneOrEntity.lane,
      typeof laneOrEntity.position === 'string' ? laneOrEntity.position : null
    ];

    const wrapped = getWrappedUnit(laneOrEntity);
    if (wrapped) {
      candidates.push(
        wrapped.lane,
        typeof wrapped.position === 'string' ? wrapped.position : null
      );
    }

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
        return candidate;
      }
    }

    return '';
  }

  /**
   * Resolves canonical `instanceId` or `id` across root and wrapped `{ unit: ... }` objects.
   *
   * @param {*} obj - Candidate entity, wrapper, or primitive identifier.
   * @returns {string|number|null} Canonical identifier or null.
   */
  function resolveEntityId(obj) {
    if (obj === undefined || obj === null) return null;
    if (typeof obj === 'string' || typeof obj === 'number') {
      return obj;
    }
    if (typeof obj !== 'object') return null;

    if (obj.instanceId !== undefined && obj.instanceId !== null && String(obj.instanceId) !== '') {
      return obj.instanceId;
    }
    if (obj.id !== undefined && obj.id !== null && String(obj.id) !== '') {
      return obj.id;
    }

    const wrapped = getWrappedUnit(obj);
    if (wrapped) {
      if (wrapped.instanceId !== undefined && wrapped.instanceId !== null && String(wrapped.instanceId) !== '') {
        return wrapped.instanceId;
      }
      if (wrapped.id !== undefined && wrapped.id !== null && String(wrapped.id) !== '') {
        return wrapped.id;
      }
    }

    return null;
  }

  /**
   * Evaluates whether two references point to the same underlying entity or wrapper.
   *
   * @param {*} entityA - First entity or wrapper.
   * @param {*} entityB - Second entity or wrapper.
   * @returns {boolean} True when both refer to the same entity.
   */
  function isSameEntity(entityA, entityB) {
    if (!entityA || !entityB || typeof entityA !== 'object' || typeof entityB !== 'object') {
      return false;
    }
    if (entityA === entityB) return true;

    const unwrappedA = getWrappedUnit(entityA) || entityA;
    const unwrappedB = getWrappedUnit(entityB) || entityB;
    if (unwrappedA === unwrappedB) return true;

    const idA = resolveEntityId(entityA);
    const idB = resolveEntityId(entityB);
    if (idA !== null && idB !== null && String(idA) === String(idB)) {
      return true;
    }

    return false;
  }

  /**
   * Evaluates whether an entity is alive and active on the battlefield.
   *
   * @param {*} entity - Entity or wrapper object.
   * @returns {boolean} True if entity is active and living.
   */
  function isEntityAlive(entity) {
    if (!entity || typeof entity !== 'object') return false;

    const wrapped = getWrappedUnit(entity);
    const stats = (entity.stats && typeof entity.stats === 'object') ? entity.stats : null;
    const wrappedStats = (wrapped && wrapped.stats && typeof wrapped.stats === 'object') ? wrapped.stats : null;

    if (entity.isDead === true || entity.despawned === true || entity.breached === true || entity.hasReachedZone === true) {
      return false;
    }
    if (wrapped && (wrapped.isDead === true || wrapped.despawned === true || wrapped.breached === true || wrapped.hasReachedZone === true)) {
      return false;
    }
    if (stats && (stats.isDead === true || stats.despawned === true || stats.breached === true || stats.hasReachedZone === true)) {
      return false;
    }
    if (wrappedStats && (wrappedStats.isDead === true || wrappedStats.despawned === true || wrappedStats.breached === true || wrappedStats.hasReachedZone === true)) {
      return false;
    }

    const hpCandidates = [
      entity.main_stats && entity.main_stats.health_current,
      entity.health_current,
      stats && stats.health_current,
      wrapped && wrapped.main_stats && wrapped.main_stats.health_current,
      wrapped && wrapped.health_current,
      wrappedStats && wrappedStats.health_current
    ];

    for (let i = 0; i < hpCandidates.length; i++) {
      if (isFiniteNumber(hpCandidates[i])) {
        return hpCandidates[i] > 0;
      }
    }

    return true;
  }

  /**
   * Evaluates whether an entity is host-attached (`isAttached === true`, `attachedTo`, or `attachedTarget`).
   *
   * @param {*} entity - Entity or wrapper object.
   * @returns {boolean} True when entity is attached to a host unit.
   */
  function isEntityAttached(entity) {
    if (!entity || typeof entity !== 'object') return false;
    if (entity.isAttached === true || Boolean(entity.attachedTo) || Boolean(entity.attachedTarget)) {
      return true;
    }
    const wrapped = getWrappedUnit(entity);
    return Boolean(wrapped && (wrapped.isAttached === true || Boolean(wrapped.attachedTo) || Boolean(wrapped.attachedTarget)));
  }

  /**
   * Evaluates whether an entity is visual-effect-only or unaffected by gameplay effects.
   *
   * @param {*} entity - Entity or wrapper object.
   * @returns {boolean} True when entity is visual-effect-only or unaffected.
   */
  function isEntityVisualOnly(entity) {
    if (!entity || typeof entity !== 'object') return false;
    const wrapped = getWrappedUnit(entity);
    const sources = [
      entity,
      entity.main_stats,
      entity.stats,
      wrapped,
      wrapped && wrapped.main_stats,
      wrapped && wrapped.stats
    ];

    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      if (src && typeof src === 'object' &&
          (src.isVisualEffectOnly === true || src.isUnaffectedByEffects === true)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Evaluates whether a unit is currently stationary or combat-engaged (`attackCooldown > 0` or `isAttacking === true`).
   *
   * @param {*} entity - Entity or wrapper object.
   * @returns {boolean} True when entity has active attack cooldown or is actively attacking.
   */
  function isEntityCombatEngaged(entity) {
    if (!entity || typeof entity !== 'object') return false;
    const wrapped = getWrappedUnit(entity);
    return (
      (isFiniteNumber(entity.attackCooldown) && entity.attackCooldown > 0) ||
      entity.isAttacking === true ||
      (wrapped !== null && isFiniteNumber(wrapped.attackCooldown) && wrapped.attackCooldown > 0) ||
      (wrapped !== null && wrapped.isAttacking === true)
    );
  }

  /**
   * Computes shortest Euclidean distance from point `C = (cx, cy)` to line segment `AB` (`(ax, ay)` -> `(bx, by)`).
   *
   * @param {number} cx - Obstacle/point X coordinate.
   * @param {number} cy - Obstacle/point Y coordinate.
   * @param {number} ax - Segment start X coordinate.
   * @param {number} ay - Segment start Y coordinate.
   * @param {number} bx - Segment end X coordinate.
   * @param {number} by - Segment end Y coordinate.
   * @returns {number} Closest distance from `(cx, cy)` to segment `AB`.
   */
  function pointToSegmentDistance(cx, cy, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6
      ? Math.max(0, Math.min(1, ((cx - ax) * abx + (cy - ay) * aby) / abLenSq))
      : 0;
    const closestX = ax + t * abx;
    const closestY = ay + t * aby;
    return Math.hypot(cx - closestX, cy - closestY);
  }

  /**
   * Resolves a unit's attack range in grid units (`main_stats.attack_range ?? attack_range ?? 1`).
   *
   * @param {*} entity - Entity or wrapper object.
   * @returns {number} Attack range in grid units.
   */
  function getEntityAttackRange(entity) {
    if (!entity || typeof entity !== 'object') return 1;
    const wrapped = getWrappedUnit(entity);
    const candidates = [
      entity.main_stats && entity.main_stats.attack_range,
      entity.attack_range,
      entity.stats && entity.stats.attack_range,
      wrapped && wrapped.main_stats && wrapped.main_stats.attack_range,
      wrapped && wrapped.attack_range,
      wrapped && wrapped.stats && wrapped.stats.attack_range
    ];

    for (let i = 0; i < candidates.length; i++) {
      if (isFiniteNumber(candidates[i])) {
        return candidates[i];
      }
    }

    return 1;
  }

  /**
   * Evaluates whether a candidate ally is currently pursuing `target`.
   *
   * @param {Object} ally - Candidate allied unit.
   * @param {Object} target - Engaged enemy target.
   * @returns {boolean} True when ally is pursuing `target`.
   */
  function isAllyPursuingTarget(ally, target) {
    if (!ally || typeof ally !== 'object' || !target || typeof target !== 'object') {
      return false;
    }

    const unwrappedTarget = getWrappedUnit(target) || target;
    const targetIds = new Set();
    const rawIds = [
      target.instanceId,
      target.id,
      unwrappedTarget.instanceId,
      unwrappedTarget.id
    ];
    for (let i = 0; i < rawIds.length; i++) {
      if (rawIds[i] !== undefined && rawIds[i] !== null && String(rawIds[i]) !== '') {
        targetIds.add(String(rawIds[i]));
      }
    }

    const wrappedAlly = getWrappedUnit(ally);
    const targetRefs = [
      ally.activeTarget,
      ally.target,
      ally.currentTarget,
      wrappedAlly && wrappedAlly.activeTarget,
      wrappedAlly && wrappedAlly.target,
      wrappedAlly && wrappedAlly.currentTarget
    ];

    for (let i = 0; i < targetRefs.length; i++) {
      const ref = targetRefs[i];
      if (ref === undefined || ref === null) continue;

      if (typeof ref === 'object') {
        if (ref === target || ref === unwrappedTarget) {
          return true;
        }
        const unwrappedRef = getWrappedUnit(ref);
        if (unwrappedRef && (unwrappedRef === target || unwrappedRef === unwrappedTarget)) {
          return true;
        }
        const refId = resolveEntityId(ref);
        if (refId !== null && targetIds.has(String(refId))) {
          return true;
        }
      } else if ((typeof ref === 'string' || typeof ref === 'number') && targetIds.has(String(ref))) {
        return true;
      }
    }

    return false;
  }

  /**
   * Computes a deterministic non-negative integer hash from a string.
   *
   * @param {string} str - Input string.
   * @returns {number} Non-negative integer hash.
   */
  function hashStringDeterministic(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash * 31) + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
  }

  /**
   * Normalizes an angle in radians to the canonical `[-PI, PI]` range.
   *
   * @param {number} angle - Angle in radians.
   * @returns {number} Normalized angle in `[-PI, PI]`.
   */
  function normalizeRadians(angle) {
    if (!isFiniteNumber(angle)) return 0;
    const twoPi = Math.PI * 2;
    let wrapped = (angle + Math.PI) % twoPi;
    if (wrapped < 0) wrapped += twoPi;
    return wrapped - Math.PI;
  }

  /**
   * Computes the shortest unsigned angular difference in `[0, PI]` between two angles.
   *
   * @param {number} angleA - First angle in radians.
   * @param {number} angleB - Second angle in radians.
   * @returns {number} Shortest angular separation in radians.
   */
  function getAngularDifference(angleA, angleB) {
    return Math.abs(normalizeRadians(angleA - angleB));
  }

  /**
   * Resolves a canonical target key (`instanceId`, `id`, or object reference) for flank lock matching.
   *
   * @param {*} target - Target entity or wrapper.
   * @returns {string|number|Object|null} Canonical target identifier or reference.
   */
  function resolveFlankTargetKey(target) {
    if (!target || typeof target !== 'object') return null;
    const id = resolveEntityId(target);
    if (id !== null && String(id) !== '') {
      return id;
    }
    return getWrappedUnit(target) || target;
  }

  /**
   * Evaluates whether two stored flank target keys refer to the same target.
   *
   * @param {*} keyA - Stored `_flankTargetId`.
   * @param {*} keyB - Current resolved target key.
   * @returns {boolean} True when keys match.
   */
  function isMatchingFlankTargetKey(keyA, keyB) {
    if (keyA === null || keyA === undefined || keyB === null || keyB === undefined) {
      return false;
    }
    if (keyA === keyB) return true;
    if ((typeof keyA === 'string' || typeof keyA === 'number') &&
        (typeof keyB === 'string' || typeof keyB === 'number')) {
      return String(keyA) === String(keyB);
    }
    if (typeof keyA === 'object' && typeof keyB === 'object') {
      return isSameEntity(keyA, keyB);
    }
    return false;
  }

  /**
   * Reads stored circumferential flank lock state from `unit` (or wrapped `unit.unit`).
   *
   * @param {Object} unit - Pursuing unit entity or wrapper.
   * @returns {{ angle: number|null, side: 'outer'|'inner'|null, targetId: * }} Stored lock state.
   */
  function readUnitFlankLock(unit) {
    if (!unit || typeof unit !== 'object') {
      return { angle: null, side: null, targetId: null };
    }
    const wrapped = getWrappedUnit(unit);

    const rawAngle = isFiniteNumber(unit._flankSlotAngle)
      ? unit._flankSlotAngle
      : (wrapped && isFiniteNumber(wrapped._flankSlotAngle) ? wrapped._flankSlotAngle : null);

    const rawSide = (unit._flankSide === 'outer' || unit._flankSide === 'inner')
      ? unit._flankSide
      : (wrapped && (wrapped._flankSide === 'outer' || wrapped._flankSide === 'inner')
        ? wrapped._flankSide
        : null);

    const rawTargetId = (unit._flankTargetId !== undefined && unit._flankTargetId !== null)
      ? unit._flankTargetId
      : (wrapped && wrapped._flankTargetId !== undefined && wrapped._flankTargetId !== null
        ? wrapped._flankTargetId
        : null);

    return {
      angle: rawAngle,
      side: rawSide,
      targetId: rawTargetId
    };
  }

  /**
   * Writes circumferential flank lock properties onto `unit` (and mirrors onto `unit.unit` if wrapped).
   *
   * @param {Object} unit - Pursuing unit entity or wrapper.
   * @param {number|null} angle - Assigned flank angle in radians or null.
   * @param {'outer'|'inner'|null} side - Assigned flank side (`'outer'` | `'inner'` | `null`).
   * @param {*} targetId - Canonical ID or reference of `target` or null.
   */
  function writeUnitFlankLock(unit, angle, side, targetId) {
    if (!unit || typeof unit !== 'object') return;
    unit._flankSlotAngle = angle;
    unit._flankSide = side;
    unit._flankTargetId = targetId;

    const wrapped = getWrappedUnit(unit);
    if (wrapped) {
      wrapped._flankSlotAngle = angle;
      wrapped._flankSide = side;
      wrapped._flankTargetId = targetId;
    }
  }

  /* ==========================================================================
     SECTION 3: PUBLIC API METHODS
     ========================================================================== */

  /**
   * Normalizes raw team identifiers into standard `'user'` or `'enemy'` strings.
   * Maps `'user'` / `'player'` -> `'user'` and `'enemy'` / `'ai'` -> `'enemy'`.
   *
   * @param {string} rawTeam - Raw team or side identifier.
   * @returns {string} Normalized team identifier.
   */
  function normalizeTeam(rawTeam) {
    if (rawTeam === undefined || rawTeam === null) return '';
    const normalized = String(rawTeam).trim().toLowerCase();
    if (normalized === '') return '';
    if (normalized === 'user' || normalized === 'player') return 'user';
    if (normalized === 'enemy' || normalized === 'ai') return 'enemy';
    return normalized;
  }

  /**
   * Resolves and normalizes a unit's team from `unit.team || unit.side` (including wrapped units).
   *
   * @param {Object|string} unit - Unit entity, wrapper object, or raw team string.
   * @returns {string} Normalized team identifier (`'user'`, `'enemy'`, or `''`).
   */
  function getNormalizedTeam(unit) {
    if (!unit) return '';
    if (typeof unit === 'string') return normalizeTeam(unit);
    if (typeof unit !== 'object') return '';

    const candidates = [unit.team, unit.side];
    const wrapped = getWrappedUnit(unit);
    if (wrapped) {
      candidates.push(wrapped.team, wrapped.side);
    }

    for (let i = 0; i < candidates.length; i++) {
      const normalized = normalizeTeam(candidates[i]);
      if (normalized !== '') {
        return normalized;
      }
    }

    return '';
  }

  /**
   * Compares two team identifiers or unit entities for team equality after normalization.
   *
   * @param {string|Object} teamA - First team identifier or unit entity.
   * @param {string|Object} teamB - Second team identifier or unit entity.
   * @returns {boolean} True if both resolve to the same non-empty normalized team.
   */
  function isSameTeam(teamA, teamB) {
    const normA = (teamA && typeof teamA === 'object') ? getNormalizedTeam(teamA) : normalizeTeam(teamA);
    const normB = (teamB && typeof teamB === 'object') ? getNormalizedTeam(teamB) : normalizeTeam(teamB);
    if (!normA || !normB) return false;
    return normA === normB;
  }

  /**
   * Evaluates whether a unit belongs to the `'user'` side.
   *
   * @param {Object|string} unit - Unit entity or raw team string.
   * @returns {boolean} True if normalized team equals `'user'`.
   */
  function isUserSide(unit) {
    return getNormalizedTeam(unit) === 'user';
  }

  /**
   * Normalizes lane identifiers into standard `'left'` or `'right'` strings.
   * Maps strings containing `'left'` or equal to `'1'` -> `'left'`,
   * strings containing `'right'` or equal to `'2'` -> `'right'`, and empty/null -> `''`.
   *
   * @param {string|number|null|undefined} lane - Raw lane identifier.
   * @returns {string} Standardized lane identifier (`'left'`, `'right'`, or `''`).
   */
  function normalizeLane(lane) {
    if (lane === undefined || lane === null) return '';
    const normalized = String(lane).trim().toLowerCase();
    if (normalized === '') return '';
    if (normalized.includes('left') || normalized === '1') return 'left';
    if (normalized.includes('right') || normalized === '2') return 'right';
    return normalized;
  }

  /**
   * Resolves a unit's standardized lane (`'left'` or `'right'`).
   * Checks `unit.lane` (or `unit.position` if string) via `normalizeLane`,
   * falling back to horizontal position relative to `arenaWidth / 2`.
   *
   * @param {Object|string|number} unit - Unit entity, wrapper object, or lane identifier.
   * @param {number} [arenaWidth=1000] - Virtual arena width in pixels.
   * @returns {'left'|'right'} Standardized lane identifier.
   */
  function getStandardizedLane(unit, arenaWidth) {
    const width = resolvePositiveDimension(arenaWidth, VIRTUAL_BOUNDS.WIDTH);

    if (unit === undefined || unit === null || unit === '') {
      return 'right';
    }

    if (typeof unit === 'string' || typeof unit === 'number') {
      const directLane = normalizeLane(unit);
      return directLane === 'left' ? 'left' : 'right';
    }

    if (typeof unit !== 'object') {
      return 'right';
    }

    const wrapped = getWrappedUnit(unit);
    const laneCandidates = [
      unit.lane,
      typeof unit.position === 'string' ? unit.position : null,
      wrapped ? wrapped.lane : null,
      wrapped && typeof wrapped.position === 'string' ? wrapped.position : null
    ];

    for (let i = 0; i < laneCandidates.length; i++) {
      const candidate = laneCandidates[i];
      if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
        const normalized = normalizeLane(candidate);
        if (normalized === 'left' || normalized === 'right') {
          return normalized;
        }
      }
    }

    let xPos = null;
    if (isFiniteNumber(unit.x)) {
      xPos = unit.x;
    } else if (unit.position && typeof unit.position === 'object' && isFiniteNumber(unit.position.x)) {
      xPos = unit.position.x;
    } else if (wrapped && isFiniteNumber(wrapped.x)) {
      xPos = wrapped.x;
    } else if (wrapped && wrapped.position && typeof wrapped.position === 'object' && isFiniteNumber(wrapped.position.x)) {
      xPos = wrapped.position.x;
    }

    return (xPos !== null && xPos < width / 2) ? 'left' : 'right';
  }

  /**
   * Evaluates whether two lane identifiers (or entities) belong to the same lane.
   * Returns `true` if either normalized lane is empty; otherwise returns `normA === normB`.
   *
   * @param {string|Object|null|undefined} laneA - First lane identifier or entity.
   * @param {string|Object|null|undefined} laneB - Second lane identifier or entity.
   * @returns {boolean} True if lanes match or either is unspecified.
   */
  function isSameLane(laneA, laneB) {
    const normA = normalizeLane(extractRawLane(laneA));
    const normB = normalizeLane(extractRawLane(laneB));

    if (!normA || !normB) {
      return true;
    }

    return normA === normB;
  }

  /**
   * Resolves a unit's scaled collision radius in virtual coordinate units.
   * Lookup priority: `unit.model_config?.radius` -> `unit.radius` -> `fallbackRadius`,
   * multiplied by scale (`unit.model_config?.scale` -> `unit.scale` -> `1.0`).
   * Rejects `NaN`, `<= 0`, or non-finite values and supports wrapped `{ unit: ... }` objects.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {number} [fallbackRadius=55] - Fallback base radius if none is defined on the unit.
   * @returns {number} Scaled collision radius.
   */
  function getUnitRadius(unit, fallbackRadius) {
    const resolvedFallback = resolvePositiveDimension(fallbackRadius, DEFAULT_UNIT_RADIUS);

    if (!unit || typeof unit !== 'object') {
      return resolvedFallback;
    }

    const wrapped = getWrappedUnit(unit);

    let baseRadius = resolvedFallback;
    if (unit.model_config && isFiniteNumber(unit.model_config.radius) && unit.model_config.radius > 0) {
      baseRadius = unit.model_config.radius;
    } else if (isFiniteNumber(unit.radius) && unit.radius > 0) {
      baseRadius = unit.radius;
    } else if (wrapped && wrapped.model_config && isFiniteNumber(wrapped.model_config.radius) && wrapped.model_config.radius > 0) {
      baseRadius = wrapped.model_config.radius;
    } else if (wrapped && isFiniteNumber(wrapped.radius) && wrapped.radius > 0) {
      baseRadius = wrapped.radius;
    }

    let scale = 1.0;
    if (unit.model_config && isFiniteNumber(unit.model_config.scale) && unit.model_config.scale > 0) {
      scale = unit.model_config.scale;
    } else if (isFiniteNumber(unit.scale) && unit.scale > 0) {
      scale = unit.scale;
    } else if (wrapped && wrapped.model_config && isFiniteNumber(wrapped.model_config.scale) && wrapped.model_config.scale > 0) {
      scale = wrapped.model_config.scale;
    } else if (wrapped && isFiniteNumber(wrapped.scale) && wrapped.scale > 0) {
      scale = wrapped.scale;
    }

    return baseRadius * scale;
  }

  /**
   * Computes Euclidean distance between two entities or two coordinate pairs using `Math.hypot`.
   * Supports both `(entityA, entityB)` and `(x1, y1, x2, y2)` signatures.
   *
   * @param {Object|number} a - First entity with `(x, y)` or `x1` coordinate.
   * @param {Object|number} b - Second entity with `(x, y)` or `y1` coordinate.
   * @param {number} [x2] - Target `x2` coordinate when scalar coordinates are provided.
   * @param {number} [y2] - Target `y2` coordinate when scalar coordinates are provided.
   * @returns {number} Euclidean distance in virtual pixels.
   */
  function getDistance(a, b, x2, y2) {
    if (typeof a === 'number' && typeof b === 'number') {
      const startX = Number.isFinite(a) ? a : 0;
      const startY = Number.isFinite(b) ? b : 0;
      const endX = isFiniteNumber(x2) ? x2 : 0;
      const endY = isFiniteNumber(y2) ? y2 : 0;
      return Math.hypot(endX - startX, endY - startY);
    }

    const ptA = extractCoordinates(a);
    const ptB = extractCoordinates(b);
    if (!ptA || !ptB) {
      return 0;
    }

    return Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y);
  }

  /**
   * Converts grid-based attack range units into virtual arena pixels (`35px` per grid unit).
   *
   * @param {number} attackRange - Attack range in grid units.
   * @returns {number} Pixel reach, or `0` if `attackRange` is invalid or non-positive.
   */
  function getPixelRange(attackRange) {
    if (!isFiniteNumber(attackRange) || attackRange <= 0) {
      return 0;
    }
    return attackRange * GRID_UNIT_PX;
  }

  /**
   * Resolves virtual arena deployment slot coordinates `{ x, y, lane }` for a given team and slot name.
   *
   * @param {string} team - Team identifier (`'user'`, `'player'`, `'enemy'`, `'ai'`).
   * @param {string|Object|number} [slotName] - Deployment slot key (e.g., `'Left-Front'`), custom coordinate object, or slot index.
   * @returns {{ x: number, y: number, lane: string }} Virtual slot coordinates and lane label.
   */
  function getSlotCoordinates(team, slotName) {
    const normalizedTeam = normalizeTeam(team);
    const teamSlots = ARENA_SLOTS_VIRTUAL[normalizedTeam] || ARENA_SLOTS_VIRTUAL.user;

    if (slotName && typeof slotName === 'object' &&
        isFiniteNumber(slotName.x) && isFiniteNumber(slotName.y)) {
      const hasCustomLane = typeof slotName.lane === 'string' && slotName.lane.trim() !== '';
      const resolvedLane = hasCustomLane
        ? slotName.lane
        : (slotName.x < (VIRTUAL_BOUNDS.WIDTH / 2) ? 'Left Lane' : 'Right Lane');
      return {
        x: slotName.x,
        y: slotName.y,
        lane: resolvedLane
      };
    }

    if (typeof slotName === 'string' && slotName.trim() !== '') {
      const trimmed = slotName.trim();
      if (Object.prototype.hasOwnProperty.call(teamSlots, trimmed)) {
        const exactSlot = teamSlots[trimmed];
        return { x: exactSlot.x, y: exactSlot.y, lane: exactSlot.lane };
      }

      const lower = trimmed.toLowerCase();
      if (lower.includes('left') && lower.includes('back')) {
        const slot = teamSlots['Left-Back'];
        return { x: slot.x, y: slot.y, lane: slot.lane };
      }
      if (lower.includes('right') && lower.includes('front')) {
        const slot = teamSlots['Right-Front'];
        return { x: slot.x, y: slot.y, lane: slot.lane };
      }
      if (lower.includes('right') && lower.includes('back')) {
        const slot = teamSlots['Right-Back'];
        return { x: slot.x, y: slot.y, lane: slot.lane };
      }
      if (lower.includes('left')) {
        const slot = teamSlots['Left-Front'];
        return { x: slot.x, y: slot.y, lane: slot.lane };
      }
      if (lower.includes('right')) {
        const slot = teamSlots['Right-Front'];
        return { x: slot.x, y: slot.y, lane: slot.lane };
      }
    }

    if (isFiniteNumber(slotName)) {
      const slotCount = DEFAULT_SLOT_KEYS.length;
      const idx = ((Math.floor(slotName) % slotCount) + slotCount) % slotCount;
      const indexedSlot = teamSlots[DEFAULT_SLOT_KEYS[idx]];
      return { x: indexedSlot.x, y: indexedSlot.y, lane: indexedSlot.lane };
    }

    const defaultSlot = teamSlots['Left-Front'];
    return { x: defaultSlot.x, y: defaultSlot.y, lane: defaultSlot.lane };
  }

  /**
   * Enforces strict lane and virtual arena boundary clamping (`1000 x 1250`).
   * Supports both object signature `clampToLane(unit, arenaWidth, arenaHeight)`
   * (mutating `unit.x`, `unit.y`, and `unit.unit.x`/`unit.unit.y` if present)
   * and coordinate signature `clampToLane(x, y, radius, lane, arenaWidth, arenaHeight)`.
   * Resolves over-constrained bounds (`xMin > xMax` or `yMin > yMax`) deterministically
   * to the lane midpoint / vertical midpoint.
   *
   * @param {Object|number} unitOrX - Unit entity/wrapper OR `x` coordinate.
   * @param {number} [yOrWidth] - `arenaWidth` (object signature) OR `y` coordinate (coordinate signature).
   * @param {number} [radiusOrHeight] - `arenaHeight` (object signature) OR `radius` (coordinate signature).
   * @param {string} [lane] - Lane identifier when using coordinate signature.
   * @param {number} [arenaWidth=1000] - Virtual arena width.
   * @param {number} [arenaHeight=1250] - Virtual arena height.
   * @returns {{ x: number, y: number }} Clamped `{ x, y }` coordinates.
   */
  function clampToLane(unitOrX, yOrWidth, radiusOrHeight, lane, arenaWidth, arenaHeight) {
    const isObjectSignature = typeof unitOrX === 'object' && unitOrX !== null;
    const targetUnit = isObjectSignature ? unitOrX : null;

    const width = isObjectSignature
      ? resolvePositiveDimension(yOrWidth, VIRTUAL_BOUNDS.WIDTH)
      : resolvePositiveDimension(arenaWidth, VIRTUAL_BOUNDS.WIDTH);

    const height = isObjectSignature
      ? resolvePositiveDimension(radiusOrHeight, VIRTUAL_BOUNDS.HEIGHT)
      : resolvePositiveDimension(arenaHeight, VIRTUAL_BOUNDS.HEIGHT);

    let radius;
    let standardizedLane;
    let rawX = null;
    let rawY = null;

    if (targetUnit) {
      const wrapped = getWrappedUnit(targetUnit);
      radius = getUnitRadius(targetUnit, DEFAULT_UNIT_RADIUS);
      standardizedLane = getStandardizedLane(targetUnit, width);

      if (isFiniteNumber(targetUnit.x)) {
        rawX = targetUnit.x;
      } else if (targetUnit.position && typeof targetUnit.position === 'object' && isFiniteNumber(targetUnit.position.x)) {
        rawX = targetUnit.position.x;
      } else if (wrapped && isFiniteNumber(wrapped.x)) {
        rawX = wrapped.x;
      } else if (wrapped && wrapped.position && typeof wrapped.position === 'object' && isFiniteNumber(wrapped.position.x)) {
        rawX = wrapped.position.x;
      }

      if (isFiniteNumber(targetUnit.y)) {
        rawY = targetUnit.y;
      } else if (targetUnit.position && typeof targetUnit.position === 'object' && isFiniteNumber(targetUnit.position.y)) {
        rawY = targetUnit.position.y;
      } else if (wrapped && isFiniteNumber(wrapped.y)) {
        rawY = wrapped.y;
      } else if (wrapped && wrapped.position && typeof wrapped.position === 'object' && isFiniteNumber(wrapped.position.y)) {
        rawY = wrapped.position.y;
      }
    } else {
      radius = resolvePositiveDimension(radiusOrHeight, DEFAULT_UNIT_RADIUS);

      const normLane = normalizeLane(lane);
      if (normLane === 'left' || normLane === 'right') {
        standardizedLane = normLane;
      } else {
        standardizedLane = (isFiniteNumber(unitOrX) && unitOrX < width / 2)
          ? 'left'
          : 'right';
      }

      if (isFiniteNumber(unitOrX)) {
        rawX = unitOrX;
      }
      if (isFiniteNumber(yOrWidth)) {
        rawY = yOrWidth;
      }
    }

    const midX = width / 2;
    const midY = height / 2;
    const laneMidX = standardizedLane === 'left' ? (midX * 0.5) : (midX + (width - midX) * 0.5);

    const sanitizedX = rawX !== null ? rawX : laneMidX;
    const sanitizedY = rawY !== null ? rawY : midY;

    let yMin = radius;
    let yMax = height - radius;
    if (yMin > yMax) {
      yMin = midY;
      yMax = midY;
    }

    let xMin;
    let xMax;

    if (standardizedLane === 'left') {
      xMin = radius;
      xMax = midX - radius;
      if (xMin > xMax) {
        xMin = laneMidX;
        xMax = laneMidX;
      }
    } else {
      xMin = midX + radius;
      xMax = width - radius;
      if (xMin > xMax) {
        xMin = laneMidX;
        xMax = laneMidX;
      }
    }

    const clampedX = Math.max(xMin, Math.min(xMax, sanitizedX));
    const clampedY = Math.max(yMin, Math.min(yMax, sanitizedY));

    if (targetUnit) {
      targetUnit.x = clampedX;
      targetUnit.y = clampedY;

      if (targetUnit.position && typeof targetUnit.position === 'object' &&
          (isFiniteNumber(targetUnit.position.x) || isFiniteNumber(targetUnit.position.y))) {
        targetUnit.position.x = clampedX;
        targetUnit.position.y = clampedY;
      }

      const wrapped = getWrappedUnit(targetUnit);
      if (wrapped) {
        wrapped.x = clampedX;
        wrapped.y = clampedY;

        if (wrapped.position && typeof wrapped.position === 'object' &&
            (isFiniteNumber(wrapped.position.x) || isFiniteNumber(wrapped.position.y))) {
          wrapped.position.x = clampedX;
          wrapped.position.y = clampedY;
        }
      }
    }

    return { x: clampedX, y: clampedY };
  }

  /**
   * Computes pure horizontal boundary metrics for a normalized lane (`'left'` or `'right'`)
   * accounting for unit collision radius `r` and arena width. Collapses over-constrained
   * bounds (`minX > maxX`) safely to `centerX`.
   *
   * @param {string|number|Object} [lane='left'] - Lane identifier or entity object.
   * @param {number} [radius=0] - Unit collision radius in virtual pixels.
   * @param {number} [arenaWidth=1000] - Virtual arena width in pixels.
   * @returns {{
   *   lane: 'left'|'right',
   *   minX: number,
   *   maxX: number,
   *   midX: number,
   *   centerX: number,
   *   outerWallX: number,
   *   innerWallX: number,
   *   width: number
   * }} Lane horizontal geometry descriptor.
   */
  function getLaneBounds(lane, radius, arenaWidth) {
    const width = resolvePositiveDimension(arenaWidth, VIRTUAL_BOUNDS.WIDTH);
    const midX = width * 0.5;
    const r = Math.max(0, isFiniteNumber(radius) ? radius : 0);

    let normalized = '';
    if (lane && typeof lane === 'object') {
      normalized = normalizeLane(extractRawLane(lane));
      if (!normalized) {
        const coords = extractCoordinates(lane);
        if (coords && isFiniteNumber(coords.x)) {
          normalized = coords.x >= midX ? 'right' : 'left';
        }
      }
    } else {
      normalized = normalizeLane(lane);
    }

    const resolvedLane = normalized === 'right' ? 'right' : 'left';

    if (resolvedLane === 'left') {
      const centerX = width * 0.25;
      let minX = r;
      let maxX = midX - r;
      let outerWallX = r;
      let innerWallX = midX - r;

      if (minX > maxX) {
        minX = centerX;
        maxX = centerX;
        outerWallX = centerX;
        innerWallX = centerX;
      }

      return {
        lane: 'left',
        minX: minX,
        maxX: maxX,
        midX: midX,
        centerX: centerX,
        outerWallX: outerWallX,
        innerWallX: innerWallX,
        width: midX
      };
    }

    const centerX = width * 0.75;
    let minX = midX + r;
    let maxX = width - r;
    let outerWallX = width - r;
    let innerWallX = midX + r;

    if (minX > maxX) {
      minX = centerX;
      maxX = centerX;
      outerWallX = centerX;
      innerWallX = centerX;
    }

    return {
      lane: 'right',
      minX: minX,
      maxX: maxX,
      midX: midX,
      centerX: centerX,
      outerWallX: outerWallX,
      innerWallX: innerWallX,
      width: midX
    };
  }

  /**
   * Computes a dynamic horizontal sub-corridor X coordinate (`25%`, `50%`, or `75%` of the
   * half-arena width) for units marching toward the opposing damage zone without an active
   * unit target, spreading units across uncongested outer/inner sub-corridors.
   *
   * @param {Object} unit - Marching unit entity or wrapper.
   * @param {Array<Object>|number} [entitiesOrIndex=[]] - Battlefield entities list, explicit slot index, or omitted.
   * @param {number} [arenaWidth=1000] - Virtual arena width in pixels.
   * @returns {number} Clamped target X coordinate within the unit's lane.
   */
  function getLaneCorridorX(unit, entitiesOrIndex, arenaWidth) {
    const width = isFiniteNumber(arenaWidth) && arenaWidth > 0
      ? arenaWidth
      : VIRTUAL_BOUNDS.WIDTH;
    const halfWidth = width * 0.5;
    const lane = getStandardizedLane(unit, width);
    const radius = getUnitRadius(unit, DEFAULT_UNIT_RADIUS);
    const bounds = getLaneBounds(lane, radius, width);

    const baseOffset = lane === 'left' ? 0 : halfWidth;
    const corridors = new Array(LANE_CORRIDOR_FRACTIONS.length);
    for (let i = 0; i < LANE_CORRIDOR_FRACTIONS.length; i++) {
      const rawCorridorX = baseOffset + halfWidth * LANE_CORRIDOR_FRACTIONS[i];
      corridors[i] = Math.max(bounds.minX, Math.min(bounds.maxX, rawCorridorX));
    }

    if (typeof entitiesOrIndex === 'number' && Number.isFinite(entitiesOrIndex)) {
      const idx = Math.abs(Math.floor(entitiesOrIndex)) % corridors.length;
      return corridors[idx];
    }

    const candidateList = Array.isArray(entitiesOrIndex)
      ? entitiesOrIndex
      : (entitiesOrIndex && typeof entitiesOrIndex === 'object'
        ? (Array.isArray(entitiesOrIndex.entities)
          ? entitiesOrIndex.entities
          : (Array.isArray(entitiesOrIndex.units) ? entitiesOrIndex.units : null))
        : null);

    if (Array.isArray(candidateList)) {
      const livingSameLaneAllies = [];
      const squadMembers = [];

      if (unit && typeof unit === 'object') {
        squadMembers.push(unit);
      }

      for (let i = 0; i < candidateList.length; i++) {
        const candidate = candidateList[i];
        if (!candidate || typeof candidate !== 'object') continue;
        if (isSameEntity(candidate, unit)) continue;
        if (!isEntityAlive(candidate)) continue;
        if (unit && typeof unit === 'object' && !isSameTeam(unit, candidate)) continue;
        if (!isSameLane(lane, candidate)) continue;
        if (isEntityAttached(candidate)) continue;
        if (isEntityVisualOnly(candidate)) continue;

        livingSameLaneAllies.push(candidate);
        squadMembers.push(candidate);
      }

      squadMembers.sort(function (a, b) {
        const idA = resolveEntityId(a);
        const idB = resolveEntityId(b);
        const strA = idA !== null ? String(idA) : '';
        const strB = idB !== null ? String(idB) : '';
        if (strA !== strB) {
          return strA < strB ? -1 : 1;
        }
        const coordsA = extractCoordinates(a);
        const coordsB = extractCoordinates(b);
        const yA = coordsA ? coordsA.y : 0;
        const yB = coordsB ? coordsB.y : 0;
        if (yA !== yB) {
          return yA - yB;
        }
        const xA = coordsA ? coordsA.x : 0;
        const xB = coordsB ? coordsB.x : 0;
        return xA - xB;
      });

      let unitSortedIndex = 0;
      if (unit && typeof unit === 'object') {
        const foundIdx = squadMembers.findIndex(function (member) {
          return isSameEntity(member, unit);
        });
        if (foundIdx >= 0) {
          unitSortedIndex = foundIdx;
        }
      }

      const proximityThreshold = radius * 1.35;
      const scoredCorridors = new Array(corridors.length);

      for (let c = 0; c < corridors.length; c++) {
        const corridorX = corridors[c];
        let nearbyAllies = 0;

        for (let a = 0; a < livingSameLaneAllies.length; a++) {
          const allyCoords = extractCoordinates(livingSameLaneAllies[a]);
          if (allyCoords && Math.abs(allyCoords.x - corridorX) <= proximityThreshold) {
            nearbyAllies++;
          }
        }

        const outerDistance = Math.abs(corridorX - bounds.outerWallX);
        scoredCorridors[c] = {
          index: c,
          x: corridorX,
          nearbyAllies: nearbyAllies,
          outerDistance: outerDistance
        };
      }

      scoredCorridors.sort(function (a, b) {
        if (a.nearbyAllies !== b.nearbyAllies) {
          return a.nearbyAllies - b.nearbyAllies;
        }
        if (Math.abs(a.outerDistance - b.outerDistance) > 1e-6) {
          return a.outerDistance - b.outerDistance;
        }
        return a.index - b.index;
      });

      const minCongestion = scoredCorridors[0].nearbyAllies;
      const bestTiedCorridors = scoredCorridors.filter(function (entry) {
        return entry.nearbyAllies === minCongestion;
      });

      const chosen = bestTiedCorridors[unitSortedIndex % bestTiedCorridors.length];
      return Math.max(bounds.minX, Math.min(bounds.maxX, chosen.x));
    }

    const unitId = resolveEntityId(unit);
    if (unitId !== null && String(unitId).trim() !== '') {
      const idx = hashStringDeterministic(String(unitId)) % corridors.length;
      return corridors[idx];
    }

    const unitCoords = extractCoordinates(unit);
    if (unitCoords && isFiniteNumber(unitCoords.x)) {
      const idx = Math.abs(Math.round(unitCoords.x)) % corridors.length;
      return corridors[idx];
    }

    return corridors[0];
  }

  /**
   * Computes a circumferential melee flanking approach point `{ x, y, angle, slotIndex }` around
   * an engaged `target`'s collision ring (`attackerRadius + targetRadius + 5`), prioritizing angles
   * in the open outer half of the lane (`x < target.x` in Left Lane, `x > target.x` in Right Lane)
   * unless a frontline melee ally pinches the outer corridor against the outer arena wall or
   * occludes the straight-line approach segment, in which case secondary pursuers (`slotIndex >= 1`)
   * are routed to the unobstructed flank side.
   * Locks assigned flank side and angle on `attacker` (and `attacker.unit`) with hysteresis so
   * minor separation nudges do not flip `slotIndex` or snap flanks mid-maneuver.
   *
   * @param {Object} attacker - Pursuing melee unit entity or wrapper.
   * @param {Object} target - Engaged enemy target entity or wrapper.
   * @param {Array<Object>} [allies=[]] - Active battlefield entities list.
   * @param {number} [arenaWidth=1000] - Virtual arena width in pixels.
   * @param {number} [arenaHeight=1250] - Virtual arena height in pixels.
   * @returns {{ x: number, y: number, angle: number, slotIndex: number }} Approach point descriptor.
   */
  function getCircumferentialApproachPoint(attacker, target, allies, arenaWidth, arenaHeight) {
    const width = resolvePositiveDimension(arenaWidth, VIRTUAL_BOUNDS.WIDTH);
    const height = resolvePositiveDimension(arenaHeight, VIRTUAL_BOUNDS.HEIGHT);
    const lane = getStandardizedLane(attacker || target, width);
    const attackerRadius = getUnitRadius(attacker, DEFAULT_UNIT_RADIUS);
    const targetRadius = getUnitRadius(target, DEFAULT_UNIT_RADIUS);

    const attackerCoords = extractCoordinates(attacker);
    const targetCoords = extractCoordinates(target);
    const targetIsAlive = isEntityAlive(target);
    const targetKey = targetIsAlive ? resolveFlankTargetKey(target) : null;

    if (!targetCoords || !targetIsAlive) {
      writeUnitFlankLock(attacker, null, null, null);
      const fallbackX = attackerCoords ? attackerCoords.x : (lane === 'left' ? width * 0.25 : width * 0.75);
      const fallbackY = attackerCoords ? attackerCoords.y : (height * 0.5);
      const clampedFallback = clampToLane(fallbackX, fallbackY, attackerRadius, lane, width, height);
      return {
        x: clampedFallback.x,
        y: clampedFallback.y,
        angle: 0,
        slotIndex: 0
      };
    }

    const targetX = targetCoords.x;
    const targetY = targetCoords.y;
    const attackerX = attackerCoords ? attackerCoords.x : targetX;
    const attackerY = attackerCoords ? attackerCoords.y : targetY;

    const existingLock = readUnitFlankLock(attacker);
    if (existingLock.targetId !== null && !isMatchingFlankTargetKey(existingLock.targetId, targetKey)) {
      writeUnitFlankLock(attacker, null, null, null);
    }

    const pursuingGroup = [];
    if (attacker && typeof attacker === 'object') {
      pursuingGroup.push(attacker);
    }

    const entityList = Array.isArray(allies)
      ? allies
      : (allies && typeof allies === 'object'
        ? (Array.isArray(allies.entities)
          ? allies.entities
          : (Array.isArray(allies.units) ? allies.units : []))
        : []);

    const laneAllies = [];

    for (let i = 0; i < entityList.length; i++) {
      const candidate = entityList[i];
      if (!candidate || typeof candidate !== 'object') continue;
      if (isSameEntity(candidate, target)) continue;
      if (!isEntityAlive(candidate)) continue;
      if (attacker && typeof attacker === 'object' && !isSameTeam(attacker, candidate)) continue;
      if (!isSameLane(lane, candidate)) continue;
      if (isEntityAttached(candidate)) continue;
      if (isEntityVisualOnly(candidate)) continue;

      laneAllies.push(candidate);

      if (isSameEntity(candidate, attacker)) continue;
      if (getEntityAttackRange(candidate) > 1) continue;
      if (!isAllyPursuingTarget(candidate, target)) continue;

      pursuingGroup.push(candidate);
    }

    if (pursuingGroup.length <= 1) {
      writeUnitFlankLock(attacker, null, null, null);
      return {
        x: targetX,
        y: targetY,
        angle: Math.atan2(targetY - attackerY, targetX - attackerX),
        slotIndex: 0
      };
    }

    const SLOT_SWAP_DISTANCE_HYSTERESIS_PX = 25;

    const pursuerEntries = pursuingGroup.map(function (member) {
      const mCoords = extractCoordinates(member);
      const dist = mCoords ? Math.hypot(targetX - mCoords.x, targetY - mCoords.y) : Infinity;
      const lock = readUnitFlankLock(member);
      const hasValidLock = isMatchingFlankTargetKey(lock.targetId, targetKey) &&
        (lock.side === 'outer' || lock.side === 'inner');
      const id = resolveEntityId(member);
      return {
        unit: member,
        dist: dist,
        hasValidLock: hasValidLock,
        lockSide: hasValidLock ? lock.side : null,
        idStr: id !== null ? String(id) : ''
      };
    });

    pursuerEntries.sort(function (a, b) {
      if (Math.abs(a.dist - b.dist) > 1e-6) {
        return a.dist - b.dist;
      }
      if (a.idStr !== b.idStr) {
        return a.idStr < b.idStr ? -1 : 1;
      }
      if (isSameEntity(a.unit, attacker)) return -1;
      if (isSameEntity(b.unit, attacker)) return 1;
      return 0;
    });

    // Apply distance-advantage hysteresis (>= 25 px) between secondary pursuers
    // so minor separation nudges do not flip slotIndex ordering mid-maneuver.
    for (let i = 1; i < pursuerEntries.length - 1; i++) {
      const curr = pursuerEntries[i];
      const next = pursuerEntries[i + 1];
      if (!curr.hasValidLock && next.hasValidLock &&
          Number.isFinite(curr.dist) && Number.isFinite(next.dist) &&
          (next.dist - curr.dist) < SLOT_SWAP_DISTANCE_HYSTERESIS_PX) {
        pursuerEntries[i] = next;
        pursuerEntries[i + 1] = curr;
      }
    }

    let slotIndex = 0;
    if (attacker && typeof attacker === 'object') {
      const foundSlot = pursuerEntries.findIndex(function (entry) {
        return isSameEntity(entry.unit, attacker);
      });
      if (foundSlot >= 0) {
        slotIndex = foundSlot;
      }
    }

    const candidateAngles = lane === 'left'
      ? [
          Math.PI,
          (2 * Math.PI) / 3,
          -(2 * Math.PI) / 3,
          (3 * Math.PI) / 4,
          -(3 * Math.PI) / 4,
          Math.PI / 2,
          -Math.PI / 2,
          Math.PI / 3,
          -Math.PI / 3,
          0
        ]
      : [
          0,
          Math.PI / 3,
          -Math.PI / 3,
          Math.PI / 4,
          -Math.PI / 4,
          Math.PI / 2,
          -Math.PI / 2,
          (2 * Math.PI) / 3,
          -(2 * Math.PI) / 3,
          Math.PI
        ];

    const wallEdgeX = lane === 'left' ? 0 : width;
    const assignedSlots = [];

    for (let pIdx = 0; pIdx <= slotIndex; pIdx++) {
      const pursuerEntry = pursuerEntries[pIdx];
      const pursuer = pursuerEntry.unit;
      const pursuerRadius = getUnitRadius(pursuer, DEFAULT_UNIT_RADIUS);
      const pursuerRingRadius = pursuerRadius + targetRadius + 5;
      const pursuerBounds = getLaneBounds(lane, pursuerRadius, width);
      const pursuerCoords = extractCoordinates(pursuer);
      const pursuerX = pursuerCoords ? pursuerCoords.x : attackerX;
      const pursuerY = pursuerCoords ? pursuerCoords.y : attackerY;
      const pursuerTargetDist = pursuerCoords
        ? Math.hypot(targetX - pursuerX, targetY - pursuerY)
        : Infinity;

      const pursuerLock = readUnitFlankLock(pursuer);
      const hasMatchingTargetLock = isMatchingFlankTargetKey(pursuerLock.targetId, targetKey) &&
        (pursuerLock.side === 'outer' || pursuerLock.side === 'inner');

      // Gather stationary/combat-engaged frontline allies and already-assigned lower-index pursuers
      // for Line-of-Approach Occlusion checks.
      const occludingAllies = [];
      for (let aIdx = 0; aIdx < laneAllies.length; aIdx++) {
        const ally = laneAllies[aIdx];
        if (isSameEntity(ally, pursuer) || isSameEntity(ally, target)) continue;
        const allyCoords = extractCoordinates(ally);
        if (!allyCoords) continue;

        const allyTargetDist = Math.hypot(targetX - allyCoords.x, targetY - allyCoords.y);
        const allyIsCloserToTarget = allyTargetDist + 4 < pursuerTargetDist;
        const allyIsEngaged = isEntityCombatEngaged(ally) || (pIdx >= 1 && allyIsCloserToTarget);

        if (allyIsEngaged) {
          occludingAllies.push({
            unit: ally,
            x: allyCoords.x,
            y: allyCoords.y,
            radius: getUnitRadius(ally, DEFAULT_UNIT_RADIUS)
          });
        }
      }

      for (let sIdx = 0; sIdx < assignedSlots.length; sIdx++) {
        const prev = assignedSlots[sIdx];
        const prevCoords = extractCoordinates(prev.unit);
        const prevX = prevCoords ? prevCoords.x : prev.x;
        const prevY = prevCoords ? prevCoords.y : prev.y;
        const alreadyTracked = occludingAllies.some(function (entry) {
          return isSameEntity(entry.unit, prev.unit);
        });
        if (!alreadyTracked) {
          occludingAllies.push({
            unit: prev.unit,
            x: prevX,
            y: prevY,
            radius: prev.radius
          });
        }
      }

      let isOuterCorridorPinched = false;
      if (pIdx >= 1) {
        for (let fIdx = 0; fIdx < pIdx; fIdx++) {
          const frontlineAlly = pursuerEntries[fIdx].unit;
          const frontlineCoords = extractCoordinates(frontlineAlly);
          const frontlineX = frontlineCoords
            ? frontlineCoords.x
            : (assignedSlots[fIdx] ? assignedSlots[fIdx].x : null);
          if (frontlineX !== null) {
            const allyRadius = getUnitRadius(frontlineAlly, DEFAULT_UNIT_RADIUS);
            const outerGap = Math.abs(frontlineX - wallEdgeX) - allyRadius;
            if (outerGap < pursuerRadius * 3.0 ||
                outerGap < (pursuerRadius + allyRadius + 24)) {
              isOuterCorridorPinched = true;
              break;
            }
          }
        }
      }

      let bestChoice = null;

      for (let aIdx = 0; aIdx < candidateAngles.length; aIdx++) {
        const alpha = candidateAngles[aIdx];
        const rawX = targetX + Math.cos(alpha) * pursuerRingRadius;
        const rawY = targetY + Math.sin(alpha) * pursuerRingRadius;
        const clamped = clampToLane(rawX, rawY, pursuerRadius, lane, width, height);

        let score = aIdx * 12;

        const isOuterHalf = lane === 'left'
          ? (clamped.x < targetX - 1e-3)
          : (clamped.x > targetX + 1e-3);
        const candidateSide = isOuterHalf ? 'outer' : 'inner';

        if (!isOuterHalf) {
          score += 60;
        } else if (isOuterCorridorPinched) {
          score += 1400;
        }

        const hitsHorizontalWall =
          (Math.abs(clamped.x - pursuerBounds.minX) <= 0.5) ||
          (Math.abs(clamped.x - pursuerBounds.maxX) <= 0.5);
        if (hitsHorizontalWall) {
          score += 250;
        }

        const hitsVerticalWall =
          (Math.abs(clamped.y - pursuerRadius) <= 0.5) ||
          (Math.abs(clamped.y - (height - pursuerRadius)) <= 0.5);
        if (hitsVerticalWall) {
          score += 150;
        }

        // Line-of-Approach Occlusion check: penalize candidate ring points whose
        // straight-line segment from pursuer to (clamped.x, clamped.y) passes through
        // a stationary/combat-engaged frontline ally or higher-priority pursuer.
        let isOccluded = false;
        if (pursuerCoords && occludingAllies.length > 0) {
          for (let oIdx = 0; oIdx < occludingAllies.length; oIdx++) {
            const occ = occludingAllies[oIdx];
            const clearanceThreshold = pursuerRadius + occ.radius;
            const segDist = pointToSegmentDistance(
              occ.x,
              occ.y,
              pursuerX,
              pursuerY,
              clamped.x,
              clamped.y
            );
            if (segDist < clearanceThreshold) {
              isOccluded = true;
              score += 1600 + (clearanceThreshold - segDist) * 25;
            }
          }
        }

        // Apply strong hysteresis bonus when the locked side matches and remains valid/unblocked,
        // while allowing override if the locked side became pinched, wall-pinned, or occluded.
        if (hasMatchingTargetLock && pursuerLock.side === candidateSide) {
          const isLockedSideBlocked = (candidateSide === 'outer' && isOuterCorridorPinched) ||
            hitsHorizontalWall ||
            isOccluded;
          if (!isLockedSideBlocked) {
            score -= 350;
            if (isFiniteNumber(pursuerLock.angle) &&
                getAngularDifference(alpha, pursuerLock.angle) <= 0.45) {
              score -= 150;
            }
          }
        }

        for (let sIdx = 0; sIdx < assignedSlots.length; sIdx++) {
          const prev = assignedSlots[sIdx];
          const minSep = pursuerRadius + prev.radius;
          const distToPrev = Math.hypot(clamped.x - prev.x, clamped.y - prev.y);
          if (distToPrev < minSep) {
            score += 1000 + (minSep - distToPrev) * 20;
          }
          if (Math.abs(alpha - prev.angle) < 1e-4) {
            score += 1000;
          }
        }

        if (pursuerCoords) {
          score += Math.hypot(clamped.x - pursuerCoords.x, clamped.y - pursuerCoords.y) * 0.05;
        }

        if (!bestChoice || score < bestChoice.score) {
          bestChoice = {
            unit: pursuer,
            x: clamped.x,
            y: clamped.y,
            angle: alpha,
            side: candidateSide,
            radius: pursuerRadius,
            score: score
          };
        }
      }

      assignedSlots.push(bestChoice);
    }

    const finalSlot = assignedSlots[slotIndex];
    writeUnitFlankLock(attacker, finalSlot.angle, finalSlot.side, targetKey);

    return {
      x: finalSlot.x,
      y: finalSlot.y,
      angle: finalSlot.angle,
      slotIndex: slotIndex
    };
  }

  /* ==========================================================================
     SECTION 4: PUBLIC MODULE EXPORT
     ========================================================================== */

  const EngineArena = {
    VIRTUAL_BOUNDS: VIRTUAL_BOUNDS,
    GRID_UNIT_PX: GRID_UNIT_PX,
    DEFAULT_UNIT_RADIUS: DEFAULT_UNIT_RADIUS,
    ARENA_SLOTS_VIRTUAL: ARENA_SLOTS_VIRTUAL,
    normalizeTeam: normalizeTeam,
    getNormalizedTeam: getNormalizedTeam,
    isSameTeam: isSameTeam,
    isUserSide: isUserSide,
    normalizeLane: normalizeLane,
    getStandardizedLane: getStandardizedLane,
    isSameLane: isSameLane,
    getUnitRadius: getUnitRadius,
    getDistance: getDistance,
    getPixelRange: getPixelRange,
    getSlotCoordinates: getSlotCoordinates,
    clampToLane: clampToLane,
    getLaneBounds: getLaneBounds,
    getLaneCorridorX: getLaneCorridorX,
    getCircumferentialApproachPoint: getCircumferentialApproachPoint
  };

  return EngineArena;
}));