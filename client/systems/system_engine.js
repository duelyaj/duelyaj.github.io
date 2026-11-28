/**
 * system_engine.js - Combat Engine Controller & Subsystem Bridge ('SystemEngine')
 *
 * Controller and integration bridge connecting game state management (`SystemGameData`,
 * `SystemUnitRegistry`) and battle UI lifecycle callers with the game engine
 * subsystems (`EngineCore`, `EngineRendering`, `EngineArena`, `EngineUnit`,
 * `EngineAudio`, `EngineLogger`, and `EngineVFX`).
 *
 * Manages viewport metric synchronization, deployed unit template expansion,
 * transient subsystem lifecycle resets, and real-time frame simulation state sync.
 */

/* ==========================================================================
   SECTION 1: Module Definition & UMD Boilerplate
   ========================================================================== */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./system_gamedata'], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./system_gamedata'));
  } else {
    root.SystemEngine = factory(root.SystemGameData);
  }
}(
  typeof globalThis !== 'undefined'
    ? globalThis
    : (typeof window !== 'undefined'
      ? window
      : (typeof self !== 'undefined'
        ? self
        : (typeof global !== 'undefined' ? global : this))),
  function (SystemGameDataRef) {
    'use strict';

    /* ==========================================================================
       SECTION 2: Private Subsystem Resolvers & Helpers
       ========================================================================== */

    /**
     * Resolves a subsystem object across all standard JS global scopes
     * (`window`, `globalThis`, `self`, `global`), preferring `primaryName`
     * across all scopes before checking `fallbackName`.
     *
     * @caller Internal subsystem resolver helpers.
     * @sideEffects None.
     * @param {string} primaryName - Canonical global symbol name.
     * @param {string} [fallbackName] - Optional legacy alias symbol name.
     * @returns {Object|Function|null} Resolved subsystem reference or null.
     */
    function resolveGlobalSubsystem(primaryName, fallbackName) {
      const scopes = [
        typeof window !== 'undefined' ? window : null,
        typeof globalThis !== 'undefined' ? globalThis : null,
        typeof self !== 'undefined' ? self : null,
        typeof global !== 'undefined' ? global : null
      ];

      for (let i = 0; i < scopes.length; i++) {
        const scope = scopes[i];
        if (scope && (typeof scope === 'object' || typeof scope === 'function')) {
          const candidate = scope[primaryName];
          if (candidate && (typeof candidate === 'object' || typeof candidate === 'function')) {
            return candidate;
          }
        }
      }

      if (fallbackName) {
        for (let i = 0; i < scopes.length; i++) {
          const scope = scopes[i];
          if (scope && (typeof scope === 'object' || typeof scope === 'function')) {
            const fallbackCandidate = scope[fallbackName];
            if (fallbackCandidate && (typeof fallbackCandidate === 'object' || typeof fallbackCandidate === 'function')) {
              return fallbackCandidate;
            }
          }
        }
      }

      return null;
    }

    /**
     * Helper to retrieve active SystemGameData instance across module contexts.
     * Checks local module parameter reference first, followed by global fallbacks.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} SystemGameData reference if found, or null if uninitialized.
     */
    function getGameData() {
      if (typeof SystemGameDataRef !== 'undefined' && SystemGameDataRef) {
        return SystemGameDataRef;
      }
      return resolveGlobalSubsystem('SystemGameData');
    }

    /**
     * Helper to retrieve active EngineCore instance across module contexts.
     * Resolves `EngineCore` first, with legacy `Engine_Core` fallback.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineCore reference if found, or null.
     */
    function getEngineCore() {
      return resolveGlobalSubsystem('EngineCore', 'Engine_Core');
    }

    /**
     * Helper to retrieve active EngineRendering instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineRendering reference if found, or null.
     */
    function getEngineRendering() {
      return resolveGlobalSubsystem('EngineRendering');
    }

    /**
     * Helper to retrieve active EngineArena instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineArena reference if found, or null.
     */
    function getEngineArena() {
      return resolveGlobalSubsystem('EngineArena');
    }

    /**
     * Helper to retrieve active EngineUnit instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineUnit reference if found, or null.
     */
    function getEngineUnit() {
      return resolveGlobalSubsystem('EngineUnit');
    }

    /**
     * Helper to retrieve active EngineAudio instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineAudio reference if found, or null.
     */
    function getEngineAudio() {
      return resolveGlobalSubsystem('EngineAudio');
    }

    /**
     * Helper to retrieve active EngineLogger instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineLogger reference if found, or null.
     */
    function getEngineLogger() {
      return resolveGlobalSubsystem('EngineLogger');
    }

    /**
     * Helper to retrieve active EngineVFX instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} EngineVFX reference if found, or null.
     */
    function getEngineVFX() {
      return resolveGlobalSubsystem('EngineVFX');
    }

    /**
     * Helper to retrieve active SystemUnitRegistry instance across module contexts.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @returns {Object|null} SystemUnitRegistry reference if found, or null.
     */
    function getUnitRegistry() {
      return resolveGlobalSubsystem('SystemUnitRegistry');
    }

    /**
     * Safely retrieves state data slice from SystemGameData using uniform fallback logic.
     * Lookups attempt `gamedata.get(key)`, then `gamedata.rawState[key]`, then `gamedata[key]`.
     *
     * @caller Internal helper function.
     * @sideEffects None.
     * @param {Object} gamedata - SystemGameData instance.
     * @param {string} key - State slice identifier ('user_data', 'enemy_data', 'battle_data', or 'debugging').
     * @returns {Object} Extracted state slice object or empty object fallback `{}`.
     */
    function getStateData(gamedata, key) {
      if (!gamedata) {
        return {};
      }
      return (typeof gamedata.get === 'function' ? gamedata.get(key) : null) ||
             (gamedata.rawState ? gamedata.rawState[key] : null) ||
             gamedata[key] || {};
    }

    const SystemEngine = {

      /* ==========================================================================
         SECTION 3: Battle & Round Lifecycle Methods (`init`, `updateDimensions`, `reset`, `getBattleData`, `prepareBattle`, `prepareRound`)
         ========================================================================== */

      /**
       * Engine initialization hook. Synchronizes canvas viewport metrics, expands
       * deployed unit templates with cloned executable ability definitions, and
       * initializes EngineCore with virtual arena bounds and round log context.
       *
       * @caller Lifecycle initialization.
       * @param {string} [canvasId] - Target canvas element ID, defaults to 'arena-battle-canvas'.
       * @sideEffects Updates EngineRendering viewport metrics and initializes EngineCore battle state.
       * @returns {Object|null} Active battle simulation state (`activeBattleData`) returned by EngineCore.init(), or null if aborted.
       */
      init: function (canvasId) {
        const targetCanvasId = canvasId || 'arena-battle-canvas';

        const gamedata = getGameData();
        if (!gamedata) {
          console.error('[SystemEngine] SystemGameData instance not found.');
          return null;
        }

        const core = getEngineCore();
        if (!core || typeof core.init !== 'function') {
          console.warn('[SystemEngine] EngineCore reference or core.init method not found.');
          return null;
        }

        const arena = getEngineArena();
        const virtualBounds = (arena && arena.VIRTUAL_BOUNDS) ? arena.VIRTUAL_BOUNDS : null;
        const arenaWidth = (virtualBounds && Number.isFinite(virtualBounds.WIDTH) && virtualBounds.WIDTH > 0)
          ? virtualBounds.WIDTH
          : 1000;
        const arenaHeight = (virtualBounds && Number.isFinite(virtualBounds.HEIGHT) && virtualBounds.HEIGHT > 0)
          ? virtualBounds.HEIGHT
          : 1250;

        let canvasEl = null;
        if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
          canvasEl = document.getElementById(targetCanvasId);
          if (canvasEl) {
            let cssWidth = 0;
            let cssHeight = 0;
            if (typeof canvasEl.getBoundingClientRect === 'function') {
              const rect = canvasEl.getBoundingClientRect();
              if (rect) {
                cssWidth = rect.width;
                cssHeight = rect.height;
              }
            }
            if (!(Number.isFinite(cssWidth) && cssWidth > 0) && Number.isFinite(canvasEl.clientWidth) && canvasEl.clientWidth > 0) {
              cssWidth = canvasEl.clientWidth;
            }
            if (!(Number.isFinite(cssHeight) && cssHeight > 0) && Number.isFinite(canvasEl.clientHeight) && canvasEl.clientHeight > 0) {
              cssHeight = canvasEl.clientHeight;
            }
            const dpr = (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0)
              ? window.devicePixelRatio
              : 1;

            if (Number.isFinite(cssWidth) && cssWidth > 0 && Number.isFinite(cssHeight) && cssHeight > 0) {
              SystemEngine.updateDimensions(cssWidth, cssHeight, dpr);
            }
          }
        }

        const userData = getStateData(gamedata, 'user_data');
        const enemyData = getStateData(gamedata, 'enemy_data');
        const battleData = getStateData(gamedata, 'battle_data');
        const debugData = getStateData(gamedata, 'debugging');

        const registry = getUnitRegistry();
        const engineUnit = getEngineUnit();

        const cloneDefinitions = function (def) {
          if (!def || typeof def !== 'object') {
            return def;
          }
          if (engineUnit && typeof engineUnit.cloneAbilityDefinitions === 'function') {
            return engineUnit.cloneAbilityDefinitions(def);
          }
          return Array.isArray(def) ? def.slice() : Object.assign({}, def);
        };

        /**
         * Expands a deployed unit entry (wrapper or flat unit object) by merging
         * canonical registry data with deployment overrides and deep-cloning
         * ability and projectile definitions without mutating shared templates.
         *
         * @param {Object|string|number} item - Deployed unit wrapper or raw unit definition.
         * @returns {Object} Standardized deployment wrapper `{ unit, position, slot, ... }`.
         */
        const expandDeployedUnit = function (item) {
          if (!item) {
            return { unit: null, position: 'Left-Front', slot: 'Left-Front' };
          }

          const unwrapped = (engineUnit && typeof engineUnit.unwrapUnit === 'function')
            ? engineUnit.unwrapUnit(item)
            : ((item && typeof item === 'object' && item.unit && typeof item.unit === 'object' && !Array.isArray(item.unit))
              ? item.unit
              : item);

          let unitId = null;
          if (engineUnit && typeof engineUnit.getUnitId === 'function') {
            unitId = engineUnit.getUnitId(item);
          }
          if (unitId === null || unitId === undefined) {
            if (typeof item === 'string' || typeof item === 'number') {
              unitId = String(item);
            } else if (typeof item.unit === 'string' || typeof item.unit === 'number') {
              unitId = String(item.unit);
            } else if (unwrapped && typeof unwrapped === 'object' && (unwrapped.instanceId !== undefined || unwrapped.id !== undefined)) {
              unitId = unwrapped.instanceId !== undefined ? unwrapped.instanceId : unwrapped.id;
            } else if (item && typeof item === 'object') {
              unitId = item.unitId !== undefined ? item.unitId : item.id;
            }
          }

          const registryTemplate = (registry && typeof registry.getUnit === 'function' && unitId !== null && unitId !== undefined)
            ? registry.getUnit(unitId)
            : null;

          let rawUnitObj = {};
          if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
            rawUnitObj = unwrapped;
          } else if (item && typeof item === 'object' && !Array.isArray(item) && typeof item.unit !== 'string' && typeof item.unit !== 'number') {
            rawUnitObj = item;
          }

          const baseTemplate = (registryTemplate && typeof registryTemplate === 'object') ? registryTemplate : rawUnitObj;
          const mergedUnit = Object.assign({}, baseTemplate, rawUnitObj);

          if (baseTemplate.main_stats || rawUnitObj.main_stats) {
            mergedUnit.main_stats = Object.assign({}, baseTemplate.main_stats || {}, rawUnitObj.main_stats || {});
          }
          if (baseTemplate.secondary_stats || rawUnitObj.secondary_stats) {
            mergedUnit.secondary_stats = Object.assign({}, baseTemplate.secondary_stats || {}, rawUnitObj.secondary_stats || {});
          }
          if (baseTemplate.model_config || rawUnitObj.model_config) {
            mergedUnit.model_config = Object.assign({}, baseTemplate.model_config || {}, rawUnitObj.model_config || {});
          }

          const sourceAbility = (registryTemplate && registryTemplate.ability !== undefined)
            ? registryTemplate.ability
            : rawUnitObj.ability;
          if (sourceAbility !== undefined) {
            mergedUnit.ability = cloneDefinitions(sourceAbility);
          }

          let sourceProjectile;
          if (
            registryTemplate &&
            registryTemplate.projectile &&
            typeof registryTemplate.projectile === 'object' &&
            rawUnitObj.projectile &&
            typeof rawUnitObj.projectile === 'object'
          ) {
            sourceProjectile = Object.assign({}, registryTemplate.projectile, rawUnitObj.projectile);
          } else if (rawUnitObj.projectile !== undefined) {
            sourceProjectile = rawUnitObj.projectile;
          } else if (registryTemplate && registryTemplate.projectile !== undefined) {
            sourceProjectile = registryTemplate.projectile;
          }

          if (sourceProjectile !== undefined) {
            mergedUnit.projectile = cloneDefinitions(sourceProjectile);
          }

          const itemObj = (item && typeof item === 'object' && !Array.isArray(item)) ? item : {};
          const resolvedPosition = itemObj.position || itemObj.slotKey || itemObj.slot || 'Left-Front';
          const resolvedSlot = itemObj.slot || itemObj.slotKey || itemObj.position || 'Left-Front';

          const expandedEntry = {
            unit: mergedUnit,
            position: resolvedPosition,
            slot: resolvedSlot
          };

          const explicitX = Number.isFinite(itemObj.x)
            ? itemObj.x
            : (Number.isFinite(rawUnitObj.x) ? rawUnitObj.x : undefined);
          const explicitY = Number.isFinite(itemObj.y)
            ? itemObj.y
            : (Number.isFinite(rawUnitObj.y) ? rawUnitObj.y : undefined);
          const explicitLane = itemObj.lane !== undefined
            ? itemObj.lane
            : rawUnitObj.lane;
          const explicitFacingAngle = Number.isFinite(itemObj.facingAngle)
            ? itemObj.facingAngle
            : (Number.isFinite(rawUnitObj.facingAngle) ? rawUnitObj.facingAngle : undefined);

          if (explicitX !== undefined) {
            expandedEntry.x = explicitX;
            mergedUnit.x = explicitX;
          }
          if (explicitY !== undefined) {
            expandedEntry.y = explicitY;
            mergedUnit.y = explicitY;
          }
          if (explicitLane !== undefined) {
            expandedEntry.lane = explicitLane;
            mergedUnit.lane = explicitLane;
          }
          if (explicitFacingAngle !== undefined) {
            expandedEntry.facingAngle = explicitFacingAngle;
            mergedUnit.facingAngle = explicitFacingAngle;
          }

          return expandedEntry;
        };

        let user_deployed_units = null;
        let enemy_deployed_units = null;

        if (debugData.enable_debugging) {
          user_deployed_units = (debugData.custom_user_deployed || []).map(expandDeployedUnit);
          enemy_deployed_units = (debugData.custom_enemy_deployed || []).map(expandDeployedUnit);
        } else {
          user_deployed_units = (userData.deployed_units || []).map(expandDeployedUnit);
          enemy_deployed_units = (enemyData.deployed_units || []).map(expandDeployedUnit);
        }

        const initPayload = {
          canvasId: targetCanvasId,
          arenaWidth: arenaWidth,
          arenaHeight: arenaHeight,
          round: battleData.round_count ?? battleData.round ?? 1,
          battle_logs: Array.isArray(battleData.battle_logs) ? battleData.battle_logs : [],
          user: {
            current_life: userData.current_life ?? userData.max_life ?? 1000,
            max_life: userData.max_life ?? 1000,
            deployed_units: user_deployed_units
          },
          enemy: {
            current_life: enemyData.current_life ?? enemyData.max_life ?? 1000,
            max_life: enemyData.max_life ?? 1000,
            deployed_units: enemy_deployed_units
          }
        };

        if (canvasEl) {
          initPayload.canvas = canvasEl;
        }

        return core.init(initPayload) || null;
      },

      /**
       * Viewport Update Bridge Method.
       * Normalizes positional or object viewport arguments and forwards a valid
       * `ViewportMetrics` object (`{ cssWidth, cssHeight, dpr }`) to `EngineRendering.setViewportMetrics()`.
       *
       * @caller Window resize handler, `SystemEngine.init()`, or viewport layout updates.
       * @param {number|Object} cssWidth - Rendered CSS width in logical pixels, or a `{ cssWidth, cssHeight, dpr }` metrics object.
       * @param {number} [cssHeight] - Rendered CSS height in logical pixels.
       * @param {number} [dpr] - Device pixel ratio override (defaults to `window.devicePixelRatio` or `1`).
       * @sideEffects Updates rendering metrics in EngineRendering.
       * @returns {void}
       */
      updateDimensions: function (cssWidth, cssHeight, dpr) {
        const rendering = getEngineRendering();
        if (!rendering || typeof rendering.setViewportMetrics !== 'function') {
          return;
        }

        let rawWidth = cssWidth;
        let rawHeight = cssHeight;
        let rawDpr = dpr;

        if (cssWidth && typeof cssWidth === 'object') {
          rawWidth = cssWidth.cssWidth !== undefined ? cssWidth.cssWidth : cssWidth.width;
          rawHeight = cssWidth.cssHeight !== undefined ? cssWidth.cssHeight : cssWidth.height;
          rawDpr = cssWidth.dpr;
        }

        const resolvedDpr = (typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0)
          ? rawDpr
          : ((typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0)
            ? window.devicePixelRatio
            : 1);

        const metrics = {
          dpr: resolvedDpr
        };

        if (typeof rawWidth === 'number' && Number.isFinite(rawWidth) && rawWidth > 0) {
          metrics.cssWidth = rawWidth;
        }
        if (typeof rawHeight === 'number' && Number.isFinite(rawHeight) && rawHeight > 0) {
          metrics.cssHeight = rawHeight;
        }

        rendering.setViewportMetrics(metrics);
      },

      /**
       * Resets transient runtime state across EngineCore, EngineAudio, and EngineVFX
       * so stale battle data, audio throttle timers, or pooled text nodes do not leak across rounds or matches.
       *
       * @caller Called by `prepareBattle()`, `prepareRound()`, or match teardown routines.
       * @sideEffects Calls `EngineCore.reset()`, `EngineAudio.reset()`, and `EngineVFX.resetPool()`.
       * @returns {void}
       */
      reset: function () {
        const core = getEngineCore();
        if (core && typeof core.reset === 'function') {
          core.reset();
        }

        const audio = getEngineAudio();
        if (audio && typeof audio.reset === 'function') {
          audio.reset();
        }

        const vfx = getEngineVFX();
        if (vfx && typeof vfx.resetPool === 'function') {
          vfx.resetPool();
        }
      },

      /**
       * Retrieves the active master battle simulation state from EngineCore.
       *
       * @caller External UI observers, diagnostics, or simulation state consumers.
       * @sideEffects None.
       * @returns {Object|null} Active `activeBattleData` reference from EngineCore, or null if unavailable.
       */
      getBattleData: function () {
        const core = getEngineCore();
        if (core && typeof core.getBattleData === 'function') {
          return core.getBattleData();
        }
        return null;
      },

      /**
       * Initializes a new battle by resetting transient engine subsystems, resetting
       * user and enemy hearts, setting round_count to 0, and clearing logs.
       *
       * @caller Called on play page START MATCH button.
       * @sideEffects Resets engine subsystems and invokes updateUserData, updateEnemyData, and updateBattleData on SystemGameData.
       * @returns {{ user_data: Object, enemy_data: Object, battle_data: Object }|null} Snapshots of updated state slices, or null if gamedata missing.
       */
      prepareBattle: function () {
        const gamedata = getGameData();
        if (!gamedata) {
          console.error('[SystemEngine] SystemGameData instance not found.');
          return null;
        }

        SystemEngine.reset();

        const userData = getStateData(gamedata, 'user_data');
        const enemyData = getStateData(gamedata, 'enemy_data');

        const userMaxHeart = userData.max_heart ?? 5;
        const enemyMaxHeart = enemyData.max_heart ?? 5;

        const updatedUser = gamedata.updateUserData({
          current_heart: userMaxHeart,
          reserve_units: [],
          rested_units: [],
          hand_units: [],
          deployed_units: []
        });

        const updatedEnemy = gamedata.updateEnemyData({
          current_heart: enemyMaxHeart,
          reserve_units: [],
          rested_units: [],
          hand_units: [],
          deployed_units: []
        });

        const updatedBattle = gamedata.updateBattleData({ round_count: 0, battle_logs: [], match_history: [] });

        return {
          user_data: updatedUser,
          enemy_data: updatedEnemy,
          battle_data: updatedBattle
        };
      },

      /**
       * Prepares a new round by resetting transient engine subsystems, resetting user
       * and enemy life values, resetting ready states, refreshing selection timer, and incrementing round_count.
       *
       * @caller Called on battle stage1 show().
       * @sideEffects Resets engine subsystems and invokes updateUserData, updateEnemyData, and updateBattleData on SystemGameData.
       * @returns {{ user_data: Object, enemy_data: Object, battle_data: Object }|null} Snapshots of updated state slices, or null if gamedata missing.
       */
      prepareRound: function () {
        const gamedata = getGameData();
        if (!gamedata) {
          console.error('[SystemEngine] SystemGameData instance not found.');
          return null;
        }

        SystemEngine.reset();

        const userData = getStateData(gamedata, 'user_data');
        const enemyData = getStateData(gamedata, 'enemy_data');
        const battleData = getStateData(gamedata, 'battle_data');

        const userMaxLife = userData.max_life ?? 1000;
        const enemyMaxLife = enemyData.max_life ?? 1000;

        const updatedUser = gamedata.updateUserData({
          current_life: userMaxLife,
          user_is_ready: false
        });
        const updatedEnemy = gamedata.updateEnemyData({
          current_life: enemyMaxLife,
          enemy_is_ready: false
        });

        const timerMax = battleData.selection_timer_max ?? 180;
        const currentRound = battleData.round_count ?? 0;
        const newRoundCount = currentRound + 1;

        const updatedBattle = gamedata.updateBattleData({
          selection_timer_current: timerMax,
          round_count: newRoundCount
        });

        return {
          user_data: updatedUser,
          enemy_data: updatedEnemy,
          battle_data: updatedBattle
        };
      },

      /* ==========================================================================
         SECTION 4: Real-time Combat Simulation Methods (`run`)
         ========================================================================== */

      /**
       * Invokes EngineCore.run() on every frame step, capturing life status and updating
       * user_data.current_life and enemy_data.current_life in SystemGameData.
       * Synchronizes battle_logs slice with SystemGameData on each simulation frame tick.
       *
       * @caller Called during turn simulation frame loop.
       * @sideEffects Updates user, enemy, and battle log values in SystemGameData.
       * @returns {{ user_life: number, enemy_life: number, isFinished: boolean, battle_logs: Array }|null} Frame simulation summary from EngineCore.run(), or null on guard exit.
       */
      run: function () {
        const gamedata = getGameData();
        if (!gamedata) {
          console.error('[SystemEngine] SystemGameData instance not found.');
          return null;
        }

        const core = getEngineCore();
        if (!core || typeof core.run !== 'function') {
          console.warn('[SystemEngine] EngineCore instance or core.run method not found.');
          return null;
        }

        const result = core.run();
        if (!result) {
          return null;
        }

        let newUserLife;
        let newEnemyLife;

        if (typeof result.user_life !== 'undefined') {
          newUserLife = result.user_life;
        } else if (result.user && typeof result.user.current_life !== 'undefined') {
          newUserLife = result.user.current_life;
        }

        if (typeof result.enemy_life !== 'undefined') {
          newEnemyLife = result.enemy_life;
        } else if (result.enemy && typeof result.enemy.current_life !== 'undefined') {
          newEnemyLife = result.enemy.current_life;
        }

        if (typeof newUserLife !== 'undefined') {
          if (typeof gamedata.updateUserData === 'function') {
            gamedata.updateUserData({ current_life: newUserLife });
          } else if (gamedata.user_data) {
            gamedata.user_data.current_life = newUserLife;
          }
        }

        if (typeof newEnemyLife !== 'undefined') {
          if (typeof gamedata.updateEnemyData === 'function') {
            gamedata.updateEnemyData({ current_life: newEnemyLife });
          } else if (gamedata.enemy_data) {
            gamedata.enemy_data.current_life = newEnemyLife;
          }
        }

        let battleLogs = Array.isArray(result.battle_logs)
          ? result.battle_logs
          : (Array.isArray(result.logs) ? result.logs : null);

        if (!battleLogs) {
          const logger = getEngineLogger();
          const activeData = (typeof core.getBattleData === 'function') ? core.getBattleData() : null;
          if (logger && typeof logger.getLogs === 'function' && activeData) {
            battleLogs = logger.getLogs(activeData);
          }
        }

        if (Array.isArray(battleLogs)) {
          if (typeof gamedata.updateBattleData === 'function') {
            gamedata.updateBattleData({ battle_logs: battleLogs });
          } else if (gamedata.rawState && gamedata.rawState.battle_data) {
            gamedata.rawState.battle_data.battle_logs = battleLogs;
          } else if (gamedata.battle_data) {
            gamedata.battle_data.battle_logs = battleLogs;
          }
        }

        return result;
      }

    };

    return SystemEngine;
  }
));