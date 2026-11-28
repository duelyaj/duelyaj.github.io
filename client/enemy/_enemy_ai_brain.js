/**
 * =============================================================================
 * enemy_ai_brain.js - Context-Aware Tactical Matchup & Multi-Lane AI Engine
 * =============================================================================
 * Last Updated: 2026-11-26
 *
 * Standalone Universal Module Definition (UMD) tactical brain for game.
 * Delegates shared constants, dataset/state resolvers, unit/slot/role normalizers,
 * `ai_data` accessors, cloning helpers, and combinatorics utilities to
 * `EnemyAIUtils` (`enemy_ai_utils.js`) while focusing exclusively on tactical
 * multi-lane evaluation and deployment selection across four weighted dimensions:
 *   1. Positional Slot Suitability (`slot_profile`: front, back, solo_lane)
 *   2. Situational Matchup Matrix (`against_solo`, `as_solo`, `against_pair`, `as_pair`, `against_2v1`, `push_tempo`)
 *   3. Trait / Counter / Weak-To Synergy, Aura Protection, Assassin Dive, Unopposed Flank & Cross-Lane Peel
 *   4. Macro Multi-Lane Optimization across Left & Right lanes (`2+2`, `2+1`, `2+0`, `1+1`)
 *
 * Historical Match-History Coordination (`EnemyAIHelper` & `SystemGameData`):
 *   - Optionally resolves `EnemyAIHelper` (`enemy_ai_helper.js`), pre-computed `options.historyProfile`,
 *     or concluded rounds from `SystemGameData` (`battle_data.match_history`) / `userData` fallbacks
 *     in strict read-only mode.
 *   - Calibrates hidden opponent lane hypothesis weights (`computeHypothesisWeights`)
 *     using empirical pick rates, pair co-deployments, lane/formation biases, and
 *     post-outcome tendencies when `visibleEnemyLanes` is not provided.
 *   - Applies a bounded secondary tactical score adjustment (`scorePlanHistoryAdjustment`,
 *     clamped strictly within `[-24, +24]`) during full-board evaluation while
 *     falling back cleanly to exact baseline behavior when history is unavailable or empty.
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
      globalThis.EnemyAIBrain = exports;
    }
  } else {
    // Browser Global Scope Registration
    if (root) root.EnemyAIBrain = exports;
    if (typeof globalThis !== 'undefined') globalThis.EnemyAIBrain = exports;
    if (typeof window !== 'undefined') window.EnemyAIBrain = exports;
    if (typeof self !== 'undefined') self.EnemyAIBrain = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this)), function (root) {
  'use strict';

  // ===========================================================================
  // 1. BRAIN-SPECIFIC CONSTANTS & RUNTIME MODULE RESOLVERS
  // ===========================================================================

  const TIE_BREAK_WINDOW = 2.5;
  const LOSING_STREAK_TIE_BREAK_WINDOW = 0.75;

  const SNIPER_LINE_AOE_TAGS = new Set([
    'sniper_range',
    'backline_snipe',
    'line_aoe',
    'armor_ignore'
  ]);

  const AOE_CARRY_UNIT_KEYS = new Set([
    'unit_009', // Evoker
    'unit_010', // Sorcerer
    'unit_011', // Arsonist
    'unit_012', // Frostweaver
    'unit_031', // Tidecaller
    'unit_032'  // Starcaller
  ]);

  const REQUIRED_UTIL_METHODS = [
    'resolveAiData',
    'resolveMatchHistory',
    'normalizeUnitKey',
    'normalizeToAiKey',
    'deepCloneUnit',
    'combinations',
    'permutations',
    'getNeutralScore',
    'getSafeStats',
    'computeStatPower',
    'resolveUnitRoleWithFallback',
    'getSlotProfile',
    'getUnitPushTempo',
    'getMatchupScore',
    'getAverageRosterMetric',
    'getUnitTagProfile',
    'hasAnyTraitInSet',
    'parseLaneSide'
  ];

  /**
   * Checks whether a unit has the `'unopposed_flank'` trait (or canonical key `'unit_025'`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasUnopposedFlankTrait(aiData, unitKey, unit, utils) {
    if (unitKey === 'unit_025') return true;
    const tagProfile = utils.getUnitTagProfile(aiData, unitKey);
    if (Array.isArray(tagProfile.traits) && tagProfile.traits.indexOf('unopposed_flank') !== -1) {
      return true;
    }
    const runtimeTraits = (unit && Array.isArray(unit.traits)) ? unit.traits : [];
    return runtimeTraits.indexOf('unopposed_flank') !== -1;
  }

  /**
   * Checks whether a unit has the `'cross_lane_swarm'` trait (or canonical key `'unit_032'` / `Houndmaster`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasCrossLaneSwarmTrait(aiData, unitKey, unit, utils) {
    if (unitKey === 'unit_032') return true;
    const traits = getMergedUnitTraits(aiData, unitKey, unit, utils);
    return traits.indexOf('cross_lane_swarm') !== -1;
  }

  /**
   * Checks whether a unit has the `'global_silence'` trait (or canonical key `'unit_036'` / `Abjurer`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasGlobalSilenceTrait(aiData, unitKey, unit, utils) {
    if (unitKey === 'unit_036') return true;
    const traits = getMergedUnitTraits(aiData, unitKey, unit, utils);
    return traits.indexOf('global_silence') !== -1;
  }

  /**
   * Checks whether a unit poses an unopposed-flank / split-push breach threat
   * (`'unopposed_flank'` trait, `'split_push'` trait, or canonical key `'unit_025'`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasFlankOrSplitThreat(aiData, unitKey, unit, utils) {
    if (hasUnopposedFlankTrait(aiData, unitKey, unit, utils)) return true;
    const tagProfile = utils.getUnitTagProfile(aiData, unitKey);
    if (Array.isArray(tagProfile.traits) && tagProfile.traits.indexOf('split_push') !== -1) {
      return true;
    }
    const runtimeTraits = (unit && Array.isArray(unit.traits)) ? unit.traits : [];
    return runtimeTraits.indexOf('split_push') !== -1;
  }

  /**
   * Collects merged trait tags from both `aiData[unitKey].traits` and runtime `unit.traits`.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {Array<string>}
   */
  function getMergedUnitTraits(aiData, unitKey, unit, utils) {
    const tagProfile = utils.getUnitTagProfile(aiData, unitKey);
    const merged = Array.isArray(tagProfile.traits) ? tagProfile.traits.slice() : [];
    const runtimeTraits = (unit && Array.isArray(unit.traits)) ? unit.traits : [];
    for (let i = 0; i < runtimeTraits.length; i++) {
      if (merged.indexOf(runtimeTraits[i]) === -1) {
        merged.push(runtimeTraits[i]);
      }
    }
    return merged;
  }

  /**
   * Checks whether a unit is a protective-aura tank (`role === 'tank'` with any trait in
   * `utils.PROTECTIVE_AURA_TAGS` or `'passive_aura'`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function isProtectiveAuraTank(aiData, unitKey, unit, utils) {
    const role = utils.resolveUnitRoleWithFallback(unit, aiData[unitKey]);
    if (role !== 'tank') return false;
    const traits = getMergedUnitTraits(aiData, unitKey, unit, utils);
    if (utils.hasAnyTraitInSet(traits, utils.PROTECTIVE_AURA_TAGS)) {
      return true;
    }
    return traits.indexOf('passive_aura') !== -1;
  }

  /**
   * Checks whether a unit is a `damage_redirect` tank (`unit_009` or `traits.includes('damage_redirect')`).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function isDamageRedirectTank(aiData, unitKey, unit, utils) {
    if (unitKey === 'unit_009') return true;
    const traits = getMergedUnitTraits(aiData, unitKey, unit, utils);
    return traits.indexOf('damage_redirect') !== -1;
  }

  /**
   * Checks whether a unit is an `artillery` or `summoner` carry.
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function isBacklineCarryRole(aiData, unitKey, unit, utils) {
    const role = utils.resolveUnitRoleWithFallback(unit, aiData[unitKey]);
    return role === 'artillery' || role === 'summoner';
  }

  /**
   * Checks whether an observable enemy roster (hand or scouted board) contains zero `tank`/`bruiser` units.
   * @param {Object} aiData
   * @param {Array<Object>} observableEnemies
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasZeroEnemyFrontline(aiData, observableEnemies, utils) {
    if (!Array.isArray(observableEnemies) || observableEnemies.length === 0) {
      return false;
    }
    let validCount = 0;
    for (let i = 0; i < observableEnemies.length; i++) {
      const opp = observableEnemies[i];
      if (!opp || isIgnoredVisualEffectUnit(opp, 'enemy')) continue;
      validCount++;
      const oppKey = utils.normalizeUnitKey(opp, aiData);
      const oppRole = utils.resolveUnitRoleWithFallback(opp, aiData[oppKey]);
      if (oppRole === 'tank' || oppRole === 'bruiser') {
        return false;
      }
    }
    return validCount > 0;
  }

  /**
   * Checks whether an observable enemy roster includes `Illusionist` (`unit_028` or `'clone_summon'`).
   * @param {Object} aiData
   * @param {Array<Object>} observableEnemies
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasObservableIllusionist(aiData, observableEnemies, utils) {
    if (!Array.isArray(observableEnemies) || observableEnemies.length === 0) {
      return false;
    }
    for (let i = 0; i < observableEnemies.length; i++) {
      const opp = observableEnemies[i];
      if (!opp || isIgnoredVisualEffectUnit(opp, 'enemy')) continue;
      const oppKey = utils.normalizeUnitKey(opp, aiData);
      if (oppKey === 'unit_028') return true;
      const traits = getMergedUnitTraits(aiData, oppKey, opp, utils);
      if (traits.indexOf('clone_summon') !== -1) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks whether an AI unit has AoE / chain carry capability (`AOE_CHAIN_HAZARD_TAGS`,
   * `'aoe_cleave'`, or canonical AoE carry unit keys).
   * @param {Object} aiData
   * @param {string|null} unitKey
   * @param {Object} [unit]
   * @param {Object} utils
   * @returns {boolean}
   */
  function hasAoeOrChainCarryCapability(aiData, unitKey, unit, utils) {
    if (unitKey && AOE_CARRY_UNIT_KEYS.has(unitKey)) {
      return true;
    }
    const traits = getMergedUnitTraits(aiData, unitKey, unit, utils);
    if (utils.hasAnyTraitInSet(traits, utils.AOE_CHAIN_HAZARD_TAGS)) {
      return true;
    }
    if (traits.indexOf('aoe_cleave') !== -1) {
      return true;
    }
    return false;
  }

  /**
   * Checks whether an AI entry qualifies as a fast diver/bruiser or sniper/artillery
   * capable of contesting and pressuring an opponent's backline/channeler lane.
   * @param {Object} aiData
   * @param {{ unit: Object, position: string, unitKey: string }} entry
   * @param {Object} utils
   * @returns {boolean}
   */
  function isBacklinePressureUnit(aiData, entry, utils) {
    if (!entry || !entry.unit) return false;
    const role = utils.resolveUnitRoleWithFallback(entry.unit, aiData[entry.unitKey]);
    const pushTempo = utils.getUnitPushTempo(aiData, entry.unitKey, entry.unit);
    const mergedTraits = getMergedUnitTraits(aiData, entry.unitKey, entry.unit, utils);

    if (role === 'artillery') {
      return true;
    }
    if (pushTempo >= 70) {
      return true;
    }
    if (utils.hasAnyTraitInSet(mergedTraits, utils.BACKLINE_DIVE_TAGS)) {
      return true;
    }
    if (utils.hasAnyTraitInSet(mergedTraits, SNIPER_LINE_AOE_TAGS)) {
      return true;
    }
    return false;
  }

  /**
   * Resolves `EngineTargeting` safely across options or global scopes when available.
   * @param {Object} [options]
   * @returns {Object|null}
   */
  function resolveEngineTargeting(options) {
    if (options && typeof options === 'object') {
      if (options.EngineTargeting && typeof options.EngineTargeting === 'object') {
        return options.EngineTargeting;
      }
      if (
        options.engines &&
        typeof options.engines === 'object' &&
        options.engines.EngineTargeting &&
        typeof options.engines.EngineTargeting === 'object'
      ) {
        return options.engines.EngineTargeting;
      }
    }

    if (typeof EngineTargeting !== 'undefined' && EngineTargeting && typeof EngineTargeting === 'object') {
      return EngineTargeting;
    }
    if (typeof globalThis !== 'undefined' && globalThis.EngineTargeting && typeof globalThis.EngineTargeting === 'object') {
      return globalThis.EngineTargeting;
    }
    if (typeof window !== 'undefined' && window.EngineTargeting && typeof window.EngineTargeting === 'object') {
      return window.EngineTargeting;
    }
    if (typeof self !== 'undefined' && self.EngineTargeting && typeof self.EngineTargeting === 'object') {
      return self.EngineTargeting;
    }
    if (typeof global !== 'undefined' && global.EngineTargeting && typeof global.EngineTargeting === 'object') {
      return global.EngineTargeting;
    }
    if (root && typeof root === 'object' && root.EngineTargeting && typeof root.EngineTargeting === 'object') {
      return root.EngineTargeting;
    }

    return null;
  }

  /**
   * Checks whether `unit` carries runtime battlefield or explicit health/targetability state
   * (as opposed to a bare deployment card stub without `health_current` or instance metadata).
   * @param {Object} unit
   * @returns {boolean}
   */
  function hasRuntimeCombatState(unit) {
    if (!unit || typeof unit !== 'object') return false;
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    const targets = inner ? [unit, inner] : [unit];

    for (let i = 0; i < targets.length; i++) {
      const obj = targets[i];
      if (!obj || typeof obj !== 'object') continue;
      if (
        obj.health_current !== undefined ||
        (obj.main_stats && obj.main_stats.health_current !== undefined) ||
        (obj.stats && obj.stats.health_current !== undefined) ||
        obj.instanceId !== undefined ||
        obj.team !== undefined ||
        obj.side !== undefined ||
        typeof obj.x === 'number' ||
        obj.isDead !== undefined ||
        obj.despawned !== undefined ||
        obj.breached !== undefined ||
        obj.hasReachedZone !== undefined ||
        obj.isExiled !== undefined ||
        obj.isSuspended !== undefined ||
        obj.isHidden !== undefined ||
        obj.isStealthed !== undefined ||
        obj.stealth !== undefined ||
        obj.isInvulnerable !== undefined ||
        obj.invulnerable !== undefined ||
        Array.isArray(obj.statusEffects) ||
        Array.isArray(obj.statuses)
      ) {
        return true;
      }
    }

    return false;
  }

  /**
   * Local guard helper that returns `true` when `unit` (or `unit.unit`) is a pure visual-effect-only
   * or untargetable entity (e.g., an attached Seraph via `guardian_grace` with
   * `isVisualEffectOnly: true`, `isUnaffectedByEffects: true`, `isUntargetable: true`, or `untargetable: true`),
   * and also respects `EngineTargeting.isTargetable(unit, observerTeam)` when `EngineTargeting` is available.
   *
   * @param {Object} unit
   * @param {string|Object} [observerTeam='enemy']
   * @param {Object} [options]
   * @returns {boolean}
   */
  function isIgnoredVisualEffectUnit(unit, observerTeam, options) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) {
      return true;
    }

    const targets = [unit];
    let current = unit;
    for (let depth = 0; depth < 4; depth++) {
      if (current && typeof current.unit === 'object' && !Array.isArray(current.unit) && current.unit !== current) {
        targets.push(current.unit);
        current = current.unit;
      } else {
        break;
      }
    }

    for (let i = 0; i < targets.length; i++) {
      const obj = targets[i];
      if (!obj || typeof obj !== 'object') continue;
      if (
        obj.isVisualEffectOnly === true ||
        obj.isUnaffectedByEffects === true ||
        obj.isUntargetable === true ||
        obj.untargetable === true
      ) {
        return true;
      }
      if (obj.main_stats && typeof obj.main_stats === 'object') {
        if (
          obj.main_stats.isVisualEffectOnly === true ||
          obj.main_stats.isUnaffectedByEffects === true ||
          obj.main_stats.isUntargetable === true ||
          obj.main_stats.untargetable === true
        ) {
          return true;
        }
      }
      if (obj.stats && typeof obj.stats === 'object') {
        if (
          obj.stats.isVisualEffectOnly === true ||
          obj.stats.isUnaffectedByEffects === true ||
          obj.stats.isUntargetable === true ||
          obj.stats.untargetable === true
        ) {
          return true;
        }
      }
    }

    const targetingEngine = resolveEngineTargeting(options);
    if (targetingEngine && typeof targetingEngine.isTargetable === 'function' && hasRuntimeCombatState(unit)) {
      const teamToObserve = (observerTeam !== undefined && observerTeam !== null) ? observerTeam : 'enemy';
      if (targetingEngine.isTargetable(unit, teamToObserve) === false) {
        return true;
      }
    }

    return false;
  }

  /**
   * Builds a lightweight inline fallback implementation only when `EnemyAIUtils`
   * is completely absent from all global/module scopes.
   * @returns {Object}
   */
  function buildFallbackAiUtils() {
    const VALID_SLOTS = Object.freeze(['left-front', 'left-back', 'right-front', 'right-back']);
    const SLOT_PRIORITY = Object.freeze({ 'left-front': 0, 'left-back': 1, 'right-front': 2, 'right-back': 3 });
    const DEFAULT_NEUTRAL_SCORE = 50;
    const MAX_HISTORY_SCORE_ADJUSTMENT = 24;
    const FRONTLINE_ROLES = new Set(['tank', 'defender', 'bruiser', 'fighter', 'melee', 'warrior', 'vanguard']);
    const BACKLINE_ROLES = new Set(['artillery', 'summoner', 'ranged', 'burst', 'ranger', 'mage', 'marksman', 'support', 'healer']);
    const AOE_CHAIN_HAZARD_TAGS = new Set(['chain_bounce', 'aoe_hazard', 'aoe_spread', 'magic_aoe', 'line_aoe']);
    const PROTECTIVE_AURA_TAGS = new Set(['damage_reduction_aura', 'armor_aura', 'defense_aura']);
    const BACKLINE_DIVE_TAGS = new Set(['teleport_dive', 'backline_assassin']);
    const MATCHUP_METRIC_INDEX = Object.freeze({
      against_solo: 0,
      as_solo: 1,
      against_pair: 2,
      as_pair: 3,
      against_2v1: 4
    });
    const hydratedDatasetCache = new WeakMap();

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

    function getNeutralScore(aiData) {
      return (aiData && aiData.meta && typeof aiData.meta.neutral_score === 'number' && Number.isFinite(aiData.meta.neutral_score))
        ? aiData.meta.neutral_score
        : DEFAULT_NEUTRAL_SCORE;
    }

    function normalizeUnitKey(unitOrId, aiData) {
      if (unitOrId === null || unitOrId === undefined) return null;
      const target = (typeof unitOrId === 'object' && unitOrId.unit && typeof unitOrId.unit === 'object') ? unitOrId.unit : unitOrId;
      const rawId = (typeof target === 'object') ? (target.id ?? target.unitId ?? target.unit_id) : target;
      const rawName = (typeof target === 'object') ? (target.name || target.unitName || null) : null;
      const lookup = function (name) {
        const cleaned = String(name).trim().toLowerCase().replace(/\.js$/i, '');
        if (!cleaned) return null;
        const dataset = (aiData && typeof aiData === 'object' && Object.keys(aiData).length > 0) ? aiData : resolveAiData();
        if (dataset && typeof dataset === 'object') {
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
        }
        return null;
      };
      if (rawId !== null && rawId !== undefined) {
        const str = String(rawId).trim();
        if (/^\d+$/.test(str)) return 'unit_' + str.padStart(3, '0');
        const m = str.match(/^unit[_\-\s]*(\d+)(?:[_\-\s.].*)?$/i);
        if (m && m[1]) return 'unit_' + m[1].padStart(3, '0');
        const byIdName = lookup(str);
        if (byIdName) return byIdName;
      }
      return rawName ? lookup(rawName) : null;
    }

    function getSafeStats(unit) {
      if (isIgnoredVisualEffectUnit(unit, unit && (unit.team || 'enemy'))) {
        return {
          health_max: 0,
          defense: 0,
          attack_damage: 0,
          attack_range: 0
        };
      }
      const ms = (unit && typeof unit.main_stats === 'object' && unit.main_stats) || {};
      const leg = (unit && typeof unit.stats === 'object' && unit.stats) || {};
      const hm = Number(ms.health_max ?? leg.health_max ?? leg.health);
      const def = Number(ms.defense ?? leg.defense);
      const ad = Number(ms.attack_damage ?? leg.attack_damage ?? leg.attack);
      const rng = Number(ms.attack_range ?? leg.attack_range ?? leg.range);
      return {
        health_max: Number.isFinite(hm) ? hm : 400,
        defense: Number.isFinite(def) ? def : 10,
        attack_damage: Number.isFinite(ad) ? ad : 40,
        attack_range: Number.isFinite(rng) ? rng : 1
      };
    }

    function resolveUnitRoleWithFallback(unit, unitMeta) {
      if (unitMeta && typeof unitMeta.role === 'string' && unitMeta.role.trim()) return unitMeta.role.trim().toLowerCase();
      if (unit && typeof unit.role === 'string' && unit.role.trim()) return unit.role.trim().toLowerCase();
      const s = getSafeStats(unit);
      return s.attack_range > 1 ? 'artillery' : ((s.defense >= 25 || s.health_max >= 540) ? 'tank' : 'bruiser');
    }

    function getUnitTagProfile(aiData, unitKey) {
      const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
      return {
        traits: (entry && Array.isArray(entry.traits)) ? entry.traits : [],
        counters: (entry && Array.isArray(entry.counters)) ? entry.counters : [],
        weak_to: (entry && Array.isArray(entry.weak_to)) ? entry.weak_to : []
      };
    }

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

      const isLegacy = !(aiData.meta && (aiData.meta.version === 2 || aiData.meta.neutral_score === 50)) && val >= 0 && val <= 5;
      return isLegacy ? ((val - 1) * 20 + 10) : val;
    }

    function deepCloneUnit(value, seen) {
      if (value === null || typeof value !== 'object') return value;
      const refs = seen || new WeakMap();
      if (refs.has(value)) return refs.get(value);
      if (value instanceof Date) return new Date(value.getTime());
      if (value instanceof RegExp) return new RegExp(value.source, value.flags);
      if (Array.isArray(value)) {
        const arr = new Array(value.length);
        refs.set(value, arr);
        for (let i = 0; i < value.length; i++) arr[i] = deepCloneUnit(value[i], refs);
        return arr;
      }
      const copy = {};
      refs.set(value, copy);
      const keys = Object.keys(value);
      for (let i = 0; i < keys.length; i++) copy[keys[i]] = deepCloneUnit(value[keys[i]], refs);
      return copy;
    }

    return {
      VALID_SLOTS: VALID_SLOTS,
      SLOT_PRIORITY: SLOT_PRIORITY,
      DEFAULT_NEUTRAL_SCORE: DEFAULT_NEUTRAL_SCORE,
      MAX_HISTORY_SCORE_ADJUSTMENT: MAX_HISTORY_SCORE_ADJUSTMENT,
      AOE_CHAIN_HAZARD_TAGS: AOE_CHAIN_HAZARD_TAGS,
      PROTECTIVE_AURA_TAGS: PROTECTIVE_AURA_TAGS,
      BACKLINE_DIVE_TAGS: BACKLINE_DIVE_TAGS,
      resolveAiData: resolveAiData,
      resolveMatchHistory: function (options, userData) {
        if (options && options.useMatchHistory === false) return [];
        if (options && Array.isArray(options.matchHistory)) return options.matchHistory.slice();
        if (options && options.battleData && Array.isArray(options.battleData.match_history)) return options.battleData.match_history.slice();
        if (userData && Array.isArray(userData.match_history)) return userData.match_history.slice();
        if (userData && userData.battle_data && Array.isArray(userData.battle_data.match_history)) return userData.battle_data.match_history.slice();
        return [];
      },
      normalizeUnitKey: normalizeUnitKey,
      normalizeToAiKey: normalizeUnitKey,
      deepCloneUnit: deepCloneUnit,
      combinations: function (items, k) {
        const res = [];
        if (k === 0) return [[]];
        if (k > items.length) return res;
        (function bt(start, cur) {
          if (cur.length === k) { res.push(cur.slice()); return; }
          for (let i = start; i <= items.length - (k - cur.length); i++) { cur.push(items[i]); bt(i + 1, cur); cur.pop(); }
        }(0, []));
        return res;
      },
      permutations: function (items) {
        const res = [];
        if (items.length === 0) return [[]];
        (function bt(used, cur) {
          if (cur.length === items.length) { res.push(cur.slice()); return; }
          for (let i = 0; i < items.length; i++) {
            if (used[i]) continue;
            used[i] = true; cur.push(items[i]); bt(used, cur); cur.pop(); used[i] = false;
          }
        }(new Array(items.length).fill(false), []));
        return res;
      },
      getNeutralScore: getNeutralScore,
      getSafeStats: getSafeStats,
      computeStatPower: function (unit) {
        if (isIgnoredVisualEffectUnit(unit, unit && (unit.team || 'enemy'))) {
          return 0;
        }
        const s = getSafeStats(unit);
        return s.health_max + s.attack_damage * 4;
      },
      resolveUnitRoleWithFallback: resolveUnitRoleWithFallback,
      getSlotProfile: function (aiData, unitKey, unit) {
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
        if (role === 'tank' || role === 'defender') return { front: 90, back: 25, solo_lane: neutral };
        if (FRONTLINE_ROLES.has(role)) return { front: 76, back: 26, solo_lane: 72 };
        if (role === 'artillery') return { front: 16, back: 92, solo_lane: 45 };
        if (role === 'summoner' || BACKLINE_ROLES.has(role)) return { front: 22, back: 88, solo_lane: 68 };
        return { front: neutral, back: neutral, solo_lane: neutral };
      },
      getUnitPushTempo: function (aiData, unitKey, unit) {
        const entry = (aiData && unitKey && typeof aiData[unitKey] === 'object') ? aiData[unitKey] : null;
        if (entry && entry.push_tempo !== undefined && entry.push_tempo !== null && Number.isFinite(Number(entry.push_tempo))) {
          return Number(entry.push_tempo);
        }
        const role = resolveUnitRoleWithFallback(unit, entry);
        let tempo = (role === 'tank' || role === 'defender') ? 44 : (role === 'artillery' ? 62 : (role === 'bruiser' ? 68 : (role === 'summoner' ? 76 : 55)));
        const tags = new Set(getUnitTagProfile(aiData, unitKey).traits.concat((unit && Array.isArray(unit.traits)) ? unit.traits : []));
        if (tags.has('breach_rusher')) tempo += 12;
        if (tags.has('airborne_summon')) tempo += 8;
        if (tags.has('summon_swarm')) tempo += 10;
        if (tags.has('clone_summon')) tempo += 6;
        if (tags.has('swarm_scaler')) tempo += 8;
        if (tags.has('team_haste')) tempo += 5;
        if (tags.has('fast_movespeed')) tempo += 5;
        if (tags.has('damage_redirect')) tempo -= 12;
        if (tags.has('slow_movespeed')) tempo -= 5;
        tempo += Math.max(-6, Math.min(8, (getSafeStats(unit).attack_damage - 35) * 0.2));
        return Math.max(30, Math.min(95, Math.round(tempo)));
      },
      getMatchupScore: getMatchupScore,
      getAverageRosterMetric: function (aiData, unitKey, metric) {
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
      },
      getUnitTagProfile: getUnitTagProfile,
      hasAnyTraitInSet: function (traits, targetSet) {
        if (!Array.isArray(traits) || !targetSet) return false;
        for (let i = 0; i < traits.length; i++) {
          if (targetSet.has(traits[i])) return true;
        }
        return false;
      },
      parseLaneSide: function (rawLane) {
        if (rawLane === null || rawLane === undefined) return null;
        const s = String(rawLane).trim().toLowerCase();
        if (s.startsWith('left') || s === '1') return 'left';
        if (s.startsWith('right') || s === '2') return 'right';
        return null;
      }
    };
  }

  let cachedFallbackUtils = null;

  /**
   * Resolves `EnemyAIUtils` dynamically across `options.aiUtils`, global scopes,
   * or CommonJS `require('./enemy_ai_utils.js')`, falling back to a lightweight
   * inline implementation only if `EnemyAIUtils` is completely absent.
   *
   * @param {Object} [options]
   * @returns {Object}
   */
  function resolveAiUtils(options) {
    let resolved = null;

    if (options && typeof options === 'object' && options.aiUtils && typeof options.aiUtils === 'object') {
      resolved = options.aiUtils;
    } else if (typeof EnemyAIUtils !== 'undefined' && EnemyAIUtils && typeof EnemyAIUtils === 'object') {
      resolved = EnemyAIUtils;
    } else if (typeof globalThis !== 'undefined' && globalThis.EnemyAIUtils && typeof globalThis.EnemyAIUtils === 'object') {
      resolved = globalThis.EnemyAIUtils;
    } else if (typeof window !== 'undefined' && window.EnemyAIUtils && typeof window.EnemyAIUtils === 'object') {
      resolved = window.EnemyAIUtils;
    } else if (typeof self !== 'undefined' && self.EnemyAIUtils && typeof self.EnemyAIUtils === 'object') {
      resolved = self.EnemyAIUtils;
    } else if (typeof global !== 'undefined' && global.EnemyAIUtils && typeof global.EnemyAIUtils === 'object') {
      resolved = global.EnemyAIUtils;
    } else if (root && typeof root === 'object' && root.EnemyAIUtils && typeof root.EnemyAIUtils === 'object') {
      resolved = root.EnemyAIUtils;
    } else if (typeof require === 'function') {
      try {
        const mod = require('./enemy_ai_utils.js');
        if (mod && typeof mod === 'object') {
          resolved = mod.EnemyAIUtils || mod;
        }
      } catch (err) {
        // Ignore missing module in browser or standalone environments
      }
    }

    if (resolved) {
      for (let i = 0; i < REQUIRED_UTIL_METHODS.length; i++) {
        const methodName = REQUIRED_UTIL_METHODS[i];
        if (typeof resolved[methodName] !== 'function') {
          throw new Error('EnemyAIBrain: Resolved EnemyAIUtils is missing required method "' + methodName + '".');
        }
      }
      return resolved;
    }

    if (!cachedFallbackUtils) {
      cachedFallbackUtils = buildFallbackAiUtils();
    }
    return cachedFallbackUtils;
  }

  /**
   * Resolves `EnemyAIHelper` safely across options, global scopes, or CommonJS require.
   * Returns `null` when unavailable so the brain falls back gracefully.
   * @param {Object} [options]
   * @returns {Object|null}
   */
  function resolveAiHelper(options) {
    if (options && typeof options === 'object' && options.aiHelper && typeof options.aiHelper === 'object') {
      return options.aiHelper;
    }

    if (typeof EnemyAIHelper !== 'undefined' && EnemyAIHelper && typeof EnemyAIHelper === 'object') {
      return EnemyAIHelper;
    }
    if (typeof globalThis !== 'undefined' && globalThis.EnemyAIHelper && typeof globalThis.EnemyAIHelper === 'object') {
      return globalThis.EnemyAIHelper;
    }
    if (typeof window !== 'undefined' && window.EnemyAIHelper && typeof window.EnemyAIHelper === 'object') {
      return window.EnemyAIHelper;
    }
    if (typeof self !== 'undefined' && self.EnemyAIHelper && typeof self.EnemyAIHelper === 'object') {
      return self.EnemyAIHelper;
    }
    if (root && typeof root === 'object' && root.EnemyAIHelper && typeof root.EnemyAIHelper === 'object') {
      return root.EnemyAIHelper;
    }

    if (typeof require === 'function') {
      try {
        const mod = require('./enemy_ai_helper.js');
        if (mod && typeof mod === 'object') {
          return mod.EnemyAIHelper || mod;
        }
      } catch (err) {
        // Ignore missing helper module in standalone or browser environments
      }
    }

    return null;
  }

  // ===========================================================================
  // 2. FOUR-DIMENSION CONTEXT-AWARE SCORING ENGINE
  // ===========================================================================

  /**
   * Dimension 1: Positional Slot Suitability (`slot_profile`).
   * - Paired lane (`A === 2`): rewards Tanks/Bruisers in `front` and Artillery/Summoners in `back`,
   *   and strictly penalizes inverted front/back assignments as well as fragile/ranged units
   *   (`summoner`/`artillery` with `health_max <= 400`) placed in `*-front`.
   * - Solo lane (`A === 1`): uses `slot_profile.solo_lane`, heavily penalizing `cross_lane_peel` units,
   *   solo protective-aura tanks (`Castellan` / `PROTECTIVE_AURA_TAGS`) deployed with 0 same-lane allies,
   *   exposed low-solo Artillery, unguarded fragile backline carries (`health_max <= 400`),
   *   and wrong-row (`*-front` vs `*-back`) placement (including `-16.0` fragile `summoner`/`artillery` front exposure).
   *
   * @param {Object} aiData
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} aiLaneEntries
   * @param {Array<Object>} [validHand]
   * @param {number} [deployCount]
   * @param {Object} utils
   * @returns {number} 0-100+ positional suitability score
   */
  function scoreLaneSlotSuitability(aiData, aiLaneEntries, validHand, deployCount, utils) {
    if (!Array.isArray(aiLaneEntries) || aiLaneEntries.length === 0) return 0;

    const validEntries = aiLaneEntries.filter(function (entry) {
      return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
    });
    if (validEntries.length === 0) return 0;

    // Inspect hand composition for zero-frontline / durable-decoy / aura-pairing fallback logic
    let validHandCount = 0;
    let handHasFrontline = false;
    let handHasBacklineCarry = false;
    let handHasDurableRangedDecoy = false;
    let maxHandDurabilityScore = -Infinity;
    let bestDurableRangedKey = null;

    if (Array.isArray(validHand)) {
      for (let h = 0; h < validHand.length; h++) {
        const hUnit = validHand[h];
        if (!hUnit || isIgnoredVisualEffectUnit(hUnit, hUnit.team || 'enemy')) continue;
        validHandCount++;
        const hKey = utils.normalizeUnitKey(hUnit, aiData);
        const hRole = utils.resolveUnitRoleWithFallback(hUnit, aiData[hKey]);
        const hStats = utils.getSafeStats(hUnit);
        if (hRole === 'tank' || hRole === 'bruiser') {
          handHasFrontline = true;
        } else if (hRole === 'artillery' || hRole === 'summoner') {
          handHasBacklineCarry = true;
          if (hStats.health_max >= 450 || hStats.defense >= 15) {
            handHasDurableRangedDecoy = true;
          }
          const durabilityScore = hStats.health_max + hStats.defense * 10;
          if (durabilityScore > maxHandDurabilityScore) {
            maxHandDurabilityScore = durabilityScore;
            bestDurableRangedKey = hKey;
          }
        }
      }
    }

    const effectiveDeployCount = Number.isFinite(Number(deployCount)) ? Number(deployCount) : validEntries.length;

    if (validEntries.length === 1) {
      const entry = validEntries[0];
      const profile = utils.getSlotProfile(aiData, entry.unitKey, entry.unit);
      let score = profile.solo_lane;

      // Penalize low-solo units (e.g., cross_lane_peel units at 28 or exposed Artillery at 42-46)
      const tagProfile = utils.getUnitTagProfile(aiData, entry.unitKey);
      const isLowSoloUnit = (
        profile.solo_lane < 40 ||
        tagProfile.traits.indexOf('cross_lane_peel') !== -1 ||
        tagProfile.weak_to.indexOf('solo_1v1') !== -1
      );
      if (isLowSoloUnit) {
        score -= 18;
      } else if (profile.solo_lane < 50) {
        score -= 8;
      }

      // Solo Protective-Aura Tank Guard (`Castellan` / `PROTECTIVE_AURA_TAGS` / `'passive_aura'`):
      // Prevent deploying a protective-aura tank alone in a lane with 0 same-lane allies
      // when allies are available in hand (`validHand.length >= 2`), scaling penalty when a carry
      // (`artillery` / `summoner`) is available in hand to pair behind it.
      if (validHandCount >= 2 && isProtectiveAuraTank(aiData, entry.unitKey, entry.unit, utils)) {
        score -= handHasBacklineCarry ? 18.0 : 14.0;
      }

      // Unguarded Fragile Solo Carry Penalty:
      // Prevent deploying fragile backliners (health_max <= 400) alone in a lane
      // unless forced by a single-unit deployment or an all-squishy hand splitting lanes.
      const soloRole = utils.resolveUnitRoleWithFallback(entry.unit, aiData[entry.unitKey]);
      const soloStats = utils.getSafeStats(entry.unit);
      const isAllSquishyRangedHand = (!handHasFrontline && !handHasDurableRangedDecoy);

      if ((soloRole === 'summoner' || soloRole === 'artillery') && soloStats.health_max <= 400) {
        const isForcedSoloWithoutFrontline = (!handHasFrontline && effectiveDeployCount === 1);
        if (!isForcedSoloWithoutFrontline) {
          if (isAllSquishyRangedHand && effectiveDeployCount >= 2 && entry.position.endsWith('-back')) {
            // When all hand units are squishy (<420 HP) ranged/summoners, splitting into back slots
            // is safer than feeding a 180-380 HP unit into *-front.
            score += 4.0;
          } else {
            score -= (soloStats.health_max <= 220) ? 20.0 : 14.0;
          }
        }
      }

      // Enforce strict front/back row discipline on solo lanes based on `slot_profile`
      const isFrontSlot = entry.position.endsWith('-front');
      if (isFrontSlot) {
        if (profile.front >= profile.back) {
          score += 4.0;
        } else if (profile.front < 40) {
          // Artillery/Summoner exposed on frontline
          score -= 22.0;
        } else {
          score -= 10.0;
        }

        // Fragile Non-Tank Frontline Guard (`Summoner` / `Artillery` with `health_max <= 400` in `*-front`):
        // Penalize unguarded fragile `summoner`/`artillery` front placements by `-16.0`
        // unless `validHand` has zero frontline units and this unit is the designated top durable decoy.
        if ((soloRole === 'summoner' || soloRole === 'artillery') && soloStats.health_max <= 400) {
          const isExemptTopDurableDecoy = (
            !handHasFrontline &&
            entry.unitKey &&
            entry.unitKey === bestDurableRangedKey
          );
          if (!isExemptTopDurableDecoy) {
            score -= 16.0;
          }
        }
      } else {
        if (profile.back >= profile.front) {
          score += 4.0;
        } else if (profile.back < 45) {
          // Tank/Bruiser delayed in backline
          score -= 18.0;
        } else {
          score -= 10.0;
        }
      }

      return score;
    }

    // Paired lane (`A === 2`): evaluate `front` and `back` slots explicitly
    const frontItem = validEntries[0].position.endsWith('-front') ? validEntries[0] : validEntries[1];
    const backItem = validEntries[0].position.endsWith('-front') ? validEntries[1] : validEntries[0];
    const frontRole = utils.resolveUnitRoleWithFallback(frontItem.unit, aiData[frontItem.unitKey]);
    const backRole = utils.resolveUnitRoleWithFallback(backItem.unit, aiData[backItem.unitKey]);
    const frontStats = utils.getSafeStats(frontItem.unit);
    const backStats = utils.getSafeStats(backItem.unit);
    const frontProfile = utils.getSlotProfile(aiData, frontItem.unitKey, frontItem.unit);

    const isFrontRangedOrSummoner = (frontRole === 'summoner' || frontRole === 'artillery');
    const isBackRangedOrSummoner = (backRole === 'summoner' || backRole === 'artillery');

    let total = 0;
    for (let i = 0; i < validEntries.length; i++) {
      const item = validEntries[i];
      const profile = utils.getSlotProfile(aiData, item.unitKey, item.unit);
      const isFront = item.position.endsWith('-front');

      if (isFront) {
        let frontScore = profile.front;
        // Strictly penalize Artillery/Summoners placed in front slots (`front` 12-26)
        if (frontScore < 40) {
          frontScore -= 24;
        }

        // Fragile Non-Tank Frontline Guard (`Summoner` / `Artillery` with `health_max <= 400` in `*-front`):
        // Penalize unguarded fragile `summoner`/`artillery` front placements by `-16.0`
        // unless `validHand` has zero frontline units and this unit is the designated top durable decoy.
        if (isFrontRangedOrSummoner && frontStats.health_max <= 400) {
          const isExemptTopDurableDecoy = (
            !handHasFrontline &&
            frontItem.unitKey &&
            frontItem.unitKey === bestDurableRangedKey
          );
          if (!isExemptTopDurableDecoy) {
            frontScore -= 16.0;
          }
        } else if (
          isFrontRangedOrSummoner &&
          (frontStats.attack_range > 1 || frontProfile.front < 45) &&
          isBackRangedOrSummoner
        ) {
          frontScore -= 12.0;
        }

        // Zero-frontline hand adaptation (`deployCount >= 2`):
        // If validHand has zero tank/bruiser units, reward using the highest-HP/defense
        // ranged decoy (`health_max >= 450` or `defense >= 15`) ahead of a ranged/sniper carry.
        if (
          isFrontRangedOrSummoner &&
          (frontStats.attack_range > 1 || frontProfile.front < 45) &&
          !handHasFrontline &&
          effectiveDeployCount >= 2 &&
          isBackRangedOrSummoner
        ) {
          const isDurableDecoy = (frontStats.health_max >= 450 || frontStats.defense >= 15);
          const isTopDurableInHand = (frontItem.unitKey && frontItem.unitKey === bestDurableRangedKey);
          const frontDurability = frontStats.health_max + frontStats.defense * 10;
          const backDurability = backStats.health_max + backStats.defense * 10;

          if (isDurableDecoy && frontDurability >= backDurability) {
            frontScore += isTopDurableInHand ? 24.0 : 18.0;
          }
        }

        total += frontScore;
      } else {
        let backScore = profile.back;
        // Strictly penalize Tanks/Bruisers placed in back slots (`back` 20-38)
        if (backScore < 45) {
          backScore -= 20;
        }
        total += backScore;
      }
    }

    return total / validEntries.length;
  }

  /**
   * Dimension 2: Situational Matchup Matrix (`matchups` + `push_tempo`).
   * Evaluates `A === 0` (tempo-scaled conceded lane penalty), `A === 1` (`E === 0`, `E === 1`, `E >= 2`),
   * and `A === 2` (mutual `as_pair` synergy + `push_tempo` unopposed race evaluation +
   * `against_pair`/`as_pair` vs `enemyLaneUnits`).
   *
   * @param {Object} aiData
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} aiLaneEntries
   * @param {Array<Object>} enemyLaneUnits
   * @param {Array<Object>} allObservableEnemies
   * @param {Object} utils
   * @returns {number}
   */
  function scoreLaneSituationalMatchups(aiData, aiLaneEntries, enemyLaneUnits, allObservableEnemies, utils) {
    const neutral = utils.getNeutralScore(aiData);
    const validAiEntries = Array.isArray(aiLaneEntries)
      ? aiLaneEntries.filter(function (entry) {
          return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
        })
      : [];
    const validEnemyLaneUnits = Array.isArray(enemyLaneUnits)
      ? enemyLaneUnits.filter(function (enemyUnit) {
          return enemyUnit && !isIgnoredVisualEffectUnit(enemyUnit, 'enemy');
        })
      : [];
    const validObservableEnemies = Array.isArray(allObservableEnemies)
      ? allObservableEnemies.filter(function (oppUnit) {
          return oppUnit && !isIgnoredVisualEffectUnit(oppUnit, 'enemy');
        })
      : [];

    const A = validAiEntries.length;
    const E = validEnemyLaneUnits.length;

    if (A === 0) {
      if (E === 0) return neutral;
      let sumEnemyPushTempo = 0;
      for (let i = 0; i < E; i++) {
        const enemyUnit = validEnemyLaneUnits[i];
        const enemyKey = utils.normalizeUnitKey(enemyUnit, aiData);
        sumEnemyPushTempo += utils.getUnitPushTempo(aiData, enemyKey, enemyUnit);
      }
      const avgEnemyPushTempo = sumEnemyPushTempo / E;
      return neutral - (24 * E) - Math.max(0, (avgEnemyPushTempo - 55) * 0.35 * E);
    }

    // -------------------------------------------------------------------------
    // Case A === 1: Solo Lane Deployment
    // -------------------------------------------------------------------------
    if (A === 1) {
      const solo = validAiEntries[0];
      const soloProfile = utils.getSlotProfile(aiData, solo.unitKey, solo.unit);

      // Subcase A === 1, E === 0: Empty / Unopposed Solo Push Lane
      if (E === 0) {
        const rosterAvgAsSolo = utils.getAverageRosterMetric(aiData, solo.unitKey, 'as_solo');
        let observableAsSolo = rosterAvgAsSolo;

        if (validObservableEnemies.length > 0) {
          let sumObs = 0;
          for (let i = 0; i < validObservableEnemies.length; i++) {
            const oppKey = utils.normalizeUnitKey(validObservableEnemies[i], aiData);
            sumObs += utils.getMatchupScore(aiData, solo.unitKey, oppKey, 'as_solo');
          }
          observableAsSolo = sumObs / validObservableEnemies.length;
        }

        const blendedAsSolo = 0.50 * rosterAvgAsSolo + 0.50 * observableAsSolo;
        const pushTempo = utils.getUnitPushTempo(aiData, solo.unitKey, solo.unit);
        let unopposedSoloScore = (0.45 * soloProfile.solo_lane) + (0.30 * blendedAsSolo) + (0.25 * pushTempo);
        const soloTags = utils.getUnitTagProfile(aiData, solo.unitKey);
        const isPassiveSoloAnchor = (
          pushTempo < 40 ||
          soloTags.traits.indexOf('cross_lane_peel') !== -1 ||
          soloTags.traits.indexOf('damage_redirect') !== -1
        );
        if (isPassiveSoloAnchor) {
          unopposedSoloScore -= 10.0;
        }
        return unopposedSoloScore;
      }

      // Subcase A === 1, E === 1: 1v1 Solo Duel
      if (E === 1) {
        const enemyKey = utils.normalizeUnitKey(validEnemyLaneUnits[0], aiData);
        const againstSolo = utils.getMatchupScore(aiData, solo.unitKey, enemyKey, 'against_solo');
        const asSolo = utils.getMatchupScore(aiData, solo.unitKey, enemyKey, 'as_solo');
        return 0.55 * againstSolo + 0.25 * asSolo + 0.20 * soloProfile.solo_lane;
      }

      // Subcase A === 1, E >= 2: 1v2 Outnumbered / Weak-Side Stall Lane
      let sumAgainst2v1 = 0;
      for (let i = 0; i < E; i++) {
        const enemyKey = utils.normalizeUnitKey(validEnemyLaneUnits[i], aiData);
        sumAgainst2v1 += utils.getMatchupScore(aiData, solo.unitKey, enemyKey, 'against_2v1');
      }
      const avgAgainst2v1 = sumAgainst2v1 / E;
      let stallScore = 0.70 * avgAgainst2v1 + 0.30 * soloProfile.solo_lane;

      // Reject fragile units (`against_2v1` 20-35) from attempting 1v2 stalls
      if (avgAgainst2v1 < 38) {
        stallScore -= 16;
      } else if (avgAgainst2v1 >= 60) {
        // Reward proven 1v2 stall anchors (Paladin 65, Castellan 63, Sprite 62)
        stallScore += 4;
      }

      return stallScore;
    }

    // -------------------------------------------------------------------------
    // Case A === 2: Paired Front + Back Lane
    // -------------------------------------------------------------------------
    const u1 = validAiEntries[0];
    const u2 = validAiEntries[1];

    // Mutual Pair Synergy Check (`as_pair` between U1 and U2)
    const u1ToU2Synergy = utils.getMatchupScore(aiData, u1.unitKey, u2.unitKey, 'as_pair');
    const u2ToU1Synergy = utils.getMatchupScore(aiData, u2.unitKey, u1.unitKey, 'as_pair');
    const mutualPairSynergy = 0.50 * (u1ToU2Synergy + u2ToU1Synergy);

    const role1 = utils.resolveUnitRoleWithFallback(u1.unit, aiData[u1.unitKey]);
    const role2 = utils.resolveUnitRoleWithFallback(u2.unit, aiData[u2.unitKey]);

    let compAdjustment = 0;
    if (role1 === 'tank' && role2 === 'tank') {
      // Double-Tank lanes lack damage and perform poorly (37-44 in v2)
      compAdjustment -= 18;
    } else if (role1 === 'artillery' && role2 === 'artillery') {
      // Double-Artillery lanes lack frontline protection (32-38 in v2)
      compAdjustment -= 18;
    } else {
      const isFront1 = (role1 === 'tank' || role1 === 'bruiser');
      const isFront2 = (role2 === 'tank' || role2 === 'bruiser');
      const isBack1 = (role1 === 'artillery' || role1 === 'summoner');
      const isBack2 = (role2 === 'artillery' || role2 === 'summoner');
      if ((isFront1 && isBack2) || (isFront2 && isBack1)) {
        compAdjustment += 5;
      }
    }

    if (E === 0) {
      // Stacking 2 units into an empty lane: factor push tempo and penalize pure damage-sinks
      const avgU1Pair = utils.getAverageRosterMetric(aiData, u1.unitKey, 'as_pair');
      const avgU2Pair = utils.getAverageRosterMetric(aiData, u2.unitKey, 'as_pair');
      const baseUnopposedPair = 0.65 * mutualPairSynergy + 0.35 * ((avgU1Pair + avgU2Pair) / 2);
      const u1PushTempo = utils.getUnitPushTempo(aiData, u1.unitKey, u1.unit);
      const u2PushTempo = utils.getUnitPushTempo(aiData, u2.unitKey, u2.unit);
      const avgPairPushTempo = 0.50 * (u1PushTempo + u2PushTempo);
      const u1Tags = utils.getUnitTagProfile(aiData, u1.unitKey);
      const u2Tags = utils.getUnitTagProfile(aiData, u2.unitKey);
      const hasPureDamageSink = (
        u1PushTempo < 40 ||
        u1Tags.traits.indexOf('cross_lane_peel') !== -1 ||
        u1Tags.traits.indexOf('damage_redirect') !== -1 ||
        u2PushTempo < 40 ||
        u2Tags.traits.indexOf('cross_lane_peel') !== -1 ||
        u2Tags.traits.indexOf('damage_redirect') !== -1
      );
      const sinkPenalty = hasPureDamageSink ? 8.0 : 0;
      return (0.70 * baseUnopposedPair) + (0.30 * avgPairPushTempo) - sinkPenalty + compAdjustment;
    }

    // Evaluate both units in the pair against each enemy unit in the lane
    let sumPairCombat = 0;
    let pairChecks = 0;

    for (let uIdx = 0; uIdx < validAiEntries.length; uIdx++) {
      const aiUnit = validAiEntries[uIdx];
      for (let eIdx = 0; eIdx < E; eIdx++) {
        const enemyKey = utils.normalizeUnitKey(validEnemyLaneUnits[eIdx], aiData);
        const againstPair = utils.getMatchupScore(aiData, aiUnit.unitKey, enemyKey, 'against_pair');
        const asPair = utils.getMatchupScore(aiData, aiUnit.unitKey, enemyKey, 'as_pair');
        sumPairCombat += (0.70 * againstPair + 0.30 * asPair);
        pairChecks++;
      }
    }

    const avgPairVsEnemy = pairChecks > 0 ? (sumPairCombat / pairChecks) : neutral;
    return (0.55 * avgPairVsEnemy) + (0.45 * mutualPairSynergy) + compAdjustment;
  }

  /**
   * Dimension 3: Trait / Counter / Weak-To Synergy & Counterplay + Guardian Cross-Lane Peel
   * (with same-lane AoE/chain/hazard penalty) + Protective-Aura Carry Synergy + Solo Aura Penalty
   * + Assassin Dive Synergy + Unopposed Flank (`Smoke Step` / `unit_025`) Self-Anti-Synergy Guard
   * (including cross-board `cross_lane_swarm` / `Houndmaster` anti-synergy)
   * + No-Frontline Sniper/Line-AoE Punish + Anti-Illusionist Single-Target Tank Penalty.
   *
   * @param {Object} aiData
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} aiLaneEntries
   * @param {Array<Object>} enemyLaneUnits
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} allAiEntries
   * @param {Array<Object>} allEnemyUnits
   * @param {Array<Object>} [validHand]
   * @param {Object|null} [historyProfile]
   * @param {Object} utils
   * @returns {number} Signed tactical modifier
   */
  function scoreLaneTraitCounterplay(aiData, aiLaneEntries, enemyLaneUnits, allAiEntries, allEnemyUnits, validHand, historyProfile, utils) {
    if (!Array.isArray(aiLaneEntries) || aiLaneEntries.length === 0) return 0;

    const validAiLaneEntries = aiLaneEntries.filter(function (entry) {
      return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
    });
    if (validAiLaneEntries.length === 0) return 0;

    const validAllAiEntries = Array.isArray(allAiEntries)
      ? allAiEntries.filter(function (entry) {
          return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
        })
      : validAiLaneEntries;

    let validHandCount = 0;
    let handHasBacklineCarry = false;
    if (Array.isArray(validHand)) {
      for (let h = 0; h < validHand.length; h++) {
        const hUnit = validHand[h];
        if (!hUnit || isIgnoredVisualEffectUnit(hUnit, hUnit.team || 'enemy')) continue;
        validHandCount++;
        const hKey = utils.normalizeUnitKey(hUnit, aiData);
        const hRole = utils.resolveUnitRoleWithFallback(hUnit, aiData[hKey]);
        if (hRole === 'artillery' || hRole === 'summoner') {
          handHasBacklineCarry = true;
        }
      }
    }

    let modifier = 0;
    const isSoloLane = (validAiLaneEntries.length === 1);
    const sameLaneEnemies = Array.isArray(enemyLaneUnits)
      ? enemyLaneUnits.filter(function (enemyUnit) {
          return enemyUnit && !isIgnoredVisualEffectUnit(enemyUnit, 'enemy');
        })
      : [];
    const aoeChainHazardTags = utils.AOE_CHAIN_HAZARD_TAGS;
    const protectiveAuraTags = utils.PROTECTIVE_AURA_TAGS;
    const backlineDiveTags = utils.BACKLINE_DIVE_TAGS;

    // Detect No-Frontline Opponent Signal (observable hand/scouted OR historyProfile.noFrontlineRate >= 0.65)
    const obsZeroFrontline = hasZeroEnemyFrontline(aiData, allEnemyUnits, utils);
    const histNoFrontline = Boolean(
      historyProfile &&
      typeof historyProfile === 'object' &&
      Number(historyProfile.sampleCount) >= 2 &&
      historyProfile.userDeploymentPatterns &&
      typeof historyProfile.userDeploymentPatterns === 'object' &&
      Number(historyProfile.userDeploymentPatterns.noFrontlineRate) >= 0.65
    );
    const enemyLacksFrontline = obsZeroFrontline || histNoFrontline;

    // Detect observable Illusionist (`unit_028` / `'clone_summon'`) in same lane or observable hand
    const sameLaneHasIllusionist = hasObservableIllusionist(aiData, sameLaneEnemies, utils);
    const observableHasIllusionist = sameLaneHasIllusionist || hasObservableIllusionist(aiData, allEnemyUnits, utils);

    for (let i = 0; i < validAiLaneEntries.length; i++) {
      const aiEntry = validAiLaneEntries[i];
      const aiTags = utils.getUnitTagProfile(aiData, aiEntry.unitKey);
      const mergedTraits = getMergedUnitTraits(aiData, aiEntry.unitKey, aiEntry.unit, utils);
      const aiWeakSet = new Set(aiTags.weak_to);
      const aiTraitsSet = new Set(mergedTraits);
      const aiRole = utils.resolveUnitRoleWithFallback(aiEntry.unit, aiData[aiEntry.unitKey]);

      // Solo Protective-Aura Tank Guard (`Castellan` / `PROTECTIVE_AURA_TAGS` / `'passive_aura'`):
      // Penalize wasted protective aura when deployed alone (`laneEntries.length === 1`)
      // and `validHand.length >= 2`, scaling to `-18.0` if an `artillery` or `summoner` carry
      // is available in hand to pair behind it.
      if (isSoloLane && validHandCount >= 2 && isProtectiveAuraTank(aiData, aiEntry.unitKey, aiEntry.unit, utils)) {
        modifier -= handHasBacklineCarry ? 18.0 : 14.0;
      }

      // Penalize units explicitly weak in 1v1 solo duels (e.g., Guardian `weak_to: [..., "solo_1v1"]`)
      if (isSoloLane && sameLaneEnemies.length === 1 && aiWeakSet.has('solo_1v1')) {
        modifier -= 8.0;
      }

      // No-Frontline Enemy Hand / History Punish for Long-Range Snipers & Line-AoE:
      // Award +6.5 synergy bonus to AI artillery units possessing 'sniper_range', 'backline_snipe',
      // 'line_aoe', or 'armor_ignore' when deployed in *-back behind a tank/bruiser or >= 450 HP decoy.
      if (
        enemyLacksFrontline &&
        aiRole === 'artillery' &&
        aiEntry.position.endsWith('-back') &&
        utils.hasAnyTraitInSet(mergedTraits, SNIPER_LINE_AOE_TAGS)
      ) {
        let hasValidFrontProtector = false;
        for (let a = 0; a < validAiLaneEntries.length; a++) {
          const ally = validAiLaneEntries[a];
          if (ally === aiEntry) continue;
          if (!ally.position.endsWith('-front')) continue;
          const allyRole = utils.resolveUnitRoleWithFallback(ally.unit, aiData[ally.unitKey]);
          const allyStats = utils.getSafeStats(ally.unit);
          if (allyRole === 'tank' || allyRole === 'bruiser' || allyStats.health_max >= 450) {
            hasValidFrontProtector = true;
            break;
          }
        }
        if (hasValidFrontProtector) {
          modifier += 6.5;
        }
      }

      // Anti-Illusionist Single-Target Tank Penalty:
      // When facing observable Illusionist ('unit_028' / 'clone_summon'), reduce same-lane bonus
      // for single-target high-stat tanks without AoE by -5.0 unless paired with an AoE/chain carry.
      if (
        observableHasIllusionist &&
        aiRole === 'tank' &&
        !utils.hasAnyTraitInSet(mergedTraits, aoeChainHazardTags) &&
        !aiTraitsSet.has('aoe_cleave')
      ) {
        let pairedWithAoeCarry = false;
        for (let a = 0; a < validAiLaneEntries.length; a++) {
          const ally = validAiLaneEntries[a];
          if (ally === aiEntry) continue;
          if (hasAoeOrChainCarryCapability(aiData, ally.unitKey, ally.unit, utils)) {
            pairedWithAoeCarry = true;
            break;
          }
        }
        if (!pairedWithAoeCarry && (sameLaneHasIllusionist || validAiLaneEntries.length === 2)) {
          modifier -= 5.0;
        }
      }

      // Unopposed Flank (`Smoke Step` / `unit_025`) Self-Anti-Synergy & Fragile Frontline Guard:
      // 1) Deploying any allied unit in the opposite lane permanently prevents `Smoke Step` from triggering (-18.0).
      // 2) Deploying a `cross_lane_swarm` unit (`Houndmaster` / `unit_032`) anywhere on the board
      //    (same lane OR opposite lane) spawns 5 Pack Wolves into the opposite lane, also breaking
      //    `Smoke Step`'s empty-lane condition (-16.0 additional anti-synergy penalty).
      // 3) Placing a fragile (`health_max <= 250`) `unopposed_flank` unit in `*-front` without a tank/bruiser
      //    ally in the same lane leaves it exposed before it can flank (-8.0).
      if (hasUnopposedFlankTrait(aiData, aiEntry.unitKey, aiEntry.unit, utils)) {
        const myLaneIsLeft = aiEntry.position.startsWith('left-');
        let otherLaneAlliesCount = 0;
        let hasSameLaneTankOrBruiser = false;
        let hasCrossLaneSwarmAlly = false;

        for (let a = 0; a < validAllAiEntries.length; a++) {
          const ally = validAllAiEntries[a];
          if (ally === aiEntry) continue;
          if (isIgnoredVisualEffectUnit(ally.unit, ally.unit.team || 'enemy')) continue;
          if (hasCrossLaneSwarmTrait(aiData, ally.unitKey, ally.unit, utils)) {
            hasCrossLaneSwarmAlly = true;
          }
          const allyIsLeft = ally.position.startsWith('left-');
          if (allyIsLeft !== myLaneIsLeft) {
            otherLaneAlliesCount++;
          } else {
            const allyRole = utils.resolveUnitRoleWithFallback(ally.unit, aiData[ally.unitKey]);
            if (allyRole === 'tank' || allyRole === 'bruiser') {
              hasSameLaneTankOrBruiser = true;
            }
          }
        }

        if (otherLaneAlliesCount > 0) {
          modifier -= 18.0;
        }

        if (hasCrossLaneSwarmAlly) {
          modifier -= 16.0;
        }

        const aiStats = utils.getSafeStats(aiEntry.unit);
        if (aiEntry.position.endsWith('-front') && aiStats.health_max <= 250 && !hasSameLaneTankOrBruiser) {
          modifier -= 8.0;
        }
      }

      // Direct same-lane trait & counter evaluation (deduplicated per enemy unit)
      for (let e = 0; e < sameLaneEnemies.length; e++) {
        const enemyUnit = sameLaneEnemies[e];
        if (isIgnoredVisualEffectUnit(enemyUnit, 'enemy')) continue;
        const enemyKey = utils.normalizeUnitKey(enemyUnit, aiData);
        const enemyTags = utils.getUnitTagProfile(aiData, enemyKey);
        const enemyWeakSet = new Set(enemyTags.weak_to);
        const enemyTraitsSet = new Set(enemyTags.traits);

        const matchedCounterTags = new Set();
        for (let c = 0; c < aiTags.counters.length; c++) {
          const tag = aiTags.counters[c];
          if (enemyWeakSet.has(tag) || enemyTraitsSet.has(tag)) {
            matchedCounterTags.add(tag);
          }
        }
        for (let t = 0; t < aiTags.traits.length; t++) {
          const tag = aiTags.traits[t];
          if (enemyWeakSet.has(tag)) {
            matchedCounterTags.add(tag);
          }
        }
        const counterMatches = matchedCounterTags.size;

        const matchedVulnerabilityTags = new Set();
        for (let c = 0; c < enemyTags.counters.length; c++) {
          const tag = enemyTags.counters[c];
          if (aiWeakSet.has(tag) || aiTraitsSet.has(tag)) {
            matchedVulnerabilityTags.add(tag);
          }
        }
        for (let t = 0; t < enemyTags.traits.length; t++) {
          const tag = enemyTags.traits[t];
          if (aiWeakSet.has(tag)) {
            matchedVulnerabilityTags.add(tag);
          }
        }
        const vulnerabilityMatches = matchedVulnerabilityTags.size;

        // +6 per counter intersection (within +4..+8), -7.5 per vulnerability intersection (within -5..-10)
        modifier += Math.min(3, counterMatches) * 6.0;
        modifier -= Math.min(3, vulnerabilityMatches) * 7.5;
      }

      // Cross-Lane Special Case (`cross_lane_peel`)
      if (aiTraitsSet.has('cross_lane_peel')) {
        let sameLaneCarries = 0;
        let otherLaneCarries = 0;
        const myLaneIsLeft = aiEntry.position.startsWith('left-');

        for (let a = 0; a < validAllAiEntries.length; a++) {
          const ally = validAllAiEntries[a];
          if (ally === aiEntry) continue;
          if (isIgnoredVisualEffectUnit(ally.unit, ally.unit.team || 'enemy')) continue;
          const allyRole = utils.resolveUnitRoleWithFallback(ally.unit, aiData[ally.unitKey]);
          if (allyRole === 'artillery' || allyRole === 'summoner') {
            const allyIsLeft = ally.position.startsWith('left-');
            if (allyIsLeft === myLaneIsLeft) {
              sameLaneCarries++;
            } else {
              otherLaneCarries++;
            }
          }
        }

        const totalCarries = sameLaneCarries + otherLaneCarries;
        if (totalCarries > 0) {
          modifier += (otherLaneCarries * 9.5) + (sameLaneCarries * 6.5);
        } else {
          // Penalize Guardian when no squishy backline carries exist to protect
          modifier -= 16.0;
        }

        // Subtract 6.5 for each same-lane enemy unit with AoE/chain/hazard tags
        for (let e = 0; e < sameLaneEnemies.length; e++) {
          const enemyUnit = sameLaneEnemies[e];
          if (isIgnoredVisualEffectUnit(enemyUnit, 'enemy')) continue;
          const enemyKey = utils.normalizeUnitKey(enemyUnit, aiData);
          const enemyTags = utils.getUnitTagProfile(aiData, enemyKey);
          if (utils.hasAnyTraitInSet(enemyTags.traits, aoeChainHazardTags)) {
            modifier -= 6.5;
          }
        }
      }

      // Protective-Aura Carry Synergy: tank with aura sharing a lane with squishy artillery/summoner
      const hasProtectiveAura = utils.hasAnyTraitInSet(mergedTraits, protectiveAuraTags);
      if (aiRole === 'tank' && hasProtectiveAura) {
        for (let a = 0; a < validAiLaneEntries.length; a++) {
          const ally = validAiLaneEntries[a];
          if (ally === aiEntry) continue;
          if (isIgnoredVisualEffectUnit(ally.unit, ally.unit.team || 'enemy')) continue;
          const allyRole = utils.resolveUnitRoleWithFallback(ally.unit, aiData[ally.unitKey]);
          if ((allyRole === 'artillery' || allyRole === 'summoner') && utils.getSafeStats(ally.unit).health_max <= 380) {
            modifier += 5.0;
          }
        }
      }

      // Backline-Dive Execution Synergy: bruiser with dive/assassin traits facing squishy same-lane carry
      const hasBacklineDive = utils.hasAnyTraitInSet(mergedTraits, backlineDiveTags);
      if (aiRole === 'bruiser' && hasBacklineDive) {
        for (let e = 0; e < sameLaneEnemies.length; e++) {
          const enemyUnit = sameLaneEnemies[e];
          if (isIgnoredVisualEffectUnit(enemyUnit, 'enemy')) continue;
          const enemyKey = utils.normalizeUnitKey(enemyUnit, aiData);
          const enemyRole = utils.resolveUnitRoleWithFallback(enemyUnit, aiData[enemyKey]);
          if ((enemyRole === 'artillery' || enemyRole === 'summoner') && utils.getSafeStats(enemyUnit).health_max <= 380) {
            modifier += 4.5;
          }
        }
      }
    }

    // Average per-unit modifier slightly when paired so 2-unit lanes don't double-inflate scale
    return validAiLaneEntries.length === 2 ? (modifier * 0.75) : modifier;
  }

  /**
   * Evaluates a single lane (`Left Lane` or `Right Lane`) combining Positional Slot Suitability,
   * Situational Matchup Matrix, and Trait/Counterplay modifiers.
   * Centered around `neutral` (`50`) when `A === 0`, scaling conceded-lane penalty by enemy
   * `avgEnemyPushTempo` (`neutral - (24 * E) - Math.max(0, (avgEnemyPushTempo - 55) * 0.35 * E)`),
   * and applies a paired-lane force-multiplier (`+10.5` for valid Front+Back pairs, `+4.0` for
   * non-inverted valid non-degenerate pairs) so `2+0` and `1+1` operate on a calibrated scale.
   *
   * @param {Object} aiData
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} aiLaneEntries
   * @param {Array<Object>} enemyLaneUnits
   * @param {Array<{ unit: Object, position: string, unitKey: string }>} allAiEntries
   * @param {Array<Object>} allObservableEnemies
   * @param {Array<Object>} [validHand]
   * @param {number} [deployCount]
   * @param {Object|null} [historyProfile]
   * @param {Object} utils
   * @returns {number}
   */
  function evaluateSingleLane(aiData, aiLaneEntries, enemyLaneUnits, allAiEntries, allObservableEnemies, validHand, deployCount, historyProfile, utils) {
    const neutral = utils.getNeutralScore(aiData);
    const validAiLaneEntries = Array.isArray(aiLaneEntries)
      ? aiLaneEntries.filter(function (entry) {
          return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
        })
      : [];
    const validEnemyLaneUnits = Array.isArray(enemyLaneUnits)
      ? enemyLaneUnits.filter(function (enemyUnit) {
          return enemyUnit && !isIgnoredVisualEffectUnit(enemyUnit, 'enemy');
        })
      : [];
    const validAllAiEntries = Array.isArray(allAiEntries)
      ? allAiEntries.filter(function (entry) {
          return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
        })
      : validAiLaneEntries;
    const validObservableEnemies = Array.isArray(allObservableEnemies)
      ? allObservableEnemies.filter(function (oppUnit) {
          return oppUnit && !isIgnoredVisualEffectUnit(oppUnit, 'enemy');
        })
      : [];

    const A = validAiLaneEntries.length;
    const E = validEnemyLaneUnits.length;

    if (A === 0) {
      if (E === 0) {
        return neutral;
      }
      let sumEnemyPushTempo = 0;
      for (let i = 0; i < E; i++) {
        const enemyUnit = validEnemyLaneUnits[i];
        const enemyKey = utils.normalizeUnitKey(enemyUnit, aiData);
        sumEnemyPushTempo += utils.getUnitPushTempo(aiData, enemyKey, enemyUnit);
      }
      const avgEnemyPushTempo = sumEnemyPushTempo / E;
      return neutral - (24 * E) - Math.max(0, (avgEnemyPushTempo - 55) * 0.35 * E);
    }

    const slotScore = scoreLaneSlotSuitability(aiData, validAiLaneEntries, validHand, deployCount, utils);
    const matchupScore = scoreLaneSituationalMatchups(aiData, validAiLaneEntries, validEnemyLaneUnits, validObservableEnemies, utils);
    const traitBonus = scoreLaneTraitCounterplay(aiData, validAiLaneEntries, validEnemyLaneUnits, validAllAiEntries, validObservableEnemies, validHand, historyProfile, utils);

    // Weighted combination calibrated on the 0-100 scale
    const baseLaneScore = (0.35 * slotScore) + (0.65 * matchupScore) + traitBonus;

    // Paired Lane Force-Multiplier (`A === 2`):
    // +10.5 when Front (`tank`/`bruiser` in `*-front`) + Back (`artillery`/`summoner` in `*-back`),
    // +4.0 for non-inverted valid pairs that aren't double-tank or double-artillery.
    let pairedSynergyForceBonus = 0;
    if (A === 2) {
      const e0 = validAiLaneEntries[0];
      const e1 = validAiLaneEntries[1];
      const frontEntry = e0.position.endsWith('-front') ? e0 : e1;
      const backEntry = e0.position.endsWith('-front') ? e1 : e0;
      const frontRole = utils.resolveUnitRoleWithFallback(frontEntry.unit, aiData[frontEntry.unitKey]);
      const backRole = utils.resolveUnitRoleWithFallback(backEntry.unit, aiData[backEntry.unitKey]);

      const isFrontRoleFront = (frontRole === 'tank' || frontRole === 'bruiser');
      const isBackRoleBack = (backRole === 'artillery' || backRole === 'summoner');

      if (isFrontRoleFront && isBackRoleBack) {
        pairedSynergyForceBonus = 10.5;
      } else {
        const isDoubleTank = (frontRole === 'tank' && backRole === 'tank');
        const isDoubleArtillery = (frontRole === 'artillery' && backRole === 'artillery');
        const isInvertedPair =
          ((frontRole === 'artillery' || frontRole === 'summoner') && (backRole === 'tank' || backRole === 'bruiser')) ||
          (frontRole === 'bruiser' && backRole === 'tank') ||
          (frontRole === 'artillery' && backRole === 'summoner');

        if (!isDoubleTank && !isDoubleArtillery && !isInvertedPair) {
          pairedSynergyForceBonus = 4.0;
        }
      }
    }

    // Capped unopposed bonus so solo split lanes cannot farm inflated free points on empty lanes
    const unopposedBonus = (E === 0) ? (A === 1 ? 3.5 : 5.0) : 0;

    return baseLaneScore + pairedSynergyForceBonus + unopposedBonus;
  }

  // ===========================================================================
  // 3. OPPONENT HAND & LANE HYPOTHESIS EXTRACTION
  // ===========================================================================

  /**
   * Extracts observable opponent hand units and, if explicitly exposed by the caller/mode,
   * visible lane-assigned enemy units (`{ left: [...], right: [...] }`).
   * Never peeks at hidden `userData.deployed_units` unless explicitly passed via `options.visibleEnemyLanes`
   * or `userData.visible_deployed_units`.
   * Ignores visual-effect-only and untargetable units (such as an attached Seraph).
   *
   * @param {Object} userData
   * @param {Object} [options]
   * @param {Object} utils
   * @returns {{
   *   handUnits: Array<Object>,
   *   visibleLanes: { left: Array<Object>, right: Array<Object> } | null
   * }}
   */
  function extractObservableOpponentState(userData, options, utils) {
    const safeUser = (userData && typeof userData === 'object') ? userData : {};
    const safeOpts = (options && typeof options === 'object') ? options : {};

    // Check if explicit visible lane intel was provided (e.g. multi-wave or scouted board)
    if (safeOpts.visibleEnemyLanes && typeof safeOpts.visibleEnemyLanes === 'object') {
      const left = Array.isArray(safeOpts.visibleEnemyLanes.left)
        ? safeOpts.visibleEnemyLanes.left.filter(function (u) {
            return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, 'enemy', safeOpts);
          })
        : [];
      const right = Array.isArray(safeOpts.visibleEnemyLanes.right)
        ? safeOpts.visibleEnemyLanes.right.filter(function (u) {
            return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, 'enemy', safeOpts);
          })
        : [];
      const combined = left.concat(right);
      return {
        handUnits: combined.length > 0 ? combined : extractHandList(safeUser, safeOpts),
        visibleLanes: { left: left, right: right }
      };
    }

    if (Array.isArray(safeUser.visible_deployed_units) && safeUser.visible_deployed_units.length > 0) {
      const left = [];
      const right = [];
      for (let i = 0; i < safeUser.visible_deployed_units.length; i++) {
        const u = safeUser.visible_deployed_units[i];
        if (!u || typeof u !== 'object') continue;
        if (isIgnoredVisualEffectUnit(u, 'enemy', safeOpts)) continue;
        const side = utils.parseLaneSide(u.position || u.lane);
        if (side === 'left') left.push(u);
        else if (side === 'right') right.push(u);
      }
      if (left.length > 0 || right.length > 0) {
        return {
          handUnits: left.concat(right),
          visibleLanes: { left: left, right: right }
        };
      }
    }

    // Standard Stage 1 observable hand cards (`hand_units` -> `active_units`)
    return {
      handUnits: extractHandList(safeUser, safeOpts),
      visibleLanes: null
    };
  }

  /**
   * Reads `userData.hand_units` falling back to `userData.active_units`, filtering out
   * visual-effect-only and untargetable units.
   * @param {Object} userData
   * @param {Object} [options]
   * @returns {Array<Object>}
   */
  function extractHandList(userData, options) {
    const sourceList = (Array.isArray(userData.hand_units) && userData.hand_units.length > 0)
      ? userData.hand_units
      : (Array.isArray(userData.active_units) ? userData.active_units : []);

    return sourceList.filter(function (u) {
      return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, 'enemy', options);
    });
  }

  /**
   * Builds weighted opponent 2-lane deployment hypotheses (`{ left, right, weight }`) from
   * observable `handUnits` when the player's lane choices are simultaneous/hidden.
   * Models realistic player `Same-Lane` (`Front + Back` and `Summoner + Artillery` stacks)
   * and `Split-Lane` (`1 + 1`, including `Guardian` cross-lane redirect + opposite-lane carry)
   * formations with balanced role-complementarity priors, and calibrates weights via
   * `EnemyAIHelper.computeHypothesisWeights` when historical match data is available.
   *
   * @param {Object} aiData
   * @param {Array<Object>} handUnits
   * @param {{ left: Array<Object>, right: Array<Object> } | null} visibleLanes
   * @param {Object|null} [aiHelper]
   * @param {Object|null} [historyProfile]
   * @param {Object} utils
   * @returns {Array<{ left: Array<Object>, right: Array<Object>, weight: number }>}
   */
  function buildOpponentLaneHypotheses(aiData, handUnits, visibleLanes, aiHelper, historyProfile, utils) {
    if (visibleLanes) {
      const filteredLeft = Array.isArray(visibleLanes.left)
        ? visibleLanes.left.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
        : [];
      const filteredRight = Array.isArray(visibleLanes.right)
        ? visibleLanes.right.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
        : [];
      return [{
        left: filteredLeft,
        right: filteredRight,
        weight: 1.0
      }];
    }

    const filteredHandUnits = Array.isArray(handUnits)
      ? handUnits.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
      : [];

    if (filteredHandUnits.length === 0) {
      return [{ left: [], right: [], weight: 1.0 }];
    }

    let hypotheses;

    if (filteredHandUnits.length === 1) {
      hypotheses = [
        { left: [filteredHandUnits[0]], right: [], weight: 0.5 },
        { left: [], right: [filteredHandUnits[0]], weight: 0.5 }
      ];
    } else {
      hypotheses = [];
      for (let i = 0; i < filteredHandUnits.length - 1; i++) {
        for (let j = i + 1; j < filteredHandUnits.length; j++) {
          const uA = filteredHandUnits[i];
          const uB = filteredHandUnits[j];
          const keyA = utils.normalizeUnitKey(uA, aiData);
          const keyB = utils.normalizeUnitKey(uB, aiData);
          const profA = utils.getSlotProfile(aiData, keyA, uA);
          const profB = utils.getSlotProfile(aiData, keyB, uB);

          // Players may pair Front + Back units or Summoner + Artillery stacks in a single lane
          const pairSynergy = 0.5 * (
            utils.getMatchupScore(aiData, keyA, keyB, 'as_pair') +
            utils.getMatchupScore(aiData, keyB, keyA, 'as_pair')
          );

          const roleA = utils.resolveUnitRoleWithFallback(uA, aiData[keyA]);
          const roleB = utils.resolveUnitRoleWithFallback(uB, aiData[keyB]);
          const isFrontA = (roleA === 'tank' || roleA === 'bruiser');
          const isFrontB = (roleB === 'tank' || roleB === 'bruiser');
          const isBackA = (roleA === 'artillery' || roleA === 'summoner');
          const isBackB = (roleB === 'artillery' || roleB === 'summoner');
          const isSummonerArtilleryStack =
            (roleA === 'summoner' && roleB === 'artillery') ||
            (roleA === 'artillery' && roleB === 'summoner');

          let roleComplementMultiplier = 1.0;
          if ((isFrontA && isBackB) || (isFrontB && isBackA)) {
            roleComplementMultiplier = 1.05;
          } else if (isSummonerArtilleryStack) {
            roleComplementMultiplier = 1.05;
          } else if ((roleA === 'tank' && roleB === 'tank') || (roleA === 'artillery' && roleB === 'artillery')) {
            roleComplementMultiplier = 0.80;
          }

          const sameLaneWeight = Math.max(0.25, (pairSynergy / 55) * roleComplementMultiplier);

          // Same-lane hypotheses (Left 2v0 and Right 0v2)
          hypotheses.push({ left: [uA, uB], right: [], weight: sameLaneWeight * 0.5 });
          hypotheses.push({ left: [], right: [uA, uB], weight: sameLaneWeight * 0.5 });

          // Split-lane hypotheses (1 Left + 1 Right):
          // Boost likelihood by 1.20x when a `damage_redirect` tank (`Guardian` / `unit_009`)
          // is placed in one lane and an `artillery`/`summoner` carry in the opposite lane.
          const isGuardianSplitCarry =
            (isDamageRedirectTank(aiData, keyA, uA, utils) && isBackB) ||
            (isDamageRedirectTank(aiData, keyB, uB, utils) && isBackA);
          const splitMultiplier = isGuardianSplitCarry ? 1.20 : 1.0;
          const splitWeight = Math.max(0.40, ((profA.solo_lane + profB.solo_lane) / 120)) * splitMultiplier;
          hypotheses.push({ left: [uA], right: [uB], weight: splitWeight * 0.5 });
          hypotheses.push({ left: [uB], right: [uA], weight: splitWeight * 0.5 });
        }
      }
    }

    if (
      !visibleLanes &&
      aiHelper &&
      typeof aiHelper.computeHypothesisWeights === 'function' &&
      historyProfile &&
      typeof historyProfile === 'object' &&
      Number(historyProfile.sampleCount) > 0
    ) {
      try {
        const calibrated = aiHelper.computeHypothesisWeights(hypotheses, filteredHandUnits, historyProfile, aiData);
        if (Array.isArray(calibrated) && calibrated.length === hypotheses.length) {
          return calibrated;
        }
      } catch (err) {
        // Fall back safely to uncalibrated base hypotheses
      }
    }

    return hypotheses;
  }

  // ===========================================================================
  // 4. MACRO MULTI-LANE PLAN GENERATOR & OPTIMIZER
  // ===========================================================================

  /**
   * Generates all valid full-board deployment plans across `Left Lane` and `Right Lane`
   * for a given target unit count `deployCount` (`1` to `4`).
   * Covers `2+2`, `2+1`, `2+0` (same-lane), `1+1` (split-lane), and `1+0` (solo).
   *
   * @param {Array<Object>} handUnits
   * @param {number} deployCount
   * @param {Object} aiData
   * @param {Object} utils
   * @returns {Array<{
   *   entries: Array<{ unit: Object, position: string, unitKey: string }>,
   *   leftEntries: Array<{ unit: Object, position: string, unitKey: string }>,
   *   rightEntries: Array<{ unit: Object, position: string, unitKey: string }>,
   *   handUnits: Array<Object>,
   *   formationType: 'same-lane' | 'split-lane',
   *   statPower: number,
   *   slotRank: number,
   *   tieKey: string
   * }>}
   */
  function generateBoardPlans(handUnits, deployCount, aiData, utils) {
    const validSlots = utils.VALID_SLOTS;
    const slotPriority = utils.SLOT_PRIORITY;
    const targetableHandUnits = Array.isArray(handUnits)
      ? handUnits.filter(function (u) {
          return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, u.team || 'enemy');
        })
      : [];
    const unitSubsets = utils.combinations(targetableHandUnits, deployCount);
    const slotSubsets = utils.combinations(validSlots, deployCount);
    const plans = [];

    for (let s = 0; s < unitSubsets.length; s++) {
      const subset = unitSubsets[s];
      const unitPerms = utils.permutations(subset);

      let statPower = 0;
      for (let i = 0; i < subset.length; i++) {
        if (isIgnoredVisualEffectUnit(subset[i], subset[i] && (subset[i].team || 'enemy'))) continue;
        statPower += utils.computeStatPower(subset[i]);
      }

      for (let sl = 0; sl < slotSubsets.length; sl++) {
        const slots = slotSubsets[sl];

        for (let p = 0; p < unitPerms.length; p++) {
          const orderedUnits = unitPerms[p];
          const entries = new Array(deployCount);
          const leftEntries = [];
          const rightEntries = [];
          let slotRank = 0;
          const tieParts = new Array(deployCount);

          for (let idx = 0; idx < deployCount; idx++) {
            const u = orderedUnits[idx];
            const pos = slots[idx];
            const uKey = utils.normalizeUnitKey(u, aiData);
            const entry = { unit: u, position: pos, unitKey: uKey };
            entries[idx] = entry;

            if (pos.startsWith('left-')) {
              leftEntries.push(entry);
            } else {
              rightEntries.push(entry);
            }

            const rank = Object.prototype.hasOwnProperty.call(slotPriority, pos) ? slotPriority[pos] : 99;
            slotRank = slotRank * 10 + rank;
            tieParts[idx] = String(uKey || u.id || idx) + ':' + pos;
          }

          const formationType = (leftEntries.length > 0 && rightEntries.length > 0)
            ? 'split-lane'
            : 'same-lane';

          plans.push({
            entries: entries,
            leftEntries: leftEntries,
            rightEntries: rightEntries,
            handUnits: targetableHandUnits,
            formationType: formationType,
            statPower: statPower,
            slotRank: slotRank,
            tieKey: tieParts.join('|')
          });
        }
      }
    }

    return plans;
  }

  /**
   * Evaluates a full 2-lane board plan across all opponent lane hypotheses,
   * accounting for opposite-lane (`2v0` vs `0v2`) push-tempo base races,
   * opponent `unopposed_flank` / `split_push` open-lane breach threats,
   * opponent `Guardian` (`damage_redirect`) + cross-lane carry split-lane pressure,
   * zero-frontline opponent split-lane artillery / `Abjurer` (`global_silence`) contesting,
   * history-informed dominant-lane contesting discipline,
   * enforcing board-level frontline/backline composition discipline (`+6.0` balanced
   * Front+Back roster synergy, `-18.0` penalty when deploying 0 frontliners despite having
   * frontline units in `validHand`, `-10.0` penalty when benching all carries despite having both),
   * applying `0.82 / 0.18` worst-case risk protection when opponent lanes are hidden
   * (`hypotheses.length > 1`) vs `0.92 / 0.08` when visible (`hypotheses.length === 1`),
   * and applying a bounded secondary score adjustment from `EnemyAIHelper` when match history
   * samples are available.
   *
   * @param {Object} aiData
   * @param {Object} plan
   * @param {Array<{ left: Array<Object>, right: Array<Object>, weight: number }>} hypotheses
   * @param {Array<Object>} allObservableEnemies
   * @param {Object|null} [aiHelper]
   * @param {Object|null} [historyProfile]
   * @param {Array<Object>} [validHand]
   * @param {Object} utils
   * @returns {number}
   */
  function evaluateFullBoardPlan(aiData, plan, hypotheses, allObservableEnemies, aiHelper, historyProfile, validHand, utils) {
    let weightedSum = 0;
    let totalWeight = 0;
    let worstScore = Infinity;

    const filteredObservableEnemies = Array.isArray(allObservableEnemies)
      ? allObservableEnemies.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
      : [];

    const rawHandList = Array.isArray(validHand)
      ? validHand
      : (Array.isArray(plan.handUnits) ? plan.handUnits : []);
    const handList = rawHandList.filter(function (u) {
      return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, u.team || 'enemy');
    });

    const validPlanEntries = Array.isArray(plan.entries)
      ? plan.entries.filter(function (entry) {
          return entry && entry.unit && !isIgnoredVisualEffectUnit(entry.unit, entry.unit.team || 'enemy');
        })
      : [];

    const deployCount = validPlanEntries.length;

    // Detect observable opponent roster characteristics:
    //  1) `unopposed_flank` / `split_push` threat
    //  2) `damage_redirect` tank (`Guardian` / `unit_009`) alongside an `artillery`/`summoner` carry
    //  3) Zero-frontline opponent signal + >= 2 artillery/summoner units or `Abjurer` (`unit_036` / `global_silence`)
    let enemyHasUnopposedFlankThreat = false;
    let enemyHasDamageRedirectTank = false;
    let enemyHasBacklineCarry = false;
    let enemyBacklineCarryCount = 0;
    let enemyHasGlobalSilence = false;
    for (let e = 0; e < filteredObservableEnemies.length; e++) {
      const oppUnit = filteredObservableEnemies[e];
      const oppKey = utils.normalizeUnitKey(oppUnit, aiData);
      if (hasFlankOrSplitThreat(aiData, oppKey, oppUnit, utils)) {
        enemyHasUnopposedFlankThreat = true;
      }
      if (isDamageRedirectTank(aiData, oppKey, oppUnit, utils)) {
        enemyHasDamageRedirectTank = true;
      }
      if (isBacklineCarryRole(aiData, oppKey, oppUnit, utils)) {
        enemyHasBacklineCarry = true;
        enemyBacklineCarryCount++;
      }
      if (hasGlobalSilenceTrait(aiData, oppKey, oppUnit, utils)) {
        enemyHasGlobalSilence = true;
      }
    }
    const enemyHasGuardianAndCarry = enemyHasDamageRedirectTank && enemyHasBacklineCarry;

    const obsZeroFrontline = hasZeroEnemyFrontline(aiData, filteredObservableEnemies, utils);
    const histNoFrontline = Boolean(
      historyProfile &&
      typeof historyProfile === 'object' &&
      Number(historyProfile.sampleCount) >= 2 &&
      historyProfile.userDeploymentPatterns &&
      typeof historyProfile.userDeploymentPatterns === 'object' &&
      Number(historyProfile.userDeploymentPatterns.noFrontlineRate) >= 0.65
    );
    const isZeroFrontlinePunishActive = Boolean(
      deployCount >= 2 &&
      (obsZeroFrontline || histNoFrontline) &&
      (enemyBacklineCarryCount >= 2 || enemyHasGlobalSilence)
    );

    const leavesLeftEmpty = (plan.leftEntries.length === 0);
    const leavesRightEmpty = (plan.rightEntries.length === 0);
    const leavesOneLaneCompletelyEmpty = (leavesLeftEmpty || leavesRightEmpty);

    // Check history-informed dominant-lane contesting condition:
    // sampleCount >= 2, userDeploymentPatterns.formationBias.sameLane >= 0.75,
    // and dominantSlot.slot in a specific lane ('left' or 'right').
    let dominantTargetLane = null;
    if (
      historyProfile &&
      typeof historyProfile === 'object' &&
      Number(historyProfile.sampleCount) >= 2 &&
      historyProfile.userDeploymentPatterns &&
      typeof historyProfile.userDeploymentPatterns === 'object'
    ) {
      const depPatterns = historyProfile.userDeploymentPatterns;
      const formBias = depPatterns.formationBias;
      const domSlot = depPatterns.dominantSlot;
      if (
        formBias &&
        typeof formBias === 'object' &&
        Number(formBias.sameLane) >= 0.75 &&
        domSlot &&
        typeof domSlot === 'object' &&
        typeof domSlot.slot === 'string'
      ) {
        const parsedTargetLane = utils.parseLaneSide(domSlot.slot);
        if (parsedTargetLane === 'left' || parsedTargetLane === 'right') {
          dominantTargetLane = parsedTargetLane;
        }
      }
    }

    const aiTargetLaneCount = dominantTargetLane === 'left'
      ? plan.leftEntries.length
      : (dominantTargetLane === 'right' ? plan.rightEntries.length : -1);
    const aiOppositeLaneEntries = dominantTargetLane === 'left'
      ? plan.rightEntries
      : (dominantTargetLane === 'right' ? plan.leftEntries : null);
    const isConcedingDominantTargetLane = Boolean(
      dominantTargetLane &&
      aiTargetLaneCount === 0 &&
      Array.isArray(aiOppositeLaneEntries) &&
      aiOppositeLaneEntries.length >= 2
    );

    for (let h = 0; h < hypotheses.length; h++) {
      const hyp = hypotheses[h];
      const w = hyp.weight > 0 ? hyp.weight : 1.0;
      const hypLeft = Array.isArray(hyp.left)
        ? hyp.left.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
        : [];
      const hypRight = Array.isArray(hyp.right)
        ? hyp.right.filter(function (u) { return u && !isIgnoredVisualEffectUnit(u, 'enemy'); })
        : [];

      const leftScore = evaluateSingleLane(
        aiData,
        plan.leftEntries,
        hypLeft,
        plan.entries,
        filteredObservableEnemies,
        handList,
        deployCount,
        historyProfile,
        utils
      );

      const rightScore = evaluateSingleLane(
        aiData,
        plan.rightEntries,
        hypRight,
        plan.entries,
        filteredObservableEnemies,
        handList,
        deployCount,
        historyProfile,
        utils
      );

      let boardScore = leftScore + rightScore;

      // Zero-Frontline Opponent Split-Lane Punish & `Abjurer` (`global_silence`) Contest Priority:
      // When `deployCount >= 2` and the opponent has zero frontline (observable OR `noFrontlineRate >= 0.65`
      // with `sampleCount >= 2`) alongside >= 2 artillery/summoner units or `Abjurer` (`unit_036` / `'global_silence'`):
      //   - Penalize AI `same-lane` (`2+0`) plans that leave an opponent artillery/global-channel lane empty by `-14.0`.
      //   - Award `+8.5` to AI `split-lane` (`1+1`) plans that deploy a fast diver/bruiser (`push_tempo >= 70`
      //     or `BACKLINE_DIVE_TAGS`) or ranged sniper/artillery to contest both lanes (prioritizing pressuring
      //     and interrupting `unit_036` / `'global_silence'`).
      if (isZeroFrontlinePunishActive) {
        let hypLeftHasArtilleryOrSilence = false;
        let hypLeftHasGlobalSilence = false;
        for (let hl = 0; hl < hypLeft.length; hl++) {
          const hlUnit = hypLeft[hl];
          const hlKey = utils.normalizeUnitKey(hlUnit, aiData);
          if (isBacklineCarryRole(aiData, hlKey, hlUnit, utils)) {
            hypLeftHasArtilleryOrSilence = true;
          }
          if (hasGlobalSilenceTrait(aiData, hlKey, hlUnit, utils)) {
            hypLeftHasArtilleryOrSilence = true;
            hypLeftHasGlobalSilence = true;
          }
        }

        let hypRightHasArtilleryOrSilence = false;
        let hypRightHasGlobalSilence = false;
        for (let hr = 0; hr < hypRight.length; hr++) {
          const hrUnit = hypRight[hr];
          const hrKey = utils.normalizeUnitKey(hrUnit, aiData);
          if (isBacklineCarryRole(aiData, hrKey, hrUnit, utils)) {
            hypRightHasArtilleryOrSilence = true;
          }
          if (hasGlobalSilenceTrait(aiData, hrKey, hrUnit, utils)) {
            hypRightHasArtilleryOrSilence = true;
            hypRightHasGlobalSilence = true;
          }
        }

        if (plan.formationType === 'same-lane') {
          const leavesArtilleryLaneEmpty =
            (plan.leftEntries.length === 0 && hypLeftHasArtilleryOrSilence) ||
            (plan.rightEntries.length === 0 && hypRightHasArtilleryOrSilence);
          if (leavesArtilleryLaneEmpty) {
            boardScore -= 14.0;
          }
        } else if (plan.formationType === 'split-lane' && plan.leftEntries.length > 0 && plan.rightEntries.length > 0) {
          let leftHasPressureUnit = false;
          for (let al = 0; al < plan.leftEntries.length; al++) {
            if (isBacklinePressureUnit(aiData, plan.leftEntries[al], utils)) {
              leftHasPressureUnit = true;
              break;
            }
          }

          let rightHasPressureUnit = false;
          for (let ar = 0; ar < plan.rightEntries.length; ar++) {
            if (isBacklinePressureUnit(aiData, plan.rightEntries[ar], utils)) {
              rightHasPressureUnit = true;
              break;
            }
          }

          const contestsGlobalSilenceWithPressure =
            (hypLeftHasGlobalSilence && leftHasPressureUnit) ||
            (hypRightHasGlobalSilence && rightHasPressureUnit);
          const contestsBothArtilleryLanes =
            hypLeftHasArtilleryOrSilence &&
            hypRightHasArtilleryOrSilence &&
            (leftHasPressureUnit || rightHasPressureUnit);
          const contestsAnyArtilleryWithPressure =
            (hypLeftHasArtilleryOrSilence && leftHasPressureUnit) ||
            (hypRightHasArtilleryOrSilence && rightHasPressureUnit);

          if (contestsGlobalSilenceWithPressure || contestsBothArtilleryLanes || contestsAnyArtilleryWithPressure) {
            boardScore += 8.5;
          }
        }
      }

      // Opponent `unopposed_flank` / `split_push` Counter-Guard:
      // Penalize leaving one lane completely empty when the opponent can breach unopposed
      // via `Smoke Step` / split-push (`-16.0` base exposure, scaling to `-22.0` when the
      // hypothesis assigns opponent units to the opposite lane so the flank lane is 100% open).
      if (enemyHasUnopposedFlankThreat && leavesOneLaneCompletelyEmpty) {
        const oppLeavesLeftEmpty = (hypLeft.length === 0 && hypRight.length > 0);
        const oppLeavesRightEmpty = (hypRight.length === 0 && hypLeft.length > 0);
        const isUncontestedFlankLane =
          (leavesLeftEmpty && oppLeavesLeftEmpty) ||
          (leavesRightEmpty && oppLeavesRightEmpty);

        boardScore -= isUncontestedFlankLane ? 22.0 : 16.0;
      }

      // Opponent `Guardian` (`damage_redirect`) + Cross-Lane Carry Split-Lane Counter-Guard:
      // When observable opponent units include a `damage_redirect` tank AND an `artillery`/`summoner`
      // carry, and this hypothesis places `Guardian` in one lane and the carry in the opposite lane:
      //   - Penalize AI `same-lane` plans (`-12.0`) that stack both AI units into `Guardian`'s lane
      //     while leaving the opponent's carry lane completely uncontested (`0` AI units).
      //   - Award `+6.5` to AI `split-lane` plans that contest the opponent's carry lane.
      if (enemyHasGuardianAndCarry && hypLeft.length > 0 && hypRight.length > 0) {
        let hypLeftHasRedirect = false;
        let hypLeftHasCarry = false;
        for (let hl = 0; hl < hypLeft.length; hl++) {
          const hlUnit = hypLeft[hl];
          const hlKey = utils.normalizeUnitKey(hlUnit, aiData);
          if (isDamageRedirectTank(aiData, hlKey, hlUnit, utils)) hypLeftHasRedirect = true;
          if (isBacklineCarryRole(aiData, hlKey, hlUnit, utils)) hypLeftHasCarry = true;
        }

        let hypRightHasRedirect = false;
        let hypRightHasCarry = false;
        for (let hr = 0; hr < hypRight.length; hr++) {
          const hrUnit = hypRight[hr];
          const hrKey = utils.normalizeUnitKey(hrUnit, aiData);
          if (isDamageRedirectTank(aiData, hrKey, hrUnit, utils)) hypRightHasRedirect = true;
          if (isBacklineCarryRole(aiData, hrKey, hrUnit, utils)) hypRightHasCarry = true;
        }

        let opponentCarryLane = null;
        if (hypLeftHasRedirect && hypRightHasCarry && !hypLeftHasCarry) {
          opponentCarryLane = 'right';
        } else if (hypRightHasRedirect && hypLeftHasCarry && !hypRightHasCarry) {
          opponentCarryLane = 'left';
        }

        if (opponentCarryLane === 'left') {
          if (plan.formationType === 'same-lane' && plan.leftEntries.length === 0 && plan.rightEntries.length > 0) {
            boardScore -= 12.0;
          } else if (plan.formationType === 'split-lane' && plan.leftEntries.length > 0) {
            boardScore += 6.5;
          }
        } else if (opponentCarryLane === 'right') {
          if (plan.formationType === 'same-lane' && plan.rightEntries.length === 0 && plan.leftEntries.length > 0) {
            boardScore -= 12.0;
          } else if (plan.formationType === 'split-lane' && plan.rightEntries.length > 0) {
            boardScore += 6.5;
          }
        }
      }

      // Opposite-lane base-race evaluation (`2v0` vs `0v2`)
      const isLeftBaseRace = (
        plan.leftEntries.length === 2 &&
        plan.rightEntries.length === 0 &&
        hypLeft.length === 0 &&
        hypRight.length === 2
      );
      const isRightBaseRace = (
        plan.rightEntries.length === 2 &&
        plan.leftEntries.length === 0 &&
        hypRight.length === 0 &&
        hypLeft.length === 2
      );

      if (isLeftBaseRace || isRightBaseRace) {
        const aiStackedEntries = isLeftBaseRace ? plan.leftEntries : plan.rightEntries;
        const oppStackedUnits = isLeftBaseRace ? hypRight : hypLeft;

        const aiTempo0 = utils.getUnitPushTempo(aiData, aiStackedEntries[0].unitKey, aiStackedEntries[0].unit);
        const aiTempo1 = utils.getUnitPushTempo(aiData, aiStackedEntries[1].unitKey, aiStackedEntries[1].unit);
        const aiRaceTempo = 0.5 * (aiTempo0 + aiTempo1);

        const oppKey0 = utils.normalizeUnitKey(oppStackedUnits[0], aiData);
        const oppKey1 = utils.normalizeUnitKey(oppStackedUnits[1], aiData);
        const oppTempo0 = utils.getUnitPushTempo(aiData, oppKey0, oppStackedUnits[0]);
        const oppTempo1 = utils.getUnitPushTempo(aiData, oppKey1, oppStackedUnits[1]);
        const oppRaceTempo = 0.5 * (oppTempo0 + oppTempo1);

        const rawRaceDelta = (aiRaceTempo - oppRaceTempo) * 0.35;
        const raceDelta = Number.isFinite(rawRaceDelta)
          ? Math.max(-10, Math.min(10, rawRaceDelta))
          : 0;
        boardScore += raceDelta;
      }

      // History-Informed Dominant-Lane Contesting Check:
      // If the user heavily stacks `targetLane` (`sameLane >= 0.75`) and the AI deploys 0 units in `targetLane`
      // (same-lane into opposite lane), only permit avoiding `targetLane` if `aiRaceTempo - oppRaceTempo >= 12`;
      // otherwise apply `-7.5` passive-concession penalty.
      if (isConcedingDominantTargetLane) {
        const aiTempo0 = utils.getUnitPushTempo(aiData, aiOppositeLaneEntries[0].unitKey, aiOppositeLaneEntries[0].unit);
        const aiTempo1 = utils.getUnitPushTempo(aiData, aiOppositeLaneEntries[1].unitKey, aiOppositeLaneEntries[1].unit);
        const aiRaceTempo = 0.5 * (aiTempo0 + aiTempo1);

        const hypTargetUnits = dominantTargetLane === 'left' ? hypLeft : hypRight;
        let oppRaceTempo = 55;
        if (hypTargetUnits.length > 0) {
          let sumOppTempo = 0;
          for (let t = 0; t < hypTargetUnits.length; t++) {
            const tKey = utils.normalizeUnitKey(hypTargetUnits[t], aiData);
            sumOppTempo += utils.getUnitPushTempo(aiData, tKey, hypTargetUnits[t]);
          }
          oppRaceTempo = sumOppTempo / hypTargetUnits.length;
        } else if (filteredObservableEnemies.length > 0) {
          let sumObsTempo = 0;
          for (let t = 0; t < filteredObservableEnemies.length; t++) {
            const tKey = utils.normalizeUnitKey(filteredObservableEnemies[t], aiData);
            sumObsTempo += utils.getUnitPushTempo(aiData, tKey, filteredObservableEnemies[t]);
          }
          oppRaceTempo = sumObsTempo / filteredObservableEnemies.length;
        }

        if ((aiRaceTempo - oppRaceTempo) < 12) {
          boardScore -= 7.5;
        }
      }

      weightedSum += boardScore * w;
      totalWeight += w;
      if (boardScore < worstScore) {
        worstScore = boardScore;
      }
    }

    const expectedScore = totalWeight > 0 ? (weightedSum / totalWeight) : 0;
    const minScore = Number.isFinite(worstScore) ? worstScore : expectedScore;

    // Board-level composition & frontline protection discipline
    let deployedFrontCount = 0;
    let deployedBackCount = 0;

    for (let i = 0; i < deployCount; i++) {
      const entry = validPlanEntries[i];
      const role = utils.resolveUnitRoleWithFallback(entry.unit, aiData[entry.unitKey]);
      if (role === 'tank' || role === 'bruiser') {
        deployedFrontCount++;
      } else if (role === 'artillery' || role === 'summoner') {
        deployedBackCount++;
      }
    }

    let handHasFrontline = false;
    let handHasBack = false;
    for (let i = 0; i < handList.length; i++) {
      const hUnit = handList[i];
      const hKey = utils.normalizeUnitKey(hUnit, aiData);
      const hRole = utils.resolveUnitRoleWithFallback(hUnit, aiData[hKey]);
      if (hRole === 'tank' || hRole === 'bruiser') {
        handHasFrontline = true;
      } else if (hRole === 'artillery' || hRole === 'summoner') {
        handHasBack = true;
      }
    }

    let boardCompBonus = 0;
    if (deployCount >= 2) {
      if (deployedFrontCount > 0 && deployedBackCount > 0) {
        boardCompBonus += 6.0;
      } else if (deployedFrontCount === 0 && handHasFrontline) {
        // Strengthened zero-frontline board discipline penalty (`-18.0`) when at least one
        // tank or bruiser is available in hand so two fragile backliners are never deployed
        // without frontline protection.
        boardCompBonus -= 18.0;
      } else if (handHasFrontline && handHasBack && deployedBackCount === 0) {
        boardCompBonus -= 10.0;
      }
    }

    // Use 82% / 18% risk weighting when opponent lanes are hidden (`hypotheses.length > 1`),
    // and 92% / 8% when opponent lanes are visible (`hypotheses.length === 1`).
    const isHiddenOpponent = Array.isArray(hypotheses) && hypotheses.length > 1;
    const expectedWeight = isHiddenOpponent ? 0.82 : 0.92;
    const worstCaseWeight = isHiddenOpponent ? 0.18 : 0.08;
    const baseBoardScore = (expectedWeight * expectedScore) + (worstCaseWeight * minScore) + boardCompBonus;

    if (
      aiHelper &&
      typeof aiHelper.scorePlanHistoryAdjustment === 'function' &&
      historyProfile &&
      typeof historyProfile === 'object' &&
      Number(historyProfile.sampleCount) > 0
    ) {
      try {
        const rawAdjustment = Number(
          aiHelper.scorePlanHistoryAdjustment(plan, historyProfile, aiData, filteredObservableEnemies)
        );
        if (Number.isFinite(rawAdjustment)) {
          const maxAdjustment = typeof utils.MAX_HISTORY_SCORE_ADJUSTMENT === 'number'
            ? utils.MAX_HISTORY_SCORE_ADJUSTMENT
            : 24;
          const boundedAdjustment = Math.max(-maxAdjustment, Math.min(maxAdjustment, rawAdjustment));
          return baseBoardScore + boundedAdjustment;
        }
      } catch (err) {
        // Fall back safely to baseline score
      }
    }

    return baseBoardScore;
  }

  // ===========================================================================
  // 5. DETERMINISTIC SORTING & CONTROLLED ANTI-EXPLOIT TIE-BREAKING
  // ===========================================================================

  /**
   * Sorts evaluated candidates descending by composite score, then stat power,
   * then canonical slot preference (`left-front` / `left-back`), then `tieKey`.
   * @param {Object} a
   * @param {Object} b
   * @returns {number}
   */
  function compareCandidatesDesc(a, b) {
    const EPSILON = 1e-6;
    if (Math.abs(a.score - b.score) > EPSILON) {
      return b.score - a.score;
    }
    if (Math.abs(a.statPower - b.statPower) > EPSILON) {
      return b.statPower - a.statPower;
    }
    if (a.slotRank !== b.slotRank) {
      return a.slotRank - b.slotRank;
    }
    if (a.tieKey < b.tieKey) return -1;
    if (a.tieKey > b.tieKey) return 1;
    return 0;
  }

  /**
   * Builds a canonical unordered `(unitKey -> laneSide)` assignment signature for a plan
   * so slot-row permutations (`-front` vs `-back`) of the same `(unit -> lane)` mapping
   * can be grouped and deduplicated prior to randomized tie-breaking.
   *
   * @param {Object} cand
   * @returns {string}
   */
  function getLaneAssignmentSignature(cand) {
    const entries = (cand && Array.isArray(cand.entries)) ? cand.entries : [];
    const parts = new Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const laneSide = entry.position && entry.position.startsWith('left-') ? 'left' : 'right';
      const unitToken = String(
        entry.unitKey ||
        (entry.unit && (entry.unit.id !== undefined ? entry.unit.id : entry.unit.name)) ||
        i
      );
      parts[i] = unitToken + ':' + laneSide;
    }
    parts.sort();
    return parts.join('|');
  }

  /**
   * Selects the winning plan from sorted candidates:
   * - Groups candidates by unordered `(unitKey -> laneSide)` signature first so only the
   *   highest-scoring `front`/`back` row arrangement for each distinct `(unit -> lane)`
   *   assignment is eligible (preventing tie-break randomness from inverting rows).
   * - Deterministic top pick when `options.deterministic` is true or `difficulty` is `'hard'`/`'insane'`.
   * - Tightens `windowSize` to `Math.min(windowSize, 0.75)` when `historyProfile` indicates an
   *   active user win streak (`currentStreak.side === 'user' && currentStreak.count >= 2`), while
   *   still allowing symmetric `delta <= 1e-6` mirror ties to randomize 50/50 when not in deterministic mode.
   *
   * @param {Array<Object>} sortedCandidates
   * @param {Object} [options]
   * @param {Object|null} [historyProfile]
   * @returns {Object}
   */
  function pickCandidateWithControlledTieBreak(sortedCandidates, options, historyProfile) {
    if (sortedCandidates.length === 1) {
      return sortedCandidates[0];
    }

    const canonicalCandidates = [];
    const seenAssignments = new Set();

    for (let i = 0; i < sortedCandidates.length; i++) {
      const cand = sortedCandidates[i];
      const sig = getLaneAssignmentSignature(cand);
      if (!seenAssignments.has(sig)) {
        seenAssignments.add(sig);
        canonicalCandidates.push(cand);
      }
    }

    const safeOpts = (options && typeof options === 'object') ? options : {};
    const difficulty = typeof safeOpts.difficulty === 'string' ? safeOpts.difficulty.trim().toLowerCase() : '';
    const isDeterministic = Boolean(safeOpts.deterministic) || difficulty === 'hard' || difficulty === 'insane';

    if (isDeterministic || canonicalCandidates.length <= 1) {
      return canonicalCandidates[0];
    }

    let windowSize = (typeof safeOpts.tieBreakWindow === 'number' && safeOpts.tieBreakWindow >= 0)
      ? safeOpts.tieBreakWindow
      : TIE_BREAK_WINDOW;

    const streak = (historyProfile && typeof historyProfile === 'object')
      ? ((historyProfile.matchObservations && typeof historyProfile.matchObservations === 'object' && historyProfile.matchObservations.currentStreak)
        || historyProfile.currentStreak
        || null)
      : null;

    if (
      streak &&
      typeof streak === 'object' &&
      streak.side === 'user' &&
      Number(streak.count) >= 2
    ) {
      windowSize = Math.min(windowSize, LOSING_STREAK_TIE_BREAK_WINDOW);
    }

    const effectiveWindow = Math.max(windowSize, 1e-6);
    const topScore = canonicalCandidates[0].score;
    const contenders = [];
    let totalWeight = 0;

    for (let i = 0; i < canonicalCandidates.length; i++) {
      const cand = canonicalCandidates[i];
      const delta = topScore - cand.score;
      if (delta > effectiveWindow) break;

      const weight = Math.pow(Math.max(0.15, (windowSize + 0.5) - delta), 2);
      contenders.push({ cand: cand, weight: weight });
      totalWeight += weight;
    }

    if (contenders.length <= 1 || totalWeight <= 0) {
      return canonicalCandidates[0];
    }

    const rng = (typeof safeOpts.rng === 'function') ? safeOpts.rng : Math.random;
    let roll = rng() * totalWeight;

    for (let i = 0; i < contenders.length; i++) {
      roll -= contenders[i].weight;
      if (roll <= 0) {
        return contenders[i].cand;
      }
    }

    return contenders[0].cand;
  }

  // ===========================================================================
  // 6. PUBLIC API: SELECT BEST DEPLOYMENT & DELEGATED NORMALIZERS
  // ===========================================================================

  /**
   * Evaluates candidate multi-lane formations for `enemyHandUnits` against observable
   * opponent hand/board state in `userData` using `ai_data` (v2) and, when available,
   * historical match patterns analyzed via `EnemyAIHelper` (`battle_data.match_history`),
   * returning the optimal deployment plan.
   *
   * @param {Object} userData - Player state object (`hand_units` / `active_units` / `visible_deployed_units`).
   * @param {Array<Object>} enemyHandUnits - Available AI hand units (up to 4).
   * @param {Object} [options] - Optional configuration:
   *   `{ customAiData, aiData, aiUtils, maxDeployments, deterministic, difficulty, visibleEnemyLanes, rng, aiHelper, historyProfile, matchHistory, battleData, systemGameData, useMatchHistory }`.
   * @returns {{
   *   deployments: Array<{ unit: Object, position: string }>,
   *   score: number,
   *   formationType: 'same-lane' | 'split-lane'
   * }}
   */
  function selectBestDeployment(userData, enemyHandUnits, options) {
    const safeOpts = (options && typeof options === 'object') ? options : {};
    const utils = resolveAiUtils(safeOpts);
    const aiData = utils.resolveAiData(safeOpts);
    const validHand = Array.isArray(enemyHandUnits)
      ? enemyHandUnits.filter(function (u) {
          return u && typeof u === 'object' && !isIgnoredVisualEffectUnit(u, u.team || 'enemy', safeOpts);
        })
      : [];

    if (validHand.length === 0) {
      return {
        deployments: [],
        score: 0,
        formationType: 'same-lane'
      };
    }

    const requestedCount = Number(safeOpts.maxDeployments ?? safeOpts.deployCount ?? safeOpts.slotsToFill);
    const maxDeploy = Number.isFinite(requestedCount) && requestedCount >= 1
      ? Math.min(4, Math.floor(requestedCount))
      : 2;

    const validSlots = utils.VALID_SLOTS;
    const deployCount = Math.min(maxDeploy, validHand.length, validSlots.length);

    const useMatchHistory = safeOpts.useMatchHistory !== false;
    const aiHelper = useMatchHistory ? resolveAiHelper(safeOpts) : null;
    let historyProfile = null;

    if (useMatchHistory) {
      if (
        safeOpts.historyProfile &&
        typeof safeOpts.historyProfile === 'object' &&
        typeof safeOpts.historyProfile.sampleCount === 'number' &&
        Number.isFinite(safeOpts.historyProfile.sampleCount)
      ) {
        historyProfile = safeOpts.historyProfile;
      } else if (aiHelper && typeof aiHelper.analyzeMatchHistory === 'function') {
        try {
          const matchHistory = utils.resolveMatchHistory(safeOpts, userData);
          historyProfile = aiHelper.analyzeMatchHistory(matchHistory, { aiData: aiData });
        } catch (err) {
          historyProfile = null;
        }
      }
    }

    const oppState = extractObservableOpponentState(userData, safeOpts, utils);
    const hypotheses = buildOpponentLaneHypotheses(
      aiData,
      oppState.handUnits,
      oppState.visibleLanes,
      aiHelper,
      historyProfile,
      utils
    );
    const plans = generateBoardPlans(validHand, deployCount, aiData, utils);

    const evaluated = new Array(plans.length);
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i];
      const score = evaluateFullBoardPlan(
        aiData,
        plan,
        hypotheses,
        oppState.handUnits,
        aiHelper,
        historyProfile,
        validHand,
        utils
      );
      evaluated[i] = {
        entries: plan.entries,
        score: score,
        formationType: plan.formationType,
        statPower: plan.statPower,
        slotRank: plan.slotRank,
        tieKey: plan.tieKey
      };
    }

    evaluated.sort(compareCandidatesDesc);
    const chosen = pickCandidateWithControlledTieBreak(evaluated, safeOpts, historyProfile);

    const clonedDeployments = chosen.entries.map(function (entry) {
      return {
        unit: utils.deepCloneUnit(entry.unit),
        position: entry.position
      };
    });

    return {
      deployments: clonedDeployments,
      score: Number(chosen.score.toFixed(4)),
      formationType: chosen.formationType
    };
  }

  /**
   * Delegates unit key normalization to `EnemyAIUtils.normalizeUnitKey`.
   * @param {Object|string|number} unitOrId
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function normalizeUnitKey(unitOrId, aiData) {
    return resolveAiUtils().normalizeUnitKey(unitOrId, aiData);
  }

  /**
   * Delegates backwards-compatible unit key normalization to `EnemyAIUtils.normalizeToAiKey`.
   * @param {Object|string|number} unitOrId
   * @param {Object} [aiData]
   * @returns {string|null}
   */
  function normalizeToAiKey(unitOrId, aiData) {
    return resolveAiUtils().normalizeToAiKey(unitOrId, aiData);
  }

  // ===========================================================================
  // 7. MODULE EXPORT
  // ===========================================================================

  return {
    selectBestDeployment: selectBestDeployment,
    normalizeUnitKey: normalizeUnitKey,
    normalizeToAiKey: normalizeToAiKey
  };
}));