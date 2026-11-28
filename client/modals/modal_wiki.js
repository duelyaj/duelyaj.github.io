(function (root, factory) {
  const moduleResult = factory();

  // AMD Module Registration
  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleResult; });
  }
  // CommonJS / Node Module Registration
  else if (typeof module === 'object' && module.exports) {
    module.exports = moduleResult;
  }

  // Universal Global Scope Registration
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) {
    globalScope.ModalWiki = moduleResult;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // State & Focus References
  let previousActiveElement = null;
  let lastHoveredElement = null;
  let currentTab = 'roles';
  const VALID_TABS = ['roles', 'stats', 'mechanics', 'statuses'];

  /**
   * Safe wrapper to play SFX through system or window audio handlers.
   * @param {string} soundName
   */
  function playSFX(soundName) {
    if (!soundName) return;
    if (typeof window.playSFX === 'function') {
      window.playSFX(soundName);
    } else if (window.SystemAudio && typeof window.SystemAudio.playSFX === 'function') {
      window.SystemAudio.playSFX(soundName);
    } else if (window.EngineAudio && typeof window.EngineAudio.playSFX === 'function') {
      window.EngineAudio.playSFX(soundName);
    }
  }

  /**
   * Save the currently focused element for accessibility restoration.
   */
  function savePreviousFocus() {
    if (document.activeElement && document.activeElement !== document.body) {
      previousActiveElement = document.activeElement;
    } else {
      previousActiveElement = null;
    }
  }

  /**
   * Restore focus to the previously active element after modal close.
   */
  function restorePreviousFocus() {
    if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
      try {
        previousActiveElement.focus();
      } catch (err) {
        // Safe fallback if target element is no longer attached or focusable
      }
    }
    previousActiveElement = null;
  }

  /**
   * Toggle inert state and accessibility visibility on background page containers.
   * @param {boolean} isInert
   */
  function setPageInert(isInert) {
    const containers = document.querySelectorAll('.initscreen-container, .menu-container');
    containers.forEach(function (container) {
      if (!container) return;
      if (isInert) {
        container.setAttribute('inert', '');
        container.setAttribute('aria-hidden', 'true');
      } else {
        container.removeAttribute('inert');
        container.removeAttribute('aria-hidden');
      }
    });
  }

  /**
   * Switch active Wiki tab panel across all 4 categories: roles, stats, mechanics, statuses.
   * @param {string} tabKey - Target tab key
   * @param {boolean} [skipSound=false] - If true, suppresses tabSwitch audio
   */
  function switchTab(tabKey, skipSound) {
    const key = VALID_TABS.includes(tabKey) ? tabKey : 'roles';
    currentTab = key;

    VALID_TABS.forEach(function (tab) {
      const panel = document.getElementById('wiki-tab-' + tab);
      if (panel) {
        if (tab === key) {
          panel.classList.remove('hidden');
          panel.removeAttribute('hidden');
          panel.setAttribute('aria-hidden', 'false');
        } else {
          panel.classList.add('hidden');
          panel.setAttribute('hidden', '');
          panel.setAttribute('aria-hidden', 'true');
        }
      }
    });

    const selectElem = document.getElementById('wiki-tab-select');
    if (selectElem && selectElem.value !== key) {
      selectElem.value = key;
    }

    if (!skipSound) {
      playSFX('tabSwitch');
    }
  }

  /**
   * Open the Wiki modal and set up accessibility focus and inert state.
   * @param {string} [initialTab='roles']
   */
  function openModal(initialTab) {
    const modal = document.getElementById('wiki-modal');
    if (!modal) return;

    savePreviousFocus();

    modal.classList.remove('hidden');
    modal.removeAttribute('hidden');
    modal.setAttribute('aria-hidden', 'false');

    setPageInert(true);

    const targetTab = initialTab && VALID_TABS.includes(initialTab) ? initialTab : 'roles';
    switchTab(targetTab, true);

    const closeBtn = document.getElementById('wiki-close-btn');
    if (closeBtn) {
      closeBtn.focus();
    }

    playSFX('confirm');
  }

  /**
   * Close the Wiki modal and restore page state & focus.
   * @param {boolean} [skipSound=false]
   */
  function closeModal(skipSound) {
    const modal = document.getElementById('wiki-modal');
    if (!modal) return;

    modal.classList.add('hidden');
    modal.setAttribute('hidden', '');
    modal.setAttribute('aria-hidden', 'true');

    setPageInert(false);
    restorePreviousFocus();

    if (!skipSound) {
      playSFX('back');
    }
  }

  /**
   * Setup hover audio feedback with deduplication on interactive controls.
   * @param {HTMLElement} container
   */
  function setupAudioDeduplication(container) {
    if (!container) return;

    container.addEventListener('mouseover', function (e) {
      const interactiveTarget = e.target.closest('button, #wiki-tab-select, [role="button"]');
      if (interactiveTarget && interactiveTarget !== lastHoveredElement) {
        lastHoveredElement = interactiveTarget;
        playSFX('hover');
      }
    });

    container.addEventListener('mouseout', function (e) {
      if (lastHoveredElement) {
        const interactiveTarget = e.target.closest('button, #wiki-tab-select, [role="button"]');
        if (interactiveTarget && !interactiveTarget.contains(e.relatedTarget)) {
          lastHoveredElement = null;
        }
      }
    });
  }

  /**
   * Attach all DOM event listeners for buttons, selectors, mouse interaction, and key commands.
   */
  function bindEvents() {
    const closeBtn = document.getElementById('wiki-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        closeModal();
      });
    }

    const backdrop = document.getElementById('wiki-modal-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', function () {
        closeModal();
      });
    }

    const tabSelect = document.getElementById('wiki-tab-select');
    if (tabSelect) {
      tabSelect.addEventListener('change', function (e) {
        switchTab(e.target.value, false);
      });
    }

    const modalContainer = document.querySelector('.wiki-modal-container');
    if (modalContainer) {
      setupAudioDeduplication(modalContainer);
    }

    const wikiTriggerBtn = document.getElementById('btn-wiki');
    if (wikiTriggerBtn) {
      wikiTriggerBtn.addEventListener('click', function () {
        openModal();
      });
    }

    document.addEventListener('keydown', function (e) {
      const modal = document.getElementById('wiki-modal');
      if (modal && !modal.classList.contains('hidden') && !modal.hasAttribute('hidden')) {
        if (e.key === 'Escape' || e.key === 'Esc') {
          e.preventDefault();
          closeModal();
        }
      }
    });
  }

  /**
   * Initialize ModalWiki controller listeners and state.
   */
  function init() {
    bindEvents();
  }

  // Auto-initialize when document DOM content is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    init: init,
    openModal: openModal,
    closeModal: closeModal,
    switchTab: switchTab,
    setPageInert: setPageInert,
    savePreviousFocus: savePreviousFocus,
    restorePreviousFocus: restorePreviousFocus,
    playSFX: playSFX
  };
}));