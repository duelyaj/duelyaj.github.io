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
    globalScope.Unit_026_Ashborn = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const GLOBAL_REF = (typeof globalThis !== 'undefined' && globalThis) ||
                     (typeof window !== 'undefined' && window) ||
                     (typeof self !== 'undefined' && self) ||
                     (typeof global !== 'undefined' && global) ||
                     {};

  const DEFAULT_MAIN_STATS = Object.freeze({
    health_max: 540,
    health_current: 540,
    attack_damage: 45,
    attack_speed: 1.45,
    attack_range: 4,
    attack_target_count: 1,
    attack_target_allowed: 'anything',
    movespeed: 70,
    baseMovespeed: 70,
    defense: 12
  });

  const DEFAULT_MULTIPLIERS = Object.freeze({
    movespeedMult: 1.0,
    attack_speedMult: 1.0,
    damageOutputMult: 1.0,
    damageTakenMult: 1.0,
    defenseMult: 1.0,
    armorMult: 1.0,
    bonusArmor: 0,
    healPowerMult: 1.0,
    healReceivedMult: 1.0
  });

  function resolveSubsystem(name, contextOrOptions, simulationState) {
    return (
      (contextOrOptions && contextOrOptions[name]) ||
      (contextOrOptions && contextOrOptions.engines && contextOrOptions.engines[name]) ||
      (simulationState && simulationState.engines && simulationState.engines[name]) ||
      (simulationState && simulationState[name]) ||
      GLOBAL_REF[name] ||
      null
    );
  }

  function resolveSubsystems(contextOrOptions, simulationState) {
    return {
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineArena: resolveSubsystem('EngineArena', contextOrOptions, simulationState),
      EngineStatus: resolveSubsystem('EngineStatus', contextOrOptions, simulationState),
      EngineTargeting: resolveSubsystem('EngineTargeting', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState),
      EngineAudio: resolveSubsystem('EngineAudio', contextOrOptions, simulationState)
    };
  }

  function isUnitAlive(unit, EngineUnitRef) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return false;
    if (EngineUnitRef && typeof EngineUnitRef.isUnitAlive === 'function') {
      return Boolean(EngineUnitRef.isUnitAlive(unit));
    }
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
      return false;
    }
    const hp = (unit.main_stats && typeof unit.main_stats.health_current === 'number')
      ? unit.main_stats.health_current
      : unit.health_current;
    return typeof hp !== 'number' || hp > 0;
  }

  function isUnitInactive(unit, simulationState, EngineUnitRef) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return true;
    if (EngineUnitRef && typeof EngineUnitRef.isUnitInactive === 'function') {
      return Boolean(EngineUnitRef.isUnitInactive(unit, simulationState));
    }
    return !isUnitAlive(unit, EngineUnitRef);
  }

  function getHealthCurrent(unit, EngineUnitRef) {
    if (EngineUnitRef && typeof EngineUnitRef.getHealthCurrent === 'function') {
      return EngineUnitRef.getHealthCurrent(unit);
    }
    if (!unit) return 0;
    if (unit.main_stats && typeof unit.main_stats.health_current === 'number') {
      return unit.main_stats.health_current;
    }
    return typeof unit.health_current === 'number' ? unit.health_current : 0;
  }

  function getHealthMax(unit, EngineUnitRef) {
    if (EngineUnitRef && typeof EngineUnitRef.getHealthMax === 'function') {
      return EngineUnitRef.getHealthMax(unit);
    }
    if (!unit) return DEFAULT_MAIN_STATS.health_max;
    if (unit.main_stats && typeof unit.main_stats.health_max === 'number') {
      return unit.main_stats.health_max;
    }
    return typeof unit.health_max === 'number' ? unit.health_max : DEFAULT_MAIN_STATS.health_max;
  }

  function isMatchingUnitEntry(entry, caster) {
    if (!entry || !caster) return false;
    return entry === caster || (typeof entry === 'object' && entry.unit === caster);
  }

  function removeUnitEntriesInPlace(arr, caster) {
    if (!Array.isArray(arr)) return;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (isMatchingUnitEntry(arr[i], caster)) {
        arr.splice(i, 1);
      }
    }
  }

  function detachUnitFromBattlefield(caster, simulationState) {
    if (!caster || !simulationState) return;

    caster.isDead = false;
    caster.despawned = false;
    if (caster.unit && typeof caster.unit === 'object') {
      caster.unit.isDead = false;
      caster.unit.despawned = false;
    }

    removeUnitEntriesInPlace(simulationState.entities, caster);
    if (Array.isArray(simulationState.units) && simulationState.units !== simulationState.entities) {
      removeUnitEntriesInPlace(simulationState.units, caster);
    }

    if (!Array.isArray(simulationState._suspendedUnits)) {
      simulationState._suspendedUnits = [];
    }

    let alreadySuspended = false;
    for (let i = 0; i < simulationState._suspendedUnits.length; i++) {
      if (isMatchingUnitEntry(simulationState._suspendedUnits[i], caster)) {
        alreadySuspended = true;
        break;
      }
    }

    if (!alreadySuspended) {
      simulationState._suspendedUnits.push(caster);
    }
  }

  function reattachUnitToBattlefield(caster, simulationState) {
    if (!caster || !simulationState) return;

    if (Array.isArray(simulationState._suspendedUnits)) {
      removeUnitEntriesInPlace(simulationState._suspendedUnits, caster);
    }

    if (simulationState.isFinished) {
      return;
    }

    caster.isDead = false;
    caster.despawned = false;
    if (caster.unit && typeof caster.unit === 'object') {
      caster.unit.isDead = false;
      caster.unit.despawned = false;
    }

    if (!Array.isArray(simulationState.entities)) {
      simulationState.entities = [];
    }

    let inEntities = false;
    for (let i = 0; i < simulationState.entities.length; i++) {
      if (isMatchingUnitEntry(simulationState.entities[i], caster)) {
        inEntities = true;
        break;
      }
    }
    if (!inEntities) {
      simulationState.entities.push(caster);
    }

    if (Array.isArray(simulationState.units) && simulationState.units !== simulationState.entities) {
      let inUnits = false;
      for (let i = 0; i < simulationState.units.length; i++) {
        if (isMatchingUnitEntry(simulationState.units[i], caster)) {
          inUnits = true;
          break;
        }
      }
      if (!inUnits) {
        simulationState.units.push(caster);
      }
    }
  }

  function resolveArenaDimensions(simulationState, EngineArenaRef) {
    const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
      (EngineArenaRef && EngineArenaRef.VIRTUAL_BOUNDS && EngineArenaRef.VIRTUAL_BOUNDS.WIDTH) ||
      1000;
    const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arena && simulationState.arena.height))) ||
      (EngineArenaRef && EngineArenaRef.VIRTUAL_BOUNDS && EngineArenaRef.VIRTUAL_BOUNDS.HEIGHT) ||
      1250;
    return { arenaWidth: arenaWidth, arenaHeight: arenaHeight };
  }

  function resolveDeploymentCoordinates(caster, simulationState, EngineArenaRef) {
    const dims = resolveArenaDimensions(simulationState, EngineArenaRef);
    const arenaWidth = dims.arenaWidth;
    const arenaHeight = dims.arenaHeight;

    if (typeof caster.spawnX === 'number' && Number.isFinite(caster.spawnX) &&
        typeof caster.spawnY === 'number' && Number.isFinite(caster.spawnY)) {
      return { x: caster.spawnX, y: caster.spawnY, arenaWidth: arenaWidth, arenaHeight: arenaHeight };
    }

    const normalizedTeam = (EngineArenaRef && typeof EngineArenaRef.getNormalizedTeam === 'function')
      ? EngineArenaRef.getNormalizedTeam(caster)
      : (String(caster.team || caster.side || 'user').toLowerCase().indexOf('enemy') !== -1 ? 'enemy' : 'user');

    const normalizedLane = (EngineArenaRef && typeof EngineArenaRef.getStandardizedLane === 'function')
      ? EngineArenaRef.getStandardizedLane(caster, arenaWidth)
      : (String(caster.lane || '').toLowerCase().indexOf('right') !== -1 || (typeof caster.x === 'number' && caster.x >= arenaWidth * 0.5) ? 'right' : 'left');

    const preferredSlot = (caster.spawnSlot || caster.slot || caster.deploymentSlot) ||
      (normalizedLane === 'right' ? 'Right-Back' : 'Left-Back');

    if (EngineArenaRef && typeof EngineArenaRef.getSlotCoordinates === 'function') {
      const coords = EngineArenaRef.getSlotCoordinates(normalizedTeam, preferredSlot);
      if (coords && typeof coords.x === 'number' && typeof coords.y === 'number') {
        return { x: coords.x, y: coords.y, arenaWidth: arenaWidth, arenaHeight: arenaHeight };
      }
    }

    const fallbackX = normalizedLane === 'right' ? arenaWidth * 0.75 : arenaWidth * 0.25;
    const fallbackY = normalizedTeam === 'enemy' ? arenaHeight * 0.20 : arenaHeight * 0.80;
    return { x: fallbackX, y: fallbackY, arenaWidth: arenaWidth, arenaHeight: arenaHeight };
  }

  function clearIncomingTargetLocks(caster, simulationState, EngineTargetingRef, EngineUnitRef) {
    if (!caster) return;
    caster.target = null;
    caster.currentTarget = null;
    caster.activeTarget = null;
    if (caster.unit && typeof caster.unit === 'object') {
      caster.unit.target = null;
      caster.unit.currentTarget = null;
      caster.unit.activeTarget = null;
    }

    if (!simulationState) return;
    const pools = [];
    if (Array.isArray(simulationState.entities)) {
      pools.push(simulationState.entities);
    }
    if (Array.isArray(simulationState.units) && simulationState.units !== simulationState.entities) {
      pools.push(simulationState.units);
    }

    const casterId = (EngineUnitRef && typeof EngineUnitRef.getUnitId === 'function')
      ? EngineUnitRef.getUnitId(caster)
      : (caster.instanceId || caster.id || null);

    for (let p = 0; p < pools.length; p++) {
      const list = pools[p];
      for (let i = 0; i < list.length; i++) {
        const other = list[i];
        if (!other || other === caster) continue;

        if (EngineTargetingRef && typeof EngineTargetingRef.clearStaleTargetReferences === 'function') {
          EngineTargetingRef.clearStaleTargetReferences(other);
        }

        const refKeys = ['target', 'currentTarget', 'activeTarget'];
        for (let k = 0; k < refKeys.length; k++) {
          const key = refKeys[k];
          const locked = other[key];
          if (!locked) continue;
          const lockedId = (EngineUnitRef && typeof EngineUnitRef.getUnitId === 'function')
            ? EngineUnitRef.getUnitId(locked)
            : (locked.instanceId || locked.id || locked);
          if (locked === caster || (caster.unit && locked === caster.unit) || (casterId !== null && lockedId === casterId)) {
            other[key] = null;
          }
        }
      }
    }
  }

  function clearUnitRestrictionFlags(unit) {
    if (!unit) return;
    unit.isStasis = false;
    unit.isUntargetable = false;
    unit.untargetable = false;
    unit.isInvulnerable = false;
    unit.invulnerable = false;
    unit.isUndying = false;
    unit.isShielded = false;
    unit.isMoveRestricted = false;
    unit.isAttackRestricted = false;
    unit.isCastRestricted = false;
  }

  function resetAllMainStatsToDefault(caster, EngineUnitRef, EngineStatusRef) {
    if (!caster) return;

    const defaults = (caster.defaultMainStats && typeof caster.defaultMainStats === 'object')
      ? caster.defaultMainStats
      : DEFAULT_MAIN_STATS;

    if (!caster.main_stats) {
      caster.main_stats = {};
    }

    const statKeys = Object.keys(DEFAULT_MAIN_STATS);
    for (let i = 0; i < statKeys.length; i++) {
      const key = statKeys[i];
      const val = (typeof defaults[key] === 'number' || typeof defaults[key] === 'string')
        ? defaults[key]
        : DEFAULT_MAIN_STATS[key];
      caster.main_stats[key] = val;
      caster[key] = val;
      if (caster.stats && typeof caster.stats === 'object') {
        caster.stats[key] = val;
      }
      if (caster.unit && typeof caster.unit === 'object') {
        caster.unit[key] = val;
        if (caster.unit.main_stats) {
          caster.unit.main_stats[key] = val;
        }
      }
    }

    const multKeys = Object.keys(DEFAULT_MULTIPLIERS);
    for (let i = 0; i < multKeys.length; i++) {
      const mKey = multKeys[i];
      const mVal = DEFAULT_MULTIPLIERS[mKey];
      caster[mKey] = mVal;
      caster.main_stats[mKey] = mVal;
      if (caster.unit && typeof caster.unit === 'object') {
        caster.unit[mKey] = mVal;
        if (caster.unit.main_stats) {
          caster.unit.main_stats[mKey] = mVal;
        }
      }
    }

    if (EngineStatusRef) {
      if (typeof EngineStatusRef.recalculateStatModifiers === 'function') {
        EngineStatusRef.recalculateStatModifiers(caster);
      }
      if (typeof EngineStatusRef.updateControlFlags === 'function') {
        EngineStatusRef.updateControlFlags(caster);
      }
    }

    const restoredMax = (typeof defaults.health_max === 'number' && Number.isFinite(defaults.health_max))
      ? defaults.health_max
      : DEFAULT_MAIN_STATS.health_max;
    const restoredCur = (typeof defaults.health_current === 'number' && Number.isFinite(defaults.health_current))
      ? defaults.health_current
      : restoredMax;

    if (EngineUnitRef && typeof EngineUnitRef.syncHealth === 'function') {
      EngineUnitRef.syncHealth(caster, restoredCur, restoredMax);
    }
    if (EngineUnitRef && typeof EngineUnitRef.syncStats === 'function') {
      EngineUnitRef.syncStats(caster);
    }
  }

  function hatchMythicalEgg(caster, simulationState, contextOrOptions) {
    if (!caster || caster._mythicalEggHatched) return;

    if (caster._mythicalEggVfx) {
      caster._mythicalEggVfx.expired = true;
      caster._mythicalEggVfx.active = false;
    }

    caster._mythicalEggHatched = true;
    caster._isMythicalEgg = false;
    caster._mythicalEggTimer = 0;
    caster._mythicalEggVfx = null;

    if (simulationState && simulationState.isFinished) {
      return;
    }

    const {
      EngineUnit,
      EngineArena,
      EngineStatus,
      EngineVFX,
      EngineAudio
    } = resolveSubsystems(contextOrOptions, simulationState);

    // 1. Restore Phoenix Icon & Aura Visuals
    caster.icon = caster._originalIcon || '🐦‍🔥';
    delete caster._originalIcon;
    if (caster._originalAuraColor !== undefined) {
      caster.auraColor = caster._originalAuraColor;
      delete caster._originalAuraColor;
    } else {
      caster.auraColor = null;
    }

    // 2. Purge any residual status effects and clear restriction flags
    if (EngineStatus && typeof EngineStatus.dispel === 'function') {
      EngineStatus.dispel(caster, function () { return true; }, simulationState);
    }
    if (Array.isArray(caster.statusEffects) && caster.statusEffects.length > 0) {
      caster.statusEffects.length = 0;
    }
    clearUnitRestrictionFlags(caster);

    // 3. Reset all main stat changes back to default values
    resetAllMainStatsToDefault(caster, EngineUnit, EngineStatus);

    // 4. Re-insert Ashborn into active combat and clamp coordinates to lane bounds
    reattachUnitToBattlefield(caster, simulationState);

    if (EngineArena && typeof EngineArena.clampToLane === 'function') {
      const dims = resolveArenaDimensions(simulationState, EngineArena);
      EngineArena.clampToLane(caster, dims.arenaWidth, dims.arenaHeight);
    }

    // 5. Play Spatial Audio & Hatching Visual Effects
    const cx = typeof caster.x === 'number' ? caster.x : 0;
    const cy = typeof caster.y === 'number' ? caster.y : 0;

    if (EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
      EngineAudio.playSpatialSFX('confirm', cx, 1.0);
    }

    if (simulationState) {
      if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
        EngineVFX.spawnShockwave(simulationState, {
          shape: 'circle',
          type: 'shockwave',
          x: cx,
          y: cy,
          radius: 15,
          maxRadius: 95,
          color: '#f97316',
          lineWidth: 3,
          alpha: 0.95,
          duration: 0.4
        });
      }

      if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
        for (let i = 0; i < 16; i++) {
          const angle = (Math.PI * 2 * i) / 16;
          const speed = 70 + (i % 4) * 35;
          EngineVFX.spawnParticle(simulationState, {
            type: 'impact_burst',
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            color: i % 2 === 0 ? '#f97316' : '#facc15',
            radius: 4,
            alpha: 1.0,
            lifespan: 0.5
          });
        }
      }

      const textParams = {
        text: 'REBORN!',
        x: cx,
        y: cy - 35,
        color: '#fbbf24',
        isCrit: true
      };
      if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
        EngineVFX.spawnFloatingText(simulationState, textParams);
      } else if (typeof simulationState.addFloatingText === 'function') {
        simulationState.addFloatingText(textParams);
      }
    }
  }

  const abilityData = {
    mythical_rebirth: {
      id: 'mythical_rebirth',
      ability_name: 'Mythical Rebirth',
      ability_description: 'Passively transforms self into an untargetable egg at the deployment area upon reaching 15% HP (once per battle), reviving after 6.0s with all stats and HP reset to default.',
      type: 'passive',
      isPassive: true,
      condition: 'hp_below_threshold',
      threshold: 0.15,
      eggDuration: 6.0,
      cooldown: 0,
      castRange: 0,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'confirm',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const { EngineUnit } = resolveSubsystems(options, simulationState);

        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return false;
        }
        if (caster._mythicalRebirthUsed || caster._isMythicalEgg) {
          return false;
        }

        const config = mergedConfig || {};
        const threshold = (typeof config.threshold === 'number' && Number.isFinite(config.threshold))
          ? config.threshold
          : 0.15;

        const maxHP = getHealthMax(caster, EngineUnit);
        const curHP = getHealthCurrent(caster, EngineUnit);
        if (maxHP <= 0) return false;

        return (curHP / maxHP) <= threshold;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const {
          EngineUnit,
          EngineArena,
          EngineStatus,
          EngineTargeting,
          EngineVFX
        } = resolveSubsystems(context, simulationState);

        if (!caster || isUnitInactive(caster, simulationState, EngineUnit)) {
          return { success: false };
        }
        if (caster._mythicalRebirthUsed || caster._isMythicalEgg) {
          return { success: false };
        }

        const config = mergedConfig || {};
        const eggDuration = (typeof config.eggDuration === 'number' && Number.isFinite(config.eggDuration) && config.eggDuration > 0)
          ? config.eggDuration
          : 6.0;

        caster._mythicalRebirthUsed = true;
        caster._isMythicalEgg = true;
        caster._mythicalEggHatched = false;
        caster._mythicalEggTimer = eggDuration;

        caster._originalIcon = caster.icon || '🐦‍🔥';
        caster._originalAuraColor = caster.auraColor;

        // 1. Capture pre-teleport coordinates and spawn departure ember shockwave
        const oldX = typeof caster.x === 'number' ? caster.x : 0;
        const oldY = typeof caster.y === 'number' ? caster.y : 0;

        if (simulationState && EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simulationState, {
            shape: 'circle',
            type: 'shockwave',
            x: oldX,
            y: oldY,
            radius: 10,
            maxRadius: 65,
            color: '#f97316',
            lineWidth: 2.5,
            alpha: 0.85,
            duration: 0.35
          });
        }

        // 2. Relocate Ashborn to the Deployment Area and clamp to lane bounds
        const deployCoords = resolveDeploymentCoordinates(caster, simulationState, EngineArena);
        caster.x = deployCoords.x;
        caster.y = deployCoords.y;
        if (caster.position && typeof caster.position === 'object') {
          caster.position.x = deployCoords.x;
          caster.position.y = deployCoords.y;
        }
        if (caster.unit && typeof caster.unit === 'object') {
          caster.unit.x = deployCoords.x;
          caster.unit.y = deployCoords.y;
        }

        if (EngineArena && typeof EngineArena.clampToLane === 'function') {
          EngineArena.clampToLane(caster, deployCoords.arenaWidth, deployCoords.arenaHeight);
        }

        // 3. Break all incoming and outgoing target locks
        clearIncomingTargetLocks(caster, simulationState, EngineTargeting, EngineUnit);

        // 4. Purge all active status effects on caster without applying any egg unit status
        if (EngineStatus && typeof EngineStatus.dispel === 'function') {
          EngineStatus.dispel(caster, function () { return true; }, simulationState);
        }
        if (Array.isArray(caster.statusEffects) && caster.statusEffects.length > 0) {
          caster.statusEffects.length = 0;
        }
        clearUnitRestrictionFlags(caster);
        if (EngineStatus) {
          if (typeof EngineStatus.recalculateStatModifiers === 'function') {
            EngineStatus.recalculateStatModifiers(caster);
          }
          if (typeof EngineStatus.updateControlFlags === 'function') {
            EngineStatus.updateControlFlags(caster);
          }
        }

        // 5. Detach Ashborn from entities/units so the egg is purely a visual effect
        detachUnitFromBattlefield(caster, simulationState);

        // 6. Clean up any previous egg telegraph reference and spawn pure VFX telegraph, banner, and floating text
        if (caster._mythicalEggVfx) {
          caster._mythicalEggVfx.expired = true;
          caster._mythicalEggVfx.active = false;
          caster._mythicalEggVfx = null;
        }

        if (simulationState) {
          const bannerParams = {
            text: 'MYTHICAL REBIRTH',
            abilityName: 'Mythical Rebirth',
            icon: '🥚',
            x: caster.x,
            y: caster.y - 65,
            hasExplicitPosition: true,
            caster: null,
            unit: null,
            unitId: null,
            duration: 1.5
          };
          if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
            EngineVFX.createBanner(simulationState, bannerParams);
          } else if (context && typeof context.createBanner === 'function') {
            context.createBanner(bannerParams);
          }

          const telegraphParams = {
            shape: 'circle',
            x: caster.x,
            y: caster.y,
            radius: 52,
            duration: eggDuration,
            color: 'rgba(251, 191, 36, 0.25)',
            strokeColor: '#f59e0b',
            radialGradient: true,
            icon: '🥚',
            symbol: '🥚',
            pulseIcon: true,
            persistWithoutUnit: true,
            caster: null,
            owner: null,
            source: null,
            casterId: null,
            ownerId: null,
            onExpire: function (telegraph, simState) {
              hatchMythicalEgg(caster, simState || simulationState, context);
            }
          };

          let createdTelegraph = null;
          if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            createdTelegraph = EngineVFX.createTelegraph(simulationState, telegraphParams);
          } else if (context && typeof context.createTelegraph === 'function') {
            createdTelegraph = context.createTelegraph(telegraphParams);
          }
          caster._mythicalEggVfx = createdTelegraph || null;

          const eggTextParams = {
            text: 'MYTHICAL EGG!',
            x: caster.x,
            y: caster.y - 30,
            color: '#fbbf24',
            unitId: null,
            targetId: null
          };
          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(simulationState, eggTextParams);
          } else if (typeof simulationState.addFloatingText === 'function') {
            simulationState.addFloatingText(eggTextParams);
          }
        }

        return { success: true };
      },

      onUpdate: function (caster, simulationState, passiveState, mergedConfig, dt) {
        if (!caster || !caster._isMythicalEgg || caster._mythicalEggHatched) return;

        const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016;
        caster._mythicalEggTimer = (typeof caster._mythicalEggTimer === 'number' ? caster._mythicalEggTimer : 6.0) - frameDt;
        if (caster._mythicalEggTimer <= 0) {
          hatchMythicalEgg(caster, simulationState, null);
        }
      },

      onDeactivate: function (caster, simulationState) {
        if (!caster) return;
        if (caster._isMythicalEgg && !caster._mythicalEggHatched) {
          if (caster._mythicalEggTimer <= 0) {
            hatchMythicalEgg(caster, simulationState, null);
          } else {
            if (caster._mythicalEggVfx) {
              caster._mythicalEggVfx.expired = true;
              caster._mythicalEggVfx.active = false;
              caster._mythicalEggVfx = null;
            }
            caster._isMythicalEgg = false;
            caster.icon = caster._originalIcon || '🐦‍🔥';
            delete caster._originalIcon;
            if (caster._originalAuraColor !== undefined) {
              caster.auraColor = caster._originalAuraColor;
              delete caster._originalAuraColor;
            }
            if (simulationState && Array.isArray(simulationState._suspendedUnits)) {
              removeUnitEntriesInPlace(simulationState._suspendedUnits, caster);
            }
          }
        }
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '026',
    name: 'Ashborn',
    icon: '🐦‍🔥',
    role: 'artillery',
    description: "Pair behind tanks to outlast attrition; at 15% HP, becomes an untargetable egg for 6s before reviving at full stats. Weak vs lethal burst, divers, swarms & disarms.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 600,
      health_current: 600,
      attack_damage: 55,
      attack_speed: 1.35,
      attack_range: 5,
      attack_target_count: 2,
      attack_target_allowed: 'anything',
      movespeed: 70,
      defense: 25
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 500,
      radius: 6,
      color: '#f97316',
      trailColor: '#fb923c',
      particleColor: '#ef4444',
      symbol: '🔥',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));