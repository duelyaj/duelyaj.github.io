/**
 * =============================================================================
 * enemy_ai_helper.js - Historical Match Analytics & Tactical Coordination Helper
 * =============================================================================
 * Last Updated: 2026-11-26
 *
 * Standalone Universal Module Definition (UMD) tactical analytics engine for
 * game. Delegates shared constants, dataset/state resolvers, unit/slot/role
 * normalizers, `ai_data` accessors, and match-history entry/time parsers to
 * `EnemyAIUtils` (`enemy_ai_utils.js`), resolves canonical unit max health
 * dynamically from `SystemUnitRegistry` (`system_units.js`), and focuses on
 * recency-weighted match analytics, Bayesian opponent hypothesis calibration,
 * and bounded board-plan score adjustments for `enemy_ai_brain.js`.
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
      globalThis.EnemyAIHelper = exports;
    }
  } else {
    // Browser Global Scope Registration
    if (root) root.EnemyAIHelper = exports;
    if (typeof globalThis !== 'undefined') globalThis.EnemyAIHelper = exports;
    if (typeof window !== 'undefined') window.EnemyAIHelper = exports;
    if (typeof self !== 'undefined') self.EnemyAIHelper = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this)), function (root) {
  'use strict';

  // ===========================================================================
  // 1. ANALYTICS CONSTANTS & SHARED UTILITY / REGISTRY RESOLUTION
  // ===========================================================================

  const DEFAULT_DECAY = 0.78;
  const CONFIDENCE_SCALE_DIVISOR = 1.5;
  const DEFAULT_MAX_HISTORY_ADJUSTMENT = 24;
  const FRAGILE_SOLO_HEALTH_THRESHOLD = 350;
  const FRAGILE_RANGED_FRONTLINE_HEALTH_THRESHOLD = 400;

  const BACKLINE_CONTEST_TAGS = new Set([
    'teleport_dive',
    'backline_assassin',
    'backline_harass',
    'backline_snipe',
    'line_aoe',
    'sniper_range',
    'armor_ignore'
  ]);

  const FLANK_BREACH_TAGS = new Set([
    'unopposed_flank',
    'split_push'
  ]);

  const PROTECTIVE_AURA_FALLBACK_TAGS = new Set([
    'damage_reduction_aura',
    'armor_aura',
    'defense_aura',
    'passive_aura'
  ]);

  const DAMAGE_REDIRECT_TAGS = new Set([
    'damage_redirect'
  ]);

  const GLOBAL_SILENCE_TAGS = new Set([
    'global_silence'
  ]);

  const UNOPPOSED_FLANK_TAGS = new Set([
    'unopposed_flank'
  ]);

  const CROSS_LANE_SWARM_TAGS = new Set([
    'cross_lane_swarm'
  ]);

  /**
   * Builds canonical sorted pipe-delimited pair key `'unit_XXX|unit_YYY'`.
   * @param {string} keyA
   * @param {string} keyB
   * @returns {string}
   */
  function makePipePairKey(keyA, keyB) {
    return keyA < keyB ? (keyA + '|' + keyB) : (keyB + '|' + keyA);
  }

  /**
   * Checks whether a candidate object exposes valid `SystemUnitRegistry` query methods.
   * @param {*} candidate
   * @returns {boolean}
   */
  function isValidUnitRegistry(candidate) {
    return Boolean(
      candidate &&
      typeof candidate === 'object' &&
      (typeof candidate.getUnit === 'function' || typeof candidate.getAllUnits === 'function')
    );
  }

  /**
   * Resolves `SystemUnitRegistry` dynamically at runtime across explicit options,
   * global scopes, or CommonJS `require('./system_units.js')`, returning `null`
   * cleanly without throwing if not loaded.
   * @param {Object} [options]
   * @returns {Object|null}
   */
  function resolveSystemUnitRegistry(options) {
    if (options && typeof options === 'object') {
      if (isValidUnitRegistry(options.unitRegistry)) {
        return options.unitRegistry;
      }
      if (isValidUnitRegistry(options.systemUnitRegistry)) {
        return options.systemUnitRegistry;
      }
    }

    if (typeof SystemUnitRegistry !== 'undefined' && isValidUnitRegistry(SystemUnitRegistry)) {
      return SystemUnitRegistry;
    }

    if (typeof globalThis !== 'undefined' && globalThis && isValidUnitRegistry(globalThis.SystemUnitRegistry)) {
      return globalThis.SystemUnitRegistry;
    }
    if (typeof window !== 'undefined' && window && isValidUnitRegistry(window.SystemUnitRegistry)) {
      return window.SystemUnitRegistry;
    }
    if (typeof self !== 'undefined' && self && isValidUnitRegistry(self.SystemUnitRegistry)) {
      return self.SystemUnitRegistry;
    }
    if (typeof global !== 'undefined' && global && isValidUnitRegistry(global.SystemUnitRegistry)) {
      return global.SystemUnitRegistry;
    }
    if (root && typeof root === 'object' && isValidUnitRegistry(root.SystemUnitRegistry)) {
      return root.SystemUnitRegistry;
    }

    if (typeof require === 'function') {
      try {
        const mod = require('./system_units.js');
        const resolved = (mod && typeof mod === 'object' && mod.SystemUnitRegistry)
          ? mod.SystemUnitRegistry
          : mod;
        if (isValidUnitRegistry(resolved)) {
          return resolved;
        }
      } catch (err) {
        // Ignore missing module in browser or isolated unit test environments
      }
    }

    return null;
  }

  /**
   * Extracts a valid positive finite `main_stats.health_max` from a registered
   * `SystemUnitRegistry` unit definition object.
   * @param {Object} regUnit
   * @returns {number|null}
   */
  function extractRegistryUnitMaxHealth(regUnit) {
    if (!regUnit || typeof regUnit !== 'object') return null;
    const hp = Number(regUnit.main_stats && regUnit.main_stats.health_max);
    return (Number.isFinite(hp) && hp > 0) ? hp : null;
  }

  /**
   * Two-tier dynamic lookup of `main_stats.health_max` from `SystemUnitRegistry`:
   *   - Tier 1: Direct key lookup via `registry.getUnit(...)` across canonical,
   *     stripped (`'029'`), unpadded/numeric (`'29'`, `29`), direct object IDs,
   *     and unit name candidates.
   *   - Tier 2: Normalized scan fallback across `registry.getAllUnits()` matching
   *     normalized unit key / padded ID or case-insensitive unit name.
   *
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object|null} aiData
   * @param {Object|null} utils
   * @param {Object|null} registry
   * @returns {number|null}
   */
  function resolveUnitMaxHealthFromRegistry(unitObj, unitKey, aiData, utils, registry) {
    if (!registry || typeof registry !== 'object') return null;

    const cleanKey = (typeof unitKey === 'string' && unitKey.trim()) ? unitKey.trim() : null;
    const unwrappedObj = (unitObj && typeof unitObj === 'object' && unitObj.unit && typeof unitObj.unit === 'object')
      ? unitObj.unit
      : null;
    const objSources = [];
    if (unitObj && typeof unitObj === 'object') objSources.push(unitObj);
    if (unwrappedObj && unwrappedObj !== unitObj) objSources.push(unwrappedObj);

    const candidateKeys = [];
    const seenCandidates = new Set();

    function addCandidate(val) {
      if (val === undefined || val === null) return;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (!trimmed) return;
        if (!seenCandidates.has(trimmed)) {
          seenCandidates.add(trimmed);
          candidateKeys.push(trimmed);
        }
      } else if (typeof val === 'number' && Number.isFinite(val)) {
        if (!seenCandidates.has(val)) {
          seenCandidates.add(val);
          candidateKeys.push(val);
        }
      }
    }

    // 1. Canonical unitKey as-is (e.g., 'unit_029')
    if (cleanKey) {
      addCandidate(cleanKey);

      // 2. Stripped ID without the 'unit_' prefix (e.g., '029')
      const strippedKey = cleanKey.replace(/^unit_/i, '');
      if (strippedKey && strippedKey !== cleanKey) {
        addCandidate(strippedKey);
      }

      // 3. Unpadded numeric string and numeric ID when digits are present (e.g., '29' and 29)
      if (strippedKey && /^\d+$/.test(strippedKey)) {
        const numVal = Number(strippedKey);
        addCandidate(String(numVal));
        addCandidate(numVal);
      }
    }

    // 4. Direct ID properties on unitObj / unitObj.unit: id, unitId, unit_id (raw & stripped)
    for (let i = 0; i < objSources.length; i++) {
      const src = objSources[i];
      const rawIds = [src.id, src.unitId, src.unit_id];
      for (let j = 0; j < rawIds.length; j++) {
        const rawId = rawIds[j];
        if (rawId === undefined || rawId === null) continue;
        addCandidate(rawId);
        if (typeof rawId === 'string') {
          const trimmedId = rawId.trim();
          const strippedId = trimmedId.replace(/^unit_/i, '');
          if (strippedId && strippedId !== trimmedId) {
            addCandidate(strippedId);
          }
          if (/^\d+$/.test(strippedId)) {
            const numId = Number(strippedId);
            addCandidate(String(numId));
            addCandidate(numId);
          }
        } else if (typeof rawId === 'number' && Number.isFinite(rawId)) {
          addCandidate(String(rawId));
        }
      }
    }

    // 5. Unit name lookup: unitObj.name, unitObj.unitName, unitObj.unit.name, aiData[unitKey].name
    for (let i = 0; i < objSources.length; i++) {
      const src = objSources[i];
      if (typeof src.name === 'string') addCandidate(src.name);
      if (typeof src.unitName === 'string') addCandidate(src.unitName);
    }
    if (aiData && cleanKey && typeof aiData[cleanKey] === 'object' && typeof aiData[cleanKey].name === 'string') {
      addCandidate(aiData[cleanKey].name);
    }

    // Tier 1: Direct Key Lookup via registry.getUnit(...)
    if (typeof registry.getUnit === 'function') {
      for (let i = 0; i < candidateKeys.length; i++) {
        const regUnit = registry.getUnit(candidateKeys[i]);
        const hp = extractRegistryUnitMaxHealth(regUnit);
        if (hp !== null) {
          return hp;
        }
      }
    }

    // Tier 2: Normalized Registry Scan Fallback via registry.getAllUnits()
    if (typeof registry.getAllUnits === 'function') {
      const allUnits = registry.getAllUnits();
      if (Array.isArray(allUnits) && allUnits.length > 0) {
        let targetCanonicalKey = null;
        if (cleanKey) {
          if (/^unit_\d+$/i.test(cleanKey)) {
            targetCanonicalKey = cleanKey.toLowerCase();
          } else if (/^\d+$/.test(cleanKey)) {
            targetCanonicalKey = 'unit_' + cleanKey.padStart(3, '0');
          } else if (utils && typeof utils.normalizeUnitKey === 'function') {
            targetCanonicalKey = utils.normalizeUnitKey(cleanKey, aiData);
          }
        }
        if (!targetCanonicalKey && unitObj && utils && typeof utils.normalizeUnitKey === 'function') {
          targetCanonicalKey = utils.normalizeUnitKey(unitObj, aiData);
        }

        const targetNamesLower = new Set();
        for (let i = 0; i < objSources.length; i++) {
          const src = objSources[i];
          if (typeof src.name === 'string' && src.name.trim()) {
            targetNamesLower.add(src.name.trim().toLowerCase());
          }
          if (typeof src.unitName === 'string' && src.unitName.trim()) {
            targetNamesLower.add(src.unitName.trim().toLowerCase());
          }
        }
        if (aiData && cleanKey && typeof aiData[cleanKey] === 'object' && typeof aiData[cleanKey].name === 'string') {
          const metaName = aiData[cleanKey].name.trim().toLowerCase();
          if (metaName) targetNamesLower.add(metaName);
        }
        if (aiData && targetCanonicalKey && typeof aiData[targetCanonicalKey] === 'object' && typeof aiData[targetCanonicalKey].name === 'string') {
          const canonMetaName = aiData[targetCanonicalKey].name.trim().toLowerCase();
          if (canonMetaName) targetNamesLower.add(canonMetaName);
        }

        for (let i = 0; i < allUnits.length; i++) {
          const entry = allUnits[i];
          if (!entry || typeof entry !== 'object') continue;

          const hp = extractRegistryUnitMaxHealth(entry);
          if (hp === null) continue;

          let isMatch = false;

          if (targetCanonicalKey) {
            const normEntryKey = (utils && typeof utils.normalizeUnitKey === 'function')
              ? utils.normalizeUnitKey(entry, aiData)
              : null;
            if (normEntryKey && normEntryKey === targetCanonicalKey) {
              isMatch = true;
            } else if (entry.id !== undefined && entry.id !== null) {
              const entryIdStr = String(entry.id).trim();
              if (/^\d+$/.test(entryIdStr)) {
                if (('unit_' + entryIdStr.padStart(3, '0')) === targetCanonicalKey) {
                  isMatch = true;
                }
              } else {
                const m = entryIdStr.match(/^unit[_\-\s]*(\d+)(?:[_\-\s.].*)?$/i);
                if (m && m[1] && ('unit_' + m[1].padStart(3, '0')) === targetCanonicalKey) {
                  isMatch = true;
                }
              }
            }
          }

          if (!isMatch && targetNamesLower.size > 0 && typeof entry.name === 'string') {
            const entryNameLower = entry.name.trim().toLowerCase();
            if (entryNameLower && targetNamesLower.has(entryNameLower)) {
              isMatch = true;
            }
          }

          if (isMatch) {
            return hp;
          }
        }
      }
    }

    return null;
  }

  /**
   * Resolves effective max health for a unit object or canonical key in strict priority:
   *   1. Instance / runtime override (`main_stats.health_max`, `stats.health_max`,
   *      `stats.health`, or `health_max`).
   *   2. Dynamic `SystemUnitRegistry` two-tier lookup (`main_stats.health_max`).
   *   3. Static `aiData[unitKey].health_max` metadata fallback.
   *   4. `utils.getSafeStats(unitObj).health_max` or `400`.
   *
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} [aiData]
   * @param {Object} [utils]
   * @param {Object} [options]
   * @returns {number}
   */
  function getEffectiveMaxHealth(unitObj, unitKey, aiData, utils, options) {
    // 1. Instance / Runtime Override
    if (unitObj && typeof unitObj === 'object') {
      const target = (unitObj.unit && typeof unitObj.unit === 'object') ? unitObj.unit : unitObj;
      const ms = (target.main_stats && typeof target.main_stats === 'object') ? target.main_stats : null;
      const leg = (target.stats && typeof target.stats === 'object') ? target.stats : null;
      const rawHp = Number(
        (ms && ms.health_max !== undefined ? ms.health_max : undefined) ??
        (leg && leg.health_max !== undefined ? leg.health_max : undefined) ??
        (leg && leg.health !== undefined ? leg.health : undefined) ??
        target.health_max
      );
      if (Number.isFinite(rawHp) && rawHp > 0) {
        return rawHp;
      }
    }

    const resolvedUnitKey = (typeof unitKey === 'string' && unitKey.trim())
      ? unitKey.trim()
      : ((utils && typeof utils.normalizeUnitKey === 'function' && unitObj)
          ? utils.normalizeUnitKey(unitObj, aiData)
          : null);

    // 2. Dynamic Source: SystemUnitRegistry
    const registry = resolveSystemUnitRegistry(options);
    if (registry) {
      const registryHp = resolveUnitMaxHealthFromRegistry(unitObj, resolvedUnitKey, aiData, utils, registry);
      if (registryHp !== null && Number.isFinite(registryHp) && registryHp > 0) {
        return registryHp;
      }
    }

    // 3. Static Metadata Fallback: aiData
    if (aiData && resolvedUnitKey && typeof aiData[resolvedUnitKey] === 'object') {
      const metaHp = Number(aiData[resolvedUnitKey].health_max);
      if (Number.isFinite(metaHp) && metaHp > 0) {
        return metaHp;
      }
    }

    // 4. Safe Utility & Default Fallback
    if (utils && typeof utils.getSafeStats === 'function') {
      const safeStats = utils.getSafeStats(unitObj);
      const safeHp = safeStats ? Number(safeStats.health_max) : NaN;
      if (Number.isFinite(safeHp) && safeHp > 0) {
        return safeHp;
      }
    }

    return 400;
  }

  /**
   * Checks whether a unit is a fragile (`health_max <= 400`) ranged backliner
   * (`artillery` or `summoner`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @param {Object} [options]
   * @param {string|null} [knownRole]
   * @param {number} [knownMaxHp]
   * @returns {boolean}
   */
  function isFragileRangedFrontlineUnit(unitObj, unitKey, aiData, utils, options, knownRole, knownMaxHp) {
    const role = knownRole || (
      (utils && typeof utils.resolveCanonicalUnitRole === 'function')
        ? utils.resolveCanonicalUnitRole(unitObj, unitKey, aiData)
        : null
    );
    if (role !== 'artillery' && role !== 'summoner') {
      return false;
    }
    const maxHp = (typeof knownMaxHp === 'number' && Number.isFinite(knownMaxHp) && knownMaxHp > 0)
      ? knownMaxHp
      : getEffectiveMaxHealth(unitObj, unitKey, aiData, utils, options);
    return maxHp <= FRAGILE_RANGED_FRONTLINE_HEALTH_THRESHOLD;
  }

  /**
   * Lightweight inline fallback utility implementation when `EnemyAIUtils` is not
   * loaded in a standalone test environment.
   * @returns {Object}
   */
  function buildSafeFallbackUtils() {
    const VALID_SLOTS = Object.freeze(['left-front', 'left-back', 'right-front', 'right-back']);
    const FRONTLINE_ROLES = new Set(['tank', 'defender', 'bruiser', 'fighter', 'melee', 'warrior', 'vanguard']);
    const BACKLINE_ROLES = new Set(['artillery', 'summoner', 'ranged', 'burst', 'ranger', 'mage', 'marksman', 'support', 'healer']);
    const PROTECTIVE_AURA_TAGS = new Set(['damage_reduction_aura', 'armor_aura', 'defense_aura', 'passive_aura']);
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

    function clamp(val, min, max) {
      if (!Number.isFinite(val)) return min;
      if (val < min) return min;
      if (val > max) return max;
      return val;
    }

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

    function normalizeUnitKey(unitOrId, aiData) {
      if (unitOrId === null || unitOrId === undefined) return null;
      const target = (typeof unitOrId === 'object' && unitOrId.unit && typeof unitOrId.unit === 'object') ? unitOrId.unit : unitOrId;
      const rawId = (typeof target === 'object') ? (target.id ?? target.unitId ?? target.unit_id) : target;
      const rawName = (typeof target === 'object') ? (target.name || target.unitName || null) : null;
      const dataset = resolveAiData(null, aiData);

      function byName(name) {
        if (!name || !dataset || typeof dataset !== 'object') return null;
        const cleaned = String(name).trim().toLowerCase().replace(/\.js$/i, '');
        if (!cleaned) return null;
        const keys = Object.keys(dataset);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (!/^unit_\d+$/i.test(k)) continue;
          const entry = dataset[k];
          if (entry && typeof entry.name === 'string' && entry.name.trim().toLowerCase() === cleaned) {
            return k.toLowerCase();
          }
        }
        return null;
      }

      if (rawId !== null && rawId !== undefined) {
        const str = String(rawId).trim();
        if (/^\d+$/.test(str)) return 'unit_' + str.padStart(3, '0');
        const m = str.match(/^unit[_\-\s]*(\d+)(?:[_\-\s.].*)?$/i);
        if (m && m[1]) return 'unit_' + m[1].padStart(3, '0');
        const found = byName(str);
        if (found) return found;
      }
      return rawName ? byName(rawName) : null;
    }

    function normalizeSlotPosition(rawPos) {
      if (typeof rawPos !== 'string') return null;
      const p = rawPos.trim().toLowerCase();
      return VALID_SLOTS.indexOf(p) !== -1 ? p : null;
    }

    function parseLaneSide(rawLane) {
      if (rawLane === null || rawLane === undefined) return null;
      const str = String(rawLane).trim().toLowerCase();
      if (!str) return null;
      if (str.startsWith('left') || str === '1') return 'left';
      if (str.startsWith('right') || str === '2') return 'right';
      return null;
    }

    function normalizeWinner(rawWinner) {
      if (typeof rawWinner !== 'string') return null;
      const w = rawWinner.trim().toLowerCase();
      if (w === 'user' || w === 'player') return 'user';
      if (w === 'enemy' || w === 'ai') return 'enemy';
      if (w === 'draw' || w === 'tie') return 'draw';
      return null;
    }

    function resolveCanonicalUnitRole(unitObj, unitKey, aiData) {
      const meta = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
      const rawRole = (meta && typeof meta.role === 'string' && meta.role.trim())
        ? meta.role.trim().toLowerCase()
        : ((unitObj && typeof unitObj.role === 'string' && unitObj.role.trim()) ? unitObj.role.trim().toLowerCase() : '');
      if (!rawRole) return null;
      if (rawRole === 'tank' || rawRole === 'bruiser' || rawRole === 'artillery' || rawRole === 'summoner') return rawRole;
      if (rawRole === 'defender') return 'tank';
      if (FRONTLINE_ROLES.has(rawRole)) return 'bruiser';
      if (rawRole === 'support' || rawRole === 'healer') return 'summoner';
      if (BACKLINE_ROLES.has(rawRole)) return 'artillery';
      return null;
    }

    function getNeutralScore(aiData) {
      if (aiData && aiData.meta && typeof aiData.meta.neutral_score === 'number' && Number.isFinite(aiData.meta.neutral_score)) {
        return aiData.meta.neutral_score;
      }
      return 50;
    }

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

      const role = resolveCanonicalUnitRole(unit, unitKey, aiData);
      if (role === 'tank') return { front: 90, back: 25, solo_lane: neutral };
      if (role === 'bruiser') return { front: 76, back: 26, solo_lane: 72 };
      if (role === 'artillery') return { front: 16, back: 92, solo_lane: 45 };
      if (role === 'summoner') return { front: 22, back: 88, solo_lane: 68 };
      return { front: neutral, back: neutral, solo_lane: neutral };
    }

    function getMatchupScore(aiData, sKey, tKey, metric) {
      const neutral = getNeutralScore(aiData);
      if (!aiData || !sKey || !tKey) return neutral;

      const row = aiData[sKey];
      if (!row || typeof row !== 'object') return neutral;

      const matchups = (row.matchups && typeof row.matchups === 'object') ? row.matchups : row;
      const cell = matchups[tKey];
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

    function extractUniqueUnitKeys(rawUnits, aiData) {
      if (!rawUnits || typeof rawUnits !== 'object') return [];
      const list = Array.isArray(rawUnits) ? rawUnits : Object.values(rawUnits);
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

    function extractDeployedEntries(sideData, aiData) {
      if (!sideData || typeof sideData !== 'object' || !sideData.deployed_units) return [];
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
          result.push({
            unitKey: unitKey,
            position: pos,
            lane: pos ? (pos.startsWith('left-') ? 'left' : 'right') : null,
            row: pos ? (pos.endsWith('-front') ? 'front' : 'back') : null,
            role: resolveCanonicalUnitRole(unitObj, unitKey, aiData),
            rawUnit: unitObj
          });
        }
      }
      return result;
    }

    function classifySideDeployment(deployedEntries) {
      let leftCount = 0;
      let rightCount = 0;
      for (let i = 0; i < deployedEntries.length; i++) {
        if (deployedEntries[i].lane === 'left') leftCount++;
        else if (deployedEntries[i].lane === 'right') rightCount++;
      }
      const total = leftCount + rightCount;
      if (total === 0) {
        return { leftCount: 0, rightCount: 0, formation: null, primaryLane: null, laneDistribution: null };
      }
      const formation = (leftCount > 0 && rightCount > 0) ? 'split-lane' : 'same-lane';
      const primaryLane = leftCount > rightCount ? 'left' : (rightCount > leftCount ? 'right' : 'split');
      const laneDistribution = leftCount > rightCount ? 'left-heavy' : (rightCount > leftCount ? 'right-heavy' : 'split');
      return {
        leftCount: leftCount,
        rightCount: rightCount,
        formation: formation,
        primaryLane: primaryLane,
        laneDistribution: laneDistribution
      };
    }

    return {
      VALID_SLOTS: VALID_SLOTS,
      DEFAULT_NEUTRAL_SCORE: 50,
      MAX_HISTORY_SCORE_ADJUSTMENT: DEFAULT_MAX_HISTORY_ADJUSTMENT,
      FRONTLINE_ROLES: FRONTLINE_ROLES,
      BACKLINE_ROLES: BACKLINE_ROLES,
      PROTECTIVE_AURA_TAGS: PROTECTIVE_AURA_TAGS,
      clamp: clamp,
      hydrateAiDataset: hydrateAiDataset,
      resolveAiData: resolveAiData,
      resolveMatchHistory: function (options, extra) {
        if (Array.isArray(extra)) return extra.slice();
        if (Array.isArray(options)) return options.slice();
        if (options && Array.isArray(options.matchHistory)) return options.matchHistory.slice();
        return [];
      },
      normalizeUnitKey: normalizeUnitKey,
      normalizeSlotPosition: normalizeSlotPosition,
      parseLaneSide: parseLaneSide,
      normalizeWinner: normalizeWinner,
      resolveCanonicalUnitRole: resolveCanonicalUnitRole,
      getNeutralScore: getNeutralScore,
      getSafeStats: function (unit) {
        const ms = (unit && typeof unit.main_stats === 'object' && unit.main_stats) || {};
        return {
          health_max: Number.isFinite(Number(ms.health_max)) ? Number(ms.health_max) : 400,
          defense: Number.isFinite(Number(ms.defense)) ? Number(ms.defense) : 10,
          attack_damage: Number.isFinite(Number(ms.attack_damage)) ? Number(ms.attack_damage) : 40,
          attack_range: Number.isFinite(Number(ms.attack_range)) ? Number(ms.attack_range) : 1
        };
      },
      getSlotProfile: getSlotProfile,
      getMatchupScore: getMatchupScore,
      getUnitTagProfile: function (aiData, unitKey) {
        const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
        return {
          traits: (entry && Array.isArray(entry.traits)) ? entry.traits : [],
          counters: (entry && Array.isArray(entry.counters)) ? entry.counters : [],
          weak_to: (entry && Array.isArray(entry.weak_to)) ? entry.weak_to : []
        };
      },
      hasAnyTraitInSet: function (traits, targetSet) {
        if (!Array.isArray(traits) || traits.length === 0 || !targetSet || typeof targetSet.has !== 'function') {
          return false;
        }
        for (let i = 0; i < traits.length; i++) {
          if (targetSet.has(traits[i])) return true;
        }
        return false;
      },
      extractUniqueUnitKeys: extractUniqueUnitKeys,
      makePairKey: makePipePairKey,
      extractDeployedEntries: extractDeployedEntries,
      getOrderedValidRounds: function (rawHistory, aiData) {
        if (!Array.isArray(rawHistory) || rawHistory.length === 0) return [];
        const list = [];
        for (let i = 0; i < rawHistory.length; i++) {
          const entry = rawHistory[i];
          if (!entry || typeof entry !== 'object') continue;
          const winner = normalizeWinner(entry.winner);
          if (!winner) continue;
          const uDep = extractDeployedEntries(entry.user_data, aiData);
          const eDep = extractDeployedEntries(entry.enemy_data, aiData);
          if (uDep.length === 0 || eDep.length === 0) continue;
          const rc = Number(entry.round_count);
          list.push({
            entry: entry,
            idx: i,
            roundCount: Number.isFinite(rc) ? rc : (i + 1),
            winner: winner,
            userDeployed: uDep,
            enemyDeployed: eDep
          });
        }
        list.sort(function (a, b) {
          return a.roundCount !== b.roundCount ? (a.roundCount - b.roundCount) : (a.idx - b.idx);
        });
        return list;
      },
      classifySideDeployment: classifySideDeployment,
      computeRoundDurationSec: function () { return null; }
    };
  }

  let cachedFallbackUtils = null;

  /**
   * Resolves `EnemyAIUtils` dynamically at runtime across explicit options,
   * global scopes, or CommonJS `require('./enemy_ai_utils.js')`, falling back
   * cleanly without throwing if loaded standalone.
   * @param {Object} [options]
   * @returns {Object}
   */
  function resolveAiUtils(options) {
    if (options && typeof options === 'object' && options.aiUtils && typeof options.aiUtils === 'object') {
      return options.aiUtils;
    }
    if (typeof EnemyAIUtils !== 'undefined' && EnemyAIUtils && typeof EnemyAIUtils === 'object') {
      return EnemyAIUtils;
    }
    if (typeof globalThis !== 'undefined' && globalThis.EnemyAIUtils && typeof globalThis.EnemyAIUtils === 'object') {
      return globalThis.EnemyAIUtils;
    }
    if (typeof window !== 'undefined' && window.EnemyAIUtils && typeof window.EnemyAIUtils === 'object') {
      return window.EnemyAIUtils;
    }
    if (typeof self !== 'undefined' && self.EnemyAIUtils && typeof self.EnemyAIUtils === 'object') {
      return self.EnemyAIUtils;
    }
    if (root && typeof root === 'object' && root.EnemyAIUtils && typeof root.EnemyAIUtils === 'object') {
      return root.EnemyAIUtils;
    }
    if (typeof require === 'function') {
      try {
        const mod = require('./enemy_ai_utils.js');
        if (mod && typeof mod === 'object') {
          return mod.EnemyAIUtils || mod;
        }
      } catch (err) {
        // Ignore missing module in browser or alternate directory layouts
      }
    }
    if (!cachedFallbackUtils) {
      cachedFallbackUtils = buildSafeFallbackUtils();
    }
    return cachedFallbackUtils;
  }

  /**
   * Resolves lane side (`'left'` | `'right'` | `null`) from a slot position or lane string.
   * @param {*} slotOrLane
   * @param {Object} [utils]
   * @returns {'left'|'right'|null}
   */
  function resolveLaneSide(slotOrLane, utils) {
    if (utils && typeof utils.parseLaneSide === 'function') {
      const parsed = utils.parseLaneSide(slotOrLane);
      if (parsed === 'left' || parsed === 'right') {
        return parsed;
      }
    }
    if (typeof slotOrLane === 'string') {
      const s = slotOrLane.trim().toLowerCase();
      if (s.startsWith('left') || s === '1') return 'left';
      if (s.startsWith('right') || s === '2') return 'right';
    }
    return null;
  }

  /**
   * Collects merged trait list from both `aiData[unitKey].traits` and runtime `unitObj.traits`.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object|null} unitObj
   * @param {Object} utils
   * @returns {Array<string>}
   */
  function getCombinedUnitTraits(aiData, unitKey, unitObj, utils) {
    const tagProf = (utils && typeof utils.getUnitTagProfile === 'function')
      ? utils.getUnitTagProfile(aiData, unitKey)
      : { traits: [] };
    const merged = Array.isArray(tagProf.traits) ? tagProf.traits.slice() : [];
    const target = (unitObj && typeof unitObj === 'object' && unitObj.unit && typeof unitObj.unit === 'object')
      ? unitObj.unit
      : unitObj;
    if (target && Array.isArray(target.traits)) {
      for (let i = 0; i < target.traits.length; i++) {
        if (merged.indexOf(target.traits[i]) === -1) {
          merged.push(target.traits[i]);
        }
      }
    }
    return merged;
  }

  /**
   * Checks whether `traits` includes at least one trait in `targetSet`.
   * @param {Array<string>} traits
   * @param {Set<string>} targetSet
   * @param {Object} [utils]
   * @returns {boolean}
   */
  function hasTraitFromSet(traits, targetSet, utils) {
    if (utils && typeof utils.hasAnyTraitInSet === 'function') {
      return utils.hasAnyTraitInSet(traits, targetSet);
    }
    if (!Array.isArray(traits) || traits.length === 0 || !targetSet || typeof targetSet.has !== 'function') {
      return false;
    }
    for (let i = 0; i < traits.length; i++) {
      if (targetSet.has(traits[i])) return true;
    }
    return false;
  }

  /**
   * Checks whether a unit is an aura-bearing tank (`role === 'tank'` or `'unit_013'`
   * carrying any tag in `PROTECTIVE_AURA_TAGS` or `PROTECTIVE_AURA_FALLBACK_TAGS`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @param {string|null} [knownRole]
   * @returns {boolean}
   */
  function isProtectiveAuraTank(unitObj, unitKey, aiData, utils, knownRole) {
    const role = knownRole || (
      (utils && typeof utils.resolveCanonicalUnitRole === 'function')
        ? utils.resolveCanonicalUnitRole(unitObj, unitKey, aiData)
        : null
    );
    if (role !== 'tank') return false;

    const traits = getCombinedUnitTraits(aiData, unitKey, unitObj, utils);
    const sharedAuraTags = (utils && utils.PROTECTIVE_AURA_TAGS instanceof Set)
      ? utils.PROTECTIVE_AURA_TAGS
      : PROTECTIVE_AURA_FALLBACK_TAGS;

    if (hasTraitFromSet(traits, sharedAuraTags, utils)) {
      return true;
    }
    if (hasTraitFromSet(traits, PROTECTIVE_AURA_FALLBACK_TAGS, utils)) {
      return true;
    }
    return unitKey === 'unit_013';
  }

  /**
   * Checks whether a unit is a `damage_redirect` defender (`unitKey === 'unit_009'`
   * or `traits` includes `'damage_redirect'`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasDamageRedirectUnit(unitObj, unitKey, aiData, utils) {
    if (unitKey === 'unit_009') return true;
    const traits = getCombinedUnitTraits(aiData, unitKey, unitObj, utils);
    return hasTraitFromSet(traits, DAMAGE_REDIRECT_TAGS, utils);
  }

  /**
   * Checks whether a unit is a `global_silence` caster (`unitKey === 'unit_036'`
   * or `traits` includes `'global_silence'`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasGlobalSilenceUnit(unitObj, unitKey, aiData, utils) {
    if (unitKey === 'unit_036') return true;
    const traits = getCombinedUnitTraits(aiData, unitKey, unitObj, utils);
    return hasTraitFromSet(traits, GLOBAL_SILENCE_TAGS, utils);
  }

  /**
   * Checks whether a unit is `Shinobi` / `'unopposed_flank'` (`unitKey === 'unit_025'`
   * or `traits` includes `'unopposed_flank'`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasUnopposedFlankUnit(unitObj, unitKey, aiData, utils) {
    if (unitKey === 'unit_025') return true;
    const traits = getCombinedUnitTraits(aiData, unitKey, unitObj, utils);
    return hasTraitFromSet(traits, UNOPPOSED_FLANK_TAGS, utils);
  }

  /**
   * Checks whether a unit is `Houndmaster` / `'cross_lane_swarm'` (`unitKey === 'unit_032'`
   * or `traits` includes `'cross_lane_swarm'`).
   * @param {Object|null} unitObj
   * @param {string|null} unitKey
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasCrossLaneSwarmUnit(unitObj, unitKey, aiData, utils) {
    if (unitKey === 'unit_032') return true;
    const traits = getCombinedUnitTraits(aiData, unitKey, unitObj, utils);
    return hasTraitFromSet(traits, CROSS_LANE_SWARM_TAGS, utils);
  }

  /**
   * Checks whether a role token represents a frontline archetype (`tank` or `bruiser`).
   * @param {string|null} role
   * @returns {boolean}
   */
  function isFrontlineCanonicalRole(role) {
    return role === 'tank' || role === 'bruiser';
  }

  /**
   * Checks whether a role token represents a backline carry archetype (`artillery` or `summoner`).
   * @param {string|null} role
   * @returns {boolean}
   */
  function isBacklineCarryRole(role) {
    return role === 'artillery' || role === 'summoner';
  }

  // ===========================================================================
  // 2. FOUR ANALYTICAL DIMENSIONS (RECENCY-WEIGHTED: w_i = Math.pow(0.78, roundsAgo))
  // ===========================================================================

  /**
   * Dimension 1: Analyzes User Deployment Patterns (`laneBias`, `formationBias`,
   * `slotOccupancy`, `dominantSlot`, `noFrontlineRate`, `noFrontlineSplitBacklineRate`,
   * `redirectSplitCarryRate`, `preferredSameLaneSide`, `frontBackInversionRate`) with
   * both recency weights (`w_i = Math.pow(0.78, roundsAgo)`) and raw counts.
   * @param {Array<Object>} parsedRounds
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {Object}
   */
  function analyzeUserDeploymentPatterns(parsedRounds, aiData, utils) {
    let leftWeight = 0;
    let rightWeight = 0;
    let rawLeftCount = 0;
    let rawRightCount = 0;

    let sameLaneWeight = 0;
    let splitLaneWeight = 0;
    let rawSameLaneCount = 0;
    let rawSplitLaneCount = 0;

    let sameLaneLeftWeight = 0;
    let sameLaneRightWeight = 0;

    const slotWeights = {
      'left-front': 0,
      'left-back': 0,
      'right-front': 0,
      'right-back': 0
    };
    let totalSlotWeight = 0;

    let checkedPositionWeight = 0;
    let invertedPositionWeight = 0;

    let totalRoundWeight = 0;
    let noFrontlineRoundWeight = 0;
    let noFrontlineSplitBacklineWeight = 0;
    let redirectSplitCarryRoundWeight = 0;

    for (let i = 0; i < parsedRounds.length; i++) {
      const r = parsedRounds[i];
      const w = r.weight;
      const deployed = r.userDeployed;

      totalRoundWeight += w;
      let hasFrontlineInRound = false;
      let deployedLeftInRound = false;
      let deployedRightInRound = false;
      const redirectLanes = { left: false, right: false };
      const carryLanes = { left: false, right: false };

      for (let d = 0; d < deployed.length; d++) {
        const item = deployed[d];
        if (item.lane === 'left') {
          leftWeight += w;
          rawLeftCount += 1;
          deployedLeftInRound = true;
        } else if (item.lane === 'right') {
          rightWeight += w;
          rawRightCount += 1;
          deployedRightInRound = true;
        }

        if (item.position && Object.prototype.hasOwnProperty.call(slotWeights, item.position)) {
          slotWeights[item.position] += w;
          totalSlotWeight += w;
        }

        if (isFrontlineCanonicalRole(item.role)) {
          hasFrontlineInRound = true;
        }

        if (item.lane === 'left' || item.lane === 'right') {
          if (hasDamageRedirectUnit(item.rawUnit, item.unitKey, aiData, utils)) {
            redirectLanes[item.lane] = true;
          }
          if (isBacklineCarryRole(item.role)) {
            carryLanes[item.lane] = true;
          }
        }

        if (item.row && item.role) {
          checkedPositionWeight += w;
          const isFrontRole = (item.role === 'tank' || item.role === 'bruiser' || utils.FRONTLINE_ROLES.has(item.role));
          const isBackRole = (item.role === 'artillery' || item.role === 'summoner' || utils.BACKLINE_ROLES.has(item.role));
          if ((isFrontRole && item.row === 'back') || (isBackRole && item.row === 'front')) {
            invertedPositionWeight += w;
          }
        }
      }

      if (!hasFrontlineInRound) {
        noFrontlineRoundWeight += w;
        if (deployedLeftInRound && deployedRightInRound) {
          noFrontlineSplitBacklineWeight += w;
        }
      }

      if ((redirectLanes.left && carryLanes.right) || (redirectLanes.right && carryLanes.left)) {
        redirectSplitCarryRoundWeight += w;
      }

      if (deployed.length >= 1 && r.userClass.formation) {
        if (r.userClass.formation === 'same-lane') {
          sameLaneWeight += w;
          rawSameLaneCount += 1;
          if (r.userClass.primaryLane === 'left') {
            sameLaneLeftWeight += w;
          } else if (r.userClass.primaryLane === 'right') {
            sameLaneRightWeight += w;
          }
        } else if (r.userClass.formation === 'split-lane') {
          splitLaneWeight += w;
          rawSplitLaneCount += 1;
        }
      }
    }

    const totalLaneWeight = leftWeight + rightWeight;
    const laneBias = totalLaneWeight > 0
      ? {
          left: Number((leftWeight / totalLaneWeight).toFixed(4)),
          right: Number((rightWeight / totalLaneWeight).toFixed(4)),
          rawLeftCount: rawLeftCount,
          rawRightCount: rawRightCount
        }
      : {
          left: 0.5,
          right: 0.5,
          rawLeftCount: 0,
          rawRightCount: 0
        };

    const totalFormWeight = sameLaneWeight + splitLaneWeight;
    const formationBias = totalFormWeight > 0
      ? {
          sameLane: Number((sameLaneWeight / totalFormWeight).toFixed(4)),
          splitLane: Number((splitLaneWeight / totalFormWeight).toFixed(4)),
          rawSameLaneCount: rawSameLaneCount,
          rawSplitLaneCount: rawSplitLaneCount
        }
      : {
          sameLane: 0.5,
          splitLane: 0.5,
          rawSameLaneCount: 0,
          rawSplitLaneCount: 0
        };

    const slotOccupancy = totalSlotWeight > 0
      ? {
          'left-front': Number((slotWeights['left-front'] / totalSlotWeight).toFixed(4)),
          'left-back': Number((slotWeights['left-back'] / totalSlotWeight).toFixed(4)),
          'right-front': Number((slotWeights['right-front'] / totalSlotWeight).toFixed(4)),
          'right-back': Number((slotWeights['right-back'] / totalSlotWeight).toFixed(4))
        }
      : {
          'left-front': 0.25,
          'left-back': 0.25,
          'right-front': 0.25,
          'right-back': 0.25
        };

    let dominantSlot = { slot: null, rate: 0 };
    if (totalSlotWeight > 0) {
      const candidateSlots = ['left-front', 'left-back', 'right-front', 'right-back'];
      let bestSlot = null;
      let bestRate = 0;
      for (let s = 0; s < candidateSlots.length; s++) {
        const slotName = candidateSlots[s];
        const share = slotOccupancy[slotName];
        if (share > bestRate) {
          bestRate = share;
          bestSlot = slotName;
        }
      }
      if (bestSlot && bestRate >= 0.40) {
        dominantSlot = {
          slot: bestSlot,
          rate: bestRate
        };
      }
    }

    const noFrontlineRate = totalRoundWeight > 0
      ? Number((noFrontlineRoundWeight / totalRoundWeight).toFixed(4))
      : 0;

    const noFrontlineSplitBacklineRate = totalRoundWeight > 0
      ? Number((noFrontlineSplitBacklineWeight / totalRoundWeight).toFixed(4))
      : 0;

    const redirectSplitCarryRate = totalRoundWeight > 0
      ? Number((redirectSplitCarryRoundWeight / totalRoundWeight).toFixed(4))
      : 0;

    let preferredSameLaneSide = 'balanced';
    const totalSameSide = sameLaneLeftWeight + sameLaneRightWeight;
    if (totalSameSide > 0) {
      if (sameLaneLeftWeight > sameLaneRightWeight * 1.15) {
        preferredSameLaneSide = 'left';
      } else if (sameLaneRightWeight > sameLaneLeftWeight * 1.15) {
        preferredSameLaneSide = 'right';
      }
    }

    const frontBackInversionRate = checkedPositionWeight > 0
      ? Number((invertedPositionWeight / checkedPositionWeight).toFixed(4))
      : 0;

    return {
      laneBias: laneBias,
      formationBias: formationBias,
      slotOccupancy: slotOccupancy,
      dominantSlot: dominantSlot,
      noFrontlineRate: noFrontlineRate,
      noFrontlineSplitBacklineRate: noFrontlineSplitBacklineRate,
      redirectSplitCarryRate: redirectSplitCarryRate,
      preferredSameLaneSide: preferredSameLaneSide,
      frontBackInversionRate: frontBackInversionRate
    };
  }

  /**
   * Dimension 2: Analyzes User Unit Match & Selection Patterns (`unitPickRates`,
   * `pairCoDeploymentRates`, `rolePreferences`, `postOutcomeBehavior`).
   * @param {Array<Object>} parsedRounds
   * @param {Object} utils
   * @returns {Object}
   */
  function analyzeUserUnitMatchPatterns(parsedRounds, utils) {
    const unitAccum = Object.create(null);
    const pairAccum = Object.create(null);

    const roleWeights = {
      tank: 0,
      bruiser: 0,
      artillery: 0,
      summoner: 0
    };
    let totalRoleWeight = 0;

    for (let i = 0; i < parsedRounds.length; i++) {
      const r = parsedRounds[i];
      const w = r.weight;
      const winner = r.winner;

      const deployedSet = Object.create(null);
      const deployedKeys = [];
      for (let d = 0; d < r.userDeployed.length; d++) {
        const entry = r.userDeployed[d];
        if (entry.unitKey && !deployedSet[entry.unitKey]) {
          deployedSet[entry.unitKey] = true;
          deployedKeys.push(entry.unitKey);
        }
        if (entry.role && Object.prototype.hasOwnProperty.call(roleWeights, entry.role)) {
          roleWeights[entry.role] += w;
          totalRoleWeight += w;
        }
      }

      // Offered pool = union of hand_units and deployed_units for this round
      const offeredSet = Object.create(null);
      const offeredKeys = [];
      for (let h = 0; h < r.userHandKeys.length; h++) {
        const hk = r.userHandKeys[h];
        if (!offeredSet[hk]) {
          offeredSet[hk] = true;
          offeredKeys.push(hk);
        }
      }
      for (let d = 0; d < deployedKeys.length; d++) {
        const dk = deployedKeys[d];
        if (!offeredSet[dk]) {
          offeredSet[dk] = true;
          offeredKeys.push(dk);
        }
      }

      // Single unit offered / deployed stats (with recency-weighted wins/draws)
      for (let o = 0; o < offeredKeys.length; o++) {
        const k = offeredKeys[o];
        if (!unitAccum[k]) {
          unitAccum[k] = {
            offered: 0,
            deployed: 0,
            wins: 0,
            draws: 0,
            weightedOffered: 0,
            weightedDeployed: 0,
            weightedWins: 0,
            weightedDraws: 0
          };
        }
        const rec = unitAccum[k];
        rec.offered += 1;
        rec.weightedOffered += w;

        if (deployedSet[k]) {
          rec.deployed += 1;
          rec.weightedDeployed += w;
          if (winner === 'user') {
            rec.wins += 1;
            rec.weightedWins += w;
          } else if (winner === 'draw') {
            rec.draws += 1;
            rec.weightedDraws += w;
          }
        }
      }

      // Pair co-offered / co-deployed stats
      for (let a = 0; a < offeredKeys.length - 1; a++) {
        for (let b = a + 1; b < offeredKeys.length; b++) {
          const kA = offeredKeys[a];
          const kB = offeredKeys[b];
          const pKey = makePipePairKey(kA, kB);

          if (!pairAccum[pKey]) {
            pairAccum[pKey] = {
              coOffered: 0,
              coDeployed: 0,
              wins: 0,
              draws: 0,
              weightedCoOffered: 0,
              weightedCoDeployed: 0,
              weightedWins: 0,
              weightedDraws: 0
            };
          }
          const pRec = pairAccum[pKey];
          pRec.coOffered += 1;
          pRec.weightedCoOffered += w;

          if (deployedSet[kA] && deployedSet[kB]) {
            pRec.coDeployed += 1;
            pRec.weightedCoDeployed += w;
            if (winner === 'user') {
              pRec.wins += 1;
              pRec.weightedWins += w;
            } else if (winner === 'draw') {
              pRec.draws += 1;
              pRec.weightedDraws += w;
            }
          }
        }
      }
    }

    const unitPickRates = {};
    const sortedUnitKeys = Object.keys(unitAccum).sort();
    for (let i = 0; i < sortedUnitKeys.length; i++) {
      const k = sortedUnitKeys[i];
      const rec = unitAccum[k];
      unitPickRates[k] = {
        offered: rec.offered,
        deployed: rec.deployed,
        pickRate: rec.offered > 0 ? Number((rec.deployed / rec.offered).toFixed(4)) : 0,
        weightedPickRate: rec.weightedOffered > 0 ? Number((rec.weightedDeployed / rec.weightedOffered).toFixed(4)) : 0,
        winRateWhenDeployed: rec.weightedDeployed > 0
          ? Number(((rec.weightedWins + 0.5 * rec.weightedDraws) / rec.weightedDeployed).toFixed(4))
          : 0
      };
    }

    const pairCoDeploymentRates = {};
    const sortedPairKeys = Object.keys(pairAccum).sort();
    for (let i = 0; i < sortedPairKeys.length; i++) {
      const pk = sortedPairKeys[i];
      const pRec = pairAccum[pk];
      pairCoDeploymentRates[pk] = {
        coOffered: pRec.coOffered,
        coDeployed: pRec.coDeployed,
        coDeployRate: pRec.coOffered > 0 ? Number((pRec.coDeployed / pRec.coOffered).toFixed(4)) : 0,
        weightedCoDeployRate: pRec.weightedCoOffered > 0 ? Number((pRec.weightedCoDeployed / pRec.weightedCoOffered).toFixed(4)) : 0,
        winRate: pRec.weightedCoDeployed > 0
          ? Number(((pRec.weightedWins + 0.5 * pRec.weightedDraws) / pRec.weightedCoDeployed).toFixed(4))
          : 0
      };
    }

    const rolePreferences = totalRoleWeight > 0
      ? {
          tank: Number((roleWeights.tank / totalRoleWeight).toFixed(4)),
          bruiser: Number((roleWeights.bruiser / totalRoleWeight).toFixed(4)),
          artillery: Number((roleWeights.artillery / totalRoleWeight).toFixed(4)),
          summoner: Number((roleWeights.summoner / totalRoleWeight).toFixed(4))
        }
      : {
          tank: 0.25,
          bruiser: 0.25,
          artillery: 0.25,
          summoner: 0.25
        };

    // Post-outcome behavioral transitions across consecutive concluded rounds
    let afterWinSamples = 0;
    let afterWinOppWeight = 0;
    let afterWinSameLaneWeight = 0;
    let afterWinSameFormWeight = 0;
    let afterWinRepeatWeight = 0;
    let afterWinUnitOppWeight = 0;
    let afterWinRetainUnitWeight = 0;

    let afterLossSamples = 0;
    let afterLossOppWeight = 0;
    let afterLossSwitchLaneWeight = 0;
    let afterLossSwitchFormWeight = 0;

    for (let i = 1; i < parsedRounds.length; i++) {
      const prev = parsedRounds[i - 1];
      const curr = parsedRounds[i];
      const w = curr.weight;

      if (!prev.userClass.formation || !curr.userClass.formation) continue;

      if (prev.winner === 'user') {
        afterWinSamples += 1;
        afterWinOppWeight += w;
        const sameForm = (curr.userClass.formation === prev.userClass.formation) ? 1 : 0;
        const sameLane = (curr.userClass.primaryLane === prev.userClass.primaryLane) ? 1 : 0;
        afterWinSameLaneWeight += w * sameLane;
        afterWinSameFormWeight += w * sameForm;
        afterWinRepeatWeight += w * (0.5 * sameForm + 0.5 * sameLane);

        const prevKeys = [];
        const prevSet = Object.create(null);
        for (let d = 0; d < prev.userDeployed.length; d++) {
          const uk = prev.userDeployed[d].unitKey;
          if (uk && !prevSet[uk]) {
            prevSet[uk] = true;
            prevKeys.push(uk);
          }
        }
        if (prevKeys.length > 0) {
          const currSet = Object.create(null);
          for (let d = 0; d < curr.userDeployed.length; d++) {
            const uk = curr.userDeployed[d].unitKey;
            if (uk) currSet[uk] = true;
          }
          let retained = 0;
          for (let k = 0; k < prevKeys.length; k++) {
            if (currSet[prevKeys[k]]) retained += 1;
          }
          afterWinUnitOppWeight += w;
          afterWinRetainUnitWeight += w * (retained / prevKeys.length);
        }
      } else if (prev.winner === 'enemy') {
        afterLossSamples += 1;
        afterLossOppWeight += w;
        if (curr.userClass.primaryLane !== prev.userClass.primaryLane) {
          afterLossSwitchLaneWeight += w;
        }
        if (curr.userClass.formation !== prev.userClass.formation) {
          afterLossSwitchFormWeight += w;
        }
      }
    }

    const latest = parsedRounds.length > 0 ? parsedRounds[parsedRounds.length - 1] : null;
    const lastUserPrimaryLane = latest ? latest.userClass.primaryLane : null;
    let lastUserLaneStreakCount = 0;
    if (lastUserPrimaryLane === 'left' || lastUserPrimaryLane === 'right') {
      for (let i = parsedRounds.length - 1; i >= 0; i--) {
        if (parsedRounds[i].userClass.primaryLane === lastUserPrimaryLane) {
          lastUserLaneStreakCount += 1;
        } else {
          break;
        }
      }
    }

    const lastUserDeployedKeys = [];
    if (latest && Array.isArray(latest.userDeployed)) {
      const seenLast = Object.create(null);
      for (let d = 0; d < latest.userDeployed.length; d++) {
        const uk = latest.userDeployed[d].unitKey;
        if (uk && !seenLast[uk]) {
          seenLast[uk] = true;
          lastUserDeployedKeys.push(uk);
        }
      }
    }

    const postOutcomeBehavior = {
      afterUserWinSameLaneRate: afterWinOppWeight > 0
        ? Number((afterWinSameLaneWeight / afterWinOppWeight).toFixed(4))
        : 0.5,
      afterUserWinSameFormationRate: afterWinOppWeight > 0
        ? Number((afterWinSameFormWeight / afterWinOppWeight).toFixed(4))
        : 0.5,
      afterWinSamples: afterWinSamples,
      afterUserWinRepeatRate: afterWinOppWeight > 0
        ? Number((afterWinRepeatWeight / afterWinOppWeight).toFixed(4))
        : 0.5,
      afterUserWinRetainUnitRate: afterWinUnitOppWeight > 0
        ? Number((afterWinRetainUnitWeight / afterWinUnitOppWeight).toFixed(4))
        : 0.5,
      afterUserLossSwitchLaneRate: afterLossOppWeight > 0
        ? Number((afterLossSwitchLaneWeight / afterLossOppWeight).toFixed(4))
        : 0.5,
      afterUserLossSwitchFormationRate: afterLossOppWeight > 0
        ? Number((afterLossSwitchFormWeight / afterLossOppWeight).toFixed(4))
        : 0.5,
      afterLossSamples: afterLossSamples,
      lastRoundWinner: latest ? latest.winner : null,
      lastUserFormation: latest ? latest.userClass.formation : null,
      lastUserPrimaryLane: lastUserPrimaryLane,
      lastUserLaneStreakCount: lastUserLaneStreakCount,
      lastUserDeployedKeys: lastUserDeployedKeys
    };

    return {
      unitPickRates: unitPickRates,
      pairCoDeploymentRates: pairCoDeploymentRates,
      rolePreferences: rolePreferences,
      postOutcomeBehavior: postOutcomeBehavior
    };
  }

  /**
   * Creates an empty stat bucket for formation/lane/unit/pair effectiveness tracking.
   * @returns {Object}
   */
  function createOutcomeBucket() {
    return {
      rounds: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      weightedRounds: 0,
      weightedWins: 0,
      weightedDraws: 0,
      contestedRounds: 0,
      contestedWins: 0,
      contestedLosses: 0,
      contestedDraws: 0,
      weightedContestedRounds: 0,
      weightedContestedWins: 0,
      weightedContestedDraws: 0
    };
  }

  /**
   * Records a single round outcome into a bucket.
   * @param {Object} bucket
   * @param {number} weight
   * @param {boolean} isWin
   * @param {boolean} isLoss
   * @param {boolean} isDraw
   * @param {boolean} isContested
   */
  function recordOutcomeInBucket(bucket, weight, isWin, isLoss, isDraw, isContested) {
    bucket.rounds += 1;
    bucket.weightedRounds += weight;
    if (isWin) {
      bucket.wins += 1;
      bucket.weightedWins += weight;
    } else if (isLoss) {
      bucket.losses += 1;
    } else if (isDraw) {
      bucket.draws += 1;
      bucket.weightedDraws += weight;
    }

    if (isContested) {
      bucket.contestedRounds += 1;
      bucket.weightedContestedRounds += weight;
      if (isWin) {
        bucket.contestedWins += 1;
        bucket.weightedContestedWins += weight;
      } else if (isLoss) {
        bucket.contestedLosses += 1;
      } else if (isDraw) {
        bucket.contestedDraws += 1;
        bucket.weightedContestedDraws += weight;
      }
    }
  }

  /**
   * Finalizes a bucket into clean public properties.
   * @param {Object} bucket
   * @returns {Object}
   */
  function finalizeOutcomeBucket(bucket) {
    const winRate = bucket.weightedRounds > 0
      ? Number(((bucket.weightedWins + 0.5 * bucket.weightedDraws) / bucket.weightedRounds).toFixed(4))
      : 0.5;
    const contestedWinRate = bucket.weightedContestedRounds > 0
      ? Number(((bucket.weightedContestedWins + 0.5 * bucket.weightedContestedDraws) / bucket.weightedContestedRounds).toFixed(4))
      : 0.5;
    return {
      rounds: bucket.rounds,
      wins: bucket.wins,
      losses: bucket.losses,
      draws: bucket.draws,
      winRate: winRate,
      contestedRounds: bucket.contestedRounds,
      contestedWins: bucket.contestedWins,
      contestedLosses: bucket.contestedLosses,
      contestedDraws: bucket.contestedDraws,
      contestedWinRate: contestedWinRate
    };
  }

  /**
   * Dimension 3: Analyzes AI Deployment Effectiveness from `enemy_data.deployed_units`
   * and `winner`:
   * - Win/loss record by AI `formationType` (`same-lane` vs `split-lane`) overall
   *   and segmented against user `same-lane` vs `split-lane`.
   * - Win/loss record by AI deployed unit pairs (canonical sorted `unitKey1|unitKey2`).
   * - AI lane exposure outcomes (e.g., fragile solo unit placed into user's stacked
   *   heavy lane, unguarded lane against user `split-lane`, fragile ranged
   *   `artillery`/`summoner` with `health_max <= 400` deployed in `*-front`,
   *   solo protective-aura tank deployed with 0 same-lane allies, and zero-frontline
   *   all-backline AI deployments).
   * - Chronological recent deployment records (`recentDeployments`) for penalizing
   *   repeated losing compositions across a 4-round memory window.
   *
   * @param {Array<Object>} parsedRounds
   * @param {Object} aiData
   * @param {Object} utils
   * @param {Object} [options]
   * @returns {Object}
   */
  function analyzeAiDeploymentEffectiveness(parsedRounds, aiData, utils, options) {
    let totalOutcomeWeight = 0;
    let totalAiWinWeight = 0;

    const formBuckets = {
      'same-lane': createOutcomeBucket(),
      'split-lane': createOutcomeBucket()
    };

    const formMatchupBuckets = {
      'same-lane_vs_same-lane': createOutcomeBucket(),
      'same-lane_vs_split-lane': createOutcomeBucket(),
      'split-lane_vs_same-lane': createOutcomeBucket(),
      'split-lane_vs_split-lane': createOutcomeBucket()
    };

    const laneBuckets = {
      'left-heavy': createOutcomeBucket(),
      'right-heavy': createOutcomeBucket(),
      'split': createOutcomeBucket()
    };

    const unitAccum = Object.create(null);
    const pairAccum = Object.create(null);
    const h2hAccum = Object.create(null);

    const soloIntoHeavyBucket = createOutcomeBucket();
    let fragileSoloRounds = 0;
    let fragileSoloLosses = 0;
    const soloHeavyLaneUnitStats = Object.create(null);
    const unguardedSplitBucket = createOutcomeBucket();
    const rangedFrontlineBucket = createOutcomeBucket();
    const soloAuraTankBucket = createOutcomeBucket();
    const zeroFrontlineBucket = createOutcomeBucket();

    const recentDeployments = [];

    for (let i = 0; i < parsedRounds.length; i++) {
      const r = parsedRounds[i];
      const w = r.weight;
      const winner = r.winner;

      if (!winner) continue;

      const isWin = winner === 'enemy';
      const isLoss = winner === 'user';
      const isDraw = winner === 'draw';

      const isContestedRound = Boolean(
        (r.userClass.primaryLane && r.enemyClass.primaryLane && r.userClass.primaryLane === r.enemyClass.primaryLane) ||
        r.userClass.formation === 'split-lane' ||
        r.enemyClass.formation === 'split-lane'
      );

      totalOutcomeWeight += w;
      if (isWin) totalAiWinWeight += w;
      else if (isDraw) totalAiWinWeight += 0.5 * w;

      const aiForm = r.enemyClass.formation;
      const userForm = r.userClass.formation;

      if (aiForm && formBuckets[aiForm]) {
        recordOutcomeInBucket(formBuckets[aiForm], w, isWin, isLoss, isDraw, isContestedRound);
      }

      if (aiForm && userForm) {
        const fmKey = aiForm + '_vs_' + userForm;
        if (formMatchupBuckets[fmKey]) {
          recordOutcomeInBucket(formMatchupBuckets[fmKey], w, isWin, isLoss, isDraw, isContestedRound);
        }
      }

      const aiLaneDist = r.enemyClass.laneDistribution;
      if (aiLaneDist && laneBuckets[aiLaneDist]) {
        recordOutcomeInBucket(laneBuckets[aiLaneDist], w, isWin, isLoss, isDraw, isContestedRound);
      }

      // AI lane exposure analysis
      const userLeftCount = r.userClass.leftCount || 0;
      const userRightCount = r.userClass.rightCount || 0;
      const aiLeftUnits = [];
      const aiRightUnits = [];
      const aiEntrySummaries = [];
      let hasFragileRangedInFront = false;
      let aiFrontlineCount = 0;

      for (let a = 0; a < r.enemyDeployed.length; a++) {
        const ed = r.enemyDeployed[a];
        const hpMax = getEffectiveMaxHealth(ed.rawUnit, ed.unitKey, aiData, utils, options);
        const isAuraTank = isProtectiveAuraTank(ed.rawUnit, ed.unitKey, aiData, utils, ed.role);
        const summary = {
          unitKey: ed.unitKey,
          lane: ed.lane,
          row: ed.row,
          role: ed.role,
          healthMax: hpMax,
          isAuraTank: isAuraTank
        };
        aiEntrySummaries.push(summary);
        if (ed.lane === 'left') aiLeftUnits.push(summary);
        else if (ed.lane === 'right') aiRightUnits.push(summary);

        if (isFrontlineCanonicalRole(ed.role)) {
          aiFrontlineCount += 1;
        }

        if (
          ed.row === 'front' &&
          isFragileRangedFrontlineUnit(ed.rawUnit, ed.unitKey, aiData, utils, options, ed.role, hpMax)
        ) {
          hasFragileRangedInFront = true;
        }
      }

      if (hasFragileRangedInFront) {
        recordOutcomeInBucket(rangedFrontlineBucket, w, isWin, isLoss, isDraw, isContestedRound);
      }

      const hasSoloAuraTank = Boolean(
        (aiLeftUnits.length === 1 && aiLeftUnits[0].isAuraTank) ||
        (aiRightUnits.length === 1 && aiRightUnits[0].isAuraTank)
      );
      if (hasSoloAuraTank) {
        recordOutcomeInBucket(soloAuraTankBucket, w, isWin, isLoss, isDraw, isContestedRound);
      }

      if (r.enemyDeployed.length > 0 && aiFrontlineCount === 0) {
        recordOutcomeInBucket(zeroFrontlineBucket, w, isWin, isLoss, isDraw, isContestedRound);
      }

      // 1. Solo AI unit exposed to a stacked user lane (e.g., fragile solo bruiser on user's heavy lane)
      const exposedSolos = [];
      if (aiLeftUnits.length === 1 && userLeftCount >= 2) {
        exposedSolos.push(aiLeftUnits[0]);
      }
      if (aiRightUnits.length === 1 && userRightCount >= 2) {
        exposedSolos.push(aiRightUnits[0]);
      }
      if (exposedSolos.length > 0) {
        recordOutcomeInBucket(soloIntoHeavyBucket, w, isWin, isLoss, isDraw, true);
        for (let s = 0; s < exposedSolos.length; s++) {
          const soloItem = exposedSolos[s];
          const isFragile = soloItem.healthMax <= FRAGILE_SOLO_HEALTH_THRESHOLD;
          if (isFragile) {
            fragileSoloRounds += 1;
            if (isLoss) fragileSoloLosses += 1;
          }
          if (soloItem.unitKey) {
            if (!soloHeavyLaneUnitStats[soloItem.unitKey]) {
              soloHeavyLaneUnitStats[soloItem.unitKey] = {
                rounds: 0,
                wins: 0,
                losses: 0,
                isFragile: isFragile
              };
            }
            soloHeavyLaneUnitStats[soloItem.unitKey].rounds += 1;
            if (isWin) soloHeavyLaneUnitStats[soloItem.unitKey].wins += 1;
            else if (isLoss) soloHeavyLaneUnitStats[soloItem.unitKey].losses += 1;
          }
        }
      }

      // 2. AI same-lane leaving an unguarded lane against user split-lane
      if (aiForm === 'same-lane' && userForm === 'split-lane' && (aiLeftUnits.length === 0 || aiRightUnits.length === 0)) {
        recordOutcomeInBucket(unguardedSplitBucket, w, isWin, isLoss, isDraw, isContestedRound);
      }

      // AI unit & canonical sorted pair (`unitKey1|unitKey2`) effectiveness
      const aiUniqueKeys = [];
      const seenAi = Object.create(null);
      for (let a = 0; a < r.enemyDeployed.length; a++) {
        const k = r.enemyDeployed[a].unitKey;
        if (k && !seenAi[k]) {
          seenAi[k] = true;
          aiUniqueKeys.push(k);
        }
      }

      for (let a = 0; a < aiUniqueKeys.length; a++) {
        const k = aiUniqueKeys[a];
        if (!unitAccum[k]) unitAccum[k] = createOutcomeBucket();
        recordOutcomeInBucket(unitAccum[k], w, isWin, isLoss, isDraw, isContestedRound);
      }

      let roundAiPairKey = null;
      for (let a = 0; a < aiUniqueKeys.length - 1; a++) {
        for (let b = a + 1; b < aiUniqueKeys.length; b++) {
          const pk = makePipePairKey(aiUniqueKeys[a], aiUniqueKeys[b]);
          if (!roundAiPairKey) roundAiPairKey = pk;
          if (!pairAccum[pk]) pairAccum[pk] = createOutcomeBucket();
          recordOutcomeInBucket(pairAccum[pk], w, isWin, isLoss, isDraw, isContestedRound);
        }
      }

      const userUniqueKeys = [];
      const seenUser = Object.create(null);
      for (let u = 0; u < r.userDeployed.length; u++) {
        const uk = r.userDeployed[u].unitKey;
        if (uk && !seenUser[uk]) {
          seenUser[uk] = true;
          userUniqueKeys.push(uk);
        }
      }

      recentDeployments.push({
        roundCount: r.roundCount,
        roundsAgo: r.roundsAgo,
        weight: w,
        winner: winner,
        aiFormation: aiForm,
        aiPrimaryLane: r.enemyClass.primaryLane,
        aiUnitKeys: aiUniqueKeys,
        aiPairKey: roundAiPairKey,
        aiEntries: aiEntrySummaries,
        userFormation: userForm,
        userPrimaryLane: r.userClass.primaryLane,
        userUnitKeys: userUniqueKeys
      });

      // Head-to-head AI unit vs User unit encounters
      const pairMatchMap = Object.create(null);
      for (let a = 0; a < r.enemyDeployed.length; a++) {
        const aiEntry = r.enemyDeployed[a];
        if (!aiEntry.unitKey) continue;
        for (let u = 0; u < r.userDeployed.length; u++) {
          const userEntry = r.userDeployed[u];
          if (!userEntry.unitKey) continue;
          const hKey = aiEntry.unitKey + '_vs_' + userEntry.unitKey;
          const isSameLane = Boolean(aiEntry.lane && userEntry.lane && aiEntry.lane === userEntry.lane);
          if (!pairMatchMap[hKey]) {
            pairMatchMap[hKey] = {
              aiUnitKey: aiEntry.unitKey,
              userUnitKey: userEntry.unitKey,
              isSameLane: isSameLane
            };
          } else if (isSameLane) {
            pairMatchMap[hKey].isSameLane = true;
          }
        }
      }

      const roundH2HKeys = Object.keys(pairMatchMap);
      for (let idx = 0; idx < roundH2HKeys.length; idx++) {
        const hKey = roundH2HKeys[idx];
        const info = pairMatchMap[hKey];

        if (!h2hAccum[hKey]) {
          h2hAccum[hKey] = {
            aiUnitKey: info.aiUnitKey,
            userUnitKey: info.userUnitKey,
            encounters: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            sameLaneEncounters: 0,
            sameLaneWins: 0,
            sameLaneLosses: 0,
            sameLaneDraws: 0,
            weightedEncounters: 0,
            weightedWins: 0,
            weightedDraws: 0,
            weightedSameLaneEncounters: 0,
            weightedSameLaneWins: 0,
            weightedSameLaneDraws: 0
          };
        }

        const hb = h2hAccum[hKey];
        hb.encounters += 1;
        hb.weightedEncounters += w;

        if (info.isSameLane) {
          hb.sameLaneEncounters += 1;
          hb.weightedSameLaneEncounters += w;
        }

        if (isWin) {
          hb.wins += 1;
          hb.weightedWins += w;
          if (info.isSameLane) {
            hb.sameLaneWins += 1;
            hb.weightedSameLaneWins += w;
          }
        } else if (isLoss) {
          hb.losses += 1;
          if (info.isSameLane) {
            hb.sameLaneLosses += 1;
          }
        } else if (isDraw) {
          hb.draws += 1;
          hb.weightedDraws += w;
          if (info.isSameLane) {
            hb.sameLaneDraws += 1;
            hb.weightedSameLaneDraws += w;
          }
        }
      }
    }

    const overallWinRate = totalOutcomeWeight > 0
      ? Number((totalAiWinWeight / totalOutcomeWeight).toFixed(4))
      : 0.5;

    const unitEffectiveness = {};
    const sortedUnitKeys = Object.keys(unitAccum).sort();
    for (let i = 0; i < sortedUnitKeys.length; i++) {
      const k = sortedUnitKeys[i];
      const ub = unitAccum[k];
      const wr = ub.weightedRounds > 0
        ? (ub.weightedWins + 0.5 * ub.weightedDraws) / ub.weightedRounds
        : 0.5;
      const cWr = ub.weightedContestedRounds > 0
        ? (ub.weightedContestedWins + 0.5 * ub.weightedContestedDraws) / ub.weightedContestedRounds
        : 0.5;
      unitEffectiveness[k] = {
        deployed: ub.rounds,
        rounds: ub.rounds,
        wins: ub.wins,
        losses: ub.losses,
        draws: ub.draws,
        winRate: Number(wr.toFixed(4)),
        deltaFromNeutral: Number((wr - 0.5).toFixed(4)),
        contestedRounds: ub.contestedRounds,
        contestedWins: ub.contestedWins,
        contestedLosses: ub.contestedLosses,
        contestedDraws: ub.contestedDraws,
        contestedWinRate: Number(cWr.toFixed(4))
      };
    }

    const pairEffectiveness = {};
    const sortedPairKeys = Object.keys(pairAccum).sort();
    for (let i = 0; i < sortedPairKeys.length; i++) {
      const pk = sortedPairKeys[i];
      const pb = pairAccum[pk];
      const wr = pb.weightedRounds > 0
        ? (pb.weightedWins + 0.5 * pb.weightedDraws) / pb.weightedRounds
        : 0.5;
      const cWr = pb.weightedContestedRounds > 0
        ? (pb.weightedContestedWins + 0.5 * pb.weightedContestedDraws) / pb.weightedContestedRounds
        : 0.5;
      pairEffectiveness[pk] = {
        deployed: pb.rounds,
        rounds: pb.rounds,
        wins: pb.wins,
        losses: pb.losses,
        draws: pb.draws,
        winRate: Number(wr.toFixed(4)),
        deltaFromNeutral: Number((wr - 0.5).toFixed(4)),
        contestedRounds: pb.contestedRounds,
        contestedWins: pb.contestedWins,
        contestedLosses: pb.contestedLosses,
        contestedDraws: pb.contestedDraws,
        contestedWinRate: Number(cWr.toFixed(4))
      };
    }

    const headToHeadResults = {};
    const sortedH2HKeys = Object.keys(h2hAccum).sort();
    for (let i = 0; i < sortedH2HKeys.length; i++) {
      const hk = sortedH2HKeys[i];
      const hb = h2hAccum[hk];
      const overallWr = hb.weightedEncounters > 0
        ? (hb.weightedWins + 0.5 * hb.weightedDraws) / hb.weightedEncounters
        : 0.5;
      const hasSameLane = hb.sameLaneEncounters > 0 && hb.weightedSameLaneEncounters > 0;
      const sameLaneWr = hasSameLane
        ? (hb.weightedSameLaneWins + 0.5 * hb.weightedSameLaneDraws) / hb.weightedSameLaneEncounters
        : null;
      const effectiveDelta = hasSameLane ? (sameLaneWr - 0.5) : (overallWr - 0.5);

      headToHeadResults[hk] = {
        aiUnitKey: hb.aiUnitKey,
        userUnitKey: hb.userUnitKey,
        encounters: hb.encounters,
        wins: hb.wins,
        losses: hb.losses,
        draws: hb.draws,
        sameLaneEncounters: hb.sameLaneEncounters,
        sameLaneWins: hb.sameLaneWins,
        sameLaneLosses: hb.sameLaneLosses,
        sameLaneDraws: hb.sameLaneDraws,
        sameLaneWinRate: hasSameLane ? Number(sameLaneWr.toFixed(4)) : null,
        winRate: Number(overallWr.toFixed(4)),
        deltaFromNeutral: Number(effectiveDelta.toFixed(4))
      };
    }

    const finalizedSoloHeavy = finalizeOutcomeBucket(soloIntoHeavyBucket);
    finalizedSoloHeavy.fragileSoloRounds = fragileSoloRounds;
    finalizedSoloHeavy.fragileSoloLosses = fragileSoloLosses;
    finalizedSoloHeavy.soloHeavyLaneUnitStats = soloHeavyLaneUnitStats;

    const finalizedRangedFrontline = finalizeOutcomeBucket(rangedFrontlineBucket);
    const finalizedSoloAuraTank = finalizeOutcomeBucket(soloAuraTankBucket);
    const finalizedZeroFrontline = finalizeOutcomeBucket(zeroFrontlineBucket);

    return {
      overallWinRate: overallWinRate,
      formationStats: {
        'same-lane': finalizeOutcomeBucket(formBuckets['same-lane']),
        'split-lane': finalizeOutcomeBucket(formBuckets['split-lane'])
      },
      formationMatchupStats: {
        'same-lane_vs_same-lane': finalizeOutcomeBucket(formMatchupBuckets['same-lane_vs_same-lane']),
        'same-lane_vs_split-lane': finalizeOutcomeBucket(formMatchupBuckets['same-lane_vs_split-lane']),
        'split-lane_vs_same-lane': finalizeOutcomeBucket(formMatchupBuckets['split-lane_vs_same-lane']),
        'split-lane_vs_split-lane': finalizeOutcomeBucket(formMatchupBuckets['split-lane_vs_split-lane'])
      },
      laneStats: {
        'left-heavy': finalizeOutcomeBucket(laneBuckets['left-heavy']),
        'right-heavy': finalizeOutcomeBucket(laneBuckets['right-heavy']),
        'split': finalizeOutcomeBucket(laneBuckets['split'])
      },
      laneExposureStats: {
        soloIntoUserHeavyLane: finalizedSoloHeavy,
        unguardedLaneAgainstSplit: finalizeOutcomeBucket(unguardedSplitBucket),
        rangedFrontlineRounds: finalizedRangedFrontline.rounds,
        rangedFrontlineWins: finalizedRangedFrontline.wins,
        rangedFrontlineLosses: finalizedRangedFrontline.losses,
        rangedFrontlineDraws: finalizedRangedFrontline.draws,
        rangedFrontlineWinRate: finalizedRangedFrontline.winRate,
        rangedFrontlineExposure: finalizedRangedFrontline,
        soloAuraTankRounds: finalizedSoloAuraTank.rounds,
        soloAuraTankWins: finalizedSoloAuraTank.wins,
        soloAuraTankLosses: finalizedSoloAuraTank.losses,
        soloAuraTankDraws: finalizedSoloAuraTank.draws,
        soloAuraTankWinRate: finalizedSoloAuraTank.winRate,
        zeroFrontlineRounds: finalizedZeroFrontline.rounds,
        zeroFrontlineWins: finalizedZeroFrontline.wins,
        zeroFrontlineLosses: finalizedZeroFrontline.losses,
        zeroFrontlineDraws: finalizedZeroFrontline.draws,
        zeroFrontlineWinRate: finalizedZeroFrontline.winRate
      },
      unitEffectiveness: unitEffectiveness,
      pairEffectiveness: pairEffectiveness,
      headToHeadResults: headToHeadResults,
      recentDeployments: recentDeployments
    };
  }

  /**
   * Dimension 4: Analyzes Match Observations (`tempoProfile`, `currentStreak`, `repeatedUserCoreUnits`).
   * @param {Array<Object>} parsedRounds
   * @param {Object} userUnitMatchPatterns
   * @returns {Object}
   */
  function analyzeMatchObservations(parsedRounds, userUnitMatchPatterns) {
    let weightedDurSum = 0;
    let weightedDurWeight = 0;
    let validDurationCount = 0;

    for (let i = 0; i < parsedRounds.length; i++) {
      const r = parsedRounds[i];
      if (r.durationSec !== null) {
        weightedDurSum += r.durationSec * r.weight;
        weightedDurWeight += r.weight;
        validDurationCount += 1;
      }
    }

    let averageDurationSec = null;
    let classification = 'unknown';

    if (validDurationCount > 0 && weightedDurWeight > 0) {
      averageDurationSec = Number((weightedDurSum / weightedDurWeight).toFixed(2));
      if (averageDurationSec < 25) {
        classification = 'fast_burst';
      } else if (averageDurationSec <= 65) {
        classification = 'standard';
      } else {
        classification = 'prolonged_attrition';
      }
    }

    // Current consecutive win streak up to the latest concluded round
    let streakSide = 'none';
    let streakCount = 0;
    for (let i = parsedRounds.length - 1; i >= 0; i--) {
      const w = parsedRounds[i].winner;
      if (w !== 'user' && w !== 'enemy') {
        break;
      }
      if (streakSide === 'none') {
        streakSide = w;
        streakCount = 1;
      } else if (w === streakSide) {
        streakCount += 1;
      } else {
        break;
      }
    }

    // Repeated user core units ranked by deployment count and recency-weighted pick rate
    const pickRates = (userUnitMatchPatterns && userUnitMatchPatterns.unitPickRates)
      ? userUnitMatchPatterns.unitPickRates
      : {};
    const candidateKeys = Object.keys(pickRates);
    const ranked = [];

    for (let i = 0; i < candidateKeys.length; i++) {
      const k = candidateKeys[i];
      const info = pickRates[k];
      if (!info || info.deployed <= 0) continue;
      if (info.deployed >= 2 || parsedRounds.length <= 2) {
        const consistencyScore = info.deployed + (info.weightedPickRate || info.pickRate || 0);
        ranked.push({
          unitKey: k,
          deployed: info.deployed,
          score: consistencyScore
        });
      }
    }

    ranked.sort(function (a, b) {
      if (b.deployed !== a.deployed) return b.deployed - a.deployed;
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      return a.unitKey < b.unitKey ? -1 : (a.unitKey > b.unitKey ? 1 : 0);
    });

    const repeatedUserCoreUnits = ranked.map(function (item) {
      return item.unitKey;
    });

    return {
      tempoProfile: {
        averageDurationSec: averageDurationSec,
        sampleCount: validDurationCount,
        classification: classification
      },
      currentStreak: {
        side: streakSide,
        count: streakCount
      },
      repeatedUserCoreUnits: repeatedUserCoreUnits
    };
  }

  // ===========================================================================
  // 3. PUBLIC API & BAYESIAN / TACTICAL CALIBRATION METHODS
  // ===========================================================================

  /**
   * Analyzes `battle_data.match_history` (or passed `matchHistory` array) in read-only mode
   * and returns the complete recency-weighted `historyProfile` using exponential decay
   * `w_i = Math.pow(0.78, roundsAgo)` from newest to oldest concluded round.
   *
   * @param {Array<Object>} [matchHistory]
   * @param {Object} [options]
   * @returns {{
   *   sampleCount: number,
   *   confidence: number,
   *   decay: number,
   *   currentStreak: { side: string, count: number },
   *   userDeploymentPatterns: Object,
   *   userUnitMatchPatterns: Object,
   *   aiDeploymentEffectiveness: Object,
   *   matchObservations: Object
   * }}
   */
  function analyzeMatchHistory(matchHistory, options) {
    const safeOpts = (options && typeof options === 'object' && !Array.isArray(options)) ? options : {};
    const utils = resolveAiUtils(safeOpts);
    const rawHistory = utils.resolveMatchHistory(safeOpts, matchHistory);
    const aiData = utils.resolveAiData(safeOpts);

    const rawDecay = Number(safeOpts.decay);
    const decay = (Number.isFinite(rawDecay) && rawDecay > 0 && rawDecay <= 1)
      ? rawDecay
      : DEFAULT_DECAY;

    const orderedRounds = utils.getOrderedValidRounds(rawHistory, aiData);
    const sampleCount = orderedRounds.length;

    const parsedRounds = new Array(sampleCount);
    let effectiveWeight = 0;

    for (let i = 0; i < sampleCount; i++) {
      const record = orderedRounds[i];
      const entry = record.entry;
      const roundsAgo = (sampleCount - 1) - i;
      const weight = Math.pow(decay, roundsAgo);
      effectiveWeight += weight;

      const userData = (entry.user_data && typeof entry.user_data === 'object') ? entry.user_data : {};
      const enemyData = (entry.enemy_data && typeof entry.enemy_data === 'object') ? entry.enemy_data : {};

      parsedRounds[i] = {
        roundCount: record.roundCount,
        roundsAgo: roundsAgo,
        winner: record.winner,
        durationSec: utils.computeRoundDurationSec(entry),
        weight: weight,
        userDeployed: record.userDeployed,
        userHandKeys: utils.extractUniqueUnitKeys(userData.hand_units, aiData),
        userClass: utils.classifySideDeployment(record.userDeployed),
        enemyDeployed: record.enemyDeployed,
        enemyHandKeys: utils.extractUniqueUnitKeys(enemyData.hand_units, aiData),
        enemyClass: utils.classifySideDeployment(record.enemyDeployed)
      };
    }

    const confidence = effectiveWeight > 0
      ? Number((1 - Math.exp(-effectiveWeight / CONFIDENCE_SCALE_DIVISOR)).toFixed(4))
      : 0;

    const userDeploymentPatterns = analyzeUserDeploymentPatterns(parsedRounds, aiData, utils);
    const userUnitMatchPatterns = analyzeUserUnitMatchPatterns(parsedRounds, utils);
    const aiDeploymentEffectiveness = analyzeAiDeploymentEffectiveness(parsedRounds, aiData, utils, safeOpts);
    const matchObservations = analyzeMatchObservations(parsedRounds, userUnitMatchPatterns);

    return {
      sampleCount: sampleCount,
      confidence: confidence,
      decay: decay,
      currentStreak: {
        side: matchObservations.currentStreak.side,
        count: matchObservations.currentStreak.count
      },
      userDeploymentPatterns: userDeploymentPatterns,
      userUnitMatchPatterns: userUnitMatchPatterns,
      aiDeploymentEffectiveness: aiDeploymentEffectiveness,
      matchObservations: matchObservations
    };
  }

  /**
   * Normalizes an array of candidate hypotheses `{ left, right, weight }` safely so
   * `sum > 0` without mutating inputs.
   * @param {Array<Object>} hypotheses
   * @returns {Array<{ left: Array<Object>, right: Array<Object>, weight: number }>}
   */
  function normalizeHypothesesList(hypotheses) {
    if (!Array.isArray(hypotheses) || hypotheses.length === 0) {
      return [];
    }

    const cleaned = new Array(hypotheses.length);
    let rawSum = 0;

    for (let i = 0; i < hypotheses.length; i++) {
      const hyp = (hypotheses[i] && typeof hypotheses[i] === 'object') ? hypotheses[i] : {};
      const left = Array.isArray(hyp.left) ? hyp.left.slice() : [];
      const right = Array.isArray(hyp.right) ? hyp.right.slice() : [];
      const w = (typeof hyp.weight === 'number' && Number.isFinite(hyp.weight) && hyp.weight > 0)
        ? hyp.weight
        : 1.0;
      cleaned[i] = { left: left, right: right, weight: w };
      rawSum += w;
    }

    if (!(rawSum > 0)) {
      const equalW = Number((1.0 / cleaned.length).toFixed(6));
      for (let i = 0; i < cleaned.length; i++) {
        cleaned[i].weight = equalW;
      }
      return cleaned;
    }

    let actualSum = 0;
    let maxIdx = 0;
    for (let i = 0; i < cleaned.length; i++) {
      const normW = Math.max(1e-6, Number((cleaned[i].weight / rawSum).toFixed(6)));
      cleaned[i].weight = normW;
      actualSum += normW;
      if (normW > cleaned[maxIdx].weight) {
        maxIdx = i;
      }
    }

    const residual = Number((1.0 - actualSum).toFixed(6));
    if (Math.abs(residual) > 0 && cleaned[maxIdx].weight + residual >= 1e-6) {
      cleaned[maxIdx].weight = Number((cleaned[maxIdx].weight + residual).toFixed(6));
    }

    return cleaned;
  }

  /**
   * Calibrates candidate opponent lane hypotheses `Array<{ left, right, weight }>`
   * using Bayesian likelihood multipliers derived from recency-weighted user formation
   * tendencies (`split-lane` vs `same-lane`, up to `2.4x` / down to `0.35x`), recency-weighted
   * user lane shares (`left` vs `right`, up to `2.2x` / down to `0.4x`), and user unit/pair
   * pick rates, then safely normalizes weights (`sum > 0`).
   *
   * @param {Array<{ left: Array<Object>, right: Array<Object>, weight: number }>} baseHypotheses
   * @param {Array<Object>} handUnits
   * @param {Object} historyProfile
   * @param {Object} [aiData]
   * @returns {Array<{ left: Array<Object>, right: Array<Object>, weight: number }>}
   */
  function computeHypothesisWeights(baseHypotheses, handUnits, historyProfile, aiData) {
    if (!Array.isArray(baseHypotheses) || baseHypotheses.length === 0) {
      return [];
    }

    if (!historyProfile || typeof historyProfile !== 'object') {
      return normalizeHypothesesList(baseHypotheses);
    }

    const utils = resolveAiUtils();
    const resolvedAiData = utils.resolveAiData(null, aiData);

    const hasSampleCount = historyProfile.sampleCount !== undefined && historyProfile.sampleCount !== null;
    const rawSampleCount = hasSampleCount ? Number(historyProfile.sampleCount) : 1;
    const rawConfidence = (historyProfile.confidence !== undefined && historyProfile.confidence !== null)
      ? Number(historyProfile.confidence)
      : NaN;

    if ((Number.isFinite(rawSampleCount) && rawSampleCount <= 0) || (Number.isFinite(rawConfidence) && rawConfidence <= 0)) {
      return normalizeHypothesesList(baseHypotheses);
    }

    // Fast-ramping reliability so strong shifts register within 1–2 rounds while
    // reaching full multiplier strength by 2–3+ rounds.
    const effectiveSamples = Number.isFinite(rawSampleCount) && rawSampleCount > 0 ? rawSampleCount : 1;
    const sampleReliability = 1.0 - Math.pow(0.25, effectiveSamples);
    const effectiveReliability = Number.isFinite(rawConfidence)
      ? utils.clamp(Math.max(sampleReliability, rawConfidence), 0, 1)
      : sampleReliability;

    const depPatterns = (historyProfile.userDeploymentPatterns && typeof historyProfile.userDeploymentPatterns === 'object')
      ? historyProfile.userDeploymentPatterns
      : {};
    const laneBias = (depPatterns.laneBias && typeof depPatterns.laneBias === 'object')
      ? depPatterns.laneBias
      : { left: 0.5, right: 0.5 };
    const formationBias = (depPatterns.formationBias && typeof depPatterns.formationBias === 'object')
      ? depPatterns.formationBias
      : { sameLane: 0.5, splitLane: 0.5 };

    const rawSplitRate = utils.clamp(Number(formationBias.splitLane ?? 0.5), 0, 1);
    const rawSameRate = utils.clamp(Number(formationBias.sameLane ?? (1.0 - rawSplitRate)), 0, 1);
    const formSum = rawSplitRate + rawSameRate;
    const splitLaneRate = formSum > 0 ? (rawSplitRate / formSum) : 0.5;
    const sameLaneRate = formSum > 0 ? (rawSameRate / formSum) : 0.5;

    const rawLeftShare = utils.clamp(Number(laneBias.left ?? 0.5), 0, 1);
    const rawRightShare = utils.clamp(Number(laneBias.right ?? (1.0 - rawLeftShare)), 0, 1);
    const laneSum = rawLeftShare + rawRightShare;
    const leftShare = laneSum > 0 ? (rawLeftShare / laneSum) : 0.5;
    const rightShare = laneSum > 0 ? (rawRightShare / laneSum) : 0.5;

    const matchPatterns = (historyProfile.userUnitMatchPatterns && typeof historyProfile.userUnitMatchPatterns === 'object')
      ? historyProfile.userUnitMatchPatterns
      : {};
    const unitPickRates = (matchPatterns.unitPickRates && typeof matchPatterns.unitPickRates === 'object')
      ? matchPatterns.unitPickRates
      : {};
    const pairCoDeploymentRates = (matchPatterns.pairCoDeploymentRates && typeof matchPatterns.pairCoDeploymentRates === 'object')
      ? matchPatterns.pairCoDeploymentRates
      : {};

    const offeredHandKeys = utils.extractUniqueUnitKeys(handUnits, resolvedAiData);

    const calibrated = baseHypotheses.map(function (hyp) {
      const safeHyp = (hyp && typeof hyp === 'object') ? hyp : {};
      const leftUnits = Array.isArray(safeHyp.left) ? safeHyp.left.slice() : [];
      const rightUnits = Array.isArray(safeHyp.right) ? safeHyp.right.slice() : [];
      const baseWeight = (typeof safeHyp.weight === 'number' && Number.isFinite(safeHyp.weight) && safeHyp.weight > 0)
        ? safeHyp.weight
        : 1.0;

      // 1. Classify hypothesis formation ('split-lane' vs 'same-lane') and compute
      //    formation likelihood multiplier (up to 2.4x dominant, down to 0.35x unplayed when > 75%).
      const hypFormation = (leftUnits.length > 0 && rightUnits.length > 0) ? 'split-lane' : 'same-lane';
      const pForm = (hypFormation === 'split-lane') ? splitLaneRate : sameLaneRate;

      let rawFormationMultiplier = 1.0;
      if (pForm >= 0.75) {
        rawFormationMultiplier = 1.90 + ((pForm - 0.75) / 0.25) * 0.50; // 1.90x -> 2.40x
      } else if (pForm >= 0.50) {
        rawFormationMultiplier = 1.00 + ((pForm - 0.50) / 0.25) * 0.90; // 1.00x -> 1.90x
      } else if (pForm > 0.25) {
        rawFormationMultiplier = 0.55 + ((pForm - 0.25) / 0.25) * 0.45; // 0.55x -> 1.00x
      } else {
        rawFormationMultiplier = 0.35 + (pForm / 0.25) * 0.20;          // 0.35x -> 0.55x
      }
      const formationMultiplier = 1.0 + effectiveReliability * (rawFormationMultiplier - 1.0);

      // 2. Lane likelihood multiplier derived from recency-weighted user lane share
      //    (up to 2.2x on favored lane, down to 0.4x on unfavored single-lane hypotheses).
      const leftCount = leftUnits.length;
      const rightCount = rightUnits.length;
      let rawLaneMultiplier = 1.0;
      if (leftCount > 0 && rightCount === 0) {
        rawLaneMultiplier = leftShare >= 0.50
          ? (1.00 + ((leftShare - 0.50) / 0.50) * 1.20)
          : (0.40 + (leftShare / 0.50) * 0.60);
      } else if (rightCount > 0 && leftCount === 0) {
        rawLaneMultiplier = rightShare >= 0.50
          ? (1.00 + ((rightShare - 0.50) / 0.50) * 1.20)
          : (0.40 + (rightShare / 0.50) * 0.60);
      } else if (leftCount > 0 && rightCount > 0) {
        const laneImbalance = Math.abs(leftShare - rightShare);
        rawLaneMultiplier = 1.0 - 0.15 * laneImbalance;
      }
      const laneMultiplier = 1.0 + effectiveReliability * (rawLaneMultiplier - 1.0);

      // 3. Recency-weighted user unit pick frequencies & pair co-deployments
      const hypKeys = [];
      const hypKeySet = Object.create(null);
      for (let i = 0; i < leftUnits.length; i++) {
        const k = utils.normalizeUnitKey(leftUnits[i], resolvedAiData);
        if (k) {
          hypKeys.push(k);
          hypKeySet[k] = true;
        }
      }
      for (let i = 0; i < rightUnits.length; i++) {
        const k = utils.normalizeUnitKey(rightUnits[i], resolvedAiData);
        if (k) {
          hypKeys.push(k);
          hypKeySet[k] = true;
        }
      }

      let unitPickMultiplier = 1.0;
      for (let i = 0; i < hypKeys.length; i++) {
        const k = hypKeys[i];
        const info = unitPickRates[k];
        if (info && info.offered > 0) {
          const rate = (typeof info.weightedPickRate === 'number' && Number.isFinite(info.weightedPickRate))
            ? info.weightedPickRate
            : ((typeof info.pickRate === 'number' && Number.isFinite(info.pickRate)) ? info.pickRate : 0.5);
          const rawUnitMult = 0.72 + 0.56 * utils.clamp(rate, 0, 1);
          unitPickMultiplier *= (1.0 + effectiveReliability * (rawUnitMult - 1.0));
        }
      }

      for (let i = 0; i < offeredHandKeys.length; i++) {
        const hk = offeredHandKeys[i];
        if (hypKeySet[hk]) continue;
        const benchedInfo = unitPickRates[hk];
        if (benchedInfo && benchedInfo.offered >= 2) {
          const benchedRate = (typeof benchedInfo.weightedPickRate === 'number' && Number.isFinite(benchedInfo.weightedPickRate))
            ? benchedInfo.weightedPickRate
            : ((typeof benchedInfo.pickRate === 'number' && Number.isFinite(benchedInfo.pickRate)) ? benchedInfo.pickRate : 0.5);
          if (benchedRate > 0.65) {
            const rawBenchMult = 1.0 - 0.20 * (benchedRate - 0.50);
            unitPickMultiplier *= (1.0 + effectiveReliability * (rawBenchMult - 1.0));
          }
        }
      }

      let pairMultiplier = 1.0;
      if (hypKeys.length >= 2) {
        const pipePairKey = makePipePairKey(hypKeys[0], hypKeys[1]);
        const plusPairKey = hypKeys[0] < hypKeys[1] ? (hypKeys[0] + '+' + hypKeys[1]) : (hypKeys[1] + '+' + hypKeys[0]);
        const pairInfo = pairCoDeploymentRates[pipePairKey] || pairCoDeploymentRates[plusPairKey];
        if (pairInfo && pairInfo.coOffered > 0) {
          const coRate = (typeof pairInfo.weightedCoDeployRate === 'number' && Number.isFinite(pairInfo.weightedCoDeployRate))
            ? pairInfo.weightedCoDeployRate
            : Number(pairInfo.coDeployRate || 0);
          const rawPairMult = 0.85 + 0.50 * utils.clamp(coRate, 0, 1);
          pairMultiplier = 1.0 + effectiveReliability * (rawPairMult - 1.0);
        }
      }

      const totalMultiplier = utils.clamp(
        formationMultiplier * laneMultiplier * unitPickMultiplier * pairMultiplier,
        0.10,
        6.00
      );

      return {
        left: leftUnits,
        right: rightUnits,
        weight: Math.max(1e-6, baseWeight * totalMultiplier)
      };
    });

    return normalizeHypothesesList(calibrated);
  }

  /**
   * Normalizes a candidate AI board plan without mutating it.
   * @param {Object} plan
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {{
   *   entries: Array<{ unit: Object, position: string, unitKey: string|null }>,
   *   leftEntries: Array<{ unit: Object, position: string, unitKey: string|null }>,
   *   rightEntries: Array<{ unit: Object, position: string, unitKey: string|null }>,
   *   formationType: 'same-lane'|'split-lane'
   * }}
   */
  function normalizeCandidatePlan(plan, aiData, utils) {
    const rawEntries = Array.isArray(plan.entries)
      ? plan.entries
      : (Array.isArray(plan.deployments) ? plan.deployments : []);

    const entries = [];
    const leftEntries = [];
    const rightEntries = [];

    for (let i = 0; i < rawEntries.length; i++) {
      const item = rawEntries[i];
      if (!item || typeof item !== 'object') continue;
      const unitObj = (item.unit && typeof item.unit === 'object') ? item.unit : item;
      const pos = utils.normalizeSlotPosition(item.position) || '';
      const uKey = item.unitKey || utils.normalizeUnitKey(unitObj, aiData);
      const norm = { unit: unitObj, position: pos, unitKey: uKey };
      entries.push(norm);
      if (pos.startsWith('left-')) leftEntries.push(norm);
      else if (pos.startsWith('right-')) rightEntries.push(norm);
    }

    const formationType = (plan.formationType === 'same-lane' || plan.formationType === 'split-lane')
      ? plan.formationType
      : ((leftEntries.length > 0 && rightEntries.length > 0) ? 'split-lane' : 'same-lane');

    return {
      entries: entries,
      leftEntries: leftEntries,
      rightEntries: rightEntries,
      formationType: formationType
    };
  }

  /**
   * Computes targeted bounded tactical score adjustments strictly within
   * `[-maxAdjustment, +maxAdjustment]` (`maxAdjustment = utils.MAX_HISTORY_SCORE_ADJUSTMENT || 24`):
   *   1. **Slot-Row Discipline Guard & Ranged-Frontline Loss Penalty**:
   *      - Penalizes inverted front/back role placements (`-3.0` per inverted entry).
   *      - If `rangedFrontlineLosses >= 1` (`rangedFrontlineRounds >= 1` and win rate `< 0.40`),
   *        applies an additional `-5.0` penalty to plans placing a fragile (`health_max <= 400`)
   *        `artillery` or `summoner` in `*-front`.
   *   1B. **Solo Aura-Tank Guard & Zero-Frontline AI Plan Guard**:
   *      - If the candidate plan places a `tank` with `PROTECTIVE_AURA_TAGS` (`Castellan`)
   *        alone in a lane (`laneEntries.length === 1`), applies `-6.0` (increasing to `-9.0`
   *        when `laneExposureStats.soloAuraTankLosses >= 1`).
   *      - If the candidate plan deploys `0` frontline units (`tank`/`bruiser`) across both
   *        lanes and `laneExposureStats.zeroFrontlineLosses >= 1`, applies `-6.5`.
   *   1C. **Shinobi (`unopposed_flank` / `unit_025`) + Houndmaster (`cross_lane_swarm` / `unit_032`) Anti-Synergy Guard**:
   *      - Deducts `-10.0` when a plan deploys both `unit_025` / `'unopposed_flank'` and
   *        `unit_032` / `'cross_lane_swarm'`, preventing opposite-lane Pack Wolves from
   *        negating `Smoke Step`.
   *   2. **Formation Counter-Alignment**:
   *      - When recency-weighted user `split-lane` rate `>= 0.60`, awards `+8` to `+14`
   *        to AI `split-lane` (`1+1`) plans and deducts `-8` to `-14` from AI `same-lane` (`2+0`)
   *        plans leaving an unguarded lane.
   *      - When recency-weighted user `same-lane` rate `>= 0.65` and the user favors a known lane
   *        (`left` or `right`), penalizes AI `split-lane` plans feeding a fragile solo unit
   *        (`health_max <= 350`) directly into the user's stacked lane (`-10` to `-14` points).
   *   2A. **Zero-Frontline Split-Backline Counter-Alignment**:
   *      - When `sampleCount >= 2` and `(noFrontlineSplitBacklineRate >= 0.60 || (noFrontlineRate >= 0.75 && splitLaneRate >= 0.70))`,
   *        deducts `-8.5` from AI `same-lane` (`2+0`) plans so the AI stops conceding a free lane,
   *        and awards `+5.5` to AI `split-lane` plans deploying at least one `bruiser` or
   *        `artillery`/`summoner` unit capable of contesting backlines (`BACKLINE_CONTEST_TAGS`
   *        or `role === 'bruiser'`).
   *   2B. **Dominant Slot / No-Frontline Punish (`+5.0` to `+8.5`, or `-6.0` for fragile ranged front)**:
   *      - When `sampleCount >= 2` and `userDeploymentPatterns.dominantSlot.slot` is non-null
   *        with `rate >= 0.40`, parses `targetLane` and awards `+5.0` (plus `+3.5` when
   *        `noFrontlineRate >= 0.50`) when the AI deploys a `BACKLINE_CONTEST_TAGS` unit in
   *        `targetLane` in `*-back` (or melee diver in `*-front`), provided it is NOT a
   *        fragile (`health_max <= 400`) `artillery`/`summoner` placed in `*-front`.
   *      - Applies `-6.0` instead if a fragile (`health_max <= 400`) `artillery`/`summoner`
   *        is placed in `*-front` in `targetLane`.
   *   2C. **Historical Flank-Breach & Global Silence Empty-Lane Guard**:
   *      - Deducts `-10.0` when `plan` leaves either lane empty and `allObservableEnemies`
   *        includes any unit with `'unopposed_flank'` or `'split_push'` (or `unit_025`
   *        `weightedPickRate >= 0.40`).
   *      - Deducts `-6.0` when `plan` leaves either lane empty and `allObservableEnemies`
   *        includes `unit_036` (`Abjurer`) / `'global_silence'` (or `unit_036`
   *        `weightedPickRate >= 0.40`), discouraging leaving `Abjurer` unpressured during
   *        its 4s global channel.
   *   2D. **Redirect + Split Carry Counter-Alignment (`+4.5`)**:
   *      - When observable enemies include `damage_redirect` (`unit_009` / `Guardian`) or
   *        `userDeploymentPatterns.redirectSplitCarryRate >= 0.35`, rewards `split-lane` AI plans
   *        (`+4.5`) that include at least one frontline unit and one backline/dive threat so
   *        the AI contests both lanes rather than stacking into `Guardian` while leaving the
   *        enemy carry uncontested.
   *   3. **Repeated Losing Composition Penalty (`-7.0` to `-11.0`)**:
   *      - Penalizes exact unit pairs (`-7.0` to `-11.0`) or same-formation + primary-unit plans
   *        (`-7.0` to `-9.5`) that lost within the last 4 rounds (`roundsAgo <= 4`) against
   *        overlapping opponent hand archetypes (`archetypeOverlap >= 0.30`).
   *   4. **High-Pick User Hand Counter Bonus (`+2.5` per match, capped at `+6`)**:
   *      - Rewards trait/counter alignment against frequently picked opponent units.
   *
   * @param {Object} plan - Candidate plan `{ entries, leftEntries, rightEntries, formationType }`
   * @param {Object} historyProfile - Output from `analyzeMatchHistory`
   * @param {Object} [aiData] - `ai_data` v2 matchup & trait dataset
   * @param {Array<Object>} [allObservableEnemies] - Observable opponent hand/scouted units
   * @param {Object} [options] - Optional runtime overrides (e.g. `unitRegistry`, `aiUtils`)
   * @returns {number} Clamped strictly within `[-maxAdjustment, +maxAdjustment]`
   */
  function scorePlanHistoryAdjustment(plan, historyProfile, aiData, allObservableEnemies, options) {
    if (!plan || typeof plan !== 'object') return 0;
    if (!historyProfile || typeof historyProfile !== 'object') return 0;

    const sampleCount = Number(historyProfile.sampleCount || 0);
    if (!Number.isFinite(sampleCount) || sampleCount <= 0) {
      return 0;
    }

    const utils = resolveAiUtils(options);
    const maxAdjustment = (
      utils &&
      typeof utils.MAX_HISTORY_SCORE_ADJUSTMENT === 'number' &&
      Number.isFinite(utils.MAX_HISTORY_SCORE_ADJUSTMENT) &&
      utils.MAX_HISTORY_SCORE_ADJUSTMENT > 0
    )
      ? utils.MAX_HISTORY_SCORE_ADJUSTMENT
      : DEFAULT_MAX_HISTORY_ADJUSTMENT;

    const resolvedAiData = utils.resolveAiData(options, aiData);
    const normPlan = normalizeCandidatePlan(plan, resolvedAiData, utils);
    if (normPlan.entries.length === 0) return 0;

    const depPatterns = (historyProfile.userDeploymentPatterns && typeof historyProfile.userDeploymentPatterns === 'object')
      ? historyProfile.userDeploymentPatterns
      : {};
    const formationBias = (depPatterns.formationBias && typeof depPatterns.formationBias === 'object')
      ? depPatterns.formationBias
      : { sameLane: 0.5, splitLane: 0.5 };
    const laneBias = (depPatterns.laneBias && typeof depPatterns.laneBias === 'object')
      ? depPatterns.laneBias
      : { left: 0.5, right: 0.5 };

    const rawSplitRate = utils.clamp(Number(formationBias.splitLane ?? 0.5), 0, 1);
    const rawSameRate = utils.clamp(Number(formationBias.sameLane ?? (1.0 - rawSplitRate)), 0, 1);
    const formSum = rawSplitRate + rawSameRate;
    const splitLaneRate = formSum > 0 ? (rawSplitRate / formSum) : 0.5;
    const sameLaneRate = formSum > 0 ? (rawSameRate / formSum) : 0.5;

    const rawLeftShare = utils.clamp(Number(laneBias.left ?? 0.5), 0, 1);
    const rawRightShare = utils.clamp(Number(laneBias.right ?? (1.0 - rawLeftShare)), 0, 1);
    const laneSum = rawLeftShare + rawRightShare;
    const leftShare = laneSum > 0 ? (rawLeftShare / laneSum) : 0.5;
    const rightShare = laneSum > 0 ? (rawRightShare / laneSum) : 0.5;

    const matchPatterns = (historyProfile.userUnitMatchPatterns && typeof historyProfile.userUnitMatchPatterns === 'object')
      ? historyProfile.userUnitMatchPatterns
      : {};
    const unitPickRates = (matchPatterns.unitPickRates && typeof matchPatterns.unitPickRates === 'object')
      ? matchPatterns.unitPickRates
      : {};
    const aiEff = (historyProfile.aiDeploymentEffectiveness && typeof historyProfile.aiDeploymentEffectiveness === 'object')
      ? historyProfile.aiDeploymentEffectiveness
      : {};
    const laneExposureStats = (aiEff.laneExposureStats && typeof aiEff.laneExposureStats === 'object')
      ? aiEff.laneExposureStats
      : {};
    const observations = (historyProfile.matchObservations && typeof historyProfile.matchObservations === 'object')
      ? historyProfile.matchObservations
      : {};

    let rawAdjustment = 0;

    // -------------------------------------------------------------------------
    // 1. Slot-Row Discipline Guard & Ranged-Frontline Loss Penalty
    // -------------------------------------------------------------------------
    let planPlacesFragileRangedFront = false;
    let planFrontlineCount = 0;
    let planHasBacklineOrDiveThreat = false;
    let planHasSplitBacklineContester = false;
    let planHasUnopposedFlank = false;
    let planHasCrossLaneSwarm = false;

    for (let i = 0; i < normPlan.entries.length; i++) {
      const entry = normPlan.entries[i];
      const role = utils.resolveCanonicalUnitRole(entry.unit, entry.unitKey, resolvedAiData);
      const pos = entry.position || '';
      const isFrontRole = isFrontlineCanonicalRole(role);
      const isBackRole = isBacklineCarryRole(role);

      if (isFrontRole) {
        planFrontlineCount += 1;
      }

      const entryTraits = getCombinedUnitTraits(resolvedAiData, entry.unitKey, entry.unit, utils);
      const hasBacklineContestTrait = hasTraitFromSet(entryTraits, BACKLINE_CONTEST_TAGS, utils);
      if (isBackRole || hasBacklineContestTrait) {
        planHasBacklineOrDiveThreat = true;
      }
      if (role === 'bruiser' || (isBackRole && hasBacklineContestTrait)) {
        planHasSplitBacklineContester = true;
      }

      if (hasUnopposedFlankUnit(entry.unit, entry.unitKey, resolvedAiData, utils)) {
        planHasUnopposedFlank = true;
      }
      if (hasCrossLaneSwarmUnit(entry.unit, entry.unitKey, resolvedAiData, utils)) {
        planHasCrossLaneSwarm = true;
      }

      if ((isFrontRole && pos.endsWith('-back')) || (isBackRole && pos.endsWith('-front'))) {
        rawAdjustment -= 3.0;
      }
      if (
        pos.endsWith('-front') &&
        isFragileRangedFrontlineUnit(entry.unit, entry.unitKey, resolvedAiData, utils, options, role)
      ) {
        planPlacesFragileRangedFront = true;
      }
    }

    const rangedFrontlineLosses = Number(laneExposureStats.rangedFrontlineLosses || 0);
    const rangedFrontlineRounds = Number(laneExposureStats.rangedFrontlineRounds || 0);
    const rangedFrontlineWinRate = (
      laneExposureStats.rangedFrontlineWinRate !== undefined &&
      laneExposureStats.rangedFrontlineWinRate !== null
    )
      ? Number(laneExposureStats.rangedFrontlineWinRate)
      : (
          laneExposureStats.rangedFrontlineExposure &&
          typeof laneExposureStats.rangedFrontlineExposure === 'object' &&
          laneExposureStats.rangedFrontlineExposure.winRate !== undefined
            ? Number(laneExposureStats.rangedFrontlineExposure.winRate)
            : 0.5
        );

    if (
      planPlacesFragileRangedFront &&
      rangedFrontlineLosses >= 1 &&
      rangedFrontlineRounds >= 1 &&
      rangedFrontlineWinRate < 0.40
    ) {
      rawAdjustment -= 5.0;
    }

    // -------------------------------------------------------------------------
    // 1B. Solo Aura-Tank Guard & Zero-Frontline AI Plan Guard
    // -------------------------------------------------------------------------
    const soloLeftIsAuraTank = (
      normPlan.leftEntries.length === 1 &&
      isProtectiveAuraTank(normPlan.leftEntries[0].unit, normPlan.leftEntries[0].unitKey, resolvedAiData, utils)
    );
    const soloRightIsAuraTank = (
      normPlan.rightEntries.length === 1 &&
      isProtectiveAuraTank(normPlan.rightEntries[0].unit, normPlan.rightEntries[0].unitKey, resolvedAiData, utils)
    );
    if (soloLeftIsAuraTank || soloRightIsAuraTank) {
      const soloAuraTankLosses = Number(laneExposureStats.soloAuraTankLosses || 0);
      rawAdjustment -= (soloAuraTankLosses >= 1 ? 9.0 : 6.0);
    }

    const zeroFrontlineLosses = Number(laneExposureStats.zeroFrontlineLosses || 0);
    if (planFrontlineCount === 0 && zeroFrontlineLosses >= 1) {
      rawAdjustment -= 6.5;
    }

    // -------------------------------------------------------------------------
    // 1C. Shinobi (unopposed_flank) + Houndmaster (cross_lane_swarm) Anti-Synergy
    // -------------------------------------------------------------------------
    if (planHasUnopposedFlank && planHasCrossLaneSwarm) {
      rawAdjustment -= 10.0;
    }

    // -------------------------------------------------------------------------
    // 2. Formation Counter-Alignment
    // -------------------------------------------------------------------------
    if (splitLaneRate >= 0.60) {
      // User plays split-lane (1+1) heavily: award +8..+14 to AI split-lane plans
      // and deduct -8..-14 from AI same-lane (2+0) plans leaving an unguarded lane.
      const splitIntensity = utils.clamp((splitLaneRate - 0.60) / 0.40, 0, 1);
      const splitCounterSwing = 8.0 + 6.0 * splitIntensity; // +8.0 to +14.0

      if (normPlan.formationType === 'split-lane' && normPlan.leftEntries.length > 0 && normPlan.rightEntries.length > 0) {
        let soloQualityMod = 0;
        for (let i = 0; i < normPlan.entries.length; i++) {
          const entry = normPlan.entries[i];
          const slotProf = utils.getSlotProfile(resolvedAiData, entry.unitKey, entry.unit);
          if (slotProf && Number(slotProf.solo_lane) < 42) {
            soloQualityMod -= 1.0;
          }
        }
        rawAdjustment += Math.max(8.0, splitCounterSwing + soloQualityMod);
      } else if (normPlan.formationType === 'same-lane' && (normPlan.leftEntries.length === 0 || normPlan.rightEntries.length === 0)) {
        rawAdjustment -= splitCounterSwing;
      }
    } else if (sameLaneRate >= 0.65) {
      // User stacks same-lane heavily: determine if user favors a known lane ('left' or 'right')
      let favoredUserLane = null;
      if (rightShare >= 0.60 || (depPatterns.preferredSameLaneSide === 'right' && rightShare >= 0.55)) {
        favoredUserLane = 'right';
      } else if (leftShare >= 0.60 || (depPatterns.preferredSameLaneSide === 'left' && leftShare >= 0.55)) {
        favoredUserLane = 'left';
      }

      if (favoredUserLane) {
        const exposedLaneEntries = favoredUserLane === 'left' ? normPlan.leftEntries : normPlan.rightEntries;
        if (normPlan.formationType === 'split-lane' && exposedLaneEntries.length === 1) {
          const soloEntry = exposedLaneEntries[0];
          const soloMaxHp = getEffectiveMaxHealth(soloEntry.unit, soloEntry.unitKey, resolvedAiData, utils, options);
          if (soloMaxHp <= FRAGILE_SOLO_HEALTH_THRESHOLD) {
            // Penalize feeding a fragile solo unit (e.g. Wraith 290 HP) directly into user's stacked lane (-10..-14)
            const stackStrength = utils.clamp((sameLaneRate - 0.65) / 0.35, 0, 1);
            const laneDominance = utils.clamp((Math.max(leftShare, rightShare) - 0.60) / 0.40, 0, 1);
            const fragileFeedPenalty = 10.0 + 4.0 * (0.5 * stackStrength + 0.5 * laneDominance);
            rawAdjustment -= fragileFeedPenalty;
          }
        } else if (normPlan.formationType === 'same-lane' && exposedLaneEntries.length === 2) {
          // Slight positive bonus for contesting the user's stacked lane with a full 2-unit stack
          rawAdjustment += 3.5;
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2A. Zero-Frontline Split-Backline Counter-Alignment (-8.5 / +5.5)
    // -------------------------------------------------------------------------
    const noFrontlineRate = Number(depPatterns.noFrontlineRate || 0);
    const noFrontlineSplitBacklineRate = Number(depPatterns.noFrontlineSplitBacklineRate || 0);
    if (
      sampleCount >= 2 &&
      (noFrontlineSplitBacklineRate >= 0.60 || (noFrontlineRate >= 0.75 && splitLaneRate >= 0.70))
    ) {
      if (normPlan.formationType === 'same-lane') {
        rawAdjustment -= 8.5;
      } else if (normPlan.formationType === 'split-lane' && planHasSplitBacklineContester) {
        rawAdjustment += 5.5;
      }
    }

    // -------------------------------------------------------------------------
    // 2B. Dominant Slot / No-Frontline Punish (+5.0 to +8.5, or -6.0 penalty)
    // -------------------------------------------------------------------------
    const domSlotObj = (depPatterns.dominantSlot && typeof depPatterns.dominantSlot === 'object')
      ? depPatterns.dominantSlot
      : null;
    if (
      sampleCount >= 2 &&
      domSlotObj &&
      typeof domSlotObj.slot === 'string' &&
      domSlotObj.slot.trim() &&
      Number(domSlotObj.rate || 0) >= 0.40
    ) {
      const targetLane = resolveLaneSide(domSlotObj.slot, utils);
      if (targetLane === 'left' || targetLane === 'right') {
        const targetLaneEntries = targetLane === 'left' ? normPlan.leftEntries : normPlan.rightEntries;
        let hasFragileRangedInTargetFront = false;
        let hasValidBacklineContestUnit = false;

        for (let i = 0; i < targetLaneEntries.length; i++) {
          const tEntry = targetLaneEntries[i];
          const tPos = tEntry.position || '';
          const tRole = utils.resolveCanonicalUnitRole(tEntry.unit, tEntry.unitKey, resolvedAiData);
          const isFragileRangedFront = (
            tPos.endsWith('-front') &&
            isFragileRangedFrontlineUnit(tEntry.unit, tEntry.unitKey, resolvedAiData, utils, options, tRole)
          );
          if (isFragileRangedFront) {
            hasFragileRangedInTargetFront = true;
            continue;
          }

          const traits = getCombinedUnitTraits(resolvedAiData, tEntry.unitKey, tEntry.unit, utils);
          if (hasTraitFromSet(traits, BACKLINE_CONTEST_TAGS, utils)) {
            const isBackRow = tPos.endsWith('-back');
            const isFrontDiver = tPos.endsWith('-front') && (tRole === 'tank' || tRole === 'bruiser');
            if (isBackRow || isFrontDiver) {
              hasValidBacklineContestUnit = true;
            }
          }
        }

        if (hasFragileRangedInTargetFront) {
          rawAdjustment -= 6.0;
        } else if (hasValidBacklineContestUnit) {
          rawAdjustment += 5.0 + (noFrontlineRate >= 0.50 ? 3.5 : 0);
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2C. Historical Flank-Breach & Global Silence Empty-Lane Guard
    // -------------------------------------------------------------------------
    let observableHasFlankThreat = false;
    let observableHasDamageRedirect = false;
    let observableHasGlobalSilence = false;

    if (Array.isArray(allObservableEnemies)) {
      for (let i = 0; i < allObservableEnemies.length; i++) {
        const enemyObj = allObservableEnemies[i];
        if (!enemyObj || typeof enemyObj !== 'object') continue;
        const enemyKey = utils.normalizeUnitKey(enemyObj, resolvedAiData);
        const enemyTraits = getCombinedUnitTraits(resolvedAiData, enemyKey, enemyObj, utils);
        if (hasTraitFromSet(enemyTraits, FLANK_BREACH_TAGS, utils)) {
          observableHasFlankThreat = true;
        }
        if (hasDamageRedirectUnit(enemyObj, enemyKey, resolvedAiData, utils)) {
          observableHasDamageRedirect = true;
        }
        if (hasGlobalSilenceUnit(enemyObj, enemyKey, resolvedAiData, utils)) {
          observableHasGlobalSilence = true;
        }
      }
    }

    if (normPlan.leftEntries.length === 0 || normPlan.rightEntries.length === 0) {
      let hasFlankThreat = observableHasFlankThreat;

      if (!hasFlankThreat) {
        const unit025Stats = unitPickRates['unit_025'];
        const unit025PickRate = unit025Stats
          ? ((typeof unit025Stats.weightedPickRate === 'number' && Number.isFinite(unit025Stats.weightedPickRate))
              ? unit025Stats.weightedPickRate
              : Number(unit025Stats.pickRate || 0))
          : 0;
        if (unit025PickRate >= 0.40) {
          hasFlankThreat = true;
        }
      }

      if (hasFlankThreat) {
        rawAdjustment -= 10.0;
      }

      let hasGlobalSilenceThreat = observableHasGlobalSilence;
      if (!hasGlobalSilenceThreat) {
        const unit036Stats = unitPickRates['unit_036'];
        const unit036PickRate = unit036Stats
          ? ((typeof unit036Stats.weightedPickRate === 'number' && Number.isFinite(unit036Stats.weightedPickRate))
              ? unit036Stats.weightedPickRate
              : Number(unit036Stats.pickRate || 0))
          : 0;
        if (unit036PickRate >= 0.40) {
          hasGlobalSilenceThreat = true;
        }
      }

      if (hasGlobalSilenceThreat) {
        rawAdjustment -= 6.0;
      }
    }

    // -------------------------------------------------------------------------
    // 2D. Redirect + Split Carry Counter-Alignment (+4.5)
    // -------------------------------------------------------------------------
    const redirectSplitCarryRate = Number(depPatterns.redirectSplitCarryRate || 0);
    if (
      (observableHasDamageRedirect || redirectSplitCarryRate >= 0.35) &&
      normPlan.formationType === 'split-lane' &&
      normPlan.leftEntries.length > 0 &&
      normPlan.rightEntries.length > 0 &&
      planFrontlineCount >= 1 &&
      planHasBacklineOrDiveThreat
    ) {
      rawAdjustment += 4.5;
    }

    // -------------------------------------------------------------------------
    // 3. Repeated Losing Composition Penalty (-7.0 to -11.0, roundsAgo <= 4)
    // -------------------------------------------------------------------------
    const planUnitKeys = [];
    const planUnitSet = Object.create(null);
    for (let i = 0; i < normPlan.entries.length; i++) {
      const k = normPlan.entries[i].unitKey;
      if (k && !planUnitSet[k]) {
        planUnitSet[k] = true;
        planUnitKeys.push(k);
      }
    }
    const planPipePairKey = planUnitKeys.length >= 2
      ? makePipePairKey(planUnitKeys[0], planUnitKeys[1])
      : null;
    const planPlusPairKey = planUnitKeys.length >= 2
      ? (planUnitKeys[0] < planUnitKeys[1] ? (planUnitKeys[0] + '+' + planUnitKeys[1]) : (planUnitKeys[1] + '+' + planUnitKeys[0]))
      : null;

    // Build user's current observable hand archetype signature
    const obsKeys = utils.extractUniqueUnitKeys(allObservableEnemies, resolvedAiData);
    const currentUserUnitSet = Object.create(null);
    const currentUserRoleSet = Object.create(null);
    const currentUserTraitSet = Object.create(null);

    for (let i = 0; i < obsKeys.length; i++) {
      const ok = obsKeys[i];
      currentUserUnitSet[ok] = true;
      const oRole = utils.resolveCanonicalUnitRole(null, ok, resolvedAiData);
      if (oRole) currentUserRoleSet[oRole] = true;
      const oTags = utils.getUnitTagProfile(resolvedAiData, ok);
      for (let t = 0; t < oTags.traits.length; t++) {
        currentUserTraitSet[oTags.traits[t]] = true;
      }
    }

    const recentDeployments = Array.isArray(aiEff.recentDeployments) ? aiEff.recentDeployments : [];
    let maxRepeatLossPenalty = 0;

    for (let i = 0; i < recentDeployments.length; i++) {
      const rec = recentDeployments[i];
      if (!rec || rec.winner !== 'user') continue;
      const roundsAgo = Number(rec.roundsAgo ?? ((recentDeployments.length - 1) - i));
      if (!Number.isFinite(roundsAgo) || roundsAgo < 0 || roundsAgo > 4) continue; // 4-round memory window

      // Compute archetype overlap between the lost round's user deployment and current user hand
      let archetypeOverlap = 0.85;
      const pastUserKeys = Array.isArray(rec.userUnitKeys) ? rec.userUnitKeys : [];
      if (obsKeys.length > 0 && pastUserKeys.length > 0) {
        let unitHits = 0;
        let roleOrTraitHits = 0;
        for (let u = 0; u < pastUserKeys.length; u++) {
          const pk = pastUserKeys[u];
          if (currentUserUnitSet[pk]) {
            unitHits += 1;
          } else {
            const pRole = utils.resolveCanonicalUnitRole(null, pk, resolvedAiData);
            if (pRole && currentUserRoleSet[pRole]) {
              roleOrTraitHits += 0.6;
            } else {
              const pTags = utils.getUnitTagProfile(resolvedAiData, pk);
              for (let t = 0; t < pTags.traits.length; t++) {
                if (currentUserTraitSet[pTags.traits[t]]) {
                  roleOrTraitHits += 0.4;
                  break;
                }
              }
            }
          }
        }
        const rawOverlap = (unitHits + roleOrTraitHits) / pastUserKeys.length;
        archetypeOverlap = utils.clamp(rawOverlap, 0, 1);
      }

      if (archetypeOverlap < 0.30) continue;

      const recencyFactor = Math.max(0.70, 1.0 - 0.075 * roundsAgo);
      const isExactPairMatch = Boolean(
        planPipePairKey &&
        rec.aiPairKey &&
        (rec.aiPairKey === planPipePairKey || rec.aiPairKey === planPlusPairKey)
      );

      if (isExactPairMatch) {
        const penalty = utils.clamp(11.0 * recencyFactor * (0.75 + 0.25 * archetypeOverlap), 7.0, 11.0);
        if (penalty > maxRepeatLossPenalty) {
          maxRepeatLossPenalty = penalty;
        }
      } else if (rec.aiFormation && rec.aiFormation === normPlan.formationType) {
        const pastAiKeys = Array.isArray(rec.aiUnitKeys) ? rec.aiUnitKeys : [];
        let sharedPrimaryUnit = false;
        for (let a = 0; a < pastAiKeys.length; a++) {
          if (planUnitSet[pastAiKeys[a]]) {
            sharedPrimaryUnit = true;
            break;
          }
        }
        if (sharedPrimaryUnit) {
          const penalty = utils.clamp(9.0 * recencyFactor * (0.80 + 0.20 * archetypeOverlap), 7.0, 9.5);
          if (penalty > maxRepeatLossPenalty) {
            maxRepeatLossPenalty = penalty;
          }
        }
      }
    }

    // Fallback check against aggregate `pairEffectiveness` if `recentDeployments` wasn't populated
    if (maxRepeatLossPenalty === 0 && planPipePairKey && aiEff.pairEffectiveness && typeof aiEff.pairEffectiveness === 'object') {
      const pStat = aiEff.pairEffectiveness[planPipePairKey] || (planPlusPairKey ? aiEff.pairEffectiveness[planPlusPairKey] : null);
      if (pStat && Number(pStat.losses || 0) >= 1 && Number(pStat.winRate ?? 0.5) < 0.40) {
        maxRepeatLossPenalty = utils.clamp(7.0 + 2.0 * Math.min(2, Number(pStat.losses)), 7.0, 11.0);
      }
    }

    rawAdjustment -= maxRepeatLossPenalty;

    // -------------------------------------------------------------------------
    // 4. High-Pick User Hand Counter Bonus (+2.5 per match, capped at +6)
    // -------------------------------------------------------------------------
    const coreUnits = Array.isArray(observations.repeatedUserCoreUnits)
      ? observations.repeatedUserCoreUnits
      : [];
    const targetUserKeys = [];
    const seenTargetKeys = Object.create(null);

    for (let i = 0; i < obsKeys.length; i++) {
      if (!seenTargetKeys[obsKeys[i]]) {
        seenTargetKeys[obsKeys[i]] = true;
        targetUserKeys.push(obsKeys[i]);
      }
    }
    for (let i = 0; i < coreUnits.length; i++) {
      if (!seenTargetKeys[coreUnits[i]]) {
        seenTargetKeys[coreUnits[i]] = true;
        targetUserKeys.push(coreUnits[i]);
      }
    }

    if (targetUserKeys.length > 0 && normPlan.entries.length > 0) {
      let highPickCounterBonus = 0;
      let standardCounterBonus = 0;

      for (let t = 0; t < targetUserKeys.length; t++) {
        const userKey = targetUserKeys[t];
        const pickInfo = unitPickRates[userKey];
        const pickRate = pickInfo
          ? ((typeof pickInfo.weightedPickRate === 'number' && Number.isFinite(pickInfo.weightedPickRate))
              ? pickInfo.weightedPickRate
              : Number(pickInfo.pickRate || 0))
          : 0;
        const isHighPickUnit = Boolean(
          (pickInfo && pickInfo.offered > 0 && pickRate >= 0.50) ||
          (pickInfo && Number(pickInfo.deployed || 0) >= 2) ||
          coreUnits.indexOf(userKey) !== -1
        );

        const userTags = utils.getUnitTagProfile(resolvedAiData, userKey);
        const userTargetTags = new Set(userTags.traits.concat(userTags.weak_to));
        if (userTargetTags.size === 0) continue;

        for (let a = 0; a < normPlan.entries.length; a++) {
          const aiKey = normPlan.entries[a].unitKey;
          if (!aiKey) continue;
          const aiTags = utils.getUnitTagProfile(resolvedAiData, aiKey);
          const matchedTags = new Set();

          for (let c = 0; c < aiTags.counters.length; c++) {
            const tag = aiTags.counters[c];
            if (userTargetTags.has(tag)) {
              matchedTags.add(tag);
            }
          }

          if (matchedTags.size > 0) {
            if (isHighPickUnit) {
              highPickCounterBonus += matchedTags.size * 2.5;
            } else {
              standardCounterBonus += matchedTags.size * 0.75;
            }
          }
        }
      }

      rawAdjustment += Math.min(6.0, highPickCounterBonus) + Math.min(2.0, standardCounterBonus);
    }

    const clampedAdjustment = utils.clamp(rawAdjustment, -maxAdjustment, maxAdjustment);
    return Number(clampedAdjustment.toFixed(4));
  }

  /**
   * Resolves `ai_data` via `EnemyAIUtils.resolveAiData` and delegates unit key
   * normalization to `EnemyAIUtils.normalizeUnitKey`.
   * @param {Object|string|number} unitOrId
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function normalizeUnitKey(unitOrId, aiData) {
    const utils = resolveAiUtils();
    const resolvedAiData = utils.resolveAiData(null, aiData);
    return utils.normalizeUnitKey(unitOrId, resolvedAiData);
  }

  // ===========================================================================
  // 4. MODULE EXPORT
  // ===========================================================================

  return {
    analyzeMatchHistory: analyzeMatchHistory,
    computeHypothesisWeights: computeHypothesisWeights,
    scorePlanHistoryAdjustment: scorePlanHistoryAdjustment,
    normalizeUnitKey: normalizeUnitKey
  };
}));