/**
 * page_01_initscreen.js - Init Screen & Preloader Controller Scene
 *
 * Handles preloader progress bar tracking, DOM initialization, asset registration,
 * centralized game data loading, audio initialization, sound effect interaction bindings,
 * and transition to the core gameplay stage.
 */

/**
 * ============================================================================
 * Module Definition & Environment Exports
 * ============================================================================
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], function () { return factory(root); });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.PageInitscreen = factory(root);
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {

  /**
   * Array of DOM query selectors for interactive elements requiring audio SFX bindings.
   * @type {string[]}
   */
  const INTERACTIVE_SELECTORS = [
    'button',
    'a',
    '[role="button"]',
    '.initscreen-title',
    '.initscreen-subtitle',
    '.loading-track-wrapper',
    '.loading-status-text',
    '.initscreen-content'
  ];

  /**
   * Internal module resolver helper to retrieve global system instances safely
   * across browser, window, worker, node, and globalThis contexts.
   *
   * @param {string} moduleName - Name of the global system module (e.g., 'SystemAudio').
   * @returns {Object|null} The resolved global module instance or null if unavailable.
   */
  function getGlobalModule(moduleName) {
    if (root && root[moduleName]) {
      return root[moduleName];
    }
    if (typeof window !== 'undefined' && window[moduleName]) {
      return window[moduleName];
    }
    if (typeof globalThis !== 'undefined' && globalThis[moduleName]) {
      return globalThis[moduleName];
    }
    if (moduleName === 'SystemAI') {
      try {
        if (typeof SystemAI !== 'undefined') {
          return SystemAI;
        }
      } catch (err) {
        // SystemAI is not in scope
      }
    }
    return null;
  }

  const PageInitscreen = {

    /**
     * ============================================================================
     * State & Configuration Schema
     * ============================================================================
     */

    /**
     * Cached DOM element references for the Init Screen scene.
     * @type {Object}
     * @property {HTMLElement|null} page - Main page container (#initscreen-page).
     * @property {HTMLElement|null} loadingBar - Preloader progress bar fill element (#loading-bar).
     * @property {HTMLElement|null} loadingText - Preloader status text element (#loading-text).
     * @property {HTMLElement|null} title - Scene title element (.initscreen-title).
     * @property {HTMLElement|null} subtitle - Scene subtitle element (.initscreen-subtitle).
     * @property {HTMLElement|null} trackWrapper - Track wrapper element (.loading-track-wrapper).
     */
    elements: {
      page: null,
      loadingBar: null,
      loadingText: null,
      title: null,
      subtitle: null,
      trackWrapper: null
    },

    /**
     * Scene execution state properties.
     * @type {Object}
     * @property {number} progress - Current preloader percentage (0 to 100).
     * @property {boolean} isLoaded - Flag indicating if preloader execution has completed.
     * @property {Function|null} onCompleteCallback - Callback function triggered after preloader finishes.
     * @property {boolean} audioBound - Flag indicating if UI audio event listeners are attached.
     */
    state: {
      progress: 0,
      isLoaded: false,
      onCompleteCallback: null,
      audioBound: false
    },

    /**
     * ============================================================================
     * DOM & Element Initialization
     * ============================================================================
     */

    /**
     * Binds DOM elements required for the Init Screen scene and attaches sound effect handlers.
     * @returns {void}
     */
    initElements() {
      this.elements.page = document.getElementById('initscreen-page');
      this.elements.loadingBar = document.getElementById('loading-bar');
      this.elements.loadingText = document.getElementById('loading-text');

      if (this.elements.page) {
        this.elements.title = this.elements.page.querySelector('.initscreen-title');
        this.elements.subtitle = this.elements.page.querySelector('.initscreen-subtitle');
        this.elements.trackWrapper = this.elements.page.querySelector('.loading-track-wrapper');
      }

      this.bindAudioInteractions();
    },

    /**
     * ============================================================================
     * Audio System Integration
     * ============================================================================
     */

    /**
     * Safely triggers sound effects through SystemAudio.
     * @param {string} sfxKey - SFX sound identifier (e.g., 'hover', 'click', 'confirm', 'tabSwitch').
     * @param {Object} [options] - Optional playback parameters.
     * @returns {void}
     */
    playAudio(sfxKey, options) {
      const audioSys = getGlobalModule('SystemAudio');

      if (audioSys && typeof audioSys.playSFX === 'function') {
        try {
          audioSys.playSFX(sfxKey, options);
        } catch (err) {
          console.warn('[PageInitscreen] Audio play error:', err);
        }
      }
    },

    /**
     * Attaches audio interaction event listeners to HTML elements on the Init Screen.
     * @returns {void}
     */
    bindAudioInteractions() {
      if (this.state.audioBound || !this.elements.page) return;

      const interactiveSelectors = INTERACTIVE_SELECTORS.join(',');
      const targets = this.elements.page.querySelectorAll(interactiveSelectors);

      targets.forEach((element) => {
        // Hover Audio SFX
        element.addEventListener('mouseenter', () => {
          this.playAudio('hover');
        });

        // Click / Touch Action SFX
        element.addEventListener('click', () => {
          this.playAudio('click');
        });
      });

      // Background Page Container Click Audio
      this.elements.page.addEventListener('click', (evt) => {
        if (evt.target === this.elements.page) {
          this.playAudio('click');
        }
      });

      this.state.audioBound = true;
    },

    /**
     * ============================================================================
     * Preloader Execution & Step Processor
     * ============================================================================
     */

    /**
     * Updates the loading bar percentage and status label.
     * @param {number} percent - Value between 0 and 100.
     * @param {string} [customMessage] - Optional custom status text.
     * @returns {void}
     */
    setProgress(percent, customMessage) {
      this.state.progress = Math.min(100, Math.max(0, percent));

      if (this.elements.loadingBar) {
        this.elements.loadingBar.style.width = `${this.state.progress}%`;
      }

      if (this.elements.loadingText) {
        const message = customMessage || `Loading assets... ${Math.round(this.state.progress)}%`;
        this.elements.loadingText.textContent = message;
      }
    },

    /**
     * Runs preloader routines (modules, core libraries, audio, unit registrations).
     * @param {Function} [onComplete] - Callback executed upon completion.
     * @returns {void}
     */
    startLoading(onComplete) {
      this.initElements();
      this.state.onCompleteCallback = onComplete;
      this.setProgress(0, "Initializing core engine...");

      const tasks = [
        { 
          progress: 20, 
          message: "Loading centralized game state & settings...",
          action: () => {
            const sysGameData = getGlobalModule('SystemGameData');
            if (sysGameData && typeof sysGameData.loadSettings === 'function') {
              sysGameData.loadSettings();
            }
          }
        },
        { 
          progress: 40, 
          message: "Registering unit modules...",
          action: () => {
            const sysUnits = getGlobalModule('SystemUnits');
            if (sysUnits && typeof sysUnits.init === 'function') {
              sysUnits.init();
            }
          }
        },
        { 
          progress: 65, 
          message: "Setting up tactical AI engine...",
          action: () => {
            const sysAI = getGlobalModule('SystemAI');
            if (sysAI && typeof sysAI.init === 'function') {
              sysAI.init();
            } else {
              console.warn("[InitScreen] SystemAI module not found or failed to load.");
            }
          }
        },
        { 
          progress: 85, 
          message: "Initializing audio & particle systems...",
          action: () => {
            const sysAudio = getGlobalModule('SystemAudio');
            if (sysAudio) {
              if (typeof sysAudio.init === 'function') sysAudio.init();
              if (typeof sysAudio.syncWithGameData === 'function') sysAudio.syncWithGameData();
            }
          }
        },
        { progress: 100, message: "Ready!" }
      ];

      let currentTask = 0;

      const step = () => {
        if (currentTask < tasks.length) {
          const task = tasks[currentTask];
          if (typeof task.action === 'function') {
            try {
              task.action();
            } catch (err) {
              console.warn('[InitScreen] Task execution warning:', err);
            }
          }
          this.setProgress(task.progress, task.message);

          // Audio feedback for loading milestones
          if (task.progress === 100) {
            this.playAudio('confirm');
          } else if (task.progress > 0) {
            this.playAudio('tabSwitch');
          }

          currentTask++;
          setTimeout(step, 180 + Math.random() * 120);
        } else {
          this.state.isLoaded = true;
          setTimeout(() => this.complete(), 300);
        }
      };

      step();
    },

    /**
     * ============================================================================
     * Lifecycle Management
     * ============================================================================
     */

    /**
     * Fades out the init screen and hands off execution to the next game stage.
     * @returns {void}
     */
    complete() {
      if (this.elements.page) {
        this.elements.page.classList.add('hidden');
        this.elements.page.style.display = 'none';
      }

      if (typeof this.state.onCompleteCallback === 'function') {
        this.state.onCompleteCallback();
      }
    },

    /**
     * Resets the init screen to initial state for replay/re-entry.
     * @returns {void}
     */
    reset() {
      this.state.progress = 0;
      this.state.isLoaded = false;
      if (this.elements.page) {
        this.elements.page.classList.remove('hidden');
        this.elements.page.style.display = 'flex';
      }
      this.setProgress(0, "Loading assets... 0%");
    }
  };

  return PageInitscreen;
}));