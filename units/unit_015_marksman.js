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
    globalScope.Unit_015_Marksman = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  function resolveSubsystems(simulationState, contextOrOptions) {
    const root = getGlobalScope();
    const ctx = (contextOrOptions && typeof contextOrOptions === 'object') ? contextOrOptions : {};
    const sim = (simulationState && typeof simulationState === 'object') ? simulationState : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};
    const simEngines = (sim.engines && typeof sim.engines === 'object') ? sim.engines : {};

    const abilitiesEngine =
      ctx.EngineAbilities ||
      ctxEngines.EngineAbilities ||
      simEngines.EngineAbilities ||
      sim.EngineAbilities ||
      root.EngineAbilities ||
      null;

    const resolvedMap =
      (abilitiesEngine && typeof abilitiesEngine.resolveEngineSubsystems === 'function')
        ? (abilitiesEngine.resolveEngineSubsystems(simulationState) || {})
        : {};

    function pick(subsystemName) {
      return (
        ctx[subsystemName] ||
        ctxEngines[subsystemName] ||
        resolvedMap[subsystemName] ||
        simEngines[subsystemName] ||
        sim[subsystemName] ||
        root[subsystemName] ||
        null
      );
    }

    return {
      EngineAbilities: abilitiesEngine,
      EngineArena: pick('EngineArena'),
      EngineTargeting: pick('EngineTargeting'),
      EngineUnit: pick('EngineUnit'),
      EngineCombat: pick('EngineCombat'),
      EngineProjectile: pick('EngineProjectile'),
      EngineVFX: pick('EngineVFX')
    };
  }

  function unwrapUnitEntity(entity, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity && typeof entity === 'object' && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) {
      return false;
    }
    const hp = unwrapped.main_stats?.health_current ?? unwrapped.health_current ?? 0;
    return typeof hp === 'number' && isFinite(hp) && hp > 0;
  }

  function getNormalizedTeam(unit, EngineArena) {
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      return EngineArena.getNormalizedTeam(unit);
    }
    if (!unit || typeof unit !== 'object') return '';
    const raw = unit.team !== undefined ? unit.team : (unit.side !== undefined ? unit.side : '');
    const t = String(raw || '').trim().toLowerCase();
    if (t === 'user' || t === 'player') return 'user';
    if (t === 'enemy' || t === 'ai') return 'enemy';
    return t;
  }

  function isSameTeam(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return EngineArena.isSameTeam(unitA, unitB);
    }
    const teamA = getNormalizedTeam(unitA, null);
    const teamB = getNormalizedTeam(unitB, null);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  function isSameLane(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(unitA, unitB);
    }
    if (!unitA || !unitB || typeof unitA !== 'object' || typeof unitB !== 'object') return true;
    const rawA = unitA.lane !== undefined ? unitA.lane : unitA.side;
    const rawB = unitB.lane !== undefined ? unitB.lane : unitB.side;
    const strA = rawA === undefined || rawA === null ? '' : String(rawA).trim().toLowerCase();
    const strB = rawB === undefined || rawB === null ? '' : String(rawB).trim().toLowerCase();
    const normA = (strA.includes('left') || strA === '1') ? 'left' : ((strA.includes('right') || strA === '2') ? 'right' : strA);
    const normB = (strB.includes('left') || strB === '1') ? 'left' : ((strB.includes('right') || strB === '2') ? 'right' : strB);
    if (!normA || !normB) return true;
    return normA === normB;
  }

  function getPixelRange(rangeGrid, EngineArena) {
    if (rangeGrid <= 15) {
      if (EngineArena && typeof EngineArena.getPixelRange === 'function') {
        return EngineArena.getPixelRange(rangeGrid);
      }
      return (typeof rangeGrid === 'number' && isFinite(rangeGrid) && rangeGrid > 0) ? rangeGrid * 35 : 0;
    }
    return rangeGrid;
  }

  function getUnitRadius(unit, EngineArena) {
    const defaultRadius = (EngineArena && typeof EngineArena.DEFAULT_UNIT_RADIUS === 'number')
      ? EngineArena.DEFAULT_UNIT_RADIUS
      : 55;
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(unit, defaultRadius);
    }
    if (!unit || typeof unit !== 'object') return defaultRadius;
    const baseRadius = unit.model_config?.radius ?? unit.radius ?? defaultRadius;
    const scale = unit.model_config?.scale ?? unit.scale ?? 1.0;
    return baseRadius * scale;
  }

  function getDistance(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(unitA, unitB);
    }
    const ax = (typeof unitA?.x === 'number' && isFinite(unitA.x)) ? unitA.x : 0;
    const ay = (typeof unitA?.y === 'number' && isFinite(unitA.y)) ? unitA.y : 0;
    const bx = (typeof unitB?.x === 'number' && isFinite(unitB.x)) ? unitB.x : 0;
    const by = (typeof unitB?.y === 'number' && isFinite(unitB.y)) ? unitB.y : 0;
    return Math.hypot(bx - ax, by - ay);
  }

  function isUntargetableOrInvulnerable(unit) {
    if (!unit || typeof unit !== 'object') return false;

    if (
      unit.isUntargetable ||
      unit.untargetable ||
      unit.isInvulnerable ||
      unit.invulnerable ||
      unit.main_stats?.isUntargetable ||
      unit.main_stats?.untargetable ||
      unit.main_stats?.isInvulnerable ||
      unit.main_stats?.invulnerable ||
      unit.stats?.isUntargetable ||
      unit.stats?.untargetable ||
      unit.stats?.isInvulnerable ||
      unit.stats?.invulnerable
    ) {
      return true;
    }

    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        if (typeof s.duration === 'number' && s.duration <= 0) continue;
        const statusId = String(s.id || '').toLowerCase();
        if (statusId === 'divine_shield' || statusId === 'invulnerable' || statusId === 'untargetable') {
          return true;
        }
        if (Array.isArray(s.tags)) {
          for (let t = 0; t < s.tags.length; t++) {
            const tag = String(s.tags[t] || '').toLowerCase();
            if (tag === 'invulnerable' || tag === 'untargetable' || tag === 'divineshield') {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  function isStealthedFallback(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (
      unit.isStealthed ||
      unit.stealth ||
      unit.main_stats?.isStealthed ||
      unit.main_stats?.stealth ||
      unit.stats?.isStealthed ||
      unit.stats?.stealth
    ) {
      return true;
    }
    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        if (typeof s.duration === 'number' && s.duration <= 0) continue;
        if (s.isStealthed === true) return true;
        const statusId = String(s.id || '').toLowerCase();
        if (statusId === 'stealth' || statusId === 'ghostly_form_stealth') return true;
        if (Array.isArray(s.tags)) {
          for (let t = 0; t < s.tags.length; t++) {
            if (String(s.tags[t] || '').toLowerCase() === 'stealth') {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function isUnitTaunting(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isTaunting || unit.isTaunt || unit.main_stats?.isTaunting || unit.main_stats?.isTaunt) {
      return true;
    }
    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        if (typeof s.duration === 'number' && s.duration <= 0) continue;
        if (s.isTaunting === true) return true;
        if (String(s.id || '').toLowerCase() === 'taunt') return true;
        if (Array.isArray(s.tags)) {
          for (let t = 0; t < s.tags.length; t++) {
            if (String(s.tags[t] || '').toLowerCase() === 'taunt') {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function isValidPrecisionShotTarget(caster, candidate, subsystems, mergedConfig) {
    if (!caster || !candidate || typeof candidate !== 'object') return false;

    const { EngineArena, EngineTargeting, EngineUnit } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    const unwrappedCandidate = unwrapUnitEntity(candidate, EngineUnit);

    if (!unwrappedCaster || !unwrappedCandidate || typeof unwrappedCandidate !== 'object') return false;
    if (unwrappedCandidate === unwrappedCaster || candidate === caster) return false;
    if (unwrappedCandidate.isDamageZone || unwrappedCandidate.isStageBreach || candidate.isDamageZone || candidate.isStageBreach) {
      return false;
    }

    const isUnitEntity = Boolean(
      unwrappedCandidate.id ||
      unwrappedCandidate.instanceId ||
      unwrappedCandidate.main_stats ||
      unwrappedCandidate.health_max !== undefined
    );
    if (!isUnitEntity) return false;

    if (!isUnitAlive(unwrappedCandidate, EngineUnit)) return false;

    const casterTeam = getNormalizedTeam(unwrappedCaster, EngineArena);
    const candidateTeam = getNormalizedTeam(unwrappedCandidate, EngineArena);
    if ((casterTeam !== 'user' && casterTeam !== 'enemy') || (candidateTeam !== 'user' && candidateTeam !== 'enemy')) {
      return false;
    }
    if (isSameTeam(unwrappedCaster, unwrappedCandidate, EngineArena)) return false;

    if (!isSameLane(unwrappedCaster, unwrappedCandidate, EngineArena)) return false;

    const canTargetStealth = Boolean(mergedConfig && (mergedConfig.canTargetStealth || mergedConfig.detectsStealth));
    if (!canTargetStealth) {
      if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
        if (!EngineTargeting.isTargetable(unwrappedCandidate, unwrappedCaster)) {
          return false;
        }
      } else if (isStealthedFallback(unwrappedCandidate) || isUntargetableOrInvulnerable(unwrappedCandidate)) {
        return false;
      }
    } else if (
      isUntargetableOrInvulnerable(unwrappedCandidate) ||
      (candidate !== unwrappedCandidate && isUntargetableOrInvulnerable(candidate))
    ) {
      return false;
    }

    const rangeGrid = (mergedConfig && typeof mergedConfig.castRange === 'number') ? mergedConfig.castRange : 12;
    const pixelRange = getPixelRange(rangeGrid, EngineArena);
    const targetRadius = getUnitRadius(unwrappedCandidate, EngineArena);

    return getDistance(unwrappedCaster, unwrappedCandidate, EngineArena) <= pixelRange + targetRadius;
  }

  const abilityData = {
    precision_shot: {
      id: 'precision_shot',
      ability_name: 'Precision Shot',
      ability_description: 'Fires a bolt at a same-lane enemy, dealing 1.5x of attack damage that ignores Defense.',
      cooldown: 2.0,
      castRange: 12,               // Grid units (7 * 35 = 245px)
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'ability_cast',

      projectileParams: {
        speed: 300,
        radius: 11.04,
        trailType: 'ribbon',
        hasRibbon: true,
        color: '#b91c1c',
        trailColor: '#560707',
        ribbonColor: '#dc2626',
        particleColor: '#fab7b7',
        ribbonWidth: 30,
        ribbonLength: 80,
        symbol: '🎯',
        profile: 'linear',
        behavior: 'direct'
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(simulationState, options);
        if (!isUnitAlive(caster, subsystems.EngineUnit)) return false;

        const cfg = mergedConfig || this;

        if (target && isValidPrecisionShotTarget(caster, target, subsystems, cfg)) {
          return true;
        }

        const units = (simulationState && (simulationState.entities || simulationState.units)) || [];
        for (let i = 0; i < units.length; i++) {
          if (isValidPrecisionShotTarget(caster, units[i], subsystems, cfg)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const cfg = mergedConfig || this;
        const subsystems = resolveSubsystems(simulationState, ctx);
        const {
          EngineArena,
          EngineTargeting,
          EngineUnit,
          EngineCombat,
          EngineProjectile,
          EngineVFX
        } = subsystems;

        if (!isUnitAlive(caster, EngineUnit)) {
          return { success: false, reason: 'NO_VALID_TARGET' };
        }

        const canTargetStealth = Boolean(cfg && (cfg.canTargetStealth || cfg.detectsStealth));

        if (!canTargetStealth && EngineTargeting && typeof EngineTargeting.clearStaleTargetReferences === 'function') {
          EngineTargeting.clearStaleTargetReferences(caster);
        }

        // 1. Select strictly ONE deployed opposing unit in the same lane and within castRange
        let selectedTarget = null;
        if (target && isValidPrecisionShotTarget(caster, target, subsystems, cfg)) {
          selectedTarget = unwrapUnitEntity(target, EngineUnit);
        } else {
          const lockedCandidates = [caster.activeTarget, caster.target, caster.currentTarget];
          for (let i = 0; i < lockedCandidates.length; i++) {
            const locked = lockedCandidates[i];
            if (locked && isValidPrecisionShotTarget(caster, locked, subsystems, cfg)) {
              selectedTarget = unwrapUnitEntity(locked, EngineUnit);
              break;
            }
          }
        }

        if (!selectedTarget) {
          if (EngineTargeting && typeof EngineTargeting.findLaneTarget === 'function') {
            const arenaWidth = simulationState?.arenaWidth ?? simulationState?.arena?.width ?? EngineArena?.VIRTUAL_BOUNDS?.WIDTH ?? 1000;
            const arenaHeight = simulationState?.arenaHeight ?? simulationState?.arena?.height ?? EngineArena?.VIRTUAL_BOUNDS?.HEIGHT ?? 1250;
            const laneCandidate = EngineTargeting.findLaneTarget(caster, simulationState, arenaWidth, arenaHeight, target);
            if (laneCandidate && isValidPrecisionShotTarget(caster, laneCandidate, subsystems, cfg)) {
              selectedTarget = unwrapUnitEntity(laneCandidate, EngineUnit);
            }
          }
        }

        if (!selectedTarget) {
          const units = (simulationState && (simulationState.entities || simulationState.units)) || [];
          const validCandidates = [];
          for (let i = 0; i < units.length; i++) {
            if (isValidPrecisionShotTarget(caster, units[i], subsystems, cfg)) {
              validCandidates.push(unwrapUnitEntity(units[i], EngineUnit));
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

        if (!selectedTarget || !isValidPrecisionShotTarget(caster, selectedTarget, subsystems, cfg)) {
          return { success: false, reason: 'NO_VALID_TARGET' };
        }

        // 2. Visual Banner Notification
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner({
            text: 'PRECISION SHOT',
            icon: '🎯',
            caster: caster,
            duration: 1.2
          });
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, {
            text: 'PRECISION SHOT',
            icon: '🎯',
            caster: caster,
            duration: 1.2
          });
        }

        // 3. Safe Stat Access
        const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
        const rawDamage = (unwrappedCaster.main_stats?.attack_damage ?? unwrappedCaster.attack_damage ?? 55) * 1.5;

        // 4. Fire strictly ONE projectile at the selected target, ignoring target defenses on impact
        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          EngineProjectile.spawnProjectile(caster, selectedTarget, {
            ...(cfg.projectileParams || {}),
            onImpact: function (hitTarget, state) {
              const finalTarget = hitTarget || selectedTarget;
              const simState = state || simulationState;
              if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                EngineCombat.calculateAndApplyDamage(caster, finalTarget, {
                  baseDamageOverride: rawDamage,
                  isPhysical: true,
                  ignoreDefense: true,
                  cannotCrit: true
                }, simState);
              }
            }
          }, simulationState);
        } else if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
          EngineCombat.calculateAndApplyDamage(caster, selectedTarget, {
            baseDamageOverride: rawDamage,
            isPhysical: true,
            ignoreDefense: true,
            cannotCrit: true
          }, simulationState);
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '015',
    name: 'Marksman',
    icon: '🎯',
    role: 'artillery',
    description: "Pair behind tanks to burst high-armor foes from 12 tiles with defense-ignoring Precision Shot crits. Weak vs divers, swarms, damage redirect & stealth.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 180,
      health_current: 180,
      attack_damage: 55,
      attack_speed: 0.95,          // Basic attacks per second
      attack_range: 12,             // Grid units (6 * 35 = 210px)
      attack_target_count: 1,      // Single-target focused
      attack_target_allowed: 'anything',
      movespeed: 75,               // Base velocity in px/sec
      defense: 5                   // Fragile defense rating
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 550,
      radius: 5,
      color: '#dc2626',
      trailColor: '#fca5a5',
      particleColor: '#ef4444',
      symbol: '🎯',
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