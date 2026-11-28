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
    globalScope.Unit_035_Starcaller = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const ENGINE_SUBSYSTEM_KEYS = [
    'EngineUnit',
    'EngineArena',
    'EngineTargeting',
    'EngineCombat',
    'EngineProjectile',
    'EngineVFX'
  ];

  // Helper: Resolve global scope safely for optional engine subsystem delegation
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Centralized engine subsystem resolver across context, simulationState, and global scope
  function resolveEngines(context, simulationState) {
    const ctx = (context && typeof context === 'object') ? context : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};
    const state = (simulationState && typeof simulationState === 'object') ? simulationState : {};
    const stateEngines = (state.engines && typeof state.engines === 'object') ? state.engines : {};
    const globalScope = getGlobalScope();

    const resolved = {};
    for (let i = 0; i < ENGINE_SUBSYSTEM_KEYS.length; i++) {
      const name = ENGINE_SUBSYSTEM_KEYS[i];
      resolved[name] =
        ctx[name] ||
        ctxEngines[name] ||
        stateEngines[name] ||
        state[name] ||
        (globalScope && globalScope[name]) ||
        null;
    }
    return resolved;
  }

  // Helper: Unwrap polymorphic { unit, position/slot } deployment wrappers via EngineUnit
  function unwrapUnitEntity(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  // Helper: Resolve canonical unit identifier via EngineUnit
  function resolveUnitId(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(obj);
    }
    if (obj === null || obj === undefined) return null;
    if (typeof obj === 'string' || typeof obj === 'number') return obj;
    if (typeof obj === 'object') {
      if (obj.instanceId !== undefined && obj.instanceId !== null) return obj.instanceId;
      if (obj.id !== undefined && obj.id !== null) return obj.id;
      if (obj.unit && typeof obj.unit === 'object') {
        if (obj.unit.instanceId !== undefined && obj.unit.instanceId !== null) return obj.unit.instanceId;
        if (obj.unit.id !== undefined && obj.unit.id !== null) return obj.unit.id;
      }
    }
    return null;
  }

  // Helper: Compare two unit references or wrappers for entity identity
  function isSameEntity(a, b, EngineUnit) {
    if (!a || !b) return false;
    const unwrappedA = unwrapUnitEntity(a, EngineUnit);
    const unwrappedB = unwrapUnitEntity(b, EngineUnit);
    if (a === b || unwrappedA === unwrappedB || a === unwrappedB || unwrappedA === b) {
      return true;
    }

    const idA = resolveUnitId(a, EngineUnit);
    const idB = resolveUnitId(b, EngineUnit);
    if (idA !== null && idB !== null && idA === idB) {
      const instA = (unwrappedA && unwrappedA.instanceId) || (a && a.instanceId);
      const instB = (unwrappedB && unwrappedB.instanceId) || (b && b.instanceId);
      if (instA || instB) {
        return instA === instB;
      }
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is dead, despawned, breached, or inactive via EngineUnit
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return !EngineUnit.isUnitAlive(unit);
    }

    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return true;
    if (
      unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true ||
      u.isDead === true || u.despawned === true || u.breached === true || u.hasReachedZone === true
    ) {
      return true;
    }
    if (u.main_stats && typeof u.main_stats.health_current === 'number' && u.main_stats.health_current <= 0) {
      return true;
    }
    if (typeof u.health_current === 'number' && u.health_current <= 0) {
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is currently alive and active via EngineUnit
  function isUnitAlive(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    return !isUnitInactive(unit, EngineUnit);
  }

  // Helper: Fallback team normalization when EngineArena is unavailable
  function getFallbackNormalizedTeam(unit, EngineUnit) {
    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return '';
    const raw = (u.team !== undefined && u.team !== null && String(u.team).trim() !== '')
      ? u.team
      : ((u.side !== undefined && u.side !== null) ? u.side : '');
    const str = String(raw).trim().toLowerCase();
    if (str === 'user' || str === 'player') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  // Helper: Verify unit is an opposing enemy relative to caster via EngineArena
  function isOpposingUnit(caster, unit, EngineArena, EngineUnit) {
    if (!caster || !unit || typeof unit !== 'object') return false;
    if (isSameEntity(caster, unit, EngineUnit)) return false;

    if (
      EngineArena &&
      typeof EngineArena.getNormalizedTeam === 'function' &&
      typeof EngineArena.isSameTeam === 'function'
    ) {
      const casterTeam = EngineArena.getNormalizedTeam(caster);
      const unitTeam = EngineArena.getNormalizedTeam(unit);
      if (!casterTeam || !unitTeam) return false;
      return !EngineArena.isSameTeam(caster, unit);
    }

    const casterTeam = getFallbackNormalizedTeam(caster, EngineUnit);
    const unitTeam = getFallbackNormalizedTeam(unit, EngineUnit);
    if (!casterTeam || !unitTeam) return false;
    return casterTeam !== unitTeam;
  }

  // Helper: Resolve standardized lane ('left' | 'right') via EngineArena
  function resolveStandardizedLane(unit, arenaWidth, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      return EngineArena.getStandardizedLane(unit, arenaWidth);
    }
    const u = unwrapUnitEntity(unit, EngineUnit);
    const rawLane = (u && u.lane !== undefined) ? u.lane : (unit && unit.lane !== undefined ? unit.lane : '');
    const str = String(rawLane || '').toLowerCase().trim();
    if (str.indexOf('left') !== -1 || str === '1') return 'left';
    if (str.indexOf('right') !== -1 || str === '2') return 'right';
    const x = (u && typeof u.x === 'number') ? u.x : (unit && typeof unit.x === 'number' ? unit.x : arenaWidth * 0.25);
    return x < (arenaWidth * 0.5) ? 'left' : 'right';
  }

  // Helper: Verify whether two units share the same lane via EngineArena
  function isSameLaneForCast(caster, unit, arenaWidth, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(caster, unit);
    }
    return resolveStandardizedLane(caster, arenaWidth, EngineArena, EngineUnit) ===
           resolveStandardizedLane(unit, arenaWidth, EngineArena, EngineUnit);
  }

  // Helper: Gather all living opposing units currently in the caster's lane
  function getSameLaneEnemies(caster, simulationState, engines) {
    const EngineUnit = engines.EngineUnit;
    const EngineArena = engines.EngineArena;

    if (!caster || isUnitInactive(caster, EngineUnit)) return [];

    const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
      (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
      1000;

    const rawEntities = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const results = [];
    const seen = new Set();

    for (let i = 0; i < rawEntities.length; i++) {
      const candidate = rawEntities[i];
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
      const unwrapped = unwrapUnitEntity(candidate, EngineUnit);
      if (!unwrapped || typeof unwrapped !== 'object' || seen.has(unwrapped)) continue;
      seen.add(unwrapped);

      if (!isOpposingUnit(caster, candidate, EngineArena, EngineUnit)) continue;
      if (!isUnitAlive(candidate, EngineUnit)) continue;
      if (!isSameLaneForCast(caster, candidate, arenaWidth, EngineArena, EngineUnit)) continue;

      results.push(unwrapped);
    }

    return results;
  }

  const abilityData = {
    comet_salvo: {
      id: 'comet_salvo',
      ability_name: 'Comet Salvo',
      ability_description: 'Launches 5 horizontally spaced star bolts across the same lane from the allied damage zone, dealing magic damage equal to 30% of distance traveled upon hitting the first enemy unit.',
      cooldown: 7.5,              // Cooldown in seconds
      castRange: 0,               // Global lane-wide cast (bolts launch from owner damage zone across full lane)
      sameLaneOnly: true,         // Travels strictly within the casting unit's assigned lane
      isPhysical: false,          // Astral magic projectiles (blocked by Silence, bypasses Disarm)
      soundEffect: 'comet_salvo_cast',

      // Nested Projectile Configuration Parameters (deep-merged by EngineAbilities.resolveConfig)
      projectileParams: {
        boltCount: 5,             // 5 horizontally aligned, equally spaced star bolts
        distanceDamageRatio: 0.30, // Deals magic damage equal to 30% of distance traveled
        speed: 560,               // Bolt travel speed in virtual px/sec
        radius: 10,               // Collision radius in virtual pixels
        size: 14,                 // Render glyph size in virtual pixels
        color: '#facc15',
        trailColor: '#fde047',
        particleColor: '#fef08a',
        ribbonColor: '#eab308',
        hasRibbon: true,
        symbol: '⭐',
        sfxKey: 'projectile_impact',
        soundEffect: 'projectile_impact'
      },

      // Custom Validation Gate: requires at least one living opposing enemy unit in the same lane
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const engines = resolveEngines(options, simulationState);
        if (isUnitInactive(caster, engines.EngineUnit)) {
          return false;
        }

        const laneEnemies = getSameLaneEnemies(caster, simulationState, engines);
        return laneEnemies.length >= 1;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const engines = resolveEngines(ctx, simulationState);
        const EngineUnit = engines.EngineUnit;
        const EngineArena = engines.EngineArena;
        const EngineCombat = engines.EngineCombat;
        const EngineProjectile = engines.EngineProjectile;
        const EngineVFX = engines.EngineVFX;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false };
        }

        const cfg = Object.assign({}, this, ctx, mergedConfig || {});
        const rawProj = Object.assign(
          {},
          this.projectileParams,
          (cfg.projectileParams && typeof cfg.projectileParams === 'object') ? cfg.projectileParams : {}
        );

        const boltCount = Math.max(1, Math.floor(Number(rawProj.boltCount) || 5));
        const distanceDamageRatio = (typeof rawProj.distanceDamageRatio === 'number' && Number.isFinite(rawProj.distanceDamageRatio) && rawProj.distanceDamageRatio > 0)
          ? rawProj.distanceDamageRatio
          : 0.30;
        const boltSpeed = (typeof rawProj.speed === 'number' && Number.isFinite(rawProj.speed) && rawProj.speed > 0)
          ? rawProj.speed
          : 560;
        const boltRadius = (typeof rawProj.radius === 'number' && Number.isFinite(rawProj.radius) && rawProj.radius > 0)
          ? rawProj.radius
          : 10;
        const boltSize = (typeof rawProj.size === 'number' && Number.isFinite(rawProj.size) && rawProj.size > 0)
          ? rawProj.size
          : 14;
        const boltColor = rawProj.color || '#facc15';
        const trailColor = rawProj.trailColor || '#fde047';
        const particleColor = rawProj.particleColor || '#fef08a';
        const ribbonColor = rawProj.ribbonColor || '#eab308';
        const boltSymbol = rawProj.symbol || '⭐';
        const impactSfxKey = rawProj.sfxKey || rawProj.soundEffect || 'projectile_impact';

        // 1. Resolve Virtual Arena Geometry, Lane Bounds & Damage Zone Endpoints
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
          (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
          1000;
        const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arena && simulationState.arena.height))) ||
          (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) ||
          1250;

        const standardizedLane = resolveStandardizedLane(caster, arenaWidth, EngineArena, EngineUnit);
        const laneLabel = standardizedLane === 'left' ? 'Left Lane' : 'Right Lane';
        const laneWidth = arenaWidth * 0.5;
        const laneStartX = standardizedLane === 'left' ? 0 : laneWidth;
        const laneCenterX = laneStartX + (laneWidth * 0.5);

        const casterTeam = EngineArena
          ? EngineArena.getNormalizedTeam(caster)
          : getFallbackNormalizedTeam(caster, EngineUnit);
        const isUserTeam = (casterTeam === 'user');

        // Bolts start at the player owner's damage zone and travel to the enemy owner's damage zone
        const damageZoneInset = 40;
        const startY = isUserTeam ? (arenaHeight - damageZoneInset) : damageZoneInset;
        const endY = isUserTeam ? damageZoneInset : (arenaHeight - damageZoneInset);
        const dirY = endY < startY ? -1 : 1;
        const travelDistance = Math.abs(endY - startY);
        const travelLifespan = travelDistance > 0 ? (travelDistance / boltSpeed) : 0.016;

        // 2. Display Ability Cast Banner
        const bannerPayload = {
          text: 'COMET SALVO',
          abilityName: 'Comet Salvo',
          icon: caster.icon || '⭐',
          caster: caster,
          duration: 1.2
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        // 3. Compute 5 Horizontally Aligned, Equally Spaced Launch Coordinates Within the Same Lane
        const horizontalStep = laneWidth / (boltCount + 1);
        const spawnedBolts = [];
        const fallbackEnemies = (!EngineProjectile || typeof EngineProjectile.spawnProjectile !== 'function')
          ? getSameLaneEnemies(caster, simulationState, engines)
          : null;
        const fallbackHitSet = fallbackEnemies ? new Set() : null;

        for (let i = 0; i < boltCount; i++) {
          const boltX = laneStartX + (horizontalStep * (i + 1));
          const originX = boltX;
          const originY = startY;

          // Emit launch sparkle at each star bolt's starting position
          if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
            EngineVFX.spawnParticle(simulationState, {
              type: 'star_launch',
              x: originX,
              y: originY,
              vx: 0,
              vy: dirY * (boltSpeed * 0.25),
              color: i % 2 === 0 ? boltColor : particleColor,
              radius: 6,
              alpha: 0.95,
              lifespan: 0.45
            });
          }

          if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
            let boltProj = null;
            boltProj = EngineProjectile.spawnProjectile(
              caster,
              { x: boltX, y: endY },
              {
                x: originX,
                y: originY,
                targetX: boltX,
                targetY: endY,
                team: casterTeam || 'user',
                lane: laneLabel,
                profile: 'linear',
                behavior: 'direct', // Disappears immediately upon hitting an enemy unit
                speed: boltSpeed,
                maxLifespan: travelLifespan,
                damage: Math.max(1, Math.round(travelDistance * distanceDamageRatio)),
                isStageBreach: false,
                isDamageZoneTarget: false,
                stageDamage: 0,
                targetZoneY: null,
                radius: boltRadius,
                size: boltSize,
                color: boltColor,
                trailColor: trailColor,
                particleColor: particleColor,
                hasRibbon: Boolean(rawProj.hasRibbon),
                ribbonColor: ribbonColor,
                ribbonWidth: boltRadius * 1.1,
                ribbonLength: 10,
                symbol: boltSymbol,
                sfxKey: impactSfxKey,
                soundEffect: impactSfxKey,
                onImpact: function (hitUnit, impactState) {
                  const activeState = impactState || simulationState;
                  if (
                    !hitUnit ||
                    hitUnit.isDamageZone ||
                    hitUnit.isStageBreach ||
                    !isUnitAlive(hitUnit, EngineUnit) ||
                    !isOpposingUnit(caster, hitUnit, EngineArena, EngineUnit)
                  ) {
                    return;
                  }

                  const impactX = (boltProj && typeof boltProj.x === 'number' && Number.isFinite(boltProj.x))
                    ? boltProj.x
                    : (typeof hitUnit.x === 'number' ? hitUnit.x : originX);
                  const impactY = (boltProj && typeof boltProj.y === 'number' && Number.isFinite(boltProj.y))
                    ? boltProj.y
                    : (typeof hitUnit.y === 'number' ? hitUnit.y : originY);

                  const distanceTraveled = Math.hypot(impactX - originX, impactY - originY);
                  const boltDamage = Math.max(1, distanceTraveled * distanceDamageRatio);

                  if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                    EngineCombat.calculateAndApplyDamage(caster, hitUnit, {
                      baseDamageOverride: boltDamage,
                      isMagic: true,
                      isPhysical: false
                    }, activeState);
                  }
                }
              },
              simulationState
            );

            if (boltProj) {
              spawnedBolts.push(boltProj);
            }
          } else if (
            fallbackEnemies &&
            EngineCombat &&
            typeof EngineCombat.calculateAndApplyDamage === 'function'
          ) {
            // Fallback resolution when EngineProjectile is not loaded in isolated tests
            let firstHit = null;
            let shortestTravel = Infinity;

            for (let eIdx = 0; eIdx < fallbackEnemies.length; eIdx++) {
              const enemy = fallbackEnemies[eIdx];
              if (
                !enemy ||
                enemy.isDamageZone ||
                enemy.isStageBreach ||
                fallbackHitSet.has(enemy) ||
                !isUnitAlive(enemy, EngineUnit) ||
                !isOpposingUnit(caster, enemy, EngineArena, EngineUnit)
              ) {
                continue;
              }

              const enemyRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
                ? EngineArena.getUnitRadius(enemy)
                : 45;
              const enemyX = typeof enemy.x === 'number' ? enemy.x : laneCenterX;
              const enemyY = typeof enemy.y === 'number' ? enemy.y : endY;

              if (Math.abs(enemyX - originX) <= (boltRadius + enemyRadius)) {
                const distFromOrigin = Math.abs(enemyY - originY);
                if (distFromOrigin < shortestTravel) {
                  shortestTravel = distFromOrigin;
                  firstHit = enemy;
                }
              }
            }

            if (firstHit) {
              fallbackHitSet.add(firstHit);
              const boltDamage = Math.max(1, shortestTravel * distanceDamageRatio);
              EngineCombat.calculateAndApplyDamage(caster, firstHit, {
                baseDamageOverride: boltDamage,
                isMagic: true,
                isPhysical: false
              }, simulationState);
            }
          }
        }

        return {
          success: true,
          bolts: spawnedBolts
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '035',
    name: 'Starcaller',
    icon: '⭐',
    role: 'artillery',
    description: "Pair behind tanks to fire 5 lane-wide star bolts every 7.5s, dealing 30% distance traveled as magic damage to punish backlines & wide lines. Weak vs rushers, divers & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: move_speed | Low: defense, attack_damage
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 300,
      health_current: 300,
      attack_damage: 24,          // Low stat: weak basic attack damage
      attack_speed: 1.0,
      attack_range: 8,            // Standard artillery range: 8 grid tiles * 35px = 280px
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 115,             // High stat: fast movement speed in px/sec
      defense: 5                  // Low stat: fragile armor
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 540,
      radius: 5,
      color: '#facc15',
      trailColor: '#fde047',
      particleColor: '#fef08a',
      symbol: '⭐',
      sfxKey: 'ranged_attack',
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