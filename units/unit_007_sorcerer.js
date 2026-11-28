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
    globalScope.Unit_007_Sorcerer = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function lookupFromGlobals(name) {
    if (typeof globalThis !== 'undefined' && globalThis && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window && window[name]) return window[name];
    if (typeof self !== 'undefined' && self && self[name]) return self[name];
    if (typeof global !== 'undefined' && global && global[name]) return global[name];
    return null;
  }

  function hasEntityCollection(stateObj) {
    return Boolean(
      stateObj &&
      typeof stateObj === 'object' &&
      (Array.isArray(stateObj.entities) || Array.isArray(stateObj.units))
    );
  }

  function resolveSimulationState(simulationState, context, engines) {
    if (Array.isArray(simulationState)) {
      return { entities: simulationState, units: simulationState };
    }
    if (hasEntityCollection(simulationState)) {
      return simulationState;
    }

    const ctx = (context && typeof context === 'object') ? context : null;
    if (ctx && hasEntityCollection(ctx.simulationState)) {
      return ctx.simulationState;
    }

    const EngineCore = (engines && engines.EngineCore) || lookupFromGlobals('EngineCore');
    if (EngineCore && typeof EngineCore.getBattleData === 'function') {
      const battleData = EngineCore.getBattleData();
      if (hasEntityCollection(battleData)) {
        return battleData;
      }
    }

    const globalSim = lookupFromGlobals('simulationState');
    if (hasEntityCollection(globalSim)) {
      return globalSim;
    }

    const globalBattleData = lookupFromGlobals('activeBattleData');
    if (hasEntityCollection(globalBattleData)) {
      return globalBattleData;
    }

    return (simulationState && typeof simulationState === 'object') ? simulationState : null;
  }

  function resolveEngines(simulationState, context) {
    const sim = (simulationState && typeof simulationState === 'object') ? simulationState : null;
    const ctx = (context && typeof context === 'object') ? context : null;
    const ctxEngines = (ctx && ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : null;
    const simEngines = (sim && sim.engines && typeof sim.engines === 'object') ? sim.engines : null;

    const EngineCore =
      (ctx && ctx.EngineCore) ||
      (ctxEngines && ctxEngines.EngineCore) ||
      (simEngines && simEngines.EngineCore) ||
      (sim && sim.EngineCore) ||
      lookupFromGlobals('EngineCore') ||
      null;

    const activeBattleData = (!sim && EngineCore && typeof EngineCore.getBattleData === 'function')
      ? EngineCore.getBattleData()
      : null;
    const stateForSubsystems = sim || (activeBattleData && typeof activeBattleData === 'object' ? activeBattleData : null);
    const activeEngines = (stateForSubsystems && stateForSubsystems.engines && typeof stateForSubsystems.engines === 'object')
      ? stateForSubsystems.engines
      : null;

    const EngineAbilities =
      (ctx && ctx.EngineAbilities) ||
      (ctxEngines && ctxEngines.EngineAbilities) ||
      (simEngines && simEngines.EngineAbilities) ||
      (activeEngines && activeEngines.EngineAbilities) ||
      (stateForSubsystems && stateForSubsystems.EngineAbilities) ||
      lookupFromGlobals('EngineAbilities') ||
      null;

    const baseMap = (EngineAbilities && typeof EngineAbilities.resolveEngineSubsystems === 'function')
      ? (EngineAbilities.resolveEngineSubsystems(stateForSubsystems) || {})
      : {};

    function pick(name) {
      return (
        (ctx && ctx[name]) ||
        (ctxEngines && ctxEngines[name]) ||
        (simEngines && simEngines[name]) ||
        (activeEngines && activeEngines[name]) ||
        (stateForSubsystems && stateForSubsystems[name]) ||
        baseMap[name] ||
        lookupFromGlobals(name) ||
        null
      );
    }

    return {
      EngineAbilities: EngineAbilities,
      EngineArena: pick('EngineArena'),
      EngineCombat: pick('EngineCombat'),
      EngineCore: EngineCore,
      EngineProjectile: pick('EngineProjectile'),
      EngineTargeting: pick('EngineTargeting'),
      EngineUnit: pick('EngineUnit'),
      EngineVFX: pick('EngineVFX')
    };
  }

  function unwrapEntity(entity, engines) {
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity && typeof entity === 'object' && entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function resolveEntityId(entity, engines) {
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(entity);
    }
    const unwrapped = unwrapEntity(entity, engines);
    if (!unwrapped || typeof unwrapped !== 'object') return null;
    if (entity && entity.instanceId !== undefined && entity.instanceId !== null) return entity.instanceId;
    if (unwrapped.instanceId !== undefined && unwrapped.instanceId !== null) return unwrapped.instanceId;
    if (entity && entity.id !== undefined && entity.id !== null) return entity.id;
    if (unwrapped.id !== undefined && unwrapped.id !== null) return unwrapped.id;
    return null;
  }

  function checkUnitAlive(entity, engines) {
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(entity);
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(entity);
    }
    const u = unwrapEntity(entity, engines);
    if (!u || typeof u !== 'object') return false;
    if (entity.isDead === true || entity.despawned === true || entity.breached === true || entity.hasReachedZone === true) return false;
    if (u.isDead === true || u.despawned === true || u.breached === true || u.hasReachedZone === true) return false;
    const hp = (u.main_stats && typeof u.main_stats.health_current === 'number')
      ? u.main_stats.health_current
      : u.health_current;
    return typeof hp === 'number' && Number.isFinite(hp) && hp > 0;
  }

  function getEntityCoords(entity, engines) {
    if (!entity || typeof entity !== 'object') return null;
    if (Array.isArray(entity) && entity.length >= 2 &&
        typeof entity[0] === 'number' && Number.isFinite(entity[0]) &&
        typeof entity[1] === 'number' && Number.isFinite(entity[1])) {
      return { x: entity[0], y: entity[1] };
    }
    if (typeof entity.x === 'number' && Number.isFinite(entity.x) &&
        typeof entity.y === 'number' && Number.isFinite(entity.y)) {
      return { x: entity.x, y: entity.y };
    }
    if (entity.position &&
        typeof entity.position.x === 'number' && Number.isFinite(entity.position.x) &&
        typeof entity.position.y === 'number' && Number.isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    const unwrapped = unwrapEntity(entity, engines);
    if (unwrapped && unwrapped !== entity && typeof unwrapped === 'object') {
      if (typeof unwrapped.x === 'number' && Number.isFinite(unwrapped.x) &&
          typeof unwrapped.y === 'number' && Number.isFinite(unwrapped.y)) {
        return { x: unwrapped.x, y: unwrapped.y };
      }
      if (unwrapped.position &&
          typeof unwrapped.position.x === 'number' && Number.isFinite(unwrapped.position.x) &&
          typeof unwrapped.position.y === 'number' && Number.isFinite(unwrapped.position.y)) {
        return { x: unwrapped.position.x, y: unwrapped.position.y };
      }
    }
    return null;
  }

  function isUnitObject(obj, engines) {
    const u = unwrapEntity(obj, engines);
    if (!u || typeof u !== 'object' || Array.isArray(u)) return false;
    return Boolean(
      u.id ||
      u.instanceId ||
      u.lane ||
      u.team !== undefined ||
      u.side !== undefined ||
      (u.main_stats && u.main_stats.health_max !== undefined) ||
      u.health_max !== undefined ||
      u.isUnit
    );
  }

  function isExplicitlyUntargetableOrInvulnerable(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isUntargetable || unit.untargetable || unit.isInvulnerable || unit.invulnerable) {
      return true;
    }
    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        const id = String(s.id || '').toLowerCase();
        if (id === 'untargetable' || id === 'invulnerable' || id === 'divine_shield') return true;
        if (Array.isArray(s.tags)) {
          for (let j = 0; j < s.tags.length; j++) {
            const tag = String(s.tags[j] || '').toLowerCase();
            if (tag === 'untargetable' || tag === 'invulnerable') return true;
          }
        }
      }
    }
    return false;
  }

  function resolveArenaWidth(simulationState, EngineArena) {
    if (simulationState && typeof simulationState === 'object') {
      if (typeof simulationState.arenaWidth === 'number' && Number.isFinite(simulationState.arenaWidth)) {
        return simulationState.arenaWidth;
      }
      if (simulationState.arenaConfig && typeof simulationState.arenaConfig.width === 'number' && Number.isFinite(simulationState.arenaConfig.width)) {
        return simulationState.arenaConfig.width;
      }
      if (simulationState.arena && typeof simulationState.arena.width === 'number' && Number.isFinite(simulationState.arena.width)) {
        return simulationState.arena.width;
      }
    }
    return (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
  }

  function resolveEffectiveAbilityConfig(caster, optionsOrContext, mergedConfig, engines) {
    if (mergedConfig && typeof mergedConfig === 'object') {
      return mergedConfig;
    }
    const unwrappedCaster = unwrapEntity(caster, engines);
    const directAbilityCfg = caster && caster.ability && caster.ability.arcane_orb;
    const unwrappedAbilityCfg = (unwrappedCaster && unwrappedCaster !== caster && unwrappedCaster.ability && unwrappedCaster.ability.arcane_orb)
      ? unwrappedCaster.ability.arcane_orb
      : null;

    let unitAbilityCfg;
    if (directAbilityCfg && typeof directAbilityCfg === 'object' && unwrappedAbilityCfg && typeof unwrappedAbilityCfg === 'object') {
      unitAbilityCfg = Object.assign({}, unwrappedAbilityCfg, directAbilityCfg);
    } else if (directAbilityCfg && typeof directAbilityCfg === 'object') {
      unitAbilityCfg = directAbilityCfg;
    } else if (unwrappedAbilityCfg && typeof unwrappedAbilityCfg === 'object') {
      unitAbilityCfg = unwrappedAbilityCfg;
    }

    const EngineAbilities = engines && engines.EngineAbilities;
    if (EngineAbilities && typeof EngineAbilities.resolveConfig === 'function') {
      return EngineAbilities.resolveConfig(abilityData.arcane_orb, unitAbilityCfg, optionsOrContext);
    }
    return Object.assign(
      {},
      abilityData.arcane_orb,
      unitAbilityCfg || {},
      optionsOrContext && typeof optionsOrContext === 'object' ? optionsOrContext : {},
      optionsOrContext && optionsOrContext.configOverride && typeof optionsOrContext.configOverride === 'object'
        ? optionsOrContext.configOverride
        : {}
    );
  }

  function getValidArcaneOrbTargets(caster, target, simulationState, effectiveConfig, engines) {
    if (!checkUnitAlive(caster, engines)) return [];

    const EngineArena = engines && engines.EngineArena;
    const EngineTargeting = engines && engines.EngineTargeting;
    const resolvedState = resolveSimulationState(simulationState, null, engines);

    const casterCoords = getEntityCoords(caster, engines);
    if (!casterCoords) return [];

    const arenaWidth = resolveArenaWidth(resolvedState, EngineArena);
    const unwrappedCaster = unwrapEntity(caster, engines);
    const casterId = resolveEntityId(caster, engines);
    const casterTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
      ? EngineArena.getNormalizedTeam(caster)
      : (EngineArena && typeof EngineArena.normalizeTeam === 'function'
          ? EngineArena.normalizeTeam(unwrappedCaster.team !== undefined ? unwrappedCaster.team : unwrappedCaster.side)
          : String(unwrappedCaster.team !== undefined ? unwrappedCaster.team : (unwrappedCaster.side || '')).trim().toLowerCase());

    if (!casterTeam) return [];

    const casterLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
      ? EngineArena.getStandardizedLane(caster, arenaWidth)
      : '';

    const rawCastRange = (effectiveConfig && typeof effectiveConfig.castRange === 'number' && Number.isFinite(effectiveConfig.castRange))
      ? effectiveConfig.castRange
      : abilityData.arcane_orb.castRange;
    const baseRangePx = rawCastRange > 0
      ? (rawCastRange <= 15
          ? (EngineArena && typeof EngineArena.getPixelRange === 'function'
              ? EngineArena.getPixelRange(rawCastRange)
              : rawCastRange * 35)
          : rawCastRange)
      : 0;

    const sameLaneOnly = effectiveConfig && effectiveConfig.sameLaneOnly !== undefined
      ? Boolean(effectiveConfig.sameLaneOnly)
      : true;
    const canTargetStealth = Boolean(effectiveConfig && (effectiveConfig.canTargetStealth || effectiveConfig.detectsStealth));

    const rawEntities = (resolvedState && (resolvedState.entities || resolvedState.units)) || [];
    const candidates = Array.isArray(rawEntities) ? rawEntities.slice() : [];

    if (isUnitObject(target, engines) && candidates.indexOf(target) === -1) {
      candidates.push(target);
    }

    const seenObjects = new Set();
    const seenIds = new Set();
    const validEntries = [];

    for (let i = 0; i < candidates.length; i++) {
      const rawUnit = candidates[i];
      if (!rawUnit || typeof rawUnit !== 'object') continue;
      if (seenObjects.has(rawUnit)) continue;
      seenObjects.add(rawUnit);

      const unit = unwrapEntity(rawUnit, engines);
      if (!unit || typeof unit !== 'object') continue;
      if (unit !== rawUnit) {
        if (seenObjects.has(unit)) continue;
        seenObjects.add(unit);
      }

      if (!isUnitObject(rawUnit, engines)) continue;

      // Exclude self
      if (rawUnit === caster || unit === caster || unit === unwrappedCaster) continue;
      const unitId = resolveEntityId(rawUnit, engines);
      if (casterId !== null && unitId !== null && casterId === unitId) continue;
      if (unitId !== null) {
        if (seenIds.has(unitId)) continue;
        seenIds.add(unitId);
      }

      // 1. Enemy unit check (opposing team via EngineArena)
      const unitTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
        ? EngineArena.getNormalizedTeam(rawUnit)
        : (EngineArena && typeof EngineArena.normalizeTeam === 'function'
            ? EngineArena.normalizeTeam(unit.team !== undefined ? unit.team : unit.side)
            : String(unit.team !== undefined ? unit.team : (unit.side || '')).trim().toLowerCase());
      if (!unitTeam) continue;

      const sameTeam = (EngineArena && typeof EngineArena.isSameTeam === 'function')
        ? EngineArena.isSameTeam(caster, rawUnit)
        : (casterTeam === unitTeam);
      if (sameTeam) continue;

      // 2. Alive check via EngineUnit
      if (!checkUnitAlive(rawUnit, engines)) continue;

      // 3. Targetability & stealth filtering via EngineTargeting
      if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
        if (!EngineTargeting.isTargetable(rawUnit, caster)) {
          if (!canTargetStealth || isExplicitlyUntargetableOrInvulnerable(rawUnit) || isExplicitlyUntargetableOrInvulnerable(unit)) {
            continue;
          }
        }
      } else if (!canTargetStealth && Boolean(rawUnit.isStealthed || rawUnit.stealth || unit.isStealthed || unit.stealth)) {
        continue;
      }

      // 4. Same lane check via EngineArena
      if (sameLaneOnly && EngineArena && typeof EngineArena.getStandardizedLane === 'function' && typeof EngineArena.isSameLane === 'function') {
        const targetLane = EngineArena.getStandardizedLane(rawUnit, arenaWidth);
        if (!EngineArena.isSameLane(casterLane, targetLane)) continue;
      }

      // 5. Within ability cast range check via EngineArena
      const unitCoords = getEntityCoords(rawUnit, engines);
      if (!unitCoords) continue;

      const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
        ? EngineArena.getDistance(caster, rawUnit)
        : Math.hypot(unitCoords.x - casterCoords.x, unitCoords.y - casterCoords.y);
      if (!Number.isFinite(dist)) continue;

      const defaultRadius = (EngineArena && typeof EngineArena.DEFAULT_UNIT_RADIUS === 'number')
        ? EngineArena.DEFAULT_UNIT_RADIUS
        : 55;
      const targetRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
        ? EngineArena.getUnitRadius(rawUnit, defaultRadius)
        : defaultRadius;
      const maxRangePx = rawCastRange > 0 ? (baseRangePx + targetRadius) : Infinity;

      if (dist > maxRangePx) continue;

      validEntries.push({ unit: rawUnit, dist: dist });
    }

    validEntries.sort(function (a, b) {
      return a.dist - b.dist;
    });

    return validEntries.map(function (entry) {
      return entry.unit;
    });
  }

  const abilityData = {
    arcane_orb: {
      id: 'arcane_orb',
      ability_name: 'Arcane Orb',
      ability_description: 'Fires 5 piercing orbs in a 100° cone, dealing 2.2x of attack damage to all same-lane enemies hit.',
      targetType: 'enemy',
      cooldown: 3.0,
      castRange: 7,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'arcane_orb_cast',
      volume: 1.0,

      projectileParams: {
        speed: 350,
        radius: 14,
        color: '#a855f7',
        trailColor: '#d8b4fe',
        particleColor: '#e9d5ff',
        symbol: '🔮',
        profile: 'piercing',
        pierceCount: 999,
        behavior: 'direct'
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const engines = resolveEngines(simulationState, options);
        if (!checkUnitAlive(caster, engines)) return false;

        const resolvedState = resolveSimulationState(simulationState, options, engines);
        const effectiveConfig = resolveEffectiveAbilityConfig(caster, options, mergedConfig, engines);
        const validTargets = getValidArcaneOrbTargets(caster, target, resolvedState, effectiveConfig, engines);
        return validTargets.length >= 1;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const engines = resolveEngines(simulationState, ctx);
        const resolvedState = resolveSimulationState(simulationState, ctx, engines);
        const cfg = resolveEffectiveAbilityConfig(caster, ctx, mergedConfig, engines);

        if (!checkUnitAlive(caster, engines)) {
          return { success: false };
        }

        const validTargets = getValidArcaneOrbTargets(caster, target, resolvedState, cfg, engines);
        if (validTargets.length === 0) {
          return { success: false };
        }

        const EngineArena = engines.EngineArena;
        const EngineCombat = engines.EngineCombat;
        const EngineProjectile = engines.EngineProjectile;
        const EngineTargeting = engines.EngineTargeting;
        const EngineUnit = engines.EngineUnit;
        const EngineVFX = engines.EngineVFX;

        const unwrappedCaster = unwrapEntity(caster, engines);
        const unwrappedPassedTarget = target ? unwrapEntity(target, engines) : null;

        // Resolve aimTarget: prefer target if in validTargets (direct or unwrapped), else closest qualifying enemy
        let aimTarget = validTargets[0];
        let matchedTargetInValid = false;
        if (target) {
          if (validTargets.indexOf(target) !== -1) {
            aimTarget = target;
            matchedTargetInValid = true;
          } else {
            for (let i = 0; i < validTargets.length; i++) {
              if (unwrapEntity(validTargets[i], engines) === unwrappedPassedTarget) {
                aimTarget = validTargets[i];
                matchedTargetInValid = true;
                break;
              }
            }
          }
        }

        const passedPointCoords = (!matchedTargetInValid && target && !isUnitObject(target, engines))
          ? getEntityCoords(target, engines)
          : null;
        const aimCoords = passedPointCoords || getEntityCoords(aimTarget, engines);
        const casterCoords = getEntityCoords(caster, engines) || {
          x: unwrappedCaster.x || 0,
          y: unwrappedCaster.y || 0
        };

        // 1. Determine Facing Angle (baseAngle) aimed at qualifying enemy or target coordinates
        let baseAngle;
        if (aimCoords && (aimCoords.x !== casterCoords.x || aimCoords.y !== casterCoords.y)) {
          baseAngle = Math.atan2(aimCoords.y - casterCoords.y, aimCoords.x - casterCoords.x);
          caster.facingAngle = baseAngle;
          if (unwrappedCaster && unwrappedCaster !== caster) {
            unwrappedCaster.facingAngle = baseAngle;
          }
        } else if (typeof unwrappedCaster.facingAngle === 'number' && Number.isFinite(unwrappedCaster.facingAngle)) {
          baseAngle = unwrappedCaster.facingAngle;
        } else {
          const normTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
            ? EngineArena.getNormalizedTeam(caster)
            : (EngineArena && typeof EngineArena.normalizeTeam === 'function'
                ? EngineArena.normalizeTeam(unwrappedCaster.team !== undefined ? unwrappedCaster.team : unwrappedCaster.side)
                : String(unwrappedCaster.team !== undefined ? unwrappedCaster.team : (unwrappedCaster.side || '')).trim().toLowerCase());
          baseAngle = (normTeam === 'user') ? -Math.PI / 2 : Math.PI / 2;
        }

        // 2. Trajectory Angles: 5-angle spread (40°, 65°, 90°, 115°, 140° relative to facing direction)
        const relativeAnglesInDegrees = [40, 65, 90, 115, 140];
        const angles = relativeAnglesInDegrees.map(function (deg) {
          return baseAngle + ((deg - 90) * Math.PI / 180);
        });

        // Safe Base Damage Resolution
        const baseAtk = unwrappedCaster.main_stats?.attack_damage ?? unwrappedCaster.attack_damage ?? 25;
        const damageAmount = baseAtk * 2.2;

        // 3. Trigger Visual Banner (audio is dispatched once by EngineAbilities.executeAbility)
        const bannerPayload = {
          text: 'ARCANE ORB',
          abilityName: cfg.ability_name || 'Arcane Orb',
          icon: cfg.icon || '🔮',
          caster: caster,
          duration: 1.2
        };

        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(resolvedState, bannerPayload);
        }

        const rawCastRange = (typeof cfg.castRange === 'number' && Number.isFinite(cfg.castRange)) ? cfg.castRange : 7;
        const lineLength = rawCastRange > 0
          ? (rawCastRange <= 15
              ? (EngineArena && typeof EngineArena.getPixelRange === 'function'
                  ? EngineArena.getPixelRange(rawCastRange)
                  : rawCastRange * 35)
              : rawCastRange)
          : 0;

        // 4. Launch 5 Fan-Spread Arcane Orb Projectiles
        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          angles.forEach(function (theta) {
            const destX = casterCoords.x + Math.cos(theta) * lineLength;
            const destY = casterCoords.y + Math.sin(theta) * lineLength;

            const orbSpec = Object.assign({}, abilityData.arcane_orb.projectileParams, cfg.projectileParams || {}, {
              profile: 'piercing',
              pierceCount: 999,
              behavior: 'direct',
              damage: damageAmount,
              isPhysical: false,
              maxLifespan: 4.0,
              onImpact: function (hitTarget, state) {
                if (!hitTarget) return;
                const activeState = resolveSimulationState(state, ctx, engines) || resolvedState;
                const impactEngines = resolveEngines(activeState, ctx);
                const unitEngine = impactEngines.EngineUnit || EngineUnit;
                const targetAlive = (unitEngine && typeof unitEngine.isUnitAlive === 'function')
                  ? unitEngine.isUnitAlive(hitTarget)
                  : checkUnitAlive(hitTarget, impactEngines);

                if (!targetAlive) return;

                const combatEngine = impactEngines.EngineCombat || EngineCombat;
                if (combatEngine && typeof combatEngine.calculateAndApplyDamage === 'function') {
                  combatEngine.calculateAndApplyDamage(caster, hitTarget, {
                    baseDamageOverride: damageAmount,
                    isMagic: true,
                    isPhysical: false,
                    damageType: 'magic'
                  }, activeState);
                }
              }
            });

            EngineProjectile.spawnProjectile(caster, { x: destX, y: destY }, orbSpec, resolvedState);
          });
        } else if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
          // Fallback AoE calculation aligned with canCast reach (lineLength + targetRadius)
          const arenaWidth = resolveArenaWidth(resolvedState, EngineArena);
          const casterId = resolveEntityId(caster, engines);
          const casterLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
            ? EngineArena.getStandardizedLane(caster, arenaWidth)
            : '';
          const sameLaneOnly = cfg && cfg.sameLaneOnly !== undefined ? Boolean(cfg.sameLaneOnly) : true;
          const canTargetStealth = Boolean(cfg && (cfg.canTargetStealth || cfg.detectsStealth));
          const defaultRadius = (EngineArena && typeof EngineArena.DEFAULT_UNIT_RADIUS === 'number')
            ? EngineArena.DEFAULT_UNIT_RADIUS
            : 55;

          const units = (resolvedState && (resolvedState.entities || resolvedState.units)) || [];
          const hitUnits = new Set();
          const hitIds = new Set();

          units.forEach(function (rawUnit) {
            if (!rawUnit || typeof rawUnit !== 'object') return;
            const unit = unwrapEntity(rawUnit, engines);
            if (!unit || typeof unit !== 'object') return;
            if (!isUnitObject(rawUnit, engines)) return;

            if (rawUnit === caster || unit === caster || unit === unwrappedCaster) return;
            const unitId = resolveEntityId(rawUnit, engines);
            if (casterId !== null && unitId !== null && casterId === unitId) return;

            // Team check via EngineArena
            const casterTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
              ? EngineArena.getNormalizedTeam(caster)
              : '';
            const unitTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
              ? EngineArena.getNormalizedTeam(rawUnit)
              : '';
            if (casterTeam && unitTeam) {
              if (EngineArena.isSameTeam(caster, rawUnit)) return;
            } else {
              const fallbackCasterTeam = String(unwrappedCaster.team !== undefined ? unwrappedCaster.team : (unwrappedCaster.side || '')).trim().toLowerCase();
              const fallbackUnitTeam = String(unit.team !== undefined ? unit.team : (unit.side || '')).trim().toLowerCase();
              if (!fallbackCasterTeam || !fallbackUnitTeam || fallbackCasterTeam === fallbackUnitTeam) return;
            }

            // Vitality check via EngineUnit
            if (!checkUnitAlive(rawUnit, engines)) return;

            // Targetability & stealth check via EngineTargeting
            if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
              if (!EngineTargeting.isTargetable(rawUnit, caster)) {
                if (!canTargetStealth || isExplicitlyUntargetableOrInvulnerable(rawUnit) || isExplicitlyUntargetableOrInvulnerable(unit)) {
                  return;
                }
              }
            } else if (!canTargetStealth && Boolean(rawUnit.isStealthed || rawUnit.stealth || unit.isStealthed || unit.stealth)) {
              return;
            }

            // Lane check via EngineArena
            if (sameLaneOnly && EngineArena && typeof EngineArena.getStandardizedLane === 'function' && typeof EngineArena.isSameLane === 'function') {
              const targetLane = EngineArena.getStandardizedLane(rawUnit, arenaWidth);
              if (!EngineArena.isSameLane(casterLane, targetLane)) return;
            }

            const unitCoords = getEntityCoords(rawUnit, engines);
            if (!unitCoords) return;

            const dx = unitCoords.x - casterCoords.x;
            const dy = unitCoords.y - casterCoords.y;
            const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
              ? EngineArena.getDistance(caster, rawUnit)
              : Math.hypot(dx, dy);

            const targetRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
              ? EngineArena.getUnitRadius(rawUnit, defaultRadius)
              : defaultRadius;
            const maxReachPx = rawCastRange > 0 ? (lineLength + targetRadius) : Infinity;

            if (dist <= maxReachPx) {
              const unitAngle = Math.atan2(dy, dx);
              const isAligned = angles.some(function (theta) {
                let diff = Math.abs(unitAngle - theta);
                while (diff > Math.PI) diff -= Math.PI * 2;
                diff = Math.abs(diff);
                const perpDist = dist * Math.sin(diff);
                const projDist = dist * Math.cos(diff);
                return projDist >= 0 && projDist <= maxReachPx && perpDist <= Math.max(40, targetRadius);
              });

              if (isAligned) {
                if (unitId !== null) {
                  if (hitIds.has(unitId)) return;
                  hitIds.add(unitId);
                }
                hitUnits.add(rawUnit);
              }
            }
          });

          hitUnits.forEach(function (unit) {
            EngineCombat.calculateAndApplyDamage(caster, unit, {
              baseDamageOverride: damageAmount,
              isMagic: true,
              isPhysical: false,
              damageType: 'magic'
            }, resolvedState);
          });
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '007',
    name: 'Sorcerer',
    icon: '🔮',
    role: 'artillery',
    description: "Pair in back row behind a frontliner to pierce swarms, clones, and high armor with 5-orb magic spreads. Avoid front/solo slots, divers, snipers, and redirects.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 320,
      health_current: 320,
      attack_damage: 25,
      attack_speed: 0.80,
      attack_range: 6,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 75,
      defense: 8
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 450,
      radius: 6,
      color: '#8b5cf6',
      trailColor: '#a855f7',
      particleColor: '#c084fc',
      symbol: '🔮',
      soundEffect: 'magic_missile',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));