/**
 * engine_projectile.js - Projectile & Trajectory System Engine
 *
 * Sole responsibility:
 * - Projectile instantiation (spawnProjectile, spawnClusterSubProjectiles)
 * - Trajectory kinematics (linear, homing, lobbed, piercing, orbital)
 * - Euclidean collision hit detection
 * - Impact payload dispatch (direct, ricochet, cluster, aoe_hazard)
 *
 * Delegates geometry/normalization to EngineArena, vitality checks to EngineUnit,
 * target searches to EngineTargeting, damage resolution to EngineCombat,
 * ground hazard creation to EngineHazards, and trail/impact VFX to EngineVFX.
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

  if (globalScope) { globalScope.EngineProjectile = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineProjectile = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineProjectile = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineProjectile = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineProjectile = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves a peer engine subsystem from simulation state or global scopes.
   *
   * @param {Object|null} state - Battle simulation state context.
   * @param {string} engineName - Subsystem module identifier (e.g., 'EngineCombat', 'EngineArena').
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveEngineSubsystem(state, engineName) {
    if (state && typeof state === 'object') {
      if (state[engineName] && typeof state[engineName] === 'object') {
        return state[engineName];
      }
      if (state.engines && typeof state.engines === 'object' && state.engines[engineName]) {
        return state.engines[engineName];
      }
    }
    if (typeof globalThis !== 'undefined' && globalThis[engineName]) {
      return globalThis[engineName];
    }
    if (typeof window !== 'undefined' && window[engineName]) {
      return window[engineName];
    }
    if (typeof self !== 'undefined' && self[engineName]) {
      return self[engineName];
    }
    if (typeof global !== 'undefined' && global[engineName]) {
      return global[engineName];
    }
    return null;
  }

  /**
   * Delegates team identifier normalization to EngineArena.
   *
   * @param {string|Object} team - Raw team identifier or entity.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string} Normalized team identifier ('user' or 'enemy').
   */
  function normalizeTeam(team, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    if (team && typeof team === 'object') {
      if (engineArena && typeof engineArena.getNormalizedTeam === 'function') {
        return engineArena.getNormalizedTeam(team);
      }
      const wrapped = (team.unit && typeof team.unit === 'object' && !Array.isArray(team.unit)) ? team.unit : team;
      team = wrapped.team || wrapped.side || team.team || team.side || '';
    }
    if (engineArena && typeof engineArena.normalizeTeam === 'function') {
      return engineArena.normalizeTeam(team);
    }
    if (!team) return '';
    const t = String(team).trim().toLowerCase();
    if (t === 'user' || t === 'player') return 'user';
    if (t === 'enemy' || t === 'ai') return 'enemy';
    return t;
  }

  /**
   * Delegates team equality comparison to EngineArena.
   *
   * @param {string|Object} teamA - First team identifier or entity.
   * @param {string|Object} teamB - Second team identifier or entity.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if both teams normalize to the same non-empty team.
   */
  function isSameTeam(teamA, teamB, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    if (engineArena && typeof engineArena.isSameTeam === 'function') {
      return engineArena.isSameTeam(teamA, teamB);
    }
    const normA = normalizeTeam(teamA, state);
    const normB = normalizeTeam(teamB, state);
    if (!normA || !normB) return false;
    return normA === normB;
  }

  /**
   * Normalizes a lane identifier into canonical 'Left Lane' or 'Right Lane' label.
   *
   * @param {string|number|Object|null|undefined} rawLane - Raw lane identifier or entity.
   * @param {number} [xPos] - Fallback horizontal X coordinate for lane inference.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string} Canonical lane label ('Left Lane' or 'Right Lane').
   */
  function normalizeLaneLabel(rawLane, xPos, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    const arenaW = (state && ((state.arena && state.arena.width) || state.arenaWidth)) ||
                   (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.WIDTH) ||
                   1000;

    if (engineArena) {
      if (rawLane !== undefined && rawLane !== null && typeof rawLane !== 'object') {
        if (String(rawLane).trim() !== '' && typeof engineArena.normalizeLane === 'function') {
          const norm = engineArena.normalizeLane(rawLane);
          if (norm === 'left') return 'Left Lane';
          if (norm === 'right') return 'Right Lane';
        }
      }
      if (typeof engineArena.getStandardizedLane === 'function') {
        const laneInput = (rawLane !== undefined && rawLane !== null && rawLane !== '')
          ? rawLane
          : { x: typeof xPos === 'number' && Number.isFinite(xPos) ? xPos : 250 };
        const std = engineArena.getStandardizedLane(laneInput, arenaW);
        return std === 'right' ? 'Right Lane' : 'Left Lane';
      }
    }

    if (rawLane !== undefined && rawLane !== null) {
      if (typeof rawLane === 'object') {
        const wrapped = (rawLane.unit && typeof rawLane.unit === 'object' && !Array.isArray(rawLane.unit)) ? rawLane.unit : rawLane;
        const innerLane = wrapped.lane || (typeof wrapped.position === 'string' ? wrapped.position : '');
        if (innerLane) {
          return normalizeLaneLabel(innerLane, typeof wrapped.x === 'number' ? wrapped.x : xPos, state);
        }
        if (typeof wrapped.x === 'number' && Number.isFinite(wrapped.x)) {
          return wrapped.x >= arenaW / 2 ? 'Right Lane' : 'Left Lane';
        }
      } else {
        const l = String(rawLane).trim().toLowerCase();
        if (l.includes('left') || l === '1') return 'Left Lane';
        if (l.includes('right') || l === '2') return 'Right Lane';
      }
    }

    if (typeof xPos === 'number' && Number.isFinite(xPos)) {
      return xPos >= arenaW / 2 ? 'Right Lane' : 'Left Lane';
    }
    return 'Left Lane';
  }

  /**
   * Delegates lane equality comparison directly to EngineArena.isSameLane.
   *
   * @param {string|Object} laneA - First lane identifier or entity.
   * @param {string|Object} laneB - Second lane identifier or entity.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if both belong to the same lane or either is unspecified.
   */
  function isSameLane(laneA, laneB, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    if (engineArena && typeof engineArena.isSameLane === 'function') {
      return engineArena.isSameLane(laneA, laneB);
    }
    if (!laneA || !laneB) return true;
    return String(laneA).trim().toLowerCase() === String(laneB).trim().toLowerCase();
  }

  /**
   * Delegates scaled unit collision radius resolution to EngineArena.
   *
   * @param {Object} unit - Unit entity instance.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {number} Scaled collision radius in virtual pixels.
   */
  function getUnitRadius(unit, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    if (engineArena && typeof engineArena.getUnitRadius === 'function') {
      return engineArena.getUnitRadius(unit, 24);
    }
    return 24;
  }

  /**
   * Evaluates whether an object represents a unit entity rather than a static { x, y } point.
   *
   * @param {any} obj - Candidate anchor or entity object.
   * @returns {boolean} True if object has unit entity attributes.
   */
  function isUnitEntity(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    return (
      obj.id !== undefined ||
      obj.instanceId !== undefined ||
      obj.health_max !== undefined ||
      obj.health_current !== undefined ||
      Boolean(obj.main_stats) ||
      Boolean(obj.secondary_stats) ||
      obj.isUnit === true ||
      obj.isDead !== undefined ||
      obj.despawned !== undefined ||
      obj.breached !== undefined ||
      obj.hasReachedZone !== undefined ||
      Boolean(obj.unit && typeof obj.unit === 'object')
    );
  }

  /**
   * Evaluates whether a unit entity can be collided with or hit by projectiles.
   * Returns false if `unit` or `unit.unit` is marked as visual-effect-only,
   * unaffected by effects, or untargetable (e.g., an attached Seraph).
   *
   * @param {Object} unit - Candidate unit entity or polymorphic wrapper.
   * @returns {boolean} True if projectiles may collide with and impact the unit.
   */
  function canProjectileHitUnit(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (
      unit.isVisualEffectOnly === true ||
      unit.isUnaffectedByEffects === true ||
      unit.isUntargetable === true ||
      unit.untargetable === true
    ) {
      return false;
    }
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    if (
      inner && (
        inner.isVisualEffectOnly === true ||
        inner.isUnaffectedByEffects === true ||
        inner.isUntargetable === true ||
        inner.untargetable === true
      )
    ) {
      return false;
    }
    return true;
  }

  /**
   * Delegates unit vitality check to EngineUnit.isUnitAlive.
   *
   * @param {Object} unit - Unit entity instance.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if unit is alive and active.
   */
  function isUnitAlive(unit, state) {
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      return engineUnit.isUnitAlive(unit);
    }
    return Boolean(unit && !unit.isDead);
  }

  /**
   * Delegates unit inactivity check to EngineUnit.isUnitInactive.
   *
   * @param {Object} unit - Unit entity instance.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if unit is dead, despawned, breached, or inactive.
   */
  function isUnitInactive(unit, state) {
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return engineUnit.isUnitInactive(unit);
    }
    return !isUnitAlive(unit, state);
  }

  /**
   * Evaluates whether a target unit can be validly targeted by a projectile.
   *
   * @param {Object} candidate - Candidate unit entity.
   * @param {string} observerTeam - Projectile team identifier.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if targetable.
   */
  function isTargetableForProjectile(candidate, observerTeam, state) {
    if (!isUnitAlive(candidate, state)) return false;
    if (!canProjectileHitUnit(candidate)) return false;
    const engineTargeting = resolveEngineSubsystem(state, 'EngineTargeting');
    if (engineTargeting && typeof engineTargeting.isTargetable === 'function') {
      return engineTargeting.isTargetable(candidate, observerTeam);
    }
    return !candidate.isStealthed && !candidate.isUntargetable && !candidate.isInvulnerable;
  }

  /**
   * Resolves a canonical string unit ID via EngineUnit.getUnitId(unit).
   *
   * @param {Object} unit - Unit entity or wrapper.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string} Normalized string unit identifier.
   */
  function resolveCanonicalUnitId(unit, state) {
    if (!unit) return '';
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    let rawId = null;

    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      rawId = engineUnit.getUnitId(unit);
    } else {
      const target = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : unit;
      if (target.instanceId !== undefined && target.instanceId !== null) {
        rawId = target.instanceId;
      } else if (target.id !== undefined && target.id !== null) {
        rawId = target.id;
      } else if (unit.instanceId !== undefined && unit.instanceId !== null) {
        rawId = unit.instanceId;
      } else if (unit.id !== undefined && unit.id !== null) {
        rawId = unit.id;
      }
    }

    if (rawId !== undefined && rawId !== null && String(rawId) !== '') {
      return String(rawId);
    }

    if (!unit._projUid) {
      unit._projUid = 'u_' + Math.random().toString(36).substring(2, 11);
    }
    return String(unit._projUid);
  }

  /**
   * Checks whether a canonical unit ID is already recorded in proj._hitUnitIds using string normalization.
   *
   * @param {Object} proj - Projectile instance.
   * @param {string|number} unitId - Unit identifier to check.
   * @returns {boolean} True if already recorded.
   */
  function hasHitUnit(proj, unitId) {
    if (!proj || unitId === undefined || unitId === null || !Array.isArray(proj._hitUnitIds)) {
      return false;
    }
    const normId = String(unitId);
    if (!normId) return false;
    for (let i = 0; i < proj._hitUnitIds.length; i++) {
      if (String(proj._hitUnitIds[i]) === normId) {
        return true;
      }
    }
    return false;
  }

  /**
   * Records a canonical string unit ID into proj._hitUnitIds if not already present.
   *
   * @param {Object} proj - Projectile instance.
   * @param {string|number} unitId - Unit identifier to record.
   */
  function recordHitUnit(proj, unitId) {
    if (!proj || unitId === undefined || unitId === null) return;
    const normId = String(unitId);
    if (!normId) return;
    if (!Array.isArray(proj._hitUnitIds)) {
      proj._hitUnitIds = [];
    }
    if (!hasHitUnit(proj, normId)) {
      proj._hitUnitIds.push(normId);
    }
  }

  /**
   * Delegates damage calculation and application directly to EngineCombat.calculateAndApplyDamage.
   *
   * @param {Object} source - Attacker unit reference.
   * @param {Object} target - Target unit entity.
   * @param {number} damage - Base damage payload.
   * @param {Object} state - Battle simulation state object.
   */
  function applyProjectileDamage(source, target, damage, state) {
    if (!isUnitAlive(target, state)) return;
    const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
    if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
      engineCombat.calculateAndApplyDamage(source, target, { baseDamageOverride: damage }, state);
    }
  }

  /**
   * Delegates ground hazard instantiation directly to EngineHazards.createGroundHazard.
   *
   * @param {Object} state - Battle simulation state object.
   * @param {Object} proj - Impacted projectile object.
   * @param {number} [impactX] - Explicit impact X coordinate.
   * @param {number} [impactY] - Explicit impact Y coordinate.
   * @returns {Object|null} Created ground hazard instance or null.
   */
  function spawnProjectileGroundHazard(state, proj, impactX, impactY) {
    if (!state || !proj) return null;
    const engineHazards = resolveEngineSubsystem(state, 'EngineHazards');
    if (engineHazards && typeof engineHazards.createGroundHazard === 'function') {
      const posX = (typeof impactX === 'number' && Number.isFinite(impactX)) ? impactX : Number(proj.x || 0);
      const posY = (typeof impactY === 'number' && Number.isFinite(impactY)) ? impactY : Number(proj.y || 0);
      const resolvedTeam = normalizeTeam(
        proj.team || proj.side || (proj.source && (proj.source.team || proj.source.side)),
        state
      ) || 'user';
      const resolvedLane = normalizeLaneLabel(
        proj.lane || (proj.source && (proj.source.lane || (proj.source.unit && proj.source.unit.lane))),
        posX,
        state
      );
      const resolvedRadius = (typeof proj.aoeRadius === 'number' && Number.isFinite(proj.aoeRadius) && proj.aoeRadius > 0)
        ? proj.aoeRadius
        : ((proj.hazardParams && typeof proj.hazardParams.radius === 'number' && proj.hazardParams.radius > 0)
            ? proj.hazardParams.radius
            : 60);

      const hazardSpec = {
        source: proj.source || null,
        team: resolvedTeam,
        lane: resolvedLane,
        x: posX,
        y: posY,
        radius: resolvedRadius,
        aoeRadius: resolvedRadius,
        behavior: proj.behavior || 'aoe_hazard',
        damage: proj.damage,
        damagePerTick: proj.damagePerTick,
        duration: proj.hazardDuration !== undefined ? proj.hazardDuration : 2.0,
        tickInterval: proj.hazardTickInterval || 0.5,
        color: proj.color || '#ef4444',
        borderColor: proj.borderColor,
        borderWidth: proj.borderWidth,
        symbol: proj.symbol || '櫨',
        hazardParams: proj.hazardParams || null
      };
      return engineHazards.createGroundHazard(state, hazardSpec);
    }
    return null;
  }

  /**
   * Delegates impact burst and shockwave VFX directly to EngineVFX.spawnImpactVisualEffects.
   *
   * @param {Object} state - Battle simulation state object.
   * @param {Object} proj - Impacted projectile object.
   * @param {Object|null} hitUnit - Target unit entity if hit, or null.
   */
  function triggerImpactVisualEffects(state, proj, hitUnit) {
    if (!state || !proj) return;
    const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
    if (engineVFX && typeof engineVFX.spawnImpactVisualEffects === 'function') {
      engineVFX.spawnImpactVisualEffects(state, proj, hitUnit);
    }
  }

  /**
   * Resolves the audio sound effect key attached to a projectile or its source config.
   *
   * @param {Object} proj - Projectile instance.
   * @returns {string|undefined} Sound effect key if configured.
   */
  function resolveProjectileSfxKey(proj) {
    if (!proj) return undefined;
    if (proj.sfxKey) return proj.sfxKey;
    if (proj.soundEffect) return proj.soundEffect;
    const srcProj = (proj.source && proj.source.projectile) || {};
    return srcProj.soundEffect || srcProj.sfxKey;
  }

  /**
   * Safely pushes a combat event object to state.events array if present.
   *
   * @param {Object} state - Battle simulation state.
   * @param {Object} eventObj - Event payload object.
   */
  function emitEvent(state, eventObj) {
    if (state && Array.isArray(state.events)) {
      state.events.push(eventObj);
    }
  }

  const EngineProjectile = {
    /**
     * Instantiates a projectile storing origin coordinates, velocity, team affiliation,
     * lane assignment, color, symbol, profile, custom impact callback, ribbon properties,
     * sfxKey metadata, and impact behavior.
     *
     * @param {Object} source - Attacker unit object.
     * @param {Object|Array|null} target - Target unit object, position object, or array [x, y].
     * @param {Object} [spec={}] - Projectile configuration specifications.
     * @param {Object} [state=null] - Optional battle state object to register projectile.
     * @returns {Object} Instantiated projectile instance.
     */
    spawnProjectile: function (source, target, spec, state) {
      spec = spec || {};

      const originX = spec.x !== undefined ? Number(spec.x) : (source ? Number(source.x || 0) : 0);
      const originY = spec.y !== undefined ? Number(spec.y) : (source ? Number(source.y || 0) : 0);

      let targetX = originX;
      let targetY = originY;

      if (Array.isArray(target) && typeof target[0] === 'number' && typeof target[1] === 'number') {
        targetX = target[0];
        targetY = target[1];
      } else if (target && typeof target.x === 'number' && typeof target.y === 'number') {
        targetX = target.x;
        targetY = target.y;
      } else if (target && target.position && typeof target.position.x === 'number' && typeof target.position.y === 'number') {
        targetX = target.position.x;
        targetY = target.position.y;
      } else if (spec.targetX !== undefined && spec.targetY !== undefined) {
        targetX = Number(spec.targetX);
        targetY = Number(spec.targetY);
      }

      const srcProj = (source && source.projectile) || {};

      const speed = spec.speed !== undefined ? spec.speed : (srcProj.speed !== undefined ? srcProj.speed : 400);
      const radius = spec.radius !== undefined ? spec.radius : (srcProj.radius !== undefined ? srcProj.radius : 6);
      const color = spec.color || srcProj.color || '#f59e0b';
      const trailColor = spec.trailColor || spec.color || srcProj.trailColor || srcProj.color || '#fbbf24';
      const particleColor = spec.particleColor || spec.color || srcProj.color || '#f59e0b';
      const symbol = spec.symbol || srcProj.symbol || '昌';
      const sfxKey = spec.sfxKey || spec.soundEffect || srcProj.soundEffect || srcProj.sfxKey;

      const dx = targetX - originX;
      const dy = targetY - originY;
      const dist = Math.hypot(dx, dy) || 1.0;
      const initialAngle = (dx === 0 && dy === 0 && typeof spec.angle === 'number')
        ? spec.angle
        : Math.atan2(dy, dx);

      const vx = Math.cos(initialAngle) * speed;
      const vy = Math.sin(initialAngle) * speed;

      let damage = 10;
      if (spec.damage !== undefined) {
        damage = spec.damage;
      } else if (source && source.main_stats && typeof source.main_stats.attack_damage === 'number') {
        damage = source.main_stats.attack_damage;
      } else if (source && typeof source.attack_damage === 'number') {
        damage = source.attack_damage;
      } else {
        damage = 10;
      }

      const isStageBreach = Boolean(spec.isStageBreach);
      const isDamageZoneTarget = Boolean(spec.isDamageZoneTarget);
      let stageDamage = spec.stageDamage !== undefined
        ? spec.stageDamage
        : (spec.damage !== undefined ? spec.damage : damage);

      if (isStageBreach || isDamageZoneTarget) {
        damage = Math.max(0, Math.round(Number(damage) || 0));
        stageDamage = Math.max(0, Math.round(Number(stageDamage) || 0));
      }

      const safeSpeed = (typeof speed === 'number' && Number.isFinite(speed) && speed > 0) ? speed : 400;
      const calculatedFlightTime = Math.max(0.2, dist / safeSpeed);
      const rawFlightTime = (typeof spec.flightTime === 'number' && Number.isFinite(spec.flightTime) && spec.flightTime > 0)
        ? spec.flightTime
        : calculatedFlightTime;
      const flightTime = Math.max(0.05, rawFlightTime);

      const rawTeam = spec.team !== undefined
        ? spec.team
        : ((source && (source.team || source.side)) || spec.side || 'user');
      const team = normalizeTeam(rawTeam, state) || 'user';

      const rawLane = spec.lane !== undefined
        ? spec.lane
        : (source && (source.lane || (source.unit && source.unit.lane)));
      const lane = normalizeLaneLabel(rawLane, originX, state);

      let targetUnit = null;
      let targetId = null;
      if (target && !Array.isArray(target) && isUnitEntity(target)) {
        targetUnit = target;
        targetId = resolveCanonicalUnitId(target, state) || null;
      }

      const normalizedHitUnitIds = Array.isArray(spec._hitUnitIds)
        ? spec._hitUnitIds
            .filter(function (id) { return id !== undefined && id !== null && String(id) !== ''; })
            .map(function (id) { return String(id); })
        : [];

      const proj = {
        id: spec.id || ('proj_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now()),
        source: source || null,
        sourceId: source ? (resolveCanonicalUnitId(source, state) || null) : null,
        target: targetUnit,
        targetId: targetId,
        team: team,
        lane: lane,
        sfxKey: sfxKey,

        // Stage breach and coordinate target metadata
        isStageBreach: isStageBreach,
        stageDamage: stageDamage,
        isDamageZoneTarget: isDamageZoneTarget,
        targetZoneY: spec.targetZoneY !== undefined ? spec.targetZoneY : (spec.targetY !== undefined ? spec.targetY : null),

        // Position & Kinematics
        x: originX,
        y: originY,
        prevX: originX,
        prevY: originY,
        originX: originX,
        originY: originY,
        targetX: targetX,
        targetY: targetY,
        vx: vx,
        vy: vy,
        speed: speed,
        angle: initialAngle,

        // Specs & Payload
        damage: damage,
        color: color,
        trailColor: trailColor,
        particleColor: particleColor,
        symbol: symbol,
        radius: radius,
        size: spec.size !== undefined ? spec.size : 8,
        profile: spec.profile || 'linear',
        behavior: spec.behavior || 'direct',
        onImpact: typeof spec.onImpact === 'function' ? spec.onImpact : null,

        // Profile & Behavior parameters
        pierceCount: spec.pierceCount !== undefined ? spec.pierceCount : 1,
        bounceCount: spec.bounceCount !== undefined ? spec.bounceCount : 3,
        ricochetRadius: spec.ricochetRadius || 200,
        clusterCount: spec.clusterCount || 5,
        clusterSpread: spec.clusterSpread !== undefined ? spec.clusterSpread : (Math.PI * 2 / 5),
        aoeRadius: spec.aoeRadius !== undefined ? spec.aoeRadius : (spec.hazardParams && spec.hazardParams.radius !== undefined ? spec.hazardParams.radius : 60),
        hazardDuration: spec.hazardDuration !== undefined ? spec.hazardDuration : (spec.hazardParams && spec.hazardParams.duration !== undefined ? spec.hazardParams.duration : 2.0),
        hazardTickInterval: spec.hazardTickInterval !== undefined ? spec.hazardTickInterval : (spec.hazardParams && spec.hazardParams.tickInterval !== undefined ? spec.hazardParams.tickInterval : 0.5),
        damagePerTick: spec.damagePerTick !== undefined ? spec.damagePerTick : (spec.hazardParams && spec.hazardParams.damagePerTick !== undefined ? spec.hazardParams.damagePerTick : undefined),
        hazardParams: spec.hazardParams || null,

        // Lifespan & Tracking
        lifespan: 0.0,
        maxLifespan: spec.maxLifespan || 5.0,
        _hitUnitIds: normalizedHitUnitIds,
        isDead: false,

        // Lobbed Profile specific properties
        flightTime: flightTime,
        elapsedTime: 0.0,
        progress: 0.0,
        maxHeight: spec.maxHeight !== undefined ? spec.maxHeight : 80,
        shadowX: originX,
        shadowY: originY,
        renderX: originX,
        renderY: originY,
        z: 0.0,

        // Ribbon & Trail properties
        hasRibbon: Boolean(spec.hasRibbon || spec.trailType === 'ribbon'),
        trailType: spec.trailType || (spec.hasRibbon ? 'ribbon' : 'particles'),
        ribbonColor: spec.ribbonColor || spec.trailColor || '#dc2626',
        ribbonWidth: spec.ribbonWidth !== undefined ? spec.ribbonWidth : ((spec.radius !== undefined ? spec.radius : radius) * 1.1),
        ribbonLength: spec.ribbonLength || 12,
        trailHistory: [],

        // Orbital Profile specific properties
        anchor: spec.anchor || source || { x: originX, y: originY },
        orbitalRadius: spec.orbitalRadius || radius || 60,
        omega: spec.omega !== undefined ? spec.omega : (Math.PI * 2),
        orbitalAngle: spec.initialAngle !== undefined ? spec.initialAngle : (spec.orbitalAngle !== undefined ? spec.orbitalAngle : initialAngle)
      };

      if (state) {
        if (!state.projectiles || !Array.isArray(state.projectiles)) {
          state.projectiles = [];
        }
        state.projectiles.push(proj);
      }

      return proj;
    },

    /**
     * Spawns radial or fan-spread sub-projectiles for cluster impact behavior.
     *
     * @param {Object} proj - Parent projectile instance.
     * @param {Object} state - Battle simulation state object.
     */
    spawnClusterSubProjectiles: function (proj, state) {
      if (!proj) return;

      const count = proj.clusterCount || 5;
      const arc = proj.clusterSpread !== undefined ? proj.clusterSpread : (Math.PI * 2 / 5);
      const isFullCircle = arc >= Math.PI * 1.9;
      const startAngle = proj.angle - arc / 2;
      const angleStep = count > 1 ? (isFullCircle ? (Math.PI * 2 / count) : (arc / (count - 1))) : 0;
      const subDamage = Math.max(1, Math.round(proj.damage * 0.5));
      const sfxKey = resolveProjectileSfxKey(proj);

      const inheritedTeam = normalizeTeam(
        proj.team || proj.side || (proj.source && (proj.source.team || proj.source.side)),
        state
      ) || 'user';
      const inheritedLane = normalizeLaneLabel(
        proj.lane || (proj.source && (proj.source.lane || (proj.source.unit && proj.source.unit.lane))),
        proj.x,
        state
      );

      proj.team = inheritedTeam;
      proj.lane = inheritedLane;

      for (let k = 0; k < count; k++) {
        const subAngle = isFullCircle ? (proj.angle + k * angleStep) : (startAngle + k * angleStep);
        const subSpec = {
          x: proj.x,
          y: proj.y,
          targetX: proj.x + Math.cos(subAngle) * 150,
          targetY: proj.y + Math.sin(subAngle) * 150,
          speed: proj.speed * 0.8,
          damage: subDamage,
          color: proj.color,
          trailColor: proj.trailColor,
          particleColor: proj.particleColor,
          symbol: proj.symbol || '徴',
          sfxKey: sfxKey,
          radius: Math.max(3, Math.floor((proj.radius || 6) * 0.7)),
          size: Math.max(4, Math.floor((proj.size || 8) * 0.7)),
          profile: 'linear',
          behavior: 'direct',
          team: inheritedTeam,
          lane: inheritedLane,
          maxLifespan: 1.5
        };
        this.spawnProjectile(proj.source || null, null, subSpec, state);
      }
    },

    /**
     * Dispatches impact payload behaviors when collision occurs or lobbed projectile arrives.
     * Handles stage breach / damage zone impacts, direct hits, ricochet bounces, cluster splits,
     * and aoe_hazard ground pool spawning, delegating VFX and damage to peer engines and
     * attaching sfxKey to emitted 'projectile_impact' and 'projectile_bounce' events.
     *
     * @param {Object} proj - Active projectile instance.
     * @param {Object|null} hitUnit - Unit entity impacted by collision, or null.
     * @param {Object} state - Battle simulation state object.
     */
    resolveImpact: function (proj, hitUnit, state) {
      if (!proj || proj.isDead) return;

      const isZoneBreach = Boolean(
        proj.isStageBreach ||
        proj.isDamageZoneTarget ||
        (hitUnit === null && proj.targetZoneY !== null && proj.targetZoneY !== undefined)
      );

      if (!isZoneBreach && hitUnit && isUnitEntity(hitUnit) && !canProjectileHitUnit(hitUnit)) {
        return;
      }

      const sfxKey = resolveProjectileSfxKey(proj);
      const impactX = (typeof proj.x === 'number' && Number.isFinite(proj.x))
        ? proj.x
        : (hitUnit && typeof hitUnit.x === 'number' ? hitUnit.x : 0);
      const impactY = (typeof proj.y === 'number' && Number.isFinite(proj.y))
        ? proj.y
        : (hitUnit && typeof hitUnit.y === 'number' ? hitUnit.y : 0);

      if (isZoneBreach) {
        const breachDamage = Math.max(0, Math.round(Number(proj.stageDamage ?? proj.damage ?? 0) || 0));
        const normTeam = normalizeTeam(proj.team, state);

        if (state && typeof state === 'object') {
          if (state.user_max_life !== undefined && state.user_max_life !== null && state.user_max_life !== '' && Number.isFinite(Number(state.user_max_life))) {
            state.user_max_life = Math.max(0, Math.round(Number(state.user_max_life)));
            if (state.user && typeof state.user === 'object') {
              state.user.max_life = state.user_max_life;
            }
          } else if (state.user && typeof state.user === 'object' && state.user.max_life !== undefined && state.user.max_life !== null && state.user.max_life !== '' && Number.isFinite(Number(state.user.max_life))) {
            state.user.max_life = Math.max(0, Math.round(Number(state.user.max_life)));
          }

          if (state.enemy_max_life !== undefined && state.enemy_max_life !== null && state.enemy_max_life !== '' && Number.isFinite(Number(state.enemy_max_life))) {
            state.enemy_max_life = Math.max(0, Math.round(Number(state.enemy_max_life)));
            if (state.enemy && typeof state.enemy === 'object') {
              state.enemy.max_life = state.enemy_max_life;
            }
          } else if (state.enemy && typeof state.enemy === 'object' && state.enemy.max_life !== undefined && state.enemy.max_life !== null && state.enemy.max_life !== '' && Number.isFinite(Number(state.enemy.max_life))) {
            state.enemy.max_life = Math.max(0, Math.round(Number(state.enemy.max_life)));
          }

          if (normTeam === 'user') {
            const currentEnemyLife = (state.enemy_life !== undefined && state.enemy_life !== null && Number.isFinite(Number(state.enemy_life)))
              ? Number(state.enemy_life)
              : ((state.enemy && typeof state.enemy === 'object' && Number.isFinite(Number(state.enemy.current_life)))
                  ? Number(state.enemy.current_life)
                  : 0);
            state.enemy_life = Math.max(0, Math.round(currentEnemyLife - breachDamage));
            if (state.enemy && typeof state.enemy === 'object') {
              state.enemy.current_life = state.enemy_life;
            }
          } else if (normTeam === 'enemy') {
            const currentUserLife = (state.user_life !== undefined && state.user_life !== null && Number.isFinite(Number(state.user_life)))
              ? Number(state.user_life)
              : ((state.user && typeof state.user === 'object' && Number.isFinite(Number(state.user.current_life)))
                  ? Number(state.user.current_life)
                  : 0);
            state.user_life = Math.max(0, Math.round(currentUserLife - breachDamage));
            if (state.user && typeof state.user === 'object') {
              state.user.current_life = state.user_life;
            }
          }
        }

        emitEvent(state, {
          type: 'stage_breach',
          attacker: proj.source,
          damage: breachDamage,
          x: impactX,
          y: impactY
        });

        const floatingTextPayload = {
          text: '-' + breachDamage,
          x: impactX,
          y: impactY - 20,
          color: '#ff4d4d'
        };
        const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
        if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
          engineVFX.spawnFloatingText(state, floatingTextPayload);
        } else if (state && typeof state.addFloatingText === 'function') {
          state.addFloatingText(floatingTextPayload);
        }

        if (typeof proj.onImpact === 'function') {
          proj.onImpact(hitUnit, state);
        }

        triggerImpactVisualEffects(state, proj, null);
        proj.isDead = true;
        return;
      }

      triggerImpactVisualEffects(state, proj, hitUnit);

      const hasCustomImpact = typeof proj.onImpact === 'function';
      if (hasCustomImpact) {
        proj.onImpact(hitUnit, state);
      }

      switch (proj.behavior) {
        case 'direct': {
          if (hitUnit) {
            if (!hasCustomImpact) {
              applyProjectileDamage(proj.source, hitUnit, proj.damage, state);
            }
            emitEvent(state, {
              type: 'projectile_impact',
              attacker: proj.source,
              target: hitUnit,
              x: impactX,
              y: impactY,
              sfxKey: sfxKey
            });
          }
          proj.isDead = true;
          break;
        }

        case 'ricochet': {
          if (hitUnit) {
            if (!hasCustomImpact) {
              applyProjectileDamage(proj.source, hitUnit, proj.damage, state);
            }
            emitEvent(state, {
              type: 'projectile_impact',
              attacker: proj.source,
              target: hitUnit,
              x: impactX,
              y: impactY,
              sfxKey: sfxKey
            });
            const unitId = resolveCanonicalUnitId(hitUnit, state);
            recordHitUnit(proj, unitId);
          }

          if (proj.bounceCount > 0) {
            proj.bounceCount--;
            const engineTargeting = resolveEngineSubsystem(state, 'EngineTargeting');
            let secondaryTarget = (state && proj && engineTargeting && typeof engineTargeting.findRicochetTarget === 'function')
              ? engineTargeting.findRicochetTarget(state, proj)
              : null;

            if (secondaryTarget && (!canProjectileHitUnit(secondaryTarget) || hasHitUnit(proj, resolveCanonicalUnitId(secondaryTarget, state)))) {
              secondaryTarget = null;
            }

            if (!secondaryTarget && state) {
              const candidates = state.units || state.entities || [];
              const maxRicochetDist = proj.ricochetRadius || 200;
              let bestDist = Infinity;

              for (let idx = 0; idx < candidates.length; idx++) {
                const candidate = candidates[idx];
                if (!isUnitAlive(candidate, state) || !canProjectileHitUnit(candidate) || isSameTeam(candidate, proj.team, state)) continue;
                if (!isSameLane(proj.lane, candidate.lane, state)) continue;
                if (!isTargetableForProjectile(candidate, proj.team, state)) continue;

                const candId = resolveCanonicalUnitId(candidate, state);
                if (hasHitUnit(proj, candId)) continue;

                const d = Math.hypot(candidate.x - impactX, candidate.y - impactY);
                if (d <= maxRicochetDist && d < bestDist) {
                  bestDist = d;
                  secondaryTarget = candidate;
                }
              }
            }

            if (secondaryTarget) {
              proj.target = secondaryTarget;
              proj.targetId = resolveCanonicalUnitId(secondaryTarget, state) || null;
              proj.targetX = secondaryTarget.x;
              proj.targetY = secondaryTarget.y;
              proj.originX = impactX;
              proj.originY = impactY;

              emitEvent(state, {
                type: 'projectile_bounce',
                attacker: proj.source,
                target: secondaryTarget,
                x: impactX,
                y: impactY,
                sfxKey: sfxKey
              });

              const dx = secondaryTarget.x - impactX;
              const dy = secondaryTarget.y - impactY;
              const dist = Math.hypot(dx, dy) || 1.0;
              proj.angle = Math.atan2(dy, dx);
              proj.vx = Math.cos(proj.angle) * proj.speed;
              proj.vy = Math.sin(proj.angle) * proj.speed;

              if (proj.profile === 'lobbed') {
                proj.elapsedTime = 0.0;
                proj.progress = 0.0;
                const safeSpeed = (typeof proj.speed === 'number' && Number.isFinite(proj.speed) && proj.speed > 0) ? proj.speed : 400;
                proj.flightTime = Math.max(0.05, dist / safeSpeed);
              }
            } else {
              proj.isDead = true;
            }
          } else {
            proj.isDead = true;
          }
          break;
        }

        case 'cluster': {
          if (hitUnit) {
            if (!hasCustomImpact) {
              applyProjectileDamage(proj.source, hitUnit, proj.damage, state);
            }
            emitEvent(state, {
              type: 'projectile_impact',
              attacker: proj.source,
              target: hitUnit,
              x: impactX,
              y: impactY,
              sfxKey: sfxKey
            });
          }

          this.spawnClusterSubProjectiles(proj, state);
          proj.isDead = true;
          break;
        }

        case 'aoe_hazard': {
          if (hitUnit) {
            if (!hasCustomImpact) {
              applyProjectileDamage(proj.source, hitUnit, proj.damage, state);
            }
            emitEvent(state, {
              type: 'projectile_impact',
              attacker: proj.source,
              target: hitUnit,
              x: impactX,
              y: impactY,
              sfxKey: sfxKey
            });
          }
          spawnProjectileGroundHazard(state, proj, impactX, impactY);
          proj.isDead = true;
          break;
        }

        default: {
          if (hitUnit) {
            if (!hasCustomImpact) {
              applyProjectileDamage(proj.source, hitUnit, proj.damage, state);
            }
            emitEvent(state, {
              type: 'projectile_impact',
              attacker: proj.source,
              target: hitUnit,
              x: impactX,
              y: impactY,
              sfxKey: sfxKey
            });
          }
          proj.isDead = true;
          break;
        }
      }
    },

    /**
     * Advances active projectile kinematics, records ribbon trail snapshots, emits distance-based
     * trail particles via EngineVFX, checks damage zone arrival and arena boundaries, performs
     * Euclidean collision hit detection, and dispatches impact payloads.
     *
     * @param {Object} state - Battle simulation state object containing projectiles and units.
     * @param {number} dt - Frame delta time in seconds.
     */
    updateProjectiles: function (state, dt) {
      if (!state || !state.projectiles || !Array.isArray(state.projectiles)) return;

      const arenaW = (state.arena && state.arena.width) || state.arenaWidth || 1000;
      const arenaH = (state.arena && state.arena.height) || state.arenaHeight || 1250;
      const boundaryMargin = 50;
      const deltaTime = typeof dt === 'number' ? dt : 0.016;

      for (let i = 0; i < state.projectiles.length; i++) {
        const proj = state.projectiles[i];
        if (!proj || proj.isDead) continue;

        proj.prevX = proj.x;
        proj.prevY = proj.y;

        const prevRenderX = proj.renderX !== undefined ? proj.renderX : proj.x;
        const prevRenderY = proj.renderY !== undefined ? proj.renderY : (proj.y - (proj.z || 0));

        if (!Array.isArray(proj.trailHistory)) {
          proj.trailHistory = [];
        }
        proj.trailHistory.push({
          x: proj.x,
          y: proj.y,
          renderX: proj.renderX !== undefined ? proj.renderX : proj.x,
          renderY: proj.renderY !== undefined ? proj.renderY : (proj.y - (proj.z || 0)),
          z: proj.z || 0
        });

        const maxRibbonLength = (typeof proj.ribbonLength === 'number' && Number.isFinite(proj.ribbonLength) && proj.ribbonLength > 0)
          ? Math.floor(proj.ribbonLength)
          : 12;
        while (proj.trailHistory.length > maxRibbonLength) {
          proj.trailHistory.shift();
        }

        proj.lifespan += deltaTime;
        if (proj.lifespan >= proj.maxLifespan) {
          proj.isDead = true;
          continue;
        }

        // --- TRAJECTORY MOVEMENT PROFILES ---
        switch (proj.profile) {
          case 'linear': {
            proj.x += proj.vx * deltaTime;
            proj.y += proj.vy * deltaTime;
            proj.shadowX = proj.x;
            proj.shadowY = proj.y;
            proj.renderX = proj.x;
            proj.renderY = proj.y;
            proj.z = 0;
            break;
          }

          case 'homing': {
            let validTarget = isTargetableForProjectile(proj.target, proj.team, state) &&
                              !isSameTeam(proj.target, proj.team, state) &&
                              isSameLane(proj.lane, proj.target.lane, state);

            if (!validTarget) {
              proj.target = null;
              proj.targetId = null;
              const engineTargeting = resolveEngineSubsystem(state, 'EngineTargeting');
              const newTarget = (state && proj && engineTargeting && typeof engineTargeting.findClosestEnemyInLane === 'function')
                ? engineTargeting.findClosestEnemyInLane(state, proj, proj._hitUnitIds)
                : null;
              if (newTarget && canProjectileHitUnit(newTarget)) {
                proj.target = newTarget;
                proj.targetId = resolveCanonicalUnitId(newTarget, state) || null;
                validTarget = true;
              }
            }

            if (validTarget && proj.target) {
              proj.targetX = proj.target.x;
              proj.targetY = proj.target.y;
              const dx = proj.targetX - proj.x;
              const dy = proj.targetY - proj.y;
              if (dx !== 0 || dy !== 0) {
                proj.angle = Math.atan2(dy, dx);
                proj.vx = Math.cos(proj.angle) * proj.speed;
                proj.vy = Math.sin(proj.angle) * proj.speed;
              }
            }

            proj.x += proj.vx * deltaTime;
            proj.y += proj.vy * deltaTime;
            proj.shadowX = proj.x;
            proj.shadowY = proj.y;
            proj.renderX = proj.x;
            proj.renderY = proj.y;
            proj.z = 0;
            break;
          }

          case 'lobbed': {
            proj.elapsedTime += deltaTime;
            const validFlightTime = (typeof proj.flightTime === 'number' && Number.isFinite(proj.flightTime) && proj.flightTime > 0)
              ? proj.flightTime
              : 0.2;
            proj.flightTime = Math.max(0.05, validFlightTime);
            proj.progress = Math.min(1.0, proj.elapsedTime / proj.flightTime);

            proj.shadowX = proj.originX + (proj.targetX - proj.originX) * proj.progress;
            proj.shadowY = proj.originY + (proj.targetY - proj.originY) * proj.progress;
            proj.x = proj.shadowX;
            proj.y = proj.shadowY;

            const p = proj.progress;
            proj.z = (proj.maxHeight !== undefined ? proj.maxHeight : 80) * 4.0 * p * (1.0 - p);

            proj.renderX = proj.shadowX;
            proj.renderY = proj.shadowY - proj.z;
            break;
          }

          case 'piercing': {
            proj.x += proj.vx * deltaTime;
            proj.y += proj.vy * deltaTime;
            proj.shadowX = proj.x;
            proj.shadowY = proj.y;
            proj.renderX = proj.x;
            proj.renderY = proj.y;
            proj.z = 0;
            break;
          }

          case 'orbital': {
            if (proj.anchor && isUnitEntity(proj.anchor) && isUnitInactive(proj.anchor, state)) {
              proj.isDead = true;
              break;
            }

            let anchorX = proj.originX;
            let anchorY = proj.originY;

            if (proj.anchor) {
              if (typeof proj.anchor.x === 'number') anchorX = proj.anchor.x;
              if (typeof proj.anchor.y === 'number') anchorY = proj.anchor.y;
            }

            proj.orbitalAngle = (proj.orbitalAngle || 0) + (proj.omega || Math.PI * 2) * deltaTime;
            proj.x = anchorX + (proj.orbitalRadius || 60) * Math.cos(proj.orbitalAngle);
            proj.y = anchorY + (proj.orbitalRadius || 60) * Math.sin(proj.orbitalAngle);
            proj.shadowX = proj.x;
            proj.shadowY = proj.y;
            proj.renderX = proj.x;
            proj.renderY = proj.y;
            proj.z = 0;
            proj.angle = proj.orbitalAngle + Math.PI / 2;
            break;
          }

          default: {
            proj.x += proj.vx * deltaTime;
            proj.y += proj.vy * deltaTime;
            proj.shadowX = proj.x;
            proj.shadowY = proj.y;
            proj.renderX = proj.x;
            proj.renderY = proj.y;
            proj.z = 0;
            break;
          }
        }

        if (proj.isDead) {
          continue;
        }

        // --- CONTINUOUS DISTANCE-BASED TRAIL PARTICLE GENERATION ---
        const currRenderX = proj.renderX !== undefined ? proj.renderX : proj.x;
        const currRenderY = proj.renderY !== undefined ? proj.renderY : (proj.y - (proj.z || 0));

        const distMoved = Math.hypot(currRenderX - prevRenderX, currRenderY - prevRenderY);
        const stepSpacing = Math.max(4, (proj.radius || 6) * 0.75);
        const steps = Math.max(1, Math.floor(distMoved / stepSpacing));

        const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
        if (state && proj && engineVFX && typeof engineVFX.emitTrailParticle === 'function') {
          for (let s = 0; s < steps; s++) {
            const t = (s + 0.5) / steps;
            const trailX = prevRenderX + (currRenderX - prevRenderX) * t;
            const trailY = prevRenderY + (currRenderY - prevRenderY) * t;
            engineVFX.emitTrailParticle(state, proj, trailX, trailY);
          }
        }

        // Damage zone arrival check
        const isDamageZoneTarget = proj.isStageBreach || proj.isDamageZoneTarget || (proj.target === null && proj.targetZoneY !== null && proj.targetZoneY !== undefined);
        if (isDamageZoneTarget && proj.targetZoneY !== null && proj.targetZoneY !== undefined) {
          let hasArrived = false;
          const normTeam = normalizeTeam(proj.team, state);
          if (normTeam === 'user') {
            hasArrived = proj.y <= proj.targetZoneY;
          } else if (normTeam === 'enemy') {
            hasArrived = proj.y >= proj.targetZoneY;
          }
          if (!hasArrived) {
            const dist = Math.hypot(proj.x - proj.targetX, proj.y - proj.targetZoneY);
            if (dist <= (proj.radius + 15)) {
              hasArrived = true;
            }
          }

          if (hasArrived && !proj.isDead) {
            this.resolveImpact(proj, null, state);
            continue;
          }
        }

        // Arena boundary exit check
        if (
          proj.x < -boundaryMargin ||
          proj.x > arenaW + boundaryMargin ||
          proj.y < -boundaryMargin ||
          proj.y > arenaH + boundaryMargin
        ) {
          proj.isDead = true;
          continue;
        }

        // --- COLLISION DETECTION ---
        const units = state.units || state.entities || [];

        if (proj.profile === 'lobbed') {
          if (proj.progress >= 1.0) {
            let hitTarget = null;
            let minDist = Infinity;

            for (let j = 0; j < units.length; j++) {
              const unit = units[j];
              if (!isUnitAlive(unit, state) || !canProjectileHitUnit(unit) || isSameTeam(unit, proj.team, state)) continue;
              if (!isSameLane(proj.lane, unit.lane, state)) continue;

              const targetRadius = getUnitRadius(unit, state);
              const dist = Math.hypot(proj.x - unit.x, proj.y - unit.y);

              if (dist <= proj.radius + targetRadius) {
                if (dist < minDist) {
                  minDist = dist;
                  hitTarget = unit;
                }
              }
            }

            if (!hitTarget) {
              if (isUnitAlive(proj.target, state) && canProjectileHitUnit(proj.target)) {
                hitTarget = proj.target;
              } else {
                const landingRadius = 60;
                let fallbackMinDist = landingRadius;
                for (let j = 0; j < units.length; j++) {
                  const unit = units[j];
                  if (!isUnitAlive(unit, state) || !canProjectileHitUnit(unit) || isSameTeam(unit, proj.team, state)) continue;
                  if (!isSameLane(proj.lane, unit.lane, state)) continue;

                  const dist = Math.hypot(proj.x - unit.x, proj.y - unit.y);
                  if (dist <= fallbackMinDist) {
                    fallbackMinDist = dist;
                    hitTarget = unit;
                  }
                }
              }
            }

            this.resolveImpact(proj, hitTarget, state);
          }
        } else {
          if (!Array.isArray(proj._hitUnitIds)) {
            proj._hitUnitIds = [];
          }
          const sfxKey = resolveProjectileSfxKey(proj);

          for (let j = 0; j < units.length; j++) {
            const unit = units[j];
            if (!isUnitAlive(unit, state) || !canProjectileHitUnit(unit) || isSameTeam(unit, proj.team, state)) continue;
            if (!isSameLane(proj.lane, unit.lane, state)) continue;

            const unitId = resolveCanonicalUnitId(unit, state);

            if (unitId && hasHitUnit(proj, unitId)) {
              continue;
            }

            if (proj.profile === 'homing') {
              if (!isTargetableForProjectile(unit, proj.team, state)) {
                continue;
              }
              if (isTargetableForProjectile(proj.target, proj.team, state)) {
                const lockedTargetId = resolveCanonicalUnitId(proj.target, state);
                const isLockedTarget = (unit === proj.target) ||
                  Boolean(lockedTargetId && unitId === lockedTargetId);
                if (!isLockedTarget) {
                  continue;
                }
              }
            }

            const targetRadius = getUnitRadius(unit, state);
            const dist = Math.hypot(proj.x - unit.x, proj.y - unit.y);

            if (dist <= proj.radius + targetRadius) {
              if (proj.profile === 'piercing') {
                recordHitUnit(proj, unitId);
                if (typeof proj.onImpact === 'function') {
                  proj.onImpact(unit, state);
                } else {
                  applyProjectileDamage(proj.source, unit, proj.damage, state);
                }
                emitEvent(state, {
                  type: 'projectile_impact',
                  attacker: proj.source,
                  target: unit,
                  x: proj.x,
                  y: proj.y,
                  sfxKey: sfxKey
                });

                triggerImpactVisualEffects(state, proj, unit);

                if (proj.behavior === 'cluster') {
                  this.spawnClusterSubProjectiles(proj, state);
                } else if (proj.behavior === 'aoe_hazard') {
                  const impactX = (typeof proj.x === 'number' && Number.isFinite(proj.x)) ? proj.x : unit.x;
                  const impactY = (typeof proj.y === 'number' && Number.isFinite(proj.y)) ? proj.y : unit.y;
                  spawnProjectileGroundHazard(state, proj, impactX, impactY);
                }

                proj.pierceCount = (proj.pierceCount !== undefined ? proj.pierceCount : 1) - 1;
                if (proj.pierceCount <= 0) {
                  proj.isDead = true;
                  break;
                }
              } else {
                this.resolveImpact(proj, unit, state);
                if (proj.isDead) break;
              }
            }
          }
        }
      }

      state.projectiles = state.projectiles.filter(p => !p.isDead);
    }
  };

  return EngineProjectile;
}));