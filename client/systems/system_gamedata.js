/**
 * system_gamedata.js - Centralized Game Data & Configuration Module (SystemGameData)
 * 
 * Reusable Universal Module Definition (UMD) module for managing centralized game state,
 * including battle parameters/logs, user/player stats, enemy parameters, and application settings.
 * Designed with defensive deep-cloning state accessors to ensure reference isolation.
 *
 * @module SystemGameData
 */

/* ==========================================================================
   SECTION 1: UMD MODULE ENCLOSURE
   Universal Module Definition wrapper ensuring compatibility with AMD, CommonJS,
   and browser global environments.
   ========================================================================== */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    // AMD environment registration
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    // Node / CommonJS module export
    module.exports = factory();
  } else {
    // Browser global export with environment fallback logic across self, globalThis, and window (this)
    root.SystemGameData = factory();
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 2: CONSTANTS & DEFAULT STATE SCHEMA
     Static configuration keys and initial default state structure.
     ========================================================================== */

  /**
   * LocalStorage key used for reading and persisting application settings.
   * @type {string}
   */
  const STORAGE_KEY = 'game_settings';

  /**
   * Default initial game state schema template.
   * Serves as the source of truth for resetting state and applying fallback values.
   * @type {Object}
   */
  const DEFAULT_GAME_DATA = {
    battle_data: {
      round_count: 0,
      selection_timer_current: 180,
      selection_timer_max: 180,
      stage1_max_deployment: 2,
      damageOverlay_minimum_damage: 5,
      battle_logs: [],
      match_history: []
    },
    user_data: {
      name: "User Player",
      current_heart: 5,
      max_heart: 5,
      current_life: 1000,
      max_life: 1000,
      loadout_strategy: "",
      user_is_ready: false,
      active_units: [],
      reserve_units: [],
      rested_units: [],
      hand_units: [],
      deployed_units: [] // Holds array of objects: { id: string, side: string, position: any }
    },
    enemy_data: {
      name: "Enemy Player",
      current_heart: 5,
      max_heart: 5,
      current_life: 1000,
      max_life: 1000,
      loadout_strategy: "",
      enemy_is_ready: false,
      active_units: [],
      reserve_units: [],
      rested_units: [],
      hand_units: [],
      deployed_units: [] // Holds array of objects: { id: string, side: string, position: any }
    },
    settings_data: {
      masterVolume: 80,
      bgmVolume: 70,
      muteAll: false
    },
    debugging:{
      enable_debugging:false,
      custom_user_deployed:[{unit:"026",position:"left-back"},{unit:"001",position:"right-back"}],
      custom_enemy_deployed:[{unit:"002",position:"left-back"},{unit:"004",position:"right-back"}],
    }
  };

  /* ==========================================================================
     SECTION 3: PRIVATE HELPER FUNCTIONS
     Internal utility functions for state cloning and input normalization.
     ========================================================================== */

  /**
   * Deep clones an object using JSON serialization/deserialization.
   * Prevents reference leakage and unintended external mutation of internal state.
   *
   * @param {Object} obj - Object to clone.
   * @returns {Object} Deep-copied clone of input object.
   */
  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Normalizes audio engine volume values (0.0 - 1.0 floats or 0 - 100 integers)
   * into standardized integer percentages (0 - 100).
   *
   * @param {number|string|null|undefined} val - Raw volume value input.
   * @param {number} fallback - Default integer percentage returned when input is missing or NaN.
   * @returns {number} Normalized integer volume percentage (0-100).
   */
  function normalizeVolume(val, fallback) {
    if (val === undefined || val === null || isNaN(val)) return fallback;
    const num = Number(val);
    if (num > 0 && num <= 1) return Math.round(num * 100);
    return Math.round(num);
  }

  /* ==========================================================================
     SECTION 4: MODULE STATE INSTANTIATION
     Active internal state instance initialized with deep-copied default values.
     ========================================================================== */

  /**
   * Internal active state container.
   * @type {Object}
   */
  let state = clone(DEFAULT_GAME_DATA);

  // --- PUBLIC API ENGINE ---
  const SystemGameData = {

    /* ==========================================================================
       SECTION 5: PUBLIC API - STATE ACCESSORS & MANAGERS
       Methods to access, inspect, or reset module state.
       ========================================================================== */

    /**
     * Retrieves current state. Returns a deep clone of the targeted section or the entire state object
     * to ensure reference isolation.
     *
     * @param {string} [section] - Optional section key ('battle_data', 'user_data', 'enemy_data', or 'settings_data').
     * @returns {Object} Deep clone of requested state section or entire state.
     */
    get(section) {
      if (section && state[section]) {
        return clone(state[section]);
      }
      return clone(state);
    },

    /**
     * Direct getter reference to the mutable active state.
     * Intended for high-frequency real-time updates where cloning performance cost must be avoided.
     *
     * @type {Object}
     */
    get rawState() {
      return state;
    },

    /**
     * Resets active state back to standard defaults.
     * Can reset a specific target section or all sections. Automatically triggers `saveSettings`
     * if resetting all state or specifically resetting `settings_data`.
     *
     * @param {string} [section] - Optional section key to selectively reset.
     */
    reset(section) {
      if (section && DEFAULT_GAME_DATA[section]) {
        state[section] = clone(DEFAULT_GAME_DATA[section]);
      } else {
        state = clone(DEFAULT_GAME_DATA);
      }
      if (!section || section === 'settings_data') {
        this.saveSettings();
      }
    },

    /* ==========================================================================
       SECTION 6: PUBLIC API - SECTIONAL UPDATERS
       Methods for applying partial state updates to individual data sections.
       ========================================================================== */

    /**
     * Applies partial updates to `battle_data`.
     *
     * @param {Object} partialData - Key-value map of properties to merge into `battle_data`.
     * @returns {Object} Deep clone of updated `battle_data`.
     */
    updateBattleData(partialData) {
      if (partialData && typeof partialData === 'object') {
        Object.assign(state.battle_data, partialData);
      }
      return clone(state.battle_data);
    },

    /**
     * Applies partial updates to `user_data`.
     *
     * @param {Object} partialData - Key-value map of properties to merge into `user_data`.
     * @returns {Object} Deep clone of updated `user_data`.
     */
    updateUserData(partialData) {
      if (partialData && typeof partialData === 'object') {
        Object.assign(state.user_data, partialData);
      }
      return clone(state.user_data);
    },

    /**
     * Applies partial updates to `enemy_data`.
     *
     * @param {Object} partialData - Key-value map of properties to merge into `enemy_data`.
     * @returns {Object} Deep clone of updated `enemy_data`.
     */
    updateEnemyData(partialData) {
      if (partialData && typeof partialData === 'object') {
        Object.assign(state.enemy_data, partialData);
      }
      return clone(state.enemy_data);
    },

    /**
     * Applies partial updates to `settings_data`.
     *
     * @param {Object} partialData - Key-value map of properties to merge into `settings_data`.
     * @returns {Object} Deep clone of updated `settings_data`.
     */
    updateSettingsData(partialData) {
      if (partialData && typeof partialData === 'object') {
        Object.assign(state.settings_data, partialData);
      }
      return clone(state.settings_data);
    },

    /* ==========================================================================
       SECTION 7: PUBLIC API - PERSISTENCE MANAGEMENT
       Methods for reading from and writing settings data to persistent storage.
       ========================================================================== */

    /**
     * Loads saved settings from localStorage into `settings_data`, normalizing volume levels.
     * Fails gracefully if localStorage is restricted or data is unparseable.
     *
     * @returns {Object} Deep clone of updated `settings_data`.
     */
    loadSettings() {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const defaults = DEFAULT_GAME_DATA.settings_data;
          state.settings_data = {
            ...defaults,
            ...parsed,
            masterVolume: normalizeVolume(parsed.masterVolume, defaults.masterVolume),
            bgmVolume: normalizeVolume(parsed.bgmVolume, defaults.bgmVolume)
          };
        }
      } catch (err) {
        console.warn('[SystemGameData] Failed to read settings from localStorage:', err);
      }
      return clone(state.settings_data);
    },

    /**
     * Persists current `settings_data` to localStorage.
     * Fails gracefully if localStorage is unavailable or write quota is exceeded.
     */
    saveSettings() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings_data));
      } catch (err) {
        console.warn('[SystemGameData] Failed to save settings to localStorage:', err);
      }
    },

    /* ==========================================================================
       SECTION 8: PUBLIC API - LOGGING & UTILITIES
       Utility and logging methods for battle events.
       ========================================================================== */

    /**
     * Appends a text entry to the battle log array within `battle_data`.
     *
     * @param {string} entry - Text entry message to record.
     */
    addLog(entry) {
      if (typeof entry === 'string') {
        state.battle_data.logs.push(entry);
      }
    }
  };

  /* ==========================================================================
     SECTION 9: INITIALIZATION & EXPORT
     Pre-loads persistent settings into state on module startup and returns public API.
     ========================================================================== */

  // Pre-load saved settings into active state on startup
  SystemGameData.loadSettings();

  return SystemGameData;
}));