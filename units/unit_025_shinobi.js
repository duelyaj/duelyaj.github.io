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
    globalScope.Unit_025_Shinobi = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves authoritative engine subsystems across execution contexts,
   * simulation state containers, and global scopes.
   * @param {Object} ctx - Execution context or options object.
   * @param {Object} simulationState - Active battle simulation state.
   * @returns {Object} Resolved subsystem references.
   */
  function resolveSubsystems(ctx, simulationState) {
    const contextObj = ctx || {};
    const ctxEngines = contextObj.engines || {};
    const simEngines = (simulationState && simulationState.engines) || {};
    const gThis = typeof globalThis !== 'undefined' ? globalThis : null;
    const win = typeof window !== 'undefined' ? window : null;
    const selfScope = typeof self !== 'undefined' ? self : null;
    const glob = typeof global !== 'undefined' ? global : null;

    function pick(name) {
      return contextObj[name] ||
             ctxEngines[name] ||
             simEngines[name] ||
             (simulationState && simulationState[name]) ||
             (gThis && gThis[name]) ||
             (win && win[name]) ||
             (selfScope && selfScope[name]) ||
             (glob && glob[name]) ||
             null;
    }

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineTargeting: pick('EngineTargeting'),
      EngineVFX: pick('EngineVFX'),
      EngineAudio: pick('EngineAudio')
    };
  }

  /**
   * Unwraps polymorphic { unit, position/slot } wrappers safely.
   */
  function unwrapEntity(entity, EngineUnit) {
    if (!entity) return null;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  /**
   * Evaluates whether a unit entity is alive and active in the arena.
   */
  function isEntityAlive(entity, EngineUnit) {
    if (!entity) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(entity);
    }
    const u = unwrapEntity(entity, null);
    if (!u) return false;
    if (
      entity.isDead || entity.despawned || entity.breached || entity.hasReachedZone ||
      u.isDead || u.despawned || u.breached || u.hasReachedZone
    ) {
      return false;
    }
    const hp =
      (u.main_stats && typeof u.main_stats.health_current === 'number') ? u.main_stats.health_current :
      (typeof u.health_current === 'number') ? u.health_current :
      (u.stats && typeof u.stats.health_current === 'number') ? u.stats.health_current :
      (entity.main_stats && typeof entity.main_stats.health_current === 'number') ? entity.main_stats.health_current :
      (typeof entity.health_current === 'number') ? entity.health_current : 0;

    return typeof hp === 'number' && isFinite(hp) && hp > 0;
  }

  /**
   * Resolves virtual arena width and height from simulationState or EngineArena bounds.
   */
  function resolveArenaBounds(simulationState, EngineArena) {
    const defaultWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
    const defaultHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;

    const width = (simulationState && (
      simulationState.arenaWidth ||
      simulationState.arena_width ||
      (simulationState.arenaConfig && simulationState.arenaConfig.width) ||
      (simulationState.arena && simulationState.arena.width)
    )) || defaultWidth;

    const height = (simulationState && (
      simulationState.arenaHeight ||
      simulationState.arena_height ||
      (simulationState.arenaConfig && simulationState.arenaConfig.height) ||
      (simulationState.arena && simulationState.arena.height)
    )) || defaultHeight;

    return { width: width, height: height };
  }

  /**
   * Normalizes a unit's lane to 'left' or 'right'.
   */
  function resolveNormalizedLane(entity, arenaWidth, EngineArena) {
    if (!entity) return 'right';
    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      return EngineArena.getStandardizedLane(entity, arenaWidth);
    }
    const u = unwrapEntity(entity, null) || entity;
    const rawLane =
      entity.lane ??
      (typeof entity.position === 'string' ? entity.position : undefined) ??
      u.lane ??
      (typeof u.position === 'string' ? u.position : undefined) ??
      '';
    const norm = String(rawLane).trim().toLowerCase();
    if (norm.includes('left') || norm === '1') return 'left';
    if (norm.includes('right') || norm === '2') return 'right';

    const x = (typeof entity.x === 'number' && isFinite(entity.x))
      ? entity.x
      : ((typeof u.x === 'number' && isFinite(u.x)) ? u.x : (arenaWidth * 0.75));
    return x < (arenaWidth / 2) ? 'left' : 'right';
  }

  /**
   * Checks whether Smoke Step has already been cast by this Shinobi instance.
   */
  function hasCastSmokeStep(caster, unwrappedCaster) {
    if (!caster) return true;
    if (caster._smokeStepUsed === true) return true;
    if (unwrappedCaster && unwrappedCaster._smokeStepUsed === true) return true;
    if (caster.abilityState && caster.abilityState.smoke_step && caster.abilityState.smoke_step.hasCasted === true) {
      return true;
    }
    if (
      unwrappedCaster &&
      unwrappedCaster.abilityState &&
      unwrappedCaster.abilityState.smoke_step &&
      unwrappedCaster.abilityState.smoke_step.hasCasted === true
    ) {
      return true;
    }
    return false;
  }

  /**
   * Marks Smoke Step as permanently expended for this Shinobi instance.
   */
  function markSmokeStepCast(caster, unwrappedCaster) {
    if (caster) {
      caster._smokeStepUsed = true;
      if (caster.abilityState && caster.abilityState.smoke_step) {
        caster.abilityState.smoke_step.hasCasted = true;
      }
    }
    if (unwrappedCaster) {
      unwrappedCaster._smokeStepUsed = true;
      if (unwrappedCaster.abilityState && unwrappedCaster.abilityState.smoke_step) {
        unwrappedCaster.abilityState.smoke_step.hasCasted = true;
      }
    }
  }

  /**
   * Collects deduplicated active entities from simulationState.
   */
  function getSimulationEntities(simulationState) {
    if (!simulationState) return [];
    const primary = Array.isArray(simulationState.entities) ? simulationState.entities : [];
    const secondary = Array.isArray(simulationState.units) ? simulationState.units : [];
    if (primary === secondary || secondary.length === 0) return primary;
    if (primary.length === 0) return secondary;

    const merged = primary.slice();
    for (let i = 0; i < secondary.length; i++) {
      if (merged.indexOf(secondary[i]) === -1) {
        merged.push(secondary[i]);
      }
    }
    return merged;
  }

  /**
   * Checks if the opposite lane has zero living enemy AND allied units.
   */
  function isOppositeLaneVacant(caster, unwrappedCaster, oppositeLane, arenaWidth, simulationState, EngineArena, EngineUnit) {
    if (!simulationState) return false;
    const entities = getSimulationEntities(simulationState);

    for (let i = 0; i < entities.length; i++) {
      const rawEntry = entities[i];
      if (!rawEntry) continue;

      const u = unwrapEntity(rawEntry, EngineUnit);
      if (!u || rawEntry === caster || u === caster || u === unwrappedCaster) continue;
      if (!isEntityAlive(rawEntry, EngineUnit)) continue;

      const unitLane = resolveNormalizedLane(rawEntry, arenaWidth, EngineArena);
      if (unitLane === oppositeLane) {
        return false;
      }
    }

    return true;
  }

  /**
   * Resolves the back-row deployment coordinates ('Left-Back' or 'Right-Back') for the caster's team.
   */
  function resolveOppositeBackSlot(caster, unwrappedCaster, oppositeLane, arenaWidth, arenaHeight, EngineArena) {
    const slotKey = oppositeLane === 'left' ? 'Left-Back' : 'Right-Back';
    const laneLabel = oppositeLane === 'left' ? 'Left Lane' : 'Right Lane';

    let normTeam = '';
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      normTeam = EngineArena.getNormalizedTeam(caster) || EngineArena.getNormalizedTeam(unwrappedCaster);
    }
    if (!normTeam) {
      const rawTeam = String(
        caster?.team ?? caster?.side ?? unwrappedCaster?.team ?? unwrappedCaster?.side ?? 'user'
      ).trim().toLowerCase();
      normTeam = (rawTeam === 'enemy' || rawTeam === 'ai') ? 'enemy' : 'user';
    }

    if (EngineArena && typeof EngineArena.getSlotCoordinates === 'function') {
      const slot = EngineArena.getSlotCoordinates(normTeam, slotKey);
      if (slot && typeof slot.x === 'number' && typeof slot.y === 'number') {
        const scaleX = arenaWidth / 1000;
        const scaleY = arenaHeight / 1250;
        return {
          x: slot.x * scaleX,
          y: slot.y * scaleY,
          lane: slot.lane || laneLabel,
          slotKey: slotKey,
          team: normTeam
        };
      }
    }

    const isEnemy = normTeam === 'enemy';
    return {
      x: oppositeLane === 'left' ? (arenaWidth * 0.25) : (arenaWidth * 0.75),
      y: isEnemy ? (arenaHeight * 0.20) : (arenaHeight * 0.80),
      lane: laneLabel,
      slotKey: slotKey,
      team: normTeam
    };
  }

  /**
   * Spawns puff particles for Smoke Step departure and arrival.
   */
  function emitSmokeCloudParticles(simulationState, EngineVFX, x, y) {
    if (!EngineVFX || typeof EngineVFX.spawnParticle !== 'function' || !simulationState) return;
    const count = 8;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count;
      const speed = 45 + (i % 3) * 20;
      EngineVFX.spawnParticle(simulationState, {
        type: 'smoke_puff',
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 === 0 ? '#64748b' : '#cbd5e1',
        radius: 8,
        alpha: 0.85,
        lifespan: 0.45
      });
    }
  }

  const abilityData = {
    smoke_step: {
      id: 'smoke_step',
      ability_name: 'Smoke Step',
      ability_description: 'Once per battle, teleports self to the back row of the opposite lane if it contains no allied or enemy units.',
      type: 'active',
      targetType: 'self',
      cooldown: 999999,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: true,
      soundEffect: 'confirm',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;

        if (!caster || !simulationState) return false;
        if (!isEntityAlive(caster, EngineUnit)) return false;

        const unwrappedCaster = unwrapEntity(caster, EngineUnit);
        if (hasCastSmokeStep(caster, unwrappedCaster)) return false;

        const bounds = resolveArenaBounds(simulationState, EngineArena);
        const currentLane = resolveNormalizedLane(caster, bounds.width, EngineArena);
        const oppositeLane = currentLane === 'left' ? 'right' : 'left';

        return isOppositeLaneVacant(
          caster,
          unwrappedCaster,
          oppositeLane,
          bounds.width,
          simulationState,
          EngineArena,
          EngineUnit
        );
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const subsystems = resolveSubsystems(ctx, simulationState);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;
        const EngineTargeting = subsystems.EngineTargeting;
        const EngineVFX = subsystems.EngineVFX;

        if (!caster || !simulationState || !isEntityAlive(caster, EngineUnit)) {
          return { success: false, reason: 'CASTER_DEAD' };
        }

        const unwrappedCaster = unwrapEntity(caster, EngineUnit);
        if (hasCastSmokeStep(caster, unwrappedCaster)) {
          return { success: false, reason: 'ALREADY_CASTED' };
        }

        const bounds = resolveArenaBounds(simulationState, EngineArena);
        const currentLane = resolveNormalizedLane(caster, bounds.width, EngineArena);
        const oppositeLane = currentLane === 'left' ? 'right' : 'left';

        const vacant = isOppositeLaneVacant(
          caster,
          unwrappedCaster,
          oppositeLane,
          bounds.width,
          simulationState,
          EngineArena,
          EngineUnit
        );

        if (!vacant) {
          return { success: false, reason: 'OPPOSITE_LANE_OCCUPIED' };
        }

        // Enforce single-cast limit immediately
        markSmokeStepCast(caster, unwrappedCaster);

        const departureX = caster.x;
        const departureY = caster.y;

        // 1. Departure Visual Effects
        const createBannerFn = ctx.createBanner || (EngineVFX && EngineVFX.createBanner);
        if (typeof createBannerFn === 'function') {
          createBannerFn(simulationState, {
            text: 'SMOKE STEP',
            abilityName: 'SMOKE STEP',
            icon: '🥷',
            caster: caster,
            duration: 1.2
          });
        }

        const createTelegraphFn = ctx.createTelegraph || (EngineVFX && EngineVFX.createTelegraph);
        if (typeof createTelegraphFn === 'function') {
          createTelegraphFn(simulationState, {
            shape: 'circle',
            x: departureX,
            y: departureY,
            radius: 48,
            duration: 0.6,
            color: 'rgba(100, 116, 139, 0.55)',
            strokeColor: '#475569',
            caster: caster
          });
        }

        if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simulationState, {
            x: departureX,
            y: departureY,
            radius: 12,
            maxRadius: 55,
            color: '#94a3b8',
            duration: 0.4
          });
        }
        emitSmokeCloudParticles(simulationState, EngineVFX, departureX, departureY);

        // 2. Resolve Back Position in Opposite Lane ('Left-Back' or 'Right-Back') & Teleport
        const dest = resolveOppositeBackSlot(
          caster,
          unwrappedCaster,
          oppositeLane,
          bounds.width,
          bounds.height,
          EngineArena
        );

        caster.x = dest.x;
        caster.y = dest.y;
        caster.lane = dest.lane;

        if (caster.position && typeof caster.position === 'object') {
          caster.position.x = dest.x;
          caster.position.y = dest.y;
        } else if (typeof caster.position === 'string') {
          caster.position = dest.slotKey;
        }

        if (unwrappedCaster && unwrappedCaster !== caster) {
          unwrappedCaster.x = dest.x;
          unwrappedCaster.y = dest.y;
          unwrappedCaster.lane = dest.lane;
        }

        if (caster.stats && typeof caster.stats === 'object') {
          caster.stats.lane = dest.lane;
        }

        // 3. Enforce Strict Lane Boundary Clamping
        if (EngineArena && typeof EngineArena.clampToLane === 'function') {
          EngineArena.clampToLane(caster, bounds.width, bounds.height);
        } else {
          const radius = (caster.model_config && caster.model_config.radius) || caster.radius || 55;
          const midX = bounds.width / 2;
          const minX = oppositeLane === 'left' ? radius : (midX + radius);
          const maxX = oppositeLane === 'left' ? (midX - radius) : (bounds.width - radius);
          caster.x = Math.max(minX, Math.min(maxX, caster.x));
          caster.y = Math.max(radius, Math.min(bounds.height - radius, caster.y));
        }

        // 4. Clear Stale Target Locks from Old Lane & Reset Forward Facing Angle
        if (EngineTargeting && typeof EngineTargeting.clearStaleTargetReferences === 'function') {
          EngineTargeting.clearStaleTargetReferences(caster);
        }
        caster.target = null;
        caster.currentTarget = null;
        caster.activeTarget = null;

        if (unwrappedCaster && unwrappedCaster !== caster) {
          unwrappedCaster.target = null;
          unwrappedCaster.currentTarget = null;
          unwrappedCaster.activeTarget = null;
        }

        caster.facingAngle = dest.team === 'enemy' ? (Math.PI / 2) : (-Math.PI / 2);

        // 5. Arrival Visual Effects
        if (typeof createTelegraphFn === 'function') {
          createTelegraphFn(simulationState, {
            shape: 'circle',
            x: caster.x,
            y: caster.y,
            radius: 48,
            duration: 0.6,
            color: 'rgba(100, 116, 139, 0.55)',
            strokeColor: '#475569',
            caster: caster
          });
        }

        if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simulationState, {
            x: caster.x,
            y: caster.y,
            radius: 12,
            maxRadius: 55,
            color: '#cbd5e1',
            duration: 0.4
          });
        }
        emitSmokeCloudParticles(simulationState, EngineVFX, caster.x, caster.y);

        return {
          success: true,
          fromLane: currentLane,
          toLane: oppositeLane,
          slot: dest.slotKey,
          x: caster.x,
          y: caster.y
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '025',
    name: 'Shinobi',
    icon: '🥷',
    role: 'bruiser',
   description: "Stack behind tanks with an empty opposite lane to Smoke Step into its back row and rush undefended lanes. Weak vs AoE, slows, disarms, CC, swarms & burst.",
   
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: attack_damage, attack_speed | Low: attack_range (melee), health_max, defense
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 180,
      health_current: 180,
      attack_damage: 80,
      attack_speed: 1.5,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 115,
      defense: 2
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Melee unit (attack_range = 1) -> projectile is null
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));