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
    globalScope.Unit_005_Sentinel = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    stone_guardian: {
      id: 'stone_guardian',
      ability_name: 'Stone Guardian',
      ability_description: 'Grants self 2.0x Defense and Taunts all same-lane enemies for 3.0s.',
      targetType: 'self',
      cooldown: 5.0,
      castRange: 0,
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'confirm',

      statusParams: {
        id: 'stone_guardian_taunt',
        ccType: 'taunt',
        duration: 3.0,
        isCrowdControl: true,
        tags: ['Debuff', 'CrowdControl']
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const unitEngine =
          options?.EngineUnit ||
          options?.engines?.EngineUnit ||
          simulationState?.engines?.EngineUnit ||
          (typeof EngineUnit !== 'undefined' ? EngineUnit : null);

        if (unitEngine && typeof unitEngine.isUnitInactive === 'function') {
          return !unitEngine.isUnitInactive(caster);
        }

        if (!caster) return false;

        const unwrapped =
          caster.unit && typeof caster.unit === 'object' && !Array.isArray(caster.unit)
            ? caster.unit
            : caster;

        if (
          caster.isDead ||
          caster.despawned ||
          caster.breached ||
          caster.hasReachedZone ||
          unwrapped.isDead ||
          unwrapped.despawned ||
          unwrapped.breached ||
          unwrapped.hasReachedZone
        ) {
          return false;
        }

        const curHp =
          unwrapped.main_stats?.health_current ??
          unwrapped.health_current ??
          unwrapped.stats?.health_current ??
          caster.main_stats?.health_current ??
          caster.health_current ??
          caster.stats?.health_current ??
          0;

        if (typeof curHp !== 'number' || !isFinite(curHp) || curHp <= 0) return false;
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const cfg = mergedConfig || {};

        if (!caster) {
          return { success: false, tauntedTargets: 0 };
        }

        const EngineArena = ctx.EngineArena;
        const EngineStatus = ctx.EngineStatus;
        const EngineTargeting = ctx.EngineTargeting;
        const EngineUnit = ctx.EngineUnit;

        const duration = cfg.statusParams?.duration ?? 3.0;

        // 1. Trigger Visual Banner & Full-Lane Rectangular Corridor Telegraph
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner({
            text: 'STONE GUARDIAN',
            icon: '🗿',
            caster: caster,
            duration: 1.5
          });
        }

        if (typeof ctx.createTelegraph === 'function') {
          ctx.createTelegraph({
            shape: 'rectangle',
            caster: caster,
            coverage: 'caster_lane',
            duration: 0.8,
            color: 'rgba(120, 113, 108, 0.5)'
          });
        }

        // 2. Apply Self Defense Buff (+100% Defense for 3s) and Register Caster Taunt Buff
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          const defenseBuff = {
            id: 'stone_guardian_defense_buff',
            name: 'Stone Guardian',
            type: 'buff',
            isBuff: true,
            stackingMode: 'REFRESH',
            duration: duration,
            isCrowdControl: false,
            tags: ['Buff', 'Defense'],
            modifiers: {
              defenseMult: 2.0
            }
          };
          EngineStatus.applyStatusEffect(caster, defenseBuff, caster, simulationState);

          const casterTauntBuff = {
            id: 'stone_guardian_taunt_aura',
            name: 'Stone Guardian Taunt',
            type: 'buff',
            isBuff: true,
            stackingMode: 'REFRESH',
            duration: duration,
            isCrowdControl: false,
            isTaunting: true,
            tags: ['Buff', 'Taunt']
          };
          EngineStatus.applyStatusEffect(caster, casterTauntBuff, caster, simulationState);
        }

        // Helper: Team comparison via EngineArena with normalized fallback
        const isSameTeam = function (entityA, entityB) {
          if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
            return EngineArena.isSameTeam(entityA, entityB);
          }
          const extractNormTeam = function (ent) {
            if (!ent) return '';
            const raw =
              typeof ent === 'string'
                ? ent
                : ent.team ?? ent.side ?? ent.unit?.team ?? ent.unit?.side ?? '';
            const norm = String(raw).trim().toLowerCase();
            if (norm === 'user' || norm === 'player') return 'user';
            if (norm === 'enemy' || norm === 'ai') return 'enemy';
            return norm;
          };
          const teamA = extractNormTeam(entityA);
          const teamB = extractNormTeam(entityB);
          return teamA !== '' && teamA === teamB;
        };

        // Helper: Lane comparison via EngineArena with normalized fallback
        const isSameLane = function (entityA, entityB) {
          if (EngineArena && typeof EngineArena.isSameLane === 'function') {
            return EngineArena.isSameLane(entityA, entityB);
          }
          const extractNormLane = function (ent) {
            if (!ent) return '';
            const raw =
              typeof ent === 'string' || typeof ent === 'number'
                ? ent
                : ent.lane ??
                  (typeof ent.position === 'string' ? ent.position : undefined) ??
                  ent.unit?.lane ??
                  (typeof ent.unit?.position === 'string' ? ent.unit.position : undefined) ??
                  '';
            const norm = String(raw).trim().toLowerCase();
            if (!norm) return '';
            if (norm.includes('left') || norm === '1') return 'left';
            if (norm.includes('right') || norm === '2') return 'right';
            return '';
          };
          const laneA = extractNormLane(entityA);
          const laneB = extractNormLane(entityB);
          if (!laneA || !laneB) return true;
          return laneA === laneB;
        };

        const unwrappedCaster =
          EngineUnit && typeof EngineUnit.unwrapUnit === 'function'
            ? EngineUnit.unwrapUnit(caster)
            : caster.unit && typeof caster.unit === 'object' && !Array.isArray(caster.unit)
              ? caster.unit
              : caster;

        // 3. Global Lane Taunt: Taunt ALL valid enemy units in the same lane regardless of distance for 3s
        const rawEntities = simulationState?.entities || simulationState?.units || [];
        let tauntedCount = 0;

        for (let i = 0; i < rawEntities.length; i++) {
          const rawUnit = rawEntities[i];
          if (!rawUnit) continue;

          if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
            if (EngineUnit.isUnitInactive(rawUnit)) continue;
          } else {
            const innerUnit =
              rawUnit.unit && typeof rawUnit.unit === 'object' && !Array.isArray(rawUnit.unit)
                ? rawUnit.unit
                : rawUnit;
            if (
              rawUnit.isDead ||
              rawUnit.despawned ||
              rawUnit.breached ||
              rawUnit.hasReachedZone ||
              innerUnit.isDead ||
              innerUnit.despawned ||
              innerUnit.breached ||
              innerUnit.hasReachedZone
            ) {
              continue;
            }
            const unitHp =
              innerUnit.main_stats?.health_current ??
              innerUnit.health_current ??
              innerUnit.stats?.health_current ??
              rawUnit.main_stats?.health_current ??
              rawUnit.health_current ??
              rawUnit.stats?.health_current ??
              0;
            if (typeof unitHp !== 'number' || !isFinite(unitHp) || unitHp <= 0) continue;
          }

          const unit =
            EngineUnit && typeof EngineUnit.unwrapUnit === 'function'
              ? EngineUnit.unwrapUnit(rawUnit)
              : rawUnit.unit && typeof rawUnit.unit === 'object' && !Array.isArray(rawUnit.unit)
                ? rawUnit.unit
                : rawUnit;

          if (!unit || unit === unwrappedCaster || rawUnit === caster) continue;
          if (isSameTeam(caster, unit)) continue;
          if (cfg.sameLaneOnly && !isSameLane(caster, unit)) continue;

          if (
            EngineTargeting &&
            typeof EngineTargeting.isTargetable === 'function' &&
            !cfg.canTargetStealth &&
            !EngineTargeting.isTargetable(unit, caster)
          ) {
            continue;
          }

          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
            const tauntEffect = {
              id: cfg.statusParams?.id || 'stone_guardian_taunt',
              name: 'Taunted',
              type: 'debuff',
              isDebuff: true,
              ccType: 'taunt',
              stackingMode: 'REFRESH',
              duration: duration,
              isCrowdControl: true,
              tags: ['Debuff', 'CrowdControl'],
              tauntTarget: caster
            };

            const appliedTaunt = EngineStatus.applyStatusEffect(unit, tauntEffect, caster, simulationState);

            if (appliedTaunt) {
              unit.target = caster;
              unit.currentTarget = caster;
              unit.activeTarget = caster;

              if (rawUnit !== unit) {
                rawUnit.target = caster;
                rawUnit.currentTarget = caster;
                rawUnit.activeTarget = caster;
              }

              if (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) {
                unit.unit.target = caster;
                unit.unit.currentTarget = caster;
                unit.unit.activeTarget = caster;
              }

              tauntedCount++;
            }
          }
        }

        return { success: true, tauntedTargets: tauntedCount };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '005',
    name: 'Sentinel',
    icon: '🗿',
    role: 'tank',
    description:"Pair in front row with backline carries to rush zones and taunt divers and snipers with doubled armor. Avoid solo/back slots, armor shred, swarms, magic, and slows.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 1250,
      health_current: 1250,
      attack_damage: 40,
      attack_speed: 0.65,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'enemy_damage_zone',
      movespeed: 55,
      defense: 70
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Melee tank unit (attack_range = 1) -> projectile is null
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));