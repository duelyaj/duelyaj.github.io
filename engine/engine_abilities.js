/**
 * engine_abilities.js - Active Ability System Library & Inline Unit Dispatcher
 *
 * Core responsibilities:
 * - Configuration Resolution & Deep Merger (Unit Ability Specs + Overrides)
 * - Active Cast Validation Engine (Cooldowns, CC status, Stealth, Targetability, Range, Lane Restrictions)
 * - Active Cooldown Management & Wind-Up / Channel Timer Progression
 * - Execution Dispatcher & Subsystem Context Injection (delegating VFX to EngineVFX & Passives to EnginePassives)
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

  if (globalScope) { globalScope.EngineAbilities = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineAbilities = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineAbilities = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineAbilities = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineAbilities = moduleExport; }

}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // Enable to monitor casting failures
  const ENABLE_CONSOLE_WARNING_ABILITY_CASTING = false;

  // Prototype pollution guard keys
  const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  /**
   * Checks whether an object property key is safe to assign.
   */
  function isSafeKey(key) {
    return typeof key === 'string' && !UNSAFE_OBJECT_KEYS.has(key);
  }

  /**
   * Safely copies own enumerable properties from source objects into target,
   * guarding against prototype pollution and preserving function references.
   */
  function safeMergeInto(target) {
    for (let i = 1; i < arguments.length; i++) {
      const source = arguments[i];
      if (!source || typeof source !== 'object' || Array.isArray(source)) continue;

      const keys = Object.keys(source);
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j];
        if (!isSafeKey(key)) continue;

        const val = source[key];
        if (val !== undefined) {
          target[key] = val;
        }
      }
    }
    return target;
  }

  /**
   * Helper utility to safely fetch core engine subsystems from simulationState or Global scope.
   */
  function resolveEngineSubsystems(simulationState) {
    const stateEngines = (simulationState && simulationState.engines) || {};

    function getEngine(name) {
      if (stateEngines && stateEngines[name]) {
        return stateEngines[name];
      }
      if (simulationState && simulationState[name]) {
        return simulationState[name];
      }
      if (typeof globalThis !== 'undefined' && globalThis[name]) {
        return globalThis[name];
      }
      if (typeof window !== 'undefined' && window[name]) {
        return window[name];
      }
      if (typeof self !== 'undefined' && self[name]) {
        return self[name];
      }
      if (typeof global !== 'undefined' && global[name]) {
        return global[name];
      }
      return null;
    }

    return {
      EngineCombat: getEngine('EngineCombat'),
      EngineMovement: getEngine('EngineMovement'),
      EngineStatus: getEngine('EngineStatus'),
      EngineProjectile: getEngine('EngineProjectile'),
      EngineSummon: getEngine('EngineSummon'),
      EngineRendering: getEngine('EngineRendering'),
      EngineAudio: getEngine('EngineAudio'),
      EngineArena: getEngine('EngineArena'),
      EngineUnit: getEngine('EngineUnit'),
      EngineLogger: getEngine('EngineLogger'),
      EngineVFX: getEngine('EngineVFX'),
      EngineTargeting: getEngine('EngineTargeting'),
      EngineHazards: getEngine('EngineHazards'),
      EnginePhysics: getEngine('EnginePhysics'),
      EnginePassives: getEngine('EnginePassives'),
      SystemAudio: getEngine('SystemAudio')
    };
  }

  /**
   * Delegates unit vitality/inactivity checks to canonical EngineUnit.isUnitInactive.
   */
  function isUnitInactive(unit, simulationState) {
    const unitEngine = resolveEngineSubsystems(simulationState).EngineUnit;
    if (unitEngine && typeof unitEngine.isUnitInactive === 'function') {
      return unitEngine.isUnitInactive(unit);
    }
    if (!unit) return true;
    const unwrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : unit;
    if (Boolean(unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone ||
                unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone)) {
      return true;
    }
    if (unwrapped.main_stats && Number.isFinite(unwrapped.main_stats.health_current) && unwrapped.main_stats.health_current <= 0) {
      return true;
    }
    if (Number.isFinite(unwrapped.health_current) && unwrapped.health_current <= 0) {
      return true;
    }
    return false;
  }

  /**
   * Checks whether an entity (or wrapped entity.unit) is marked as visual-effect-only
   * or unaffected by effects (e.g., an attached visual-effect-only Seraph).
   */
  function isVisualEffectOnlyUnit(entity) {
    if (!entity || typeof entity !== 'object') return false;
    if (entity.isVisualEffectOnly === true || entity.isUnaffectedByEffects === true) {
      return true;
    }
    const unwrapped = (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit))
      ? entity.unit
      : null;
    if (unwrapped && (unwrapped.isVisualEffectOnly === true || unwrapped.isUnaffectedByEffects === true)) {
      return true;
    }
    return false;
  }

  /**
   * Resolves a unit's scaled collision radius via canonical EngineArena.getUnitRadius
   * (respecting model_config.radius, unit.radius, scale, and DEFAULT_UNIT_RADIUS = 55).
   */
  function getUnitRadiusSafe(unit, arenaEngine) {
    if (arenaEngine && typeof arenaEngine.getUnitRadius === 'function') {
      return arenaEngine.getUnitRadius(unit);
    }
    const defaultRadius = (arenaEngine && Number.isFinite(arenaEngine.DEFAULT_UNIT_RADIUS))
      ? arenaEngine.DEFAULT_UNIT_RADIUS
      : 55;
    if (!unit || typeof unit !== 'object') return defaultRadius;

    const unwrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : unit;
    const baseRadius = (unwrapped.model_config && Number.isFinite(unwrapped.model_config.radius))
      ? unwrapped.model_config.radius
      : (Number.isFinite(unwrapped.radius) ? unwrapped.radius : defaultRadius);
    const scale = (unwrapped.model_config && Number.isFinite(unwrapped.model_config.scale))
      ? unwrapped.model_config.scale
      : (Number.isFinite(unwrapped.scale) ? unwrapped.scale : 1.0);

    return baseRadius * scale;
  }

  /**
   * Evaluates whether two units belong to the same team via canonical EngineArena.isSameTeam.
   */
  function isAllyEntity(unitA, unitB, simulationState) {
    if (!unitA || !unitB) return false;
    const arenaEngine = resolveEngineSubsystems(simulationState).EngineArena;
    if (arenaEngine && typeof arenaEngine.isSameTeam === 'function') {
      return arenaEngine.isSameTeam(unitA, unitB);
    }
    const rawA = String(unitA.team !== undefined ? unitA.team : (unitA.side || '')).trim().toLowerCase();
    const rawB = String(unitB.team !== undefined ? unitB.team : (unitB.side || '')).trim().toLowerCase();
    const teamA = (rawA === 'player') ? 'user' : ((rawA === 'ai') ? 'enemy' : rawA);
    const teamB = (rawB === 'player') ? 'user' : ((rawB === 'ai') ? 'enemy' : rawB);
    return Boolean(teamA && teamB && teamA === teamB);
  }

  /**
   * Helper utility to inspect control flags and statusEffects array for CC restrictions.
   */
  function getUnitCCStatus(unit) {
    if (!unit) return { isHardCC: false, isSilenced: false, isDisarmed: false };

    const isStunned = Boolean(unit.isStunned);
    const isFrozen = Boolean(unit.isFrozen);
    const isCharmed = Boolean(unit.isCharmed);
    const isFeared = Boolean(unit.isFeared);
    const isSleeping = Boolean(unit.isSleeping || unit.isSlept || unit.isAsleep);
    let isHardCC = Boolean(unit.isHardCC || unit.isIncapacitated || unit.isControlRestricted || isStunned || isFrozen || isCharmed || isFeared || isSleeping);

    let isSilenced = Boolean(unit.isSilenced);
    let isDisarmed = Boolean(unit.isDisarmed);

    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s) continue;
        if (s.isStunned || s.isFrozen || s.isCharmed || s.isFeared || s.isSleeping || s.isSlept || s.isAsleep || s.isHardCC || s.isIncapacitated) {
          isHardCC = true;
        }
        if (s.isSilenced) isSilenced = true;
        if (s.isDisarmed) isDisarmed = true;

        const type = String(s.ccType || s.type || s.id || '').toLowerCase();
        if (['stun', 'freeze', 'charm', 'fear', 'sleep', 'incapacitate'].includes(type)) {
          isHardCC = true;
        }
        if (type === 'silence') isSilenced = true;
        if (type === 'disarm') isDisarmed = true;
      }
    }

    return {
      isHardCC: isHardCC,
      isSilenced: isSilenced,
      isDisarmed: isDisarmed
    };
  }

  /**
   * Checks whether a status array contains an active, unexpired status that prevents
   * all active abilities (both magical and physical), such as Abjurer's Arcane Silence.
   */
  function hasFullActiveAbilitySilenceStatus(statusList) {
    if (!Array.isArray(statusList)) return false;
    for (let i = 0; i < statusList.length; i++) {
      const s = statusList[i];
      if (!s || typeof s !== 'object') continue;
      if (
        !s.expired &&
        !s.isDead &&
        s.active !== false &&
        (s.duration === undefined || s.duration > 0) &&
        (s.preventAllActiveAbilities === true || s.blockAllActiveAbilities === true || s.id === 'arcane_silence')
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks whether a caster (or wrapped caster.unit) is affected by a full active-ability
   * silence (such as Abjurer's Arcane Silence), blocking both magical and physical active
   * abilities without affecting passive abilities or basic attacks.
   */
  function isFullActiveAbilitySilenced(caster) {
    if (!caster || typeof caster !== 'object') return false;

    const unwrapped = (caster.unit && typeof caster.unit === 'object' && !Array.isArray(caster.unit))
      ? caster.unit
      : null;

    if (caster.isArcaneSilenced === true || (unwrapped && unwrapped.isArcaneSilenced === true)) {
      return true;
    }

    if (hasFullActiveAbilitySilenceStatus(caster.statusEffects) || hasFullActiveAbilitySilenceStatus(caster.statuses)) {
      return true;
    }

    if (unwrapped && (hasFullActiveAbilitySilenceStatus(unwrapped.statusEffects) || hasFullActiveAbilitySilenceStatus(unwrapped.statuses))) {
      return true;
    }

    return false;
  }

  /**
   * Determines whether an active wind-up cast or channeled sequence belongs to a passive ability.
   */
  function isActiveSequencePassive(unit, seqData) {
    if (!seqData || typeof seqData !== 'object') return false;
    if (seqData.isPassive === true || String(seqData.isPassive).toLowerCase() === 'true') return true;
    if (seqData.type && String(seqData.type).toLowerCase() === 'passive') return true;
    if (seqData.mergedConfig && seqData.mergedConfig.isPassive === true) return true;

    const abilityId = seqData.abilityId;
    const abilities = unit && (unit.ability || (unit.unit && typeof unit.unit === 'object' ? unit.unit.ability : null));
    if (abilityId && abilities && isSafeKey(abilityId) && Object.prototype.hasOwnProperty.call(abilities, abilityId)) {
      const def = abilities[abilityId];
      if (def && typeof def === 'object') {
        if (def.isPassive === true || String(def.isPassive).toLowerCase() === 'true') return true;
        if (def.type && String(def.type).toLowerCase() === 'passive') return true;
      }
    }
    return false;
  }

  /**
   * Helper utility to check if an item is a plain object for deep merging.
   */
  function isPlainObject(item) {
    return Boolean(item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Date) && !(item instanceof RegExp));
  }

  /**
   * Helper utility to extract finite numeric X or Y coordinates from entity or target objects,
   * safely handling 0 coordinates and wrapped unit structures.
   */
  function extractEntityCoord(obj, axis) {
    if (!obj || typeof obj !== 'object') return null;

    if (Number.isFinite(obj[axis])) {
      return obj[axis];
    }

    if (obj.position && typeof obj.position === 'object') {
      if (Number.isFinite(obj.position[axis])) {
        return obj.position[axis];
      }
    }

    if (Array.isArray(obj)) {
      const idx = axis === 'x' ? 0 : 1;
      if (Number.isFinite(obj[idx])) {
        return obj[idx];
      }
    }

    if (obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      if (Number.isFinite(obj.unit[axis])) {
        return obj.unit[axis];
      }
      if (obj.unit.position && typeof obj.unit.position === 'object' && Number.isFinite(obj.unit.position[axis])) {
        return obj.unit.position[axis];
      }
    }

    return null;
  }

  /**
   * Atomically clears active wind-up cast flags and timers on a unit entity.
   */
  function clearCastState(unit) {
    if (!unit) return;
    unit.isCasting = false;
    unit.castTimer = 0;
    unit.currentCast = null;
    unit.castState = null;
  }

  /**
   * Atomically clears active channel flags and timers on a unit entity.
   */
  function clearChannelState(unit) {
    if (!unit) return;
    unit.isChanneling = false;
    unit.channelTimer = 0;
    unit.currentChannel = null;
    unit.channelState = null;
  }

  /**
   * Collects valid candidate targets (allies in range/lane and/or null for self-centered casts)
   * for ally-targeted or support abilities without requiring an enemy primary attack target.
   * Excludes visual-effect-only allies (e.g. an attached Seraph) so support units never waste buffs or heals on them.
   */
  function buildSupportCandidateTargets(caster, mergedConfig, normTargetType, isSupportAbility, simulationState) {
    if (normTargetType === 'self') {
      return [caster, null];
    }

    const subsystems = resolveEngineSubsystems(simulationState);
    const arenaEngine = subsystems.EngineArena;
    const entities = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const allies = [];
    const seen = new Set();

    const rangeVal = Number.isFinite(mergedConfig.castRange) ? mergedConfig.castRange : 0;
    const baseRangePx = (rangeVal > 0 && rangeVal <= 15)
      ? ((arenaEngine && typeof arenaEngine.getPixelRange === 'function') ? arenaEngine.getPixelRange(rangeVal) : rangeVal * 35)
      : rangeVal;
    const rawCasterX = extractEntityCoord(caster, 'x');
    const rawCasterY = extractEntityCoord(caster, 'y');
    const casterX = rawCasterX !== null ? rawCasterX : 0;
    const casterY = rawCasterY !== null ? rawCasterY : 0;
    const excludeSelf = Boolean(mergedConfig.excludeSelf === true || mergedConfig.canTargetSelf === false);

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e || isUnitInactive(e, simulationState)) continue;
      if (isVisualEffectOnlyUnit(e)) continue;
      if (excludeSelf && e === caster) continue;
      if (!isAllyEntity(caster, e, simulationState)) continue;

      if (mergedConfig.sameLaneOnly && !CastValidator.isSameLane(caster, e, simulationState)) {
        continue;
      }

      if (baseRangePx > 0 && e !== caster) {
        const rawEX = extractEntityCoord(e, 'x');
        const rawEY = extractEntityCoord(e, 'y');
        const eX = rawEX !== null ? rawEX : 0;
        const eY = rawEY !== null ? rawEY : 0;
        const dist = (arenaEngine && typeof arenaEngine.getDistance === 'function')
          ? arenaEngine.getDistance(casterX, casterY, eX, eY)
          : Math.hypot(eX - casterX, eY - casterY);

        const targetRadius = getUnitRadiusSafe(e, arenaEngine);

        if (dist > baseRangePx + targetRadius) {
          continue;
        }
      }

      const key = (e.instanceId !== undefined && e.instanceId !== null)
        ? e.instanceId
        : ((e.id !== undefined && e.id !== null) ? e.id : e);
      if (!seen.has(key)) {
        seen.add(key);
        allies.push(e);
      }
    }

    if (!excludeSelf && !isUnitInactive(caster, simulationState) && !isVisualEffectOnlyUnit(caster)) {
      const casterKey = (caster.instanceId !== undefined && caster.instanceId !== null)
        ? caster.instanceId
        : ((caster.id !== undefined && caster.id !== null) ? caster.id : caster);
      if (!seen.has(casterKey)) {
        seen.add(casterKey);
        allies.push(caster);
      }
    }

    // Prioritize injured allies first (lowest health ratio), keeping caster last as self-fallback
    allies.sort(function (a, b) {
      const aMax = (a.main_stats && Number.isFinite(a.main_stats.health_max)) ? a.main_stats.health_max : (Number.isFinite(a.health_max) ? a.health_max : 1);
      const aCur = (a.main_stats && Number.isFinite(a.main_stats.health_current)) ? a.main_stats.health_current : (Number.isFinite(a.health_current) ? a.health_current : aMax);
      const bMax = (b.main_stats && Number.isFinite(b.main_stats.health_max)) ? b.main_stats.health_max : (Number.isFinite(b.health_max) ? b.health_max : 1);
      const bCur = (b.main_stats && Number.isFinite(b.main_stats.health_current)) ? b.main_stats.health_current : (Number.isFinite(b.health_current) ? b.health_current : bMax);

      const aRatio = aMax > 0 ? (aCur / aMax) : 1;
      const bRatio = bMax > 0 ? (bCur / bMax) : 1;
      if (Math.abs(aRatio - bRatio) > 0.001) {
        return aRatio - bRatio;
      }
      if (a === caster) return 1;
      if (b === caster) return -1;
      return 0;
    });

    const isExplicitAllyType = (
      normTargetType === 'ally' ||
      normTargetType === 'allies' ||
      normTargetType === 'friendly' ||
      normTargetType === 'team'
    );

    if (isExplicitAllyType && excludeSelf && allies.length === 0) {
      return [];
    }

    if (isExplicitAllyType) {
      const candidates = allies.slice();
      candidates.push(null);
      return candidates;
    }

    // For isSupport: true (without explicit targetType) or untagged abilities with custom canCast:
    // test null first (self-centered AoE/pulse), followed by living allies in range
    const candidates = [null];
    for (let i = 0; i < allies.length; i++) {
      candidates.push(allies[i]);
    }
    return candidates;
  }

  // =========================================================================
  // 1. CONFIG RESOLUTION & DEEP MERGER
  // =========================================================================
  const ConfigResolver = {
    /**
     * Merges unit ability parameters defined directly inside unit.ability[abilityId]
     * with runtime call overrides (optionsOverride.configOverride).
     * Deep merges nested parameter objects (hazardParams, statusParams, projectileParams,
     * summonParams, aoeParams, waveParams, bannerParams, explosionConfig) up to 2 levels deep,
     * guarding against prototype pollution and preserving function references cleanly.
     * Recognizes passive abilities (`type === 'passive'` or `isPassive === true`) setting `cooldown = 0` and `isPassive = true`.
     *
     * @param {Object} abilityDef - Inline ability definition from unit module (e.g. unit.ability[abilityId]).
     * @param {Object} [unitAbilityConfig] - Secondary config object or options override.
     * @param {Object} [optionsOverride={}] - Runtime call overrides.
     * @returns {Object} Merged final configuration object.
     */
    resolve: function (abilityDef, unitAbilityConfig, optionsOverride) {
      const mainDef = isPlainObject(abilityDef) ? abilityDef : {};
      let unitConfig = {};
      let runtimeConfig = {};

      if (isPlainObject(unitAbilityConfig)) {
        if (unitAbilityConfig.configOverride !== undefined || optionsOverride !== undefined) {
          if (isPlainObject(optionsOverride)) {
            unitConfig = unitAbilityConfig;
            runtimeConfig = isPlainObject(optionsOverride.configOverride) ? optionsOverride.configOverride : {};
          } else {
            runtimeConfig = isPlainObject(unitAbilityConfig.configOverride) ? unitAbilityConfig.configOverride : {};
          }
        } else {
          unitConfig = unitAbilityConfig;
        }
      }

      if (isPlainObject(optionsOverride) && isPlainObject(optionsOverride.configOverride)) {
        runtimeConfig = optionsOverride.configOverride;
      }

      const defOverride = isPlainObject(mainDef.configOverride) ? mainDef.configOverride : {};
      const baseDefaults = isPlainObject(mainDef.defaultConfig)
        ? mainDef.defaultConfig
        : (isPlainObject(mainDef.defaults) ? mainDef.defaults : {});

      const merged = safeMergeInto({}, baseDefaults, mainDef, defOverride, unitConfig, runtimeConfig);

      const nestedKeys = [
        'statusParams',
        'projectileParams',
        'summonParams',
        'hazardParams',
        'aoeParams',
        'waveParams',
        'bannerParams',
        'explosionConfig'
      ];

      for (let i = 0; i < nestedKeys.length; i++) {
        const key = nestedKeys[i];
        const mDef = isPlainObject(baseDefaults[key]) ? baseDefaults[key] : {};
        const mainKeyObj = isPlainObject(mainDef[key]) ? mainDef[key] : {};
        const defOvrObj = isPlainObject(defOverride[key]) ? defOverride[key] : {};
        const uCfg = isPlainObject(unitConfig[key]) ? unitConfig[key] : {};
        const rCfg = isPlainObject(runtimeConfig[key]) ? runtimeConfig[key] : {};

        const mergedNested = safeMergeInto({}, mDef, mainKeyObj, defOvrObj, uCfg, rCfg);

        const allSubKeys = new Set([
          ...Object.keys(mDef),
          ...Object.keys(mainKeyObj),
          ...Object.keys(defOvrObj),
          ...Object.keys(uCfg),
          ...Object.keys(rCfg)
        ]);

        allSubKeys.forEach(function (subKey) {
          if (!isSafeKey(subKey)) return;
          if (isPlainObject(mDef[subKey]) || isPlainObject(mainKeyObj[subKey]) || isPlainObject(defOvrObj[subKey]) || isPlainObject(uCfg[subKey]) || isPlainObject(rCfg[subKey])) {
            mergedNested[subKey] = safeMergeInto(
              {},
              isPlainObject(mDef[subKey]) ? mDef[subKey] : {},
              isPlainObject(mainKeyObj[subKey]) ? mainKeyObj[subKey] : {},
              isPlainObject(defOvrObj[subKey]) ? defOvrObj[subKey] : {},
              isPlainObject(uCfg[subKey]) ? uCfg[subKey] : {},
              isPlainObject(rCfg[subKey]) ? rCfg[subKey] : {}
            );
          }
        });

        merged[key] = mergedNested;
      }

      // Recognize passive abilities
      const isPassive = merged.type === 'passive' ||
                        String(merged.type).toLowerCase() === 'passive' ||
                        merged.isPassive === true ||
                        String(merged.isPassive).toLowerCase() === 'true';

      if (isPassive) {
        merged.isPassive = true;
        merged.cooldown = 0;
        if (Number.isFinite(merged.cooldownMs)) {
          merged.cooldownMs = 0;
        }
      } else {
        merged.isPassive = false;
      }

      // Fill in safe baseline fallback parameters if unspecified
      merged.cooldown = Number.isFinite(merged.cooldown) ? merged.cooldown : 0;
      merged.castRange = Number.isFinite(merged.castRange)
        ? merged.castRange
        : (Number.isFinite(merged.range) ? merged.range : 0);
      merged.sameLaneOnly = merged.sameLaneOnly !== undefined ? Boolean(merged.sameLaneOnly) : true;
      merged.isPhysical = Boolean(merged.isPhysical);

      return merged;
    },

    /**
     * Constructs and returns a pre-initialized abilityState dictionary for any unit entity during instantiation.
     *
     * @param {Object} unitOrAbilityConfig - Unit entity instance or ability configuration object.
     * @returns {Object} Pre-initialized abilityState dictionary mapping abilityId -> initial state.
     */
    initAbilityState: function (unitOrAbilityConfig) {
      return initAbilityState(unitOrAbilityConfig);
    }
  };

  /**
   * Helper function to construct and return a pre-initialized abilityState dictionary for any unit entity during instantiation.
   * Reads directly from unit.ability defined on the unit object and aligns schema fields with EngineSummon.spawnMinion.
   *
   * @param {Object} unitOrAbilityConfig - Unit entity instance or ability configuration object.
   * @returns {Object} Pre-initialized abilityState dictionary mapping abilityId -> initial state.
   */
  function initAbilityState(unitOrAbilityConfig) {
    if (!unitOrAbilityConfig || typeof unitOrAbilityConfig !== 'object') {
      return {};
    }

    let abilityDefs = unitOrAbilityConfig.ability ||
      (unitOrAbilityConfig.unit && typeof unitOrAbilityConfig.unit === 'object' ? unitOrAbilityConfig.unit.ability : null);

    if (!abilityDefs && isPlainObject(unitOrAbilityConfig)) {
      if (unitOrAbilityConfig.instanceId !== undefined || unitOrAbilityConfig.team || unitOrAbilityConfig.main_stats || unitOrAbilityConfig.role) {
        return {};
      }
      abilityDefs = unitOrAbilityConfig;
    }

    if (!abilityDefs || typeof abilityDefs !== 'object') {
      return {};
    }

    const abilityState = {};

    for (const abilityId in abilityDefs) {
      if (!Object.prototype.hasOwnProperty.call(abilityDefs, abilityId)) continue;
      if (!isSafeKey(abilityId)) continue;

      const unitAbilityConfig = abilityDefs[abilityId];
      const resolvedConfig = ConfigResolver.resolve(unitAbilityConfig);
      const cdDuration = Number.isFinite(resolvedConfig.cooldown) ? resolvedConfig.cooldown : 0;
      const cdMs = Number.isFinite(resolvedConfig.cooldownMs) ? resolvedConfig.cooldownMs : (cdDuration * 1000);
      const initialCharges = Number.isFinite(resolvedConfig.charges)
        ? resolvedConfig.charges
        : (Number.isFinite(resolvedConfig.maxCharges) ? resolvedConfig.maxCharges : 0);

      abilityState[abilityId] = {
        cooldownRemaining: 0,
        remainingCooldownMs: 0,
        cooldownMs: cdMs,
        charges: initialCharges,
        rechargeTimer: 0,
        isGlobalOnCooldown: false
      };
    }

    return abilityState;
  }

  // =========================================================================
  // 2. CAST VALIDATION & COOLDOWN ENGINE (canCastDetailed)
  // =========================================================================
  const CastValidator = {
    /**
     * Checks if a target is in the same lane as the caster via canonical EngineArena.isSameLane.
     *
     * @param {Object|string} caster
     * @param {Object|string} target
     * @param {Object} [simulationState]
     * @returns {boolean}
     */
    isSameLane: function (caster, target, simulationState) {
      if (!caster || !target) return false;
      const arenaEngine = resolveEngineSubsystems(simulationState).EngineArena;
      if (arenaEngine && typeof arenaEngine.isSameLane === 'function') {
        return arenaEngine.isSameLane(caster, target);
      }
      return true;
    },

    /**
     * Validates target coordinate X against caster's lane boundaries using canonical EngineArena helpers.
     *
     * @param {string|Object} laneOrCaster - Caster lane string or caster entity instance
     * @param {number} targetX - Target X coordinate in pixels
     * @param {Object} [simulationState] - Active battle simulation context
     * @returns {boolean}
     */
    isCoordinateInLane: function (laneOrCaster, targetX, simulationState) {
      if (!Number.isFinite(targetX)) return false;

      const arenaEngine = resolveEngineSubsystems(simulationState).EngineArena;
      const defaultWidth = (arenaEngine && arenaEngine.VIRTUAL_BOUNDS && arenaEngine.VIRTUAL_BOUNDS.WIDTH) || 1000;
      const arenaWidth = (simulationState && (
        (Number.isFinite(simulationState.arenaWidth) && simulationState.arenaWidth > 0 ? simulationState.arenaWidth : null) ||
        (simulationState.arenaConfig && Number.isFinite(simulationState.arenaConfig.width) && simulationState.arenaConfig.width > 0 ? simulationState.arenaConfig.width : null) ||
        (simulationState.arena && Number.isFinite(simulationState.arena.width) && simulationState.arena.width > 0 ? simulationState.arena.width : null)
      )) || defaultWidth;

      let laneStr = '';
      if (arenaEngine && typeof arenaEngine.getStandardizedLane === 'function') {
        laneStr = arenaEngine.getStandardizedLane(laneOrCaster, arenaWidth);
      } else if (typeof laneOrCaster === 'string' || typeof laneOrCaster === 'number') {
        laneStr = String(laneOrCaster);
      } else if (laneOrCaster && typeof laneOrCaster === 'object') {
        const unwrapped = (laneOrCaster.unit && typeof laneOrCaster.unit === 'object' && !Array.isArray(laneOrCaster.unit))
          ? laneOrCaster.unit
          : laneOrCaster;
        if (unwrapped.lane) {
          laneStr = String(unwrapped.lane);
        } else {
          const casterX = extractEntityCoord(laneOrCaster, 'x');
          if (casterX !== null) {
            laneStr = casterX < (arenaWidth / 2) ? 'left' : 'right';
          }
        }
      }

      const norm = (arenaEngine && typeof arenaEngine.normalizeLane === 'function')
        ? arenaEngine.normalizeLane(laneStr)
        : String(laneStr || '').trim().toLowerCase();
      const isLeft = (norm === 'left');

      const radius = (laneOrCaster && typeof laneOrCaster === 'object')
        ? getUnitRadiusSafe(laneOrCaster, arenaEngine)
        : ((arenaEngine && Number.isFinite(arenaEngine.DEFAULT_UNIT_RADIUS)) ? arenaEngine.DEFAULT_UNIT_RADIUS : 55);

      const margin = radius + 4;
      const midX = arenaWidth / 2;

      const minX = isLeft ? margin : (midX + margin);
      const maxX = isLeft ? (midX - margin) : (arenaWidth - margin);

      return targetX >= minX && targetX <= maxX;
    },

    /**
     * Performs thorough validation for ability casting.
     * Resolves ability definition directly from caster.ability[abilityId].
     * Validates vitality, cooldown timers, CC status locks, visual-effect-only targetability,
     * stealth detection, range reach, same-lane target restrictions, and inline module canCast methods.
     *
     * @param {Object} caster - Casting unit entity.
     * @param {string|Object} abilityIdentifier - Ability ID or inline ability definition object.
     * @param {Object|Array<number>} target - Target unit instance OR target position {x, y}.
     * @param {Object} simulationState - Current battle simulation context.
     * @param {Object} [options={}] - Extra runtime parameters.
     * @returns {Object} { canCast: boolean, reason: string|null, mergedConfig: Object }
     */
    canCastDetailed: function (caster, abilityIdentifier, target, simulationState, options) {
      options = options || {};
      const subsystems = resolveEngineSubsystems(simulationState);
      const arenaEngine = subsystems.EngineArena;
      const targetingEngine = subsystems.EngineTargeting;
      const passivesEngine = subsystems.EnginePassives;

      // 1. Caster Existence & Vitality Checks
      if (!caster) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'NO_CASTER', abilityId: (typeof abilityIdentifier === 'string' ? abilityIdentifier : abilityIdentifier?.id || abilityIdentifier?.abilityId || ''), casterId: undefined, target, details: 'Caster entity is null or undefined.' });
        }
        return { canCast: false, reason: 'NO_CASTER', mergedConfig: {} };
      }
      if (isUnitInactive(caster, simulationState)) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'CASTER_DEAD', abilityId: (typeof abilityIdentifier === 'string' ? abilityIdentifier : abilityIdentifier?.id || abilityIdentifier?.abilityId || ''), casterId: caster?.instanceId || caster?.id, target, details: 'Caster is dead, despawned, or breached.' });
        }
        return { canCast: false, reason: 'CASTER_DEAD', mergedConfig: {} };
      }

      // 2. Resolve Ability Definition directly from unit
      const casterAbilities = caster.ability || (caster.unit && typeof caster.unit === 'object' ? caster.unit.ability : null);
      let abilityDef = null;
      let abilityId = '';

      if (typeof abilityIdentifier === 'string') {
        abilityId = abilityIdentifier;
        if (casterAbilities && isSafeKey(abilityId) && Object.prototype.hasOwnProperty.call(casterAbilities, abilityId)) {
          abilityDef = casterAbilities[abilityId];
        }
      } else if (abilityIdentifier && typeof abilityIdentifier === 'object') {
        abilityDef = abilityIdentifier;
        abilityId = abilityDef.id || abilityDef.abilityId || '';
        if (casterAbilities && abilityId && isSafeKey(abilityId) && Object.prototype.hasOwnProperty.call(casterAbilities, abilityId)) {
          abilityDef = casterAbilities[abilityId];
        }
      }

      if (!abilityDef) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'ABILITY_NOT_FOUND', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Ability definition not found on unit.' });
        }
        return { canCast: false, reason: 'ABILITY_NOT_FOUND', mergedConfig: {} };
      }

      // 3. Resolve Merged Config from unit ability definition
      const mergedConfig = ConfigResolver.resolve(abilityDef, options);

      // Bypass validation flag check
      if (options.bypassValidation) {
        return { canCast: true, reason: null, mergedConfig: mergedConfig };
      }

      // 4. Passive Ability Guard (delegating condition evaluation to EnginePassives if explicitly allowed)
      if (mergedConfig.isPassive) {
        if (!options.isPassiveEvaluation && !options.allowPassiveCast) {
          return { canCast: false, reason: 'PASSIVE_ABILITY', mergedConfig: mergedConfig };
        }

        const passiveState = (caster.passiveState && caster.passiveState[abilityId]) || {};
        const condMet = (passivesEngine && typeof passivesEngine.evaluatePassiveCondition === 'function')
          ? passivesEngine.evaluatePassiveCondition(caster, abilityDef, mergedConfig, simulationState, passiveState, 0)
          : false;
        if (!condMet) {
          return { canCast: false, reason: 'CONDITION_NOT_MET', mergedConfig: mergedConfig };
        }

        if (typeof abilityDef.canCast === 'function') {
          try {
            const customCheck = abilityDef.canCast(caster, target, simulationState, options, mergedConfig);
            if (customCheck === false || (typeof customCheck === 'object' && customCheck !== null && !customCheck.canCast)) {
              const reason = (typeof customCheck === 'object' && customCheck !== null && customCheck.reason) ? customCheck.reason : 'CUSTOM_VALIDATION_FAILED';
              return { canCast: false, reason: reason, mergedConfig: mergedConfig };
            }
          } catch (err) {
            return { canCast: false, reason: 'CUSTOM_VALIDATION_ERROR', mergedConfig: mergedConfig };
          }
        }

        return { canCast: true, reason: null, mergedConfig: mergedConfig };
      }

      // 5. Status Effects & Hard / Soft CC Restrictions (for Active Abilities)
      const ccStatus = getUnitCCStatus(caster);
      if (ccStatus.isHardCC) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'HARD_CC_RESTRICTED', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Caster is restricted by hard crowd control.' });
        }
        return { canCast: false, reason: 'HARD_CC_RESTRICTED', mergedConfig: mergedConfig };
      }

      // Action Locks: Active cast windup or channeling
      if (caster.isCasting || caster.isChanneling) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'CURRENTLY_ACTING', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Caster is currently casting or channeling.' });
        }
        return { canCast: false, reason: 'CURRENTLY_ACTING', mergedConfig: mergedConfig };
      }

      // Full Active Ability Silence (e.g., Abjurer's Arcane Silence) blocks both magical and physical active abilities
      if (!mergedConfig.isPassive && !(options && options.isPassiveEvaluation) && isFullActiveAbilitySilenced(caster)) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'SILENCED', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Caster is affected by full active ability silence (Arcane Silence).' });
        }
        return { canCast: false, reason: 'SILENCED', mergedConfig: mergedConfig };
      }

      // Soft CC Restrictions
      if (ccStatus.isSilenced && !mergedConfig.isPhysical) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'SILENCED', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Caster is silenced and cannot cast magical abilities.' });
        }
        return { canCast: false, reason: 'SILENCED', mergedConfig: mergedConfig };
      }
      if (ccStatus.isDisarmed && mergedConfig.isPhysical) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'DISARMED', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Caster is disarmed and cannot cast physical abilities.' });
        }
        return { canCast: false, reason: 'DISARMED', mergedConfig: mergedConfig };
      }

      // 6. Local Cooldown Validation
      caster.abilityState = caster.abilityState || {};
      const state = caster.abilityState[abilityId] || {
        cooldownRemaining: 0,
        remainingCooldownMs: 0
      };

      if ((state.cooldownRemaining > 0 || state.remainingCooldownMs > 0) && !options.ignoreCooldown) {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'ON_COOLDOWN', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Ability is currently on cooldown.' });
        }
        return { canCast: false, reason: 'ON_COOLDOWN', mergedConfig: mergedConfig };
      }

      // 6.5 Visual-Effect-Only Targetability & Stealth Detection Validation
      const isUnitTargetEntity = Boolean(
        target && typeof target === 'object' && !Array.isArray(target) && (
          target.id !== undefined ||
          target.instanceId !== undefined ||
          target.lane ||
          target.team ||
          target.side ||
          (target.main_stats && (target.main_stats.health_max !== undefined || target.main_stats.health_current !== undefined)) ||
          target.health_max !== undefined ||
          target.health_current !== undefined ||
          target.isUnit ||
          target.isVisualEffectOnly === true ||
          target.isUnaffectedByEffects === true ||
          (target.unit && typeof target.unit === 'object')
        )
      );

      if (isUnitTargetEntity && target !== caster) {
        if (isVisualEffectOnlyUnit(target)) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'TARGET_UNTARGETABLE', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Target is a visual-effect-only unit and cannot be targeted.' });
          }
          return { canCast: false, reason: 'TARGET_UNTARGETABLE', mergedConfig: mergedConfig };
        }

        const canDetectStealth = Boolean(
          options.canTargetStealth ||
          mergedConfig.canTargetStealth ||
          mergedConfig.detectsStealth ||
          caster.canDetectStealth
        );

        if (!canDetectStealth && targetingEngine && typeof targetingEngine.isTargetable === 'function') {
          if (!targetingEngine.isTargetable(target, caster)) {
            if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
              console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'TARGET_STEALTHED', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Target is stealthed and caster lacks stealth detection.' });
            }
            return { canCast: false, reason: 'TARGET_STEALTHED', mergedConfig: mergedConfig };
          }
        }
      }

      // 7. Same-Lane Target & Coordinate Restrictions
      if (mergedConfig.sameLaneOnly && target) {
        if (isUnitTargetEntity) {
          if (!CastValidator.isSameLane(caster, target, simulationState)) {
            if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
              console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'TARGET_IN_DIFFERENT_LANE', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Target is in a different lane.' });
            }
            return { canCast: false, reason: 'TARGET_IN_DIFFERENT_LANE', mergedConfig: mergedConfig };
          }
        } else {
          const targetX = extractEntityCoord(target, 'x');
          if (targetX !== null && !CastValidator.isCoordinateInLane(caster, targetX, simulationState)) {
            if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
              console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'OUT_OF_LANE_COORDINATES', abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Target coordinate X is outside caster lane bounds.' });
            }
            return { canCast: false, reason: 'OUT_OF_LANE_COORDINATES', mergedConfig: mergedConfig };
          }
        }
      }

      // 8. Range Validation (incorporating canonical EngineArena radius, distance, and pixel range helpers)
      if (mergedConfig.castRange > 0 && target) {
        const targetX = extractEntityCoord(target, 'x');
        const targetY = extractEntityCoord(target, 'y');
        const casterX = extractEntityCoord(caster, 'x');
        const casterY = extractEntityCoord(caster, 'y');

        const targetRadius = getUnitRadiusSafe(target, arenaEngine);
        const casterRadius = getUnitRadiusSafe(caster, arenaEngine);

        if (casterX !== null && casterY !== null && targetX !== null && targetY !== null) {
          const dist = (arenaEngine && typeof arenaEngine.getDistance === 'function')
            ? arenaEngine.getDistance(casterX, casterY, targetX, targetY)
            : Math.hypot(targetX - casterX, targetY - casterY);

          const baseRangeInPixels = mergedConfig.castRange <= 15
            ? ((arenaEngine && typeof arenaEngine.getPixelRange === 'function') ? arenaEngine.getPixelRange(mergedConfig.castRange) : mergedConfig.castRange * 35)
            : mergedConfig.castRange;
          const isMeleeRange = mergedConfig.castRange <= 1.5 || (mergedConfig.isPhysical && mergedConfig.castRange <= 2);
          const effectiveReach = isMeleeRange
            ? Math.max(baseRangeInPixels + targetRadius, casterRadius + targetRadius + 10)
            : (baseRangeInPixels + targetRadius);

          if (dist > effectiveReach) {
            if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
              console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'OUT_OF_RANGE', abilityId, casterId: caster?.instanceId || caster?.id, target, details: `Target distance (${dist.toFixed(1)}) exceeds effective reach (${effectiveReach.toFixed(1)}).` });
            }
            return { canCast: false, reason: 'OUT_OF_RANGE', mergedConfig: mergedConfig };
          }
        }
      }

      // 9. Custom inline ability canCast check wrapped in try...catch
      if (typeof abilityDef.canCast === 'function') {
        try {
          const customCheck = abilityDef.canCast(caster, target, simulationState, options, mergedConfig);
          if (customCheck === false || (typeof customCheck === 'object' && customCheck !== null && !customCheck.canCast)) {
            const reason = (typeof customCheck === 'object' && customCheck !== null && customCheck.reason) ? customCheck.reason : 'CUSTOM_VALIDATION_FAILED';
            if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
              console.warn('[EngineAbilities] Cast Validation Failed:', { reason, abilityId, casterId: caster?.instanceId || caster?.id, target, details: 'Custom module validation check failed.' });
            }
            return { canCast: false, reason: reason, mergedConfig: mergedConfig };
          }
        } catch (err) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.error(`[EngineAbilities] Exception in custom canCast for ability "${abilityId}":`, err);
            console.warn('[EngineAbilities] Cast Validation Failed:', { reason: 'CUSTOM_VALIDATION_ERROR', abilityId, casterId: caster?.instanceId || caster?.id, target, details: err });
          }
          return { canCast: false, reason: 'CUSTOM_VALIDATION_ERROR', mergedConfig: mergedConfig };
        }
      }

      return { canCast: true, reason: null, mergedConfig: mergedConfig };
    },

    /**
     * Simplified boolean check for quick evaluation.
     */
    canCast: function (caster, abilityIdentifier, target, simulationState, options) {
      return CastValidator.canCastDetailed(caster, abilityIdentifier, target, simulationState, options).canCast;
    }
  };

  // =========================================================================
  // 3. COOLDOWN MANAGEMENT & TICK ENGINE
  // =========================================================================
  const CooldownEngine = {
    /**
     * Triggers and starts cooldown upon casting.
     *
     * @param {Object} caster
     * @param {string} abilityId
     * @param {Object} mergedConfig
     * @param {Object} [simulationState]
     */
    triggerCooldown: function (caster, abilityId, mergedConfig, simulationState) {
      if (!caster || !abilityId) return;

      caster.abilityState = caster.abilityState || {};
      let state = caster.abilityState[abilityId];

      const cdDuration = (mergedConfig && Number.isFinite(mergedConfig.cooldown)) ? mergedConfig.cooldown : 0;
      const cdMs = (mergedConfig && Number.isFinite(mergedConfig.cooldownMs)) ? mergedConfig.cooldownMs : (cdDuration * 1000);

      if (!state) {
        state = {
          cooldownRemaining: 0,
          remainingCooldownMs: 0,
          cooldownMs: cdMs,
          charges: 0,
          rechargeTimer: 0,
          isGlobalOnCooldown: false
        };
        caster.abilityState[abilityId] = state;
      }

      state.cooldownRemaining = cdDuration;
      state.remainingCooldownMs = cdMs;
      state.cooldownMs = cdMs;
      state.isGlobalOnCooldown = cdDuration > 0 || cdMs > 0;
    },

    /**
     * Ticks down ability cooldowns.
     * @param {Object} unit - Unit entity.
     * @param {number} deltaTime - Frame time delta in seconds.
     */
    updateCooldowns: function (unit, deltaTime) {
      if (!unit || !unit.abilityState) return;
      const dtMs = deltaTime * 1000;

      for (const abilityId in unit.abilityState) {
        if (!Object.prototype.hasOwnProperty.call(unit.abilityState, abilityId)) continue;

        const state = unit.abilityState[abilityId];
        if (!state) continue;

        const wasOnCooldown = (state.cooldownRemaining > 0 || state.remainingCooldownMs > 0);

        // Tick down standard cooldown
        if (state.cooldownRemaining > 0) {
          state.cooldownRemaining = Math.max(0, state.cooldownRemaining - deltaTime);
        }
        if (state.remainingCooldownMs > 0) {
          state.remainingCooldownMs = Math.max(0, state.remainingCooldownMs - dtMs);
        }
        if (state.cooldownRemaining <= 0 && state.remainingCooldownMs <= 0) {
          state.cooldownRemaining = 0;
          state.remainingCooldownMs = 0;
          state.isGlobalOnCooldown = false;
        }

        if (wasOnCooldown && state.cooldownRemaining <= 0 && state.remainingCooldownMs <= 0) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.log('[EngineAbilities] Ability ready (not on cooldown anymore):', abilityId, 'for unit:', unit.instanceId || unit.id || unit.name);
          }
        }
      }
    },

    /**
     * Helper method to log all ready abilities for a unit.
     * @param {Object} unit - Unit entity.
     */
    logReadyAbilities: function (unit) {
      if (!unit || !unit.abilityState) return;

      for (const abilityId in unit.abilityState) {
        if (!Object.prototype.hasOwnProperty.call(unit.abilityState, abilityId)) continue;

        const state = unit.abilityState[abilityId];
        if (!state) continue;

        if (state.cooldownRemaining <= 0) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.log('[EngineAbilities] Ability ready (not on cooldown anymore):', abilityId, 'for unit:', unit.instanceId || unit.id || unit.name);
          }
        }
      }
    }
  };

  // =========================================================================
  // 4. EXECUTION DISPATCHER (executeAbility & buildExecutionContext)
  // =========================================================================

  /**
   * Builds the ExecutionContext passed into inline unit ability execute() functions,
   * injecting all resolved engine subsystems and binding telegraph, banner, and floating text
   * helpers directly to EngineVFX.createTelegraph, EngineVFX.createBanner, and EngineVFX.spawnFloatingText.
   *
   * @param {Object} caster - Casting unit entity.
   * @param {Object|Array<number>|null} target - Target unit or position.
   * @param {Object} simulationState - Master battle simulation state.
   * @param {Object} [options={}] - Extra call options.
   * @param {Object} [subsystemsOverride] - Optional pre-resolved subsystems map.
   * @returns {Object} ExecutionContext object.
   */
  function buildExecutionContext(caster, target, simulationState, options, subsystemsOverride) {
    const opts = isPlainObject(options) ? options : {};
    const subsystems = subsystemsOverride || resolveEngineSubsystems(simulationState);

    return safeMergeInto({}, opts, {
      engines: safeMergeInto({}, subsystems),
      EngineCombat: subsystems.EngineCombat,
      EngineMovement: subsystems.EngineMovement,
      EngineStatus: subsystems.EngineStatus,
      EngineProjectile: subsystems.EngineProjectile,
      EngineSummon: subsystems.EngineSummon,
      EngineRendering: subsystems.EngineRendering,
      EngineAudio: subsystems.EngineAudio,
      EngineArena: subsystems.EngineArena,
      EngineUnit: subsystems.EngineUnit,
      EngineLogger: subsystems.EngineLogger,
      EngineVFX: subsystems.EngineVFX,
      EngineTargeting: subsystems.EngineTargeting,
      EngineHazards: subsystems.EngineHazards,
      EnginePhysics: subsystems.EnginePhysics,
      EnginePassives: subsystems.EnginePassives,
      EngineAbilities: EngineAbilities,
      SystemAudio: subsystems.SystemAudio,
      createTelegraph: function (arg1, arg2) {
        const rawP = arg2 ? arg2 : arg1;
        const sObj = arg2 ? arg1 : simulationState;
        let pObj = rawP;
        if (rawP && typeof rawP === 'object' && !Array.isArray(rawP)) {
          pObj = safeMergeInto({}, rawP);
          if (!pObj.caster && !pObj.owner && !pObj.source && !pObj.unit) {
            pObj.caster = caster;
          }
          if (!pObj.target && target) {
            pObj.target = target;
          }
        }
        const targetState = sObj || simulationState;
        const vfxEngine = subsystems.EngineVFX || resolveEngineSubsystems(targetState).EngineVFX;
        if (vfxEngine && typeof vfxEngine.createTelegraph === 'function') {
          return vfxEngine.createTelegraph(targetState, pObj, simulationState);
        }
        return null;
      },
      createBanner: function (arg1, arg2) {
        const rawP = arg2 ? arg2 : arg1;
        const sObj = arg2 ? arg1 : simulationState;
        let pObj = rawP;
        if (rawP && typeof rawP === 'object' && !Array.isArray(rawP)) {
          pObj = safeMergeInto({}, rawP);
          if (!pObj.caster && !pObj.unit && !pObj.owner) {
            pObj.caster = caster;
          }
        }
        const targetState = sObj || simulationState;
        const vfxEngine = subsystems.EngineVFX || resolveEngineSubsystems(targetState).EngineVFX;
        if (vfxEngine && typeof vfxEngine.createBanner === 'function') {
          return vfxEngine.createBanner(targetState, pObj, simulationState);
        }
        return null;
      },
      addFloatingText: function (arg1, arg2, arg3, arg4) {
        if (arg1 === undefined || arg1 === null) return null;
        const isFirstArgState = Boolean(
          arg1 && typeof arg1 === 'object' && !Array.isArray(arg1) && (
            arg1 === simulationState ||
            Array.isArray(arg1.floatingTexts) ||
            Array.isArray(arg1.entities) ||
            Array.isArray(arg1.units) ||
            arg1.arenaWidth !== undefined ||
            arg1.arena !== undefined ||
            arg1.engines !== undefined
          )
        );
        const targetState = isFirstArgState ? arg1 : (arg4 || simulationState);
        const vfxEngine = subsystems.EngineVFX || resolveEngineSubsystems(targetState).EngineVFX;
        if (vfxEngine && typeof vfxEngine.spawnFloatingText === 'function') {
          if (isFirstArgState) {
            return vfxEngine.spawnFloatingText(arg1, arg2, arg3, arg4);
          }
          if (arg2 !== undefined) {
            return vfxEngine.spawnFloatingText(arg1, arg2, arg3, targetState);
          }
          return vfxEngine.spawnFloatingText(targetState, arg1);
        }
        return null;
      }
    });
  }

  const ExecutionDispatcher = {
    /**
     * Main Dispatcher Entry Point.
     * Validates, resolves configurations, triggers cooldowns (bypassed for passive abilities),
     * injects subsystem references & visual helper delegates (EngineVFX) into executionContext,
     * plays spatial audio SFX once (setting sfxKey: null on the emitted ability_cast event when played
     * directly or explicitly muted to avoid duplicate playback in EngineCore.run), and executes inline unit ability logic.
     *
     * @param {Object} caster - Caster unit entity.
     * @param {string|Object} abilityIdentifier - Ability ID or inline ability definition object.
     * @param {Object|Array<number>} target - Target unit or position object.
     * @param {Object} simulationState - Master Battle Simulation state.
     * @param {Object} [options={}] - Additional call parameters or options.
     * @returns {Object} { success: boolean, reason: string|null, result: any, mergedConfig: Object }
     */
    executeAbility: function (caster, abilityIdentifier, target, simulationState, options) {
      options = options || {};

      // 1. Validate Cast Readiness
      const validation = CastValidator.canCastDetailed(caster, abilityIdentifier, target, simulationState, options);
      if (!validation.canCast) {
        const abilityId = typeof abilityIdentifier === 'string' ? abilityIdentifier : (abilityIdentifier?.id || abilityIdentifier?.abilityId || '');

        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Execution Aborted - Validation Failed:', { abilityId, casterId: caster?.instanceId || caster?.id, reason: validation.reason });
        }

        return { success: false, reason: validation.reason, result: null };
      }

      // 2. Locate Target Ability Definition directly on unit
      const casterAbilities = caster && (caster.ability || (caster.unit && typeof caster.unit === 'object' ? caster.unit.ability : null));
      let abilityDef = null;
      let abilityId = '';

      if (typeof abilityIdentifier === 'string') {
        abilityId = abilityIdentifier;
        if (casterAbilities && isSafeKey(abilityId) && Object.prototype.hasOwnProperty.call(casterAbilities, abilityId)) {
          abilityDef = casterAbilities[abilityId];
        }
      } else if (abilityIdentifier && typeof abilityIdentifier === 'object') {
        abilityDef = abilityIdentifier;
        abilityId = abilityDef.id || abilityDef.abilityId || '';
        if (casterAbilities && abilityId && isSafeKey(abilityId) && Object.prototype.hasOwnProperty.call(casterAbilities, abilityId)) {
          abilityDef = casterAbilities[abilityId];
        }
      }

      if (!abilityDef || typeof abilityDef.execute !== 'function') {
        if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
          console.warn('[EngineAbilities] Execution Aborted - Ability Not Found or Missing execute():', { abilityId, casterId: caster?.instanceId || caster?.id });
        }
        return { success: false, reason: 'ABILITY_NOT_FOUND', result: null };
      }

      const mergedConfig = validation.mergedConfig;

      // Caster Orientation Synchronization prior to skill execution
      const targetX = extractEntityCoord(target, 'x');
      const targetY = extractEntityCoord(target, 'y');
      const casterX = extractEntityCoord(caster, 'x');
      const casterY = extractEntityCoord(caster, 'y');

      if (caster && targetX !== null && targetY !== null && casterX !== null && casterY !== null && (targetX !== casterX || targetY !== casterY)) {
        caster.facingAngle = Math.atan2(targetY - casterY, targetX - casterX);
      }

      // 3. Check for Cast Wind-Up Delay (Bypassed for Passive abilities)
      const castDuration = mergedConfig.castDuration || mergedConfig.windupDuration || mergedConfig.castDelay || 0;
      if (castDuration > 0 && !options.isWindupComplete && !mergedConfig.isPassive) {
        if (!options.ignoreCooldown) {
          CooldownEngine.triggerCooldown(caster, abilityId, mergedConfig, simulationState);
        }

        caster.isCasting = true;
        caster.castTimer = castDuration;
        caster.currentCast = {
          abilityId: abilityId,
          target: target,
          duration: castDuration,
          maxDuration: castDuration,
          timer: castDuration,
          castAnimation: mergedConfig.castAnimation || abilityDef.castAnimation || 'full_rotation',
          mergedConfig: mergedConfig,
          options: safeMergeInto({}, options, { isWindupComplete: true })
        };
        caster.castState = caster.currentCast;

        return {
          success: true,
          reason: 'CAST_STARTED',
          result: null,
          mergedConfig: mergedConfig
        };
      }

      // 3. Trigger Cooldowns (Bypassed for Passive abilities)
      if (!options.ignoreCooldown && !mergedConfig.isPassive) {
        CooldownEngine.triggerCooldown(caster, abilityId, mergedConfig, simulationState);
      }

      // 4. Inject Core Subsystem Engine References & Visual Helper Delegates into Context Options
      const subsystems = resolveEngineSubsystems(simulationState);
      const executionContext = buildExecutionContext(caster, target, simulationState, options, subsystems);

      // Track passive activation state before invoking abilityDef.execute(...)
      let isInitialPassiveCast = false;
      let wasPassiveAlreadyActive = false;
      if (mergedConfig.isPassive && caster) {
        caster.passiveState = caster.passiveState || {};
        const existingPState = caster.passiveState[abilityId];
        wasPassiveAlreadyActive = Boolean(existingPState && existingPState.active);
        isInitialPassiveCast = Boolean(options.isInitialActivation || options.isInitialPassiveActivation || !wasPassiveAlreadyActive);

        if (!existingPState) {
          caster.passiveState[abilityId] = {
            active: true,
            appliedBuffs: [],
            triggerTimer: 0,
            zone: null,
            aura: null
          };
        } else {
          existingPState.active = true;
        }
      }

      // 5. Execute Inline Unit Ability Logic
      let executionResult = null;

      try {
        executionResult = abilityDef.execute(caster, target, simulationState, executionContext, mergedConfig);
      } catch (err) {
        console.error('[EngineAbilities] Execution Exception in ability module:', { abilityId, casterId: caster?.instanceId || caster?.id, target, error: err });
        return { success: false, reason: 'EXECUTION_ERROR', result: err };
      }

      // 6. Single-Trigger Spatial Audio Feedback & ability_cast Event Emission
      const isPassiveAudioAllowed = !mergedConfig.isPassive ||
        Boolean(options.isInitialActivation || options.isInitialPassiveActivation || options.isPassiveEvaluation || !wasPassiveAlreadyActive);

      const isExplicitlyMuted = (
        mergedConfig.soundEffect === null || mergedConfig.soundEffect === false || (typeof mergedConfig.soundEffect === 'string' && mergedConfig.soundEffect.trim() === '') ||
        mergedConfig.sfxKey === null || mergedConfig.sfxKey === false || (typeof mergedConfig.sfxKey === 'string' && mergedConfig.sfxKey.trim() === '') ||
        mergedConfig.sound === null || mergedConfig.sound === false || (typeof mergedConfig.sound === 'string' && mergedConfig.sound.trim() === '')
      );

      let soundEffect = null;
      if (!isExplicitlyMuted) {
        if (typeof mergedConfig.soundEffect === 'string' && mergedConfig.soundEffect.trim() !== '') {
          soundEffect = mergedConfig.soundEffect.trim();
        } else if (typeof mergedConfig.sfxKey === 'string' && mergedConfig.sfxKey.trim() !== '') {
          soundEffect = mergedConfig.sfxKey.trim();
        } else if (typeof mergedConfig.sound === 'string' && mergedConfig.sound.trim() !== '') {
          soundEffect = mergedConfig.sound.trim();
        } else if (abilityDef && typeof abilityDef.soundEffect === 'string' && abilityDef.soundEffect.trim() !== '') {
          soundEffect = abilityDef.soundEffect.trim();
        } else if (abilityDef && typeof abilityDef.sfxKey === 'string' && abilityDef.sfxKey.trim() !== '') {
          soundEffect = abilityDef.sfxKey.trim();
        } else if (abilityDef && typeof abilityDef.sound === 'string' && abilityDef.sound.trim() !== '') {
          soundEffect = abilityDef.sound.trim();
        }
      }

      let playedDirectly = false;
      if (isPassiveAudioAllowed && !isExplicitlyMuted && soundEffect) {
        const audioEngine = subsystems.EngineAudio || (typeof globalScope !== 'undefined' && globalScope.EngineAudio);
        if (audioEngine) {
          try {
            if (typeof audioEngine.playSpatialSFX === 'function') {
              const vol = Number.isFinite(mergedConfig.volume) ? mergedConfig.volume : 1.0;
              audioEngine.playSpatialSFX(soundEffect, caster.x, vol);
              playedDirectly = true;
            } else if (typeof audioEngine.triggerEvent === 'function') {
              audioEngine.triggerEvent('ability_cast', { sfxKey: soundEffect, caster: caster, x: caster.x, y: caster.y });
              playedDirectly = true;
            }
          } catch (e) {
            // Silent catch for audio trigger non-critical failures
          }
        }
      }

      // Push ability_cast event; set sfxKey: null when played directly or explicitly muted
      // so EngineAudio.processFrameEvents (called at Step 10 of EngineCore.run) will not play a duplicate SFX
      if (simulationState && Array.isArray(simulationState.events)) {
        if (!mergedConfig.isPassive || isInitialPassiveCast) {
          const eventSfxKey = (isExplicitlyMuted || playedDirectly)
            ? null
            : (soundEffect || undefined);

          simulationState.events.push({
            type: 'ability_cast',
            unit: caster,
            caster: caster,
            abilityId: abilityId,
            target: target,
            sfxKey: eventSfxKey,
            x: caster.x,
            y: caster.y
          });
        }
      }

      return {
        success: true,
        reason: null,
        result: executionResult,
        mergedConfig: mergedConfig
      };
    }
  };

  // =========================================================================
  // 5. SUBSYSTEM FRAME UPDATE FUNCTION (updateAbilities)
  // =========================================================================
  /**
   * Frame tick entry point for the abilities subsystem called by EngineCore.run().
   * Progresses local cooldowns, wind-ups, channels, and ally-targeted / self-centered
   * support ability evaluations (without requiring an enemy primary attack target, while
   * excluding visual-effect-only allies such as an attached Seraph).
   * Interrupts active wind-ups or channels if units suffer Hard CC, Silence, Disarm, or death,
   * clearing cast/channel state before invoking callbacks so exceptions cannot permanently lock a unit.
   * Delegates passive ability evaluation, passive cleanup, and position-tracking passive zone updates
   * to EnginePassives.updatePassives(simulationState, dt).
   * Pushes combat event payloads ('ability_interrupt', 'ability_cast', 'ability_channel') to simulationState.events.
   *
   * @param {Object} simulationState - Master Battle Simulation state.
   * @param {number} dt - Frame time delta in seconds.
   */
  function updateAbilities(simulationState, dt) {
    if (!simulationState) return;

    const entities = simulationState.entities || simulationState.units || (Array.isArray(simulationState) ? simulationState : null);
    if (!Array.isArray(entities)) return;

    const deltaTime = (typeof dt === 'number' && dt > 0) ? dt : 0.016;

    for (let i = 0; i < entities.length; i++) {
      const unit = entities[i];

      if (!unit) continue;
      const isAlive = !isUnitInactive(unit, simulationState);

      // 1. Vitality check & exception-safe cancellation of active casts/channels for dead units
      if (!isAlive) {
        if (unit.isCasting) {
          const castData = unit.currentCast || unit.castState;

          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.warn('[EngineAbilities] Ability Interrupted - Caster Dead:', { unitId: unit.instanceId || unit.id, abilityId: castData?.abilityId, phase: 'windup' });
          }

          clearCastState(unit);

          if (castData && typeof castData.onInterrupt === 'function') {
            try {
              castData.onInterrupt(unit, 'CASTER_DEAD');
            } catch (e) {
              console.error('[EngineAbilities] Exception in cast onInterrupt:', e);
            }
          }
          if (simulationState && Array.isArray(simulationState.events)) {
            simulationState.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: castData ? castData.abilityId : null,
              reason: 'CASTER_DEAD',
              x: unit.x,
              y: unit.y
            });
          }
        }
        if (unit.isChanneling) {
          const channelData = unit.currentChannel || unit.channelState;

          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.warn('[EngineAbilities] Ability Interrupted - Caster Dead:', { unitId: unit.instanceId || unit.id, abilityId: channelData?.abilityId, phase: 'channel' });
          }

          clearChannelState(unit);

          if (channelData && typeof channelData.onInterrupt === 'function') {
            try {
              channelData.onInterrupt(unit, 'CASTER_DEAD');
            } catch (e) {
              console.error('[EngineAbilities] Exception in channel onInterrupt:', e);
            }
          }
          if (simulationState && Array.isArray(simulationState.events)) {
            simulationState.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: channelData ? channelData.abilityId : null,
              reason: 'CASTER_DEAD',
              x: unit.x,
              y: unit.y
            });
          }
        }
        continue;
      }

      // 2. Update local ability cooldowns
      CooldownEngine.updateCooldowns(unit, deltaTime);

      // CC Status Checks
      const ccStatus = getUnitCCStatus(unit);
      const isFullSilenced = isFullActiveAbilitySilenced(unit);

      // 3. Update active Wind-Up Cast Delays & Handle Interruptions
      if (unit.isCasting) {
        const castData = unit.currentCast || unit.castState || {};
        const isPhysical = Boolean(castData.isPhysical || (castData.mergedConfig && castData.mergedConfig.isPhysical));
        const isCastPassive = isActiveSequencePassive(unit, castData);

        let interruptReason = null;
        if (ccStatus.isHardCC) {
          interruptReason = 'HARD_CC_RESTRICTED';
        } else if (!isCastPassive && isFullSilenced) {
          interruptReason = 'SILENCED';
        } else if (ccStatus.isSilenced && !isPhysical) {
          interruptReason = 'SILENCED';
        } else if (ccStatus.isDisarmed && isPhysical) {
          interruptReason = 'DISARMED';
        }

        if (interruptReason) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.warn('[EngineAbilities] Ability Interrupted - Control Lock:', { unitId: unit.instanceId || unit.id, abilityId: castData?.abilityId, phase: 'windup', reason: interruptReason });
          }

          clearCastState(unit);

          if (typeof castData.onInterrupt === 'function') {
            try {
              castData.onInterrupt(unit, interruptReason);
            } catch (e) {
              console.error('[EngineAbilities] Exception in cast onInterrupt:', e);
            }
          }
          if (simulationState && Array.isArray(simulationState.events)) {
            simulationState.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: castData.abilityId || null,
              reason: interruptReason,
              x: unit.x,
              y: unit.y
            });
          }
        } else {
          // Progress wind-up timers
          let remainingTimer = 0;
          if (typeof unit.castTimer === 'number' && unit.castTimer > 0) {
            remainingTimer = unit.castTimer;
          } else if (typeof castData.timer === 'number' && castData.timer > 0) {
            remainingTimer = castData.timer;
          } else if (typeof castData.duration === 'number' && castData.duration > 0) {
            remainingTimer = castData.duration;
          }

          remainingTimer = Math.max(0, remainingTimer - deltaTime);
          unit.castTimer = remainingTimer;
          castData.timer = remainingTimer;

          if (remainingTimer <= 0) {
            clearCastState(unit);
            if (typeof castData.onComplete === 'function') {
              try {
                castData.onComplete(unit, simulationState);
              } catch (e) {
                console.error('[EngineAbilities] Exception in cast onComplete:', e);
              }
            } else if (castData.abilityId) {
              const execOptions = safeMergeInto({}, castData.options, { ignoreCooldown: true });
              ExecutionDispatcher.executeAbility(unit, castData.abilityId, castData.target, simulationState, execOptions);
            }
          }
        }
      }

      // 4. Update Channeled Sequences & Handle Interruptions
      if (unit.isChanneling) {
        const channelData = unit.currentChannel || unit.channelState || {};
        const isPhysical = Boolean(channelData.isPhysical || (channelData.mergedConfig && channelData.mergedConfig.isPhysical));
        const isChannelPassive = isActiveSequencePassive(unit, channelData);

        let interruptReason = null;
        if (ccStatus.isHardCC) {
          interruptReason = 'HARD_CC_RESTRICTED';
        } else if (!isChannelPassive && isFullSilenced) {
          interruptReason = 'SILENCED';
        } else if (ccStatus.isSilenced && !isPhysical) {
          interruptReason = 'SILENCED';
        } else if (ccStatus.isDisarmed && isPhysical) {
          interruptReason = 'DISARMED';
        }

        if (interruptReason) {
          if (ENABLE_CONSOLE_WARNING_ABILITY_CASTING) {
            console.warn('[EngineAbilities] Ability Interrupted - Control Lock:', { unitId: unit.instanceId || unit.id, abilityId: channelData?.abilityId, phase: 'channel', reason: interruptReason });
          }

          clearChannelState(unit);

          if (typeof channelData.onInterrupt === 'function') {
            try {
              channelData.onInterrupt(unit, interruptReason);
            } catch (e) {
              console.error('[EngineAbilities] Exception in channel onInterrupt:', e);
            }
          }
          if (simulationState && Array.isArray(simulationState.events)) {
            simulationState.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: channelData.abilityId || null,
              reason: interruptReason,
              x: unit.x,
              y: unit.y
            });
          }
        } else {
          // Progress channel timers
          let remainingTimer = 0;
          if (typeof unit.channelTimer === 'number' && unit.channelTimer > 0) {
            remainingTimer = unit.channelTimer;
          } else if (typeof channelData.timer === 'number' && channelData.timer > 0) {
            remainingTimer = channelData.timer;
          } else if (typeof channelData.duration === 'number' && channelData.duration > 0) {
            remainingTimer = channelData.duration;
          }

          remainingTimer = Math.max(0, remainingTimer - deltaTime);
          unit.channelTimer = remainingTimer;
          channelData.timer = remainingTimer;

          // Periodic strike ticks during channeling sequence
          if (typeof channelData.tickTimer === 'number') {
            channelData.tickTimer -= deltaTime;
            if (channelData.tickTimer <= 0) {
              if (typeof channelData.onTick === 'function') {
                try {
                  channelData.onTick(unit, simulationState);
                } catch (e) {
                  console.error('[EngineAbilities] Exception in channel onTick:', e);
                }
              }
              if (simulationState && Array.isArray(simulationState.events)) {
                simulationState.events.push({
                  type: 'ability_channel',
                  unit: unit,
                  caster: unit,
                  abilityId: channelData.abilityId || null,
                  x: unit.x,
                  y: unit.y
                });
              }
              if (typeof channelData.tickInterval === 'number' && channelData.tickInterval > 0) {
                channelData.tickTimer = channelData.tickInterval;
              }
            }
          }

          if (remainingTimer <= 0 && unit.isChanneling) {
            clearChannelState(unit);
            if (typeof channelData.onComplete === 'function') {
              try {
                channelData.onComplete(unit, simulationState);
              } catch (e) {
                console.error('[EngineAbilities] Exception in channel onComplete:', e);
              }
            }
          }
        }
      }

      // 5. ACTIVE ALLY-TARGETED / SELF-CENTERED SUPPORT ABILITY EVALUATION
      const abilitiesObj = unit.ability;
      if (abilitiesObj && typeof abilitiesObj === 'object' && !ccStatus.isHardCC && !isFullSilenced && !unit.isCasting && !unit.isChanneling) {
        for (const abilityId in abilitiesObj) {
          if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
          if (!isSafeKey(abilityId)) continue;

          const abilityDef = abilitiesObj[abilityId];
          if (!abilityDef || typeof abilityDef !== 'object' || typeof abilityDef.execute !== 'function') continue;

          const mergedConfig = ConfigResolver.resolve(abilityDef);
          if (mergedConfig.isPassive) continue;

          // Respect soft CC locks before scanning targets
          if (isFullSilenced) continue;
          if (ccStatus.isSilenced && !mergedConfig.isPhysical) continue;
          if (ccStatus.isDisarmed && mergedConfig.isPhysical) continue;

          // Skip if ability is still on cooldown
          const aState = unit.abilityState && unit.abilityState[abilityId];
          if (aState && (aState.cooldownRemaining > 0 || aState.remainingCooldownMs > 0)) continue;

          const rawTargetType = mergedConfig.targetType !== undefined ? mergedConfig.targetType : abilityDef.targetType;
          const normTargetType = (rawTargetType !== undefined && rawTargetType !== null)
            ? String(rawTargetType).trim().toLowerCase()
            : '';

          const isExplicitEnemyTarget = (
            normTargetType === 'enemy' ||
            normTargetType === 'enemies' ||
            normTargetType === 'hostile' ||
            normTargetType === 'opponent'
          );

          // Leave enemy-targeted abilities to their existing combat target acquisition paths
          if (isExplicitEnemyTarget) continue;

          const isAllyOrSelfTarget = (
            normTargetType === 'ally' ||
            normTargetType === 'allies' ||
            normTargetType === 'self' ||
            normTargetType === 'friendly' ||
            normTargetType === 'team'
          );

          const isSupportAbility = Boolean(
            mergedConfig.isSupport === true ||
            abilityDef.isSupport === true ||
            isAllyOrSelfTarget
          );

          // If not explicitly marked as support/ally/self, only evaluate if it defines a custom canCast
          // that can return true with null or an ally target
          if (!isSupportAbility && typeof abilityDef.canCast !== 'function') {
            continue;
          }

          const candidateTargets = buildSupportCandidateTargets(unit, mergedConfig, normTargetType, isSupportAbility, simulationState)
            .filter(function (candidate) {
              return !candidate || candidate === unit || !isVisualEffectOnlyUnit(candidate);
            });

          for (let cIdx = 0; cIdx < candidateTargets.length; cIdx++) {
            const candidateTarget = candidateTargets[cIdx];
            const validation = CastValidator.canCastDetailed(unit, abilityId, candidateTarget, simulationState);

            if (validation && validation.canCast) {
              const execResult = ExecutionDispatcher.executeAbility(unit, abilityId, candidateTarget, simulationState);
              if (execResult && execResult.success) {
                break;
              }
            }
          }

          // Stop evaluating further abilities this frame if the unit entered a cast wind-up or channel
          if (unit.isCasting || unit.isChanneling) {
            break;
          }
        }
      }
    }

    // 6. Delegate passive evaluation, cleanup, and position-tracking passive zone updates to EnginePassives
    const subsystems = resolveEngineSubsystems(simulationState);
    if (subsystems.EnginePassives && typeof subsystems.EnginePassives.updatePassives === 'function') {
      subsystems.EnginePassives.updatePassives(simulationState, deltaTime);
    }
  }

  // =========================================================================
  // PUBLIC API INTERFACE EXPORTS
  // =========================================================================
  const EngineAbilities = {
    // Frame Update Entry Point
    updateAbilities: updateAbilities,

    // Config Resolution & Ability State Initialization
    resolveConfig: ConfigResolver.resolve,
    initAbilityState: initAbilityState,

    // Validation & Checks
    canCastDetailed: CastValidator.canCastDetailed,
    canCast: CastValidator.canCast,

    // Cooldown Engine
    triggerCooldown: CooldownEngine.triggerCooldown,
    updateCooldowns: CooldownEngine.updateCooldowns,
    logReadyAbilities: CooldownEngine.logReadyAbilities,

    // Execution Dispatcher & Context Builder
    executeAbility: ExecutionDispatcher.executeAbility,
    buildExecutionContext: buildExecutionContext,

    // Subsystem Resolution Helper
    resolveEngineSubsystems: resolveEngineSubsystems
  };

  return EngineAbilities;
}));