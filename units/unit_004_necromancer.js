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
    globalScope.Unit_004_Necromancer = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    raise_skeleton: {
      id: 'raise_skeleton',
      ability_name: 'Raise Skeleton',
      ability_description: "Summons 2 Skeletons (10% HP/ATK, 8.0s lifespan) on each enemy in the same lane (max 40).",
      targetType: 'self',         // Autonomous self-cast active ability
      cooldown: 3.0,              // Cooldown in seconds
      castRange: 5,               // Cast reach in grid units (5 * 35 = 175px)
      sameLaneOnly: true,         // Target must reside in the same lane
      isPhysical: false,          // Magical ability (silence applies)
      soundEffect: 'raise_skeleton_cast',
      volume: 0.8,

      // Nested Sub-Configuration Parameters
      summonParams: {
        minionType: 'skeleton_warrior',
        maxMinions: 40,
        hpScalingRatio: 0.10,     // Minions inherit 25% of master max HP
        atkScalingRatio: 0.10,    // Minions inherit 25% of master attack damage
        lifespan: 8.0            // Lifespan duration in seconds
      },

      // Custom Validation Gate
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const unitEngine = (simulationState && simulationState.engines && simulationState.engines.EngineUnit) ||
                           (typeof EngineUnit !== 'undefined' ? EngineUnit : null);
        if (unitEngine) {
          if (typeof unitEngine.isUnitAlive === 'function') {
            return unitEngine.isUnitAlive(caster);
          }
          if (typeof unitEngine.isUnitInactive === 'function') {
            return !unitEngine.isUnitInactive(caster);
          }
        }
        return !caster.isDead && !caster.despawned && !caster.breached;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const cfg = mergedConfig || {};
        const EngineSummon = context.EngineSummon || (context.engines && context.engines.EngineSummon);
        const EngineArena = context.EngineArena || (context.engines && context.engines.EngineArena);
        const EngineUnit = context.EngineUnit || (context.engines && context.engines.EngineUnit);

        const casterUnit = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
          ? EngineUnit.unwrapUnit(caster)
          : caster;

        if (!casterUnit) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        // 1. Trigger Visual Banner Announcement
        if (typeof context.createBanner === 'function') {
          context.createBanner({
            text: 'RAISE SKELETON',
            icon: '💀',
            caster: casterUnit,
            duration: 1.2
          });
        }

        // 2. Scan Arena for Qualified Deployed Living Same-Lane Enemy Units
        const entitiesList = (simulationState && (simulationState.entities || simulationState.units)) || [];
        const enforceSameLane = cfg.sameLaneOnly !== false;

        const qualifiedEnemyUnits = entitiesList.filter(function (rawEntity) {
          const unit = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
            ? EngineUnit.unwrapUnit(rawEntity)
            : rawEntity;
          if (!unit) return false;

          // Vitality check
          const isAlive = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
            ? EngineUnit.isUnitAlive(unit)
            : Boolean(!unit.isDead && !unit.despawned && !unit.breached);
          if (!isAlive) return false;

          // Opposing team check relative to caster
          const isEnemy = (EngineArena && typeof EngineArena.isSameTeam === 'function')
            ? !EngineArena.isSameTeam(casterUnit, unit)
            : (unit.team !== casterUnit.team);
          if (!isEnemy) return false;

          // Same-lane enforcement
          if (enforceSameLane && EngineArena && typeof EngineArena.isSameLane === 'function') {
            if (!EngineArena.isSameLane(casterUnit, unit)) return false;
          }

          // Exclude summons/minions: Only select deployed enemy units
          const isSummonOrMinion = Boolean(
            unit.isMinion ||
            unit.isSummoned ||
            unit.isSummon ||
            unit.masterRef ||
            unit.masterId ||
            unit.master ||
            unit.summonerId
          );
          if (isSummonOrMinion) return false;

          return true;
        });

        // Arena Dimensions & Clamping Context
        const defaultArenaWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
        const defaultArenaHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arenaConfig && simulationState.arenaConfig.width) || (simulationState.arena && simulationState.arena.width))) || defaultArenaWidth;
        const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arenaConfig && simulationState.arenaConfig.height) || (simulationState.arena && simulationState.arena.height))) || defaultArenaHeight;

        // Effective collision radius accounting for EngineSummon.spawnMinion's 1.15x scale factor
        const baseMinionRadius = 24;
        const effectiveMinionRadius = Math.round(baseMinionRadius * 1.15);

        let spawnedCount = 0;

        const resolvedHpScalingRatio = cfg.summonParams?.hpScalingRatio ?? cfg.hpScalingRatio ?? 0.25;
        const resolvedAtkScalingRatio = cfg.summonParams?.atkScalingRatio ?? cfg.atkScalingRatio ?? 0.25;
        const resolvedLifespan = cfg.summonParams?.lifespan ?? cfg.lifespan ?? 15.0;
        const resolvedMaxMinions = cfg.summonParams?.maxMinions ?? cfg.maxMinions ?? 20;

        // 3. Skeleton Summon Spawning & Positioning per Deployed Enemy Unit
        if (qualifiedEnemyUnits.length > 0) {
          for (let eIdx = 0; eIdx < qualifiedEnemyUnits.length; eIdx++) {
            const enemyUnit = qualifiedEnemyUnits[eIdx];
            const enemyX = (typeof enemyUnit.x === 'number') ? enemyUnit.x : casterUnit.x;
            const enemyY = (typeof enemyUnit.y === 'number') ? enemyUnit.y : casterUnit.y;
            const enemyLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
              ? EngineArena.getStandardizedLane(enemyUnit, arenaWidth)
              : (enemyUnit.lane || casterUnit.lane || 'Left Lane');

            // Trigger Circular Telegraph at Enemy Unit Area
            if (typeof context.createTelegraph === 'function') {
              context.createTelegraph({
                shape: 'circle',
                x: enemyX,
                y: enemyY,
                radius: 50,
                duration: 0.6,
                color: 'rgba(168, 85, 247, 0.4)',
                caster: casterUnit,
                target: enemyUnit
              });
            }

            // Spawn TWO (2) Skeleton Warriors near the enemy unit's current coordinates
            for (let sIdx = 0; sIdx < 2; sIdx++) {
              if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
                const offsetX = (sIdx === 0 ? -15 : 15);
                let spawnX = enemyX + offsetX;
                let spawnY = enemyY;

                if (EngineArena && typeof EngineArena.clampToLane === 'function') {
                  const clamped = EngineArena.clampToLane(spawnX, spawnY, effectiveMinionRadius, enemyLane, arenaWidth, arenaHeight);
                  if (clamped) {
                    spawnX = clamped.x;
                    spawnY = clamped.y;
                  }
                }

                const minionSpec = {
                  minionType: 'skeleton_warrior',
                  id: 'skeleton_warrior',
                  name: 'Skeleton Warrior',
                  icon: '💀',
                  role: 'bruiser',
                  radius: baseMinionRadius,
                  scale: 1.0,
                  targetX: spawnX,
                  targetY: spawnY,
                  lane: enemyLane,
                  team: casterUnit.team,
                  // Top-level base stats read directly by EngineSummon.spawnMinion
                  health_max: 5,
                  health_current: 5,
                  attack_damage: 1,
                  attack_speed: 0.4,
                  attack_range: 1,
                  attack_target_count: 1,
                  attack_target_allowed: 'anything',
                  movespeed: 100,
                  defense: 0,
                  maxMinions: resolvedMaxMinions,
                  minionCapBehavior: 'REPLACE_OLDEST',
                  tetherMode: 'LANE_MARCH',
                  deathCascadeBehavior: 'DESPAWN',
                  hpScalingRatio: resolvedHpScalingRatio,
                  atkScalingRatio: resolvedAtkScalingRatio,
                  lifespan: resolvedLifespan
                };

                const minion = EngineSummon.spawnMinion(simulationState, casterUnit, minionSpec);
                if (minion) spawnedCount++;
              }
            }
          }
        } else {
          // Fallback telegraph handling if 0 deployed enemy units found
          const fallbackX = (target && typeof target.x === 'number') ? target.x : casterUnit.x;
          const fallbackY = (target && typeof target.y === 'number') ? target.y : casterUnit.y;
          if (typeof context.createTelegraph === 'function') {
            context.createTelegraph({
              shape: 'circle',
              x: fallbackX,
              y: fallbackY,
              radius: 50,
              duration: 0.6,
              color: 'rgba(168, 85, 247, 0.4)',
              caster: casterUnit
            });
          }
        }

        return {
          success: true,
          minionsSpawned: spawnedCount
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '004',
    name: 'Necromancer',
    icon: '💀',
    role: 'summoner',
    description: "Pair in back row behind a frontliner to spawn skeleton meatshields onto foes, countering burst, divers, and snipers. Avoid front/solo slots, cleave, piercing, and AoE.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High Stats: attack_range, movespeed
    // Low Stats: defense, attack_speed
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 100,
      health_current: 100,
      attack_damage: 15,
      attack_speed: 0.50,          // Low basic attack velocity (0.70 attacks/sec)
      attack_range: 5,             // High reach (5 grid tiles = 175px)
      attack_target_count: 1,      // Single-target basic attacks
      attack_target_allowed: 'anything',
      movespeed: 60,             // High movement speed (110 px/sec)
      defense: 5                  // Low physical armor rating
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Ranged homing shadow skull payload targeting distant foes
    // -------------------------------------------------------------------------
    projectile: {
      speed: 420,
      radius: 6,
      color: '#a855f7',
      trailColor: '#c084fc',
      particleColor: '#7e22ce',
      symbol: '💀',
      soundEffect: 'necro_bolt',
      sfxKey: 'necro_bolt',
      profile: 'homing',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));