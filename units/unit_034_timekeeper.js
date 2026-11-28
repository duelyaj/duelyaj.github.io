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
    globalScope.Unit_034_Timekeeper = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const GLOBAL_REF = (typeof globalThis !== 'undefined' && globalThis) ||
                     (typeof window !== 'undefined' && window) ||
                     (typeof self !== 'undefined' && self) ||
                     (typeof global !== 'undefined' && global) ||
                     {};

  function resolveSubsystem(name, contextOrOptions, simulationState) {
    return (
      (contextOrOptions && contextOrOptions[name]) ||
      (contextOrOptions && contextOrOptions.engines && contextOrOptions.engines[name]) ||
      (simulationState && simulationState.engines && simulationState.engines[name]) ||
      (simulationState && simulationState[name]) ||
      GLOBAL_REF[name] ||
      undefined
    );
  }

  function resolveSubsystems(contextOrOptions, simulationState) {
    return {
      EngineAbilities: resolveSubsystem('EngineAbilities', contextOrOptions, simulationState),
      EngineArena: resolveSubsystem('EngineArena', contextOrOptions, simulationState),
      EngineCombat: resolveSubsystem('EngineCombat', contextOrOptions, simulationState),
      EngineProjectile: resolveSubsystem('EngineProjectile', contextOrOptions, simulationState),
      EngineTargeting: resolveSubsystem('EngineTargeting', contextOrOptions, simulationState),
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState)
    };
  }

  function unwrapUnitEntity(entity, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity && typeof entity === 'object' && !Array.isArray(entity) && entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function getCanonicalUnitId(entity, EngineUnit) {
    if (!entity) return null;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(entity);
    }
    if (typeof entity === 'string' || typeof entity === 'number') return entity;
    const unwrapped = unwrapUnitEntity(entity, EngineUnit);
    return (
      entity.instanceId ??
      entity.id ??
      (unwrapped && (unwrapped.instanceId ?? unwrapped.id)) ??
      null
    );
  }

  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (
      unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone ||
      unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone
    ) {
      return false;
    }
    const hp = (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number')
      ? unwrapped.main_stats.health_current
      : (typeof unwrapped.health_current === 'number' ? unwrapped.health_current : unit.health_current);
    if (typeof hp === 'number' && hp <= 0) {
      return false;
    }
    return true;
  }

  function isUnitInactive(unit, simulationState, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return Boolean(EngineUnit.isUnitInactive(unit, simulationState));
    }
    return !isUnitAlive(unit, EngineUnit);
  }

  function getNormalizedTeam(unit, EngineArena) {
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      return EngineArena.getNormalizedTeam(unit);
    }
    if (!unit || typeof unit !== 'object') return '';
    const unwrapped = unwrapUnitEntity(unit, null);
    const raw = unit.team !== undefined
      ? unit.team
      : (unit.side !== undefined ? unit.side : (unwrapped && (unwrapped.team ?? unwrapped.side)));
    if (raw === null || raw === undefined) return '';
    const str = String(raw).toLowerCase().trim();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'ai' || str === 'enemy') return 'enemy';
    return str;
  }

  function isSameTeam(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(unitA, unitB));
    }
    const teamA = getNormalizedTeam(unitA, null);
    const teamB = getNormalizedTeam(unitB, null);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  function isSameLane(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return Boolean(EngineArena.isSameLane(unitA, unitB));
    }
    const extractLane = function (u) {
      const unwrapped = unwrapUnitEntity(u, null);
      const raw = u.lane !== undefined
        ? u.lane
        : (typeof u.position === 'string'
          ? u.position
          : (unwrapped && (unwrapped.lane ?? (typeof unwrapped.position === 'string' ? unwrapped.position : ''))));
      if (raw === null || raw === undefined) return '';
      const str = String(raw).toLowerCase().trim();
      if (str.indexOf('left') !== -1 || str === '1') return 'left';
      if (str.indexOf('right') !== -1 || str === '2') return 'right';
      return str;
    };
    const laneA = extractLane(unitA);
    const laneB = extractLane(unitB);
    if (!laneA || !laneB) return true;
    return laneA === laneB;
  }

  function isTargetable(candidate, caster, EngineTargeting) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
    if (candidate.isExiled || candidate.isSuspended || candidate.isHidden) return false;
    const unwrapped = unwrapUnitEntity(candidate, null);
    if (unwrapped && (unwrapped.isExiled || unwrapped.isSuspended || unwrapped.isHidden)) return false;

    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(candidate, caster));
    }
    if (
      candidate.isStealthed ||
      candidate.stealth ||
      candidate.isUntargetable ||
      candidate.untargetable ||
      candidate.isInvulnerable ||
      candidate.invulnerable ||
      (unwrapped && (
        unwrapped.isStealthed ||
        unwrapped.stealth ||
        unwrapped.isUntargetable ||
        unwrapped.untargetable ||
        unwrapped.isInvulnerable ||
        unwrapped.invulnerable
      ))
    ) {
      return false;
    }
    return true;
  }

  function getDistance(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(unitA, unitB);
    }
    const ax = (unitA && typeof unitA.x === 'number') ? unitA.x : 0;
    const ay = (unitA && typeof unitA.y === 'number') ? unitA.y : 0;
    const bx = (unitB && typeof unitB.x === 'number') ? unitB.x : 0;
    const by = (unitB && typeof unitB.y === 'number') ? unitB.y : 0;
    return Math.hypot(bx - ax, by - ay);
  }

  function getMaxReachPx(castRange, EngineArena) {
    if (typeof castRange !== 'number' || !Number.isFinite(castRange) || castRange <= 0) {
      return 0;
    }
    if (castRange <= 15) {
      if (EngineArena && typeof EngineArena.getPixelRange === 'function') {
        return EngineArena.getPixelRange(castRange);
      }
      return castRange * 35;
    }
    return castRange;
  }

  function getUnitRadius(unit, EngineArena) {
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(unit);
    }
    const baseRadius = (unit && unit.model_config && typeof unit.model_config.radius === 'number')
      ? unit.model_config.radius
      : (unit && typeof unit.radius === 'number' ? unit.radius : 55);
    const scale = (unit && unit.model_config && typeof unit.model_config.scale === 'number')
      ? unit.model_config.scale
      : (unit && typeof unit.scale === 'number' ? unit.scale : 1.0);
    return baseRadius * scale;
  }

  function isUnitTaunting(unit) {
    if (!unit || typeof unit !== 'object') return false;
    const unwrapped = unwrapUnitEntity(unit, null);
    if (
      unit.isTaunting || unit.isTaunt ||
      (unit.main_stats && (unit.main_stats.isTaunting || unit.main_stats.isTaunt)) ||
      (unwrapped && (unwrapped.isTaunting || unwrapped.isTaunt))
    ) {
      return true;
    }
    const effects = (unwrapped && Array.isArray(unwrapped.statusEffects))
      ? unwrapped.statusEffects
      : (Array.isArray(unit.statusEffects) ? unit.statusEffects : []);
    for (let i = 0; i < effects.length; i++) {
      const s = effects[i];
      if (!s || typeof s !== 'object') continue;
      if (typeof s.duration === 'number' && s.duration <= 0) continue;
      if (s.isTaunting === true) return true;
      if (String(s.id || '').toLowerCase() === 'taunt') return true;
      if (Array.isArray(s.tags)) {
        for (let t = 0; t < s.tags.length; t++) {
          if (String(s.tags[t] || '').toLowerCase() === 'taunt') return true;
        }
      }
    }
    return false;
  }

  /**
   * Verifies that a candidate is a deployed enemy unit (not created by an ability or effect)
   * in the same lane and within cast range.
   */
  function isDeployedEnemyInSameLane(caster, candidate, subsystems, mergedConfig) {
    if (!caster || !candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return false;
    }

    const { EngineArena, EngineTargeting, EngineUnit } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    const unwrappedCandidate = unwrapUnitEntity(candidate, EngineUnit);

    if (!unwrappedCaster || !unwrappedCandidate || typeof unwrappedCandidate !== 'object') {
      return false;
    }
    if (candidate === caster || unwrappedCandidate === unwrappedCaster) {
      return false;
    }

    // Reject non-unit entities such as damage zones or coordinate descriptors
    if (
      candidate.isDamageZone || candidate.isStageBreach ||
      unwrappedCandidate.isDamageZone || unwrappedCandidate.isStageBreach
    ) {
      return false;
    }

    const isUnitEntity = Boolean(
      unwrappedCandidate.id !== undefined ||
      unwrappedCandidate.instanceId !== undefined ||
      unwrappedCandidate.main_stats ||
      unwrappedCandidate.health_max !== undefined
    );
    if (!isUnitEntity) {
      return false;
    }

    // Must be alive and not already banished/exiled
    if (!isUnitAlive(candidate, EngineUnit)) {
      return false;
    }
    if (
      candidate.isExiled || candidate.isSuspended || candidate.isHidden || candidate._temporalExile ||
      unwrappedCandidate.isExiled || unwrappedCandidate.isSuspended || unwrappedCandidate.isHidden || unwrappedCandidate._temporalExile
    ) {
      return false;
    }

    // Must be a deployed unit (NOT created by an ability or effect)
    const isAbilityOrEffectUnit = Boolean(
      candidate.isMinion || unwrappedCandidate.isMinion ||
      candidate.isSummoned || unwrappedCandidate.isSummoned ||
      candidate.isSummon || unwrappedCandidate.isSummon ||
      candidate.createdByAbility || unwrappedCandidate.createdByAbility ||
      candidate.isCreatedByAbility || unwrappedCandidate.isCreatedByAbility ||
      candidate.createdByEffect || unwrappedCandidate.createdByEffect ||
      candidate.isCreatedByEffect || unwrappedCandidate.isCreatedByEffect ||
      candidate.isClone || unwrappedCandidate.isClone ||
      candidate.isCopy || unwrappedCandidate.isCopy ||
      candidate.isIllusion || unwrappedCandidate.isIllusion ||
      candidate.spawnedByAbility || unwrappedCandidate.spawnedByAbility ||
      candidate.spawnedByEffect || unwrappedCandidate.spawnedByEffect ||
      (candidate.summonerId !== null && candidate.summonerId !== undefined && candidate.summonerId !== '') ||
      (unwrappedCandidate.summonerId !== null && unwrappedCandidate.summonerId !== undefined && unwrappedCandidate.summonerId !== '') ||
      (candidate.masterId !== null && candidate.masterId !== undefined && candidate.masterId !== '') ||
      (unwrappedCandidate.masterId !== null && unwrappedCandidate.masterId !== undefined && unwrappedCandidate.masterId !== '') ||
      candidate.masterRef || unwrappedCandidate.masterRef ||
      candidate.master || unwrappedCandidate.master ||
      (typeof candidate.instanceId === 'string' && candidate.instanceId.indexOf('minion_') === 0) ||
      (typeof unwrappedCandidate.instanceId === 'string' && unwrappedCandidate.instanceId.indexOf('minion_') === 0) ||
      (typeof unwrappedCandidate.name === 'string' && unwrappedCandidate.name.indexOf('(Summon)') !== -1)
    );
    if (isAbilityOrEffectUnit) {
      return false;
    }

    // Must belong to opposing team
    const casterTeam = getNormalizedTeam(unwrappedCaster, EngineArena);
    const candidateTeam = getNormalizedTeam(unwrappedCandidate, EngineArena);
    if ((casterTeam !== 'user' && casterTeam !== 'enemy') || (candidateTeam !== 'user' && candidateTeam !== 'enemy')) {
      return false;
    }
    if (isSameTeam(unwrappedCaster, unwrappedCandidate, EngineArena)) {
      return false;
    }

    // Must be in the same lane
    const isSameLaneOnly = (mergedConfig && mergedConfig.sameLaneOnly !== undefined)
      ? Boolean(mergedConfig.sameLaneOnly)
      : true;
    if (isSameLaneOnly && !isSameLane(unwrappedCaster, unwrappedCandidate, EngineArena)) {
      return false;
    }

    // Must be targetable (excludes stealthed, untargetable, invulnerable units)
    if (!isTargetable(candidate, caster, EngineTargeting)) {
      return false;
    }

    // Must be within cast range
    const rawCastRange = (mergedConfig && typeof mergedConfig.castRange === 'number') ? mergedConfig.castRange : 10;
    const maxReachPx = getMaxReachPx(rawCastRange, EngineArena);
    if (maxReachPx > 0) {
      const dist = getDistance(unwrappedCaster, unwrappedCandidate, EngineArena);
      const targetRadius = getUnitRadius(unwrappedCandidate, EngineArena);
      if (dist > maxReachPx + targetRadius) {
        return false;
      }
    }

    return true;
  }

  function removeEntityFromArrayInPlace(arr, targetEntity, unwrappedTarget, EngineUnit) {
    if (!Array.isArray(arr)) return;
    const targetId = getCanonicalUnitId(targetEntity, EngineUnit);
    for (let i = arr.length - 1; i >= 0; i--) {
      const entry = arr[i];
      if (!entry) continue;
      const unwrappedEntry = unwrapUnitEntity(entry, EngineUnit);
      const entryId = getCanonicalUnitId(entry, EngineUnit);
      if (
        entry === targetEntity ||
        entry === unwrappedTarget ||
        unwrappedEntry === unwrappedTarget ||
        (targetId !== null && entryId !== null && entryId === targetId)
      ) {
        arr.splice(i, 1);
      }
    }
  }

  function clearTargetLocksReferencingExiledUnit(simulationState, targetEntity, unwrappedTarget, EngineTargeting, EngineUnit) {
    if (!simulationState || typeof simulationState !== 'object') return;
    const targetId = getCanonicalUnitId(targetEntity, EngineUnit);

    const matchesExiled = function (ref) {
      if (!ref) return false;
      if (ref === targetEntity || ref === unwrappedTarget) return true;
      if (typeof ref === 'object') {
        const unwrappedRef = unwrapUnitEntity(ref, EngineUnit);
        if (unwrappedRef === unwrappedTarget) return true;
      }
      if (targetId !== null) {
        const refId = getCanonicalUnitId(ref, EngineUnit);
        if (refId !== null && refId === targetId) return true;
      }
      return false;
    };

    const scrubEntity = function (unit) {
      if (!unit || typeof unit !== 'object') return;
      const unwrapped = unwrapUnitEntity(unit, EngineUnit);
      const lockKeys = ['target', 'currentTarget', 'activeTarget'];
      for (let k = 0; k < lockKeys.length; k++) {
        const key = lockKeys[k];
        if (matchesExiled(unit[key])) {
          unit[key] = null;
        }
        if (unwrapped && unwrapped !== unit && matchesExiled(unwrapped[key])) {
          unwrapped[key] = null;
        }
      }
      if (EngineTargeting && typeof EngineTargeting.clearStaleTargetReferences === 'function') {
        EngineTargeting.clearStaleTargetReferences(unit);
      }
    };

    const seen = new Set();
    const collections = [simulationState.entities, simulationState.units];
    for (let c = 0; c < collections.length; c++) {
      const list = collections[c];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (entity && !seen.has(entity)) {
          seen.add(entity);
          scrubEntity(entity);
        }
      }
    }
  }

  function applyExileFlags(targetEntity, unwrappedTarget, exileState) {
    const targets = [targetEntity];
    if (unwrappedTarget && unwrappedTarget !== targetEntity) {
      targets.push(unwrappedTarget);
    }

    for (let i = 0; i < targets.length; i++) {
      const obj = targets[i];
      if (!obj || typeof obj !== 'object') continue;

      obj._temporalExile = exileState;
      obj.isExiled = true;
      obj.isSuspended = true;
      obj.isHidden = true;
      obj.isUntargetable = true;
      obj.untargetable = true;
      obj.isInvulnerable = true;
      obj.invulnerable = true;
      obj.isStealthed = true;
      obj.stealth = true;

      // Interrupt any active wind-up cast, channel, or forced movement
      obj.isCasting = false;
      obj.currentCast = null;
      obj.castState = null;
      obj.castTimer = 0;
      obj.isChanneling = false;
      obj.currentChannel = null;
      obj.channelState = null;
      obj.channelTimer = 0;
      obj.forcedPull = null;
      obj.forcedMoveTarget = null;
      obj.forcedMoveDirection = null;
      obj.target = null;
      obj.currentTarget = null;
      obj.activeTarget = null;

      if (obj.main_stats && typeof obj.main_stats === 'object') {
        obj.main_stats.isStealthed = true;
        obj.main_stats.stealth = true;
      }
      if (obj.stats && typeof obj.stats === 'object') {
        obj.stats.isStealthed = true;
        obj.stats.stealth = true;
      }
    }
  }

  function restoreExiledUnit(exileState, expiredTelegraph, simulationState) {
    if (!exileState || exileState.restored) return;
    exileState.restored = true;

    const simState = simulationState || exileState.simulationState;
    const subsystems = resolveSubsystems(null, simState);
    const { EngineArena, EngineUnit, EngineVFX } = subsystems;

    const targetEntity = exileState.target;
    const unwrappedTarget = exileState.unwrappedTarget || unwrapUnitEntity(targetEntity, EngineUnit);
    const savedFlags = exileState.savedFlags || {};

    // Ensure the circle indicator is marked expired and removed
    const indicator = expiredTelegraph || exileState.telegraph;
    if (indicator && typeof indicator === 'object') {
      indicator.expired = true;
      indicator.active = false;
      indicator.duration = 0;
      indicator.life = 0;
    }

    if (targetEntity && typeof targetEntity === 'object') {
      const targets = [targetEntity];
      if (unwrappedTarget && unwrappedTarget !== targetEntity) {
        targets.push(unwrappedTarget);
      }

      for (let i = 0; i < targets.length; i++) {
        const obj = targets[i];
        if (!obj || typeof obj !== 'object') continue;

        delete obj._temporalExile;
        obj.isExiled = false;
        obj.isSuspended = false;
        obj.isHidden = false;
        obj.isUntargetable = Boolean(savedFlags.isUntargetable);
        obj.untargetable = Boolean(savedFlags.untargetable);
        obj.isInvulnerable = Boolean(savedFlags.isInvulnerable);
        obj.invulnerable = Boolean(savedFlags.invulnerable);
        obj.isStealthed = Boolean(savedFlags.isStealthed);
        obj.stealth = Boolean(savedFlags.stealth);

        if (obj.main_stats && typeof obj.main_stats === 'object') {
          obj.main_stats.isStealthed = Boolean(savedFlags.isStealthed);
          obj.main_stats.stealth = Boolean(savedFlags.stealth);
        }
        if (obj.stats && typeof obj.stats === 'object') {
          obj.stats.isStealthed = Boolean(savedFlags.isStealthed);
          obj.stats.stealth = Boolean(savedFlags.stealth);
        }
      }

      // Restore exact circle indicator coordinates and clamp inside assigned lane
      const arenaWidth = (simState && (simState.arenaWidth || (simState.arena && simState.arena.width))) ||
        (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
        1000;
      const arenaHeight = (simState && (simState.arenaHeight || (simState.arena && simState.arena.height))) ||
        (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) ||
        1250;

      targetEntity.x = exileState.x;
      targetEntity.y = exileState.y;
      if (targetEntity.position && typeof targetEntity.position === 'object') {
        targetEntity.position.x = exileState.x;
        targetEntity.position.y = exileState.y;
      }
      if (unwrappedTarget && unwrappedTarget !== targetEntity) {
        unwrappedTarget.x = exileState.x;
        unwrappedTarget.y = exileState.y;
        if (unwrappedTarget.position && typeof unwrappedTarget.position === 'object') {
          unwrappedTarget.position.x = exileState.x;
          unwrappedTarget.position.y = exileState.y;
        }
      }

      if (EngineArena && typeof EngineArena.clampToLane === 'function') {
        EngineArena.clampToLane(targetEntity, arenaWidth, arenaHeight);
      }
    }

    if (simState && typeof simState === 'object') {
      // Remove from _suspendedUnits
      if (Array.isArray(simState._suspendedUnits)) {
        removeEntityFromArrayInPlace(simState._suspendedUnits, targetEntity, unwrappedTarget, EngineUnit);
      }

      // Re-insert into active simulation entities if the match is still running and the unit is alive
      if (!simState.isFinished && targetEntity && isUnitAlive(targetEntity, EngineUnit)) {
        const targetId = getCanonicalUnitId(targetEntity, EngineUnit);
        const alreadyPresent = function (list) {
          if (!Array.isArray(list)) return false;
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item) continue;
            if (item === targetEntity || item === unwrappedTarget) return true;
            if (targetId !== null && getCanonicalUnitId(item, EngineUnit) === targetId) return true;
          }
          return false;
        };

        if (Array.isArray(simState.entities) && !alreadyPresent(simState.entities)) {
          simState.entities.push(targetEntity);
        }
        if (
          Array.isArray(simState.units) &&
          simState.units !== simState.entities &&
          !alreadyPresent(simState.units)
        ) {
          simState.units.push(targetEntity);
        }

        // Visual feedback when unit reappears in the arena
        if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simState, {
            shape: 'circle',
            x: targetEntity.x,
            y: targetEntity.y,
            radius: 12,
            maxRadius: exileState.indicatorRadius || 52,
            color: '#38bdf8',
            duration: 0.35
          });
        }
        if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
          EngineVFX.spawnFloatingText(simState, {
            text: 'RETURNED',
            x: targetEntity.x,
            y: targetEntity.y - 30,
            color: '#7dd3fc',
            duration: 0.9
          });
        }
      }
    }
  }

  const abilityData = {
    temporal_exile: {
      id: 'temporal_exile',
      ability_name: 'Temporal Exile',
      ability_description: 'Banishes one deployed enemy unit in the same lane for 10.0s, rendering it untargetable, invulnerable, and unable to act until returning at its original position.',
      cooldown: 25.0,
      castRange: 10,
      sameLaneOnly: true,
      isPhysical: false,
      exileDuration: 10.0,
      indicatorRadius: 48,
      soundEffect: 'ability_cast',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        if (!caster || isUnitInactive(caster, simulationState, subsystems.EngineUnit)) {
          return false;
        }

        const cfg = mergedConfig || this;

        if (target && isDeployedEnemyInSameLane(caster, target, subsystems, cfg)) {
          return true;
        }

        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        for (let i = 0; i < allUnits.length; i++) {
          if (isDeployedEnemyInSameLane(caster, allUnits[i], subsystems, cfg)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const cfg = mergedConfig || this;
        const subsystems = resolveSubsystems(ctx, simulationState);
        const {
          EngineArena,
          EngineTargeting,
          EngineUnit,
          EngineVFX
        } = subsystems;

        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return { success: false, reason: 'CASTER_DEAD' };
        }

        const exileDuration = (typeof cfg.exileDuration === 'number' && Number.isFinite(cfg.exileDuration) && cfg.exileDuration > 0)
          ? cfg.exileDuration
          : 10.0;
        const indicatorRadius = (typeof cfg.indicatorRadius === 'number' && Number.isFinite(cfg.indicatorRadius) && cfg.indicatorRadius > 0)
          ? cfg.indicatorRadius
          : 48;

        // 1. Select one deployed enemy unit in the same lane and within range
        let selectedTarget = null;
        if (target && isDeployedEnemyInSameLane(caster, target, subsystems, cfg)) {
          selectedTarget = target;
        } else {
          const lockedCandidates = [caster.activeTarget, caster.target, caster.currentTarget];
          for (let i = 0; i < lockedCandidates.length; i++) {
            const locked = lockedCandidates[i];
            if (locked && isDeployedEnemyInSameLane(caster, locked, subsystems, cfg)) {
              selectedTarget = locked;
              break;
            }
          }
        }

        if (!selectedTarget) {
          const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
          const validCandidates = [];
          for (let i = 0; i < allUnits.length; i++) {
            if (isDeployedEnemyInSameLane(caster, allUnits[i], subsystems, cfg)) {
              validCandidates.push(allUnits[i]);
            }
          }

          if (validCandidates.length > 0) {
            const tauntingCandidates = validCandidates.filter(isUnitTaunting);
            const pool = tauntingCandidates.length > 0 ? tauntingCandidates : validCandidates;

            let closestCandidate = pool[0];
            let minDistance = getDistance(caster, closestCandidate, EngineArena);

            for (let i = 1; i < pool.length; i++) {
              const candidate = pool[i];
              const dist = getDistance(caster, candidate, EngineArena);
              if (dist < minDistance) {
                minDistance = dist;
                closestCandidate = candidate;
              }
            }

            selectedTarget = closestCandidate;
          }
        }

        if (!selectedTarget || !isDeployedEnemyInSameLane(caster, selectedTarget, subsystems, cfg)) {
          return { success: false, reason: 'NO_VALID_TARGET' };
        }

        const unwrappedTarget = unwrapUnitEntity(selectedTarget, EngineUnit);
        const exileX = (typeof selectedTarget.x === 'number' && Number.isFinite(selectedTarget.x))
          ? selectedTarget.x
          : (unwrappedTarget && typeof unwrappedTarget.x === 'number' ? unwrappedTarget.x : 0);
        const exileY = (typeof selectedTarget.y === 'number' && Number.isFinite(selectedTarget.y))
          ? selectedTarget.y
          : (unwrappedTarget && typeof unwrappedTarget.y === 'number' ? unwrappedTarget.y : 0);

        // 2. Display Ability Cast Banner
        const bannerParams = {
          text: 'TEMPORAL EXILE',
          abilityName: 'Temporal Exile',
          icon: caster.icon || '⏳',
          caster: caster,
          duration: 1.2
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // 3. Snapshot Pre-Exile State & Hide/Suspend Target Unit for 10 Seconds
        const exileState = {
          id: 'temporal_exile_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
          caster: caster,
          target: selectedTarget,
          unwrappedTarget: unwrappedTarget,
          simulationState: simulationState,
          x: exileX,
          y: exileY,
          duration: exileDuration,
          indicatorRadius: indicatorRadius,
          restored: false,
          telegraph: null,
          savedFlags: {
            isStealthed: Boolean(selectedTarget.isStealthed || (unwrappedTarget && unwrappedTarget.isStealthed)),
            stealth: Boolean(selectedTarget.stealth || (unwrappedTarget && unwrappedTarget.stealth)),
            isUntargetable: Boolean(selectedTarget.isUntargetable || (unwrappedTarget && unwrappedTarget.isUntargetable)),
            untargetable: Boolean(selectedTarget.untargetable || (unwrappedTarget && unwrappedTarget.untargetable)),
            isInvulnerable: Boolean(selectedTarget.isInvulnerable || (unwrappedTarget && unwrappedTarget.isInvulnerable)),
            invulnerable: Boolean(selectedTarget.invulnerable || (unwrappedTarget && unwrappedTarget.invulnerable))
          }
        };

        applyExileFlags(selectedTarget, unwrappedTarget, exileState);

        if (simulationState && typeof simulationState === 'object') {
          clearTargetLocksReferencingExiledUnit(simulationState, selectedTarget, unwrappedTarget, EngineTargeting, EngineUnit);

          if (Array.isArray(simulationState.entities)) {
            removeEntityFromArrayInPlace(simulationState.entities, selectedTarget, unwrappedTarget, EngineUnit);
          }
          if (Array.isArray(simulationState.units) && simulationState.units !== simulationState.entities) {
            removeEntityFromArrayInPlace(simulationState.units, selectedTarget, unwrappedTarget, EngineUnit);
          }

          if (!Array.isArray(simulationState._suspendedUnits)) {
            simulationState._suspendedUnits = [];
          }
          const targetId = getCanonicalUnitId(selectedTarget, EngineUnit);
          const alreadySuspended = simulationState._suspendedUnits.some(function (u) {
            if (!u) return false;
            if (u === selectedTarget || u === unwrappedTarget) return true;
            return targetId !== null && getCanonicalUnitId(u, EngineUnit) === targetId;
          });
          if (!alreadySuspended) {
            simulationState._suspendedUnits.push(selectedTarget);
          }
        }

        // 4. Create Circle Indicator on Target Position (persists independently of caster vitality)
        const telegraphParams = {
          shape: 'circle',
          type: 'temporal_exile_zone',
          x: exileX,
          y: exileY,
          radius: indicatorRadius,
          duration: exileDuration,
          color: 'rgba(56, 189, 248, 0.25)',
          strokeColor: '#38bdf8',
          icon: '⏳',
          symbol: '⏳',
          iconSize: 24,
          pulseIcon: true,
          fadeOut: false,
          persistWithoutUnit: true,
          onExpire: function (expiredTelegraph, simState) {
            restoreExiledUnit(exileState, expiredTelegraph, simState || simulationState);
          }
        };

        let createdTelegraph = null;
        if (typeof ctx.createTelegraph === 'function') {
          createdTelegraph = ctx.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          createdTelegraph = EngineVFX.createTelegraph(simulationState, telegraphParams);
        }
        exileState.telegraph = createdTelegraph;

        if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
          EngineVFX.spawnFloatingText(simulationState, {
            text: 'EXILED',
            x: exileX,
            y: exileY - 26,
            color: '#38bdf8',
            duration: 1.0
          });
        }

        return { success: true, exiledTarget: selectedTarget };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '034',
    name: 'Timekeeper',
    icon: '⏳',
    role: 'artillery',
    description: "Pair behind tanks to banish a deployed enemy in your lane for 10s (invulnerable), bypassing mega-tanks & carries. Weak vs swarms, stealth, divers, burst & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 200,
      health_current: 200,
      attack_damage: 40,
      attack_speed: 1.0,
      attack_range: 10,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 70,
      defense: 4
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 540,
      radius: 5,
      color: '#38bdf8',
      trailColor: '#bae6fd',
      particleColor: '#7dd3fc',
      symbol: '⏳',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));