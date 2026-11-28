/**
 * 00_page_game.js - Core Game Initialization, Responsive Wrapper Scaling, & Ambient Particle Subsystem
 */

(function (root) {
  'use strict';

  /* ==========================================================================
     SECTION 1: CONFIGURATION & CONSTANTS
     ========================================================================== */

  /**
   * Configuration options for particle physics, color palettes, rendering limits, and visual effects.
   * @type {Readonly<Object>}
   */
  const PARTICLE_CONFIG = Object.freeze({
    CANVAS_ID: 'bg-particle-canvas',
    MAX_PARTICLES: 65,
    DUST_THRESHOLD: 0.45,
    COLOR_PRIMARY_THRESHOLD: 0.35,
    COLOR_PRIMARY_RGB: '243, 208, 120',
    COLOR_SECONDARY_RGB: '200, 157, 56',
    BOUNDARY_OFFSET: 15,
    DUST_RADIUS: { MIN: 0.4, MULTIPLIER: 1.2 },
    SPARKLE_RADIUS: { MIN: 1.2, MULTIPLIER: 2.8 },
    ALPHA: {
      BASE_MIN: 0.2,
      BASE_RANGE: 0.5,
      RANGE: 0.6,
      PULSE_AMPLITUDE: 0.25,
      CLAMP_MIN: 0.05,
      CLAMP_MAX: 0.85,
      SHADOW_FACTOR: 0.8
    },
    SPEED: {
      Y_BASE: 0.15,
      Y_RANGE: 0.45,
      X_RANGE: 0.35,
      SWAY_FREQ_BASE: 0.005,
      SWAY_FREQ_RANGE: 0.02,
      SWAY_TIME_SCALE: 0.1,
      SWAY_AMPLITUDE: 0.2,
      PULSE_SPEED_BASE: 0.008,
      PULSE_SPEED_RANGE: 0.025
    },
    BLUR: {
      DUST: 2,
      SPARKLE_MIN: 4,
      SPARKLE_RANGE: 8
    }
  });

  /**
   * Configuration options for container scaling, target aspect ratios, and DOM canvas IDs.
   * @type {Readonly<Object>}
   */
  const WRAPPER_CONFIG = Object.freeze({
    ELEMENT_ID: 'game-wrapper',
    ARENA_LAYOUT_CANVAS_ID: 'arena-layout-canvas',
    ARENA_BATTLE_CANVAS_ID: 'arena-battle-canvas',
    TARGET_RATIO: 9 / 16
  });

  /**
   * DOM element identifiers for fallback UI lifecycle elements.
   * @type {Readonly<Object>}
   */
  const DOM_CONFIG = Object.freeze({
    MENU_PAGE_ID: 'menu-page'
  });

  /* ==========================================================================
     SECTION 2: AMBIENT PARTICLE SUBSYSTEM (GameBackground)
     ========================================================================== */

  /**
   * Data model representing an individual particle state in 2D space.
   * @typedef {Object} Particle
   * @property {number} x - Current horizontal coordinate on canvas.
   * @property {number} y - Current vertical coordinate on canvas.
   * @property {number} radius - Particle radius in pixels.
   * @property {string} color - RGB color component string ("R, G, B").
   * @property {number} alpha - Dynamic opacity value.
   * @property {number} baseAlpha - Baseline opacity anchor for sinusoidal pulsation.
   * @property {number} speedY - Vertical velocity (negative value for upward drift).
   * @property {number} speedX - Horizontal constant drift speed.
   * @property {number} swayFreq - Frequency multiplier for horizontal sinusoidal wave motion.
   * @property {number} pulseSpeed - Frequency multiplier for opacity pulsation wave.
   * @property {number} blur - Canvas shadow blur distance in pixels.
   */

  /**
   * Ambient particle subsystem managing HTML5 Canvas creation, physics update loops, and rendering.
   * @namespace GameBackground
   */
  const GameBackground = {
    /** @type {HTMLCanvasElement|null} */
    canvas: null,

    /** @type {CanvasRenderingContext2D|null} */
    ctx: null,

    /** @type {Particle[]} */
    particles: [],

    /** @type {number} */
    maxParticles: PARTICLE_CONFIG.MAX_PARTICLES,

    /** @type {number|null} */
    animFrameId: null,

    /**
     * Initializes the particle background subsystem, setting up canvas context and window listeners.
     * @method init
     * @returns {void}
     */
    init() {
      this.canvas = document.getElementById(PARTICLE_CONFIG.CANVAS_ID);
      if (!this.canvas) {
        console.warn(`[GameBackground] Canvas element #${PARTICLE_CONFIG.CANVAS_ID} not found.`);
        return;
      }

      // Defensive check for HTML5 Canvas 2D Context acquisition
      this.ctx = this.canvas.getContext('2d');
      if (!this.ctx) {
        console.warn('[GameBackground] Failed to acquire 2D rendering context from canvas.');
        return;
      }

      this.resize();
      this.createParticles();
      this.animate();

      window.addEventListener('resize', () => this.resize());
    },

    /**
     * Resizes the particle canvas buffer dimensions to match the browser viewport.
     * @method resize
     * @returns {void}
     */
    resize() {
      if (!this.canvas) return;
      this.canvas.width = window.innerWidth;
      this.canvas.height = window.innerHeight;
    },

    /**
     * Generates particle instances populated with randomized physics and visual properties.
     * @method createParticles
     * @returns {void}
     */
    createParticles() {
      this.particles = [];
      for (let i = 0; i < this.maxParticles; i++) {
        const isDust = Math.random() > PARTICLE_CONFIG.DUST_THRESHOLD;
        
        // Compute radius based on particle classification (dust vs. sparkle)
        const radius = isDust
          ? Math.random() * PARTICLE_CONFIG.DUST_RADIUS.MULTIPLIER + PARTICLE_CONFIG.DUST_RADIUS.MIN
          : Math.random() * PARTICLE_CONFIG.SPARKLE_RADIUS.MULTIPLIER + PARTICLE_CONFIG.SPARKLE_RADIUS.MIN;

        // Select golden color palette variant
        const color = Math.random() > PARTICLE_CONFIG.COLOR_PRIMARY_THRESHOLD
          ? PARTICLE_CONFIG.COLOR_PRIMARY_RGB
          : PARTICLE_CONFIG.COLOR_SECONDARY_RGB;

        const baseAlpha = Math.random() * PARTICLE_CONFIG.ALPHA.BASE_RANGE + PARTICLE_CONFIG.ALPHA.BASE_MIN;
        const alpha = Math.random() * PARTICLE_CONFIG.ALPHA.RANGE + PARTICLE_CONFIG.ALPHA.BASE_MIN;
        const speedY = -(Math.random() * PARTICLE_CONFIG.SPEED.Y_RANGE + PARTICLE_CONFIG.SPEED.Y_BASE);
        const speedX = (Math.random() - 0.5) * PARTICLE_CONFIG.SPEED.X_RANGE;
        const swayFreq = Math.random() * PARTICLE_CONFIG.SPEED.SWAY_FREQ_RANGE + PARTICLE_CONFIG.SPEED.SWAY_FREQ_BASE;
        const pulseSpeed = Math.random() * PARTICLE_CONFIG.SPEED.PULSE_SPEED_RANGE + PARTICLE_CONFIG.SPEED.PULSE_SPEED_BASE;
        
        // Determine shadow blur glow intensity
        const blur = isDust
          ? PARTICLE_CONFIG.BLUR.DUST
          : Math.floor(Math.random() * PARTICLE_CONFIG.BLUR.SPARKLE_RANGE + PARTICLE_CONFIG.BLUR.SPARKLE_MIN);

        this.particles.push({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight,
          radius,
          color,
          alpha,
          baseAlpha,
          speedY,
          speedX,
          swayFreq,
          pulseSpeed,
          blur
        });
      }
    },

    /**
     * Advances particle physics calculations and renders frame via requestAnimationFrame loop.
     * @method animate
     * @returns {void}
     */
    animate() {
      // Defensive check for rendering context availability
      if (!this.ctx || !this.canvas) return;

      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

      const now = Date.now();
      const offset = PARTICLE_CONFIG.BOUNDARY_OFFSET;

      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];

        // --- Particle Physics Calculations ---
        // 1. Upward float displacement: Subtract vertical velocity from Y coordinate
        p.y += p.speedY;

        // 2. Horizontal sway movement: Combine linear drift (speedX) with sinusoidal sway wave formula:
        //    x = x + speedX + sin(now * swayFreq * 0.1) * 0.2
        p.x += p.speedX + Math.sin(now * p.swayFreq * PARTICLE_CONFIG.SPEED.SWAY_TIME_SCALE) * PARTICLE_CONFIG.SPEED.SWAY_AMPLITUDE;

        // 3. Alpha pulsation math: Oscillate opacity sinusoidally around baseAlpha:
        //    alpha = baseAlpha + sin(now * pulseSpeed) * 0.25
        p.alpha = p.baseAlpha + Math.sin(now * p.pulseSpeed) * PARTICLE_CONFIG.ALPHA.PULSE_AMPLITUDE;

        // --- Coordinate Boundary Wrapping Logic ---
        // Wrap vertically when particle floats above upper boundary screen limit (-15px)
        if (p.y < -offset) {
          p.y = window.innerHeight + offset;
        }
        // Wrap horizontally when particle crosses left (-15px) or right (innerWidth + 15px) boundaries
        if (p.x < -offset) {
          p.x = window.innerWidth + offset;
        } else if (p.x > window.innerWidth + offset) {
          p.x = -offset;
        }

        // Clamp opacity within visual bounds [0.05, 0.85] to maintain smooth visibility without harsh clipping
        const currentAlpha = Math.max(
          PARTICLE_CONFIG.ALPHA.CLAMP_MIN,
          Math.min(PARTICLE_CONFIG.ALPHA.CLAMP_MAX, p.alpha)
        );

        // --- Canvas Rendering with Radial Glow ---
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        this.ctx.fillStyle = `rgba(${p.color}, ${currentAlpha})`;
        this.ctx.shadowBlur = p.blur;
        this.ctx.shadowColor = `rgba(${p.color}, ${currentAlpha * PARTICLE_CONFIG.ALPHA.SHADOW_FACTOR})`;
        this.ctx.fill();
        this.ctx.restore();
      }

      this.animFrameId = requestAnimationFrame(() => this.animate());
    }
  };

  /* ==========================================================================
     SECTION 3: RESPONSIVE WRAPPER SUBSYSTEM (GameWrapper)
     ========================================================================== */

  /**
   * Game wrapper subsystem handling aspect-ratio preservation and canvas dimension synchronization.
   * @namespace GameWrapper
   */
  const GameWrapper = {
    /** @type {HTMLElement|null} */
    element: null,

    /** @type {number} */
    targetRatio: WRAPPER_CONFIG.TARGET_RATIO,

    /**
     * Initializes responsive wrapper scaling and attaches window resize/orientation listeners.
     * @method init
     * @returns {void}
     */
    init() {
      this.element = document.getElementById(WRAPPER_CONFIG.ELEMENT_ID);
      if (!this.element) {
        console.warn(`[GameWrapper] Element #${WRAPPER_CONFIG.ELEMENT_ID} not found.`);
        return;
      }

      this.scale();
      window.addEventListener('resize', () => this.scale());
      window.addEventListener('orientationchange', () => this.scale());
    },

    /**
     * Calculates viewport dimensions to enforce target aspect ratio (9:16).
     * @method scale
     * @returns {void}
     */
    scale() {
      if (!this.element) return;

      const screenWidth = window.innerWidth;
      const screenHeight = window.innerHeight;
      const screenRatio = screenWidth / screenHeight;

      let targetWidth;
      let targetHeight;

      // --- Aspect Ratio Constraint Math ---
      // Compare current viewport ratio against fixed target ratio (9 / 16 = 0.5625)
      if (screenRatio > this.targetRatio) {
        // Screen is wider than 9:16 -> Height-constrained scaling:
        // Viewport height limits container size; calculate target width relative to height.
        targetHeight = screenHeight;
        targetWidth = screenHeight * this.targetRatio;
      } else {
        // Screen is taller than 9:16 -> Width-constrained scaling:
        // Viewport width limits container size; calculate target height relative to width.
        targetWidth = screenWidth;
        targetHeight = screenWidth / this.targetRatio;
      }

      // Apply rounded integer pixel dimensions to container element
      this.element.style.width = `${Math.floor(targetWidth)}px`;
      this.element.style.height = `${Math.floor(targetHeight)}px`;

      // Synchronize child arena dual-canvas styles
      this.syncCanvases(targetWidth, targetHeight);
    },

    /**
     * Synchronizes child arena layout and battle canvases to fill wrapper container.
     * @method syncCanvases
     * @param {number} width - Calculated wrapper container pixel width.
     * @param {number} height - Calculated wrapper container pixel height.
     * @returns {void}
     */
    syncCanvases(width, height) {
      const layoutCanvas = document.getElementById(WRAPPER_CONFIG.ARENA_LAYOUT_CANVAS_ID);
      const battleCanvas = document.getElementById(WRAPPER_CONFIG.ARENA_BATTLE_CANVAS_ID);

      if (layoutCanvas) {
        layoutCanvas.style.width = '100%';
        layoutCanvas.style.height = '100%';
      }
      if (battleCanvas) {
        battleCanvas.style.width = '100%';
        battleCanvas.style.height = '100%';
      }
    }
  };

  /* ==========================================================================
     SECTION 4: GAME LIFECYCLE & INITIALIZATION (initGame)
     ========================================================================== */

  /**
   * Core initialization routine responsible for bootstrapping subsystems,
   * handling preloader lifecycle routines, and executing UI fallbacks.
   * @function initGame
   * @returns {void}
   */
  function initGame() {
    // Bootstrap ambient background particles and responsive game container
    GameBackground.init();
    GameWrapper.init();

    // Trigger preloader screen lifecycle routines (PageInitscreen)
    const initScreen = root.PageInitscreen || window.PageInitscreen;
    if (initScreen && typeof initScreen.startLoading === 'function') {
      initScreen.startLoading(() => {
        console.log('Preloading complete. Ready for main menu or game stage.');

        // Activate main menu via module controller or DOM display fallback
        const menu = root.PageMenu || window.PageMenu;
        if (menu && typeof menu.show === 'function') {
          menu.show();
        } else {
          const menuEl = document.getElementById(DOM_CONFIG.MENU_PAGE_ID);
          if (menuEl) {
            menuEl.style.display = 'flex';
            menuEl.classList.remove('hidden');
          }
        }
      });
    }
  }

  // --- Canvas Context & Event Initialization Order ---
  // If DOM is still loading, attach DOMContentLoaded listener; otherwise invoke initGame immediately.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGame);
  } else {
    initGame();
  }

  /* ==========================================================================
     SECTION 5: GLOBAL EXPORTS & SCOPE BINDING
     ========================================================================== */

  root.GameBackground = GameBackground;
  root.GameWrapper = GameWrapper;

})(typeof self !== 'undefined' ? self : this);