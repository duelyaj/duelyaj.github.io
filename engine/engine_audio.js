/**
 * engine_audio.js - Combat Audio Bridge & Spatial Sound Coordinator
 *
 * Direct bridge between EngineCore battle simulation loop events and the SystemAudio engine.
 * Translates combat events into priority-ranked, throttled, stereo-panned audio triggers
 * and dispatches SFX calls to SystemAudio without coupling to unit internal schemas.
 */

(function (root, factory) {
  const audioBridgeModule = factory(root);

  if (typeof define === 'function' && define.amd) {
    define([], function () { return audioBridgeModule; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = audioBridgeModule;
  }

  // Universal UMD Scope Registration across all global environment containers
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) { globalScope.EngineAudio = audioBridgeModule; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineAudio = audioBridgeModule; }
  if (typeof window !== 'undefined') { window.EngineAudio = audioBridgeModule; }
  if (typeof self !== 'undefined') { self.EngineAudio = audioBridgeModule; }
  if (typeof global !== 'undefined') { global.EngineAudio = audioBridgeModule; }

}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {

  'use strict';

  /* ==========================================================================
     1. CONSTANTS & ARENA METRICS
     ========================================================================== */

  /**
   * Default width of the battle stage arena canvas in pixels.
   * @type {number}
   */
  const DEFAULT_ARENA_WIDTH = 1000;

  /**
   * Maximum allowed audio event triggers per frame step to prevent polyphony saturation.
   * @type {number}
   */
  const MAX_EVENTS_PER_FRAME = 8;

  /**
   * Maximum allowed audio triggers per event category within a single frame or throttle window.
   * @type {number}
   */
  const MAX_EVENTS_PER_CATEGORY = 3;

  /**
   * Frame duration threshold in milliseconds for auto-resetting standalone triggerEvent throttle counters.
   * @type {number}
   */
  const FRAME_THROTTLE_WINDOW_MS = 16.6;

  /**
   * Default sound effect key mapping linking EngineCore simulation event types to SystemAudio SFX keys.
   * Retains match rules and core stage breach / victory / defeat events.
   * @type {Object.<string, string>}
   */
  const DEFAULT_EVENT_SFX_MAP = {
    // Basic Combat Actions
    'basic_attack': 'uiclick',
    'melee_attack': 'uiclick',
    'ranged_attack': 'hover',
    'attack_miss': 'hover',

    // Projectile Events
    'projectile_launch': 'hover',
    'projectile_impact': 'uiclick',
    'projectile_bounce': 'tab',

    // Ability & Telegraph Events
    'ability_telegraph': 'warning',
    'ability_cast': 'confirm',
    'ability_channel': 'hover',
    'ability_interrupt': 'error',

    // Status Effects & Shields
    'status_tick': 'hover',
    'status_apply': 'toggleon',
    'status_remove': 'toggleoff',
    'shield_absorb': 'toggleon',
    'shield_break': 'error',

    // Damage & Healing Metrics
    'critical_hit': 'confirm',
    'execution_strike': 'error',
    'heal_applied': 'purchase',
    'lifesteal_trigger': 'purchase',

    // Crowd Control & Special Hooks
    'stun_applied': 'error',
    'freeze_shatter': 'error',
    'taunt_applied': 'warning',
    'charm_applied': 'warning',

    // Life Cycle & Breach Events
    'unit_death': 'defeat',
    'minion_despawn': 'back',
    'stage_breach': 'warning',
    'victory': 'victory',
    'defeat': 'defeat'
  };

  /**
   * Complete relative volume multipliers per combat event type.
   * @type {Object.<string, number>}
   */
  const EVENT_VOLUME_WEIGHTS = {
    'basic_attack': 0.5,
    'melee_attack': 0.55,
    'ranged_attack': 0.45,
    'attack_miss': 0.4,
    'projectile_launch': 0.5,
    'projectile_impact': 0.6,
    'projectile_bounce': 0.55,
    'ability_telegraph': 0.85,
    'ability_cast': 0.9,
    'ability_channel': 0.7,
    'ability_interrupt': 0.85,
    'status_tick': 0.3,
    'status_apply': 0.5,
    'status_remove': 0.45,
    'shield_absorb': 0.7,
    'shield_break': 0.85,
    'critical_hit': 0.95,
    'execution_strike': 1.0,
    'heal_applied': 0.65,
    'lifesteal_trigger': 0.6,
    'stun_applied': 0.8,
    'freeze_shatter': 0.85,
    'taunt_applied': 0.75,
    'charm_applied': 0.75,
    'unit_death': 0.85,
    'minion_despawn': 0.5,
    'stage_breach': 1.0,
    'victory': 1.0,
    'defeat': 1.0
  };

  /**
   * Priority ranking map for combat audio events during polyphony throttling.
   * Priority 3 (Highest), Priority 2 (Medium), Priority 1 (Standard).
   * @type {Object.<string, number>}
   */
  const EVENT_PRIORITIES = {
    // Priority 3 (Highest)
    'victory': 3,
    'defeat': 3,
    'stage_breach': 3,
    'unit_death': 3,
    'execution_strike': 3,
    'ability_cast': 3,
    'ability_interrupt': 3,

    // Priority 2 (Medium)
    'critical_hit': 2,
    'shield_break': 2,
    'shield_absorb': 2,
    'projectile_impact': 2,
    'projectile_bounce': 2,
    'heal_applied': 2,
    'lifesteal_trigger': 2,
    'stun_applied': 2,
    'freeze_shatter': 2,
    'taunt_applied': 2,
    'charm_applied': 2,

    // Priority 1 (Standard)
    'basic_attack': 1,
    'melee_attack': 1,
    'ranged_attack': 1,
    'projectile_launch': 1,
    'ability_telegraph': 1,
    'ability_channel': 1,
    'status_apply': 1,
    'status_remove': 1,
    'attack_miss': 1,
    'status_tick': 1,
    'minion_despawn': 1
  };

  /* ==========================================================================
     2. MODULE INTERNAL STATE
     ========================================================================== */

  let isEnabled = true;
  let masterVolumeMultiplier = 1.0;
  let currentArenaWidth = DEFAULT_ARENA_WIDTH;
  let customSfxMap = {};
  let customSystemAudio = null;

  // Dedicated wall-clock throttle state for standalone triggerEvent() calls only
  const standaloneCategoryCounts = new Map();
  let lastThrottleResetTime = 0;

  /* ==========================================================================
     3. SYSTEMAUDIO BRIDGE RESOLVER
     ========================================================================== */

  /**
   * Retrieves active SystemAudio module instance from global context or injected reference.
   * Lookup Order:
   * 1. customSystemAudio (injected via init)
   * 2. root.SystemAudio
   * 3. window.SystemAudio
   * 4. globalThis.SystemAudio
   * 5. self.SystemAudio
   * 6. global.SystemAudio
   *
   * @returns {Object|null} SystemAudio reference or null.
   */
  function getSystemAudio() {
    if (customSystemAudio) {
      return customSystemAudio;
    }
    if (typeof root !== 'undefined' && root && root.SystemAudio) {
      return root.SystemAudio;
    }
    if (typeof window !== 'undefined' && window && window.SystemAudio) {
      return window.SystemAudio;
    }
    if (typeof globalThis !== 'undefined' && globalThis && globalThis.SystemAudio) {
      return globalThis.SystemAudio;
    }
    if (typeof self !== 'undefined' && self && self.SystemAudio) {
      return self.SystemAudio;
    }
    if (typeof global !== 'undefined' && global && global.SystemAudio) {
      return global.SystemAudio;
    }
    return null;
  }

  /* ==========================================================================
     4. HELPER UTILITIES & SPATIAL MATH
     ========================================================================== */

  /**
   * Retrieves high-resolution current timestamp using performance.now() with Date.now() fallback.
   * @returns {number} Current timestamp in milliseconds.
   */
  function getCurrentTime() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  /**
   * Checks if elapsed time since last standalone throttle reset exceeds the 16.6 ms window threshold.
   * Reserved strictly for standalone triggerEvent() calls so processFrameEvents() always receives
   * an isolated per-frame budget regardless of tick frequency.
   */
  function checkStandaloneThrottleWindowReset() {
    const now = getCurrentTime();
    if (now < lastThrottleResetTime || (now - lastThrottleResetTime) >= FRAME_THROTTLE_WINDOW_MS) {
      standaloneCategoryCounts.clear();
      lastThrottleResetTime = now;
    }
  }

  /**
   * Safely clamps pitch value to allowed range [0.1, 2.0].
   * @param {number} pitch Pitch value.
   * @returns {number} Clamped pitch value.
   */
  function clampPitch(pitch) {
    if (!Number.isFinite(pitch)) {
      return 1.0;
    }
    return Math.max(0.1, Math.min(2.0, pitch));
  }

  /**
   * Evaluates priority ranking (3, 2, 1) for event object or string.
   * @param {Object|string} event Event object or event type string.
   * @returns {number} Priority rating.
   */
  function getEventPriority(event) {
    if (!event) return 1;
    const eventType = (typeof event === 'string') ? event : (event.type || event.eventType || event.name);
    if (typeof eventType !== 'string' || !eventType) return 1;
    return Object.prototype.hasOwnProperty.call(EVENT_PRIORITIES, eventType) ? EVENT_PRIORITIES[eventType] : 1;
  }

  /**
   * Calculates stereo panning value (-1.0 to +1.0) from unit X-coordinate on arena canvas.
   * Formula: Pan = (clampedX - centerX) / centerX
   *
   * @param {number} xUnit X-coordinate of unit or combat effect in pixels.
   * @param {number} [customArenaWidth] Optional arena width override.
   * @returns {number} Panning value clamped to range [-1.0, 1.0].
   */
  function calculatePan(xUnit, customArenaWidth) {
    if (!Number.isFinite(xUnit)) {
      return 0.0;
    }
    let width = currentArenaWidth;
    if (Number.isFinite(customArenaWidth) && customArenaWidth > 0) {
      width = customArenaWidth;
    } else if (!Number.isFinite(width) || width <= 0) {
      width = DEFAULT_ARENA_WIDTH;
    }

    const centerX = width / 2;
    const clampedX = Math.max(0, Math.min(width, xUnit));
    return (clampedX - centerX) / centerX;
  }

  /**
   * Computes net volume for sound event based on event weight, explicit volume parameters, and master multiplier.
   * Checks explicit properties in order: options.volume, options.vol, options.sfxVolume, options.options.volume, options.payload.volume.
   *
   * @param {string} eventType Combat simulation event identifier.
   * @param {Object|number|string|null} [options={}] Additional options or event payload.
   * @returns {number} Calculated net volume between 0.0 and 1.0.
   */
  function calculateVolume(eventType, options = {}) {
    let explicitVolume = null;

    if (Number.isFinite(options)) {
      explicitVolume = options;
    } else if (typeof options === 'object' && options !== null) {
      if (Number.isFinite(options.volume)) {
        explicitVolume = options.volume;
      } else if (Number.isFinite(options.vol)) {
        explicitVolume = options.vol;
      } else if (Number.isFinite(options.sfxVolume)) {
        explicitVolume = options.sfxVolume;
      } else if (options.options && typeof options.options === 'object' && Number.isFinite(options.options.volume)) {
        explicitVolume = options.options.volume;
      } else if (options.payload && typeof options.payload === 'object' && Number.isFinite(options.payload.volume)) {
        explicitVolume = options.payload.volume;
      }
    }

    if (explicitVolume !== null) {
      return Math.max(0, Math.min(1.0, explicitVolume * masterVolumeMultiplier));
    }

    const typeKey = (typeof eventType === 'string') ? eventType : '';
    const baseWeight = Object.prototype.hasOwnProperty.call(EVENT_VOLUME_WEIGHTS, typeKey)
      ? EVENT_VOLUME_WEIGHTS[typeKey]
      : 0.6;
    return Math.max(0, Math.min(1.0, baseWeight * masterVolumeMultiplier));
  }

  /**
   * Safely extracts horizontal X position from simulation event payloads or entity coordinates.
   * Uses Number.isFinite() so x === 0 at the left arena boundary is preserved rather than treated as falsy.
   *
   * @param {Object} event Simulation event object.
   * @returns {number|null} X position coordinate or null if missing.
   */
  function extractXPosition(event) {
    if (!event || typeof event !== 'object') return null;

    if (Number.isFinite(event.x)) return event.x;
    if (Number.isFinite(event.posX)) return event.posX;
    if (event.position && Number.isFinite(event.position.x)) return event.position.x;

    const entities = [event.unit, event.caster, event.attacker, event.target, event.source, event.minion];
    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (ent && typeof ent === 'object') {
        if (ent.position && Number.isFinite(ent.position.x)) {
          return ent.position.x;
        }
        if (Number.isFinite(ent.x)) {
          return ent.x;
        }
        if (Number.isFinite(ent.posX)) {
          return ent.posX;
        }
        if (ent.unit && typeof ent.unit === 'object') {
          if (ent.unit.position && Number.isFinite(ent.unit.position.x)) {
            return ent.unit.position.x;
          }
          if (Number.isFinite(ent.unit.x)) {
            return ent.unit.x;
          }
        }
      }
    }

    return null;
  }

  /**
   * Safely extracts vertical Y position from simulation event payloads or entity coordinates.
   * Uses Number.isFinite() so y === 0 is preserved rather than treated as falsy.
   *
   * @param {Object} event Simulation event object.
   * @returns {number|null} Y position coordinate or null if missing.
   */
  function extractYPosition(event) {
    if (!event || typeof event !== 'object') return null;

    if (Number.isFinite(event.y)) return event.y;
    if (Number.isFinite(event.posY)) return event.posY;
    if (event.position && Number.isFinite(event.position.y)) return event.position.y;

    const entities = [event.unit, event.caster, event.attacker, event.target, event.source, event.minion];
    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (ent && typeof ent === 'object') {
        if (ent.position && Number.isFinite(ent.position.y)) {
          return ent.position.y;
        }
        if (Number.isFinite(ent.y)) {
          return ent.y;
        }
        if (Number.isFinite(ent.posY)) {
          return ent.posY;
        }
        if (ent.unit && typeof ent.unit === 'object') {
          if (ent.unit.position && Number.isFinite(ent.unit.position.y)) {
            return ent.unit.position.y;
          }
          if (Number.isFinite(ent.unit.y)) {
            return ent.unit.y;
          }
        }
      }
    }

    return null;
  }

  /**
   * Helper utility to check if a sound property value is explicitly suppressed (null, false, or empty/whitespace string).
   * @param {*} val Value to check.
   * @returns {boolean} True if value is explicitly null, false, or empty/whitespace string.
   */
  function isFalsySound(val) {
    return val === null || val === false || (typeof val === 'string' && val.trim() === '');
  }

  /**
   * Resolves sound effect key using a standardized event-first resolution order:
   * 1. Explicit mute suppression check on event.sfxKey and event.soundEffect.
   * 2. Direct event SFX key: event.sfxKey || event.soundEffect.
   * 3. Registered custom map override: customSfxMap[eventType].
   * 4. Built-in default event SFX map: DEFAULT_EVENT_SFX_MAP[eventType].
   *
   * @param {Object|string} event Simulation combat event payload or event type string.
   * @returns {string|null} Resolved SFX key or null if suppressed/unmapped.
   */
  function resolveSFXKey(event) {
    if (!event) return null;

    if (typeof event === 'string') {
      const trimmedType = event.trim();
      if (!trimmedType) return null;
      if (Object.prototype.hasOwnProperty.call(customSfxMap, trimmedType)) {
        const customMapped = customSfxMap[trimmedType];
        return (typeof customMapped === 'string' && customMapped.trim() !== '') ? customMapped.trim() : null;
      }
      return Object.prototype.hasOwnProperty.call(DEFAULT_EVENT_SFX_MAP, trimmedType)
        ? DEFAULT_EVENT_SFX_MAP[trimmedType]
        : null;
    }

    if (typeof event !== 'object') return null;

    // 1. Explicit mute suppression: immediately return null without map fallback
    if (isFalsySound(event.sfxKey) || isFalsySound(event.soundEffect)) {
      return null;
    }

    // 2. Direct event-level SFX resolution
    const directSfx = event.sfxKey || event.soundEffect;
    if (typeof directSfx === 'string' && directSfx.trim() !== '') {
      return directSfx.trim();
    }

    // 3 & 4. Event-type map fallback resolution
    const eventType = event.type || event.eventType || event.name;
    if (typeof eventType === 'string' && eventType) {
      if (Object.prototype.hasOwnProperty.call(customSfxMap, eventType)) {
        const customKey = customSfxMap[eventType];
        return (typeof customKey === 'string' && customKey.trim() !== '') ? customKey.trim() : null;
      }
      if (Object.prototype.hasOwnProperty.call(DEFAULT_EVENT_SFX_MAP, eventType)) {
        return DEFAULT_EVENT_SFX_MAP[eventType];
      }
    }

    return null;
  }

  /* ==========================================================================
     5. EVENT PROCESSING & SOUND DISPATCHING
     ========================================================================== */

  /**
   * Safely dispatches sound effect execution to SystemAudio.
   * Supports multiple SystemAudio method signatures: playSFX, play, playSound, trigger.
   * Ensures sfxOptions contains { pan, volume, pitch, position: { x, y } } and catches both
   * synchronous errors and rejected Promises (e.g., missing audio buffers or AudioContext restrictions).
   *
   * @param {string} sfxName Sound effect template key or asset name.
   * @param {Object} [options={}] Playback parameters including pan, volume, pitch, x, y.
   */
  function safePlaySFX(sfxName, options = {}) {
    if (!isEnabled || typeof sfxName !== 'string') return;
    const trimmedSfxName = sfxName.trim();
    if (!trimmedSfxName) return;

    try {
      const sysAudio = getSystemAudio();
      if (!sysAudio) return;

      const hasOptionsObj = (typeof options === 'object' && options !== null);
      const panValue = (hasOptionsObj && Number.isFinite(options.pan)) ? options.pan : 0;
      const volumeValue = (hasOptionsObj && Number.isFinite(options.volume)) ? options.volume : 0.8;
      const rawPitch = (hasOptionsObj && Number.isFinite(options.pitch)) ? options.pitch : 1.0;
      const pitchValue = clampPitch(rawPitch);

      let posX = currentArenaWidth / 2;
      let posY = 400;

      if (hasOptionsObj) {
        if (Number.isFinite(options.x)) {
          posX = options.x;
        } else if (options.position && Number.isFinite(options.position.x)) {
          posX = options.position.x;
        }

        if (Number.isFinite(options.y)) {
          posY = options.y;
        } else if (options.position && Number.isFinite(options.position.y)) {
          posY = options.position.y;
        }
      }

      const sfxOptions = {
        pan: panValue,
        volume: volumeValue,
        pitch: pitchValue,
        position: {
          x: posX,
          y: posY
        }
      };

      let dispatchResult = null;
      if (typeof sysAudio.playSFX === 'function') {
        dispatchResult = sysAudio.playSFX(trimmedSfxName, sfxOptions);
      } else if (typeof sysAudio.play === 'function') {
        dispatchResult = sysAudio.play(trimmedSfxName, sfxOptions);
      } else if (typeof sysAudio.playSound === 'function') {
        dispatchResult = sysAudio.playSound(trimmedSfxName, sfxOptions);
      } else if (typeof sysAudio.trigger === 'function') {
        dispatchResult = sysAudio.trigger(trimmedSfxName, sfxOptions);
      }

      if (dispatchResult && typeof dispatchResult.catch === 'function') {
        dispatchResult.catch(function (asyncErr) {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn('[EngineAudio] Async exception encountered while dispatching sound effect:', asyncErr);
          }
        });
      }
    } catch (err) {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[EngineAudio] Exception encountered while dispatching sound effect:', err);
      }
    }
  }

  /**
   * Dispatches a single combat simulation event to the audio bridge using the supplied category counter map.
   * Silently exits if resolveSFXKey returns null (e.g., explicitly muted or unmapped events) or if the
   * category cap (MAX_EVENTS_PER_CATEGORY = 3) has already been reached.
   *
   * @param {Object|string} event Combat event payload or event type string.
   * @param {number} arenaWidth Active virtual arena width.
   * @param {Map<string, number>} categoryCountsMap Category throttle counter map for this scope.
   * @returns {boolean} True if a sound effect was dispatched, false if skipped/suppressed/throttled.
   */
  function dispatchCombatEvent(event, arenaWidth, categoryCountsMap) {
    if (!event) return false;

    const eventType = (typeof event === 'string') ? event : (event.type || event.eventType || event.name);
    if (typeof eventType !== 'string' || !eventType) return false;

    const sfxKey = resolveSFXKey(event);
    if (!sfxKey) return false;

    const width = (Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : currentArenaWidth;

    // Throttle high-frequency repeat event categories (max 3 per category)
    const currentCount = categoryCountsMap.get(eventType) || 0;
    if (currentCount >= MAX_EVENTS_PER_CATEGORY) {
      return false;
    }
    categoryCountsMap.set(eventType, currentCount + 1);

    // Extract spatial coordinates
    const xPos = extractXPosition(event);
    const yPos = extractYPosition(event);
    const panVal = (xPos !== null) ? calculatePan(xPos, width) : 0.0;
    const volumeVal = calculateVolume(eventType, event);

    let pitchVal = 1.0;
    if (typeof event === 'object' && event !== null && Number.isFinite(event.pitch)) {
      pitchVal = event.pitch;
    } else {
      pitchVal = 0.95 + Math.random() * 0.1;
    }
    pitchVal = clampPitch(pitchVal);

    const options = {
      pan: panVal,
      volume: volumeVal,
      pitch: pitchVal
    };
    if (xPos !== null) options.x = xPos;
    if (yPos !== null) options.y = yPos;

    safePlaySFX(sfxKey, options);
    return true;
  }

  /* ==========================================================================
     6. PUBLIC MODULE API INTERFACE
     ========================================================================== */

  const EngineAudio = {

    /**
     * Initializes the combat audio coordinator module.
     * Registers injected custom audio engine reference and updates arena metrics.
     * @param {Object} [config={}] Configuration overrides.
     */
    init: function (config = {}) {
      if (!config || typeof config !== 'object') {
        config = {};
      }

      if (typeof config.enabled === 'boolean') {
        isEnabled = config.enabled;
      }
      if (Number.isFinite(config.masterVolume)) {
        masterVolumeMultiplier = Math.max(0, Math.min(1.0, config.masterVolume));
      }
      if (Number.isFinite(config.arenaWidth) && config.arenaWidth > 0) {
        currentArenaWidth = config.arenaWidth;
      } else if (Number.isFinite(config.arena_width) && config.arena_width > 0) {
        currentArenaWidth = config.arena_width;
      }

      if (config.systemAudio || config.audioEngine || config.systemAudioRef) {
        customSystemAudio = config.systemAudio || config.audioEngine || config.systemAudioRef;
      }

      if (config.sfxMap && typeof config.sfxMap === 'object') {
        customSfxMap = { ...config.sfxMap };
      }

      standaloneCategoryCounts.clear();
      lastThrottleResetTime = getCurrentTime();
      if (typeof console !== 'undefined' && typeof console.log === 'function') {
        console.log('[EngineAudio] Combat Audio Bridge & Spatial Coordinator initialized.');
      }
    },

    /**
     * Processes array of combat simulation events generated during an EngineCore frame tick.
     * Priority ranks events (Priority 3 > 2 > 1) and grants a fresh per-frame budget
     * (max 3 per category, max 8 total dispatched per frame) decoupled from wall-clock timing.
     *
     * Accepts signature calls of:
     * - processFrameEvents(eventsArray)
     * - processFrameEvents(state, eventsArray)
     * - processFrameEvents(state)
     *
     * @param {Array<Object>|Object} arg1 Array of simulation events OR simulation state object.
     * @param {Array<Object>|Object} [arg2] Array of simulation events or state object.
     */
    processFrameEvents: function (arg1, arg2) {
      let events = null;
      let stateObj = null;

      if (Array.isArray(arg1)) {
        events = arg1;
        if (arg2 && typeof arg2 === 'object' && !Array.isArray(arg2)) {
          stateObj = arg2;
        }
      } else if (arg1 && typeof arg1 === 'object') {
        stateObj = arg1;
        if (Array.isArray(arg2)) {
          events = arg2;
        } else if (Array.isArray(arg1.events)) {
          events = arg1.events;
        } else if (Array.isArray(arg1.combatEvents)) {
          events = arg1.combatEvents;
        }
      }

      // Update currentArenaWidth dynamically if state object is provided
      if (stateObj) {
        if (Number.isFinite(stateObj.arenaWidth) && stateObj.arenaWidth > 0) {
          currentArenaWidth = stateObj.arenaWidth;
        } else if (stateObj.arena && Number.isFinite(stateObj.arena.width) && stateObj.arena.width > 0) {
          currentArenaWidth = stateObj.arena.width;
        } else if (stateObj.arenaConfig && Number.isFinite(stateObj.arenaConfig.width) && stateObj.arenaConfig.width > 0) {
          currentArenaWidth = stateObj.arenaConfig.width;
        }
      }

      if (!isEnabled || !Array.isArray(events) || events.length === 0) {
        return;
      }

      // Fresh isolated per-frame category counter map (never gated by 16.6ms wall-clock window)
      const perFrameCounts = new Map();

      // Stable sort frame events by priority descending (preserving relative order for equal priority)
      const indexedEvents = events.map((ev, index) => ({
        ev: ev,
        index: index,
        priority: getEventPriority(ev)
      }));

      indexedEvents.sort((a, b) => {
        if (b.priority !== a.priority) {
          return b.priority - a.priority;
        }
        return a.index - b.index;
      });

      let dispatchedCount = 0;
      for (let i = 0; i < indexedEvents.length && dispatchedCount < MAX_EVENTS_PER_FRAME; i++) {
        if (dispatchCombatEvent(indexedEvents[i].ev, currentArenaWidth, perFrameCounts)) {
          dispatchedCount++;
        }
      }
    },

    /**
     * Triggers an individual sound effect event directly with a 16.6 ms wall-clock category throttle.
     * Normalizes primitive parameters (e.g., number for X coordinate, string for sfxKey, or false to mute).
     *
     * @param {string} eventType Type key of event (e.g. 'basic_attack', 'unit_death').
     * @param {Object|number|string|boolean} [payload={}] Spatial and sound configuration payload or primitive X/sfxKey.
     */
    triggerEvent: function (eventType, payload = {}) {
      if (!isEnabled) return;

      checkStandaloneThrottleWindowReset();

      let eventObj = {};
      if (Number.isFinite(payload)) {
        eventObj = { x: payload };
      } else if (typeof payload === 'string' || payload === false) {
        eventObj = { sfxKey: payload };
      } else if (typeof payload === 'object' && payload !== null) {
        eventObj = { ...payload };
      }

      eventObj.type = eventType;
      dispatchCombatEvent(eventObj, currentArenaWidth, standaloneCategoryCounts);
    },

    /**
     * Explicit spatial stereo panning calculation based on unit X coordinate on arena canvas.
     * Math: Pan = (clampedX - centerX) / centerX
     *
     * @param {number} xUnit X coordinate of unit in pixels.
     * @param {number} [customArenaWidth] Optional custom arena width override.
     * @returns {number} Panning scalar between -1.0 and +1.0.
     */
    calculatePan: calculatePan,

    /**
     * Plays explicit sound effect name with custom panning and volume settings.
     *
     * @param {string} sfxName Key name of sound effect.
     * @param {number} [xUnit=500] Unit horizontal X position for spatial calculation.
     * @param {number} [volume=1.0] Relative volume level.
     */
    playSpatialSFX: function (sfxName, xUnit = 500, volume = 1.0) {
      if (!isEnabled || typeof sfxName !== 'string' || sfxName.trim() === '') return;
      const pan = calculatePan(xUnit, currentArenaWidth);
      const effectiveVolume = Number.isFinite(volume) ? volume : 1.0;
      const options = {
        pan: pan,
        volume: Math.max(0, Math.min(1.0, effectiveVolume * masterVolumeMultiplier))
      };
      if (Number.isFinite(xUnit)) {
        options.x = xUnit;
      }
      safePlaySFX(sfxName.trim(), options);
    },

    /**
     * Registers or updates custom sound mapping overrides.
     * @param {Object.<string, string>} map Object mapping event types to sound effect keys.
     */
    registerSFXMap: function (map) {
      if (map && typeof map === 'object') {
        customSfxMap = { ...customSfxMap, ...map };
      }
    },

    /**
     * Sets master volume scalar for engine audio bridge.
     * @param {number} multiplier Volume level between 0.0 and 1.0.
     */
    setVolumeMultiplier: function (multiplier) {
      if (Number.isFinite(multiplier)) {
        masterVolumeMultiplier = Math.max(0, Math.min(1.0, multiplier));
      }
    },

    /**
     * Toggles enable/disable state of combat sound dispatcher.
     * @param {boolean} enabled Active status flag.
     */
    setEnabled: function (enabled) {
      isEnabled = Boolean(enabled);
    },

    /**
     * Resets standalone event throttle counters and cached timestamp state.
     */
    reset: function () {
      standaloneCategoryCounts.clear();
      lastThrottleResetTime = getCurrentTime();
    }
  };

  return EngineAudio;
}));