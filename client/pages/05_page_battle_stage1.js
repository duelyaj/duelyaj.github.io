/**
 * 05_page_battle_stage1.js - Battle Stage 1 Controller
 * Refactored with logical structure, comprehensive JSDoc, inline documentation,
 * and SystemAI integration.
 */

// ============================================================================
// SECTION 1: Module Boilerplate & UMD Wrapper
// ============================================================================

(function (root, factory) {
  // Universal Module Definition (UMD) pattern supporting AMD, CommonJS/Node, and browser global environments
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    // AMD Module registration
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS / Node.js export with global fallback binding
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.PageBattleStage1 = exports;
  } else {
    // Browser global namespace registration
    root.PageBattleStage1 = exports;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // ============================================================================
  // SECTION 2: Internal Module State & DOM Element Cache
  // ============================================================================

  // Configuration constants loaded from SystemGameData with fallback defaults
  let MAX_TIMER = (typeof SystemGameData !== 'undefined' && SystemGameData.rawState && SystemGameData.rawState.battle_data) ? SystemGameData.rawState.battle_data.selection_timer_max : 180;
  let MAX_DEPLOY_LIMIT = (typeof SystemGameData !== 'undefined' && SystemGameData.rawState && SystemGameData.rawState.battle_data) ? SystemGameData.rawState.battle_data.stage1_max_deployment : 2;

  // Module state for master volume storage during transition sequence
  let storedMasterVolume = null;

  // Active timers and runtime countdown state
  let timerInterval = null;
  let readyCheckInterval = null;
  let remainingTime = (typeof SystemGameData !== 'undefined' && SystemGameData.rawState && SystemGameData.rawState.battle_data) ? SystemGameData.rawState.battle_data.selection_timer_current : 180;
  let selectedHandIndex = null; // Index of unit currently selected in player hand

  // Explicit tutorial lock state overrides (null = defer to automatic tutorial detection)
  const tutorialButtonLocks = {
    logsDisabled: null,
    settingsDisabled: null,
    readyDisabled: null
  };

  // Map of slot IDs to deployed unit data or null
  const deployedSlots = {
    'left-front': null,
    'left-back': null,
    'right-front': null,
    'right-back': null
  };

  // DOM Elements cache
  let pageEl = null;
  let timerTextEl = null;
  let timerBarEl = null;
  let enemyHandEl = null;
  let userHandEl = null;
  let enemyLivesEl = null;
  let userLivesEl = null;
  let enemyNameEl = null;
  let userNameEl = null;
  let btnLogs = null;
  let btnReady = null;
  let btnSettings = null;
  let instructionTextEl = null;
  let deployBadgeEl = null;

  // ============================================================================
  // SECTION 3: Auxiliary Utilities & Audio SFX Helpers
  // ============================================================================

  /**
   * Checks whether ModalTutorial is currently active.
   * @returns {boolean} True when ModalTutorial is active; false otherwise.
   */
  function isTutorialActive() {
    const tut = (typeof ModalTutorial !== 'undefined')
      ? ModalTutorial
      : (root.ModalTutorial || (typeof window !== 'undefined' ? window.ModalTutorial : null));
    return Boolean(tut && typeof tut.isActive === 'function' && tut.isActive());
  }

  /**
   * Resolves the current 0-indexed tutorial step if exposed by ModalTutorial,
   * or falls back to inspecting the tutorial step counter DOM element.
   * @returns {number} 0-indexed step number, or -1 if unavailable.
   */
  function getTutorialStepIndex() {
    const tut = (typeof ModalTutorial !== 'undefined')
      ? ModalTutorial
      : (root.ModalTutorial || (typeof window !== 'undefined' ? window.ModalTutorial : null));
    if (tut && typeof tut.getCurrentStep === 'function') {
      const step = tut.getCurrentStep();
      if (typeof step === 'number' && !Number.isNaN(step)) {
        return step;
      }
    }

    if (typeof document !== 'undefined') {
      const counterEl = document.getElementById('tutorial-step-counter');
      if (counterEl && counterEl.textContent) {
        const match = counterEl.textContent.trim().match(/^(\d+)\s*\//);
        if (match) {
          return parseInt(match[1], 10) - 1;
        }
      }
    }

    return -1;
  }

  /**
   * Updates explicit tutorial button lock overrides and synchronizes button states.
   * @param {Object|null} [locks] - Lock configuration ({ logsDisabled, settingsDisabled, readyDisabled }). Pass null to clear overrides.
   * @returns {void}
   */
  function setTutorialButtonLocks(locks) {
    if (!locks || typeof locks !== 'object') {
      tutorialButtonLocks.logsDisabled = null;
      tutorialButtonLocks.settingsDisabled = null;
      tutorialButtonLocks.readyDisabled = null;
    } else {
      tutorialButtonLocks.logsDisabled = (typeof locks.logsDisabled === 'boolean') ? locks.logsDisabled : null;
      tutorialButtonLocks.settingsDisabled = (typeof locks.settingsDisabled === 'boolean') ? locks.settingsDisabled : null;
      tutorialButtonLocks.readyDisabled = (typeof locks.readyDisabled === 'boolean') ? locks.readyDisabled : null;
    }

    syncTutorialButtonLocks();
  }

  /**
   * Computes effective lock flags for Stage 1 control buttons based on explicit overrides
   * and active ModalTutorial step state.
   * @returns {{ logsLocked: boolean, settingsLocked: boolean, readyLocked: boolean, readyForcedEnabled: boolean }}
   */
  function resolveEffectiveTutorialLocks() {
    const active = isTutorialActive();

    if (!active) {
      return {
        logsLocked: false,
        settingsLocked: false,
        readyLocked: false,
        readyForcedEnabled: false
      };
    }

    const stepIdx = getTutorialStepIndex();

    // Default behavior during active tutorial on Stage 1:
    // Logs & Settings are always locked; Ready is locked during Steps 6-10 (indices 5..9)
    // and enabled on Step 11 (index 10).
    let defaultLogsLocked = true;
    let defaultSettingsLocked = true;
    let defaultReadyLocked = (stepIdx !== 10);
    let defaultReadyForcedEnabled = (stepIdx === 10);

    const logsLocked = (tutorialButtonLocks.logsDisabled !== null)
      ? tutorialButtonLocks.logsDisabled
      : defaultLogsLocked;

    const settingsLocked = (tutorialButtonLocks.settingsDisabled !== null)
      ? tutorialButtonLocks.settingsDisabled
      : defaultSettingsLocked;

    const readyLocked = (tutorialButtonLocks.readyDisabled !== null)
      ? tutorialButtonLocks.readyDisabled
      : defaultReadyLocked;

    const readyForcedEnabled = (tutorialButtonLocks.readyDisabled === false)
      ? true
      : (tutorialButtonLocks.readyDisabled === true ? false : defaultReadyForcedEnabled);

    return {
      logsLocked: logsLocked,
      settingsLocked: settingsLocked,
      readyLocked: readyLocked,
      readyForcedEnabled: readyForcedEnabled
    };
  }

  /**
   * Applies disabled/aria-disabled state cleanly to a control button.
   * @param {HTMLElement|null} btn - Target button element.
   * @param {boolean} isDisabled - Whether button should be disabled.
   * @returns {void}
   */
  function applyButtonDisabledState(btn, isDisabled) {
    if (!btn) return;
    btn.disabled = Boolean(isDisabled);
    if (isDisabled) {
      btn.setAttribute('disabled', '');
      btn.setAttribute('aria-disabled', 'true');
    } else {
      btn.removeAttribute('disabled');
      btn.removeAttribute('aria-disabled');
    }
  }

  /**
   * Synchronizes btnLogs, btnSettings, and btnReady disabled states with tutorial lock rules.
   * @returns {void}
   */
  function syncTutorialButtonLocks() {
    const locks = resolveEffectiveTutorialLocks();

    applyButtonDisabledState(btnLogs, locks.logsLocked);
    applyButtonDisabledState(btnSettings, locks.settingsLocked);

    if (btnReady) {
      if (locks.readyLocked) {
        applyButtonDisabledState(btnReady, true);
      } else if (locks.readyForcedEnabled) {
        applyButtonDisabledState(btnReady, false);
      } else {
        const count = getDeployedCount();
        applyButtonDisabledState(btnReady, !(count >= 1 && count <= MAX_DEPLOY_LIMIT));
      }
    }
  }

  /**
   * Helper to play audio SFX via SystemAudio global manager.
   * @param {string} soundName - Name of sound effect to play (e.g., 'uiClick', 'hover', 'select', 'confirm', 'back', 'error', 'warning', 'defeat').
   * @returns {void}
   */
  function playSound(soundName) {
    const sysAudio = (typeof SystemAudio !== 'undefined') ? SystemAudio : (root.SystemAudio || window.SystemAudio);
    if (sysAudio) {
      if (typeof sysAudio.playSFX === 'function') {
        sysAudio.playSFX(soundName);
      } else if (typeof sysAudio.playSfx === 'function') {
        sysAudio.playSfx(soundName);
      }
    }
  }

  /**
   * Clears screen shake vibration from game container element.
   * @returns {void}
   */
  function stopVibration() {
    const wrapper = document.getElementById('game-wrapper');
    if (wrapper) {
      wrapper.classList.remove('screen-shake');
    }
  }

  /**
   * Resolves registered unit data from SystemUnitRegistry and passes it to ModalUnitInfo.
   * Unit info modal lookup with fallback handling in SystemUnitRegistry:
   * Retrieves canonical unit data from registry; falls back to raw unit parameter if not found.
   * @param {Object|string} unit - Unit definition object or unit ID string.
   * @param {HTMLElement} [triggerEl] - Element triggering modal for accessibility focus restoration.
   * @returns {void}
   */
  function showUnitInfo(unit, triggerEl) {
    playSound('uiClick');

    const registry = (typeof SystemUnitRegistry !== 'undefined') ? SystemUnitRegistry : (root.SystemUnitRegistry || window.SystemUnitRegistry);
    const unitId = typeof unit === 'string' ? unit : (unit && unit.id);

    // Retrieve full canonical unit registered in SystemUnitRegistry with fallback handling
    const registeredUnit = (registry && unitId && typeof registry.getUnit === 'function')
      ? (registry.getUnit(unitId) || unit)
      : unit;

    const modal = (typeof ModalUnitInfo !== 'undefined') ? ModalUnitInfo : (root.ModalUnitInfo || window.ModalUnitInfo);

    if (modal && typeof modal.open === 'function') {
      modal.open(registeredUnit, triggerEl);
    } else {
      console.warn('[PageBattleStage1] ModalUnitInfo module is not available.');
    }
  }

  // ============================================================================
  // SECTION 4: Deck & Hand Unit Processing
  // ============================================================================

  /**
   * Replenishes and manages player/enemy hand, reserve, rested, and deployed unit decks.
   * Unit deck recycling logic: Moves deployed units into rested units pool and replenishes
   * hand to 4 cards, recycling rested units back into reserve deck when reserve runs low.
   * @param {Object} playerData - Player or enemy state object containing unit array decks.
   * @returns {void}
   */
  function processHandForPlayer(playerData) {
    if (!playerData) return;

    if (!Array.isArray(playerData.active_units)) playerData.active_units = [];
    if (!Array.isArray(playerData.reserve_units)) playerData.reserve_units = [];
    if (!Array.isArray(playerData.rested_units)) playerData.rested_units = [];
    if (!Array.isArray(playerData.hand_units)) playerData.hand_units = [];
    if (!Array.isArray(playerData.deployed_units)) playerData.deployed_units = [];

    // Initialize reserve deck from active units if empty
    if (playerData.reserve_units.length === 0) {
      playerData.reserve_units = playerData.active_units.map(unit => Object.assign({}, unit));
    }

    // Initial hand fill if hand is currently empty
    if (playerData.hand_units.length === 0) {
      while (playerData.hand_units.length < 4 && playerData.reserve_units.length > 0) {
        const randomIndex = Math.floor(Math.random() * playerData.reserve_units.length);
        const [movedUnit] = playerData.reserve_units.splice(randomIndex, 1);
        playerData.hand_units.push(movedUnit);
      }
    } else {
      // Recycle deployed units into rested units pool
      if (playerData.deployed_units.length !== 0) {
        playerData.deployed_units.forEach(deployedEntry => {
          const depUnit = (deployedEntry && deployedEntry.unit) ? deployedEntry.unit : deployedEntry;
          if (!depUnit) return;

          const matchIndex = playerData.hand_units.findIndex(u => {
            if (depUnit.id !== undefined && depUnit.id !== null && u.id !== undefined && u.id !== null) {
              return u.id === depUnit.id;
            }
            if (depUnit.name && u.name) {
              return u.name === depUnit.name;
            }
            return false;
          });

          if (matchIndex !== -1) {
            const [restedUnit] = playerData.hand_units.splice(matchIndex, 1);
            playerData.rested_units.push(restedUnit);
          }
        });
      }

      // Replenish hand up to 4 units, moving rested units into reserve if reserve is depleted
      while (playerData.hand_units.length < 4) {
        if (playerData.reserve_units.length === 0) {
          if (playerData.rested_units.length > 0) {
            playerData.reserve_units.push(...playerData.rested_units);
            playerData.rested_units.length = 0;
          } else {
            break;
          }
        }
        const randomIndex = Math.floor(Math.random() * playerData.reserve_units.length);
        const [movedUnit] = playerData.reserve_units.splice(randomIndex, 1);
        playerData.hand_units.push(movedUnit);
      }

      // Recycle rested units into reserve deck if reserve count drops to 1 or lower
      if (playerData.reserve_units.length <= 1) {
        playerData.reserve_units.push(...playerData.rested_units);
        playerData.rested_units.length = 0;
      }
    }
  }

  /**
   * Triggers hand processing and deck replenishment for both human user and enemy AI.
   * @returns {void}
   */
  function setPlayerHands() {
    if (typeof SystemGameData !== 'undefined' && SystemGameData.rawState) {
      if (SystemGameData.rawState.user_data) {
        processHandForPlayer(SystemGameData.rawState.user_data);
      }
      if (SystemGameData.rawState.enemy_data) {
        processHandForPlayer(SystemGameData.rawState.enemy_data);
      }
    }
  }

  /**
   * Checks if a specific unit is currently deployed in any arena slot by ID or name.
   * @param {string|number} unitId - Identifier of the unit.
   * @param {string} unitName - Name of the unit.
   * @returns {boolean} True if unit is currently deployed in an arena slot; false otherwise.
   */
  function isUnitDeployedInAnySlot(unitId, unitName) {
    return Object.values(deployedSlots).some(slot => {
      if (!slot) return false;
      if (unitId !== undefined && unitId !== null && slot.id !== undefined && slot.id !== null) {
        return slot.id === unitId;
      }
      if (unitName && slot.name) {
        return slot.name === unitName;
      }
      return false;
    });
  }

  /**
   * Calculates total count of arena slots currently occupied by deployed units.
   * @returns {number} Number of occupied slots.
   */
  function getDeployedCount() {
    return Object.values(deployedSlots).filter(slot => slot !== null).length;
  }

  // ============================================================================
  // SECTION 5: Readiness & Polling Control
  // ============================================================================

  /**
   * Sets the human user's readiness flag in SystemGameData state.
   * @param {boolean} [isReady=true] - User ready flag.
   * @returns {void}
   */
  function setUserReady(isReady = true) {
    const sysGD = (typeof SystemGameData !== 'undefined') ? SystemGameData : (root.SystemGameData || window.SystemGameData);
    if (sysGD) {
      if (typeof sysGD.updateUserData === 'function') {
        sysGD.updateUserData({ user_is_ready: Boolean(isReady) });
      } else if (sysGD.rawState && sysGD.rawState.user_data) {
        sysGD.rawState.user_data.user_is_ready = Boolean(isReady);
      }
    }
  }

  /**
   * Checks whether both user and enemy players have completed deployment and marked ready.
   * @returns {boolean} True if both players are ready; false otherwise.
   */
  function areBothPlayersReady() {
    const sysGD = (typeof SystemGameData !== 'undefined') ? SystemGameData : (root.SystemGameData || window.SystemGameData);
    if (!sysGD) return false;

    let userData = null;
    let enemyData = null;

    if (sysGD.rawState) {
      userData = sysGD.rawState.user_data;
      enemyData = sysGD.rawState.enemy_data;
    } else if (typeof sysGD.get === 'function') {
      userData = sysGD.get('user_data');
      enemyData = sysGD.get('enemy_data');
    }

    return Boolean(userData && userData.user_is_ready === true && enemyData && enemyData.enemy_is_ready === true);
  }

  /**
   * Clears active ready-state polling interval timer.
   * @returns {void}
   */
  function clearReadyCheckInterval() {
    if (readyCheckInterval) {
      clearInterval(readyCheckInterval);
      readyCheckInterval = null;
    }
  }

  /**
   * Executes SystemAI.run() directly for opponent AI decision-making.
   * @returns {void}
   */
  function runAISimulation() {
    const sysAI = (typeof SystemAI !== 'undefined') ? SystemAI : (root.SystemAI || window.SystemAI);
    if (sysAI && typeof sysAI.run === 'function') {
      sysAI.run();
    }
  }

  /**
   * Triggers the player ready state, wait overlay, AI execution, and stage 2 transition polling.
   * Ready state polling and transition to PageBattleStage2:
   * Polls every 100ms until both players are ready, then hides Stage 1 and shows Stage 2.
   * @returns {void}
   */
  function triggerReady() {
    if (btnReady) btnReady.disabled = true;

    playSound('confirm');
    stopVibration();
    setUserReady(true);

    // Read current master volume setting and set master volume to zero before wait overlay
    const sysAudio = (typeof SystemAudio !== 'undefined') ? SystemAudio : (root.SystemAudio || window.SystemAudio);
    if (sysAudio) {
      const audioSettings = (typeof sysAudio.getSettings === 'function') ? sysAudio.getSettings() : null;
      storedMasterVolume = (audioSettings && typeof audioSettings.masterVolume === 'number') ? audioSettings.masterVolume : 1.0;
      if (typeof sysAudio.setMasterVolume === 'function') {
        sysAudio.setMasterVolume(0);
      }
    }

    const waitOverlay = document.getElementById('arena-wait-overlay') || document.getElementById('preparing-arena-overlay');
    if (waitOverlay) {
      waitOverlay.classList.remove('hidden');
      requestAnimationFrame(() => {
        waitOverlay.classList.add('active');
        runAISimulation();
      });
    } else {
      runAISimulation();
    }

    clearReadyCheckInterval();

    // Ready state polling and transition to PageBattleStage2
    readyCheckInterval = setInterval(function () {
      if (areBothPlayersReady()) {
        clearReadyCheckInterval();
        clearStage1Timer();

        if (waitOverlay) {
          waitOverlay.classList.remove('active');
          setTimeout(() => {
            waitOverlay.classList.add('hidden');
          }, 500);
        }

        if (typeof PageBattleStage1 !== 'undefined' && typeof PageBattleStage1.hide === 'function') {
          PageBattleStage1.hide();
        } else {
          hide();
        }

        // Restore master volume before revealing Stage 2 container
        if (storedMasterVolume !== null) {
          const sysAudio = (typeof SystemAudio !== 'undefined') ? SystemAudio : (root.SystemAudio || window.SystemAudio);
          if (sysAudio && typeof sysAudio.setMasterVolume === 'function') {
            sysAudio.setMasterVolume(storedMasterVolume);
          }
          storedMasterVolume = null;
        }

        const stage2Container = document.getElementById('battle-stage2-page');
        if (stage2Container) {
          stage2Container.classList.remove('hidden');
          stage2Container.style.display = 'flex';
        }

        const stage2Page = (typeof PageBattleStage2 !== 'undefined') ? PageBattleStage2 : (root.PageBattleStage2 || window.PageBattleStage2);
        if (stage2Page) {
          if (typeof stage2Page.show === 'function') {
            stage2Page.show();
          } else if (typeof stage2Page.init === 'function') {
            stage2Page.init();
          }
        }
      }
    }, 100);
  }

  // ============================================================================
  // SECTION 6: Stage Timer Management
  // ============================================================================

  /**
   * Starts countdown timer for unit selection stage.
   * Screen shake vibration trigger when remaining timer drops below 15 seconds (< 15s).
   * @returns {void}
   */
  function startTimer() {
    clearStage1Timer();

    if (SystemGameData && SystemGameData.rawState && SystemGameData.rawState.battle_data) {
      MAX_TIMER = SystemGameData.rawState.battle_data.selection_timer_max;
      remainingTime = SystemGameData.rawState.battle_data.selection_timer_current;
    }

    updateTimerUI();

    timerInterval = setInterval(() => {
      remainingTime--;
      if (SystemGameData && SystemGameData.rawState && SystemGameData.rawState.battle_data) {
        SystemGameData.rawState.battle_data.selection_timer_current = remainingTime;
      }

      // Screen shake vibration trigger when remaining timer drops below 15 seconds (< 15s)
      if (remainingTime < 15 && remainingTime > 0) {
        const wrapper = document.getElementById('game-wrapper');
        if (wrapper) {
          wrapper.classList.add('screen-shake');
        }
        playSound('warning');
      }

      updateTimerUI();

      if (remainingTime <= 0) {
        clearStage1Timer();
        triggerReady();
      }
    }, 1000);
  }

  /**
   * Updates timer UI text and progress bar width based on remaining countdown time.
   * @returns {void}
   */
  function updateTimerUI() {
    if (timerTextEl) timerTextEl.textContent = `${remainingTime}s`;
    if (timerBarEl) {
      const percentage = Math.max(0, (remainingTime / MAX_TIMER) * 100);
      timerBarEl.style.width = `${percentage}%`;
    }
  }

  /**
   * Clears Stage 1 selection timer interval and stops screen shake vibration.
   * @returns {void}
   */
  function clearStage1Timer() {
    clearReadyCheckInterval();
    stopVibration();
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // ============================================================================
  // SECTION 7: DOM Rendering & UI Updates
  // ============================================================================

  /**
   * Renders heart life icons for enemy and user based on current game state.
   * @returns {void}
   */
  function renderLives() {
    const enemyHeartCount = (SystemGameData && SystemGameData.rawState && SystemGameData.rawState.enemy_data) ? SystemGameData.rawState.enemy_data.current_heart : 0;
    const userHeartCount = (SystemGameData && SystemGameData.rawState && SystemGameData.rawState.user_data) ? SystemGameData.rawState.user_data.current_heart : 0;

    if (enemyLivesEl) {
      enemyLivesEl.innerHTML = Array.from({ length: enemyHeartCount }, () => 
        '<span class="heart-icon full-enemy">♥</span>'
      ).join('');
    }

    if (userLivesEl) {
      userLivesEl.innerHTML = Array.from({ length: userHeartCount }, () => 
        '<span class="heart-icon full-user">♥</span>'
      ).join('');
    }
  }

  /**
   * Renders enemy hand unit cards with SystemUnitRegistry modal info resolution.
   * @returns {void}
   */
  function renderEnemyHands() {
    const enemyData = (SystemGameData && SystemGameData.rawState) ? SystemGameData.rawState.enemy_data : null;

    if (enemyHandEl && enemyData && Array.isArray(enemyData.hand_units)) {
      enemyHandEl.innerHTML = enemyData.hand_units.map((unit, index) => `
        <div class="unit-card enemy-unit" data-enemy-index="${index}">
          <button type="button" class="info-btn" aria-label="View Unit Info">?</button>
          <span class="unit-icon">${unit.icon || ''}</span>
          <span class="unit-name">${unit.name || ''}</span>
        </div>
      `).join('');

      enemyHandEl.querySelectorAll('.enemy-unit').forEach(card => {
        const index = parseInt(card.getAttribute('data-enemy-index'), 10);
        const unit = enemyData.hand_units[index];
        const infoBtn = card.querySelector('.info-btn');

        if (infoBtn) {
          infoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            showUnitInfo(unit, infoBtn);
          });
          infoBtn.addEventListener('mouseenter', () => {
            playSound('hover');
          });
        }
      });
    }

    renderUserHand();
  }

  /**
   * Renders player hand unit cards with selection state and SystemUnitRegistry modal info resolution.
   * @returns {void}
   */
  function renderUserHand() {
    if (!userHandEl) return;

    const userData = (SystemGameData && SystemGameData.rawState) ? SystemGameData.rawState.user_data : null;
    if (!userData || !Array.isArray(userData.hand_units)) return;

    userHandEl.innerHTML = userData.hand_units.map((unit, index) => {
      const isDeployed = isUnitDeployedInAnySlot(unit.id, unit.name);
      const isSelected = selectedHandIndex === index;

      let cardClasses = ['unit-card'];
      if (isSelected) cardClasses.push('selected');
      if (isDeployed) cardClasses.push('deployed');

      return `
        <div class="${cardClasses.join(' ')}" data-index="${index}">
          <button type="button" class="info-btn" aria-label="View Unit Info">?</button>
          <span class="unit-icon">${unit.icon || ''}</span>
          <span class="unit-name">${unit.name || ''}</span>
        </div>
      `;
    }).join('');

    userHandEl.querySelectorAll('.unit-card').forEach(card => {
      const index = parseInt(card.getAttribute('data-index'), 10);
      const unit = userData.hand_units[index];
      const infoBtn = card.querySelector('.info-btn');

      if (infoBtn) {
        infoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showUnitInfo(unit, infoBtn);
        });
        infoBtn.addEventListener('mouseenter', (e) => {
          e.stopPropagation();
          playSound('hover');
        });
      }

      card.addEventListener('mouseenter', () => {
        if (!isUnitDeployedInAnySlot(unit.id, unit.name)) {
          playSound('hover');
        }
      });

      card.addEventListener('click', () => {
        if (!unit) return;
        if (isUnitDeployedInAnySlot(unit.id, unit.name)) {
          playSound('error');
          return;
        }

        if (selectedHandIndex === index) {
          selectedHandIndex = null;
          playSound('back');
        } else {
          selectedHandIndex = index;
          playSound('select');
        }

        renderUserHand();
      });
    });

    updateSlotHighlights();
    updateDeploymentPrompts();
  }

  /**
   * Updates the deployment counter pill and context-aware instruction prompt text
   * based on current deployment count and hand selection state.
   * @returns {void}
   */
  function updateDeploymentPrompts() {
    const deployedCount = getDeployedCount();
    const userData = (typeof SystemGameData !== 'undefined' && SystemGameData.rawState)
      ? SystemGameData.rawState.user_data
      : null;

    if (deployBadgeEl) {
      deployBadgeEl.textContent = `${deployedCount} / ${MAX_DEPLOY_LIMIT} DEPLOYED`;
      deployBadgeEl.classList.toggle('full', deployedCount >= MAX_DEPLOY_LIMIT);
    }

    if (instructionTextEl) {
      if (selectedHandIndex !== null) {
        const selectedUnit = userData && Array.isArray(userData.hand_units)
          ? userData.hand_units[selectedHandIndex]
          : null;
        if (selectedUnit) {
          instructionTextEl.textContent = `Click a highlighted arena slot to deploy ${selectedUnit.name}`;
        } else {
          instructionTextEl.textContent = 'Select a unit from your hand to deploy';
        }
      } else if (deployedCount >= MAX_DEPLOY_LIMIT) {
        instructionTextEl.textContent = 'Deployment full — Click READY or click a deployed unit to recall';
      } else {
        instructionTextEl.textContent = 'Select a unit from your hand to deploy';
      }
    }
  }

  /**
   * Renders the arena slot visual state using legacy non-interactive unit templates.
   * @returns {void}
   */
  function renderArenaSlots() {
    Object.keys(deployedSlots).forEach(slotKey => {
      const slotEl = pageEl ? pageEl.querySelector(`[data-slot="${slotKey}"]`) : null;
      if (!slotEl) return;

      const unitData = deployedSlots[slotKey];

      if (unitData) {
        slotEl.classList.add('occupied');
        slotEl.innerHTML = `
          <div class="deployed-unit">
            <span class="unit-icon">${unitData.icon || ''}</span>
            <span class="unit-name">${unitData.name || ''}</span>
          </div>
        `;
      } else {
        slotEl.classList.remove('occupied');
        const formattedLabel = slotKey.replace('-', ' ').toUpperCase();
        slotEl.innerHTML = `
          <div class="slot-placeholder">
            <span class="slot-icon">⚔</span>
            <span class="slot-label">${formattedLabel}</span>
            <span class="slot-sublabel">SLOT</span>
          </div>
        `;
      }
    });
  }

  /**
   * Toggles .target-highlight class on unoccupied arena slots when a hand unit is selected.
   * @returns {void}
   */
  function updateSlotHighlights() {
    const isHandUnitSelected = selectedHandIndex !== null;
    const arenaSlots = pageEl ? pageEl.querySelectorAll('.arena-slot') : [];
    
    arenaSlots.forEach(slot => {
      if (isHandUnitSelected && !slot.classList.contains('occupied')) {
        slot.classList.add('target-highlight');
      } else {
        slot.classList.remove('target-highlight');
      }
    });
  }

  /**
   * Enables or disables the ready button depending on deployed unit count bounds
   * while respecting active tutorial button locks.
   * @returns {void}
   */
  function updateReadyButtonState() {
    if (!btnReady) return;

    const locks = resolveEffectiveTutorialLocks();
    applyButtonDisabledState(btnLogs, locks.logsLocked);
    applyButtonDisabledState(btnSettings, locks.settingsLocked);

    if (locks.readyLocked) {
      applyButtonDisabledState(btnReady, true);
      return;
    }

    if (locks.readyForcedEnabled) {
      applyButtonDisabledState(btnReady, false);
      return;
    }

    const count = getDeployedCount();
    applyButtonDisabledState(btnReady, !(count >= 1 && count <= MAX_DEPLOY_LIMIT));
  }

  // ============================================================================
  // SECTION 8: Interaction Handlers
  // ============================================================================

  /**
   * Handles user interaction with arena slots (unit deployment or unit retrieval).
   * @param {string} slotKey - Key identifier of clicked arena slot (e.g. 'left-front', 'right-back').
   * @returns {void}
   */
  function handleSlotClick(slotKey) {
    const currentSlotData = deployedSlots[slotKey];
    const userData = SystemGameData.rawState.user_data;

    // Unit retrieval from slot
    if (currentSlotData !== null) {
      deployedSlots[slotKey] = null;

      if (userData && Array.isArray(userData.deployed_units)) {
        const index = userData.deployed_units.findIndex(entry => entry.position === slotKey);
        if (index !== -1) {
          userData.deployed_units.splice(index, 1);
        }
      }

      playSound('back');
      renderUserHand();
      renderArenaSlots();
      updateReadyButtonState();
      updateSlotHighlights();
      updateDeploymentPrompts();
      return;
    }

    // Unit deployment to slot
    if (selectedHandIndex !== null) {
      if (getDeployedCount() >= MAX_DEPLOY_LIMIT) {
        playSound('error');
        return;
      }

      if (!userData || !Array.isArray(userData.hand_units) || !userData.hand_units[selectedHandIndex]) {
        playSound('error');
        return;
      }

      const unitToDeploy = userData.hand_units[selectedHandIndex];
      deployedSlots[slotKey] = { ...unitToDeploy };

      if (!Array.isArray(userData.deployed_units)) {
        userData.deployed_units = [];
      }

      userData.deployed_units.push({
        unit: { ...unitToDeploy },
        position: slotKey
      });

      selectedHandIndex = null;

      playSound('confirm');
      renderUserHand();
      renderArenaSlots();
      updateReadyButtonState();
      updateSlotHighlights();
      updateDeploymentPrompts();
    } else {
      playSound('error');
    }
  }

  // ============================================================================
  // SECTION 9: Lifecycle & Event Initialization
  // ============================================================================

  /**
   * Initializes DOM node references and event bindings for Battle Stage 1 page.
   * @returns {void}
   */
  function init() {
    cacheDOM();
    bindEvents();
  }

  /**
   * Caches all DOM element references required by Stage 1 controller.
   * @returns {void}
   */
  function cacheDOM() {
    pageEl = document.getElementById('battle-stage1-page');
    timerTextEl = document.getElementById('stage1-timer-text');
    timerBarEl = document.getElementById('stage1-timer-bar');
    enemyHandEl = document.getElementById('enemy-hand-container');
    userHandEl = document.getElementById('user-hand-container');
    enemyLivesEl = document.getElementById('enemy-lives');
    userLivesEl = document.getElementById('user-lives');
    enemyNameEl = document.getElementById('enemy-name');
    userNameEl = document.getElementById('user-name');
    btnLogs = document.getElementById('btn-stage1-logs');
    btnReady = document.getElementById('btn-stage1-ready');
    btnSettings = document.getElementById('btn-stage1-settings');
    instructionTextEl = document.getElementById('stage1-instruction-text');
    deployBadgeEl = document.getElementById('stage1-deploy-badge');
  }

  /**
   * Binds user event listeners for arena slots, ready button, logs modal, and settings modal.
   * @returns {void}
   */
  function bindEvents() {
    // Arena slot listeners (Deployment / Retrieval & Hover)
    const arenaSlots = pageEl ? pageEl.querySelectorAll('.arena-slot') : [];
    arenaSlots.forEach(slot => {
      slot.addEventListener('click', () => handleSlotClick(slot.getAttribute('data-slot')));
      slot.addEventListener('mouseenter', () => playSound('hover'));
    });

    // Ready Button Listeners (Click & Hover)
    if (btnReady) {
      btnReady.addEventListener('click', function () {
        const locks = resolveEffectiveTutorialLocks();
        if (btnReady.disabled || locks.readyLocked) {
          return;
        }
        triggerReady();
      });
      btnReady.addEventListener('mouseenter', function () {
        const locks = resolveEffectiveTutorialLocks();
        if (!btnReady.disabled && !locks.readyLocked) {
          playSound('hover');
        }
      });
    }

    // Control buttons (Logs)
    if (btnLogs) {
      btnLogs.addEventListener('click', () => {
        const locks = resolveEffectiveTutorialLocks();
        if (btnLogs.disabled || locks.logsLocked) {
          return;
        }
        playSound('uiClick');
        if (typeof ModalLogs !== 'undefined') {
          ModalLogs.open();
        }
      });
      btnLogs.addEventListener('mouseenter', () => {
        const locks = resolveEffectiveTutorialLocks();
        if (!btnLogs.disabled && !locks.logsLocked) {
          playSound('hover');
        }
      });
    }

    // Control buttons (Settings & Surrender Handler)
    if (btnSettings) {
      btnSettings.addEventListener('click', () => {
        const locks = resolveEffectiveTutorialLocks();
        if (btnSettings.disabled || locks.settingsLocked) {
          return;
        }
        playSound('uiClick');
        const settingsModal = root.ModalSettings || window.ModalSettings;
        if (settingsModal) {
          settingsModal.open({
            showForfeit: true,
            onForfeit: function () {
              clearReadyCheckInterval();
              clearStage1Timer();

              // Fail-safe audio cleanup on forfeit
              if (storedMasterVolume !== null) {
                const sysAudio = (typeof SystemAudio !== 'undefined') ? SystemAudio : (root.SystemAudio || window.SystemAudio);
                if (sysAudio && typeof sysAudio.setMasterVolume === 'function') {
                  sysAudio.setMasterVolume(storedMasterVolume);
                }
                storedMasterVolume = null;
              }

              const sysGD = root.SystemGameData || window.SystemGameData;
              let maxHeart = 5;
              let roundCount = 1;

              if (sysGD) {
                if (sysGD.rawState && sysGD.rawState.user_data && typeof sysGD.rawState.user_data.max_heart === 'number') {
                  maxHeart = sysGD.rawState.user_data.max_heart;
                }

                if (typeof sysGD.updateUserData === 'function') {
                  sysGD.updateUserData({ current_life: 0, current_heart: 0 });
                } else if (sysGD.rawState && sysGD.rawState.user_data) {
                  sysGD.rawState.user_data.current_life = 0;
                  sysGD.rawState.user_data.current_heart = 0;
                }

                if (sysGD.rawState && sysGD.rawState.battle_data && sysGD.rawState.battle_data.round_count !== undefined) {
                  roundCount = sysGD.rawState.battle_data.round_count;
                }
              }

              playSound('defeat');
              hide();

              const pageResults = root.PageResults || window.PageResults;
              if (pageResults && typeof pageResults.show === 'function') {
                pageResults.show({
                  outcome: "DEFEAT",
                  flavorText: "You surrendered before entering the arena.",
                  statusTheme: "defeat",
                  stats: [
                    { label: "Rounds Played:", value: roundCount },
                    { label: "Final Hearts:", value: "♥ 0/" + maxHeart, color: "#e74c3c" }
                  ]
                });
              }
            }
          });
        }
      });
      btnSettings.addEventListener('mouseenter', () => {
        const locks = resolveEffectiveTutorialLocks();
        if (!btnSettings.disabled && !locks.settingsLocked) {
          playSound('hover');
        }
      });
    }
  }

  /**
   * Displays Stage 1 view, resets round state, deals player hands, resets slots, and starts timer.
   * @returns {void}
   */
  function show() {
    clearReadyCheckInterval();

    if (!pageEl) init();

    const sysEng = root.SystemEngine || window.SystemEngine;
    if (sysEng && typeof sysEng.prepareRound === 'function') {
      sysEng.prepareRound();
    }

    if (typeof SystemGameData !== 'undefined' && SystemGameData.rawState) {
      if (SystemGameData.rawState.battle_data) {
        MAX_DEPLOY_LIMIT = SystemGameData.rawState.battle_data.stage1_max_deployment;
        MAX_TIMER = SystemGameData.rawState.battle_data.selection_timer_max;
        remainingTime = SystemGameData.rawState.battle_data.selection_timer_current;
      }

      if (enemyNameEl && SystemGameData.rawState.enemy_data) {
        enemyNameEl.textContent = SystemGameData.rawState.enemy_data.name || '';
      }
      if (userNameEl && SystemGameData.rawState.user_data) {
        userNameEl.textContent = SystemGameData.rawState.user_data.name || '';
      }
    }

    renderLives();
    setPlayerHands();

    selectedHandIndex = null;
    Object.keys(deployedSlots).forEach(key => {
      deployedSlots[key] = null;
    });

    if (typeof SystemGameData !== 'undefined' && SystemGameData.rawState) {
      if (SystemGameData.rawState.user_data) {
        SystemGameData.rawState.user_data.deployed_units = [];
      }
      if (SystemGameData.rawState.enemy_data) {
        SystemGameData.rawState.enemy_data.deployed_units = [];
      }
    }

    renderEnemyHands();
    renderArenaSlots();
    updateReadyButtonState();
    syncTutorialButtonLocks();
    updateDeploymentPrompts();
    startTimer();

    pageEl.classList.remove('hidden');
    pageEl.style.display = 'flex';
  }

  /**
   * Hides Stage 1 view, stops timers, clears intervals, and removes screen vibration effects.
   * Restores control button states cleanly and ensures master audio volume is restored.
   * @returns {void}
   */
  function hide() {
    clearReadyCheckInterval();
    clearStage1Timer();
    stopVibration();

    // Clear explicit tutorial lock overrides and cleanly restore control buttons
    tutorialButtonLocks.logsDisabled = null;
    tutorialButtonLocks.settingsDisabled = null;
    tutorialButtonLocks.readyDisabled = null;
    applyButtonDisabledState(btnLogs, false);
    applyButtonDisabledState(btnSettings, false);

    // Fail-safe audio cleanup on hide
    if (storedMasterVolume !== null) {
      const sysAudio = (typeof SystemAudio !== 'undefined') ? SystemAudio : (root.SystemAudio || window.SystemAudio);
      if (sysAudio && typeof sysAudio.setMasterVolume === 'function') {
        sysAudio.setMasterVolume(storedMasterVolume);
      }
      storedMasterVolume = null;
    }

    if (pageEl) {
      pageEl.classList.add('hidden');
      pageEl.style.display = 'none';
    }
  }

  // ============================================================================
  // SECTION 10: Module Export
  // ============================================================================

  return {
    init: init,
    show: show,
    hide: hide,
    setPlayerHands: setPlayerHands,
    setTutorialButtonLocks: setTutorialButtonLocks,
    syncTutorialButtonLocks: syncTutorialButtonLocks
  };
}));