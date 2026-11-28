/**
 * system_audio.js - Standalone Game Audio Engine ('SystemAudio')
 *
 * Comprehensive audio management system supporting Web Audio API synthesizers,
 * HTML5 Audio fallback, multi-track dynamic BGM crossfading, procedural BGM synthesizer,
 * procedural SFX generation, stereo spatial panning across the 1000x1250 virtual arena,
 * audio pooling/polyphony control, and integration with SystemGameData for persistent volume controls.
 */

/* ==========================================================================
   1. UMD & MODULE DEFINITION
   ========================================================================== */

(function (root, factory) {
  const audioModule = factory(root);

  if (typeof define === 'function' && define.amd) {
    define([], function () { return audioModule; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = audioModule;
    if (typeof globalThis !== 'undefined') globalThis.SystemAudio = audioModule;
    if (typeof global !== 'undefined') global.SystemAudio = audioModule;
    if (root && typeof root === 'object') root.SystemAudio = audioModule;
  } else {
    if (typeof globalThis !== 'undefined') globalThis.SystemAudio = audioModule;
    if (root && typeof root === 'object') root.SystemAudio = audioModule;
  }
}(
  typeof self !== 'undefined'
    ? self
    : (typeof globalThis !== 'undefined'
      ? globalThis
      : (typeof global !== 'undefined' ? global : this)),
  function (root) {

    /* ==========================================================================
       2. CORE CONSTANTS & CONFIGURATION
       ========================================================================== */

    // --- Engine State Variables ---
    let audioCtx = null;
    let masterGain = null;
    let musicGain = null;
    let sfxGain = null;
    let ambientGain = null;
    let uiGain = null;

    let isInitialized = false;
    let isMuted = false;

    // Audio Buffers & Asset Caches
    const audioBuffers = new Map();
    const activeSources = new Set();
    const activeMusicTrack = { name: null, source: null, gainNode: null, element: null };

    // Procedural BGM Engine State
    let bgmTimer = null;
    let bgmStep = 0;
    let isBgmPlaying = false;
    let bgmFilterNode = null;

    // Polyphony Limiting State
    let currentSfxCount = 0;

    // --- Engine Configuration Settings ---
    const settings = {
      masterVolume: 0.8,
      musicVolume: 0.7,
      sfxVolume: 0.9,
      ambientVolume: 0.5,
      uiVolume: 0.7,
      spatialEnabled: true,
      synthFallback: true
    };

    // Virtual arena dimensions for spatial audio panning (-1.0 left to +1.0 right)
    // Aligned with EngineArena.VIRTUAL_BOUNDS (1000 x 1250) and EngineAudio (DEFAULT_ARENA_WIDTH = 1000)
    const ARENA_BOUNDS = { width: 1000, height: 1250 };
    let hasCustomArenaBounds = false;

    // Maximum concurrent sound effects limit
    const MAX_CONCURRENT_SFX = 16;

    // Storage key for settings persistence
    const STORAGE_KEY = 'game_settings_storage';

    // --- Musical Data Structures ---
    // Atmospheric Tactical Chords (Am -> F -> C -> G)
    const BGM_CHORDS = [
      { bass: 110.00, pad: [220.00, 261.63, 329.63], arp: [440.00, 523.25, 659.25, 523.25] }, // Am
      { bass: 87.31,  pad: [174.61, 220.00, 261.63], arp: [349.23, 440.00, 523.25, 440.00] }, // F
      { bass: 130.81, pad: [261.63, 329.63, 392.00], arp: [523.25, 659.25, 783.99, 659.25] }, // C
      { bass: 98.00,  pad: [196.00, 246.94, 293.66], arp: [392.00, 493.88, 587.33, 493.88] }  // G
    ];

    /* ==========================================================================
       3. ENVIRONMENT & ARENA GEOMETRY HELPERS
       ========================================================================== */

    /**
     * Resolves current virtual arena dimensions, reading EngineArena.VIRTUAL_BOUNDS
     * when available unless overridden via setArenaBounds().
     * @returns {{ width: number, height: number }}
     */
    function getArenaBounds() {
      if (!hasCustomArenaBounds) {
        const arenaEngine =
          (root && root.EngineArena) ||
          (typeof globalThis !== 'undefined' && globalThis.EngineArena) ||
          (typeof window !== 'undefined' && window.EngineArena) ||
          null;

        if (arenaEngine && arenaEngine.VIRTUAL_BOUNDS) {
          const vb = arenaEngine.VIRTUAL_BOUNDS;
          const w = (typeof vb.WIDTH === 'number' && Number.isFinite(vb.WIDTH) && vb.WIDTH > 0)
            ? vb.WIDTH
            : ARENA_BOUNDS.width;
          const h = (typeof vb.HEIGHT === 'number' && Number.isFinite(vb.HEIGHT) && vb.HEIGHT > 0)
            ? vb.HEIGHT
            : ARENA_BOUNDS.height;
          return { width: w, height: h };
        }
      }

      return { width: ARENA_BOUNDS.width, height: ARENA_BOUNDS.height };
    }

    /**
     * Safely resumes a suspended AudioContext without throwing unhandled rejections.
     */
    function resumeAudioContextSafely() {
      if (isInitialized && audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try {
          const resumeResult = audioCtx.resume();
          if (resumeResult && typeof resumeResult.catch === 'function') {
            resumeResult.catch(() => {});
          }
        } catch (e) {}
      }
    }

    /* ==========================================================================
       4. PERSISTENCE & DATA INTEGRATION
       ========================================================================== */

    /**
     * Retrieves the global SystemGameData instance if available.
     * @returns {Object|null} SystemGameData instance or null.
     */
    function getGameDataSystem() {
      return (
        (root && root.SystemGameData) ||
        (typeof globalThis !== 'undefined' && globalThis.SystemGameData) ||
        (typeof window !== 'undefined' && window.SystemGameData) ||
        null
      );
    }

    /**
     * Normalizes a saved volume value from either [0, 1] or [0, 100] into [0, 1].
     * @param {number} rawVal Saved volume number.
     * @param {number} fallback Default normalized volume.
     * @returns {number}
     */
    function normalizeSavedVolume(rawVal, fallback) {
      if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
        return fallback;
      }
      const scaled = rawVal > 1 ? rawVal / 100 : rawVal;
      return Math.max(0, Math.min(1, scaled));
    }

    /**
     * Loads saved audio settings from SystemGameData or localStorage fallback.
     */
    function loadSavedSettings() {
      const sysData = getGameDataSystem();
      if (sysData && typeof sysData.get === 'function') {
        const data = sysData.get('settings_data');
        if (data) {
          settings.masterVolume = normalizeSavedVolume(data.masterVolume, 0.8);
          settings.musicVolume = normalizeSavedVolume(data.bgmVolume ?? data.musicVolume, 0.7);
          if (typeof data.sfxVolume === 'number' && Number.isFinite(data.sfxVolume)) {
            settings.sfxVolume = normalizeSavedVolume(data.sfxVolume, settings.sfxVolume);
          }
          isMuted = Boolean(data.muteAll ?? data.isMuted);
          return;
        }
      }

      if (typeof localStorage === 'undefined' || !localStorage) {
        return;
      }

      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)) {
            settings.masterVolume = normalizeSavedVolume(parsed.masterVolume, settings.masterVolume);
          }
          if (
            (typeof parsed.bgmVolume === 'number' && Number.isFinite(parsed.bgmVolume)) ||
            (typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume))
          ) {
            const bgm = (typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume))
              ? parsed.musicVolume
              : parsed.bgmVolume;
            settings.musicVolume = normalizeSavedVolume(bgm, settings.musicVolume);
          }
          if (typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)) {
            settings.sfxVolume = normalizeSavedVolume(parsed.sfxVolume, settings.sfxVolume);
          }
          if (typeof parsed.isMuted === 'boolean' || typeof parsed.muteAll === 'boolean') {
            isMuted = Boolean(parsed.isMuted ?? parsed.muteAll);
          }
        }
      } catch (e) {
        console.warn('[SystemAudio] Could not load audio settings from localStorage:', e);
      }
    }

    /**
     * Persists current audio settings to SystemGameData and localStorage.
     */
    function saveSettings() {
      const sysData = getGameDataSystem();
      if (sysData && typeof sysData.updateSettingsData === 'function') {
        sysData.updateSettingsData({
          masterVolume: Math.round(settings.masterVolume * 100),
          bgmVolume: Math.round(settings.musicVolume * 100),
          sfxVolume: Math.round(settings.sfxVolume * 100),
          muteAll: isMuted
        });
        if (typeof sysData.saveSettings === 'function') {
          sysData.saveSettings();
        }
      }

      if (typeof localStorage === 'undefined' || !localStorage) {
        return;
      }

      try {
        const payload = {
          masterVolume: Math.round(settings.masterVolume * 100),
          musicVolume: Math.round(settings.musicVolume * 100),
          bgmVolume: Math.round(settings.musicVolume * 100),
          sfxVolume: Math.round(settings.sfxVolume * 100),
          isMuted: isMuted,
          muteAll: isMuted
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (e) {
        console.warn('[SystemAudio] Could not save audio settings:', e);
      }
    }

    /* ==========================================================================
       5. AUDIO CONTEXT & MASTER ROUTING MANAGEMENT
       ========================================================================== */

    /**
     * Initializes the Web Audio API context and gain node routing hierarchy.
     * @returns {boolean} True if initialized successfully, false otherwise.
     */
    function initAudioContext() {
      if (isInitialized && audioCtx) {
        resumeAudioContextSafely();
        return true;
      }

      try {
        const AudioContextClass =
          (root && (root.AudioContext || root.webkitAudioContext)) ||
          (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
          (typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext)) ||
          (typeof self !== 'undefined' && (self.AudioContext || self.webkitAudioContext)) ||
          null;

        if (!AudioContextClass) {
          console.warn('[SystemAudio] Web Audio API not supported in this environment.');
          return false;
        }

        audioCtx = new AudioContextClass();

        // Create Gain Node Hierarchy
        masterGain = audioCtx.createGain();
        musicGain = audioCtx.createGain();
        sfxGain = audioCtx.createGain();
        ambientGain = audioCtx.createGain();
        uiGain = audioCtx.createGain();

        // Connect Nodes to Master
        musicGain.connect(masterGain);
        sfxGain.connect(masterGain);
        ambientGain.connect(masterGain);
        uiGain.connect(masterGain);
        masterGain.connect(audioCtx.destination);

        // Apply initial volumes
        updateNodeVolumes();

        isInitialized = true;
        console.log('[SystemAudio] Web Audio Engine initialized successfully.');
        return true;
      } catch (e) {
        console.error('[SystemAudio] Failed to initialize Audio Context:', e);
        return false;
      }
    }

    /**
     * Attaches interaction listeners to unlock AudioContext and start BGM on first user gesture.
     */
    function setupAutoplayUnlock() {
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
        return;
      }

      const unlockEvents = ['click', 'touchstart', 'keydown'];
      const unlockHandler = () => {
        if (initAudioContext()) {
          resumeAudioContextSafely();
          startBGM();
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            unlockEvents.forEach(evt => document.removeEventListener(evt, unlockHandler));
          }
        }
      };
      unlockEvents.forEach(evt => document.addEventListener(evt, unlockHandler, { once: false }));
    }

    /**
     * Updates gain node values according to current volume settings and mute state.
     */
    function updateNodeVolumes() {
      const effectiveMute = isMuted ? 0 : 1;

      if (audioCtx && masterGain && musicGain && sfxGain && ambientGain && uiGain) {
        const now = audioCtx.currentTime;
        masterGain.gain.setValueAtTime(settings.masterVolume * effectiveMute, now);
        musicGain.gain.setValueAtTime(settings.musicVolume, now);
        sfxGain.gain.setValueAtTime(settings.sfxVolume, now);
        ambientGain.gain.setValueAtTime(settings.ambientVolume, now);
        uiGain.gain.setValueAtTime(settings.uiVolume, now);
      }

      if (activeMusicTrack.element) {
        activeMusicTrack.element.volume = settings.musicVolume * settings.masterVolume * effectiveMute;
      }
    }

    /**
     * Creates a per-SFX GainNode and optional StereoPannerNode routed to the target bus.
     * @param {Object} options Playback options ({ volume, destination }).
     * @param {number} panning Stereo pan scalar in [-1.0, 1.0].
     * @param {AudioNode} [defaultBus=sfxGain] Fallback destination gain bus.
     * @returns {GainNode} Entry GainNode for the SFX instance.
     */
    function createSfxChain(options, panning, defaultBus = sfxGain) {
      const opts = (options && typeof options === 'object') ? options : {};
      const targetBus = opts.destination || defaultBus || sfxGain || masterGain;
      const clampedVol = (typeof opts.volume === 'number' && Number.isFinite(opts.volume))
        ? Math.max(0, Math.min(1, opts.volume))
        : 1.0;

      const gainNode = audioCtx.createGain();
      gainNode.gain.setValueAtTime(clampedVol, audioCtx.currentTime);

      const panner = (settings.spatialEnabled && typeof audioCtx.createStereoPanner === 'function')
        ? audioCtx.createStereoPanner()
        : null;

      if (panner) {
        panner.pan.setValueAtTime(panning, audioCtx.currentTime);
        gainNode.connect(panner);
        if (targetBus) panner.connect(targetBus);
      } else if (targetBus) {
        gainNode.connect(targetBus);
      }

      return gainNode;
    }

    /* ==========================================================================
       6. PROCEDURAL MUSIC ENGINE (BGM SYNTH)
       ========================================================================== */

    /**
     * Synthesizes and plays a single BGM note.
     * @param {number} freq Frequency in Hz.
     * @param {OscillatorType} type Oscillator wave type ('sine', 'triangle', etc.).
     * @param {number} duration Note duration in seconds.
     * @param {number} gainVal Peak gain level.
     * @param {AudioNode} destination Target AudioNode destination.
     */
    function playBgmNote(freq, type, duration, gainVal, destination) {
      if (!audioCtx || audioCtx.state !== 'running') return;
      const now = audioCtx.currentTime;

      const osc = audioCtx.createOscillator();
      const noteGain = audioCtx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      const attack = 0.06;
      noteGain.gain.setValueAtTime(0.0001, now);
      noteGain.gain.exponentialRampToValueAtTime(gainVal, now + attack);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(noteGain);
      noteGain.connect(destination);

      osc.start(now);
      osc.stop(now + duration);
    }

    /**
     * Starts procedural background music synthesizer loop.
     */
    function startProceduralBGM() {
      if (isBgmPlaying) return;
      if (!audioCtx) initAudioContext();
      if (!audioCtx) return;

      isBgmPlaying = true;
      bgmStep = 0;

      if (!bgmFilterNode && typeof audioCtx.createBiquadFilter === 'function') {
        bgmFilterNode = audioCtx.createBiquadFilter();
        bgmFilterNode.type = 'lowpass';
        bgmFilterNode.frequency.setValueAtTime(1400, audioCtx.currentTime);
        bgmFilterNode.connect(musicGain);
      }

      const dest = bgmFilterNode || musicGain;
      const stepDuration = 0.35; // Arpeggio step timing in seconds

      const scheduleStep = () => {
        if (!isBgmPlaying || !audioCtx || audioCtx.state !== 'running') return;

        const chordIndex = Math.floor(bgmStep / 8) % BGM_CHORDS.length;
        const chord = BGM_CHORDS[chordIndex];
        const subStep = bgmStep % 8;

        // Play bass drone and warm synth pad on every measure start (step 0)
        if (subStep === 0) {
          playBgmNote(chord.bass, 'triangle', stepDuration * 7.5, 0.18, dest);
          chord.pad.forEach(freq => {
            playBgmNote(freq, 'sine', stepDuration * 7.5, 0.05, dest);
          });
        }

        // Play continuous melodic arpeggio sequence
        const arpFreq = chord.arp[subStep % chord.arp.length];
        playBgmNote(arpFreq, 'sine', stepDuration * 0.85, 0.07, dest);

        bgmStep++;
      };

      scheduleStep();
      bgmTimer = setInterval(scheduleStep, stepDuration * 1000);
      if (bgmTimer && typeof bgmTimer.unref === 'function') {
        bgmTimer.unref();
      }
      activeMusicTrack.name = 'procedural_bgm';
    }

    /**
     * Stops procedural background music synthesizer loop.
     */
    function stopProceduralBGM() {
      isBgmPlaying = false;
      if (bgmTimer) {
        clearInterval(bgmTimer);
        bgmTimer = null;
      }
    }

    /**
     * Initiates BGM playback (procedural synthesizer or external audio stream).
     * @param {string|null} [url=null] Optional audio asset URL.
     */
    const startBGM = function (url = null) {
      if (!isInitialized) initAudioContext();
      resumeAudioContextSafely();
      if (activeMusicTrack.name && (activeMusicTrack.source || activeMusicTrack.element || isBgmPlaying)) {
        return;
      }
      if (url) {
        SystemAudioModule.playMusic('main_bgm', url);
      } else {
        startProceduralBGM();
      }
    };

    /* ==========================================================================
       7. PROCEDURAL SFX SYNTHESIZER (ProceduralSynth)
       ========================================================================== */

    /**
     * Resolves destination node and clamped pitch multiplier for ProceduralSynth presets.
     * Supports both ({ destination, pitch, volume }) and (destination, pitchMult).
     * @param {Object|AudioNode} arg1 Options object or destination AudioNode.
     * @param {number} [arg2] Optional positional pitch multiplier.
     * @param {AudioNode} [defaultBus=uiGain] Default destination gain bus.
     * @returns {{ destination: AudioNode, pitchMult: number }}
     */
    function resolveSynthParams(arg1, arg2, defaultBus = uiGain) {
      let destination = null;
      let rawPitch = 1.0;
      let rawVolume = null;

      if (arg1 && typeof arg1 === 'object' && typeof arg1.connect === 'function') {
        destination = arg1;
        if (typeof arg2 === 'number' && Number.isFinite(arg2)) {
          rawPitch = arg2;
        }
      } else if (arg1 && typeof arg1 === 'object') {
        destination = arg1.destination || null;
        if (typeof arg1.pitch === 'number' && Number.isFinite(arg1.pitch)) {
          rawPitch = arg1.pitch;
        } else if (typeof arg1.pitchMult === 'number' && Number.isFinite(arg1.pitchMult)) {
          rawPitch = arg1.pitchMult;
        }
        if (typeof arg1.volume === 'number' && Number.isFinite(arg1.volume)) {
          rawVolume = arg1.volume;
        }
      } else if (typeof arg2 === 'number' && Number.isFinite(arg2)) {
        rawPitch = arg2;
      }

      const pitchMult = Math.max(0.1, Math.min(2.0, rawPitch));
      const fallbackDest = defaultBus || uiGain || sfxGain || masterGain;

      if (destination) {
        if (rawVolume !== null) {
          const volGain = audioCtx.createGain();
          volGain.gain.setValueAtTime(Math.max(0, Math.min(1, rawVolume)), audioCtx.currentTime);
          volGain.connect(destination);
          return { destination: volGain, pitchMult };
        }
        return { destination, pitchMult };
      }

      if (rawVolume !== null) {
        const volGain = audioCtx.createGain();
        volGain.gain.setValueAtTime(Math.max(0, Math.min(1, rawVolume)), audioCtx.currentTime);
        if (fallbackDest) volGain.connect(fallbackDest);
        return { destination: volGain, pitchMult };
      }

      return { destination: fallbackDest, pitchMult };
    }

    /**
     * Registers a procedural oscillator in activeSources and manages currentSfxCount.
     * @param {OscillatorNode} osc Oscillator node instance.
     * @param {boolean} isPrimaryOrLast True if this oscillator controls polyphony count.
     */
    function trackSynthOscillator(osc, isPrimaryOrLast) {
      if (!osc) return;
      activeSources.add(osc);
      if (isPrimaryOrLast) {
        currentSfxCount++;
        let ended = false;
        osc.onended = () => {
          if (!ended) {
            ended = true;
            currentSfxCount = Math.max(0, currentSfxCount - 1);
          }
          activeSources.delete(osc);
        };
      } else {
        osc.onended = () => {
          activeSources.delete(osc);
        };
      }
    }

    /**
     * Synthesizer collection for procedural UI and combat sound effects.
     */
    const ProceduralSynth = {
      /** Synthesizes UI click / light impact sound effect. */
      uiClick: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(800 * pitchMult, now);
        osc.frequency.exponentialRampToValueAtTime(400 * pitchMult, now + 0.05);

        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.05);
      },

      /** Synthesizes victory fanfare musical motif routed to sfxGain. */
      victoryFanfare: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, sfxGain);
        const now = audioCtx.currentTime;
        const notes = [440, 554.37, 659.25, 880];

        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + (i * 0.12);
          const duration = (i === notes.length - 1) ? 0.6 : 0.15;

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq * pitchMult, startTime);

          gain.gain.setValueAtTime(0.4, startTime);
          gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === notes.length - 1);
          osc.start(startTime);
          osc.stop(startTime + duration);
        });
      },

      /** Synthesizes defeat horn motif routed to sfxGain. */
      defeatHorn: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, sfxGain);
        const now = audioCtx.currentTime;
        const notes = [300, 280, 260, 220];

        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + (i * 0.2);

          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq * pitchMult, startTime);

          gain.gain.setValueAtTime(0.3, startTime);
          gain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.35);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === notes.length - 1);
          osc.start(startTime);
          osc.stop(startTime + 0.35);
        });
      },

      /** Synthesizes warning / telegraph / breach alert tone. */
      warning: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(750 * pitchMult, now);

        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.15);
      },

      /** Synthesizes UI hover / ranged launch / miss blip. */
      hover: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200 * pitchMult, now);
        osc.frequency.exponentialRampToValueAtTime(1400 * pitchMult, now + 0.02);

        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.02);
      },

      /** Synthesizes confirmation / critical hit / ability cast sound effect. */
      confirm: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const now = audioCtx.currentTime;
        const notes = [523.25, 659.25, 783.99];

        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + (i * 0.04);

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * pitchMult, startTime);

          gain.gain.setValueAtTime(0.25, startTime);
          gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.08);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === notes.length - 1);
          osc.start(startTime);
          osc.stop(startTime + 0.08);
        });
      },

      /** Synthesizes back / cancel / despawn sound effect. */
      back: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const now = audioCtx.currentTime;
        const notes = [659.25, 523.25];

        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + (i * 0.05);

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * pitchMult, startTime);

          gain.gain.setValueAtTime(0.2, startTime);
          gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.07);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === notes.length - 1);
          osc.start(startTime);
          osc.stop(startTime + 0.07);
        });
      },

      /** Synthesizes error / stun / shatter / interrupt / execute alert sound effect. */
      error: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const now = audioCtx.currentTime;
        const delays = [0, 0.08];

        delays.forEach((delay, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + delay;

          osc.type = 'square';
          osc.frequency.setValueAtTime(150 * pitchMult, startTime);

          gain.gain.setValueAtTime(0.12, startTime);
          gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.06);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === delays.length - 1);
          osc.start(startTime);
          osc.stop(startTime + 0.06);
        });
      },

      /** Synthesizes toggle on / shield / buff sound effect. */
      toggleOn: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(400 * pitchMult, now);
        osc.frequency.exponentialRampToValueAtTime(880 * pitchMult, now + 0.04);

        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.04);
      },

      /** Synthesizes toggle off sound effect. */
      toggleOff: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(880 * pitchMult, now);
        osc.frequency.exponentialRampToValueAtTime(400 * pitchMult, now + 0.04);

        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.04);
      },

      /** Synthesizes purchase / coin / heal / lifesteal sound effect. */
      purchase: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const now = audioCtx.currentTime;
        const notes = [987.77, 1318.51, 1567.98, 1975.53];

        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startTime = now + (i * 0.03);

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq * pitchMult, startTime);

          gain.gain.setValueAtTime(0.22, startTime);
          gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

          osc.connect(gain);
          if (destination) gain.connect(destination);

          trackSynthOscillator(osc, i === notes.length - 1);
          osc.start(startTime);
          osc.stop(startTime + 0.12);
        });
      },

      /** Synthesizes tab switch / projectile bounce sound effect. */
      tabSwitch: function (options, pitchArg) {
        if (!audioCtx || currentSfxCount >= MAX_CONCURRENT_SFX) return;
        const { destination, pitchMult } = resolveSynthParams(options, pitchArg, uiGain);
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(600 * pitchMult, now);
        osc.frequency.exponentialRampToValueAtTime(900 * pitchMult, now + 0.03);

        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

        osc.connect(gain);
        if (destination) gain.connect(destination);

        trackSynthOscillator(osc, true);
        osc.start(now);
        osc.stop(now + 0.03);
      }
    };

    /* ==========================================================================
       8. PUBLIC API MODULE EXPORT (SystemAudioModule)
       ========================================================================== */

    // --- Internal Helper Methods ---

    /**
     * Helper function to update music volume setting and apply routing changes.
     * @param {number} vol Volume level between 0.0 and 1.0.
     */
    const setMusicVolume = function (vol) {
      if (typeof vol !== 'number' || !Number.isFinite(vol)) return;
      settings.musicVolume = Math.max(0, Math.min(1, vol));
      updateNodeVolumes();
      saveSettings();
    };

    /**
     * Helper function to update global mute state.
     * @param {boolean} muted Target mute status.
     * @returns {boolean} Updated mute status.
     */
    const setMuted = function (muted) {
      isMuted = Boolean(muted);
      updateNodeVolumes();
      saveSettings();
      return isMuted;
    };

    /**
     * Determines whether an SFX options payload includes explicit spatial coordinates or pan.
     * @param {Object} opts Normalized SFX options object.
     * @returns {boolean}
     */
    function hasSpatialInfo(opts) {
      if (!opts || typeof opts !== 'object') return false;
      if (typeof opts.pan === 'number' && Number.isFinite(opts.pan)) return true;
      if (opts.position && typeof opts.position.x === 'number' && Number.isFinite(opts.position.x)) return true;
      if (typeof opts.x === 'number' && Number.isFinite(opts.x)) return true;
      return false;
    }

    /**
     * Plays a sound effect by key or procedural fallback with optional spatial panning,
     * volume scaling, and pitch modulation.
     * @param {string} key Audio buffer key or synth sound name.
     * @param {Object} [options={}] Playback options ({ pan, volume, pitch, position, x, arenaWidth }).
     */
    const playSFX = function (key, options = {}) {
      if (!key || typeof key !== 'string') return;
      const normalizedKey = key.trim().toLowerCase();
      if (!normalizedKey) return;

      if (!isInitialized) initAudioContext();
      if (!audioCtx) return;

      resumeAudioContextSafely();

      if (currentSfxCount >= MAX_CONCURRENT_SFX) return;

      const opts = (options && typeof options === 'object') ? options : {};
      const bounds = getArenaBounds();
      const effectiveArenaWidth = (typeof opts.arenaWidth === 'number' && Number.isFinite(opts.arenaWidth) && opts.arenaWidth > 0)
        ? opts.arenaWidth
        : bounds.width;

      // Resolve stereo panning in strict priority order
      let panning = 0;
      if (!settings.spatialEnabled) {
        panning = 0;
      } else if (typeof opts.pan === 'number' && Number.isFinite(opts.pan)) {
        panning = Math.max(-1, Math.min(1, opts.pan));
      } else if (opts.position && typeof opts.position.x === 'number' && Number.isFinite(opts.position.x)) {
        panning = Math.max(-1, Math.min(1, (opts.position.x / effectiveArenaWidth) * 2 - 1));
      } else if (typeof opts.x === 'number' && Number.isFinite(opts.x)) {
        panning = Math.max(-1, Math.min(1, (opts.x / effectiveArenaWidth) * 2 - 1));
      } else {
        panning = 0;
      }

      const clampedVolume = (typeof opts.volume === 'number' && Number.isFinite(opts.volume))
        ? Math.max(0, Math.min(1, opts.volume))
        : 1.0;

      const hasExplicitPitch = (typeof opts.pitch === 'number' && Number.isFinite(opts.pitch));
      const clampedPitch = hasExplicitPitch
        ? Math.max(0.1, Math.min(2.0, opts.pitch))
        : 1.0;

      const buffer = audioBuffers.get(key) || audioBuffers.get(normalizedKey);
      if (buffer) {
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = hasExplicitPitch ? clampedPitch : (0.95 + Math.random() * 0.1);

        const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, sfxGain);
        source.connect(sfxChain);

        currentSfxCount++;
        let ended = false;
        source.onended = () => {
          if (!ended) {
            ended = true;
            currentSfxCount = Math.max(0, currentSfxCount - 1);
          }
          activeSources.delete(source);
        };

        activeSources.add(source);
        source.start(0);
        return;
      }

      const isSpatial = hasSpatialInfo(opts);
      const combatBus = sfxGain;
      const defaultUiOrCombatBus = isSpatial ? sfxGain : uiGain;

      // Procedural SFX Fallback
      switch (normalizedKey) {
        case 'click':
        case 'uiclick': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.uiClick({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'hit':
        case 'impact':
        case 'slash':
        case 'basic_attack':
        case 'melee_attack':
        case 'projectile_impact': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.uiClick({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'hover':
        case 'uihover': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.hover({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'miss':
        case 'attack_miss':
        case 'ranged_attack':
        case 'projectile_launch':
        case 'ability_channel': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.hover({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'confirm':
        case 'accept':
        case 'select': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.confirm({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'crit':
        case 'critical_hit':
        case 'cast':
        case 'ability_cast': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.confirm({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'back':
        case 'cancel': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.back({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'despawn':
        case 'minion_despawn':
        case 'status_remove': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.back({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'error':
        case 'denied': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.error({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'stun':
        case 'stun_applied':
        case 'shieldbreak':
        case 'shield_break':
        case 'shatter':
        case 'freeze_shatter':
        case 'interrupt':
        case 'ability_interrupt':
        case 'execute':
        case 'execution_strike': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.error({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'toggleon': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.toggleOn({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'shield':
        case 'shield_absorb':
        case 'buff':
        case 'status_apply': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.toggleOn({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'toggleoff': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.toggleOff({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'purchase':
        case 'coin':
        case 'reward': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.purchase({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'heal':
        case 'heal_applied':
        case 'lifesteal':
        case 'lifesteal_trigger': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.purchase({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'tab':
        case 'tabswitch': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.tabSwitch({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'bounce':
        case 'projectile_bounce': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.tabSwitch({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'victory': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.victoryFanfare({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'defeat':
        case 'death':
        case 'unit_death': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.defeatHorn({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'warning':
        case 'playwarning': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.warning({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        case 'breach':
        case 'stage_breach':
        case 'telegraph':
        case 'ability_telegraph':
        case 'taunt':
        case 'taunt_applied':
        case 'charm':
        case 'charm_applied': {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, combatBus);
          ProceduralSynth.warning({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
        default: {
          const sfxChain = createSfxChain({ volume: clampedVolume, destination: opts.destination }, panning, defaultUiOrCombatBus);
          ProceduralSynth.uiClick({ destination: sfxChain, pitch: clampedPitch });
          break;
        }
      }
    };

    /**
     * Public module interface for the SystemAudio system.
     */
    const SystemAudioModule = {
      /**
       * Initializes SystemAudio module, loads persistent settings, and starts BGM.
       * @returns {boolean} True if Web Audio API initialized successfully.
       */
      init: function () {
        loadSavedSettings();
        setupAutoplayUnlock();
        const success = initAudioContext();
        if (success && audioCtx && audioCtx.state === 'running') {
          startBGM();
        }
        return success;
      },

      /**
       * Synchronizes audio settings with current SystemGameData state.
       */
      syncWithGameData: function () {
        loadSavedSettings();
        updateNodeVolumes();
      },

      /**
       * Preloads audio asset buffers from a map of keys and URLs.
       * @param {Object.<string, string>} assets Key-URL pairs of audio assets.
       */
      preloadAssets: async function (assets) {
        if (!initAudioContext() || !audioCtx) return;

        const promises = Object.entries(assets).map(async ([key, url]) => {
          try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
            audioBuffers.set(key, audioBuffer);
          } catch (err) {
            console.warn(`[SystemAudio] Failed to load asset '${key}' at '${url}'. Fallback to synth enabled.`, err);
          }
        });

        await Promise.all(promises);
      },

      playSFX: playSFX,
      play: playSFX,

      startBGM: startBGM,
      playBGM: startBGM,
      stopBGM: stopProceduralBGM,

      /**
       * Plays background music track or audio stream with dynamic crossfading.
       * @param {string} [trackName='bgm'] Track identifier.
       * @param {string|null} [url=null] Audio file URL.
       * @param {number} [fadeDuration=1.5] Crossfade duration in seconds.
       */
      playMusic: function (trackName = 'bgm', url = null, fadeDuration = 1.5) {
        if (!isInitialized) initAudioContext();
        if (!audioCtx) return;

        resumeAudioContextSafely();

        if (activeMusicTrack.name === trackName && (activeMusicTrack.source || activeMusicTrack.element || isBgmPlaying)) {
          return;
        }

        const now = audioCtx.currentTime;

        if (activeMusicTrack.gainNode) {
          activeMusicTrack.gainNode.gain.setValueAtTime(activeMusicTrack.gainNode.gain.value, now);
          activeMusicTrack.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + fadeDuration);
          const oldSource = activeMusicTrack.source;
          const stopTimer = setTimeout(() => {
            try { if (oldSource) oldSource.stop(); } catch (e) {}
          }, fadeDuration * 1000);
          if (stopTimer && typeof stopTimer.unref === 'function') {
            stopTimer.unref();
          }
        }

        if (audioBuffers.has(trackName)) {
          stopProceduralBGM();
          const source = audioCtx.createBufferSource();
          source.buffer = audioBuffers.get(trackName);
          source.loop = true;

          const trackGain = audioCtx.createGain();
          trackGain.gain.setValueAtTime(0.0001, now);
          trackGain.gain.exponentialRampToValueAtTime(1.0, now + fadeDuration);

          source.connect(trackGain);
          trackGain.connect(musicGain);

          source.start(now);

          activeMusicTrack.name = trackName;
          activeMusicTrack.source = source;
          activeMusicTrack.gainNode = trackGain;
        } else if (url) {
          stopProceduralBGM();
          const audio = new Audio(url);
          audio.loop = true;
          audio.volume = settings.musicVolume * settings.masterVolume * (isMuted ? 0 : 1);
          audio.play().catch(err => console.warn('[SystemAudio] Music autoplay deferred:', err));

          activeMusicTrack.name = trackName;
          activeMusicTrack.element = audio;
        } else {
          startProceduralBGM();
        }
      },

      /**
       * Stops active background music track with volume fade out.
       * @param {number} [fadeDuration=1.0] Fade out duration in seconds.
       */
      stopMusic: function (fadeDuration = 1.0) {
        stopProceduralBGM();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;

        if (activeMusicTrack.gainNode) {
          activeMusicTrack.gainNode.gain.setValueAtTime(activeMusicTrack.gainNode.gain.value, now);
          activeMusicTrack.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + fadeDuration);
          const source = activeMusicTrack.source;
          const stopTimer = setTimeout(() => {
            try { if (source) source.stop(); } catch (e) {}
          }, fadeDuration * 1000);
          if (stopTimer && typeof stopTimer.unref === 'function') {
            stopTimer.unref();
          }
        } else if (activeMusicTrack.element) {
          activeMusicTrack.element.pause();
        }

        activeMusicTrack.name = null;
        activeMusicTrack.source = null;
        activeMusicTrack.gainNode = null;
        activeMusicTrack.element = null;
      },

      /**
       * Toggles global audio mute state.
       * @returns {boolean} Updated mute state.
       */
      toggleMute: function () {
        return setMuted(!isMuted);
      },

      setMuted: setMuted,

      /**
       * Sets master volume level.
       * @param {number} vol Master volume level between 0.0 and 1.0.
       */
      setMasterVolume: function (vol) {
        if (typeof vol !== 'number' || !Number.isFinite(vol)) return;
        settings.masterVolume = Math.max(0, Math.min(1, vol));
        updateNodeVolumes();
        saveSettings();
      },

      setMusicVolume: setMusicVolume,
      setBGMVolume: setMusicVolume,

      /**
       * Sets SFX volume level.
       * @param {number} vol SFX volume level between 0.0 and 1.0.
       */
      setSFXVolume: function (vol) {
        if (typeof vol !== 'number' || !Number.isFinite(vol)) return;
        settings.sfxVolume = Math.max(0, Math.min(1, vol));
        updateNodeVolumes();
        saveSettings();
      },

      /**
       * Updates virtual arena dimensions used for stereo spatial panning calculations.
       * @param {number} width Virtual arena width in pixels.
       * @param {number} height Virtual arena height in pixels.
       */
      setArenaBounds: function (width, height) {
        let updated = false;
        if (typeof width === 'number' && Number.isFinite(width) && width > 0) {
          ARENA_BOUNDS.width = width;
          updated = true;
        }
        if (typeof height === 'number' && Number.isFinite(height) && height > 0) {
          ARENA_BOUNDS.height = height;
          updated = true;
        }
        if (updated) {
          hasCustomArenaBounds = true;
        }
      },

      /**
       * Enables or disables stereo spatial panning for SFX playback.
       * @param {boolean} enabled Spatial audio state.
       * @returns {boolean} Updated spatial audio state.
       */
      setSpatialEnabled: function (enabled) {
        settings.spatialEnabled = Boolean(enabled);
        saveSettings();
        return settings.spatialEnabled;
      },

      /**
       * Stops all currently active SFX audio nodes and resets the polyphony counter.
       */
      stopAllSFX: function () {
        activeSources.forEach(source => {
          try {
            if (source && typeof source.stop === 'function') {
              source.stop();
            }
          } catch (e) {}
        });
        activeSources.clear();
        currentSfxCount = 0;
      },

      /**
       * Retrieves current audio settings object snapshot.
       * @returns {Object} Settings copy containing volume levels and mute states.
       */
      getSettings: function () {
        return {
          ...settings,
          bgmVolume: settings.musicVolume,
          isMuted: isMuted,
          muteAll: isMuted
        };
      }
    };

    /* ==========================================================================
       9. DOM INITIALIZATION & EVENT BINDINGS
       ========================================================================== */

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('DOMContentLoaded', () => {
        SystemAudioModule.init();
      });
    }

    return SystemAudioModule;
  }
));