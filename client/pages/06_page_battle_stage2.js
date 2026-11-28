/**
 * 06_page_battle_stage2.js - Battle Stage 2 Controller Module
 *
 * Manages the interactive battle arena (Stage 2), real-time engine execution loop,
 * dynamic health/heart state synchronization, UI element updates, audio feedback,
 * pre-battle countdown sequence, visual damage overlays, pause/unpause state handling,
 * battle resolution navigation, and delegates match history persistence to SystemHistory.
 */

// ============================================================================
// 1. MODULE ENCAPSULATION & UMD WRAPPER
// ============================================================================
(function (root, factory) {
  const exports = factory(root);
  if (typeof define === 'function' && define.amd) {
    // AMD Support
    define([], function () { return exports; });
  } else if (typeof module === 'object' && module.exports) {
    // CommonJS / Node environment support
    module.exports = exports;
    if (typeof globalThis !== 'undefined') globalThis.PageBattleStage2 = exports;
  } else {
    // Global Browser Namespace support
    root.PageBattleStage2 = exports;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // ============================================================================
  // 2. CONSTANTS & SYSTEM CONFIGURATION
  // ============================================================================

  /** @type {number} Duration in milliseconds for stage transition fade overlays */
  const FADE_DURATION_MS = 3000;

  // ============================================================================
  // 3. STATE MANAGEMENT & DOM CACHE VARIABLES
  // ============================================================================

  // --- Character & Battle Numerical States ---
  let enemyLife, enemyMaxLife, userLife, userMaxLife;
  // Heart state variables tracking remaining lives per round
  let userHeart, userMaxHeart, enemyHeart, enemyMaxHeart;
  /** @type {boolean} Flag indicating whether DOM initialization has completed */
  let isInitialized = false;

  // --- Pause, Countdown & Tutorial States ---
  /** @type {boolean} Flag tracking whether battle simulation or countdown is currently paused */
  let isBattlePaused = false;
  /** @type {boolean} Flag locking LOGS and SETTINGS buttons during tutorial combat steps */
  let tutorialControlsLocked = false;
  /** @type {boolean} Flag deferring battle resolution transition until tutorial step 15 completes */
  let pendingTutorialEndBattle = false;
  /** @type {number} Tracks remaining seconds in pre-battle countdown for pause/resume accuracy */
  let countdownRemainingSeconds = 3;
  /** @type {Function|null} Reference to countdown completion callback function */
  let countdownOnCompleteCallback = null;

  // --- Animation, Timer & Overlay States ---
  let animFrameId = null;
  let countdownOverlay = null;
  let countdownDisplay = null;
  let countdownInterval = null;
  let isCountdownActive = false;
  let bloodOverlayEl = null;
  let bloodOverlayTimeout = null;
  let resizeObserver = null;

  // --- DOM Element Reference Cache ---
  let pageEl = null;
  let enemyNameEl = null;
  let userNameEl = null;
  let enemyLifeText = null;
  let enemyLifeBar = null;
  let userLifeText = null;
  let userLifeBar = null;
  let userHeartsIndicator = null;
  let enemyHeartsIndicator = null;
  let btnLogs = null;
  let btnSettings = null;
  let layoutCanvas = null;
  let battleCanvas = null;

  // ============================================================================
  // 4. AUDIO & SFX HELPERS
  // ============================================================================

  /**
   * Safely triggers sound effects via SystemAudio or window.SystemAudio.
   *
   * @param {string} sfxName - The name/key of the sound effect to play.
   * @param {Object} [options] - Optional settings passed to the sound engine (e.g., volume, pitch).
   * @returns {void}
   * @sideeffects Triggers audio playback through the audio system if available.
   */
  function playSFX(sfxName, options) {
    const sysAudio = root.SystemAudio || window.SystemAudio;
    if (sysAudio) {
      if (typeof sysAudio.playSFX === 'function') sysAudio.playSFX(sfxName, options);
      else if (typeof sysAudio.playSfx === 'function') sysAudio.playSfx(sfxName, options);
    }
  }

  /**
   * Checks whether the interactive tutorial modal is currently active.
   *
   * @returns {boolean} True if ModalTutorial is active, false otherwise.
   */
  function isTutorialActive() {
    const tut = root.ModalTutorial || window.ModalTutorial;
    return Boolean(tut && typeof tut.isActive === 'function' && tut.isActive());
  }

  /**
   * Locks or unlocks the Stage 2 control buttons (`btnLogs` and `btnSettings`) during tutorial steps.
   *
   * @param {boolean} isLocked - Whether the control buttons should be disabled/locked.
   * @returns {void}
   * @sideeffects Updates `tutorialControlsLocked` and sets `.disabled` on `btnLogs` and `btnSettings`.
   */
  function setTutorialControlsLocked(isLocked) {
    tutorialControlsLocked = Boolean(isLocked);
    if (btnLogs) {
      btnLogs.disabled = tutorialControlsLocked;
    }
    if (btnSettings) {
      btnSettings.disabled = tutorialControlsLocked;
    }
  }

  // ============================================================================
  // 5. PAUSE & RESUME STATE CONTROL
  // ============================================================================

  /**
   * Pauses the Battle Stage 2 engine simulation loop and pre-battle countdown timer.
   *
   * @returns {void}
   * @sideeffects Sets isBattlePaused to true and clears active countdown interval timer if running.
   */
  function pause() {
    isBattlePaused = true;

    if (isCountdownActive && countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  }

  /**
   * Unpauses / resumes the Battle Stage 2 engine simulation loop and pre-battle countdown timer.
   * If a tutorial battle end transition was deferred when life reached 0, executes it now.
   *
   * @returns {void}
   * @sideeffects Sets isBattlePaused to false and resumes countdown timer or completes deferred tutorial battle transition.
   */
  function unpause() {
    if (!isBattlePaused) return;
    isBattlePaused = false;

    if (pendingTutorialEndBattle) {
      pendingTutorialEndBattle = false;
      endBattleStage2();
      return;
    }

    if (isCountdownActive && !countdownInterval && countdownRemainingSeconds > 0) {
      resumeCountdownTimer();
    }
  }

  /**
   * Explicitly completes a deferred battle resolution transition when triggered by the tutorial
   * (e.g., when clicking NEXT on Step 15 of 16).
   *
   * @returns {void}
   * @sideeffects Clears `pendingTutorialEndBattle`, resets `isBattlePaused`, and triggers `endBattleStage2()`.
   */
  function completeTutorialBattleTransition() {
    pendingTutorialEndBattle = false;
    isBattlePaused = false;
    endBattleStage2();
  }

  // ============================================================================
  // 6. DOM INITIALIZATION & OVERLAY GENERATORS
  // ============================================================================

  /**
   * Initializes DOM element references and sets up global event bindings, hover SFX,
   * modal triggers, settings forfeit callback, and canvas resize listeners.
   *
   * @returns {void}
   * @sideeffects Queries DOM, caches elements, attaches event listeners, and instantiates ResizeObserver.
   */
  function init() {
    if (isInitialized) return;

    pageEl = document.getElementById('battle-stage2-page');
    if (!pageEl) return;

    // Cache character header and health DOM nodes
    enemyNameEl = pageEl.querySelector('#enemy-name') || document.getElementById('enemy-name');
    userNameEl = pageEl.querySelector('#user-name') || document.getElementById('user-name');
    enemyLifeText = pageEl.querySelector('#enemy-life-text') || document.getElementById('enemy-life-text');
    enemyLifeBar = pageEl.querySelector('#enemy-life-bar') || document.getElementById('enemy-life-bar');
    userLifeText = pageEl.querySelector('#user-life-text') || document.getElementById('user-life-text');
    userLifeBar = pageEl.querySelector('#user-life-bar') || document.getElementById('user-life-bar');
    
    // Cache heart indicators DOM nodes
    userHeartsIndicator = pageEl.querySelector('#user-hearts-indicator') || document.getElementById('user-hearts-indicator');
    enemyHeartsIndicator = pageEl.querySelector('#enemy-hearts-indicator') || document.getElementById('enemy-hearts-indicator');

    // Cache interactive control buttons and graphics elements
    btnLogs = pageEl.querySelector('#btn-stage2-logs') || document.getElementById('btn-stage2-logs');
    btnSettings = pageEl.querySelector('#btn-stage2-settings') || document.getElementById('btn-stage2-settings');
    layoutCanvas = pageEl.querySelector('#arena-layout-canvas') || document.getElementById('arena-layout-canvas');
    battleCanvas = pageEl.querySelector('#arena-battle-canvas') || document.getElementById('arena-battle-canvas');
    bloodOverlayEl = pageEl.querySelector('#blood-damage-overlay') || document.getElementById('blood-damage-overlay');

    // Sync initial lock state if set prior to init()
    if (btnLogs) btnLogs.disabled = tutorialControlsLocked;
    if (btnSettings) btnSettings.disabled = tutorialControlsLocked;

    // Attach hover sound effects to all interactive buttons on the page
    const buttons = pageEl.querySelectorAll('button, .stage2-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('mouseenter', function () {
        if (btn.disabled || tutorialControlsLocked) return;
        playSFX('hover');
      });
    });

    // Setup action log modal listener with pause/unpause integration
    if (btnLogs) {
      btnLogs.addEventListener('click', function () {
        if (tutorialControlsLocked || btnLogs.disabled) return;
        playSFX('click');
        pause();
        const logsModal = root.ModalLogs || window.ModalLogs;
        if (logsModal && typeof logsModal.open === 'function') {
          logsModal.open({
            onClose: function () {
              unpause();
            }
          });
        }
      });
    }

    // Setup settings modal listener with forfeit and pause/unpause integration
    if (btnSettings) {
      btnSettings.addEventListener('click', function () {
        if (tutorialControlsLocked || btnSettings.disabled) return;
        playSFX('click');
        pause();
        const settingsModal = root.ModalSettings || window.ModalSettings;
        if (settingsModal && typeof settingsModal.open === 'function') {
          settingsModal.open({
            showForfeit: true,
            onForfeit: function () {
              // Cancel active animation frame loop if running
              if (animFrameId) {
                cancelAnimationFrame(animFrameId);
                animFrameId = null;
              }

              // Clear active countdown interval if running
              if (countdownInterval) {
                clearInterval(countdownInterval);
                countdownInterval = null;
              }

              // Reset pause, countdown, and tutorial pending flags
              isBattlePaused = false;
              isCountdownActive = false;
              pendingTutorialEndBattle = false;

              // Zero user states and reflect defeat immediately
              userLife = 0;
              userHeart = 0;
              saveDataToSystem();
              updateLifeUI();

              // Record forfeit outcome prior to result page transition
              const sysHistory = root.SystemHistory || window.SystemHistory;
              if (sysHistory && typeof sysHistory.saveMatchHistory === 'function') {
                sysHistory.saveMatchHistory({ userLife: userLife, enemyLife: enemyLife });
              }
              showResultPage("DEFEAT", "YOU FORFEITED THE MATCH!", "defeat", "#e74c3c");
            },
            onClose: function () {
              unpause();
            },
            onCancel: function () {
              unpause();
            }
          });
        }
      });
    }

    // Attach ResizeObserver to keep canvas drawing buffer sharp and responsive matching container bounds
    if (window.ResizeObserver && layoutCanvas && layoutCanvas.parentElement) {
      resizeObserver = new ResizeObserver(() => {
        syncCanvasResolution();
      });
      resizeObserver.observe(layoutCanvas.parentElement);
    } else {
      window.addEventListener('resize', syncCanvasResolution);
    }

    isInitialized = true;
  }

  /**
   * Lazily creates or retrieves the `#blood-damage-overlay` element.
   *
   * @returns {HTMLElement|null} The cached or freshly created blood overlay DOM element.
   * @sideeffects Appends `#blood-damage-overlay` element to the page container or document body if missing.
   */
  function ensureBloodOverlay() {
    if (bloodOverlayEl) return bloodOverlayEl;
    bloodOverlayEl = document.getElementById('blood-damage-overlay');
    if (!bloodOverlayEl) {
      bloodOverlayEl = document.createElement('div');
      bloodOverlayEl.id = 'blood-damage-overlay';
      bloodOverlayEl.className = 'blood-damage-overlay';
      if (pageEl) {
        pageEl.appendChild(bloodOverlayEl);
      } else {
        document.body.appendChild(bloodOverlayEl);
      }
    }
    return bloodOverlayEl;
  }

  /**
   * Lazily creates or retrieves the `#battle-stage2-countdown-overlay` element.
   *
   * @returns {void}
   * @sideeffects Appends countdown overlay structure to `.battle-stage2-container` or `pageEl` if missing.
   */
  function ensureCountdownOverlay() {
    if (countdownOverlay) return;

    countdownOverlay = document.createElement('div');
    countdownOverlay.id = 'battle-stage2-countdown-overlay';
    countdownOverlay.className = 'battle-stage2-overlay hidden';
    countdownOverlay.innerHTML = `
        <div id="battle-stage2-countdown-number" class="countdown-display">3</div>
        <div class="countdown-label">PREPARE FOR BATTLE</div>
    `;

    const container = pageEl || document.querySelector('.battle-stage2-container');
    if (container) {
      container.appendChild(countdownOverlay);
      countdownDisplay = countdownOverlay.querySelector('#battle-stage2-countdown-number');
    }
  }

  // ============================================================================
  // 7. CANVAS & GRAPHICS RENDERING UTILITIES
  // ============================================================================

  /**
   * Dynamically resizes HTML5 canvas pixel buffers to match container bounds and device pixel ratio (DPR),
   * and forwards spatial viewport metrics to EngineRendering.
   *
   * @returns {void}
   * @sideeffects Updates width and height properties of layoutCanvas and battleCanvas, invokes EngineRendering.setViewportMetrics, triggering grid redrawing.
   */
  function syncCanvasResolution() {
    if (!layoutCanvas || !battleCanvas) return;
    const arenaContainer = layoutCanvas.parentElement;
    if (!arenaContainer) return;

    const rect = arenaContainer.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = window.devicePixelRatio || 1;
      const displayWidth = Math.round(rect.width * dpr);
      const displayHeight = Math.round(rect.height * dpr);

      if (layoutCanvas.width !== displayWidth || layoutCanvas.height !== displayHeight) {
        // Scale hardware buffer for high-DPI rendering crispness
        layoutCanvas.width = displayWidth;
        layoutCanvas.height = displayHeight;
        battleCanvas.width = displayWidth;
        battleCanvas.height = displayHeight;

        // Pass spatial viewport metrics to rendering engine
        const sysRendering = root.EngineRendering || window.EngineRendering;
        if (sysRendering && typeof sysRendering.setViewportMetrics === 'function') {
          sysRendering.setViewportMetrics({
            cssWidth: rect.width,
            cssHeight: rect.height,
            dpr: dpr
          });
        }

        renderStaticGrid();
      }
    }
  }

  /**
   * Renders the 16x20 dark brown checkered grid onto the layout canvas with dashed center crosshair lines.
   *
   * @returns {void}
   * @sideeffects Clears and draws grid pattern onto layoutCanvas context.
   */
  function renderStaticGrid() {
    if (!layoutCanvas) return;
    const ctx = layoutCanvas.getContext('2d');
    const width = layoutCanvas.width;
    const height = layoutCanvas.height;

    const cols = 16;
    const rows = 20;
    const tileWidth = width / cols;
    const tileHeight = height / rows;

    ctx.clearRect(0, 0, width, height);

    // Render alternating 16x20 checkered tile pattern with warm brown tones from image
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const isEven = (r + c) % 2 === 0;
        ctx.fillStyle = isEven ? '#21130b' : '#2f1e10';
        ctx.fillRect(c * tileWidth, r * tileHeight, tileWidth, tileHeight);
      }
    }

    // Render center vertical and horizontal dashed crosshair lines
    ctx.save();
    ctx.strokeStyle = '#f3d078';
    ctx.lineWidth = Math.max(1, Math.round(width / 200));
    ctx.setLineDash([6, 6]);

    ctx.beginPath();
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, height);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    ctx.restore();
  }

  // ============================================================================
  // 8. SYSTEM DATA SYNCHRONIZATION & UI UPDATES
  // ============================================================================

  /**
   * Reads user and enemy life and heart stats from the system data provider (`SystemGameData`).
   *
   * @returns {void}
   * @sideeffects Updates internal life/heart state variables and DOM text content for character names.
   */
  function loadDataFromSystem() {
    const sysGD = root.SystemGameData || window.SystemGameData;
    if (!sysGD) return;

    const userData = sysGD.get('user_data');
    const enemyData = sysGD.get('enemy_data');

    if (userData) {
      if (userData.name && userNameEl) {
        userNameEl.textContent = userData.name;
      }
      if (typeof userData.max_life === 'number') userMaxLife = userData.max_life;
      if (typeof userData.current_life === 'number') userLife = userData.current_life;
      if (typeof userData.max_heart === 'number') userMaxHeart = userData.max_heart;
      if (typeof userData.current_heart === 'number') userHeart = userData.current_heart;
    }

    if (enemyData) {
      if (enemyData.name && enemyNameEl) {
        enemyNameEl.textContent = enemyData.name;
      }
      if (typeof enemyData.max_life === 'number') enemyMaxLife = enemyData.max_life;
      if (typeof enemyData.current_life === 'number') enemyLife = enemyData.current_life;
      if (typeof enemyData.max_heart === 'number') enemyMaxHeart = enemyData.max_heart;
      if (typeof enemyData.current_heart === 'number') enemyHeart = enemyData.current_heart;
    }
  }

  /**
   * Writes current internal user and enemy life and heart stats back to `SystemGameData`.
   *
   * @returns {void}
   * @sideeffects Calls updateUserData and updateEnemyData on SystemGameData.
   */
  function saveDataToSystem() {
    const sysGD = root.SystemGameData || window.SystemGameData;
    if (!sysGD) return;

    sysGD.updateUserData({
      current_life: userLife,
      max_life: userMaxLife,
      current_heart: userHeart,
      max_heart: userMaxHeart
    });

    sysGD.updateEnemyData({
      current_life: enemyLife,
      max_life: enemyMaxLife,
      current_heart: enemyHeart,
      max_heart: enemyMaxHeart
    });
  }

  /**
   * Re-renders heart icons in DOM indicators based on current state variables.
   *
   * @returns {void}
   * @sideeffects Clears and updates inner HTML of userHeartsIndicator and enemyHeartsIndicator nodes.
   */
  function updateHeartsUI() {
    if (userHeartsIndicator) {
      userHeartsIndicator.innerHTML = '';
      const count = Math.max(0, userHeart);
      for (let i = 0; i < count; i++) {
        const heartSpan = document.createElement('span');
        heartSpan.className = 'heart-icon';
        heartSpan.textContent = '♥';
        userHeartsIndicator.appendChild(heartSpan);
      }
    }

    if (enemyHeartsIndicator) {
      enemyHeartsIndicator.innerHTML = '';
      const count = Math.max(0, enemyHeart);
      for (let i = 0; i < count; i++) {
        const heartSpan = document.createElement('span');
        heartSpan.className = 'heart-icon';
        heartSpan.textContent = '♥';
        enemyHeartsIndicator.appendChild(heartSpan);
      }
    }
  }

  /**
   * Re-calculates health percentages, updates life text and progress bars, updates hearts UI, and persists data.
   *
   * @returns {void}
   * @sideeffects Modifies DOM health bar widths, text values, and invokes updateHeartsUI and saveDataToSystem.
   */
  function updateLifeUI() {
    if (enemyLifeText && enemyLifeBar) {
      enemyLifeText.textContent = `${enemyLife} / ${enemyMaxLife}`;
      const enemyPercent = enemyMaxLife > 0 ? Math.min(100, Math.max(0, (enemyLife / enemyMaxLife) * 100)) : 0;
      enemyLifeBar.style.width = `${enemyPercent}%`;
    }

    if (userLifeText && userLifeBar) {
      userLifeText.textContent = `${userLife} / ${userMaxLife}`;
      const userPercent = userMaxLife > 0 ? Math.min(100, Math.max(0, (userLife / userMaxLife) * 100)) : 0;
      userLifeBar.style.width = `${userPercent}%`;
    }

    updateHeartsUI();
    saveDataToSystem();
  }

  /**
   * Setter for heart stats with automatic UI refresh.
   *
   * @param {'user'|'enemy'} side - Target side ('user' or 'enemy').
   * @param {number} [currentHeart] - Current heart count to set.
   * @param {number} [maxHeart] - Maximum heart count to set.
   * @returns {void}
   * @sideeffects Updates state variables and calls updateLifeUI.
   */
  function setHearts(side, currentHeart, maxHeart) {
    if (side === 'user') {
      if (typeof maxHeart === 'number') userMaxHeart = maxHeart;
      if (typeof currentHeart === 'number') userHeart = currentHeart;
    } else if (side === 'enemy') {
      if (typeof maxHeart === 'number') enemyMaxHeart = maxHeart;
      if (typeof currentHeart === 'number') enemyHeart = currentHeart;
    }
    updateLifeUI();
  }

  /**
   * Setter for life stats with automatic UI refresh.
   *
   * @param {'user'|'enemy'} side - Target side ('user' or 'enemy').
   * @param {number} [currentHp] - Current life HP points to set.
   * @param {number} [maxHp] - Maximum life HP points to set.
   * @returns {void}
   * @sideeffects Updates state variables and calls updateLifeUI.
   */
  function setLife(side, currentHp, maxHp) {
    if (side === 'user') {
      if (typeof maxHp === 'number') userMaxLife = maxHp;
      if (typeof currentHp === 'number') userLife = currentHp;
    } else if (side === 'enemy') {
      if (typeof maxHp === 'number') enemyMaxLife = maxHp;
      if (typeof currentHp === 'number') enemyLife = currentHp;
    }
    updateLifeUI();
  }

  // ============================================================================
  // 9. BATTLE ENGINE & ANIMATION LOOP
  // ============================================================================

  /**
   * Initializes `SystemEngine`, loads current game data, and syncs UI.
   *
   * @returns {void}
   * @sideeffects Triggers SystemEngine.init(), loads system data, and refreshes life UI.
   */
  function initializeEngine() {
    const sysEng = root.SystemEngine || window.SystemEngine;
    if (sysEng && typeof sysEng.init === 'function') {
      sysEng.init();
    }

    loadDataFromSystem();
    updateLifeUI();
  }

  /**
   * Triggers flash visual damage overlay effect (`#blood-damage-overlay`).
   *
   * @returns {void}
   * @sideeffects Adds CSS class 'active' to overlay and sets 250ms cleanup timer.
   */
  function triggerBloodOverlay() {
    const overlay = ensureBloodOverlay();
    if (!overlay) return;

    if (bloodOverlayTimeout) {
      clearTimeout(bloodOverlayTimeout);
      bloodOverlayTimeout = null;
    }

    overlay.classList.add('active');

    bloodOverlayTimeout = setTimeout(function () {
      overlay.classList.remove('active');
      bloodOverlayTimeout = null;
    }, 250);
  }

  /**
   * Internal helper to start or resume the pre-battle countdown interval timer.
   *
   * @returns {void}
   * @sideeffects Sets countdownInterval, updates countdown UI display, plays audio ticks, and executes completion callback.
   */
  function resumeCountdownTimer() {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }

    countdownInterval = setInterval(() => {
      if (isBattlePaused) return;

      countdownRemainingSeconds--;

      if (countdownRemainingSeconds > 0) {
        if (countdownDisplay) countdownDisplay.textContent = countdownRemainingSeconds;
        playSFX('countdown_tick');
      } else {
        clearInterval(countdownInterval);
        countdownInterval = null;
        isCountdownActive = false;

        playSFX('battle_start');

        if (countdownOverlay) countdownOverlay.classList.add('hidden');
        if (pageEl) pageEl.classList.remove('controls-disabled');
        if (btnLogs) btnLogs.disabled = tutorialControlsLocked;
        if (btnSettings) btnSettings.disabled = tutorialControlsLocked;

        const onComplete = countdownOnCompleteCallback;
        countdownOnCompleteCallback = null;

        if (typeof onComplete === 'function') {
          onComplete();
        }
      }
    }, 1000);
  }

  /**
   * Executes 3-second pre-battle countdown sequence with tick audio and UI controls locking.
   * Tracks remaining seconds in module-level state so countdown pauses and resumes accurately.
   *
   * @param {Function} [onComplete] - Callback function executed upon countdown completion.
   * @returns {void}
   * @sideeffects Sets up setInterval timer, plays countdown audio, and executes callback upon completion.
   */
  function startStartCountdown(onComplete) {
    ensureCountdownOverlay();

    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }

    if (typeof onComplete === 'function') {
      countdownOnCompleteCallback = onComplete;
    }

    isCountdownActive = true;
    countdownRemainingSeconds = 3;

    if (countdownOverlay) countdownOverlay.classList.remove('hidden');
    if (pageEl) pageEl.classList.add('controls-disabled');
    if (btnLogs) btnLogs.disabled = tutorialControlsLocked;
    if (btnSettings) btnSettings.disabled = tutorialControlsLocked;

    if (countdownDisplay) countdownDisplay.textContent = countdownRemainingSeconds;

    if (isBattlePaused) return;

    playSFX('countdown_tick');
    resumeCountdownTimer();
  }

  /**
   * Core `requestAnimationFrame` loop driving battle progression, damage threshold detection,
   * heart deductions on life depletion, and game-over state checks.
   * Skips execution passes while `isBattlePaused` is true, keeping the loop active.
   *
   * @returns {void}
   * @sideeffects Delegates battle start time capture to SystemHistory, schedules frame loops, executes SystemEngine.run, updates stats, triggers blood overlays, and calls endBattleStage2 (or defers it during tutorial).
   */
  function runEngine() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }

    // Capture exact clock time when combat begins after countdown completion
    const sysHistory = root.SystemHistory || window.SystemHistory;
    if (sysHistory && typeof sysHistory.captureBattleStartTime === 'function') {
      sysHistory.captureBattleStartTime(true);
    }

    loadDataFromSystem();
    updateLifeUI();

    function loop() {
      if (isBattlePaused) {
        animFrameId = requestAnimationFrame(loop);
        return;
      }

      loadDataFromSystem();

      // Continue execution while both user and enemy are alive
      if (userLife >= 1 && enemyLife >= 1) {
        const previousUserLife = userLife;

        const sysEng = root.SystemEngine || window.SystemEngine;
        if (sysEng && typeof sysEng.run === 'function') {
          sysEng.run();
        }

        // Retrieve updated current_life directly from SystemGameData
        loadDataFromSystem();
        updateLifeUI();

        // Retrieve minimum damage threshold for damage overlay trigger
        const sysGD = root.SystemGameData || window.SystemGameData;
        const battleData = sysGD ? (typeof sysGD.get === 'function' ? sysGD.get('battle_data') : sysGD.battle_data) : null;
        const minDamageThreshold = (battleData && typeof battleData.damageOverlay_minimum_damage === 'number')
          ? battleData.damageOverlay_minimum_damage
          : 5;

        // Calculate damage taken by user in this frame step directly from state difference
        const damageDealt = previousUserLife - userLife;

        if (damageDealt > minDamageThreshold) {
          triggerBloodOverlay();
        }

        animFrameId = requestAnimationFrame(loop);
      } else {
        // Battle step complete: cancel loop frame and evaluate heart deductions
        if (animFrameId) {
          cancelAnimationFrame(animFrameId);
          animFrameId = null;
        }

        if (userLife <= 0) {
          userHeart = Math.max(0, userHeart - 1);
        }
        if (enemyLife <= 0) {
          enemyHeart = Math.max(0, enemyHeart - 1);
        }

        saveDataToSystem();
        updateHeartsUI();

        if (isTutorialActive()) {
          pendingTutorialEndBattle = true;
          pause();
          return;
        }

        endBattleStage2();
      }
    }

    animFrameId = requestAnimationFrame(loop);
  }

  // ============================================================================
  // 10. NAVIGATION & BATTLE RESOLUTION CONTROLLERS
  // ============================================================================


  /**
   * Handles fade overlay animations, disables UI controls, and executes exit callback upon completion.
   *
   * @param {Function} [onComplete] - Callback function executed after fade animation completes.
   * @returns {void}
   * @sideeffects Disables UI buttons, appends/animates fade overlay, and invokes hide() and callback.
   */
  function transitionAndExit(onComplete) {
    if (pageEl) {
      pageEl.classList.add('controls-disabled');
    }
    if (btnLogs) btnLogs.disabled = true;
    if (btnSettings) btnSettings.disabled = true;

    let fadeOverlay = document.getElementById('battle-stage2-fade-overlay');

    if (!fadeOverlay) {
      fadeOverlay = document.createElement('div');
      fadeOverlay.id = 'battle-stage2-fade-overlay';
      fadeOverlay.className = 'battle-stage2-fade-overlay';
      if (pageEl) {
        pageEl.appendChild(fadeOverlay);
      } else {
        document.body.appendChild(fadeOverlay);
      }
    }

    fadeOverlay.style.display = 'block';
    fadeOverlay.style.pointerEvents = 'auto';
    void fadeOverlay.offsetWidth; // Force layout recalculation to trigger CSS transition reliably

    fadeOverlay.classList.add('active');

    setTimeout(function () {
      hide();

      if (typeof onComplete === 'function') {
        onComplete();
      }

      setTimeout(function () {
        if (fadeOverlay) {
          fadeOverlay.classList.remove('active');
          fadeOverlay.style.display = 'none';
        }
      }, 100);
    }, FADE_DURATION_MS);
  }

  /**
   * Records round match history via SystemHistory, determines win/loss/draw outcome based on remaining hearts,
   * and routes to outcome page or Stage 1.
   *
   * @returns {void}
   * @sideeffects Delegates match history snapshot persistence to SystemHistory, then routes to PageBattleStage1 or showResultPage.
   */
  function endBattleStage2() {
    // Record complete round history before Stage 1 or Results transitions modify unit arrays
    const sysHistory = root.SystemHistory || window.SystemHistory;
    if (sysHistory && typeof sysHistory.saveMatchHistory === 'function') {
      sysHistory.saveMatchHistory({ userLife: userLife, enemyLife: enemyLife });
    }

    // If both combatants retain hearts, loop back to Stage 1
    if (userHeart >= 1 && enemyHeart >= 1) {
      transitionAndExit(function () {
        const stage1 = root.PageBattleStage1 || window.PageBattleStage1;
        if (stage1 && typeof stage1.show === 'function') {
          stage1.show();
        }
      });
      return;
    }
    // Defeat condition: User depleted all hearts while enemy retains hearts
    if (userHeart <= 0 && enemyHeart >= 1) {
      showResultPage("DEFEAT", "YOUR ARMY WAS OVERWHELMED", "defeat", "#e74c3c");
      return;
    }
    // Victory condition: Enemy depleted all hearts while user retains hearts
    if (enemyHeart <= 0 && userHeart >= 1) {
      showResultPage("VICTORY", "YOUR ARMY PREVAILED IN BATTLE", "victory", "#2ecc71");
      return;
    }
    // Draw condition: Both combatants depleted all hearts simultaneously
    if (userHeart <= 0 && enemyHeart <= 0) {
      showResultPage("DRAW", "YOUR ARMY AND THE ENEMY WAS BOTH OVERWHELMED", "defeat", "#e74c3c");
      return;
    }
  }

  /**
   * Prepares statistical payload and performs transition to `PageResults`.
   *
   * @param {string} p_outcome - Outcome title text (e.g. "VICTORY", "DEFEAT", "DRAW").
   * @param {string} p_flavortext - Descriptive flavor summary.
   * @param {string} p_theme - Sound effect / visual theme key ("victory" or "defeat").
   * @param {string} p_color - Hex color code for UI stat highlighting.
   * @returns {void}
   * @sideeffects Plays audio theme, initiates exit transition, and opens PageResults.
   */
  function showResultPage(p_outcome, p_flavortext, p_theme, p_color) {
    const sysGD = root.SystemGameData || window.SystemGameData;
    const roundCount = (sysGD && sysGD.get('battle_data')) ? sysGD.get('battle_data').round_count : 1;

    const resultData = {
      outcome: p_outcome,
      flavorText: p_flavortext,
      statusTheme: p_theme,
      stats: [
        {
          label: "Rounds Played:",
          value: roundCount
        },
        {
          label: "Final Hearts:",
          value: `♥ ${userHeart}/${userMaxHeart}`,
          color: p_color
        }
      ]
    };

    playSFX(p_theme);

    transitionAndExit(function () {
      const resultsPage = root.PageResults || window.PageResults;
      if (resultsPage && typeof resultsPage.show === 'function') {
        resultsPage.show(resultData);
      }
    });
  }

  /**
   * Public module display trigger (initializes, resets round history tracking via SystemHistory, syncs canvas resolution, renders grid, and starts countdown).
   *
   * @returns {void}
   * @sideeffects Reveals DOM elements, resets round history state via SystemHistory, updates layout resolutions, renders canvas graphics, and starts countdown loop.
   */
  function show() {
    if (!isInitialized) init();

    // Reset round timing, history guard, pause state, countdown state, and active callbacks
    const sysHistory = root.SystemHistory || window.SystemHistory;
    if (sysHistory && typeof sysHistory.resetRoundTracking === 'function') {
      sysHistory.resetRoundTracking();
    }
    isBattlePaused = false;
    pendingTutorialEndBattle = false;
    isCountdownActive = false;
    countdownRemainingSeconds = 3;
    countdownOnCompleteCallback = null;

    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    if (bloodOverlayTimeout) {
      clearTimeout(bloodOverlayTimeout);
      bloodOverlayTimeout = null;
    }

    if (pageEl) {
      pageEl.classList.remove('hidden');
      pageEl.style.display = 'flex';
    }

    if (isTutorialActive()) {
      setTutorialControlsLocked(true);
    } else {
      setTutorialControlsLocked(false);
    }

    syncCanvasResolution();
    initializeEngine();
    renderStaticGrid();

    if (sysHistory && typeof sysHistory.captureBattleStartTime === 'function') {
      sysHistory.captureBattleStartTime(false);
    }

    startStartCountdown(function () {
      runEngine();
    });
  }

  /**
   * Public module hide trigger (cancels animation loops, timers, overlays, closes open modals, and resets element displays).
   *
   * @returns {void}
   * @sideeffects Cancels animation frame requests, stops timers, hides page element, closes modals, resets round history state via SystemHistory, and re-enables UI buttons.
   */
  function hide() {
    const sysHistory = root.SystemHistory || window.SystemHistory;
    if (sysHistory && typeof sysHistory.resetRoundTracking === 'function') {
      sysHistory.resetRoundTracking();
    }
    isBattlePaused = false;
    pendingTutorialEndBattle = false;
    isCountdownActive = false;
    countdownRemainingSeconds = 3;
    countdownOnCompleteCallback = null;

    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    if (bloodOverlayTimeout) {
      clearTimeout(bloodOverlayTimeout);
      bloodOverlayTimeout = null;
    }
    if (bloodOverlayEl) {
      bloodOverlayEl.classList.remove('active');
    }

    // Safely close any active open modals without triggering pending unpause callbacks
    const logsModal = root.ModalLogs || window.ModalLogs;
    if (logsModal && typeof logsModal.close === 'function') {
      logsModal.close();
    }

    const settingsModal = root.ModalSettings || window.ModalSettings;
    if (settingsModal && typeof settingsModal.close === 'function') {
      settingsModal.close();
    } else if (settingsModal && typeof settingsModal.hide === 'function') {
      settingsModal.hide();
    }

    if (pageEl) {
      pageEl.classList.remove('controls-disabled');
      pageEl.classList.add('hidden');
      pageEl.style.display = 'none';
    }
    setTutorialControlsLocked(false);
  }

  // ============================================================================
  // 11. PUBLIC API EXPORTS
  // ============================================================================
  return {
    init: init,
    show: show,
    hide: hide,
    pause: pause,
    unpause: unpause,
    get isPaused() {
      return isBattlePaused;
    },
    setTutorialControlsLocked: setTutorialControlsLocked,
    get isTutorialControlsLocked() {
      return tutorialControlsLocked;
    },
    completeTutorialBattleTransition: completeTutorialBattleTransition,
    syncCanvasResolution: syncCanvasResolution,
    initializeEngine: initializeEngine,
    runEngine: runEngine,
    loadDataFromSystem: loadDataFromSystem,
    saveDataToSystem: saveDataToSystem,
    updateLifeUI: updateLifeUI,
    updateHeartsUI: updateHeartsUI,
    triggerBloodOverlay: triggerBloodOverlay,
    setLife: setLife,
    setHearts: setHearts,
    endBattleStage2: endBattleStage2,
    transitionAndExit: transitionAndExit
  };
}));