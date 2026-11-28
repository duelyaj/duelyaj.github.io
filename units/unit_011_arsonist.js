(function (root, factory) {
  const unitModule = factory();

  // AMD Module Registration
  if (typeof define === 'function' && define.amd) {
    define([], function () { return unitModule; });
  }
  // CommonJS / Node Module Registration
  else if (typeof module === 'object' && module.exports) {
    module.exports = unitModule;
  }

  // Universal Global Scope Registration
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) {
    if (globalScope.SystemUnitRegistry && typeof globalScope.SystemUnitRegistry.register === 'function') {
      globalScope.SystemUnitRegistry.register(unitModule);
    }
    globalScope.Unit_011_Arsonist = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const ENGINE_SUBSYSTEM_KEYS = [
    'EngineUnit',
    'EngineArena',
    'EngineTargeting',
    'EngineCombat',
    'EngineStatus',
    'EngineProjectile',
    'EngineHazards',
    'EngineVFX'
  ];

  // Helper: Resolve global scope safely for optional engine subsystem delegation
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Centralized engine subsystem resolver across context, simulationState, and global scope
  function resolveEngines(context, simulationState) {
    const ctx = (context && typeof context === 'object') ? context : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};
    const state = (simulationState && typeof simulationState === 'object') ? simulationState : {};
    const stateEngines = (state.engines && typeof state.engines === 'object') ? state.engines : {};
    const globalScope = getGlobalScope();

    const resolved = {};
    for (let i = 0; i < ENGINE_SUBSYSTEM_KEYS.length; i++) {
      const name = ENGINE_SUBSYSTEM_KEYS[i];
      resolved[name] =
        ctx[name] ||
        ctxEngines[name] ||
        stateEngines[name] ||
        state[name] ||
        (globalScope && globalScope[name]) ||
        null;
    }
    return resolved;
  }

  // Helper: Unwrap polymorphic { unit, position/slot } deployment wrappers via EngineUnit
  function unwrapUnitEntity(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  // Helper: Resolve canonical unit identifier via EngineUnit
  function resolveUnitId(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(obj);
    }
    if (obj === null || obj === undefined) return null;
    if (typeof obj === 'string' || typeof obj === 'number') return obj;
    if (typeof obj === 'object') {
      if (obj.instanceId !== undefined && obj.instanceId !== null) return obj.instanceId;
      if (obj.id !== undefined && obj.id !== null) return obj.id;
      if (obj.unit && typeof obj.unit === 'object') {
        if (obj.unit.instanceId !== undefined && obj.unit.instanceId !== null) return obj.unit.instanceId;
        if (obj.unit.id !== undefined && obj.unit.id !== null) return obj.unit.id;
      }
    }
    return null;
  }

  // Helper: Compare two unit references or wrappers for entity identity
  function isSameEntity(a, b, EngineUnit) {
    if (!a || !b) return false;
    const unwrappedA = unwrapUnitEntity(a, EngineUnit);
    const unwrappedB = unwrapUnitEntity(b, EngineUnit);
    if (a === b || unwrappedA === unwrappedB || a === unwrappedB || unwrappedA === b) {
      return true;
    }

    const idA = resolveUnitId(a, EngineUnit);
    const idB = resolveUnitId(b, EngineUnit);
    if (idA !== null && idB !== null && idA === idB) {
      const instA = (unwrappedA && unwrappedA.instanceId) || (a && a.instanceId);
      const instB = (unwrappedB && unwrappedB.instanceId) || (b && b.instanceId);
      if (instA || instB) {
        return instA === instB;
      }
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is dead, despawned, breached, or inactive via EngineUnit
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return !EngineUnit.isUnitAlive(unit);
    }

    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return true;
    if (
      unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true ||
      u.isDead === true || u.despawned === true || u.breached === true || u.hasReachedZone === true
    ) {
      return true;
    }
    if (u.main_stats && typeof u.main_stats.health_current === 'number' && u.main_stats.health_current <= 0) {
      return true;
    }
    if (typeof u.health_current === 'number' && u.health_current <= 0) {
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is currently alive and active via EngineUnit
  function isUnitAlive(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    return !isUnitInactive(unit, EngineUnit);
  }

  // Helper: Extract virtual arena coordinates from flat, nested position, or wrapped unit entities
  function getEntityCoordinates(entity, EngineUnit) {
    if (!entity || typeof entity !== 'object') return null;
    const u = unwrapUnitEntity(entity, EngineUnit);
    if (u && typeof u.x === 'number' && isFinite(u.x) && typeof u.y === 'number' && isFinite(u.y)) {
      return { x: u.x, y: u.y };
    }
    if (typeof entity.x === 'number' && isFinite(entity.x) && typeof entity.y === 'number' && isFinite(entity.y)) {
      return { x: entity.x, y: entity.y };
    }
    if (u && u.position && typeof u.position.x === 'number' && isFinite(u.position.x) && typeof u.position.y === 'number' && isFinite(u.position.y)) {
      return { x: u.position.x, y: u.position.y };
    }
    if (entity.position && typeof entity.position.x === 'number' && isFinite(entity.position.x) && typeof entity.position.y === 'number' && isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    return null;
  }

  // Helper: Fallback team normalization when EngineArena is unavailable
  function getFallbackNormalizedTeam(unit, EngineUnit) {
    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return '';
    const raw = (u.team !== undefined && u.team !== null && String(u.team).trim() !== '')
      ? u.team
      : ((u.side !== undefined && u.side !== null) ? u.side : '');
    const str = String(raw).trim().toLowerCase();
    if (str === 'user' || str === 'player') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  // Helper: Verify unit is an opposing enemy relative to caster via EngineArena
  function isOpposingUnit(caster, unit, EngineArena, EngineUnit) {
    if (!caster || !unit || typeof unit !== 'object') return false;
    if (isSameEntity(caster, unit, EngineUnit)) return false;

    if (
      EngineArena &&
      typeof EngineArena.getNormalizedTeam === 'function' &&
      typeof EngineArena.isSameTeam === 'function'
    ) {
      const casterTeam = EngineArena.getNormalizedTeam(caster);
      const unitTeam = EngineArena.getNormalizedTeam(unit);
      if (!casterTeam || !unitTeam) return false;
      return !EngineArena.isSameTeam(caster, unit);
    }

    const casterTeam = getFallbackNormalizedTeam(caster, EngineUnit);
    const unitTeam = getFallbackNormalizedTeam(unit, EngineUnit);
    if (!casterTeam || !unitTeam) return false;
    return casterTeam !== unitTeam;
  }

  // Helper: Verify targetability and stealth rules via EngineTargeting
  function isTargetableByCaster(unit, caster, cfg, EngineTargeting, EngineUnit) {
    const u = unwrapUnitEntity(unit, EngineUnit);
    const c = unwrapUnitEntity(caster, EngineUnit);
    const canTargetStealth = Boolean(
      (cfg && (cfg.canTargetStealth || cfg.detectsStealth)) ||
      (c && (c.canTargetStealth || c.detectsStealth)) ||
      (caster && (caster.canTargetStealth || caster.detectsStealth))
    );

    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      if (EngineTargeting.isTargetable(unit, caster)) {
        return true;
      }
      if (!canTargetStealth) {
        return false;
      }
      // Even with stealth detection enabled, respect untargetable and invulnerable flags
      if (
        (u && (u.isUntargetable || u.untargetable || u.isInvulnerable || u.invulnerable)) ||
        (unit && (unit.isUntargetable || unit.untargetable || unit.isInvulnerable || unit.invulnerable))
      ) {
        return false;
      }
      return true;
    }

    // Minimal fallback when EngineTargeting is absent
    if (
      (u && (u.isUntargetable || u.untargetable || u.isInvulnerable || u.invulnerable)) ||
      (unit && (unit.isUntargetable || unit.untargetable || unit.isInvulnerable || unit.invulnerable))
    ) {
      return false;
    }
    if (canTargetStealth) {
      return true;
    }

    if (
      Boolean(
        (unit && (unit.isStealthed || unit.stealth)) ||
        (u && (u.isStealthed || u.stealth || (u.main_stats && u.main_stats.isStealthed)))
      )
    ) {
      return false;
    }

    const statusEffects = (u && Array.isArray(u.statusEffects))
      ? u.statusEffects
      : ((unit && Array.isArray(unit.statusEffects)) ? unit.statusEffects : null);

    if (statusEffects) {
      for (let i = 0; i < statusEffects.length; i++) {
        const s = statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        if (typeof s.duration === 'number' && s.duration <= 0) continue;
        if (s.isStealthed === true) return false;
        const idLower = String(s.id || '').toLowerCase();
        if (idLower === 'stealth' || idLower === 'ghostly_form_stealth') return false;
        if (Array.isArray(s.tags)) {
          for (let j = 0; j < s.tags.length; j++) {
            if (String(s.tags[j] || '').toLowerCase() === 'stealth') {
              return false;
            }
          }
        }
      }
    }

    return true;
  }

  // Helper: Verify whether two units share the same lane via EngineArena
  function isSameLaneForCast(caster, unit, cfg, EngineArena, EngineUnit) {
    if (cfg && cfg.sameLaneOnly === false) {
      return true;
    }

    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(caster, unit);
    }

    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      return EngineArena.getStandardizedLane(caster) === EngineArena.getStandardizedLane(unit);
    }

    // Minimal midline fallback when EngineArena is absent
    const uA = unwrapUnitEntity(caster, EngineUnit);
    const uB = unwrapUnitEntity(unit, EngineUnit);
    const coordsA = getEntityCoordinates(caster, EngineUnit);
    const coordsB = getEntityCoordinates(unit, EngineUnit);
    const laneA = (uA && uA.lane !== undefined && uA.lane !== null) ? String(uA.lane).trim().toLowerCase() : '';
    const laneB = (uB && uB.lane !== undefined && uB.lane !== null) ? String(uB.lane).trim().toLowerCase() : '';
    if (laneA && laneB) {
      return laneA === laneB;
    }
    if (coordsA && coordsB) {
      return (coordsA.x < 500) === (coordsB.x < 500);
    }
    return true;
  }

  // Helper: Resolve scaled unit collision radius via EngineArena (default fallback 45)
  function resolveUnitRadius(unit, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(unit, 45);
    }

    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return 45;

    const baseRadius = (u.model_config && typeof u.model_config.radius === 'number' && !isNaN(u.model_config.radius))
      ? u.model_config.radius
      : ((typeof u.radius === 'number' && !isNaN(u.radius)) ? u.radius : 45);

    const scale = (u.model_config && typeof u.model_config.scale === 'number' && !isNaN(u.model_config.scale))
      ? u.model_config.scale
      : ((typeof u.scale === 'number' && !isNaN(u.scale)) ? u.scale : 1.0);

    return baseRadius * scale;
  }

  // Helper: Convert grid range (<= 15) via EngineArena.getPixelRange while preserving pixel ranges (> 15)
  function resolveCastRangePixels(rawCastRange, EngineArena) {
    if (typeof rawCastRange !== 'number' || !isFinite(rawCastRange) || rawCastRange <= 0) {
      return 0;
    }
    if (rawCastRange <= 15) {
      if (EngineArena && typeof EngineArena.getPixelRange === 'function') {
        return EngineArena.getPixelRange(rawCastRange);
      }
      return rawCastRange * 35;
    }
    return rawCastRange;
  }

  // Helper: Compute Euclidean distance between two entities via EngineArena.getDistance
  function resolveEntityDistance(caster, unit, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(caster, unit);
    }
    const coordsA = getEntityCoordinates(caster, EngineUnit);
    const coordsB = getEntityCoordinates(unit, EngineUnit);
    if (!coordsA || !coordsB) return Infinity;
    return Math.hypot(coordsB.x - coordsA.x, coordsB.y - coordsA.y);
  }

  // Helper: Gather and filter all qualifying enemy targets for Flame Cascade, sorted nearest-first
  function getValidFlameCascadeTargets(caster, target, simulationState, config, engines) {
    const resolvedEngines = engines || resolveEngines(null, simulationState);
    const EngineUnit = resolvedEngines.EngineUnit;
    const EngineArena = resolvedEngines.EngineArena;
    const EngineTargeting = resolvedEngines.EngineTargeting;

    if (!caster || !isUnitAlive(caster, EngineUnit)) return [];
    if (!getEntityCoordinates(caster, EngineUnit)) return [];

    const cfg = config || {};
    const rawCastRange = (typeof cfg.castRange === 'number' && !isNaN(cfg.castRange))
      ? cfg.castRange
      : ((typeof abilityData.flame_cascade.castRange === 'number' && !isNaN(abilityData.flame_cascade.castRange))
          ? abilityData.flame_cascade.castRange
          : 9);

    const baseRangeInPixels = resolveCastRangePixels(rawCastRange, EngineArena);
    const isMeleeRange = rawCastRange <= 1.5 || (Boolean(cfg.isPhysical) && rawCastRange <= 2);
    const casterRadius = resolveUnitRadius(caster, EngineArena, EngineUnit);

    // Gather candidate units from simulationState plus passed target if not already included
    let stateEntities = [];
    if (simulationState) {
      if (Array.isArray(simulationState.entities)) {
        stateEntities = simulationState.entities;
      } else if (Array.isArray(simulationState.units)) {
        stateEntities = simulationState.units;
      } else if (Array.isArray(simulationState)) {
        stateEntities = simulationState;
      }
    }

    const candidates = [];
    const seenKeys = new Set();

    function addCandidate(candidate) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
      const unwrapped = unwrapUnitEntity(candidate, EngineUnit);
      if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) return;
      if (candidates.indexOf(unwrapped) !== -1) return;

      const unitId = resolveUnitId(unwrapped, EngineUnit);
      if (unitId !== null) {
        const inst = (unwrapped && unwrapped.instanceId) || (candidate && candidate.instanceId);
        const teamKey = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
          ? EngineArena.getNormalizedTeam(unwrapped)
          : getFallbackNormalizedTeam(unwrapped, EngineUnit);
        const dedupKey = inst ? ('inst:' + String(inst)) : ('id:' + String(teamKey) + ':' + String(unitId));
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
      }

      candidates.push(unwrapped);
    }

    for (let i = 0; i < stateEntities.length; i++) {
      addCandidate(stateEntities[i]);
    }
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      addCandidate(target);
    }

    const qualifying = [];

    for (let i = 0; i < candidates.length; i++) {
      const unit = candidates[i];

      // 1. Opposing team check via EngineArena
      if (!isOpposingUnit(caster, unit, EngineArena, EngineUnit)) continue;

      // 2. Alive check via EngineUnit
      if (!isUnitAlive(unit, EngineUnit)) continue;

      // 3. Targetability & stealth check via EngineTargeting
      if (!isTargetableByCaster(unit, caster, cfg, EngineTargeting, EngineUnit)) continue;

      // 4. Same lane check via EngineArena
      if (!isSameLaneForCast(caster, unit, cfg, EngineArena, EngineUnit)) continue;

      // 5. Cast range check matching EngineAbilities.canCastDetailed pixel & radius math
      if (!getEntityCoordinates(unit, EngineUnit)) continue;

      const dist = resolveEntityDistance(caster, unit, EngineArena, EngineUnit);
      if (typeof dist !== 'number' || !isFinite(dist)) continue;

      const targetRadius = resolveUnitRadius(unit, EngineArena, EngineUnit);
      const maxRangePx = isMeleeRange
        ? Math.max(baseRangeInPixels + targetRadius, casterRadius + targetRadius + 10)
        : (baseRangeInPixels + targetRadius);

      if (dist <= maxRangePx) {
        qualifying.push({ unit: unit, dist: dist });
      }
    }

    // Sort closest qualifying enemy first
    qualifying.sort(function (a, b) {
      return a.dist - b.dist;
    });

    const validTargets = [];
    for (let i = 0; i < qualifying.length; i++) {
      validTargets.push(qualifying[i].unit);
    }

    return validTargets;
  }

  const abilityData = {
    flame_cascade: {
      id: 'flame_cascade',
      ability_name: 'Flame Cascade',
      ability_description: 'Lobs a firebomb that inflicts Burn for 3.0s and creates a 2.5s ground hazard dealing 5 damage every 0.1s to affected enemies.',
      cooldown: 7.0,              // Cooldown in seconds
      castRange: 9,               // Range in grid tiles (9 * 35 = 315px)
      sameLaneOnly: true,         // Target must reside in the same lane
      isPhysical: false,          // Magical fire ability (blocked by Silence, bypasses Disarm)
      soundEffect: 'flame_cascade_cast',

      // Nested Sub-Configuration Parameters
      hazardParams: {
        radius: 150,               // AoE hazard radius in pixels
        damagePerTick: 5,        // Damage dealt per hazard tick
        duration: 2.5,            // Hazard lifespan in seconds
        tickInterval: 0.1,        // Tick frequency in seconds
        color: 'rgba(255, 1, 1, 0.2)',
        borderColor: '#f9bc16',
        borderWidth: 10            // Configurable hazard border line visual width in pixels
      },

      statusParams: {
        id: 'burn',
        ccType: 'none',
        duration: 3.0,
        isCrowdControl: false,
        tags: ['Debuff', 'DoT', 'Burn']
      },

      // Custom Validation Gate
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const engines = resolveEngines(options, simulationState);
        if (isUnitInactive(caster, engines.EngineUnit)) return false;

        const effectiveCastRange = (mergedConfig && typeof mergedConfig.castRange === 'number')
          ? mergedConfig.castRange
          : ((options && typeof options.castRange === 'number')
              ? options.castRange
              : ((typeof abilityData.flame_cascade.castRange === 'number') ? abilityData.flame_cascade.castRange : 9));

        const effectiveConfig = Object.assign(
          {},
          abilityData.flame_cascade,
          options || {},
          mergedConfig || {},
          { castRange: effectiveCastRange }
        );

        const validTargets = getValidFlameCascadeTargets(caster, target, simulationState, effectiveConfig, engines);
        return validTargets.length >= 1;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const engines = resolveEngines(ctx, simulationState);
        const EngineUnit = engines.EngineUnit;
        const EngineArena = engines.EngineArena;
        const EngineCombat = engines.EngineCombat;
        const EngineStatus = engines.EngineStatus;
        const EngineProjectile = engines.EngineProjectile;
        const EngineHazards = engines.EngineHazards;
        const EngineVFX = engines.EngineVFX;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false };
        }

        const effectiveCastRange = (mergedConfig && typeof mergedConfig.castRange === 'number')
          ? mergedConfig.castRange
          : ((typeof ctx.castRange === 'number')
              ? ctx.castRange
              : ((typeof abilityData.flame_cascade.castRange === 'number') ? abilityData.flame_cascade.castRange : 9));

        const cfg = Object.assign(
          {},
          abilityData.flame_cascade,
          ctx,
          mergedConfig || {},
          { castRange: effectiveCastRange }
        );

        const validTargets = getValidFlameCascadeTargets(caster, target, simulationState, cfg, engines);
        if (validTargets.length === 0) {
          return { success: false };
        }

        // Resolve cast target: prefer passed target if valid, otherwise nearest qualifying enemy
        let resolvedTarget = null;
        if (target && typeof target === 'object') {
          for (let i = 0; i < validTargets.length; i++) {
            if (isSameEntity(validTargets[i], target, EngineUnit)) {
              resolvedTarget = validTargets[i];
              break;
            }
          }
        }
        if (!resolvedTarget) {
          resolvedTarget = validTargets[0];
        }

        // Normalize hazard parameters cleanly
        const rawHazardParams = (cfg.hazardParams && typeof cfg.hazardParams === 'object') ? cfg.hazardParams : {};
        const resolvedBorderWidth = (rawHazardParams.borderWidth !== undefined)
          ? rawHazardParams.borderWidth
          : ((rawHazardParams.borderLineWidth !== undefined) ? rawHazardParams.borderLineWidth : 10);

        const resolvedHazardParams = Object.assign({}, rawHazardParams, {
          radius: (typeof rawHazardParams.radius === 'number' && isFinite(rawHazardParams.radius)) ? rawHazardParams.radius : 150,
          damagePerTick: (typeof rawHazardParams.damagePerTick === 'number' && isFinite(rawHazardParams.damagePerTick)) ? rawHazardParams.damagePerTick : 5,
          duration: (typeof rawHazardParams.duration === 'number' && isFinite(rawHazardParams.duration)) ? rawHazardParams.duration : 2.5,
          tickInterval: (typeof rawHazardParams.tickInterval === 'number' && isFinite(rawHazardParams.tickInterval)) ? rawHazardParams.tickInterval : 0.1,
          color: rawHazardParams.color || 'rgba(255, 1, 1, 0.2)',
          borderColor: rawHazardParams.borderColor || '#f9bc16',
          borderWidth: resolvedBorderWidth,
          sameLaneOnly: cfg.sameLaneOnly !== undefined ? Boolean(cfg.sameLaneOnly) : true
        });

        // 1. Trigger Visual Banner & Telegraph
        const bannerPayload = {
          text: 'FLAME CASCADE',
          icon: '🔥',
          caster: caster,
          duration: 1.2
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        const casterCoords = getEntityCoordinates(caster, EngineUnit) || { x: 0, y: 0 };
        const targetCoords = getEntityCoordinates(resolvedTarget, EngineUnit) || casterCoords;
        const targetX = targetCoords.x;
        const targetY = targetCoords.y;

        const telegraphPayload = {
          shape: 'circle',
          x: targetX,
          y: targetY,
          radius: resolvedHazardParams.radius,
          duration: 0.8,
          color: 'rgba(239, 68, 68, 0.4)'
        };
        if (typeof ctx.createTelegraph === 'function') {
          ctx.createTelegraph(telegraphPayload);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphPayload);
        }

        // 2. Launch Lobbed Fire Hazard Projectile / Spawn Hazard
        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          EngineProjectile.spawnProjectile(caster, resolvedTarget, {
            profile: 'lobbed',
            behavior: 'aoe_hazard',
            speed: 400,
            radius: 8,
            color: '#ef4444',
            trailColor: '#f97316',
            particleColor: '#fde047',
            symbol: '🔥',
            aoeRadius: resolvedHazardParams.radius,
            hazardDuration: resolvedHazardParams.duration,
            hazardTickInterval: resolvedHazardParams.tickInterval,
            damagePerTick: resolvedHazardParams.damagePerTick,
            damage: resolvedHazardParams.damagePerTick * 2.5,
            hazardParams: Object.assign({}, resolvedHazardParams),
            onImpact: function (hitUnit, state) {
              const activeState = state || simulationState;
              const statusSubsystem = (activeState && activeState.engines && activeState.engines.EngineStatus) ||
                (activeState && activeState.EngineStatus) ||
                EngineStatus;
              if (hitUnit && statusSubsystem && typeof statusSubsystem.applyStatusEffect === 'function' && cfg.statusParams) {
                statusSubsystem.applyStatusEffect(hitUnit, cfg.statusParams, caster, activeState);
              }
            }
          }, simulationState);
        } else {
          // Direct Fallback if EngineProjectile is unavailable in direct context
          const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
          const casterTeam = EngineArena
            ? EngineArena.getNormalizedTeam(caster)
            : ((unwrappedCaster && unwrappedCaster.team) || (caster && caster.team));

          if (EngineHazards && typeof EngineHazards.createGroundHazard === 'function') {
            EngineHazards.createGroundHazard(
              simulationState,
              Object.assign(
                {
                  source: caster,
                  team: casterTeam,
                  x: targetX,
                  y: targetY
                },
                resolvedHazardParams
              )
            );
          }

          if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
            const baseAtk = (unwrappedCaster && unwrappedCaster.main_stats && typeof unwrappedCaster.main_stats.attack_damage === 'number')
              ? unwrappedCaster.main_stats.attack_damage
              : ((unwrappedCaster && typeof unwrappedCaster.attack_damage === 'number') ? unwrappedCaster.attack_damage : 48);
            const rawDamage = baseAtk * 1.5;

            EngineCombat.calculateAndApplyDamage(caster, resolvedTarget, {
              baseDamageOverride: rawDamage,
              isPhysical: false
            }, simulationState);
          }

          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && cfg.statusParams) {
            EngineStatus.applyStatusEffect(resolvedTarget, cfg.statusParams, caster, simulationState);
          }
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '011',
    name: 'Arsonist',
    icon: '🔥',
    role: 'artillery',
    description: "Pair behind tanks to burn stalled frontlines, swarms, and shields with Flame Cascade pools. Weak to divers, snipers, and fast rushers.",

    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 340,
      health_current: 340,
      attack_damage: 48,
      attack_speed: 1.0,          // Basic attacks per second
      attack_range: 9,            // Grid units (9 grid tiles * 35px = 315px)
      attack_target_count: 1,     // Number of simultaneous targets hit
      attack_target_allowed: 'anything',
      movespeed: 80,              // Base velocity in px/sec
      defense: 10                 // Base armor rating
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 450,
      radius: 8,
      color: '#ef4444',
      trailColor: '#f97316',
      particleColor: '#fde047',
      symbol: '🔥',
      soundEffect: 'fireball_cast',
      profile: 'lobbed',           // Profiles: 'linear', 'homing', 'lobbed', 'piercing', 'orbital'
      behavior: 'aoe_hazard',      // Behaviors: 'direct', 'ricochet', 'cluster', 'aoe_hazard'
      aoeRadius: 45,
      hazardDuration: 2.0,
      hazardTickInterval: 0.5,
      damagePerTick: 19,
      damage: 48
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));