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
    globalScope.Unit_003_Ranger = unitModule;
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
      EngineCombat: resolveSubsystem('EngineCombat', contextOrOptions, simulationState),
      EngineProjectile: resolveSubsystem('EngineProjectile', contextOrOptions, simulationState),
      EngineArena: resolveSubsystem('EngineArena', contextOrOptions, simulationState),
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineTargeting: resolveSubsystem('EngineTargeting', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState)
    };
  }

  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
      return false;
    }
    const hp = (unit.main_stats && typeof unit.main_stats.health_current === 'number')
      ? unit.main_stats.health_current
      : unit.health_current;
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

  function isSameTeam(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(unitA, unitB));
    }
    const extractTeam = function (u) {
      const raw = u.team !== undefined ? u.team : u.side;
      if (raw === null || raw === undefined) return '';
      const str = String(raw).toLowerCase().trim();
      if (str === 'player' || str === 'user') return 'user';
      if (str === 'ai' || str === 'enemy') return 'enemy';
      return str;
    };
    const teamA = extractTeam(unitA);
    const teamB = extractTeam(unitB);
    if (!teamA || !teamB) return unitA.team === unitB.team;
    return teamA === teamB;
  }

  function isSameLane(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return Boolean(EngineArena.isSameLane(unitA, unitB));
    }
    const extractLane = function (u) {
      const raw = u.lane !== undefined ? u.lane : (typeof u.position === 'string' ? u.position : '');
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
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(candidate, caster));
    }
    if (
      candidate.isStealthed ||
      candidate.stealth ||
      candidate.isUntargetable ||
      candidate.untargetable ||
      candidate.isInvulnerable ||
      candidate.invulnerable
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

  const abilityData = {
    longshot_volley: {
      id: 'longshot_volley',
      ability_name: 'Longshot Volley',
      ability_description: "Fires 1 arrow at every enemy unit in the same lane, each dealing 80% of attack damage.",
      cooldown: 3.5,
      castRange: 15,
      arrowsPerTarget: 1,
      damageMultiplier: 0.80,
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'volley_fire',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const {
          EngineArena,
          EngineUnit,
          EngineTargeting
        } = resolveSubsystems(options, simulationState);

        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return false;
        }

        const config = mergedConfig || {};
        const isSameLaneOnly = config.sameLaneOnly !== undefined
          ? Boolean(config.sameLaneOnly)
          : (this.sameLaneOnly !== undefined ? Boolean(this.sameLaneOnly) : true);
        const rawCastRange = config.castRange !== undefined ? config.castRange : this.castRange;
        const castRange = (typeof rawCastRange === 'number' && Number.isFinite(rawCastRange)) ? rawCastRange : 15;
        const maxReachPx = getMaxReachPx(castRange, EngineArena);

        const isValidCandidate = function (candidate) {
          if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || candidate === caster) {
            return false;
          }
          if (!isUnitAlive(candidate, EngineUnit)) {
            return false;
          }
          if (isSameTeam(caster, candidate, EngineArena)) {
            return false;
          }
          if (!isTargetable(candidate, caster, EngineTargeting)) {
            return false;
          }
          if (isSameLaneOnly && !isSameLane(caster, candidate, EngineArena)) {
            return false;
          }
          if (maxReachPx > 0) {
            const dist = getDistance(caster, candidate, EngineArena);
            const targetRadius = getUnitRadius(candidate, EngineArena);
            if (dist > maxReachPx + targetRadius) {
              return false;
            }
          }
          return true;
        };

        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        for (let i = 0; i < allUnits.length; i++) {
          if (isValidCandidate(allUnits[i])) {
            return true;
          }
        }

        if (target && typeof target === 'object' && !Array.isArray(target) && isValidCandidate(target)) {
          return true;
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const {
          EngineCombat,
          EngineProjectile,
          EngineArena,
          EngineUnit,
          EngineTargeting,
          EngineVFX
        } = resolveSubsystems(context, simulationState);

        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return { success: false };
        }

        const config = mergedConfig || {};
        const isSameLaneOnly = config.sameLaneOnly !== undefined
          ? Boolean(config.sameLaneOnly)
          : (this.sameLaneOnly !== undefined ? Boolean(this.sameLaneOnly) : true);
        const rawCastRange = config.castRange !== undefined ? config.castRange : this.castRange;
        const castRange = (typeof rawCastRange === 'number' && Number.isFinite(rawCastRange)) ? rawCastRange : 15;
        const rawArrowsPerTarget = config.arrowsPerTarget !== undefined
          ? config.arrowsPerTarget
          : (this.arrowsPerTarget !== undefined ? this.arrowsPerTarget : 1);
        const arrowsPerTarget = Math.max(1, Math.floor(Number(rawArrowsPerTarget) || 1));
        const damageMultiplier = (typeof config.damageMultiplier === 'number' && Number.isFinite(config.damageMultiplier))
          ? config.damageMultiplier
          : 0.80;
        const telegraphRadius = (typeof config.telegraphRadius === 'number' && Number.isFinite(config.telegraphRadius))
          ? config.telegraphRadius
          : 65;

        const maxReachPx = getMaxReachPx(castRange, EngineArena);

        const isValidEnemyUnit = function (candidate) {
          if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || candidate === caster) {
            return false;
          }
          if (!isUnitAlive(candidate, EngineUnit)) {
            return false;
          }
          if (isSameTeam(caster, candidate, EngineArena)) {
            return false;
          }
          if (!isTargetable(candidate, caster, EngineTargeting)) {
            return false;
          }
          if (isSameLaneOnly && !isSameLane(caster, candidate, EngineArena)) {
            return false;
          }
          if (maxReachPx > 0) {
            const dist = getDistance(caster, candidate, EngineArena);
            const targetRadius = getUnitRadius(candidate, EngineArena);
            if (dist > maxReachPx + targetRadius) {
              return false;
            }
          }
          return true;
        };

        // 1. Gather all valid enemy units in the same lane (within cast range)
        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        const enemyTargets = [];
        const seenRefs = new Set();
        const seenIds = new Set();

        const getCanonicalId = function (u) {
          if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
            return EngineUnit.getUnitId(u);
          }
          if (u && typeof u === 'object') {
            if (u.instanceId !== undefined && u.instanceId !== null) return u.instanceId;
            if (u.id !== undefined && u.id !== null) return u.id;
            if (u.unit && typeof u.unit === 'object') {
              if (u.unit.instanceId !== undefined && u.unit.instanceId !== null) return u.unit.instanceId;
              if (u.unit.id !== undefined && u.unit.id !== null) return u.unit.id;
            }
          }
          return null;
        };

        const addUniqueEnemyTarget = function (candidate) {
          if (!isValidEnemyUnit(candidate)) {
            return;
          }
          if (seenRefs.has(candidate)) {
            return;
          }
          const cid = getCanonicalId(candidate);
          if (cid !== null && cid !== undefined) {
            const key = String(cid);
            if (seenIds.has(key)) {
              return;
            }
            seenIds.add(key);
          }
          seenRefs.add(candidate);
          enemyTargets.push(candidate);
        };

        for (let i = 0; i < allUnits.length; i++) {
          addUniqueEnemyTarget(allUnits[i]);
        }

        // Also include direct single enemy unit `target` if valid and not already collected
        if (target && typeof target === 'object' && !Array.isArray(target)) {
          addUniqueEnemyTarget(target);
        }

        // Sort by distance (descending) so the primary visual telegraph anchors onto the deepest backline enemy
        enemyTargets.sort(function (a, b) {
          return getDistance(caster, b, EngineArena) - getDistance(caster, a, EngineArena);
        });

        // Validate fallback coordinate tuple when enemyTargets is empty
        let fallbackTarget = null;
        if (
          enemyTargets.length === 0 &&
          Array.isArray(target) &&
          target.length >= 2 &&
          typeof target[0] === 'number' &&
          Number.isFinite(target[0]) &&
          typeof target[1] === 'number' &&
          Number.isFinite(target[1])
        ) {
          if (isSameLaneOnly && EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
            const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
              (EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
              1000;
            const casterLane = EngineArena.getStandardizedLane(caster, arenaWidth);
            const targetLane = EngineArena.getStandardizedLane({ x: target[0], y: target[1] }, arenaWidth);
            if (casterLane === targetLane) {
              fallbackTarget = target;
            }
          } else {
            fallbackTarget = target;
          }
        }

        const primaryTarget = enemyTargets[0] || fallbackTarget;
        if (!primaryTarget) {
          return { success: false };
        }

        // 2. Visual Banner
        const bannerParams = {
          text: 'LONGSHOT VOLLEY',
          abilityName: 'Longshot Volley',
          icon: caster.icon || '🏹',
          caster: caster,
          duration: 1.2
        };
        if (context && typeof context.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // Target coordinate parsing for telegraph
        let targetX = 0;
        let targetY = 0;
        if (Array.isArray(primaryTarget)) {
          targetX = primaryTarget[0];
          targetY = primaryTarget[1];
        } else if (primaryTarget && typeof primaryTarget === 'object') {
          targetX = typeof primaryTarget.x === 'number'
            ? primaryTarget.x
            : (primaryTarget.position && typeof primaryTarget.position.x === 'number' ? primaryTarget.position.x : 0);
          targetY = typeof primaryTarget.y === 'number'
            ? primaryTarget.y
            : (primaryTarget.position && typeof primaryTarget.position.y === 'number' ? primaryTarget.position.y : 0);
        }

        // 3. Telegraph Target Zone
        const telegraphParams = {
          shape: 'circle',
          x: targetX,
          y: targetY,
          radius: telegraphRadius,
          duration: 0.8,
          color: 'rgba(132, 204, 22, 0.35)',
          strokeColor: '#84cc16',
          caster: caster,
          target: Array.isArray(primaryTarget) ? null : primaryTarget
        };
        if (context && typeof context.createTelegraph === 'function') {
          context.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        // 4. Dispatch Arrow Volley (1 arrow per valid enemy unit in the lane)
        const baseDamage = (caster.main_stats && typeof caster.main_stats.attack_damage === 'number')
          ? caster.main_stats.attack_damage
          : (typeof caster.attack_damage === 'number' ? caster.attack_damage : 52);
        const damagePerArrow = baseDamage * damageMultiplier;

        const dispatchArrow = function (targetObj, isCoordTarget, speedOffsetIndex) {
          if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
            EngineProjectile.spawnProjectile(caster, targetObj, {
              damage: damagePerArrow,
              speed: 600 + (speedOffsetIndex * 40),
              radius: 10,
              size: 12,
              color: '#bef264',
              trailColor: '#84cc16',
              particleColor: '#a3e635',
              symbol: '🏹',
              sfxKey: 'ranged_attack',
              soundEffect: 'ranged_attack',
              profile: 'lobbed',
              maxHeight: 90,
              behavior: 'direct',
              onImpact: function (hitUnit, impactState) {
                const activeState = impactState || simulationState;
                const alive = EngineUnit && typeof EngineUnit.isUnitAlive === 'function'
                  ? EngineUnit.isUnitAlive(hitUnit)
                  : isUnitAlive(hitUnit, null);
                if (
                  alive &&
                  EngineCombat &&
                  typeof EngineCombat.calculateAndApplyDamage === 'function'
                ) {
                  EngineCombat.calculateAndApplyDamage(caster, hitUnit, {
                    baseDamageOverride: damagePerArrow,
                    isPhysical: true
                  }, activeState);
                }
              }
            }, simulationState);
          } else if (
            !isCoordTarget &&
            EngineCombat &&
            typeof EngineCombat.calculateAndApplyDamage === 'function' &&
            isUnitAlive(targetObj, EngineUnit) &&
            !isSameTeam(caster, targetObj, EngineArena) &&
            isTargetable(targetObj, caster, EngineTargeting)
          ) {
            EngineCombat.calculateAndApplyDamage(caster, targetObj, {
              baseDamageOverride: damagePerArrow,
              isPhysical: true
            }, simulationState);
          }
        };

        if (enemyTargets.length > 0) {
          let shotIndex = 0;
          for (let idx = 0; idx < enemyTargets.length; idx++) {
            const enemyUnit = enemyTargets[idx];
            for (let a = 0; a < arrowsPerTarget; a++) {
              dispatchArrow(enemyUnit, false, shotIndex);
              shotIndex++;
            }
          }
        } else if (fallbackTarget) {
          dispatchArrow({ x: fallbackTarget[0], y: fallbackTarget[1] }, true, 0);
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '003',
    name: 'Ranger',
    icon: '🏹',
    role: 'artillery',
    description: "Pair in back row behind a frontliner to snipe enemy artillery and clone summoners with long-range volleys. Avoid front/solo slots, divers, stealth, swarms, and burst.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 280,
      health_current: 280,
      attack_damage: 40,
      attack_speed: 1.1,
      attack_range: 8,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 75,
      defense: 6
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 550,
      radius: 4,
      color: '#84cc16',
      trailColor: '#a3e635',
      particleColor: '#4ade80',
      symbol: '🏹',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));