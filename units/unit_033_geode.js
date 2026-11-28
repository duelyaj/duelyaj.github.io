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
    globalScope.Unit_033_Geode = unitModule;
  }

  return unitModule;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves core engine subsystems from execution context, simulationState,
   * EngineAbilities.resolveEngineSubsystems, and global scopes.
   */
  function resolveEngineSubsystems(simulationState, context) {
    const cEngines = (context && context.engines) || {};
    const sEngines = (simulationState && simulationState.engines) || {};

    function getFromScopes(name) {
      if (context && context[name]) return context[name];
      if (cEngines[name]) return cEngines[name];
      if (sEngines[name]) return sEngines[name];
      if (simulationState && simulationState[name]) return simulationState[name];
      if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
      if (typeof window !== 'undefined' && window[name]) return window[name];
      if (typeof self !== 'undefined' && self[name]) return self[name];
      if (typeof global !== 'undefined' && global[name]) return global[name];
      return null;
    }

    const EngineAbilities = getFromScopes('EngineAbilities');
    const resolvedMap = (EngineAbilities && typeof EngineAbilities.resolveEngineSubsystems === 'function')
      ? (EngineAbilities.resolveEngineSubsystems(simulationState) || {})
      : {};

    function getEngine(name) {
      return getFromScopes(name) || resolvedMap[name] || null;
    }

    return {
      EngineArena: getEngine('EngineArena'),
      EngineUnit: getEngine('EngineUnit'),
      EngineSummon: getEngine('EngineSummon'),
      EnginePassives: getEngine('EnginePassives'),
      EngineVFX: getEngine('EngineVFX'),
      EngineAudio: getEngine('EngineAudio'),
      EngineAbilities: EngineAbilities
    };
  }

  /**
   * Unwraps polymorphic { unit, position/slot } deployment wrappers.
   */
  function unwrapEntity(entity, EngineUnit) {
    if (!entity) return entity;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (typeof entity.unit === 'object' && entity.unit !== null && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  /**
   * Evaluates whether a unit is alive and active.
   */
  function isUnitAlive(unit, EngineUnit) {
    if (!unit) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }

    const unwrapped = unwrapEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    if (unit !== unwrapped && (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone)) return false;
    if (unwrapped.stats && (unwrapped.stats.isDead || unwrapped.stats.despawned || unwrapped.stats.breached || unwrapped.stats.hasReachedZone)) return false;
    if (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number' && unwrapped.main_stats.health_current <= 0) return false;
    if (typeof unwrapped.health_current === 'number' && unwrapped.health_current <= 0) return false;
    return true;
  }

  /**
   * Evaluates whether a unit died in combat/hazards (excluding despawn or stage breach).
   */
  function didUnitDieInBattle(unit, EngineUnit) {
    if (!unit) return false;
    const unwrapped = unwrapEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;

    if (unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    if (unit !== unwrapped && (unit.despawned || unit.breached || unit.hasReachedZone)) return false;
    if (unwrapped.stats && (unwrapped.stats.despawned || unwrapped.stats.breached || unwrapped.stats.hasReachedZone)) return false;

    if (unwrapped.isDead === true || unit.isDead === true || (unwrapped.stats && unwrapped.stats.isDead === true)) {
      return true;
    }

    const currentHp = (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function')
      ? EngineUnit.getHealthCurrent(unwrapped)
      : (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number')
        ? unwrapped.main_stats.health_current
        : unwrapped.health_current;

    return typeof currentHp === 'number' && Number.isFinite(currentHp) && currentHp <= 0;
  }

  /**
   * Extracts finite virtual arena coordinates from a flat or wrapped unit entity.
   */
  function getEntityPosition(entity, unwrapped) {
    const primary = unwrapped || entity;
    if (primary && typeof primary.x === 'number' && Number.isFinite(primary.x) &&
        typeof primary.y === 'number' && Number.isFinite(primary.y)) {
      return { x: primary.x, y: primary.y };
    }
    if (entity && entity.position &&
        typeof entity.position.x === 'number' && Number.isFinite(entity.position.x) &&
        typeof entity.position.y === 'number' && Number.isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    const x = (primary && typeof primary.x === 'number' && Number.isFinite(primary.x)) ? primary.x : 0;
    const y = (primary && typeof primary.y === 'number' && Number.isFinite(primary.y)) ? primary.y : 0;
    return { x: x, y: y };
  }

  /**
   * Executes Crystal Fracture on Geode's death:
   * Summons 2 Crystal Shard units at Geode's death position with half of Geode's
   * health_max and defense and infinite duration (lifespan: null).
   */
  function triggerCrystalFracture(caster, simulationState, context, config, passiveState) {
    const subsystems = resolveEngineSubsystems(simulationState, context);
    const EngineArena = subsystems.EngineArena;
    const EngineUnit = subsystems.EngineUnit;
    const EngineSummon = subsystems.EngineSummon;
    const EngineVFX = subsystems.EngineVFX;
    const EngineAudio = subsystems.EngineAudio;

    const activeCaster = unwrapEntity(caster, EngineUnit);
    if (!activeCaster) {
      return { success: false, reason: 'NO_CASTER', minionsSpawned: 0 };
    }

    // Idempotency guard: prevent duplicate triggers across combat death and frame cleanup passes
    if (activeCaster._crystalFractureTriggered ||
        (caster && caster._crystalFractureTriggered) ||
        (passiveState && passiveState._fractured)) {
      return { success: false, reason: 'ALREADY_FRACTURED', minionsSpawned: 0 };
    }

    // Only trigger when Geode actually died (never on round reset while alive, despawn, or breach)
    if (!didUnitDieInBattle(caster, EngineUnit)) {
      return { success: false, reason: 'CASTER_NOT_DEAD', minionsSpawned: 0 };
    }

    activeCaster._crystalFractureTriggered = true;
    if (caster && caster !== activeCaster) {
      caster._crystalFractureTriggered = true;
    }
    if (passiveState) {
      passiveState._fractured = true;
      passiveState.active = false;
    }

    const cfg = config || {};
    const summonCfg = (cfg.summonParams && typeof cfg.summonParams === 'object') ? cfg.summonParams : {};
    const spawnCount = (typeof summonCfg.spawnCount === 'number' && summonCfg.spawnCount > 0)
      ? Math.floor(summonCfg.spawnCount)
      : 2;
    const statRatio = (typeof summonCfg.statRatio === 'number' && summonCfg.statRatio > 0)
      ? summonCfg.statRatio
      : 0.5;
    const resolvedMaxMinions = (typeof summonCfg.maxMinions === 'number' && summonCfg.maxMinions > 0)
      ? summonCfg.maxMinions
      : 30;

    // Resolve caster's max HP and defense (half of caster health_max and defense)
    const casterMaxHp = (EngineUnit && typeof EngineUnit.getHealthMax === 'function')
      ? EngineUnit.getHealthMax(activeCaster)
      : (activeCaster.main_stats && typeof activeCaster.main_stats.health_max === 'number')
        ? activeCaster.main_stats.health_max
        : (typeof activeCaster.health_max === 'number' ? activeCaster.health_max : 800);

    const casterDefense = (activeCaster.main_stats && typeof activeCaster.main_stats.defense === 'number')
      ? activeCaster.main_stats.defense
      : (typeof activeCaster.defense === 'number' ? activeCaster.defense : 56);

    const casterAttackDamage = (activeCaster.main_stats && typeof activeCaster.main_stats.attack_damage === 'number')
      ? activeCaster.main_stats.attack_damage
      : (typeof activeCaster.attack_damage === 'number' ? activeCaster.attack_damage : 12);

    const casterAttackSpeed = (activeCaster.main_stats && typeof activeCaster.main_stats.attack_speed === 'number')
      ? activeCaster.main_stats.attack_speed
      : (typeof activeCaster.attack_speed === 'number' ? activeCaster.attack_speed : 0.65);

    const casterMovespeed = (activeCaster.main_stats && typeof activeCaster.main_stats.movespeed === 'number')
      ? activeCaster.main_stats.movespeed
      : (typeof activeCaster.movespeed === 'number' ? activeCaster.movespeed : 65);

    const shardMaxHp = Math.max(1, Math.round(casterMaxHp * statRatio));
    const shardDefense = Math.max(0, Math.round(casterDefense * statRatio));
    const shardAttackDamage = Math.max(1, Math.round(casterAttackDamage * statRatio));

    // Resolve arena bounds, death coordinates, team, and standardized lane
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

    const deathPos = getEntityPosition(caster, activeCaster);
    const deathX = deathPos.x;
    const deathY = deathPos.y;

    const resolvedTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
      ? (EngineArena.getNormalizedTeam(activeCaster) || activeCaster.team || 'user')
      : (activeCaster.team || activeCaster.side || 'user');

    const resolvedLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
      ? EngineArena.getStandardizedLane(activeCaster, arenaWidth)
      : (activeCaster.lane || (deathX < arenaWidth * 0.5 ? 'Left Lane' : 'Right Lane'));

    // Visual & Audio Fracture Feedback
    if (context && typeof context.createBanner === 'function') {
      context.createBanner(simulationState, {
        text: 'CRYSTAL FRACTURE',
        icon: '💎',
        x: deathX,
        y: Math.max(60, deathY - 50),
        hasExplicitPosition: true,
        duration: 1.2
      });
    } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
      EngineVFX.createBanner(simulationState, {
        text: 'CRYSTAL FRACTURE',
        icon: '💎',
        x: deathX,
        y: Math.max(60, deathY - 50),
        hasExplicitPosition: true,
        duration: 1.2
      });
    }

    if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
      EngineVFX.spawnShockwave(simulationState, {
        shape: 'circle',
        x: deathX,
        y: deathY,
        radius: 18,
        maxRadius: 110,
        color: '#38bdf8',
        lineWidth: 3,
        duration: 0.45
      });
    }

    if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
      EngineVFX.spawnFloatingText(simulationState, {
        text: 'FRACTURE!',
        x: deathX,
        y: deathY - 24,
        color: '#7dd3fc',
        fontSize: 18,
        duration: 1.0
      });
    }

    if (EngineAudio) {
      if (typeof EngineAudio.playSpatialSFX === 'function') {
        EngineAudio.playSpatialSFX('freeze_shatter', deathX, 0.85);
      } else if (typeof EngineAudio.triggerEvent === 'function') {
        EngineAudio.triggerEvent('freeze_shatter', { x: deathX, y: deathY, volume: 0.85 });
      }
    }

    // Spawn 2 Crystal Shard units at Geode's death position with infinite duration
    const baseShardRadius = 26;
    const effectiveShardRadius = Math.round(baseShardRadius * 1.15);
    let spawnedCount = 0;

    if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
      for (let i = 0; i < spawnCount; i++) {
        const horizontalOffset = (spawnCount === 2)
          ? (i === 0 ? -16 : 16)
          : ((i - (spawnCount - 1) / 2) * 16);

        let spawnX = deathX + horizontalOffset;
        let spawnY = deathY;

        if (EngineArena && typeof EngineArena.clampToLane === 'function') {
          const clamped = EngineArena.clampToLane(
            spawnX,
            spawnY,
            effectiveShardRadius,
            resolvedLane,
            arenaWidth,
            arenaHeight
          );
          if (clamped) {
            spawnX = clamped.x;
            spawnY = clamped.y;
          }
        }

        const shardSpec = {
          minionType: summonCfg.minionType || 'crystal_shard',
          id: summonCfg.minionType || 'crystal_shard',
          name: 'Crystal Shard',
          icon: '💠',
          role: 'tank',
          description: 'An enduring crystalline fragment split from a shattered Geode.',
          radius: baseShardRadius,
          scale: 1.0,
          targetX: spawnX,
          targetY: spawnY,
          lane: resolvedLane,
          team: resolvedTeam,
          // Exact half of caster health_max and defense
          health_max: shardMaxHp,
          health_current: shardMaxHp,
          defense: shardDefense,
          attack_damage: shardAttackDamage,
          attack_speed: casterAttackSpeed,
          attack_range: 1,
          attack_target_count: 1,
          attack_target_allowed: 'anything',
          movespeed: casterMovespeed,
          maxMinions: resolvedMaxMinions,
          minionCapBehavior: 'REPLACE_OLDEST',
          tetherMode: 'LANE_MARCH',
          deathCascadeBehavior: 'UNTETHER',
          allowDeadMaster: true,
          hpScalingRatio: 0,
          atkScalingRatio: 0,
          lifespan: null
        };

        const shard = EngineSummon.spawnMinion(simulationState, activeCaster, shardSpec);
        if (shard) {
          // Guarantee infinite duration and untethered survival after Geode's death
          shard.lifespan = null;
          shard.maxLifespan = null;
          shard.deathCascadeBehavior = 'UNTETHER';
          spawnedCount++;
        }
      }
    }

    return {
      success: spawnedCount > 0,
      minionsSpawned: spawnedCount
    };
  }

  const abilityData = {
    crystal_fracture: {
      id: 'crystal_fracture',
      ability_name: 'Crystal Fracture',
      ability_description: 'Passively summons 2 permanent Crystal Shards (50% Max HP, Defense, and Attack Damage) at self\'s position upon death.',
      type: 'passive',
      isPassive: true,
      condition: 'always-on',
      cooldown: 0,
      sameLaneOnly: true,
      soundEffect: null,

      summonParams: {
        minionType: 'crystal_shard',
        spawnCount: 2,
        statRatio: 0.5,
        maxMinions: 30,
        hpScalingRatio: 0,
        atkScalingRatio: 0,
        lifespan: null,
        tetherMode: 'LANE_MARCH',
        deathCascadeBehavior: 'UNTETHER'
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveEngineSubsystems(simulationState);
        const EngineUnit = subsystems.EngineUnit;
        if (!isUnitAlive(caster, EngineUnit)) return false;

        const activeCaster = unwrapEntity(caster, EngineUnit);
        const activePState = activeCaster && activeCaster.passiveState && activeCaster.passiveState['crystal_fracture'];
        const wrapperPState = caster && caster.passiveState && caster.passiveState['crystal_fracture'];
        if ((activePState && activePState.active === true) || (wrapperPState && wrapperPState.active === true)) {
          return false;
        }
        return true;
      },

      onActivate: function (caster, simulationState, passiveState, config, executionContext) {
        const subsystems = resolveEngineSubsystems(simulationState, executionContext);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);

        const resolvedState = passiveState || {
          active: true,
          appliedBuffs: [],
          triggerTimer: 0,
          zone: null,
          aura: null,
          telegraph: null
        };
        resolvedState.active = true;

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          activeCaster.passiveState['crystal_fracture'] = resolvedState;
        }
        if (caster && caster !== activeCaster) {
          caster.passiveState = caster.passiveState || {};
          caster.passiveState['crystal_fracture'] = resolvedState;
        }

        return null;
      },

      execute: function (caster, target, simulationState, context, config) {
        const subsystems = resolveEngineSubsystems(simulationState, context);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          if (!activeCaster.passiveState['crystal_fracture']) {
            activeCaster.passiveState['crystal_fracture'] = {
              active: true,
              appliedBuffs: [],
              triggerTimer: 0,
              zone: null,
              aura: null,
              telegraph: null
            };
          }
          activeCaster.passiveState['crystal_fracture'].active = true;

          if (caster && caster !== activeCaster) {
            caster.passiveState = caster.passiveState || {};
            caster.passiveState['crystal_fracture'] = activeCaster.passiveState['crystal_fracture'];
          }
        }

        // If invoked directly when caster is already dead, execute fracture immediately
        if (didUnitDieInBattle(caster, subsystems.EngineUnit)) {
          const pState = activeCaster && activeCaster.passiveState && activeCaster.passiveState['crystal_fracture'];
          return triggerCrystalFracture(caster, simulationState, context, config, pState);
        }

        return null;
      },

      onDeactivate: function (caster, simulationState, passiveState, config, executionContext) {
        return triggerCrystalFracture(caster, simulationState, executionContext, config, passiveState);
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '033',
    name: 'Geode',
    icon: '💎',
    role: 'tank',
    description: "Anchor frontline behind carries; splits on death into 2 permanent Crystal Shards with 50% HP & armor, stalling burst & pushes. Weak vs AoE, piercers, shred & stealth.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High Stats: health_max (very high), defense (very high)
    // Low Stats: attack_damage, attack_speed, movespeed, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 900,
      health_current: 900,
      attack_damage: 40,
      attack_speed: 0.7,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 70,
      defense: 60
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (melee unit)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 6. INLINE PASSIVE ABILITY DEFINITION
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));