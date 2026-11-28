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
    globalScope.Unit_002_Berserker = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    blood_rage: {
      id: 'blood_rage',
      ability_name: 'Blood Rage',
      ability_description: "Strikes an enemy for 100%–150% Physical Damage and grants +30%–100% Attack Speed and +20%–80% Lifesteal for 6.0s, scaling with missing HP.",
      cooldown: 7.0,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: true,
      soundEffect: 'berserker_rage',

      statusParams: {
        id: 'blood_rage_buff',
        name: 'Blood Rage',
        type: 'buff',
        isBuff: true,
        stackingMode: 'REFRESH',
        duration: 6.0,
        isCrowdControl: false,
        tags: ['Buff', 'Enrage']
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const unitEngine = options?.EngineUnit ||
                           options?.engines?.EngineUnit ||
                           simulationState?.engines?.EngineUnit ||
                           simulationState?.EngineUnit ||
                           (typeof EngineUnit !== 'undefined' ? EngineUnit : null);

        if (unitEngine && typeof unitEngine.isUnitInactive === 'function') {
          if (unitEngine.isUnitInactive(caster, simulationState)) {
            return false;
          }
        } else if (
          !caster ||
          caster.isDead ||
          caster.despawned ||
          caster.breached ||
          caster.hasReachedZone ||
          (caster.main_stats?.health_current ?? caster.health_current ?? 1) <= 0
        ) {
          return false;
        }
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const safeContext = context || {};
        const combatEngine = safeContext.EngineCombat ||
                             safeContext.engines?.EngineCombat ||
                             (typeof EngineCombat !== 'undefined' ? EngineCombat : null);
        const statusEngine = safeContext.EngineStatus ||
                             safeContext.engines?.EngineStatus ||
                             (typeof EngineStatus !== 'undefined' ? EngineStatus : null);
        const arenaEngine = safeContext.EngineArena ||
                            safeContext.engines?.EngineArena ||
                            (typeof EngineArena !== 'undefined' ? EngineArena : null);
        const unitEngine = safeContext.EngineUnit ||
                           safeContext.engines?.EngineUnit ||
                           (typeof EngineUnit !== 'undefined' ? EngineUnit : null);
        const targetingEngine = safeContext.EngineTargeting ||
                                safeContext.engines?.EngineTargeting ||
                                (typeof EngineTargeting !== 'undefined' ? EngineTargeting : null);

        // Safely resolve health metrics via EngineUnit with fallbacks
        const resolvedMaxHp = (unitEngine && typeof unitEngine.getHealthMax === 'function')
          ? unitEngine.getHealthMax(caster)
          : undefined;
        const maxHp = (typeof resolvedMaxHp === 'number' && resolvedMaxHp > 0)
          ? resolvedMaxHp
          : (caster.main_stats?.health_max ?? caster.health_max ?? 520);

        const resolvedCurrentHp = (unitEngine && typeof unitEngine.getHealthCurrent === 'function')
          ? unitEngine.getHealthCurrent(caster)
          : undefined;
        const hasExplicitHealth = resolvedMaxHp > 0 ||
                                  caster.main_stats?.health_current !== undefined ||
                                  caster.health_current !== undefined;
        const currentHp = (typeof resolvedCurrentHp === 'number' && Number.isFinite(resolvedCurrentHp) && hasExplicitHealth)
          ? resolvedCurrentHp
          : (caster.main_stats?.health_current ?? caster.health_current ?? maxHp);

        const missingHpRatio = maxHp > 0
          ? Math.min(1.0, Math.max(0.0, (maxHp - currentHp) / maxHp))
          : 0.0;

        // Calculate dynamic multipliers
        const bonusAttackSpeed = 1.0 + 0.30 + (missingHpRatio * 0.70);
        const bonusLifesteal = 0.20 + (missingHpRatio * 0.60);

        // Visual banner and telegraph notifications linked to caster
        if (typeof safeContext.createBanner === 'function') {
          safeContext.createBanner({
            text: 'BLOOD RAGE',
            icon: '🪓',
            caster: caster,
            duration: 1.5
          });
        }

        if (typeof safeContext.createTelegraph === 'function') {
          safeContext.createTelegraph({
            shape: 'circle',
            x: caster.x,
            y: caster.y,
            radius: 45,
            duration: 0.6,
            color: 'rgba(220, 38, 38, 0.5)',
            caster: caster
          });
        }

        // Apply dynamic status buff conforming to StatusEffectConfig
        if (statusEngine && typeof statusEngine.applyStatusEffect === 'function') {
          const baseStatusParams = mergedConfig?.statusParams || abilityData.blood_rage.statusParams;
          const dynamicStatusConfig = {
            ...baseStatusParams,
            modifiers: {
              ...(baseStatusParams.modifiers || {}),
              attack_speedMult: bonusAttackSpeed,
              lifesteal: bonusLifesteal
            }
          };
          statusEngine.applyStatusEffect(caster, dynamicStatusConfig, caster, simulationState);
        }

        // Validate target vitality and targetability before proximity check
        const isTargetAlive = (unitEngine && typeof unitEngine.isUnitAlive === 'function')
          ? unitEngine.isUnitAlive(target)
          : Boolean(target && !target.isDead && (target.main_stats?.health_current ?? target.health_current ?? 0) > 0);
        const isTargetValid = Boolean(target && target !== caster && isTargetAlive) &&
                              (!targetingEngine || typeof targetingEngine.isTargetable !== 'function' || targetingEngine.isTargetable(target, caster));

        if (isTargetValid) {
          const dist = (arenaEngine && typeof arenaEngine.getDistance === 'function')
            ? arenaEngine.getDistance(caster, target)
            : Math.hypot((target.x ?? 0) - (caster.x ?? 0), (target.y ?? 0) - (caster.y ?? 0));

          const attackRange = caster.main_stats?.attack_range || 1;
          const casterRadius = (arenaEngine && typeof arenaEngine.getUnitRadius === 'function')
            ? arenaEngine.getUnitRadius(caster)
            : (caster.radius ?? caster.model_config?.radius ?? 45);
          const targetRadius = (arenaEngine && typeof arenaEngine.getUnitRadius === 'function')
            ? arenaEngine.getUnitRadius(target)
            : (target.radius ?? target.model_config?.radius ?? 45);
          const pixelRange = (arenaEngine && typeof arenaEngine.getPixelRange === 'function')
            ? arenaEngine.getPixelRange(attackRange)
            : (attackRange * 35);
          const effectiveReach = Math.max(pixelRange + targetRadius, casterRadius + targetRadius + 10);

          if (dist <= effectiveReach) {
            if (combatEngine && typeof combatEngine.calculateAndApplyDamage === 'function') {
              const baseDamage = caster.main_stats?.attack_damage ?? caster.attack_damage ?? 45;
              const dynamicBonusDamage = baseDamage * (1.0 + (missingHpRatio * 0.50));

              combatEngine.calculateAndApplyDamage(caster, target, {
                baseDamageOverride: dynamicBonusDamage,
                isPhysical: true,
                lifestealRatio: bonusLifesteal
              }, simulationState);
            }
          }
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '002',
    name: 'Berserker',
    icon: '🪓',
    role: 'bruiser',
    description: "Deploy solo or front-row to pressure lanes and shred tanks, swarms, and fighters as missing HP boosts speed and lifesteal. Avoid 2v1s, burst, CC, slows, and disarm.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 520,
      health_current: 520,
      attack_damage: 45,
      attack_speed: 1.15,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 95,
      defense: 12
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE
    // Null for strictly melee units (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));