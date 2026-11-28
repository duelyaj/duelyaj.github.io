/* ==========================================================================
   SECTION 1: UMD Module Wrapper & Definition
   ========================================================================== */

/**
 * modal_settings.js - Settings Modal Controller Module
 *
 * Manages audio preferences UI synchronization, dispatches changes to SystemGameData,
 * triggers forfeit actions, and applies volume state to SystemAudio with complete
 * sound effect feedback across all interactive elements.
 */
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = exports;
  }
  root.ModalSettings = exports;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* ==========================================================================
     SECTION 2: Constants & Module-Level State
     ========================================================================== */

  /** @type {string} Local storage key fallback for persisting settings */
  const STORAGE_KEY = 'game_settings';

  /** @type {{masterVolume: number, bgmVolume: number, muteAll: boolean}} Default application settings */
  const DEFAULT_SETTINGS = {
    masterVolume: 80,
    bgmVolume: 70,
    muteAll: false
  };

  // --- Internal State Variables ---
  /** @type {{masterVolume: number, bgmVolume: number, muteAll: boolean}} Current active settings state */
  let state = { ...DEFAULT_SETTINGS };

  /** @type {HTMLElement|null} Caches trigger element to restore focus on close */
  let previousActiveElement = null;

  /** @type {Function|null} Stores context-specific forfeit handler callback */
  let forfeitCallback = null;

  /** @type {Function|null} Stores context-specific close/cancel handler callback */
  let closeCallback = null;

  /** @type {number} Throttles high-frequency audio feedback on slider drag */
  let lastSliderSFXTime = 0;

  // --- Cached DOM Element References ---
  let modalEl = null;
  let backdropEl = null;
  let btnClose = null;
  let btnSaveClose = null;
  let btnReset = null;
  let btnForfeit = null;

  let inputMaster = null;
  let inputBgm = null;
  let inputMute = null;

  let valMaster = null;
  let valBgm = null;

  let gameWrapper = null;

  /* ==========================================================================
     SECTION 3: Audio Engine & Data Helpers
     ========================================================================== */

  /**
   * Retrieves the global SystemGameData instance if available.
   *
   * @returns {Object|null} The SystemGameData singleton object or null if unavailable.
   */
  function getGameDataSystem() {
    return root.SystemGameData || (typeof window !== 'undefined' ? window.SystemGameData : null);
  }

  /**
   * Retrieves the active audio engine instance, checking SystemAudio and AudioEngine global fallbacks.
   *
   * @returns {Object|null} The audio engine instance or null if unavailable.
   */
  function getAudioEngine() {
    return root.SystemAudio || (typeof window !== 'undefined' ? window.SystemAudio : null) || root.AudioEngine;
  }

  /**
   * Triggers a sound effect via the active audio engine.
   *
   * @param {string} key - The identifier key of the sound effect to play.
   * @param {Object} [options] - Optional settings passed to the audio engine playSFX method.
   * @returns {void}
   */
  function playSFX(key, options) {
    const engine = getAudioEngine();
    if (engine && typeof engine.playSFX === 'function') {
      engine.playSFX(key, options);
    }
  }

  /**
   * Triggers a sound effect for slider input events, throttled to prevent audio overlap/chatter.
   *
   * @param {string} [key='uiClick'] - Sound effect key to play on slider movement.
   * @returns {void}
   */
  function playSliderSFX(key = 'uiClick') {
    const now = Date.now();
    // 75ms throttle on slider audio feedback prevents sound stacking during rapid input dragging
    if (now - lastSliderSFXTime > 75) {
      lastSliderSFXTime = now;
      playSFX(key);
    }
  }

  /**
   * Normalizes a raw volume value into an integer percentage scale (0-100).
   * Normalizes volume floats (0-1) to percentages (0-100), and handles fallbacks for missing/invalid input.
   *
   * @param {number|string|null|undefined} val - The raw volume value to normalize.
   * @param {number} fallback - Default fallback value if val is invalid or missing.
   * @returns {number} Rounded volume integer percentage between 0 and 100.
   */
  function normalizeVolume(val, fallback) {
    if (val === undefined || val === null || isNaN(val)) return fallback;
    const num = Number(val);
    // Convert 0-1 float range to 0-100 percentage range (e.g., 0.8 -> 80)
    if (num > 0 && num <= 1) return Math.round(num * 100);
    return Math.round(num);
  }

  /* ==========================================================================
     SECTION 4: DOM Caching & Interactivity Helpers
     ========================================================================== */

  /**
   * Queries and caches references to all required DOM elements for the settings modal.
   *
   * @returns {void}
   */
  function cacheDOM() {
    modalEl = document.getElementById('settings-modal');
    backdropEl = document.getElementById('settings-modal-backdrop');
    btnClose = document.getElementById('btn-close-settings');
    btnSaveClose = document.getElementById('btn-save-close-settings');
    btnReset = document.getElementById('btn-reset-settings');
    btnForfeit = document.getElementById('btn-forfeit-match');

    inputMaster = document.getElementById('setting-master-volume');
    inputBgm = document.getElementById('setting-bgm-volume');
    inputMute = document.getElementById('setting-mute-all');

    valMaster = document.getElementById('val-master-volume');
    valBgm = document.getElementById('val-bgm-volume');

    gameWrapper = document.getElementById('game-wrapper');
  }

  /**
   * Attaches a mouseenter event listener to a DOM element to play hover sound feedback.
   *
   * @param {HTMLElement|null} element - Target DOM element.
   * @returns {void}
   */
  function attachHoverSFX(element) {
    if (!element) return;
    element.addEventListener('mouseenter', () => playSFX('hover'));
  }

  /* ==========================================================================
     SECTION 5: Event Listeners & Input Handlers
     ========================================================================== */

  /**
   * Binds event listeners to action buttons, inputs, backdrop, and keyboard shortcuts.
   *
   * @returns {void}
   */
  function bindEvents() {
    // Attach hover sound feedback to all interactive controls
    [
      btnClose,
      btnSaveClose,
      btnReset,
      btnForfeit,
      inputMaster,
      inputBgm,
      inputMute
    ].forEach(attachHoverSFX);

    if (btnClose) btnClose.addEventListener('click', () => hide());
    if (backdropEl) backdropEl.addEventListener('click', () => hide());
    if (btnSaveClose) btnSaveClose.addEventListener('click', handleSaveAndClose);
    if (btnReset) btnReset.addEventListener('click', handleReset);

    if (btnForfeit) {
      btnForfeit.addEventListener('click', handleForfeit);
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modalEl && !modalEl.classList.contains('hidden')) {
        hide();
      }
    });

    if (inputMaster) {
      inputMaster.addEventListener('input', (e) => {
        const val = Math.round(parseFloat(e.target.value) || 0);
        if (valMaster) valMaster.textContent = `${val}%`;
        state.masterVolume = val;
        updateGameData();
        getAudioEngine()?.setMasterVolume(val / 100);
        playSliderSFX('uiClick');
      });
    }

    if (inputBgm) {
      inputBgm.addEventListener('input', (e) => {
        const val = Math.round(parseFloat(e.target.value) || 0);
        if (valBgm) valBgm.textContent = `${val}%`;
        state.bgmVolume = val;
        updateGameData();
        const engine = getAudioEngine();
        if (engine) {
          if (typeof engine.setMusicVolume === 'function') {
            engine.setMusicVolume(val / 100);
          } else if (typeof engine.setBGMVolume === 'function') {
            engine.setBGMVolume(val / 100);
          }
        }
        playSliderSFX('uiClick');
      });
    }

    if (inputMute) {
      inputMute.addEventListener('change', (e) => {
        state.muteAll = e.target.checked;
        updateGameData();
        const engine = getAudioEngine();
        if (engine && typeof engine.getSettings === 'function') {
          const audioSettings = engine.getSettings();
          if (audioSettings.isMuted !== state.muteAll && typeof engine.toggleMute === 'function') {
            engine.toggleMute();
          }
        }
        playSFX(state.muteAll ? 'toggleOff' : 'toggleOn');
      });
    }
  }

  /* ==========================================================================
     SECTION 6: State Synchronization & Persistence
     ========================================================================== */

  /**
   * Synchronizes current local state settings with the SystemGameData store.
   *
   * @returns {void}
   */
  function updateGameData() {
    const sysData = getGameDataSystem();
    if (sysData && typeof sysData.updateSettingsData === 'function') {
      sysData.updateSettingsData(state);
    }
  }

  /**
   * Loads settings state from SystemGameData or localStorage, falling back to SystemAudio defaults or DEFAULT_SETTINGS.
   *
   * @returns {void}
   */
  function loadSettings() {
    const sysData = getGameDataSystem();

    if (sysData && typeof sysData.get === 'function') {
      sysData.loadSettings();
      state = sysData.get('settings_data');
    } else {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          state = {
            ...DEFAULT_SETTINGS,
            ...parsed,
            masterVolume: normalizeVolume(parsed.masterVolume, DEFAULT_SETTINGS.masterVolume),
            bgmVolume: normalizeVolume(parsed.bgmVolume, DEFAULT_SETTINGS.bgmVolume)
          };
        } else {
          const engine = getAudioEngine();
          if (engine && typeof engine.getSettings === 'function') {
            const audioSettings = engine.getSettings();
            state.masterVolume = normalizeVolume(audioSettings.masterVolume, DEFAULT_SETTINGS.masterVolume);
            state.bgmVolume = normalizeVolume(audioSettings.musicVolume ?? audioSettings.bgmVolume, DEFAULT_SETTINGS.bgmVolume);
            state.muteAll = Boolean(audioSettings.isMuted);
          }
        }
      } catch (err) {
        console.warn('[ModalSettings] Failed to read settings from localStorage:', err);
      }
    }
    syncFormWithState();
  }

  /**
   * Persists current state settings to SystemGameData store or localStorage.
   *
   * @returns {void}
   */
  function saveSettings() {
    const sysData = getGameDataSystem();
    if (sysData && typeof sysData.saveSettings === 'function') {
      sysData.updateSettingsData(state);
      sysData.saveSettings();
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        console.warn('[ModalSettings] Failed to save settings to localStorage:', err);
      }
    }
  }

  /**
   * Updates UI DOM control inputs and text value labels to reflect current internal state.
   *
   * @returns {void}
   */
  function syncFormWithState() {
    if (!inputMaster) return;

    const masterVal = Math.round(state.masterVolume);
    const bgmVal = Math.round(state.bgmVolume);

    inputMaster.value = masterVal;
    if (valMaster) valMaster.textContent = `${masterVal}%`;

    if (inputBgm) {
      inputBgm.value = bgmVal;
      if (valBgm) valBgm.textContent = `${bgmVal}%`;
    }

    if (inputMute) inputMute.checked = state.muteAll;
  }

  /**
   * Reads current values from UI DOM control inputs and updates internal state and GameData.
   *
   * @returns {void}
   */
  function syncStateFromForm() {
    if (inputMaster) state.masterVolume = Math.round(parseFloat(inputMaster.value) || 0);
    if (inputBgm) state.bgmVolume = Math.round(parseFloat(inputBgm.value) || 0);
    if (inputMute) state.muteAll = inputMute.checked;
    updateGameData();
  }

  /**
   * Converts percentage state settings (0-100) to float values (0.0-1.0) and applies them to the audio engine.
   *
   * @returns {void}
   */
  function applySettingsToEngine() {
    const engine = getAudioEngine();
    if (!engine) return;

    if (typeof engine.setMasterVolume === 'function') {
      engine.setMasterVolume(state.masterVolume / 100);
    }

    if (typeof engine.setMusicVolume === 'function') {
      engine.setMusicVolume(state.bgmVolume / 100);
    } else if (typeof engine.setBGMVolume === 'function') {
      engine.setBGMVolume(state.bgmVolume / 100);
    }

    if (typeof engine.getSettings === 'function' && typeof engine.toggleMute === 'function') {
      const audioSettings = engine.getSettings();
      if (audioSettings.isMuted !== state.muteAll) {
        engine.toggleMute();
      }
    }
  }

  /* ==========================================================================
     SECTION 7: Modal Visibility & Action Handlers
     ========================================================================== */

  /**
   * Event handler for the Save & Close button; triggers confirm SFX and closes the modal while preserving settings.
   *
   * @returns {void}
   */
  function handleSaveAndClose() {
    playSFX('confirm');
    hide(true);
  }

  /**
   * Resets settings state to defaults via SystemGameData or DEFAULT_SETTINGS, updates UI and audio engine.
   *
   * @returns {void}
   */
  function handleReset() {
    const sysData = getGameDataSystem();
    if (sysData && typeof sysData.reset === 'function') {
      sysData.reset('settings_data');
      state = sysData.get('settings_data');
    } else {
      state = { ...DEFAULT_SETTINGS };
      saveSettings();
    }

    syncFormWithState();
    applySettingsToEngine();

    playSFX('warning');
  }

  /**
   * Handles the forfeit action, playing warning SFX, hiding the modal, and executing the registered forfeit callback.
   *
   * @returns {void}
   */
  function handleForfeit() {
    const callback = forfeitCallback;
    playSFX('warning');
    hide(true);

    if (typeof callback === 'function') {
      callback();
    }
  }

  /**
   * Displays the settings modal, loads latest settings, handles forfeit button visibility, and traps focus.
   *
   * @param {Object} [options={}] - Display options.
   * @param {boolean} [options.showForfeit=false] - Whether to show the forfeit match button.
   * @param {Function} [options.onForfeit=null] - Callback function invoked if forfeit action is triggered.
   * @param {Function} [options.onClose=null] - Callback function invoked when modal is closed.
   * @param {Function} [options.onCancel=null] - Fallback callback function invoked when modal is closed.
   * @returns {void}
   */
  function show(options = {}) {
    if (!modalEl) cacheDOM();

    if (modalEl) {
      // Caches trigger element to restore focus on close
      previousActiveElement = document.activeElement;
      loadSettings();

      if (options && typeof options.onClose === 'function') {
        closeCallback = options.onClose;
      } else if (options && typeof options.onCancel === 'function') {
        closeCallback = options.onCancel;
      } else {
        closeCallback = null;
      }

      if (btnForfeit) {
        if (options && options.showForfeit) {
          btnForfeit.classList.remove('hidden');
          btnForfeit.removeAttribute('hidden');
          forfeitCallback = typeof options.onForfeit === 'function' ? options.onForfeit : null;
        } else {
          btnForfeit.classList.add('hidden');
          btnForfeit.setAttribute('hidden', '');
          forfeitCallback = null;
        }
      }

      modalEl.classList.remove('hidden');
      modalEl.removeAttribute('hidden');

      // Toggles inert attribute on main background containers for screen readers and focus trapping
      document.querySelectorAll('.initscreen-container, .menu-container').forEach(el => {
        el.setAttribute('inert', '');
      });

      if (btnClose) {
        btnClose.focus();
      }

      playSFX('tabSwitch');
    }
  }

  /**
   * Hides the settings modal, syncs form data to state, saves state, applies audio settings, restores prior focus, and triggers close callback.
   *
   * @param {boolean} [skipSound=false] - If true, suppresses playing the 'back' sound effect upon hiding.
   * @returns {void}
   */
  function hide(skipSound = false) {
    const savedCloseCallback = closeCallback;

    closeCallback = null;
    forfeitCallback = null;

    syncStateFromForm();
    saveSettings();
    applySettingsToEngine();

    if (modalEl) {
      modalEl.classList.add('hidden');
      modalEl.setAttribute('hidden', '');
    }

    // Removes inert attribute from background containers to restore screen reader access
    document.querySelectorAll('.initscreen-container, .menu-container').forEach(el => {
      el.removeAttribute('inert');
    });

    // Focus restoration to previousActiveElement
    if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
      previousActiveElement.focus();
    }

    if (!skipSound) {
      playSFX('back');
    }

    if (typeof savedCloseCallback === 'function') {
      savedCloseCallback();
    }
  }

  /* ==========================================================================
     SECTION 8: Module Lifecycle & Public Export
     ========================================================================== */

  /**
   * Initializes the ModalSettings module by caching DOM references, loading settings, binding events, and applying audio settings.
   *
   * @returns {void}
   */
  function init() {
    cacheDOM();
    if (!modalEl) return;

    loadSettings();
    bindEvents();
    applySettingsToEngine();
  }

  // Auto-initialize on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Public module exports
  return {
    init,
    show,
    open: show,
    close: hide,
    hide
  };
}));