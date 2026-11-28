/**
 * system_history.js - Centralized Match History, Round Timing & Unit Hydration Module (SystemHistory)
 *
 * Reusable Universal Module Definition (UMD) module consolidating round timing state,
 * idempotent match history recording, in-place unit hydration (preserving executable
 * ability functions), and serialized console logging across battle stages and results.
 *
 * @module SystemHistory
 */

// ============================================================================
// 1. MODULE ENCAPSULATION & UMD WRAPPER
// ============================================================================
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    // AMD environment registration
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // Node / CommonJS module export
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.SystemHistory = exports;
  } else {
    // Browser global export across self, globalThis, and this
    root.SystemHistory = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  // ============================================================================
  // 2. PRIVATE MODULE STATE
  // ============================================================================

  /** @type {string|null} Clock time string captured when a battle round starts */
  let battleStartTime = null;

  /** @type {boolean} Idempotency guard flag preventing duplicate match history records per round */
  let hasRecordedRoundHistory = false;

  // ============================================================================
  // 3. PRIVATE SYSTEM DEPENDENCY RESOLVERS
  // ============================================================================

  /**
   * Resolves the global `SystemGameData` singleton across browser, worker, and Node contexts.
   *
   * @returns {Object|null} Resolved `SystemGameData` instance or null if unavailable.
   */
  function resolveSystemGameData() {
    if (root && root.SystemGameData) return root.SystemGameData;
    if (typeof window !== 'undefined' && window.SystemGameData) return window.SystemGameData;
    if (typeof globalThis !== 'undefined' && globalThis.SystemGameData) return globalThis.SystemGameData;
    if (typeof self !== 'undefined' && self.SystemGameData) return self.SystemGameData;
    return null;
  }

  /**
   * Resolves the global `SystemUnitRegistry` singleton across browser, worker, and Node contexts.
   *
   * @returns {Object|null} Resolved `SystemUnitRegistry` instance or null if unavailable.
   */
  function resolveSystemUnitRegistry() {
    if (root && root.SystemUnitRegistry) return root.SystemUnitRegistry;
    if (typeof window !== 'undefined' && window.SystemUnitRegistry) return window.SystemUnitRegistry;
    if (typeof globalThis !== 'undefined' && globalThis.SystemUnitRegistry) return globalThis.SystemUnitRegistry;
    if (typeof self !== 'undefined' && self.SystemUnitRegistry) return self.SystemUnitRegistry;
    return null;
  }

  // ============================================================================
  // 4. ROUND TRACKING & TIMING METHODS
  // ============================================================================

  /**
   * Resets round timing and idempotency state for a new battle round.
   *
   * @returns {void}
   */
  function resetRoundTracking() {
    battleStartTime = null;
    hasRecordedRoundHistory = false;
  }

  /**
   * Captures `new Date().toLocaleTimeString()` into `battleStartTime`.
   * When `overwrite` is false, only sets `battleStartTime` if `!battleStartTime`.
   * When `overwrite` is true, always overwrites `battleStartTime`.
   *
   * @param {boolean} [overwrite=false] - Whether to overwrite an existing captured timestamp.
   * @returns {string} The active `battleStartTime` string.
   */
  function captureBattleStartTime(overwrite = false) {
    if (overwrite || !battleStartTime) {
      battleStartTime = new Date().toLocaleTimeString();
    }
    return battleStartTime;
  }

  /**
   * Returns the currently captured battle start time string.
   *
   * @returns {string|null} Current `battleStartTime` or null if not yet captured.
   */
  function getBattleStartTime() {
    return battleStartTime;
  }

  /**
   * Returns whether match history has already been recorded for the active round.
   *
   * @returns {boolean} Current `hasRecordedRoundHistory` flag.
   */
  function hasRecordedCurrentRound() {
    return hasRecordedRoundHistory;
  }

  // ============================================================================
  // 5. UNIT HYDRATION HELPERS (PRESERVING EXECUTABLE FUNCTIONS)
  // ============================================================================

  /**
   * Checks whether a value is a plain object (excluding null, arrays, dates, regexes, and functions).
   *
   * @param {*} value - Value to inspect.
   * @returns {boolean} True if value is a plain object.
   */
  function isPlainObject(value) {
    if (value === null || typeof value !== 'object') return false;
    if (Array.isArray(value) || value instanceof Date || value instanceof RegExp) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  /**
   * Deep-clones plain objects, arrays, Dates, and RegExps while preserving function references
   * intact (such as `canCast` and `execute` on ability definitions) without JSON serialization.
   *
   * @param {*} value - Value to deep-clone.
   * @param {WeakMap} [seen] - Cycle guard map.
   * @returns {*} Deep-cloned value with function references intact.
   */
  function clonePreservingFunctions(value, seen) {
    if (value === null || typeof value !== 'object') {
      return value;
    }

    if (value instanceof Date) {
      return new Date(value.getTime());
    }

    if (value instanceof RegExp) {
      return new RegExp(value.source, value.flags);
    }

    const tracker = seen || new WeakMap();
    if (tracker.has(value)) {
      return tracker.get(value);
    }

    if (Array.isArray(value)) {
      const arrCopy = [];
      tracker.set(value, arrCopy);
      for (let i = 0; i < value.length; i++) {
        arrCopy[i] = clonePreservingFunctions(value[i], tracker);
      }
      return arrCopy;
    }

    const objCopy = {};
    tracker.set(value, objCopy);
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      objCopy[key] = clonePreservingFunctions(value[key], tracker);
    }
    return objCopy;
  }

  /**
   * Recursively merges two plain objects while preserving function references and
   * deep-cloning nested structures.
   *
   * @param {Object} baseObj - Base plain object providing default properties.
   * @param {Object} overrideObj - Override plain object providing runtime updates.
   * @returns {Object} Deeply merged plain object.
   */
  function deepMergePlainObjects(baseObj, overrideObj) {
    const result = isPlainObject(baseObj) ? clonePreservingFunctions(baseObj) : {};
    if (!isPlainObject(overrideObj)) {
      return result;
    }

    const keys = Object.keys(overrideObj);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const overrideVal = overrideObj[key];
      if (overrideVal === undefined) continue;

      const baseVal = result[key];
      if (isPlainObject(baseVal) && isPlainObject(overrideVal)) {
        result[key] = deepMergePlainObjects(baseVal, overrideVal);
      } else {
        result[key] = clonePreservingFunctions(overrideVal);
      }
    }

    return result;
  }

  /**
   * Checks whether an object represents an ability definition rather than a unit definition.
   *
   * @param {Object} obj - Object to inspect.
   * @returns {boolean} True if object exhibits ability-specific properties without unit markers.
   */
  function isAbilityObject(obj) {
    if (!isPlainObject(obj)) return false;
    if (isPlainObject(obj.main_stats) || typeof obj.role === 'string' || typeof obj.icon === 'string') {
      return false;
    }
    return (
      typeof obj.ability_name === 'string' ||
      typeof obj.ability_description === 'string' ||
      isPlainObject(obj.statusParams) ||
      typeof obj.castRange === 'number' ||
      typeof obj.sameLaneOnly === 'boolean' ||
      typeof obj.canCast === 'function' ||
      typeof obj.execute === 'function'
    );
  }

  /**
   * Resolves a canonical unit definition from `SystemUnitRegistry` for a partial unit object.
   *
   * @param {Object} obj - Candidate partial unit object.
   * @param {Object} registry - `SystemUnitRegistry` instance.
   * @returns {Object|null} Canonical unit definition, or null if not matched.
   */
  function lookupCanonicalUnit(obj, registry) {
    if (!isPlainObject(obj) || isAbilityObject(obj)) return null;

    if (obj.id !== undefined && obj.id !== null && obj.id !== '') {
      const exists = typeof registry.hasUnit === 'function'
        ? registry.hasUnit(obj.id)
        : Boolean(registry.getUnit(obj.id));
      return exists ? registry.getUnit(obj.id) : null;
    }

    if (typeof obj.name === 'string' && obj.name.trim() !== '' && typeof registry.getAllUnits === 'function') {
      const allUnits = registry.getAllUnits();
      if (Array.isArray(allUnits)) {
        const targetName = obj.name.trim();
        const targetNameLower = targetName.toLowerCase();

        // Check for an exact case-sensitive match first
        for (let i = 0; i < allUnits.length; i++) {
          const candidate = allUnits[i];
          if (candidate && typeof candidate.name === 'string' && candidate.name === targetName) {
            return candidate;
          }
        }

        // Fall back to case-insensitive match
        for (let i = 0; i < allUnits.length; i++) {
          const candidate = allUnits[i];
          if (candidate && typeof candidate.name === 'string' && candidate.name.toLowerCase() === targetNameLower) {
            return candidate;
          }
        }
      }
    }

    return null;
  }

  /**
   * Hydrates a unit or wrapper object in place with canonical configuration fields and
   * `ability` definitions (including `canCast` and `execute`) while keeping runtime overrides.
   *
   * @param {Object} targetObj - Unit or wrapper object to mutate in place.
   * @param {Object} canonicalUnit - Canonical unit definition from `SystemUnitRegistry`.
   * @param {Object} [nestedUnitObj] - Optional nested unit object inside a wrapper.
   * @returns {void}
   */
  function hydrateUnitObjectInPlace(targetObj, canonicalUnit, nestedUnitObj) {
    const baseUnit = clonePreservingFunctions(canonicalUnit);
    if (!isPlainObject(baseUnit) || !isPlainObject(targetObj)) return;

    const nested = isPlainObject(nestedUnitObj) ? nestedUnitObj : null;
    const baseKeys = Object.keys(baseUnit);

    for (let i = 0; i < baseKeys.length; i++) {
      const key = baseKeys[i];
      if (key === 'projectile' || key === 'main_stats' || key === 'ability') continue;

      if (targetObj[key] === undefined || targetObj[key] === null || targetObj[key] === '') {
        if (nested && nested[key] !== undefined && nested[key] !== null && nested[key] !== '') {
          targetObj[key] = clonePreservingFunctions(nested[key]);
        } else {
          targetObj[key] = baseUnit[key];
        }
      }
    }

    // Hydrate projectile configuration (deep-merging when canonical and runtime projectiles are plain objects)
    if (isPlainObject(baseUnit.projectile)) {
      let mergedProjectile = baseUnit.projectile;
      let hasRuntimePlainProjectile = false;

      if (nested && isPlainObject(nested.projectile)) {
        mergedProjectile = deepMergePlainObjects(mergedProjectile, nested.projectile);
        hasRuntimePlainProjectile = true;
      }
      if (isPlainObject(targetObj.projectile)) {
        mergedProjectile = deepMergePlainObjects(mergedProjectile, targetObj.projectile);
        hasRuntimePlainProjectile = true;
      }

      if (hasRuntimePlainProjectile) {
        targetObj.projectile = mergedProjectile;
      } else if (targetObj.projectile === undefined || targetObj.projectile === null || targetObj.projectile === '') {
        if (nested && nested.projectile !== undefined && nested.projectile !== null && nested.projectile !== '') {
          targetObj.projectile = clonePreservingFunctions(nested.projectile);
        } else {
          targetObj.projectile = baseUnit.projectile;
        }
      }
    } else if (baseUnit.projectile !== undefined) {
      if (targetObj.projectile === undefined || targetObj.projectile === null || targetObj.projectile === '') {
        if (nested && nested.projectile !== undefined && nested.projectile !== null && nested.projectile !== '') {
          targetObj.projectile = clonePreservingFunctions(nested.projectile);
        } else {
          targetObj.projectile = baseUnit.projectile;
        }
      }
    }

    // Deep-merge main_stats while preserving runtime stat overrides
    let mergedStats = isPlainObject(baseUnit.main_stats) ? baseUnit.main_stats : {};
    if (nested && isPlainObject(nested.main_stats)) {
      mergedStats = deepMergePlainObjects(mergedStats, nested.main_stats);
    }
    if (isPlainObject(targetObj.main_stats)) {
      mergedStats = deepMergePlainObjects(mergedStats, targetObj.main_stats);
    }
    targetObj.main_stats = mergedStats;

    // Hydrate ability definitions and ensure executable functions (`canCast`, `execute`) remain intact
    const baseAbilities = isPlainObject(baseUnit.ability) ? baseUnit.ability : {};
    const nestedAbilities = (nested && isPlainObject(nested.ability)) ? nested.ability : {};
    const targetAbilities = isPlainObject(targetObj.ability) ? targetObj.ability : {};

    const abilityKeys = Object.keys(Object.assign({}, nestedAbilities, targetAbilities));
    for (let i = 0; i < abilityKeys.length; i++) {
      const abKey = abilityKeys[i];
      const baseAb = baseAbilities[abKey];
      const nestedAb = Object.prototype.hasOwnProperty.call(nestedAbilities, abKey)
        ? nestedAbilities[abKey]
        : undefined;
      const targetAb = Object.prototype.hasOwnProperty.call(targetAbilities, abKey)
        ? targetAbilities[abKey]
        : undefined;

      if (isPlainObject(baseAb)) {
        let mergedAb = baseAb;
        let mergedAny = false;

        if (isPlainObject(nestedAb)) {
          mergedAb = deepMergePlainObjects(mergedAb, nestedAb);
          mergedAny = true;
        }
        if (isPlainObject(targetAb)) {
          mergedAb = deepMergePlainObjects(mergedAb, targetAb);
          mergedAny = true;
        }

        if (mergedAny) {
          const basePropKeys = Object.keys(baseAb);
          for (let j = 0; j < basePropKeys.length; j++) {
            const propKey = basePropKeys[j];
            if (typeof baseAb[propKey] === 'function' && typeof mergedAb[propKey] !== 'function') {
              mergedAb[propKey] = baseAb[propKey];
            }
          }
          baseAbilities[abKey] = mergedAb;
        } else if (targetAb !== undefined) {
          baseAbilities[abKey] = clonePreservingFunctions(targetAb);
        } else if (nestedAb !== undefined) {
          baseAbilities[abKey] = clonePreservingFunctions(nestedAb);
        }
      } else {
        let customAb;
        if (isPlainObject(nestedAb) && isPlainObject(targetAb)) {
          customAb = deepMergePlainObjects(nestedAb, targetAb);
        } else if (targetAb !== undefined) {
          customAb = clonePreservingFunctions(targetAb);
        } else if (nestedAb !== undefined) {
          customAb = clonePreservingFunctions(nestedAb);
        }

        if (customAb !== undefined) {
          baseAbilities[abKey] = customAb;
        }
      }
    }

    targetObj.ability = baseAbilities;
  }

  /**
   * Primary recursive hydrator for `battle_data.match_history`. Traverses match history
   * nodes in place and hydrates unit IDs, wrapper objects (`unit` / `unitId`), and
   * partial or serialized unit objects with canonical definitions from `SystemUnitRegistry`
   * while preserving runtime overrides and executable ability functions.
   *
   * @param {*} node - Current node in `match_history`.
   * @param {Object} registry - Resolved `SystemUnitRegistry` instance.
   * @param {WeakSet} [visited] - Cycle guard set.
   * @returns {void}
   */
  function hydrateMatchHistoryNode(node, registry, visited) {
    if (node === null || typeof node !== 'object') return;

    const seen = visited || new WeakSet();
    if (seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        if ((typeof item === 'string' && item !== '') || typeof item === 'number') {
          const canonical = registry.getUnit(item);
          if (canonical) {
            node[i] = clonePreservingFunctions(canonical);
          }
        } else if (item !== null && typeof item === 'object') {
          hydrateMatchHistoryNode(item, registry, seen);
        }
      }
      return;
    }

    if (!isPlainObject(node)) return;

    // Wrapper object with `unit` or `unitId`
    const hasUnit = node.unit !== undefined && node.unit !== null && node.unit !== '';
    const hasUnitId = node.unitId !== undefined && node.unitId !== null && node.unitId !== '';
    if (hasUnit || hasUnitId) {
      const ref = hasUnit ? node.unit : node.unitId;
      let canonical = null;
      let nestedObj = null;

      if (typeof ref === 'string' || typeof ref === 'number') {
        canonical = registry.getUnit(ref);
      } else if (isPlainObject(ref)) {
        canonical = lookupCanonicalUnit(ref, registry);
        nestedObj = ref;
      }

      if (canonical) {
        hydrateUnitObjectInPlace(node, canonical, nestedObj);
        return;
      }
    }

    // Partial or serialized unit object
    const canonicalFromObj = lookupCanonicalUnit(node, registry);
    if (canonicalFromObj) {
      hydrateUnitObjectInPlace(node, canonicalFromObj, null);
      return;
    }

    // Recurse into nested match/round properties
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const child = node[key];

      if (((typeof child === 'string' && child !== '') || typeof child === 'number') &&
          (key.endsWith('_unit') || key.endsWith('Unit'))) {
        const canonical = registry.getUnit(child);
        if (canonical) {
          node[key] = clonePreservingFunctions(canonical);
          continue;
        }
      }

      if (child !== null && typeof child === 'object') {
        hydrateMatchHistoryNode(child, registry, seen);
      }
    }
  }

  // ============================================================================
  // 6. MATCH HISTORY RECORDING, HYDRATION & ACCESSOR METHODS
  // ============================================================================

  /**
   * Records a complete, deep-cloned match history snapshot for the concluded battle round
   * into `SystemGameData` (`battle_data.match_history`). Guaranteed idempotent per round.
   *
   * @param {Object} [roundContext] - Optional life overrides for winner evaluation.
   * @param {number} [roundContext.userLife] - Optional user life override.
   * @param {number} [roundContext.enemyLife] - Optional enemy life override.
   * @returns {boolean} True if a new history record was persisted; false if already recorded or `SystemGameData` is unavailable.
   */
  function saveMatchHistory(roundContext) {
    if (hasRecordedRoundHistory) return false;

    const sysGD = resolveSystemGameData();
    if (!sysGD) return false;

    const battleData = (typeof sysGD.get === 'function' ? sysGD.get('battle_data') : null) ||
      (sysGD.rawState && sysGD.rawState.battle_data ? sysGD.rawState.battle_data : {});
    const userData = (typeof sysGD.get === 'function' ? sysGD.get('user_data') : null) ||
      (sysGD.rawState && sysGD.rawState.user_data ? sysGD.rawState.user_data : {});
    const enemyData = (typeof sysGD.get === 'function' ? sysGD.get('enemy_data') : null) ||
      (sysGD.rawState && sysGD.rawState.enemy_data ? sysGD.rawState.enemy_data : {});

    const ctx = (roundContext && typeof roundContext === 'object') ? roundContext : {};
    const roundCount = typeof battleData.round_count === 'number' ? battleData.round_count : 0;

    const currentUserLife = typeof ctx.userLife === 'number'
      ? ctx.userLife
      : (typeof userData.current_life === 'number' ? userData.current_life : 0);
    const currentEnemyLife = typeof ctx.enemyLife === 'number'
      ? ctx.enemyLife
      : (typeof enemyData.current_life === 'number' ? enemyData.current_life : 0);

    let roundWinner = "draw";
    if (currentUserLife <= 0 && currentEnemyLife <= 0) {
      roundWinner = "draw";
    } else if (currentEnemyLife <= 0 && currentUserLife > 0) {
      roundWinner = "user";
    } else if (currentUserLife <= 0 && currentEnemyLife > 0) {
      roundWinner = "enemy";
    } else {
      roundWinner = currentUserLife > currentEnemyLife
        ? "user"
        : (currentEnemyLife > currentUserLife ? "enemy" : "draw");
    }

    const startTime = battleStartTime || new Date().toLocaleTimeString();
    const endTime = new Date().toLocaleTimeString();

    const userDeployedUnits = Array.isArray(userData.deployed_units)
      ? clonePreservingFunctions(userData.deployed_units)
      : [];
    const userHandUnits = Array.isArray(userData.hand_units)
      ? clonePreservingFunctions(userData.hand_units)
      : [];
    const enemyDeployedUnits = Array.isArray(enemyData.deployed_units)
      ? clonePreservingFunctions(enemyData.deployed_units)
      : [];
    const enemyHandUnits = Array.isArray(enemyData.hand_units)
      ? clonePreservingFunctions(enemyData.hand_units)
      : [];

    const historyEntry = {
      round_count: roundCount,
      winner: roundWinner,
      start_time: startTime,
      end_time: endTime,
      user_data: {
        deployed_units: userDeployedUnits,
        hand_units: userHandUnits
      },
      enemy_data: {
        deployed_units: enemyDeployedUnits,
        hand_units: enemyHandUnits
      }
    };

    const existingHistory = Array.isArray(battleData.match_history)
      ? clonePreservingFunctions(battleData.match_history)
      : [];
    const updatedHistory = existingHistory.concat([historyEntry]);

    if (typeof sysGD.updateBattleData === 'function') {
      sysGD.updateBattleData({ match_history: updatedHistory });
    } else if (sysGD.rawState && sysGD.rawState.battle_data) {
      sysGD.rawState.battle_data.match_history = updatedHistory;
    }

    hasRecordedRoundHistory = true;
    return true;
  }

  /**
   * Hydrates all unit entries inside `SystemGameData`'s `battle_data.match_history` using
   * `SystemUnitRegistry` (or an explicit override) while keeping executable ability methods intact.
   *
   * @param {Object} [unitRegistryOverride] - Optional `SystemUnitRegistry` instance override.
   * @returns {Array<Object>} The live `match_history` array (or `[]` if unavailable).
   */
  function hydrateMatchHistory(unitRegistryOverride) {
    const gameData = resolveSystemGameData();
    if (!gameData) return [];

    const unitRegistry = unitRegistryOverride || resolveSystemUnitRegistry();

    if (
      gameData.rawState &&
      gameData.rawState.battle_data &&
      Array.isArray(gameData.rawState.battle_data.match_history)
    ) {
      const matchHistory = gameData.rawState.battle_data.match_history;
      if (unitRegistry && typeof unitRegistry.getUnit === 'function') {
        hydrateMatchHistoryNode(matchHistory, unitRegistry);
      }
      return matchHistory;
    }

    return [];
  }

  /**
   * Hydrates `battle_data.match_history` in place, logs its serialized JSON representation
   * to the console, and returns the live `match_history` array.
   *
   * @param {Object} [unitRegistryOverride] - Optional `SystemUnitRegistry` instance override.
   * @returns {Array<Object>} The live `match_history` array (or `[]` if unavailable).
   */
  function logHydratedMatchHistory(unitRegistryOverride) {
    const hydratedHistory = hydrateMatchHistory(unitRegistryOverride);
    const gameData = resolveSystemGameData();

    const matchHistory = (gameData && gameData.rawState && gameData.rawState.battle_data && Array.isArray(gameData.rawState.battle_data.match_history))
      ? gameData.rawState.battle_data.match_history
      : hydratedHistory;

    console.log(JSON.stringify(matchHistory));
    return matchHistory;
  }

  /**
   * Retrieves the current `battle_data.match_history` array from `SystemGameData`.
   *
   * @returns {Array<Object>} Current `match_history` array or `[]` if unavailable.
   */
  function getHistory() {
    const sysGD = resolveSystemGameData();
    if (!sysGD) return [];

    if (sysGD.rawState && sysGD.rawState.battle_data && Array.isArray(sysGD.rawState.battle_data.match_history)) {
      return sysGD.rawState.battle_data.match_history;
    }

    const battleData = typeof sysGD.get === 'function' ? sysGD.get('battle_data') : null;
    if (battleData && Array.isArray(battleData.match_history)) {
      return battleData.match_history;
    }

    return [];
  }

  /**
   * Clears `battle_data.match_history` to `[]` in `SystemGameData` and resets round tracking state.
   *
   * @returns {Array} Empty array `[]`.
   */
  function clearHistory() {
    const sysGD = resolveSystemGameData();
    if (sysGD) {
      if (typeof sysGD.updateBattleData === 'function') {
        sysGD.updateBattleData({ match_history: [] });
      } else if (sysGD.rawState && sysGD.rawState.battle_data) {
        sysGD.rawState.battle_data.match_history = [];
      }
    }
    resetRoundTracking();
    return [];
  }

  // ============================================================================
  // 7. PUBLIC API EXPORT
  // ============================================================================
  return {
    resetRoundTracking: resetRoundTracking,
    captureBattleStartTime: captureBattleStartTime,
    getBattleStartTime: getBattleStartTime,
    hasRecordedCurrentRound: hasRecordedCurrentRound,
    saveMatchHistory: saveMatchHistory,
    hydrateMatchHistory: hydrateMatchHistory,
    logHydratedMatchHistory: logHydratedMatchHistory,
    getHistory: getHistory,
    clearHistory: clearHistory
  };
}));