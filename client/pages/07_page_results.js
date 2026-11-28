/**
 * @file 07_page_results.js - Results Page Controller Module
 * Manages rendering, sound triggers, DOM event handling, and lifecycle states for the match results UI.
 */

// =============================================================================
// SECTION 1: MODULE DEFINITION & EXPORTS (UMD Wrapper)
// =============================================================================

(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.PageResults = exports;
  } else {
    root.PageResults = exports;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // =============================================================================
  // SECTION 2: DEFAULT CONSTANTS & MOCK DATA
  // =============================================================================

  /**
   * Default mock data structure used as fallback state for rendering match results.
   * @type {{outcome: string, flavorText: string, statusTheme: string, stats: Array<{label: string, value: string, color?: string}>}}
   */
  const MOCK_RESULTS_DATA = {
    // Outcome & Header State
    outcome: "DEFEAT!",
    flavorText: "YOUR ARMY WAS OVERWHELMED.",
    statusTheme: "defeat", // 'defeat' triggers red styling; 'victory' triggers gold/green

    // Summary Card Metrics
    stats: [
      {
        label: "Rounds Played:",
        value: "6"
      },
      {
        label: "Final Health:",
        value: "♥ 0/5",
        color: "#2ecc71" // Mint/cyan accent color for health
      }
    ]
  };

  // =============================================================================
  // SECTION 3: PRIVATE MODULE STATE & DOM CACHE
  // =============================================================================

  /** @type {HTMLElement|null} Main container element for the results page */
  let pageEl = null;

  /** @type {HTMLElement|null} Title heading element displaying outcome text */
  let titleEl = null;

  /** @type {HTMLElement|null} Paragraph element displaying flavor/narrative text */
  let flavorEl = null;

  /** @type {HTMLElement|null} Container list element hosting stat row entries */
  let statsListEl = null;

  /** @type {HTMLButtonElement|HTMLElement|null} Button element to return to the main menu */
  let btnBackMenu = null;

  /** @type {boolean} Flag tracking whether the controller module has completed initialization */
  let isInitialized = false;

  // =============================================================================
  // SECTION 4: AUDIO UTILITIES
  // =============================================================================

  /**
   * Helper utility to safely trigger sound effects via SystemAudio.
   * Checks for both `playSFX` and `playSfx` method names for maximum compatibility.
   *
   * @param {string} sfxKey - Identifier of the sound effect to play ('hover', 'back', 'victory', 'defeat')
   * @param {Object} [options] - Optional playback parameters (e.g., volume, pitch)
   * @returns {void}
   */
  function playSound(sfxKey, options) {
    // Resolve SystemAudio instance from root parameter or global window context
    const audio = root.SystemAudio || (typeof window !== 'undefined' ? window.SystemAudio : null);
    if (audio) {
      // Execute available method signature with safety check
      if (typeof audio.playSFX === 'function') {
        audio.playSFX(sfxKey, options);
      } else if (typeof audio.playSfx === 'function') {
        audio.playSfx(sfxKey, options);
      }
    }
  }

  // =============================================================================
  // SECTION 5: DOM MANAGEMENT & EVENT HANDLERS
  // =============================================================================

  /**
   * Queries and caches DOM element references required by the results page.
   * @returns {void}
   */
  function cacheDOM() {
    pageEl = document.getElementById('results-page');
    titleEl = document.getElementById('results-outcome-title');
    flavorEl = document.getElementById('results-flavor-text');
    statsListEl = document.getElementById('results-stats-list');
    btnBackMenu = document.getElementById('btn-results-back-menu');
  }

  /**
   * Binds user event listeners to cached interactive DOM elements.
   * @returns {void}
   */
  function bindEvents() {
    if (btnBackMenu) {
      btnBackMenu.addEventListener('mouseenter', onButtonHover);
      btnBackMenu.addEventListener('click', onBackToMenuClicked);
    }
  }

  /**
   * Event handler for button hover interaction; triggers audio feedback.
   * @returns {void}
   */
  function onButtonHover() {
    playSound('hover');
  }

  /**
   * Event handler for "BACK TO MENU" button click.
   * Plays audio feedback, hides results page, and reveals the main menu view.
   * @returns {void}
   */
  function onBackToMenuClicked() {
    // Play navigation back audio feedback
    playSound('back');

    // Hide the current results page
    hide();

    // Query and display the main menu page container
    const menuPage = document.getElementById('menu-page');
    if (menuPage) {
      menuPage.classList.remove('hidden');
      menuPage.style.display = 'flex';
    }
  }

  // =============================================================================
  // SECTION 6: CORE RENDER ENGINE
  // =============================================================================

  /**
   * Dynamic Rendering Engine: Populates the DOM nodes from a given state data object.
   *
   * @param {Object} [state=MOCK_RESULTS_DATA] - Results state data object
   * @param {string} [state.outcome] - Primary outcome header text
   * @param {string} [state.flavorText] - Narrative description text
   * @param {string} [state.statusTheme] - Theme modifier class name ('victory' or 'defeat')
   * @param {Array<{label: string, value: string, color?: string}>} [state.stats] - Metric objects array
   * @returns {void}
   */
  function render(state = MOCK_RESULTS_DATA) {
    // Ensure DOM cache is initialized before manipulation
    if (!pageEl) cacheDOM();
    if (!pageEl) return;

    // 1. Render Outcome Title & Apply Theme Class
    if (titleEl) {
      titleEl.textContent = state.outcome || "BATTLE OVER";
      titleEl.className = 'results-title';
      if (state.statusTheme) {
        titleEl.classList.add(state.statusTheme);
      }
    }

    // 2. Render Flavor Subtext
    if (flavorEl) {
      flavorEl.textContent = state.flavorText || "";
    }

    // 3. Render Metric Data Rows
    if (statsListEl && Array.isArray(state.stats)) {
      statsListEl.innerHTML = ''; // Clear prior stat nodes before generating new elements

      state.stats.forEach(function (stat) {
        // Construct row container
        const rowDiv = document.createElement('div');
        rowDiv.className = 'stat-row';

        // Construct label element
        const labelSpan = document.createElement('span');
        labelSpan.className = 'stat-label';
        labelSpan.textContent = stat.label;

        // Construct value element with optional inline color style override
        const valueSpan = document.createElement('span');
        valueSpan.className = 'stat-value';
        valueSpan.textContent = stat.value;
        if (stat.color) {
          valueSpan.style.color = stat.color;
        }

        // Assemble row structure and append to container list
        rowDiv.appendChild(labelSpan);
        rowDiv.appendChild(valueSpan);
        statsListEl.appendChild(rowDiv);
      });
    }
  }

  // =============================================================================
  // SECTION 7: LIFECYCLE CONTROLLERS
  // =============================================================================

  /**
   * Initializes the controller module by caching DOM references, attaching listeners, and rendering initial state.
   * Safe to invoke multiple times due to `isInitialized` guard check.
   * @returns {void}
   */
  function init() {
    if (isInitialized) return;
    cacheDOM();
    if (!pageEl) return;

    bindEvents();
    render(MOCK_RESULTS_DATA);
    isInitialized = true;
  }

  /**
   * Displays the Results Page, renders provided state (or default mock data), and triggers outcome audio.
   *
   * @param {Object} [customData] - Optional match results payload to override default state
   * @returns {void}
   */
  function show(customData) {
    // Perform lazy initialization if show is invoked before explicit init call
    if (!isInitialized) init();

    const data = customData || MOCK_RESULTS_DATA;

    // Render page UI using supplied data payload or fallback mock data
    render(data);

    // Update visibility class and flexbox layout display
    if (pageEl) {
      pageEl.classList.remove('hidden');
      pageEl.style.display = 'flex';
    }

    // Hydrate match history units and log serialized match history to console via SystemHistory
    const sysHistory = root.SystemHistory ||
      (typeof window !== 'undefined' ? window.SystemHistory : (typeof globalThis !== 'undefined' ? globalThis.SystemHistory : null));
    if (sysHistory && typeof sysHistory.logHydratedMatchHistory === 'function') {
      sysHistory.logHydratedMatchHistory();
    }

    // Evaluate outcome state to select appropriate audio fanfare ('victory' vs 'defeat')
    const isVictory = data.statusTheme === 'victory' || 
                      (data.outcome && data.outcome.toLowerCase().includes('victory'));
    if (isVictory) {
      playSound('victory');
    } else {
      playSound('defeat');
    }
  }

  /**
   * Hides the Results Page by appending the 'hidden' CSS class and applying `display: none`.
   * @returns {void}
   */
  function hide() {
    if (pageEl) {
      pageEl.classList.add('hidden');
      pageEl.style.display = 'none';
    }
  }

  // =============================================================================
  // SECTION 8: PUBLIC API EXPORT
  // =============================================================================

  /**
   * Public interface exposed by the PageResults module
   * @type {{init: Function, show: Function, hide: Function, render: Function, MOCK_RESULTS_DATA: Object}}
   */
  return {
    init: init,
    show: show,
    hide: hide,
    render: render,
    MOCK_RESULTS_DATA: MOCK_RESULTS_DATA
  };
}));