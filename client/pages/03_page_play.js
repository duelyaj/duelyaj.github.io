/**  
 * page_03_play.js - Play Page / Match Setup Controller
 * 
 * Manages user and enemy strategy selections, modal visibility,
 * backdrop/close events, and transitions to Battle Stage 1.
 * Integrated with SystemAudio for element interaction sound effects.
 */

// =============================================================================
// 1. UMD DEFINITION & MODULE WRAPPER
// =============================================================================
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.PagePlay = exports;
  } else {
    root.PagePlay = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  // =============================================================================
  // 2. MODULE STATE & DOM REFERENCES
  // =============================================================================

  /**
   * Internal match configuration tracking user and enemy loadout strategies.
   * @type {{ userStrategy: string, enemyStrategy: string }}
   */
  const matchConfig = {
    userStrategy: 'randomized',
    enemyStrategy: 'randomized'
  };

  /** Cached DOM element for the play setup modal overlay. */
  let modalOverlay = null;

  /** Cached DOM element for the modal backdrop element. */
  let backdropEl = null;

  /** Cached DOM element for the modal close button. */
  let closeBtn = null;

  /** Cached DOM element for the battle start button. */
  let startBtn = null;

  /** Cached array of strategy selection buttons. */
  let strategyBtns = [];

  /** Module initialization guard state flag. */
  let isInitialized = false;

  // =============================================================================
  // 3. SYSTEM SERVICE ACCESSORS & SFX HELPERS
  // =============================================================================

  /**
   * Safely retrieves the SystemGameData singleton reference from global environments.
   * 
   * @returns {Object|null} SystemGameData instance or null if unavailable.
   */
  function getSystemGameData() {
    return root.SystemGameData || (typeof window !== 'undefined' && window.SystemGameData) || null;
  }

  /**
   * Safely retrieves the SystemUnitRegistry singleton reference from global environments.
   * 
   * @returns {Object|null} SystemUnitRegistry instance or null if unavailable.
   */
  function getSystemUnitRegistry() {
    return root.SystemUnitRegistry || (typeof window !== 'undefined' && window.SystemUnitRegistry) || null;
  }

  /**
   * Safely retrieves the SystemAudio singleton reference from global environments.
   * 
   * @returns {Object|null} SystemAudio instance or null if unavailable.
   */
  function getSystemAudio() {
    return root.SystemAudio || (typeof window !== 'undefined' && window.SystemAudio) || null;
  }

  /**
   * Helper function to play procedural or buffer SFX via SystemAudio safely.
   * 
   * @param {string} key - Sound effect identifier (e.g., 'hover', 'select', 'confirm', 'back').
   * @param {Object} [options] - Sound playback parameters.
   * @returns {void}
   */
  function playSFX(key, options) {
    const audio = getSystemAudio();
    if (audio && typeof audio.playSFX === 'function') {
      audio.playSFX(key, options);
    }
  }

  // =============================================================================
  // 4. DATA UTILITIES & UNIT HELPERS
  // =============================================================================

  /**
   * Pure utility function to check if a unit is already present in an active unit list.
   * Handles string vs object primitives, ID matching, and name comparisons.
   * 
   * @param {Object|string} unit - The unit object or identifier to search for.
   * @param {Array} unitList - Target unit list to search within.
   * @returns {boolean} True if unit is already present in the list, false otherwise.
   */
  function isUnitInList(unit, unitList) {
    if (!Array.isArray(unitList) || !unit) return false;
    return unitList.some(item => {
      if (item === unit) return true;
      if (typeof item === 'object' && item !== null && typeof unit === 'object' && unit !== null) {
        if (item.id !== undefined && unit.id !== undefined) {
          return String(item.id) === String(unit.id);
        }
        if (item.name !== undefined && unit.name !== undefined) {
          return item.name === unit.name;
        }
      } else if (typeof item !== 'object' && typeof unit === 'object' && unit !== null) {
        return String(item) === String(unit.id) || String(item) === unit.name;
      } else if (typeof item === 'object' && item !== null && typeof unit !== 'object') {
        return String(item.id) === String(unit) || item.name === String(unit);
      }
      return false;
    });
  }

  /**
   * Selects N random units from pool without duplicates using Fisher-Yates shuffling.
   * 
   * @param {Array} pool - Array of candidate unit objects.
   * @param {number} count - Target number of units to pick.
   * @returns {Array} Array of up to `count` randomly selected units.
   */
  function getRandomUnits(pool, count) {
    if (!Array.isArray(pool) || pool.length === 0) return [];
    const copy = [...pool];
    // Fisher-Yates shuffle algorithm for unbiased randomized pool generation
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, count);
  }

  /**
   * Sorts registered units in ascending unit ID / index order starting from index 1 (e.g., "001").
   * 
   * @param {Array} pool - Pool of registered unit objects.
   * @returns {Array} Sorted array copy of unit objects.
   */
  function getSortedRegisteredUnits(pool) {
    if (!Array.isArray(pool)) return [];
    return [...pool].sort((a, b) => {
      const idA = a ? (a.id !== undefined ? a.id : a.name) : '';
      const idB = b ? (b.id !== undefined ? b.id : b.name) : '';
      const numA = parseInt(idA, 10);
      const numB = parseInt(idB, 10);
      if (!isNaN(numA) && !isNaN(numB)) {
        return numA - numB;
      }
      return String(idA || '').localeCompare(String(idB || ''));
    });
  }

  // =============================================================================
  // 5. STATE PERSISTENCE & STRATEGY LOGIC
  // =============================================================================

  /**
   * Loads saved loadout strategies from SystemGameData into matchConfig and updates UI.
   * 
   * @returns {void}
   */
  function loadFromGameData() {
    const sysData = getSystemGameData();
    if (!sysData) return;

    const userData = sysData.get('user_data');
    const enemyData = sysData.get('enemy_data');

    if (userData && userData.loadout_strategy) {
      matchConfig.userStrategy = userData.loadout_strategy;
    }
    if (enemyData && enemyData.loadout_strategy) {
      matchConfig.enemyStrategy = enemyData.loadout_strategy;
    }

    syncUI();
  }

  /**
   * Persists current strategies from matchConfig into SystemGameData state.
   * 
   * @returns {void}
   */
  function saveToGameData() {
    const sysData = getSystemGameData();
    if (!sysData) return;

    sysData.updateUserData({ loadout_strategy: matchConfig.userStrategy });
    sysData.updateEnemyData({ loadout_strategy: matchConfig.enemyStrategy });
  }

  /**
   * Applies selected strategy configurations to generate active 8-unit combat decks.
   * Handles randomized sampling, duplicate filtering, and registry backfilling.
   * 
   * @returns {void}
   */
  function applyLoadoutStrategy() {
    const sysData = getSystemGameData();
    const registry = getSystemUnitRegistry();

    let registeredUnits = [];
    if (registry) {
      if (typeof registry.getAllUnits === 'function') {
        registeredUnits = registry.getAllUnits();
      } else if (typeof registry.getUnits === 'function') {
        registeredUnits = registry.getUnits();
      }
    }

    if (!sysData) {
      console.warn('[PagePlay] SystemGameData is not available.');
      return;
    }

    const userData = sysData.get('user_data') || {};
    const enemyData = sysData.get('enemy_data') || {};

    const userStrategy = matchConfig.userStrategy || userData.loadout_strategy || 'randomized';
    const enemyStrategy = matchConfig.enemyStrategy || enemyData.loadout_strategy || 'randomized';

    // 1. Process USER Loadout Strategy
    let userActiveUnits = Array.isArray(userData.active_units) ? [...userData.active_units] : [];
    if (userStrategy === 'randomized') {
      // Pick 8 random units from registry pool
      userActiveUnits = getRandomUnits(registeredUnits, 8);
    } else if (userStrategy === 'customized') {
      // Enforce 8-unit deck size limit: backfill from registry if deck size < 8
      if (userActiveUnits.length < 8) {
        const sortedUnits = getSortedRegisteredUnits(registeredUnits);
        for (let i = 0; i < sortedUnits.length; i++) {
          if (userActiveUnits.length >= 8) break;
          const unit = sortedUnits[i];
          if (!isUnitInList(unit, userActiveUnits)) {
            userActiveUnits.push(unit);
          }
        }
      }
    }

    // 2. Process ENEMY Loadout Strategy
    let enemyActiveUnits = Array.isArray(enemyData.active_units) ? [...enemyData.active_units] : [];
    if (enemyStrategy === 'randomized') {
      // Pick 8 random units from registry pool
      enemyActiveUnits = getRandomUnits(registeredUnits, 8);
    } else if (enemyStrategy === 'customized') {
      // Filter out existing duplicate units prior to backfill
      enemyActiveUnits = enemyActiveUnits.filter((unit, index, self) =>
        index === self.findIndex(u => (u.id !== undefined && u.id === unit.id) || u.name === unit.name)
      );

      // Enforce 8-unit deck size limit: backfill missing slots from sorted registry
      if (enemyActiveUnits.length < 8) {
        const sortedUnits = getSortedRegisteredUnits(registeredUnits);
        for (let i = 0; i < sortedUnits.length; i++) {
          if (enemyActiveUnits.length >= 8) break;
          const unit = sortedUnits[i];
          if (!isUnitInList(unit, enemyActiveUnits)) {
            enemyActiveUnits.push(unit);
          }
        }
      }
    }

    // 3. PERSISTENCE
    // Store processed 8-unit active decks into SystemGameData
    sysData.updateUserData({ active_units: userActiveUnits });
    sysData.updateEnemyData({ active_units: enemyActiveUnits });
  }

  // =============================================================================
  // 6. UI RENDERING & VIEW SYNCHRONIZATION
  // =============================================================================

  /**
   * Updates strategy button active states in DOM to reflect matchConfig state.
   * 
   * @returns {void}
   */
  function syncUI() {
    if (!modalOverlay) return;

    ['user', 'enemy'].forEach(type => {
      const activeValue = type === 'user' ? matchConfig.userStrategy : matchConfig.enemyStrategy;
      const group = modalOverlay.querySelectorAll(`.btn-strategy[data-strategy-type="${type}"]`);
      group.forEach(btn => {
        if (btn.dataset.value === activeValue) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    });
  }

 /**
   * Displays the Match Setup modal overlay, syncs strategy state, and updates accessibility attributes.
   * 
   * @returns {void}
   */
  function show() {
    if (!isInitialized) init();

    // Load saved strategy options from SystemGameData and sync UI
    loadFromGameData();

    // DOM Element Toggle: display modal overlay and set ARIA visibility
    if (modalOverlay) {
      modalOverlay.classList.remove('hidden');
      modalOverlay.style.display = 'flex';
      modalOverlay.removeAttribute('aria-hidden');
      modalOverlay.inert = false;
    }
  }

  /**
   * Hides the Match Setup modal overlay and sets accessibility attributes.
   * 
   * @returns {void}
   */
  function hide() {
    // Shift focus away from child elements before setting aria-hidden
    if (modalOverlay && modalOverlay.contains(document.activeElement)) {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      const triggerBtn = document.getElementById('btn-play');
      if (triggerBtn && typeof triggerBtn.focus === 'function' && triggerBtn.offsetParent !== null) {
        triggerBtn.focus();
      }
    }

    // DOM Element Toggle: hide modal overlay and update ARIA attribute
    if (modalOverlay) {
      modalOverlay.classList.add('hidden');
      modalOverlay.style.display = 'none';
      modalOverlay.setAttribute('aria-hidden', 'true');
      modalOverlay.inert = true;
    }
  }

  // =============================================================================
  // 7. EVENT INITIALIZATION & LISTENER BINDING
  // =============================================================================

  /**
   * Initializes DOM element references and binds interaction event listeners.
   * 
   * @returns {void}
   */
  function init() {
    if (isInitialized) return;

    modalOverlay = document.getElementById('play-modal-overlay');
    backdropEl = document.getElementById('play-modal-backdrop');
    closeBtn = document.getElementById('btn-close-play') || (modalOverlay ? modalOverlay.querySelector('.modal-close-btn, .setup-close-btn') : null);
    startBtn = document.getElementById('btn-start-battle');
    strategyBtns = modalOverlay ? modalOverlay.querySelectorAll('.btn-strategy') : [];

    if (!modalOverlay) return;

    bindEvents();
    isInitialized = true;
  }

  /**
   * Binds click handlers, hover audio triggers, strategy selection, battle setup,
   * menu page visibility toggle, and keyboard ESC key dismissal.
   * 
   * @returns {void}
   */
  function bindEvents() {
    // Close button & backdrop dismiss listeners
    if (closeBtn) {
      closeBtn.addEventListener('mouseenter', () => playSFX('hover'));
      closeBtn.addEventListener('click', () => {
        playSFX('back');
        hide();
      });
    }

    if (backdropEl) {
      backdropEl.addEventListener('click', () => {
        playSFX('back');
        hide();
      });
    }

    // Strategy toggle buttons (User & Enemy loadouts)
    strategyBtns.forEach(btn => {
      btn.addEventListener('mouseenter', () => playSFX('hover'));
      btn.addEventListener('click', (e) => {
        playSFX('select');

        const type = e.currentTarget.dataset.strategyType; // 'user' | 'enemy'
        const value = e.currentTarget.dataset.value;       // 'randomized' | 'customized'

        if (type === 'user') {
          matchConfig.userStrategy = value;
        } else if (type === 'enemy') {
          matchConfig.enemyStrategy = value;
        }

        // Save strategy selection immediately to SystemGameData
        saveToGameData();

        // Visual active state toggle per strategy group
        const group = modalOverlay.querySelectorAll(`.btn-strategy[data-strategy-type="${type}"]`);
        group.forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
      });
    });

    // START BATTLE action button handler
    if (startBtn) {
      startBtn.addEventListener('mouseenter', () => playSFX('hover'));
      startBtn.addEventListener('click', () => {
        playSFX('confirm');

        saveToGameData();
        hide();
        applyLoadoutStrategy();

        // Reset Battle Engine state
        const sysEng = root.SystemEngine || window.SystemEngine;
        if (sysEng && typeof sysEng.prepareBattle === 'function') {
          sysEng.prepareBattle();
        }
        
        // Hide main menu page element when launching battle
        const menuPage = document.getElementById('menu-page');
        if (menuPage) {
          menuPage.classList.add('hidden');
          menuPage.style.display = 'none';
        } 

        // Initialize & launch Battle Stage 1 with match options
        const stage1 = root.PageBattleStage1 || window.PageBattleStage1;
        if (typeof stage1.show === 'function') {
          stage1.show();
        } else {
          console.error('PageBattleStage1 module is not defined.');
        }
      });
    }

    // Keyboard Accessibility: ESC key to dismiss setup modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modalOverlay && !modalOverlay.classList.contains('hidden')) {
        playSFX('back');
        hide();
      }
    });
  }

  // =============================================================================
  // 8. PUBLIC API EXPORT
  // =============================================================================

  return {
    init,
    show,
    hide,
    /**
     * Returns a copy of current internal match strategy configuration.
     * @returns {{ userStrategy: string, enemyStrategy: string }}
     */
    getConfig: () => ({ ...matchConfig }),
    saveToGameData,
    loadFromGameData
  };
}));