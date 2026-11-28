/**
 * 02_page_menu.js - Main Menu Page Controller
 *
 * Handles menu button interactions, page navigation dispatches,
 * audio feedback triggers (hover & click sound effects), and lifecycle management for Page 02.
 */

/* ========================================================================== */
/* 1. MODULE DEFINITION & UMD WRAPPER                                         */
/* ========================================================================== */

(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.PageMenu = exports;
  } else {
    root.PageMenu = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  /* ========================================================================== */
  /* 2. CONSTANTS & CONFIGURATION                                               */
  /* ========================================================================== */

  /**
   * Frozen application constants including DOM element IDs, SFX keys, CSS classes, and events.
   * @type {Readonly<Object>}
   */
  const CONFIG = Object.freeze({
    ELEMENT_IDS: {
      MENU_PAGE: 'menu-page',
      INITSCREEN_PAGE: 'initscreen-page',
      BTN_PLAY: 'btn-play',
      BTN_LOADOUT: 'btn-loadout',
      BTN_HOW_TO_PLAY: 'btn-how-to-play',
      BTN_WIKI: 'btn-wiki',
      BTN_SETTINGS: 'btn-settings'
    },
    SFX: {
      HOVER: 'hover',
      CONFIRM: 'confirm',
      UI_CLICK: 'uiClick'
    },
    CLASSES: {
      ACTIVE: 'active',
      HIDDEN: 'hidden'
    },
    EVENTS: {
      MENU_NAVIGATE: 'menu:navigate',
      TUTORIAL_START: 'tutorial:start'
    },
    DISPLAY: {
      FLEX: 'flex',
      NONE: 'none'
    },
    PAGES: {
      WIKI: 'wiki',
      SETTINGS: 'settings'
    }
  });

  /* ========================================================================== */
  /* 3. INTERNAL STATE MANAGEMENT                                              */
  /* ========================================================================== */

  /**
   * Centralized internal module state.
   * @type {{ isInitialized: boolean, isVisible: boolean }}
   */
  const state = {
    isInitialized: false,
    isVisible: false
  };

  /* ========================================================================== */
  /* 4. DOM ELEMENT CACHE                                                       */
  /* ========================================================================== */

  /**
   * Cached DOM element references.
   * @type {{
   *   menuContainer: HTMLElement|null,
   *   btnPlay: HTMLElement|null,
   *   btnLoadout: HTMLElement|null,
   *   howToPlayBtn: HTMLElement|null,
   *   btnWiki: HTMLElement|null,
   *   btnSettings: HTMLElement|null,
   *   menuButtons: HTMLElement[]
   * }}
   */
  const elements = {
    menuContainer: null,
    btnPlay: null,
    btnLoadout: null,
    howToPlayBtn: null,
    btnWiki: null,
    btnSettings: null,
    menuButtons: []
  };

  /* ========================================================================== */
  /* 5. AUDIO UTILITIES                                                         */
  /* ========================================================================== */

  /**
   * Helper to safely trigger audio effects via SystemAudio.
   * @param {string} soundName - Key of the SFX to trigger ('hover', 'confirm', 'uiClick', etc.)
   * @param {Object} [options] - Additional parameters for pitch, volume, or spatial position
   * @returns {void}
   */
  function playSound(soundName, options) {
    if (typeof window !== 'undefined' && typeof window.SystemAudio?.playSFX === 'function') {
      window.SystemAudio.playSFX(soundName, options);
    }
  }

  /* ========================================================================== */
  /* 6. NAVIGATION ENGINE & DISPATCHERS                                        */
  /* ========================================================================== */

  /**
   * Dispatches page change events to the central game state engine.
   * @param {string} pageId - Target page identifier to switch to
   * @returns {void}
   */
  function navigateTo(pageId) {
    playSound(CONFIG.SFX.UI_CLICK);

    // Trigger state change through Gameplay controller or custom DOM event
    if (typeof root?.Gameplay?.switchPage === 'function') {
      root.Gameplay.switchPage(pageId);
    } else {
      const event = new CustomEvent(CONFIG.EVENTS.MENU_NAVIGATE, {
        detail: { targetPage: pageId }
      });
      document.dispatchEvent(event);
    }
  }

  /* ========================================================================== */
  /* 7. EVENT HANDLERS & LISTENERS                                             */
  /* ========================================================================== */

  /**
   * Audio handler for mouse hover events.
   * @param {MouseEvent} [e] - Mouse enter event
   * @returns {void}
   */
  function onButtonHover(e) {
    playSound(CONFIG.SFX.HOVER);
  }

  /**
   * Click handler for the Play button.
   * @param {MouseEvent} e - Click event object
   * @returns {void}
   */
  function onPlayClicked(e) {
    e.preventDefault();
    playSound(CONFIG.SFX.CONFIRM); // Plays bright ascending triad fanfare for primary start action
    if (typeof window !== 'undefined' && window.PagePlay) {
      window.PagePlay.show();
    }
  }

  /**
   * Click handler for the Loadout button.
   * @param {MouseEvent} e - Click event object
   * @returns {void}
   */
  function onLoadoutClicked(e) {
    e.preventDefault();
    playSound(CONFIG.SFX.UI_CLICK);

    if (typeof window !== 'undefined' && typeof window.PageLoadout?.show === 'function') {
      window.PageLoadout.show();
    } else if (typeof root?.PageLoadout?.show === 'function') {
      root.PageLoadout.show();
    }
  }

  /**
   * Click handler for the How to Play button (opt-in tutorial trigger).
   * @param {MouseEvent} e - Click event object
   * @returns {void}
   */
  function onHowToPlayClicked(e) {
    e.preventDefault();
    playSound(CONFIG.SFX.CONFIRM);

    const tutorialApi = (typeof ModalTutorial !== 'undefined')
      ? ModalTutorial
      : (typeof window !== 'undefined' && window.ModalTutorial)
        ? window.ModalTutorial
        : (typeof root !== 'undefined' && root.ModalTutorial ? root.ModalTutorial : null);

    if (tutorialApi && typeof tutorialApi.start === 'function') {
      tutorialApi.start();
    } else {
      document.dispatchEvent(new CustomEvent(CONFIG.EVENTS.TUTORIAL_START));
    }
  }

  /**
   * Click handler for the Wiki button.
   * @param {MouseEvent} e - Click event object
   * @returns {void}
   */
  function onWikiClicked(e) {
    e.preventDefault();
    playSound(CONFIG.SFX.UI_CLICK);

    if (typeof root?.ModalWiki?.open === 'function') {
      root.ModalWiki.open();
    } else {
      navigateTo(CONFIG.PAGES.WIKI);
    }
  }

  /**
   * Click handler for the Settings button.
   * @param {MouseEvent} e - Click event object
   * @returns {void}
   */
  function onSettingsClicked(e) {
    e.preventDefault();
    playSound(CONFIG.SFX.UI_CLICK);

    if (typeof root?.ModalSettings?.show === 'function') {
      root.ModalSettings.show();
    } else if (typeof root?.ModalSettings?.open === 'function') {
      root.ModalSettings.open();
    } else {
      navigateTo(CONFIG.PAGES.SETTINGS);
    }
  }

  /**
   * Attach event listeners to all menu components.
   * @returns {void}
   */
  function bindEvents() {
    elements.menuButtons = [
      elements.btnPlay,
      elements.btnLoadout,
      elements.howToPlayBtn,
      elements.btnWiki,
      elements.btnSettings
    ].filter(Boolean);

    // Attach hover SFX listeners to all menu buttons
    elements.menuButtons.forEach(btn => {
      btn.addEventListener('mouseenter', onButtonHover);
    });

    // Attach click handlers
    if (elements.btnPlay) elements.btnPlay.addEventListener('click', onPlayClicked);
    if (elements.btnLoadout) elements.btnLoadout.addEventListener('click', onLoadoutClicked);
    if (elements.howToPlayBtn) elements.howToPlayBtn.addEventListener('click', onHowToPlayClicked);
    if (elements.btnWiki) elements.btnWiki.addEventListener('click', onWikiClicked);
    if (elements.btnSettings) elements.btnSettings.addEventListener('click', onSettingsClicked);
  }

  /**
   * Detach event listeners during teardown.
   * @returns {void}
   */
  function unbindEvents() {
    elements.menuButtons.forEach(btn => {
      if (btn) btn.removeEventListener('mouseenter', onButtonHover);
    });

    if (elements.btnPlay) elements.btnPlay.removeEventListener('click', onPlayClicked);
    if (elements.btnLoadout) elements.btnLoadout.removeEventListener('click', onLoadoutClicked);
    if (elements.howToPlayBtn) {
      elements.howToPlayBtn.removeEventListener('mouseenter', onButtonHover);
      elements.howToPlayBtn.removeEventListener('click', onHowToPlayClicked);
    }
    if (elements.btnWiki) elements.btnWiki.removeEventListener('click', onWikiClicked);
    if (elements.btnSettings) elements.btnSettings.removeEventListener('click', onSettingsClicked);

    elements.menuButtons = [];
  }

  /* ========================================================================== */
  /* 8. LIFECYCLE CONTROLLERS & UI UPDATERS                                     */
  /* ========================================================================== */

  /**
   * Updates the Play button display text based on SystemGameData debugging settings.
   * Appends '[DEBUG MODE]' beside 'PLAY' if enable_debugging is true.
   * @returns {void}
   */
  function updateDebugUI() {
    if (!elements.btnPlay) return;

    const gameDataModule = (typeof window !== 'undefined' && window.SystemGameData)
      ? window.SystemGameData
      : (typeof root !== 'undefined' && root.SystemGameData ? root.SystemGameData : null);

    const debugState = gameDataModule?.get ? gameDataModule.get('debugging') : gameDataModule?.rawState?.debugging;

    if (debugState && debugState.enable_debugging) {
      if (!elements.btnPlay.textContent.includes('[DEBUG MODE]')) {
        elements.btnPlay.textContent = 'PLAY [DEBUG MODE]';
      }
    } else {
      if (elements.btnPlay.textContent.includes('[DEBUG MODE]')) {
        elements.btnPlay.textContent = elements.btnPlay.textContent.replace(/\s*\[DEBUG MODE\]/, '');
      }
    }
  }

  /**
   * Initializes the Menu Page controller and queries elements.
   * @returns {void}
   */
  function init() {
    if (state.isInitialized) return;

    elements.menuContainer = document.getElementById(CONFIG.ELEMENT_IDS.MENU_PAGE) ||
                            document.getElementById(CONFIG.ELEMENT_IDS.INITSCREEN_PAGE);
    elements.btnPlay = document.getElementById(CONFIG.ELEMENT_IDS.BTN_PLAY);
    elements.btnLoadout = document.getElementById(CONFIG.ELEMENT_IDS.BTN_LOADOUT);
    elements.howToPlayBtn = document.getElementById(CONFIG.ELEMENT_IDS.BTN_HOW_TO_PLAY);
    elements.btnWiki = document.getElementById(CONFIG.ELEMENT_IDS.BTN_WIKI);
    elements.btnSettings = document.getElementById(CONFIG.ELEMENT_IDS.BTN_SETTINGS);

    bindEvents();
    updateDebugUI();
    state.isInitialized = true;
  }

  /**
   * Shows the menu screen.
   * @returns {void}
   */
  function show() {
    if (!state.isInitialized) init();
    updateDebugUI();
    if (elements.menuContainer) {
      elements.menuContainer.style.display = CONFIG.DISPLAY.FLEX;
      elements.menuContainer.classList.remove(CONFIG.CLASSES.HIDDEN);
      elements.menuContainer.classList.add(CONFIG.CLASSES.ACTIVE);
    }
    state.isVisible = true;
  }

  /**
   * Hides the menu screen.
   * @returns {void}
   */
  function hide() {
    if (elements.menuContainer) {
      elements.menuContainer.style.display = CONFIG.DISPLAY.NONE;
      elements.menuContainer.classList.remove(CONFIG.CLASSES.ACTIVE);
    }
    state.isVisible = false;
  }

  /**
   * Clean up resources when destroyed or swapped out.
   * @returns {void}
   */
  function destroy() {
    unbindEvents();
    elements.menuContainer = null;
    elements.btnPlay = null;
    elements.btnLoadout = null;
    elements.howToPlayBtn = null;
    elements.btnWiki = null;
    elements.btnSettings = null;
    state.isInitialized = false;
    state.isVisible = false;
  }

  /* ========================================================================== */
  /* 9. PUBLIC API EXPORTS                                                      */
  /* ========================================================================== */

  return {
    init: init,
    show: show,
    hide: hide,
    destroy: destroy
  };
}));