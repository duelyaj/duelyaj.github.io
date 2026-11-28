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
    globalScope.Unit_016_Falconer = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function resolveSubsystem(name, context, simulationState) {
    if (context && context[name]) return context[name];
    if (context && context.engines && context.engines[name]) return context.engines[name];
    if (simulationState && simulationState.engines && simulationState.engines[name]) {
      return simulationState.engines[name];
    }
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    return null;
  }

  function isUnitAliveSafe(unit, EngineUnit) {
    if (!unit) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    const currentHp = unit.main_stats?.health_current ?? unit.health_current ?? 1;
    return !unit.isDead && !unit.despawned && !unit.breached && currentHp > 0;
  }

  function isEnemyUnitSafe(caster, candidate, EngineArena) {
    if (!caster || !candidate || caster === candidate) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return !EngineArena.isSameTeam(caster, candidate);
    }
    return candidate.team !== caster.team;
  }

  function isSameLaneSafe(caster, candidate, EngineArena) {
    if (!caster || !candidate) return false;
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(caster, candidate);
    }
    return candidate.lane === caster.lane;
  }

  function isTargetableSafe(candidate, caster, EngineTargeting) {
    if (!candidate) return false;
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return EngineTargeting.isTargetable(candidate, caster);
    }
    return !candidate.isStealthed && !candidate.stealth && !candidate.isUntargetable && !candidate.isInvulnerable;
  }

  function getDistanceSafe(a, b, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(a, b);
    }
    return Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0));
  }

  const abilityData = {
    falcon_hunt: {
      id: 'falcon_hunt',
      type: 'active',
      name: 'Falcon Hunt',
      ability_name: 'Falcon Hunt',
      ability_description: 'Swoops on the furthest same-lane enemy (prioritizing artillery) for 1.5x of attack damage and -25% Attack Speed / -20% Move Speed for 2.5s, then summons 2 airborne Falcons (45% HP, 65% ATK) that attack the enemy zone.',
      targetType: 'enemy',
      cooldown: 12.0,
      castRange: 7,              // Range in grid tiles (7 * 35 = 245px)
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'falcon_cry',
      volume: 0.8,

      summonParams: {
        minionType: 'falcon_minion',
        count: 2,
        maxMinions: 2,
        hpScalingRatio: 0.45,
        atkScalingRatio: 0.65,
        lifespan: 60,
        attack_target_allowed: 'enemy_damage_zone'
      },

      statusParams: {
        id: 'harassed',
        name: 'Harassed',
        type: 'debuff',
        isDebuff: true,
        stackingMode: 'REFRESH',
        duration: 2.5,
        tags: ['Debuff', 'Harass'],
        modifiers: {
          attack_speedMult: 0.75,
          movespeedMult: 0.80
        }
      },

      canCast: function (caster, target, simulationState, context, config) {
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        if (!isUnitAliveSafe(caster, EngineUnit)) return false;
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', context, simulationState);
        const EngineTargeting = resolveSubsystem('EngineTargeting', context, simulationState);
        const EngineCombat = resolveSubsystem('EngineCombat', context, simulationState);
        const EngineStatus = resolveSubsystem('EngineStatus', context, simulationState);
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);

        // 1. Trigger Visual Banner
        if (context && typeof context.createBanner === 'function') {
          context.createBanner({
            text: 'FALCON HUNT',
            icon: '🦅',
            caster: caster,
            duration: 1.2
          });
        }

        // 2. Locate Backline / Artillery Target in Lane
        let selectedTarget = null;
        if (
          target &&
          typeof target === 'object' &&
          !Array.isArray(target) &&
          isUnitAliveSafe(target, EngineUnit) &&
          isEnemyUnitSafe(caster, target, EngineArena) &&
          isSameLaneSafe(caster, target, EngineArena) &&
          isTargetableSafe(target, caster, EngineTargeting)
        ) {
          selectedTarget = target;
        }

        const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];
        if (Array.isArray(entities)) {
          const enemyUnits = entities.filter(function (u) {
            return isUnitAliveSafe(u, EngineUnit) &&
                   isEnemyUnitSafe(caster, u, EngineArena) &&
                   isSameLaneSafe(caster, u, EngineArena) &&
                   isTargetableSafe(u, caster, EngineTargeting);
          });

          if (enemyUnits.length > 0) {
            // Priority 1: Target backline 'artillery' role
            const artilleryEnemies = enemyUnits.filter(function (u) {
              return u.role === 'artillery';
            });
            if (artilleryEnemies.length > 0) {
              // Pick the furthest artillery unit from caster
              artilleryEnemies.sort(function (a, b) {
                return getDistanceSafe(caster, b, EngineArena) - getDistanceSafe(caster, a, EngineArena);
              });
              selectedTarget = artilleryEnemies[0];
            } else {
              // Priority 2: Pick furthest enemy unit in lane
              enemyUnits.sort(function (a, b) {
                return getDistanceSafe(caster, b, EngineArena) - getDistanceSafe(caster, a, EngineArena);
              });
              selectedTarget = enemyUnits[0];
            }
          }
        }

        // 3. Trigger Telegraph at Target Location
        if (selectedTarget && context && typeof context.createTelegraph === 'function') {
          context.createTelegraph({
            shape: 'circle',
            x: selectedTarget.x,
            y: selectedTarget.y,
            radius: 45,
            duration: 0.6,
            color: 'rgba(217, 119, 6, 0.35)',
            strokeColor: '#d97706',
            caster: caster,
            target: selectedTarget
          });
        }

        // 4. Initial Swoop Strike & Harass Debuff if Target Exists
        if (selectedTarget) {
          if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
            const swoopDamage = (caster.main_stats?.attack_damage || caster.attack_damage || 28) * 1.5;
            EngineCombat.calculateAndApplyDamage(caster, selectedTarget, {
              baseDamageOverride: swoopDamage,
              isPhysical: true
            }, simulationState);
          }

          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && mergedConfig && mergedConfig.statusParams) {
            EngineStatus.applyStatusEffect(selectedTarget, mergedConfig.statusParams, caster, simulationState);
          }
        }

        // 5. Spawn Airborne Falcon Summons
        if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
          const masterHp = caster.main_stats?.health_max || caster.health_max || 380;
          const masterAtk = caster.main_stats?.attack_damage || caster.attack_damage || 28;
          const summonCfg = (mergedConfig && mergedConfig.summonParams) || {};
          const hpRatio = summonCfg.hpScalingRatio ?? 0.45;
          const atkRatio = summonCfg.atkScalingRatio ?? 0.65;
          const maxMinions = summonCfg.maxMinions ?? 2;
          const lifespan = summonCfg.lifespan ?? 60;
          const attackTargetAllowed = summonCfg.attack_target_allowed || 'enemy_damage_zone';

          const scaledHp = Math.max(1, Math.round(masterHp * hpRatio));
          const scaledAtk = Math.max(1, Math.round(masterAtk * atkRatio));

          const masterTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
            ? (EngineArena.getNormalizedTeam(caster) || 'user')
            : (caster.team || caster.side || 'user');
          const masterSide = caster.side || masterTeam;

          const falconConfig = {
            id: 'falcon_minion',
            name: 'Hunting Falcon',
            icon: '🦅',
            role: 'artillery',
            team: masterTeam,
            side: masterSide,
            health_max: scaledHp,
            health_current: scaledHp,
            attack_damage: scaledAtk,
            attack_speed: 1.4,
            attack_range: 1,
            attack_target_count: 1,
            attack_target_allowed: attackTargetAllowed,
            movespeed: 160,
            defense: 5,
            radius: 18,
            scale: 0.85,
            maxMinions: maxMinions,
            minionCapBehavior: 'REPLACE_OLDEST',
            tetherMode: 'LANE_MARCH',
            deathCascadeBehavior: 'DESPAWN',
            lifespan: lifespan,
            hpScalingRatio: 0,
            atkScalingRatio: 0,
            isAirborne: true,
            targetPriority: 'artillery',
            main_stats: {
              health_max: scaledHp,
              health_current: scaledHp,
              attack_damage: scaledAtk,
              attack_speed: 1.4,
              attack_range: 1,
              attack_target_count: 1,
              attack_target_allowed: attackTargetAllowed,
              movespeed: 160,
              defense: 5
            }
          };

          const count = summonCfg.count ?? 2;
          for (let i = 0; i < count; i++) {
            EngineSummon.spawnMinion(simulationState, caster, falconConfig);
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
    id: '016',
    name: 'Falconer',
    icon: '🦅',
    role: 'summoner',
    description: "Pair behind tanks to slow opposing artillery and launch airborne falcons straight at the enemy zone. Weak vs divers, AoE, piercing & rapid hits.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 380,
      health_current: 380,
      attack_damage: 28,
      attack_speed: 0.85,         // Low attack speed
      attack_range: 6,            // High attack range (6 * 35 = 210px)
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 110,             // High movement speed
      defense: 8                  // Low defense
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 450,
      radius: 5,
      color: '#d97706',
      trailColor: '#fcd34d',
      particleColor: '#b45309',
      symbol: '🦅',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));