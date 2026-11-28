/**
 * =============================================================================
 * system_ai.js - Opponent Artificial Intelligence Controller & Tactical Engine
 * =============================================================================
 *
 * Overview:
 * Universal Module Definition (UMD) controller managing AI commander setup,
 * canonical unit hydration via SystemUnitRegistry, tactical deployment selection
 * delegated to EnemyAIBrain, and Stage 1 readiness orchestration.
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    // AMD Registration
    define(['./system_gamedata', './system_units', './enemy_ai_brain'], factory);
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS / Node.js Registration
    const gamedata = (function () { try { return require('./system_gamedata'); } catch (e) { return null; } })();
    const units = (function () { try { return require('./system_units'); } catch (e) { return null; } })();
    const brain = (function () { try { return require('./enemy_ai_brain'); } catch (e) { return null; } })();
    module.exports = factory(gamedata, units, brain);
  } else {
    // Browser Global Scope Registration
    const globalObj = typeof globalThis !== 'undefined'
      ? globalThis
      : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));

    const resolvedGameData = globalObj.SystemGameData
      || (typeof window !== 'undefined' ? window.SystemGameData : undefined)
      || (typeof self !== 'undefined' ? self.SystemGameData : undefined);

    const resolvedUnitRegistry = globalObj.SystemUnitRegistry
      || (typeof window !== 'undefined' ? window.SystemUnitRegistry : undefined)
      || (typeof self !== 'undefined' ? self.SystemUnitRegistry : undefined);

    const resolvedEnemyAIBrain = globalObj.EnemyAIBrain
      || (typeof window !== 'undefined' ? window.EnemyAIBrain : undefined)
      || (typeof self !== 'undefined' ? self.EnemyAIBrain : undefined);

    const instance = factory(resolvedGameData, resolvedUnitRegistry, resolvedEnemyAIBrain);
    globalObj.SystemAI = instance;
    if (typeof window !== 'undefined') window.SystemAI = instance;
    if (typeof self !== 'undefined') self.SystemAI = instance;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this)), function (SystemGameData, SystemUnitRegistry, EnemyAIBrain) {
  'use strict';

  // =========================================================================
  // 1. CONSTANTS & CONFIGURATION
  // =========================================================================

  /**
   * Procedural AI commander titles.
   */
  const AI_COMMANDER_NAMES = [
    "Malakor",
    "Vexira",
    "Lord Ironclad",
    "Bloodthorne",
    "Valerius",
    "Grimfang",
    "ShadowKael"
  ];

  /**
   * Valid Stage 1 deployment slot identifiers.
   */
  const VALID_POSITIONS = [
    'left-front',
    'left-back',
    'right-front',
    'right-back'
  ];

  const VALID_POSITION_SET = new Set(VALID_POSITIONS);

  /**
   * Default Stage 1 maximum deployment count.
   */
  const DEFAULT_MAX_DEPLOYMENT = 2;

  /**
   * Non-blocking delay (ms) before marking enemy_is_ready = true so the
   * Stage 1 preparation overlay renders smoothly.
   */
  const AI_READINESS_DELAY_MS = 800;

  /* Active readiness timer handle used in init() and run() */
  let readinessTimer = null;

  // =========================================================================
  // 2. DEPENDENCY RESOLUTION HELPERS
  // =========================================================================

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    return {};
  }

  function resolveGameData() {
    if (SystemGameData) return SystemGameData;
    const g = getGlobalScope();
    return g.SystemGameData || null;
  }

  function resolveUnitRegistry() {
    if (SystemUnitRegistry) return SystemUnitRegistry;
    const g = getGlobalScope();
    return g.SystemUnitRegistry || null;
  }

  function resolveEnemyAIBrain() {
    if (EnemyAIBrain) return EnemyAIBrain;
    const g = getGlobalScope();
    return g.EnemyAIBrain || null;
  }

  // =========================================================================
  // 3. UTILITY, CLONING & HYDRATION HELPERS
  // =========================================================================

  function getRandomInt(min, max) {
    return Math.floor(Math.random() * (max - min)) + min;
  }

  function shuffleArray(array) {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /**
   * Deep-clones a unit object or nested structure while preserving function
   * references (such as `ability` callbacks) and avoiding registry mutation.
   *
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
   * Copies defined own properties from `source` onto `target` without
   * overwriting existing values with `undefined`.
   *
   * @param {Object} target
   * @param {Object} source
   * @returns {Object}
   */
  function assignDefined(target, source) {
    if (!source || typeof source !== 'object') return target;
    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (source[key] !== undefined) {
        target[key] = source[key];
      }
    }
    return target;
  }

  /**
   * Looks up a canonical unit template in `SystemUnitRegistry` using the raw ID,
   * a 3-digit zero-padded ID fallback, or a `unit_XXX` stripped fallback.
   *
   * @param {Object} registry
   * @param {string|number} unitId
   * @returns {Object|null}
   */
  function lookupRegistryUnit(registry, unitId) {
    if (!registry || unitId === undefined || unitId === null) return null;

    if (typeof registry.getUnit === 'function') {
      const directMatch = registry.getUnit(unitId);
      if (directMatch) return directMatch;

      const strId = String(unitId).trim();
      if (!strId) return null;

      if (strId !== unitId) {
        const strMatch = registry.getUnit(strId);
        if (strMatch) return strMatch;
      }

      // Numeric or unpadded ID fallback (e.g., "1" or 1 -> "001")
      if (/^\d+$/.test(strId)) {
        const paddedId = strId.padStart(3, '0');
        const paddedMatch = registry.getUnit(paddedId);
        if (paddedMatch) return paddedMatch;
      }

      // Prefixed ID fallback (e.g., "unit_001" or "unit_1" -> "001")
      const stripped = strId.replace(/^unit_/i, '');
      if (stripped && stripped !== strId) {
        const strippedMatch = registry.getUnit(stripped);
        if (strippedMatch) return strippedMatch;

        if (/^\d+$/.test(stripped)) {
          const strippedPaddedMatch = registry.getUnit(stripped.padStart(3, '0'));
          if (strippedPaddedMatch) return strippedPaddedMatch;
        }
      }
    } else if (registry.units) {
      const strId = String(unitId).trim();
      const paddedId = /^\d+$/.test(strId) ? strId.padStart(3, '0') : strId;
      if (Array.isArray(registry.units)) {
        return registry.units.find(function (u) {
          return u && (u.id === unitId || String(u.id) === strId || String(u.id) === paddedId);
        }) || null;
      }
      return registry.units[unitId] || registry.units[strId] || registry.units[paddedId] || null;
    }

    return null;
  }

  /**
   * Hydrates a hand or active unit entry (either a unit object with `.id` or a
   * unit ID string/number) against `SystemUnitRegistry`, returning a clean
   * cloned object that merges canonical registry fields (`id`, `name`, `icon`,
   * `role`, `description`, `main_stats`, `projectile`, `ability`) with instance
   * metadata (`instanceId`, etc.) without mutating the registry template.
   *
   * @param {Object|string|number} rawUnit
   * @returns {Object|null}
   */
  function hydrateUnit(rawUnit) {
    if (rawUnit === null || rawUnit === undefined) return null;

    const isPrimitiveId = (typeof rawUnit === 'string' || typeof rawUnit === 'number');
    if (!isPrimitiveId && typeof rawUnit !== 'object') return null;

    const unitId = isPrimitiveId ? String(rawUnit).trim() : rawUnit.id;
    const registry = resolveUnitRegistry();
    const template = lookupRegistryUnit(registry, unitId);

    const clonedTemplate = template ? deepCloneUnit(template) : null;
    const clonedInstance = isPrimitiveId
      ? (unitId ? { id: unitId } : {})
      : deepCloneUnit(rawUnit);

    if (!clonedTemplate) {
      return Object.keys(clonedInstance).length > 0 ? clonedInstance : null;
    }

    const hydrated = assignDefined({}, clonedTemplate);
    assignDefined(hydrated, clonedInstance);

    // Ensure canonical ID is preserved if instance lacked it
    if (hydrated.id === undefined || hydrated.id === null || hydrated.id === '') {
      hydrated.id = clonedTemplate.id;
    }

    // Merge nested main_stats cleanly so canonical stats are never lost
    if (clonedTemplate.main_stats && typeof clonedTemplate.main_stats === 'object') {
      hydrated.main_stats = assignDefined(
        deepCloneUnit(clonedTemplate.main_stats),
        clonedInstance.main_stats
      );
    }

    // Merge nested projectile config if both template and instance define plain objects
    if (
      clonedTemplate.projectile &&
      typeof clonedTemplate.projectile === 'object' &&
      clonedInstance.projectile &&
      typeof clonedInstance.projectile === 'object'
    ) {
      hydrated.projectile = assignDefined(
        deepCloneUnit(clonedTemplate.projectile),
        clonedInstance.projectile
      );
    } else if (clonedInstance.projectile === undefined && clonedTemplate.projectile !== undefined) {
      hydrated.projectile = deepCloneUnit(clonedTemplate.projectile);
    }

    // Preserve canonical ability function or merge ability config object
    if (typeof clonedTemplate.ability === 'function') {
      hydrated.ability = typeof clonedInstance.ability === 'function'
        ? clonedInstance.ability
        : clonedTemplate.ability;
    } else if (
      clonedTemplate.ability &&
      typeof clonedTemplate.ability === 'object' &&
      clonedInstance.ability &&
      typeof clonedInstance.ability === 'object'
    ) {
      hydrated.ability = assignDefined(
        deepCloneUnit(clonedTemplate.ability),
        clonedInstance.ability
      );
    } else if (clonedInstance.ability === undefined && clonedTemplate.ability !== undefined) {
      hydrated.ability = deepCloneUnit(clonedTemplate.ability);
    }

    return hydrated;
  }

  // =========================================================================
  // 4. PUBLIC MODULE CONTROLLER
  // =========================================================================

  const SystemAI = {

    /**
     * Initializes the AI opponent commander profile and starting roster.
     * Preserves full backward compatibility.
     *
     * @returns {{ name: string, active_units: Array<Object> }}
     */
    init: function () {
      if (readinessTimer) {
        clearTimeout(readinessTimer);
        readinessTimer = null;
      }

      const randomName = AI_COMMANDER_NAMES[getRandomInt(0, AI_COMMANDER_NAMES.length)];
      const registry = resolveUnitRegistry();

      let availableUnits = [];
      if (registry && typeof registry.getAllUnits === 'function') {
        availableUnits = registry.getAllUnits();
      } else if (registry && registry.units) {
        availableUnits = Array.isArray(registry.units)
          ? registry.units
          : Object.values(registry.units);
      }

      if (!availableUnits || availableUnits.length === 0) {
        availableUnits = [
          { id: "001", name: "SAMPLE TANK 1", icon: "🛡️", role: "tank", stats: { health: 1200, attack: 40, speed: 35 } },
          { id: "002", name: "SAMPLE TANK 2", icon: "🛡️", role: "tank", stats: { health: 1100, attack: 45, speed: 35 } },
          { id: "003", name: "SAMPLE BRUISER", icon: "⚔️", role: "bruiser", stats: { health: 1000, attack: 60, speed: 40 } },
          { id: "004", name: "SAMPLE DEFENDER", icon: "🛡️", role: "defender", stats: { health: 1300, attack: 35, speed: 30 } },
          { id: "005", name: "SAMPLE RANGED 1", icon: "🏹", role: "ranged", stats: { health: 700, attack: 75, speed: 45, range: 120 } },
          { id: "006", name: "SAMPLE RANGED 2", icon: "🏹", role: "ranged", stats: { health: 650, attack: 85, speed: 45, range: 130 } },
          { id: "007", name: "SAMPLE BURST", icon: "🔮", role: "burst", stats: { health: 600, attack: 95, speed: 50, range: 110 } },
          { id: "008", name: "SAMPLE RANGER", icon: "🎯", role: "ranger", stats: { health: 750, attack: 70, speed: 40, range: 140 } }
        ];
      }

      const shuffled = shuffleArray(availableUnits);
      const activeUnits = [];
      const count = Math.min(8, shuffled.length);

      for (let i = 0; i < count; i++) {
        const unitInstance = deepCloneUnit(shuffled[i]);
        unitInstance.instanceId = `ai_unit_${i + 1}_${Date.now()}`;
        activeUnits.push(unitInstance);
      }

      const sysGD = resolveGameData();
      const stateTarget = (sysGD && sysGD.rawState) ? sysGD.rawState : sysGD;
      if (stateTarget) {
        if (!stateTarget.enemy_data) stateTarget.enemy_data = {};
        stateTarget.enemy_data.name = randomName;
        stateTarget.enemy_data.active_units = activeUnits;
        stateTarget.enemy_data.enemy_is_ready = false;
      }

      return {
        name: randomName,
        active_units: activeUnits
      };
    },

    /**
     * Hydrates a raw unit entry or ID through SystemUnitRegistry without mutating
     * the underlying template object.
     *
     * @param {Object|string|number} rawUnit
     * @returns {Object|null}
     */
    hydrateUnit: hydrateUnit,

    /**
     * Executes the Stage 1 opponent AI deployment pipeline:
     * 1. Retrieves `user_data` and `enemy_data` from `SystemGameData`.
     * 2. Hydrates `user_data` and `enemy_data` hand units via `SystemUnitRegistry`.
     * 3. Delegates tactical deployment selection to `EnemyAIBrain.selectBestDeployment()`.
     * 4. Validates positions/limits and falls back deterministically if needed.
     * 5. Writes `enemy_data.deployed_units` and marks `enemy_data.enemy_is_ready = true`
     *    after a short non-blocking preparation delay.
     *
     * @returns {Array<{ unit: Object, position: string }>|null}
     */
    run: function () {
      const sysGD = resolveGameData();
      if (!sysGD) {
        console.warn("[SystemAI] Cannot run: SystemGameData is not initialized.");
        return null;
      }

      // Step 1: Retrieve user_data, enemy_data, and battle_data from SystemGameData
      let userData = null;
      let enemyData = null;
      let battleData = null;

      if (sysGD.rawState) {
        userData = sysGD.rawState.user_data || null;
        enemyData = sysGD.rawState.enemy_data || null;
        battleData = sysGD.rawState.battle_data || null;
      } else if (typeof sysGD.get === 'function') {
        userData = sysGD.get('user_data');
        enemyData = sysGD.get('enemy_data');
        battleData = sysGD.get('battle_data');
      } else {
        userData = sysGD.user_data || null;
        enemyData = sysGD.enemy_data || null;
        battleData = sysGD.battle_data || null;
      }

      if (!enemyData) {
        console.warn("[SystemAI] Cannot run: SystemGameData.enemy_data is not initialized.");
        return null;
      }

      // Step 2: Hydrate userHandUnits and enemyHandUnits via SystemUnitRegistry
      const rawUserHand = (userData && Array.isArray(userData.hand_units) && userData.hand_units.length > 0)
        ? userData.hand_units
        : (userData && Array.isArray(userData.active_units) ? userData.active_units : []);

      const rawEnemyHand = (Array.isArray(enemyData.hand_units) && enemyData.hand_units.length > 0)
        ? enemyData.hand_units
        : (Array.isArray(enemyData.active_units) ? enemyData.active_units : []);

      const userHandUnits = rawUserHand.map(hydrateUnit).filter(Boolean);
      const enemyHandUnits = rawEnemyHand.map(hydrateUnit).filter(Boolean);

      // Step 3: Build hydrated userData payload for EnemyAIBrain
      const hydratedUserData = Object.assign({}, userData || {}, {
        hand_units: userHandUnits
      });

      // Step 4: Delegate deployment selection to EnemyAIBrain with validation & fallback
      const maxDeployment = (
        battleData &&
        typeof battleData.stage1_max_deployment === 'number' &&
        battleData.stage1_max_deployment > 0
      )
        ? Math.floor(battleData.stage1_max_deployment)
        : DEFAULT_MAX_DEPLOYMENT;

      let deployedUnits = [];
      const brain = resolveEnemyAIBrain();

      if (brain && typeof brain.selectBestDeployment === 'function') {
        try {
          const brainResult = brain.selectBestDeployment(hydratedUserData, enemyHandUnits);
          const candidateDeployments = (brainResult && Array.isArray(brainResult.deployments))
            ? brainResult.deployments
            : [];

          const usedPositions = new Set();

          for (let i = 0; i < candidateDeployments.length; i++) {
            if (deployedUnits.length >= maxDeployment) break;

            const entry = candidateDeployments[i];
            if (!entry || typeof entry !== 'object') continue;

            const position = entry.position;
            if (typeof position !== 'string' || !VALID_POSITION_SET.has(position)) continue;
            if (usedPositions.has(position)) continue;

            const hydratedEntryUnit = hydrateUnit(entry.unit);
            if (!hydratedEntryUnit) continue;

            usedPositions.add(position);
            deployedUnits.push({
              unit: hydratedEntryUnit,
              position: position
            });
          }
        } catch (err) {
          console.warn("[SystemAI] EnemyAIBrain.selectBestDeployment failed; falling back to default deployment:", err);
          deployedUnits = [];
        }
      }

      // Deterministic fallback: first N hydrated enemyHandUnits in 'left-front' and 'left-back'
      if (deployedUnits.length === 0 && enemyHandUnits.length > 0) {
        const fallbackCount = Math.min(maxDeployment, enemyHandUnits.length, VALID_POSITIONS.length);
        for (let i = 0; i < fallbackCount; i++) {
          deployedUnits.push({
            unit: deepCloneUnit(enemyHandUnits[i]),
            position: VALID_POSITIONS[i]
          });
        }
      }

      // Step 5: Write deployed_units and initial enemy_is_ready = false to SystemGameData
      enemyData.deployed_units = deployedUnits;
      enemyData.enemy_is_ready = false;

      if (sysGD.rawState && sysGD.rawState.enemy_data && sysGD.rawState.enemy_data !== enemyData) {
        sysGD.rawState.enemy_data.deployed_units = deployedUnits;
        sysGD.rawState.enemy_data.enemy_is_ready = false;
      }

      if (typeof sysGD.updateEnemyData === 'function') {
        sysGD.updateEnemyData({
          deployed_units: deployedUnits,
          enemy_is_ready: false
        });
      }

      // Step 6: Clear any existing readinessTimer and schedule readiness completion
      if (readinessTimer) {
        clearTimeout(readinessTimer);
        readinessTimer = null;
      }

      readinessTimer = setTimeout(function () {
        readinessTimer = null;
        const latestGD = resolveGameData();

        if (enemyData) {
          enemyData.enemy_is_ready = true;
        }

        if (latestGD) {
          if (latestGD.rawState && latestGD.rawState.enemy_data) {
            latestGD.rawState.enemy_data.enemy_is_ready = true;
          }
          if (typeof latestGD.updateEnemyData === 'function') {
            latestGD.updateEnemyData({ enemy_is_ready: true });
          }
          if (typeof latestGD.save === 'function') {
            latestGD.save();
          }
        }
      }, AI_READINESS_DELAY_MS);

      return deployedUnits;
    }
  };

  return SystemAI;
}));