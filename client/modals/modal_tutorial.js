/**
 * modal_tutorial.js
 * Self-contained UMD Interactive 3-Phase Tutorial Controller
 *
 * Phases:
 *  1. Loadout Editing (PageLoadout)
 *  2. Battle Stage 1 Deployment (PageBattleStage1)
 *  3. Battle Stage 2 Real-Time Combat & Results (PageBattleStage2 & PageResults)
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var api = factory();
    if (typeof globalThis !== 'undefined') globalThis.ModalTutorial = api;
    if (typeof window !== 'undefined') window.ModalTutorial = api;
    if (root) root.ModalTutorial = api;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // =========================================================================
  // CONSTANTS & DETERMINISTIC ROSTER SEEDS
  // =========================================================================
  var PREFERRED_USER_IDS = ['001', '002', '003', '005', '007', '008', '013', '015'];
  var PREFERRED_ENEMY_IDS = ['002', '005', '003', '008', '001', '015', '007', '013'];

  var HEART_LOSS_ANIM_CLASS = 'tutorial-heart-loss-loop';
  var HEART_REDUCING_CLASS = 'tutorial-heart-reducing';
  var HEART_SHRINKING_CLASS = 'heart-shrinking';
  var DUAL_HUD_HIGHLIGHT_CLASS = 'dual-hud-highlight';
  var HUD_ELEVATED_CLASS = 'tutorial-hud-elevated';

  var STAGE1_STATUS_BAR_SELECTORS = [
    '#battle-stage1-page .player-status-bar.enemy-status',
    '#battle-stage1-page .player-status-bar.user-status'
  ];

  // =========================================================================
  // INTERNAL RUNTIME STATE
  // =========================================================================
  var active = false;
  var currentStepIndex = -1;
  var savedSnapshot = null;

  // Trackers & Cleanup Registry
  var activeRafId = null;
  var activeTimers = [];
  var activeObservers = [];
  var activeListeners = [];

  // Cached DOM References
  var dom = {
    wrapper: null,
    overlay: null,
    spotlight: null,
    spotlightSecondary: null,
    card: null,
    phaseBadge: null,
    stepCounter: null,
    stepTitle: null,
    stepBody: null,
    actionHint: null,
    btnSkip: null,
    btnNext: null
  };

  var baseListenersBound = false;

  // =========================================================================
  // SAFE DEPENDENCY ACCESSORS
  // =========================================================================
  function getGlobal(name) {
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    return null;
  }

  function playSFX(key, options) {
    var audio = getGlobal('SystemAudio');
    if (audio && typeof audio.playSFX === 'function') {
      try {
        audio.playSFX(key, options);
      } catch (e) {
        // Ignore audio errors when context is locked
      }
    }
  }

  // =========================================================================
  // LOADOUT, STAGE 1 & STAGE 2 ACTION BUTTONS STATE HELPERS
  // =========================================================================
  function applyButtonDisabled(btn, isDisabled) {
    if (!btn) return;
    btn.disabled = !!isDisabled;
    if (isDisabled) {
      btn.setAttribute('aria-disabled', 'true');
      btn.setAttribute('disabled', '');
    } else {
      btn.removeAttribute('aria-disabled');
      btn.removeAttribute('disabled');
    }
  }

  function setLoadoutActionButtonsDisabled(isDisabled) {
    if (typeof document === 'undefined') return;
    var buttons = [
      document.getElementById('btn-loadout-save'),
      document.getElementById('btn-loadout-randomize')
    ];
    for (var i = 0; i < buttons.length; i++) {
      applyButtonDisabled(buttons[i], isDisabled);
    }
  }

  function setStage1ButtonsDisabled(logsDisabled, settingsDisabled, readyDisabled) {
    if (typeof document !== 'undefined') {
      applyButtonDisabled(document.getElementById('btn-stage1-logs'), logsDisabled);
      applyButtonDisabled(document.getElementById('btn-stage1-settings'), settingsDisabled);
      applyButtonDisabled(document.getElementById('btn-stage1-ready'), readyDisabled);
    }

    var pageStage1 = getGlobal('PageBattleStage1');
    if (pageStage1 && typeof pageStage1.setTutorialButtonLocks === 'function') {
      pageStage1.setTutorialButtonLocks({
        logsDisabled: !!logsDisabled,
        settingsDisabled: !!settingsDisabled,
        readyDisabled: !!readyDisabled
      });
    }
  }

  function setStage2ButtonsDisabled(isDisabled) {
    var locked = Boolean(isDisabled);
    if (typeof document !== 'undefined') {
      applyButtonDisabled(document.getElementById('btn-stage2-logs'), locked);
      applyButtonDisabled(document.getElementById('btn-stage2-settings'), locked);
    }

    var pageStage2 = getGlobal('PageBattleStage2');
    if (pageStage2 && typeof pageStage2.setTutorialControlsLocked === 'function') {
      pageStage2.setTutorialControlsLocked(locked);
    }
  }

  // =========================================================================
  // DUAL-HUD HIGHLIGHT & HEART ANIMATION CLEANUP HELPERS
  // =========================================================================
  function hideSecondarySpotlight() {
    if (!dom.spotlightSecondary) return;
    dom.spotlightSecondary.classList.add('hidden');
    dom.spotlightSecondary.setAttribute('hidden', '');
    dom.spotlightSecondary.style.display = 'none';
  }

  function enableDualHudHighlight() {
    cacheDom();
    if (dom.overlay) {
      dom.overlay.classList.add(DUAL_HUD_HIGHLIGHT_CLASS);
    }
    if (dom.spotlight) {
      dom.spotlight.classList.add('no-target');
      dom.spotlight.style.display = 'none';
    }
    if (typeof document === 'undefined') return;
    for (var i = 0; i < STAGE1_STATUS_BAR_SELECTORS.length; i++) {
      var bar = document.querySelector(STAGE1_STATUS_BAR_SELECTORS[i]);
      if (bar) {
        bar.classList.add(HUD_ELEVATED_CLASS);
      }
    }
  }

  function cleanupDualHudHighlight() {
    if (dom.overlay) {
      dom.overlay.classList.remove(DUAL_HUD_HIGHLIGHT_CLASS);
    }
    if (typeof document === 'undefined') return;
    for (var i = 0; i < STAGE1_STATUS_BAR_SELECTORS.length; i++) {
      var bar = document.querySelector(STAGE1_STATUS_BAR_SELECTORS[i]);
      if (bar) {
        bar.classList.remove(HUD_ELEVATED_CLASS);
      }
    }
    var elevated = document.querySelectorAll('.' + HUD_ELEVATED_CLASS);
    for (var j = 0; j < elevated.length; j++) {
      elevated[j].classList.remove(HUD_ELEVATED_CLASS);
    }
  }

  function cleanupHeartAnimations() {
    if (typeof document === 'undefined') return;
    var containers = [
      document.getElementById('enemy-lives'),
      document.getElementById('user-lives'),
      document.getElementById('user-hearts-indicator'),
      document.getElementById('enemy-hearts-indicator')
    ];

    for (var i = 0; i < containers.length; i++) {
      var container = containers[i];
      if (!container) continue;
      container.classList.remove(HEART_LOSS_ANIM_CLASS, HEART_REDUCING_CLASS);
      var spans = container.querySelectorAll('span');
      for (var j = 0; j < spans.length; j++) {
        spans[j].classList.remove(HEART_LOSS_ANIM_CLASS, HEART_SHRINKING_CLASS);
      }
    }

    var strayClasses = [HEART_LOSS_ANIM_CLASS, HEART_REDUCING_CLASS, HEART_SHRINKING_CLASS];
    for (var c = 0; c < strayClasses.length; c++) {
      var stray = document.querySelectorAll('.' + strayClasses[c]);
      for (var k = 0; k < stray.length; k++) {
        stray[k].classList.remove(strayClasses[c]);
      }
    }
  }

  // =========================================================================
  // STAGE 1 HEART & TIMER HELPERS
  // =========================================================================
  function renderHeartsIntoContainer(container, currentHeart, maxHeart, pulseLostIndex) {
    if (!container) return;
    var total = Math.max(1, maxHeart || currentHeart || 1);
    var activeCount = Math.max(0, Math.min(total, currentHeart));

    container.innerHTML = '';
    for (var i = 0; i < total; i++) {
      var span = document.createElement('span');
      span.className = 'heart-icon';
      span.textContent = '♥';
      if (i >= activeCount) {
        span.classList.add('empty');
        span.style.opacity = '0.28';
        if (typeof pulseLostIndex === 'number' && i === pulseLostIndex) {
          span.classList.add(HEART_SHRINKING_CLASS);
        }
      }
      container.appendChild(span);
    }
  }

  function refreshStage1HeartsDisplay(currentHeart, maxHeart, pulseLostIndex) {
    if (typeof document === 'undefined') return;
    var maxVal = typeof maxHeart === 'number' ? maxHeart : currentHeart;
    var enemyLives = document.getElementById('enemy-lives');
    var userLives = document.getElementById('user-lives');

    renderHeartsIntoContainer(enemyLives, currentHeart, maxVal, pulseLostIndex);
    renderHeartsIntoContainer(userLives, currentHeart, maxVal, pulseLostIndex);
  }

  function freezeSelectionTimer() {
    var gd = getGlobal('SystemGameData');
    if (gd && typeof gd.updateBattleData === 'function') {
      gd.updateBattleData({ selection_timer_current: 999 });
    }
  }

  // =========================================================================
  // CLEANUP & RESOURCE TRACKING HELPERS
  // =========================================================================
  function registerTimeout(fn, delay) {
    var id = setTimeout(function () {
      activeTimers = activeTimers.filter(function (t) { return t.id !== id; });
      if (active) fn();
    }, delay);
    activeTimers.push({ type: 'timeout', id: id });
    return id;
  }

  function registerInterval(fn, interval) {
    var id = setInterval(function () {
      if (!active) {
        clearInterval(id);
        return;
      }
      fn();
    }, interval);
    activeTimers.push({ type: 'interval', id: id });
    return id;
  }

  function registerObserver(observer) {
    if (observer) activeObservers.push(observer);
    return observer;
  }

  function registerListener(target, eventName, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(eventName, handler, options || false);
    activeListeners.push({
      target: target,
      eventName: eventName,
      handler: handler,
      options: options || false
    });
  }

  function clearStepResources() {
    if (activeRafId !== null) {
      cancelAnimationFrame(activeRafId);
      activeRafId = null;
    }

    for (var i = 0; i < activeTimers.length; i++) {
      var timer = activeTimers[i];
      if (timer.type === 'timeout') {
        clearTimeout(timer.id);
      } else if (timer.type === 'interval') {
        clearInterval(timer.id);
      }
    }
    activeTimers = [];

    for (var j = 0; j < activeObservers.length; j++) {
      try {
        activeObservers[j].disconnect();
      } catch (e) {
        // Ignore disconnect errors
      }
    }
    activeObservers = [];

    for (var k = 0; k < activeListeners.length; k++) {
      var entry = activeListeners[k];
      try {
        entry.target.removeEventListener(entry.eventName, entry.handler, entry.options);
      } catch (e) {
        // Ignore removal errors
      }
    }
    activeListeners = [];

    if (dom.card) {
      dom.card.classList.remove('opacity-50');
    }

    hideSecondarySpotlight();
    cleanupDualHudHighlight();
    cleanupHeartAnimations();
  }

  // =========================================================================
  // DEEP CLONE & SNAPSHOT MANAGEMENT
  // =========================================================================
  function cloneUnitPreservingFunctions(unit) {
    if (!unit || typeof unit !== 'object') return unit;
    var copy = Array.isArray(unit) ? [] : {};
    var keys = Object.keys(unit);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var val = unit[key];
      if (typeof val === 'function') {
        copy[key] = val;
      } else if (val && typeof val === 'object') {
        copy[key] = cloneUnitPreservingFunctions(val);
      } else {
        copy[key] = val;
      }
    }
    return copy;
  }

  function captureSnapshot() {
    var gameData = getGlobal('SystemGameData');
    if (!gameData || typeof gameData.get !== 'function') {
      savedSnapshot = null;
      return;
    }
    savedSnapshot = {
      user_data: gameData.get('user_data'),
      enemy_data: gameData.get('enemy_data'),
      battle_data: gameData.get('battle_data')
    };
  }

  function restoreSnapshot() {
    var gameData = getGlobal('SystemGameData');
    if (!gameData || !savedSnapshot) return;

    if (typeof gameData.updateUserData === 'function' && savedSnapshot.user_data) {
      gameData.updateUserData(savedSnapshot.user_data);
    }
    if (typeof gameData.updateEnemyData === 'function' && savedSnapshot.enemy_data) {
      gameData.updateEnemyData(savedSnapshot.enemy_data);
    }
    if (typeof gameData.updateBattleData === 'function' && savedSnapshot.battle_data) {
      gameData.updateBattleData(savedSnapshot.battle_data);
    }
    savedSnapshot = null;
  }

  function buildDeterministicRoster(preferredIds, fallbackOffset) {
    var registry = getGlobal('SystemUnitRegistry');
    var allUnits = (registry && typeof registry.getAllUnits === 'function')
      ? registry.getAllUnits()
      : [];

    var selected = [];
    var usedIds = {};

    // First pass: resolve preferred deterministic IDs via SystemUnitRegistry.getUnit()
    if (registry && typeof registry.getUnit === 'function') {
      for (var i = 0; i < preferredIds.length; i++) {
        var id = preferredIds[i];
        var unit = registry.getUnit(id);
        if (unit) {
          selected.push(cloneUnitPreservingFunctions(unit));
          usedIds[String(unit.id)] = true;
        }
      }
    }

    // Second pass: graceful slice fallback from getAllUnits() if fewer than 8 resolved
    if (selected.length < 8 && Array.isArray(allUnits) && allUnits.length > 0) {
      var rotated = allUnits.slice(fallbackOffset).concat(allUnits.slice(0, fallbackOffset));
      for (var j = 0; j < rotated.length && selected.length < 8; j++) {
        var candidate = rotated[j];
        if (candidate && !usedIds[String(candidate.id)]) {
          selected.push(cloneUnitPreservingFunctions(candidate));
          usedIds[String(candidate.id)] = true;
        }
      }
      // Repeat from pool if registry has fewer than 8 total units
      var idx = 0;
      while (selected.length < 8 && allUnits.length > 0) {
        selected.push(cloneUnitPreservingFunctions(allUnits[idx % allUnits.length]));
        idx++;
      }
    }

    // Assign unique instanceIds so duplicate units never collide
    for (var k = 0; k < selected.length; k++) {
      if (selected[k] && typeof selected[k] === 'object') {
        selected[k].instanceId = 'tut_' + (selected[k].id || k) + '_' + k;
      }
    }

    return selected;
  }

  function seedTutorialGameData() {
    var gameData = getGlobal('SystemGameData');
    if (!gameData) return;

    var userRoster = buildDeterministicRoster(PREFERRED_USER_IDS, 0);
    var enemyRoster = buildDeterministicRoster(PREFERRED_ENEMY_IDS, 1);

    if (typeof gameData.updateUserData === 'function') {
      gameData.updateUserData({
        name: 'Commander',
        current_heart: 5,
        max_heart: 5,
        current_life: 1000,
        max_life: 1000,
        loadout_strategy: 'customized',
        user_is_ready: false,
        active_units: userRoster,
        reserve_units: [],
        rested_units: [],
        hand_units: [],
        deployed_units: []
      });
    }

    if (typeof gameData.updateEnemyData === 'function') {
      gameData.updateEnemyData({
        name: 'Vanguard Trainer',
        current_heart: 5,
        max_heart: 5,
        current_life: 1000,
        max_life: 1000,
        loadout_strategy: 'customized',
        enemy_is_ready: false,
        active_units: enemyRoster,
        reserve_units: [],
        rested_units: [],
        hand_units: [],
        deployed_units: []
      });
    }

    if (typeof gameData.updateBattleData === 'function') {
      gameData.updateBattleData({
        round_count: 0,
        selection_timer_max: 999,
        selection_timer_current: 999,
        stage1_max_deployment: 2,
        battle_logs: [],
        match_history: []
      });
    }
  }

  // =========================================================================
  // DOM INITIALIZATION & OVERLAY RENDERING
  // =========================================================================
  function cacheDom() {
    dom.wrapper = document.getElementById('game-wrapper');
    dom.overlay = document.getElementById('tutorial-overlay');
    dom.spotlight = document.getElementById('tutorial-spotlight');
    dom.spotlightSecondary = document.getElementById('tutorial-spotlight-secondary');
    dom.card = document.getElementById('tutorial-card');
    dom.phaseBadge = document.getElementById('tutorial-phase-badge');
    dom.stepCounter = document.getElementById('tutorial-step-counter');
    dom.stepTitle = document.getElementById('tutorial-step-title');
    dom.stepBody = document.getElementById('tutorial-step-body');
    dom.actionHint = document.getElementById('tutorial-action-hint');
    dom.btnSkip = document.getElementById('btn-tutorial-skip');
    dom.btnNext = document.getElementById('btn-tutorial-next');

    if (!baseListenersBound && dom.btnSkip && dom.btnNext) {
      baseListenersBound = true;

      dom.btnSkip.addEventListener('click', function () {
        playSFX('back');
        ModalTutorial.stop(true);
      });

      dom.btnNext.addEventListener('click', function () {
        playSFX('click');
        ModalTutorial.nextStep();
      });
    }
  }

  function showOverlay() {
    cacheDom();
    if (!dom.overlay) return;
    dom.overlay.classList.remove('hidden');
    dom.overlay.removeAttribute('hidden');
    dom.overlay.setAttribute('aria-hidden', 'false');
    dom.overlay.style.display = '';
  }

  function hideOverlay() {
    cacheDom();
    hideSecondarySpotlight();
    cleanupDualHudHighlight();
    cleanupHeartAnimations();
    if (!dom.overlay) return;
    dom.overlay.classList.add('hidden');
    dom.overlay.setAttribute('hidden', '');
    dom.overlay.setAttribute('aria-hidden', 'true');
    dom.overlay.style.display = 'none';

    if (dom.spotlight) {
      dom.spotlight.classList.remove('no-target');
      dom.spotlight.style.display = '';
    }
    if (dom.card) {
      dom.card.classList.remove('pos-top', 'pos-bottom', 'pos-center', 'pos-above-back-menu', 'opacity-50');
    }
  }

  function setNextButtonVisible(visible, label) {
    if (!dom.btnNext) return;
    if (visible) {
      if (label) {
        dom.btnNext.textContent = label;
      }
      dom.btnNext.classList.remove('hidden');
      dom.btnNext.removeAttribute('hidden');
      dom.btnNext.style.display = '';
    } else {
      dom.btnNext.classList.add('hidden');
      dom.btnNext.setAttribute('hidden', '');
      dom.btnNext.style.display = 'none';
    }
  }

  function updateCardContent(stepConfig, stepNumber) {
    if (!dom.card) return;

    if (dom.phaseBadge) {
      dom.phaseBadge.textContent = stepConfig.phaseLabel;
    }
    if (dom.stepCounter) {
      dom.stepCounter.textContent = stepNumber + ' / ' + TOTAL_STEPS;
    }
    if (dom.stepTitle) {
      dom.stepTitle.textContent = stepConfig.title;
    }
    if (dom.stepBody) {
      dom.stepBody.textContent = stepConfig.body;
    }
    if (dom.actionHint) {
      if (stepConfig.hint) {
        dom.actionHint.textContent = stepConfig.hint;
        dom.actionHint.style.display = '';
      } else {
        dom.actionHint.textContent = '';
        dom.actionHint.style.display = 'none';
      }
    }
    setNextButtonVisible(!!stepConfig.showNext, stepConfig.nextLabel || 'NEXT');

    if (dom.btnSkip) {
      if (stepConfig.hideSkip) {
        dom.btnSkip.classList.add('hidden');
        dom.btnSkip.setAttribute('hidden', '');
        dom.btnSkip.style.display = 'none';
      } else {
        dom.btnSkip.classList.remove('hidden');
        dom.btnSkip.removeAttribute('hidden');
        dom.btnSkip.style.display = '';
      }
    }
  }

  // =========================================================================
  // SPOTLIGHT & COACHMARK POSITIONING ENGINE
  // =========================================================================
  function isElementVisible(el) {
    if (!el) return false;
    if (el.classList && el.classList.contains('hidden')) return false;
    if (el.hasAttribute && el.hasAttribute('hidden')) return false;
    if (el.style && el.style.display === 'none') return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function applyCardPosition(positionClass) {
    if (!dom.card) return;
    dom.card.classList.remove('pos-top', 'pos-bottom', 'pos-center', 'pos-above-back-menu');
    if (positionClass === 'center') {
      dom.card.classList.add('pos-center');
    } else if (positionClass === 'top') {
      dom.card.classList.add('pos-top');
    } else if (positionClass === 'above-back-menu') {
      dom.card.classList.add('pos-above-back-menu');
    } else {
      dom.card.classList.add('pos-bottom');
    }
  }

  function positionSpotlightAndCard(targetSelector, cardPositionOverride, secondaryTargetSelector) {
    if (!dom.wrapper || !dom.spotlight || !dom.card) return;

    var wrapperRect = dom.wrapper.getBoundingClientRect();
    if (!wrapperRect || wrapperRect.width <= 0 || wrapperRect.height <= 0) return;

    var pad = 6;

    // Secondary spotlight cutout positioning (optional)
    if (secondaryTargetSelector && dom.spotlightSecondary) {
      var secondaryEl = document.querySelector(secondaryTargetSelector);
      if (secondaryEl && isElementVisible(secondaryEl)) {
        var secRect = secondaryEl.getBoundingClientRect();
        var secLeft = Math.max(0, secRect.left - wrapperRect.left - pad);
        var secTop = Math.max(0, secRect.top - wrapperRect.top - pad);
        var secWidth = Math.min(wrapperRect.width - secLeft, secRect.width + pad * 2);
        var secHeight = Math.min(wrapperRect.height - secTop, secRect.height + pad * 2);

        dom.spotlightSecondary.classList.remove('hidden', 'no-target');
        dom.spotlightSecondary.removeAttribute('hidden');
        dom.spotlightSecondary.style.display = '';
        dom.spotlightSecondary.style.left = secLeft + 'px';
        dom.spotlightSecondary.style.top = secTop + 'px';
        dom.spotlightSecondary.style.width = Math.max(0, secWidth) + 'px';
        dom.spotlightSecondary.style.height = Math.max(0, secHeight) + 'px';
      } else {
        hideSecondarySpotlight();
      }
    } else {
      hideSecondarySpotlight();
    }

    if (!targetSelector) {
      dom.spotlight.classList.add('no-target');
      dom.spotlight.style.display = 'none';
      applyCardPosition(cardPositionOverride || 'bottom');
      return;
    }

    var targetEl = document.querySelector(targetSelector);
    if (!targetEl || !isElementVisible(targetEl)) {
      dom.spotlight.classList.add('no-target');
      dom.spotlight.style.display = 'none';
      applyCardPosition(cardPositionOverride || 'bottom');
      return;
    }

    var targetRect = targetEl.getBoundingClientRect();

    var relLeft = Math.max(0, targetRect.left - wrapperRect.left - pad);
    var relTop = Math.max(0, targetRect.top - wrapperRect.top - pad);
    var relWidth = Math.min(wrapperRect.width - relLeft, targetRect.width + pad * 2);
    var relHeight = Math.min(wrapperRect.height - relTop, targetRect.height + pad * 2);

    dom.spotlight.classList.remove('no-target');
    dom.spotlight.style.display = '';
    dom.spotlight.style.left = relLeft + 'px';
    dom.spotlight.style.top = relTop + 'px';
    dom.spotlight.style.width = Math.max(0, relWidth) + 'px';
    dom.spotlight.style.height = Math.max(0, relHeight) + 'px';

    // Determine vertical placement of coachmark card so it never covers target
    var targetCenterY = relTop + relHeight / 2;
    var wrapperMidY = wrapperRect.height / 2;

    if (
      cardPositionOverride === 'top' ||
      cardPositionOverride === 'bottom' ||
      cardPositionOverride === 'center' ||
      cardPositionOverride === 'above-back-menu'
    ) {
      applyCardPosition(cardPositionOverride);
    } else if (targetCenterY < wrapperMidY) {
      applyCardPosition('bottom');
    } else {
      applyCardPosition('top');
    }
  }

  function startSpotlightTracker(getSelectorFn, cardPositionOverride, getSecondarySelectorFn) {
    function sync() {
      if (!active) return;
      var selector = typeof getSelectorFn === 'function' ? getSelectorFn() : getSelectorFn;
      var secondarySelector = typeof getSecondarySelectorFn === 'function'
        ? getSecondarySelectorFn()
        : getSecondarySelectorFn;
      positionSpotlightAndCard(selector, cardPositionOverride, secondarySelector);
      activeRafId = requestAnimationFrame(sync);
    }

    registerListener(window, 'resize', function () {
      var selector = typeof getSelectorFn === 'function' ? getSelectorFn() : getSelectorFn;
      var secondarySelector = typeof getSecondarySelectorFn === 'function'
        ? getSecondarySelectorFn()
        : getSecondarySelectorFn;
      positionSpotlightAndCard(selector, cardPositionOverride, secondarySelector);
    });

    sync();
  }

  // =========================================================================
  // 16-STEP INTERACTIVE TUTORIAL SCRIPT
  // =========================================================================
  var STEPS = [
    // -----------------------------------------------------------------------
    // PHASE 1: LOADOUT EDITING (Steps 1 - 5)
    // -----------------------------------------------------------------------
    {
      phaseLabel: 'PHASE 1: LOADOUT',
      title: 'YOUR ACTIVE DECK',
      body: 'Your Active Deck holds 8 units. At the start of each battle round, 4 random cards are drawn from this deck into your hand.',
      hint: 'Review your 8-unit lineup above, then press NEXT.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        var pageMenu = getGlobal('PageMenu');
        var pageLoadout = getGlobal('PageLoadout');
        if (pageMenu && typeof pageMenu.hide === 'function') pageMenu.hide();
        if (pageLoadout && typeof pageLoadout.show === 'function') pageLoadout.show();
        if (pageLoadout && typeof pageLoadout.setLoadoutMode === 'function') {
          pageLoadout.setLoadoutMode('your_loadout_mode');
        }
        setLoadoutActionButtonsDisabled(true);
        startSpotlightTracker('#active-deck-grid');
      }
    },
    {
      phaseLabel: 'PHASE 1: LOADOUT',
      title: 'INSPECT UNIT STATS',
      body: 'Every unit has unique stats, class roles, and passive or active abilities. Tap the "?" badge on any unit card in the pool to open its tactical dossier.',
      hint: 'Tap "?" on a unit card, inspect its details, then close the modal.',
      showNext: false,
      enter: function () {
        setLoadoutActionButtonsDisabled(true);
        var getTarget = function () {
          var slot = document.querySelector('#unit-pool-grid .pool-slot');
          return slot ? '#unit-pool-grid .pool-slot' : '#unit-pool-grid';
        };
        startSpotlightTracker(getTarget);

        var unitModal = document.getElementById('unit-modal-overlay');
        if (!unitModal) return;

        var wasOpened = !unitModal.classList.contains('hidden');
        var checkModalState = function () {
          var isOpen = !unitModal.classList.contains('hidden');
          if (isOpen && !wasOpened) {
            wasOpened = true;
            // Temporarily hide tutorial overlay while player reads the unit modal
            if (dom.overlay) dom.overlay.style.display = 'none';
          } else if (!isOpen && wasOpened) {
            if (dom.overlay) dom.overlay.style.display = '';
            playSFX('confirm');
            goToStep(currentStepIndex + 1);
          }
        };

        var observer = registerObserver(new MutationObserver(checkModalState));
        observer.observe(unitModal, { attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });
        registerInterval(checkModalState, 150);
      }
    },
    {
      phaseLabel: 'PHASE 1: LOADOUT',
      title: 'SELECT AN ACTIVE DECK SLOT',
      body: 'To swap a unit in your lineup, first choose which slot in your Active Deck you want to replace.',
      hint: 'Click any slot in your Active Deck above.',
      showNext: true,
      nextLabel: 'SKIP SWAP',
      enter: function () {
        setLoadoutActionButtonsDisabled(true);
        startSpotlightTracker('#active-deck-grid');

        if (dom.btnNext) {
          registerListener(dom.btnNext, 'click', function (e) {
            e.stopImmediatePropagation();
            playSFX('click');
            goToStep(currentStepIndex + 2);
          }, true);
        }

        var deckGrid = document.getElementById('active-deck-grid');
        if (deckGrid) {
          registerListener(deckGrid, 'click', function (e) {
            if (e.target && e.target.closest && e.target.closest('.unit-info-btn')) return;
            var clickedSlot = e.target && e.target.closest
              ? e.target.closest('.deck-slot, .unit-card-slot')
              : null;
            if (clickedSlot) {
              playSFX('select');
              goToStep(currentStepIndex + 1);
            }
          });
        }
      }
    },
    {
      phaseLabel: 'PHASE 1: LOADOUT',
      title: 'SELECT A REPLACEMENT UNIT',
      body: 'Now pick any available unit from the Unit Selection Pool below to replace your selected Active Deck slot.',
      hint: 'Click a unit in the selection pool below to complete the swap.',
      showNext: true,
      nextLabel: 'SKIP SWAP',
      enter: function () {
        setLoadoutActionButtonsDisabled(true);
        startSpotlightTracker('#unit-pool-grid', 'top');

        var pageLoadout = getGlobal('PageLoadout');
        var getDeckSignature = function () {
          if (!pageLoadout || typeof pageLoadout.getActiveDeck !== 'function') return '';
          var deck = pageLoadout.getActiveDeck() || [];
          return JSON.stringify(deck.map(function (u) { return u && u.id; }));
        };

        var initialSignature = getDeckSignature();
        registerInterval(function () {
          var currentSignature = getDeckSignature();
          if (initialSignature && currentSignature && currentSignature !== initialSignature) {
            playSFX('confirm');
            goToStep(currentStepIndex + 1);
          }
        }, 200);
      }
    },
    {
      phaseLabel: 'PHASE 1: LOADOUT',
      title: 'SAVE YOUR LOADOUT',
      body: 'Your 8-unit roster is ready. Click SAVE & CLOSE to lock in your deck and enter the battlefield deployment phase.',
      hint: 'Click "SAVE & CLOSE" to proceed to Battle Stage 1.',
      showNext: false,
      enter: function () {
        setLoadoutActionButtonsDisabled(false);
        startSpotlightTracker('#btn-loadout-save');

        var saveBtn = document.getElementById('btn-loadout-save');
        if (saveBtn) {
          registerListener(saveBtn, 'click', function () {
            registerTimeout(function () {
              goToStep(currentStepIndex + 1);
            }, 80);
          });
        }
      }
    },

    // -----------------------------------------------------------------------
    // PHASE 2: BATTLE STAGE 1 — DEPLOYMENT (Steps 6 - 11)
    // -----------------------------------------------------------------------
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'STARTING HEARTS (5 ♥)',
      body: 'Both players start a match with 5 hearts. Each heart represents a round life—losing a Battle Stage 2 round costs 1 heart.',
      hint: 'Press NEXT to continue.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        var gameData = getGlobal('SystemGameData');
        var pageLoadout = getGlobal('PageLoadout');
        var pageStage1 = getGlobal('PageBattleStage1');

        if (pageLoadout && typeof pageLoadout.hide === 'function') {
          pageLoadout.hide();
        }

        if (gameData) {
          if (typeof gameData.updateUserData === 'function') {
            gameData.updateUserData({
              loadout_strategy: 'customized',
              current_heart: 5,
              max_heart: 5,
              current_life: 1000,
              max_life: 1000
            });
          }
          if (typeof gameData.updateEnemyData === 'function') {
            gameData.updateEnemyData({
              loadout_strategy: 'customized',
              current_heart: 5,
              max_heart: 5,
              current_life: 1000,
              max_life: 1000
            });
          }
          if (typeof gameData.updateBattleData === 'function') {
            gameData.updateBattleData({
              selection_timer_max: 999,
              selection_timer_current: 999,
              stage1_max_deployment: 2
            });
          }
        }

        if (pageStage1 && typeof pageStage1.show === 'function') {
          pageStage1.show();
        }
        setStage1ButtonsDisabled(true, true, true);
        refreshStage1HeartsDisplay(5, 5);

        startSpotlightTracker('#user-lives', 'center', '#enemy-lives');

        registerInterval(freezeSelectionTimer, 1000);
      }
    },
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'TUTORIAL HEART ADJUSTMENT',
      body: 'For this tutorial we will temporarily start with 1 heart to make the battle faster.',
      hint: 'Press NEXT to inspect your 4-card hand.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        var gameData = getGlobal('SystemGameData');
        var enemyLives = document.getElementById('enemy-lives');
        var userLives = document.getElementById('user-lives');

        setStage1ButtonsDisabled(true, true, true);
        startSpotlightTracker('#user-lives', 'center', '#enemy-lives');

        if (enemyLives) enemyLives.classList.add(HEART_REDUCING_CLASS);
        if (userLives) userLives.classList.add(HEART_REDUCING_CLASS);

        var animHearts = 5;
        var pauseTicks = 0;

        function applyAnimatedHeartTick(heartCount, pulseLostIdx) {
          if (gameData) {
            if (typeof gameData.updateUserData === 'function') {
              gameData.updateUserData({
                current_heart: heartCount,
                max_heart: 5
              });
            }
            if (typeof gameData.updateEnemyData === 'function') {
              gameData.updateEnemyData({
                current_heart: heartCount,
                max_heart: 5
              });
            }
          }
          refreshStage1HeartsDisplay(heartCount, 5, pulseLostIdx);
        }

        applyAnimatedHeartTick(5, null);
        freezeSelectionTimer();

        registerInterval(function () {
          freezeSelectionTimer();

          if (animHearts > 1) {
            animHearts -= 1;
            applyAnimatedHeartTick(animHearts, animHearts);
            pauseTicks = 0;
          } else {
            pauseTicks += 1;
            if (pauseTicks >= 2) {
              animHearts = 5;
              pauseTicks = 0;
              applyAnimatedHeartTick(5, null);
            }
          }
        }, 650);

        // Ensure both players are finalized to 1 / 1 heart when leaving Step 7
        if (dom.btnNext) {
          registerListener(dom.btnNext, 'click', function () {
            if (gameData) {
              if (typeof gameData.updateUserData === 'function') {
                gameData.updateUserData({ current_heart: 1, max_heart: 1 });
              }
              if (typeof gameData.updateEnemyData === 'function') {
                gameData.updateEnemyData({ current_heart: 1, max_heart: 1 });
              }
            }
            refreshStage1HeartsDisplay(1, 1);
          }, true);
        }
      }
    },
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'YOUR 4-CARD HAND',
      body: 'Each round draws 4 units from your deck into your hand. You can deploy up to 2 units per round (shown by the 0 / 2 DEPLOYED badge).',
      hint: 'Press NEXT to inspect the battlefield lanes.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        var gameData = getGlobal('SystemGameData');
        var pageStage1 = getGlobal('PageBattleStage1');
        var stage1El = document.getElementById('battle-stage1-page');

        if (gameData) {
          if (typeof gameData.updateUserData === 'function') {
            gameData.updateUserData({
              loadout_strategy: 'customized',
              current_heart: 1,
              max_heart: 1,
              current_life: 1000,
              max_life: 1000
            });
          }
          if (typeof gameData.updateEnemyData === 'function') {
            gameData.updateEnemyData({
              loadout_strategy: 'customized',
              current_heart: 1,
              max_heart: 1,
              current_life: 1000,
              max_life: 1000
            });
          }
          if (typeof gameData.updateBattleData === 'function') {
            gameData.updateBattleData({
              selection_timer_max: 999,
              selection_timer_current: 999,
              stage1_max_deployment: 2
            });
          }
        }

        // Only show Stage 1 if not already visible (preserves dealt hand & state)
        if (pageStage1 && typeof pageStage1.show === 'function' && (!stage1El || !isElementVisible(stage1El))) {
          pageStage1.show();
        }
        setStage1ButtonsDisabled(true, true, true);
        refreshStage1HeartsDisplay(1, 1);

        // Keep selection timer frozen high during tutorial deployment
        registerInterval(freezeSelectionTimer, 1000);

        startSpotlightTracker('#user-hand-container');
      }
    },
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'LANES & POSITIONING',
      body: 'The arena is split into LEFT LANE and RIGHT LANE. Units only engage enemies in their own lane. Place durable tanks in FRONTLINE slots to shield fragile ranged units in BACKLINE slots.',
      hint: 'Press NEXT to deploy your forces.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        setStage1ButtonsDisabled(true, true, true);
        registerInterval(freezeSelectionTimer, 1000);
        startSpotlightTracker('#arena-wrapper');
      }
    },
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'DEPLOY 2 UNITS',
      body: 'Click a unit card in your hand, then click any empty slot (Left/Right Front or Back) to place it. Deploy 2 units onto the field.',
      hint: 'Select a card in hand and click an arena slot twice (2 / 2 DEPLOYED).',
      showNext: false,
      enter: function () {
        setStage1ButtonsDisabled(true, true, true);
        var handSelected = false;

        startSpotlightTracker(function () {
          var selectedCard = document.querySelector('#user-hand-container .selected, #user-hand-container .active');
          if (selectedCard || handSelected) {
            return '#arena-wrapper';
          }
          return '#user-hand-container';
        });

        var handContainer = document.getElementById('user-hand-container');
        if (handContainer) {
          registerListener(handContainer, 'click', function () {
            handSelected = true;
          });
        }

        var arenaWrapper = document.getElementById('arena-wrapper');
        if (arenaWrapper) {
          registerListener(arenaWrapper, 'click', function () {
            handSelected = false;
            setStage1ButtonsDisabled(true, true, true);
          });
        }

        var checkDeployedCount = function () {
          freezeSelectionTimer();
          setStage1ButtonsDisabled(true, true, true);

          var gd = getGlobal('SystemGameData');
          var deployedCount = 0;
          if (gd && typeof gd.get === 'function') {
            var uData = gd.get('user_data');
            if (uData && Array.isArray(uData.deployed_units)) {
              deployedCount = uData.deployed_units.length;
            }
          }

          var badge = document.getElementById('stage1-deploy-badge');
          if (badge && /^\s*2\s*\//.test(badge.textContent || '')) {
            deployedCount = Math.max(deployedCount, 2);
          }

          if (deployedCount >= 2) {
            playSFX('confirm');
            goToStep(currentStepIndex + 1);
          }
        };

        registerInterval(checkDeployedCount, 180);
      }
    },
    {
      phaseLabel: 'PHASE 2: DEPLOYMENT',
      title: 'LOCK IN FORMATION',
      body: 'Both units are positioned! Click the READY button to confirm your formation and begin real-time combat.',
      hint: 'Click "READY" to start Battle Stage 2.',
      showNext: false,
      enter: function () {
        setStage1ButtonsDisabled(true, true, false);
        startSpotlightTracker('#btn-stage1-ready');

        var readyBtn = document.getElementById('btn-stage1-ready');
        if (readyBtn) {
          registerListener(readyBtn, 'click', function () {
            registerTimeout(function () {
              goToStep(currentStepIndex + 1);
            }, 100);
          });
        }
      }
    },

    // -----------------------------------------------------------------------
    // PHASE 3: BATTLE STAGE 2 — REAL-TIME COMBAT & RESULTS (Steps 12 - 16)
    // -----------------------------------------------------------------------
    {
      phaseLabel: 'PHASE 3: REAL-TIME COMBAT',
      title: 'AUTOMATIC LANE COMBAT',
      body: 'Units march forward automatically, strike enemies in their lane, and cast abilities whenever their cooldown finishes—no mana required!',
      hint: 'Combat is paused while you read. Press NEXT to continue.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        var stage2Page = document.getElementById('battle-stage2-page');
        var pageStage2 = getGlobal('PageBattleStage2');
        var triggeredPause = false;

        setStage2ButtonsDisabled(true);

        // Hide tutorial overlay while waiting for Stage 2 transition & 3s countdown
        if (dom.overlay) dom.overlay.style.display = 'none';

        var waitForStage2 = function () {
          setStage2ButtonsDisabled(true);
          if (triggeredPause) return;
          if (stage2Page && isElementVisible(stage2Page)) {
            triggeredPause = true;
            // Wait ~3.6s so the 3s pre-battle countdown finishes and units start marching
            registerTimeout(function () {
              setStage2ButtonsDisabled(true);
              if (pageStage2 && typeof pageStage2.pause === 'function') {
                pageStage2.pause();
              }
              if (dom.overlay) dom.overlay.style.display = '';
              updateCardContent(STEPS[11], 12);
              startSpotlightTracker('#arena-battle-canvas');
            }, 3600);
          }
        };

        registerInterval(waitForStage2, 150);
        waitForStage2();
      }
    },
    {
      phaseLabel: 'PHASE 3: REAL-TIME COMBAT',
      title: 'BREACHING THE DAMAGE ZONE',
      body: 'When your units eliminate all defenders in a lane, they advance into the Enemy Damage Zone (1000 / 1000 HP). Reducing enemy life to 0 wins the round!',
      hint: 'Press NEXT to unpause and watch the battle conclude.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        setStage2ButtonsDisabled(true);
        var pageStage2 = getGlobal('PageBattleStage2');
        if (pageStage2 && typeof pageStage2.pause === 'function') {
          pageStage2.pause();
        }
        startSpotlightTracker('.enemy-hud .damage-zone-container');
      }
    },
    {
      phaseLabel: 'PHASE 3: REAL-TIME COMBAT',
      title: 'BATTLE IN PROGRESS',
      body: 'Watch your units clash in real time until one commander\'s Damage Zone falls!',
      hint: 'Observing real-time combat...',
      showNext: false,
      hideSkip: false,
      enter: function () {
        setStage2ButtonsDisabled(true);
        var pageStage2 = getGlobal('PageBattleStage2');
        if (pageStage2 && typeof pageStage2.unpause === 'function') {
          pageStage2.unpause();
        }

        if (dom.card) {
          dom.card.classList.add('opacity-50');
        }

        // Centered semi-transparent card without spotlight
        positionSpotlightAndCard(null, 'center');

        var intercepted = false;
        registerInterval(function () {
          setStage2ButtonsDisabled(true);
          if (intercepted) return;

          var gd = getGlobal('SystemGameData');
          if (!gd || typeof gd.get !== 'function') return;

          var uData = gd.get('user_data');
          var eData = gd.get('enemy_data');
          var userDead = uData && uData.current_life <= 0;
          var enemyDead = eData && eData.current_life <= 0;

          if (userDead || enemyDead) {
            intercepted = true;
            goToStep(currentStepIndex + 1);
          }
        }, 60);
      }
    },
    {
      phaseLabel: 'PHASE 3: REAL-TIME COMBAT',
      title: 'ROUND HEART LOSS & VICTORY RULES',
      body: 'The player who lost the Battle Stage 2 round has their hearts reduced by 1. The player who loses all hearts will be defeated, but if both players lose all hearts at the same time, the result is a draw.',
      hint: 'Combat is paused while you read. Press NEXT to continue to the match results.',
      showNext: true,
      nextLabel: 'NEXT',
      enter: function () {
        setStage2ButtonsDisabled(true);
        var gd = getGlobal('SystemGameData');
        var pageStage2 = getGlobal('PageBattleStage2');

        if (pageStage2 && typeof pageStage2.pause === 'function') {
          pageStage2.pause();
        }

        var uData = (gd && typeof gd.get === 'function') ? gd.get('user_data') : null;
        var eData = (gd && typeof gd.get === 'function') ? gd.get('enemy_data') : null;

        var userLost = !!(uData && uData.current_life <= 0);
        var enemyLost = !!(eData && eData.current_life <= 0);

        if (!userLost && !enemyLost) {
          enemyLost = true;
        }

        var loser = (enemyLost && !userLost) ? 'enemy' : 'user';

        if (enemyLost) {
          var prevEnemyHearts = (eData && typeof eData.current_heart === 'number') ? eData.current_heart : 0;
          var maxEnemyHearts = (eData && typeof eData.max_heart === 'number') ? eData.max_heart : 1;
          var newEnemyHearts = prevEnemyHearts > 0 ? Math.max(0, prevEnemyHearts - 1) : 0;

          if (gd && typeof gd.updateEnemyData === 'function') {
            gd.updateEnemyData({ current_heart: newEnemyHearts });
          }
          if (pageStage2 && typeof pageStage2.setHearts === 'function') {
            pageStage2.setHearts('enemy', newEnemyHearts, maxEnemyHearts);
          } else if (pageStage2 && typeof pageStage2.updateHeartsUI === 'function') {
            pageStage2.updateHeartsUI();
          }
        }

        if (userLost) {
          var prevUserHearts = (uData && typeof uData.current_heart === 'number') ? uData.current_heart : 0;
          var maxUserHearts = (uData && typeof uData.max_heart === 'number') ? uData.max_heart : 1;
          var newUserHearts = prevUserHearts > 0 ? Math.max(0, prevUserHearts - 1) : 0;

          if (gd && typeof gd.updateUserData === 'function') {
            gd.updateUserData({ current_heart: newUserHearts });
          }
          if (pageStage2 && typeof pageStage2.setHearts === 'function') {
            pageStage2.setHearts('user', newUserHearts, maxUserHearts);
          } else if (pageStage2 && typeof pageStage2.updateHeartsUI === 'function') {
            pageStage2.updateHeartsUI();
          }
        }

        // Apply looping heart-loss animation to the losing player's heart indicator while on Stage 2
        var targetSelector = loser === 'enemy' ? '#enemy-hearts-indicator' : '#user-hearts-indicator';
        var cardPosition = loser === 'enemy' ? 'bottom' : 'top';
        var targetContainer = document.querySelector(targetSelector);

        if (targetContainer) {
          if (targetContainer.children.length === 0 && !(targetContainer.textContent || '').trim()) {
            var ghostHeart = document.createElement('span');
            ghostHeart.textContent = '♥';
            targetContainer.appendChild(ghostHeart);
          }
          targetContainer.classList.add(HEART_LOSS_ANIM_CLASS);
          var lastSpan = targetContainer.querySelector('span:last-child');
          if (lastSpan) {
            lastSpan.classList.add(HEART_LOSS_ANIM_CLASS);
          }
        }

        showOverlay();
        setNextButtonVisible(true, 'NEXT');
        startSpotlightTracker(targetSelector, cardPosition);

        var waitingForResults = false;
        var resultsShown = false;
        var resultsPage = document.getElementById('results-page');

        var checkResultsVisible = function () {
          if (!waitingForResults || resultsShown) return;
          if (!resultsPage) {
            resultsPage = document.getElementById('results-page');
          }
          if (resultsPage && isElementVisible(resultsPage)) {
            resultsShown = true;
            cleanupHeartAnimations();
            goToStep(currentStepIndex + 1);
          }
        };

        if (dom.btnNext) {
          registerListener(dom.btnNext, 'click', function (e) {
            e.stopImmediatePropagation();
            if (waitingForResults) return;
            waitingForResults = true;
            playSFX('click');

            if (pageStage2) {
              if (typeof pageStage2.completeTutorialBattleTransition === 'function') {
                pageStage2.completeTutorialBattleTransition();
              } else {
                if (typeof pageStage2.unpause === 'function') {
                  pageStage2.unpause();
                }
                if (typeof pageStage2.endBattleStage2 === 'function') {
                  pageStage2.endBattleStage2();
                }
              }
            }

            if (dom.overlay) {
              dom.overlay.style.display = 'none';
            }
            setNextButtonVisible(false);

            checkResultsVisible();
          }, true);
        }

        if (resultsPage) {
          var observer = registerObserver(new MutationObserver(checkResultsVisible));
          observer.observe(resultsPage, {
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden']
          });
        }
        registerInterval(checkResultsVisible, 120);
      }
    },
    {
      phaseLabel: 'PHASE 3: MATCH RESULTS',
      title: 'MATCH RESULTS',
      body: 'You have completed the tutorial battle! Press the BACK TO MENU button below to finish the tutorial and return to the Main Menu.',
      hint: 'Press BACK TO MENU button to end the tutorial.',
      showNext: false,
      hideSkip: true,
      enter: function () {
        setStage2ButtonsDisabled(false);
        showOverlay();
        cleanupHeartAnimations();
        startSpotlightTracker('#btn-results-back-menu', 'above-back-menu');

        var backMenuBtn = document.getElementById('btn-results-back-menu');
        if (backMenuBtn) {
          registerListener(backMenuBtn, 'click', function () {
            ModalTutorial.stop(true);
          }, true);
        }
      }
    }
  ];

  var TOTAL_STEPS = STEPS.length;

  // =========================================================================
  // STEP NAVIGATION ENGINE
  // =========================================================================
  function showCompletionCard() {
    clearStepResources();
    showOverlay();

    updateCardContent({
      phaseLabel: 'TUTORIAL COMPLETE',
      title: 'TUTORIAL COMPLETE',
      body: 'You have mastered Loadout customization, Lane Deployment, Heart Rules, and Real-Time Combat. Click FINISH to restore your saved profile and return to the Main Menu.',
      hint: 'Click FINISH to return to the Main Menu.',
      showNext: true,
      nextLabel: 'FINISH',
      hideSkip: true
    }, TOTAL_STEPS);

    positionSpotlightAndCard(null, 'bottom');

    if (dom.btnNext) {
      registerListener(dom.btnNext, 'click', function (e) {
        e.stopImmediatePropagation();
        playSFX('confirm');
        ModalTutorial.stop(true);
      }, true);
    }
  }

  function goToStep(index) {
    if (!active) return;

    if (index >= STEPS.length) {
      ModalTutorial.stop(true);
      return;
    }

    if (index < 0) index = 0;

    clearStepResources();
    currentStepIndex = index;

    var stepConfig = STEPS[currentStepIndex];
    showOverlay();
    updateCardContent(stepConfig, currentStepIndex + 1);

    if (typeof stepConfig.enter === 'function') {
      stepConfig.enter();
    }
  }

  // =========================================================================
  // PUBLIC API
  // =========================================================================
  var ModalTutorial = {
    /**
     * Starts a clean, isolated 3-phase tutorial session.
     */
    start: function () {
      if (active) {
        this.stop(false);
      }

      cacheDom();
      captureSnapshot();
      seedTutorialGameData();

      active = true;
      currentStepIndex = -1;

      playSFX('confirm');
      goToStep(0);
    },

    /**
     * Stops the active tutorial session, disconnects all observers/timers,
     * hides tutorial views, restores player GameData, and optionally shows Menu.
     *
     * @param {boolean} [returnToMenu=true]
     */
    stop: function (returnToMenu) {
      if (typeof returnToMenu === 'undefined') {
        returnToMenu = true;
      }

      active = false;
      currentStepIndex = -1;

      clearStepResources();
      hideOverlay();
      setLoadoutActionButtonsDisabled(false);
      setStage1ButtonsDisabled(false, false, false);
      setStage2ButtonsDisabled(false);

      var pageLoadout = getGlobal('PageLoadout');
      var pageStage1 = getGlobal('PageBattleStage1');
      var pageStage2 = getGlobal('PageBattleStage2');
      var pageResults = getGlobal('PageResults');
      var pageMenu = getGlobal('PageMenu');

      if (pageStage2 && typeof pageStage2.unpause === 'function') {
        pageStage2.unpause();
      }
      if (pageLoadout && typeof pageLoadout.hide === 'function') {
        pageLoadout.hide();
      }
      if (pageStage1 && typeof pageStage1.hide === 'function') {
        pageStage1.hide();
      }
      if (pageStage2 && typeof pageStage2.hide === 'function') {
        pageStage2.hide();
      }
      if (pageResults && typeof pageResults.hide === 'function') {
        pageResults.hide();
      }

      restoreSnapshot();

      if (returnToMenu && pageMenu && typeof pageMenu.show === 'function') {
        pageMenu.show();
      }
    },

    /**
     * Advances to the next step in the tutorial sequence.
     */
    nextStep: function () {
      if (!active) return;
      goToStep(currentStepIndex + 1);
    },

    /**
     * Returns true when a tutorial session is currently running.
     *
     * @returns {boolean}
     */
    isActive: function () {
      return active === true;
    }
  };

  // Optional custom event trigger (never auto-starts on load)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('tutorial:start', function () {
      ModalTutorial.start();
    });
  }

  return ModalTutorial;
}));