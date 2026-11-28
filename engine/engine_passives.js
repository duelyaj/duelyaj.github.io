/**
 * engine_passives.js - Passive Ability Evaluation, Aura/Zone Lifecycle & Mitigation Engine
 *
 * Sole authority for:
 * - Evaluating passive ability activation conditions ('always-on', 'hp_below_threshold',
 *   'enemy_in_range', 'allies_nearby', 'on_take_damage', 'out_of_combat', 'on_kill',
 *   'on_death', custom functions)
 * - Managing per-unit passive runtime state (unit.passiveState)
 * - Activating newly satisfied passives, running onUpdate/maintain ticks, and syncing
 *   position-tracking passive zones/auras/telegraphs to owner coordinates
 * - Triggering one-time 'on_death' passives and deactivating active passives on battle death
 * - Deactivating expired or invalidated passives, cleaning up owned zones/auras, and
 *   dispelling applied passive buffs via EngineStatus.dispel
 * - Resolving lane-locked passive mitigation rules (such as Fortress Bulwark)
 */

(function (root, factory) {
  const moduleExport = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleExport; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = moduleExport;
  }

  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) { globalScope.EnginePassives = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EnginePassives = moduleExport; }
  if (typeof window !== 'undefined') { window.EnginePassives = moduleExport; }
  if (typeof self !== 'undefined') { self.EnginePassives = moduleExport; }
  if (typeof global !== 'undefined') { global.EnginePassives = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: CANONICAL SUBSYSTEM DELEGATES & ENTITY IDENTITY HELPERS
     ========================================================================== */

  /**
   * Resolves a peer engine subsystem reference from simulationState or global scope.
   *
   * @param {string} name - Engine global symbol name.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {Object|null} Resolved engine module or null.
   */
  function resolveEngine(name, simulationState) {
    if (simulationState && typeof simulationState === 'object') {
      if (simulationState.engines && simulationState.engines[name]) {
        return simulationState.engines[name];
      }
      if (simulationState[name]) {
        return simulationState[name];
      }
    }
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    if (typeof self !== 'undefined' && self[name]) return self[name];
    if (typeof global !== 'undefined' && global[name]) return global[name];
    return null;
  }

  /**
   * Unwraps polymorphic { unit, ... } wrappers via EngineUnit.unwrapUnit.
   *
   * @param {*} entity - Candidate unit entity or wrapper.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {*} Unwrapped unit entity.
   */
  function unwrapUnit(entity, simulationState) {
    if (!entity || typeof entity !== 'object') return entity;
    const engineUnit = resolveEngine('EngineUnit', simulationState);
    if (engineUnit && typeof engineUnit.unwrapUnit === 'function') {
      return engineUnit.unwrapUnit(entity);
    }
    if (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  /**
   * Resolves canonical unit identifier via EngineUnit.getUnitId(EngineUnit.unwrapUnit(entity)).
   *
   * @param {*} entity - Unit entity, wrapper, or ID.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {string|number|null} Canonical unit identifier or null.
   */
  function getCanonicalUnitId(entity, simulationState) {
    if (entity === null || entity === undefined) return null;
    if (typeof entity === 'string' || typeof entity === 'number') return entity;
    const unwrapped = unwrapUnit(entity, simulationState);
    const engineUnit = resolveEngine('EngineUnit', simulationState);
    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      const resolvedId = engineUnit.getUnitId(unwrapped);
      if (resolvedId !== null && resolvedId !== undefined && resolvedId !== '') {
        return resolvedId;
      }
    }
    if (unwrapped && typeof unwrapped === 'object') {
      if (unwrapped.instanceId !== undefined && unwrapped.instanceId !== null && unwrapped.instanceId !== '') {
        return unwrapped.instanceId;
      }
      if (unwrapped.id !== undefined && unwrapped.id !== null && unwrapped.id !== '') {
        return unwrapped.id;
      }
    }
    if (entity && typeof entity === 'object') {
      if (entity.instanceId !== undefined && entity.instanceId !== null && entity.instanceId !== '') {
        return entity.instanceId;
      }
      if (entity.id !== undefined && entity.id !== null && entity.id !== '') {
        return entity.id;
      }
    }
    return null;
  }

  /**
   * Compares two entity references using both direct/unwrapped reference equality
   * and canonical unit ID matching.
   *
   * @param {*} entityA - First entity reference or wrapper.
   * @param {*} entityB - Second entity reference or wrapper.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {boolean} True if both references refer to the same unit entity.
   */
  function isSameEntity(entityA, entityB, simulationState) {
    if (!entityA || !entityB) return false;
    if (entityA === entityB) return true;

    const unwrappedA = unwrapUnit(entityA, simulationState);
    const unwrappedB = unwrapUnit(entityB, simulationState);
    if (unwrappedA && unwrappedB && unwrappedA === unwrappedB) return true;

    const idA = getCanonicalUnitId(unwrappedA, simulationState);
    const idB = getCanonicalUnitId(unwrappedB, simulationState);
    if (idA !== null && idA !== undefined && idA !== '' &&
        idB !== null && idB !== undefined && idB !== '') {
      return idA === idB || String(idA) === String(idB);
    }

    return false;
  }

  /**
   * Resolves a passive ability configuration by delegating directly to
   * EngineAbilities.resolveConfig(abilityDef, null, simulationState).
   *
   * @param {Object} abilityDef - Inline ability definition object.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {Object} Merged passive configuration object.
   */
  function getResolvedPassiveConfig(abilityDef, simulationState) {
    const def = abilityDef || {};
    const engineAbilities = resolveEngine('EngineAbilities', simulationState);

    if (engineAbilities && typeof engineAbilities.resolveConfig === 'function') {
      const resolved = engineAbilities.resolveConfig(def, null, simulationState);
      if (resolved && typeof resolved === 'object') {
        resolved.isPassive = true;
        resolved.cooldown = 0;
        if (typeof resolved.cooldownMs === 'number') {
          resolved.cooldownMs = 0;
        }
      }
      return resolved;
    }

    const baseDefaults = (def.defaultConfig || def.defaults) || {};
    const runtimeConfig = def.configOverride || {};
    return Object.assign({}, baseDefaults, def, runtimeConfig, {
      isPassive: true,
      cooldown: 0,
      cooldownMs: 0,
      castRange: typeof def.castRange === 'number' ? def.castRange : (def.range || baseDefaults.castRange || baseDefaults.range || 0),
      sameLaneOnly: def.sameLaneOnly !== undefined ? Boolean(def.sameLaneOnly) : true,
      isPhysical: Boolean(def.isPhysical)
    });
  }

  /**
   * Builds an ExecutionContext by delegating directly to
   * EngineAbilities.buildExecutionContext(unit, null, simulationState, activationOptions).
   *
   * @param {Object} unit - Passive owner unit entity.
   * @param {Object} simulationState - Master battle simulation state.
   * @param {Object} [activationOptions] - Optional passive activation metadata flags.
   * @returns {Object} ExecutionContext object.
   */
  function getExecutionContext(unit, simulationState, activationOptions) {
    const engineAbilities = resolveEngine('EngineAbilities', simulationState);
    if (engineAbilities && typeof engineAbilities.buildExecutionContext === 'function') {
      return activationOptions !== undefined
        ? engineAbilities.buildExecutionContext(unit, null, simulationState, activationOptions)
        : engineAbilities.buildExecutionContext(unit, null, simulationState);
    }

    const engineVFX = resolveEngine('EngineVFX', simulationState);
    const subsystems = {
      EngineCombat: resolveEngine('EngineCombat', simulationState),
      EngineMovement: resolveEngine('EngineMovement', simulationState),
      EngineStatus: resolveEngine('EngineStatus', simulationState),
      EngineProjectile: resolveEngine('EngineProjectile', simulationState),
      EngineSummon: resolveEngine('EngineSummon', simulationState),
      EngineRendering: resolveEngine('EngineRendering', simulationState),
      EngineAudio: resolveEngine('EngineAudio', simulationState),
      EngineArena: resolveEngine('EngineArena', simulationState),
      EngineUnit: resolveEngine('EngineUnit', simulationState),
      EngineLogger: resolveEngine('EngineLogger', simulationState),
      EngineVFX: engineVFX,
      EngineTargeting: resolveEngine('EngineTargeting', simulationState),
      EngineHazards: resolveEngine('EngineHazards', simulationState),
      EnginePhysics: resolveEngine('EnginePhysics', simulationState),
      EnginePassives: EnginePassives,
      SystemAudio: resolveEngine('SystemAudio', simulationState)
    };

    return Object.assign({}, activationOptions, subsystems, {
      engines: subsystems,
      EngineAbilities: engineAbilities,
      createTelegraph: function (arg1, arg2) {
        if (!engineVFX || typeof engineVFX.createTelegraph !== 'function') return null;
        return arg2
          ? engineVFX.createTelegraph(arg1, Object.assign({ caster: unit }, arg2))
          : engineVFX.createTelegraph(simulationState, Object.assign({ caster: unit }, arg1));
      },
      createBanner: function (arg1, arg2) {
        if (!engineVFX || typeof engineVFX.createBanner !== 'function') return null;
        return arg2
          ? engineVFX.createBanner(arg1, Object.assign({ caster: unit }, arg2))
          : engineVFX.createBanner(simulationState, Object.assign({ caster: unit }, arg1));
      },
      addFloatingText: function (arg1, arg2, arg3, arg4) {
        if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
          return arg2 !== undefined
            ? engineVFX.spawnFloatingText(arg1, arg2, arg3, arg4)
            : engineVFX.spawnFloatingText(simulationState, arg1);
        }
        const sObj = arg2 ? arg1 : simulationState;
        const pObj = arg2 ? arg2 : arg1;
        return (sObj && typeof sObj.addFloatingText === 'function') ? sObj.addFloatingText(pObj) : null;
      }
    });
  }

  /**
   * Evaluates whether an entity is dead or inactive via EngineUnit.isUnitInactive.
   *
   * @param {Object} entity - Unit entity instance.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {boolean} True if entity is inactive/dead.
   */
  function isUnitInactive(entity, simulationState) {
    if (!entity) return true;
    const engineUnit = resolveEngine('EngineUnit', simulationState);
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return engineUnit.isUnitInactive(entity);
    }
    const u = unwrapUnit(entity, simulationState);
    if (entity.isDead || entity.despawned || entity.breached || entity.hasReachedZone) return true;
    if (u && (u.isDead || u.despawned || u.breached || u.hasReachedZone)) return true;
    const targetObj = u || entity;
    const hp = (targetObj.main_stats && typeof targetObj.main_stats.health_current === 'number')
      ? targetObj.main_stats.health_current
      : targetObj.health_current;
    return typeof hp === 'number' && hp <= 0;
  }

  /**
   * Evaluates whether a unit actually died in battle (isDead === true or health_current <= 0)
   * without being despawned, breached, or having reached the opposing zone.
   *
   * @param {Object} entity - Unit entity or wrapper.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {boolean} True if unit died in battle.
   */
  function didUnitDieInBattle(entity, simulationState) {
    if (!entity || typeof entity !== 'object') return false;
    const unwrapped = unwrapUnit(entity, simulationState);
    if (!unwrapped || typeof unwrapped !== 'object') return false;

    if (unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    if (entity !== unwrapped && (entity.despawned || entity.breached || entity.hasReachedZone)) return false;
    if (unwrapped.stats && (unwrapped.stats.despawned || unwrapped.stats.breached || unwrapped.stats.hasReachedZone)) return false;

    if (unwrapped.isDead === true || entity.isDead === true || (unwrapped.stats && unwrapped.stats.isDead === true)) {
      return true;
    }

    const hasExplicitHp = Boolean(
      (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number' && Number.isFinite(unwrapped.main_stats.health_current)) ||
      (typeof unwrapped.health_current === 'number' && Number.isFinite(unwrapped.health_current)) ||
      (unwrapped.stats && typeof unwrapped.stats.health_current === 'number' && Number.isFinite(unwrapped.stats.health_current)) ||
      (entity !== unwrapped && entity.main_stats && typeof entity.main_stats.health_current === 'number' && Number.isFinite(entity.main_stats.health_current)) ||
      (entity !== unwrapped && typeof entity.health_current === 'number' && Number.isFinite(entity.health_current))
    );
    if (!hasExplicitHp) return false;

    const engineUnit = resolveEngine('EngineUnit', simulationState);
    const currentHp = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
      ? engineUnit.getHealthCurrent(unwrapped)
      : (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number')
        ? unwrapped.main_stats.health_current
        : (typeof unwrapped.health_current === 'number'
            ? unwrapped.health_current
            : (unwrapped.stats && typeof unwrapped.stats.health_current === 'number'
                ? unwrapped.stats.health_current
                : entity.health_current));

    return typeof currentHp === 'number' && Number.isFinite(currentHp) && currentHp <= 0;
  }

  /**
   * Resolves normalized team string via EngineArena.getNormalizedTeam.
   *
   * @param {Object|string} entityOrTeam - Unit entity or raw team string.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {string} Normalized team identifier ('user' | 'enemy' | '').
   */
  function getNormalizedTeam(entityOrTeam, simulationState) {
    const engineArena = resolveEngine('EngineArena', simulationState);
    if (engineArena && typeof engineArena.getNormalizedTeam === 'function') {
      return engineArena.getNormalizedTeam(entityOrTeam);
    }
    const unwrapped = unwrapUnit(entityOrTeam, simulationState);
    const raw = (unwrapped && typeof unwrapped === 'object')
      ? (unwrapped.team !== undefined ? unwrapped.team : unwrapped.side)
      : entityOrTeam;
    if (raw === undefined || raw === null) return '';
    const str = String(raw).trim().toLowerCase();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  /**
   * Checks whether two entities or lane identifiers belong to the same lane
   * via EngineArena.isSameLane.
   *
   * @param {Object|string} laneA - First entity or lane identifier.
   * @param {Object|string} laneB - Second entity or lane identifier.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {boolean} True if assigned to the same lane.
   */
  function isSameLane(laneA, laneB, simulationState) {
    const engineArena = resolveEngine('EngineArena', simulationState);
    if (engineArena && typeof engineArena.isSameLane === 'function') {
      return engineArena.isSameLane(laneA, laneB);
    }
    return true;
  }

  /**
   * Converts grid-unit ranges (<= 15) to pixels via EngineArena.getPixelRange
   * while preserving pixel-denominated ranges (> 15).
   *
   * @param {number} rangeVal - Grid-unit or pixel range value.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {number} Range in virtual arena pixels.
   */
  function resolveRangePixels(rangeVal, simulationState) {
    if (typeof rangeVal !== 'number' || !Number.isFinite(rangeVal) || rangeVal <= 0) {
      return 0;
    }
    if (rangeVal > 15) {
      return rangeVal;
    }
    const engineArena = resolveEngine('EngineArena', simulationState);
    if (engineArena && typeof engineArena.getPixelRange === 'function') {
      return engineArena.getPixelRange(rangeVal);
    }
    return rangeVal * 35;
  }

  /**
   * Computes scaled unit collision radius via EngineArena.getUnitRadius.
   *
   * @param {Object} unit - Unit entity instance.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @param {number} [fallbackRadius=24] - Fallback base radius.
   * @returns {number} Scaled collision radius in pixels.
   */
  function getUnitRadius(unit, simulationState, fallbackRadius) {
    const fallback = typeof fallbackRadius === 'number' ? fallbackRadius : 24;
    const engineArena = resolveEngine('EngineArena', simulationState);
    if (engineArena && typeof engineArena.getUnitRadius === 'function') {
      return engineArena.getUnitRadius(unit, fallback);
    }
    return fallback;
  }

  /**
   * Computes Euclidean distance between two entities via EngineArena.getDistance.
   *
   * @param {Object} a - First entity.
   * @param {Object} b - Second entity.
   * @param {Object} [simulationState] - Optional battle simulation context.
   * @returns {number} Euclidean distance in pixels.
   */
  function getDistance(a, b, simulationState) {
    const engineArena = resolveEngine('EngineArena', simulationState);
    if (engineArena && typeof engineArena.getDistance === 'function') {
      return engineArena.getDistance(a, b);
    }
    if (!a || !b) return 0;
    return Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0));
  }

  /**
   * Determines whether an ability definition represents a passive ability.
   *
   * @param {Object} abilityDef - Raw ability definition object.
   * @returns {boolean} True if passive.
   */
  function isPassiveAbilityDefinition(abilityDef) {
    if (!abilityDef || typeof abilityDef !== 'object') return false;
    if (abilityDef.type === 'passive' || String(abilityDef.type).toLowerCase() === 'passive') return true;
    if (abilityDef.isPassive === true || String(abilityDef.isPassive).toLowerCase() === 'true') return true;
    const defCfg = abilityDef.defaultConfig || abilityDef.defaults;
    if (defCfg && typeof defCfg === 'object') {
      if (defCfg.type === 'passive' || String(defCfg.type).toLowerCase() === 'passive') return true;
      if (defCfg.isPassive === true || String(defCfg.isPassive).toLowerCase() === 'true') return true;
    }
    return false;
  }

  /**
   * Plays spatial SFX via EngineAudio (unless muted with null, false, or "")
   * and pushes an 'ability_cast' event to simulationState.events.
   *
   * @param {Object} unit - Passive owner unit entity.
   * @param {string} abilityId - Passive ability identifier.
   * @param {Object} abilityDef - Raw ability definition.
   * @param {Object} mergedConfig - Resolved passive configuration.
   * @param {Object} simulationState - Master battle simulation state.
   */
  function emitPassiveActivationEffects(unit, abilityId, abilityDef, mergedConfig, simulationState) {
    const cfg = mergedConfig || {};
    const def = abilityDef || {};
    const engineAudio = resolveEngine('EngineAudio', simulationState);

    const isMuteValue = function (val) {
      return val === null || val === false || (typeof val === 'string' && val.trim() === '');
    };
    const isExplicitlyMuted =
      isMuteValue(cfg.soundEffect) ||
      isMuteValue(cfg.sfxKey) ||
      isMuteValue(cfg.sound) ||
      isMuteValue(def.soundEffect) ||
      isMuteValue(def.sfxKey) ||
      isMuteValue(def.sound);

    let soundEffect = null;
    if (!isExplicitlyMuted) {
      const sfxCandidates = [
        cfg.soundEffect,
        cfg.sfxKey,
        cfg.sound,
        def.soundEffect,
        def.sfxKey,
        def.sound
      ];
      for (let sIdx = 0; sIdx < sfxCandidates.length; sIdx++) {
        if (typeof sfxCandidates[sIdx] === 'string' && sfxCandidates[sIdx].trim() !== '') {
          soundEffect = sfxCandidates[sIdx].trim();
          break;
        }
      }
    }

    let playedDirectAudio = false;
    if (!isExplicitlyMuted && soundEffect && engineAudio) {
      try {
        if (typeof engineAudio.playSpatialSFX === 'function') {
          const vol = typeof cfg.volume === 'number' ? cfg.volume : 1.0;
          engineAudio.playSpatialSFX(soundEffect, unit.x, vol);
          playedDirectAudio = true;
        } else if (typeof engineAudio.triggerEvent === 'function') {
          engineAudio.triggerEvent('ability_cast', {
            sfxKey: soundEffect,
            caster: unit,
            x: unit.x,
            y: unit.y
          });
          playedDirectAudio = true;
        }
      } catch (e) {
        // Non-critical audio error ignored
      }
    }

    if (simulationState && Array.isArray(simulationState.events)) {
      const castEvent = {
        type: 'ability_cast',
        unit: unit,
        caster: unit,
        abilityId: abilityId,
        target: null,
        x: unit.x,
        y: unit.y
      };
      // Suppress duplicate playback in EngineAudio.processFrameEvents when muted or already played directly
      if (isExplicitlyMuted || playedDirectAudio) {
        castEvent.sfxKey = null;
      } else if (soundEffect) {
        castEvent.sfxKey = soundEffect;
      }
      simulationState.events.push(castEvent);
    }
  }

  /* ==========================================================================
     SECTION 2: ZONE & AURA COORDINATE SYNCHRONIZATION
     ========================================================================== */

  /**
   * Synchronizes position-tracking passive zones, auras, and telegraphs to the owner unit's coordinates.
   *
   * @param {Object} unit - Passive owner unit entity.
   * @param {string} abilityId - Passive ability identifier.
   * @param {Object} pState - Runtime passive state entry.
   * @param {Object} simulationState - Master battle simulation state.
   */
  function syncPassiveZonePositions(unit, abilityId, pState, simulationState) {
    if (!unit || typeof unit.x !== 'number' || typeof unit.y !== 'number') return;

    const zonesToUpdate = [
      pState ? pState.zone : null,
      pState ? pState.aura : null,
      pState ? pState.telegraph : null,
      unit.fortressBulwark,
      unit.passiveZone,
      unit.aura,
      unit.zone
    ];

    for (let zIdx = 0; zIdx < zonesToUpdate.length; zIdx++) {
      const z = zonesToUpdate[zIdx];
      if (z && typeof z === 'object') {
        z.x = unit.x;
        z.y = unit.y;
      }
    }

    if (!simulationState) return;
    const casterId = getCanonicalUnitId(unit, simulationState);
    const zoneArrays = ['telegraphs', 'groundHazards', 'hazards', 'auras'];

    for (let aIdx = 0; aIdx < zoneArrays.length; aIdx++) {
      const arrayKey = zoneArrays[aIdx];
      const list = simulationState[arrayKey];
      if (!Array.isArray(list)) continue;

      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (!z) continue;
        const isOwner = isSameEntity(z.caster, unit, simulationState) ||
                        isSameEntity(z.owner, unit, simulationState) ||
                        isSameEntity(z.source, unit, simulationState) ||
                        (casterId !== null && (z.casterId === casterId || z.ownerId === casterId || z.sourceId === casterId));
        const zAbilityId = z.abilityId || z.passiveAbilityId;
        const isMatching = zAbilityId
          ? (zAbilityId === abilityId)
          : Boolean(z.isPassiveZone || (abilityId === 'fortress_bulwark' && z.isFortressBulwark));
        if (isOwner && isMatching) {
          z.x = unit.x;
          z.y = unit.y;
        }
      }
    }
  }

  /* ==========================================================================
     SECTION 3: PASSIVE CONDITION EVALUATION, ON-DEATH & DEACTIVATION ENGINE
     ========================================================================== */

  /**
   * Extracts and normalizes passive condition type identifiers.
   *
   * @param {Object} config - Merged passive configuration object.
   * @returns {string} Normalized condition type key.
   */
  function getConditionType(config) {
    const cfg = config || {};
    let cond = cfg.condition || cfg.conditionType || cfg.trigger || cfg.passiveCondition || 'always-on';
    if (typeof cond === 'object' && cond !== null) {
      cond = cond.type || cond.name || cond.condition || 'always-on';
    }
    const str = String(cond).trim().toLowerCase().replace(/[-_]/g, '');

    if (str === 'alwayson' || str === 'always') return 'always-on';
    if (str === 'hpbelowthreshold' || str === 'hpthreshold' || str === 'lowhp' || str === 'healthbelowthreshold') return 'hp_below_threshold';
    if (str === 'enemyinrange' || str === 'enemiesinrange' || str === 'enemynearby') return 'enemy_in_range';
    if (str === 'alliesnearby' || str === 'allynearby' || str === 'alliesinrange') return 'allies_nearby';
    if (str === 'ontakedamage' || str === 'takedamage' || str === 'ondamage' || str === 'damagetaken') return 'on_take_damage';
    if (str === 'outofcombat' || str === 'ooc') return 'out_of_combat';
    if (str === 'onkill' || str === 'kill') return 'on_kill';
    if (str === 'ondeath' || str === 'death') return 'on_death';

    return str;
  }

  /**
   * Evaluates condition logic for passive abilities across all supported condition schemas:
   * - 'always-on'
   * - 'hp_below_threshold' (default 0.30)
   * - 'enemy_in_range'
   * - 'allies_nearby'
   * - 'on_take_damage'
   * - 'out_of_combat' (default 5.0s)
   * - 'on_kill'
   * - 'on_death' / 'death'
   * - Custom condition(caster, simulationState, passiveState, mergedConfig) functions
   *
   * @param {Object} caster - Casting unit entity.
   * @param {Object} abilityDef - Raw or merged ability definition.
   * @param {Object} mergedConfig - Fully merged configuration parameters.
   * @param {Object} simulationState - Master battle simulation context state.
   * @param {Object} passiveState - Runtime state tracking dictionary for this passive ability.
   * @param {number} [dt=0.016] - Frame delta time step in seconds.
   * @returns {boolean} True if passive activation condition is currently satisfied.
   */
  function evaluatePassiveCondition(caster, abilityDef, mergedConfig, simulationState, passiveState, dt) {
    if (!caster) return false;

    const cfg = (mergedConfig && typeof mergedConfig === 'object') ? mergedConfig : getResolvedPassiveConfig(abilityDef || {}, simulationState);
    const pState = (passiveState && typeof passiveState === 'object') ? passiveState : {};
    const condType = getConditionType(cfg);

    if (condType === 'on_death') {
      return Boolean(didUnitDieInBattle(caster, simulationState) && !pState._deathTriggered);
    }

    if (isUnitInactive(caster, simulationState)) return false;

    const deltaTime = (typeof dt === 'number' && dt > 0) ? dt : 0.016;

    switch (condType) {
      case 'always-on':
        return true;

      case 'hp_below_threshold': {
        const engineUnit = resolveEngine('EngineUnit', simulationState);
        const curHP = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
          ? engineUnit.getHealthCurrent(caster)
          : ((caster.main_stats && typeof caster.main_stats.health_current === 'number')
              ? caster.main_stats.health_current
              : (typeof caster.health_current === 'number' ? caster.health_current : 0));
        const maxHP = (engineUnit && typeof engineUnit.getHealthMax === 'function')
          ? engineUnit.getHealthMax(caster)
          : ((caster.main_stats && typeof caster.main_stats.health_max === 'number')
              ? caster.main_stats.health_max
              : (typeof caster.health_max === 'number' ? caster.health_max : 1));

        let threshold = 0.30;
        if (typeof cfg.threshold === 'number') {
          threshold = cfg.threshold;
        } else if (typeof cfg.hpThreshold === 'number') {
          threshold = cfg.hpThreshold;
        } else if (typeof cfg.condition === 'object' && cfg.condition && typeof cfg.condition.threshold === 'number') {
          threshold = cfg.condition.threshold;
        }

        return maxHP > 0 && (curHP / maxHP) <= threshold;
      }

      case 'enemy_in_range': {
        const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];
        let rangeVal = cfg.castRange || cfg.radius || cfg.range || 0;
        if (typeof cfg.condition === 'object' && cfg.condition) {
          rangeVal = cfg.condition.castRange || cfg.condition.radius || cfg.condition.range || rangeVal;
        }
        const rangePx = resolveRangePixels(rangeVal, simulationState);
        const casterTeam = getNormalizedTeam(caster, simulationState);
        const canDetectStealth = Boolean(cfg.canTargetStealth || cfg.detectsStealth || caster.canDetectStealth);
        const engineTargeting = resolveEngine('EngineTargeting', simulationState);

        for (let i = 0; i < entities.length; i++) {
          const e = entities[i];
          if (!e || isSameEntity(e, caster, simulationState) || isUnitInactive(e, simulationState)) continue;

          const eTeam = getNormalizedTeam(e, simulationState);
          const isEnemy = (casterTeam && eTeam) ? (casterTeam !== eTeam) : (caster.team !== e.team);
          if (!isEnemy) continue;

          if (!canDetectStealth) {
            if (engineTargeting && typeof engineTargeting.isTargetable === 'function') {
              if (!engineTargeting.isTargetable(e, caster)) continue;
            } else if (e.isStealthed || e.stealth || (e.main_stats && e.main_stats.isStealthed)) {
              continue;
            }
          }

          if (!isSameLane(caster, e, simulationState)) continue;

          const dist = getDistance(caster, e, simulationState);
          const targetRadius = getUnitRadius(e, simulationState, 24);

          if (dist <= rangePx + targetRadius || dist <= rangePx) {
            return true;
          }
        }
        return false;
      }

      case 'allies_nearby': {
        const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];
        let radiusVal = cfg.radius || cfg.castRange || cfg.range || 0;
        let minAllies = 1;

        if (typeof cfg.minAllies === 'number') {
          minAllies = cfg.minAllies;
        } else if (typeof cfg.minAlliesCount === 'number') {
          minAllies = cfg.minAlliesCount;
        }

        if (typeof cfg.condition === 'object' && cfg.condition) {
          radiusVal = cfg.condition.radius || cfg.condition.castRange || radiusVal;
          if (typeof cfg.condition.minAllies === 'number') {
            minAllies = cfg.condition.minAllies;
          }
        }

        const radiusPx = resolveRangePixels(radiusVal, simulationState);
        const casterTeam = getNormalizedTeam(caster, simulationState);
        let allyCount = 0;

        for (let i = 0; i < entities.length; i++) {
          const e = entities[i];
          if (!e || isSameEntity(e, caster, simulationState) || isUnitInactive(e, simulationState)) continue;

          const eTeam = getNormalizedTeam(e, simulationState);
          const isAlly = (casterTeam && eTeam) ? (casterTeam === eTeam) : (caster.team === e.team);
          if (!isAlly) continue;

          if (!isSameLane(caster, e, simulationState)) continue;

          const dist = getDistance(caster, e, simulationState);
          const targetRadius = getUnitRadius(e, simulationState, 24);

          if (dist <= radiusPx + targetRadius || dist <= radiusPx) {
            allyCount++;
          }
        }
        return allyCount >= minAllies;
      }

      case 'on_take_damage': {
        let tookDamageNow = false;
        if (caster.damageFlashTimer > 0) {
          tookDamageNow = true;
        }

        if (simulationState && Array.isArray(simulationState.events)) {
          for (let i = 0; i < simulationState.events.length; i++) {
            const ev = simulationState.events[i];
            if (!ev) continue;
            if ((isSameEntity(ev.target, caster, simulationState) ||
                 isSameEntity(ev.unit, caster, simulationState)) &&
                ['basic_attack', 'critical_hit', 'execution_strike', 'stage_breach', 'unit_damage', 'damage_taken'].includes(ev.type)) {
              tookDamageNow = true;
              break;
            }
          }
        }

        const duration = cfg.duration || cfg.activeDuration || cfg.triggerDuration || 1.0;
        if (tookDamageNow) {
          pState.triggerTimer = duration;
        } else if (typeof pState.triggerTimer === 'number' && pState.triggerTimer > 0) {
          pState.triggerTimer = Math.max(0, pState.triggerTimer - deltaTime);
        }

        return (typeof pState.triggerTimer === 'number' && pState.triggerTimer > 0);
      }

      case 'out_of_combat': {
        let inCombatNow = false;
        if (simulationState && Array.isArray(simulationState.events)) {
          for (let i = 0; i < simulationState.events.length; i++) {
            const ev = simulationState.events[i];
            if (!ev) continue;
            if ((isSameEntity(ev.attacker, caster, simulationState) ||
                 isSameEntity(ev.target, caster, simulationState) ||
                 isSameEntity(ev.unit, caster, simulationState) ||
                 isSameEntity(ev.source, caster, simulationState) ||
                 isSameEntity(ev.caster, caster, simulationState)) &&
                ['basic_attack', 'critical_hit', 'execution_strike', 'stage_breach', 'ranged_attack', 'ability_cast'].includes(ev.type)) {
              inCombatNow = true;
              break;
            }
          }
        }

        let reqTime = 5.0;
        if (typeof cfg.outOfCombatTime === 'number') {
          reqTime = cfg.outOfCombatTime;
        } else if (typeof cfg.outOfCombatDuration === 'number') {
          reqTime = cfg.outOfCombatDuration;
        } else if (typeof cfg.condition === 'object' && cfg.condition && typeof cfg.condition.outOfCombatTime === 'number') {
          reqTime = cfg.condition.outOfCombatTime;
        }

        if (typeof caster._timeSinceCombat !== 'number') {
          caster._timeSinceCombat = reqTime;
        }

        if (inCombatNow) {
          caster._timeSinceCombat = 0;
        } else {
          caster._timeSinceCombat += deltaTime;
        }

        return caster._timeSinceCombat >= reqTime;
      }

      case 'on_kill': {
        let killedEnemy = false;
        if (simulationState && Array.isArray(simulationState.events)) {
          for (let i = 0; i < simulationState.events.length; i++) {
            const ev = simulationState.events[i];
            if (!ev) continue;
            if (ev.type === 'unit_death' &&
                (isSameEntity(ev.attacker, caster, simulationState) ||
                 isSameEntity(ev.killer, caster, simulationState) ||
                 isSameEntity(ev.source, caster, simulationState))) {
              killedEnemy = true;
              break;
            }
          }
        }

        const duration = cfg.duration || cfg.activeDuration || cfg.triggerDuration || 3.0;
        if (killedEnemy) {
          pState.triggerTimer = duration;
        } else if (typeof pState.triggerTimer === 'number' && pState.triggerTimer > 0) {
          pState.triggerTimer = Math.max(0, pState.triggerTimer - deltaTime);
        }

        return (typeof pState.triggerTimer === 'number' && pState.triggerTimer > 0);
      }

      default:
        if (typeof cfg.condition === 'function') {
          try {
            return Boolean(cfg.condition(caster, simulationState, pState, cfg));
          } catch (e) {
            return false;
          }
        }
        return true;
    }
  }

  /**
   * Executes a single 'on_death' passive once when its owning unit dies in battle.
   *
   * @param {Object} unwrapped - Unwrapped owner unit entity.
   * @param {string} abilityId - Passive ability identifier.
   * @param {Object} abilityDef - Passive ability definition.
   * @param {Object} mergedConfig - Merged passive configuration.
   * @param {Object} simulationState - Master battle simulation state.
   * @param {Object} passiveState - Runtime passive state entry.
   * @param {Object} [existingExecutionContext] - Optional pre-built execution context.
   * @returns {boolean} True if death execution ran.
   */
  function executeOnDeathPassive(unwrapped, abilityId, abilityDef, mergedConfig, simulationState, passiveState, existingExecutionContext) {
    if (!unwrapped || !abilityDef || !passiveState || passiveState._deathTriggered) {
      return false;
    }

    passiveState._deathTriggered = true;

    const executionContext = existingExecutionContext || getExecutionContext(unwrapped, simulationState);
    let executionResult = null;
    let executionFailed = false;

    if (typeof abilityDef.execute === 'function') {
      try {
        executionResult = abilityDef.execute(unwrapped, null, simulationState, executionContext, mergedConfig);
      } catch (err) {
        executionFailed = true;
        console.error('[EnginePassives] Execution Exception in on_death passive ability:', {
          abilityId: abilityId,
          casterId: getCanonicalUnitId(unwrapped, simulationState),
          error: err
        });
      }
    }

    if (!executionFailed && typeof abilityDef.onActivate === 'function') {
      try {
        const activateResult = abilityDef.onActivate(unwrapped, simulationState, passiveState, mergedConfig, executionContext);
        if (executionResult === null && activateResult && typeof activateResult === 'object') {
          executionResult = activateResult;
        }
      } catch (err) {
        console.error('[EnginePassives] Exception in on_death passive onActivate:', err);
      }
    }

    if (!executionFailed) {
      if (executionResult && typeof executionResult === 'object') {
        passiveState.zone = executionResult;
        if (executionResult.isAura) {
          passiveState.aura = executionResult;
        }
      }
      emitPassiveActivationEffects(unwrapped, abilityId, abilityDef, mergedConfig, simulationState);
    }

    return true;
  }

  /**
   * Triggers one-time 'on_death' passives and deactivates active passives on a unit
   * that died in battle (isDead === true or health_current <= 0, and not despawned,
   * breached, or hasReachedZone).
   *
   * @param {Object} unit - Dead unit entity or wrapper.
   * @param {Object} simulationState - Master battle simulation state.
   * @returns {number} Number of on_death passives triggered or active passives deactivated.
   */
  function triggerOnDeathPassives(unit, simulationState) {
    if (!unit || typeof unit !== 'object') return 0;

    const unwrapped = unwrapUnit(unit, simulationState);
    if (!unwrapped || typeof unwrapped !== 'object') return 0;

    if (!didUnitDieInBattle(unit, simulationState)) {
      return 0;
    }

    const abilitiesObj = unwrapped.ability || unwrapped.abilities || (unit !== unwrapped ? (unit.ability || unit.abilities) : null);
    if (!abilitiesObj || typeof abilitiesObj !== 'object') {
      return 0;
    }

    unwrapped.passiveState = unwrapped.passiveState || {};
    if (unit !== unwrapped) {
      unit.passiveState = unit.passiveState || unwrapped.passiveState;
    }

    let triggeredCount = 0;

    // 1. Trigger all un-triggered 'on_death' / 'death' passives once
    for (const abilityId in abilitiesObj) {
      if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
      const abilityDef = abilitiesObj[abilityId];
      if (!abilityDef || !isPassiveAbilityDefinition(abilityDef)) continue;

      let pState = unwrapped.passiveState[abilityId] ||
                   (unit !== unwrapped && unit.passiveState ? unit.passiveState[abilityId] : null);
      if (!pState) {
        pState = {
          active: false,
          appliedBuffs: [],
          triggerTimer: 0,
          zone: null,
          aura: null
        };
      }
      unwrapped.passiveState[abilityId] = pState;
      if (unit !== unwrapped) {
        unit.passiveState[abilityId] = pState;
      }

      const mergedConfig = getResolvedPassiveConfig(abilityDef, simulationState);
      const condType = getConditionType(mergedConfig);

      if (condType === 'on_death' && !pState._deathTriggered) {
        if (executeOnDeathPassive(unwrapped, abilityId, abilityDef, mergedConfig, simulationState, pState)) {
          triggeredCount++;
        }
      }
    }

    // 2. Deactivate all active passives so always-on passives with onDeactivate death hooks run immediately
    for (const abilityId in abilitiesObj) {
      if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
      const abilityDef = abilitiesObj[abilityId];
      if (!abilityDef || !isPassiveAbilityDefinition(abilityDef)) continue;

      const pState = unwrapped.passiveState[abilityId];
      if (pState && pState.active) {
        const mergedConfig = getResolvedPassiveConfig(abilityDef, simulationState);
        deactivatePassive(unwrapped, abilityId, abilityDef, mergedConfig, simulationState, pState);
        triggeredCount++;
      }
    }

    return triggeredCount;
  }

  /**
   * Deactivates a passive ability, triggers pending 'on_death' execution if applicable,
   * invokes onDeactivate/onRemove hooks with executionContext, marks owned
   * zones/auras/telegraphs expired/inactive, and dispels passiveState.appliedBuffs
   * via EngineStatus.dispel.
   *
   * @param {Object} caster - Casting unit entity.
   * @param {string} abilityId - Ability ID key.
   * @param {Object} abilityDef - Ability definition object.
   * @param {Object} mergedConfig - Resolved merged ability config.
   * @param {Object} simulationState - Master battle simulation context state.
   * @param {Object} passiveState - Runtime state tracking dictionary for this passive ability.
   */
  function deactivatePassive(caster, abilityId, abilityDef, mergedConfig, simulationState, passiveState) {
    const resolvedConfig = (mergedConfig && typeof mergedConfig === 'object')
      ? mergedConfig
      : getResolvedPassiveConfig(abilityDef || {}, simulationState);
    const condType = getConditionType(resolvedConfig);
    const isPendingOnDeath = Boolean(
      passiveState &&
      condType === 'on_death' &&
      !passiveState._deathTriggered &&
      didUnitDieInBattle(caster, simulationState)
    );

    if (!passiveState || (!passiveState.active && !isPendingOnDeath)) return;

    const unwrappedCaster = unwrapUnit(caster, simulationState) || caster;
    const executionContext = getExecutionContext(unwrappedCaster, simulationState);

    if (isPendingOnDeath) {
      executeOnDeathPassive(unwrappedCaster, abilityId, abilityDef, resolvedConfig, simulationState, passiveState, executionContext);
    }

    passiveState.active = false;
    passiveState.triggerTimer = 0;

    if (abilityDef && typeof abilityDef.onDeactivate === 'function') {
      try {
        abilityDef.onDeactivate(caster, simulationState, passiveState, resolvedConfig, executionContext);
      } catch (e) {
        console.error('[EnginePassives] Exception in passive onDeactivate:', e);
      }
    } else if (abilityDef && typeof abilityDef.onRemove === 'function') {
      try {
        abilityDef.onRemove(caster, simulationState, passiveState, resolvedConfig, executionContext);
      } catch (e) {
        console.error('[EnginePassives] Exception in passive onRemove:', e);
      }
    }

    const directStateZones = [
      passiveState.zone,
      passiveState.aura,
      passiveState.telegraph
    ];

    for (let i = 0; i < directStateZones.length; i++) {
      const z = directStateZones[i];
      if (z && typeof z === 'object') {
        z.expired = true;
        z.isDead = true;
        z.active = false;
      }
    }

    if (caster && typeof caster === 'object') {
      const casterZones = [
        caster.fortressBulwark,
        caster.passiveZone,
        caster.aura,
        caster.zone
      ];
      for (let i = 0; i < casterZones.length; i++) {
        const z = casterZones[i];
        if (!z || typeof z !== 'object') continue;
        const zAbilityId = z.abilityId || z.passiveAbilityId;
        const matchesThisPassive = zAbilityId
          ? (zAbilityId === abilityId)
          : (z !== caster.fortressBulwark || abilityId === 'fortress_bulwark');
        if (matchesThisPassive) {
          z.expired = true;
          z.isDead = true;
          z.active = false;
        }
      }
    }

    passiveState.zone = null;
    passiveState.aura = null;
    passiveState.telegraph = null;

    const casterId = getCanonicalUnitId(caster, simulationState);
    if (simulationState && typeof simulationState === 'object') {
      const zoneArrays = ['telegraphs', 'groundHazards', 'hazards', 'auras'];
      for (let aIdx = 0; aIdx < zoneArrays.length; aIdx++) {
        const arrayKey = zoneArrays[aIdx];
        const list = simulationState[arrayKey];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i++) {
          const z = list[i];
          if (!z) continue;
          const isOwner = isSameEntity(z.caster, caster, simulationState) ||
                          isSameEntity(z.owner, caster, simulationState) ||
                          isSameEntity(z.source, caster, simulationState) ||
                          (casterId !== null && (z.casterId === casterId || z.ownerId === casterId || z.sourceId === casterId));
          const zAbilityId = z.abilityId || z.passiveAbilityId;
          const isMatchingAbility = zAbilityId
            ? (zAbilityId === abilityId)
            : Boolean(z.isPassiveZone || (abilityId === 'fortress_bulwark' && z.isFortressBulwark));
          if (isOwner && isMatchingAbility) {
            z.expired = true;
            z.isDead = true;
            z.active = false;
          }
        }
      }
    }

    const engineStatus = resolveEngine('EngineStatus', simulationState);
    const tagToDispel = `passive_${abilityId}`;
    const casterScopedTag = casterId !== null ? `passive_${abilityId}_${casterId}` : null;

    function isStatusFromThisCaster(statusObj) {
      if (!statusObj || !caster) return true;
      const hasExplicitSource = Boolean(
        statusObj.source || statusObj.caster || statusObj.owner ||
        (statusObj.sourceId !== undefined && statusObj.sourceId !== null && statusObj.sourceId !== '')
      );
      if (!hasExplicitSource) return true;
      return isSameEntity(statusObj.source, caster, simulationState) ||
             isSameEntity(statusObj.caster, caster, simulationState) ||
             isSameEntity(statusObj.owner, caster, simulationState) ||
             (casterId !== null && statusObj.sourceId === casterId);
    }

    function matchesPassiveAbilityStatus(statusObj, expectedStatusId) {
      if (!statusObj || typeof statusObj !== 'object') return false;
      if (statusObj.abilityId) {
        return statusObj.abilityId === abilityId;
      }
      if (expectedStatusId && statusObj.id === expectedStatusId) return true;
      if (statusObj.id === tagToDispel) return true;
      if (abilityId === 'fortress_bulwark' && statusObj.id === 'fortress_bulwark_buff') return true;
      if (Array.isArray(statusObj.tags)) {
        if (statusObj.tags.includes(tagToDispel)) return true;
        if (casterScopedTag && statusObj.tags.includes(casterScopedTag)) return true;
      }
      return false;
    }

    function removeMatchingStatusesFromUnit(targetUnit, expectedStatusId) {
      const unwrappedTarget = unwrapUnit(targetUnit, simulationState);
      if (!unwrappedTarget || !Array.isArray(unwrappedTarget.statusEffects)) return;

      const predicate = function (s) {
        return isStatusFromThisCaster(s) && matchesPassiveAbilityStatus(s, expectedStatusId);
      };

      if (engineStatus && typeof engineStatus.dispel === 'function') {
        try {
          engineStatus.dispel(unwrappedTarget, predicate, simulationState);
          return;
        } catch (e) {
          // Fall through to safe inline removal if external dispel throws
        }
      }

      let removedAny = false;
      for (let sIdx = unwrappedTarget.statusEffects.length - 1; sIdx >= 0; sIdx--) {
        const s = unwrappedTarget.statusEffects[sIdx];
        if (!s) continue;
        if (predicate(s)) {
          if (typeof s.onRemove === 'function') {
            try { s.onRemove(unwrappedTarget, s, simulationState); } catch (e) {}
          }
          unwrappedTarget.statusEffects.splice(sIdx, 1);
          removedAny = true;
        }
      }

      if (removedAny && engineStatus) {
        if (typeof engineStatus.updateControlFlags === 'function') {
          try { engineStatus.updateControlFlags(unwrappedTarget); } catch (e) {}
        }
        if (typeof engineStatus.recalculateStatModifiers === 'function') {
          try { engineStatus.recalculateStatModifiers(unwrappedTarget); } catch (e) {}
        }
      }
    }

    if (Array.isArray(passiveState.appliedBuffs)) {
      for (let i = 0; i < passiveState.appliedBuffs.length; i++) {
        const entry = passiveState.appliedBuffs[i];
        if (!entry) continue;
        const targetUnit = entry.target || entry;
        const statusId = entry.statusId || entry.id || tagToDispel;
        removeMatchingStatusesFromUnit(targetUnit, statusId);
      }
      passiveState.appliedBuffs = [];
    }

    const entitiesToSweep = [];
    const simEntities = simulationState ? (simulationState.entities || simulationState.units) : null;
    if (Array.isArray(simEntities)) {
      for (let i = 0; i < simEntities.length; i++) {
        if (simEntities[i]) entitiesToSweep.push(simEntities[i]);
      }
    }
    if (caster && !entitiesToSweep.some(function (e) { return isSameEntity(e, caster, simulationState); })) {
      entitiesToSweep.push(caster);
    }

    for (let i = 0; i < entitiesToSweep.length; i++) {
      const unit = unwrapUnit(entitiesToSweep[i], simulationState);
      if (!unit || !Array.isArray(unit.statusEffects)) continue;

      const hasMatchingStatus = unit.statusEffects.some(function (s) {
        if (!s) return false;
        const isFromCaster = isSameEntity(s.source, caster, simulationState) ||
                             isSameEntity(s.caster, caster, simulationState) ||
                             isSameEntity(s.owner, caster, simulationState) ||
                             (casterId !== null && s.sourceId === casterId);
        return isFromCaster && matchesPassiveAbilityStatus(s, null);
      });

      if (hasMatchingStatus) {
        removeMatchingStatusesFromUnit(unit, null);
      }
    }
  }

  /* ==========================================================================
     SECTION 4: PASSIVE SUBSYSTEM FRAME LOOP (updatePassives)
     ========================================================================== */

  /**
   * Frame tick entry point for passive abilities.
   * Iterates units in simulationState.entities || simulationState.units:
   * - Triggers 'on_death' passives and cleans up active passives on dead/inactive units
   * - Evaluates all passive abilities (abilityDef.type === 'passive' or abilityDef.isPassive) on living units
   * - Activates newly satisfied passives (delegating ExecutionContext construction to EngineAbilities.buildExecutionContext)
   * - Runs onUpdate/maintain and syncs zone/aura coordinates while active
   * - Calls deactivatePassive when conditions cease to hold
   *
   * @param {Object} simulationState - Master battle simulation state.
   * @param {number} dt - Frame delta time in seconds.
   */
  function updatePassives(simulationState, dt) {
    if (!simulationState) return;

    const entities = simulationState.entities || simulationState.units || (Array.isArray(simulationState) ? simulationState : null);
    if (!Array.isArray(entities)) return;

    const deltaTime = (typeof dt === 'number' && dt > 0) ? dt : 0.016;

    for (let i = 0; i < entities.length; i++) {
      const unit = entities[i];
      if (!unit) continue;

      const abilitiesObj = unit.ability || unit.abilities;
      if (!abilitiesObj || typeof abilitiesObj !== 'object') continue;

      // Trigger on_death passives (if died in battle) and deactivate active passives on inactive units
      if (isUnitInactive(unit, simulationState)) {
        if (didUnitDieInBattle(unit, simulationState)) {
          triggerOnDeathPassives(unit, simulationState);
        }
        if (unit.passiveState && typeof unit.passiveState === 'object') {
          for (const abilityId in abilitiesObj) {
            if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
            const abilityDef = abilitiesObj[abilityId];
            if (!abilityDef || !isPassiveAbilityDefinition(abilityDef)) continue;

            const pState = unit.passiveState[abilityId];
            if (pState && pState.active) {
              const mergedConfig = getResolvedPassiveConfig(abilityDef, simulationState);
              deactivatePassive(unit, abilityId, abilityDef, mergedConfig, simulationState, pState);
            }
          }
        }
        continue;
      }

      unit.passiveState = unit.passiveState || {};

      for (const abilityId in abilitiesObj) {
        if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;

        const abilityDef = abilitiesObj[abilityId];
        if (!abilityDef || typeof abilityDef !== 'object') continue;
        if (!isPassiveAbilityDefinition(abilityDef)) continue;

        const mergedConfig = getResolvedPassiveConfig(abilityDef, simulationState);

        let pState = unit.passiveState[abilityId];
        if (!pState) {
          pState = {
            active: false,
            appliedBuffs: [],
            triggerTimer: 0,
            zone: null,
            aura: null
          };
          unit.passiveState[abilityId] = pState;
        }

        const conditionMet = evaluatePassiveCondition(unit, abilityDef, mergedConfig, simulationState, pState, deltaTime);

        if (conditionMet) {
          if (!pState.active) {
            const activationOptions = {
              isPassiveEvaluation: true,
              isInitialActivation: true,
              isInitialPassiveActivation: true,
              ignoreCooldown: true,
              bypassValidation: true
            };

            // Honor optional custom canCast condition hook on passive definitions
            if (typeof abilityDef.canCast === 'function') {
              let customAllowed = true;
              try {
                const customCheck = abilityDef.canCast(unit, null, simulationState, activationOptions, mergedConfig);
                if (customCheck === false || (typeof customCheck === 'object' && customCheck !== null && !customCheck.canCast)) {
                  customAllowed = false;
                }
              } catch (err) {
                customAllowed = false;
              }
              if (!customAllowed) {
                continue;
              }
            }

            pState.active = true;
            const executionContext = getExecutionContext(unit, simulationState, activationOptions);
            let executionResult = null;
            let executionFailed = false;

            if (typeof abilityDef.execute === 'function') {
              try {
                executionResult = abilityDef.execute(unit, null, simulationState, executionContext, mergedConfig);
              } catch (err) {
                executionFailed = true;
                pState.active = false;
                console.error('[EnginePassives] Execution Exception in passive ability:', {
                  abilityId: abilityId,
                  casterId: getCanonicalUnitId(unit, simulationState),
                  error: err
                });
              }
            }

            if (!executionFailed) {
              if (typeof abilityDef.onActivate === 'function') {
                try {
                  const activateResult = abilityDef.onActivate(unit, simulationState, pState, mergedConfig, executionContext);
                  if (executionResult === null && activateResult && typeof activateResult === 'object') {
                    executionResult = activateResult;
                  }
                } catch (err) {
                  console.error('[EnginePassives] Exception in passive onActivate:', err);
                }
              }

              if (executionResult && typeof executionResult === 'object') {
                pState.zone = executionResult;
                if (executionResult.isAura) {
                  pState.aura = executionResult;
                }
              }

              emitPassiveActivationEffects(unit, abilityId, abilityDef, mergedConfig, simulationState);
            }
          }

          if (pState.active) {
            syncPassiveZonePositions(unit, abilityId, pState, simulationState);

            if (typeof abilityDef.onUpdate === 'function') {
              try {
                abilityDef.onUpdate(unit, simulationState, pState, mergedConfig);
              } catch (e) {
                console.error('[EnginePassives] Exception in passive onUpdate:', e);
              }
            } else if (typeof abilityDef.maintain === 'function') {
              try {
                abilityDef.maintain(unit, simulationState, pState, mergedConfig);
              } catch (e) {
                console.error('[EnginePassives] Exception in passive maintain:', e);
              }
            }
          }
        } else if (pState.active) {
          deactivatePassive(unit, abilityId, abilityDef, mergedConfig, simulationState, pState);
        }
      }
    }
  }

  /* ==========================================================================
     SECTION 5: PASSIVE MITIGATION RESOLVERS (FORTRESS BULWARK)
     ========================================================================== */

  /**
   * Evaluates passive Fortress Bulwark effects (such as Castellan's Fortress Bulwark) for a target.
   * Checks status effects and active Fortress Bulwark zones in the target's assigned lane.
   * Respects lane locking (EngineArena.isSameLane): Fortress Bulwark damage reduction and bonus armor
   * apply ONLY to allies in the same lane as the Castellan.
   *
   * Returns neutral multipliers (bonusArmor: 0, defenseMult: 1.0, damageTakenMult: 1.0, isProtected: true)
   * for modifiers already aggregated onto `target` by EngineStatus.recalculateStatModifiers, preventing
   * double/triple mitigation stacking in EngineCombat.
   *
   * @param {Object} target - Target entity reference.
   * @param {Object} [simulationState] - Active battle simulation context.
   * @returns {Object} { bonusArmor: number, defenseMult: number, damageTakenMult: number, isProtected: boolean }
   */
  function getPassiveFortressBulwarkData(target, simulationState) {
    const result = {
      bonusArmor: 0,
      defenseMult: 1.0,
      damageTakenMult: 1.0,
      isProtected: false
    };

    if (!target) return result;

    const targetUnit = unwrapUnit(target, simulationState) || target;
    const targetTeam = getNormalizedTeam(targetUnit, simulationState);

    // Detect whether EngineStatus.recalculateStatModifiers has already aggregated status modifiers onto target
    const hasAggregatedModifiers = Boolean(
      (targetUnit.activeModifiers && typeof targetUnit.activeModifiers === 'object') ||
      (target.activeModifiers && typeof target.activeModifiers === 'object')
    );

    const hasPreAggregatedBonusArmor = hasAggregatedModifiers ||
      (typeof targetUnit.bonusArmor === 'number' && targetUnit.bonusArmor > 0) ||
      (targetUnit.main_stats && typeof targetUnit.main_stats.bonusArmor === 'number' && targetUnit.main_stats.bonusArmor > 0);

    const hasPreAggregatedDefenseMult = hasAggregatedModifiers ||
      (typeof targetUnit.defenseMult === 'number' && targetUnit.defenseMult !== 1.0);

    const hasPreAggregatedDamageTakenMult = hasAggregatedModifiers ||
      (typeof targetUnit.damageTakenMult === 'number' && targetUnit.damageTakenMult !== 1.0);

    let foundSameLaneZoneStatus = false;

    // 1. Inspect statusEffects / statuses on target for Fortress Bulwark buffs
    const statusList = targetUnit.statusEffects || targetUnit.statuses || target.statusEffects || target.statuses;
    if (Array.isArray(statusList)) {
      for (let i = 0; i < statusList.length; i++) {
        const s = statusList[i];
        if (!s) continue;

        const isFortressBulwarkBuff = (
          s.id === 'fortress_bulwark_buff' ||
          s.abilityId === 'fortress_bulwark' ||
          (Array.isArray(s.tags) && s.tags.includes('passive_fortress_bulwark'))
        );

        if (isFortressBulwarkBuff) {
          const caster = s.source || s.caster || s.owner;
          if (caster && !isSameLane(caster, targetUnit, simulationState)) {
            // Enforce lane locking: ignore Fortress Bulwark buff if source Castellan is in a different lane
            continue;
          }
          foundSameLaneZoneStatus = true;
          result.isProtected = true;

          // Only return non-neutral modifiers if EngineStatus.recalculateStatModifiers has NOT already applied them
          if (!hasPreAggregatedBonusArmor) {
            const bArmor = (s.modifiers && typeof s.modifiers.bonusArmor === 'number')
              ? s.modifiers.bonusArmor
              : (typeof s.bonusArmor === 'number' ? s.bonusArmor : 30);
            result.bonusArmor += bArmor;
          }

          if (!hasPreAggregatedDefenseMult) {
            if (s.modifiers && typeof s.modifiers.defenseMult === 'number') {
              result.defenseMult *= s.modifiers.defenseMult;
            } else if (typeof s.defenseMult === 'number') {
              result.defenseMult *= s.defenseMult;
            } else {
              result.defenseMult *= 1.30;
            }
          }

          if (!hasPreAggregatedDamageTakenMult) {
            const dtMult = (s.modifiers && typeof s.modifiers.damageTakenMult === 'number')
              ? s.modifiers.damageTakenMult
              : (typeof s.damageTakenMult === 'number'
                  ? s.damageTakenMult
                  : (s.modifiers && typeof s.modifiers.damageReduction === 'number'
                      ? (1.0 - s.modifiers.damageReduction)
                      : 0.50));
            result.damageTakenMult *= dtMult;
          }
        } else if (!hasAggregatedModifiers) {
          if (!hasPreAggregatedBonusArmor) {
            if (s.modifiers && typeof s.modifiers.bonusArmor === 'number') {
              result.bonusArmor += s.modifiers.bonusArmor;
            } else if (typeof s.bonusArmor === 'number') {
              result.bonusArmor += s.bonusArmor;
            }
          }
          if (!hasPreAggregatedDefenseMult && s.modifiers && typeof s.modifiers.defenseMult === 'number') {
            result.defenseMult *= s.modifiers.defenseMult;
          }
        }
      }
    }

    // Add inherent unit bonus armor only if not already aggregated by EngineStatus.recalculateStatModifiers
    if (!hasAggregatedModifiers && !foundSameLaneZoneStatus) {
      const unitBonusArmor = targetUnit.bonusArmor ?? targetUnit.secondary_stats?.bonusArmor ?? targetUnit.main_stats?.bonusArmor ?? 0;
      if (typeof unitBonusArmor === 'number' && Number.isFinite(unitBonusArmor)) {
        result.bonusArmor += unitBonusArmor;
      }
    }

    // 2. Scan active Castellan Fortress Bulwark proximity if status effect is not yet registered
    if (!foundSameLaneZoneStatus) {
      const globalSimState = (typeof globalThis !== 'undefined' && globalThis.simulationState) ||
                             (typeof window !== 'undefined' && window.simulationState) ||
                             (typeof self !== 'undefined' && self.simulationState) ||
                             (typeof global !== 'undefined' && global.simulationState) ||
                             null;

      const entities = (simulationState && (simulationState.entities || simulationState.units)) ||
                       (globalSimState && (globalSimState.entities || globalSimState.units)) ||
                       null;

      if (Array.isArray(entities)) {
        for (let i = 0; i < entities.length; i++) {
          const rawCaster = entities[i];
          const caster = unwrapUnit(rawCaster, simulationState) || rawCaster;
          if (!caster || isSameEntity(caster, targetUnit, simulationState) || isUnitInactive(caster, simulationState)) continue;

          // Team check: must be ally team
          const casterTeam = getNormalizedTeam(caster, simulationState);
          if (targetTeam && casterTeam && targetTeam !== casterTeam) continue;

          // Lane locking check: MUST be in the same lane as target
          if (!isSameLane(caster, targetUnit, simulationState)) continue;

          // Check if caster possesses Castellan Fortress Bulwark ability or state
          const hasZoneAbility = !!(
            caster.name === 'Castellan' ||
            caster.id === '013' ||
            caster.unitId === '013' ||
            (caster.ability && caster.ability.fortress_bulwark) ||
            caster.fortressBulwark ||
            caster._fortressBulwarkTelegraph
          );

          if (hasZoneAbility) {
            const zoneDef = (caster.ability && caster.ability.fortress_bulwark) || caster.fortressBulwark || {};
            const radius = typeof zoneDef.radius === 'number' ? zoneDef.radius : 175;
            const dist = getDistance(caster, targetUnit, simulationState);

            if (dist <= radius) {
              result.isProtected = true;
              const bArmor = typeof zoneDef.bonusArmor === 'number' ? zoneDef.bonusArmor : 30;
              result.bonusArmor += bArmor;

              const defMult = typeof zoneDef.defenseMult === 'number' ? zoneDef.defenseMult : 1.30;
              result.defenseMult *= defMult;

              const dmgRed = typeof zoneDef.damageReduction === 'number' ? zoneDef.damageReduction : 0.50;
              result.damageTakenMult *= (1.0 - dmgRed);

              break;
            }
          }
        }
      }
    }

    return result;
  }

  /* ==========================================================================
     SECTION 6: PUBLIC API INTERFACE EXPORTS
     ========================================================================== */

  const EnginePassives = {
    evaluatePassiveCondition: evaluatePassiveCondition,
    triggerOnDeathPassives: triggerOnDeathPassives,
    deactivatePassive: deactivatePassive,
    updatePassives: updatePassives,
    getPassiveFortressBulwarkData: getPassiveFortressBulwarkData
  };

  return EnginePassives;
}));