/**
 * engine_hazards.js - Environmental Ground Hazards, Lane-Sweeping Waves, Arena Weathers & One-Way Barricade Walls Engine
 *
 * Sole authority for:
 * - Creating, ticking, applying periodic AoE damage from, and expiring environmental ground
 *   hazard pools (state.groundHazards / state.hazards)
 * - Creating, advancing, applying sweeping damage/forced drag/destination impact from, and expiring
 *   lane-sweeping waves (state.laneWaves)
 * - Creating, ticking, applying arena-wide periodic percentage/flat damage from, and expiring
 *   environmental weather effects (state.weathers)
 * - Creating, ticking, and expiring temporary one-way barricade walls (state.barricades)
 * - Delegating team/lane normalization to EngineArena, vitality/health checks to EngineUnit,
 *   damage resolution to EngineCombat, and floating combat text to EngineVFX
 */

(function (root, factory) {
  const moduleExport = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleExport; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = moduleExport;
  }

  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) { globalScope.EngineHazards = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineHazards = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineHazards = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineHazards = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineHazards = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PRIVATE CONSTANTS & SUBSYSTEM RESOLUTION
     ========================================================================== */

  const DEFAULT_HAZARD_RADIUS = 60;
  const DEFAULT_HAZARD_DAMAGE_PER_TICK = 10;
  const DEFAULT_HAZARD_DURATION = 4.0;
  const DEFAULT_HAZARD_TICK_INTERVAL = 0.5;
  const DEFAULT_HAZARD_BORDER_WIDTH = 2;
  const DEFAULT_HAZARD_COLOR = '#ef4444';

  const DEFAULT_WAVE_SPEED = 420;
  const DEFAULT_WAVE_HEIGHT = 72;
  const DEFAULT_WAVE_DAMAGE = 0;
  const DEFAULT_WAVE_DESTINATION_DAMAGE = 0;
  const DEFAULT_WAVE_COLOR = 'rgba(14, 165, 233, 0.42)';
  const DEFAULT_WAVE_CREST_COLOR = '#e0f2fe';
  const DEFAULT_WAVE_STROKE_COLOR = '#0284c7';
  const DEFAULT_WAVE_SYMBOL = '🌊';
  const DEFAULT_DAMAGE_ZONE_INSET = 40;

  const DEFAULT_WEATHER_DURATION = 10.0;
  const DEFAULT_WEATHER_TICK_INTERVAL = 1.0;
  const DEFAULT_WEATHER_COLOR = 'rgba(217, 119, 6, 0.22)';
  const DEFAULT_WEATHER_ACCENT_COLOR = '#f59e0b';
  const DEFAULT_WEATHER_SYMBOL = '🏜️';

  const DEFAULT_BARRICADE_THICKNESS = 24;
  const DEFAULT_BARRICADE_DURATION = 5.0;
  const DEFAULT_ARENA_WIDTH = 1000;
  const DEFAULT_ARENA_HEIGHT = 1250;

  const MIN_HAZARD_TICK_INTERVAL = 0.01;
  const MAX_HAZARD_TICKS_PER_FRAME = 10;

  let hazardSequenceCounter = 0;
  let waveSequenceCounter = 0;
  let weatherSequenceCounter = 0;
  let barricadeSequenceCounter = 0;

  /**
   * Resolves a peer engine subsystem from simulation state or global environments.
   *
   * @param {Object} state - Battle simulation state context.
   * @param {string} engineName - Subsystem module identifier (e.g., 'EngineCombat', 'EngineVFX').
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveEngineSubsystem(state, engineName) {
    if (state && typeof state === 'object') {
      if (state[engineName] && typeof state[engineName] === 'object') {
        return state[engineName];
      }
      if (state.engines && typeof state.engines === 'object' && state.engines[engineName]) {
        return state.engines[engineName];
      }
    }

    if (typeof globalThis !== 'undefined' && globalThis[engineName]) {
      return globalThis[engineName];
    }
    if (typeof window !== 'undefined' && window[engineName]) {
      return window[engineName];
    }
    if (typeof self !== 'undefined' && self[engineName]) {
      return self[engineName];
    }
    if (typeof global !== 'undefined' && global[engineName]) {
      return global[engineName];
    }

    return null;
  }

  /**
   * Resolves virtual arena dimensions from state or EngineArena.VIRTUAL_BOUNDS.
   *
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {{ width: number, height: number }} Resolved virtual arena bounds.
   */
  function getArenaBounds(state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    const virtualBounds = (engineArena && engineArena.VIRTUAL_BOUNDS) || null;
    const width = (state && typeof state.arenaWidth === 'number' && Number.isFinite(state.arenaWidth) && state.arenaWidth > 0)
      ? state.arenaWidth
      : ((state && state.arena && typeof state.arena.width === 'number' && Number.isFinite(state.arena.width) && state.arena.width > 0)
        ? state.arena.width
        : ((virtualBounds && virtualBounds.WIDTH) || DEFAULT_ARENA_WIDTH));
    const height = (state && typeof state.arenaHeight === 'number' && Number.isFinite(state.arenaHeight) && state.arenaHeight > 0)
      ? state.arenaHeight
      : ((state && state.arena && typeof state.arena.height === 'number' && Number.isFinite(state.arena.height) && state.arena.height > 0)
        ? state.arena.height
        : ((virtualBounds && virtualBounds.HEIGHT) || DEFAULT_ARENA_HEIGHT));
    return { width: width, height: height };
  }

  /**
   * Delegates team identifier normalization to EngineArena.normalizeTeam.
   *
   * @param {*} rawTeam - Raw team or side identifier.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string} Normalized team identifier.
   */
  function normalizeTeam(rawTeam, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    return (engineArena && typeof engineArena.normalizeTeam === 'function')
      ? engineArena.normalizeTeam(rawTeam)
      : '';
  }

  /**
   * Delegates team equality comparison to EngineArena.isSameTeam.
   *
   * @param {*} teamA - First team identifier or unit entity.
   * @param {*} teamB - Second team identifier or unit entity.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if both teams resolve to the same non-empty normalized team.
   */
  function isSameTeam(teamA, teamB, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    return Boolean(engineArena && typeof engineArena.isSameTeam === 'function' && engineArena.isSameTeam(teamA, teamB));
  }

  /**
   * Delegates lane equality comparison to EngineArena.isSameLane.
   *
   * @param {*} laneA - First lane identifier or entity.
   * @param {*} laneB - Second lane identifier or entity.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if both lanes resolve to the same lane (or either is unspecified).
   */
  function isSameLane(laneA, laneB, state) {
    const engineArena = resolveEngineSubsystem(state, 'EngineArena');
    if (engineArena && typeof engineArena.isSameLane === 'function') {
      return Boolean(engineArena.isSameLane(laneA, laneB));
    }

    const extractLane = function (val) {
      if (!val) return '';
      const target = (typeof val === 'object' && val.unit && typeof val.unit === 'object') ? val.unit : val;
      const raw = (typeof target === 'object')
        ? (target.lane || (typeof target.position === 'string' ? target.position : ''))
        : String(target);
      const norm = String(raw).trim().toLowerCase();
      if (norm.indexOf('left') !== -1 || norm === '1') return 'left';
      if (norm.indexOf('right') !== -1 || norm === '2') return 'right';
      return norm;
    };

    const normA = extractLane(laneA);
    const normB = extractLane(laneB);
    if (!normA || !normB) return true;
    return normA === normB;
  }

  /**
   * Delegates unit vitality evaluation to EngineUnit.isUnitAlive.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if unit is alive and active.
   */
  function isUnitAlive(unit, state) {
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    return Boolean(engineUnit && typeof engineUnit.isUnitAlive === 'function' && engineUnit.isUnitAlive(unit));
  }

  /**
   * Delegates polymorphic unit unwrapping to EngineUnit.unwrapUnit.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {Object} Unwrapped unit entity.
   */
  function unwrapUnit(unit, state) {
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.unwrapUnit === 'function') {
      return engineUnit.unwrapUnit(unit);
    }
    if (unit && typeof unit === 'object' && unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) {
      return unit.unit;
    }
    return unit;
  }

  /**
   * Checks whether a unit entity is marked as visual-effect-only or unaffected by effects
   * on the root or wrapped unit object.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @returns {boolean} True if unit is visual-effect-only or unaffected by effects.
   */
  function isUnaffectedVisualEntity(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isVisualEffectOnly === true || unit.isUnaffectedByEffects === true) {
      return true;
    }
    if (unit.unit && typeof unit.unit === 'object') {
      if (unit.unit.isVisualEffectOnly === true || unit.unit.isUnaffectedByEffects === true) {
        return true;
      }
    }
    const unwrapped = unwrapUnit(unit);
    if (unwrapped && typeof unwrapped === 'object' && unwrapped !== unit) {
      if (unwrapped.isVisualEffectOnly === true || unwrapped.isUnaffectedByEffects === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks whether a unit entity is marked untargetable or invulnerable on root or wrapped objects.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if unit is untargetable or invulnerable.
   */
  function isUnitUntargetableOrInvulnerable(unit, state) {
    if (!unit || typeof unit !== 'object') return false;
    const unwrapped = unwrapUnit(unit, state);
    if (
      unit.isUntargetable || unit.untargetable ||
      unit.isInvulnerable || unit.invulnerable
    ) {
      return true;
    }
    if (
      unwrapped && typeof unwrapped === 'object' && unwrapped !== unit &&
      (unwrapped.isUntargetable || unwrapped.untargetable ||
       unwrapped.isInvulnerable || unwrapped.invulnerable)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Checks whether a unit entity is exiled, suspended, or hidden on root or wrapped objects.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if unit is exiled, suspended, or hidden.
   */
  function isUnitExiledOrHidden(unit, state) {
    let curr = unit;
    let depth = 0;
    while (curr && typeof curr === 'object' && depth < 4) {
      if (curr.isExiled === true || curr.isSuspended === true || curr.isHidden === true) {
        return true;
      }
      curr = (curr.unit && typeof curr.unit === 'object' && curr.unit !== curr) ? curr.unit : null;
      depth += 1;
    }
    const unwrapped = unwrapUnit(unit, state);
    if (unwrapped && typeof unwrapped === 'object' && unwrapped !== unit) {
      if (unwrapped.isExiled === true || unwrapped.isSuspended === true || unwrapped.isHidden === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Clears any wave-drag `forcedPull` lock (`forcedPull.isWaveDrag === true`) on both
   * the outer entity and its unwrapped unit object if present.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   */
  function clearWaveDragForcedPull(unit, state) {
    if (!unit || typeof unit !== 'object') return;
    const unwrapped = unwrapUnit(unit, state);
    if (unit.forcedPull && unit.forcedPull.isWaveDrag === true) {
      unit.forcedPull = null;
    }
    if (unwrapped && unwrapped !== unit && unwrapped.forcedPull && unwrapped.forcedPull.isWaveDrag === true) {
      unwrapped.forcedPull = null;
    }
  }

  /**
   * Delegates canonical unit ID extraction to EngineUnit.getUnitId.
   *
   * @param {Object} unit - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string|number|null} Canonical unit identifier or null.
   */
  function getUnitId(unit, state) {
    const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      return engineUnit.getUnitId(unit);
    }
    if (!unit || typeof unit !== 'object') return null;
    if (unit.instanceId !== undefined && unit.instanceId !== null) return unit.instanceId;
    if (unit.id !== undefined && unit.id !== null) return unit.id;
    if (unit.unit && typeof unit.unit === 'object') {
      if (unit.unit.instanceId !== undefined && unit.unit.instanceId !== null) return unit.unit.instanceId;
      if (unit.unit.id !== undefined && unit.unit.id !== null) return unit.unit.id;
    }
    return null;
  }

  /**
   * Checks whether a unit entity is already recorded in an array by reference,
   * unwrapped reference, or canonical ID via EngineUnit.getUnitId.
   *
   * @param {Array<Object>} list - Target unit list to inspect.
   * @param {Object} candidate - Candidate unit entity or wrapper.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if candidate matches an existing element in list.
   */
  function isUnitInList(list, candidate, state) {
    if (!Array.isArray(list) || !candidate || typeof candidate !== 'object') {
      return false;
    }

    const unwrappedCandidate = unwrapUnit(candidate, state);
    const candidateId = getUnitId(candidate, state);

    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry || typeof entry !== 'object') continue;

      if (entry === candidate || entry === unwrappedCandidate) {
        return true;
      }

      const unwrappedEntry = unwrapUnit(entry, state);
      if (unwrappedEntry === candidate || unwrappedEntry === unwrappedCandidate) {
        return true;
      }

      if (candidateId !== null && candidateId !== undefined) {
        const entryId = getUnitId(entry, state);
        if (entryId !== null && entryId !== undefined && entryId === candidateId) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Resolves a finite numeric value across candidate values in priority order.
   *
   * @param {...*} candidates - Candidate numeric values.
   * @returns {number|undefined} First finite numeric value found, or undefined.
   */
  function pickFiniteNumber() {
    for (let i = 0; i < arguments.length; i++) {
      const val = arguments[i];
      if (typeof val === 'number' && Number.isFinite(val)) {
        return val;
      }
    }
    return undefined;
  }

  /**
   * Delegates periodic AoE tick damage resolution directly to EngineCombat.calculateAndApplyDamage.
   *
   * @param {Object|null} source - Hazard source unit reference.
   * @param {Object} target - Target unit entity.
   * @param {number} damage - Damage amount per tick.
   * @param {Object} state - Battle simulation state.
   */
  function applyHazardDamage(source, target, damage, state) {
    if (!target || !isUnitAlive(target, state)) return;

    const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
    if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
      engineCombat.calculateAndApplyDamage(
        source,
        target,
        { baseDamageOverride: damage, cannotDodge: true, isDoT: true },
        state
      );
    }
  }

  /**
   * Dispatches floating damage text directly to EngineVFX.spawnFloatingText.
   *
   * @param {Object} state - Battle simulation state.
   * @param {number} x - World X coordinate.
   * @param {number} y - World Y coordinate.
   * @param {number} damage - Damage amount dealt.
   * @param {string} color - Hex color string.
   */
  function emitDamageFloatingText(state, x, y, damage, color) {
    if (!state) return;

    const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
    if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
      engineVFX.spawnFloatingText(state, {
        text: '-' + Math.round(damage),
        x: x,
        y: y - 20,
        color: color || DEFAULT_HAZARD_COLOR
      });
    }
  }

  /* ==========================================================================
     SECTION 2: PUBLIC API METHODS
     ========================================================================== */

  const EngineHazards = {
    /**
     * Creates and registers an environmental ground hazard pool in state.groundHazards
     * and keeps state.hazards synchronized without duplicating entries when both reference
     * the same array.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {Object} hazardConfig - Ground hazard configuration or projectile impact descriptor.
     * @returns {Object|null} Created ground hazard instance, or null if invalid inputs.
     */
    createGroundHazard: function (state, hazardConfig) {
      if (!state || !hazardConfig || typeof hazardConfig !== 'object') {
        return null;
      }

      hazardSequenceCounter += 1;
      const params = (hazardConfig.hazardParams && typeof hazardConfig.hazardParams === 'object')
        ? hazardConfig.hazardParams
        : {};

      const source = hazardConfig.source || null;
      const rawTeam = hazardConfig.team ||
                      hazardConfig.side ||
                      params.team ||
                      (source ? (source.team || source.side) : 'user');
      const team = normalizeTeam(rawTeam, state) || 'user';

      const posX = pickFiniteNumber(hazardConfig.x, params.x, source && source.x, 0);
      const posY = pickFiniteNumber(hazardConfig.y, params.y, source && source.y, 0);

      const arenaBounds = getArenaBounds(state);
      const engineArena = resolveEngineSubsystem(state, 'EngineArena');
      const explicitLane = hazardConfig.lane ||
                           params.lane ||
                           (source && source.lane);
      const standardizedLane = (engineArena && typeof engineArena.getStandardizedLane === 'function')
        ? engineArena.getStandardizedLane({ lane: explicitLane, x: posX }, arenaBounds.width)
        : (posX < arenaBounds.width / 2 ? 'left' : 'right');
      const lane = explicitLane || (standardizedLane === 'left' ? 'Left Lane' : 'Right Lane');

      const rawRadius = pickFiniteNumber(
        hazardConfig.radius,
        hazardConfig.aoeRadius,
        params.radius,
        DEFAULT_HAZARD_RADIUS
      );
      const radius = Math.max(0, rawRadius);

      let damagePerTick = pickFiniteNumber(
        hazardConfig.damagePerTick,
        params.damagePerTick
      );
      if (damagePerTick === undefined) {
        if ((hazardConfig.aoeRadius !== undefined || hazardConfig.hazardParams || hazardConfig.behavior === 'aoe_hazard') &&
            typeof hazardConfig.damage === 'number' && Number.isFinite(hazardConfig.damage)) {
          damagePerTick = Math.max(1, Math.round(hazardConfig.damage * 0.4));
        } else {
          damagePerTick = DEFAULT_HAZARD_DAMAGE_PER_TICK;
        }
      }

      const duration = pickFiniteNumber(
        hazardConfig.duration,
        hazardConfig.hazardDuration,
        params.duration,
        DEFAULT_HAZARD_DURATION
      );

      const elapsed = pickFiniteNumber(hazardConfig.elapsed, 0);

      const candidateTickInterval = pickFiniteNumber(
        hazardConfig.tickInterval,
        hazardConfig.hazardTickInterval,
        params.tickInterval,
        DEFAULT_HAZARD_TICK_INTERVAL
      );
      const tickInterval = candidateTickInterval > 0 ? candidateTickInterval : DEFAULT_HAZARD_TICK_INTERVAL;

      const tickTimer = pickFiniteNumber(hazardConfig.tickTimer, 0);

      const color = hazardConfig.color || params.color || DEFAULT_HAZARD_COLOR;
      const borderColor = hazardConfig.borderColor || params.borderColor || color;
      const borderWidth = pickFiniteNumber(
        hazardConfig.borderWidth,
        hazardConfig.borderLineWidth,
        params.borderWidth,
        params.borderLineWidth,
        DEFAULT_HAZARD_BORDER_WIDTH
      );

      const symbol = hazardConfig.symbol !== undefined
        ? hazardConfig.symbol
        : (params.symbol !== undefined ? params.symbol : '');

      const hazardObj = {
        id: hazardConfig.id || ('hazard_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now() + '_' + hazardSequenceCounter),
        source: source,
        team: team,
        lane: lane,
        x: posX,
        y: posY,
        radius: radius,
        damagePerTick: damagePerTick,
        duration: duration,
        elapsed: elapsed,
        tickInterval: tickInterval,
        tickTimer: tickTimer,
        color: color,
        borderColor: borderColor,
        borderWidth: borderWidth,
        symbol: symbol,
        isDead: Boolean(hazardConfig.isDead)
      };

      if (hazardConfig.type) hazardObj.type = hazardConfig.type;
      if (hazardConfig.hazardType) hazardObj.hazardType = hazardConfig.hazardType;
      if (hazardConfig.fillColor) hazardObj.fillColor = hazardConfig.fillColor;
      if (hazardConfig.sameLaneOnly !== undefined || params.sameLaneOnly !== undefined) {
        hazardObj.sameLaneOnly = Boolean(
          hazardConfig.sameLaneOnly !== undefined ? hazardConfig.sameLaneOnly : params.sameLaneOnly
        );
      }

      if (!Array.isArray(state.groundHazards)) {
        if (Array.isArray(state.hazards)) {
          state.groundHazards = state.hazards;
        } else {
          const sharedHazards = [];
          state.groundHazards = sharedHazards;
          if (!Array.isArray(state.hazards)) {
            state.hazards = sharedHazards;
          }
        }
      } else if (!Array.isArray(state.hazards)) {
        state.hazards = state.groundHazards;
      }

      if (state.groundHazards.indexOf(hazardObj) === -1) {
        state.groundHazards.push(hazardObj);
      }
      if (Array.isArray(state.hazards) && state.hazards !== state.groundHazards && state.hazards.indexOf(hazardObj) === -1) {
        state.hazards.push(hazardObj);
      }

      return hazardObj;
    },

    /**
     * Updates active environmental ground hazards: decrements duration, increments elapsed and
     * tickTimer within remaining lifetime, deals periodic AoE damage to living opposing-team
     * units within radius (respecting sameLaneOnly) on each tickInterval, spawns floating
     * damage text, and filters out expired/dead hazards in-place to preserve shared aliases.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {number} dt - Frame delta time in seconds.
     */
    updateGroundHazards: function (state, dt) {
      if (!state || typeof state !== 'object') return;

      const hasGroundHazards = Array.isArray(state.groundHazards);
      const hasHazards = Array.isArray(state.hazards);
      if (!hasGroundHazards && !hasHazards) return;

      const sameArrayRef = hasGroundHazards && hasHazards && (state.groundHazards === state.hazards);

      // Build deduplicated list of active hazard references across state.groundHazards and state.hazards
      const hazardsToTick = [];
      if (hasGroundHazards) {
        for (let i = 0; i < state.groundHazards.length; i++) {
          const h = state.groundHazards[i];
          if (h && hazardsToTick.indexOf(h) === -1) {
            hazardsToTick.push(h);
          }
        }
      }
      if (hasHazards && !sameArrayRef) {
        for (let i = 0; i < state.hazards.length; i++) {
          const h = state.hazards[i];
          if (h && hazardsToTick.indexOf(h) === -1) {
            hazardsToTick.push(h);
          }
        }
      }

      if (hazardsToTick.length === 0) return;

      const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt >= 0) ? dt : 0.016;
      const activeEntities = state.entities || state.units || [];

      for (let i = 0; i < hazardsToTick.length; i++) {
        const hazard = hazardsToTick[i];
        const hasFiniteDuration = (typeof hazard.duration === 'number' && Number.isFinite(hazard.duration));

        if (!hazard || hazard.isDead || hazard.expired || (hasFiniteDuration && hazard.duration <= 0)) {
          if (hazard) {
            hazard.isDead = true;
            hazard.expired = true;
            hazard.tickTimer = 0;
          }
          continue;
        }

        const prevDuration = hasFiniteDuration ? hazard.duration : Infinity;
        const activeDt = hasFiniteDuration ? Math.min(frameDt, Math.max(0, prevDuration)) : frameDt;

        if (hasFiniteDuration) {
          hazard.duration = prevDuration - frameDt;
        }

        hazard.elapsed = (typeof hazard.elapsed === 'number' && Number.isFinite(hazard.elapsed) ? hazard.elapsed : 0) + activeDt;
        hazard.tickTimer = (typeof hazard.tickTimer === 'number' && Number.isFinite(hazard.tickTimer) ? hazard.tickTimer : 0) + activeDt;

        const rawTickInterval = (typeof hazard.tickInterval === 'number' && Number.isFinite(hazard.tickInterval) && hazard.tickInterval > 0)
          ? hazard.tickInterval
          : DEFAULT_HAZARD_TICK_INTERVAL;
        const tickInterval = Math.max(MIN_HAZARD_TICK_INTERVAL, rawTickInterval);

        if (hazard.tickTimer >= tickInterval) {
          const hx = typeof hazard.x === 'number' && Number.isFinite(hazard.x) ? hazard.x : 0;
          const hy = typeof hazard.y === 'number' && Number.isFinite(hazard.y) ? hazard.y : 0;
          const rawRadius = typeof hazard.radius === 'number' && Number.isFinite(hazard.radius) ? hazard.radius : DEFAULT_HAZARD_RADIUS;
          const hRadius = Math.max(0, rawRadius);
          const radiusSq = hRadius * hRadius;
          const damage = typeof hazard.damagePerTick === 'number' && Number.isFinite(hazard.damagePerTick)
            ? hazard.damagePerTick
            : DEFAULT_HAZARD_DAMAGE_PER_TICK;
          const hazardTeam = hazard.team || (hazard.source ? (hazard.source.team || hazard.source.side) : 'user');
          const enforceSameLane = (hazard.sameLaneOnly === true && Boolean(hazard.lane));

          let ticksExecuted = 0;
          while (hazard.tickTimer >= tickInterval && ticksExecuted < MAX_HAZARD_TICKS_PER_FRAME) {
            hazard.tickTimer -= tickInterval;
            ticksExecuted += 1;

            for (let j = 0; j < activeEntities.length; j++) {
              const unit = activeEntities[j];
              if (!isUnitAlive(unit, state)) continue;
              if (isUnaffectedVisualEntity(unit)) continue;

              const unitTeam = unit.team || unit.side;
              if (isSameTeam(hazardTeam, unitTeam, state)) {
                continue;
              }

              if (enforceSameLane && !isSameLane(hazard.lane, unit, state)) {
                continue;
              }

              const ux = typeof unit.x === 'number' && Number.isFinite(unit.x) ? unit.x : 0;
              const uy = typeof unit.y === 'number' && Number.isFinite(unit.y) ? unit.y : 0;
              const dx = ux - hx;
              const dy = uy - hy;
              const distSq = dx * dx + dy * dy;

              if (distSq <= radiusSq) {
                applyHazardDamage(hazard.source, unit, damage, state);
                emitDamageFloatingText(state, ux, uy, damage, hazard.color || DEFAULT_HAZARD_COLOR);
              }
            }
          }

          if (hazard.tickTimer >= tickInterval) {
            hazard.tickTimer = hazard.tickTimer % tickInterval;
          }
        }

        if (hasFiniteDuration && hazard.duration <= 0) {
          hazard.isDead = true;
          hazard.expired = true;
          hazard.tickTimer = 0;
        }
      }

      const filtered = hazardsToTick.filter(function (h) {
        return h && !h.isDead && !h.expired && (h.duration === undefined || h.duration > 0);
      });

      if (sameArrayRef) {
        const sharedArr = state.groundHazards;
        sharedArr.length = 0;
        for (let k = 0; k < filtered.length; k++) {
          sharedArr.push(filtered[k]);
        }
      } else {
        if (hasGroundHazards) {
          state.groundHazards.length = 0;
          for (let k = 0; k < filtered.length; k++) {
            state.groundHazards.push(filtered[k]);
          }
        }
        if (hasHazards) {
          state.hazards.length = 0;
          for (let k = 0; k < filtered.length; k++) {
            state.hazards.push(filtered[k]);
          }
        }
      }
    },

    /**
     * Creates and registers a lane-sweeping moving wave in state.laneWaves that travels
     * from the casting owner's damage zone toward the opposing damage zone, damaging,
     * dragging, and delivering destination impact to opposing units in the same lane.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {Object} waveConfig - Lane wave configuration descriptor.
     * @returns {Object|null} Created lane wave instance, or null if invalid inputs.
     */
    createLaneWave: function (state, waveConfig) {
      if (!state || typeof state !== 'object' || !waveConfig || typeof waveConfig !== 'object') {
        return null;
      }

      if (!Array.isArray(state.laneWaves)) {
        state.laneWaves = [];
      }

      waveSequenceCounter += 1;
      const params = (waveConfig.waveParams && typeof waveConfig.waveParams === 'object')
        ? waveConfig.waveParams
        : {};

      const arenaBounds = getArenaBounds(state);
      const arenaWidth = arenaBounds.width;
      const arenaHeight = arenaBounds.height;

      const engineArena = resolveEngineSubsystem(state, 'EngineArena');
      const source = waveConfig.source || waveConfig.caster || null;
      const caster = waveConfig.caster || waveConfig.source || null;

      const rawTeam = waveConfig.team ||
                      waveConfig.side ||
                      params.team;
      let team = normalizeTeam(rawTeam, state);
      if (!team && source) {
        if (engineArena && typeof engineArena.getNormalizedTeam === 'function') {
          team = engineArena.getNormalizedTeam(source);
        } else {
          team = normalizeTeam(source.team || source.side, state);
        }
      }
      team = team || 'user';

      const explicitLane = waveConfig.standardizedLane ||
                           waveConfig.lane ||
                           params.lane ||
                           (source && source.lane);
      const explicitX = pickFiniteNumber(waveConfig.x, params.x, source && source.x);

      let standardizedLane = 'left';
      if (engineArena && typeof engineArena.getStandardizedLane === 'function') {
        if (explicitLane !== undefined && explicitLane !== null && String(explicitLane).trim() !== '') {
          standardizedLane = engineArena.getStandardizedLane({ lane: explicitLane, x: explicitX }, arenaWidth);
        } else if (source) {
          standardizedLane = engineArena.getStandardizedLane(source, arenaWidth);
        } else if (typeof explicitX === 'number') {
          standardizedLane = engineArena.getStandardizedLane({ x: explicitX }, arenaWidth);
        }
      } else {
        const rawLaneStr = String(explicitLane || '').trim().toLowerCase();
        if (rawLaneStr.indexOf('right') !== -1 || rawLaneStr === '2') {
          standardizedLane = 'right';
        } else if (rawLaneStr.indexOf('left') !== -1 || rawLaneStr === '1') {
          standardizedLane = 'left';
        } else if (typeof explicitX === 'number') {
          standardizedLane = explicitX < (arenaWidth * 0.5) ? 'left' : 'right';
        }
      }
      standardizedLane = (standardizedLane === 'right') ? 'right' : 'left';

      const laneLabel = standardizedLane === 'left' ? 'Left Lane' : 'Right Lane';
      const laneWidth = arenaWidth * 0.5;
      const laneStartX = standardizedLane === 'left' ? 0 : laneWidth;
      const laneEndX = laneStartX + laneWidth;
      const laneCenterX = laneStartX + laneWidth * 0.5;

      const defaultStartY = (team === 'enemy') ? DEFAULT_DAMAGE_ZONE_INSET : (arenaHeight - DEFAULT_DAMAGE_ZONE_INSET);
      const defaultEndY = (team === 'enemy') ? (arenaHeight - DEFAULT_DAMAGE_ZONE_INSET) : DEFAULT_DAMAGE_ZONE_INSET;

      const startY = pickFiniteNumber(waveConfig.startY, waveConfig.y, params.startY, defaultStartY);
      const endY = pickFiniteNumber(waveConfig.endY, params.endY, defaultEndY);
      const dirY = endY < startY ? -1 : 1;

      const candidateSpeed = pickFiniteNumber(waveConfig.speed, params.speed, DEFAULT_WAVE_SPEED);
      const speed = candidateSpeed > 0 ? candidateSpeed : DEFAULT_WAVE_SPEED;

      const candidateHeight = pickFiniteNumber(waveConfig.height, params.height, DEFAULT_WAVE_HEIGHT);
      const height = candidateHeight > 0 ? candidateHeight : DEFAULT_WAVE_HEIGHT;

      const damage = pickFiniteNumber(waveConfig.damage, params.damage, DEFAULT_WAVE_DAMAGE);
      const rawDestinationDamage = pickFiniteNumber(
        waveConfig.destinationDamage,
        waveConfig.endDamage,
        params.destinationDamage,
        params.endDamage,
        DEFAULT_WAVE_DESTINATION_DAMAGE
      );
      const destinationDamage = rawDestinationDamage > 0 ? rawDestinationDamage : 0;

      const onReachDestination = (typeof waveConfig.onReachDestination === 'function')
        ? waveConfig.onReachDestination
        : ((typeof params.onReachDestination === 'function') ? params.onReachDestination : null);

      const dragEnemies = waveConfig.dragEnemies !== undefined
        ? Boolean(waveConfig.dragEnemies)
        : (params.dragEnemies !== undefined ? Boolean(params.dragEnemies) : true);
      const catchStealthed = waveConfig.catchStealthed !== undefined
        ? Boolean(waveConfig.catchStealthed)
        : (params.catchStealthed !== undefined ? Boolean(params.catchStealthed) : true);

      const color = waveConfig.color || params.color || DEFAULT_WAVE_COLOR;
      const crestColor = waveConfig.crestColor || params.crestColor || DEFAULT_WAVE_CREST_COLOR;
      const strokeColor = waveConfig.strokeColor || params.strokeColor || DEFAULT_WAVE_STROKE_COLOR;
      const symbol = waveConfig.symbol !== undefined
        ? waveConfig.symbol
        : (params.symbol !== undefined ? params.symbol : DEFAULT_WAVE_SYMBOL);

      const duration = Math.max(0.25, Math.abs(endY - startY) / speed);

      const waveObj = {
        id: waveConfig.id || ('wave_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now() + '_' + waveSequenceCounter),
        source: source,
        caster: caster,
        team: team,
        lane: laneLabel,
        standardizedLane: standardizedLane,
        x: laneCenterX,
        y: startY,
        prevY: startY,
        startX: laneStartX,
        endX: laneEndX,
        width: laneWidth,
        height: height,
        startY: startY,
        endY: endY,
        dirY: dirY,
        speed: speed,
        duration: duration,
        maxDuration: duration,
        elapsed: 0,
        damage: damage,
        destinationDamage: destinationDamage,
        onReachDestination: onReachDestination,
        dragEnemies: dragEnemies,
        catchStealthed: catchStealthed,
        color: color,
        crestColor: crestColor,
        strokeColor: strokeColor,
        symbol: symbol,
        active: true,
        expired: false,
        isDead: false,
        _hitUnitIds: [],
        _caughtUnits: []
      };

      state.laneWaves.push(waveObj);
      return waveObj;
    },

    /**
     * Advances active lane-sweeping waves across their assigned lane, serves as the single
     * positional authority translating caught opposing units vertically along the wave visual
     * band, applies first-hit magic damage when configured, sets `unit.forcedPull` with
     * `isWaveDrag: true` as a crowd-control lock without double-moving in EngineMovement,
     * applies destinationDamage and onReachDestination callbacks upon reaching endY, releases
     * wave drag pulls, and prunes dead/expired waves in place to preserve shared array references.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {number} dt - Frame delta time in seconds.
     */
    updateLaneWaves: function (state, dt) {
      if (!state || typeof state !== 'object' || !Array.isArray(state.laneWaves) || state.laneWaves.length === 0) {
        return;
      }

      const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016;
      const arenaBounds = getArenaBounds(state);
      const arenaWidth = arenaBounds.width;
      const arenaHeight = arenaBounds.height;

      const engineArena = resolveEngineSubsystem(state, 'EngineArena');
      const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
      const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
      const activeEntities = state.entities || state.units || [];

      for (let i = 0; i < state.laneWaves.length; i++) {
        const wave = state.laneWaves[i];
        if (!wave || typeof wave !== 'object') continue;

        if (wave.isDead || wave.expired || wave.active === false) {
          wave.active = false;
          wave.expired = true;
          wave.isDead = true;
          continue;
        }

        if (!Array.isArray(wave._hitUnitIds)) wave._hitUnitIds = [];
        if (!Array.isArray(wave._caughtUnits)) wave._caughtUnits = [];

        const speed = (typeof wave.speed === 'number' && Number.isFinite(wave.speed) && wave.speed > 0)
          ? wave.speed
          : DEFAULT_WAVE_SPEED;
        const height = (typeof wave.height === 'number' && Number.isFinite(wave.height) && wave.height > 0)
          ? wave.height
          : DEFAULT_WAVE_HEIGHT;
        const halfWaveH = height * 0.5;
        const visualBandHalfH = height * 0.35;

        const startY = (typeof wave.startY === 'number' && Number.isFinite(wave.startY)) ? wave.startY : wave.y;
        const endY = (typeof wave.endY === 'number' && Number.isFinite(wave.endY))
          ? wave.endY
          : (wave.dirY < 0 ? DEFAULT_DAMAGE_ZONE_INSET : (arenaHeight - DEFAULT_DAMAGE_ZONE_INSET));
        const dirY = (typeof wave.dirY === 'number' && Number.isFinite(wave.dirY) && wave.dirY !== 0)
          ? (wave.dirY < 0 ? -1 : 1)
          : (endY < startY ? -1 : 1);

        // Compute exact frame wave displacement
        const prevY = (typeof wave.y === 'number' && Number.isFinite(wave.y)) ? wave.y : startY;
        wave.prevY = prevY;
        wave.elapsed = ((typeof wave.elapsed === 'number' && Number.isFinite(wave.elapsed)) ? wave.elapsed : 0) + frameDt;
        const prevDuration = (typeof wave.duration === 'number' && Number.isFinite(wave.duration))
          ? wave.duration
          : Math.max(0.25, Math.abs(endY - startY) / speed);
        wave.duration = prevDuration - frameDt;

        let nextY = prevY + dirY * speed * frameDt;
        let reachedDestination = false;
        if ((dirY < 0 && nextY <= endY) || (dirY > 0 && nextY >= endY) || wave.duration <= 0) {
          nextY = endY;
          reachedDestination = true;
        }
        wave.y = nextY;
        const waveDeltaY = wave.y - prevY;

        const sweptMinY = Math.min(prevY, wave.y) - halfWaveH;
        const sweptMaxY = Math.max(prevY, wave.y) + halfWaveH;
        const minBoundY = Math.min(startY, endY);
        const maxBoundY = Math.max(startY, endY);

        const waveTeam = wave.team || (wave.source ? (wave.source.team || wave.source.side) : 'user');
        const waveLane = wave.standardizedLane || wave.lane;
        const catchStealthed = wave.catchStealthed !== undefined ? Boolean(wave.catchStealthed) : true;
        const shouldDrag = wave.dragEnemies !== undefined ? Boolean(wave.dragEnemies) : true;

        // Prune stale, dead, out-of-lane, or immune entries from wave._caughtUnits and release wave drag lock
        const prunedCaughtUnits = [];
        for (let c = 0; c < wave._caughtUnits.length; c++) {
          const entry = wave._caughtUnits[c];
          if (!entry || typeof entry !== 'object') continue;

          const stillEligible = (
            shouldDrag &&
            isUnitAlive(entry, state) &&
            isSameLane(waveLane, entry, state) &&
            !isSameTeam(waveTeam, entry, state) &&
            !isUnaffectedVisualEntity(entry) &&
            !isUnitUntargetableOrInvulnerable(entry, state)
          );

          if (!stillEligible) {
            clearWaveDragForcedPull(entry, state);
            continue;
          }

          if (!isUnitInList(prunedCaughtUnits, entry, state)) {
            prunedCaughtUnits.push(entry);
          }
        }
        wave._caughtUnits.length = 0;
        for (let c = 0; c < prunedCaughtUnits.length; c++) {
          wave._caughtUnits.push(prunedCaughtUnits[c]);
        }

        // Detect overlapping opposing units across the swept vertical interval
        for (let j = 0; j < activeEntities.length; j++) {
          const unit = activeEntities[j];
          if (!unit || typeof unit !== 'object') continue;
          if (!isUnitAlive(unit, state)) continue;
          if (isUnaffectedVisualEntity(unit)) continue;

          const unwrapped = unwrapUnit(unit, state);
          if (!unwrapped || typeof unwrapped !== 'object') continue;

          if (isSameTeam(waveTeam, unit, state)) continue;
          if (!isSameLane(waveLane, unit, state)) continue;
          if (isUnitUntargetableOrInvulnerable(unit, state)) continue;

          if (
            !catchStealthed &&
            (unit.isStealthed || unit.stealth || unwrapped.isStealthed || unwrapped.stealth)
          ) {
            continue;
          }

          const unitY = (typeof unwrapped.y === 'number' && Number.isFinite(unwrapped.y))
            ? unwrapped.y
            : ((typeof unit.y === 'number' && Number.isFinite(unit.y)) ? unit.y : 0);
          const unitRadius = (engineArena && typeof engineArena.getUnitRadius === 'function')
            ? engineArena.getUnitRadius(unit, 55)
            : 55;

          const overlapsWave = (sweptMaxY >= (unitY - unitRadius)) && (sweptMinY <= (unitY + unitRadius));
          const alreadyCaught = isUnitInList(wave._caughtUnits, unit, state);

          if (!overlapsWave && !alreadyCaught) {
            continue;
          }

          const unitId = getUnitId(unit, state);
          const isFirstHit = (unitId !== null && unitId !== undefined)
            ? (wave._hitUnitIds.indexOf(unitId) === -1)
            : (!alreadyCaught);

          if (isFirstHit) {
            if (unitId !== null && unitId !== undefined) {
              wave._hitUnitIds.push(unitId);
            }
            if (typeof wave.damage === 'number' && Number.isFinite(wave.damage) && wave.damage > 0) {
              if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
                engineCombat.calculateAndApplyDamage(
                  wave.source || wave.caster || null,
                  unit,
                  {
                    baseDamageOverride: wave.damage,
                    isMagic: true,
                    isPhysical: false,
                    cannotDodge: true
                  },
                  state
                );
              }
            }
          }

          if (
            shouldDrag &&
            isUnitAlive(unit, state) &&
            !isUnaffectedVisualEntity(unit) &&
            !isUnitUntargetableOrInvulnerable(unit, state)
          ) {
            if (!isUnitInList(wave._caughtUnits, unit, state)) {
              wave._caughtUnits.push(unit);
            }
          }
        }

        // Synchronize drag displacement & visual band alignment for all caught units
        if (shouldDrag && wave._caughtUnits.length > 0) {
          const waveCaster = wave.caster || wave.source || null;
          const waveCasterId = getUnitId(waveCaster, state);
          const waveBandMinY = wave.y - visualBandHalfH;
          const waveBandMaxY = wave.y + visualBandHalfH;
          const pullRemaining = Math.max(
            frameDt + 0.05,
            (typeof wave.duration === 'number' && Number.isFinite(wave.duration)) ? wave.duration : 0.05
          );
          const pullMaxDuration = (typeof wave.maxDuration === 'number' && Number.isFinite(wave.maxDuration) && wave.maxDuration > 0)
            ? wave.maxDuration
            : Math.max(0.25, Math.abs(endY - startY) / speed);

          for (let c = 0; c < wave._caughtUnits.length; c++) {
            const caughtUnit = wave._caughtUnits[c];
            if (!caughtUnit || typeof caughtUnit !== 'object' || !isUnitAlive(caughtUnit, state)) continue;

            const unwrappedCaught = unwrapUnit(caughtUnit, state);
            const currentY = (typeof caughtUnit.y === 'number' && Number.isFinite(caughtUnit.y))
              ? caughtUnit.y
              : ((unwrappedCaught && typeof unwrappedCaught.y === 'number' && Number.isFinite(unwrappedCaught.y))
                ? unwrappedCaught.y
                : wave.y);

            const draggedY = currentY + waveDeltaY;
            const bandClampedY = Math.max(waveBandMinY, Math.min(waveBandMaxY, draggedY));
            const finalY = Math.max(minBoundY, Math.min(maxBoundY, bandClampedY));

            const initialX = (typeof caughtUnit.x === 'number' && Number.isFinite(caughtUnit.x))
              ? caughtUnit.x
              : ((unwrappedCaught && typeof unwrappedCaught.x === 'number' && Number.isFinite(unwrappedCaught.x))
                ? unwrappedCaught.x
                : wave.x);

            caughtUnit.x = initialX;
            caughtUnit.y = finalY;
            if (caughtUnit.position && typeof caughtUnit.position === 'object') {
              caughtUnit.position.x = initialX;
              caughtUnit.position.y = finalY;
            }
            if (unwrappedCaught && unwrappedCaught !== caughtUnit) {
              unwrappedCaught.x = initialX;
              unwrappedCaught.y = finalY;
              if (unwrappedCaught.position && typeof unwrappedCaught.position === 'object') {
                unwrappedCaught.position.x = initialX;
                unwrappedCaught.position.y = finalY;
              }
            }

            if (engineArena && typeof engineArena.clampToLane === 'function') {
              engineArena.clampToLane(caughtUnit, arenaWidth, arenaHeight);
            }

            const syncedX = (typeof caughtUnit.x === 'number' && Number.isFinite(caughtUnit.x))
              ? caughtUnit.x
              : ((unwrappedCaught && typeof unwrappedCaught.x === 'number' && Number.isFinite(unwrappedCaught.x))
                ? unwrappedCaught.x
                : initialX);
            const syncedY = (typeof caughtUnit.y === 'number' && Number.isFinite(caughtUnit.y))
              ? caughtUnit.y
              : ((unwrappedCaught && typeof unwrappedCaught.y === 'number' && Number.isFinite(unwrappedCaught.y))
                ? unwrappedCaught.y
                : finalY);

            caughtUnit.x = syncedX;
            caughtUnit.y = syncedY;
            if (caughtUnit.position && typeof caughtUnit.position === 'object') {
              caughtUnit.position.x = syncedX;
              caughtUnit.position.y = syncedY;
            }
            if (unwrappedCaught && unwrappedCaught !== caughtUnit) {
              unwrappedCaught.x = syncedX;
              unwrappedCaught.y = syncedY;
              if (unwrappedCaught.position && typeof unwrappedCaught.position === 'object') {
                unwrappedCaught.position.x = syncedX;
                unwrappedCaught.position.y = syncedY;
              }
            }

            const pullState = {
              caster: waveCaster,
              casterId: waveCasterId,
              targetX: syncedX,
              targetY: syncedY,
              speed: speed,
              stopDistance: 0,
              remainingDuration: pullRemaining,
              duration: pullMaxDuration,
              isWaveDrag: true,
              keepAliveUntilCleared: true
            };

            caughtUnit.forcedPull = pullState;
            if (unwrappedCaught && unwrappedCaught !== caughtUnit) {
              unwrappedCaught.forcedPull = Object.assign({}, pullState);
            }
          }
        }

        if (reachedDestination || wave.y === endY) {
          const uniqueCaughtUnits = [];
          for (let c = 0; c < wave._caughtUnits.length; c++) {
            const caughtEntry = wave._caughtUnits[c];
            if (!caughtEntry || typeof caughtEntry !== 'object') continue;
            if (!isUnitInList(uniqueCaughtUnits, caughtEntry, state)) {
              uniqueCaughtUnits.push(caughtEntry);
            }
          }

          // Final overlap check at [endY - height * 0.5, endY + height * 0.5] for opposing lane units at destination
          const endMinY = endY - halfWaveH;
          const endMaxY = endY + halfWaveH;

          for (let j = 0; j < activeEntities.length; j++) {
            const unit = activeEntities[j];
            if (!unit || typeof unit !== 'object') continue;
            if (!isUnitAlive(unit, state)) continue;
            if (isUnaffectedVisualEntity(unit)) continue;

            const unwrapped = unwrapUnit(unit, state);
            if (!unwrapped || typeof unwrapped !== 'object') continue;

            if (isSameTeam(waveTeam, unit, state)) continue;
            if (!isSameLane(waveLane, unit, state)) continue;
            if (isUnitUntargetableOrInvulnerable(unit, state)) continue;

            if (
              !catchStealthed &&
              (unit.isStealthed || unit.stealth || unwrapped.isStealthed || unwrapped.stealth)
            ) {
              continue;
            }

            const unitY = (typeof unwrapped.y === 'number' && Number.isFinite(unwrapped.y))
              ? unwrapped.y
              : ((typeof unit.y === 'number' && Number.isFinite(unit.y)) ? unit.y : 0);
            const unitRadius = (engineArena && typeof engineArena.getUnitRadius === 'function')
              ? engineArena.getUnitRadius(unit, 55)
              : 55;

            const overlapsAtEnd = (endMaxY >= (unitY - unitRadius)) && (endMinY <= (unitY + unitRadius));
            if (!overlapsAtEnd) continue;

            if (!isUnitInList(uniqueCaughtUnits, unit, state)) {
              uniqueCaughtUnits.push(unit);
              wave._caughtUnits.push(unit);
            }
          }

          const livingCaughtUnits = [];
          for (let c = 0; c < uniqueCaughtUnits.length; c++) {
            const candidate = uniqueCaughtUnits[c];
            if (!candidate || typeof candidate !== 'object') continue;
            if (!isUnitAlive(candidate, state)) continue;
            if (isUnaffectedVisualEntity(candidate)) continue;
            if (isSameTeam(waveTeam, candidate, state)) continue;
            if (!isSameLane(waveLane, candidate, state)) continue;
            if (isUnitUntargetableOrInvulnerable(candidate, state)) continue;
            livingCaughtUnits.push(candidate);
          }

          if (typeof wave.destinationDamage === 'number' && Number.isFinite(wave.destinationDamage) && wave.destinationDamage > 0) {
            for (let c = 0; c < livingCaughtUnits.length; c++) {
              const victim = livingCaughtUnits[c];
              if (!isUnitAlive(victim, state)) continue;
              if (isUnaffectedVisualEntity(victim)) continue;

              const unwrappedVictim = unwrapUnit(victim, state);
              let damageReport = null;

              if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
                damageReport = engineCombat.calculateAndApplyDamage(
                  wave.source || wave.caster || null,
                  victim,
                  {
                    baseDamageOverride: wave.destinationDamage,
                    isMagic: true,
                    isPhysical: false,
                    cannotDodge: true
                  },
                  state
                );
              }

              let appliedDamage = 0;
              if (damageReport && typeof damageReport === 'object') {
                if (typeof damageReport.damageDealt === 'number' && Number.isFinite(damageReport.damageDealt)) {
                  appliedDamage = damageReport.damageDealt;
                } else if (typeof damageReport.netDamage === 'number' && Number.isFinite(damageReport.netDamage)) {
                  appliedDamage = damageReport.netDamage;
                } else if (damageReport.hit !== false) {
                  appliedDamage = wave.destinationDamage;
                }
              } else if (typeof damageReport === 'number' && Number.isFinite(damageReport)) {
                appliedDamage = damageReport;
              } else {
                appliedDamage = wave.destinationDamage;
              }

              if (appliedDamage > 0) {
                const textX = (typeof victim.x === 'number' && Number.isFinite(victim.x))
                  ? victim.x
                  : ((unwrappedVictim && typeof unwrappedVictim.x === 'number' && Number.isFinite(unwrappedVictim.x)) ? unwrappedVictim.x : wave.x);
                const victimY = (typeof victim.y === 'number' && Number.isFinite(victim.y))
                  ? victim.y
                  : ((unwrappedVictim && typeof unwrappedVictim.y === 'number' && Number.isFinite(unwrappedVictim.y)) ? unwrappedVictim.y : wave.y);

                const floatingTextPayload = {
                  text: '-' + Math.round(appliedDamage),
                  x: textX,
                  y: (victimY || 0) - 24,
                  color: '#38bdf8'
                };

                if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
                  engineVFX.spawnFloatingText(state, floatingTextPayload);
                } else if (state && typeof state.addFloatingText === 'function') {
                  state.addFloatingText(floatingTextPayload);
                }
              }
            }
          }

          if (typeof wave.onReachDestination === 'function') {
            try {
              wave.onReachDestination(wave, livingCaughtUnits, state);
            } catch (_err) {
              // Swallow callback exceptions to preserve deterministic simulation tick progression
            }
          }

          for (let c = 0; c < wave._caughtUnits.length; c++) {
            clearWaveDragForcedPull(wave._caughtUnits[c], state);
          }

          wave.active = false;
          wave.expired = true;
          wave.isDead = true;
        }
      }

      const activeWaves = state.laneWaves.filter(function (w) {
        return w && !w.isDead && !w.expired && w.active !== false;
      });
      state.laneWaves.length = 0;
      for (let k = 0; k < activeWaves.length; k++) {
        state.laneWaves.push(activeWaves[k]);
      }
    },

    /**
     * Creates and registers an arena-wide environmental weather effect in state.weathers.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {Object} weatherConfig - Weather configuration descriptor.
     * @returns {Object|null} Created weather instance, or null if invalid inputs.
     */
    createWeather: function (state, weatherConfig) {
      if (!state || typeof state !== 'object' || !weatherConfig || typeof weatherConfig !== 'object') {
        return null;
      }

      weatherSequenceCounter += 1;

      const engineArena = resolveEngineSubsystem(state, 'EngineArena');
      const source = weatherConfig.source || weatherConfig.caster || null;
      const rawTeam = weatherConfig.team ||
                      weatherConfig.side ||
                      (source ? (source.team || source.side) : '');
      let team = normalizeTeam(rawTeam, state);
      if (!team && source) {
        if (engineArena && typeof engineArena.getNormalizedTeam === 'function') {
          team = engineArena.getNormalizedTeam(source);
        } else {
          const inner = (source.unit && typeof source.unit === 'object') ? source.unit : null;
          team = normalizeTeam(inner ? (inner.team || inner.side) : '', state);
        }
      }
      team = team || 'user';

      const arenaBounds = getArenaBounds(state);
      const arenaWidth = arenaBounds.width;
      const arenaHeight = arenaBounds.height;

      if (!Array.isArray(state.weathers)) {
        state.weathers = [];
      }

      const weatherType = weatherConfig.weatherType || weatherConfig.type || 'sandstorm';

      if (weatherConfig.replaceExisting === true) {
        for (let i = 0; i < state.weathers.length; i++) {
          const existing = state.weathers[i];
          if (!existing || typeof existing !== 'object') continue;
          const existingType = existing.weatherType || existing.type;
          const existingTeam = normalizeTeam(existing.team, state) || 'user';
          if (!existing.expired && !existing.isDead && existing.active !== false &&
              existingType === weatherType && existingTeam === team) {
            existing.active = false;
            existing.expired = true;
            existing.isDead = true;
            existing.duration = 0;
          }
        }
      }

      const duration = (typeof weatherConfig.duration === 'number' && Number.isFinite(weatherConfig.duration) && weatherConfig.duration > 0)
        ? weatherConfig.duration
        : DEFAULT_WEATHER_DURATION;

      const rawTickInterval = (typeof weatherConfig.tickInterval === 'number' && Number.isFinite(weatherConfig.tickInterval) && weatherConfig.tickInterval > 0)
        ? weatherConfig.tickInterval
        : DEFAULT_WEATHER_TICK_INTERVAL;
      const tickInterval = Math.max(MIN_HAZARD_TICK_INTERVAL, rawTickInterval);

      const maxHealthDamagePercent = (typeof weatherConfig.maxHealthDamagePercent === 'number' && Number.isFinite(weatherConfig.maxHealthDamagePercent) && weatherConfig.maxHealthDamagePercent >= 0)
        ? weatherConfig.maxHealthDamagePercent
        : 0;

      const damagePerTick = (typeof weatherConfig.damagePerTick === 'number' && Number.isFinite(weatherConfig.damagePerTick) && weatherConfig.damagePerTick >= 0)
        ? weatherConfig.damagePerTick
        : 0;

      const randToken = Math.random().toString(36).substr(2, 9) + '_' + weatherSequenceCounter;

      const weatherObj = {
        id: weatherConfig.id || ('weather_' + weatherType + '_' + Date.now() + '_' + randToken),
        weatherType: weatherType,
        type: weatherType,
        name: weatherConfig.name || 'Weather',
        source: source,
        team: team,
        x: arenaWidth * 0.5,
        y: arenaHeight * 0.5,
        width: arenaWidth,
        height: arenaHeight,
        duration: duration,
        maxDuration: duration,
        elapsed: 0,
        tickInterval: tickInterval,
        tickTimer: 0,
        maxHealthDamagePercent: maxHealthDamagePercent,
        damagePerTick: damagePerTick,
        affectAllEnemies: weatherConfig.affectAllEnemies !== false,
        color: weatherConfig.color || DEFAULT_WEATHER_COLOR,
        accentColor: weatherConfig.accentColor || DEFAULT_WEATHER_ACCENT_COLOR,
        symbol: weatherConfig.symbol !== undefined ? weatherConfig.symbol : DEFAULT_WEATHER_SYMBOL,
        onTick: typeof weatherConfig.onTick === 'function' ? weatherConfig.onTick : null,
        onExpire: typeof weatherConfig.onExpire === 'function' ? weatherConfig.onExpire : null,
        active: true,
        expired: false,
        isDead: false
      };

      state.weathers.push(weatherObj);
      return weatherObj;
    },

    /**
     * Updates active arena-wide environmental weather effects: decrements duration,
     * increments elapsed and tickTimer, applies periodic percentage-of-max-health
     * and/or flat magic DoT damage to all living, non-exiled opposing-team units
     * across both lanes, spawns floating damage text, invokes onTick/onExpire hooks,
     * and prunes expired/dead weathers in place.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {number} dt - Frame delta time in seconds.
     */
    updateWeathers: function (state, dt) {
      if (!state || !Array.isArray(state.weathers) || state.weathers.length === 0) {
        return;
      }

      const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016;
      const engineUnit = resolveEngineSubsystem(state, 'EngineUnit');
      const engineCombat = resolveEngineSubsystem(state, 'EngineCombat');
      const engineVFX = resolveEngineSubsystem(state, 'EngineVFX');
      const activeEntities = state.entities || state.units || [];

      for (let i = 0; i < state.weathers.length; i++) {
        const w = state.weathers[i];
        if (!w || typeof w !== 'object') continue;

        if (w.expired || w.isDead || w.active === false || !(typeof w.duration === 'number' && Number.isFinite(w.duration) && w.duration > 0)) {
          w.active = false;
          w.expired = true;
          w.isDead = true;
          continue;
        }

        const activeDt = Math.min(frameDt, Math.max(0, w.duration));
        w.duration = Math.max(0, w.duration - activeDt);
        w.elapsed = ((typeof w.elapsed === 'number' && Number.isFinite(w.elapsed)) ? w.elapsed : 0) + activeDt;
        w.tickTimer = ((typeof w.tickTimer === 'number' && Number.isFinite(w.tickTimer)) ? w.tickTimer : 0) + activeDt;

        const rawTickInterval = (typeof w.tickInterval === 'number' && Number.isFinite(w.tickInterval) && w.tickInterval > 0)
          ? w.tickInterval
          : DEFAULT_WEATHER_TICK_INTERVAL;
        const tickInterval = Math.max(MIN_HAZARD_TICK_INTERVAL, rawTickInterval);

        const weatherTeam = w.team || (w.source ? (w.source.team || w.source.side) : 'user');
        const pct = (typeof w.maxHealthDamagePercent === 'number' && Number.isFinite(w.maxHealthDamagePercent) && w.maxHealthDamagePercent > 0)
          ? w.maxHealthDamagePercent
          : 0;
        const flatDmg = (typeof w.damagePerTick === 'number' && Number.isFinite(w.damagePerTick) && w.damagePerTick > 0)
          ? w.damagePerTick
          : 0;
        const textColor = w.accentColor || DEFAULT_WEATHER_ACCENT_COLOR;

        let ticksExecuted = 0;
        while (w.tickTimer >= tickInterval && ticksExecuted < MAX_HAZARD_TICKS_PER_FRAME) {
          w.tickTimer -= tickInterval;
          ticksExecuted += 1;

          const seenUnits = new Set();

          for (let j = 0; j < activeEntities.length; j++) {
            const unit = activeEntities[j];
            if (!unit || typeof unit !== 'object') continue;

            const dedupeKey = getUnitId(unit, state) ?? unit;
            if (seenUnits.has(dedupeKey)) continue;
            seenUnits.add(dedupeKey);

            if (!isUnitAlive(unit, state)) continue;
            if (isUnitExiledOrHidden(unit, state)) continue;
            if (isUnaffectedVisualEntity(unit)) continue;
            if (isSameTeam(weatherTeam, unit, state)) continue;

            let tickDamage = 0;
            if (pct > 0) {
              const maxHp = (engineUnit && typeof engineUnit.getHealthMax === 'function')
                ? engineUnit.getHealthMax(unit)
                : 0;
              if (typeof maxHp === 'number' && Number.isFinite(maxHp) && maxHp > 0) {
                tickDamage += Math.max(1, Math.round(maxHp * pct));
              }
            }
            if (flatDmg > 0) {
              tickDamage += flatDmg;
            }

            if (tickDamage > 0) {
              if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
                engineCombat.calculateAndApplyDamage(
                  w.source || null,
                  unit,
                  {
                    baseDamageOverride: tickDamage,
                    isMagic: true,
                    isPhysical: false,
                    cannotDodge: true,
                    isDoT: true
                  },
                  state
                );
              }

              const unwrapped = unwrapUnit(unit, state);
              const ux = (typeof unit.x === 'number' && Number.isFinite(unit.x))
                ? unit.x
                : ((unwrapped && typeof unwrapped.x === 'number' && Number.isFinite(unwrapped.x)) ? unwrapped.x : 0);
              const uy = (typeof unit.y === 'number' && Number.isFinite(unit.y))
                ? unit.y
                : ((unwrapped && typeof unwrapped.y === 'number' && Number.isFinite(unwrapped.y)) ? unwrapped.y : 0);
              const rawId = getUnitId(unit, state);
              const unitId = (typeof rawId === 'string' || typeof rawId === 'number') ? rawId : undefined;

              const floatingTextPayload = {
                text: '-' + tickDamage,
                x: ux,
                y: uy - 24,
                color: textColor
              };
              if (unitId !== undefined) {
                floatingTextPayload.unitId = unitId;
              }

              if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
                engineVFX.spawnFloatingText(state, floatingTextPayload);
              } else if (state && typeof state.addFloatingText === 'function') {
                state.addFloatingText(floatingTextPayload);
              }
            }
          }

          if (typeof w.onTick === 'function') {
            try {
              w.onTick(w, state);
            } catch (_err) {
              // Swallow callback exceptions to preserve deterministic simulation tick progression
            }
          }
        }

        if (w.tickTimer >= tickInterval) {
          w.tickTimer = w.tickTimer % tickInterval;
        }

        if (w.duration <= 0) {
          w.active = false;
          w.expired = true;
          w.isDead = true;
          w.tickTimer = 0;

          if (typeof w.onExpire === 'function') {
            try {
              w.onExpire(w, state);
            } catch (_err) {
              // Swallow callback exceptions to preserve deterministic simulation tick progression
            }
          }
        }
      }

      const activeWeathers = state.weathers.filter(function (w) {
        return w && !w.expired && !w.isDead && w.active !== false && w.duration > 0;
      });
      state.weathers.length = 0;
      for (let k = 0; k < activeWeathers.length; k++) {
        state.weathers.push(activeWeathers[k]);
      }
    },

    /**
     * Creates a standardized temporary one-way barricade wall object and registers it
     * in state.barricades.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {Object} config - Barricade configuration object.
     * @returns {Object|null} Created barricade instance, or null if config is invalid.
     */
    createBarricade: function (state, config) {
      if (!config || typeof config !== 'object') {
        return null;
      }

      barricadeSequenceCounter += 1;

      const rawTeam = config.passableByTeam ||
                      config.ownerTeam ||
                      config.team ||
                      config.side ||
                      (config.source ? (config.source.team || config.source.side) : 'user');
      const normalizedTeam = normalizeTeam(rawTeam, state) || 'user';
      const ownerTeam = normalizeTeam(config.ownerTeam || normalizedTeam, state) || normalizedTeam;
      const passableByTeam = normalizeTeam(config.passableByTeam || normalizedTeam, state) || normalizedTeam;

      const arenaBounds = getArenaBounds(state);
      const engineArena = resolveEngineSubsystem(state, 'EngineArena');
      let defaultStartX = 0;
      let defaultEndX = arenaBounds.width;
      if (config.lane !== undefined && config.lane !== null && String(config.lane).trim() !== '' &&
          engineArena && typeof engineArena.getStandardizedLane === 'function') {
        const standardizedLane = engineArena.getStandardizedLane(config.lane, arenaBounds.width);
        if (standardizedLane === 'left') {
          defaultStartX = 0;
          defaultEndX = arenaBounds.width / 2;
        } else if (standardizedLane === 'right') {
          defaultStartX = arenaBounds.width / 2;
          defaultEndX = arenaBounds.width;
        }
      }

      const y = pickFiniteNumber(config.y, arenaBounds.height / 2);
      const rawStartX = pickFiniteNumber(config.startX, config.x1, defaultStartX);
      const rawEndX = pickFiniteNumber(config.endX, config.x2, defaultEndX);
      const startX = Math.min(rawStartX, rawEndX);
      const endX = Math.max(rawStartX, rawEndX);

      const candidateThickness = pickFiniteNumber(config.thickness, DEFAULT_BARRICADE_THICKNESS);
      const thickness = candidateThickness > 0 ? candidateThickness : DEFAULT_BARRICADE_THICKNESS;

      const hasConfigDuration = (typeof config.duration === 'number' && Number.isFinite(config.duration));
      const hasConfigLife = (typeof config.life === 'number' && Number.isFinite(config.life));
      let resolvedLifetime;
      if (hasConfigDuration && hasConfigLife) {
        resolvedLifetime = Math.min(config.duration, config.life);
      } else if (hasConfigDuration) {
        resolvedLifetime = config.duration;
      } else if (hasConfigLife) {
        resolvedLifetime = config.life;
      } else {
        resolvedLifetime = DEFAULT_BARRICADE_DURATION;
      }
      const resolvedDuration = resolvedLifetime;
      const resolvedLife = resolvedLifetime;
      const elapsed = pickFiniteNumber(config.elapsed, 0);

      const isUserTeam = normalizedTeam === 'user';
      const fillColor = config.fillColor ||
                        config.color ||
                        (isUserTeam ? 'rgba(59, 130, 246, 0.35)' : 'rgba(239, 68, 68, 0.35)');
      const strokeColor = config.strokeColor ||
                          config.borderColor ||
                          (isUserTeam ? '#3b82f6' : '#ef4444');
      const symbol = config.symbol !== undefined ? config.symbol : '🛡️';

      const initiallyExpired = Boolean(config.expired) || Boolean(config.isDead) || config.active === false || resolvedLifetime <= 0;

      const barricadeObj = {
        id: config.id || ('barricade_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now() + '_' + barricadeSequenceCounter),
        y: y,
        startX: startX,
        endX: endX,
        thickness: thickness,
        passableByTeam: passableByTeam,
        ownerTeam: ownerTeam,
        team: normalizedTeam,
        duration: resolvedDuration,
        life: resolvedLife,
        elapsed: elapsed,
        fillColor: fillColor,
        strokeColor: strokeColor,
        symbol: symbol,
        active: !initiallyExpired,
        expired: initiallyExpired,
        isDead: initiallyExpired
      };

      if (config.source) barricadeObj.source = config.source;
      if (config.lane) barricadeObj.lane = config.lane;

      if (state && typeof state === 'object') {
        if (!Array.isArray(state.barricades)) {
          state.barricades = [];
        }
        state.barricades.push(barricadeObj);
      }

      return barricadeObj;
    },

    /**
     * Advances barricade lifetimes by dt, keeps duration and life synchronized so either
     * reaching <= 0 marks expired = true, isDead = true, and active = false, updates
     * state.barricades with active walls, and returns the active array.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {number} dt - Frame delta time in seconds.
     * @returns {Array<Object>} Active, non-expired barricades remaining in state.barricades.
     */
    updateBarricades: function (state, dt) {
      if (!state || !Array.isArray(state.barricades)) {
        return [];
      }

      const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt >= 0) ? dt : 0;
      const activeBarricades = [];

      for (let i = 0; i < state.barricades.length; i++) {
        const b = state.barricades[i];
        if (!b || typeof b !== 'object') continue;

        const hasDuration = (typeof b.duration === 'number' && Number.isFinite(b.duration));
        const hasLife = (typeof b.life === 'number' && Number.isFinite(b.life));

        if (b.isDead || b.expired || b.active === false ||
            (hasDuration && b.duration <= 0) ||
            (hasLife && b.life <= 0)) {
          b.expired = true;
          b.isDead = true;
          b.active = false;
          if (hasDuration && b.duration > 0) b.duration = 0;
          if (hasLife && b.life > 0) b.life = 0;
          continue;
        }

        if (hasDuration || hasLife) {
          const currentRemaining = (hasDuration && hasLife)
            ? Math.min(b.duration, b.life)
            : (hasDuration ? b.duration : b.life);
          const nextRemaining = currentRemaining - frameDt;
          b.duration = nextRemaining;
          b.life = nextRemaining;
        }

        b.elapsed = ((typeof b.elapsed === 'number' && Number.isFinite(b.elapsed)) ? b.elapsed : 0) + frameDt;

        const durationExpired = (typeof b.duration === 'number' && Number.isFinite(b.duration) && b.duration <= 0);
        const lifeExpired = (typeof b.life === 'number' && Number.isFinite(b.life) && b.life <= 0);

        if (durationExpired || lifeExpired || b.expired || b.isDead || b.active === false) {
          b.expired = true;
          b.isDead = true;
          b.active = false;
          if (typeof b.duration === 'number' && b.duration > 0) b.duration = 0;
          if (typeof b.life === 'number' && b.life > 0) b.life = 0;
        } else {
          activeBarricades.push(b);
        }
      }

      state.barricades = activeBarricades;
      return activeBarricades;
    },

    /**
     * Master convenience entry point that updates environmental ground hazards,
     * lane-sweeping waves, arena-wide weather effects, and temporary one-way
     * barricade walls for the current simulation frame.
     *
     * @param {Object} state - Battle simulation state object.
     * @param {number} dt - Frame delta time in seconds.
     * @returns {Array<Object>} Active barricades returned from updateBarricades.
     */
    updateHazards: function (state, dt) {
      const selfRef = (this && typeof this.updateGroundHazards === 'function') ? this : EngineHazards;
      selfRef.updateGroundHazards(state, dt);
      selfRef.updateLaneWaves(state, dt);
      selfRef.updateWeathers(state, dt);
      return selfRef.updateBarricades(state, dt);
    }
  };

  return EngineHazards;
}));