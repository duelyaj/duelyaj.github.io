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
    globalScope.Unit_017_Ironbreaker = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getGlobalScope() {
    return (typeof globalThis !== 'undefined' && globalThis) ||
           (typeof window !== 'undefined' && window) ||
           (typeof self !== 'undefined' && self) ||
           (typeof global !== 'undefined' && global) ||
           null;
  }

  function resolveSubsystems(simulationState, contextOrOptions) {
    const g = getGlobalScope();
    const ctx = contextOrOptions && typeof contextOrOptions === 'object' ? contextOrOptions : null;
    const sim = simulationState && typeof simulationState === 'object' ? simulationState : null;

    function pick(name) {
      return (ctx && ctx[name]) ||
             (ctx && ctx.engines && ctx.engines[name]) ||
             (sim && sim.engines && sim.engines[name]) ||
             (sim && sim[name]) ||
             (g && g[name]) ||
             null;
    }

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineTargeting: pick('EngineTargeting'),
      EngineCombat: pick('EngineCombat'),
      EngineStatus: pick('EngineStatus'),
      EngineVFX: pick('EngineVFX')
    };
  }

  function unwrapEntity(EngineUnit, entity) {
    if (!entity) return entity;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (typeof entity.unit === 'object' && entity.unit !== null && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function isEntityInactive(EngineUnit, entity) {
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(entity);
    }
    return !entity || Boolean(entity.isDead || entity.despawned || entity.breached);
  }

  function isEntityAlive(EngineUnit, entity) {
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(entity);
    }
    return Boolean(entity && !entity.isDead && !entity.despawned && !entity.breached);
  }

  function isSameLaneHelper(EngineArena, unitA, unitB) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(unitA, unitB);
    }
    const laneA = String((unitA && unitA.lane) || '').trim().toLowerCase();
    const laneB = String((unitB && unitB.lane) || '').trim().toLowerCase();
    if (!laneA || !laneB) return true;
    const isLeftA = laneA.includes('left') || laneA === '1';
    const isLeftB = laneB.includes('left') || laneB === '1';
    const isRightA = laneA.includes('right') || laneA === '2';
    const isRightB = laneB.includes('right') || laneB === '2';
    if (isLeftA || isRightA || isLeftB || isRightB) {
      return isLeftA === isLeftB && isRightA === isRightB;
    }
    return laneA === laneB;
  }

  const abilityData = {
    armor_shatter: {
      id: 'armor_shatter',
      ability_name: 'Armor Shatter',
      ability_description: 'Deals 2.5x of attack damage to nearby same-lane enemies and permanently reduces their Defense by 15 and 50%.',
      cooldown: 3.5,
      castRange: 4,
      castDuration: 0.6, // 0.6-second wind-up cast delay
      castAnimation: 'full_rotation',
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'confirm',

      statusParams: {
        id: 'armor_shred',
        name: 'Armor Shred',
        type: 'debuff',
        isDebuff: true,
        duration: 999,
        isCrowdControl: false,
        tags: ['Debuff', 'StatModifier', 'ArmorShred'],
        modifiers: {
          defenseMult: 0.5
        }
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const { EngineArena, EngineUnit, EngineTargeting } = resolveSubsystems(simulationState, options);

        caster = unwrapEntity(EngineUnit, caster);
        target = unwrapEntity(EngineUnit, target);

        if (isEntityInactive(EngineUnit, caster)) return false;

        const rawUnits = (simulationState && (simulationState.units || simulationState.entities))
          ? (simulationState.units || simulationState.entities)
          : (target ? [target] : []);

        const sameLaneOnly = (mergedConfig && mergedConfig.sameLaneOnly !== undefined)
          ? Boolean(mergedConfig.sameLaneOnly)
          : true;

        const castRange = mergedConfig?.castRange ?? 2;
        const radiusPx = EngineArena && typeof EngineArena.getPixelRange === 'function'
          ? EngineArena.getPixelRange(castRange)
          : (castRange * 35);

        for (let i = 0; i < rawUnits.length; i++) {
          const u = unwrapEntity(EngineUnit, rawUnits[i]);
          if (!u || u === caster) continue;
          if (!isEntityAlive(EngineUnit, u)) continue;

          const isSameTeam = EngineArena && typeof EngineArena.isSameTeam === 'function'
            ? EngineArena.isSameTeam(caster, u)
            : (u.team === caster.team);
          if (isSameTeam) continue;

          if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function' && !(mergedConfig && mergedConfig.canTargetStealth) && !EngineTargeting.isTargetable(u, caster)) {
            continue;
          }

          if (sameLaneOnly && !isSameLaneHelper(EngineArena, caster, u)) {
            continue;
          }

          const enemyRadius = EngineArena && typeof EngineArena.getUnitRadius === 'function'
            ? EngineArena.getUnitRadius(u, 55)
            : ((u.model_config?.radius ?? u.radius ?? 55) * (u.model_config?.scale ?? u.scale ?? 1.0));

          const dist = EngineArena && typeof EngineArena.getDistance === 'function'
            ? EngineArena.getDistance(caster, u)
            : Math.hypot(u.x - caster.x, u.y - caster.y);

          if (dist <= (radiusPx + enemyRadius)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        context = context || {};

        const {
          EngineArena,
          EngineUnit,
          EngineTargeting,
          EngineCombat,
          EngineStatus,
          EngineVFX
        } = resolveSubsystems(simulationState, context);

        caster = unwrapEntity(EngineUnit, caster);
        target = unwrapEntity(EngineUnit, target);

        if (isEntityInactive(EngineUnit, caster)) {
          return { success: false, targetsHit: 0 };
        }

        // 1. Visual Banner
        const bannerConfig = {
          text: 'ARMOR SHATTER',
          icon: '⛏️',
          caster: caster,
          duration: 1.2
        };
        if (typeof context.createBanner === 'function') {
          context.createBanner(bannerConfig);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerConfig);
        }

        const castRange = mergedConfig?.castRange ?? 2;
        const radiusPx = EngineArena && typeof EngineArena.getPixelRange === 'function'
          ? EngineArena.getPixelRange(castRange)
          : (castRange * 35);

        // 2. Visual Telegraph
        const telegraphConfig = {
          shape: 'circle',
          x: caster.x,
          y: caster.y,
          radius: radiusPx,
          duration: 0.5,
          color: 'rgba(217, 119, 6, 0.8)',
          caster: caster
        };
        if (typeof context.createTelegraph === 'function') {
          context.createTelegraph(telegraphConfig);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphConfig);
        }

        // 3. Target Acquisition within AoE range in the same lane
        const rawUnits = (simulationState && (simulationState.units || simulationState.entities))
          ? (simulationState.units || simulationState.entities)
          : (target ? [target] : []);

        const sameLaneOnly = (mergedConfig && mergedConfig.sameLaneOnly !== undefined)
          ? Boolean(mergedConfig.sameLaneOnly)
          : true;

        const statusParams = (mergedConfig && mergedConfig.statusParams) || abilityData.armor_shatter.statusParams;

        let targetsHit = 0;
        const baseAtk = caster.main_stats?.attack_damage ?? caster.attack_damage ?? 48;
        const rawDamage = baseAtk * 2.5;

        for (let i = 0; i < rawUnits.length; i++) {
          const enemy = unwrapEntity(EngineUnit, rawUnits[i]);
          if (!enemy || enemy === caster) continue;
          if (!isEntityAlive(EngineUnit, enemy)) continue;

          const isSameTeam = EngineArena && typeof EngineArena.isSameTeam === 'function'
            ? EngineArena.isSameTeam(caster, enemy)
            : (enemy.team === caster.team);
          if (isSameTeam) continue;

          if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function' && !(mergedConfig && mergedConfig.canTargetStealth) && !EngineTargeting.isTargetable(enemy, caster)) {
            continue;
          }

          if (sameLaneOnly && !isSameLaneHelper(EngineArena, caster, enemy)) {
            continue;
          }

          const enemyRadius = EngineArena && typeof EngineArena.getUnitRadius === 'function'
            ? EngineArena.getUnitRadius(enemy, 55)
            : ((enemy.model_config?.radius ?? enemy.radius ?? 55) * (enemy.model_config?.scale ?? enemy.scale ?? 1.0));

          const dist = EngineArena && typeof EngineArena.getDistance === 'function'
            ? EngineArena.getDistance(caster, enemy)
            : Math.hypot(enemy.x - caster.x, enemy.y - caster.y);

          if (dist <= (radiusPx + enemyRadius)) {
            targetsHit++;

            // Apply AoE Physical Damage
            if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
              EngineCombat.calculateAndApplyDamage(caster, enemy, {
                baseDamageOverride: rawDamage,
                isPhysical: true
              }, simulationState);
            }

            // Apply Permanent Defense Shred Status Effect
            if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && statusParams) {
              EngineStatus.applyStatusEffect(enemy, statusParams, caster, simulationState);
            }

            // Permanent direct defense stat reductions on target's main_stats and root defense
            if (enemy.main_stats && typeof enemy.main_stats.defense === 'number') {
              enemy.main_stats.defense = Math.max(0, enemy.main_stats.defense - 15);
            }
            if (typeof enemy.defense === 'number') {
              enemy.defense = Math.max(0, enemy.defense - 15);
            }
            if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
              EngineUnit.syncStats(enemy);
            }
          }
        }

        return { success: true, targetsHit: targetsHit };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '017',
    name: 'Ironbreaker',
    icon: '⛏️',
    role: 'bruiser',
    description: "Cleaves swarms & permanently shreds heavy armor, shields & defense auras. Weak vs 1v2 lanes, burst duelists, slows & disarms.",
    castAnimation: 'full_rotation',

    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 400,
      health_current: 400,
      attack_damage: 35,
      attack_speed: 1.4,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 130,
      defense: 10
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS AND FUNCTIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));