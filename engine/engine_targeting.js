/**
 * engine_targeting.js - Combat Target Acquisition, Filtering & Threat Scanning Engine
 *
 * Sole authority for:
 * - Targetability evaluation (vitality, exiled/suspended/hidden state, visual-effect-only state, team affiliation, stealth, untargetable, invulnerable exclusion)
 * - Lane-locked enemy target acquisition with Taunt priority and Target Hysteresis
 * - Projectile homing and ricochet target selection within assigned lanes
 * - Bodyguard minion threat scanning against enemies targeting a master unit
 * - Clearing stale, exiled/suspended, visual-effect-only, or stealthed target lock references without mutating HP, coordinates, or cooldowns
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

  if (globalScope) { globalScope.EngineTargeting = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineTargeting = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineTargeting = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineTargeting = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineTargeting = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PRIVATE CONSTANTS & CONSOLIDATED INTERNAL HELPERS
     ========================================================================== */

  const DEFAULT_HYSTERESIS_THRESHOLD = 30;
  const DEFAULT_RICOCHET_RADIUS = 200;
  const TARGET_REF_KEYS = ['target', 'currentTarget', 'activeTarget'];
  const STEALTH_PROPS = ['isStealthed', 'stealth'];
  const STEALTH_STATUS_IDS = ['stealth', 'ghostly_form_stealth'];
  const STEALTH_STATUS_TAGS = ['stealth'];
  const UNTARGETABLE_PROPS = ['isUntargetable', 'untargetable'];
  const UNTARGETABLE_STATUS_IDS = ['untargetable'];
  const UNTARGETABLE_STATUS_TAGS = ['untargetable'];
  const INVULNERABLE_PROPS = ['isInvulnerable', 'invulnerable'];
  const INVULNERABLE_STATUS_IDS = ['invulnerable', 'divine_shield'];
  const INVULNERABLE_STATUS_TAGS = ['invulnerable'];
  const TAUNT_PROPS = ['isTaunting', 'isTaunt'];
  const TAUNT_STATUS_IDS = ['taunt'];
  const TAUNT_STATUS_TAGS = ['taunt'];

  /**
   * Resolves a peer engine subsystem from global scopes or CommonJS require fallback.
   *
   * @param {string} engineName - Subsystem identifier ('EngineUnit' | 'EngineArena').
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveSubsystem(engineName) {
    if (typeof globalThis !== 'undefined' && globalThis[engineName]) return globalThis[engineName];
    if (typeof window !== 'undefined' && window[engineName]) return window[engineName];
    if (typeof self !== 'undefined' && self[engineName]) return self[engineName];
    if (typeof global !== 'undefined' && global[engineName]) return global[engineName];
    if (typeof require === 'function') {
      try {
        if (engineName === 'EngineUnit') return require('./engine_unit.js');
        if (engineName === 'EngineArena') return require('./engine_arena.js');
      } catch (_err) {
        return null;
      }
    }
    return null;
  }

  /**
   * Unwraps `{ unit: { ... } }` structural wrappers, delegating to `EngineUnit.unwrapUnit`.
   *
   * @param {*} obj - Candidate entity or wrapper object.
   * @returns {*} Unwrapped unit object or original input.
   */
  function unwrapUnit(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const engineUnit = resolveSubsystem('EngineUnit');
    let current = (engineUnit && typeof engineUnit.unwrapUnit === 'function')
      ? engineUnit.unwrapUnit(obj)
      : obj;

    let depth = 0;
    while (
      current &&
      typeof current === 'object' &&
      current.unit &&
      typeof current.unit === 'object' &&
      !Array.isArray(current.unit) &&
      current.unit !== current &&
      depth < 4
    ) {
      current = current.unit;
      depth++;
    }
    return current;
  }

  /**
   * Evaluates whether a unit (or its wrapped `.unit`) is exiled, suspended, or hidden
   * (e.g., Temporal Exile), rendering it completely untargetable by all teams.
   *
   * @param {*} unit - Candidate unit entity or wrapper object.
   * @returns {boolean} True if unit has `isExiled === true`, `isSuspended === true`, or `isHidden === true`.
   */
  function isExiledOrSuspended(unit) {
    if (!unit || typeof unit !== 'object') return false;

    let current = unit;
    let depth = 0;
    while (current && typeof current === 'object' && depth <= 4) {
      if (current.isExiled === true || current.isSuspended === true || current.isHidden === true) {
        return true;
      }
      if (current.unit && typeof current.unit === 'object' && !Array.isArray(current.unit) && current.unit !== current) {
        current = current.unit;
        depth++;
      } else {
        break;
      }
    }

    const unwrapped = unwrapUnit(unit);
    if (
      unwrapped &&
      typeof unwrapped === 'object' &&
      (unwrapped.isExiled === true || unwrapped.isSuspended === true || unwrapped.isHidden === true)
    ) {
      return true;
    }

    return false;
  }

  /**
   * Evaluates whether an entity (inspecting `entity`, `entity.main_stats`, `entity.stats`,
   * and unwrapped `entity.unit` wrappers) is flagged as a pure visual-effect-only model
   * (`isVisualEffectOnly === true` or `isUnaffectedByEffects === true`), rendering it
   * untargetable by ALL teams (both opposing and allied).
   *
   * @param {*} entity - Candidate unit entity or wrapper object.
   * @returns {boolean} True if entity is visual-effect-only or unaffected by effects.
   */
  function isVisualEffectOnlyUnit(entity) {
    if (!entity || typeof entity !== 'object') return false;

    const hasVisualOnlyFlag = function (obj) {
      if (!obj || typeof obj !== 'object') return false;
      if (obj.isVisualEffectOnly === true || obj.isUnaffectedByEffects === true) {
        return true;
      }
      if (
        obj.main_stats &&
        typeof obj.main_stats === 'object' &&
        (obj.main_stats.isVisualEffectOnly === true || obj.main_stats.isUnaffectedByEffects === true)
      ) {
        return true;
      }
      if (
        obj.stats &&
        typeof obj.stats === 'object' &&
        (obj.stats.isVisualEffectOnly === true || obj.stats.isUnaffectedByEffects === true)
      ) {
        return true;
      }
      return false;
    };

    let current = entity;
    let depth = 0;
    while (current && typeof current === 'object' && depth <= 4) {
      if (hasVisualOnlyFlag(current)) {
        return true;
      }
      if (current.unit && typeof current.unit === 'object' && !Array.isArray(current.unit) && current.unit !== current) {
        current = current.unit;
        depth++;
      } else {
        break;
      }
    }

    const unwrapped = unwrapUnit(entity);
    if (unwrapped && unwrapped !== entity && hasVisualOnlyFlag(unwrapped)) {
      return true;
    }

    return false;
  }

  /**
   * Resolves `instanceId` or `id` across root and wrapped `obj.unit`, delegating to `EngineUnit.getUnitId`.
   *
   * @param {*} obj - Unit entity, wrapper object, or primitive ID.
   * @returns {string|number|null} Resolved identifier or null.
   */
  function getUnitId(obj) {
    const engineUnit = resolveSubsystem('EngineUnit');
    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      const delegated = engineUnit.getUnitId(obj);
      if (delegated !== null && delegated !== undefined) return delegated;
    }
    if (obj === null || obj === undefined) return null;
    if (typeof obj === 'string' || typeof obj === 'number') return obj;
    if (typeof obj !== 'object') return null;
    const inner = unwrapUnit(obj);
    return obj.instanceId ?? obj.id ?? (inner && inner !== obj ? (inner.instanceId ?? inner.id ?? null) : null);
  }

  /**
   * Collects all known identifier keys (`id`, `instanceId`, `_projUid`, and canonical `getUnitId`)
   * across a unit and its wrapped `.unit`.
   *
   * @param {Object} unit - Unit entity reference.
   * @returns {Array<string|number>} List of non-null identifier values.
   */
  function collectEntityIds(unit) {
    const ids = [];
    if (!unit || typeof unit !== 'object') return ids;

    const canonicalId = getUnitId(unit);
    if (canonicalId !== null && canonicalId !== undefined) ids.push(canonicalId);

    const inner = unwrapUnit(unit);
    const targets = (inner && inner !== unit && typeof inner === 'object') ? [unit, inner] : [unit];
    for (let t = 0; t < targets.length; t++) {
      const obj = targets[t];
      if (obj.id !== undefined && obj.id !== null) ids.push(obj.id);
      if (obj.instanceId !== undefined && obj.instanceId !== null) ids.push(obj.instanceId);
      if (obj._projUid !== undefined && obj._projUid !== null) ids.push(obj._projUid);
    }
    return ids;
  }

  /**
   * Extracts an entity array from either a direct array or a simulation state container.
   *
   * @param {Object|Array<Object>} stateOrEntities - State object or entity array.
   * @returns {Array<Object>} Extracted entity list.
   */
  function extractEntityList(stateOrEntities) {
    if (Array.isArray(stateOrEntities)) return stateOrEntities;
    if (stateOrEntities && typeof stateOrEntities === 'object') {
      return Array.isArray(stateOrEntities.entities)
        ? stateOrEntities.entities
        : (Array.isArray(stateOrEntities.units) ? stateOrEntities.units : []);
    }
    return [];
  }

  /**
   * Builds a unified `Set` of string-normalized excluded entity IDs from array, Set,
   * or primitive ID inputs and optional extra ID lists.
   *
   * @param {Array<string|number>|Set<string|number>|string|number} [primaryIds] - Primary excluded IDs.
   * @param {Array<string|number>|Set<string|number>} [extraIds] - Secondary excluded IDs (e.g. `_hitUnitIds`).
   * @returns {Set<string>} Combined set of string-normalized non-null excluded IDs.
   */
  function buildExcludedIdSet(primaryIds, extraIds) {
    const excluded = new Set();
    const addCollection = function (items) {
      if (items === undefined || items === null) return;
      if (typeof items === 'string' || typeof items === 'number') {
        excluded.add(String(items));
        return;
      }
      if (items instanceof Set) {
        items.forEach(function (val) {
          if (val !== undefined && val !== null) excluded.add(String(val));
        });
      } else if (Array.isArray(items)) {
        for (let i = 0; i < items.length; i++) {
          if (items[i] !== undefined && items[i] !== null) excluded.add(String(items[i]));
        }
      }
    };
    addCollection(primaryIds);
    addCollection(extraIds);
    return excluded;
  }

  /**
   * Checks whether any identifier on `unit` (normalized as a string) is present in `excludedSet`.
   *
   * @param {Object} unit - Candidate unit entity.
   * @param {Set<string>} excludedSet - Set of string-normalized excluded entity IDs.
   * @returns {boolean} True if unit is excluded.
   */
  function isEntityExcluded(unit, excludedSet) {
    if (!excludedSet || excludedSet.size === 0) return false;
    const ids = collectEntityIds(unit);
    for (let i = 0; i < ids.length; i++) {
      if (excludedSet.has(String(ids[i]))) return true;
    }
    return false;
  }

  /**
   * Evaluates whether a unit is alive using `EngineUnit.isUnitAlive` when available,
   * falling back to `isDead`, `despawned`, `breached`, `hasReachedZone`, and `health_current <= 0`.
   *
   * @param {Object} unit - Candidate unit entity.
   * @returns {boolean} True if unit is alive and active.
   */
  function checkUnitAlive(unit) {
    if (!unit || typeof unit !== 'object') return false;

    const inner = unwrapUnit(unit);
    if (!inner || typeof inner !== 'object') return false;

    const engineUnit = resolveSubsystem('EngineUnit');
    if (engineUnit && typeof engineUnit.isUnitAlive === 'function') {
      if (!engineUnit.isUnitAlive(unit)) return false;
      if (inner !== unit && !engineUnit.isUnitAlive(inner)) return false;
      return true;
    }

    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone ||
        (inner !== unit && (inner.isDead || inner.despawned || inner.breached || inner.hasReachedZone))) {
      return false;
    }

    const health = unit.main_stats?.health_current ??
      unit.health_current ??
      (inner !== unit ? (inner.main_stats?.health_current ?? inner.health_current) : undefined);

    return typeof health !== 'number' || (Number.isFinite(health) && health > 0);
  }

  /**
   * Fallback raw team normalizer matching `EngineArena.normalizeTeam`.
   *
   * @param {*} raw - Raw team string.
   * @returns {string} Canonical normalized team string.
   */
  function normalizeRawTeamFallback(raw) {
    if (raw === undefined || raw === null) return '';
    const trimmed = String(raw).trim().toLowerCase();
    if (!trimmed) return '';
    if (trimmed === 'user' || trimmed === 'player') return 'user';
    if (trimmed === 'enemy' || trimmed === 'ai') return 'enemy';
    return trimmed;
  }

  /**
   * Resolves and normalizes a team string or entity team strictly via
   * `EngineArena.getNormalizedTeam` and `EngineArena.normalizeTeam`.
   *
   * @param {*} rawTeamOrEntity - Raw team string or entity object.
   * @returns {string} Canonical normalized team identifier.
   */
  function resolveTeam(rawTeamOrEntity) {
    if (rawTeamOrEntity === undefined || rawTeamOrEntity === null) return '';

    const engineArena = resolveSubsystem('EngineArena');
    const isObj = typeof rawTeamOrEntity === 'object';
    const inner = isObj ? unwrapUnit(rawTeamOrEntity) : null;

    if (engineArena) {
      if (isObj && typeof engineArena.getNormalizedTeam === 'function') {
        const team = engineArena.getNormalizedTeam(rawTeamOrEntity);
        if (team) return team;
        if (inner && inner !== rawTeamOrEntity && typeof inner === 'object') {
          const innerTeam = engineArena.getNormalizedTeam(inner);
          if (innerTeam) return innerTeam;
        }
        if (rawTeamOrEntity.source && typeof rawTeamOrEntity.source === 'object') {
          const sourceTeam = engineArena.getNormalizedTeam(rawTeamOrEntity.source);
          if (sourceTeam) return sourceTeam;
        }
        return '';
      }
      if (!isObj && typeof engineArena.normalizeTeam === 'function') {
        return engineArena.normalizeTeam(rawTeamOrEntity);
      }
    }

    if (!isObj) {
      return normalizeRawTeamFallback(rawTeamOrEntity);
    }

    const raw = rawTeamOrEntity.team ||
      rawTeamOrEntity.side ||
      (inner && inner !== rawTeamOrEntity ? (inner.team || inner.side) : '') ||
      (rawTeamOrEntity.source && typeof rawTeamOrEntity.source === 'object'
        ? (rawTeamOrEntity.source.team || rawTeamOrEntity.source.side)
        : '') ||
      '';
    return normalizeRawTeamFallback(raw);
  }

  /**
   * Extracts and normalizes a lane string for inline fallback when `EngineArena` is unavailable.
   *
   * @param {string|Object} laneOrEntity - Lane identifier or entity.
   * @returns {string} Normalized lane ('left' | 'right' | '').
   */
  function extractNormalizedLaneFallback(laneOrEntity) {
    if (laneOrEntity === undefined || laneOrEntity === null) return '';
    let raw = '';
    if (typeof laneOrEntity === 'string' || typeof laneOrEntity === 'number') {
      raw = String(laneOrEntity);
    } else if (typeof laneOrEntity === 'object') {
      const inner = unwrapUnit(laneOrEntity);
      raw = laneOrEntity.lane ||
        (typeof laneOrEntity.position === 'string' ? laneOrEntity.position : '') ||
        (inner && inner !== laneOrEntity
          ? (inner.lane || (typeof inner.position === 'string' ? inner.position : ''))
          : '') ||
        '';
    }
    const norm = String(raw).trim().toLowerCase();
    if (!norm) return '';
    if (norm.includes('left') || norm === '1') return 'left';
    if (norm.includes('right') || norm === '2') return 'right';
    return norm;
  }

  /**
   * Delegates lane comparison strictly to `EngineArena.isSameLane`.
   *
   * @param {string|Object} laneA - First lane identifier or entity.
   * @param {string|Object} laneB - Second lane identifier or entity.
   * @returns {boolean} True if both belong to the same lane or either is unspecified.
   */
  function checkSameLane(laneA, laneB) {
    const engineArena = resolveSubsystem('EngineArena');
    if (engineArena && typeof engineArena.isSameLane === 'function') {
      return Boolean(engineArena.isSameLane(laneA, laneB));
    }
    const normA = extractNormalizedLaneFallback(laneA);
    const normB = extractNormalizedLaneFallback(laneB);
    if (!normA || !normB) return true;
    return normA === normB;
  }

  /**
   * Verifies that an entity or wrapper exposes finite `(x, y)` coordinates.
   *
   * @param {Object} obj - Entity or point holder.
   * @returns {boolean} True if valid coordinates exist.
   */
  function hasCoordinates(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (typeof obj.x === 'number' && Number.isFinite(obj.x) && typeof obj.y === 'number' && Number.isFinite(obj.y)) {
      return true;
    }
    if (obj.position && typeof obj.position === 'object' &&
        typeof obj.position.x === 'number' && Number.isFinite(obj.position.x) &&
        typeof obj.position.y === 'number' && Number.isFinite(obj.position.y)) {
      return true;
    }
    const inner = unwrapUnit(obj);
    return Boolean(inner && inner !== obj && hasCoordinates(inner));
  }

  /**
   * Delegates Euclidean distance calculation strictly to `EngineArena.getDistance`.
   *
   * @param {Object} a - First entity with `(x, y)`.
   * @param {Object} b - Second entity with `(x, y)`.
   * @returns {number} Euclidean distance in virtual pixels.
   */
  function computeDistance(a, b) {
    const engineArena = resolveSubsystem('EngineArena');
    if (engineArena && typeof engineArena.getDistance === 'function') {
      return engineArena.getDistance(a, b);
    }
    if (!hasCoordinates(a) || !hasCoordinates(b)) return Infinity;
    const pA = (a.position && typeof a.position === 'object') ? a.position : (unwrapUnit(a) || a);
    const pB = (b.position && typeof b.position === 'object') ? b.position : (unwrapUnit(b) || b);
    return Math.hypot(pB.x - pA.x, pB.y - pA.y);
  }

  /**
   * Determines whether a status effect entry matches a given flag category.
   *
   * @param {Object} status - Status effect object.
   * @param {Array<string>} propKeys - Boolean property names to inspect.
   * @param {Array<string>} [statusIds] - Matching lowercase status effect IDs.
   * @param {Array<string>} [statusTags] - Matching lowercase status effect tags.
   * @returns {boolean} True if status matches the category.
   */
  function doesStatusMatchCategory(status, propKeys, statusIds, statusTags) {
    for (let k = 0; k < propKeys.length; k++) {
      if (Boolean(status[propKeys[k]])) return true;
    }
    if (statusIds && status.id && statusIds.includes(String(status.id).toLowerCase())) {
      return true;
    }
    if (statusTags && Array.isArray(status.tags)) {
      for (let g = 0; g < status.tags.length; g++) {
        if (statusTags.includes(String(status.tags[g] || '').toLowerCase())) return true;
      }
    }
    return false;
  }

  /**
   * Checks whether a status effect entry is currently active (not expired).
   *
   * @param {Object} status - Status effect object.
   * @returns {boolean} True if status is active and unexpired.
   */
  function isStatusEffectActive(status) {
    if (!status || typeof status !== 'object') return false;
    if (status.expired === true || status.isDead === true || status.active === false) return false;
    if (typeof status.duration === 'number' && (Number.isNaN(status.duration) || status.duration <= 0)) {
      return false;
    }
    if (typeof status.remainingDuration === 'number' &&
        (Number.isNaN(status.remainingDuration) || status.remainingDuration <= 0)) {
      return false;
    }
    return true;
  }

  /**
   * Evaluates whether a unit (or its wrapped `.unit`) carries an active state flag
   * directly, on `main_stats`/`stats`, or via an unexpired entry in `statusEffects`.
   *
   * @param {Object} unit - Unit entity reference.
   * @param {Array<string>} propKeys - Boolean property names to inspect.
   * @param {Array<string>} [statusIds] - Matching lowercase status effect IDs.
   * @param {Array<string>} [statusTags] - Matching lowercase status effect tags.
   * @returns {boolean} True if any matching active flag or unexpired status is present.
   */
  function hasActiveStateFlag(unit, propKeys, statusIds, statusTags) {
    if (!unit || typeof unit !== 'object') return false;

    const inner = unwrapUnit(unit);
    const targets = (inner && inner !== unit && typeof inner === 'object') ? [unit, inner] : [unit];

    for (let t = 0; t < targets.length; t++) {
      const obj = targets[t];
      const effects = Array.isArray(obj.statusEffects)
        ? obj.statusEffects
        : (Array.isArray(obj.statuses) ? obj.statuses : null);

      let hasMatchingStatusEntry = false;
      let hasActiveMatchingStatusEntry = false;

      if (effects) {
        for (let i = 0; i < effects.length; i++) {
          const status = effects[i];
          if (!status || typeof status !== 'object') continue;
          if (!doesStatusMatchCategory(status, propKeys, statusIds, statusTags)) continue;

          hasMatchingStatusEntry = true;
          if (isStatusEffectActive(status)) {
            hasActiveMatchingStatusEntry = true;
            break;
          }
        }
      }

      if (hasActiveMatchingStatusEntry) return true;

      for (let k = 0; k < propKeys.length; k++) {
        const key = propKeys[k];
        if (obj[key] || (obj.main_stats && obj.main_stats[key]) || (obj.stats && obj.stats[key])) {
          if (!hasMatchingStatusEntry) return true;
        }
      }
    }

    return false;
  }

  /**
   * Evaluates whether a unit currently has an active Taunt status or flag.
   *
   * @param {Object} unit - Unit entity reference.
   * @returns {boolean} True if unit is taunting.
   */
  function isUnitTaunting(unit) {
    return hasActiveStateFlag(unit, TAUNT_PROPS, TAUNT_STATUS_IDS, TAUNT_STATUS_TAGS);
  }

  /**
   * Clears invalid, dead, exiled/suspended/hidden, visual-effect-only, self-referencing,
   * or same-team target references (`target`, `currentTarget`, `activeTarget`) across `unit`
   * and its wrapped `unit.unit`.
   *
   * @param {Object} unit - Unit entity whose target locks should be sanitized.
   * @param {string} [unitTeam] - Optional pre-resolved normalized team of `unit`.
   * @returns {boolean} True if at least one invalid target lock was cleared.
   */
  function clearInvalidTargetLocks(unit, unitTeam) {
    if (!unit || typeof unit !== 'object') return false;

    const resolvedUnitTeam = unitTeam !== undefined ? unitTeam : resolveTeam(unit);
    const inner = unwrapUnit(unit);
    const holders = (inner && inner !== unit && typeof inner === 'object') ? [unit, inner] : [unit];
    let cleared = false;

    for (let h = 0; h < holders.length; h++) {
      const holder = holders[h];
      for (let i = 0; i < TARGET_REF_KEYS.length; i++) {
        const key = TARGET_REF_KEYS[i];
        const ref = holder[key];
        if (ref && typeof ref === 'object') {
          const refUnwrapped = unwrapUnit(ref);
          const refTeam = resolveTeam(ref);
          const isSelfRef = (
            ref === unit ||
            ref === inner ||
            refUnwrapped === unit ||
            refUnwrapped === inner
          );
          const isSameTeamRef = Boolean(resolvedUnitTeam && refTeam && resolvedUnitTeam === refTeam);

          if (
            isSelfRef ||
            isSameTeamRef ||
            isExiledOrSuspended(ref) ||
            isVisualEffectOnlyUnit(ref) ||
            !isTargetable(ref, resolvedUnitTeam)
          ) {
            holder[key] = null;
            cleared = true;
          }
        }
      }
    }

    return cleared;
  }

  /**
   * Shared predicate verifying that `candidate` is a distinct, opposing-team, targetable entity.
   * Delegates exiled/suspended/hidden, visual-effect-only, vitality, stealth, untargetable,
   * and invulnerable checks to `isTargetable`.
   *
   * @param {Object} candidate - Candidate entity.
   * @param {Object} origin - Origin unit or projectile.
   * @param {string} originTeam - Normalized origin team string.
   * @returns {boolean} True if candidate is a valid opposing target.
   */
  function isValidOpposingTarget(candidate, origin, originTeam) {
    if (!candidate || typeof candidate !== 'object') return false;
    const unwrappedOrigin = unwrapUnit(origin);
    const unwrappedCandidate = unwrapUnit(candidate);
    if (
      candidate === origin ||
      candidate === unwrappedOrigin ||
      unwrappedCandidate === origin ||
      unwrappedCandidate === unwrappedOrigin
    ) {
      return false;
    }

    const candTeam = resolveTeam(candidate);
    if (candTeam && originTeam && candTeam === originTeam) return false;
    if (!candTeam && !originTeam && candidate.team === origin.team && origin.team !== undefined) return false;

    return isTargetable(candidate, originTeam);
  }

  /* ==========================================================================
     SECTION 2: PUBLIC API METHODS
     ========================================================================== */

  /**
   * Single internal source of truth evaluating whether a candidate unit can be targeted
   * by an observer. Immediately excludes exiled, suspended, or hidden units AND
   * visual-effect-only units (`isVisualEffectOnly` / `isUnaffectedByEffects`) for ALL teams
   * (opposing, allied, or omitted), dead/inactive units, and opposing-team units that are
   * stealthed, untargetable, or invulnerable.
   *
   * @param {Object} candidate - Potential target entity.
   * @param {string|Object} [observerTeam] - Observer team identifier or observer entity.
   * @returns {boolean} True if candidate is a valid target.
   */
  function isTargetable(candidate, observerTeam) {
    if (!candidate || typeof candidate !== 'object') {
      return false;
    }

    if (isExiledOrSuspended(candidate)) {
      return false;
    }

    if (isVisualEffectOnlyUnit(candidate)) {
      return false;
    }

    const unwrappedCandidate = unwrapUnit(candidate);
    if (!unwrappedCandidate || typeof unwrappedCandidate !== 'object' || !checkUnitAlive(candidate)) {
      return false;
    }

    const obsTeam = resolveTeam(observerTeam);
    const candTeam = resolveTeam(candidate);
    const isOpposingTeam = (!obsTeam || !candTeam) ? true : (obsTeam !== candTeam);

    if (isOpposingTeam) {
      if (hasActiveStateFlag(candidate, STEALTH_PROPS, STEALTH_STATUS_IDS, STEALTH_STATUS_TAGS)) return false;
      if (hasActiveStateFlag(candidate, UNTARGETABLE_PROPS, UNTARGETABLE_STATUS_IDS, UNTARGETABLE_STATUS_TAGS)) return false;
      if (hasActiveStateFlag(candidate, INVULNERABLE_PROPS, INVULNERABLE_STATUS_IDS, INVULNERABLE_STATUS_TAGS)) return false;
    }

    return true;
  }

  /**
   * Evaluates target-switch hysteresis to prevent rapid target oscillation.
   * Returns `true` only when `newTargetDistance + threshold < currentTargetDistance`.
   *
   * @param {number} newTargetDistance - Distance to newly evaluated enemy candidate.
   * @param {number} currentTargetDistance - Distance to currently locked target.
   * @param {number} [threshold=30] - Hysteresis margin in pixels.
   * @returns {boolean} True if the new candidate is significantly closer.
   */
  function isTargetCloserForHysteresis(newTargetDistance, currentTargetDistance, threshold) {
    const thresh = (typeof threshold === 'number' && Number.isFinite(threshold))
      ? threshold
      : DEFAULT_HYSTERESIS_THRESHOLD;

    if (typeof newTargetDistance !== 'number' || !Number.isFinite(newTargetDistance)) return false;
    if (typeof currentTargetDistance !== 'number' || !Number.isFinite(currentTargetDistance)) return true;

    return newTargetDistance + thresh < currentTargetDistance;
  }

  /**
   * Scans for the best living, targetable enemy unit within the attacking unit's
   * assigned lane. Clears any locked `target`, `currentTarget`, or `activeTarget`
   * references pointing to visual-effect-only or untargetable units immediately,
   * validates `targetOverride` first, filters opposing-team units in the same lane
   * (`EngineArena.isSameLane`), prioritizes `isTaunting` units, picks the closest
   * enemy, and retains `unit.activeTarget` / `unit.target` unless the new candidate
   * passes `isTargetCloserForHysteresis(..., 30)` or upgrades a non-taunting target
   * to a taunting target.
   *
   * @param {Object} unit - Attacking unit entity.
   * @param {Array<Object>} entities - List of active simulation entities.
   * @param {number} [arenaWidth=1000] - Virtual arena width in pixels.
   * @param {number} [arenaHeight=1250] - Virtual arena height in pixels.
   * @param {Object|null} [targetOverride=null] - Optional forced target override.
   * @returns {Object|null} Selected target entity or null if none available.
   */
  function findLaneTarget(unit, entities, arenaWidth, arenaHeight, targetOverride) {
    if (!unit || typeof unit !== 'object') return null;

    const unitTeam = resolveTeam(unit);

    // Immediately clear any locked target references pointing to visual-effect-only or invalid targets
    clearInvalidTargetLocks(unit, unitTeam);

    // 1. Validate explicit targetOverride first
    if (targetOverride && typeof targetOverride === 'object' && isValidOpposingTarget(targetOverride, unit, unitTeam)) {
      return targetOverride;
    }

    const list = extractEntityList(entities);
    if (list.length === 0) return null;

    // 2. Filter opposing-team, targetable, unprotected units strictly within the same lane
    const candidates = [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!isValidOpposingTarget(e, unit, unitTeam)) continue;

      const inner = unwrapUnit(e);
      if (e.isProtected || e.passiveProtected || e.isZoneProtected || e.untargetableByPassives ||
          (inner && inner !== e && (inner.isProtected || inner.passiveProtected || inner.isZoneProtected || inner.untargetableByPassives))) {
        continue;
      }

      if (!checkSameLane(unit, e)) continue;
      candidates.push(e);
    }

    if (candidates.length === 0) return null;

    // 3. Prioritize taunting enemies over standard proximity targets
    const tauntCandidates = candidates.filter(isUnitTaunting);
    const eligibleCandidates = tauntCandidates.length > 0 ? tauntCandidates : candidates;

    // 4. Select the closest eligible enemy candidate via EngineArena.getDistance
    let closestCandidate = null;
    let minDistance = Infinity;

    for (let i = 0; i < eligibleCandidates.length; i++) {
      const candidate = eligibleCandidates[i];
      const dist = computeDistance(unit, candidate);
      if (typeof dist === 'number' && Number.isFinite(dist) && dist < minDistance) {
        minDistance = dist;
        closestCandidate = candidate;
      }
    }

    // 5. Retain activeTarget / target / currentTarget unless hysteresis passes or switching from non-taunt to taunt
    const innerUnit = unwrapUnit(unit);
    const currentTarget = unit.activeTarget || unit.target || unit.currentTarget ||
      (innerUnit && innerUnit !== unit && (innerUnit.activeTarget || innerUnit.target || innerUnit.currentTarget));

    if (
      currentTarget &&
      typeof currentTarget === 'object' &&
      !isVisualEffectOnlyUnit(currentTarget) &&
      isTargetable(currentTarget, unitTeam)
    ) {
      const currentTargetUnwrapped = unwrapUnit(currentTarget);
      const currentTargetId = getUnitId(currentTarget);

      const isCurrentValid = eligibleCandidates.some(function (e) {
        if (
          e === currentTarget ||
          e === currentTargetUnwrapped ||
          unwrapUnit(e) === currentTarget ||
          unwrapUnit(e) === currentTargetUnwrapped
        ) {
          return true;
        }
        const eId = getUnitId(e);
        return eId !== null && eId !== undefined &&
          currentTargetId !== null && currentTargetId !== undefined &&
          String(eId) === String(currentTargetId);
      });

      if (isCurrentValid) {
        const currentDist = computeDistance(unit, currentTarget);
        if (isTargetCloserForHysteresis(minDistance, currentDist, DEFAULT_HYSTERESIS_THRESHOLD)) {
          return closestCandidate;
        }
        return currentTarget;
      }
    }

    return closestCandidate;
  }

  /**
   * Finds the nearest living, targetable opposing-team unit in the same lane as
   * `originOrProj` whose `id` / `instanceId` / `_projUid` is not excluded.
   *
   * @param {Object|Array<Object>} state - Simulation state object or entity array.
   * @param {Object} originOrProj - Origin entity or projectile containing `{ x, y, team, lane }`.
   * @param {Array<string|number>|Set<string|number>} [excludeIds=[]] - Unit IDs to exclude.
   * @returns {Object|null} Closest matching enemy unit or null.
   */
  function findClosestEnemyInLane(state, originOrProj, excludeIds) {
    if (!state || !originOrProj || typeof originOrProj !== 'object' || !hasCoordinates(originOrProj)) {
      return null;
    }

    const units = extractEntityList(state);
    if (units.length === 0) return null;

    const excludedSet = buildExcludedIdSet(excludeIds, originOrProj._hitUnitIds);
    const originTeam = resolveTeam(originOrProj);
    let closest = null;
    let minDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!isValidOpposingTarget(unit, originOrProj, originTeam)) continue;
      if (!checkSameLane(originOrProj, unit)) continue;
      if (isEntityExcluded(unit, excludedSet)) continue;
      if (!hasCoordinates(unit)) continue;

      const dist = computeDistance(originOrProj, unit);
      if (typeof dist === 'number' && Number.isFinite(dist) && dist < minDist) {
        minDist = dist;
        closest = unit;
      }
    }

    return closest;
  }

  /**
   * Searches within `proj.ricochetRadius || 200` for the nearest unhit, living,
   * targetable enemy unit in the same lane as `proj`.
   *
   * @param {Object|Array<Object>} state - Simulation state object or entity array.
   * @param {Object} proj - Active ricocheting projectile instance.
   * @returns {Object|null} Secondary target entity or null if none in range.
   */
  function findRicochetTarget(state, proj) {
    if (!state || !proj || typeof proj !== 'object' || !hasCoordinates(proj)) {
      return null;
    }

    const units = extractEntityList(state);
    if (units.length === 0) return null;

    const searchRadius = (typeof proj.ricochetRadius === 'number' && Number.isFinite(proj.ricochetRadius) && proj.ricochetRadius > 0)
      ? proj.ricochetRadius
      : DEFAULT_RICOCHET_RADIUS;
    const excludedSet = buildExcludedIdSet(proj._hitUnitIds);
    const projTeam = resolveTeam(proj);

    let closest = null;
    let minDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!isValidOpposingTarget(unit, proj, projTeam)) continue;
      if (!checkSameLane(proj, unit)) continue;
      if (isEntityExcluded(unit, excludedSet)) continue;
      if (!hasCoordinates(unit)) continue;

      const dist = computeDistance(proj, unit);
      if (typeof dist === 'number' && Number.isFinite(dist) && dist <= searchRadius && dist < minDist) {
        minDist = dist;
        closest = unit;
      }
    }

    return closest;
  }

  /**
   * Scans living, targetable enemy units whose active target (`target`, `currentTarget`,
   * or `activeTarget`) matches `master`, `master.unit`, or `masterId`, returning the
   * threat closest to `minion`.
   *
   * @param {Object|Array<Object>} state - Simulation state object or entity array.
   * @param {Object} minion - Bodyguard minion entity.
   * @param {Object} master - Master unit entity being guarded.
   * @returns {Object|null} Closest enemy threatening `master`, or null if none.
   */
  function findBodyguardThreat(state, minion, master) {
    if (!state || !minion || typeof minion !== 'object' || !master || !hasCoordinates(minion)) {
      return null;
    }

    if (!checkUnitAlive(minion) || isExiledOrSuspended(minion)) return null;
    if (typeof master === 'object' && (!checkUnitAlive(master) || isExiledOrSuspended(master))) return null;

    const units = extractEntityList(state);
    if (units.length === 0) return null;

    const minionId = getUnitId(minion);
    const minionUnwrapped = unwrapUnit(minion);
    const normalizedMinionId = (minionId !== null && minionId !== undefined) ? String(minionId) : null;

    const masterId = getUnitId(master);
    const masterUnwrapped = unwrapUnit(master);
    const normalizedMasterId = (masterId !== null && masterId !== undefined) ? String(masterId) : null;

    const minionTeam = resolveTeam(minion) || resolveTeam(master);

    let threatTarget = null;
    let minThreatDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const enemy = units[i];
      if (!enemy || typeof enemy !== 'object') continue;

      const enemyUnwrapped = unwrapUnit(enemy);
      const enemyId = getUnitId(enemy);
      const normalizedEnemyId = (enemyId !== null && enemyId !== undefined) ? String(enemyId) : null;

      if (
        enemy === minion ||
        enemy === minionUnwrapped ||
        enemyUnwrapped === minion ||
        enemyUnwrapped === minionUnwrapped ||
        enemy === master ||
        enemy === masterUnwrapped ||
        enemyUnwrapped === master ||
        enemyUnwrapped === masterUnwrapped ||
        (normalizedMinionId !== null && normalizedEnemyId !== null && normalizedEnemyId === normalizedMinionId) ||
        (normalizedMasterId !== null && normalizedEnemyId !== null && normalizedEnemyId === normalizedMasterId)
      ) {
        continue;
      }

      if (!isValidOpposingTarget(enemy, minion, minionTeam)) continue;

      const holders = (enemyUnwrapped && enemyUnwrapped !== enemy && typeof enemyUnwrapped === 'object')
        ? [enemy, enemyUnwrapped]
        : [enemy];

      let isTargetingMaster = false;

      for (let h = 0; h < holders.length && !isTargetingMaster; h++) {
        const holder = holders[h];
        for (let k = 0; k < TARGET_REF_KEYS.length; k++) {
          const enemyTarget = holder[TARGET_REF_KEYS[k]];
          if (enemyTarget === undefined || enemyTarget === null) continue;
          if (typeof enemyTarget === 'object' && (isExiledOrSuspended(enemyTarget) || isVisualEffectOnlyUnit(enemyTarget))) continue;

          const enemyTargetId = getUnitId(enemyTarget);
          const normalizedEnemyTargetId = (enemyTargetId !== null && enemyTargetId !== undefined)
            ? String(enemyTargetId)
            : null;
          const enemyTargetUnwrapped = (typeof enemyTarget === 'object') ? unwrapUnit(enemyTarget) : null;

          if (
            enemyTarget === master ||
            enemyTarget === masterUnwrapped ||
            (enemyTargetUnwrapped && (enemyTargetUnwrapped === master || enemyTargetUnwrapped === masterUnwrapped)) ||
            (normalizedMasterId !== null && (
              String(enemyTarget) === normalizedMasterId ||
              (normalizedEnemyTargetId !== null && normalizedEnemyTargetId === normalizedMasterId) ||
              (typeof enemyTarget === 'object' && (
                (enemyTarget.summonerId !== undefined && enemyTarget.summonerId !== null && String(enemyTarget.summonerId) === normalizedMasterId) ||
                (enemyTarget.masterId !== undefined && enemyTarget.masterId !== null && String(enemyTarget.masterId) === normalizedMasterId) ||
                enemyTarget.masterRef === master ||
                enemyTarget.masterRef === masterUnwrapped ||
                enemyTarget.master === master ||
                enemyTarget.master === masterUnwrapped
              )) ||
              (enemyTargetUnwrapped && typeof enemyTargetUnwrapped === 'object' && (
                (enemyTargetUnwrapped.summonerId !== undefined && enemyTargetUnwrapped.summonerId !== null && String(enemyTargetUnwrapped.summonerId) === normalizedMasterId) ||
                (enemyTargetUnwrapped.masterId !== undefined && enemyTargetUnwrapped.masterId !== null && String(enemyTargetUnwrapped.masterId) === normalizedMasterId) ||
                enemyTargetUnwrapped.masterRef === master ||
                enemyTargetUnwrapped.masterRef === masterUnwrapped ||
                enemyTargetUnwrapped.master === master ||
                enemyTargetUnwrapped.master === masterUnwrapped
              ))
            ))
          ) {
            isTargetingMaster = true;
            break;
          }
        }
      }

      if (isTargetingMaster && hasCoordinates(enemy)) {
        const dist = computeDistance(minion, enemy);
        if (typeof dist === 'number' && Number.isFinite(dist) && dist < minThreatDist) {
          minThreatDist = dist;
          threatTarget = enemy;
        }
      }
    }

    return threatTarget;
  }

  /**
   * Clears stale, exiled/suspended/hidden, visual-effect-only, dead, stealthed,
   * or same-team target lock references (`target`, `currentTarget`, `activeTarget`)
   * on a unit entity without mutating HP, coordinates, or cooldowns.
   *
   * @param {Object} unit - Unit entity whose target references should be sanitized.
   * @returns {boolean} True if at least one stale/exiled/visual-effect-only/stealthed/same-team target reference was cleared.
   */
  function clearStaleTargetReferences(unit) {
    if (!unit || typeof unit !== 'object') return false;
    return clearInvalidTargetLocks(unit, resolveTeam(unit));
  }

  /* ==========================================================================
     SECTION 3: PUBLIC MODULE EXPORT
     ========================================================================== */

  const EngineTargeting = {
    isTargetable: isTargetable,
    isTargetCloserForHysteresis: isTargetCloserForHysteresis,
    findLaneTarget: findLaneTarget,
    findClosestEnemyInLane: findClosestEnemyInLane,
    findRicochetTarget: findRicochetTarget,
    findBodyguardThreat: findBodyguardThreat,
    clearStaleTargetReferences: clearStaleTargetReferences
  };

  return EngineTargeting;
}));