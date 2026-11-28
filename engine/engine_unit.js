/**
 * engine_unit.js - Canonical Combat Unit Instantiation, Schema Normalization & Vitality Engine
 *
 * Sole authority for:
 * - Instantiating standardized combat unit entities (EntityInstance)
 * - Normalizing and synchronizing root stats with main_stats, secondary_stats, model_config, and damageBar state
 * - Unwrapping polymorphic { unit, position/slot } deployment wrappers
 * - Deep-cloning inline ability definitions while preserving function references
 * - Providing canonical unit vitality, health synchronization, and alive/inactive queries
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

  if (globalScope) { globalScope.EngineUnit = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineUnit = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineUnit = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineUnit = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineUnit = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PRIVATE CONSTANTS & INTERNAL HELPERS
     ========================================================================== */

  let entitySequenceCounter = 0;

  const MAIN_STAT_SPECS = Object.freeze([
    ['health_max', 100],
    ['health_current', function (s) { return s.health_max; }],
    ['attack_damage', 15],
    ['attack_speed', 1.0],
    ['attack_range', 1],
    ['attack_target_count', 1],
    ['movespeed', 40],
    ['baseMovespeed', function (s) { return s.movespeed; }],
    ['defense', 0]
  ]);

  const SECONDARY_STAT_SPECS = Object.freeze([
    ['tenacity', 0.0],
    ['critChance', 0.0],
    ['critMultiplier', 1.5],
    ['dodgeChance', 0.0],
    ['lifesteal', 0.0],
    ['siegeMultiplier', 1.0]
  ]);

  const COMBAT_MODIFIER_SPECS = Object.freeze([
    ['movespeedMult', 1.0],
    ['attack_speedMult', 1.0],
    ['damageOutputMult', 1.0],
    ['damageTakenMult', 1.0],
    ['defenseMult', 1.0],
    ['armorMult', 1.0],
    ['bonusArmor', 0],
    ['healPowerMult', 1.0],
    ['healReceivedMult', 1.0]
  ]);

  const CROSS_ENGINE_BOOL_FLAGS = Object.freeze([
    'stealth',
    'isStealthed',
    'isUndying',
    'isRooted',
    'isBlinded',
    'isBlind',
    'isCharmed',
    'isFeared',
    'isAsleep',
    'isSleeping',
    'isSlept',
    'isSlowed',
    'isGlacialSlow',
    'isStunned',
    'isFrozen',
    'isSilenced',
    'isDisarmed',
    'isTaunting',
    'isTaunt',
    'isShielded'
  ]);

  const FALLBACK_SLOTS = Object.freeze({
    user: Object.freeze({
      'Left-Front': Object.freeze({ x: 250, y: 750, lane: 'Left Lane' }),
      'Left-Back': Object.freeze({ x: 250, y: 1000, lane: 'Left Lane' }),
      'Right-Front': Object.freeze({ x: 750, y: 750, lane: 'Right Lane' }),
      'Right-Back': Object.freeze({ x: 750, y: 1000, lane: 'Right Lane' })
    }),
    enemy: Object.freeze({
      'Left-Front': Object.freeze({ x: 250, y: 500, lane: 'Left Lane' }),
      'Left-Back': Object.freeze({ x: 250, y: 250, lane: 'Left Lane' }),
      'Right-Front': Object.freeze({ x: 750, y: 500, lane: 'Right Lane' }),
      'Right-Back': Object.freeze({ x: 750, y: 250, lane: 'Right Lane' })
    })
  });

  const SLOT_KEYS = Object.freeze(['Left-Front', 'Left-Back', 'Right-Front', 'Right-Back']);

  /**
   * Resolves a peer engine subsystem from context, global scopes, or CommonJS modules.
   *
   * @param {string} engineName - Global subsystem identifier (e.g. 'EngineArena', 'EngineAbilities').
   * @param {Object} [context] - Optional creation or simulation context.
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveSubsystem(engineName, context) {
    const sources = [
      context,
      context && context.engines,
      context && context.simulationState,
      context && context.simulationState && context.simulationState.engines,
      typeof globalThis !== 'undefined' ? globalThis : null,
      typeof window !== 'undefined' ? window : null,
      typeof self !== 'undefined' ? self : null,
      typeof global !== 'undefined' ? global : null
    ];

    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      if (src && typeof src === 'object' && src[engineName] && typeof src[engineName] === 'object') {
        return src[engineName];
      }
    }

    if (typeof require === 'function') {
      const moduleMap = {
        EngineArena: './engine_arena.js',
        EngineAbilities: './engine_abilities.js'
      };
      if (moduleMap[engineName]) {
        try {
          const loaded = require(moduleMap[engineName]);
          if (loaded && typeof loaded === 'object') {
            return loaded;
          }
        } catch (e) {
          // Ignore CommonJS resolution errors when peer module is absent
        }
      }
    }

    return null;
  }

  /**
   * Delegates team normalization to EngineArena.normalizeTeam.
   *
   * @param {*} rawTeam - Raw team or side string.
   * @param {Object|null} engineArena - Resolved EngineArena module.
   * @returns {'user'|'enemy'} Canonical team string.
   */
  function resolveNormalizedTeam(rawTeam, engineArena) {
    if (engineArena && typeof engineArena.normalizeTeam === 'function') {
      const normalized = engineArena.normalizeTeam(rawTeam);
      if (normalized === 'user' || normalized === 'enemy') {
        return normalized;
      }
    }
    const lower = String(rawTeam || '').trim().toLowerCase();
    return (lower === 'enemy' || lower === 'ai') ? 'enemy' : 'user';
  }

  /**
   * Delegates slot coordinate resolution to EngineArena.getSlotCoordinates,
   * with full inline slot-table fallback when EngineArena is unavailable.
   *
   * @param {'user'|'enemy'} team - Normalized team identifier.
   * @param {string|Object|number} [slotInput] - Slot key, coordinate object, or deployment index.
   * @param {Object|null} engineArena - Resolved EngineArena module.
   * @returns {{ x: number, y: number, lane: string }} Resolved slot coordinates and lane.
   */
  function resolveSlotCoordinates(team, slotInput, engineArena) {
    if (engineArena && typeof engineArena.getSlotCoordinates === 'function') {
      return engineArena.getSlotCoordinates(team, slotInput);
    }

    const slotsSource = (engineArena && engineArena.ARENA_SLOTS_VIRTUAL) || FALLBACK_SLOTS;
    const teamSlots = slotsSource[team] || slotsSource.user;

    if (slotInput && typeof slotInput === 'object' &&
        typeof slotInput.x === 'number' && Number.isFinite(slotInput.x) &&
        typeof slotInput.y === 'number' && Number.isFinite(slotInput.y)) {
      return {
        x: slotInput.x,
        y: slotInput.y,
        lane: slotInput.lane || (slotInput.x < 500 ? 'Left Lane' : 'Right Lane')
      };
    }

    let resolvedKey = 'Left-Front';
    if (typeof slotInput === 'string' && slotInput.trim()) {
      const trimmed = slotInput.trim();
      if (teamSlots[trimmed]) {
        resolvedKey = trimmed;
      } else {
        const lower = trimmed.toLowerCase();
        const isRight = lower.indexOf('right') !== -1 || lower === '2';
        const isBack = lower.indexOf('back') !== -1;
        if (isRight && isBack) {
          resolvedKey = 'Right-Back';
        } else if (isRight) {
          resolvedKey = 'Right-Front';
        } else if (isBack) {
          resolvedKey = 'Left-Back';
        } else {
          resolvedKey = 'Left-Front';
        }
      }
    } else if (typeof slotInput === 'number' && Number.isFinite(slotInput)) {
      const idx = ((Math.floor(slotInput) % SLOT_KEYS.length) + SLOT_KEYS.length) % SLOT_KEYS.length;
      resolvedKey = SLOT_KEYS[idx];
    }

    const chosen = teamSlots[resolvedKey] || teamSlots['Left-Front'];
    if (chosen) {
      return { x: chosen.x, y: chosen.y, lane: chosen.lane };
    }

    return { x: 250, y: team === 'enemy' ? 500 : 750, lane: 'Left Lane' };
  }

  /**
   * Resolves a finite numeric value across candidate sources in priority order.
   *
   * @param {...*} candidates - Candidate values to inspect.
   * @returns {number} First finite numeric candidate found, or 0 if none.
   */
  function pickFiniteNumber() {
    for (let i = 0; i < arguments.length; i++) {
      const val = arguments[i];
      if (typeof val === 'number' && Number.isFinite(val)) {
        return val;
      }
    }
    return 0;
  }

  /**
   * Resolves an optional finite numeric value across candidate sources,
   * returning `NaN` when no finite number is present.
   *
   * @param {...*} candidates - Candidate values to inspect.
   * @returns {number} First finite numeric candidate found, or `NaN`.
   */
  function pickOptionalFiniteNumber() {
    for (let i = 0; i < arguments.length; i++) {
      const val = arguments[i];
      if (typeof val === 'number' && Number.isFinite(val)) {
        return val;
      }
    }
    return NaN;
  }

  /**
   * Resolves a strictly positive finite numeric value across candidate sources,
   * returning `NaN` when none is present.
   *
   * @param {...*} candidates - Candidate values to inspect.
   * @returns {number} First positive finite numeric candidate found, or `NaN`.
   */
  function pickPositiveFinite() {
    for (let i = 0; i < arguments.length; i++) {
      const val = arguments[i];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        return val;
      }
    }
    return NaN;
  }

  /**
   * Stores internal synchronization metadata as a non-enumerable property so
   * schema snapshots and object key iterations remain completely clean.
   *
   * @param {Object} target - Target entity or inner unit.
   * @param {string} key - Metadata property name.
   * @param {*} value - Value to store.
   */
  function setNonEnumerableMeta(target, key, value) {
    if (!target || typeof target !== 'object') {
      return;
    }
    try {
      if (Object.prototype.hasOwnProperty.call(target, key)) {
        target[key] = value;
      } else if (Object.isExtensible(target)) {
        Object.defineProperty(target, key, {
          value: value,
          writable: true,
          configurable: true,
          enumerable: false
        });
      }
    } catch (e) {
      // Ignore if target is non-extensible or sealed
    }
  }

  /**
   * Reads a health field ('health_current' or 'health_max') across main_stats,
   * root properties, stats, and wrapped unit.unit.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {'health_current'|'health_max'} field - Health property key.
   * @returns {number} Resolved finite health value, or 0 if unavailable.
   */
  function readHealthField(unit, field) {
    if (!unit || typeof unit !== 'object') {
      return 0;
    }
    const inner = unwrapUnit(unit);
    return pickFiniteNumber(
      unit.main_stats && unit.main_stats[field],
      unit[field],
      unit.stats && unit.stats[field],
      inner && inner !== unit && inner.main_stats && inner.main_stats[field],
      inner && inner !== unit && inner[field],
      inner && inner !== unit && inner.stats && inner.stats[field],
      0
    );
  }

  /**
   * Propagates health and death fields across root, main_stats, and stats on a target entity.
   *
   * @param {Object} target - Target entity or inner wrapped unit.
   * @param {Object} fields - Partial health fields ({ health_max?, health_current?, isDead? }).
   * @param {boolean} ensureMainStats - Whether to initialize target.main_stats if absent.
   */
  function applyHealthFields(target, fields, ensureMainStats) {
    if (!target || typeof target !== 'object') {
      return;
    }
    if (ensureMainStats && (!target.main_stats || typeof target.main_stats !== 'object')) {
      target.main_stats = {};
    }

    const hasMax = Object.prototype.hasOwnProperty.call(fields, 'health_max');
    const hasCur = Object.prototype.hasOwnProperty.call(fields, 'health_current');

    if (hasMax) {
      target.health_max = fields.health_max;
    }
    if (hasCur) {
      target.health_current = fields.health_current;
      target.isDead = fields.isDead;
    }

    if (target.main_stats && typeof target.main_stats === 'object') {
      if (hasMax) {
        target.main_stats.health_max = fields.health_max;
      }
      if (hasCur) {
        target.main_stats.health_current = fields.health_current;
        target.main_stats.isDead = fields.isDead;
      }
    }

    if (target.stats && typeof target.stats === 'object') {
      if (hasMax) {
        target.stats.health_max = fields.health_max;
      }
      if (hasCur) {
        target.stats.health_current = fields.health_current;
        target.stats.isDead = fields.isDead;
      }
    }
  }

  /**
   * Synchronizes a group of numeric stats bidirectionally between root unit properties
   * and a sub-stat object (main_stats or secondary_stats).
   *
   * @param {Object} unit - Unit entity instance.
   * @param {Object} rawSubObj - Existing sub-stat object.
   * @param {Array<Array>} specs - Array of [key, defaultOrFn] pairs.
   * @returns {Object} Synchronized shallow-cloned sub-stat object.
   */
  function syncStatGroup(unit, rawSubObj, specs) {
    const nextSub = Object.assign({}, rawSubObj);
    for (let i = 0; i < specs.length; i++) {
      const key = specs[i][0];
      const fallback = typeof specs[i][1] === 'function' ? specs[i][1](nextSub) : specs[i][1];
      const resolved = pickFiniteNumber(nextSub[key], unit[key], fallback);
      unit[key] = resolved;
      nextSub[key] = resolved;
    }
    return nextSub;
  }

  /**
   * Builds fallback abilityState entries when EngineAbilities is not yet loaded.
   *
   * @param {Object} unit - Unit entity containing `ability` definitions.
   * @returns {Object} Initialized abilityState dictionary.
   */
  function initFallbackAbilityState(unit) {
    const stateMap = {};
    if (!unit || typeof unit !== 'object') {
      return stateMap;
    }
    const abilities = unit.ability;
    if (!abilities || typeof abilities !== 'object') {
      return stateMap;
    }

    const keys = Object.keys(abilities);
    for (let i = 0; i < keys.length; i++) {
      const abilityId = keys[i];
      const def = abilities[abilityId];
      if (!def || typeof def !== 'object') {
        continue;
      }

      const defaults = (def.defaultConfig && typeof def.defaultConfig === 'object')
        ? def.defaultConfig
        : ((def.defaults && typeof def.defaults === 'object') ? def.defaults : {});
      const isPassive = def.type === 'passive' || def.isPassive === true ||
        defaults.type === 'passive' || defaults.isPassive === true;

      let cooldownMs = 0;
      if (!isPassive) {
        if (typeof def.cooldownMs === 'number' && Number.isFinite(def.cooldownMs) && def.cooldownMs >= 0) {
          cooldownMs = def.cooldownMs;
        } else if (typeof defaults.cooldownMs === 'number' && Number.isFinite(defaults.cooldownMs) && defaults.cooldownMs >= 0) {
          cooldownMs = defaults.cooldownMs;
        } else {
          const cooldownSec = pickFiniteNumber(def.cooldown, defaults.cooldown, 0);
          cooldownMs = cooldownSec > 0 ? cooldownSec * 1000 : 0;
        }
      }

      const rawMaxCharges = pickFiniteNumber(def.maxCharges, def.charges, defaults.maxCharges, defaults.charges, 1);
      const maxCharges = rawMaxCharges >= 1 ? Math.floor(rawMaxCharges) : 1;

      stateMap[abilityId] = {
        cooldownRemaining: 0,
        remainingCooldownMs: 0,
        cooldownMs: cooldownMs,
        charges: maxCharges,
        rechargeTimer: 0,
        isGlobalOnCooldown: false
      };
    }

    return stateMap;
  }

  /**
   * Internal recursive deep-cloner that preserves function references and guards against cycles.
   *
   * @param {*} source - Value or object to clone.
   * @param {WeakMap} seen - Cycle-tracking WeakMap.
   * @returns {*} Deep-cloned structure with intact function references.
   */
  function deepClonePreservingFunctions(source, seen) {
    if (source === null || typeof source !== 'object') {
      return source;
    }

    if (typeof source === 'function') {
      return source;
    }

    if (source instanceof Date) {
      return new Date(source.getTime());
    }

    if (source instanceof RegExp) {
      return new RegExp(source.source, source.flags);
    }

    if (seen.has(source)) {
      return seen.get(source);
    }

    if (Array.isArray(source)) {
      const arrClone = new Array(source.length);
      seen.set(source, arrClone);
      for (let i = 0; i < source.length; i++) {
        arrClone[i] = deepClonePreservingFunctions(source[i], seen);
      }
      return arrClone;
    }

    if (source instanceof Map) {
      const mapClone = new Map();
      seen.set(source, mapClone);
      source.forEach(function (val, key) {
        mapClone.set(
          deepClonePreservingFunctions(key, seen),
          deepClonePreservingFunctions(val, seen)
        );
      });
      return mapClone;
    }

    if (source instanceof Set) {
      const setClone = new Set();
      seen.set(source, setClone);
      source.forEach(function (val) {
        setClone.add(deepClonePreservingFunctions(val, seen));
      });
      return setClone;
    }

    const objClone = {};
    seen.set(source, objClone);

    for (const key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        objClone[key] = deepClonePreservingFunctions(source[key], seen);
      }
    }

    return objClone;
  }

  /* ==========================================================================
     SECTION 2: PUBLIC API METHODS
     ========================================================================== */

  /**
   * Unwraps `{ unit, position/slot }` deployment wrappers.
   * Returns `obj.unit` if `obj && typeof obj.unit === 'object'`, otherwise returns `obj`.
   *
   * @param {*} obj - Candidate unit entity, definition, or deployment wrapper.
   * @returns {*} Unwrapped unit object or original input.
   */
  function unwrapUnit(obj) {
    if (obj && typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  /**
   * Resolves `instanceId` or `id` across root and `obj.unit`.
   *
   * @param {*} obj - Unit entity, wrapper object, or primitive ID.
   * @returns {string|number|null} Resolved unit identifier, or null if unavailable.
   */
  function getUnitId(obj) {
    if (obj === null || obj === undefined) {
      return null;
    }
    if (typeof obj === 'string' || typeof obj === 'number') {
      return obj;
    }
    if (typeof obj !== 'object') {
      return null;
    }

    const inner = unwrapUnit(obj);
    return obj.instanceId ??
      obj.id ??
      (inner && inner !== obj ? (inner.instanceId ?? inner.id ?? null) : null);
  }

  /**
   * Deep-clones inline ability definitions while preserving all function references
   * (`canCast`, `execute`, `onActivate`, `onUpdate`, `onDeactivate`, `onInterrupt`, `onComplete`, etc.).
   *
   * @param {Object} source - Inline ability map or single ability definition object.
   * @returns {Object} Deep-cloned ability definition structure.
   */
  function cloneAbilityDefinitions(source) {
    if (source === null || typeof source !== 'object') {
      return source;
    }
    return deepClonePreservingFunctions(source, new WeakMap());
  }

  /**
   * Reads current health from `unit.main_stats.health_current` first,
   * falling back to root `unit.health_current` (and wrapped `unit.unit` if present).
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @returns {number} Current health value, or `0` if unavailable.
   */
  function getHealthCurrent(unit) {
    return readHealthField(unit, 'health_current');
  }

  /**
   * Reads maximum health from `unit.main_stats.health_max` first,
   * falling back to root `unit.health_max` (and wrapped `unit.unit` if present).
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @returns {number} Maximum health value, or `0` if unavailable.
   */
  function getHealthMax(unit) {
    return readHealthField(unit, 'health_max');
  }

  /**
   * Evaluates whether a unit is inactive (dead, despawned, breached, reached zone, or <= 0 health).
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @returns {boolean} True if unit is null/undefined, flagged inactive, or has health <= 0.
   */
  function isUnitInactive(unit) {
    if (!unit || typeof unit !== 'object') {
      return true;
    }

    const inner = unwrapUnit(unit);
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone ||
        (unit.stats && (unit.stats.isDead || unit.stats.despawned || unit.stats.breached || unit.stats.hasReachedZone)) ||
        (inner && inner !== unit && (inner.isDead || inner.despawned || inner.breached || inner.hasReachedZone ||
          (inner.stats && (inner.stats.isDead || inner.stats.despawned || inner.stats.breached || inner.stats.hasReachedZone))))) {
      return true;
    }

    const currentHp = getHealthCurrent(unit);
    return !Number.isFinite(currentHp) || currentHp <= 0;
  }

  /**
   * Evaluates whether a unit is currently alive and active in combat.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @returns {boolean} True if unit is active and has current health > 0.
   */
  function isUnitAlive(unit) {
    return !isUnitInactive(unit);
  }

  /**
   * Synchronizes health values across root `health_current` (and optional `health_max`),
   * `unit.main_stats`, `unit.stats`, and wrapped `unit.unit`, updating `isDead = clampedCurrent <= 0`
   * consistently across all nested objects (including resetting `isDead = false` on heal/revive).
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {number} newCurrent - Updated current health value.
   * @param {number} [newMax] - Optional updated maximum health value.
   * @returns {Object|null} Updated unit entity, or null if unit is invalid.
   */
  function syncHealth(unit, newCurrent, newMax) {
    if (!unit || typeof unit !== 'object') {
      return null;
    }

    const inner = unwrapUnit(unit);

    if (typeof newMax === 'number' && Number.isFinite(newMax)) {
      const maxFields = { health_max: Math.max(0, newMax) };
      applyHealthFields(unit, maxFields, true);
      if (inner && inner !== unit) {
        applyHealthFields(inner, maxFields, false);
      }
    } else if (!unit.main_stats || typeof unit.main_stats !== 'object') {
      unit.main_stats = {};
    }

    const effectiveMax = getHealthMax(unit);
    const existingCurrent = getHealthCurrent(unit);
    const rawCurrent = (typeof newCurrent === 'number' && Number.isFinite(newCurrent))
      ? newCurrent
      : (Number.isFinite(existingCurrent) ? existingCurrent : 0);
    const clampedCurrent = effectiveMax > 0
      ? Math.max(0, Math.min(effectiveMax, rawCurrent))
      : Math.max(0, rawCurrent);

    const curFields = {
      health_current: clampedCurrent,
      isDead: clampedCurrent <= 0
    };

    applyHealthFields(unit, curFields, true);
    if (inner && inner !== unit) {
      applyHealthFields(inner, curFields, false);
    }

    return unit;
  }

  /**
   * Synchronizes root properties (`health_max`, `health_current`, `attack_damage`, `attack_speed`,
   * `attack_range`, `attack_target_count`, `attack_target_allowed`, `movespeed`, `baseMovespeed`,
   * `defense`, `tenacity`, `critChance`, `critMultiplier`, `dodgeChance`, `lifesteal`,
   * `siegeMultiplier`, cross-engine combat multipliers/flags, `radius`/`scale`, and `damageBar` state)
   * with `main_stats`, `secondary_stats`, `model_config`, `stats`, and wrapped `unit.unit`.
   *
   * @param {Object} unit - Unit entity instance or wrapper to synchronize.
   * @returns {Object|null} Synchronized unit entity.
   */
  function syncStats(unit) {
    if (!unit || typeof unit !== 'object') {
      return null;
    }

    const inner = unwrapUnit(unit);
    const hasInner = Boolean(inner && inner !== unit);

    const mainStats = (unit.main_stats && typeof unit.main_stats === 'object') ? unit.main_stats : {};
    const secondaryStats = (unit.secondary_stats && typeof unit.secondary_stats === 'object') ? unit.secondary_stats : {};
    const modelConfig = (unit.model_config && typeof unit.model_config === 'object') ? unit.model_config : {};
    const innerModelConfig = (hasInner && inner.model_config && typeof inner.model_config === 'object')
      ? inner.model_config
      : {};

    const nextMain = syncStatGroup(unit, mainStats, MAIN_STAT_SPECS);
    const atkTargetAllowed = (typeof nextMain.attack_target_allowed === 'string' && nextMain.attack_target_allowed) ||
      (typeof unit.attack_target_allowed === 'string' && unit.attack_target_allowed) ||
      'anything';
    unit.attack_target_allowed = atkTargetAllowed;
    nextMain.attack_target_allowed = atkTargetAllowed;

    const nextSecondary = syncStatGroup(unit, secondaryStats, SECONDARY_STAT_SPECS);
    unit.secondary_stats = nextSecondary;

    // Synchronize cross-engine combat modifiers across root and main_stats
    for (let i = 0; i < COMBAT_MODIFIER_SPECS.length; i++) {
      const modKey = COMBAT_MODIFIER_SPECS[i][0];
      const modFallback = COMBAT_MODIFIER_SPECS[i][1];
      const resolvedMod = pickFiniteNumber(nextMain[modKey], unit[modKey], modFallback);
      unit[modKey] = resolvedMod;
      nextMain[modKey] = resolvedMod;
    }
    nextMain.lifesteal = nextSecondary.lifesteal;

    // Synchronize cross-engine status boolean flags across root and main_stats
    for (let i = 0; i < CROSS_ENGINE_BOOL_FLAGS.length; i++) {
      const flagKey = CROSS_ENGINE_BOOL_FLAGS[i];
      const resolvedFlag = Boolean(unit[flagKey] || nextMain[flagKey]);
      unit[flagKey] = resolvedFlag;
      nextMain[flagKey] = resolvedFlag;
    }

    const resolvedShield = pickFiniteNumber(nextMain.shieldAmount, unit.shieldAmount, 0);
    unit.shieldAmount = resolvedShield;
    nextMain.shieldAmount = resolvedShield;

    if (!Object.prototype.hasOwnProperty.call(unit, 'target')) { unit.target = null; }
    if (!Object.prototype.hasOwnProperty.call(unit, 'currentTarget')) { unit.currentTarget = null; }
    if (!Object.prototype.hasOwnProperty.call(unit, 'activeTarget')) { unit.activeTarget = null; }
    nextMain.target = unit.target;
    nextMain.currentTarget = unit.currentTarget;
    nextMain.activeTarget = unit.activeTarget;

    if (typeof unit.facingAngle !== 'number' || !Number.isFinite(unit.facingAngle)) {
      unit.facingAngle = (typeof nextMain.facingAngle === 'number' && Number.isFinite(nextMain.facingAngle))
        ? nextMain.facingAngle
        : (unit.team === 'enemy' ? Math.PI / 2 : -Math.PI / 2);
    }
    nextMain.facingAngle = unit.facingAngle;

    unit.main_stats = nextMain;

    if (unit.stats && typeof unit.stats === 'object') {
      unit.stats.health_max = unit.health_max;
      unit.stats.health_current = unit.health_current;
      unit.stats.attack_damage = unit.attack_damage;
      unit.stats.attack_speed = unit.attack_speed;
      unit.stats.attack_range = unit.attack_range;
      unit.stats.movespeed = unit.movespeed;
      unit.stats.defense = unit.defense;
      unit.stats.isDead = Boolean(unit.isDead);
      unit.stats.isStealthed = unit.isStealthed;
    }

    // Dynamic model scale & radius synchronization across unit, main_stats, stats, and wrapped unit.unit
    const resolvedBaseRadius = pickPositiveFinite(
      modelConfig.radius,
      hasInner ? innerModelConfig.radius : NaN,
      unit.radius,
      hasInner ? inner.radius : NaN
    );
    const baseRadius = Number.isFinite(resolvedBaseRadius) ? resolvedBaseRadius : 45;

    const mcScale = pickPositiveFinite(modelConfig.scale);
    const rootScale = pickPositiveFinite(unit.scale);
    const innerMcScale = hasInner ? pickPositiveFinite(innerModelConfig.scale) : NaN;
    const innerRootScale = hasInner ? pickPositiveFinite(inner.scale) : NaN;
    const prevSyncedScale = pickPositiveFinite(
      unit._syncedModelScale,
      hasInner ? inner._syncedModelScale : NaN
    );

    let modelScale = 1.0;
    if (Number.isFinite(prevSyncedScale)) {
      if (Number.isFinite(mcScale) && mcScale !== prevSyncedScale) {
        modelScale = mcScale;
      } else if (Number.isFinite(rootScale) && rootScale !== prevSyncedScale) {
        modelScale = rootScale;
      } else if (Number.isFinite(innerMcScale) && innerMcScale !== prevSyncedScale) {
        modelScale = innerMcScale;
      } else if (Number.isFinite(innerRootScale) && innerRootScale !== prevSyncedScale) {
        modelScale = innerRootScale;
      } else {
        modelScale = prevSyncedScale;
      }
    } else {
      const initialScale = pickPositiveFinite(mcScale, rootScale, innerMcScale, innerRootScale);
      modelScale = Number.isFinite(initialScale) ? initialScale : 1.0;
    }

    const computedRadius = baseRadius * modelScale;

    unit.radius = computedRadius;
    unit.scale = modelScale;
    unit.model_config = Object.assign({}, modelConfig, {
      radius: baseRadius,
      scale: modelScale
    });
    setNonEnumerableMeta(unit, '_syncedModelScale', modelScale);

    if (Object.prototype.hasOwnProperty.call(nextMain, 'radius') || typeof nextMain.radius === 'number') {
      nextMain.radius = computedRadius;
    }
    if (Object.prototype.hasOwnProperty.call(nextMain, 'scale') || typeof nextMain.scale === 'number') {
      nextMain.scale = modelScale;
    }

    if (unit.stats && typeof unit.stats === 'object') {
      unit.stats.radius = computedRadius;
      unit.stats.scale = modelScale;
      if (unit.stats.model_config && typeof unit.stats.model_config === 'object') {
        unit.stats.model_config.radius = baseRadius;
        unit.stats.model_config.scale = modelScale;
      }
    }

    if (hasInner) {
      inner.radius = computedRadius;
      inner.scale = modelScale;
      inner.model_config = Object.assign({}, innerModelConfig, {
        radius: baseRadius,
        scale: modelScale
      });
      setNonEnumerableMeta(inner, '_syncedModelScale', modelScale);

      if (inner.main_stats && typeof inner.main_stats === 'object') {
        if (Object.prototype.hasOwnProperty.call(inner.main_stats, 'radius') || typeof inner.main_stats.radius === 'number') {
          inner.main_stats.radius = computedRadius;
        }
        if (Object.prototype.hasOwnProperty.call(inner.main_stats, 'scale') || typeof inner.main_stats.scale === 'number') {
          inner.main_stats.scale = modelScale;
        }
      }

      if (inner.stats && typeof inner.stats === 'object') {
        inner.stats.radius = computedRadius;
        inner.stats.scale = modelScale;
        if (inner.stats.model_config && typeof inner.stats.model_config === 'object') {
          inner.stats.model_config.radius = baseRadius;
          inner.stats.model_config.scale = modelScale;
        }
      }
    }

    // Damage bar state synchronization across root unit and wrapped unit.unit
    const candidateDamageBar = unit.damageBar || (hasInner && inner.damageBar) || null;
    const explicitlyCleared = hasInner && (
      (unit.damageBar === null && unit._syncedDamageBar && unit._syncedDamageBar === inner.damageBar) ||
      (inner.damageBar === null && inner._syncedDamageBar && inner._syncedDamageBar === unit.damageBar)
    );
    const activeDamageBar = (!explicitlyCleared && candidateDamageBar && typeof candidateDamageBar === 'object')
      ? candidateDamageBar
      : null;

    if (activeDamageBar) {
      const syncedBarCurrent = pickFiniteNumber(
        activeDamageBar.current,
        unit.damageBarCurrent,
        hasInner ? inner.damageBarCurrent : undefined,
        0
      );
      const syncedBarMax = pickFiniteNumber(
        activeDamageBar.max,
        unit.damageBarMax,
        hasInner ? inner.damageBarMax : undefined,
        0
      );

      unit.damageBar = activeDamageBar;
      unit.damageBarCurrent = syncedBarCurrent;
      unit.damageBarMax = syncedBarMax;
      setNonEnumerableMeta(unit, '_syncedDamageBar', activeDamageBar);
      setNonEnumerableMeta(unit, '_syncedDamageBarCurrent', syncedBarCurrent);
      setNonEnumerableMeta(unit, '_syncedDamageBarMax', syncedBarMax);

      if (hasInner) {
        inner.damageBar = activeDamageBar;
        inner.damageBarCurrent = syncedBarCurrent;
        inner.damageBarMax = syncedBarMax;
        setNonEnumerableMeta(inner, '_syncedDamageBar', activeDamageBar);
        setNonEnumerableMeta(inner, '_syncedDamageBarCurrent', syncedBarCurrent);
        setNonEnumerableMeta(inner, '_syncedDamageBarMax', syncedBarMax);
      }
    } else {
      if (Object.prototype.hasOwnProperty.call(unit, 'damageBar')) {
        unit.damageBar = null;
      }
      setNonEnumerableMeta(unit, '_syncedDamageBar', null);
      if (hasInner) {
        if (Object.prototype.hasOwnProperty.call(inner, 'damageBar')) {
          inner.damageBar = null;
        }
        setNonEnumerableMeta(inner, '_syncedDamageBar', null);
      }

      const hasRootCur = typeof unit.damageBarCurrent === 'number' && Number.isFinite(unit.damageBarCurrent);
      const hasInnerCur = hasInner && typeof inner.damageBarCurrent === 'number' && Number.isFinite(inner.damageBarCurrent);
      if (hasRootCur || hasInnerCur) {
        const prevSyncedCur = pickOptionalFiniteNumber(
          unit._syncedDamageBarCurrent,
          hasInner ? inner._syncedDamageBarCurrent : NaN
        );
        let syncedCur;
        if (Number.isFinite(prevSyncedCur)) {
          if (hasRootCur && unit.damageBarCurrent !== prevSyncedCur) {
            syncedCur = unit.damageBarCurrent;
          } else if (hasInnerCur && inner.damageBarCurrent !== prevSyncedCur) {
            syncedCur = inner.damageBarCurrent;
          } else {
            syncedCur = prevSyncedCur;
          }
        } else {
          syncedCur = hasRootCur ? unit.damageBarCurrent : inner.damageBarCurrent;
        }

        unit.damageBarCurrent = syncedCur;
        setNonEnumerableMeta(unit, '_syncedDamageBarCurrent', syncedCur);
        if (hasInner) {
          inner.damageBarCurrent = syncedCur;
          setNonEnumerableMeta(inner, '_syncedDamageBarCurrent', syncedCur);
        }
      }

      const hasRootMax = typeof unit.damageBarMax === 'number' && Number.isFinite(unit.damageBarMax);
      const hasInnerMax = hasInner && typeof inner.damageBarMax === 'number' && Number.isFinite(inner.damageBarMax);
      if (hasRootMax || hasInnerMax) {
        const prevSyncedMax = pickOptionalFiniteNumber(
          unit._syncedDamageBarMax,
          hasInner ? inner._syncedDamageBarMax : NaN
        );
        let syncedMax;
        if (Number.isFinite(prevSyncedMax)) {
          if (hasRootMax && unit.damageBarMax !== prevSyncedMax) {
            syncedMax = unit.damageBarMax;
          } else if (hasInnerMax && inner.damageBarMax !== prevSyncedMax) {
            syncedMax = inner.damageBarMax;
          } else {
            syncedMax = prevSyncedMax;
          }
        } else {
          syncedMax = hasRootMax ? unit.damageBarMax : inner.damageBarMax;
        }

        unit.damageBarMax = syncedMax;
        setNonEnumerableMeta(unit, '_syncedDamageBarMax', syncedMax);
        if (hasInner) {
          inner.damageBarMax = syncedMax;
          setNonEnumerableMeta(inner, '_syncedDamageBarMax', syncedMax);
        }
      }
    }

    return unit;
  }

  /**
   * Instantiates a standardized combat unit `EntityInstance` from a unit definition
   * or `{ unit, position/slot }` deployment wrapper.
   *
   * Supports both canonical signature `createUnit(unitDefOrWrapper, context = {})`
   * and positional invocation `createUnit(unitDefOrWrapper, team, lane, x, y, context)`.
   *
   * @param {Object} unitDefOrWrapper - Unit template object or `{ unit, position/slot }` wrapper.
   * @param {Object|string} [context={}] - Deployment context (`{ team, side, slot, position, lane, x, y, index, instanceId }`) or team string.
   * @returns {Object} Fully initialized and schema-synchronized `EntityInstance`.
   */
  function createUnit(unitDefOrWrapper, context) {
    let ctx = {};

    // Support both (unitDefOrWrapper, context = {}) and positional (unitDefOrWrapper, team, lane, x, y, extraContext)
    if (typeof context === 'string') {
      const extra = (arguments[5] && typeof arguments[5] === 'object') ? arguments[5] : {};
      ctx = Object.assign({}, extra, {
        team: context,
        lane: arguments[2],
        x: arguments[3],
        y: arguments[4]
      });
    } else if (context && typeof context === 'object') {
      ctx = context;
    }

    const raw = unwrapUnit(unitDefOrWrapper) || {};
    const wrapper = (raw !== unitDefOrWrapper && unitDefOrWrapper && typeof unitDefOrWrapper === 'object')
      ? unitDefOrWrapper
      : null;

    const engineArena = resolveSubsystem('EngineArena', ctx);
    const engineAbilities = resolveSubsystem('EngineAbilities', ctx);

    // 1. Normalize team/side via EngineArena.normalizeTeam
    const rawTeam = ctx.team ||
                    ctx.side ||
                    (wrapper && (wrapper.team || wrapper.side)) ||
                    raw.team ||
                    raw.side ||
                    'user';
    const normalizedTeam = resolveNormalizedTeam(rawTeam, engineArena);

    // 2. Resolve initial { x, y, lane } coordinates via EngineArena
    const defaultArenaWidth = (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
    const arenaWidth = pickFiniteNumber(
      ctx.arenaWidth,
      ctx.arena && ctx.arena.width,
      ctx.simulationState && ctx.simulationState.arenaWidth,
      defaultArenaWidth
    );

    const explicitX = pickOptionalFiniteNumber(
      ctx.x,
      ctx.position && typeof ctx.position === 'object' ? ctx.position.x : undefined,
      wrapper && wrapper.x,
      wrapper && wrapper.position && typeof wrapper.position === 'object' ? wrapper.position.x : undefined,
      raw.x,
      raw.position && typeof raw.position === 'object' ? raw.position.x : undefined
    );

    const explicitY = pickOptionalFiniteNumber(
      ctx.y,
      ctx.position && typeof ctx.position === 'object' ? ctx.position.y : undefined,
      wrapper && wrapper.y,
      wrapper && wrapper.position && typeof wrapper.position === 'object' ? wrapper.position.y : undefined,
      raw.y,
      raw.position && typeof raw.position === 'object' ? raw.position.y : undefined
    );

    const slotHint = ctx.slot ??
      ctx.position ??
      ctx.lane ??
      (wrapper && (wrapper.position ?? wrapper.slot ?? wrapper.lane)) ??
      raw.position ??
      raw.slot ??
      raw.lane ??
      (typeof ctx.index === 'number' ? ctx.index : 0);

    const slotCoords = resolveSlotCoordinates(normalizedTeam, slotHint, engineArena);
    const finalX = Number.isFinite(explicitX) ? explicitX : slotCoords.x;
    const finalY = Number.isFinite(explicitY) ? explicitY : slotCoords.y;

    const explicitLane = ctx.lane ||
                         (wrapper && wrapper.lane) ||
                         raw.lane ||
                         (typeof slotHint === 'string' && slotCoords.lane ? slotCoords.lane : '');
    const finalLane = explicitLane || (finalX < (arenaWidth / 2) ? 'Left Lane' : 'Right Lane');

    // 3. Deep-clone inline ability & projectile definitions while preserving function references
    const rawAbilitySource = raw.ability || raw.abilities || (wrapper && (wrapper.ability || wrapper.abilities)) || null;
    const clonedAbility = (rawAbilitySource && typeof rawAbilitySource === 'object')
      ? cloneAbilityDefinitions(rawAbilitySource)
      : null;

    const rawProjectile = raw.projectile || (wrapper && wrapper.projectile) || null;
    const clonedProjectile = (rawProjectile && typeof rawProjectile === 'object')
      ? cloneAbilityDefinitions(rawProjectile)
      : rawProjectile;

    const rawDamageBar = (raw.damageBar && typeof raw.damageBar === 'object')
      ? cloneAbilityDefinitions(raw.damageBar)
      : ((wrapper && wrapper.damageBar && typeof wrapper.damageBar === 'object')
        ? cloneAbilityDefinitions(wrapper.damageBar)
        : null);
    const initialDamageBarCurrent = pickFiniteNumber(
      rawDamageBar && rawDamageBar.current,
      raw.damageBarCurrent,
      wrapper && wrapper.damageBarCurrent,
      0
    );
    const initialDamageBarMax = pickFiniteNumber(
      rawDamageBar && rawDamageBar.max,
      raw.damageBarMax,
      wrapper && wrapper.damageBarMax,
      0
    );

    // 4. Construct unique instanceId and EntityInstance
    entitySequenceCounter += 1;
    const unitId = raw.id ?? (wrapper && wrapper.id) ?? 'unit';
    const seqIdx = typeof ctx.index === 'number' ? ctx.index : entitySequenceCounter;
    const instanceId = ctx.instanceId ||
      `ent_${normalizedTeam}_${unitId}_${Date.now()}_${Math.floor(Math.random() * 10000)}_${seqIdx}`;

    const initialFacingAngle = pickFiniteNumber(
      ctx.facingAngle,
      wrapper && wrapper.facingAngle,
      raw.facingAngle,
      normalizedTeam === 'enemy' ? Math.PI / 2 : -Math.PI / 2
    );

    const entityInstance = {
      instanceId: instanceId,
      id: unitId,
      name: raw.name ?? 'Combatant',
      icon: raw.icon ?? '⚔️',
      role: raw.role ?? 'bruiser',
      description: raw.description ?? '',

      team: normalizedTeam,
      side: normalizedTeam,
      lane: finalLane,
      x: finalX,
      y: finalY,
      vx: 0,
      vy: 0,
      facingAngle: initialFacingAngle,

      // Cross-engine target lock references
      target: null,
      currentTarget: null,
      activeTarget: null,

      // Root stat seeds (synchronized with main_stats, secondary_stats, and model_config below)
      health_max: raw.health_max,
      health_current: raw.health_current,
      attack_damage: raw.attack_damage,
      attack_speed: raw.attack_speed,
      attack_range: raw.attack_range,
      attack_target_count: raw.attack_target_count,
      attack_target_allowed: raw.attack_target_allowed,
      movespeed: raw.movespeed,
      baseMovespeed: raw.baseMovespeed,
      defense: raw.defense,

      tenacity: raw.tenacity,
      critChance: raw.critChance,
      critMultiplier: raw.critMultiplier,
      dodgeChance: raw.dodgeChance,
      lifesteal: raw.lifesteal,
      siegeMultiplier: raw.siegeMultiplier,

      // Cross-engine combat multipliers (synchronized with main_stats below)
      movespeedMult: raw.movespeedMult,
      attack_speedMult: raw.attack_speedMult,
      damageOutputMult: raw.damageOutputMult,
      damageTakenMult: raw.damageTakenMult,
      defenseMult: raw.defenseMult,
      armorMult: raw.armorMult,
      bonusArmor: raw.bonusArmor,
      healPowerMult: raw.healPowerMult,
      healReceivedMult: raw.healReceivedMult,

      radius: raw.radius,
      scale: raw.scale,

      main_stats: raw.main_stats,
      secondary_stats: raw.secondary_stats,
      model_config: raw.model_config,

      // Damage bar state (populated by passives/transformations such as Draconic Awakening)
      damageBar: rawDamageBar,
      damageBarCurrent: initialDamageBarCurrent,
      damageBarMax: initialDamageBarMax,

      // Projectile, Ability & Passive runtime structures
      projectile: clonedProjectile,
      ability: clonedAbility,
      abilityState: {},
      passiveState: {},

      // Frame combat & animation timers
      attackCooldown: 0,
      damageFlashTimer: 0,
      jitterTimer: 0,
      jitterDuration: 0.15,

      // Boolean vitality, CC & combat flags (synchronized with main_stats below)
      isDead: false,
      despawned: false,
      breached: false,
      hasReachedZone: false,
      isCasting: false,
      isChanneling: false,
      stealth: Boolean(raw.stealth || raw.isStealthed),
      isStealthed: Boolean(raw.isStealthed || raw.stealth),
      isUndying: Boolean(raw.isUndying),
      isRooted: Boolean(raw.isRooted),
      isBlinded: Boolean(raw.isBlinded || raw.isBlind),
      isBlind: Boolean(raw.isBlind || raw.isBlinded),
      isCharmed: Boolean(raw.isCharmed),
      isFeared: Boolean(raw.isFeared),
      isAsleep: Boolean(raw.isAsleep || raw.isSleeping || raw.isSlept),
      isSleeping: Boolean(raw.isSleeping || raw.isAsleep || raw.isSlept),
      isSlept: Boolean(raw.isSlept || raw.isAsleep || raw.isSleeping),
      isSlowed: Boolean(raw.isSlowed),
      isGlacialSlow: Boolean(raw.isGlacialSlow),
      isStunned: Boolean(raw.isStunned),
      isFrozen: Boolean(raw.isFrozen),
      isSilenced: Boolean(raw.isSilenced),
      isDisarmed: Boolean(raw.isDisarmed),
      isTaunting: Boolean(raw.isTaunting || raw.isTaunt),
      isTaunt: Boolean(raw.isTaunt || raw.isTaunting),
      isShielded: Boolean(raw.isShielded),
      shieldAmount: pickFiniteNumber(raw.shieldAmount, 0),

      // Composite action restriction & forced displacement fields
      isIncapacitated: false,
      isHardCC: false,
      isControlRestricted: false,
      isMoveRestricted: false,
      isAttackRestricted: false,
      isCastRestricted: false,
      forcedMoveTarget: null,
      forcedMoveDirection: null,
      forcedPull: null,

      showHealthBar: raw.showHealthBar !== undefined ? Boolean(raw.showHealthBar) : true,
      hasShadow: raw.hasShadow !== undefined ? Boolean(raw.hasShadow) : true,

      statusEffects: []
    };

    // 5. Synchronize root stats with main_stats, secondary_stats, model_config, and damageBar
    syncStats(entityInstance);

    // 6. Initialize abilityState via EngineAbilities.initAbilityState(unit) with safe fallback
    if (engineAbilities && typeof engineAbilities.initAbilityState === 'function') {
      const initialized = engineAbilities.initAbilityState(entityInstance);
      entityInstance.abilityState = (initialized && typeof initialized === 'object')
        ? initialized
        : initFallbackAbilityState(entityInstance);
    } else {
      entityInstance.abilityState = initFallbackAbilityState(entityInstance);
    }

    return entityInstance;
  }

  /* ==========================================================================
     SECTION 3: PUBLIC MODULE EXPORT
     ========================================================================== */

  const EngineUnit = {
    unwrapUnit: unwrapUnit,
    getUnitId: getUnitId,
    cloneAbilityDefinitions: cloneAbilityDefinitions,
    isUnitAlive: isUnitAlive,
    isUnitInactive: isUnitInactive,
    getHealthCurrent: getHealthCurrent,
    getHealthMax: getHealthMax,
    syncHealth: syncHealth,
    syncStats: syncStats,
    createUnit: createUnit
  };

  return EngineUnit;
}));