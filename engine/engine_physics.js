/**
 * engine_physics.js - Spatial Collision Resolution, Separation & Barricade Constraint Engine
 *
 * Sole authority for spatial collision resolution, repulsive entity separation
 * (with asymmetric master/pulling-caster immobility protection, asymmetric 0% / 100%
 * pure lateral tangential sliding for rear same-lane allies behind combat-engaged
 * frontline allies, melee reach-preserving opposing separation, and midline trap-zone
 * lateral biasing), midline (x = 500) soft barrier repulsion, and one-way physical
 * barricade wall collision clamping in virtual coordinates (1000 x 1250).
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
    globalScope.EnginePhysics = moduleExport;
  }
  if (typeof globalThis !== 'undefined') globalThis.EnginePhysics = moduleExport;
  if (typeof window !== 'undefined') window.EnginePhysics = moduleExport;
  if (typeof self !== 'undefined') self.EnginePhysics = moduleExport;
  if (typeof global !== 'undefined') global.EnginePhysics = moduleExport;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 0: INTERNAL SUBSYSTEM & COORDINATE HELPERS
     ========================================================================== */

  const EPSILON = 1e-6;
  const GOLDEN_ANGLE = 2.399963229728653; // pi * (3 - sqrt(5)) radians
  const PAIR_ANGLE_STEP = 1.0471975511965976; // pi / 3 radians
  const TANGENTIAL_SLIDE_SHARE = 0.70; // Share of opposing radial push projected onto lateral tangent

  function resolveGlobalEngine(name) {
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    if (typeof self !== 'undefined' && self[name]) return self[name];
    if (typeof global !== 'undefined' && global[name]) return global[name];
    return null;
  }

  function getEngineUnit() {
    if (typeof EngineUnit !== 'undefined' && EngineUnit) return EngineUnit;
    return resolveGlobalEngine('EngineUnit');
  }

  function getEngineArena() {
    if (typeof EngineArena !== 'undefined' && EngineArena) return EngineArena;
    return resolveGlobalEngine('EngineArena');
  }

  function getEngineCombat() {
    if (typeof EngineCombat !== 'undefined' && EngineCombat) return EngineCombat;
    return resolveGlobalEngine('EngineCombat');
  }

  function unwrapEntity(entity) {
    const unitApi = getEngineUnit();
    if (unitApi && typeof unitApi.unwrapUnit === 'function') {
      return unitApi.unwrapUnit(entity);
    }
    if (entity && typeof entity.unit === 'object' && entity.unit !== null && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function resolveEntityId(entity) {
    const unitApi = getEngineUnit();
    if (unitApi && typeof unitApi.getUnitId === 'function') {
      return unitApi.getUnitId(entity);
    }
    if (!entity || typeof entity !== 'object') return null;
    const unwrapped = unwrapEntity(entity);
    if (entity.instanceId !== undefined && entity.instanceId !== null) return entity.instanceId;
    if (entity.id !== undefined && entity.id !== null) return entity.id;
    if (unwrapped && unwrapped !== entity) {
      if (unwrapped.instanceId !== undefined && unwrapped.instanceId !== null) return unwrapped.instanceId;
      if (unwrapped.id !== undefined && unwrapped.id !== null) return unwrapped.id;
    }
    return null;
  }

  function isEntityInactive(entity) {
    const unitApi = getEngineUnit();
    if (unitApi && typeof unitApi.isUnitInactive === 'function') {
      return unitApi.isUnitInactive(entity);
    }
    if (!entity || typeof entity !== 'object') return true;
    const u = unwrapEntity(entity);
    if (entity.isDead || entity.despawned || entity.breached || entity.hasReachedZone) return true;
    if (u && (u.isDead || u.despawned || u.breached || u.hasReachedZone)) return true;
    const hp = (u && u.main_stats && typeof u.main_stats.health_current === 'number')
      ? u.main_stats.health_current
      : (typeof u.health_current === 'number' ? u.health_current : entity.health_current);
    return typeof hp !== 'number' || !Number.isFinite(hp) || hp <= 0;
  }

  /**
   * Determines whether a unit is currently attached to another unit (e.g., Seraph's Guardian Grace).
   * Checks `isAttached === true`, `attachedTo != null`, and `attachedTarget != null` across both
   * the root entity and wrapped `unit.unit` / unwrapped entity references.
   *
   * @param {Object} unit - Entity to inspect.
   * @returns {boolean} True if the unit is currently attached to a host ally.
   */
  function isAttachedUnit(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isAttached === true || unit.attachedTo != null || unit.attachedTarget != null) {
      return true;
    }
    const wrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    if (wrapped && (wrapped.isAttached === true || wrapped.attachedTo != null || wrapped.attachedTarget != null)) {
      return true;
    }
    const u = unwrapEntity(unit);
    if (u && typeof u === 'object' && u !== unit && u !== wrapped) {
      if (u.isAttached === true || u.attachedTo != null || u.attachedTarget != null) {
        return true;
      }
    }
    return false;
  }

  /**
   * Helper checking whether `attacher` has an active attachment reference pointing to `host`.
   *
   * @param {Object} attacher - Potential attached unit.
   * @param {Object} host - Potential host unit.
   * @returns {boolean} True if `attacher` is attached to `host`.
   */
  function isAttachedTo(attacher, host) {
    if (!attacher || typeof attacher !== 'object' || !host || typeof host !== 'object') {
      return false;
    }
    const unwrappedAttacher = unwrapEntity(attacher);
    const wrappedAttacher = (attacher.unit && typeof attacher.unit === 'object' && !Array.isArray(attacher.unit)) ? attacher.unit : null;

    const unwrappedHost = unwrapEntity(host);
    const wrappedHost = (host.unit && typeof host.unit === 'object' && !Array.isArray(host.unit)) ? host.unit : null;

    const hostRefs = [host];
    if (unwrappedHost && unwrappedHost !== host) hostRefs.push(unwrappedHost);
    if (wrappedHost && wrappedHost !== host && wrappedHost !== unwrappedHost) hostRefs.push(wrappedHost);

    const attachmentRefs = [
      attacher.attachedTo,
      attacher.attachedTarget,
      unwrappedAttacher && unwrappedAttacher.attachedTo,
      unwrappedAttacher && unwrappedAttacher.attachedTarget,
      wrappedAttacher && wrappedAttacher.attachedTo,
      wrappedAttacher && wrappedAttacher.attachedTarget
    ];

    for (let i = 0; i < attachmentRefs.length; i++) {
      const ref = attachmentRefs[i];
      if (!ref || typeof ref !== 'object') continue;
      const unwrappedRef = unwrapEntity(ref);
      for (let j = 0; j < hostRefs.length; j++) {
        if (ref === hostRefs[j] || (unwrappedRef && unwrappedRef === hostRefs[j])) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Determines whether `unitA` and `unitB` form an active host-attached pair
   * (`unitA` attached to `unitB` or `unitB` attached to `unitA`), checking both
   * root and unwrapped references.
   *
   * @param {Object} unitA - First entity.
   * @param {Object} unitB - Second entity.
   * @returns {boolean} True if either unit is attached to the other.
   */
  function isAttachmentPair(unitA, unitB) {
    if (!unitA || !unitB) return false;
    return isAttachedTo(unitA, unitB) || isAttachedTo(unitB, unitA);
  }

  function getArenaBounds() {
    const arenaApi = getEngineArena();
    if (arenaApi && arenaApi.VIRTUAL_BOUNDS) {
      return {
        WIDTH: arenaApi.VIRTUAL_BOUNDS.WIDTH || 1000,
        HEIGHT: arenaApi.VIRTUAL_BOUNDS.HEIGHT || 1250
      };
    }
    return { WIDTH: 1000, HEIGHT: 1250 };
  }

  function getDefaultUnitRadius() {
    const arenaApi = getEngineArena();
    return (arenaApi && typeof arenaApi.DEFAULT_UNIT_RADIUS === 'number')
      ? arenaApi.DEFAULT_UNIT_RADIUS
      : 55;
  }

  function normalizeTeamValue(teamOrUnit) {
    const arenaApi = getEngineArena();
    if (!teamOrUnit) return '';
    if (typeof teamOrUnit === 'string') {
      if (arenaApi && typeof arenaApi.normalizeTeam === 'function') {
        return arenaApi.normalizeTeam(teamOrUnit);
      }
      const norm = teamOrUnit.trim().toLowerCase();
      if (norm === 'user' || norm === 'player') return 'user';
      if (norm === 'enemy' || norm === 'ai') return 'enemy';
      return norm;
    }
    if (arenaApi && typeof arenaApi.getNormalizedTeam === 'function') {
      return arenaApi.getNormalizedTeam(teamOrUnit);
    }
    const u = unwrapEntity(teamOrUnit);
    const raw = (teamOrUnit && (teamOrUnit.team || teamOrUnit.side)) ||
                (u && (u.team || u.side)) || '';
    return normalizeTeamValue(String(raw));
  }

  function getUnitStandardizedLane(unitOrLane, arenaWidth) {
    const arenaApi = getEngineArena();
    if (arenaApi && typeof arenaApi.getStandardizedLane === 'function') {
      return arenaApi.getStandardizedLane(unitOrLane, arenaWidth);
    }
    if (typeof unitOrLane === 'string') {
      const lower = unitOrLane.trim().toLowerCase();
      return (lower.indexOf('left') !== -1 || lower === '1') ? 'left' : 'right';
    }
    const u = unwrapEntity(unitOrLane);
    const rawLane = (unitOrLane && unitOrLane.lane) || (u && u.lane) || '';
    if (typeof rawLane === 'string' && rawLane.trim() !== '') {
      const lower = rawLane.trim().toLowerCase();
      if (lower.indexOf('left') !== -1 || lower === '1') return 'left';
      if (lower.indexOf('right') !== -1 || lower === '2') return 'right';
    }
    const xPos = resolveUnitX(unitOrLane, u);
    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : 1000;
    return (xPos !== null && xPos < width / 2) ? 'left' : 'right';
  }

  function resolveRadius(unit) {
    const fallback = getDefaultUnitRadius();
    const arenaApi = getEngineArena();
    if (arenaApi && typeof arenaApi.getUnitRadius === 'function') {
      return arenaApi.getUnitRadius(unit, fallback);
    }
    if (!unit || typeof unit !== 'object') return fallback;
    const u = unwrapEntity(unit);
    const baseRadius = (unit.model_config && typeof unit.model_config.radius === 'number')
      ? unit.model_config.radius
      : (typeof unit.radius === 'number'
        ? unit.radius
        : ((u && u.model_config && typeof u.model_config.radius === 'number')
          ? u.model_config.radius
          : ((u && typeof u.radius === 'number') ? u.radius : fallback)));
    const scale = (unit.model_config && typeof unit.model_config.scale === 'number')
      ? unit.model_config.scale
      : (typeof unit.scale === 'number'
        ? unit.scale
        : ((u && u.model_config && typeof u.model_config.scale === 'number')
          ? u.model_config.scale
          : ((u && typeof u.scale === 'number') ? u.scale : 1.0)));
    return baseRadius * scale;
  }

  function resolveUnitX(unit, unwrappedUnit) {
    if (unit && typeof unit.x === 'number' && Number.isFinite(unit.x)) return unit.x;
    const u = unwrappedUnit || unwrapEntity(unit);
    if (u && typeof u.x === 'number' && Number.isFinite(u.x)) return u.x;
    return null;
  }

  function resolveUnitY(unit, unwrappedUnit) {
    if (unit && typeof unit.y === 'number' && Number.isFinite(unit.y)) return unit.y;
    const u = unwrappedUnit || unwrapEntity(unit);
    if (u && typeof u.y === 'number' && Number.isFinite(u.y)) return u.y;
    return null;
  }

  /**
   * Synchronizes outer wrapper coordinates (unit.x, unit.y) onto unit.unit.{x, y}
   * whenever unit.unit is an object wrapper.
   */
  function syncUnitCoordinates(unit, unwrappedUnit) {
    if (!unit || typeof unit !== 'object') return;
    const target = unwrappedUnit || unwrapEntity(unit);
    if (target && typeof target === 'object' && !Array.isArray(target) && target !== unit) {
      if (typeof unit.x === 'number' && Number.isFinite(unit.x)) {
        target.x = unit.x;
      }
      if (typeof unit.y === 'number' && Number.isFinite(unit.y)) {
        target.y = unit.y;
      }
    }
  }

  /**
   * Resolves a unit's normalized forward heading vector `(fx, fy)` using `facingAngle`
   * when finite, falling back to the team's canonical march direction (`(0, -1)` for
   * `'user'`, `(0, 1)` for `'enemy'`).
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} unwrappedUnit - Unwrapped inner unit entity.
   * @param {string} team - Normalized team identifier ('user' | 'enemy').
   * @returns {{ x: number, y: number }} Unit forward heading vector.
   */
  function resolveForwardHeading(unit, unwrappedUnit, team) {
    let rawAngle = null;
    if (unit && typeof unit.facingAngle === 'number' && Number.isFinite(unit.facingAngle)) {
      rawAngle = unit.facingAngle;
    } else if (unwrappedUnit && typeof unwrappedUnit.facingAngle === 'number' && Number.isFinite(unwrappedUnit.facingAngle)) {
      rawAngle = unwrappedUnit.facingAngle;
    }

    if (rawAngle !== null) {
      const fx = Math.cos(rawAngle);
      const fy = Math.sin(rawAngle);
      const len = Math.hypot(fx, fy);
      if (Number.isFinite(len) && len > EPSILON) {
        return { x: fx / len, y: fy / len };
      }
    }

    return team === 'enemy' ? { x: 0, y: 1 } : { x: 0, y: -1 };
  }

  /**
   * Checks whether a unit is stationary or combat-engaged (`attackCooldown > 0` or `isAttacking === true`),
   * inspecting both the root entity and wrapped `unit.unit`.
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} [unwrappedUnit] - Unwrapped inner unit entity.
   * @returns {boolean} True if unit is stationary/engaged in combat.
   */
  function isUnitStationaryOrEngaged(unit, unwrappedUnit) {
    if (!unit || typeof unit !== 'object') return false;
    const u = unwrappedUnit || unwrapEntity(unit);

    const rootCooldown = (typeof unit.attackCooldown === 'number' && Number.isFinite(unit.attackCooldown))
      ? unit.attackCooldown
      : 0;
    const innerCooldown = (u && u !== unit && typeof u.attackCooldown === 'number' && Number.isFinite(u.attackCooldown))
      ? u.attackCooldown
      : 0;

    if (rootCooldown > 0 || innerCooldown > 0) {
      return true;
    }

    if (unit.isAttacking === true || (u && u !== unit && u.isAttacking === true)) {
      return true;
    }

    return false;
  }

  /**
   * Resolves a unit's effective movement speed (`effectiveSpeed > 0`), checking movement
   * restriction / hard-CC / casting flags and `movespeed * movespeedMult > 0`.
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} [unwrappedUnit] - Unwrapped inner unit entity.
   * @returns {number} Net effective movement speed in pixels per second (0 when immobile).
   */
  function resolveUnitEffectiveSpeed(unit, unwrappedUnit) {
    if (!unit || typeof unit !== 'object') return 0;
    const u = unwrappedUnit || unwrapEntity(unit);

    const isRestricted = Boolean(
      unit.isMoveRestricted ||
      unit.isRooted ||
      unit.isStunned ||
      unit.isFrozen ||
      unit.isSleeping ||
      unit.isSlept ||
      unit.isAsleep ||
      unit.isHardCC ||
      unit.isIncapacitated ||
      unit.isCasting ||
      unit.isChanneling ||
      (u && u !== unit && (
        u.isMoveRestricted ||
        u.isRooted ||
        u.isStunned ||
        u.isFrozen ||
        u.isSleeping ||
        u.isSlept ||
        u.isAsleep ||
        u.isHardCC ||
        u.isIncapacitated ||
        u.isCasting ||
        u.isChanneling
      ))
    );

    if (isRestricted) {
      return 0;
    }

    let baseSpeed = 0;
    if (unit.main_stats && typeof unit.main_stats.movespeed === 'number' && Number.isFinite(unit.main_stats.movespeed)) {
      baseSpeed = unit.main_stats.movespeed;
    } else if (typeof unit.movespeed === 'number' && Number.isFinite(unit.movespeed)) {
      baseSpeed = unit.movespeed;
    } else if (u && u !== unit) {
      if (u.main_stats && typeof u.main_stats.movespeed === 'number' && Number.isFinite(u.main_stats.movespeed)) {
        baseSpeed = u.main_stats.movespeed;
      } else if (typeof u.movespeed === 'number' && Number.isFinite(u.movespeed)) {
        baseSpeed = u.movespeed;
      }
    }

    let speedMult = 1.0;
    if (typeof unit.movespeedMult === 'number' && Number.isFinite(unit.movespeedMult)) {
      speedMult = unit.movespeedMult;
    } else if (unit.main_stats && typeof unit.main_stats.movespeedMult === 'number' && Number.isFinite(unit.main_stats.movespeedMult)) {
      speedMult = unit.main_stats.movespeedMult;
    } else if (u && u !== unit) {
      if (typeof u.movespeedMult === 'number' && Number.isFinite(u.movespeedMult)) {
        speedMult = u.movespeedMult;
      } else if (u.main_stats && typeof u.main_stats.movespeedMult === 'number' && Number.isFinite(u.main_stats.movespeedMult)) {
        speedMult = u.main_stats.movespeedMult;
      }
    }

    const combatApi = getEngineCombat();
    if (combatApi && typeof combatApi.getEffectiveSpeed === 'function') {
      const computed = combatApi.getEffectiveSpeed(baseSpeed, speedMult);
      return (typeof computed === 'number' && Number.isFinite(computed)) ? Math.max(0, computed) : 0;
    }

    const net = baseSpeed * speedMult;
    return Number.isFinite(net) ? Math.max(0, net) : 0;
  }

  /**
   * Determines which unit in an overlapping same-team, same-lane pair `(unitA, unitB)`
   * is ahead along the team's forward axis (`'user'` advances toward `-Y`, so smaller `y`
   * is in front; `'enemy'` advances toward `+Y`, so larger `y` is in front; ties broken
   * via forward heading projection).
   *
   * @param {string} team - Normalized team identifier ('user' | 'enemy').
   * @param {Object} unitA - First entity.
   * @param {Object} unwrappedA - Unwrapped first entity.
   * @param {number} ax - X coordinate of unitA.
   * @param {number} ay - Y coordinate of unitA.
   * @param {Object} unitB - Second entity.
   * @param {Object} unwrappedB - Unwrapped second entity.
   * @param {number} bx - X coordinate of unitB.
   * @param {number} by - Y coordinate of unitB.
   * @returns {'A'|'B'} `'A'` if unitA is in front, `'B'` if unitB is in front.
   */
  function identifyFrontUnit(team, unitA, unwrappedA, ax, ay, unitB, unwrappedB, bx, by) {
    const dy = ay - by;
    if (Math.abs(dy) > EPSILON) {
      if (team === 'user') {
        return ay < by ? 'A' : 'B';
      }
      if (team === 'enemy') {
        return ay > by ? 'A' : 'B';
      }
    }

    const headingA = resolveForwardHeading(unitA, unwrappedA, team);
    const headingB = resolveForwardHeading(unitB, unwrappedB, team);
    const avgFx = (headingA.x + headingB.x) * 0.5;
    const avgFy = (headingA.y + headingB.y) * 0.5;
    const forwardDiff = ((ax - bx) * avgFx) + ((ay - by) * avgFy);
    return forwardDiff >= 0 ? 'A' : 'B';
  }

  /**
   * Updates `avoidanceSide` across both `unit` and wrapped `unit.unit` when present.
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} unwrappedUnit - Unwrapped inner unit entity.
   * @param {number} side - Lateral side sign (`-1` | `0` | `1`).
   */
  function syncAvoidanceSide(unit, unwrappedUnit, side) {
    if (unit && typeof unit === 'object') {
      unit.avoidanceSide = side;
    }
    if (unwrappedUnit && typeof unwrappedUnit === 'object' && unwrappedUnit !== unit) {
      unwrappedUnit.avoidanceSide = side;
    }
  }

  /**
   * Selects the unit tangent vector strictly perpendicular (`±90°`) to `(fwdX, fwdY)`
   * (`leftTangent = (-fwdY, fwdX)` vs `rightTangent = (fwdY, -fwdX)`).
   *
   * When `isRearFlankingEngagedAlly` is true:
   * - If the frontline ally pinches the outer corridor (`frontOuterClearance < 3.0 * rearRadius`
   *   or `frontOuterClearance < rearRadius + frontRadius + 24`), selects the tangent pointing
   *   inward toward `midX` and updates `avoidanceSide` across `unit` and `unit.unit` to match.
   * - Otherwise respects `rearUnit.avoidanceSide` if non-zero and clear (`tangentClearance >= rearRadius`),
   *   or biases toward the open outer wall (`outerWallX`) when clear, falling back to the side with
   *   greater horizontal lane clearance inside `[laneMinX, laneMaxX]`.
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} unwrappedUnit - Unwrapped inner unit entity.
   * @param {string} team - Normalized team ('user' | 'enemy').
   * @param {number} x - Current X coordinate of the unit.
   * @param {number} radius - Collision radius of the unit (`rearRadius`).
   * @param {string} lane - Standardized lane ('left' | 'right').
   * @param {number} width - Arena virtual width.
   * @param {number} midX - Arena horizontal midline (`width * 0.5`).
   * @param {number} fwdX - Forward heading X component.
   * @param {number} fwdY - Forward heading Y component.
   * @param {boolean} isRearFlankingEngagedAlly - True when rear unit is flanking a stationary/engaged frontline ally.
   * @param {boolean} outerCorridorPinched - True when frontline ally pinches the outer corridor.
   * @returns {{ x: number, y: number, inward: boolean, clearance: number }} Unit tangent direction vector, inward flag, and horizontal lane clearance.
   */
  function chooseSlideTangent(unit, unwrappedUnit, team, x, radius, lane, width, midX, fwdX, fwdY, isRearFlankingEngagedAlly, outerCorridorPinched) {
    let leftTx = -fwdY;
    let leftTy = fwdX;
    const len = Math.hypot(leftTx, leftTy);
    if (Number.isFinite(len) && len > EPSILON) {
      leftTx /= len;
      leftTy /= len;
    } else {
      leftTx = 1;
      leftTy = 0;
    }

    const rightTx = fwdY;
    const rightTy = -fwdX;

    const isLeftLane = lane === 'left';
    const outwardDirX = isLeftLane ? -1 : 1;
    const inwardDirX = isLeftLane ? 1 : -1;
    const laneMinX = isLeftLane ? radius : (midX + radius);
    const laneMaxX = isLeftLane ? (midX - radius) : (width - radius);

    const outerClearance = isLeftLane
      ? Math.max(0, x - laneMinX)
      : Math.max(0, laneMaxX - x);
    const midlineClearance = isLeftLane
      ? Math.max(0, laneMaxX - x)
      : Math.max(0, x - laneMinX);

    // Purely horizontal heading yields vertical tangents; synthesize lateral tangent when forced inward
    if (Math.abs(leftTx) <= EPSILON) {
      if (isRearFlankingEngagedAlly && outerCorridorPinched) {
        syncAvoidanceSide(unit, unwrappedUnit, inwardDirX);
        return { x: inwardDirX, y: 0, inward: true, clearance: midlineClearance };
      }
      const marchY = team === 'enemy' ? 1 : -1;
      return (leftTy * marchY >= 0)
        ? { x: leftTx, y: leftTy, inward: false, clearance: outerClearance }
        : { x: rightTx, y: rightTy, inward: false, clearance: outerClearance };
    }

    const outerTangent = (leftTx * outwardDirX > 0)
      ? { x: leftTx, y: leftTy, inward: false, clearance: outerClearance }
      : { x: rightTx, y: rightTy, inward: false, clearance: outerClearance };
    const innerTangent = (leftTx * inwardDirX > 0)
      ? { x: leftTx, y: leftTy, inward: true, clearance: midlineClearance }
      : { x: rightTx, y: rightTy, inward: true, clearance: midlineClearance };

    let avoidanceHint = 0;
    if (unit && typeof unit.avoidanceSide === 'number' && Number.isFinite(unit.avoidanceSide)) {
      avoidanceHint = unit.avoidanceSide;
    } else if (unwrappedUnit && typeof unwrappedUnit.avoidanceSide === 'number' && Number.isFinite(unwrappedUnit.avoidanceSide)) {
      avoidanceHint = unwrappedUnit.avoidanceSide;
    }

    if (isRearFlankingEngagedAlly) {
      // 1. If frontline ally pinches the outer corridor, force inward slide toward midX and sync avoidanceSide
      if (outerCorridorPinched) {
        syncAvoidanceSide(unit, unwrappedUnit, inwardDirX);
        return innerTangent;
      }

      // 2. Respect rearUnit.avoidanceSide if non-zero and clear (tangentClearance >= rearRadius)
      if (avoidanceHint !== 0) {
        const preferredTangent = (avoidanceHint * outwardDirX > 0) ? outerTangent : innerTangent;
        if (preferredTangent.clearance >= radius) {
          return preferredTangent;
        }
      }

      // 3. Bias toward the open outer wall (outerWallX) when clear
      if (outerTangent.clearance >= radius) {
        return outerTangent;
      }

      // 4. Fallback to whichever side has greater horizontal lane clearance inside [laneMinX, laneMaxX]
      return midlineClearance > outerClearance ? innerTangent : outerTangent;
    }

    // Standard non-engaged same-team pair tangent selection
    const outerWallBlockedThreshold = Math.max(radius * 0.75, 24);
    if (outerClearance < outerWallBlockedThreshold && midlineClearance > outerClearance) {
      return innerTangent;
    }

    // Inside or near the midline trap zone, steer outward away from x = midX
    if (midlineClearance <= radius * 0.25) {
      return outerTangent;
    }

    // Honor an inward avoidanceSide hint when outer clearance is tight and inner clearance is wider
    if (avoidanceHint !== 0 && (avoidanceHint * outwardDirX) < 0) {
      if (midlineClearance > outerClearance + radius * 0.5 && outerClearance < radius * 1.25) {
        return innerTangent;
      }
    }

    return outerTangent;
  }

  /**
   * Computes a same-team, same-lane unit's separation displacement vector.
   *
   * When `isRearUnit && frontIsEngaged` and `effectiveSpeed > 0`:
   * - Resolves the rear unit's forward heading `(fwdX, fwdY)` from `facingAngle` (or team march direction).
   * - Selects the unit tangent strictly perpendicular (`±90°`) to `(fwdX, fwdY)`, forcing the inward
   *   tangent toward `midX` (and syncing `avoidanceSide`) when the frontline ally pinches the outer corridor
   *   (`frontOuterClearance < 3.0 * rearRadius || frontOuterClearance < rearRadius + frontRadius + 24`).
   * - Projects **100% of `fullSeparationMag`** strictly along the chosen perpendicular tangent vector
   *   with **zero** component along `-facingAngle` (`radialBackwardPush = 0`), allowing the rear melee
   *   unit to slide cleanly around the engaged frontline ally without vibrating behind them.
   *
   * For non-engaged same-team pairs (`!frontIsEngaged`), retains the standard `TANGENTIAL_SLIDE_SHARE = 0.70`
   * tangential projection and midline trap-zone lateral bias.
   *
   * @param {Object} unit - Root unit entity.
   * @param {Object} unwrappedUnit - Unwrapped inner unit entity.
   * @param {string} team - Normalized team ('user' | 'enemy').
   * @param {string} lane - Standardized lane ('left' | 'right').
   * @param {number} x - Unit X coordinate.
   * @param {number} radius - Unit collision radius (`rearRadius`).
   * @param {number} radialPushX - Radial repulsion X component applied to this unit.
   * @param {number} radialPushY - Radial repulsion Y component applied to this unit.
   * @param {number} fullSeparationMag - Scalar separation magnitude allocated to this unit.
   * @param {number} width - Arena virtual width.
   * @param {number} midX - Arena horizontal midline (`width * 0.5`).
   * @param {Object} [flankContext=null] - Optional context when `unit` is the rear unit in an overlapping pair.
   * @returns {{ x: number, y: number }} Adjusted separation displacement vector.
   */
  function computeAllySeparationPush(unit, unwrappedUnit, team, lane, x, radius, radialPushX, radialPushY, fullSeparationMag, width, midX, flankContext) {
    let outX = radialPushX;
    let outY = radialPushY;

    const heading = resolveForwardHeading(unit, unwrappedUnit, team);
    const fwdX = heading.x;
    const fwdY = heading.y;

    const isRearFlankingEngagedAlly = Boolean(
      flankContext &&
      flankContext.isRearUnit === true &&
      flankContext.frontIsEngaged === true
    );
    const frontRadius = (flankContext && typeof flankContext.frontRadius === 'number' && Number.isFinite(flankContext.frontRadius))
      ? flankContext.frontRadius
      : radius;
    const outerCorridorPinched = Boolean(
      flankContext &&
      typeof flankContext.frontOuterClearance === 'number' &&
      (
        flankContext.frontOuterClearance < (3.0 * radius) ||
        flankContext.frontOuterClearance < (radius + frontRadius + 24)
      )
    );

    const effectiveSpeed = resolveUnitEffectiveSpeed(unit, unwrappedUnit);

    if (isRearFlankingEngagedAlly && effectiveSpeed > 0) {
      const tangent = chooseSlideTangent(
        unit, unwrappedUnit, team, x, radius, lane, width, midX, fwdX, fwdY, true, outerCorridorPinched
      );

      // Project 100% of fullSeparationMag strictly along the chosen ±90° perpendicular tangent,
      // with zero component along -facingAngle (radialBackwardPush = 0).
      const impulse = Number.isFinite(fullSeparationMag) && fullSeparationMag > 0
        ? fullSeparationMag
        : Math.hypot(radialPushX, radialPushY);
      outX = tangent.x * impulse;
      outY = tangent.y * impulse;

      if (!Number.isFinite(outX)) outX = 0;
      if (!Number.isFinite(outY)) outY = 0;
      return { x: outX, y: outY };
    }

    // Standard fallback for non-engaged same-team pairs (or immobile rear units)
    const forwardDot = (radialPushX * fwdX) + (radialPushY * fwdY);
    const hasOpposingRadialPush = Number.isFinite(forwardDot) && forwardDot < -1e-4;

    if (hasOpposingRadialPush) {
      const opposingMag = -forwardDot;
      const tangent = chooseSlideTangent(
        unit, unwrappedUnit, team, x, radius, lane, width, midX, fwdX, fwdY, false, false
      );
      const slideMag = opposingMag * TANGENTIAL_SLIDE_SHARE;
      outX += tangent.x * slideMag;
      outY += tangent.y * slideMag;
    }

    // Bias/flip inward lateral ally repulsion outward when inside the x = midX trap zone
    const trapMargin = 1.25 * radius;
    if (lane === 'left' && x >= midX - trapMargin) {
      if (outX > 0) {
        outX = -outX;
      } else if (Math.abs(outX) <= 1e-4 && fullSeparationMag > 0) {
        outX = -fullSeparationMag * 0.35;
      }
    } else if (lane === 'right' && x <= midX + trapMargin) {
      if (outX < 0) {
        outX = -outX;
      } else if (Math.abs(outX) <= 1e-4 && fullSeparationMag > 0) {
        outX = fullSeparationMag * 0.35;
      }
    }

    if (!Number.isFinite(outX)) outX = 0;
    if (!Number.isFinite(outY)) outY = 0;

    return { x: outX, y: outY };
  }

  /* ==========================================================================
     SECTION 1: PUBLIC API METHODS
     ========================================================================== */

  /**
   * Helper to check if an entity qualifies as a master/caster unit relative to another entity.
   *
   * @param {Object} unit - Entity to inspect.
   * @param {Object} [otherUnit] - Optional second entity to check direct ownership relations.
   * @returns {boolean} True if entity is a master/caster.
   */
  function isMasterOrCaster(unit, otherUnit) {
    if (!unit) return false;
    const u = unwrapEntity(unit);
    const o = otherUnit ? unwrapEntity(otherUnit) : null;

    // 1. Direct ownership relation: otherUnit explicitly references unit as master/summoner
    if (otherUnit && o) {
      if (otherUnit.masterRef === unit || otherUnit.master === unit ||
          otherUnit.masterRef === u || otherUnit.master === u ||
          o.masterRef === unit || o.master === unit ||
          o.masterRef === u || o.master === u) {
        return true;
      }
      const uId = resolveEntityId(unit);
      if (uId !== undefined && uId !== null) {
        if (otherUnit.masterId === uId || otherUnit.summonerId === uId ||
            o.masterId === uId || o.summonerId === uId) {
          return true;
        }
      }
    }

    // 2. Master / Caster / Casting state flags
    if (unit.isMaster || unit.isCaster || unit.isCasting || unit.isChanneling ||
        (u && (u.isMaster || u.isCaster || u.isCasting || u.isChanneling))) {
      return true;
    }

    // 3. Entity is not a minion/summon while the other entity IS a minion/summon
    const isMinion = Boolean(
      unit.isMinion || unit.isSummoned || unit.isSummon ||
      (u && (u.isMinion || u.isSummoned || u.isSummon))
    );
    const isOtherMinion = (otherUnit && o) ? Boolean(
      otherUnit.isMinion || otherUnit.isSummoned || otherUnit.isSummon ||
      o.isMinion || o.isSummoned || o.isSummon
    ) : false;

    if (!isMinion && isOtherMinion) {
      return true;
    }

    return false;
  }

  /**
   * Helper to check if an entity qualifies as a minion/summoned unit relative to another entity.
   *
   * @param {Object} unit - Entity to inspect.
   * @param {Object} [otherUnit] - Optional second entity to check direct ownership relations.
   * @returns {boolean} True if entity is a minion/summoned unit.
   */
  function isMinionOrSummon(unit, otherUnit) {
    if (!unit) return false;
    const u = unwrapEntity(unit);
    const o = otherUnit ? unwrapEntity(otherUnit) : null;

    // 1. Direct ownership relation: unit explicitly references otherUnit as master/summoner
    if (otherUnit && o) {
      if (unit.masterRef === otherUnit || unit.master === otherUnit ||
          (u && (u.masterRef === otherUnit || u.master === otherUnit)) ||
          unit.masterRef === o || unit.master === o ||
          (u && (u.masterRef === o || u.master === o))) {
        return true;
      }
      const oId = resolveEntityId(otherUnit);
      if (oId !== undefined && oId !== null) {
        if (unit.masterId === oId || unit.summonerId === oId ||
            (u && (u.masterId === oId || u.summonerId === oId))) {
          return true;
        }
      }
    }

    // 2. Minion / Summon state flags
    if (unit.isMinion || unit.isSummoned || unit.isSummon ||
        (u && (u.isMinion || u.isSummoned || u.isSummon))) {
      return true;
    }

    return false;
  }

  /**
   * Repulsive Collision Separation (applySeparation).
   * Resolves overlapping between same-lane allies and opposing units in melee range (d < r_A + r_B).
   * Enforces caster immobility during repulsive separation so that when unit abilities or summons place units
   * near a caster, or when a caster actively reels in enemies via `forcedPull`, the caster is never pushed
   * around or displaced (0 displacement), and the summoned or pulled units take 100% of the separation vector.
   *
   * When a rear same-team, same-lane unit collides with a stationary/combat-engaged frontline ally
   * (`frontIsEngaged`), separation becomes strictly asymmetric (0% displacement on the frontline ally,
   * 100% lateral tangential displacement on the rear unit) with zero backward (`-facingAngle`) component,
   * allowing rear melee units to slide cleanly around the tank's circumference without vibrating behind them.
   * For non-engaged same-team pairs, retains the 50% / 50% split and `TANGENTIAL_SLIDE_SHARE = 0.70`
   * tangential slide with midline trap-zone lateral bias.
   *
   * For opposing-team pairs (`!sameTeam`), only resolves genuine collision-ring overlap (`d < minDistance - 1.0`,
   * capping post-separation distance at `minDistance + 1.0`) so separation immediately prior to Step 6
   * `EngineCombat.updateCombat` never pushes secondary melee flankers past `effectiveReach` (`r_A + r_B + 5`),
   * while preserving asymmetric caster/master immobility (`0% / 100%`) during active `forcedPull`.
   *
   * Also skips attached units (such as Seraph during Guardian Grace) so an attached unit rides its host
   * ally without midline nudges, without pushing its host ally apart, and without exerting repulsive forces
   * on surrounding units.
   *
   * Also applies midline soft barrier repulsion forces along x = 500, accumulates offsets in a single
   * buffer pass to prevent order-dependent loop bias, and clamps each unit via EngineArena.clampToLane.
   *
   * @param {Array<Object>} units - List of active player entities in battle.
   * @param {number} [arenaWidth=1000] - Arena width for lane filtering and clamping.
   * @param {number} [arenaHeight=1250] - Arena height for vertical bounds.
   */
  function applySeparation(units, arenaWidth, arenaHeight) {
    if (!Array.isArray(units) || units.length < 2) return;

    const bounds = getArenaBounds();
    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : bounds.WIDTH;
    const height = (typeof arenaHeight === 'number' && Number.isFinite(arenaHeight) && arenaHeight > 0) ? arenaHeight : bounds.HEIGHT;
    const midX = width * 0.5; // 500 midline
    const arenaApi = getEngineArena();

    const offsets = new Array(units.length);
    for (let i = 0; i < units.length; i++) {
      offsets[i] = { x: 0, y: 0 };
    }

    for (let i = 0; i < units.length; i++) {
      const unitA = units[i];
      if (isEntityInactive(unitA)) continue;
      if (isAttachedUnit(unitA)) continue;

      const teamA = normalizeTeamValue(unitA);
      const laneA = getUnitStandardizedLane(unitA, width);
      const radiusA = resolveRadius(unitA);
      const unwrappedA = unwrapEntity(unitA);

      const ax = resolveUnitX(unitA, unwrappedA);
      const ay = resolveUnitY(unitA, unwrappedA);
      const safeAx = ax !== null ? ax : (laneA === 'left' ? width * 0.25 : width * 0.75);
      const safeAy = ay !== null ? ay : (height * 0.5);

      // Midline soft barrier repulsion force in virtual workspace space (midline = 500)
      const softBuffer = radiusA * 0.25;
      const trapBoundaryOffset = radiusA + softBuffer; // 1.25 * radiusA
      if (laneA === 'left' && safeAx >= midX - trapBoundaryOffset) {
        const penetration = safeAx - (midX - trapBoundaryOffset);
        const softPush = 2.5 + (Number.isFinite(penetration) && penetration > 0 ? penetration * 0.35 : 0);
        offsets[i].x -= softPush;
      } else if (laneA === 'right' && safeAx <= midX + trapBoundaryOffset) {
        const penetration = (midX + trapBoundaryOffset) - safeAx;
        const softPush = 2.5 + (Number.isFinite(penetration) && penetration > 0 ? penetration * 0.35 : 0);
        offsets[i].x += softPush;
      }

      for (let j = i + 1; j < units.length; j++) {
        const unitB = units[j];
        if (isEntityInactive(unitB)) continue;
        if (isAttachmentPair(unitA, unitB) || isAttachedUnit(unitA) || isAttachedUnit(unitB)) continue;

        const teamB = normalizeTeamValue(unitB);
        const laneB = getUnitStandardizedLane(unitB, width);
        const isSameTeamPair = (teamA !== '' && teamA === teamB);

        // Same-team separation applies strictly within the same lane
        if (isSameTeamPair && laneA !== laneB) continue;

        const radiusB = resolveRadius(unitB);
        const minDistance = radiusA + radiusB;
        const unwrappedB = unwrapEntity(unitB);

        const bx = resolveUnitX(unitB, unwrappedB);
        const by = resolveUnitY(unitB, unwrappedB);
        const safeBx = bx !== null ? bx : (laneB === 'left' ? width * 0.25 : width * 0.75);
        const safeBy = by !== null ? by : (height * 0.5);

        const dx = safeAx - safeBx;
        const dy = safeAy - safeBy;
        const d = Math.hypot(dx, dy);

        // For opposing-team pairs, only separate genuine inner collision overlap (d < minDistance - 1.0)
        // so melee attackers touching at rA + rB are never pushed beyond EngineCombat's effectiveReach (rA + rB + 5).
        const activationDistance = isSameTeamPair ? minDistance : Math.max(0, minDistance - 1.0);

        if (!Number.isFinite(d) || d < activationDistance) {
          let nx;
          let ny;
          let safeDist;

          if (!Number.isFinite(d) || d < EPSILON) {
            // Deterministic unit normal vector derived from pair indices (i, j) to prevent NaN singularity
            const fallbackAngle = (i * GOLDEN_ANGLE) + (j * PAIR_ANGLE_STEP);
            nx = Math.cos(fallbackAngle);
            ny = Math.sin(fallbackAngle);
            safeDist = 0;
          } else {
            nx = dx / d;
            ny = dy / d;
            safeDist = d;
          }

          if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
            nx = 1;
            ny = 0;
          }

          let overlap = Math.max(0, minDistance - safeDist);
          if (!isSameTeamPair) {
            // Cap opposing separation so post-separation center distance never exceeds minDistance + 1.0
            const maxOpposingSeparation = Math.max(0, (minDistance + 1.0) - safeDist);
            overlap = Math.min(overlap, maxOpposingSeparation);
          }

          const deltaXSep = nx * overlap;
          const deltaYSep = ny * overlap;

          const isAMasterBMinion = isMasterOrCaster(unitA, unitB) && isMinionOrSummon(unitB, unitA);
          const isBMasterAMinion = isMasterOrCaster(unitB, unitA) && isMinionOrSummon(unitA, unitB);

          const pullB = unitB.forcedPull || (unwrappedB && unwrappedB.forcedPull);
          const pullA = unitA.forcedPull || (unwrappedA && unwrappedA.forcedPull);

          const idA = resolveEntityId(unitA);
          const idB = resolveEntityId(unitB);

          const isAPullingB = Boolean(
            pullB &&
            (pullB.target === unitA || pullB.caster === unitA ||
             (unwrappedA && (pullB.target === unwrappedA || pullB.caster === unwrappedA)) ||
             (idA !== null && idA !== undefined && (pullB.casterId === idA || pullB.targetId === idA)))
          );
          const isBPullingA = Boolean(
            pullA &&
            (pullA.target === unitB || pullA.caster === unitB ||
             (unwrappedB && (pullA.target === unwrappedB || pullA.caster === unwrappedB)) ||
             (idB !== null && idB !== undefined && (pullA.casterId === idB || pullA.targetId === idB)))
          );

          const anchorA = isAMasterBMinion || isAPullingB;
          const anchorB = isBMasterAMinion || isBPullingA;

          let flankContextA = null;
          let flankContextB = null;
          let frontTag = null;
          let frontIsEngaged = false;

          if (isSameTeamPair) {
            frontTag = identifyFrontUnit(
              teamA, unitA, unwrappedA, safeAx, safeAy, unitB, unwrappedB, safeBx, safeBy
            );
            const outerWallX = laneA === 'left' ? 0 : width;
            if (frontTag === 'A') {
              frontIsEngaged = isUnitStationaryOrEngaged(unitA, unwrappedA);
              const frontOuterClearance = Math.abs(safeAx - outerWallX) - radiusA;
              flankContextB = {
                isRearUnit: true,
                frontIsEngaged: frontIsEngaged,
                frontRadius: radiusA,
                frontOuterClearance: frontOuterClearance
              };
            } else {
              frontIsEngaged = isUnitStationaryOrEngaged(unitB, unwrappedB);
              const frontOuterClearance = Math.abs(safeBx - outerWallX) - radiusB;
              flankContextA = {
                isRearUnit: true,
                frontIsEngaged: frontIsEngaged,
                frontRadius: radiusB,
                frontOuterClearance: frontOuterClearance
              };
            }
          }

          if (anchorA && !anchorB) {
            // unitA is master/pulling caster: 0 displacement. unitB is summoned minion/pulled target: 100% displacement.
            let pushBx = -deltaXSep;
            let pushBy = -deltaYSep;
            if (isSameTeamPair) {
              const adjB = computeAllySeparationPush(
                unitB, unwrappedB, teamB, laneB, safeBx, radiusB,
                pushBx, pushBy, overlap, width, midX, flankContextB
              );
              pushBx = adjB.x;
              pushBy = adjB.y;
            }
            offsets[j].x += pushBx;
            offsets[j].y += pushBy;
          } else if (anchorB && !anchorA) {
            // unitB is master/pulling caster: 0 displacement. unitA is summoned minion/pulled target: 100% displacement.
            let pushAx = deltaXSep;
            let pushAy = deltaYSep;
            if (isSameTeamPair) {
              const adjA = computeAllySeparationPush(
                unitA, unwrappedA, teamA, laneA, safeAx, radiusA,
                pushAx, pushAy, overlap, width, midX, flankContextA
              );
              pushAx = adjA.x;
              pushAy = adjA.y;
            }
            offsets[i].x += pushAx;
            offsets[i].y += pushAy;
          } else if (isSameTeamPair && frontIsEngaged && !anchorA && !anchorB) {
            // Strictly asymmetric 0% front / 100% rear lateral tangential displacement
            // when a rear unit collides with a stationary/combat-engaged frontline ally.
            if (frontTag === 'A') {
              const adjB = computeAllySeparationPush(
                unitB, unwrappedB, teamB, laneB, safeBx, radiusB,
                -deltaXSep, -deltaYSep, overlap, width, midX, flankContextB
              );
              offsets[j].x += adjB.x;
              offsets[j].y += adjB.y;
            } else {
              const adjA = computeAllySeparationPush(
                unitA, unwrappedA, teamA, laneA, safeAx, radiusA,
                deltaXSep, deltaYSep, overlap, width, midX, flankContextA
              );
              offsets[i].x += adjA.x;
              offsets[i].y += adjA.y;
            }
          } else {
            // Standard 50/50 split separation between equal entities
            let pushAx = deltaXSep * 0.5;
            let pushAy = deltaYSep * 0.5;
            let pushBx = -deltaXSep * 0.5;
            let pushBy = -deltaYSep * 0.5;

            if (isSameTeamPair) {
              const halfOverlap = overlap * 0.5;
              const adjA = computeAllySeparationPush(
                unitA, unwrappedA, teamA, laneA, safeAx, radiusA,
                pushAx, pushAy, halfOverlap, width, midX, flankContextA
              );
              const adjB = computeAllySeparationPush(
                unitB, unwrappedB, teamB, laneB, safeBx, radiusB,
                pushBx, pushBy, halfOverlap, width, midX, flankContextB
              );
              pushAx = adjA.x;
              pushAy = adjA.y;
              pushBx = adjB.x;
              pushBy = adjB.y;
            }

            offsets[i].x += pushAx;
            offsets[i].y += pushAy;
            offsets[j].x += pushBx;
            offsets[j].y += pushBy;
          }
        }
      }
    }

    // Single Application Pass: Apply accumulated offsets, clamp to lane, and sync wrapped entities
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!isEntityInactive(u) && !isAttachedUnit(u)) {
        const unwrappedU = unwrapEntity(u);
        const laneU = getUnitStandardizedLane(u, width);
        const baseX = resolveUnitX(u, unwrappedU);
        const baseY = resolveUnitY(u, unwrappedU);
        const startX = baseX !== null ? baseX : (laneU === 'left' ? width * 0.25 : width * 0.75);
        const startY = baseY !== null ? baseY : (height * 0.5);

        const offX = Number.isFinite(offsets[i].x) ? offsets[i].x : 0;
        const offY = Number.isFinite(offsets[i].y) ? offsets[i].y : 0;

        u.x = startX + offX;
        u.y = startY + offY;
        syncUnitCoordinates(u, unwrappedU);

        if (arenaApi && typeof arenaApi.clampToLane === 'function') {
          const clamped = arenaApi.clampToLane(u, width, height);
          if (clamped && typeof clamped === 'object') {
            if (typeof clamped.x === 'number' && Number.isFinite(clamped.x)) u.x = clamped.x;
            if (typeof clamped.y === 'number' && Number.isFinite(clamped.y)) u.y = clamped.y;
          }
        }

        syncUnitCoordinates(u, unwrappedU);
      }
    }
  }

  /**
   * Enforces one-way physical wall collision constraints for active barricades.
   * Allied units matching the barricade's owner/passable team pass through freely in either direction,
   * while opposing units whose horizontal extent overlaps the barricade's [startX, endX] span are
   * hard-clamped against the upper or lower surface of the wall based on their pre-displacement
   * vertical position (prevY).
   *
   * @param {Object} unit - Player unit entity to constrain.
   * @param {number} prevY - Vertical Y coordinate prior to frame displacement.
   * @param {Array<Object>} barricades - List of active barricade wall objects.
   * @param {number} [arenaWidth=1000] - Arena virtual width.
   * @param {number} [arenaHeight=1250] - Arena virtual height.
   */
  function enforceBarricadeConstraints(unit, prevY, barricades, arenaWidth, arenaHeight) {
    if (!unit || isEntityInactive(unit) || !Array.isArray(barricades) || barricades.length === 0) {
      return;
    }

    const bounds = getArenaBounds();
    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : bounds.WIDTH;
    const unitTeam = normalizeTeamValue(unit);
    const unwrappedUnit = unwrapEntity(unit);
    const unitRadius = resolveRadius(unit);

    const resolvedX = resolveUnitX(unit, unwrappedUnit);
    if (resolvedX !== null && (typeof unit.x !== 'number' || !Number.isFinite(unit.x))) {
      unit.x = resolvedX;
    }

    const resolvedY = resolveUnitY(unit, unwrappedUnit);
    if (resolvedY !== null && (typeof unit.y !== 'number' || !Number.isFinite(unit.y))) {
      unit.y = resolvedY;
    }

    for (let i = 0; i < barricades.length; i++) {
      const b = barricades[i];
      if (!b || typeof b !== 'object') continue;

      // Filter out inactive, expired, dead, or zero-duration barricades
      if (b.active === false || b.expired === true || Boolean(b.expired) || b.isDead === true || Boolean(b.isDead)) {
        continue;
      }
      if (typeof b.duration === 'number' && (!Number.isFinite(b.duration) || b.duration <= 0)) {
        continue;
      }
      if (typeof b.life === 'number' && (!Number.isFinite(b.life) || b.life <= 0)) {
        continue;
      }
      if (typeof b.y !== 'number' || !Number.isFinite(b.y)) {
        continue;
      }

      const barricadeTeam = normalizeTeamValue(b.passableByTeam || b.ownerTeam || b.team);

      // Same-Team Pass-Through: allied units pass freely in either direction with zero obstruction
      if (unitTeam === barricadeTeam) {
        continue;
      }

      // Horizontal Span Overlap Check: verify [unitX - unitRadius, unitX + unitRadius] overlaps [spanMinX, spanMaxX]
      let rawStartX;
      let rawEndX;
      if (typeof b.startX === 'number' && Number.isFinite(b.startX)) {
        rawStartX = b.startX;
      } else if (typeof b.x1 === 'number' && Number.isFinite(b.x1)) {
        rawStartX = b.x1;
      } else if (typeof b.lane === 'string' && b.lane.trim() !== '') {
        rawStartX = getUnitStandardizedLane(b.lane, width) === 'right' ? (width * 0.5) : 0;
      } else {
        rawStartX = 0;
      }

      if (typeof b.endX === 'number' && Number.isFinite(b.endX)) {
        rawEndX = b.endX;
      } else if (typeof b.x2 === 'number' && Number.isFinite(b.x2)) {
        rawEndX = b.x2;
      } else if (typeof b.lane === 'string' && b.lane.trim() !== '') {
        rawEndX = getUnitStandardizedLane(b.lane, width) === 'left' ? (width * 0.5) : width;
      } else {
        rawEndX = width;
      }

      const spanMinX = Math.min(rawStartX, rawEndX);
      const spanMaxX = Math.max(rawStartX, rawEndX);
      const unitX = resolveUnitX(unit, unwrappedUnit);

      if (unitX !== null) {
        if ((unitX + unitRadius) <= spanMinX || (unitX - unitRadius) >= spanMaxX) {
          continue;
        }
      }

      // Opposing-Team Hard Block along vertical surface of barricade
      const halfThickness = ((typeof b.thickness === 'number' && Number.isFinite(b.thickness) && b.thickness > 0) ? b.thickness : 24) * 0.5;
      const currentY = resolveUnitY(unit, unwrappedUnit);
      const startY = (typeof prevY === 'number' && Number.isFinite(prevY)) ? prevY : currentY;

      if (typeof startY !== 'number' || !Number.isFinite(startY)) {
        continue;
      }

      if (typeof unit.y !== 'number' || !Number.isFinite(unit.y)) {
        unit.y = startY;
      }

      if (startY <= b.y) {
        // Approaching from the upper / enemy side
        unit.y = Math.min(unit.y, b.y - halfThickness - unitRadius);
      } else {
        // Approaching from the lower / user side
        unit.y = Math.max(unit.y, b.y + halfThickness + unitRadius);
      }

      syncUnitCoordinates(unit, unwrappedUnit);
    }
  }

  /**
   * Evaluates whether two circles overlap or touch in 2D virtual space.
   *
   * @param {number} x1 - Center X coordinate of the first circle.
   * @param {number} y1 - Center Y coordinate of the first circle.
   * @param {number} r1 - Radius of the first circle.
   * @param {number} x2 - Center X coordinate of the second circle.
   * @param {number} y2 - Center Y coordinate of the second circle.
   * @param {number} r2 - Radius of the second circle.
   * @returns {boolean} True if Euclidean distance between centers is less than or equal to r1 + r2.
   */
  function checkCircleOverlap(x1, y1, r1, x2, y2, r2) {
    if (typeof x1 !== 'number' || typeof y1 !== 'number' || typeof r1 !== 'number' ||
        typeof x2 !== 'number' || typeof y2 !== 'number' || typeof r2 !== 'number' ||
        !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(r1) ||
        !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(r2)) {
      return false;
    }
    return Math.hypot(x2 - x1, y2 - y1) <= (Math.max(0, r1) + Math.max(0, r2));
  }

  /* ==========================================================================
     SECTION 2: PUBLIC MODULE EXPORT
     ========================================================================== */

  const EnginePhysics = {
    isMasterOrCaster: isMasterOrCaster,
    isMinionOrSummon: isMinionOrSummon,
    applySeparation: applySeparation,
    enforceBarricadeConstraints: enforceBarricadeConstraints,
    checkCircleOverlap: checkCircleOverlap
  };

  return EnginePhysics;
}));