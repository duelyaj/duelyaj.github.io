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
    globalScope.Unit_028_Illusionist = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // 35% reduction in summoned mirror unit model size (1.0 - 0.35 = 0.65)
  const MIRROR_MODEL_SCALE_FACTOR = 0.65;

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return null;
  }

  function resolveSubsystem(name, context, simulationState) {
    const scope = getGlobalScope();
    return (context && context[name]) ||
           (context && context.engines && context.engines[name]) ||
           (simulationState && simulationState.engines && simulationState.engines[name]) ||
           (simulationState && simulationState[name]) ||
           (scope && scope[name]) ||
           null;
  }

  function unwrapEntity(obj, engineUnit) {
    if (engineUnit && typeof engineUnit.unwrapUnit === 'function') {
      return engineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  function isUnitAliveSafe(unit, engineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      return engineUnit.isUnitAlive(unit);
    }
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return !engineUnit.isUnitInactive(unit);
    }
    const unwrapped = unwrapEntity(unit, null);
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return false;
    if (unwrapped && (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone)) {
      return false;
    }
    const curHP = unwrapped?.main_stats?.health_current ??
                  unwrapped?.health_current ??
                  unit?.main_stats?.health_current ??
                  unit?.health_current ??
                  0;
    return Number.isFinite(curHP) && curHP > 0;
  }

  function isDeployedEnemyUnit(rawEntity, casterUnit, engineUnit, engineArena) {
    const unit = unwrapEntity(rawEntity, engineUnit);
    if (!unit || typeof unit !== 'object') return false;

    // Must be alive and active
    if (!isUnitAliveSafe(unit, engineUnit)) return false;

    // Must belong to the opposing team
    const isEnemy = (engineArena && typeof engineArena.isSameTeam === 'function')
      ? !engineArena.isSameTeam(casterUnit, unit)
      : (unit.team !== casterUnit.team);
    if (!isEnemy) return false;

    // Exclude any unit created by abilities or effects (minions, summons, illusions, clones)
    const rawInstanceId = String(rawEntity?.instanceId ?? unit?.instanceId ?? '');
    const createdByAbilityOrEffect = Boolean(
      unit.isMinion ||
      rawEntity?.isMinion ||
      unit.isSummoned ||
      rawEntity?.isSummoned ||
      unit.isSummon ||
      rawEntity?.isSummon ||
      unit.isIllusion ||
      rawEntity?.isIllusion ||
      unit.isMirrorClone ||
      rawEntity?.isMirrorClone ||
      unit.isClone ||
      rawEntity?.isClone ||
      unit.createdByAbility ||
      rawEntity?.createdByAbility ||
      unit.createdByEffect ||
      rawEntity?.createdByEffect ||
      unit.summonerId != null ||
      rawEntity?.summonerId != null ||
      unit.masterId != null ||
      rawEntity?.masterId != null ||
      unit.masterRef != null ||
      rawEntity?.masterRef != null ||
      unit.master != null ||
      rawEntity?.master != null ||
      rawInstanceId.indexOf('minion_') === 0
    );

    return !createdByAbilityOrEffect;
  }

  function collectQualifiedEnemyDeployedUnits(casterUnit, simulationState, engineUnit, engineArena) {
    const entitiesList = (simulationState && (simulationState.entities || simulationState.units)) || [];
    if (!Array.isArray(entitiesList) || !casterUnit) return [];

    const qualified = [];
    for (let i = 0; i < entitiesList.length; i++) {
      const rawEntity = entitiesList[i];
      if (isDeployedEnemyUnit(rawEntity, casterUnit, engineUnit, engineArena)) {
        const unwrapped = unwrapEntity(rawEntity, engineUnit) || rawEntity;
        qualified.push(unwrapped);
      }
    }
    return qualified;
  }

  function cloneBasicProjectile(rawProj) {
    if (!rawProj || typeof rawProj !== 'object') return null;
    const copy = {};
    const allowedKeys = [
      'speed', 'radius', 'size', 'color', 'trailColor', 'particleColor',
      'ribbonColor', 'ribbonWidth', 'ribbonLength', 'hasRibbon', 'trailType',
      'symbol', 'soundEffect', 'sfxKey', 'profile', 'behavior',
      'pierceCount', 'bounceCount', 'ricochetRadius', 'clusterCount', 'clusterSpread',
      'maxHeight', 'flightTime', 'orbitalRadius', 'omega'
    ];
    for (let i = 0; i < allowedKeys.length; i++) {
      const key = allowedKeys[i];
      if (rawProj[key] !== undefined) {
        copy[key] = rawProj[key];
      }
    }
    return copy;
  }

  function extractCopiedUnitStats(enemyUnit, engineUnit) {
    const healthMax = (engineUnit && typeof engineUnit.getHealthMax === 'function')
      ? engineUnit.getHealthMax(enemyUnit)
      : (enemyUnit.main_stats?.health_max ?? enemyUnit.health_max ?? 100);

    const safeHealthMax = Number.isFinite(healthMax) && healthMax > 0 ? healthMax : 100;

    return {
      health_max: safeHealthMax,
      health_current: safeHealthMax,
      attack_damage: enemyUnit.main_stats?.attack_damage ?? enemyUnit.attack_damage ?? 15,
      attack_speed: enemyUnit.main_stats?.attack_speed ?? enemyUnit.attack_speed ?? 1.0,
      attack_range: enemyUnit.main_stats?.attack_range ?? enemyUnit.attack_range ?? 1,
      attack_target_count: enemyUnit.main_stats?.attack_target_count ?? enemyUnit.attack_target_count ?? 1,
      attack_target_allowed: enemyUnit.main_stats?.attack_target_allowed ?? enemyUnit.attack_target_allowed ?? 'anything',
      movespeed: enemyUnit.main_stats?.movespeed ?? enemyUnit.baseMovespeed ?? enemyUnit.movespeed ?? 40,
      defense: enemyUnit.main_stats?.defense ?? enemyUnit.defense ?? 0,
      tenacity: enemyUnit.secondary_stats?.tenacity ?? enemyUnit.tenacity ?? 0,
      critChance: enemyUnit.secondary_stats?.critChance ?? enemyUnit.critChance ?? 0,
      critMultiplier: enemyUnit.secondary_stats?.critMultiplier ?? enemyUnit.critMultiplier ?? 1.5,
      dodgeChance: enemyUnit.secondary_stats?.dodgeChance ?? enemyUnit.dodgeChance ?? 0,
      lifesteal: enemyUnit.secondary_stats?.lifesteal ?? enemyUnit.main_stats?.lifesteal ?? enemyUnit.lifesteal ?? 0,
      siegeMultiplier: enemyUnit.secondary_stats?.siegeMultiplier ?? enemyUnit.siegeMultiplier ?? 1.0,
      radius: enemyUnit.model_config?.radius ?? 45,
      scale: enemyUnit.model_config?.scale ?? enemyUnit.scale ?? 1.0,
      projectile: cloneBasicProjectile(enemyUnit.projectile)
    };
  }

  const abilityData = {
    mirror_legion: {
      id: 'mirror_legion',
      type: 'active',
      ability_name: 'Mirror Legion',
      ability_description: 'Summons stat-identical, ability-free copies (max 20, 18.0s lifespan) of all deployed enemy units into the caster\'s lane.',
      targetType: 'self',
      cooldown: 200.0,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: false,
      soundEffect: 'confirm',
      volume: 0.85,

      summonParams: {
        minionType: 'mirror_illusion',
        maxMinions: 20,
        minionCapBehavior: 'REPLACE_OLDEST',
        tetherMode: 'LANE_MARCH',
        deathCascadeBehavior: 'DESPAWN',
        hpScalingRatio: 0,
        atkScalingRatio: 0,
        lifespan: 30.0
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', null, simulationState);

        const casterUnit = unwrapEntity(caster, EngineUnit);
        if (!isUnitAliveSafe(casterUnit, EngineUnit)) return false;

        // Only cast when at least one living enemy deployed unit exists on the battlefield
        const deployedEnemies = collectQualifiedEnemyDeployedUnits(
          casterUnit,
          simulationState,
          EngineUnit,
          EngineArena
        );
        return deployedEnemies.length > 0;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const cfg = mergedConfig || {};
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', context, simulationState);
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

        const casterUnit = unwrapEntity(caster, EngineUnit);
        if (!isUnitAliveSafe(casterUnit, EngineUnit)) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        const casterX = typeof casterUnit.x === 'number' ? casterUnit.x : 500;
        const casterY = typeof casterUnit.y === 'number' ? casterUnit.y : 750;

        // 1. Trigger Ability Cast Banner
        const bannerParams = {
          text: 'MIRROR LEGION',
          icon: '🪞',
          caster: casterUnit,
          duration: 1.3
        };
        if (typeof context?.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // 2. Collect All Living Enemy Deployed Units (Excluding Summons/Effects)
        const enemyDeployedUnits = collectQualifiedEnemyDeployedUnits(
          casterUnit,
          simulationState,
          EngineUnit,
          EngineArena
        );

        const defaultArenaWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
        const defaultArenaHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
        const arenaWidth = (simulationState && (
          simulationState.arenaWidth ||
          (simulationState.arenaConfig && simulationState.arenaConfig.width) ||
          (simulationState.arena && simulationState.arena.width)
        )) || defaultArenaWidth;
        const arenaHeight = (simulationState && (
          simulationState.arenaHeight ||
          (simulationState.arenaConfig && simulationState.arenaConfig.height) ||
          (simulationState.arena && simulationState.arena.height)
        )) || defaultArenaHeight;

        const casterLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
          ? EngineArena.getStandardizedLane(casterUnit, arenaWidth)
          : (casterUnit.lane || (casterX < arenaWidth * 0.5 ? 'Left Lane' : 'Right Lane'));

        const isUserCaster = (EngineArena && typeof EngineArena.isUserSide === 'function')
          ? EngineArena.isUserSide(casterUnit)
          : (String(casterUnit.team || casterUnit.side || '').toLowerCase() !== 'enemy');

        const resolvedMaxMinions = cfg.summonParams?.maxMinions ?? cfg.maxMinions ?? 20;
        const resolvedLifespan = cfg.summonParams?.lifespan ?? cfg.lifespan ?? 18.0;

        let spawnedCount = 0;
        const spawnedCopies = [];

        // 3. Summon a Stat-Identical, Ability-Free Copy of Each Enemy Deployed Unit (35% smaller model size)
        for (let i = 0; i < enemyDeployedUnits.length; i++) {
          const enemyUnit = enemyDeployedUnits[i];
          const copiedStats = extractCopiedUnitStats(enemyUnit, EngineUnit);

          const enemyX = typeof enemyUnit.x === 'number' ? enemyUnit.x : casterX;
          const enemyY = typeof enemyUnit.y === 'number' ? enemyUnit.y : (isUserCaster ? 450 : 800);
          const enemyLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
            ? EngineArena.getStandardizedLane(enemyUnit, arenaWidth)
            : (enemyUnit.lane || casterLane);

          const isSameLane = (EngineArena && typeof EngineArena.isSameLane === 'function')
            ? EngineArena.isSameLane(casterLane, enemyLane)
            : (String(casterLane).toLowerCase().includes('left') === String(enemyLane).toLowerCase().includes('left'));

          const targetScale = copiedStats.scale * MIRROR_MODEL_SCALE_FACTOR;
          const effectiveRadius = copiedStats.radius * targetScale;

          const spawnLane = casterLane;
          let spawnX;
          let spawnY;

          if (!isSameLane) {
            // Case A — Target is on the OTHER lane: spawn directly at caster's position in caster's lane
            spawnX = casterX;
            spawnY = casterY;
          } else {
            // Case B — Target is on the SAME lane: mirror position across the arena center line
            const horizontalJitter = ((i % 3) - 1) * 28;
            spawnX = enemyX + horizontalJitter;
            spawnY = arenaHeight - enemyY;

            // Keep mirrored spawn on the caster's side of the arena if enemy has crossed midfield
            const midY = arenaHeight * 0.5;
            if (isUserCaster && spawnY < midY + 40) {
              spawnY = Math.min(arenaHeight - 80, midY + 80 + (i * 18));
            } else if (!isUserCaster && spawnY > midY - 40) {
              spawnY = Math.max(80, midY - 80 - (i * 18));
            }
          }

          if (EngineArena && typeof EngineArena.clampToLane === 'function') {
            const clamped = EngineArena.clampToLane(
              spawnX,
              spawnY,
              effectiveRadius,
              spawnLane,
              arenaWidth,
              arenaHeight
            );
            if (clamped) {
              spawnX = clamped.x;
              spawnY = clamped.y;
            }
          }

          // Mirror summon circle telegraph
          const telegraphParams = {
            shape: 'circle',
            x: spawnX,
            y: spawnY,
            radius: Math.max(35, effectiveRadius + 10),
            duration: 0.65,
            color: 'rgba(56, 189, 248, 0.35)',
            strokeColor: '#38bdf8',
            icon: '🪞',
            caster: casterUnit
          };
          if (typeof context?.createTelegraph === 'function') {
            context.createTelegraph(telegraphParams);
          } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            EngineVFX.createTelegraph(simulationState, telegraphParams);
          }

          // Reflective beam connecting Illusionist to the materialized mirror copy
          if (EngineVFX && typeof EngineVFX.spawnBeam === 'function' && Math.hypot(spawnX - casterX, spawnY - casterY) > 1) {
            EngineVFX.spawnBeam(simulationState, {
              type: 'tether',
              caster: casterUnit,
              startX: casterX,
              startY: casterY,
              endX: spawnX,
              endY: spawnY,
              color: '#38bdf8',
              width: 3,
              duration: 0.35,
              isTether: true
            });
          }

          if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
            const mirrorSpec = {
              minionType: 'mirror_illusion',
              id: 'mirror_' + (enemyUnit.id || 'unit'),
              name: (enemyUnit.name || 'Mirror Unit') + ' (Mirror)',
              icon: enemyUnit.icon || '🪞',
              role: enemyUnit.role || 'bruiser',
              description: 'Illusory mirror copy created by Mirror Legion.',
              team: casterUnit.team,
              lane: spawnLane,
              targetX: spawnX,
              targetY: spawnY,
              radius: copiedStats.radius,
              // Pre-divide by EngineSummon's 1.15x scale factor so initial placement matches targetScale
              scale: targetScale / 1.15,
              scaleMultiplier: 1.0,

              // Exact Primary & Secondary Stats from Copied Unit
              health_max: copiedStats.health_max,
              health_current: copiedStats.health_current,
              attack_damage: copiedStats.attack_damage,
              attack_speed: copiedStats.attack_speed,
              attack_range: copiedStats.attack_range,
              attack_target_count: copiedStats.attack_target_count,
              attack_target_allowed: copiedStats.attack_target_allowed,
              movespeed: copiedStats.movespeed,
              defense: copiedStats.defense,
              tenacity: copiedStats.tenacity,
              critChance: copiedStats.critChance,
              critMultiplier: copiedStats.critMultiplier,
              dodgeChance: copiedStats.dodgeChance,
              lifesteal: copiedStats.lifesteal,
              siegeMultiplier: copiedStats.siegeMultiplier,
              projectile: copiedStats.projectile,

              // Explicitly Strip All Passive & Active Abilities
              ability: null,
              abilities: null,

              // Summon Lifecycle & Zero Master Stat Scaling
              maxMinions: resolvedMaxMinions,
              minionCapBehavior: 'REPLACE_OLDEST',
              tetherMode: 'LANE_MARCH',
              deathCascadeBehavior: 'DESPAWN',
              hpScalingRatio: 0,
              atkScalingRatio: 0,
              lifespan: resolvedLifespan
            };

            const minion = EngineSummon.spawnMinion(simulationState, casterUnit, mirrorSpec);
            if (minion) {
              minion.isIllusion = true;
              minion.isMirrorClone = true;
              minion.copiedFromId = enemyUnit.id || null;
              minion.ability = null;
              minion.abilities = null;
              minion.abilityState = {};
              minion.passiveState = {};

              // Enforce exact 35% reduced model size across model_config, scale, and radius
              minion.scale = targetScale;
              minion.radius = effectiveRadius;
              if (minion.model_config && typeof minion.model_config === 'object') {
                minion.model_config.radius = copiedStats.radius;
                minion.model_config.scale = targetScale;
              } else {
                minion.model_config = {
                  radius: copiedStats.radius,
                  scale: targetScale
                };
              }

              if (minion.unit && typeof minion.unit === 'object') {
                minion.unit.isIllusion = true;
                minion.unit.isMirrorClone = true;
                minion.unit.copiedFromId = enemyUnit.id || null;
                minion.unit.ability = null;
                minion.unit.abilities = null;
                minion.unit.abilityState = {};
                minion.unit.passiveState = {};
                minion.unit.scale = targetScale;
                minion.unit.radius = effectiveRadius;
                minion.unit.model_config = {
                  radius: copiedStats.radius,
                  scale: targetScale
                };
              }

              if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
                EngineUnit.syncStats(minion);
              }

              spawnedCount++;
              spawnedCopies.push(minion);
            }
          }
        }

        return {
          success: spawnedCount > 0,
          minionsSpawned: spawnedCount,
          copies: spawnedCopies
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '028',
    name: 'Illusionist',
    icon: '🪞',
    role: 'summoner',
    description: "Pair behind tanks to summon stat-identical, ability-free copies of all deployed enemies into your lane, overwhelming tanks. Weak vs AoE, divers, burst & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High Stats: health_max, attack_range
    // Low Stats: attack_damage, attack_speed, movespeed (move_speed)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 460,
      health_current: 460,
      attack_damage: 14,
      attack_speed: 0.65,
      attack_range: 5,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 65,
      defense: 10
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 400,
      radius: 6,
      color: '#38bdf8',
      trailColor: '#bae6fd',
      particleColor: '#0284c7',
      symbol: '🪞',
      soundEffect: 'ranged_attack',
      sfxKey: 'ranged_attack',
      profile: 'homing',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));