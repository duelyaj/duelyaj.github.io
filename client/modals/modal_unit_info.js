/**
 * @file modal_unit_info.js
 * @description Unit Info Modal Controller Module providing dynamic rendering, lifecycle controls, and accessible interactions.
 */

/* ==========================================================================
   Section 1: UMD Module Definition
   ========================================================================== */

(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    // AMD registration
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS / Node module export with globalThis fallback
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.ModalUnitInfo = exports;
  } else {
    // Browser global window attachment
    root.ModalUnitInfo = exports;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* ==========================================================================
     Section 2: Configuration & Mock Data
     ========================================================================== */

  /**
   * Default mock unit dataset matching required schema fields for standalone fallback and testing.
   * @type {Object}
   */
  const mockUnitData = {
    id: "001",
    name: "Infernal Pyromancer",
    icon: "🧙‍♂️",
    role: "artillery",
    description: "A glass-cannon pyromancer capable of summoning fiery elementals and raining apocalyptic cataclysmic meteors onto enemy lines.",
    main_stats: {
      squadSize: 1,
      health_max: 80,
      health_current: 80,
      defense: 4,
      attack_damage: 18,
      attack_speed: 0.85,
      attack_range: 5,
      attack_target_count: 1,
      attack_target_allowed: "anything",
      movespeed: 110,
      baseMovespeed: 110
    },
    secondary_stats: {
      tenacity: 0.10,
      critChance: 0.15,
      critMultiplier: 1.75,
      dodgeChance: 0.05,
      lifesteal: 0.0,
      siegeMultiplier: 1.25
    },
    squad_config: {
      isSquadMember: false,
      squadFormation: "grid",
      sharedAbilityKey: "infernal_cataclysm"
    },
    model_config: {
      radius: 20,
      scale: 1.0
    },
    projectile: {
      speed: 400,
      radius: 6,
      color: "#f59e0b",
      trailColor: "#fbbf24",
      symbol: "🔥"
    },
    ability: {
      infernal_cataclysm: {
        abilityId: "infernal_cataclysm",
        cooldown: 12.0,
        maxCharges: 1,
        chargeRechargeTime: 12.0,
        resourceCost: 50,
        castRange: 8,
        sameLaneOnly: true,
        isPhysical: false,
        soundEffect: "confirm",
        bannerParams: {
          text: "INFERNAL CATACLYSM",
          icon: "☄️",
          duration: 1.5
        },
        statusParams: {
          id: "burn",
          duration: 4.0,
          tickInterval: 1.0,
          damagePerTick: 15,
          isDoT: true
        },
        projectileParams: {
          speed: 350,
          radius: 10,
          maxHeight: 120,
          flightTime: 1.2,
          profile: "lobbed",
          behavior: "aoe_hazard",
          color: "#f97316",
          symbol: "☄️"
        },
        summonParams: {
          minionType: "fire_elemental",
          maxMinions: 2,
          hpScalingRatio: 0.25,
          atkScalingRatio: 0.3,
          tetherMode: "BODYGUARD",
          tetherRadius: 160,
          lifespan: 10.0
        },
        hazardParams: {
          radius: 70,
          duration: 5.0,
          tickInterval: 0.5,
          damagePerTick: 12,
          color: "#ef4444",
          symbol: "🔥"
        }
      }
    }
  };

  /**
   * Strict ordered whitelist of main_stats keys permitted for UI rendering.
   * @type {string[]}
   */
  const ALLOWED_MAIN_STATS = [
    'health_max',
    'attack_damage',
    'attack_speed',
    'attack_range',
    'attack_target_count',
    'attack_target_allowed',
    'movespeed',
    'defense'
  ];

  /**
   * Known stat visual styling configuration mapping whitelisted keys to labels and CSS classes.
   * @type {Object.<string, {label: string, class: string}>}
   */
  const STAT_CONFIG = {
    health_max: { label: 'MAX HEALTH', class: 'hp-text' },
    attack_damage: { label: 'ATTACK DAMAGE', class: 'damage-text' },
    attack_speed: { label: 'ATTACK SPEED', class: 'gold-text' },
    attack_range: { label: 'ATTACK RANGE', class: 'white-text' },
    attack_target_count: { label: 'TARGET COUNT', class: 'white-text' },
    attack_target_allowed: { label: 'TARGET ALLOWED', class: 'white-text' },
    movespeed: { label: 'MOVE SPEED', class: 'white-text' },
    defense: { label: 'DEFENSE', class: 'white-text' }
  };

  /* ==========================================================================
     Section 3: Internal Module State & DOM References
     ========================================================================== */

  /** @type {boolean} Internal flag tracking module initialization status */
  let isInitialized = false;

  /** @type {Object|null} Cached active unit data reference */
  let activeUnitData = null;

  /** @type {HTMLElement|null} Pre-modal focused element reserved for accessibility restoration */
  let previousActiveElement = null;

  // DOM References
  /** @type {HTMLElement|null} Outer modal overlay container */
  let modalOverlay = null;

  /** @type {HTMLElement|null} Backdrop element handling background click dismiss */
  let modalBackdrop = null;

  /** @type {HTMLElement|null} Close button element */
  let btnClose = null;

  /** @type {HTMLElement|null} Container for unit name text */
  let elUnitName = null;

  /** @type {HTMLElement|null} Container for unit role text */
  let elUnitRole = null;

  /** @type {HTMLElement|null} Container for unit icon symbol */
  let elUnitIcon = null;

  /** @type {HTMLElement|null} Container for unit description text */
  let elUnitDescription = null;

  /** @type {HTMLElement|null} Grid container for dynamically rendered stat boxes */
  let elStatsGrid = null;

  /** @type {HTMLElement|null} Container for dynamically rendered unit ability cards */
  let elUnitAbilityContainer = null;

  /* ==========================================================================
     Section 4: Helper & Utility Functions
     ========================================================================== */

  /**
   * Helper function to trigger sound effects via SystemAudio safely with fallback checks.
   * @param {string} key - SFX identifier (e.g., 'hover', 'click', 'select', 'back')
   * @param {Object} [options] - Optional SFX audio options
   * @returns {void}
   */
  function playSFX(key, options) {
    // Defensive check for global SystemAudio instance on root or window context
    const sysAudio = root.SystemAudio || (typeof window !== 'undefined' ? window.SystemAudio : null);
    if (sysAudio && typeof sysAudio.playSFX === 'function') {
      sysAudio.playSFX(key, options);
    }
  }

  /**
   * Caches DOM references using exact element IDs.
   * @returns {void}
   */
  function cacheDOM() {
    modalOverlay = document.getElementById('unit-modal-overlay');
    modalBackdrop = document.getElementById('unit-modal-backdrop');
    btnClose = document.getElementById('modal-close-btn');

    elUnitName = document.getElementById('unit-name');
    elUnitRole = document.getElementById('unit-role');
    elUnitIcon = document.getElementById('unit-icon-symbol');
    elUnitDescription = document.getElementById('unit-description');
    elStatsGrid = document.getElementById('unit-stats-grid');
    elUnitAbilityContainer = document.getElementById('unit-ability-container');
  }

  /* ==========================================================================
     Section 5: Rendering Logic
     ========================================================================== */

  /**
   * Dynamic Rendering Engine: Accepts unit data and dynamically builds stats grid & ability UI.
   * @param {Object} data - Unit data payload containing general info, stats, and abilities
   * @returns {void}
   */
  function render(data) {
    if (!data) return;

    // Populate header and descriptive info
    if (elUnitName) elUnitName.textContent = data.name || '';
    if (elUnitRole) elUnitRole.textContent = data.role || '';
    if (elUnitIcon) elUnitIcon.textContent = data.icon || '❓';
    if (elUnitDescription) {
      elUnitDescription.textContent = data.description || '';
      elUnitDescription.scrollTop = 0;
    }

    // Clear and dynamically render unit ability cards
    if (elUnitAbilityContainer) {
      elUnitAbilityContainer.innerHTML = '';

      if (data.ability && typeof data.ability === 'object') {
        Object.entries(data.ability).forEach(([key, abilityObj]) => {
          if (!abilityObj || typeof abilityObj !== 'object') return;

          // Ignore internal passives or abilities without description text
          if (!abilityObj.ability_description && !abilityObj.description) return;

          const abilityName = abilityObj.ability_name || abilityObj.name || '';
          const abilityDesc = abilityObj.ability_description || abilityObj.description || '';

          // c. Create card container element abilityItem
          const abilityItem = document.createElement('div');
          abilityItem.className = 'unit-ability-item';

          // d. Create badge element nameBadge
          const nameBadge = document.createElement('span');
          nameBadge.className = 'ability-name-badge';
          nameBadge.textContent = abilityName;

          // e. Create separator element colonSep
          const colonSep = document.createElement('span');
          colonSep.className = 'ability-colon-separator';
          colonSep.textContent = ':';

          // f. Create text element descSpan
          const descSpan = document.createElement('span');
          descSpan.className = 'ability-description-text';
          descSpan.textContent = abilityDesc;

          // g. Append nameBadge, colonSep, and descSpan into abilityItem
          abilityItem.appendChild(nameBadge);
          abilityItem.appendChild(colonSep);
          abilityItem.appendChild(descSpan);

          // h. Append abilityItem into elUnitAbilityContainer
          elUnitAbilityContainer.appendChild(abilityItem);
        });
      }
    }

    if (!elStatsGrid) return;
    elStatsGrid.innerHTML = '';

    const mainStats = data.main_stats || {};

    ALLOWED_MAIN_STATS.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(mainStats, key)) return;
      const val = mainStats[key];
      if (val === undefined || val === null) return;

      const box = document.createElement('div');
      box.className = 'stat-box';

      // Attach audio feedback listeners to interactive stat boxes
      box.addEventListener('mouseenter', function () {
        playSFX('hover');
      });
      box.addEventListener('click', function () {
        playSFX('click');
      });

      // Resolve key configuration or default to formatted key string
      const config = STAT_CONFIG[key] || {
        label: key.replace(/_/g, ' ').toUpperCase(),
        class: 'white-text'
      };

      const labelSpan = document.createElement('span');
      labelSpan.className = 'stat-label';
      labelSpan.textContent = config.label;

      // Format value; uppercase target allowed values
      let displayValue = val;
      if (key === 'attack_target_allowed' && typeof displayValue === 'string') {
        displayValue = displayValue.toUpperCase();
      }

      const valSpan = document.createElement('span');
      valSpan.className = `stat-value ${config.class}`;
      valSpan.textContent = displayValue;

      box.appendChild(labelSpan);
      box.appendChild(valSpan);
      elStatsGrid.appendChild(box);
    });
  }

  /* ==========================================================================
     Section 6: Event Listeners & Event Handlers
     ========================================================================== */

  /**
   * Keydown event listener handler for accessibility and Escape key modal dismissal.
   * @param {KeyboardEvent} e - Keyboard event
   * @returns {void}
   */
  function handleKeyDown(e) {
    if (e.key === 'Escape' || e.keyCode === 27) {
      if (modalOverlay && !modalOverlay.classList.contains('hidden')) {
        close();
      }
    }
  }

  /**
   * Binds click, hover, and keyboard event handlers.
   * @returns {void}
   */
  function bindEvents() {
    if (btnClose) {
      btnClose.addEventListener('click', function () {
        close();
      });
      btnClose.addEventListener('mouseenter', function () {
        playSFX('hover');
      });
    }

    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', function () {
        close();
      });
    }

    document.addEventListener('keydown', handleKeyDown);
  }

  /* ==========================================================================
     Section 7: Public Lifecycle & Modal API Methods
     ========================================================================== */

  /**
   * Initializes module DOM cache and attaches event listeners.
   * @returns {void}
   */
  function init() {
    if (isInitialized) return;
    cacheDOM();
    if (modalOverlay) {
      bindEvents();
      isInitialized = true;
    }
  }

  /**
   * Opens modal dialog, renders unit details, controls focus, and toggles body scrolling.
   * @param {Object} [unitData] - Unit data object (defaults to mockUnitData if omitted)
   * @param {HTMLElement} [triggerEl] - Element triggering modal for focus restoration upon close
   * @returns {void}
   */
  function open(unitData, triggerEl) {
    if (!isInitialized) init();
    if (!modalOverlay) return;

    playSFX('select');

    // Store trigger element for post-dismissal focus restoration
    previousActiveElement = triggerEl || document.activeElement;
    activeUnitData = unitData || mockUnitData;

    render(activeUnitData);

    // Show modal and update accessibility ARIA state
    modalOverlay.classList.remove('hidden');
    modalOverlay.removeAttribute('hidden');
    if (elUnitDescription) elUnitDescription.scrollTop = 0;
    modalOverlay.setAttribute('aria-hidden', 'false');

    // Prevent body background scrolling when modal is active
    document.body.style.overflow = 'hidden';

    // Focus close button for immediate keyboard interaction
    if (btnClose) btnClose.focus();
  }

  /**
   * Dismisses modal dialog, restores body scrolling, and sets focus back to trigger element.
   * @returns {void}
   */
  function close() {
    if (!modalOverlay || modalOverlay.classList.contains('hidden')) return;

    playSFX('back');

    // Hide modal container and update ARIA accessibility status
    modalOverlay.classList.add('hidden');
    modalOverlay.setAttribute('aria-hidden', 'true');

    // Restore body background scrolling
    document.body.style.overflow = '';

    // Restore focus to original active element
    if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
      previousActiveElement.focus();
    }
  }

  /* ==========================================================================
     Section 8: Module Export Return Object
     ========================================================================== */

  return {
    init: init,
    open: open,
    close: close,
    render: render,
    MOCK_INFO_DATA: mockUnitData,
    mockUnitData: mockUnitData
  };
}));