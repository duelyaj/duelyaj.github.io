/**
 * 04_page_loadout.js - Loadout & Deck Controller
 * Universal Module Definition (UMD) pattern supporting AMD, CommonJS, and Browser globals.
 */

/* ==========================================================================
   SECTION 1: UMD Module Definition & Exports
   ========================================================================== */
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    // AMD module support
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS (Node/Browserify/Webpack) module support
    module.exports = exports;
    // Attach fallback to globalThis if available for hybrid environments
    if (typeof globalThis !== 'undefined') globalThis.PageLoadout = exports;
  } else {
    // Standard browser global registration with fallback to window/self context
    root.PageLoadout = exports;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  /* ==========================================================================
     SECTION 2: Constants & Configuration
     ========================================================================== */

  /**
   * Fallback static units list used when SystemUnitRegistry is unavailable.
   * @type {Array<Object>}
   */
  const FALLBACK_UNITS = [
    { id: "001", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "002", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "003", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "004", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "005", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "006", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "007", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
    { id: "008", name: "SAMPLE UNIT", icon: "🛡️", role: "tank", stats: {} },
  ];

  /**
   * Standard maximum number of units allowed in an active deck.
   * @type {number}
   */
  const DECK_SIZE = 8;

  /**
   * Available loadout mode identifiers.
   * @type {Readonly<{YOUR_LOADOUT: string, ENEMY_LOADOUT: string}>}
   */
  const LOADOUT_MODES = {
    YOUR_LOADOUT: 'your_loadout_mode',
    ENEMY_LOADOUT: 'enemy_loadout_mode'
  };

  /**
   * UI configuration and theme settings mapped to loadout modes.
   * @type {Object}
   */
  const MODE_CONFIG = {
    [LOADOUT_MODES.YOUR_LOADOUT]: {
      switchBtnText: "VIEW ENEMY'S LOADOUT",
      labelText: "YOUR NAME:",
      sectionTitleText: "YOUR ACTIVE DECK UNITS",
      bgColor: 'rgb(9, 9, 37)'
    },
    [LOADOUT_MODES.ENEMY_LOADOUT]: {
      switchBtnText: "VIEW YOUR LOADOUT",
      labelText: "ENEMY'S NAME:",
      sectionTitleText: "ENEMY'S ACTIVE DECK UNITS",
      bgColor: 'rgb(48, 4, 4)'
    }
  };

  /* ==========================================================================
     SECTION 3: Module State & DOM Reference Caching
     ========================================================================== */

  /** @type {Array<Object>} Currently active deck unit items */
  let activeDeck = [];

  /** @type {number} Index of currently selected active deck slot (0 to 7) */
  let selectedSlotIndex = 7;

  /** @type {boolean} Internal initialization flag to prevent duplicate bindings */
  let isInitialized = false;

  /** @type {string} Current loadout mode state */
  let currentLoadoutMode = LOADOUT_MODES.YOUR_LOADOUT;

  // Cached DOM Element References
  let modalOverlay = null;
  let backdropEl = null;
  let loadoutCard = null;
  let activeDeckGrid = null;
  let unitPoolGrid = null;
  let btnSave = null;
  let btnRandomize = null;
  let btnSwitchLoadout = null;
  let loadoutLabel = null;
  let sectionTitle = null;
  let playerNameInput = null;

  /* ==========================================================================
     SECTION 4: External Dependency & Registry Resolvers
     ========================================================================== */

  /**
   * Helper to retrieve global SystemGameData module instance.
   * Checks outer factory root context before falling back to window object.
   * @returns {Object|null} SystemGameData instance or null if unavailable.
   */
  function getSystemGameData() {
    return root.SystemGameData || (typeof window !== 'undefined' ? window.SystemGameData : null);
  }

  /**
   * Dynamically retrieves registered units directly from SystemUnitRegistry.
   * Checks multiple getter signatures (`getAllUnits` or `getAll`) with fallback to `FALLBACK_UNITS`.
   * @returns {Array<Object>} Array of registered unit data objects.
   */
  function getAvailableUnits() {
    const registry = root.SystemUnitRegistry || (typeof window !== 'undefined' ? window.SystemUnitRegistry : null);
    if (registry) {
      let registered = [];
      if (typeof registry.getAllUnits === 'function') {
        registered = registry.getAllUnits();
      } else if (typeof registry.getAll === 'function') {
        registered = registry.getAll();
      }

      if (registered && registered.length > 0) {
        return registered;
      }
    }
    return FALLBACK_UNITS;
  }

  /**
   * Helper to play sound effect if SystemAudio module exists globally.
   * @param {string} soundName - Registered audio identifier to trigger.
   * @returns {void}
   */
  function playSound(soundName) {
    if (window.SystemAudio && typeof window.SystemAudio.playSFX === 'function') {
      window.SystemAudio.playSFX(soundName);
    }
  }

  /* ==========================================================================
     SECTION 5: Loadout Mode & State Persistence
     ========================================================================== */

  /**
   * Saves current activeDeck and user/enemy name to SystemGameData for current loadout mode.
   * @returns {void}
   */
  function saveCurrentDeck() {
    const sysData = getSystemGameData();
    if (!sysData) return;

    const deckCopy = [...activeDeck];
    const nameValue = playerNameInput ? playerNameInput.value.trim() : '';

    if (currentLoadoutMode === LOADOUT_MODES.YOUR_LOADOUT) {
      const payload = { active_units: deckCopy };
      if (nameValue !== '') payload.name = nameValue;
      sysData.updateUserData(payload);
    } else if (currentLoadoutMode === LOADOUT_MODES.ENEMY_LOADOUT) {
      const payload = { active_units: deckCopy };
      if (nameValue !== '') payload.name = nameValue;
      sysData.updateEnemyData(payload);
    }
  }

  /**
   * Loads active units from SystemGameData depending on specified loadout mode.
   * Auto-populates any empty deck slots up to DECK_SIZE using unused pool units.
   * @param {string} mode - LOADOUT_MODES identifier string.
   * @returns {void}
   */
  function loadDeckForMode(mode) {
    const sysData = getSystemGameData();
    const availableUnits = getAvailableUnits();
    let savedUnits = [];

    if (sysData) {
      if (mode === LOADOUT_MODES.YOUR_LOADOUT) {
        const userData = sysData.get('user_data');
        if (userData && Array.isArray(userData.active_units)) {
          savedUnits = userData.active_units;
        }
      } else if (mode === LOADOUT_MODES.ENEMY_LOADOUT) {
        const enemyData = sysData.get('enemy_data');
        if (enemyData && Array.isArray(enemyData.active_units)) {
          savedUnits = enemyData.active_units;
        }
      }
    }

    if (savedUnits && savedUnits.length > 0) {
      activeDeck = savedUnits.map(item => {
        if (!item) return null;
        const unitId = typeof item === 'string' ? item : item.id;
        return availableUnits.find(u => u.id === unitId) || item;
      }).filter(Boolean);

      // Auto-populate remaining empty slots up to DECK_SIZE with non-duplicate available units
      while (activeDeck.length < DECK_SIZE && availableUnits.length > 0) {
        const unused = availableUnits.find(u => !activeDeck.some(equipped => equipped && equipped.id === u.id));
        if (unused) activeDeck.push(unused);
        else break;
      }
    } else {
      initDefaultDeck();
      saveCurrentDeck();
    }
  }

  /**
   * Loads user_data.name or enemy_data.name from SystemGameData into player-name-input.
   * @param {string} mode - LOADOUT_MODES identifier string.
   * @returns {void}
   */
  function loadNameForMode(mode) {
    if (!playerNameInput) return;

    const sysData = getSystemGameData();
    let currentName = "";

    if (sysData) {
      if (mode === LOADOUT_MODES.YOUR_LOADOUT) {
        const userData = sysData.get('user_data');
        currentName = userData && userData.name ? userData.name : "Player";
      } else if (mode === LOADOUT_MODES.ENEMY_LOADOUT) {
        const enemyData = sysData.get('enemy_data');
        currentName = enemyData && enemyData.name ? enemyData.name : "Enemy";
      }
    } else {
      currentName = mode === LOADOUT_MODES.YOUR_LOADOUT ? "Player" : "Enemy";
    }

    playerNameInput.value = currentName;
  }

  /**
   * Updates DOM elements and loads state according to selected loadout mode.
   * @param {string} mode - LOADOUT_MODES.YOUR_LOADOUT or LOADOUT_MODES.ENEMY_LOADOUT
   * @returns {void}
   */
  function setLoadoutMode(mode) {
    if (isInitialized && currentLoadoutMode !== mode) {
      saveCurrentDeck();
    }

    currentLoadoutMode = mode;
    const config = MODE_CONFIG[mode];

    if (btnSwitchLoadout) btnSwitchLoadout.textContent = config.switchBtnText;
    if (loadoutLabel) loadoutLabel.textContent = config.labelText;
    if (sectionTitle) sectionTitle.textContent = config.sectionTitleText;

    if (loadoutCard) {
      loadoutCard.style.backgroundColor = config.bgColor;
      loadoutCard.setAttribute('data-mode', mode);
    }

    // Load name first before deck to avoid default Commander Name override
    loadNameForMode(mode);
    loadDeckForMode(mode);
    renderActiveDeck();
    renderUnitPool();
  }

  /**
   * Toggles between your_loadout_mode and enemy_loadout_mode.
   * @returns {void}
   */
  function toggleLoadoutMode() {
    playSound('tabSwitch');
    const nextMode = (currentLoadoutMode === LOADOUT_MODES.YOUR_LOADOUT)
      ? LOADOUT_MODES.ENEMY_LOADOUT
      : LOADOUT_MODES.YOUR_LOADOUT;

    setLoadoutMode(nextMode);
  }

  /* ==========================================================================
     SECTION 6: Deck Logic Operations
     ========================================================================== */

  /**
   * Populates default active deck dynamically from registered units using standard default unit IDs.
   * Auto-fills remaining empty slots up to DECK_SIZE if standard unit IDs are incomplete.
   * @returns {void}
   */
  function initDefaultDeck() {
    const units = getAvailableUnits();
    const defaultIds = ["001", "002", "003", "004", "005", "006", "007", "008"];
    activeDeck = defaultIds
      .map(id => units.find(u => u.id === id))
      .filter(Boolean);

    while (activeDeck.length < DECK_SIZE && units.length > 0) {
      const unused = units.find(u => !activeDeck.some(equipped => equipped && equipped.id === u.id));
      if (unused) activeDeck.push(unused);
      else break;
    }
  }

  /**
   * Replaces unit in selected active deck slot and synchronizes state with SystemGameData.
   * @param {Object} unit - Unit object to equip into selected slot index.
   * @returns {void}
   */
  function equipUnitToSelectedSlot(unit) {
    if (selectedSlotIndex < 0 || selectedSlotIndex >= DECK_SIZE) return;
    activeDeck[selectedSlotIndex] = unit;
    saveCurrentDeck();
    renderActiveDeck();
    renderUnitPool();
  }

  /**
   * Randomizes active deck units using registered units and synchronizes state with SystemGameData.
   * @returns {void}
   */
  function randomizeDeck() {
    const units = getAvailableUnits();
    const shuffled = [...units].sort(() => 0.5 - Math.random());
    activeDeck = shuffled.slice(0, Math.min(DECK_SIZE, units.length));
    saveCurrentDeck();
    renderActiveDeck();
    renderUnitPool();
  }

  /* ==========================================================================
     SECTION 7: UI Rendering & Modal Controllers
     ========================================================================== */

  /**
   * Renders the 8 Active Deck slots dynamically.
   * @returns {void}
   */
  function renderActiveDeck() {
    if (!activeDeckGrid) return;
    activeDeckGrid.innerHTML = '';

    for (let i = 0; i < DECK_SIZE; i++) {
      const unit = activeDeck[i];
      const slotEl = document.createElement('div');
      slotEl.className = 'unit-card-slot';

      if (i === selectedSlotIndex) {
        slotEl.classList.add('is-selected');
        const badge = document.createElement('span');
        badge.className = 'replace-badge';
        badge.textContent = 'REPLACE';
        slotEl.appendChild(badge);
      }

      if (unit) {
        const infoBtn = document.createElement('button');
        infoBtn.className = 'unit-info-btn';
        infoBtn.textContent = '?';
        infoBtn.addEventListener('mouseenter', () => playSound('hover'));
        infoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showUnitInfo(unit, infoBtn);
        });
        slotEl.appendChild(infoBtn);

        const iconEl = document.createElement('div');
        iconEl.className = 'unit-card-icon';
        iconEl.textContent = unit.icon;

        const nameEl = document.createElement('div');
        nameEl.className = 'unit-card-name';
        nameEl.textContent = unit.name;

        slotEl.appendChild(iconEl);
        slotEl.appendChild(nameEl);
      }

      slotEl.addEventListener('mouseenter', () => playSound('hover'));
      slotEl.addEventListener('click', () => {
        playSound('select');
        selectedSlotIndex = i;
        renderActiveDeck();
      });

      activeDeckGrid.appendChild(slotEl);
    }
  }

  /**
   * Renders the Unit Pool dynamically accommodating any number of units in SystemUnitRegistry.
   * @returns {void}
   */
  function renderUnitPool() {
    if (!unitPoolGrid) return;
    unitPoolGrid.innerHTML = '';
    const units = getAvailableUnits();

    units.forEach(unit => {
      const isEquipped = activeDeck.some(u => u && u.id === unit.id);
      const slotEl = document.createElement('div');
      slotEl.className = 'unit-card-slot';

      if (isEquipped) {
        slotEl.classList.add('is-equipped');
      }

      const infoBtn = document.createElement('button');
      infoBtn.className = 'unit-info-btn';
      infoBtn.textContent = '?';
      infoBtn.addEventListener('mouseenter', () => playSound('hover'));
      infoBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        showUnitInfo(unit, infoBtn);
      });

      const iconEl = document.createElement('div');
      iconEl.className = 'unit-card-icon';
      iconEl.textContent = unit.icon;

      const nameEl = document.createElement('div');
      nameEl.className = 'unit-card-name';
      nameEl.textContent = unit.name;

      slotEl.appendChild(infoBtn);
      slotEl.appendChild(iconEl);
      slotEl.appendChild(nameEl);

      slotEl.addEventListener('mouseenter', () => {
        if (!isEquipped) {
          playSound('hover');
        }
      });

      slotEl.addEventListener('click', () => {
        if (isEquipped) {
          playSound('error');
          return;
        }
        playSound('confirm');
        equipUnitToSelectedSlot(unit);
      });

      unitPoolGrid.appendChild(slotEl);
    });
  }

  /**
   * Shows info trigger handler.
   * Retrieves canonical registered unit from SystemUnitRegistry by ID and passes it to ModalUnitInfo.
   * @param {Object|string} unit - Unit item object or unit ID.
   * @param {HTMLElement} [triggerEl] - Optional button node for focus restoration upon modal close.
   * @returns {void}
   */
  function showUnitInfo(unit, triggerEl) {
    playSound('uiClick');

    const registry = root.SystemUnitRegistry || (typeof window !== 'undefined' ? window.SystemUnitRegistry : null);
    const unitId = typeof unit === 'string' ? unit : (unit && unit.id);

    // Fetch registered unit directly from SystemUnitRegistry with fallback to parameter
    const registeredUnit = (registry && unitId && typeof registry.getUnit === 'function')
      ? (registry.getUnit(unitId) || unit)
      : unit;

    if (window.ModalUnitInfo && typeof window.ModalUnitInfo.open === 'function') {
      window.ModalUnitInfo.open(registeredUnit, triggerEl);
    } else {
      console.warn('[PageLoadout] ModalUnitInfo module is not available.');
    }
  }

  /* ==========================================================================
     SECTION 8: DOM Events & Accessibility
     ========================================================================== */

  /**
   * Caches DOM node references for elements, modal buttons, and input controls.
   * @returns {void}
   */
  function cacheDOM() {
    modalOverlay = document.getElementById('loadout-modal');
    backdropEl = document.getElementById('loadout-modal-backdrop');
    loadoutCard = document.querySelector('.loadout-card');
    activeDeckGrid = document.getElementById('active-deck-grid');
    unitPoolGrid = document.getElementById('unit-pool-grid');
    btnSave = document.getElementById('btn-loadout-save');
    btnRandomize = document.getElementById('btn-loadout-randomize');
    btnSwitchLoadout = document.getElementById('btn-loadout-switch');
    loadoutLabel = document.getElementById('loadout-label');
    sectionTitle = document.getElementById('loadout-section-title');
    playerNameInput = document.getElementById('player-name-input');
  }

  /**
   * Binds UI event listeners to cached DOM elements.
   * @returns {void}
   */
  function bindEvents() {
    if (backdropEl) {
      backdropEl.addEventListener('click', () => {
        playSound('back');
        hide();
      });
    }

    if (btnSave) {
      btnSave.addEventListener('mouseenter', () => playSound('hover'));
      btnSave.addEventListener('click', () => {
        playSound('confirm');
        saveCurrentDeck();
        hide();
      });
    }

    if (btnRandomize) {
      btnRandomize.addEventListener('mouseenter', () => playSound('hover'));
      btnRandomize.addEventListener('click', () => {
        playSound('uiClick');
        randomizeDeck();
      });
    }

    if (btnSwitchLoadout) {
      btnSwitchLoadout.addEventListener('mouseenter', () => playSound('hover'));
      btnSwitchLoadout.addEventListener('click', toggleLoadoutMode);
    }

    if (playerNameInput) {
      playerNameInput.addEventListener('focus', () => playSound('hover'));
      playerNameInput.addEventListener('input', () => {
        const sysData = getSystemGameData();
        if (!sysData) return;

        const nameVal = playerNameInput.value.trim();
        if (currentLoadoutMode === LOADOUT_MODES.YOUR_LOADOUT) {
          sysData.updateUserData({ name: nameVal || "User" });
        } else if (currentLoadoutMode === LOADOUT_MODES.ENEMY_LOADOUT) {
          sysData.updateEnemyData({ name: nameVal || "Enemy" });
        }
      });
    }
  }

  /**
   * INERT ACCESSIBILITY STRATEGY: Applies inert attribute specifically to background page
   * containers so that the loadout overlay inside #game-wrapper stays interactive.
   * @param {boolean} isInert - Whether to set background page elements as inert.
   * @returns {void}
   */
  function setBackgroundInert(isInert) {
    const pageSections = document.querySelectorAll('#initscreen-page, #menu-page, .play-modal-overlay');
    pageSections.forEach(section => {
      if (isInert) {
        section.setAttribute('inert', '');
      } else {
        section.removeAttribute('inert');
      }
    });
  }

  /* ==========================================================================
     SECTION 9: Lifecycle & Visibility API
     ========================================================================== */

  /**
   * Initializes Loadout Page module state, caches DOM references, and binds event listeners.
   * @returns {void}
   */
  function init() {
    if (isInitialized) return;
    cacheDOM();
    if (!modalOverlay) return;

    bindEvents();
    setLoadoutMode(LOADOUT_MODES.YOUR_LOADOUT);
    isInitialized = true;
  }

  /**
   * Shows/Opens the Loadout overlay and disables focus on background sections.
   * @returns {void}
   */
  function show() {
    if (!isInitialized) init();
    if (!modalOverlay) return;

    modalOverlay.classList.remove('hidden');
    modalOverlay.removeAttribute('hidden');

    setBackgroundInert(true);

    // Reset to default mode (YOUR_LOADOUT) when opening page
    setLoadoutMode(LOADOUT_MODES.YOUR_LOADOUT);
  }

  /**
   * Hides/Closes the Loadout overlay, saves active deck state, and re-enables background sections.
   * @returns {void}
   */
  function hide() {
    if (!modalOverlay) return;

    saveCurrentDeck();

    modalOverlay.classList.add('hidden');
    modalOverlay.setAttribute('hidden', '');

    setBackgroundInert(false);
  }

  return {
    init: init,
    show: show,
    hide: hide,
    getUnits: getAvailableUnits,
    getActiveDeck: () => [...activeDeck],
    setLoadoutMode: setLoadoutMode,
    toggleLoadoutMode: toggleLoadoutMode
  };
}));