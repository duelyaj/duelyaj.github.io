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
    globalScope.Unit_027_Bombardier = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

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

  function isUnitInactiveSafe(unit, engineUnit) {
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return engineUnit.isUnitInactive(unit);
    }
    if (!unit || typeof unit !== 'object') return true;
    const unwrapped = unwrapEntity(unit, null);
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return true;
    if (unwrapped && (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone)) return true;
    const curHP = unwrapped?.main_stats?.health_current ??
                  unwrapped?.health_current ??
                  unit?.main_stats?.health_current ??
                  unit?.health_current ??
                  0;
    return !Number.isFinite(curHP) || curHP <= 0;
  }

  function isValidEnemyUnitTarget(casterUnit, candidate, engineUnit, engineArena, engineTargeting) {
    if (!casterUnit || !candidate || typeof candidate !== 'object') return false;
    const targetUnit = unwrapEntity(candidate, engineUnit);
    if (!targetUnit || targetUnit === casterUnit) return false;

    // Must represent a unit entity (exclude pure coordinate points or damage zones)
    const hasUnitVitality =
      (targetUnit.main_stats && typeof targetUnit.main_stats.health_current === 'number') ||
      typeof targetUnit.health_current === 'number';
    if (!hasUnitVitality) return false;

    if (isUnitInactiveSafe(targetUnit, engineUnit)) return false;

    const isEnemy = (engineArena && typeof engineArena.isSameTeam === 'function')
      ? !engineArena.isSameTeam(casterUnit, targetUnit)
      : (targetUnit.team !== casterUnit.team);
    if (!isEnemy) return false;

    if (engineTargeting && typeof engineTargeting.isTargetable === 'function') {
      if (!engineTargeting.isTargetable(targetUnit, casterUnit)) return false;
    }

    return true;
  }

  function spawnBombExplosionVFX(simulationState, bombUnit, x, y, radius, blastColor, EngineVFX) {
    const targetBomb = bombUnit ? (unwrapEntity(bombUnit, null) || bombUnit) : null;
    if (targetBomb && targetBomb._explosionParticlesSpawned) return;
    if (bombUnit && bombUnit._explosionParticlesSpawned) return;

    if (targetBomb) targetBomb._explosionParticlesSpawned = true;
    if (bombUnit) bombUnit._explosionParticlesSpawned = true;

    const vfx = EngineVFX || resolveSubsystem('EngineVFX', null, simulationState);
    const originX = Number.isFinite(x) ? x : (typeof targetBomb?.x === 'number' ? targetBomb.x : 0);
    const originY = Number.isFinite(y) ? y : (typeof targetBomb?.y === 'number' ? targetBomb.y : 0);
    const blastRadius = (Number.isFinite(radius) && radius > 0) ? radius : 95;

    const palette = ['#f97316', '#ef4444', '#facc15', '#fb923c', '#fef08a', '#ffffff'];
    if (blastColor && palette.indexOf(blastColor) === -1) {
      palette[0] = blastColor;
    }

    const outerSparkCount = 18;
    const innerEmberCount = 12;
    const totalParticles = outerSparkCount + innerEmberCount; // 30 particles

    for (let i = 0; i < totalParticles; i++) {
      const isOuterSpark = i < outerSparkCount;
      const ringIndex = isOuterSpark ? i : (i - outerSparkCount);
      const ringTotal = isOuterSpark ? outerSparkCount : innerEmberCount;
      const phaseOffset = isOuterSpark ? 0 : 0.5;

      const angle = ((ringIndex + phaseOffset) / ringTotal) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const speed = isOuterSpark
        ? (160 + Math.random() * 160) // 160–320 px/s fast outer sparks
        : (50 + Math.random() * 100); // 50–150 px/s inner fireballs/embers
      const pRadius = isOuterSpark
        ? Number((3 + Math.random() * 2.5).toFixed(2))
        : Number((5 + Math.random() * 3).toFixed(2));
      const lifespan = isOuterSpark
        ? Number((0.35 + Math.random() * 0.25).toFixed(3))
        : Number((0.45 + Math.random() * 0.30).toFixed(3));
      const color = palette[(i + Math.floor(Math.random() * 2)) % palette.length];

      const jitterDist = Math.random() * 6;
      const px = originX + Math.cos(angle) * jitterDist;
      const py = originY + Math.sin(angle) * jitterDist;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;

      const particleParams = {
        type: 'impact_burst',
        isBurst: true,
        isImpact: true,
        trail: true,
        x: px,
        y: py,
        vx: vx,
        vy: vy,
        radius: pRadius,
        size: pRadius,
        color: color,
        alpha: 1.0,
        lifespan: lifespan
      };

      if (vfx && typeof vfx.spawnParticle === 'function') {
        vfx.spawnParticle(simulationState, particleParams);
      } else if (simulationState) {
        if (!Array.isArray(simulationState.particles)) {
          simulationState.particles = [];
        }
        simulationState.particles.push({
          id: 'part_bomb_' + Date.now() + '_' + i,
          active: true,
          type: particleParams.type,
          isBurst: particleParams.isBurst,
          isImpact: particleParams.isImpact,
          trail: particleParams.trail,
          x: particleParams.x,
          y: particleParams.y,
          vx: particleParams.vx,
          vy: particleParams.vy,
          radius: particleParams.radius,
          size: particleParams.size,
          color: particleParams.color,
          alpha: particleParams.alpha,
          lifespan: particleParams.lifespan,
          maxLife: particleParams.lifespan,
          life: particleParams.lifespan,
          elapsed: 0
        });
      }
    }

    // Crisp inner bright core shockwave flash
    if (vfx && typeof vfx.spawnShockwave === 'function') {
      vfx.spawnShockwave(simulationState, {
        shape: 'circle',
        x: originX,
        y: originY,
        radius: 8,
        maxRadius: Math.round(blastRadius * 0.65),
        color: '#facc15',
        lineWidth: 3.5,
        duration: 0.25
      });
    }
  }

  function buildBombUnitAbilities(explosionDamage, explosionRadius) {
    return {
      detonate: {
        id: 'detonate',
        type: 'active',
        targetType: 'enemy',
        ability_name: 'Detonate',
        ability_description: 'Immediately explodes and dies upon attacking an enemy unit, dealing area-of-effect damage.',
        cooldown: 0.1,
        castRange: 1,
        sameLaneOnly: true,
        isPhysical: true,
        soundEffect: 'error',
        volume: 0.9,

        aoeParams: {
          radius: explosionRadius,
          damage: explosionDamage,
          color: '#f97316'
        },

        canCast: function (caster, target, simulationState, options, mergedConfig) {
          if (!caster || !target) return false;

          const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
          const EngineArena = resolveSubsystem('EngineArena', null, simulationState);
          const EngineTargeting = resolveSubsystem('EngineTargeting', null, simulationState);

          const bombUnit = unwrapEntity(caster, EngineUnit);
          if (!bombUnit || bombUnit._bombExploded || bombUnit._sacrificeExploded) return false;
          if (isUnitInactiveSafe(bombUnit, EngineUnit)) return false;

          return isValidEnemyUnitTarget(bombUnit, target, EngineUnit, EngineArena, EngineTargeting);
        },

        execute: function (caster, target, simulationState, context, mergedConfig) {
          const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
          const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
          const EngineCombat = resolveSubsystem('EngineCombat', context, simulationState);
          const EngineArena = resolveSubsystem('EngineArena', context, simulationState);
          const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

          const bombUnit = unwrapEntity(caster, EngineUnit) || caster;
          if (!bombUnit || bombUnit._bombExploded || bombUnit._sacrificeExploded) {
            return { success: false };
          }

          // Mark as detonated immediately to guarantee single-trigger execution
          bombUnit._bombExploded = true;
          if (caster && caster !== bombUnit) {
            caster._bombExploded = true;
          }

          const cfg = mergedConfig || {};
          const radius = cfg.aoeParams?.radius ?? explosionRadius ?? 95;
          const damage = cfg.aoeParams?.damage ?? explosionDamage ?? 48;
          const blastColor = cfg.aoeParams?.color ?? '#f97316';
          const bombX = typeof bombUnit.x === 'number' ? bombUnit.x : 0;
          const bombY = typeof bombUnit.y === 'number' ? bombUnit.y : 0;

          // 1. Trigger AoE explosion via EngineSummon.sacrificeExplode (or direct fallback)
          if (EngineSummon && typeof EngineSummon.sacrificeExplode === 'function') {
            EngineSummon.sacrificeExplode(simulationState, bombUnit, {
              radius: radius,
              damage: damage,
              color: blastColor
            });
          } else {
            bombUnit._sacrificeExploded = true;
            const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];

            for (let i = 0; i < entities.length; i++) {
              const enemy = unwrapEntity(entities[i], EngineUnit);
              if (!enemy || isUnitInactiveSafe(enemy, EngineUnit)) continue;

              const isEnemy = (EngineArena && typeof EngineArena.isSameTeam === 'function')
                ? !EngineArena.isSameTeam(bombUnit, enemy)
                : (enemy.team !== bombUnit.team);
              if (!isEnemy) continue;

              if (EngineArena && typeof EngineArena.isSameLane === 'function') {
                if (!EngineArena.isSameLane(bombUnit, enemy)) continue;
              }

              const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
                ? EngineArena.getDistance(bombUnit, enemy)
                : Math.hypot((enemy.x || 0) - bombX, (enemy.y || 0) - bombY);

              if (dist <= radius && EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                EngineCombat.calculateAndApplyDamage(
                  bombUnit,
                  enemy,
                  {
                    baseDamageOverride: damage,
                    isAoE: true,
                    isExplosion: true
                  },
                  simulationState
                );
              }
            }

            if (EngineVFX) {
              if (typeof EngineVFX.spawnShockwave === 'function') {
                EngineVFX.spawnShockwave(simulationState, {
                  shape: 'circle',
                  x: bombX,
                  y: bombY,
                  radius: 12,
                  maxRadius: radius,
                  color: blastColor,
                  duration: 0.35
                });
              }
              if (typeof EngineVFX.spawnFloatingText === 'function') {
                EngineVFX.spawnFloatingText(simulationState, {
                  text: 'BOOM!',
                  x: bombX,
                  y: bombY - 25,
                  color: blastColor,
                  isCrit: true
                });
              }
            }
          }

          // 2. Spawn high-visibility radial particle burst & core shockwave on explosion
          spawnBombExplosionVFX(simulationState, bombUnit, bombX, bombY, radius, blastColor, EngineVFX);

          // 3. Immediately kill and despawn the bomb unit after detonation
          if (EngineSummon && typeof EngineSummon.despawnMinion === 'function' && !bombUnit.despawned) {
            EngineSummon.despawnMinion(simulationState, bombUnit, 'BOMB_DETONATION');
          }

          if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
            EngineUnit.syncHealth(bombUnit, 0);
          }
          bombUnit.health_current = 0;
          bombUnit.isDead = true;
          if (bombUnit.main_stats) {
            bombUnit.main_stats.health_current = 0;
          }
          if (caster && caster !== bombUnit) {
            caster.health_current = 0;
            caster.isDead = true;
            if (caster.main_stats) {
              caster.main_stats.health_current = 0;
            }
          }

          return {
            success: true,
            detonated: true,
            damage: damage,
            radius: radius
          };
        }
      }
    };
  }

  const abilityData = {
    deploy_bombs: {
      id: 'deploy_bombs',
      type: 'active',
      targetType: 'self',
      ability_name: 'Deploy Bombs',
      ability_description: 'Summons 3 💣 Bombs (10% HP, max 6) in the same lane that detonate on attack, dealing 50 + 0.75x Attack Damage in an AoE.',
      cooldown: 6.0,
      castRange: 5,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'confirm',
      volume: 0.85,

      summonParams: {
        minionType: 'bomb_unit',
        bombCount: 3,
        maxMinions: 6,
        minionCapBehavior: 'SACRIFICE_EXPLODE',
        hpScalingRatio: 0.10,
        atkScalingRatio: 0.0,
        explosionBaseDamage: 50.0,
        explosionAtkRatio: 0.75,
        explosionRadius: 95,
        lifespan: 12.0,
        tetherMode: 'LANE_MARCH',
        deathCascadeBehavior: 'DESPAWN'
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        return !isUnitInactiveSafe(caster, EngineUnit);
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const cfg = mergedConfig || {};
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', context, simulationState);
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

        const casterUnit = unwrapEntity(caster, EngineUnit) || caster;
        if (!casterUnit || isUnitInactiveSafe(casterUnit, EngineUnit)) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        // 1. Visual Banner Announcement
        const bannerParams = {
          text: 'DEPLOY BOMBS',
          icon: '💣',
          caster: casterUnit,
          duration: 1.2
        };
        if (typeof context?.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // 2. Resolve Arena Dimensions, Lane, and Forward Deployment Origin
        const defaultArenaWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
        const defaultArenaHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arenaConfig && simulationState.arenaConfig.width) || (simulationState.arena && simulationState.arena.width))) || defaultArenaWidth;
        const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arenaConfig && simulationState.arenaConfig.height) || (simulationState.arena && simulationState.arena.height))) || defaultArenaHeight;

        const casterX = typeof casterUnit.x === 'number' ? casterUnit.x : 250;
        const casterY = typeof casterUnit.y === 'number' ? casterUnit.y : 750;
        const casterLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
          ? EngineArena.getStandardizedLane(casterUnit, arenaWidth)
          : (casterUnit.lane || 'Left Lane');

        const isUserTeam = (EngineArena && typeof EngineArena.isUserSide === 'function')
          ? EngineArena.isUserSide(casterUnit)
          : (String(casterUnit.team || casterUnit.side || 'user').toLowerCase() === 'user');
        const forwardDir = isUserTeam ? -1 : 1;

        const deployOriginY = casterY + forwardDir * 35;

        // 3. Telegraph Deployment Zone Ahead of Bombardier
        const telegraphParams = {
          shape: 'circle',
          x: casterX,
          y: deployOriginY,
          radius: 65,
          duration: 0.6,
          color: 'rgba(249, 115, 22, 0.35)',
          strokeColor: '#f97316',
          caster: casterUnit
        };
        if (typeof context?.createTelegraph === 'function') {
          context.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        // 4. Spawn 3 Volatile 💣 Bomb Units in Same Lane
        const sParams = cfg.summonParams || abilityData.deploy_bombs.summonParams;
        const bombCount = sParams.bombCount ?? 3;
        const maxMinions = sParams.maxMinions ?? 6;
        const hpScalingRatio = sParams.hpScalingRatio ?? 0.10;
        const atkScalingRatio = sParams.atkScalingRatio ?? 0.0;
        const lifespan = sParams.lifespan ?? 12.0;
        const explosionRadius = sParams.explosionRadius ?? 95;
        const casterAtk = casterUnit.main_stats?.attack_damage ?? casterUnit.attack_damage ?? 14;
        const explosionDamage = Math.round(
          (sParams.explosionBaseDamage ?? 37.5) + casterAtk * (sParams.explosionAtkRatio ?? 0.75)
        );

        const baseBombRadius = 20;
        const bombScale = 1.17;
        const effectiveBombRadius = Math.round(baseBombRadius * bombScale * 1.15);
        const horizontalOffsets = [-36, 0, 36];

        const handleBombDespawn = function (minion, reason, stateArg) {
          const activeState = stateArg || simulationState;
          const targetBomb = unwrapEntity(minion, EngineUnit) || minion;
          if (!targetBomb) return;
          if (reason === 'SACRIFICE_EXPLODE' || targetBomb._sacrificeExploded || targetBomb._bombExploded) {
            const bx = typeof targetBomb.x === 'number' ? targetBomb.x : 0;
            const by = typeof targetBomb.y === 'number' ? targetBomb.y : 0;
            const vfxSub = resolveSubsystem('EngineVFX', context, activeState);
            spawnBombExplosionVFX(activeState, targetBomb, bx, by, explosionRadius, '#f97316', vfxSub);
          }
        };

        let spawnedCount = 0;

        if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
          for (let i = 0; i < bombCount; i++) {
            const offsetX = horizontalOffsets[i % horizontalOffsets.length];
            let spawnX = casterX + offsetX;
            let spawnY = deployOriginY;

            if (EngineArena && typeof EngineArena.clampToLane === 'function') {
              const clamped = EngineArena.clampToLane(
                spawnX,
                spawnY,
                effectiveBombRadius,
                casterLane,
                arenaWidth,
                arenaHeight
              );
              if (clamped) {
                spawnX = clamped.x;
                spawnY = clamped.y;
              }
            }

            const bombSpec = {
              minionType: 'bomb_unit',
              id: 'bomb_unit',
              name: 'Bomb',
              icon: '💣',
              role: 'bruiser',
              radius: baseBombRadius,
              scale: bombScale,
              targetX: spawnX,
              targetY: spawnY,
              lane: casterLane,
              team: casterUnit.team,

              // Base Bomb Unit Stats
              health_max: 45,
              health_current: 45,
              attack_damage: 1,
              attack_speed: 1.5,
              attack_range: 1,
              attack_target_count: 1,
              attack_target_allowed: 'anything',
              movespeed: 145,
              defense: 0,

              // Summon Lifecycle & Cap Rules
              maxMinions: maxMinions,
              minionCapBehavior: 'SACRIFICE_EXPLODE',
              explosionConfig: {
                radius: explosionRadius,
                damage: explosionDamage,
                color: '#f97316'
              },
              tetherMode: 'LANE_MARCH',
              deathCascadeBehavior: 'DESPAWN',
              hpScalingRatio: hpScalingRatio,
              atkScalingRatio: atkScalingRatio,
              lifespan: lifespan,
              onDespawn: handleBombDespawn,

              // Detonate immediately on attacking an enemy unit
              ability: buildBombUnitAbilities(explosionDamage, explosionRadius)
            };

            const bombMinion = EngineSummon.spawnMinion(simulationState, casterUnit, bombSpec);
            if (bombMinion) {
              const unwrappedBomb = unwrapEntity(bombMinion, EngineUnit) || bombMinion;
              unwrappedBomb._bombExploded = false;
              unwrappedBomb._explosionParticlesSpawned = false;
              unwrappedBomb.onDespawn = handleBombDespawn;
              bombMinion._bombExploded = false;
              bombMinion._explosionParticlesSpawned = false;
              bombMinion.onDespawn = handleBombDespawn;
              spawnedCount++;
            }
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
    id: '027',
    name: 'Bombardier',
    icon: '💣',
    role: 'summoner',
    description: "Pair behind tanks to spawn 3 fast AoE bombs every 6s (max 6), shredding swarms & backliners. Weak vs heavy armor, piercing, slows, stealth & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High Stats: health_max, attack_range
    // Low Stats: attack_damage, attack_speed, movespeed
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 520,            // High durability
      health_current: 520,
      attack_damage: 14,          // Low direct basic attack damage
      attack_speed: 0.65,         // Low basic attack speed (0.65 attacks/sec)
      attack_range: 5,            // High reach (5 grid tiles = 175px)
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 65,              // Low movement speed (65 px/sec)
      defense: 16                 // Balanced armor rating
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Lobbed mini-bomb shell for long-range basic attacks
    // -------------------------------------------------------------------------
    projectile: {
      speed: 380,
      radius: 6,
      color: '#f97316',
      trailColor: '#fb923c',
      particleColor: '#ea580c',
      symbol: '💣',
      soundEffect: 'ranged_attack',
      sfxKey: 'ranged_attack',
      profile: 'lobbed',
      flightTime: 0.45,
      maxHeight: 55,
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));