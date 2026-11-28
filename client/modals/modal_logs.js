/**
 * @file modal_logs.js - Battle Database Logs Controller Module
 * @description Manages rendering, lifecycle, focus trapping, sound effects, 
 * and accessibility for the battle database log overlay system.
 */

/* ==========================================================================
   SECTION 1: Module Boilerplate & UMD Header
   ========================================================================== */
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.ModalLogs = exports;
  } else {
    root.ModalLogs = exports;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* ==========================================================================
     SECTION 2: Helper Functions & Context Resolution
     ========================================================================== */

  /**
   * Safely resolves the SystemGameData instance across global contexts.
   * Checks root, window, and globalThis scope.
   *
   * @returns {Object|null} SystemGameData instance or null if not available.
   */
  function getGameData() {
    if (root && root.SystemGameData) return root.SystemGameData;
    if (typeof window !== 'undefined' && window.SystemGameData) return window.SystemGameData;
    if (typeof globalThis !== 'undefined' && globalThis.SystemGameData) return globalThis.SystemGameData;
    return null;
  }

  /**
   * Retrieves current battle logs from SystemGameData, or returns a fallback entry if empty/missing.
   *
   * @returns {Array<string>} Array of battle log messages.
   */
  function getLogs() {
    const sysData = getGameData();
    let logs = null;

    if (sysData) {
      if (typeof sysData.getBattleLogs === 'function') {
        logs = sysData.getBattleLogs();
      } else if (typeof sysData.get === 'function') {
        const battleData = sysData.get('battle_data');
        if (battleData && Array.isArray(battleData.battle_logs)) {
          logs = battleData.battle_logs;
        } else if (battleData && Array.isArray(battleData.logs)) {
          logs = battleData.logs;
        }
      }

      if (!logs && sysData.rawState && sysData.rawState.battle_data) {
        logs = sysData.rawState.battle_data.battle_logs || sysData.rawState.battle_data.logs;
      }
    }

    if (Array.isArray(logs) && logs.length > 0) {
      return logs;
    }

    return ['[System] No battle logs recorded.'];
  }

  /* ==========================================================================
     SECTION 3: Private State & Cache References
     ========================================================================== */

  /** @type {HTMLElement|null} Main modal overlay container element */
  let modalEl = null;

  /** @type {HTMLElement|null} Semi-transparent backdrop element for closing modal on click */
  let backdropEl = null;

  /** @type {HTMLElement|null} Primary close button element inside modal */
  let closeBtnEl = null;

  /** @type {HTMLElement|null} Unordered list container for rendering log entries */
  let logListEl = null;

  /** @type {HTMLElement|null} Previously focused DOM element stored prior to modal opening */
  let previousActiveElement = null;

  /** @type {Function|null} Callback function to execute when modal closes */
  let closeCallback = null;

  /* ==========================================================================
     SECTION 4: Audio & Utility Helpers
     ========================================================================== */

  /**
   * Triggers a sound effect safely via the global SystemAudio engine if available.
   *
   * @param {string} sfxKey - The sound effect key identifier ('confirm', 'back', 'hover', 'click').
   * @returns {void}
   */
  function playSFX(sfxKey) {
    const audio = root.SystemAudio || (typeof window !== 'undefined' ? window.SystemAudio : null);
    if (audio && typeof audio.playSFX === 'function') {
      audio.playSFX(sfxKey);
    }
  }

  /* ==========================================================================
     SECTION 5: DOM & Rendering Operations
     ========================================================================== */

  /**
   * Queries and caches key DOM elements required by the module lifecycle.
   *
   * @returns {void}
   */
  function cacheDOM() {
    modalEl = document.getElementById('log-modal-overlay') || document.getElementById('battle-log-modal');
    backdropEl = document.getElementById('log-modal-backdrop');
    closeBtnEl = document.getElementById('btn-close-log-modal');
    logListEl = document.getElementById('log-list');
  }

  /**
   * Efficiently populates the log list element using a DocumentFragment to minimize reflows.
   *
   * @param {Array<string>} logsArray - Array of string messages to be formatted and rendered.
   * @returns {void}
   */
  function renderLogs(logsArray) {
    if (!logListEl) return;

    // Utilize a DocumentFragment to perform batch DOM insertions and optimize rendering performance
    const fragment = document.createDocumentFragment();
    
    logsArray.forEach((text) => {
      const li = document.createElement('li');
      li.className = 'log-item';
      
      const code = document.createElement('code');
      code.textContent = text;
      
      li.appendChild(code);
      fragment.appendChild(li);
    });

    // Clear existing contents before appending new fragment batch
    logListEl.innerHTML = '';
    logListEl.appendChild(fragment);
  }

  /* ==========================================================================
     SECTION 6: Focus Management & Accessibility Controls
     ========================================================================== */

  /**
   * Captures the element currently holding focus prior to modal activation.
   *
   * @returns {void}
   */
  function captureActiveElement() {
    previousActiveElement = document.activeElement;
  }

  /**
   * Restores keyboard focus back to the element that originally triggered the modal.
   *
   * @returns {void}
   */
  function restoreActiveElement() {
    if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
      previousActiveElement.focus();
    }
  }

  /**
   * Shifts focus inside the modal overlay upon opening.
   * Targets the close button if present, or falls back to focusing the modal container directly.
   *
   * @returns {void}
   */
  function setInitialModalFocus() {
    if (closeBtnEl) {
      closeBtnEl.focus();
    } else if (modalEl) {
      modalEl.setAttribute('tabindex', '-1');
      modalEl.focus();
    }
  }

  /**
   * Applies the `inert` attribute to background stage elements to block interactivity and tab navigation.
   *
   * @returns {void}
   */
  function disableBackgroundInteractivity() {
    const activeContainers = document.querySelectorAll(
      '.battle-stage1-container, .battle-stage2-container, .menu-container'
    );
    activeContainers.forEach(container => container.setAttribute('inert', ''));
  }

  /**
   * Removes the `inert` attribute from all background elements when modal closes.
   *
   * @returns {void}
   */
  function enableBackgroundInteractivity() {
    const inertElements = document.querySelectorAll('[inert]');
    inertElements.forEach(el => el.removeAttribute('inert'));
  }

  /* ==========================================================================
     SECTION 7: Event Delegation & Event Listeners
     ========================================================================== */

  /**
   * Keyboard event handler for modal escape shortcut.
   *
   * @param {KeyboardEvent} e - DOM KeyboardEvent object.
   * @returns {void}
   */
  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      close();
    }
  }

  /**
   * Binds document keyboard event listeners.
   *
   * @returns {void}
   */
  function bindKeyEvents() {
    document.addEventListener('keydown', handleKeyDown);
  }

  /**
   * Unbinds document keyboard event listeners.
   *
   * @returns {void}
   */
  function unbindKeyEvents() {
    document.removeEventListener('keydown', handleKeyDown);
  }

  /**
   * Attaches event listeners for close controls, backdrop, and log list event delegation.
   *
   * @returns {void}
   */
  function setupEventListeners() {
    // Close button click and mouse hover audio interaction
    if (closeBtnEl) {
      closeBtnEl.addEventListener('click', close);
      closeBtnEl.addEventListener('mouseenter', () => playSFX('hover'));
    }

    // Backdrop click interaction
    if (backdropEl) {
      backdropEl.addEventListener('click', close);
    }

    // Interactive Log Items (Hover & Click delegation)
    if (logListEl) {
      // Event delegation target check for log item mouseover sound
      logListEl.addEventListener('mouseover', (e) => {
        const item = e.target.closest('.log-item');
        if (item && !item.dataset.hovered) {
          item.dataset.hovered = 'true';
          playSFX('hover');
        }
      });

      // Clear hover state on mouseout
      logListEl.addEventListener('mouseout', (e) => {
        const item = e.target.closest('.log-item');
        if (item) {
          delete item.dataset.hovered;
        }
      });

      // Event delegation target check for log item click sound
      logListEl.addEventListener('click', (e) => {
        const item = e.target.closest('.log-item');
        if (item) {
          playSFX('click');
        }
      });
    }
  }

  /* ==========================================================================
     SECTION 8: Modal Lifecycle Management
     ========================================================================== */

  /**
   * Opens the Battle Database Logs modal overlay.
   * Supports both configuration options objects and legacy log array parameters.
   *
   * @param {Array<string>|Object} [input] - Options object ({ onClose, logs|customLogs }) or custom logs array.
   * @returns {void}
   */
  function open(input) {
    if (!modalEl) cacheDOM();
    if (!modalEl) return;

    let logsToRender;

    if (input && typeof input === 'object' && !Array.isArray(input)) {
      if (typeof input.onClose === 'function') {
        closeCallback = input.onClose;
      } else {
        closeCallback = null;
      }

      if (Array.isArray(input.customLogs)) {
        logsToRender = input.customLogs;
      } else if (Array.isArray(input.logs)) {
        logsToRender = input.logs;
      } else {
        logsToRender = getLogs();
      }
    } else if (Array.isArray(input)) {
      closeCallback = null;
      logsToRender = input;
    } else {
      closeCallback = null;
      logsToRender = getLogs();
    }

    // Sound FX: Modal open chime
    playSFX('confirm');

    // 1. Save reference to trigger element (Stage 1 or Stage 2 LOGS button)
    captureActiveElement();

    // 2. Render battle logs data
    renderLogs(logsToRender);

    // 3. Display overlay and sync ARIA states
    modalEl.classList.remove('hidden');
    modalEl.removeAttribute('hidden');
    modalEl.setAttribute('aria-hidden', 'false');

    // 4. Disable interactivity on background stage containers dynamically
    disableBackgroundInteractivity();

    // 5. Shift keyboard focus into modal
    setInitialModalFocus();

    // 6. Bind ESC key handler
    bindKeyEvents();
  }

  /**
   * Closes the Battle Database Logs modal overlay.
   * Handles audio triggers, background interactivity restoration, event unbinding,
   * focus restoration, and execution of registered onClose callbacks.
   *
   * @returns {void}
   */
  function close() {
    if (!modalEl) return;
    if (modalEl.classList.contains('hidden') || modalEl.getAttribute('aria-hidden') === 'true') return;

    // Sound FX: Modal close tone
    playSFX('back');

    // 1. Hide overlay and sync ARIA states
    modalEl.classList.add('hidden');
    modalEl.setAttribute('hidden', '');
    modalEl.setAttribute('aria-hidden', 'true');

    // 2. Execute onClose callback if registered (reset callback to prevent duplicate calls)
    if (typeof closeCallback === 'function') {
      const cb = closeCallback;
      closeCallback = null;
      cb();
    }

    // 3. Re-enable interactivity on background stage containers
    enableBackgroundInteractivity();

    // 4. Remove keyboard shortcut bindings
    unbindKeyEvents();

    // 5. Restore focus back to the opening trigger button
    restoreActiveElement();
  }

  /**
   * Initializes the Modal Logs module by caching DOM references and registering event listeners.
   *
   * @returns {void}
   */
  function init() {
    cacheDOM();
    if (!modalEl) return;

    setupEventListeners();
  }

  // Automatic initialization when the DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* ==========================================================================
     SECTION 9: Public API Export Definition
     ========================================================================== */

  /**
   * Deprecated: Returns current battle logs array from SystemGameData.
   * Maintained as an alias to getLogs() for backward compatibility.
   *
   * @returns {Array<string>} Array of battle log messages.
   */
  function getMockData() {
    return getLogs();
  }

  return {
    init: init,
    open: open,
    close: close,
    getLogs: getLogs,
    getMockData: getMockData
  };
}));