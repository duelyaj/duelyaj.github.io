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
    globalScope.Unit_030_Rifleman = unitModule;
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
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState)
    };
  }

  function isUnitAlive(unit, EngineUnitRef) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return false;
    if (EngineUnitRef && typeof EngineUnitRef.isUnitAlive === 'function') {
      return Boolean(EngineUnitRef.isUnitAlive(unit));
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

  function isUnitInactive(unit, simulationState, EngineUnitRef) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return true;
    if (EngineUnitRef && typeof EngineUnitRef.isUnitInactive === 'function') {
      return Boolean(EngineUnitRef.isUnitInactive(unit, simulationState));
    }
    return !isUnitAlive(unit, EngineUnitRef);
  }

  function setPiercingBarrageState(caster, active) {
    if (!caster || typeof caster !== 'object') return;
    const enabled = Boolean(active);
    caster.ignoreDefense = enabled;
    caster.ignoreDefenses = enabled;
    caster._piercingBarrageActive = enabled;
    if (caster.main_stats && typeof caster.main_stats === 'object') {
      caster.main_stats.ignoreDefense = enabled;
      caster.main_stats.ignoreDefenses = enabled;
    }
    if (caster.unit && typeof caster.unit === 'object') {
      caster.unit.ignoreDefense = enabled;
      caster.unit.ignoreDefenses = enabled;
      caster.unit._piercingBarrageActive = enabled;
      if (caster.unit.main_stats && typeof caster.unit.main_stats === 'object') {
        caster.unit.main_stats.ignoreDefense = enabled;
        caster.unit.main_stats.ignoreDefenses = enabled;
      }
    }
  }

  const abilityData = {
    piercing_barrage: {
      id: 'piercing_barrage',
      ability_name: 'Piercing Barrage',
      ability_description: 'Each attack ignores defense stats.',
      type: 'passive',
      isPassive: true,
      condition: 'always-on',
      isPhysical: true,
      cooldown: 0,
      castRange: 0,
      sameLaneOnly: true,
      soundEffect: null,

      canCast: function (caster, target, simulationState, options) {
        const { EngineUnit } = resolveSubsystems(options, simulationState);
        return Boolean(caster && !isUnitInactive(caster, simulationState, EngineUnit));
      },

      onActivate: function (caster, simulationState, passiveState, mergedConfig, executionContext) {
        const { EngineUnit } = resolveSubsystems(executionContext, simulationState);
        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return null;
        }
        setPiercingBarrageState(caster, true);
        return null;
      },

      execute: function (caster, target, simulationState, context) {
        const { EngineUnit } = resolveSubsystems(context, simulationState);
        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return { success: false };
        }
        setPiercingBarrageState(caster, true);
        return { success: true };
      },

      onDeactivate: function (caster) {
        setPiercingBarrageState(caster, false);
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '030',
    name: 'Rifleman',
    icon: '🔫',
    role: 'artillery',
    description: "Anchor back row behind tanks to fire rapid, defense-ignoring shots across the whole lane, melting tanks & unguarded zones. Weak vs divers, stealth, swarms & burst.",
    
    // -------------------------------------------------------------------------
    // 2. IMMOBILITY & DEFENSE-PIERCING FLAGS
    // -------------------------------------------------------------------------
    canMove: false,
    isStationary: true,
    ignoreDefense: true,
    ignoreDefenses: true,

    // -------------------------------------------------------------------------
    // 3. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    // attack_range: 42 grid units * 35 px/grid = 1470 px (covers entire 1000x1250 lane
    // including opposing player damage zones at y = 40 / y = 1210 from any slot).
    main_stats: {
      health_max: 150,
      health_current: 150,
      attack_damage: 20,
      attack_speed: 2.5,
      attack_range: 42,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 0,
      baseMovespeed: 0,
      defense: 0,
      canMove: false,
      isStationary: true,
      ignoreDefense: true,
      ignoreDefenses: true
    },

    // -------------------------------------------------------------------------
    // 4. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 950,
      radius: 4,
      size: 8,
      color: '#f59e0b',
      trailColor: '#fde047',
      particleColor: '#fbbf24',
      symbol: '🔸',
      hasRibbon: true,
      ribbonColor: '#f59e0b',
      ribbonWidth: 4,
      ribbonLength: 8,
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct',
      ignoreDefense: true,
      ignoreDefenses: true,

      onImpact: function (hitUnit, impactState) {
        const proj = this || {};
        // Stage-breach / damage-zone projectiles are resolved directly by EngineProjectile.resolveImpact
        if (!hitUnit || proj.isStageBreach || proj.isDamageZoneTarget) {
          return;
        }

        const activeState = impactState || null;
        const { EngineCombat, EngineUnit } = resolveSubsystems(null, activeState);

        if (!isUnitAlive(hitUnit, EngineUnit)) {
          return;
        }

        const sourceUnit = proj.source || null;
        const damageAmount = (typeof proj.damage === 'number' && Number.isFinite(proj.damage))
          ? proj.damage
          : (sourceUnit && sourceUnit.main_stats && typeof sourceUnit.main_stats.attack_damage === 'number'
              ? sourceUnit.main_stats.attack_damage
              : (sourceUnit && typeof sourceUnit.attack_damage === 'number' ? sourceUnit.attack_damage : 24));

        const ignoreDef = sourceUnit
          ? (sourceUnit._piercingBarrageActive !== false &&
             (sourceUnit.ignoreDefense !== false || sourceUnit.ignoreDefenses !== false))
          : true;

        if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
          EngineCombat.calculateAndApplyDamage(sourceUnit, hitUnit, {
            baseDamageOverride: damageAmount,
            isPhysical: true,
            ignoreDefense: ignoreDef,
            ignoreDefenses: ignoreDef
          }, activeState);
        } else {
          // Fallback defense-ignoring direct HP deduction when EngineCombat is unavailable
          const curHp = (hitUnit.main_stats && typeof hitUnit.main_stats.health_current === 'number')
            ? hitUnit.main_stats.health_current
            : (typeof hitUnit.health_current === 'number' ? hitUnit.health_current : 0);
          const damageMult = (hitUnit.damageTakenMult !== undefined && Number.isFinite(hitUnit.damageTakenMult))
            ? (ignoreDef ? Math.max(1.0, hitUnit.damageTakenMult) : hitUnit.damageTakenMult)
            : 1.0;
          const finalDamage = Math.max(0, damageAmount * damageMult);
          const newHp = Math.max(0, curHp - finalDamage);

          if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
            EngineUnit.syncHealth(hitUnit, newHp);
          } else {
            if (hitUnit.main_stats) hitUnit.main_stats.health_current = newHp;
            hitUnit.health_current = newHp;
            if (newHp <= 0) {
              hitUnit.isDead = true;
              if (hitUnit.main_stats) hitUnit.main_stats.isDead = true;
            }
          }
        }
      }
    },

    // -------------------------------------------------------------------------
    // 5. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));