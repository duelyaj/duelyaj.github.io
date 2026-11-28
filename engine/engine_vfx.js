/**
 * engine_vfx.js - Visual Effects, Pooling & Transient Entity Lifecycle Engine
 *
 * Sole authority for creating, pooling, updating, and expiring all transient visual effect
 * entities in simulationState:
 * - telegraphs
 * - abilityBanners (and banners)
 * - shockwaves
 * - beams
 * - tacticalWaves (and waves)
 * - particles
 * - decals
 * - floatingTexts (backed by a pre-allocated 128-node object pool)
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

  if (globalScope) { globalScope.EngineVFX = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineVFX = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineVFX = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineVFX = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineVFX = moduleExport; }

}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PEER SUBSYSTEM RESOLUTION & SHARED HELPERS
     ========================================================================== */

  /**
   * Resolves a peer engine subsystem from simulationState or global scopes.
   *
   * @param {string} engineName - Global subsystem identifier ('EngineUnit' | 'EngineArena').
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolvePeerEngine(engineName, state) {
    const sources = [
      state,
      state && state.engines,
      typeof globalThis !== 'undefined' ? globalThis : null,
      typeof window !== 'undefined' ? window : null,
      typeof self !== 'undefined' ? self : null,
      typeof global !== 'undefined' ? global : null
    ];

    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      if (src && typeof src === 'object' && src[engineName] && typeof src[engineName] === 'object') {
        return src[engineName];
      }
    }
    return null;
  }

  /**
   * Delegates entity inactivity check to EngineUnit.isUnitInactive with safe inline fallback.
   *
   * @param {Object} entity - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if entity is dead, despawned, breached, or <= 0 HP.
   */
  function isEntityInactive(entity, state) {
    if (!entity || typeof entity !== 'object') return true;
    const engineUnit = resolvePeerEngine('EngineUnit', state);
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return Boolean(engineUnit.isUnitInactive(entity));
    }
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      return !engineUnit.isUnitAlive(entity);
    }
    const inner = (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) ? entity.unit : null;
    if (entity.isDead || entity.despawned || entity.breached || entity.hasReachedZone) {
      return true;
    }
    if (inner && (inner.isDead || inner.despawned || inner.breached || inner.hasReachedZone)) {
      return true;
    }
    const hp = (entity.main_stats && typeof entity.main_stats.health_current === 'number')
      ? entity.main_stats.health_current
      : (typeof entity.health_current === 'number'
        ? entity.health_current
        : (inner && inner.main_stats && typeof inner.main_stats.health_current === 'number'
          ? inner.main_stats.health_current
          : (inner && typeof inner.health_current === 'number' ? inner.health_current : undefined)));
    return typeof hp === 'number' ? hp <= 0 : false;
  }

  /**
   * Delegates entity vitality check to EngineUnit.isUnitAlive / isUnitInactive with safe inline fallback.
   *
   * @param {Object} entity - Unit entity or wrapper object.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {boolean} True if entity is alive and active.
   */
  function isEntityAlive(entity, state) {
    if (!entity || typeof entity !== 'object') return false;
    return !isEntityInactive(entity, state);
  }

  /**
   * Delegates entity ID resolution (`instanceId` / `id`) to EngineUnit.getUnitId with safe fallback.
   *
   * @param {Object|string|number} entity - Unit entity, wrapper object, or primitive ID.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string|number|null} Resolved entity ID or null.
   */
  function resolveEntityId(entity, state) {
    if (entity === null || entity === undefined) return null;
    const engineUnit = resolvePeerEngine('EngineUnit', state);
    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      return engineUnit.getUnitId(entity);
    }
    if (typeof entity === 'string' || typeof entity === 'number') return entity;
    if (typeof entity !== 'object') return null;
    const inner = (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) ? entity.unit : null;
    return entity.instanceId ?? entity.id ?? (inner ? (inner.instanceId ?? inner.id ?? null) : null);
  }

  /**
   * Resolves virtual arena dimensions using EngineArena.VIRTUAL_BOUNDS with safe defaults.
   *
   * @param {Object} [state] - Master battle simulation state.
   * @returns {{ width: number, height: number }} Resolved virtual arena dimensions.
   */
  function getArenaDimensions(state) {
    const engineArena = resolvePeerEngine('EngineArena', state);
    const bounds = (engineArena && engineArena.VIRTUAL_BOUNDS) || { WIDTH: 1000, HEIGHT: 1250 };
    const width = (state && (state.arenaWidth || (state.arenaConfig && state.arenaConfig.width) || (state.arena && state.arena.width))) || bounds.WIDTH;
    const height = (state && (state.arenaHeight || (state.arenaConfig && state.arenaConfig.height) || (state.arena && state.arena.height))) || bounds.HEIGHT;
    return { width: width, height: height };
  }

  /**
   * Ensures a collection array exists on `state[primaryKey]`, appends `item`,
   * and synchronizes the push onto an optional alias array `state[aliasKey]`.
   *
   * @param {Object} state - Master battle simulation state.
   * @param {string} primaryKey - Primary array property name on `state`.
   * @param {*} item - VFX descriptor or pool node to append.
   * @param {string} [aliasKey] - Optional secondary alias array property name (e.g. 'banners', 'waves').
   * @param {boolean} [avoidDuplicates=false] - When true, ensures only a single reference to `item` exists.
   */
  function pushToStateCollection(state, primaryKey, item, aliasKey, avoidDuplicates) {
    if (!state || typeof state !== 'object' || !item) return;

    if (!Array.isArray(state[primaryKey])) {
      state[primaryKey] = [];
    }
    if (avoidDuplicates) {
      for (let i = state[primaryKey].length - 1; i >= 0; i--) {
        if (state[primaryKey][i] === item) {
          state[primaryKey].splice(i, 1);
        }
      }
    }
    state[primaryKey].push(item);

    if (aliasKey) {
      if (!Array.isArray(state[aliasKey]) && !(aliasKey in state) && Object.isExtensible(state)) {
        state[aliasKey] = [];
      }
      if (Array.isArray(state[aliasKey]) && state[aliasKey] !== state[primaryKey]) {
        if (avoidDuplicates) {
          for (let i = state[aliasKey].length - 1; i >= 0; i--) {
            if (state[aliasKey][i] === item) {
              state[aliasKey].splice(i, 1);
            }
          }
        }
        state[aliasKey].push(item);
      }
    }
  }

  function makeVfxId(prefix) {
    return prefix + '_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
  }

  function isFiniteNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  /**
   * Immediately marks a transient VFX item as expired and inactive.
   *
   * @param {Object} item - Transient VFX item.
   * @returns {boolean} Always returns false for filter predicates.
   */
  function expireEffect(item) {
    if (item && typeof item === 'object') {
      item.expired = true;
      item.active = false;
    }
    return false;
  }

  /* ==========================================================================
     SECTION 2: FLOATING TEXT OBJECT POOL (POOL_SIZE = 128)
     ========================================================================== */

  const POOL_SIZE = 128;
  const textPool = [];

  for (let i = 0; i < POOL_SIZE; i++) {
    textPool.push({
      id: i,
      active: false,
      _pooled: false,
      x: 0,
      y: 0,
      text: '',
      color: '#ffffff',
      fontSize: 16,
      alpha: 1.0,
      life: 1.0,
      maxLife: 1.0,
      vx: 0,
      vy: -35,
      isCrit: false,
      scale: 1.0,
      strokeColor: '#000000',
      unitId: null,
      targetId: null
    });
  }

  /**
   * Returns the underlying 128-node floating text object pool.
   *
   * @returns {Array<Object>} Pre-allocated floating text node pool.
   */
  function getTextPool() {
    return textPool;
  }

  /**
   * Releases an active text node back to the textPool.
   *
   * @param {Object} node - Pool node to release.
   */
  function releaseTextNode(node) {
    if (node) {
      node.active = false;
      node._pooled = false;
      node.unitId = null;
      node.targetId = null;
    }
  }

  /**
   * Acquires an available node from the pre-allocated 128-node textPool.
   * Recycles node 0 if all pool slots are currently active.
   *
   * @param {Object} [params={}] - Config parameters (x, y, text, color, fontSize, isCrit, etc.).
   * @returns {Object} Initialized text pool node.
   */
  function acquireTextNode(params) {
    params = params || {};
    let node = textPool.find(n => !n.active);
    if (!node) {
      node = textPool[0];
      releaseTextNode(node);
    }

    const rawDuration = isFiniteNum(params.life)
      ? params.life
      : (isFiniteNum(params.lifespan)
        ? params.lifespan
        : (isFiniteNum(params.duration) ? params.duration : 1.0));
    const safeDuration = Math.max(0.016, rawDuration);

    node.active = true;
    node._pooled = true;
    node.x = isFiniteNum(params.x) ? params.x : 0;
    node.y = isFiniteNum(params.y) ? params.y : 0;
    node.text = String(params.text ?? '');
    node.color = params.color || (params.isCrit ? '#ff4d4d' : (params.isHeal ? '#2ecc71' : '#ffffff'));
    node.fontSize = (isFiniteNum(params.fontSize) && params.fontSize > 0) ? params.fontSize : (params.isCrit ? 22 : 16);
    node.alpha = 1.0;
    node.life = safeDuration;
    node.maxLife = safeDuration;
    node.vx = isFiniteNum(params.vx) ? params.vx : (Math.random() - 0.5) * 15;
    node.vy = isFiniteNum(params.vy) ? params.vy : -35;
    node.isCrit = !!params.isCrit;
    node.scale = (isFiniteNum(params.scale) && params.scale > 0) ? params.scale : (params.isCrit ? 1.4 : 1.0);
    node.strokeColor = params.strokeColor || '#000000';
    node.unitId = params.unitId !== undefined ? params.unitId : null;
    node.targetId = params.targetId !== undefined ? params.targetId : null;

    return node;
  }

  /**
   * Resets all 128 nodes in the floating text pool to inactive state.
   */
  function resetPool() {
    for (let i = 0; i < textPool.length; i++) {
      releaseTextNode(textPool[i]);
    }
  }

  /**
   * Evaluates whether an object is a simulationState container rather than a unit entity.
   *
   * @param {Object} obj - Candidate object.
   * @returns {boolean} True if obj appears to be simulationState.
   */
  function isSimulationStateObject(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Boolean(
      Array.isArray(obj.floatingTexts) ||
      Array.isArray(obj.entities) ||
      Array.isArray(obj.units) ||
      Array.isArray(obj.telegraphs) ||
      Array.isArray(obj.abilityBanners) ||
      Array.isArray(obj.banners) ||
      Array.isArray(obj.tacticalWaves) ||
      Array.isArray(obj.waves) ||
      Array.isArray(obj.particles) ||
      Array.isArray(obj.shockwaves) ||
      Array.isArray(obj.beams) ||
      typeof obj.addFloatingText === 'function' ||
      typeof obj.arenaWidth === 'number' ||
      (obj.arena && typeof obj.arena === 'object')
    );
  }

  /**
   * Spawns a pooled floating combat world text node.
   * Supports all three calling conventions:
   * 1. spawnFloatingText(state, { text, x, y, color, fontSize, isCrit, ... }) or spawnFloatingText(state, text, color)
   * 2. spawnFloatingText(target, text, color?, state?)
   * 3. spawnFloatingText({ text, x, y, simulationState, ... })
   *
   * @param {Object} stateOrTarget - simulationState OR target unit entity OR params object.
   * @param {Object|string|number} [paramsOrText] - Params object OR text string/number.
   * @param {string} [color] - Optional hex/rgba color string when using target signature.
   * @param {Object} [state] - Optional simulationState when using target signature.
   * @returns {Object|null} Acquired pooled text node or null.
   */
  function spawnFloatingText(stateOrTarget, paramsOrText, color, state) {
    if (!stateOrTarget) return null;

    let targetState = null;
    let targetUnit = null;
    let resolvedParams = null;

    if (paramsOrText === undefined && typeof stateOrTarget === 'object' && !isSimulationStateObject(stateOrTarget)) {
      resolvedParams = Object.assign({}, stateOrTarget);
      targetState = resolvedParams.simulationState || resolvedParams.state || null;
    } else if (isSimulationStateObject(stateOrTarget)) {
      targetState = stateOrTarget;
      resolvedParams = (paramsOrText && typeof paramsOrText === 'object')
        ? Object.assign({}, paramsOrText)
        : { text: paramsOrText !== undefined ? String(paramsOrText) : '', color: color || '#FFFFFF' };
    } else {
      targetUnit = stateOrTarget;
      targetState = state || null;
      const defaultX = isFiniteNum(targetUnit.x) ? targetUnit.x : 0;
      const defaultY = isFiniteNum(targetUnit.y) ? targetUnit.y - (targetUnit.height || 30) : 0;

      if (paramsOrText && typeof paramsOrText === 'object') {
        resolvedParams = Object.assign({ x: defaultX, y: defaultY, color: color || '#FFFFFF' }, paramsOrText);
        if (!targetState) {
          targetState = resolvedParams.simulationState || resolvedParams.state || null;
        }
      } else {
        resolvedParams = {
          text: paramsOrText !== undefined ? String(paramsOrText) : '',
          x: defaultX,
          y: defaultY,
          color: color || '#FFFFFF'
        };
      }
    }

    if (!resolvedParams) return null;

    const rawDuration = isFiniteNum(resolvedParams.life)
      ? resolvedParams.life
      : (isFiniteNum(resolvedParams.lifespan)
        ? resolvedParams.lifespan
        : (isFiniteNum(resolvedParams.duration) ? resolvedParams.duration : 1.0));
    const safeDuration = Math.max(0.016, rawDuration);
    resolvedParams.life = safeDuration;
    resolvedParams.lifespan = safeDuration;
    resolvedParams.duration = safeDuration;

    const node = acquireTextNode(resolvedParams);

    if (targetState && typeof targetState === 'object') {
      pushToStateCollection(targetState, 'floatingTexts', node, null, true);
    } else if (targetUnit && Array.isArray(targetUnit._floatingTexts)) {
      for (let i = targetUnit._floatingTexts.length - 1; i >= 0; i--) {
        if (targetUnit._floatingTexts[i] === node) {
          targetUnit._floatingTexts.splice(i, 1);
        }
      }
      targetUnit._floatingTexts.push(node);
    }

    return node;
  }

  /**
   * Scans unpooled floating text items, claims pool nodes, updates positions/decay,
   * and purges inactive, expired, or duplicate floating text references in place.
   *
   * @param {Object} simulationData - Active battle simulation data.
   * @param {number} [dt=0.016] - Delta time in seconds.
   */
  function updateFloatingTexts(simulationData, dt) {
    const deltaTime = (isFiniteNum(dt) && dt >= 0) ? dt : 0.016;

    const claimUnpooledItems = (arr) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (item && !item._pooled && textPool.indexOf(item) === -1) {
          arr[i] = acquireTextNode(item);
        }
      }
    };

    const syncActiveTextArrayInPlace = (arr) => {
      if (!Array.isArray(arr)) return;
      const seen = new Set();
      const activeNodes = [];
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (!item || !item.active || item.life <= 0) continue;
        if (seen.has(item)) continue;
        seen.add(item);
        activeNodes.push(item);
      }
      arr.length = 0;
      for (let i = 0; i < activeNodes.length; i++) {
        arr.push(activeNodes[i]);
      }
    };

    const rawEntities = simulationData ? (simulationData.entities || simulationData.units || []) : [];

    if (simulationData) {
      if (Array.isArray(simulationData.floatingTexts)) {
        claimUnpooledItems(simulationData.floatingTexts);
      }
      if (Array.isArray(rawEntities)) {
        for (let i = 0; i < rawEntities.length; i++) {
          const unit = rawEntities[i];
          if (unit && Array.isArray(unit._floatingTexts)) {
            claimUnpooledItems(unit._floatingTexts);
          }
        }
      }
    }

    for (let i = 0; i < textPool.length; i++) {
      const node = textPool[i];
      if (!node.active) continue;

      node.life -= deltaTime;
      node.x += node.vx * deltaTime;
      node.y += node.vy * deltaTime;

      if (node.maxLife > 0) {
        node.alpha = Math.max(0, Math.min(1.0, node.life / node.maxLife));
      } else {
        node.alpha = 0;
      }

      if (node.life <= 0) {
        releaseTextNode(node);
      }
    }

    if (simulationData) {
      if (Array.isArray(simulationData.floatingTexts)) {
        syncActiveTextArrayInPlace(simulationData.floatingTexts);
      }
      if (Array.isArray(rawEntities)) {
        for (let i = 0; i < rawEntities.length; i++) {
          const unit = rawEntities[i];
          if (unit && Array.isArray(unit._floatingTexts)) {
            syncActiveTextArrayInPlace(unit._floatingTexts);
          }
        }
      }
    }
  }

  /* ==========================================================================
     SECTION 3: PRIVATE COORDINATE, LANE & RADIUS HELPERS
     ========================================================================== */

  /**
   * Normalizes lane identifier strings via EngineArena.normalizeLane with safe fallback.
   *
   * @param {string|number} lane - Raw lane value.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {string} Normalized lane string ('left', 'right', or '').
   */
  function normalizeLane(lane, state) {
    const engineArena = resolvePeerEngine('EngineArena', state);
    if (engineArena && typeof engineArena.normalizeLane === 'function') {
      return engineArena.normalizeLane(lane);
    }
    if (lane === undefined || lane === null || String(lane).trim() === '') return '';
    const l = String(lane).trim().toLowerCase();
    if (l.includes('left') || l === '1') return 'left';
    if (l.includes('right') || l === '2') return 'right';
    return l;
  }

  /**
   * Resolves a caster's standardized lane ('left' or 'right') via EngineArena.getStandardizedLane.
   *
   * @param {Object} caster - Casting unit entity.
   * @param {number} arenaWidth - Virtual arena width.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {'left'|'right'} Standardized lane identifier.
   */
  function resolveCasterLane(caster, arenaWidth, state) {
    if (!caster) return 'left';
    const engineArena = resolvePeerEngine('EngineArena', state);
    if (engineArena && typeof engineArena.getStandardizedLane === 'function') {
      return engineArena.getStandardizedLane(caster, arenaWidth);
    }
    const rawLane = caster.lane !== undefined ? caster.lane : (typeof caster.position === 'string' ? caster.position : caster.side);
    const norm = normalizeLane(rawLane, state);
    if (norm === 'left' || norm === 'right') return norm;
    const xPos = extractEntityCoord(caster, 'x');
    return (typeof xPos === 'number' && xPos >= (arenaWidth / 2)) ? 'right' : 'left';
  }

  /**
   * Resolves a caster's scaled radius via EngineArena.getUnitRadius with safe fallback.
   *
   * @param {Object} caster - Casting unit entity.
   * @param {number} fallbackRadius - Fallback base radius when undefined.
   * @param {Object} [state] - Optional battle simulation state.
   * @returns {number} Scaled collision radius.
   */
  function resolveCasterRadius(caster, fallbackRadius, state) {
    const fallback = typeof fallbackRadius === 'number' ? fallbackRadius : 24;
    if (!caster || typeof caster !== 'object') return fallback;
    const engineArena = resolvePeerEngine('EngineArena', state);
    if (engineArena && typeof engineArena.getUnitRadius === 'function') {
      return engineArena.getUnitRadius(caster, fallback);
    }
    const baseRadius = (caster.model_config && isFiniteNum(caster.model_config.radius))
      ? caster.model_config.radius
      : (isFiniteNum(caster.radius) ? caster.radius : fallback);
    const scale = (caster.model_config && isFiniteNum(caster.model_config.scale))
      ? caster.model_config.scale
      : (isFiniteNum(caster.scale) ? caster.scale : 1.0);
    return baseRadius * scale;
  }

  /**
   * Extracts numeric X or Y coordinates from entity, position wrapper, or coordinate tuple.
   *
   * @param {Object|Array} obj - Coordinate source.
   * @param {string} axis - 'x' or 'y'.
   * @returns {number|null} Extracted coordinate or null.
   */
  function extractEntityCoord(obj, axis) {
    if (!obj || typeof obj !== 'object') return null;

    if (isFiniteNum(obj[axis])) return obj[axis];

    if (obj.position && typeof obj.position === 'object' && isFiniteNum(obj.position[axis])) {
      return obj.position[axis];
    }

    if (obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      const innerCoord = extractEntityCoord(obj.unit, axis);
      if (innerCoord !== null) return innerCoord;
    }

    if (Array.isArray(obj)) {
      const idx = axis === 'x' ? 0 : 1;
      if (isFiniteNum(obj[idx])) return obj[idx];
    }

    return null;
  }

  /**
   * Resolves target/caster coordinates for visual telegraphs.
   * Priority: explicit parameter val -> target entity -> caster entity -> state arena center -> default fallback.
   *
   * @param {number} val - Explicit coordinate override.
   * @param {Object} targetObj - Primary entity source.
   * @param {Object} casterObj - Secondary entity source.
   * @param {Object} stateObj - Master simulation state.
   * @param {string} axis - 'x' or 'y'.
   * @returns {number} Resolved coordinate in virtual arena units.
   */
  function resolveCoordinate(val, targetObj, casterObj, stateObj, axis) {
    if (isFiniteNum(val)) return val;

    const targetCoord = extractEntityCoord(targetObj, axis);
    if (targetCoord !== null) return targetCoord;

    const casterCoord = extractEntityCoord(casterObj, axis);
    if (casterCoord !== null) return casterCoord;

    if (stateObj) {
      const dims = getArenaDimensions(stateObj);
      const dim = axis === 'x' ? dims.width : dims.height;
      if (isFiniteNum(dim) && dim > 0) return dim / 2;
    }

    return axis === 'x' ? 500 : 300;
  }

  /**
   * Unpacks polymorphic `(simulationState, params)` vs `(params, undefined, fallbackState)` arguments.
   *
   * @param {Object} stateOrParams - Master battle state OR params object.
   * @param {Object} [params] - Params object if state was passed first.
   * @param {Object} [fallbackState] - Optional battle simulation context fallback.
   * @param {string} collectionKey - Primary state array key ('telegraphs' or 'abilityBanners').
   * @returns {{ state: Object, p: Object }|null} Normalized `{ state, p }` pair or null.
   */
  function unpackPolymorphicStateAndParams(stateOrParams, params, fallbackState, collectionKey) {
    if (!stateOrParams || typeof stateOrParams !== 'object') return null;

    let state = null;
    let p = null;

    if (Array.isArray(stateOrParams[collectionKey]) || isSimulationStateObject(stateOrParams)) {
      state = stateOrParams;
      p = params || {};
    } else {
      p = stateOrParams;
      state = fallbackState || p.simulationState || p.state || null;
    }

    return (state && p) ? { state: state, p: p } : null;
  }

  /* ==========================================================================
     SECTION 4: VFX FACTORY METHODS
     ========================================================================== */

  /**
   * Instantiates and pushes telegraph shapes (circle, rectangle, cone, line, corridor) into simulationState.telegraphs.
   * Supports polymorphic arguments: createTelegraph(simulationState, params) OR createTelegraph(params, undefined, fallbackState).
   * Supports whole-lane ('caster_lane', 'left_lane', 'right_lane', coverLane) and whole-arena ('arena', coverArena) coverage modes.
   * Supports permanent telegraphs (`isPermanent: true` / `duration === Infinity`), continuous unit tracking (`followTarget: true` with `offsetX` / `offsetY`),
   * and foreground layer metadata (`renderAboveUnits: true` / `layer: 'top'`).
   *
   * @param {Object} simulationStateOrParams - Master battle state OR params object.
   * @param {Object} [params] - Telegraph configuration parameters if state was passed first.
   * @param {Object} [fallbackState] - Optional battle simulation context fallback.
   * @returns {Object|null} Created telegraph object instance or null.
   */
  function createTelegraph(simulationStateOrParams, params, fallbackState) {
    const unpacked = unpackPolymorphicStateAndParams(simulationStateOrParams, params, fallbackState, 'telegraphs');
    if (!unpacked) return null;

    const state = unpacked.state;
    const p = unpacked.p;
    const targetCandidate = p.target || null;
    const casterCandidate = p.caster || p.owner || p.source || p.unit || null;

    const dims = getArenaDimensions(state);
    const arenaWidth = dims.width;
    const arenaHeight = dims.height;

    const coverageVal = (p.coverage !== undefined && p.coverage !== null) ? String(p.coverage).trim().toLowerCase() : '';
    const coverLaneVal = p.coverLane;
    const coverArenaVal = p.coverArena;
    const isCoverArena = (coverageVal === 'arena' || coverArenaVal === true || String(coverArenaVal).trim().toLowerCase() === 'true');

    let isCoverLane = false;
    let targetLane = null;

    if (!isCoverArena) {
      if (['caster_lane', 'left_lane', 'right_lane', 'caster', 'left', 'right'].includes(coverageVal)) {
        isCoverLane = true;
        targetLane = (coverageVal === 'caster' || coverageVal === 'caster_lane')
          ? 'caster'
          : normalizeLane(coverageVal, state);
      } else if (coverLaneVal !== undefined && coverLaneVal !== null && coverLaneVal !== false) {
        isCoverLane = true;
        const normCoverLane = typeof coverLaneVal === 'string' ? normalizeLane(coverLaneVal, state) : 'caster';
        targetLane = (normCoverLane === 'left' || normCoverLane === 'right') ? normCoverLane : 'caster';
      }
    }

    if (isCoverLane && targetLane === 'caster') {
      targetLane = resolveCasterLane(casterCandidate, arenaWidth, state);
    }

    let shapeVal, typeVal, finalX, finalY, defaultRadius, defaultWidth, defaultHeight, resolvedAngle;

    if (isCoverArena || isCoverLane) {
      shapeVal = 'rectangle';
      typeVal = (p.type !== undefined && p.type !== null && String(p.type).trim() !== '') ? String(p.type).trim() : shapeVal;
      finalX = isCoverArena ? (arenaWidth / 2) : ((targetLane === 'left') ? (arenaWidth / 4) : ((arenaWidth * 3) / 4));
      finalY = 0;
      defaultRadius = isFiniteNum(p.radius) ? p.radius : 50;
      defaultWidth = isCoverArena ? arenaWidth : (arenaWidth / 2);
      defaultHeight = arenaHeight;
      resolvedAngle = Math.PI / 2;
    } else {
      const rawShape = (p.shape !== undefined && p.shape !== null)
        ? String(p.shape).trim()
        : ((p.type !== undefined && p.type !== null) ? String(p.type).trim() : '');
      shapeVal = rawShape !== '' ? rawShape : 'circle';
      typeVal = (p.type !== undefined && p.type !== null && String(p.type).trim() !== '') ? String(p.type).trim() : shapeVal;

      const normShape = shapeVal.toLowerCase();
      const isRectangle = (normShape === 'rectangle' || normShape === 'box' || normShape === 'corridor' || normShape === 'line');

      finalX = isRectangle
        ? resolveCoordinate(p.x, casterCandidate, targetCandidate, state, 'x')
        : resolveCoordinate(p.x, targetCandidate, casterCandidate, state, 'x');

      finalY = isRectangle
        ? resolveCoordinate(p.y, casterCandidate, targetCandidate, state, 'y')
        : resolveCoordinate(p.y, targetCandidate, casterCandidate, state, 'y');

      defaultRadius = isFiniteNum(p.radius) ? p.radius : 50;
      defaultWidth = isFiniteNum(p.width) ? p.width : (isRectangle ? 40 : defaultRadius * 2);
      defaultHeight = isFiniteNum(p.height) ? p.height : (isRectangle ? 150 : defaultRadius * 2);

      const targetX = extractEntityCoord(targetCandidate, 'x');
      const targetY = extractEntityCoord(targetCandidate, 'y');
      const casterX = extractEntityCoord(casterCandidate, 'x');
      const casterY = extractEntityCoord(casterCandidate, 'y');

      if (isFiniteNum(p.angle)) {
        resolvedAngle = p.angle;
      } else if (targetX !== null && targetY !== null && casterX !== null && casterY !== null && (targetX !== casterX || targetY !== casterY)) {
        resolvedAngle = Math.atan2(targetY - casterY, targetX - casterX);
      } else if (casterCandidate && isFiniteNum(casterCandidate.facingAngle)) {
        resolvedAngle = casterCandidate.facingAngle;
      } else {
        resolvedAngle = 0;
      }

      if (!isFiniteNum(resolvedAngle)) resolvedAngle = 0;
    }

    const isPermanent = Boolean(p.isPermanent === true || p.duration === Infinity);
    const rawDuration = isFiniteNum(p.duration) ? p.duration : 1.0;
    const duration = isPermanent ? Infinity : Math.max(0.016, rawDuration);
    const followTarget = Boolean(p.followTarget);
    const offsetX = (typeof p.offsetX === 'number' && Number.isFinite(p.offsetX)) ? p.offsetX : 0;
    const offsetY = (typeof p.offsetY === 'number' && Number.isFinite(p.offsetY)) ? p.offsetY : 0;
    const renderAboveUnits = Boolean(p.renderAboveUnits || p.layer === 'top' || p.layer === 'above_units');
    const layer = p.layer || (renderAboveUnits ? 'top' : 'ground');

    const persistWithoutUnit = Boolean(p.persistWithoutUnit);
    const resolvedIcon = p.icon || p.symbol || null;
    const pulseIcon = Boolean(p.pulseIcon);
    const onExpire = typeof p.onExpire === 'function' ? p.onExpire : null;
    const casterIdVal = persistWithoutUnit
      ? null
      : (p.casterId ?? p.ownerId ?? p.sourceId ?? p.unitId ?? resolveEntityId(casterCandidate, state));
    const targetIdVal = p.targetId ?? resolveEntityId(targetCandidate, state);

    const telegraph = Object.assign({
      id: p.id || makeVfxId('telegraph'),
      shape: shapeVal,
      type: typeVal,
      x: finalX,
      y: finalY,
      radius: defaultRadius,
      width: defaultWidth,
      height: defaultHeight,
      angle: resolvedAngle,
      fov: isFiniteNum(p.fov) ? p.fov : (Math.PI / 4),
      color: p.color || 'rgba(239, 68, 68, 0.35)',
      strokeColor: p.strokeColor || '#ef4444',
      icon: resolvedIcon,
      symbol: resolvedIcon,
      pulseIcon: pulseIcon,
      persistWithoutUnit: persistWithoutUnit,
      isPermanent: isPermanent,
      followTarget: followTarget,
      offsetX: offsetX,
      offsetY: offsetY,
      renderAboveUnits: renderAboveUnits,
      layer: layer,
      onExpire: onExpire,
      _onExpireCalled: false,
      duration: duration,
      maxDuration: duration,
      life: duration,
      elapsed: 0,
      active: true,
      expired: false,
      owner: persistWithoutUnit ? null : casterCandidate,
      caster: persistWithoutUnit ? null : casterCandidate,
      target: targetCandidate,
      casterId: casterIdVal,
      ownerId: casterIdVal,
      targetId: targetIdVal
    }, p);

    if (isCoverArena || isCoverLane) {
      telegraph.shape = 'rectangle';
      telegraph.type = (p.type !== undefined && p.type !== null && String(p.type).trim() !== '') ? String(p.type).trim() : 'rectangle';
      telegraph.x = finalX;
      telegraph.y = finalY;
      telegraph.width = defaultWidth;
      telegraph.height = defaultHeight;
      telegraph.angle = resolvedAngle;
    } else {
      telegraph.shape = (typeof telegraph.shape === 'string' && telegraph.shape.trim() !== '') ? telegraph.shape : shapeVal;
      telegraph.type = (typeof telegraph.type === 'string' && telegraph.type.trim() !== '') ? telegraph.type : typeVal;
      if (!isFiniteNum(telegraph.x)) telegraph.x = finalX;
      if (!isFiniteNum(telegraph.y)) telegraph.y = finalY;
      if (!isFiniteNum(telegraph.radius)) telegraph.radius = defaultRadius;
      if (!isFiniteNum(telegraph.width)) telegraph.width = defaultWidth;
      if (!isFiniteNum(telegraph.height)) telegraph.height = defaultHeight;
      if (!isFiniteNum(telegraph.angle)) telegraph.angle = resolvedAngle;
    }

    telegraph.icon = resolvedIcon;
    telegraph.symbol = resolvedIcon;
    telegraph.pulseIcon = pulseIcon;
    telegraph.persistWithoutUnit = persistWithoutUnit;
    telegraph.isPermanent = isPermanent;
    telegraph.followTarget = followTarget;
    telegraph.offsetX = offsetX;
    telegraph.offsetY = offsetY;
    telegraph.renderAboveUnits = renderAboveUnits;
    telegraph.layer = layer;
    telegraph.onExpire = onExpire;
    telegraph._onExpireCalled = false;

    telegraph.duration = duration;
    telegraph.maxDuration = duration;
    telegraph.life = duration;

    if (persistWithoutUnit) {
      telegraph.caster = null;
      telegraph.owner = null;
      telegraph.casterId = null;
      telegraph.ownerId = null;
    } else {
      if (!telegraph.caster && casterCandidate) telegraph.caster = casterCandidate;
      if (!telegraph.owner && casterCandidate) telegraph.owner = casterCandidate;
      if (telegraph.casterId === undefined || telegraph.casterId === null) telegraph.casterId = casterIdVal;
      if (telegraph.ownerId === undefined || telegraph.ownerId === null) telegraph.ownerId = casterIdVal;
    }
    if (!telegraph.target && targetCandidate) telegraph.target = targetCandidate;
    if (telegraph.targetId === undefined || telegraph.targetId === null) telegraph.targetId = targetIdVal;

    if (telegraph.followTarget) {
      let initialTracked = (telegraph.target && typeof telegraph.target === 'object') ? telegraph.target : null;
      if (!initialTracked && telegraph.targetId !== null && telegraph.targetId !== undefined && state) {
        const roster = Array.isArray(state.entities) ? state.entities : (Array.isArray(state.units) ? state.units : []);
        for (let i = 0; i < roster.length; i++) {
          const candidate = roster[i];
          if (candidate && resolveEntityId(candidate, state) === telegraph.targetId) {
            initialTracked = candidate;
            break;
          }
        }
      }
      if (initialTracked) {
        const initTargetX = extractEntityCoord(initialTracked, 'x');
        const initTargetY = extractEntityCoord(initialTracked, 'y');
        if (initTargetX !== null) {
          telegraph.x = initTargetX + telegraph.offsetX;
        }
        if (initTargetY !== null) {
          telegraph.y = initTargetY + telegraph.offsetY;
        }
      }
    }

    pushToStateCollection(state, 'telegraphs', telegraph);
    return telegraph;
  }

  /**
   * Instantiates and pushes floating ability banners into simulationState.abilityBanners (and simulationState.banners).
   * Supports polymorphic arguments: createBanner(simulationState, params) OR createBanner(params, undefined, fallbackState).
   *
   * @param {Object} simulationStateOrParams - Master battle state OR params object.
   * @param {Object} [params] - Ability banner configuration parameters if state was passed first.
   * @param {Object} [fallbackState] - Optional battle simulation context fallback.
   * @returns {Object|null} Created ability banner object instance or null.
   */
  function createBanner(simulationStateOrParams, params, fallbackState) {
    const unpacked = unpackPolymorphicStateAndParams(simulationStateOrParams, params, fallbackState, 'abilityBanners');
    if (!unpacked) return null;

    const state = unpacked.state;
    const p = unpacked.p;
    const caster = p.caster || p.unit || p.owner || null;
    const unitIcon = caster ? (caster.icon || (caster.unitData && caster.unitData.icon) || (caster.definition && caster.definition.icon) || '⚡') : '⚡';
    const radius = resolveCasterRadius(caster, 24, state);

    const hasExplicitPos = isFiniteNum(p.x) || isFiniteNum(p.y);
    const defaultX = isFiniteNum(p.x) ? p.x : ((caster && isFiniteNum(caster.x)) ? caster.x : 500);
    const defaultY = isFiniteNum(p.y) ? p.y : ((caster && isFiniteNum(caster.y)) ? (caster.y - radius - 30) : 100);

    const rawDuration = isFiniteNum(p.duration) ? p.duration : 1.5;
    const duration = Math.max(0.016, rawDuration);
    const banner = Object.assign({
      id: p.id || makeVfxId('banner'),
      x: defaultX,
      y: defaultY,
      hasExplicitPosition: p.hasExplicitPosition !== undefined ? Boolean(p.hasExplicitPosition) : hasExplicitPos,
      text: p.text || p.abilityName || p.name || 'ABILITY CAST',
      abilityName: p.abilityName || p.text || p.name || 'ABILITY CAST',
      icon: p.icon || unitIcon,
      alpha: isFiniteNum(p.alpha) ? p.alpha : 1.0,
      duration: duration,
      maxDuration: duration,
      life: duration,
      elapsed: 0,
      active: true,
      expired: false,
      unit: p.unit || p.caster || p.owner || null,
      caster: p.caster || p.unit || p.owner || null,
      unitId: p.unitId ?? p.casterId ?? p.ownerId ?? resolveEntityId(caster, state)
    }, p);

    if (!isFiniteNum(banner.x)) banner.x = defaultX;
    if (!isFiniteNum(banner.y)) banner.y = defaultY;
    banner.duration = duration;
    banner.maxDuration = duration;
    banner.life = duration;

    pushToStateCollection(state, 'abilityBanners', banner, 'banners', true);
    return banner;
  }

  /**
   * Pushes expanding circular or rectangular shockwave descriptors into state.shockwaves.
   *
   * @param {Object} state - Master battle simulation state.
   * @param {Object} [params={}] - Shockwave configuration descriptor.
   * @returns {Object|null} Created shockwave descriptor or null.
   */
  function spawnShockwave(state, params) {
    if (!state || typeof state !== 'object') return null;
    const p = params || {};

    const isRect = p.shape === 'rectangle' || p.type === 'rectangle';
    const rawDuration = isFiniteNum(p.duration)
      ? p.duration
      : (isFiniteNum(p.lifespan) ? p.lifespan : (isFiniteNum(p.maxLife) ? p.maxLife : 0.35));
    const safeDuration = Math.max(0.016, rawDuration);
    const alpha = isFiniteNum(p.alpha) ? p.alpha : 0.85;

    let shockwave;

    if (isRect) {
      const startWidth = isFiniteNum(p.width) ? p.width : 40;
      const maxWidth = isFiniteNum(p.maxWidth) ? p.maxWidth : (startWidth * 2.5);
      const startHeight = isFiniteNum(p.height) ? p.height : 16;
      const defaultExpandSpeed = Math.max(0, (maxWidth - startWidth) / safeDuration);
      const expandSpeed = isFiniteNum(p.expandSpeed)
        ? p.expandSpeed
        : (isFiniteNum(p.expansionSpeed) ? p.expansionSpeed : defaultExpandSpeed);

      shockwave = Object.assign({
        id: p.id || makeVfxId('shockwave'),
        active: true,
        expired: false,
        shape: 'rectangle',
        type: p.type || 'shockwave',
        x: isFiniteNum(p.x) ? p.x : 0,
        y: isFiniteNum(p.y) ? p.y : 0,
        width: startWidth,
        maxWidth: maxWidth,
        height: startHeight,
        maxHeight: isFiniteNum(p.maxHeight) ? p.maxHeight : startHeight,
        angle: isFiniteNum(p.angle) ? p.angle : 0,
        expandSpeed: expandSpeed,
        expansionSpeed: expandSpeed,
        color: p.color || '#f3d078',
        fillColor: p.fillColor || null,
        lineWidth: isFiniteNum(p.lineWidth) ? p.lineWidth : 2.5,
        alpha: alpha,
        maxAlpha: alpha,
        duration: safeDuration,
        maxLife: safeDuration,
        life: safeDuration,
        elapsed: 0
      }, p);

      shockwave.width = startWidth;
      shockwave.maxWidth = maxWidth;
      shockwave.height = startHeight;
      shockwave.expandSpeed = expandSpeed;
      shockwave.expansionSpeed = expandSpeed;
      shockwave.duration = safeDuration;
      shockwave.maxLife = safeDuration;
      shockwave.life = safeDuration;
    } else {
      const startRadius = isFiniteNum(p.radius) ? p.radius : 10;
      const maxRadius = isFiniteNum(p.maxRadius) ? p.maxRadius : 100;
      const defaultExpandSpeed = Math.max(0, (maxRadius - startRadius) / safeDuration);
      const expandSpeed = isFiniteNum(p.expandSpeed)
        ? p.expandSpeed
        : (isFiniteNum(p.expansionSpeed) ? p.expansionSpeed : defaultExpandSpeed);

      shockwave = Object.assign({
        id: p.id || makeVfxId('shockwave'),
        active: true,
        expired: false,
        shape: p.shape || 'circle',
        type: p.type || 'shockwave',
        x: isFiniteNum(p.x) ? p.x : 0,
        y: isFiniteNum(p.y) ? p.y : 0,
        radius: startRadius,
        maxRadius: maxRadius,
        expandSpeed: expandSpeed,
        expansionSpeed: expandSpeed,
        color: p.color || '#f3d078',
        lineWidth: isFiniteNum(p.lineWidth) ? p.lineWidth : 2.5,
        alpha: alpha,
        maxAlpha: alpha,
        duration: safeDuration,
        maxLife: safeDuration,
        life: safeDuration,
        elapsed: 0
      }, p);

      shockwave.radius = startRadius;
      shockwave.maxRadius = maxRadius;
      shockwave.expandSpeed = expandSpeed;
      shockwave.expansionSpeed = expandSpeed;
      shockwave.duration = safeDuration;
      shockwave.maxLife = safeDuration;
      shockwave.life = safeDuration;
    }

    pushToStateCollection(state, 'shockwaves', shockwave);
    return shockwave;
  }

  /**
   * Pushes laser, lightning, chain-link, or tether beam descriptors into state.beams.
   * Supports permanent beams (`isPermanent: true` / `duration === Infinity`).
   *
   * @param {Object} state - Master battle simulation state.
   * @param {Object} [params={}] - Beam configuration descriptor.
   * @returns {Object|null} Created beam descriptor or null.
   */
  function spawnBeam(state, params) {
    if (!state || typeof state !== 'object') return null;
    const p = params || {};

    const caster = p.caster || p.source || p.owner || null;
    const target = p.target || null;

    const startX = isFiniteNum(p.startX)
      ? p.startX
      : (isFiniteNum(p.fromX) ? p.fromX : ((caster && typeof caster.x === 'number') ? caster.x : 0));

    const startY = isFiniteNum(p.startY)
      ? p.startY
      : (isFiniteNum(p.fromY) ? p.fromY : ((caster && typeof caster.y === 'number') ? caster.y : 0));

    const endX = isFiniteNum(p.endX)
      ? p.endX
      : (isFiniteNum(p.toX) ? p.toX : ((target && typeof target.x === 'number') ? target.x : startX));

    const endY = isFiniteNum(p.endY)
      ? p.endY
      : (isFiniteNum(p.toY) ? p.toY : ((target && typeof target.y === 'number') ? target.y : startY));

    const isPermanent = Boolean(params && (params.isPermanent === true || params.duration === Infinity));
    const rawDuration = isFiniteNum(p.duration) ? p.duration : (isFiniteNum(p.life) ? p.life : 0.25);
    const duration = isPermanent ? Infinity : Math.max(0.016, rawDuration);
    const casterId = p.casterId ?? p.sourceId ?? p.ownerId ?? resolveEntityId(caster, state);
    const targetId = p.targetId ?? resolveEntityId(target, state);

    const beam = Object.assign({
      id: p.id || makeVfxId('beam'),
      active: true,
      expired: false,
      type: p.type || (p.isChain ? 'chain' : (p.isTether ? 'tether' : 'laser')),
      caster: caster,
      source: p.source || caster,
      owner: p.owner || caster,
      target: target,
      casterId: casterId,
      sourceId: casterId,
      ownerId: casterId,
      targetId: targetId,
      startX: startX,
      startY: startY,
      fromX: startX,
      fromY: startY,
      endX: endX,
      endY: endY,
      toX: endX,
      toY: endY,
      color: p.color || (p.isChain ? '#cbd5e1' : (p.isTether ? '#facc15' : '#38bdf8')),
      width: isFiniteNum(p.width) ? p.width : 4,
      alpha: isFiniteNum(p.alpha) ? p.alpha : 1.0,
      isChain: Boolean(p.isChain || p.type === 'chain'),
      isTether: Boolean(p.isTether || p.type === 'tether'),
      jitter: Boolean(p.jitter || p.type === 'lightning'),
      isPermanent: isPermanent,
      duration: duration,
      maxDuration: duration,
      life: duration,
      elapsed: 0
    }, p);

    beam.isPermanent = isPermanent;
    beam.duration = duration;
    beam.maxDuration = duration;
    beam.life = duration;

    pushToStateCollection(state, 'beams', beam);
    return beam;
  }

  /**
   * Pushes expanding tactical wave pulse descriptors into state.tacticalWaves (and state.waves).
   *
   * @param {Object} state - Master battle simulation state.
   * @param {Object} [params={}] - Tactical wave configuration descriptor.
   * @returns {Object|null} Created tactical wave descriptor or null.
   */
  function spawnTacticalWave(state, params) {
    if (!state || typeof state !== 'object') return null;
    const p = params || {};

    const startRadius = isFiniteNum(p.radius) ? p.radius : 15;
    const maxRadius = isFiniteNum(p.maxRadius) ? p.maxRadius : 120;
    const rawDuration = isFiniteNum(p.duration)
      ? p.duration
      : (isFiniteNum(p.lifespan) ? p.lifespan : (isFiniteNum(p.life) ? p.life : 0.6));
    const safeDuration = Math.max(0.016, rawDuration);
    const defaultExpandSpeed = Math.max(0, (maxRadius - startRadius) / safeDuration);
    const expandSpeed = isFiniteNum(p.expandSpeed)
      ? p.expandSpeed
      : (isFiniteNum(p.expansionSpeed) ? p.expansionSpeed : defaultExpandSpeed);

    const wave = Object.assign({
      id: p.id || makeVfxId('wave'),
      active: true,
      expired: false,
      x: isFiniteNum(p.x) ? p.x : 0,
      y: isFiniteNum(p.y) ? p.y : 0,
      radius: startRadius,
      maxRadius: maxRadius,
      expandSpeed: expandSpeed,
      expansionSpeed: expandSpeed,
      color: p.color || (p.symbol === '+' || p.shape === 'cross' ? '#22c55e' : '#f3d078'),
      symbol: p.symbol || null,
      shape: p.shape || 'circle',
      duration: safeDuration,
      maxLife: safeDuration,
      life: safeDuration,
      elapsed: 0
    }, p);

    wave.radius = startRadius;
    wave.maxRadius = maxRadius;
    wave.expandSpeed = expandSpeed;
    wave.expansionSpeed = expandSpeed;
    wave.duration = safeDuration;
    wave.maxLife = safeDuration;
    wave.life = safeDuration;

    pushToStateCollection(state, 'tacticalWaves', wave, 'waves', true);
    return wave;
  }

  /**
   * Pushes a generic visual particle node into state.particles.
   *
   * @param {Object} state - Master battle simulation state.
   * @param {Object} [params={}] - Particle configuration descriptor.
   * @returns {Object|null} Created particle node or null.
   */
  function spawnParticle(state, params) {
    if (!state || typeof state !== 'object') return null;
    const p = params || {};

    const rawLifespan = isFiniteNum(p.lifespan)
      ? p.lifespan
      : (isFiniteNum(p.maxLife) ? p.maxLife : (isFiniteNum(p.life) ? p.life : 0.5));
    const lifespan = Math.max(0.016, rawLifespan);
    const radius = isFiniteNum(p.radius) ? p.radius : (isFiniteNum(p.size) ? p.size : 4);

    const particle = Object.assign({
      id: p.id || makeVfxId('part'),
      active: true,
      type: p.type || 'particle',
      x: isFiniteNum(p.x) ? p.x : 0,
      y: isFiniteNum(p.y) ? p.y : 0,
      vx: isFiniteNum(p.vx) ? p.vx : 0,
      vy: isFiniteNum(p.vy) ? p.vy : 0,
      color: p.color || '#f3d078',
      radius: radius,
      size: radius,
      alpha: isFiniteNum(p.alpha) ? p.alpha : 1.0,
      lifespan: lifespan,
      elapsed: 0.0
    }, p);

    particle.lifespan = lifespan;

    pushToStateCollection(state, 'particles', particle);
    return particle;
  }

  /**
   * Pushes a ground scorch/crater/impact decal descriptor into state.decals.
   *
   * @param {Object} state - Master battle simulation state.
   * @param {Object} [params={}] - Decal configuration descriptor.
   * @returns {Object|null} Created decal descriptor or null.
   */
  function spawnDecal(state, params) {
    if (!state || typeof state !== 'object') return null;
    const p = params || {};

    const decal = Object.assign({
      id: p.id || makeVfxId('decal'),
      active: true,
      expired: false,
      x: isFiniteNum(p.x) ? p.x : 0,
      y: isFiniteNum(p.y) ? p.y : 0,
      radius: isFiniteNum(p.radius) ? p.radius : 18,
      rotation: isFiniteNum(p.rotation) ? p.rotation : (Math.random() * Math.PI * 2),
      alpha: isFiniteNum(p.alpha) ? p.alpha : 0.4,
      color: p.color || '#1e1b18'
    }, p);

    pushToStateCollection(state, 'decals', decal);
    return decal;
  }

  /**
   * Emits a trailing particle node into state.particles along a projectile's trajectory.
   *
   * @param {Object} state - Battle simulation state object.
   * @param {Object} proj - Active projectile object.
   * @param {number} [customX] - Optional explicit X coordinate override.
   * @param {number} [customY] - Optional explicit Y coordinate override.
   * @returns {Object|null} Created trail particle node or null.
   */
  function emitTrailParticle(state, proj, customX, customY) {
    if (!state || !proj) return null;

    let posX, posY;
    if (typeof customX === 'number' && typeof customY === 'number') {
      posX = customX;
      posY = customY;
    } else if (proj.renderX !== undefined && proj.renderY !== undefined) {
      posX = proj.renderX;
      posY = proj.renderY;
    } else {
      posX = proj.x;
      posY = proj.y - (proj.z || 0);
    }

    const angle = proj.angle !== undefined ? proj.angle : Math.atan2(proj.vy || 0, proj.vx || 0);
    const backAngle = angle + Math.PI + (Math.random() - 0.5) * 0.5;
    const driftSpeed = 15 + Math.random() * 25;
    const projRadius = proj.radius !== undefined ? proj.radius : 6;
    const particleRadius = Math.max(1, projRadius * (0.35 + Math.random() * 0.45));

    const particle = {
      id: 'part_' + Math.random().toString(36).substr(2, 9),
      active: true,
      type: 'trail',
      x: posX,
      y: posY,
      vx: Math.cos(backAngle) * driftSpeed,
      vy: Math.sin(backAngle) * driftSpeed,
      color: proj.trailColor || proj.particleColor || proj.color || '#ffffff',
      radius: particleRadius,
      size: particleRadius,
      alpha: 0.8,
      lifespan: 0.3,
      elapsed: 0.0
    };

    pushToStateCollection(state, 'particles', particle);
    return particle;
  }

  /**
   * Generates impact visual effects upon projectile impact:
   * 1. Spawns 8 to 15 radial burst particles into state.particles.
   * 2. Pushes an expanding impact shockwave ring into state.shockwaves.
   *
   * @param {Object} state - Battle simulation state object.
   * @param {Object} proj - Impacted projectile object.
   * @param {Object|null} [hitUnit] - Target unit entity if hit, or null.
   */
  function spawnImpactVisualEffects(state, proj, hitUnit) {
    if (!state || !proj) return;

    let impactX = proj.renderX !== undefined ? proj.renderX : proj.x;
    let impactY = proj.renderY !== undefined ? proj.renderY : (proj.y - (proj.z || 0));

    if (hitUnit && typeof hitUnit.x === 'number' && typeof hitUnit.y === 'number') {
      if (proj.renderX === undefined || proj.renderY === undefined) {
        impactX = hitUnit.x;
        impactY = hitUnit.y;
      }
    }

    const baseColor = proj.particleColor || proj.color || proj.trailColor || '#f59e0b';
    const projRadius = proj.radius !== undefined ? proj.radius : 6;

    const particleCount = Math.floor(Math.random() * 8) + 8;
    for (let i = 0; i < particleCount; i++) {
      const radAngle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 130;
      const particleRadius = Math.max(1.5, projRadius * (0.35 + Math.random() * 0.65));

      pushToStateCollection(state, 'particles', {
        id: 'impact_part_' + Math.random().toString(36).substr(2, 9),
        active: true,
        type: 'impact_burst',
        x: impactX,
        y: impactY,
        vx: Math.cos(radAngle) * speed,
        vy: Math.sin(radAngle) * speed,
        color: baseColor,
        radius: particleRadius,
        size: particleRadius,
        alpha: 1.0,
        lifespan: 0.35 + Math.random() * 0.25,
        elapsed: 0.0
      });
    }

    const expandSpeed = 160 + projRadius * 10;
    pushToStateCollection(state, 'shockwaves', {
      id: 'shockwave_' + Math.random().toString(36).substr(2, 9),
      active: true,
      expired: false,
      shape: 'circle',
      type: 'shockwave',
      x: impactX,
      y: impactY,
      radius: Math.max(4, projRadius * 0.6),
      maxRadius: Math.max(28, projRadius * 4.5),
      expandSpeed: expandSpeed,
      expansionSpeed: expandSpeed,
      color: baseColor,
      alpha: 0.95,
      maxAlpha: 0.95,
      lineWidth: 3,
      duration: 0.3,
      maxLife: 0.3,
      life: 0.3,
      lifespan: 0.3,
      elapsed: 0.0
    });
  }

  /* ==========================================================================
     SECTION 5: PARTICLE, LINGERING EFFECT & ROUND RESET LIFECYCLE UPDATES
     ========================================================================== */

  /**
   * Updates particle kinematics, progresses lifetime, and filters out expired particles in place.
   *
   * @param {Object} simulationData - Master simulation data object.
   * @param {number} [dt=0.016] - Delta time step in seconds.
   */
  function updateParticles(simulationData, dt) {
    if (!simulationData || !Array.isArray(simulationData.particles)) return;

    const deltaTime = (isFiniteNum(dt) && dt >= 0) ? dt : 0.016;
    const validParticles = [];

    for (let i = 0; i < simulationData.particles.length; i++) {
      const p = simulationData.particles[i];
      if (!p || p.active === false) continue;

      p.x += (p.vx || 0) * deltaTime;
      p.y += (p.vy || 0) * deltaTime;

      if (p.elapsed !== undefined) {
        p.elapsed += deltaTime;
      } else if (p.life !== undefined) {
        p.life -= deltaTime;
      } else {
        p.elapsed = deltaTime;
      }

      const rawMaxLife = p.lifespan || p.maxLife || 1.0;
      const maxLife = Math.max(0.016, rawMaxLife);
      const elapsed = p.elapsed !== undefined ? p.elapsed : (maxLife - (p.life || 0));
      const progress = Math.max(0, Math.min(1, elapsed / maxLife));
      const currentAlpha = (p.alpha !== undefined ? p.alpha : 1.0) * (1.0 - progress);

      if (progress < 1.0 && (p.life === undefined || p.life > 0) && currentAlpha > 0) {
        validParticles.push(p);
      } else {
        p.active = false;
      }
    }

    simulationData.particles.length = 0;
    for (let i = 0; i < validParticles.length; i++) {
      simulationData.particles.push(validParticles[i]);
    }
  }

  /**
   * Decrements timers and purges expired or orphaned telegraphs, abilityBanners, banners,
   * tacticalWaves, waves, shockwaves, beams, timed decals, and unit-bound floatingTexts.
   * Synchronizes primary and alias arrays in place. Excludes barricades.
   *
   * @param {Object} simulationData - Master simulation data object.
   * @param {number} [dt=0.016] - Delta time in seconds.
   */
  function purgeLingeringEffects(simulationData, dt) {
    if (!simulationData || typeof simulationData !== 'object') return;
    const deltaTime = (isFiniteNum(dt) && dt >= 0) ? dt : 0.016;

    const hasUnitRoster = Array.isArray(simulationData.entities) || Array.isArray(simulationData.units);
    const activeUnitIds = new Set();
    const unitById = new Map();

    const indexRosterUnits = (arr) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const u = arr[i];
        if (!u || typeof u !== 'object') continue;
        const uid = resolveEntityId(u, simulationData);
        const alive = isEntityAlive(u, simulationData);

        if (uid !== null && uid !== undefined) {
          unitById.set(uid, u);
          if (alive) activeUnitIds.add(uid);
        }
        if (u.instanceId !== null && u.instanceId !== undefined) {
          unitById.set(u.instanceId, u);
          if (alive) activeUnitIds.add(u.instanceId);
        }
        if (u.id !== null && u.id !== undefined) {
          unitById.set(u.id, u);
          if (alive) activeUnitIds.add(u.id);
        }
      }
    };

    indexRosterUnits(simulationData.entities);
    if (simulationData.units !== simulationData.entities) {
      indexRosterUnits(simulationData.units);
    }

    const isOwnerOrIdInactive = (ownerObj, ownerId) => {
      if (ownerObj && typeof ownerObj === 'object') {
        if (isEntityInactive(ownerObj, simulationData)) return true;
        const resolvedObjId = resolveEntityId(ownerObj, simulationData);
        if (resolvedObjId !== null && resolvedObjId !== undefined) {
          if (unitById.has(resolvedObjId) && isEntityInactive(unitById.get(resolvedObjId), simulationData)) {
            return true;
          }
          if (hasUnitRoster && !activeUnitIds.has(resolvedObjId)) {
            return true;
          }
        }
      }
      if (ownerId !== null && ownerId !== undefined) {
        if (unitById.has(ownerId) && isEntityInactive(unitById.get(ownerId), simulationData)) {
          return true;
        }
        if (hasUnitRoster && !activeUnitIds.has(ownerId)) {
          return true;
        }
      }
      return false;
    };

    const isEffectSourceInactive = (item) => {
      if (!item || typeof item !== 'object') return false;
      const refs = [item.caster, item.owner, item.source, item.unit];
      for (let i = 0; i < refs.length; i++) {
        const ref = refs[i];
        if (ref && typeof ref === 'object' && isOwnerOrIdInactive(ref, null)) {
          return true;
        }
      }
      const ids = [item.casterId, item.ownerId, item.sourceId, item.unitId];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (id !== null && id !== undefined && isOwnerOrIdInactive(null, id)) {
          return true;
        }
      }
      return false;
    };

    const advanceEffectTimers = (item, applyFade) => {
      if (!item || typeof item !== 'object') return false;
      if (item.expired === true || item.isDead === true || item.active === false) {
        return expireEffect(item);
      }
      if (typeof item.alpha === 'number' && item.alpha <= 0) {
        return expireEffect(item);
      }

      if (typeof item.duration === 'number') item.duration -= deltaTime;
      if (typeof item.life === 'number') item.life -= deltaTime;
      if (typeof item.lifespan === 'number') item.lifespan -= deltaTime;
      if (typeof item.elapsed === 'number') item.elapsed += deltaTime;
      if (applyFade && isFiniteNum(item.fadeSpeed) && typeof item.alpha === 'number') {
        item.alpha -= item.fadeSpeed * deltaTime;
      }

      if (typeof item.duration === 'number' && item.duration <= 0) return expireEffect(item);
      if (typeof item.life === 'number' && item.life <= 0) return expireEffect(item);
      if (typeof item.lifespan === 'number' && item.lifespan <= 0) return expireEffect(item);
      if (typeof item.alpha === 'number' && item.alpha <= 0) return expireEffect(item);
      if (typeof item.maxDuration === 'number' && typeof item.elapsed === 'number' && item.elapsed >= item.maxDuration) {
        return expireEffect(item);
      }
      return true;
    };

    const filterCollectionInPlace = (arr, predicateFn) => {
      if (!Array.isArray(arr)) return;
      const surviving = [];
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (item && predicateFn(item)) {
          surviving.push(item);
        }
      }
      arr.length = 0;
      for (let i = 0; i < surviving.length; i++) {
        arr.push(surviving[i]);
      }
    };

    const syncAliasPairInPlace = (primaryKey, aliasKey, predicateFn) => {
      const primaryArr = Array.isArray(simulationData[primaryKey]) ? simulationData[primaryKey] : null;
      const aliasArr = Array.isArray(simulationData[aliasKey]) ? simulationData[aliasKey] : null;
      if (!primaryArr && !aliasArr) return;

      const uniqueItems = [];
      const seen = new Set();

      if (primaryArr) {
        for (let i = 0; i < primaryArr.length; i++) {
          const item = primaryArr[i];
          if (item && !seen.has(item)) {
            seen.add(item);
            uniqueItems.push(item);
          }
        }
      }
      if (aliasArr && aliasArr !== primaryArr) {
        for (let i = 0; i < aliasArr.length; i++) {
          const item = aliasArr[i];
          if (item && !seen.has(item)) {
            seen.add(item);
            uniqueItems.push(item);
          }
        }
      }

      const surviving = [];
      for (let i = 0; i < uniqueItems.length; i++) {
        const item = uniqueItems[i];
        if (predicateFn(item)) {
          surviving.push(item);
        }
      }

      if (primaryArr) {
        primaryArr.length = 0;
        for (let i = 0; i < surviving.length; i++) {
          primaryArr.push(surviving[i]);
        }
      }
      if (aliasArr && aliasArr !== primaryArr) {
        aliasArr.length = 0;
        for (let i = 0; i < surviving.length; i++) {
          aliasArr.push(surviving[i]);
        }
      }
    };

    const expiredTelegraphsToNotify = [];
    filterCollectionInPlace(simulationData.telegraphs, t => {
      if (!t || typeof t !== 'object') return false;
      const wasAlreadyInactive = (
        t.expired === true ||
        t.isDead === true ||
        t.active === false ||
        (typeof t.alpha === 'number' && t.alpha <= 0)
      );
      if (wasAlreadyInactive) {
        return expireEffect(t);
      }

      const hasBoundTarget = (t.target && typeof t.target === 'object') || (t.targetId !== null && t.targetId !== undefined);
      if (hasBoundTarget && isOwnerOrIdInactive(t.target, t.targetId)) {
        t.expired = true;
        t.active = false;
        t.isDead = true;
        return false;
      }

      if (t.followTarget === true) {
        let tracked = null;
        if (t.target && typeof t.target === 'object') {
          if (isFiniteNum(t.target.x) || (t.target.position && isFiniteNum(t.target.position.x))) {
            tracked = t.target;
          } else if (t.target.unit && typeof t.target.unit === 'object' && !Array.isArray(t.target.unit)) {
            tracked = t.target.unit;
          } else {
            tracked = t.target;
          }
        } else if (t.targetId !== null && t.targetId !== undefined && unitById.has(t.targetId)) {
          tracked = unitById.get(t.targetId);
        }

        if (tracked && isEntityAlive(tracked, simulationData)) {
          const targetX = (typeof tracked.x === 'number' && Number.isFinite(tracked.x))
            ? tracked.x
            : (tracked.position && typeof tracked.position.x === 'number' && Number.isFinite(tracked.position.x) ? tracked.position.x : t.x);
          const targetY = (typeof tracked.y === 'number' && Number.isFinite(tracked.y))
            ? tracked.y
            : (tracked.position && typeof tracked.position.y === 'number' && Number.isFinite(tracked.position.y) ? tracked.position.y : t.y);
          t.x = targetX + (t.offsetX || 0);
          t.y = targetY + (t.offsetY || 0);
        }
      }

      const isPermanentTelegraph = Boolean(t.isPermanent === true || t.duration === Infinity);
      if (isPermanentTelegraph) {
        t.isPermanent = true;
        t.elapsed = (t.elapsed || 0) + deltaTime;
        t.duration = Infinity;
        t.maxDuration = Infinity;
        t.life = Infinity;
        if (!hasBoundTarget && t.persistWithoutUnit !== true && isEffectSourceInactive(t)) {
          return expireEffect(t);
        }
        return !t.expired && !t.isDead && t.active !== false;
      }

      if (!advanceEffectTimers(t, true)) {
        const expiredByTimer = (
          (typeof t.duration === 'number' && t.duration <= 0) ||
          (typeof t.life === 'number' && t.life <= 0) ||
          (typeof t.lifespan === 'number' && t.lifespan <= 0) ||
          (typeof t.maxDuration === 'number' && typeof t.elapsed === 'number' && t.elapsed >= t.maxDuration)
        );
        if (expiredByTimer && typeof t.onExpire === 'function' && !t._onExpireCalled) {
          expiredTelegraphsToNotify.push(t);
        }
        return false;
      }
      if (t.persistWithoutUnit !== true && isEffectSourceInactive(t)) {
        return expireEffect(t);
      }
      return true;
    });

    for (let i = 0; i < expiredTelegraphsToNotify.length; i++) {
      const t = expiredTelegraphsToNotify[i];
      if (t && typeof t.onExpire === 'function' && !t._onExpireCalled) {
        t._onExpireCalled = true;
        try {
          t.onExpire(t, simulationData);
        } catch (err) {
          // Isolate callback errors so they cannot break the VFX update loop
        }
      }
    }

    syncAliasPairInPlace('abilityBanners', 'banners', b => {
      if (!advanceEffectTimers(b, true)) return false;
      if (isEffectSourceInactive(b)) return expireEffect(b);
      return true;
    });

    syncAliasPairInPlace('tacticalWaves', 'waves', wave => {
      if (!wave || typeof wave !== 'object') return false;
      if (wave.expired === true || wave.isDead === true || wave.active === false) {
        return expireEffect(wave);
      }
      if (typeof wave.radius === 'number' && typeof wave.maxRadius === 'number' && wave.radius >= wave.maxRadius) {
        return expireEffect(wave);
      }
      const speed = isFiniteNum(wave.expandSpeed) ? wave.expandSpeed : (isFiniteNum(wave.expansionSpeed) ? wave.expansionSpeed : 0);
      if (speed && typeof wave.radius === 'number') wave.radius += speed * deltaTime;
      if (!advanceEffectTimers(wave, true)) return false;
      if (typeof wave.radius === 'number' && typeof wave.maxRadius === 'number' && wave.radius >= wave.maxRadius) {
        return expireEffect(wave);
      }
      return true;
    });

    filterCollectionInPlace(simulationData.shockwaves, sw => {
      if (!sw || typeof sw !== 'object') return false;
      if (sw.expired === true || sw.isDead === true || sw.active === false) {
        return expireEffect(sw);
      }
      const isRect = sw.shape === 'rectangle' || sw.type === 'rectangle';
      if (isRect) {
        if (typeof sw.width === 'number' && typeof sw.maxWidth === 'number' && sw.width >= sw.maxWidth) {
          return expireEffect(sw);
        }
      } else {
        if (typeof sw.radius === 'number' && typeof sw.maxRadius === 'number' && sw.radius >= sw.maxRadius) {
          return expireEffect(sw);
        }
      }

      const speed = isFiniteNum(sw.expandSpeed) ? sw.expandSpeed : (isFiniteNum(sw.expansionSpeed) ? sw.expansionSpeed : 0);
      if (isRect) {
        if (speed && typeof sw.width === 'number') sw.width += speed * deltaTime;
      } else {
        if (speed && typeof sw.radius === 'number') sw.radius += speed * deltaTime;
      }

      if (!advanceEffectTimers(sw, true)) return false;

      if (isRect) {
        if (typeof sw.width === 'number' && typeof sw.maxWidth === 'number' && sw.width >= sw.maxWidth) {
          return expireEffect(sw);
        }
      } else {
        if (typeof sw.radius === 'number' && typeof sw.maxRadius === 'number' && sw.radius >= sw.maxRadius) {
          return expireEffect(sw);
        }
      }
      return true;
    });

    filterCollectionInPlace(simulationData.beams, beam => {
      if (!beam || typeof beam !== 'object') return false;
      if (beam.expired === true || beam.isDead === true || beam.active === false) {
        return expireEffect(beam);
      }
      if (typeof beam.alpha === 'number' && beam.alpha <= 0) {
        return expireEffect(beam);
      }

      const isPermanentBeam = Boolean(beam.isPermanent === true || beam.duration === Infinity);
      if (isPermanentBeam) {
        beam.isPermanent = true;
        beam.elapsed = (beam.elapsed || 0) + deltaTime;
        beam.duration = Infinity;
        beam.maxDuration = Infinity;
        beam.life = Infinity;
      } else if (!advanceEffectTimers(beam, true)) {
        return false;
      }

      if (isEffectSourceInactive(beam)) return expireEffect(beam);
      if (beam.target && isOwnerOrIdInactive(beam.target, null)) return expireEffect(beam);
      if (beam.targetId !== null && beam.targetId !== undefined && isOwnerOrIdInactive(null, beam.targetId)) {
        return expireEffect(beam);
      }
      return true;
    });

    filterCollectionInPlace(simulationData.decals, d => advanceEffectTimers(d, true));

    filterCollectionInPlace(simulationData.floatingTexts, t => {
      if (t.unit && isOwnerOrIdInactive(t.unit, null)) {
        if (t._pooled) releaseTextNode(t);
        return false;
      }
      if (t.target && isOwnerOrIdInactive(t.target, null)) {
        if (t._pooled) releaseTextNode(t);
        return false;
      }
      if (t.unitId !== null && t.unitId !== undefined && isOwnerOrIdInactive(null, t.unitId)) {
        if (t._pooled) releaseTextNode(t);
        return false;
      }
      if (t.targetId !== null && t.targetId !== undefined && isOwnerOrIdInactive(null, t.targetId)) {
        if (t._pooled) releaseTextNode(t);
        return false;
      }
      return true;
    });
  }

  /**
   * Resets the 128-node floating text pool and empties all transient VFX, laneWaves, and weathers
   * arrays in place on `simulationData` between battle rounds without invoking `onExpire` callbacks.
   * Never clears or modifies `simulationData.barricades`.
   *
   * @param {Object} [simulationData] - Optional master simulation state object.
   */
  function clearAllVFX(simulationData) {
    if (this && typeof this.resetPool === 'function') {
      this.resetPool();
    } else {
      resetPool();
    }

    if (!simulationData || typeof simulationData !== 'object') return;

    const transientKeys = [
      'telegraphs',
      'abilityBanners',
      'banners',
      'shockwaves',
      'beams',
      'tacticalWaves',
      'waves',
      'particles',
      'decals',
      'floatingTexts'
    ];

    for (let i = 0; i < transientKeys.length; i++) {
      const key = transientKeys[i];
      const arr = simulationData[key];
      if (Array.isArray(arr)) {
        for (let j = 0; j < arr.length; j++) {
          const item = arr[j];
          if (item && typeof item === 'object') {
            if (item._pooled) {
              releaseTextNode(item);
            } else {
              item.expired = true;
              item.active = false;
              if (key === 'telegraphs') {
                item.isDead = true;
              }
            }
          }
        }
        try {
          arr.length = 0;
        } catch (e) {
          // Ignore read-only/frozen array length errors
        }
      }
    }

    if (simulationData && Array.isArray(simulationData.laneWaves)) {
      for (let i = 0; i < simulationData.laneWaves.length; i++) {
        const item = simulationData.laneWaves[i];
        if (item && typeof item === 'object') {
          item.expired = true;
          item.active = false;
          item.isDead = true;
        }
      }
      try {
        simulationData.laneWaves.length = 0;
      } catch (e) {
        // Ignore read-only/frozen array length errors
      }
    }

    if (simulationData && Array.isArray(simulationData.weathers)) {
      for (let i = 0; i < simulationData.weathers.length; i++) {
        const w = simulationData.weathers[i];
        if (w && typeof w === 'object') {
          w.expired = true;
          w.active = false;
          w.isDead = true;
        }
      }
      try {
        simulationData.weathers.length = 0;
      } catch (e) {
        // Ignore read-only/frozen array length errors
      }
    }
  }

  /**
   * Master frame lifecycle update entry point for the VFX subsystem.
   * Runs purgeLingeringEffects, updateFloatingTexts, and updateParticles in sequence.
   *
   * @param {Object} simulationData - Master simulation state object.
   * @param {number} [dt=0.016] - Frame delta time in seconds.
   */
  function updateVFX(simulationData, dt) {
    if (!simulationData) return;
    const deltaTime = (isFiniteNum(dt) && dt >= 0) ? dt : 0.016;

    purgeLingeringEffects(simulationData, deltaTime);
    updateFloatingTexts(simulationData, deltaTime);
    updateParticles(simulationData, deltaTime);
  }

  /* ==========================================================================
     SECTION 6: PUBLIC API EXPORTS
     ========================================================================== */

  return {
    POOL_SIZE: POOL_SIZE,
    init: function () {},

    // Frame Lifecycle Entry Point, Updaters & Round Reset
    updateVFX: updateVFX,
    purgeLingeringEffects: purgeLingeringEffects,
    updateFloatingTexts: updateFloatingTexts,
    updateParticles: updateParticles,
    clearAllVFX: clearAllVFX,
    reset: clearAllVFX,

    // Floating Text Pool & Spawner
    acquireTextNode: acquireTextNode,
    releaseTextNode: releaseTextNode,
    getTextPool: getTextPool,
    resetPool: resetPool,
    spawnFloatingText: spawnFloatingText,

    // VFX Factory Methods
    createTelegraph: createTelegraph,
    createBanner: createBanner,
    spawnShockwave: spawnShockwave,
    spawnBeam: spawnBeam,
    spawnTacticalWave: spawnTacticalWave,
    spawnParticle: spawnParticle,
    spawnDecal: spawnDecal,
    emitTrailParticle: emitTrailParticle,
    spawnImpactVisualEffects: spawnImpactVisualEffects
  };
}));