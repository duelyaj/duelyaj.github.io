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
    globalScope.Unit_036_Abjurer = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // Helper: Resolve global scope safely across browser, worker, and Node environments
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Safely resolve a single engine subsystem from context, simulationState, or global scope
  function resolveSubsystem(name, contextOrOptions, simulationState) {
    if (contextOrOptions && typeof contextOrOptions === 'object') {
      if (contextOrOptions.engines && typeof contextOrOptions.engines === 'object' && contextOrOptions.engines[name]) {
        return contextOrOptions.engines[name];
      }
      if (contextOrOptions[name]) {
        return contextOrOptions[name];
      }
    }
    if (simulationState && typeof simulationState === 'object') {
      if (simulationState.engines && typeof simulationState.engines === 'object' && simulationState.engines[name]) {
        return simulationState.engines[name];
      }
      if (simulationState[name]) {
        return simulationState[name];
      }
    }
    const g = getGlobalScope();
    return g ? g[name] : undefined;
  }

  // Helper: Resolve all engine subsystems required by Abjurer
  function resolveSubsystems(contextOrOptions, simulationState) {
    return {
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineArena: resolveSubsystem('EngineArena', contextOrOptions, simulationState),
      EngineTargeting: resolveSubsystem('EngineTargeting', contextOrOptions, simulationState),
      EngineStatus: resolveSubsystem('EngineStatus', contextOrOptions, simulationState),
      EngineProjectile: resolveSubsystem('EngineProjectile', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState),
      EngineAudio: resolveSubsystem('EngineAudio', contextOrOptions, simulationState)
    };
  }

  // Helper: Unwrap polymorphic { unit } wrappers safely
  function unwrapEntity(entity, EngineUnit) {
    if (!entity || typeof entity !== 'object') return entity;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    return (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit))
      ? entity.unit
      : entity;
  }

  // Helper: Check whether the caster has already cast Arcane Silence in this battle
  function hasCastArcaneSilence(caster) {
    if (!caster || typeof caster !== 'object') return false;
    if (caster._hasCastArcaneSilence === true) return true;
    if (caster.unit && typeof caster.unit === 'object' && caster.unit._hasCastArcaneSilence === true) {
      return true;
    }
    return false;
  }

  // Helper: Permanently mark Arcane Silence as cast on the caster and lock its abilityState
  function markArcaneSilenceCast(caster) {
    if (!caster || typeof caster !== 'object') return;
    caster._hasCastArcaneSilence = true;
    if (caster.abilityState && typeof caster.abilityState === 'object' && caster.abilityState.arcane_silence) {
      caster.abilityState.arcane_silence.cooldownRemaining = Infinity;
      caster.abilityState.arcane_silence.remainingCooldownMs = Infinity;
      caster.abilityState.arcane_silence.charges = 0;
    }
    if (caster.unit && typeof caster.unit === 'object' && caster.unit !== caster) {
      caster.unit._hasCastArcaneSilence = true;
      if (caster.unit.abilityState && typeof caster.unit.abilityState === 'object' && caster.unit.abilityState.arcane_silence) {
        caster.unit.abilityState.arcane_silence.cooldownRemaining = Infinity;
        caster.unit.abilityState.arcane_silence.remainingCooldownMs = Infinity;
        caster.unit.abilityState.arcane_silence.charges = 0;
      }
    }
  }

  // Helper: Check whether a unit is exiled, suspended, or hidden across root and wrapped objects
  function isUnitExiledOrHidden(unit) {
    let curr = unit;
    let depth = 0;
    while (curr && typeof curr === 'object' && depth < 4) {
      if (curr.isExiled === true || curr.isSuspended === true || curr.isHidden === true) {
        return true;
      }
      curr = (curr.unit && typeof curr.unit === 'object' && curr.unit !== curr) ? curr.unit : null;
      depth++;
    }
    return false;
  }

  // Helper: Check whether a unit is visual-effect-only or unaffected by effects across root and wrapped objects
  function isVisualEffectOnlyOrUnaffected(unit) {
    let curr = unit;
    let depth = 0;
    while (curr && typeof curr === 'object' && depth < 4) {
      if (
        curr.isVisualEffectOnly === true ||
        curr.isUnaffectedByEffects === true ||
        (curr.main_stats && (curr.main_stats.isVisualEffectOnly === true || curr.main_stats.isUnaffectedByEffects === true)) ||
        (curr.stats && (curr.stats.isVisualEffectOnly === true || curr.stats.isUnaffectedByEffects === true))
      ) {
        return true;
      }
      curr = (curr.unit && typeof curr.unit === 'object' && curr.unit !== curr) ? curr.unit : null;
      depth++;
    }
    return false;
  }

  // Helper: Read current health with EngineUnit delegation and standalone fallback
  function readHealthCurrent(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return 0;
    if (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function') {
      return EngineUnit.getHealthCurrent(unit);
    }
    if (unit.main_stats && typeof unit.main_stats.health_current === 'number') return unit.main_stats.health_current;
    if (typeof unit.health_current === 'number') return unit.health_current;
    if (unit.stats && typeof unit.stats.health_current === 'number') return unit.stats.health_current;
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      return readHealthCurrent(unit.unit, null);
    }
    return 0;
  }

  // Helper: Delegate inactive/dead checks to EngineUnit.isUnitInactive with standalone fallback
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return true;
    if (isUnitExiledOrHidden(unit)) return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return Boolean(EngineUnit.isUnitInactive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return !EngineUnit.isUnitAlive(unit);
    }
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    if (
      unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true ||
      (unit.stats && (unit.stats.isDead === true || unit.stats.despawned === true || unit.stats.breached === true || unit.stats.hasReachedZone === true)) ||
      (inner && (inner.isDead === true || inner.despawned === true || inner.breached === true || inner.hasReachedZone === true))
    ) {
      return true;
    }
    const curHp = readHealthCurrent(unit, null);
    return !Number.isFinite(curHp) || curHp <= 0;
  }

  // Fallback helper: Normalize team string
  function fallbackNormalizeTeam(raw) {
    if (raw === null || raw === undefined) return '';
    const str = String(raw).toLowerCase().trim();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'ai' || str === 'enemy') return 'enemy';
    return str;
  }

  // Helper: Delegate team comparison to EngineArena.isSameTeam with standalone fallback
  function isSameTeam(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(unitA, unitB));
    }
    const extract = function (u) {
      const inner = (u.unit && typeof u.unit === 'object') ? u.unit : null;
      const raw = u.team ?? u.side ?? (inner ? (inner.team ?? inner.side) : '');
      return fallbackNormalizeTeam(raw);
    };
    const teamA = extract(unitA);
    const teamB = extract(unitB);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  // Helper: Delegate targetability checks to EngineTargeting.isTargetable with standalone fallback
  function isTargetable(candidate, caster, EngineTargeting) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
    if (isUnitExiledOrHidden(candidate) || isVisualEffectOnlyOrUnaffected(candidate)) return false;
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(candidate, caster));
    }
    const inner = (candidate.unit && typeof candidate.unit === 'object' && !Array.isArray(candidate.unit)) ? candidate.unit : null;
    if (
      candidate.isStealthed ||
      candidate.stealth ||
      candidate.isUntargetable ||
      candidate.untargetable ||
      candidate.isInvulnerable ||
      candidate.invulnerable ||
      (inner && (
        inner.isStealthed ||
        inner.stealth ||
        inner.isUntargetable ||
        inner.untargetable ||
        inner.isInvulnerable ||
        inner.invulnerable
      ))
    ) {
      return false;
    }
    return true;
  }

  // Helper: Resolve canonical primitive unit ID via EngineUnit.getUnitId
  function resolveCanonicalUnitId(unit, EngineUnit) {
    if (!unit) return null;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      const id = EngineUnit.getUnitId(unit);
      if (id !== null && id !== undefined && id !== '') {
        return id;
      }
    }
    if (typeof unit === 'string' || typeof unit === 'number') {
      return unit;
    }
    if (typeof unit === 'object') {
      if (unit.instanceId !== undefined && unit.instanceId !== null && unit.instanceId !== '') return unit.instanceId;
      if (unit.id !== undefined && unit.id !== null && unit.id !== '') return unit.id;
      if (unit.unit && typeof unit.unit === 'object') {
        if (unit.unit.instanceId !== undefined && unit.unit.instanceId !== null && unit.unit.instanceId !== '') return unit.unit.instanceId;
        if (unit.unit.id !== undefined && unit.unit.id !== null && unit.unit.id !== '') return unit.unit.id;
      }
    }
    return null;
  }

  // Helper: Resolve canonical deduplication key via EngineUnit.getUnitId
  function getUnitDedupeKey(unit, EngineUnit) {
    const id = resolveCanonicalUnitId(unit, EngineUnit);
    return id !== null ? id : unit;
  }

  // Helper: Resolve scaled unit model radius via EngineArena.getUnitRadius (defaulting to EngineUnit base radius 45)
  function getUnitRadius(unit, EngineArena) {
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(unit, 45);
    }
    const inner = (unit && unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    const baseRadius = (unit && unit.model_config && typeof unit.model_config.radius === 'number')
      ? unit.model_config.radius
      : ((unit && typeof unit.radius === 'number')
        ? unit.radius
        : ((inner && inner.model_config && typeof inner.model_config.radius === 'number')
          ? inner.model_config.radius
          : ((inner && typeof inner.radius === 'number') ? inner.radius : 45)));
    const scale = (unit && unit.model_config && typeof unit.model_config.scale === 'number')
      ? unit.model_config.scale
      : ((unit && typeof unit.scale === 'number')
        ? unit.scale
        : ((inner && inner.model_config && typeof inner.model_config.scale === 'number')
          ? inner.model_config.scale
          : ((inner && typeof inner.scale === 'number') ? inner.scale : 1.0)));
    return baseRadius * scale;
  }

  // Helper: Extract explicit virtual arena coordinates from {x, y}, {posX, posY}, position.{x, y}, wrapped .unit, or slot
  function extractExplicitEntityCoords(entity, EngineArena, depth) {
    const level = typeof depth === 'number' ? depth : 0;
    if (!entity || typeof entity !== 'object' || level > 4) {
      return null;
    }
    if (typeof entity.x === 'number' && Number.isFinite(entity.x) &&
        typeof entity.y === 'number' && Number.isFinite(entity.y)) {
      return { x: entity.x, y: entity.y };
    }
    if (typeof entity.posX === 'number' && Number.isFinite(entity.posX) &&
        typeof entity.posY === 'number' && Number.isFinite(entity.posY)) {
      return { x: entity.posX, y: entity.posY };
    }
    if (entity.position && typeof entity.position === 'object' &&
        typeof entity.position.x === 'number' && Number.isFinite(entity.position.x) &&
        typeof entity.position.y === 'number' && Number.isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    if (entity.unit && typeof entity.unit === 'object' && entity.unit !== entity) {
      const innerCoords = extractExplicitEntityCoords(entity.unit, EngineArena, level + 1);
      if (innerCoords) {
        return innerCoords;
      }
    }

    const slotCandidate = (entity.slot !== undefined && entity.slot !== null && entity.slot !== '')
      ? entity.slot
      : (typeof entity.position === 'string' && entity.position.trim() ? entity.position : null);

    if (slotCandidate !== null) {
      const arenaRef = EngineArena || resolveSubsystem('EngineArena');
      const inner = (entity.unit && typeof entity.unit === 'object') ? entity.unit : null;
      const rawTeam = entity.team ?? entity.side ?? (inner ? (inner.team ?? inner.side) : 'user');
      if (arenaRef && typeof arenaRef.getSlotCoordinates === 'function') {
        const slotCoords = arenaRef.getSlotCoordinates(rawTeam, slotCandidate);
        if (slotCoords &&
            typeof slotCoords.x === 'number' && Number.isFinite(slotCoords.x) &&
            typeof slotCoords.y === 'number' && Number.isFinite(slotCoords.y)) {
          return { x: slotCoords.x, y: slotCoords.y };
        }
      }
    }

    return null;
  }

  // Helper: Extract virtual arena coordinates from flat, nested position, wrapped { unit }, or slot entities
  function getEntityCoords(entity, fallbackX, fallbackY, EngineArena) {
    const defX = typeof fallbackX === 'number' ? fallbackX : 0;
    const defY = typeof fallbackY === 'number' ? fallbackY : 0;
    const extracted = extractExplicitEntityCoords(entity, EngineArena, 0);
    return extracted || { x: defX, y: defY };
  }

  // Helper: Resolve standardized lane ('left' | 'right' or explicit lane string) for cross-lane homing bolts
  function resolveEnemyLane(enemy, simulationState, EngineArena) {
    const arenaWidth = (simulationState && typeof simulationState.arenaWidth === 'number' && Number.isFinite(simulationState.arenaWidth))
      ? simulationState.arenaWidth
      : ((simulationState && simulationState.arena && typeof simulationState.arena.width === 'number' && Number.isFinite(simulationState.arena.width))
        ? simulationState.arena.width
        : 1000);

    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      const stdLane = EngineArena.getStandardizedLane(enemy, arenaWidth);
      if (stdLane) return stdLane;
    }

    if (enemy && typeof enemy === 'object') {
      if (typeof enemy.lane === 'string' && enemy.lane.trim()) return enemy.lane;
      if (typeof enemy.position === 'string' && enemy.position.trim()) return enemy.position;
      if (enemy.unit && typeof enemy.unit === 'object') {
        if (typeof enemy.unit.lane === 'string' && enemy.unit.lane.trim()) return enemy.unit.lane;
        if (typeof enemy.unit.position === 'string' && enemy.unit.position.trim()) return enemy.unit.position;
      }
      const coords = getEntityCoords(enemy, arenaWidth * 0.5, 0, EngineArena);
      return coords.x < arenaWidth * 0.5 ? 'left' : 'right';
    }

    return 'left';
  }

  // Helper: Determine whether an enemy unit has at least one active (non-passive) ability
  function hasActiveAbilities(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    const unwrapped = unwrapEntity(unit, EngineUnit);
    const abilityMap = (unit.ability && typeof unit.ability === 'object' && !Array.isArray(unit.ability))
      ? unit.ability
      : ((unit.abilities && typeof unit.abilities === 'object' && !Array.isArray(unit.abilities))
        ? unit.abilities
        : ((unwrapped && unwrapped.ability && typeof unwrapped.ability === 'object' && !Array.isArray(unwrapped.ability))
          ? unwrapped.ability
          : ((unwrapped && unwrapped.abilities && typeof unwrapped.abilities === 'object' && !Array.isArray(unwrapped.abilities))
            ? unwrapped.abilities
            : null)));

    if (!abilityMap) return false;

    const keys = Object.keys(abilityMap);
    for (let i = 0; i < keys.length; i++) {
      const def = abilityMap[keys[i]];
      if (!def || typeof def !== 'object' || Array.isArray(def)) continue;

      const isPassiveFlag = def.isPassive === true || String(def.isPassive).toLowerCase() === 'true';
      const isPassiveType = typeof def.type === 'string' && def.type.toLowerCase().trim() === 'passive';
      if (isPassiveFlag || isPassiveType) continue;

      // Must be a valid active ability entry (executable or non-empty active definition)
      if (typeof def.execute === 'function' || Object.keys(def).length > 0) {
        return true;
      }
    }

    return false;
  }

  // Helper: Gather all deduplicated, living, targetable enemy units across both lanes in the arena
  function getArenaEnemyUnits(caster, simulationState, subsystems) {
    const EngineUnit = subsystems.EngineUnit;
    const EngineArena = subsystems.EngineArena;
    const EngineTargeting = subsystems.EngineTargeting;

    const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const enemies = [];
    const seen = new Set();
    const casterKey = getUnitDedupeKey(caster, EngineUnit);

    for (let i = 0; i < allUnits.length; i++) {
      const candidate = allUnits[i];
      if (!candidate || candidate === caster) continue;
      if (isUnitInactive(candidate, EngineUnit)) continue;
      if (isSameTeam(caster, candidate, EngineArena)) continue;
      if (!isTargetable(candidate, caster, EngineTargeting)) continue;

      const key = getUnitDedupeKey(candidate, EngineUnit);
      if (key === casterKey) continue;
      if (!seen.has(key)) {
        seen.add(key);
        enemies.push(candidate);
      }
    }

    return enemies;
  }

  // Helper: Clean up channeling visual telegraph and model overlay state on Abjurer
  function cleanupChannelingVisuals(unit) {
    if (!unit || typeof unit !== 'object') return;
    const existingTelegraph = unit._arcaneChannelTelegraph ||
      (unit.unit && typeof unit.unit === 'object' ? unit.unit._arcaneChannelTelegraph : null);
    if (existingTelegraph && typeof existingTelegraph === 'object') {
      existingTelegraph.expired = true;
      existingTelegraph.active = false;
      existingTelegraph.isDead = true;
      existingTelegraph.duration = 0;
      existingTelegraph.life = 0;
    }
    unit._arcaneChannelTelegraph = null;
    unit._isChannelingArcaneSilence = false;
    unit._arcaneChannelElapsed = 0;
    unit._arcaneChannelDuration = 0;

    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      unit.unit._arcaneChannelTelegraph = null;
      unit.unit._isChannelingArcaneSilence = false;
      unit.unit._arcaneChannelElapsed = 0;
      unit.unit._arcaneChannelDuration = 0;
    }
  }

  // Helper: Start channeling visual indicator (pulsing telegraph + unit medallion ring/arc overlay) on Abjurer
  function startChannelingVisuals(caster, channelDuration, simulationState, subsystems) {
    if (!caster || typeof caster !== 'object') return null;
    const EngineVFX = subsystems.EngineVFX;
    const EngineArena = subsystems.EngineArena;
    const EngineUnit = subsystems.EngineUnit;

    cleanupChannelingVisuals(caster);

    const targetCaster = unwrapEntity(caster, EngineUnit) || caster;
    const casterId = resolveCanonicalUnitId(caster, EngineUnit);
    const explicitPos = extractExplicitEntityCoords(caster, EngineArena, 0) ||
                        (targetCaster !== caster ? extractExplicitEntityCoords(targetCaster, EngineArena, 0) : null);
    const casterPos = explicitPos || getEntityCoords(caster, 0, 0, EngineArena);
    const casterRadius = getUnitRadius(targetCaster, EngineArena);
    const channelRadius = Math.max(38, Math.round(casterRadius + 14));
    const safeDuration = (typeof channelDuration === 'number' && Number.isFinite(channelDuration) && channelDuration > 0)
      ? channelDuration
      : 4.0;

    const telegraphSpec = {
      shape: 'circle',
      x: casterPos.x,
      y: casterPos.y,
      radius: channelRadius,
      duration: safeDuration,
      color: 'rgba(168, 85, 247, 0.28)',
      strokeColor: '#c084fc',
      icon: '🧿',
      symbol: '🧿',
      pulseIcon: true,
      caster: targetCaster,
      casterId: casterId,
      target: targetCaster,
      targetId: casterId,
      followTarget: true,
      offsetX: 0,
      offsetY: 0
    };

    let channelTelegraph = null;
    if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
      channelTelegraph = EngineVFX.createTelegraph(simulationState, telegraphSpec);
    } else if (simulationState && typeof simulationState === 'object') {
      if (!Array.isArray(simulationState.telegraphs)) {
        simulationState.telegraphs = [];
      }
      channelTelegraph = {
        id: 'telegraph_arcane_channel_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        shape: 'circle',
        type: 'circle',
        x: casterPos.x,
        y: casterPos.y,
        radius: channelRadius,
        color: 'rgba(168, 85, 247, 0.28)',
        strokeColor: '#c084fc',
        icon: '🧿',
        symbol: '🧿',
        pulseIcon: true,
        duration: safeDuration,
        maxDuration: safeDuration,
        life: safeDuration,
        elapsed: 0,
        active: true,
        expired: false,
        caster: targetCaster,
        casterId: casterId,
        target: targetCaster,
        targetId: casterId,
        followTarget: true,
        offsetX: 0,
        offsetY: 0
      };
      simulationState.telegraphs.push(channelTelegraph);
    }

    if (channelTelegraph && typeof channelTelegraph === 'object') {
      channelTelegraph.x = casterPos.x;
      channelTelegraph.y = casterPos.y;
      channelTelegraph.caster = targetCaster;
      channelTelegraph.casterId = casterId;
      channelTelegraph.target = targetCaster;
      channelTelegraph.targetId = casterId;
      channelTelegraph.followTarget = true;
      channelTelegraph.offsetX = 0;
      channelTelegraph.offsetY = 0;
      caster._arcaneChannelTelegraph = channelTelegraph;
      if (targetCaster !== caster) {
        targetCaster._arcaneChannelTelegraph = channelTelegraph;
      }
    }

    caster._isChannelingArcaneSilence = true;
    caster._arcaneChannelElapsed = 0;
    caster._arcaneChannelDuration = safeDuration;
    if (targetCaster !== caster) {
      targetCaster._isChannelingArcaneSilence = true;
      targetCaster._arcaneChannelElapsed = 0;
      targetCaster._arcaneChannelDuration = safeDuration;
    }

    const attachDrawCustom = function (hostObj) {
      if (!hostObj || typeof hostObj !== 'object') return;
      if (hostObj.drawCustom && hostObj.drawCustom._isAbjurerChannelWrapper) return;
      const prevDrawCustom = (typeof hostObj.drawCustom === 'function') ? hostObj.drawCustom : null;
      const wrappedDrawCustom = function (ctx, entity, scaleX, scaleY, uniformScale) {
        if (prevDrawCustom) {
          prevDrawCustom.call(this, ctx, entity, scaleX, scaleY, uniformScale);
        }
        const targetEntity = entity || hostObj;
        if (!targetEntity || targetEntity._isChannelingArcaneSilence !== true) {
          return;
        }

        const arenaRef = resolveSubsystem('EngineArena');
        const livePos =
          (entity && entity !== targetCaster ? extractExplicitEntityCoords(entity, arenaRef, 0) : null) ||
          extractExplicitEntityCoords(caster, arenaRef, 0) ||
          (hostObj && hostObj !== caster && hostObj !== targetCaster ? extractExplicitEntityCoords(hostObj, arenaRef, 0) : null) ||
          extractExplicitEntityCoords(targetCaster, arenaRef, 0);

        if (!livePos) {
          return;
        }

        const activeTelegraph = targetEntity._arcaneChannelTelegraph ||
          caster._arcaneChannelTelegraph ||
          targetCaster._arcaneChannelTelegraph;
        if (activeTelegraph && typeof activeTelegraph === 'object' && !activeTelegraph.expired) {
          activeTelegraph.x = livePos.x;
          activeTelegraph.y = livePos.y;
        }

        if (!ctx) {
          return;
        }

        const sX = (typeof scaleX === 'number' && Number.isFinite(scaleX)) ? scaleX : 1;
        const sY = (typeof scaleY === 'number' && Number.isFinite(scaleY)) ? scaleY : 1;
        const uScale = (typeof uniformScale === 'number' && Number.isFinite(uniformScale)) ? uniformScale : Math.min(sX, sY);
        const screenX = livePos.x * sX;
        const screenY = livePos.y * sY;
        const radiusPx = getUnitRadius(targetEntity, arenaRef) * uScale;

        let isAlreadyTranslated = false;
        let rotationAngle = 0;
        if (typeof ctx.getTransform === 'function') {
          const t = ctx.getTransform();
          if (t &&
              typeof t.a === 'number' && Number.isFinite(t.a) &&
              typeof t.b === 'number' && Number.isFinite(t.b) &&
              typeof t.c === 'number' && Number.isFinite(t.c) &&
              typeof t.d === 'number' && Number.isFinite(t.d) &&
              typeof t.e === 'number' && Number.isFinite(t.e) &&
              typeof t.f === 'number' && Number.isFinite(t.f)) {
            const matScaleX = Math.hypot(t.a, t.b) || 1;
            const matScaleY = Math.hypot(t.c, t.d) || 1;
            const transX = t.e / matScaleX;
            const transY = t.f / matScaleY;
            if (Math.hypot(transX, transY) > 1 &&
                Math.abs(transX - screenX) <= radiusPx + 24 &&
                Math.abs(transY - screenY) <= radiusPx + 24) {
              isAlreadyTranslated = true;
              if (t.b !== 0 || t.c !== 0) {
                rotationAngle = Math.atan2(t.b, t.a);
              }
            }
          }
        }

        const totalDuration = (typeof targetEntity._arcaneChannelDuration === 'number' && targetEntity._arcaneChannelDuration > 0)
          ? targetEntity._arcaneChannelDuration
          : 4.0;
        const elapsed = (typeof targetEntity._arcaneChannelElapsed === 'number' && Number.isFinite(targetEntity._arcaneChannelElapsed))
          ? targetEntity._arcaneChannelElapsed
          : 0;
        const progress = Math.max(0, Math.min(1, elapsed / totalDuration));
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 4);

        ctx.save();

        let cx = screenX;
        let cy = screenY;
        if (isAlreadyTranslated) {
          cx = 0;
          cy = 0;
          if (rotationAngle !== 0 && typeof ctx.rotate === 'function') {
            ctx.rotate(-rotationAngle);
          }
        }

        // Outer glowing violet channeling ring around Abjurer's medallion
        const glowRadius = radiusPx + (6 + pulse * 3) * uScale;
        ctx.beginPath();
        ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(192, 132, 252, ' + (0.45 + 0.35 * pulse).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1.5, 3 * uScale);
        ctx.shadowColor = '#a855f7';
        ctx.shadowBlur = 12 * uScale;
        ctx.stroke();

        // Radial channel progress arc
        const arcRadius = radiusPx + 10 * uScale;
        ctx.beginPath();
        ctx.arc(cx, cy, arcRadius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.25)';
        ctx.lineWidth = Math.max(2, 3.5 * uScale);
        ctx.stroke();

        if (progress > 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, arcRadius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
          ctx.strokeStyle = '#e879f9';
          ctx.lineWidth = Math.max(2.5, 4 * uScale);
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        ctx.restore();
      };
      wrappedDrawCustom._isAbjurerChannelWrapper = true;
      hostObj.drawCustom = wrappedDrawCustom;
    };

    attachDrawCustom(caster);
    if (targetCaster !== caster) {
      attachDrawCustom(targetCaster);
    }

    return channelTelegraph;
  }

  // Helper: Spawn caster pulse VFX (tactical wave + shockwave) upon completing Arcane Silence
  function spawnCasterSilenceWave(caster, simulationState, subsystems) {
    if (!simulationState || typeof simulationState !== 'object') return;
    const EngineVFX = subsystems.EngineVFX;
    const EngineArena = subsystems.EngineArena;
    const EngineUnit = subsystems.EngineUnit;
    const targetCaster = unwrapEntity(caster, EngineUnit) || caster;
    const pos = extractExplicitEntityCoords(caster, EngineArena, 0) ||
                (targetCaster !== caster ? extractExplicitEntityCoords(targetCaster, EngineArena, 0) : null) ||
                getEntityCoords(caster, 0, 0, EngineArena);

    if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
      EngineVFX.spawnTacticalWave(simulationState, {
        x: pos.x,
        y: pos.y,
        radius: 24,
        maxRadius: 420,
        expandSpeed: 540,
        duration: 0.75,
        color: '#a855f7',
        symbol: '🧿',
        shape: 'circle'
      });
    } else {
      if (!Array.isArray(simulationState.tacticalWaves)) {
        simulationState.tacticalWaves = [];
      }
      simulationState.tacticalWaves.push({
        x: pos.x,
        y: pos.y,
        radius: 24,
        maxRadius: 420,
        expandSpeed: 540,
        duration: 0.75,
        life: 0.75,
        color: '#a855f7',
        symbol: '🧿',
        shape: 'circle',
        active: true
      });
    }

    if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
      EngineVFX.spawnShockwave(simulationState, {
        shape: 'circle',
        x: pos.x,
        y: pos.y,
        radius: 16,
        maxRadius: 130,
        expandSpeed: 200,
        duration: 0.55,
        alpha: 0.9,
        fadeSpeed: 1.5,
        lineWidth: 4,
        color: '#8b5cf6'
      });
    } else {
      if (!Array.isArray(simulationState.shockwaves)) {
        simulationState.shockwaves = [];
      }
      simulationState.shockwaves.push({
        shape: 'circle',
        x: pos.x,
        y: pos.y,
        radius: 16,
        maxRadius: 130,
        expandSpeed: 200,
        duration: 0.55,
        life: 0.55,
        alpha: 0.9,
        fadeSpeed: 1.5,
        lineWidth: 4,
        color: '#8b5cf6',
        active: true
      });
    }
  }

  // Helper: Check if a unit already has an active status or impact text flag for stacking floating text offsets
  function hasExistingImpactTextOrStatus(hitUnit, effectType) {
    if (!hitUnit || typeof hitUnit !== 'object') return false;
    const inner = (hitUnit.unit && typeof hitUnit.unit === 'object' && hitUnit.unit !== hitUnit) ? hitUnit.unit : null;

    if (effectType === 'suppression') {
      if (hitUnit.isArcaneSilenced === true || (inner && inner.isArcaneSilenced === true)) return true;
      if (hitUnit._hasArcaneSilenceText === true || (inner && inner._hasArcaneSilenceText === true)) return true;
    } else if (effectType === 'silence') {
      if (hitUnit._hasArcaneSuppressionText === true || (inner && inner._hasArcaneSuppressionText === true)) return true;
    }

    const targetStatusId = effectType === 'suppression' ? 'arcane_silence' : 'arcane_suppression';
    const checkStatuses = function (list) {
      if (!Array.isArray(list)) return false;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (s && s.id === targetStatusId && s.active !== false && !s.expired && !s.isDead) {
          return true;
        }
      }
      return false;
    };

    return checkStatuses(hitUnit.statusEffects) ||
           checkStatuses(hitUnit.statuses) ||
           (inner ? (checkStatuses(inner.statusEffects) || checkStatuses(inner.statuses)) : false);
  }

  // Helper: Spawn floating status text on bolt impact with vertical offset if another bolt text already spawned
  function spawnBoltImpactText(hitUnit, text, color, activeState, ctx, subsystems) {
    const EngineVFX = subsystems.EngineVFX;
    const EngineUnit = subsystems.EngineUnit;
    const EngineArena = subsystems.EngineArena;
    const pos = getEntityCoords(hitUnit, 0, 0, EngineArena);
    const unitId = resolveCanonicalUnitId(hitUnit, EngineUnit) || undefined;

    const isSuppressionText = text === '-60% SPD!';
    const effectType = isSuppressionText ? 'suppression' : 'silence';
    const hasPriorText = hasExistingImpactTextOrStatus(hitUnit, effectType);
    const textOffsetY = hasPriorText ? 46 : 28;

    const inner = (hitUnit && hitUnit.unit && typeof hitUnit.unit === 'object' && hitUnit.unit !== hitUnit) ? hitUnit.unit : null;
    if (isSuppressionText) {
      hitUnit._hasArcaneSuppressionText = true;
      if (inner) inner._hasArcaneSuppressionText = true;
    } else {
      hitUnit._hasArcaneSilenceText = true;
      if (inner) inner._hasArcaneSilenceText = true;
    }

    const floatingPayload = {
      text: text,
      x: pos.x,
      y: pos.y - textOffsetY,
      color: color,
      unitId: unitId
    };

    if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
      EngineVFX.spawnFloatingText(activeState, floatingPayload);
    } else if (ctx && typeof ctx.addFloatingText === 'function') {
      ctx.addFloatingText(floatingPayload);
    } else if (activeState && typeof activeState.addFloatingText === 'function') {
      activeState.addFloatingText(floatingPayload);
    }
  }

  // Helper: Build circle bolt specification for enemies WITH active abilities (sized to unit model radius)
  function buildCircleBoltSpec(caster, enemyLane, simulationState, ctx) {
    const subsystems = resolveSubsystems(ctx, simulationState);
    const unitRadius = getUnitRadius(caster, subsystems.EngineArena);

    return {
      shape: 'circle',
      profile: 'homing',
      behavior: 'direct',
      speed: 560,
      radius: unitRadius,
      size: unitRadius * 2,
      color: '#8b5cf6',
      trailColor: '#a855f7',
      particleColor: '#c084fc',
      hasRibbon: true,
      trailType: 'ribbon',
      ribbonColor: '#9333ea',
      ribbonWidth: Math.max(8, Math.round(unitRadius * 1.1)),
      ribbonLength: 10,
      symbol: null,
      damage: 0,
      lane: enemyLane,
      sfxKey: 'arcane_silence',

      onImpact: function (hitUnit, state) {
        const activeState = state || simulationState;
        const impactSubsystems = resolveSubsystems(ctx, activeState);
        const EngineUnit = impactSubsystems.EngineUnit;
        const EngineTargeting = impactSubsystems.EngineTargeting;
        const EngineStatus = impactSubsystems.EngineStatus;

        if (!hitUnit || isUnitInactive(hitUnit, EngineUnit)) return;
        if (!isTargetable(hitUnit, caster, EngineTargeting)) return;

        const statusConfig = {
          id: 'arcane_silence',
          name: 'Arcane Silence',
          type: 'debuff',
          isDebuff: true,
          isCrowdControl: true,
          ccType: 'silence',
          tags: ['Debuff', 'Magic', 'CrowdControl', 'Silence'],
          stackingMode: 'REFRESH',
          duration: Infinity,
          baseDuration: Infinity,
          isPermanent: true,
          isSilenced: true,
          preventAllActiveAbilities: true,

          onApply: function (targetUnit) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            targetUnit.isSilenced = true;
            targetUnit.isCastRestricted = true;
            targetUnit.isArcaneSilenced = true;
            if (targetUnit.main_stats && typeof targetUnit.main_stats === 'object') {
              targetUnit.main_stats.isSilenced = true;
              targetUnit.main_stats.isCastRestricted = true;
              targetUnit.main_stats.isArcaneSilenced = true;
            }
            if (targetUnit.unit && typeof targetUnit.unit === 'object' && targetUnit.unit !== targetUnit) {
              targetUnit.unit.isSilenced = true;
              targetUnit.unit.isCastRestricted = true;
              targetUnit.unit.isArcaneSilenced = true;
              if (targetUnit.unit.main_stats && typeof targetUnit.unit.main_stats === 'object') {
                targetUnit.unit.main_stats.isSilenced = true;
                targetUnit.unit.main_stats.isCastRestricted = true;
                targetUnit.unit.main_stats.isArcaneSilenced = true;
              }
            }
          },

          onTick: function (targetUnit, status) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            targetUnit.isSilenced = true;
            targetUnit.isCastRestricted = true;
            targetUnit.isArcaneSilenced = true;
            if (targetUnit.main_stats && typeof targetUnit.main_stats === 'object') {
              targetUnit.main_stats.isSilenced = true;
              targetUnit.main_stats.isCastRestricted = true;
              targetUnit.main_stats.isArcaneSilenced = true;
            }
            if (targetUnit.unit && typeof targetUnit.unit === 'object' && targetUnit.unit !== targetUnit) {
              targetUnit.unit.isSilenced = true;
              targetUnit.unit.isCastRestricted = true;
              targetUnit.unit.isArcaneSilenced = true;
            }

            if (status && typeof status === 'object') {
              status.duration = Infinity;
              status.maxDuration = Infinity;
              status.isPermanent = true;
            }
          },

          onRemove: function (targetUnit) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            targetUnit.isArcaneSilenced = false;
            if (targetUnit.main_stats && typeof targetUnit.main_stats === 'object') {
              targetUnit.main_stats.isArcaneSilenced = false;
            }
            if (targetUnit.unit && typeof targetUnit.unit === 'object' && targetUnit.unit !== targetUnit) {
              targetUnit.unit.isArcaneSilenced = false;
            }
            const statusEngine = resolveSubsystem('EngineStatus', ctx, activeState);
            if (statusEngine && typeof statusEngine.updateControlFlags === 'function') {
              statusEngine.updateControlFlags(targetUnit);
            }
          }
        };

        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          const appliedStatus = EngineStatus.applyStatusEffect(hitUnit, statusConfig, caster, activeState);
          if (!appliedStatus) {
            return;
          }
          if (typeof appliedStatus === 'object') {
            appliedStatus.duration = Infinity;
            appliedStatus.maxDuration = Infinity;
            appliedStatus.isPermanent = true;
          }
        } else {
          if (!Array.isArray(hitUnit.statusEffects)) {
            hitUnit.statusEffects = [];
          }
          hitUnit.statusEffects = hitUnit.statusEffects.filter(function (s) { return s && s.id !== 'arcane_silence'; });
          hitUnit.statusEffects.push({
            id: 'arcane_silence',
            name: 'Arcane Silence',
            type: 'debuff',
            isDebuff: true,
            isCrowdControl: true,
            ccType: 'silence',
            tags: ['Debuff', 'Magic', 'CrowdControl', 'Silence'],
            duration: Infinity,
            maxDuration: Infinity,
            isPermanent: true,
            isSilenced: true,
            isCastRestricted: true,
            isArcaneSilenced: true,
            preventAllActiveAbilities: true
          });
          hitUnit.isSilenced = true;
          hitUnit.isCastRestricted = true;
          hitUnit.isArcaneSilenced = true;
          if (hitUnit.main_stats && typeof hitUnit.main_stats === 'object') {
            hitUnit.main_stats.isSilenced = true;
            hitUnit.main_stats.isCastRestricted = true;
            hitUnit.main_stats.isArcaneSilenced = true;
          }
        }

        spawnBoltImpactText(hitUnit, 'SILENCED!', '#c084fc', activeState, ctx, impactSubsystems);
      }
    };
  }

  // Helper: Build square bolt specification for ALL living, targetable enemies (sized to unit model radius)
  function buildSquareBoltSpec(caster, enemyLane, simulationState, ctx) {
    const subsystems = resolveSubsystems(ctx, simulationState);
    const unitRadius = getUnitRadius(caster, subsystems.EngineArena);

    return {
      shape: 'square',
      profile: 'homing',
      behavior: 'direct',
      speed: 560,
      radius: unitRadius,
      size: unitRadius * 2,
      color: '#38bdf8',
      trailColor: '#818cf8',
      particleColor: '#a5b4fc',
      hasRibbon: true,
      trailType: 'ribbon',
      ribbonColor: '#4f46e5',
      ribbonWidth: Math.max(8, Math.round(unitRadius * 1.1)),
      ribbonLength: 10,
      symbol: '■',
      damage: 0,
      lane: enemyLane,
      sfxKey: 'arcane_silence',

      onImpact: function (hitUnit, state) {
        const activeState = state || simulationState;
        const impactSubsystems = resolveSubsystems(ctx, activeState);
        const EngineUnit = impactSubsystems.EngineUnit;
        const EngineTargeting = impactSubsystems.EngineTargeting;
        const EngineStatus = impactSubsystems.EngineStatus;

        if (!hitUnit || isUnitInactive(hitUnit, EngineUnit)) return;
        if (!isTargetable(hitUnit, caster, EngineTargeting)) return;

        const speedDebuffConfig = {
          id: 'arcane_suppression',
          name: 'Arcane Suppression',
          type: 'debuff',
          isDebuff: true,
          tags: ['Debuff', 'Magic'],
          stackingMode: 'REFRESH',
          duration: Infinity,
          baseDuration: Infinity,
          isPermanent: true,
          isSlowed: true,
          modifiers: {
            movespeedMult: 0.4,
            attack_speedMult: 0.4
          },

          onApply: function (targetUnit) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            targetUnit.isSlowed = true;
            if (targetUnit.main_stats && typeof targetUnit.main_stats === 'object') {
              targetUnit.main_stats.isSlowed = true;
            }
            if (targetUnit.unit && typeof targetUnit.unit === 'object' && targetUnit.unit !== targetUnit) {
              targetUnit.unit.isSlowed = true;
              if (targetUnit.unit.main_stats && typeof targetUnit.unit.main_stats === 'object') {
                targetUnit.unit.main_stats.isSlowed = true;
              }
            }
          },

          onTick: function (targetUnit, status) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            targetUnit.isSlowed = true;
            if (targetUnit.main_stats && typeof targetUnit.main_stats === 'object') {
              targetUnit.main_stats.isSlowed = true;
            }
            if (targetUnit.unit && typeof targetUnit.unit === 'object' && targetUnit.unit !== targetUnit) {
              targetUnit.unit.isSlowed = true;
            }

            if (status && typeof status === 'object') {
              status.duration = Infinity;
              status.maxDuration = Infinity;
              status.isPermanent = true;
              status.isSlowed = true;
            }
          },

          onRemove: function (targetUnit) {
            if (!targetUnit || typeof targetUnit !== 'object') return;
            const statusEngine = resolveSubsystem('EngineStatus', ctx, activeState);
            if (statusEngine) {
              if (typeof statusEngine.recalculateStatModifiers === 'function') {
                statusEngine.recalculateStatModifiers(targetUnit);
              }
              if (typeof statusEngine.updateControlFlags === 'function') {
                statusEngine.updateControlFlags(targetUnit);
              }
            } else {
              targetUnit.isSlowed = false;
            }
          }
        };

        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          const appliedStatus = EngineStatus.applyStatusEffect(hitUnit, speedDebuffConfig, caster, activeState);
          if (!appliedStatus) {
            return;
          }
          if (typeof appliedStatus === 'object') {
            appliedStatus.duration = Infinity;
            appliedStatus.maxDuration = Infinity;
            appliedStatus.isPermanent = true;
            appliedStatus.isSlowed = true;
          }
        } else {
          if (!Array.isArray(hitUnit.statusEffects)) {
            hitUnit.statusEffects = [];
          }
          const hadExisting = hitUnit.statusEffects.some(function (s) { return s && s.id === 'arcane_suppression'; });
          hitUnit.statusEffects = hitUnit.statusEffects.filter(function (s) { return s && s.id !== 'arcane_suppression'; });
          hitUnit.statusEffects.push({
            id: 'arcane_suppression',
            name: 'Arcane Suppression',
            type: 'debuff',
            isDebuff: true,
            tags: ['Debuff', 'Magic'],
            duration: Infinity,
            maxDuration: Infinity,
            isPermanent: true,
            isSlowed: true,
            modifiers: {
              movespeedMult: 0.4,
              attack_speedMult: 0.4
            }
          });
          hitUnit.isSlowed = true;
          if (!hadExisting) {
            const curMoveMult = (typeof hitUnit.movespeedMult === 'number' && Number.isFinite(hitUnit.movespeedMult)) ? hitUnit.movespeedMult : 1.0;
            const curAtkMult = (typeof hitUnit.attack_speedMult === 'number' && Number.isFinite(hitUnit.attack_speedMult)) ? hitUnit.attack_speedMult : 1.0;
            hitUnit.movespeedMult = curMoveMult * 0.4;
            hitUnit.attack_speedMult = curAtkMult * 0.4;
          }
          if (hitUnit.main_stats && typeof hitUnit.main_stats === 'object') {
            hitUnit.main_stats.isSlowed = true;
            if (!hadExisting) {
              const mainMoveMult = (typeof hitUnit.main_stats.movespeedMult === 'number' && Number.isFinite(hitUnit.main_stats.movespeedMult)) ? hitUnit.main_stats.movespeedMult : 1.0;
              const mainAtkMult = (typeof hitUnit.main_stats.attack_speedMult === 'number' && Number.isFinite(hitUnit.main_stats.attack_speedMult)) ? hitUnit.main_stats.attack_speedMult : 1.0;
              hitUnit.main_stats.movespeedMult = mainMoveMult * 0.4;
              hitUnit.main_stats.attack_speedMult = mainAtkMult * 0.4;
            }
          }
        }

        spawnBoltImpactText(hitUnit, '-60% SPD!', '#38bdf8', activeState, ctx, impactSubsystems);
      }
    };
  }

  // Helper: Dispatch square bolts to ALL enemies and circle bolts additionally to enemies with active abilities
  function applyArcaneSilenceCompletion(caster, simulationState, context, subsystems) {
    const ctx = context || {};
    const EngineUnit = subsystems.EngineUnit;
    const EngineArena = subsystems.EngineArena;
    const EngineProjectile = subsystems.EngineProjectile;

    if (!caster || isUnitInactive(caster, EngineUnit)) {
      return { success: false, affectedCount: 0, duration: Infinity };
    }

    // Emit Caster Arcane Pulse Wave
    spawnCasterSilenceWave(caster, simulationState, subsystems);

    const arenaEnemies = getArenaEnemyUnits(caster, simulationState, subsystems);
    if (arenaEnemies.length === 0) {
      return { success: false, affectedCount: 0, duration: Infinity };
    }

    const targetCaster = unwrapEntity(caster, EngineUnit) || caster;
    const casterPos = extractExplicitEntityCoords(caster, EngineArena, 0) ||
                      (targetCaster !== caster ? extractExplicitEntityCoords(targetCaster, EngineArena, 0) : null) ||
                      getEntityCoords(caster, 0, 0, EngineArena);
    const perpendicularOffset = 14;
    let dispatchedCount = 0;

    for (let i = 0; i < arenaEnemies.length; i++) {
      const enemy = arenaEnemies[i];
      if (!enemy || isUnitInactive(enemy, EngineUnit)) continue;

      const enemyLane = resolveEnemyLane(enemy, simulationState, EngineArena);
      const enemyHasActive = hasActiveAbilities(enemy, EngineUnit);
      const squareBoltSpec = buildSquareBoltSpec(caster, enemyLane, simulationState, ctx);

      if (enemyHasActive) {
        const circleBoltSpec = buildCircleBoltSpec(caster, enemyLane, simulationState, ctx);
        const enemyPos = extractExplicitEntityCoords(enemy, EngineArena, 0) ||
                         getEntityCoords(enemy, casterPos.x, casterPos.y, EngineArena);
        const dx = enemyPos.x - casterPos.x;
        const dy = enemyPos.y - casterPos.y;
        const angle = (dx === 0 && dy === 0) ? 0 : Math.atan2(dy, dx);
        const perpX = -Math.sin(angle);
        const perpY = Math.cos(angle);

        squareBoltSpec.x = casterPos.x - perpX * perpendicularOffset;
        squareBoltSpec.y = casterPos.y - perpY * perpendicularOffset;
        circleBoltSpec.x = casterPos.x + perpX * perpendicularOffset;
        circleBoltSpec.y = casterPos.y + perpY * perpendicularOffset;

        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          EngineProjectile.spawnProjectile(caster, enemy, squareBoltSpec, simulationState);
          EngineProjectile.spawnProjectile(caster, enemy, circleBoltSpec, simulationState);
        } else {
          if (typeof squareBoltSpec.onImpact === 'function') {
            squareBoltSpec.onImpact(enemy, simulationState);
          }
          if (typeof circleBoltSpec.onImpact === 'function') {
            circleBoltSpec.onImpact(enemy, simulationState);
          }
        }
      } else {
        squareBoltSpec.x = casterPos.x;
        squareBoltSpec.y = casterPos.y;

        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          EngineProjectile.spawnProjectile(caster, enemy, squareBoltSpec, simulationState);
        } else if (typeof squareBoltSpec.onImpact === 'function') {
          squareBoltSpec.onImpact(enemy, simulationState);
        }
      }

      dispatchedCount++;
    }

    return {
      success: dispatchedCount > 0,
      affectedCount: dispatchedCount,
      duration: Infinity
    };
  }

  const abilityData = {
    arcane_silence: {
      id: 'arcane_silence',
      type: 'active',
      isPassive: false,
      ability_name: 'Arcane Silence',
      ability_description: "Once per battle, channels for 4.0s to fire homing bolts at all targetable enemies across both lanes, permanently reducing their Move Speed and Attack Speed by 60% and permanently silencing enemies with active abilities.",
      cooldown: Infinity,
      charges: 1,
      maxCharges: 1,
      channelDuration: 4.0,
      duration: Infinity,
      castRange: 0,
      sameLaneOnly: false,
      targetType: 'enemy',
      isPhysical: false,
      soundEffect: 'arcane_silence',
      volume: 1.0,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (hasCastArcaneSilence(caster)) {
          return false;
        }
        const subsystems = resolveSubsystems(options, simulationState);
        if (isUnitInactive(caster, subsystems.EngineUnit)) {
          return false;
        }
        const arenaEnemies = getArenaEnemyUnits(caster, simulationState, subsystems);
        return arenaEnemies.length > 0;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        if (hasCastArcaneSilence(caster)) {
          return { success: false, reason: 'ALREADY_CAST', affectedCount: 0 };
        }

        const ctx = context || {};
        const subsystems = resolveSubsystems(ctx, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const EngineArena = subsystems.EngineArena;
        const EngineVFX = subsystems.EngineVFX;
        const EngineAudio = subsystems.EngineAudio;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false, affectedCount: 0 };
        }

        const config = mergedConfig || {};
        const channelDuration = (typeof config.channelDuration === 'number' && Number.isFinite(config.channelDuration) && config.channelDuration > 0)
          ? config.channelDuration
          : 4.0;

        // Verify at least 1 living, targetable enemy exists in the arena before starting channel
        const arenaEnemies = getArenaEnemyUnits(caster, simulationState, subsystems);
        if (arenaEnemies.length === 0) {
          return { success: false, affectedCount: 0 };
        }

        // Lock Arcane Silence immediately once validated so it can only be cast once per battle
        markArcaneSilenceCast(caster);

        // If channel completion is explicitly bypassed, dispatch bolts immediately
        if (ctx && ctx.isChannelComplete === true) {
          return applyArcaneSilenceCompletion(caster, simulationState, ctx, subsystems);
        }

        // Start 4.0-second channeling visuals on Abjurer
        const channelTelegraph = startChannelingVisuals(caster, channelDuration, simulationState, subsystems);
        const targetCaster = unwrapEntity(caster, EngineUnit) || caster;

        // Configure 4.0-second channel state compatible with EngineAbilities.updateAbilities
        const tickInterval = 0.1;
        const channelDescriptor = {
          abilityId: 'arcane_silence',
          duration: channelDuration,
          timer: channelDuration,
          tickTimer: tickInterval,
          tickInterval: tickInterval,
          isPhysical: false,
          isPassive: false,
          mergedConfig: config,

          onTick: function (unit, simState) {
            if (!unit || typeof unit !== 'object') return;
            const totalDur = (typeof unit._arcaneChannelDuration === 'number' && unit._arcaneChannelDuration > 0)
              ? unit._arcaneChannelDuration
              : channelDuration;

            let nextElapsed;
            if (typeof unit.channelTimer === 'number' && Number.isFinite(unit.channelTimer) && unit.channelTimer < totalDur) {
              nextElapsed = Math.max(0, Math.min(totalDur, totalDur - unit.channelTimer));
            } else {
              const prevElapsed = (typeof unit._arcaneChannelElapsed === 'number' && Number.isFinite(unit._arcaneChannelElapsed))
                ? unit._arcaneChannelElapsed
                : 0;
              nextElapsed = Math.min(totalDur, prevElapsed + tickInterval);
            }

            unit._arcaneChannelElapsed = nextElapsed;
            if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
              unit.unit._arcaneChannelElapsed = nextElapsed;
            }
            if (caster && caster !== unit) {
              caster._arcaneChannelElapsed = nextElapsed;
            }

            const arenaRef = resolveSubsystem('EngineArena', ctx, simState || simulationState);
            const activeChannelTelegraph = unit._arcaneChannelTelegraph ||
              (caster && caster._arcaneChannelTelegraph) ||
              (targetCaster && targetCaster._arcaneChannelTelegraph) ||
              channelTelegraph;
            if (activeChannelTelegraph && !activeChannelTelegraph.expired) {
              const livePos =
                (unit && unit !== targetCaster ? extractExplicitEntityCoords(unit, arenaRef, 0) : null) ||
                extractExplicitEntityCoords(caster, arenaRef, 0) ||
                (targetCaster ? extractExplicitEntityCoords(targetCaster, arenaRef, 0) : null);
              if (livePos) {
                activeChannelTelegraph.x = livePos.x;
                activeChannelTelegraph.y = livePos.y;
              }
            }
          },

          onComplete: function (unit, simState) {
            if (!unit || typeof unit !== 'object') return;
            cleanupChannelingVisuals(unit);
            if (caster && caster !== unit) {
              cleanupChannelingVisuals(caster);
            }
            unit.isChanneling = false;
            unit.channelTimer = 0;
            unit.currentChannel = null;
            unit.channelState = null;

            const activeSimState = simState || simulationState;
            const completionSubsystems = resolveSubsystems(ctx, activeSimState);
            applyArcaneSilenceCompletion(unit, activeSimState, ctx, completionSubsystems);
          },

          onInterrupt: function (unit, reason) {
            if (!unit || typeof unit !== 'object') return;
            cleanupChannelingVisuals(unit);
            if (caster && caster !== unit) {
              cleanupChannelingVisuals(caster);
            }
            unit.isChanneling = false;
            unit.channelTimer = 0;
            unit.currentChannel = null;
            unit.channelState = null;
          }
        };

        caster.isChanneling = true;
        caster.channelTimer = channelDuration;
        caster.channelDuration = channelDuration;
        caster.currentChannel = channelDescriptor;
        caster.channelState = channelDescriptor;

        // Display Ability Banner when channeling starts
        const bannerPayload = {
          text: 'ARCANE SILENCE',
          abilityName: 'Arcane Silence',
          icon: '🧿',
          caster: targetCaster,
          duration: channelDuration
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        } else if (simulationState && Array.isArray(simulationState.abilityBanners)) {
          simulationState.abilityBanners.push({
            text: 'ARCANE SILENCE',
            abilityName: 'Arcane Silence',
            icon: '🧿',
            caster: targetCaster,
            unit: targetCaster,
            duration: channelDuration,
            maxDuration: channelDuration,
            active: true
          });
        }

        // Fallback spatial audio only when invoked directly outside EngineAbilities
        const invokedViaEngineAbilities = Boolean(ctx && (ctx.EngineAbilities || ctx.engines));
        if (!invokedViaEngineAbilities && EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
          const sfxName = (typeof config.soundEffect === 'string' && config.soundEffect)
            ? config.soundEffect
            : 'arcane_silence';
          const sfxVolume = (typeof config.volume === 'number' && Number.isFinite(config.volume))
            ? config.volume
            : 1.0;
          const casterPos = extractExplicitEntityCoords(caster, EngineArena, 0) ||
                            (targetCaster !== caster ? extractExplicitEntityCoords(targetCaster, EngineArena, 0) : null) ||
                            getEntityCoords(caster, 0, 0, EngineArena);
          EngineAudio.playSpatialSFX(sfxName, casterPos.x, sfxVolume);
        }

        return {
          success: true,
          reason: 'CHANNEL_STARTED',
          channelDuration: channelDuration
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '036',
    name: 'Abjurer',
    icon: '🧿',
    role: 'artillery',
    description: "Pair behind tanks to channel 4s once per battle, permanently slowing all enemies by 60% & silencing casters globally. Weak vs divers, interrupts, stealth & burst.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: attack_speed | Low: health_max, defense, attack_damage
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 120,
      health_current: 120,
      attack_damage: 10,
      attack_speed: 1.70,
      attack_range: 6,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 55,
      defense: 4
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 520,
      radius: 5,
      color: '#8b5cf6',
      trailColor: '#a855f7',
      particleColor: '#c084fc',
      symbol: '🧿',
      sfxKey: 'magic_missile',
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