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
    globalScope.Unit_018_Woodtreant = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves the active global scope safely across browser, worker, and Node environments.
   *
   * @returns {Object} Global scope object.
   */
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  /**
   * Safely resolves refactored engine subsystems from ExecutionContext, simulationState, or global scope.
   *
   * @param {Object} [state] - Master battle simulation state.
   * @param {Object} [context] - Optional ExecutionContext passed to ability.execute.
   * @returns {Object} Resolved engine subsystem references and visual helper delegates.
   */
  function resolveSubsystems(state, context) {
    const g = getGlobalScope();
    const ctx = (context && typeof context === 'object') ? context : {};
    const stateEngines = (state && state.engines && typeof state.engines === 'object') ? state.engines : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};

    const EngineAbilities = ctx.EngineAbilities || ctxEngines.EngineAbilities || stateEngines.EngineAbilities || (state && state.EngineAbilities) || g.EngineAbilities || null;
    const fromAbilities = (EngineAbilities && typeof EngineAbilities.resolveEngineSubsystems === 'function')
      ? (EngineAbilities.resolveEngineSubsystems(state) || {})
      : {};

    return {
      EngineAbilities: EngineAbilities,
      EngineArena: ctx.EngineArena || ctxEngines.EngineArena || stateEngines.EngineArena || fromAbilities.EngineArena || (state && state.EngineArena) || g.EngineArena || null,
      EngineCombat: ctx.EngineCombat || ctxEngines.EngineCombat || stateEngines.EngineCombat || fromAbilities.EngineCombat || (state && state.EngineCombat) || g.EngineCombat || null,
      EngineStatus: ctx.EngineStatus || ctxEngines.EngineStatus || stateEngines.EngineStatus || fromAbilities.EngineStatus || (state && state.EngineStatus) || g.EngineStatus || null,
      EngineTargeting: ctx.EngineTargeting || ctxEngines.EngineTargeting || stateEngines.EngineTargeting || fromAbilities.EngineTargeting || (state && state.EngineTargeting) || g.EngineTargeting || null,
      EngineUnit: ctx.EngineUnit || ctxEngines.EngineUnit || stateEngines.EngineUnit || fromAbilities.EngineUnit || (state && state.EngineUnit) || g.EngineUnit || null,
      EngineVFX: ctx.EngineVFX || ctxEngines.EngineVFX || stateEngines.EngineVFX || fromAbilities.EngineVFX || (state && state.EngineVFX) || g.EngineVFX || null,
      createBanner: typeof ctx.createBanner === 'function' ? ctx.createBanner : null,
      createTelegraph: typeof ctx.createTelegraph === 'function' ? ctx.createTelegraph : null,
      addFloatingText: typeof ctx.addFloatingText === 'function' ? ctx.addFloatingText : null
    };
  }

  /**
   * Determines whether an object represents a unit entity rather than a plain coordinate point.
   *
   * @param {*} obj - Candidate reference.
   * @returns {boolean} True if obj looks like a unit entity.
   */
  function isUnitEntity(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Boolean(
      obj.team ||
      obj.side ||
      obj.main_stats ||
      typeof obj.health_current === 'number' ||
      obj.instanceId ||
      obj.id ||
      (obj.unit && typeof obj.unit === 'object')
    );
  }

  /**
   * Checks unit vitality via EngineUnit.isUnitAlive / EngineUnit.isUnitInactive.
   *
   * @param {Object} unit - Unit entity reference.
   * @param {Object|null} EngineUnit - EngineUnit subsystem reference.
   * @returns {boolean} True if the unit is alive and active.
   */
  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return false;
    const hp = unit.main_stats?.health_current ?? unit.health_current ?? 0;
    return hp > 0;
  }

  /**
   * Resolves Root Slam's directional angle and all valid enemy units inside the rotated strike zone.
   *
   * @param {Object} caster - Casting Woodtreant unit.
   * @param {Object|null} target - Explicit target reference.
   * @param {Object} simulationState - Master battle simulation state.
   * @param {Object} mergedConfig - Resolved ability configuration.
   * @param {Object} subsystems - Resolved engine subsystems.
   * @returns {{ width: number, height: number, facingAngle: number, enemies: Array<Object> }}
   */
  function resolveStrikeZoneTargets(caster, target, simulationState, mergedConfig, subsystems) {
    const cfg = mergedConfig || {};
    const { EngineArena, EngineTargeting, EngineUnit } = subsystems;

    const width = (typeof cfg.width === 'number' && !isNaN(cfg.width)) ? cfg.width : 200;
    const height = (typeof cfg.height === 'number' && !isNaN(cfg.height)) ? cfg.height : 180;
    const halfWidth = width / 2;

    const targetCandidates = [target, caster.target, caster.currentTarget, caster.activeTarget];
    let targetUnit = null;
    for (let i = 0; i < targetCandidates.length; i++) {
      const candidate = targetCandidates[i];
      if (!candidate || typeof candidate !== 'object') continue;
      if (typeof candidate.x !== 'number' || isNaN(candidate.x) || typeof candidate.y !== 'number' || isNaN(candidate.y)) {
        continue;
      }

      if (isUnitEntity(candidate)) {
        if (!isUnitAlive(candidate, EngineUnit)) continue;
        if (EngineArena && typeof EngineArena.isSameTeam === 'function' && EngineArena.isSameTeam(caster, candidate)) {
          continue;
        }
        if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function' && !EngineTargeting.isTargetable(candidate, caster)) {
          continue;
        }
        if (EngineArena && typeof EngineArena.isSameLane === 'function' && !EngineArena.isSameLane(caster, candidate)) {
          continue;
        }
      }

      targetUnit = candidate;
      break;
    }

    let facingAngle;
    if (targetUnit && (targetUnit.x !== caster.x || targetUnit.y !== caster.y)) {
      facingAngle = Math.atan2(targetUnit.y - caster.y, targetUnit.x - caster.x);
    } else if (typeof caster.facingAngle === 'number' && !isNaN(caster.facingAngle)) {
      facingAngle = caster.facingAngle;
    } else {
      const isUser = (EngineArena && typeof EngineArena.isUserSide === 'function')
        ? EngineArena.isUserSide(caster)
        : (caster.team === 'user' || caster.side === 'user' || caster.team === 'player' || caster.side === 'player');
      facingAngle = isUser ? -Math.PI / 2 : Math.PI / 2;
    }

    const cosNegTheta = Math.cos(-facingAngle);
    const sinNegTheta = Math.sin(-facingAngle);

    const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const enemies = entities.filter(function (e) {
      if (!e || e === caster) return false;
      if (!isUnitAlive(e, EngineUnit)) return false;

      if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
        if (EngineArena.isSameTeam(caster, e)) return false;
      } else if ((e.team || e.side) === (caster.team || caster.side)) {
        return false;
      }

      if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
        if (!EngineTargeting.isTargetable(e, caster)) return false;
      }

      if (EngineArena && typeof EngineArena.isSameLane === 'function') {
        if (!EngineArena.isSameLane(caster, e)) return false;
      }

      const dx = e.x - caster.x;
      const dy = e.y - caster.y;

      const xLocal = dx * cosNegTheta - dy * sinNegTheta;
      const yLocal = dx * sinNegTheta + dy * cosNegTheta;

      const enemyRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
        ? EngineArena.getUnitRadius(e)
        : (e.model_config?.radius ? (e.model_config.radius * (e.model_config.scale || 1)) : (e.radius || 0));

      return (
        xLocal >= -halfWidth - enemyRadius &&
        xLocal <= halfWidth + enemyRadius &&
        yLocal >= -enemyRadius &&
        yLocal <= height + enemyRadius
      );
    });

    return {
      width: width,
      height: height,
      facingAngle: facingAngle,
      enemies: enemies
    };
  }

  const abilityData = {
    root_slam: {
      id: 'root_slam',
      type: 'active',
      isPassive: false,
      name: 'Root Slam',
      ability_name: 'Root Slam',
      ability_description: 'Slams the ground in front of self, dealing 1.5x of attack damage and Disarming same-lane enemies for 5.0s.',
      cooldown: 6.0,              // Cooldown in seconds
      castRange: 6,               // Range in grid tiles (6 * 35 = 210px)
      width: 200,                 // Scaled strike zone width
      height: 180,                // Scaled strike zone height
      sameLaneOnly: true,         // Restricts targeting strictly to caster's assigned lane
      isPhysical: true,           // Physical ability (disabled by Disarm, bypasses Silence)
      soundEffect: 'confirm',     // Valid SystemAudio SFX key

      // Crowd control configuration preventing basic attacks (Disarm) with lifecycle hooks
      statusParams: {
        id: 'disarm_roots',
        name: 'Root Slam Disarm',
        type: 'debuff',
        isDebuff: true,
        ccType: 'disarm',
        isCrowdControl: true,
        stackingMode: 'REFRESH',
        duration: 5.0,
        tickInterval: 0.5,
        tags: ['Debuff', 'CrowdControl', 'Physical'],

        // On Status Application: Floating text and root/leaf feet particle ring
        onApply: function (target, status, source, state) {
          if (!target) return;
          const subsystems = resolveSubsystems(state);
          const { EngineVFX, EngineUnit } = subsystems;
          const targetId = (EngineUnit && typeof EngineUnit.getUnitId === 'function')
            ? EngineUnit.getUnitId(target)
            : (target.instanceId ?? target.id ?? null);

          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(state, {
              text: '🌱 DISARMED',
              x: target.x,
              y: target.y - 20,
              color: '#22c55e',
              targetId: targetId
            });
          } else if (state && typeof state.addFloatingText === 'function') {
            state.addFloatingText({
              text: '🌱 DISARMED',
              x: target.x,
              y: target.y - 20,
              color: '#22c55e',
              targetId: targetId
            });
          }

          if (state && EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
            const particleCount = 10;
            const ringRadius = 20;
            for (let i = 0; i < particleCount; i++) {
              const angle = (i / particleCount) * Math.PI * 2;
              const px = target.x + Math.cos(angle) * ringRadius;
              const py = target.y + Math.sin(angle) * ringRadius;
              const color = (i % 2 === 0) ? '#22c55e' : '#15803d';
              EngineVFX.spawnParticle(state, {
                x: px,
                y: py,
                vx: (Math.random() - 0.5) * 10,
                vy: -15 - Math.random() * 15,
                radius: 2 + Math.random() * 2,
                color: color,
                lifespan: 0.6 + Math.random() * 0.3,
                alpha: 1.0
              });
            }
          }
        },

        // On Status Tick: Periodic rising ambient leaf particles
        onTick: function (target, status, dt, state) {
          if (!target || !state) return;
          const { EngineVFX } = resolveSubsystems(state);
          if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
            for (let i = 0; i < 2; i++) {
              const offsetX = (Math.random() - 0.5) * 24;
              const offsetY = (Math.random() - 0.5) * 12;
              const color = Math.random() > 0.4 ? '#22c55e' : '#15803d';
              EngineVFX.spawnParticle(state, {
                x: target.x + offsetX,
                y: target.y + offsetY,
                vx: (Math.random() - 0.5) * 8,
                vy: -20 - Math.random() * 15,
                radius: 2 + Math.random() * 2,
                color: color,
                lifespan: 0.5 + Math.random() * 0.2,
                alpha: 0.8
              });
            }
          }
        },

        // On Status Expiration: Leaf dispersion particle effect
        onRemove: function (target, status, state) {
          if (!target || !state) return;
          const { EngineVFX } = resolveSubsystems(state);
          if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
            for (let i = 0; i < 8; i++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = 20 + Math.random() * 40;
              const color = Math.random() > 0.5 ? '#86efac' : '#15803d';
              EngineVFX.spawnParticle(state, {
                x: target.x,
                y: target.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed + 10,
                radius: 2 + Math.random() * 2,
                color: color,
                lifespan: 0.4 + Math.random() * 0.2,
                alpha: 0.7
              });
            }
          }
        }
      },

      // Custom Validation Gate to prevent wasted cooldown casts
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(simulationState);
        const { EngineTargeting, EngineUnit } = subsystems;

        // 1. Caster vitality check
        if (!isUnitAlive(caster, EngineUnit)) return false;

        // 2. Reject if explicit target unit is not targetable (dead, stealthed, untargetable, or invulnerable)
        if (target && isUnitEntity(target) && EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
          if (!EngineTargeting.isTargetable(target, caster)) return false;
        }

        // 3. Verify at least one valid enemy exists within the rotated rectangular strike zone
        const resolved = resolveStrikeZoneTargets(caster, target, simulationState, mergedConfig, subsystems);
        return resolved.enemies.length > 0;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const cfg = mergedConfig || {};
        const subsystems = resolveSubsystems(simulationState, context);
        const {
          EngineCombat,
          EngineStatus,
          EngineVFX,
          EngineTargeting,
          EngineUnit,
          createBanner,
          createTelegraph
        } = subsystems;

        if (!isUnitAlive(caster, EngineUnit)) {
          return { success: false, targetsHit: 0 };
        }

        if (target && isUnitEntity(target) && EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
          if (!EngineTargeting.isTargetable(target, caster)) {
            return { success: false, targetsHit: 0 };
          }
        }

        // 1. Visual Banner Notification
        const bannerParams = {
          text: 'ROOT SLAM',
          abilityName: 'Root Slam',
          icon: '🪵',
          caster: caster,
          duration: 1.5
        };
        if (typeof createBanner === 'function') {
          createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // 2. Compute Strike Zone Dimensions, Facing Direction Angle & Affected Enemies
        const resolved = resolveStrikeZoneTargets(caster, target, simulationState, cfg, subsystems);
        const width = resolved.width;
        const height = resolved.height;
        const facingAngle = resolved.facingAngle;
        const targetEnemies = resolved.enemies;

        // Turn caster to face target unit upon cast
        caster.facingAngle = facingAngle;

        // 3. Area Visual Telegraph Creation (oriented towards facingAngle)
        const telegraphParams = {
          shape: 'rectangle',
          x: caster.x,
          y: caster.y,
          angle: facingAngle,
          width: width,
          height: height,
          duration: 0.6,
          color: 'rgba(34, 197, 94, 0.35)',
          strokeColor: '#22c55e',
          caster: caster
        };
        if (typeof createTelegraph === 'function') {
          createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        const attackDamage = (caster.main_stats && typeof caster.main_stats.attack_damage === 'number')
          ? caster.main_stats.attack_damage
          : (typeof caster.attack_damage === 'number' ? caster.attack_damage : 55);
        const rawDamage = attackDamage * 1.5;
        const statusConfig = cfg.statusParams || abilityData.root_slam.statusParams;

        // 4. Apply Damage, Disarm Status, and Visual Burst/Shockwave Effects to Affected Enemies
        targetEnemies.forEach(function (enemyUnit) {
          // Apply physical damage
          if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
            EngineCombat.calculateAndApplyDamage(caster, enemyUnit, {
              baseDamageOverride: rawDamage,
              isPhysical: true
            }, simulationState);
          }

          // Apply Disarm status effect
          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && statusConfig) {
            EngineStatus.applyStatusEffect(enemyUnit, statusConfig, caster, simulationState);
          }

          // Spawn ground-burst particles on impact
          if (simulationState && EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
            for (let p = 0; p < 12; p++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = 40 + Math.random() * 80;
              const color = Math.random() > 0.5 ? '#22c55e' : '#15803d';
              EngineVFX.spawnParticle(simulationState, {
                x: enemyUnit.x,
                y: enemyUnit.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                radius: 3 + Math.random() * 3,
                color: color,
                lifespan: 0.5 + Math.random() * 0.3,
                alpha: 1.0
              });
            }
          }

          // Spawn impact shockwave ring on impact
          if (simulationState && EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
            EngineVFX.spawnShockwave(simulationState, {
              shape: 'circle',
              x: enemyUnit.x,
              y: enemyUnit.y,
              radius: 10,
              maxRadius: 40,
              expandSpeed: 80,
              duration: 0.4,
              color: '#22c55e',
              alpha: 0.8
            });
          }
        });

        return { success: true, targetsHit: targetEnemies.length };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '018',
    name: 'Woodtreant',
    icon: '🪵',
    role: 'bruiser',
    description: "Root Slam cleaves and disarms melee fighters, rapid strikers & divers for 5s. Weak vs magic burst, ranged snipers, slows & swarms.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 400,
      health_current: 400,
      attack_damage: 55,          // High Stat: High physical melee damage per hit
      attack_speed: 0.9,          // Slower, heavy attacks per second
      attack_range: 1,            // Low Stat: 1 grid unit (35px) melee reach
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 60,              // Base velocity in px/sec
      defense: 5                  // Low Stat: Low base armor rating
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Set to null as unit is strictly melee (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS AND FUNCTIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));