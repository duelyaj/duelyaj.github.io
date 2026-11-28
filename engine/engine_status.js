/**
 * engine_status.js - Status Effects & Crowd Control (CC) System Engine
 *
 * Sole authority for:
 * - Status effect application, stacking, duration lifecycles, and dispel/cleanse/purge routines
 * - Host-death status cleanup (clearStatusesOnDeath) and source-death expiration (requiresLivingSource)
 * - Crowd control action restrictions and boolean status flag synchronization (including unit attachment flags)
 * - Diminishing returns (DR) recast tracking and tenacity duration mitigation
 * - Damage-taken status intercepts (evasion, status shields, sleep wake, freeze shatter, thorns)
 * - Dynamic stat modifier aggregation and active combat modifier registry updates
 *
 * Delegates environmental ground hazard updates to EngineHazards, unit vitality queries to EngineUnit,
 * floating combat text to EngineVFX, and DoT/HoT/Thorns damage & healing resolution to EngineCombat.
 *
 * @module EngineStatus
 */

(function (root, factory) {
  const engine = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return engine; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = engine;
  }

  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      (typeof root !== 'undefined' && root);

  if (globalScope) { globalScope.EngineStatus = engine; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineStatus = engine; }
  if (typeof window !== 'undefined') { window.EngineStatus = engine; }
  if (typeof self !== 'undefined') { self.EngineStatus = engine; }
  if (typeof global !== 'undefined') { global.EngineStatus = engine; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: CONSTANTS & ENUMS
     ========================================================================== */

  /**
   * Stacking Modes for Status Effects
   * @readonly
   * @enum {string}
   */
  const StackingModes = Object.freeze({
    REFRESH: 'REFRESH',                 // Resets duration to max without increasing stacks
    STACK_INTENSITY: 'STACK_INTENSITY', // Increments stack count up to maxStacks and resets duration
    INDEPENDENT: 'INDEPENDENT',         // Maintains discrete duration timers for each applied instance
    OVERWRITE: 'OVERWRITE'              // Purges existing instance and replaces with new parameters
  });

  /**
   * Dispel Classifications & Filter Tags
   * @readonly
   * @enum {string}
   */
  const DispelTags = Object.freeze({
    BUFF: 'Buff',
    DEBUFF: 'Debuff',
    MAGIC: 'Magic',
    PHYSICAL: 'Physical',
    CURSE: 'Curse',
    BLEED: 'Bleed',
    CROWD_CONTROL: 'CrowdControl'
  });

  /**
   * Standard Crowd Control Types and Restrictions
   * @readonly
   */
  const CrowdControlTypes = Object.freeze({
    // Hard CC (Incapacitates move, attack, cast)
    STUN: { id: 'stun', isHard: true, restrictions: { move: true, attack: true, cast: true } },
    FREEZE: { id: 'freeze', isHard: true, restrictions: { move: true, attack: true, cast: true }, wakeOnShatter: true },
    CHARM: { id: 'charm', isHard: true, restrictions: { move: true, attack: true, cast: true }, forcedMove: 'caster' },
    FEAR: { id: 'fear', isHard: true, restrictions: { move: true, attack: true, cast: true }, forcedMove: 'away' },
    SLEEP: { id: 'sleep', isHard: true, restrictions: { move: true, attack: true, cast: true }, wakeOnDamage: true },

    // Soft CC
    ROOT: { id: 'root', isHard: false, restrictions: { move: true, attack: false, cast: false } },
    SILENCE: { id: 'silence', isHard: false, restrictions: { move: false, attack: false, cast: true } },
    DISARM: { id: 'disarm', isHard: false, restrictions: { move: false, attack: true, cast: false } },
    BLIND: { id: 'blind', isHard: false, restrictions: { move: false, attack: false, cast: false }, missRate: 1.0 }
  });

  /**
   * Predefined Status Definitions Registry
   * Handles static templates and defaults for core ability status effects including Fortress Bulwark and Arcane Silence.
   * @readonly
   */
  const STATUS_DEFINITIONS = Object.freeze({
    fortress_bulwark_buff: {
      id: 'fortress_bulwark_buff',
      name: 'Fortress Bulwark',
      type: 'buff',
      isBuff: true,
      isPassiveBuff: true,
      abilityId: 'fortress_bulwark',
      tags: [DispelTags.BUFF, 'FortressBulwark', 'passive_fortress_bulwark', 'Defense'],
      duration: 0.2,
      stackingMode: StackingModes.REFRESH,
      modifiers: {
        damageTakenMult: 0.50,
        defenseMult: 1.30,
        bonusArmor: 30
      }
    },
    arcane_silence: {
      id: 'arcane_silence',
      name: 'Arcane Silence',
      type: 'debuff',
      isDebuff: true,
      isCrowdControl: true,
      ccType: 'silence',
      tags: [DispelTags.DEBUFF, DispelTags.MAGIC, DispelTags.CROWD_CONTROL, 'Silence'],
      duration: 5.0,
      stackingMode: StackingModes.REFRESH,
      isSilenced: true,
      preventAllActiveAbilities: true
    }
  });

  /**
   * Recast Window for Diminishing Returns (in milliseconds)
   */
  const DR_RECAST_WINDOW_MS = 6000;

  /**
   * Maximum Tenacity Mitigation Cap (90%)
   */
  const MAX_TENACITY_CAP = 0.90;

  /* ==========================================================================
     SECTION 2: PRIVATE HELPER UTILITIES
     ========================================================================== */

  /**
   * Resolves a peer engine subsystem from simulation state or global environments.
   *
   * @param {Object} state - Battle simulation state context.
   * @param {string} engineName - Subsystem module identifier (e.g., 'EngineCombat', 'EngineVFX', 'EngineHazards', 'EngineUnit').
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveEngineSubsystem(state, engineName) {
    if (state && typeof state === 'object') {
      if (state[engineName] && typeof state[engineName] === 'object') {
        return state[engineName];
      }
      if (state.engines && typeof state.engines === 'object' && state.engines[engineName]) {
        return state.engines[engineName];
      }
    }

    if (typeof globalThis !== 'undefined' && globalThis[engineName]) {
      return globalThis[engineName];
    }
    if (typeof window !== 'undefined' && window[engineName]) {
      return window[engineName];
    }
    if (typeof self !== 'undefined' && self[engineName]) {
      return self[engineName];
    }
    if (typeof global !== 'undefined' && global[engineName]) {
      return global[engineName];
    }

    return null;
  }

  /**
   * Resolves deterministic simulation time in milliseconds, preferring finite state.currentTimeMs
   * over wall-clock Date.now().
   *
   * @param {number|Object} [timeOrState] - Explicit timestamp in ms or simulation state object.
   * @param {Object} [state] - Optional simulation state object.
   * @returns {number} Timestamp in milliseconds.
   */
  function resolveCurrentTimeMs(timeOrState, state) {
    if (typeof timeOrState === 'number' && Number.isFinite(timeOrState)) {
      return timeOrState;
    }
    if (timeOrState && typeof timeOrState === 'object' &&
        typeof timeOrState.currentTimeMs === 'number' && Number.isFinite(timeOrState.currentTimeMs)) {
      return timeOrState.currentTimeMs;
    }
    if (state && typeof state === 'object' &&
        typeof state.currentTimeMs === 'number' && Number.isFinite(state.currentTimeMs)) {
      return state.currentTimeMs;
    }
    return Date.now();
  }

  /**
   * Safely invokes a status lifecycle callback without allowing exceptions to abort status updates.
   *
   * @param {Function|null|undefined} callback - Lifecycle hook function.
   * @param {...*} args - Arguments passed to the callback.
   * @returns {*} Callback return value, or undefined if absent/thrown.
   */
  function safeInvokeCallback(callback) {
    if (typeof callback !== 'function') return undefined;
    const args = Array.prototype.slice.call(arguments, 1);
    try {
      return callback.apply(null, args);
    } catch (err) {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[EngineStatus] Status callback error:', err);
      }
      return undefined;
    }
  }

  /**
   * Safely invokes a status effect's onRemove lifecycle hook at most once per status instance,
   * guarding against duplicate invocations via an internal `_onRemoveCalled` flag.
   *
   * @param {Object} target - Target unit entity from which the status is being removed.
   * @param {Object} status - Status effect instance being removed.
   * @param {Object} [state] - Active battle simulation state.
   */
  function invokeStatusOnRemove(target, status, state) {
    if (!status || typeof status !== 'object') return;
    if (status._onRemoveCalled === true) return;
    status._onRemoveCalled = true;

    if (typeof status.onRemove === 'function') {
      try {
        status.onRemove.call(null, target, status, state);
      } catch (err) {
        if (typeof console !== 'undefined' && typeof console.warn === 'function') {
          console.warn('[EngineStatus] Status onRemove callback error:', err);
        }
      }
    }
  }

  /**
   * Generates a unique instance identifier for status tracking.
   * @returns {string} Unique ID string.
   */
  function generateUniqueId() {
    return 'status_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
  }

  /**
   * Evaluates whether a status config or runtime instance is explicitly permanent.
   *
   * @param {Object} statusOrConfig - Raw config object or runtime status instance.
   * @returns {boolean} True if permanent (`isPermanent === true`, `duration === Infinity`, or `baseDuration === Infinity`).
   */
  function isStatusPermanent(statusOrConfig) {
    if (!statusOrConfig || typeof statusOrConfig !== 'object') return false;
    return Boolean(
      statusOrConfig.isPermanent === true ||
      statusOrConfig.duration === Infinity ||
      statusOrConfig.baseDuration === Infinity
    );
  }

  /**
   * Evaluates whether an entity (or its wrapped inner unit) is a visual-effect-only unit
   * that is immune to status effect applications, ticks, buffs, debuffs, CC, and forced pulls.
   *
   * @param {Object} entity - Target unit entity.
   * @returns {boolean} True if entity or entity.unit has isVisualEffectOnly === true or isUnaffectedByEffects === true.
   */
  function isVisualEffectOnlyUnit(entity) {
    if (!entity || typeof entity !== 'object') return false;
    if (entity.isVisualEffectOnly === true || entity.isUnaffectedByEffects === true) {
      return true;
    }
    const innerUnit = entity.unit;
    if (innerUnit && typeof innerUnit === 'object' &&
        (innerUnit.isVisualEffectOnly === true || innerUnit.isUnaffectedByEffects === true)) {
      return true;
    }
    return false;
  }

  /**
   * Evaluates whether a unit entity (or its wrapped inner unit) is currently exiled,
   * suspended, or hidden from active combat.
   *
   * @param {Object} unit - Target unit entity.
   * @returns {boolean} True if unit or unit.unit has isExiled === true, isSuspended === true, or isHidden === true.
   */
  function isUnitExiledOrSuspended(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isExiled === true || unit.isSuspended === true || unit.isHidden === true) {
      return true;
    }
    const innerUnit = unit.unit;
    if (innerUnit && typeof innerUnit === 'object' &&
        (innerUnit.isExiled === true || innerUnit.isSuspended === true || innerUnit.isHidden === true)) {
      return true;
    }
    return false;
  }

  /**
   * Evaluates whether a unit entity is inactive/dead via canonical EngineUnit helpers.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object} [state] - Active battle simulation state.
   * @returns {boolean} True if unit is null/undefined, dead, despawned, breached, or at <= 0 HP.
   */
  function isUnitInactive(unit, state) {
    if (!unit) return true;

    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return engineUnit.isUnitInactive(unit);
    }
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      return !engineUnit.isUnitAlive(unit);
    }

    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
      return true;
    }
    const curHp = (unit.main_stats && typeof unit.main_stats.health_current === 'number')
      ? unit.main_stats.health_current
      : unit.health_current;
    if (typeof curHp === 'number' && curHp <= 0) {
      return true;
    }
    return false;
  }

  /**
   * Evaluates whether a unit entity is alive and active via canonical EngineUnit helpers.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object} [state] - Active battle simulation state.
   * @returns {boolean} True if unit is alive and active in combat.
   */
  function isUnitAlive(unit, state) {
    if (!unit) return false;

    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      return engineUnit.isUnitAlive(unit);
    }
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return !engineUnit.isUnitInactive(unit);
    }

    return !isUnitInactive(unit, state);
  }

  /**
   * Delegates floating combat world text spawning directly to EngineVFX.spawnFloatingText.
   *
   * @param {Object} target - Target unit entity.
   * @param {string} text - Text string to display.
   * @param {string} [color='#FFFFFF'] - Hex color code for rendering.
   * @param {Object} [state] - Active battle simulation state.
   */
  function spawnFloatingText(target, text, color, state) {
    if (!target) return;
    const resolvedColor = color || '#FFFFFF';

    const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
    if (!engineVFX || typeof engineVFX.spawnFloatingText !== 'function') return;

    if (state && typeof state === 'object') {
      const x = typeof target.x === 'number' ? target.x : 0;
      const y = typeof target.y === 'number' ? target.y - (target.height || 30) : 0;
      engineVFX.spawnFloatingText(state, {
        text: text,
        x: x,
        y: y,
        color: resolvedColor
      });
    } else {
      engineVFX.spawnFloatingText(target, text, resolvedColor);
    }
  }

  /**
   * Checks whether a unit target is actively moving on the current frame.
   *
   * @param {Object} target - Unit entity to evaluate.
   * @returns {boolean} True if actively moving.
   */
  function isUnitMoving(target) {
    if (!target) return false;
    if (typeof target.isMoving === 'boolean') return target.isMoving;
    if (target.vx !== undefined && target.vy !== undefined) {
      return (target.vx * target.vx + target.vy * target.vy) > 0.01;
    }
    if (target._prevX !== undefined && target._prevY !== undefined) {
      const dx = target.x - target._prevX;
      const dy = target.y - target._prevY;
      return (dx * dx + dy * dy) > 0.01;
    }
    return false;
  }

  /**
   * Checks whether a status effect instance is active and unexpired.
   * Treats permanent statuses (`isPermanent === true` or `duration === Infinity`) as active
   * and unexpired unless explicitly marked `expired`, `isDead`, or `active === false`.
   *
   * @param {Object} status - Status effect instance.
   * @returns {boolean} True if status is active and unexpired.
   */
  function isStatusActiveAndUnexpired(status) {
    if (!status || typeof status !== 'object') return false;
    if (status.expired === true || status.isDead === true || status.active === false) {
      return false;
    }
    if (status.isPermanent === true || status.duration === Infinity) {
      return true;
    }
    if (typeof status.duration === 'number' && Number.isFinite(status.duration) && status.duration <= 0) {
      return false;
    }
    if (typeof status.remainingDuration === 'number' && Number.isFinite(status.remainingDuration) && status.remainingDuration <= 0) {
      return false;
    }
    return true;
  }

  /**
   * Checks whether a status effect belongs to Fortress Bulwark (handled natively by EnginePassives).
   *
   * @param {Object} status - Status effect instance.
   * @returns {boolean} True if status is a Fortress Bulwark status effect.
   */
  function isFortressBulwarkStatus(status) {
    if (!status) return false;
    if (status.id === 'fortress_bulwark_buff' || status.abilityId === 'fortress_bulwark') {
      return true;
    }
    if (Array.isArray(status.tags)) {
      for (let i = 0; i < status.tags.length; i++) {
        const tag = String(status.tags[i]).toLowerCase();
        if (tag === 'passive_fortress_bulwark' || tag === 'fortressbulwark') {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Resolves a CrowdControlTypes entry matching a status ccType or id (case-insensitive).
   *
   * @param {string} ccKey - CC type or status ID string.
   * @returns {Object|null} Matching CrowdControlTypes entry or null.
   */
  function resolveCrowdControlSpec(ccKey) {
    if (!ccKey) return null;
    const normalized = String(ccKey).toLowerCase();
    const keys = Object.keys(CrowdControlTypes);
    for (let i = 0; i < keys.length; i++) {
      const spec = CrowdControlTypes[keys[i]];
      if (spec && spec.id === normalized) {
        return spec;
      }
    }
    return null;
  }

  /**
   * Performs case-insensitive matching between a status instance's properties/tags and a dispel filter.
   *
   * @param {Object} status - Status effect instance.
   * @param {string|Array<string>|Function} tagFilter - Tag, tag array, or filter predicate.
   * @returns {boolean} True if status matches filter.
   */
  function matchesTagFilter(status, tagFilter) {
    if (!status) return false;
    if (typeof tagFilter === 'function') {
      return Boolean(safeInvokeCallback(tagFilter, status));
    }

    const filters = Array.isArray(tagFilter) ? tagFilter : [tagFilter];
    const normalizedFilters = filters.map(f => String(f).toLowerCase());

    // Check tags array
    if (Array.isArray(status.tags)) {
      for (let i = 0; i < status.tags.length; i++) {
        const tag = String(status.tags[i]).toLowerCase();
        if (normalizedFilters.includes(tag)) {
          return true;
        }
      }
    }

    // Check status type string
    if (status.type) {
      const typeStr = String(status.type).toLowerCase();
      if (normalizedFilters.includes(typeStr)) {
        return true;
      }
    }

    // Check status ccType against CrowdControl tag or specific CC type
    if (status.ccType) {
      const ccStr = String(status.ccType).toLowerCase();
      if (normalizedFilters.includes('crowdcontrol') || normalizedFilters.includes('cc') || normalizedFilters.includes(ccStr)) {
        return true;
      }
    }

    // Check status ID string
    if (status.id) {
      const idStr = String(status.id).toLowerCase();
      if (normalizedFilters.includes(idStr)) {
        return true;
      }
    }

    return false;
  }

  /* ==========================================================================
     SECTION 3: TENACITY & DIMINISHING RETURNS (DR) MATH
     ========================================================================== */

  /**
   * Computes the Diminishing Returns (DR) duration multiplier based on recast window.
   * Does NOT mutate _drHistory prematurely during preview.
   *
   * Recast Schedule (within 6000ms window):
   * - 1st Application: 1.0 (100% duration)
   * - 1st Recast (2nd App): 0.5 (50% duration)
   * - 2nd Recast (3rd App): 0.25 (75% penalty)
   * - 3rd+ Recast (4th+ App): 0.0 (0% duration / IMMUNE)
   *
   * @param {Object} target - Target unit receiving CC.
   * @param {string} categoryKey - CC Category or Status ID string.
   * @param {number|Object} [currentTimeMs] - Current simulation timestamp in ms (or simulation state object).
   * @returns {number} DR Multiplier float (1.0, 0.5, 0.25, or 0.0).
   */
  function calculateDRMultiplier(target, categoryKey, currentTimeMs) {
    if (!target || !categoryKey) return 1.0;
    if (!target._drHistory || !target._drHistory[categoryKey]) return 1.0;

    const nowMs = resolveCurrentTimeMs(currentTimeMs);
    const record = target._drHistory[categoryKey];
    const elapsed = nowMs - record.lastTime;

    if (elapsed > DR_RECAST_WINDOW_MS) {
      return 1.0;
    }

    if (record.count === 1) return 0.5;
    if (record.count === 2) return 0.25;
    return 0.0; // record.count >= 3 -> next attempt is 4th+ (Immune)
  }

  /**
   * Commits and updates the Diminishing Returns (DR) application history on target
   * ONLY when a CC status effect is valid and applied.
   * Does not update record.lastTime when record.count >= 3 to allow the 6,000ms window to expire.
   *
   * @param {Object} target - Target unit receiving CC.
   * @param {string} categoryKey - CC Category or Status ID string.
   * @param {number} currentTimeMs - Current simulation timestamp in milliseconds.
   */
  function commitDRHistory(target, categoryKey, currentTimeMs) {
    if (!target || !categoryKey) return;
    target._drHistory = target._drHistory || {};

    const nowMs = resolveCurrentTimeMs(currentTimeMs);
    const record = target._drHistory[categoryKey];

    if (!record || (nowMs - record.lastTime) > DR_RECAST_WINDOW_MS) {
      target._drHistory[categoryKey] = { count: 1, lastTime: nowMs };
    } else {
      if (record.count < 3) {
        record.count += 1;
        record.lastTime = nowMs;
      }
      // When record.count >= 3 (immune tier reached), lastTime is NOT updated so the 6,000ms recast window can expire.
    }
  }

  /**
   * Calculates the final effective duration of a crowd control or status effect.
   * Guards against Infinity * 0 (NaN) for permanent status effects.
   *
   * Formula:
   * effectiveDuration = baseDuration * drMultiplier * (1.0 - effectiveTenacity)
   *
   * @param {number} baseDuration - Unmodified base duration in seconds (may be Infinity).
   * @param {number} drMultiplier - Diminishing returns multiplier [0.0 - 1.0].
   * @param {number} rawTenacity - Target tenacity value [0.0 - 1.0+].
   * @returns {number} Final computed duration in seconds (or Infinity for permanent statuses).
   */
  function calculateEffectiveDuration(baseDuration, drMultiplier, rawTenacity) {
    if (typeof baseDuration !== 'number' || Number.isNaN(baseDuration) || baseDuration <= 0) {
      return 0;
    }
    const safeDr = (typeof drMultiplier === 'number' && !Number.isNaN(drMultiplier)) ? drMultiplier : 1.0;
    const effectiveTenacity = Math.min(MAX_TENACITY_CAP, Math.max(0, rawTenacity || 0));
    const tenacityFactor = 1.0 - effectiveTenacity;

    if (baseDuration === Infinity || !Number.isFinite(baseDuration)) {
      if (safeDr <= 0 || tenacityFactor <= 0) {
        return 0;
      }
      return Infinity;
    }

    const effectiveDuration = baseDuration * safeDr * tenacityFactor;
    return Math.max(0, effectiveDuration);
  }

  /* ==========================================================================
     SECTION 4: CORE STATUS APPLICATION & MANAGEMENT
     ========================================================================== */

  const EngineStatus = {
    StackingModes: StackingModes,
    DispelTags: DispelTags,
    CrowdControlTypes: CrowdControlTypes,
    STATUS_DEFINITIONS: STATUS_DEFINITIONS,
    DR_RECAST_WINDOW_MS: DR_RECAST_WINDOW_MS,
    MAX_TENACITY_CAP: MAX_TENACITY_CAP,
    calculateDRMultiplier: calculateDRMultiplier,

    /**
     * Applies a status effect instance to a target unit.
     * Resolves status templates from STATUS_DEFINITIONS (including 'fortress_bulwark_buff' and 'arcane_silence').
     * Immediately rejects visual-effect-only units (`isVisualEffectOnly` / `isUnaffectedByEffects`),
     * exiled/suspended/hidden units, and inactive units.
     * Detects permanent status configurations (`isPermanent === true`, `duration === Infinity`, or
     * `baseDuration === Infinity`) before merging static defaults so finite template durations never
     * override explicit permanence. Evaluates tenacity, diminishing returns, stacking rules,
     * dynamic modifier registration, and triggers onApply hooks.
     *
     * @param {Object} target - Target unit entity receiving the status.
     * @param {Object|string} config - Status effect configuration definition, ID string, or dynamicStatusConfig.
     * @param {Object} [source] - Caster or source unit responsible for applying status.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {Object|null} Applied status effect instance, or null if immune/invalid/exiled/visual-effect-only.
     */
    applyStatusEffect(target, config, source, state) {
      if (isVisualEffectOnlyUnit(target)) return null;
      if (isUnitExiledOrSuspended(target)) return null;
      if (isUnitInactive(target, state)) return null;
      if (!config) return null;

      // Detect permanence on rawConfig BEFORE merging STATUS_DEFINITIONS defaults
      const rawIsPermanent = Boolean(
        typeof config === 'object' && isStatusPermanent(config)
      );

      let resolvedConfig = config;
      if (typeof config === 'string') {
        const def = STATUS_DEFINITIONS[config];
        resolvedConfig = def ? { ...def } : { id: config };
      } else if (config && config.id && STATUS_DEFINITIONS[config.id]) {
        const def = STATUS_DEFINITIONS[config.id];
        const tagsSet = new Set([...(def.tags || []), ...(config.tags || [])]);
        if (config.type === 'buff' || config.isBuff) tagsSet.add(DispelTags.BUFF);
        if (config.type === 'debuff' || config.isDebuff) tagsSet.add(DispelTags.DEBUFF);
        resolvedConfig = Object.assign({}, def, config, {
          tags: Array.from(tagsSet),
          modifiers: Object.assign({}, def.modifiers || {}, config.modifiers || {})
        });
      } else if (config && typeof config === 'object') {
        resolvedConfig = Object.assign({}, config);
      }

      if (!resolvedConfig || !resolvedConfig.id) return null;

      const isPermanent = Boolean(rawIsPermanent || isStatusPermanent(resolvedConfig));
      if (isPermanent) {
        resolvedConfig.isPermanent = true;
        resolvedConfig.duration = Infinity;
        resolvedConfig.baseDuration = Infinity;
      }

      target.statusEffects = target.statusEffects || [];

      const nowMs = resolveCurrentTimeMs(state);

      const baseDuration = isPermanent
        ? Infinity
        : ((resolvedConfig.duration !== undefined) ? resolvedConfig.duration : (resolvedConfig.baseDuration || 0));

      const isCC = resolvedConfig.isCrowdControl ||
                   (resolvedConfig.tags && resolvedConfig.tags.includes(DispelTags.CROWD_CONTROL)) ||
                   !!resolvedConfig.ccType;

      const drCategory = resolvedConfig.ccType || resolvedConfig.id;
      let drMultiplier = 1.0;
      if (isCC) {
        drMultiplier = calculateDRMultiplier(target, drCategory, nowMs);
      }

      const tenacity = (target.secondary_stats && typeof target.secondary_stats.tenacity === 'number')
        ? target.secondary_stats.tenacity
        : (target.tenacity || 0);

      const effectiveTenacity = isCC ? tenacity : 0;
      let finalDuration;

      if (isPermanent) {
        if (isCC && drMultiplier <= 0) {
          finalDuration = 0;
        } else {
          finalDuration = Infinity;
        }
      } else {
        finalDuration = calculateEffectiveDuration(baseDuration, drMultiplier, effectiveTenacity);
      }

      // Immunity Check: If DR / tenacity reduces duration to 0 on a non-zero base CC, trigger IMMUNE feedback
      if (isCC && baseDuration > 0 && finalDuration <= 0) {
        spawnFloatingText(target, "IMMUNE!", "#FFD700", state);
        return null;
      }

      if (isPermanent) {
        finalDuration = Infinity;
      }

      // Commit DR application history ONLY when CC status effect is valid and applied
      if (isCC && finalDuration > 0) {
        commitDRHistory(target, drCategory, nowMs);
      }

      const stackingMode = resolvedConfig.stackingMode || StackingModes.REFRESH;
      const maxStacks = resolvedConfig.maxStacks || 1;
      const existingIndex = target.statusEffects.findIndex(s => s && s.id === resolvedConfig.id);

      let statusInstance = null;

      if (existingIndex >= 0 && stackingMode !== StackingModes.INDEPENDENT) {
        const existing = target.statusEffects[existingIndex];

        if (stackingMode === StackingModes.REFRESH) {
          existing.duration = finalDuration;
          existing.maxDuration = finalDuration;
          existing.isPermanent = Boolean(isPermanent || finalDuration === Infinity);
          existing.expired = false;
          existing.active = true;
          existing._onRemoveCalled = false;
          existing.source = source || existing.source;
          if (resolvedConfig.requiresLivingSource !== undefined) {
            existing.requiresLivingSource = Boolean(resolvedConfig.requiresLivingSource);
          }
          if (resolvedConfig.triggerOnTargetDeath !== undefined) {
            existing.triggerOnTargetDeath = Boolean(resolvedConfig.triggerOnTargetDeath);
          }
          if (resolvedConfig.attachedCaster !== undefined) {
            existing.attachedCaster = resolvedConfig.attachedCaster;
          }
          if (resolvedConfig.breakOnAttack !== undefined) {
            existing.breakOnAttack = Boolean(resolvedConfig.breakOnAttack);
          }
          if (resolvedConfig.isSilenced !== undefined) {
            existing.isSilenced = Boolean(resolvedConfig.isSilenced);
          }
          if (resolvedConfig.preventAllActiveAbilities !== undefined) {
            existing.preventAllActiveAbilities = Boolean(resolvedConfig.preventAllActiveAbilities);
          }
          if (resolvedConfig.blockAllActiveAbilities !== undefined) {
            existing.blockAllActiveAbilities = Boolean(resolvedConfig.blockAllActiveAbilities);
          }
          if (typeof resolvedConfig.shieldAmount === 'number') {
            existing.shieldAmount = resolvedConfig.shieldAmount;
            existing.isShielded = resolvedConfig.shieldAmount > 0 || Boolean(resolvedConfig.isShielded);
          } else if (resolvedConfig.isShielded !== undefined) {
            existing.isShielded = Boolean(resolvedConfig.isShielded) || (typeof existing.shieldAmount === 'number' && existing.shieldAmount > 0);
          }
          if (resolvedConfig.modifiers) {
            existing.modifiers = { ...resolvedConfig.modifiers };
          }
          if (resolvedConfig.forcedPull) {
            existing.forcedPull = Object.assign({}, resolvedConfig.forcedPull, { _fromStatus: true });
          }
          if (typeof resolvedConfig.onApply === 'function') {
            existing.onApply = resolvedConfig.onApply;
          }
          if (typeof resolvedConfig.onTick === 'function') {
            existing.onTick = resolvedConfig.onTick;
          }
          if (typeof resolvedConfig.onDamageTaken === 'function') {
            existing.onDamageTaken = resolvedConfig.onDamageTaken;
          }
          if (typeof resolvedConfig.onRemove === 'function') {
            existing.onRemove = resolvedConfig.onRemove;
          }
          statusInstance = existing;

          safeInvokeCallback(existing.onApply, target, existing, source, state);
        } else if (stackingMode === StackingModes.STACK_INTENSITY) {
          existing.stacks = Math.min(maxStacks, (existing.stacks || 1) + 1);
          existing.duration = finalDuration;
          existing.maxDuration = finalDuration;
          existing.isPermanent = Boolean(isPermanent || finalDuration === Infinity);
          existing.expired = false;
          existing.active = true;
          existing._onRemoveCalled = false;
          existing.source = source || existing.source;
          if (resolvedConfig.requiresLivingSource !== undefined) {
            existing.requiresLivingSource = Boolean(resolvedConfig.requiresLivingSource);
          }
          if (resolvedConfig.triggerOnTargetDeath !== undefined) {
            existing.triggerOnTargetDeath = Boolean(resolvedConfig.triggerOnTargetDeath);
          }
          if (resolvedConfig.attachedCaster !== undefined) {
            existing.attachedCaster = resolvedConfig.attachedCaster;
          }
          if (resolvedConfig.breakOnAttack !== undefined) {
            existing.breakOnAttack = Boolean(resolvedConfig.breakOnAttack);
          }
          if (resolvedConfig.isSilenced !== undefined) {
            existing.isSilenced = Boolean(resolvedConfig.isSilenced);
          }
          if (resolvedConfig.preventAllActiveAbilities !== undefined) {
            existing.preventAllActiveAbilities = Boolean(resolvedConfig.preventAllActiveAbilities);
          }
          if (resolvedConfig.blockAllActiveAbilities !== undefined) {
            existing.blockAllActiveAbilities = Boolean(resolvedConfig.blockAllActiveAbilities);
          }
          if (typeof resolvedConfig.shieldAmount === 'number') {
            existing.shieldAmount = resolvedConfig.shieldAmount;
            existing.isShielded = resolvedConfig.shieldAmount > 0 || Boolean(resolvedConfig.isShielded);
          } else if (resolvedConfig.isShielded !== undefined) {
            existing.isShielded = Boolean(resolvedConfig.isShielded) || (typeof existing.shieldAmount === 'number' && existing.shieldAmount > 0);
          }
          if (resolvedConfig.modifiers) {
            existing.modifiers = { ...resolvedConfig.modifiers };
          }
          if (resolvedConfig.forcedPull) {
            existing.forcedPull = Object.assign({}, resolvedConfig.forcedPull, { _fromStatus: true });
          }
          if (typeof resolvedConfig.onApply === 'function') {
            existing.onApply = resolvedConfig.onApply;
          }
          if (typeof resolvedConfig.onTick === 'function') {
            existing.onTick = resolvedConfig.onTick;
          }
          if (typeof resolvedConfig.onDamageTaken === 'function') {
            existing.onDamageTaken = resolvedConfig.onDamageTaken;
          }
          if (typeof resolvedConfig.onRemove === 'function') {
            existing.onRemove = resolvedConfig.onRemove;
          }
          statusInstance = existing;

          safeInvokeCallback(existing.onApply, target, existing, source, state);
        } else if (stackingMode === StackingModes.OVERWRITE) {
          if (existing.forcedPull && target.forcedPull === existing.forcedPull) {
            target.forcedPull = null;
          }
          existing.expired = true;
          existing.active = false;
          const currentIdx = target.statusEffects.indexOf(existing);
          if (currentIdx >= 0) {
            target.statusEffects.splice(currentIdx, 1);
          }
          invokeStatusOnRemove(target, existing, state);

          statusInstance = this._instantiateStatus(resolvedConfig, finalDuration, source);
          target.statusEffects.push(statusInstance);

          safeInvokeCallback(statusInstance.onApply, target, statusInstance, source, state);
        }
      } else {
        // New status instance creation (or INDEPENDENT stacking)
        statusInstance = this._instantiateStatus(resolvedConfig, finalDuration, source);
        target.statusEffects.push(statusInstance);

        safeInvokeCallback(statusInstance.onApply, target, statusInstance, source, state);
      }

      // Re-evaluate frame modifiers and state control flags immediately
      this.updateControlFlags(target);
      this.recalculateStatModifiers(target);

      return statusInstance;
    },

    /**
     * Instantiates a clean runtime status effect instance.
     * @private
     */
    _instantiateStatus(config, finalDuration, source) {
      let tags = Array.isArray(config.tags) ? [...config.tags] : [];
      const hasBuffTag = tags.some(t => String(t).toLowerCase() === 'buff');
      const hasDebuffTag = tags.some(t => String(t).toLowerCase() === 'debuff');

      if (config.type === 'buff' || config.isBuff) {
        if (!hasBuffTag) tags.push(DispelTags.BUFF);
      } else if (config.type === 'debuff' || config.isDebuff || tags.length === 0) {
        if (!hasDebuffTag) tags.push(DispelTags.DEBUFF);
      }

      const isCC = config.isCrowdControl || (config.tags && config.tags.includes(DispelTags.CROWD_CONTROL)) || !!config.ccType;
      if (isCC && !tags.includes(DispelTags.CROWD_CONTROL)) {
        tags.push(DispelTags.CROWD_CONTROL);
      }

      const isPermanentStatus = Boolean(
        isStatusPermanent(config) ||
        finalDuration === Infinity
      );
      const resolvedDuration = isPermanentStatus ? Infinity : finalDuration;

      const hasFullActiveSilence = Boolean(
        config.preventAllActiveAbilities === true ||
        config.blockAllActiveAbilities === true ||
        config.id === 'arcane_silence'
      );

      return {
        instanceId: generateUniqueId(),
        id: config.id,
        name: config.name || config.id,
        type: config.type || 'generic',
        ccType: config.ccType || null,
        tags: tags,
        stackingMode: config.stackingMode || StackingModes.REFRESH,
        duration: resolvedDuration,
        maxDuration: resolvedDuration,
        isPermanent: isPermanentStatus,
        stacks: config.stacks || 1,
        maxStacks: config.maxStacks || 1,
        source: source || null,

        // Source & Host Lifecycle Coupling Metadata
        requiresLivingSource: Boolean(config.requiresLivingSource),
        triggerOnTargetDeath: Boolean(config.triggerOnTargetDeath),
        attachedCaster: config.attachedCaster || null,
        _onRemoveCalled: false,

        // Direct Flags
        isUndying: Boolean(config.isUndying),
        isStealthed: Boolean(config.isStealthed || config.stealth || config.id === 'stealth' || config.id === 'ghostly_form_stealth'),
        breakOnAttack: config.breakOnAttack !== undefined ? Boolean(config.breakOnAttack) : true,
        isTaunting: Boolean(config.isTaunting),
        isShielded: Boolean(config.isShielded || config.id === 'divine_shield' || (typeof config.shieldAmount === 'number' && config.shieldAmount > 0)),
        isGlacialSlow: Boolean(config.isGlacialSlow || config.id === 'glacial_slow'),
        isSilenced: Boolean(config.isSilenced || String(config.ccType || '').toLowerCase() === 'silence' || hasFullActiveSilence),
        preventAllActiveAbilities: Boolean(config.preventAllActiveAbilities === true || config.id === 'arcane_silence'),
        blockAllActiveAbilities: Boolean(config.blockAllActiveAbilities === true),
        shieldAmount: typeof config.shieldAmount === 'number' ? config.shieldAmount : undefined,
        thornsPercent: typeof config.thornsPercent === 'number' ? config.thornsPercent : undefined,

        // Forced Displacement Metadata
        forcedPull: config.forcedPull ? Object.assign({}, config.forcedPull, { _fromStatus: true }) : null,

        // Periodic Tick Configurations
        tickInterval: config.tickInterval || 1.0,
        tickTimer: 0.0,
        tickValue: config.tickValue || config.damagePerTick || config.healPerTick || 0,
        isDoT: config.isDoT || false,
        isHoT: config.isHoT || false,

        // Stat Modifiers (Clones dynamic modifier maps including attack_speedMult, lifesteal, etc.)
        modifiers: config.modifiers ? { ...config.modifiers } : {},

        // Lifecycle Hooks
        onApply: config.onApply || null,
        onTick: config.onTick || null,
        onDamageTaken: config.onDamageTaken || null,
        onRemove: config.onRemove || null
      };
    },

    /* ==========================================================================
     SECTION 5: DISPEL, CLEANSE & HOST-DEATH CLEANUP ENGINE
     ========================================================================== */

    /**
     * Cleanses all negative debuffs, crowd control, curses, and bleed status effects.
     *
     * @param {Object} target - Target unit to cleanse.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {number} Total count of removed status effects.
     */
    cleanse(target, state) {
      const cleanseTags = [
        DispelTags.DEBUFF,
        DispelTags.CROWD_CONTROL,
        DispelTags.CURSE,
        DispelTags.BLEED
      ];
      return this.dispel(target, cleanseTags, state);
    },

    /**
     * Purges all positive buff status effects from target.
     *
     * @param {Object} target - Target unit to purge.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {number} Total count of removed status effects.
     */
    purge(target, state) {
      return this.dispel(target, DispelTags.BUFF, state);
    },

    /**
     * Removes status effects matching specific tag filters or filter predicates (including permanent statuses).
     * Performs case-insensitive matching for status.type and tagFilter entries.
     * Invokes onRemove once (guarded by `_onRemoveCalled`) before updating control flags and recalculating stat modifiers.
     *
     * @param {Object} target - Target unit entity.
     * @param {string|Array<string>|Function} tagFilter - Tag string, array of tags, or custom filter function.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {number} Number of status effects removed.
     */
    dispel(target, tagFilter, state) {
      if (!target || !Array.isArray(target.statusEffects) || target.statusEffects.length === 0) return 0;

      let removedCount = 0;

      for (let i = target.statusEffects.length - 1; i >= 0; i--) {
        if (i >= target.statusEffects.length) continue;
        const status = target.statusEffects[i];
        if (!status) continue;

        if (matchesTagFilter(status, tagFilter)) {
          if (status.forcedPull && target.forcedPull === status.forcedPull) {
            target.forcedPull = null;
          }
          status.expired = true;
          status.active = false;
          const currentIdx = target.statusEffects.indexOf(status);
          if (currentIdx >= 0) {
            target.statusEffects.splice(currentIdx, 1);
          }
          invokeStatusOnRemove(target, status, state);
          removedCount++;
        }
      }

      if (removedCount > 0) {
        this.updateControlFlags(target);
        this.recalculateStatModifiers(target);
      }

      return removedCount;
    },

    /**
     * Purges any residual status effects from a visual-effect-only unit without affecting
     * its attached host unit, resetting control flags and stat modifiers on the visual-effect-only unit.
     *
     * @private
     * @param {Object} unit - Visual-effect-only unit entity.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {number} Count of purged residual status effects.
     */
    _purgeVisualEffectOnlyStatuses(unit, state) {
      if (!unit || typeof unit !== 'object') return 0;

      const unwrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit) && unit.unit !== unit)
        ? unit.unit
        : unit;

      const hasRootStatuses = Array.isArray(unit.statusEffects) && unit.statusEffects.length > 0;
      const hasInnerStatuses = unwrapped !== unit && Array.isArray(unwrapped.statusEffects) && unwrapped.statusEffects.length > 0;

      if (!hasRootStatuses && !hasInnerStatuses) {
        return 0;
      }

      const collectedStatuses = [];
      const seen = (typeof Set !== 'undefined') ? new Set() : null;

      const collectFromList = function (list) {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const status = list[i];
          if (!status || typeof status !== 'object') continue;
          if (seen) {
            if (seen.has(status)) continue;
            seen.add(status);
          } else if (collectedStatuses.indexOf(status) >= 0) {
            continue;
          }
          collectedStatuses.push(status);
        }
      };

      collectFromList(unit.statusEffects);
      if (unwrapped !== unit) {
        collectFromList(unwrapped.statusEffects);
      }

      unit.statusEffects = [];
      if (unwrapped !== unit) {
        unwrapped.statusEffects = [];
      }

      for (let i = 0; i < collectedStatuses.length; i++) {
        const status = collectedStatuses[i];
        status.expired = true;
        status.active = false;

        if (status.forcedPull && unit.forcedPull === status.forcedPull) {
          unit.forcedPull = null;
        }
        if (unit.forcedPull && unit.forcedPull._fromStatus === true) {
          unit.forcedPull = null;
        }
        if (unwrapped !== unit) {
          if (status.forcedPull && unwrapped.forcedPull === status.forcedPull) {
            unwrapped.forcedPull = null;
          }
          if (unwrapped.forcedPull && unwrapped.forcedPull._fromStatus === true) {
            unwrapped.forcedPull = null;
          }
        }

        invokeStatusOnRemove(unit, status, state);
      }

      unit.statusEffects = [];
      if (unwrapped !== unit) {
        unwrapped.statusEffects = [];
      }

      this.updateControlFlags(unit);
      this.recalculateStatModifiers(unit);
      if (unwrapped !== unit) {
        this.updateControlFlags(unwrapped);
        this.recalculateStatModifiers(unwrapped);
      }

      return collectedStatuses.length;
    },

    /**
     * Clears all active and lingering status effects from a unit upon its death,
     * invoking each status's `onRemove(unit, status, state)` hook once (guarded by `_onRemoveCalled`)
     * so host-bound effects such as attachment abilities detach immediately.
     *
     * @param {Object} unit - Dead/dying unit entity (or deployment wrapper `{ unit }`).
     * @param {Object} [state] - Active battle simulation state.
     * @returns {number} Count of cleared status effects.
     */
    clearStatusesOnDeath(unit, state) {
      if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return 0;

      const unwrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit) && unit.unit !== unit)
        ? unit.unit
        : unit;
      if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) return 0;

      const collectedStatuses = [];
      const seen = (typeof Set !== 'undefined') ? new Set() : null;

      const collectFromList = function (list) {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const status = list[i];
          if (!status || typeof status !== 'object') continue;
          if (seen) {
            if (seen.has(status)) continue;
            seen.add(status);
          } else if (collectedStatuses.indexOf(status) >= 0) {
            continue;
          }
          collectedStatuses.push(status);
        }
      };

      collectFromList(unit.statusEffects);
      if (unwrapped !== unit) {
        collectFromList(unwrapped.statusEffects);
      }

      unit.statusEffects = [];
      if (unwrapped !== unit) {
        unwrapped.statusEffects = [];
      }

      for (let i = 0; i < collectedStatuses.length; i++) {
        const status = collectedStatuses[i];
        status.expired = true;
        status.active = false;

        if (status.forcedPull && unit.forcedPull === status.forcedPull) {
          unit.forcedPull = null;
        }
        if (unit.forcedPull && unit.forcedPull._fromStatus === true) {
          unit.forcedPull = null;
        }
        if (unwrapped !== unit) {
          if (status.forcedPull && unwrapped.forcedPull === status.forcedPull) {
            unwrapped.forcedPull = null;
          }
          if (unwrapped.forcedPull && unwrapped.forcedPull._fromStatus === true) {
            unwrapped.forcedPull = null;
          }
        }

        invokeStatusOnRemove(unit, status, state);
      }

      unit.statusEffects = [];
      if (unwrapped !== unit) {
        unwrapped.statusEffects = [];
      }

      this.updateControlFlags(unit);
      this.recalculateStatModifiers(unit);
      if (unwrapped !== unit) {
        this.recalculateStatModifiers(unwrapped);
      }

      return collectedStatuses.length;
    },

    /* ==========================================================================
     SECTION 6: INTERCEPT HOOKS (onDamageTaken)
     ========================================================================== */

    /**
     * Intercepts incoming damage calculations prior to HP modification.
     * Acts strictly as an interceptor/modifier without duplicating EngineCombat.calculateNetDamage's
     * damageTakenMult scaling, updating status effect states (invoking custom status.onDamageTaken
     * interceptors, reducing status.shieldAmount, triggering sleep awakening/freeze shatter, setting flags),
     * delegating Thorns reflection damage to EngineCombat.calculateAndApplyDamage (skipping reflection
     * when damage is blocked or <= 0), and capping preview damage for Undying.
     *
     * @param {Object} target - Unit receiving damage.
     * @param {Object} damageDetails - Object containing net damage, attacker, type, and damage flags.
     * @param {Object} [state] - Active battle simulation state.
     * @returns {Object} Processed damageDetails containing calculated net damage and absorption info.
     */
    processOnDamageTaken(target, damageDetails, state) {
      if (!target || !damageDetails) return damageDetails;
      target.statusEffects = target.statusEffects || [];

      if (damageDetails.isBlocked === true) {
        damageDetails.damage = 0;
        return damageDetails;
      }

      let currentDamage = damageDetails.damage || 0;
      let statusRemoved = false;

      // 1. Evasion / Dodge Check (Skips dodge if cannotDodge is true)
      const dodgeChance = (target.secondary_stats && typeof target.secondary_stats.dodgeChance === 'number')
        ? target.secondary_stats.dodgeChance
        : ((target.dodgeChance !== undefined) ? target.dodgeChance : 0);

      if (!damageDetails.cannotDodge && dodgeChance > 0 && Math.random() < dodgeChance) {
        damageDetails.isDodged = true;
        damageDetails.damage = 0;
        spawnFloatingText(target, "DODGED!", "#AAAAAA", state);
        return damageDetails;
      }

      const isPhysical = damageDetails.isPhysical ||
                         damageDetails.damageType === 'physical' ||
                         damageDetails.type === 'physical';

      const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
      const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');

      // 2A. Custom Pre-Damage-Taken Status Interceptors & Status Shield Absorption
      for (let i = target.statusEffects.length - 1; i >= 0; i--) {
        const status = target.statusEffects[i];
        if (!status || !isStatusActiveAndUnexpired(status)) continue;

        // Custom Status onDamageTaken Hook (runs before generic shield zeroing so shields like Siphon Barrier can convert incoming damage)
        if (typeof status.onDamageTaken === 'function') {
          const preHookDamage = currentDamage;
          const damageDetailsCopy = Object.assign({}, damageDetails, { damage: currentDamage });
          const res = safeInvokeCallback(status.onDamageTaken, target, status, damageDetailsCopy, state);

          if (res && typeof res.damage === 'number' && Number.isFinite(res.damage)) {
            currentDamage = Math.max(0, res.damage);
          } else if (
            typeof damageDetailsCopy.damage === 'number' &&
            Number.isFinite(damageDetailsCopy.damage) &&
            damageDetailsCopy.damage !== preHookDamage
          ) {
            currentDamage = Math.max(0, damageDetailsCopy.damage);
          }

          const isHookBlocked = Boolean(
            (res && res.isBlocked === true) ||
            damageDetailsCopy.isBlocked === true ||
            (status.isShielded === true && currentDamage <= 0)
          );

          if (isHookBlocked) {
            currentDamage = 0;
            damageDetails.isBlocked = true;
            damageDetails.damage = 0;
          } else {
            damageDetails.damage = currentDamage;
          }
          continue;
        }

        // Standard Status Shield Absorption (finite shieldAmount or invulnerable divine_shield)
        const isStatusShield = (typeof status.shieldAmount === 'number' && status.shieldAmount > 0) ||
                               status.id === 'divine_shield' ||
                               status.isShielded === true ||
                               (Array.isArray(status.tags) && status.tags.includes('DivineShield'));

        if (isStatusShield && !damageDetails.isBlocked && currentDamage > 0) {
          if (typeof status.shieldAmount === 'number' && isFinite(status.shieldAmount)) {
            if (status.shieldAmount > 0) {
              if (status.shieldAmount >= currentDamage) {
                status.shieldAmount -= currentDamage;
                currentDamage = 0;
              } else {
                currentDamage -= status.shieldAmount;
                status.shieldAmount = 0;
              }
              if (status.shieldAmount <= 0) {
                if (status.forcedPull && target.forcedPull === status.forcedPull) {
                  target.forcedPull = null;
                }
                status.expired = true;
                status.active = false;
                const idx = target.statusEffects.indexOf(status);
                if (idx >= 0) target.statusEffects.splice(idx, 1);
                invokeStatusOnRemove(target, status, state);
                statusRemoved = true;
              }
            }
          } else {
            // Absolute Invulnerability Shield (undefined / infinite shieldAmount)
            currentDamage = 0;
            damageDetails.isBlocked = true;
            damageDetails.damage = 0;
            spawnFloatingText(target, "BLOCKED!", "#FFD700", state);
          }
        }
      }

      // 2B. Post-Absorption Reactive Effects (Sleep Awakening, Freeze Shatter, & Thorns Reflection)
      if (!damageDetails.isBlocked && currentDamage > 0) {
        for (let i = target.statusEffects.length - 1; i >= 0; i--) {
          const status = target.statusEffects[i];
          if (!status || !isStatusActiveAndUnexpired(status)) continue;

          // Sleep Awakening
          const ccLower = String(status.ccType || status.id || '').toLowerCase();
          if (ccLower === 'sleep' && currentDamage > 0) {
            spawnFloatingText(target, "WOKE UP!", "#FFFFFF", state);
            if (status.forcedPull && target.forcedPull === status.forcedPull) {
              target.forcedPull = null;
            }
            status.expired = true;
            status.active = false;
            const idx = target.statusEffects.indexOf(status);
            if (idx >= 0) target.statusEffects.splice(idx, 1);
            invokeStatusOnRemove(target, status, state);
            statusRemoved = true;
          }

          // Freeze Shatter Bonus Damage (1.5x physical bonus damage)
          if (ccLower === 'freeze' && isPhysical && currentDamage > 0) {
            currentDamage *= 1.5;
            spawnFloatingText(target, "SHATTER!", "#00FFFF", state);
            if (status.forcedPull && target.forcedPull === status.forcedPull) {
              target.forcedPull = null;
            }
            status.expired = true;
            status.active = false;
            const idx = target.statusEffects.indexOf(status);
            if (idx >= 0) target.statusEffects.splice(idx, 1);
            invokeStatusOnRemove(target, status, state);
            statusRemoved = true;
          }

          // Thorns Reflection (Delegated to EngineCombat.calculateAndApplyDamage; skipped when blocked or <= 0)
          if (
            status.thornsPercent &&
            damageDetails.attacker &&
            currentDamage > 0 &&
            !damageDetails.isBlocked &&
            !damageDetails.isRedirectedDamage &&
            !damageDetails.isThorns
          ) {
            const attacker = damageDetails.attacker;
            const reflectedDamage = currentDamage * status.thornsPercent;

            if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
              engineCombat.calculateAndApplyDamage(
                target,
                attacker,
                {
                  baseDamageOverride: reflectedDamage,
                  cannotDodge: true,
                  cannotMiss: true,
                  cannotCrit: true,
                  isRedirectedDamage: true,
                  isThorns: true
                },
                state
              );
            } else if (typeof attacker.takeDamage === 'function') {
              attacker.takeDamage(reflectedDamage, target, state);
            }

            spawnFloatingText(attacker, Math.round(reflectedDamage) + " THORN", "#8B0000", state);
          }
        }
      }

      if (statusRemoved) {
        this.updateControlFlags(target);
        this.recalculateStatModifiers(target);
      }

      // 3. Undying Check (Caps preview damage without directly modifying target.health_current or target.isDead)
      const isUndying = Boolean(
        target.isUndying ||
        (target.secondary_stats && target.secondary_stats.isUndying) ||
        (target.statusEffects && target.statusEffects.some(s => s && (s.id === 'undying' || s.isUndying || (s.tags && s.tags.includes('Undying')))))
      );

      const currentHp = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
        ? engineUnit.getHealthCurrent(target)
        : ((target.main_stats && typeof target.main_stats.health_current === 'number')
            ? target.main_stats.health_current
            : ((target.health_current !== undefined) ? target.health_current : 0));

      if (isUndying && !damageDetails.isBlocked && currentDamage >= currentHp) {
        currentDamage = Math.max(0, currentHp - 1);
        spawnFloatingText(target, "UNDYING!", "#FF0000", state);
      }

      damageDetails.damage = damageDetails.isBlocked ? 0 : currentDamage;
      return damageDetails;
    },

    /* ==========================================================================
     SECTION 7: FRAME UPDATE PIPELINE & STAT AGGREGATION
     ========================================================================== */

    /**
     * Frame update loop for status effects.
     * Skips status progression and cleansly purges any residual statuses on visual-effect-only units
     * (`isVisualEffectOnly` / `isUnaffectedByEffects`) without affecting their host.
     * Supports overloaded signatures:
     * 1. updateStatusEffects(targetUnit, dt, state)
     * 2. updateStatusEffects(simulationState, dt)
     *
     * @param {Object} targetOrState - Target unit entity OR simulation state object.
     * @param {number} dt - Frame delta time in seconds (e.g. 0.016).
     * @param {Object} [state] - Active battle simulation state (when first parameter is targetUnit).
     */
    updateStatusEffects(targetOrState, dt, state) {
      if (!targetOrState) return;
      const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt >= 0) ? dt : 0.016;

      // Check if targetOrState is a simulationState object containing entities or units
      if (Array.isArray(targetOrState.entities) || Array.isArray(targetOrState.units)) {
        const simulationState = targetOrState;
        const activeEntities = simulationState.entities || simulationState.units || [];

        for (let i = 0; i < activeEntities.length; i++) {
          const entity = activeEntities[i];
          if (isVisualEffectOnlyUnit(entity)) {
            this._purgeVisualEffectOnlyStatuses(entity, simulationState);
            continue;
          }
          if (!isUnitExiledOrSuspended(entity) && isUnitAlive(entity, simulationState)) {
            this._updateSingleUnitStatusEffects(entity, frameDt, simulationState);
          }
        }

        // Delegate environmental ground hazard lifecycle updates directly to EngineHazards
        const engineHazards = resolveEngineSubsystem(simulationState, 'EngineHazards');
        if (engineHazards && typeof engineHazards.updateGroundHazards === 'function') {
          engineHazards.updateGroundHazards(simulationState, frameDt);
        }
        return;
      }

      // Single unit invocation signature: updateStatusEffects(targetUnit, dt, state)
      if (isVisualEffectOnlyUnit(targetOrState)) {
        this._purgeVisualEffectOnlyStatuses(targetOrState, state);
        return;
      }
      if (isUnitExiledOrSuspended(targetOrState)) return;
      this._updateSingleUnitStatusEffects(targetOrState, frameDt, state);
    },

    /**
     * Frame update loop for all active status effects on a single target unit.
     * Immediately expires and removes statuses with `requiresLivingSource === true` when their source
     * unit becomes dead/inactive, preserves infinite duration on permanent statuses (`isPermanent === true`
     * or `duration === Infinity`), fires `onTick` every frame for permanent statuses, decrements finite
     * durations, processes multi-tick DoT/HoT and periodic `onTick` timers accurately, delegates DoT/HoT
     * ticks to EngineCombat, purges expired statuses with single-shot `onRemove`, updates control flags,
     * and recalculates net stat multipliers.
     *
     * @private
     * @param {Object} target - Target unit entity to update.
     * @param {number} dt - Elapsed frame delta time in seconds.
     * @param {Object} [state] - Active battle simulation state.
     */
    _updateSingleUnitStatusEffects(target, dt, state) {
      if (isVisualEffectOnlyUnit(target)) {
        this._purgeVisualEffectOnlyStatuses(target, state);
        return;
      }
      if (isUnitExiledOrSuspended(target) || isUnitInactive(target, state)) return;

      target.statusEffects = target.statusEffects || [];
      if (target.statusEffects.length === 0) {
        this.updateControlFlags(target);
        this.recalculateStatModifiers(target);
        return;
      }

      const isMoving = isUnitMoving(target);
      const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
      const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');

      for (let i = target.statusEffects.length - 1; i >= 0; i--) {
        if (i >= target.statusEffects.length) continue;
        const status = target.statusEffects[i];
        if (!status) continue;

        // 0. Source-Death Expiration Check (requiresLivingSource)
        if (status.requiresLivingSource === true && status.source) {
          const isSourceDead = Boolean(
            (engineUnit && typeof engineUnit.isUnitInactive === 'function' && engineUnit.isUnitInactive(status.source)) ||
            status.source.isDead === true ||
            (status.source.unit && status.source.unit.isDead === true) ||
            isUnitInactive(status.source, state)
          );

          if (isSourceDead) {
            if (status.forcedPull && target.forcedPull === status.forcedPull) {
              target.forcedPull = null;
            }
            status.duration = 0;
            status.expired = true;
            status.active = false;
            const currentIdx = target.statusEffects.indexOf(status);
            if (currentIdx >= 0) {
              target.statusEffects.splice(currentIdx, 1);
            }
            invokeStatusOnRemove(target, status, state);
            continue;
          }
        }

        const isPermanentStatus = Boolean(
          status.isPermanent === true || status.duration === Infinity
        );

        let tickDt = 0;

        if (isPermanentStatus) {
          // Keep duration pinned at Infinity without subtracting dt into NaN or expiring
          status.isPermanent = true;
          status.duration = Infinity;
          if (status.maxDuration !== Infinity) {
            status.maxDuration = Infinity;
          }
          tickDt = dt;
        } else {
          const prevDuration = (typeof status.duration === 'number' && Number.isFinite(status.duration))
            ? status.duration
            : 0;

          // 1. Decrement Duration
          status.duration = prevDuration - dt;
          tickDt = prevDuration > 0 ? Math.min(dt, prevDuration) : 0;
        }

        // 2. Multi-Tick Periodic Updates (DoT / HoT / custom periodic onTick)
        const tickInterval = (typeof status.tickInterval === 'number' && Number.isFinite(status.tickInterval) && status.tickInterval > 0)
          ? status.tickInterval
          : 1.0;
        status.tickTimer = (status.tickTimer || 0) + tickDt;

        let ticksProcessed = 0;
        while (status.tickTimer + 1e-9 >= tickInterval && ticksProcessed < 100) {
          status.tickTimer = Math.max(0, status.tickTimer - tickInterval);
          ticksProcessed++;

          // Standard DoT / HoT Handling delegated to EngineCombat
          if (status.tickValue > 0 || status.isDoT || status.isHoT) {
            let tickAmount = status.tickValue * (status.stacks || 1);

            // Bleed Condition: Deals 2x double damage if target is actively moving
            if (status.id === 'bleed' || (status.tags && status.tags.includes(DispelTags.BLEED))) {
              if (isMoving) {
                tickAmount *= 2.0;
              }
            }

            if (status.isHoT) {
              if (engineCombat && typeof engineCombat.applyHeal === 'function') {
                engineCombat.applyHeal(target, tickAmount);
              } else if (typeof target.heal === 'function') {
                target.heal(tickAmount, status.source, state);
              }

              spawnFloatingText(target, "+" + Math.round(tickAmount), "#00FF00", state);
            } else {
              if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
                engineCombat.calculateAndApplyDamage(
                  status.source,
                  target,
                  {
                    baseDamageOverride: tickAmount,
                    cannotDodge: true,
                    cannotMiss: true,
                    cannotCrit: true,
                    isDoT: true
                  },
                  state
                );
              } else if (typeof target.takeDamage === 'function') {
                target.takeDamage(tickAmount, status.source, state);
              }

              const dotColor = (status.id === 'burn') ? "#FF4500" : (status.id === 'bleed' ? "#8B0000" : "#8A2BE2");
              spawnFloatingText(target, "-" + Math.round(tickAmount), dotColor, state);
            }
          }

          // For finite statuses, custom onTick runs on periodic tick intervals
          if (!isPermanentStatus) {
            safeInvokeCallback(status.onTick, target, status, dt, state);
          }

          if (isUnitInactive(target, state)) {
            break;
          }
        }

        // Permanent statuses invoke onTick every frame until removed or cleansed
        if (isPermanentStatus && !isUnitInactive(target, state)) {
          safeInvokeCallback(status.onTick, target, status, dt, state);
        }

        // 3. Purge Expired Finite Statuses (Permanent statuses never expire on frame ticks)
        if (!isPermanentStatus && status.duration <= 0) {
          if (status.forcedPull && target.forcedPull === status.forcedPull) {
            target.forcedPull = null;
          }
          status.expired = true;
          status.active = false;
          const currentIdx = target.statusEffects.indexOf(status);
          if (currentIdx >= 0) {
            target.statusEffects.splice(currentIdx, 1);
          }
          invokeStatusOnRemove(target, status, state);
        }
      }

      // 4. Refresh Control Flags and Net Stat Multipliers (Decays expired buff modifiers back to baseline)
      this.updateControlFlags(target);
      this.recalculateStatModifiers(target);
    },

    /**
     * Recalculates and aggregates active stat modifiers (including damageTakenMult, armorMult, bonusArmor, attack_speedMult, and lifesteal)
     * across all status effects into net multipliers.
     * Registers and updates the target's active combat modifier registry (target.activeModifiers)
     * so engine_combat.js can query target.activeModifiers cleanly.
     * Avoids duplicating Fortress Bulwark mitigation when EnginePassives.getPassiveFortressBulwarkData
     * is present to supply lane-locked Fortress Bulwark modifiers directly to EngineCombat.
     *
     * Formats Output Multipliers on Target, Target.activeModifiers, and Target.main_stats:
     * - movespeedMult (default baseline: 1.0)
     * - attack_speedMult (default baseline: 1.0)
     * - defenseMult / armorMult (default baseline: 1.0)
     * - damageOutputMult (default baseline: 1.0)
     * - damageTakenMult (default baseline: 1.0)
     * - bonusArmor (default baseline: 0)
     * - lifesteal (default baseline: 0.0 or target base lifesteal)
     *
     * @param {Object} target - Target unit entity.
     * @returns {Object} Aggregated net modifier values map.
     */
    recalculateStatModifiers(target) {
      const baseLifesteal = (target && target.secondary_stats && typeof target.secondary_stats.lifesteal === 'number')
        ? target.secondary_stats.lifesteal
        : ((target && typeof target.baseLifesteal === 'number') ? target.baseLifesteal : 0.0);

      const netModifiers = {
        movespeedMult: 1.0,
        attack_speedMult: 1.0,
        defenseMult: 1.0,
        armorMult: 1.0,
        damageOutputMult: 1.0,
        damageTakenMult: 1.0,
        bonusArmor: 0,
        lifesteal: baseLifesteal
      };

      if (!target) return netModifiers;
      target.statusEffects = target.statusEffects || [];

      const enginePassives = resolveEngineSubsystem(null, 'EnginePassives');
      const hasPassiveBulwarkResolver = Boolean(enginePassives && typeof enginePassives.getPassiveFortressBulwarkData === 'function');

      for (let i = 0; i < target.statusEffects.length; i++) {
        const status = target.statusEffects[i];
        if (!status) continue;
        const mods = status.modifiers;
        if (!mods) continue;

        const stacks = status.stacks || 1;
        const skipBulwarkDefenseMods = hasPassiveBulwarkResolver && isFortressBulwarkStatus(status);

        // Movement Speed Multiplier
        const movespeedVal = typeof mods.movespeedMult === 'function'
          ? safeInvokeCallback(mods.movespeedMult, target, status)
          : mods.movespeedMult;
        if (typeof movespeedVal === 'number' && !isNaN(movespeedVal)) {
          netModifiers.movespeedMult *= Math.pow(movespeedVal, stacks);
        }

        // Attack Speed Multiplier
        const attackSpeedVal = typeof mods.attack_speedMult === 'number'
          ? mods.attack_speedMult
          : (typeof mods.attackSpeedMult === 'number'
            ? mods.attackSpeedMult
            : (typeof mods.attack_speedMult === 'function' ? safeInvokeCallback(mods.attack_speedMult, target, status) : undefined));

        if (typeof attackSpeedVal === 'number' && !isNaN(attackSpeedVal)) {
          netModifiers.attack_speedMult *= Math.pow(attackSpeedVal, stacks);
        }

        if (!skipBulwarkDefenseMods) {
          // Defense / Armor Multiplier
          const defenseVal = typeof mods.defenseMult === 'number'
            ? mods.defenseMult
            : (typeof mods.armorMult === 'number'
              ? mods.armorMult
              : (typeof mods.defenseMult === 'function' ? safeInvokeCallback(mods.defenseMult, target, status) : undefined));

          if (typeof defenseVal === 'number' && !isNaN(defenseVal)) {
            netModifiers.defenseMult *= Math.pow(defenseVal, stacks);
            netModifiers.armorMult *= Math.pow(defenseVal, stacks);
          }

          // Bonus Armor Rating (Flat Bonus Armor)
          const bonusArmorVal = typeof mods.bonusArmor === 'number'
            ? mods.bonusArmor
            : (typeof mods.armor === 'number'
              ? mods.armor
              : (typeof mods.bonusDefense === 'number'
                ? mods.bonusDefense
                : (typeof mods.bonusArmor === 'function' ? safeInvokeCallback(mods.bonusArmor, target, status) : undefined)));

          if (typeof bonusArmorVal === 'number' && !isNaN(bonusArmorVal)) {
            netModifiers.bonusArmor += bonusArmorVal * stacks;
          }

          // Damage Taken Multiplier (Compounding DR e.g. 50% DR = 0.50 mult)
          const dmgInVal = typeof mods.damageTakenMult === 'function'
            ? safeInvokeCallback(mods.damageTakenMult, target, status)
            : mods.damageTakenMult;
          if (typeof dmgInVal === 'number' && !isNaN(dmgInVal)) {
            netModifiers.damageTakenMult *= Math.pow(dmgInVal, stacks);
          }
        }

        // Damage Output Multiplier
        const dmgOutVal = typeof mods.damageOutputMult === 'function'
          ? safeInvokeCallback(mods.damageOutputMult, target, status)
          : mods.damageOutputMult;
        if (typeof dmgOutVal === 'number' && !isNaN(dmgOutVal)) {
          netModifiers.damageOutputMult *= Math.pow(dmgOutVal, stacks);
        }

        // Lifesteal Rating Aggregation (Additive rating across active status effects)
        const lifestealVal = typeof mods.lifesteal === 'number'
          ? mods.lifesteal
          : (typeof mods.lifestealMult === 'number'
            ? mods.lifestealMult
            : (typeof mods.lifestealRatio === 'number'
              ? mods.lifestealRatio
              : (typeof mods.lifesteal === 'function' ? safeInvokeCallback(mods.lifesteal, target, status) : undefined)));

        if (typeof lifestealVal === 'number' && !isNaN(lifestealVal)) {
          netModifiers.lifesteal += lifestealVal * stacks;
        }
      }

      // Assign aggregated net multipliers directly onto target root
      target.movespeedMult = netModifiers.movespeedMult;
      target.attack_speedMult = netModifiers.attack_speedMult;
      target.defenseMult = netModifiers.defenseMult;
      target.armorMult = netModifiers.armorMult;
      target.damageOutputMult = netModifiers.damageOutputMult;
      target.damageTakenMult = netModifiers.damageTakenMult;
      target.bonusArmor = netModifiers.bonusArmor;
      target.lifesteal = netModifiers.lifesteal;

      // Register active combat modifier registry on target for EngineCombat queries
      target.activeModifiers = target.activeModifiers || {};
      target.activeModifiers.movespeedMult = netModifiers.movespeedMult;
      target.activeModifiers.attack_speedMult = netModifiers.attack_speedMult;
      target.activeModifiers.defenseMult = netModifiers.defenseMult;
      target.activeModifiers.armorMult = netModifiers.armorMult;
      target.activeModifiers.damageOutputMult = netModifiers.damageOutputMult;
      target.activeModifiers.damageTakenMult = netModifiers.damageTakenMult;
      target.activeModifiers.bonusArmor = netModifiers.bonusArmor;
      target.activeModifiers.lifesteal = netModifiers.lifesteal;

      // Assign aggregated net multipliers onto target.main_stats if present
      if (target.main_stats && typeof target.main_stats === 'object') {
        target.main_stats.movespeedMult = netModifiers.movespeedMult;
        target.main_stats.attack_speedMult = netModifiers.attack_speedMult;
        target.main_stats.defenseMult = netModifiers.defenseMult;
        target.main_stats.armorMult = netModifiers.armorMult;
        target.main_stats.damageOutputMult = netModifiers.damageOutputMult;
        target.main_stats.damageTakenMult = netModifiers.damageTakenMult;
        target.main_stats.bonusArmor = netModifiers.bonusArmor;
        target.main_stats.lifesteal = netModifiers.lifesteal;
      }

      return netModifiers;
    },

    /**
     * Updates boolean crowd control flags, defense flags, stealth aliases, attachment flags,
     * and action restriction gates strictly aligned with CrowdControlTypes.
     *
     * Sets Flags on Target:
     * - Hard CC: isStunned, isFrozen, isCharmed, isFeared, isAsleep, isSleeping, isSlept, isIncapacitated, isHardCC, isControlRestricted
     * - Soft CC: isRooted, isSilenced, isArcaneSilenced, isDisarmed, isBlinded, isBlind, isGlacialSlow, isSlowed
     * - Defensive / Utility: isShielded, isStealthed, stealth, isTaunting, isTaunt, isUndying
     * - Attachment Synchronization: isAttached, attachedTo, attachedTarget (preserved & synced between root target and wrapped target.unit)
     * - Composite Action Gates: isMoveRestricted, isAttackRestricted, isCastRestricted
     *
     * @param {Object} target - Target unit entity.
     */
    updateControlFlags(target) {
      if (!target) return;

      // Reset base status flags
      target.isStunned = false;
      target.isFrozen = false;
      target.isCharmed = false;
      target.isFeared = false;
      target.isAsleep = false;
      target.isSleeping = false;
      target.isSlept = false;

      target.isRooted = false;
      target.isSilenced = false;
      target.isArcaneSilenced = false;
      target.isDisarmed = false;
      target.isBlinded = false;

      target.isGlacialSlow = false;
      target.isSlowed = false;

      let hasShieldStatus = false;
      let hasActiveForcedPull = false;
      let hasHardCC = false;
      let hasFullActiveSilence = false;
      let hasStatusAttachment = false;
      let statusAttachedTarget = null;
      let moveRestricted = false;
      let attackRestricted = false;
      let castRestricted = false;

      target.isStealthed = false;
      target.isTaunting = false;
      target.isUndying = false;

      target.forcedMoveTarget = null;
      target.forcedMoveDirection = null;

      target.statusEffects = target.statusEffects || [];

      const hasWrappedUnit = Boolean(
        target.unit &&
        typeof target.unit === 'object' &&
        !Array.isArray(target.unit) &&
        target.unit !== target
      );

      const statusLists = [target.statusEffects];
      if (
        hasWrappedUnit &&
        Array.isArray(target.unit.statusEffects) &&
        target.unit.statusEffects !== target.statusEffects
      ) {
        statusLists.push(target.unit.statusEffects);
      }

      for (let listIdx = 0; listIdx < statusLists.length; listIdx++) {
        const statusList = statusLists[listIdx];
        for (let i = 0; i < statusList.length; i++) {
          const s = statusList[i];
          if (!isStatusActiveAndUnexpired(s)) continue;

          const rawCc = s.ccType || s.id;
          const ccLower = rawCc ? String(rawCc).toLowerCase() : '';
          const ccSpec = resolveCrowdControlSpec(ccLower);

          if (ccSpec) {
            if (ccSpec.isHard) hasHardCC = true;
            if (ccSpec.restrictions) {
              if (ccSpec.restrictions.move) moveRestricted = true;
              if (ccSpec.restrictions.attack) attackRestricted = true;
              if (ccSpec.restrictions.cast) castRestricted = true;
            }
          }
          if (s.isHardCC || s.isIncapacitated || s.isControlRestricted) {
            hasHardCC = true;
          }

          if (ccLower === 'stun' || s.isStunned) target.isStunned = true;
          if (ccLower === 'freeze' || s.isFrozen) target.isFrozen = true;
          if (ccLower === 'charm' || s.isCharmed) {
            target.isCharmed = true;
            if (s.source || s.charmSource || s.charmCaster || s.forcedMoveTarget) {
              target.forcedMoveTarget = s.source || s.charmSource || s.charmCaster || s.forcedMoveTarget;
            }
          }
          if (ccLower === 'fear' || s.isFeared) {
            target.isFeared = true;
            if (s.source || s.fearSource || s.forcedMoveDirection) {
              target.forcedMoveDirection = s.source || s.fearSource || s.forcedMoveDirection;
            }
          }
          if (ccLower === 'sleep' || s.isAsleep || s.isSleeping || s.isSlept) {
            target.isAsleep = true;
            target.isSleeping = true;
            target.isSlept = true;
          }

          if (ccLower === 'root' || s.isRooted) target.isRooted = true;

          if (
            s.preventAllActiveAbilities === true ||
            s.blockAllActiveAbilities === true ||
            s.id === 'arcane_silence' ||
            ccLower === 'arcane_silence'
          ) {
            hasFullActiveSilence = true;
          }

          if (ccLower === 'silence' || s.isSilenced || hasFullActiveSilence) {
            target.isSilenced = true;
          }
          if (ccLower === 'disarm' || s.isDisarmed) target.isDisarmed = true;
          if (ccLower === 'blind' || s.isBlinded || s.isBlind) target.isBlinded = true;

          if (ccLower === 'glacial_slow' || s.id === 'glacial_slow' || s.isGlacialSlow === true) {
            target.isGlacialSlow = true;
            target.isSlowed = true;
          } else if (ccLower === 'slow' || s.id === 'slow' || s.isSlowed === true) {
            target.isSlowed = true;
          }

          if (
            s.isShielded === true ||
            Boolean(s.isShielded) ||
            (typeof s.shieldAmount === 'number' && s.shieldAmount > 0) ||
            s.id === 'divine_shield' ||
            (Array.isArray(s.tags) && s.tags.includes('DivineShield'))
          ) {
            hasShieldStatus = true;
          }

          const hasStealthTag = Array.isArray(s.tags) && s.tags.some(t => String(t).toLowerCase() === 'stealth');
          if (s.isStealthed || s.stealth || s.id === 'stealth' || s.id === 'ghostly_form_stealth' || hasStealthTag) {
            target.isStealthed = true;
          }

          if (s.isTaunting || s.id === 'taunt' || (s.tags && s.tags.includes('Taunt'))) {
            target.isTaunting = true;
          }
          if (s.isUndying || s.id === 'undying' || (s.tags && s.tags.includes('Undying'))) {
            target.isUndying = true;
          }

          if (s.isAttached === true) {
            hasStatusAttachment = true;
            statusAttachedTarget = s.attachedTo || s.attachedTarget || statusAttachedTarget;
          }

          if (s.forcedPull && (s.forcedPull.remainingDuration === undefined || s.forcedPull.remainingDuration > 0)) {
            target.forcedPull = s.forcedPull;
            hasActiveForcedPull = true;
          }
        }
      }

      target.isArcaneSilenced = Boolean(hasFullActiveSilence);
      if (hasFullActiveSilence) {
        target.isSilenced = true;
      }

      // Clear stale forced movement vectors when Charm, Fear, or status-backed ForcedPull are no longer active
      if (!target.isCharmed) {
        target.forcedMoveTarget = null;
      }
      if (!target.isFeared) {
        target.forcedMoveDirection = null;
      }
      if (!hasActiveForcedPull && target.forcedPull && target.forcedPull._fromStatus) {
        target.forcedPull = null;
      }

      // Preserve and synchronize attachment flags (isAttached, attachedTo, attachedTarget)
      // between root target and wrapped target.unit without clearing ability-set attachment flags
      // unless explicitly detached.
      const rootAttachedFlag = target.isAttached;
      const rootAttachedRef = target.attachedTo || target.attachedTarget || null;
      const wrappedAttachedFlag = hasWrappedUnit ? target.unit.isAttached : undefined;
      const wrappedAttachedRef = hasWrappedUnit ? (target.unit.attachedTo || target.unit.attachedTarget || null) : null;

      let resolvedIsAttached = Boolean(hasStatusAttachment);
      let resolvedAttachedTarget = statusAttachedTarget || null;

      if (!resolvedIsAttached) {
        if (hasWrappedUnit) {
          const rootExplicitlyDetached = (rootAttachedFlag === false && rootAttachedRef === null);
          const wrappedExplicitlyDetached = (wrappedAttachedFlag === false && wrappedAttachedRef === null);

          if (rootAttachedFlag === true && rootAttachedRef !== null) {
            resolvedIsAttached = true;
            resolvedAttachedTarget = rootAttachedRef;
          } else if (wrappedAttachedFlag === true && wrappedAttachedRef !== null) {
            resolvedIsAttached = true;
            resolvedAttachedTarget = wrappedAttachedRef;
          } else if (rootExplicitlyDetached && !wrappedAttachedRef) {
            resolvedIsAttached = false;
            resolvedAttachedTarget = null;
          } else if (wrappedExplicitlyDetached && !rootAttachedRef) {
            resolvedIsAttached = false;
            resolvedAttachedTarget = null;
          } else if (rootExplicitlyDetached && wrappedAttachedFlag === true && rootAttachedRef === null && target.attachedTo === null) {
            resolvedIsAttached = false;
            resolvedAttachedTarget = null;
          } else if (wrappedExplicitlyDetached && rootAttachedFlag === true && wrappedAttachedRef === null && target.unit.attachedTo === null) {
            resolvedIsAttached = false;
            resolvedAttachedTarget = null;
          } else if (rootAttachedFlag === true || wrappedAttachedFlag === true) {
            resolvedIsAttached = true;
            resolvedAttachedTarget = rootAttachedRef || wrappedAttachedRef || null;
          } else {
            resolvedIsAttached = false;
            resolvedAttachedTarget = null;
          }
        } else {
          resolvedIsAttached = Boolean(rootAttachedFlag === true);
          resolvedAttachedTarget = resolvedIsAttached ? rootAttachedRef : null;
        }
      }

      target.isAttached = resolvedIsAttached;
      target.attachedTo = resolvedIsAttached ? resolvedAttachedTarget : null;
      target.attachedTarget = resolvedIsAttached ? resolvedAttachedTarget : null;

      if (hasWrappedUnit) {
        target.unit.isAttached = resolvedIsAttached;
        target.unit.attachedTo = resolvedIsAttached ? resolvedAttachedTarget : null;
        target.unit.attachedTarget = resolvedIsAttached ? resolvedAttachedTarget : null;
      }

      // Synchronize Stealth flags across root, main_stats, and stats
      target.stealth = target.isStealthed;
      if (target.main_stats && typeof target.main_stats === 'object') {
        target.main_stats.isStealthed = target.isStealthed;
        target.main_stats.stealth = target.isStealthed;
      }
      if (target.stats && typeof target.stats === 'object') {
        target.stats.isStealthed = target.isStealthed;
        target.stats.stealth = target.isStealthed;
      }

      // Synchronize Shield Status across target, target.main_stats, target.stats, and wrapped target.unit
      const hasNumericTargetShield = Boolean(
        (typeof target.shieldAmount === 'number' && target.shieldAmount > 0) ||
        (target.main_stats && typeof target.main_stats.shieldAmount === 'number' && target.main_stats.shieldAmount > 0) ||
        (target.stats && typeof target.stats.shieldAmount === 'number' && target.stats.shieldAmount > 0) ||
        (hasWrappedUnit && (
          (typeof target.unit.shieldAmount === 'number' && target.unit.shieldAmount > 0) ||
          (target.unit.main_stats && typeof target.unit.main_stats.shieldAmount === 'number' && target.unit.main_stats.shieldAmount > 0) ||
          (target.unit.stats && typeof target.unit.stats.shieldAmount === 'number' && target.unit.stats.shieldAmount > 0)
        ))
      );

      const resolvedIsShielded = Boolean(hasShieldStatus || hasNumericTargetShield);
      target.isShielded = resolvedIsShielded;
      if (target.main_stats && typeof target.main_stats === 'object') {
        target.main_stats.isShielded = resolvedIsShielded;
      }
      if (target.stats && typeof target.stats === 'object') {
        target.stats.isShielded = resolvedIsShielded;
      }
      if (hasWrappedUnit) {
        target.unit.isShielded = resolvedIsShielded;
        if (target.unit.main_stats && typeof target.unit.main_stats === 'object') {
          target.unit.main_stats.isShielded = resolvedIsShielded;
        }
        if (target.unit.stats && typeof target.unit.stats === 'object') {
          target.unit.stats.isShielded = resolvedIsShielded;
        }
      }

      // Composite Incapacitation & Action Restriction Flags (aligned with CrowdControlTypes)
      target.isIncapacitated = Boolean(
        hasHardCC ||
        target.isStunned ||
        target.isFrozen ||
        target.isCharmed ||
        target.isFeared ||
        target.isAsleep ||
        target.isSleeping ||
        target.isSlept
      );
      target.isMoveRestricted = Boolean(moveRestricted || target.isIncapacitated || target.isRooted || resolvedIsAttached);
      target.isAttackRestricted = Boolean(attackRestricted || target.isIncapacitated || target.isDisarmed);
      target.isCastRestricted = Boolean(castRestricted || target.isIncapacitated || target.isSilenced || hasFullActiveSilence);

      // Mirror silence and cast-restriction flags onto main_stats, stats, and wrapped target.unit
      if (target.main_stats && typeof target.main_stats === 'object') {
        target.main_stats.isArcaneSilenced = target.isArcaneSilenced;
        target.main_stats.isSilenced = target.isSilenced;
        target.main_stats.isCastRestricted = target.isCastRestricted;
      }
      if (target.stats && typeof target.stats === 'object') {
        target.stats.isArcaneSilenced = target.isArcaneSilenced;
        target.stats.isSilenced = target.isSilenced;
        target.stats.isCastRestricted = target.isCastRestricted;
      }
      if (hasWrappedUnit) {
        target.unit.isArcaneSilenced = target.isArcaneSilenced;
        target.unit.isSilenced = target.isSilenced;
        target.unit.isCastRestricted = target.isCastRestricted;
        if (target.unit.main_stats && typeof target.unit.main_stats === 'object') {
          target.unit.main_stats.isArcaneSilenced = target.isArcaneSilenced;
          target.unit.main_stats.isSilenced = target.isSilenced;
          target.unit.main_stats.isCastRestricted = target.isCastRestricted;
        }
        if (target.unit.stats && typeof target.unit.stats === 'object') {
          target.unit.stats.isArcaneSilenced = target.isArcaneSilenced;
          target.unit.stats.isSilenced = target.isSilenced;
          target.unit.stats.isCastRestricted = target.isCastRestricted;
        }
      }

      // Synchronize Alias Flags across subsystem lookups
      target.isBlind = target.isBlinded;
      target.isTaunt = target.isTaunting;
      target.isHardCC = target.isIncapacitated;
      target.isControlRestricted = target.isIncapacitated;
    }
  };

  return EngineStatus;
}));