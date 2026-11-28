/**
 * =============================================================================
 * enemy_ai_utils.js - Shared Tactical Constants, Resolvers & Normalization Utils
 * =============================================================================
 *
 * Standalone Universal Module Definition (UMD) shared utility module for
 * game. Centralizes immutable tactical constants, read-only dataset/state
 * resolvers (merging and hydrating split `enemy_ai_data_001_020.js` and
 * `enemy_ai_data_021_040.js` datasets from compact v2 tuples or canonical v2
 * objects), unit/slot/lane/role normalizers, `ai_data` (v2) & unit stat
 * accessors, combinatorics/cloning helpers, and match-history entry/time
 * parsers used across `enemy_ai_brain.js` and `enemy_ai_helper.js`.
 */

(function (root, factory) {
  const exports = factory(root);

  if (typeof define === 'function' && define.amd) {
    // AMD Module Registration
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS / Node.js Registration
    module.exports = exports;
    if (typeof globalThis !== 'undefined') {
      globalThis.EnemyAIUtils = exports;
    }
  } else {
    // Browser Global Scope Registration
    if (root) root.EnemyAIUtils = exports;
    if (typeof globalThis !== 'undefined') globalThis.EnemyAIUtils = exports;
    if (typeof window !== 'undefined') window.EnemyAIUtils = exports;
    if (typeof self !== 'undefined') self.EnemyAIUtils = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this)), function (root) {
  'use strict';

  // ===========================================================================
  // 1. SHARED CONSTANTS (FROZEN / IMMUTABLE)
  // ===========================================================================

  const VALID_SLOTS = Object.freeze([
    'left-front',
    'left-back',
    'right-front',
    'right-back'
  ]);

  const SLOT_PRIORITY = Object.freeze({
    'left-front': 0,
    'left-back': 1,
    'right-front': 2,
    'right-back': 3
  });

  const CANONICAL_ROLES = Object.freeze([
    'tank',
    'bruiser',
    'artillery',
    'summoner'
  ]);

  const DEFAULT_NEUTRAL_SCORE = 50;
  const MAX_HISTORY_SCORE_ADJUSTMENT = 24;

  const FRONTLINE_ROLES = new Set([
    'tank',
    'defender',
    'bruiser',
    'fighter',
    'melee',
    'warrior',
    'vanguard'
  ]);

  const BACKLINE_ROLES = new Set([
    'artillery',
    'summoner',
    'ranged',
    'burst',
    'ranger',
    'mage',
    'marksman',
    'support',
    'healer'
  ]);

  const AOE_CHAIN_HAZARD_TAGS = new Set([
    'chain_bounce',
    'aoe_hazard',
    'aoe_spread',
    'magic_aoe',
    'line_aoe'
  ]);

  const PROTECTIVE_AURA_TAGS = new Set([
    'damage_reduction_aura',
    'armor_aura',
    'defense_aura'
  ]);

  const BACKLINE_DIVE_TAGS = new Set([
    'teleport_dive',
    'backline_assassin'
  ]);

  const MATCHUP_METRIC_INDEX = Object.freeze({
    against_solo: 0,
    as_solo: 1,
    against_pair: 2,
    as_pair: 3,
    against_2v1: 4
  });

  /**
   * WeakMap cache storing hydrated canonical v2 datasets keyed by source dataset
   * object reference so compact datasets are hydrated once in O(1) without
   * mutating or adding keys to the source object.
   * @type {WeakMap<Object, Object>}
   */
  const hydratedDatasetCache = new WeakMap();

  // ===========================================================================
  // 2. GENERAL MATH, CLONING & COMBINATORICS UTILITIES
  // ===========================================================================

  /**
   * Clamps a numeric value within `[min, max]`, returning `min` if `!Number.isFinite(val)`.
   * @param {number} val
   * @param {number} min
   * @param {number} max
   * @returns {number}
   */
  function clamp(val, min, max) {
    if (!Number.isFinite(val)) return min;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  /**
   * Deep-clones a hydrated unit object while preserving ability functions, Date/RegExp
   * instances, nested arrays/objects, and handling circular references via `WeakMap`.
   * @param {*} value
   * @param {WeakMap} [seen]
   * @returns {*}
   */
  function deepCloneUnit(value, seen) {
    if (value === null || typeof value !== 'object') {
      return value;
    }

    const refs = seen || new WeakMap();
    if (refs.has(value)) {
      return refs.get(value);
    }

    if (value instanceof Date) {
      return new Date(value.getTime());
    }

    if (value instanceof RegExp) {
      return new RegExp(value.source, value.flags);
    }

    if (Array.isArray(value)) {
      const arrCopy = new Array(value.length);
      refs.set(value, arrCopy);
      for (let i = 0; i < value.length; i++) {
        arrCopy[i] = deepCloneUnit(value[i], refs);
      }
      return arrCopy;
    }

    const objCopy = {};
    refs.set(value, objCopy);
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      objCopy[key] = deepCloneUnit(value[key], refs);
    }
    return objCopy;
  }

  /**
   * Generates all combinations of size `k` from `items`.
   * @param {Array<*>} items
   * @param {number} k
   * @returns {Array<Array<*>>}
   */
  function combinations(items, k) {
    const result = [];
    if (k === 0) return [[]];
    if (k > items.length) return result;

    function backtrack(start, current) {
      if (current.length === k) {
        result.push(current.slice());
        return;
      }
      for (let i = start; i <= items.length - (k - current.length); i++) {
        current.push(items[i]);
        backtrack(i + 1, current);
        current.pop();
      }
    }

    backtrack(0, []);
    return result;
  }

  /**
   * Generates all permutations of `items`.
   * @param {Array<*>} items
   * @returns {Array<Array<*>>}
   */
  function permutations(items) {
    const result = [];
    if (items.length === 0) return [[]];

    function backtrack(used, current) {
      if (current.length === items.length) {
        result.push(current.slice());
        return;
      }
      for (let i = 0; i < items.length; i++) {
        if (used[i]) continue;
        used[i] = true;
        current.push(items[i]);
        backtrack(used, current);
        current.pop();
        used[i] = false;
      }
    }

    backtrack(new Array(items.length).fill(false), []);
    return result;
  }

  // ===========================================================================
  // 3. SAFE DATASET & STATE RESOLVERS (READ-ONLY)
  // ===========================================================================

  /**
   * Hydrates a single unit entry from compact v2 tuple arrays (`slot_profile` 3-tuple
   * and `matchups[targetKey]` 5-tuple) into canonical v2 plain objects without
   * mutating the source entry. Already-canonical objects are shallow-copied.
   * @param {Object} entry
   * @returns {Object}
   */
  function hydrateUnitEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return entry;
    }

    const hydratedEntry = Object.assign({}, entry);

    const sp = entry.slot_profile;
    if (Array.isArray(sp) && sp.length >= 3) {
      hydratedEntry.slot_profile = {
        front: Number(sp[0]),
        back: Number(sp[1]),
        solo_lane: Number(sp[2])
      };
    } else if (sp && typeof sp === 'object' && !Array.isArray(sp)) {
      hydratedEntry.slot_profile = Object.assign({}, sp);
    }

    if (entry.matchups && typeof entry.matchups === 'object' && !Array.isArray(entry.matchups)) {
      const hydratedMatchups = {};
      const targetKeys = Object.keys(entry.matchups);
      for (let i = 0; i < targetKeys.length; i++) {
        const targetKey = targetKeys[i];
        const m = entry.matchups[targetKey];
        if (Array.isArray(m) && m.length >= 5) {
          hydratedMatchups[targetKey] = {
            against_solo: Number(m[0]),
            as_solo: Number(m[1]),
            against_pair: Number(m[2]),
            as_pair: Number(m[3]),
            against_2v1: Number(m[4])
          };
        } else if (m && typeof m === 'object' && !Array.isArray(m)) {
          hydratedMatchups[targetKey] = Object.assign({}, m);
        } else {
          hydratedMatchups[targetKey] = m;
        }
      }
      hydratedEntry.matchups = hydratedMatchups;
    }

    return hydratedEntry;
  }

  /**
   * Hydrates an entire `ai_data` dataset into canonical v2 form and memoizes the
   * result in `hydratedDatasetCache` (`WeakMap`) for O(1) reuse without mutating
   * or adding properties to the input dataset.
   * @param {Object} dataset
   * @returns {Object}
   */
  function hydrateAiDataset(dataset) {
    if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)) {
      return dataset;
    }

    if (hydratedDatasetCache.has(dataset)) {
      return hydratedDatasetCache.get(dataset);
    }

    const hydrated = {};
    const keys = Object.keys(dataset);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const val = dataset[key];
      if (key === 'meta') {
        hydrated[key] = (val && typeof val === 'object' && !Array.isArray(val))
          ? Object.assign({}, val)
          : val;
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        hydrated[key] = hydrateUnitEntry(val);
      } else {
        hydrated[key] = val;
      }
    }

    hydratedDatasetCache.set(dataset, hydrated);
    hydratedDatasetCache.set(hydrated, hydrated);
    return hydrated;
  }

  /**
   * Resolves, hydrates, and merges split `ai_data` (v2) datasets (`enemy_ai_data_001_020.js`
   * and `enemy_ai_data_021_040.js`) safely across explicit parameters, options, global
   * scopes, or CommonJS `require`, defaulting to `{}`. Always returns canonical v2 objects.
   * @param {Object} [options]
   * @param {Object} [explicitAiData]
   * @returns {Object}
   */
  function resolveAiData(options, explicitAiData) {
    if (explicitAiData && typeof explicitAiData === 'object') {
      return hydrateAiDataset(explicitAiData);
    }

    if (options && typeof options === 'object') {
      if (options.aiData && typeof options.aiData === 'object') {
        return hydrateAiDataset(options.aiData);
      }
      if (options.customAiData && typeof options.customAiData === 'object') {
        return hydrateAiDataset(options.customAiData);
      }
    }

    const chunks001_020 = [];
    const chunks021_040 = [];
    const baseChunks = [];

    function addUniqueChunk(list, candidate) {
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        if (list.indexOf(candidate) === -1) {
          list.push(candidate);
        }
      }
    }

    if (typeof ai_data_001_020 !== 'undefined') {
      addUniqueChunk(chunks001_020, ai_data_001_020);
    }
    if (typeof ai_data_021_040 !== 'undefined') {
      addUniqueChunk(chunks021_040, ai_data_021_040);
    }
    if (typeof ai_data !== 'undefined') {
      addUniqueChunk(baseChunks, ai_data);
    }

    const scopes = [];
    if (typeof globalThis !== 'undefined' && globalThis && typeof globalThis === 'object') {
      scopes.push(globalThis);
    }
    if (typeof window !== 'undefined' && window && typeof window === 'object') {
      scopes.push(window);
    }
    if (typeof self !== 'undefined' && self && typeof self === 'object') {
      scopes.push(self);
    }
    if (typeof global !== 'undefined' && global && typeof global === 'object') {
      scopes.push(global);
    }
    if (root && typeof root === 'object') {
      scopes.push(root);
    }

    for (let i = 0; i < scopes.length; i++) {
      const scope = scopes[i];
      addUniqueChunk(chunks001_020, scope.ai_data_001_020);
      addUniqueChunk(chunks021_040, scope.ai_data_021_040);
      addUniqueChunk(baseChunks, scope.ai_data);
      addUniqueChunk(baseChunks, scope.EnemyAIData);
    }

    let foundSplitCjs = false;
    if (typeof require === 'function') {
      try {
        const mod001 = require('./enemy_ai_data_001_020.js');
        if (mod001 && typeof mod001 === 'object') {
          const resolved001 = mod001.ai_data_001_020 || mod001.ai_data || mod001;
          if (resolved001 && typeof resolved001 === 'object') {
            addUniqueChunk(chunks001_020, resolved001);
            foundSplitCjs = true;
          }
        }
      } catch (err) {
        // Ignore missing module in browser or alternate directory layouts
      }

      try {
        const mod021 = require('./enemy_ai_data_021_040.js');
        if (mod021 && typeof mod021 === 'object') {
          const resolved021 = mod021.ai_data_021_040 || mod021.ai_data || mod021;
          if (resolved021 && typeof resolved021 === 'object') {
            addUniqueChunk(chunks021_040, resolved021);
            foundSplitCjs = true;
          }
        }
      } catch (err) {
        // Ignore missing module in browser or alternate directory layouts
      }

      if (!foundSplitCjs && chunks001_020.length === 0 && chunks021_040.length === 0) {
        try {
          const modLegacy = require('./enemy_ai_data.js');
          if (modLegacy && typeof modLegacy === 'object') {
            const resolvedLegacy = modLegacy.ai_data || modLegacy;
            if (resolvedLegacy && typeof resolvedLegacy === 'object') {
              addUniqueChunk(baseChunks, resolvedLegacy);
            }
          }
        } catch (err) {
          // Ignore missing module in browser or alternate directory layouts
        }
      }
    }

    const orderedChunks = chunks001_020.concat(chunks021_040, baseChunks);
    if (orderedChunks.length === 0) {
      return {};
    }

    const hydratedChunks = new Array(orderedChunks.length);
    for (let i = 0; i < orderedChunks.length; i++) {
      hydratedChunks[i] = hydrateAiDataset(orderedChunks[i]);
    }

    return Object.assign({}, ...hydratedChunks);
  }

  /**
   * Resolves `SystemGameData` safely across options, global scopes, or CommonJS require,
   * defaulting to `null`.
   * @param {Object} [options]
   * @returns {Object|null}
   */
  function resolveSystemGameData(options) {
    if (options && typeof options === 'object' && options.systemGameData && typeof options.systemGameData === 'object') {
      return options.systemGameData;
    }

    if (typeof SystemGameData !== 'undefined' && SystemGameData && typeof SystemGameData === 'object') {
      return SystemGameData;
    }

    if (typeof globalThis !== 'undefined' && globalThis.SystemGameData && typeof globalThis.SystemGameData === 'object') {
      return globalThis.SystemGameData;
    }

    if (typeof window !== 'undefined' && window.SystemGameData && typeof window.SystemGameData === 'object') {
      return window.SystemGameData;
    }

    if (typeof self !== 'undefined' && self.SystemGameData && typeof self.SystemGameData === 'object') {
      return self.SystemGameData;
    }

    if (root && typeof root === 'object' && root.SystemGameData && typeof root.SystemGameData === 'object') {
      return root.SystemGameData;
    }

    if (typeof require === 'function') {
      try {
        const mod = require('./system_gamedata.js');
        if (mod && typeof mod === 'object') {
          return mod.SystemGameData || mod;
        }
      } catch (err) {
        // Ignore missing module in browser or alternate directory layouts
      }
    }

    return null;
  }

  /**
   * Unified non-mutating match-history resolver supporting both caller styles:
   * `(options, userData)` and `(options, matchHistoryArray)` (as well as
   * `(matchHistoryArray, options)`). Always returns a shallow array copy.
   *
   * @param {Object|Array<Object>} [options]
   * @param {Array<Object>|Object} [extraContext]
   * @returns {Array<Object>}
   */
  function resolveMatchHistory(options, extraContext) {
    if (options && typeof options === 'object' && !Array.isArray(options) && options.useMatchHistory === false) {
      return [];
    }

    if (extraContext && typeof extraContext === 'object' && !Array.isArray(extraContext) && extraContext.useMatchHistory === false) {
      return [];
    }

    if (Array.isArray(extraContext)) {
      return extraContext.slice();
    }

    if (Array.isArray(options)) {
      return options.slice();
    }

    const safeOpts = (options && typeof options === 'object')
      ? options
      : ((extraContext && typeof extraContext === 'object') ? extraContext : {});

    if (Array.isArray(safeOpts.matchHistory)) {
      return safeOpts.matchHistory.slice();
    }

    if (
      safeOpts.battleData &&
      typeof safeOpts.battleData === 'object' &&
      Array.isArray(safeOpts.battleData.match_history)
    ) {
      return safeOpts.battleData.match_history.slice();
    }

    const sgd = resolveSystemGameData(safeOpts);
    if (sgd) {
      if (
        sgd.rawState &&
        typeof sgd.rawState === 'object' &&
        sgd.rawState.battle_data &&
        typeof sgd.rawState.battle_data === 'object' &&
        Array.isArray(sgd.rawState.battle_data.match_history) &&
        sgd.rawState.battle_data.match_history.length > 0
      ) {
        return sgd.rawState.battle_data.match_history.slice();
      }

      if (typeof sgd.get === 'function') {
        try {
          const battleData = sgd.get('battle_data');
          if (
            battleData &&
            typeof battleData === 'object' &&
            Array.isArray(battleData.match_history) &&
            battleData.match_history.length > 0
          ) {
            return battleData.match_history.slice();
          }
        } catch (err) {
          // Ignore accessor failures and fall back cleanly
        }
      }
    }

    if (extraContext && typeof extraContext === 'object' && !Array.isArray(extraContext)) {
      if (Array.isArray(extraContext.match_history)) {
        return extraContext.match_history.slice();
      }
      if (
        extraContext.battle_data &&
        typeof extraContext.battle_data === 'object' &&
        Array.isArray(extraContext.battle_data.match_history)
      ) {
        return extraContext.battle_data.match_history.slice();
      }
    }

    return [];
  }

  // ===========================================================================
  // 4. UNIT KEY, SLOT, LANE & ROLE NORMALIZERS
  // ===========================================================================

  /**
   * Dynamically builds a lowercase `entry.name -> unit key` lookup map from `aiData`
   * entries matching `/^unit_\d+$/i`, mapping `entry.name` to `k.toLowerCase()`.
   * @param {Object} [aiData]
   * @returns {Object<string, string>}
   */
  function buildNameToUnitKeyMap(aiData) {
    const source = (aiData !== undefined && aiData !== null) ? aiData : resolveAiData();
    const map = {};
    if (!source || typeof source !== 'object') {
      return map;
    }

    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!/^unit_\d+$/i.test(k)) continue;
      const entry = source[k];
      if (!entry || typeof entry !== 'object') continue;
      const normalizedKey = k.toLowerCase();

      if (typeof entry.name === 'string' && entry.name.trim()) {
        map[entry.name.trim().toLowerCase()] = normalizedKey;
      }
    }

    return map;
  }

  /**
   * Case-insensitive `entry.name` lookup against `aiData` `unit_\d+` entries;
   * returns lowercase `'unit_XXX'` or `null`.
   * @param {string} rawName
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function lookupUnitKeyByName(rawName, aiData) {
    if (!rawName) return null;
    const cleaned = String(rawName).trim().toLowerCase().replace(/\.js$/i, '');
    if (!cleaned) return null;

    const dataset = (aiData && typeof aiData === 'object' && Object.keys(aiData).length > 0)
      ? aiData
      : resolveAiData();

    if (!dataset || typeof dataset !== 'object') {
      return null;
    }

    const keys = Object.keys(dataset);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!/^unit_\d+$/i.test(k)) continue;
      const entry = dataset[k];
      if (!entry || typeof entry !== 'object') continue;

      if (typeof entry.name === 'string' && entry.name.trim().toLowerCase() === cleaned) {
        return k.toLowerCase();
      }
    }

    return null;
  }

  /**
   * Deterministically normalizes any unit reference, numeric/string ID, module identifier,
   * unit name, or deployed wrapper object (`{ unit: Object }`) into lowercase `'unit_XXX'`.
   * @param {Object|string|number} unitOrId
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function normalizeUnitKey(unitOrId, aiData) {
    if (unitOrId === null || unitOrId === undefined) return null;

    const dataset = (aiData && typeof aiData === 'object' && Object.keys(aiData).length > 0)
      ? aiData
      : resolveAiData();

    const meta = (dataset && typeof dataset === 'object' && dataset.meta && typeof dataset.meta === 'object')
      ? dataset.meta
      : null;
    const keyPrefix = (meta && typeof meta.unit_key_prefix === 'string')
      ? meta.unit_key_prefix
      : 'unit_';
    const keyPad = (
      meta &&
      meta.unit_key_pad !== undefined &&
      meta.unit_key_pad !== null &&
      meta.unit_key_pad !== '' &&
      typeof meta.unit_key_pad !== 'boolean' &&
      Number.isFinite(Number(meta.unit_key_pad))
    )
      ? Math.max(0, Math.floor(Number(meta.unit_key_pad)))
      : 3;

    function formatUnitKey(digitsStr) {
      return keyPrefix.toLowerCase() + String(digitsStr).padStart(keyPad, '0');
    }

    let target = unitOrId;
    if (typeof target === 'object' && target.unit && typeof target.unit === 'object') {
      target = target.unit;
    }

    let rawId = null;
    let rawName = null;

    if (typeof target === 'object') {
      rawId = target.id !== undefined
        ? target.id
        : (target.unitId !== undefined
          ? target.unitId
          : (target.unit_id !== undefined ? target.unit_id : target.unit));
      rawName = target.name || target.unitName || null;
    } else {
      rawId = target;
    }

    if (rawId !== null && rawId !== undefined) {
      const str = String(rawId).trim();
      if (str) {
        if (/^\d+$/.test(str)) {
          return formatUnitKey(str);
        }
        if (keyPrefix) {
          const escapedPrefix = keyPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const customPrefixRe = new RegExp('^' + escapedPrefix + '(\\d+)(?:[_\\-\\s.].*)?$', 'i');
          const customMatch = str.match(customPrefixRe);
          if (customMatch && customMatch[1]) {
            return formatUnitKey(customMatch[1]);
          }
        }
        const prefixMatch = str.match(/^unit[_\-\s]*(\d+)(?:[_\-\s.].*)?$/i);
        if (prefixMatch && prefixMatch[1]) {
          return formatUnitKey(prefixMatch[1]);
        }
        const byNameFromId = lookupUnitKeyByName(str, dataset);
        if (byNameFromId) return byNameFromId;
      }
    }

    if (rawName) {
      const byName = lookupUnitKeyByName(String(rawName), dataset);
      if (byName) return byName;
    }

    return null;
  }

  /**
   * Backwards-compatible alias for `normalizeUnitKey`.
   * @param {Object|string|number} unitOrId
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function normalizeToAiKey(unitOrId, aiData) {
    return normalizeUnitKey(unitOrId, aiData);
  }

  /**
   * Trims and lowercases a slot position string, returning it if in `VALID_SLOTS`, else `null`.
   * @param {*} rawPos
   * @returns {'left-front'|'left-back'|'right-front'|'right-back'|null}
   */
  function normalizeSlotPosition(rawPos) {
    if (typeof rawPos !== 'string') return null;
    const p = rawPos.trim().toLowerCase();
    return VALID_SLOTS.indexOf(p) !== -1 ? p : null;
  }

  /**
   * Normalizes a lane string or token to `'left'`, `'right'`, or `null`.
   * @param {*} rawLane
   * @returns {'left'|'right'|null}
   */
  function parseLaneSide(rawLane) {
    if (rawLane === null || rawLane === undefined) return null;
    const str = String(rawLane).trim().toLowerCase();
    if (!str) return null;
    if (str.startsWith('left') || str === '1') return 'left';
    if (str.startsWith('right') || str === '2') return 'right';
    return null;
  }

  /**
   * Normalizes a round winner string to `'user'`, `'enemy'`, `'draw'`, or `null`.
   * @param {*} rawWinner
   * @returns {'user'|'enemy'|'draw'|null}
   */
  function normalizeWinner(rawWinner) {
    if (typeof rawWinner !== 'string') return null;
    const w = rawWinner.trim().toLowerCase();
    if (w === 'user' || w === 'player') return 'user';
    if (w === 'enemy' || w === 'ai') return 'enemy';
    if (w === 'draw' || w === 'tie') return 'draw';
    return null;
  }

  /**
   * Resolves a unit's role from `unitMeta.role` or `unit.role`, falling back to
   * canonical stat heuristics (`attack_range > 1` -> `'artillery'`,
   * `defense >= 25 || health_max >= 540` -> `'tank'`, else `'bruiser'`).
   * @param {Object} unit
   * @param {Object} [unitMeta]
   * @returns {string}
   */
  function resolveUnitRoleWithFallback(unit, unitMeta) {
    if (unitMeta && typeof unitMeta.role === 'string' && unitMeta.role.trim()) {
      return unitMeta.role.trim().toLowerCase();
    }
    if (unit && typeof unit.role === 'string' && unit.role.trim()) {
      return unit.role.trim().toLowerCase();
    }
    const stats = getSafeStats(unit);
    if (stats.attack_range > 1) return 'artillery';
    if (stats.defense >= 25 || stats.health_max >= 540) return 'tank';
    return 'bruiser';
  }

  /**
   * Strictly resolves canonical role (`'tank'`, `'bruiser'`, `'artillery'`, `'summoner'`)
   * from `aiData[unitKey].role` or `unitObj.role`, returning `null` if unknown.
   * @param {Object} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @returns {'tank'|'bruiser'|'artillery'|'summoner'|null}
   */
  function resolveCanonicalUnitRole(unitObj, unitKey, aiData) {
    const meta = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
    const rawRole = (meta && typeof meta.role === 'string' && meta.role.trim())
      ? meta.role.trim().toLowerCase()
      : ((unitObj && typeof unitObj.role === 'string' && unitObj.role.trim())
        ? unitObj.role.trim().toLowerCase()
        : '');

    if (!rawRole) return null;
    if (CANONICAL_ROLES.indexOf(rawRole) !== -1) return rawRole;
    if (rawRole === 'defender') return 'tank';
    if (FRONTLINE_ROLES.has(rawRole)) return 'bruiser';
    if (rawRole === 'support' || rawRole === 'healer') return 'summoner';
    if (BACKLINE_ROLES.has(rawRole)) return 'artillery';
    return null;
  }

  // ===========================================================================
  // 5. AI_DATA & UNIT STAT ACCESSORS
  // ===========================================================================

  /**
   * Resolves the neutral baseline score from `aiData.meta.neutral_score`, defaulting to `50`.
   * @param {Object} aiData
   * @returns {number}
   */
  function getNeutralScore(aiData) {
    if (aiData && aiData.meta && typeof aiData.meta.neutral_score === 'number' && Number.isFinite(aiData.meta.neutral_score)) {
      return aiData.meta.neutral_score;
    }
    return DEFAULT_NEUTRAL_SCORE;
  }

  /**
   * Safely extracts canonical unit stats with neutral defaults when runtime unit objects are sparse.
   * @param {Object} unit
   * @returns {{ health_max: number, defense: number, attack_damage: number, attack_range: number }}
   */
  function getSafeStats(unit) {
    const ms = (unit && typeof unit.main_stats === 'object' && unit.main_stats !== null) ? unit.main_stats : {};
    const legacy = (unit && typeof unit.stats === 'object' && unit.stats !== null) ? unit.stats : {};

    const healthMax = Number(ms.health_max ?? legacy.health_max ?? legacy.health);
    const defense = Number(ms.defense ?? legacy.defense);
    const attackDamage = Number(ms.attack_damage ?? legacy.attack_damage ?? legacy.attack);
    const attackRange = Number(ms.attack_range ?? legacy.attack_range ?? legacy.range);

    return {
      health_max: Number.isFinite(healthMax) ? healthMax : 400,
      defense: Number.isFinite(defense) ? defense : 10,
      attack_damage: Number.isFinite(attackDamage) ? attackDamage : 40,
      attack_range: Number.isFinite(attackRange) ? attackRange : 1
    };
  }

  /**
   * Computes stat power used for secondary tie-breaking: `health_max + attack_damage * 4`.
   * @param {Object} unit
   * @returns {number}
   */
  function computeStatPower(unit) {
    const stats = getSafeStats(unit);
    return stats.health_max + stats.attack_damage * 4;
  }

  /**
   * Retrieves `slot_profile` (`{ front, back, solo_lane }`) for a unit from either
   * a canonical object or a compact 3-tuple `[front, back, solo_lane]`, falling
   * back safely to role-based heuristics if `aiData` or the unit entry is missing.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} unit
   * @returns {{ front: number, back: number, solo_lane: number }}
   */
  function getSlotProfile(aiData, unitKey, unit) {
    const neutral = getNeutralScore(aiData);
    const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;

    if (entry && entry.slot_profile && typeof entry.slot_profile === 'object') {
      if (Array.isArray(entry.slot_profile)) {
        if (entry.slot_profile.length >= 3) {
          const f = Number(entry.slot_profile[0]);
          const b = Number(entry.slot_profile[1]);
          const s = Number(entry.slot_profile[2]);
          return {
            front: Number.isFinite(f) ? f : neutral,
            back: Number.isFinite(b) ? b : neutral,
            solo_lane: Number.isFinite(s) ? s : neutral
          };
        }
      } else {
        const f = Number(entry.slot_profile.front);
        const b = Number(entry.slot_profile.back);
        const s = Number(entry.slot_profile.solo_lane);
        return {
          front: Number.isFinite(f) ? f : neutral,
          back: Number.isFinite(b) ? b : neutral,
          solo_lane: Number.isFinite(s) ? s : neutral
        };
      }
    }

    const role = resolveUnitRoleWithFallback(unit, entry);
    if (role === 'tank' || role === 'defender') {
      return { front: 90, back: 25, solo_lane: neutral };
    }
    if (FRONTLINE_ROLES.has(role)) {
      return { front: 76, back: 26, solo_lane: 72 };
    }
    if (role === 'artillery') {
      return { front: 16, back: 92, solo_lane: 45 };
    }
    if (role === 'summoner' || BACKLINE_ROLES.has(role)) {
      return { front: 22, back: 88, solo_lane: 68 };
    }

    return { front: neutral, back: neutral, solo_lane: neutral };
  }

  /**
   * Retrieves a unit's `push_tempo` (0-100 scale) from `aiData[unitKey].push_tempo` if finite,
   * or computes a deterministic fallback in `[30, 95]` from `traits` and `getSafeStats(unit)`.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @returns {number}
   */
  function getUnitPushTempo(aiData, unitKey, unit) {
    const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
    if (entry && entry.push_tempo !== undefined && entry.push_tempo !== null) {
      const explicitTempo = Number(entry.push_tempo);
      if (Number.isFinite(explicitTempo)) {
        return explicitTempo;
      }
    }

    const role = resolveUnitRoleWithFallback(unit, entry);
    let tempo = 55;
    if (role === 'tank' || role === 'defender') {
      tempo = 44;
    } else if (role === 'artillery') {
      tempo = 62;
    } else if (role === 'bruiser') {
      tempo = 68;
    } else if (role === 'summoner') {
      tempo = 76;
    }

    const tagProfile = getUnitTagProfile(aiData, unitKey);
    const combinedTraits = new Set(tagProfile.traits);
    if (unit && Array.isArray(unit.traits)) {
      for (let i = 0; i < unit.traits.length; i++) {
        combinedTraits.add(unit.traits[i]);
      }
    }

    if (combinedTraits.has('breach_rusher')) tempo += 12;
    if (combinedTraits.has('airborne_summon')) tempo += 8;
    if (combinedTraits.has('summon_swarm')) tempo += 10;
    if (combinedTraits.has('clone_summon')) tempo += 6;
    if (combinedTraits.has('swarm_scaler')) tempo += 8;
    if (combinedTraits.has('team_haste')) tempo += 5;
    if (combinedTraits.has('fast_movespeed')) tempo += 5;
    if (combinedTraits.has('damage_redirect')) tempo -= 12;
    if (combinedTraits.has('slow_movespeed')) tempo -= 5;

    const stats = getSafeStats(unit);
    const offenseDelta = Math.max(-6, Math.min(8, (stats.attack_damage - 35) * 0.2));
    tempo += offenseDelta;

    return Math.max(30, Math.min(95, Math.round(tempo)));
  }

  /**
   * Retrieves a matchup score (`against_solo`, `as_solo`, `against_pair`, `as_pair`, `against_2v1`)
   * from `aiData[sourceKey].matchups[targetKey]`, supporting compact v2 5-tuples, canonical
   * v2 objects (`0-100`), and legacy v1 (`1-5`) schemas with graceful fallback to `getNeutralScore(aiData)`.
   * @param {Object} aiData
   * @param {string|null} sourceKey
   * @param {string|null} targetKey
   * @param {string} metric
   * @returns {number}
   */
  function getMatchupScore(aiData, sourceKey, targetKey, metric) {
    const neutral = getNeutralScore(aiData);
    if (!aiData || !sourceKey || !targetKey) return neutral;

    const row = aiData[sourceKey];
    if (!row || typeof row !== 'object') return neutral;

    const matchups = (row.matchups && typeof row.matchups === 'object') ? row.matchups : row;
    const cell = matchups[targetKey];
    if (!cell || typeof cell !== 'object') return neutral;

    let rawVal;
    if (Array.isArray(cell)) {
      if (!Object.prototype.hasOwnProperty.call(MATCHUP_METRIC_INDEX, metric)) {
        return neutral;
      }
      const idx = MATCHUP_METRIC_INDEX[metric];
      if (idx < 0 || idx >= cell.length) {
        return neutral;
      }
      rawVal = cell[idx];
    } else {
      rawVal = cell[metric];
    }

    const val = Number(rawVal);
    if (!Number.isFinite(val)) return neutral;

    const isLegacyScale = !(aiData.meta && (aiData.meta.version === 2 || aiData.meta.neutral_score === 50)) && val >= 0 && val <= 5;
    if (isLegacyScale) {
      return (val - 1) * 20 + 10;
    }

    return val;
  }

  /**
   * Computes a unit's average `as_solo` or `as_pair` baseline across all known entries in `aiData`.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {string} metric
   * @returns {number}
   */
  function getAverageRosterMetric(aiData, unitKey, metric) {
    const neutral = getNeutralScore(aiData);
    if (!aiData || !unitKey || !aiData[unitKey]) return neutral;

    const row = aiData[unitKey];
    const matchups = (row.matchups && typeof row.matchups === 'object') ? row.matchups : row;
    const keys = Object.keys(matchups);
    const metricIdx = Object.prototype.hasOwnProperty.call(MATCHUP_METRIC_INDEX, metric)
      ? MATCHUP_METRIC_INDEX[metric]
      : -1;

    let sum = 0;
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!/^unit_\d+$/i.test(k)) continue;
      const cell = matchups[k];
      if (!cell || typeof cell !== 'object') continue;
      const rawVal = Array.isArray(cell)
        ? (metricIdx >= 0 && metricIdx < cell.length ? cell[metricIdx] : undefined)
        : cell[metric];
      if (Number.isFinite(Number(rawVal))) {
        sum += getMatchupScore(aiData, unitKey, k, metric);
        count++;
      }
    }

    return count > 0 ? (sum / count) : neutral;
  }

  /**
   * Safely extracts `traits`, `counters`, and `weak_to` tag arrays for a unit from `aiData`.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @returns {{ traits: Array<string>, counters: Array<string>, weak_to: Array<string> }}
   */
  function getUnitTagProfile(aiData, unitKey) {
    const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
    return {
      traits: (entry && Array.isArray(entry.traits)) ? entry.traits : [],
      counters: (entry && Array.isArray(entry.counters)) ? entry.counters : [],
      weak_to: (entry && Array.isArray(entry.weak_to)) ? entry.weak_to : []
    };
  }

  /**
   * Checks whether a trait array contains any tag from `targetSet`.
   * @param {Array<string>} traits
   * @param {Set<string>} targetSet
   * @returns {boolean}
   */
  function hasAnyTraitInSet(traits, targetSet) {
    if (!Array.isArray(traits) || traits.length === 0) return false;
    if (!targetSet || typeof targetSet.has !== 'function') return false;
    for (let i = 0; i < traits.length; i++) {
      if (targetSet.has(traits[i])) return true;
    }
    return false;
  }

  // ===========================================================================
  // 6. MATCH-HISTORY ENTRY & TIME PARSING HELPERS
  // ===========================================================================

  /**
   * Extracts unique normalized unit keys from an array (or object map) of unit objects or IDs.
   * @param {Array<*>|Object} rawUnits
   * @param {Object} [aiData]
   * @returns {Array<string>}
   */
  function extractUniqueUnitKeys(rawUnits, aiData) {
    if (!rawUnits || typeof rawUnits !== 'object') return [];
    const list = Array.isArray(rawUnits) ? rawUnits : Object.values(rawUnits);
    if (list.length === 0) return [];
    const seen = Object.create(null);
    const keys = [];
    for (let i = 0; i < list.length; i++) {
      const k = normalizeUnitKey(list[i], aiData);
      if (k && !seen[k]) {
        seen[k] = true;
        keys.push(k);
      }
    }
    return keys;
  }

  /**
   * Builds canonical sorted pair key `'unit_XXX+unit_YYY'`.
   * @param {string} keyA
   * @param {string} keyB
   * @returns {string}
   */
  function makePairKey(keyA, keyB) {
    return keyA < keyB ? (keyA + '+' + keyB) : (keyB + '+' + keyA);
  }

  /**
   * Extracts normalized deployed unit descriptors from `sideData.deployed_units`.
   * Supports both array `deployed_units` (`[{ unit, position }]`) and slot-keyed
   * object maps (`{ 'left-front': unit, 'left-back': unit }`). Ignores empty or malformed items.
   * @param {Object} sideData
   * @param {Object} [aiData]
   * @returns {Array<{ unitKey: string|null, position: string|null, lane: 'left'|'right'|null, row: 'front'|'back'|null, role: string|null, rawUnit: Object }>}
   */
  function extractDeployedEntries(sideData, aiData) {
    if (!sideData || typeof sideData !== 'object' || !sideData.deployed_units) {
      return [];
    }

    const rawDeployed = sideData.deployed_units;
    const result = [];

    if (Array.isArray(rawDeployed)) {
      for (let i = 0; i < rawDeployed.length; i++) {
        const item = rawDeployed[i];
        if (!item || typeof item !== 'object') continue;

        const unitObj = (item.unit && typeof item.unit === 'object') ? item.unit : item;
        const unitKey = normalizeUnitKey(item, aiData);
        const pos = normalizeSlotPosition(item.position || unitObj.position);
        if (!unitKey && !pos) continue;

        const lane = pos ? (pos.startsWith('left-') ? 'left' : 'right') : null;
        const row = pos ? (pos.endsWith('-front') ? 'front' : 'back') : null;
        const role = resolveCanonicalUnitRole(unitObj, unitKey, aiData);

        result.push({
          unitKey: unitKey,
          position: pos,
          lane: lane,
          row: row,
          role: role,
          rawUnit: unitObj
        });
      }
      return result;
    }

    if (typeof rawDeployed === 'object') {
      const rawKeys = Object.keys(rawDeployed);
      const orderedKeys = [];
      const seenKey = Object.create(null);

      for (let i = 0; i < VALID_SLOTS.length; i++) {
        const slot = VALID_SLOTS[i];
        if (Object.prototype.hasOwnProperty.call(rawDeployed, slot)) {
          orderedKeys.push(slot);
          seenKey[slot] = true;
        }
      }
      for (let i = 0; i < rawKeys.length; i++) {
        const k = rawKeys[i];
        if (!seenKey[k]) {
          orderedKeys.push(k);
          seenKey[k] = true;
        }
      }

      for (let i = 0; i < orderedKeys.length; i++) {
        const rawSlotKey = orderedKeys[i];
        const rawVal = rawDeployed[rawSlotKey];
        if (rawVal === null || rawVal === undefined || rawVal === false || rawVal === '') {
          continue;
        }

        const isObjVal = (typeof rawVal === 'object');
        const unitObj = (isObjVal && rawVal.unit && typeof rawVal.unit === 'object')
          ? rawVal.unit
          : (isObjVal ? rawVal : {});
        const unitKey = normalizeUnitKey(rawVal, aiData);
        const slotFromKey = normalizeSlotPosition(rawSlotKey);
        const pos = slotFromKey || (isObjVal ? normalizeSlotPosition(rawVal.position || unitObj.position) : null);

        if (!unitKey) continue;

        const lane = pos ? (pos.startsWith('left-') ? 'left' : 'right') : null;
        const row = pos ? (pos.endsWith('-front') ? 'front' : 'back') : null;
        const role = resolveCanonicalUnitRole(unitObj, unitKey, aiData);

        result.push({
          unitKey: unitKey,
          position: pos,
          lane: lane,
          row: row,
          role: role,
          rawUnit: unitObj
        });
      }
      return result;
    }

    return [];
  }

  /**
   * Returns a canonically ordered shallow list of valid, concluded match history entries.
   * Excludes unconcluded rounds lacking a valid `winner` (`'user'`, `'enemy'`, or `'draw'`)
   * or lacking valid deployed units on either side, sorted by `roundCount` then index.
   *
   * @param {Array<Object>} rawHistory
   * @param {Object} [aiData]
   * @returns {Array<{
   *   entry: Object,
   *   idx: number,
   *   roundCount: number,
   *   winner: 'user'|'enemy'|'draw',
   *   userDeployed: Array<Object>,
   *   enemyDeployed: Array<Object>
   * }>}
   */
  function getOrderedValidRounds(rawHistory, aiData) {
    if (!Array.isArray(rawHistory) || rawHistory.length === 0) return [];

    const indexed = [];
    for (let i = 0; i < rawHistory.length; i++) {
      const entry = rawHistory[i];
      if (!entry || typeof entry !== 'object') continue;

      const winner = normalizeWinner(entry.winner);
      if (winner === null) continue;

      const userData = (entry.user_data && typeof entry.user_data === 'object') ? entry.user_data : null;
      const enemyData = (entry.enemy_data && typeof entry.enemy_data === 'object') ? entry.enemy_data : null;
      const userDeployed = extractDeployedEntries(userData, aiData);
      const enemyDeployed = extractDeployedEntries(enemyData, aiData);

      if (userDeployed.length === 0 || enemyDeployed.length === 0) {
        continue;
      }

      const rc = Number(entry.round_count);
      indexed.push({
        entry: entry,
        idx: i,
        roundCount: Number.isFinite(rc) ? rc : (i + 1),
        winner: winner,
        userDeployed: userDeployed,
        enemyDeployed: enemyDeployed
      });
    }

    indexed.sort(function (a, b) {
      if (a.roundCount !== b.roundCount) {
        return a.roundCount - b.roundCount;
      }
      return a.idx - b.idx;
    });

    return indexed;
  }

  /**
   * Classifies deployed entries for a round into formation and lane distribution.
   * @param {Array<Object>} deployedEntries
   * @returns {{
   *   leftCount: number,
   *   rightCount: number,
   *   formation: 'same-lane'|'split-lane'|null,
   *   primaryLane: 'left'|'right'|'split'|null,
   *   laneDistribution: 'left-heavy'|'right-heavy'|'split'|null
   * }}
   */
  function classifySideDeployment(deployedEntries) {
    let leftCount = 0;
    let rightCount = 0;

    for (let i = 0; i < deployedEntries.length; i++) {
      if (deployedEntries[i].lane === 'left') leftCount++;
      else if (deployedEntries[i].lane === 'right') rightCount++;
    }

    const total = leftCount + rightCount;
    if (total === 0) {
      return {
        leftCount: 0,
        rightCount: 0,
        formation: null,
        primaryLane: null,
        laneDistribution: null
      };
    }

    const formation = (leftCount > 0 && rightCount > 0) ? 'split-lane' : 'same-lane';
    let primaryLane = 'split';
    let laneDistribution = 'split';

    if (leftCount > rightCount) {
      primaryLane = 'left';
      laneDistribution = 'left-heavy';
    } else if (rightCount > leftCount) {
      primaryLane = 'right';
      laneDistribution = 'right-heavy';
    }

    return {
      leftCount: leftCount,
      rightCount: rightCount,
      formation: formation,
      primaryLane: primaryLane,
      laneDistribution: laneDistribution
    };
  }

  /**
   * Parses 12-hour (`"8:12:09 PM"`) or 24-hour (`"20:12:09"`) clock strings into seconds from midnight.
   * Returns `null` if malformed.
   * @param {*} timeStr
   * @returns {number|null}
   */
  function parseClockTimeSeconds(timeStr) {
    if (typeof timeStr !== 'string') return null;
    const trimmed = timeStr.trim();
    if (!trimmed) return null;

    const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!match) return null;

    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = match[3] !== undefined ? Number(match[3]) : 0;
    const meridiem = match[4] ? match[4].toUpperCase() : null;

    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
      return null;
    }
    if (minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
      return null;
    }

    if (meridiem) {
      if (hours < 1 || hours > 12) return null;
      if (meridiem === 'AM') {
        if (hours === 12) hours = 0;
      } else if (meridiem === 'PM') {
        if (hours !== 12) hours += 12;
      }
    } else if (hours < 0 || hours > 23) {
      return null;
    }

    return hours * 3600 + minutes * 60 + seconds;
  }

  /**
   * Computes round duration in seconds safely, accounting for midnight wrap-around
   * and `[0, 3600]` bounds. Returns `null` if either timestamp is missing or implausible.
   * @param {Object} roundEntry
   * @returns {number|null}
   */
  function computeRoundDurationSec(roundEntry) {
    if (!roundEntry || typeof roundEntry !== 'object') return null;
    const startSec = parseClockTimeSeconds(roundEntry.start_time);
    const endSec = parseClockTimeSeconds(roundEntry.end_time);
    if (startSec === null || endSec === null) return null;

    let diff = endSec - startSec;
    if (diff < 0) {
      diff += 86400; // Midnight wrap-around
    }
    if (diff < 0 || diff > 3600) return null;
    return diff;
  }

  // ===========================================================================
  // 7. MODULE EXPORT
  // ===========================================================================

  const exportedUtils = {
    // 1. Shared Constants
    VALID_SLOTS: VALID_SLOTS,
    SLOT_PRIORITY: SLOT_PRIORITY,
    CANONICAL_ROLES: CANONICAL_ROLES,
    DEFAULT_NEUTRAL_SCORE: DEFAULT_NEUTRAL_SCORE,
    MAX_HISTORY_SCORE_ADJUSTMENT: MAX_HISTORY_SCORE_ADJUSTMENT,
    FRONTLINE_ROLES: FRONTLINE_ROLES,
    BACKLINE_ROLES: BACKLINE_ROLES,
    AOE_CHAIN_HAZARD_TAGS: AOE_CHAIN_HAZARD_TAGS,
    PROTECTIVE_AURA_TAGS: PROTECTIVE_AURA_TAGS,
    BACKLINE_DIVE_TAGS: BACKLINE_DIVE_TAGS,

    // 2. General Math, Cloning & Combinatorics Utilities
    clamp: clamp,
    deepCloneUnit: deepCloneUnit,
    combinations: combinations,
    permutations: permutations,

    // 3. Safe Dataset & State Resolvers
    resolveAiData: resolveAiData,
    resolveSystemGameData: resolveSystemGameData,
    resolveMatchHistory: resolveMatchHistory,

    // 4. Unit Key, Slot, Lane & Role Normalizers
    buildNameToUnitKeyMap: buildNameToUnitKeyMap,
    lookupUnitKeyByName: lookupUnitKeyByName,
    normalizeUnitKey: normalizeUnitKey,
    normalizeToAiKey: normalizeToAiKey,
    normalizeSlotPosition: normalizeSlotPosition,
    parseLaneSide: parseLaneSide,
    normalizeWinner: normalizeWinner,
    resolveUnitRoleWithFallback: resolveUnitRoleWithFallback,
    resolveCanonicalUnitRole: resolveCanonicalUnitRole,

    // 5. ai_data & Unit Stat Accessors
    getNeutralScore: getNeutralScore,
    getSafeStats: getSafeStats,
    computeStatPower: computeStatPower,
    getSlotProfile: getSlotProfile,
    getUnitPushTempo: getUnitPushTempo,
    getMatchupScore: getMatchupScore,
    getAverageRosterMetric: getAverageRosterMetric,
    getUnitTagProfile: getUnitTagProfile,
    hasAnyTraitInSet: hasAnyTraitInSet,

    // 6. Match-History Entry & Time Parsing Helpers
    extractUniqueUnitKeys: extractUniqueUnitKeys,
    makePairKey: makePairKey,
    extractDeployedEntries: extractDeployedEntries,
    getOrderedValidRounds: getOrderedValidRounds,
    classifySideDeployment: classifySideDeployment,
    parseClockTimeSeconds: parseClockTimeSeconds,
    computeRoundDurationSec: computeRoundDurationSec
  };

  Object.defineProperty(exportedUtils, 'NAME_TO_UNIT_KEY_FALLBACK', {
    enumerable: true,
    configurable: true,
    get: function () {
      return Object.freeze(buildNameToUnitKeyMap(resolveAiData()));
    }
  });

  return exportedUtils;
}));