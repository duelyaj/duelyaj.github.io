/**
 * engine_summon.js - Engine Summoning & Minion System Component
 *
 * Sole authority for:
 * - Summon ownership tracking (getActiveMinionsForMaster)
 * - Minion entity instantiation, dynamic master stat scaling, +15% size scaling,
 *   and radial anti-overlap spawn placement (spawnMinion)
 * - Master minion capacity enforcement (REPLACE_OLDEST, SACRIFICE_EXPLODE, BLOCK_CAST)
 * - Behavioral movement & combat tethers (LANE_MARCH, BODYGUARD, TETHERED)
 * - Minion lifespan countdowns and master death cascades (DESPAWN, WEAKEN, UNTETHER)
 * - Sacrifice explosion orchestration and minion despawn lifecycle
 */

(function (root, factory) {
  const moduleExport = factory();

  // UMD Module Definition supporting AMD, CommonJS, and Global Environments
  if (typeof define === 'function' && define.amd) {
    define([], function () { return moduleExport; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = moduleExport;
  }

  // Register EngineSummon across all global scope containers
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) { globalScope.EngineSummon = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineSummon = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineSummon = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineSummon = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineSummon = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // Sequence counter tracking minion spawn order for capacity replacement rules
  let minionSpawnSequenceCounter = 0;

  // =========================================================================
  // PRIVATE SUBSYSTEM, UNIT & ARENA HELPERS
  // =========================================================================

  /**
   * Resolves a peer engine subsystem from simulation state or global scopes.
   */
  function resolveSubsystem(engineName, state) {
    if (state && typeof state === 'object') {
      if (state[engineName] && typeof state[engineName] === 'object') return state[engineName];
      if (state.engines && typeof state.engines === 'object' && state.engines[engineName]) return state.engines[engineName];
    }
    return (typeof globalThis !== 'undefined' && globalThis[engineName]) ||
           (typeof window !== 'undefined' && window[engineName]) ||
           (typeof self !== 'undefined' && self[engineName]) ||
           (typeof global !== 'undefined' && global[engineName]) ||
           null;
  }

  /**
   * Resolves registered unit templates from state or global scope.
   */
  function resolveUnitRegistry(state) {
    return (state && state.unitRegistry) ||
           resolveSubsystem('SystemUnitRegistry', state) ||
           resolveSubsystem('EngineUnit', state);
  }

  /**
   * Collects all unique entities across state.entities and state.units without duplicating aliased arrays.
   */
  function getStateEntities(state) {
    if (!state || typeof state !== 'object') return [];
    const hasEntities = Array.isArray(state.entities);
    const hasUnits = Array.isArray(state.units);

    if (hasEntities && (!hasUnits || state.entities === state.units)) {
      return state.entities.slice();
    }
    if (hasUnits && !hasEntities) {
      return state.units.slice();
    }
    if (hasEntities && hasUnits) {
      const combined = state.entities.slice();
      for (let i = 0; i < state.units.length; i++) {
        const u = state.units[i];
        if (u && combined.indexOf(u) === -1) {
          combined.push(u);
        }
      }
      return combined;
    }
    return [];
  }

  /**
   * Unwraps polymorphic { unit, position/slot } wrappers via EngineUnit.unwrapUnit.
   */
  function unwrap(obj, state) {
    const eu = resolveSubsystem('EngineUnit', state);
    if (eu && typeof eu.unwrapUnit === 'function') return eu.unwrapUnit(obj);
    return (obj && typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit))
      ? obj.unit
      : obj;
  }

  /**
   * Resolves canonical instanceId/id via EngineUnit.getUnitId.
   */
  function unitId(obj, state) {
    const eu = resolveSubsystem('EngineUnit', state);
    if (eu && typeof eu.getUnitId === 'function') return eu.getUnitId(obj);
    if (obj === null || obj === undefined) return null;
    if (typeof obj !== 'object') return obj;
    return obj.instanceId ?? obj.id ?? obj.unit?.instanceId ?? obj.unit?.id ?? null;
  }

  /**
   * Evaluates whether an entity is dead, despawned, breached, or at <= 0 HP via EngineUnit.isUnitInactive.
   */
  function isInactive(unit, state) {
    if (!unit) return true;
    const eu = resolveSubsystem('EngineUnit', state);
    if (eu && typeof eu.isUnitInactive === 'function') return eu.isUnitInactive(unit);
    const u = unwrap(unit, state);
    const hp = u?.main_stats?.health_current ?? u?.health_current ?? unit.main_stats?.health_current ?? unit.health_current ?? 0;
    return Boolean(
      unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone ||
      u?.isDead || u?.despawned || u?.breached || u?.hasReachedZone ||
      typeof hp !== 'number' || !Number.isFinite(hp) || hp <= 0
    );
  }

  /**
   * Evaluates whether an entity is alive via EngineUnit.isUnitAlive (falling back to !isInactive).
   */
  function isAlive(unit, state) {
    if (!unit || typeof unit !== 'object') return false;
    const eu = resolveSubsystem('EngineUnit', state);
    if (eu && typeof eu.isUnitAlive === 'function') {
      return Boolean(eu.isUnitAlive(unit));
    }
    return !isInactive(unit, state);
  }

  /**
   * Resolves scaled unit collision radius via EngineArena.getUnitRadius.
   */
  function unitRadius(unit, fallback, state) {
    const ea = resolveSubsystem('EngineArena', state);
    if (ea && typeof ea.getUnitRadius === 'function') return ea.getUnitRadius(unit, fallback);
    const u = unwrap(unit, state);
    const base = unit?.model_config?.radius ?? unit?.radius ?? u?.model_config?.radius ?? u?.radius ?? fallback;
    const scale = unit?.model_config?.scale ?? unit?.scale ?? u?.model_config?.scale ?? u?.scale ?? 1.0;
    return base * scale;
  }

  /**
   * Computes Euclidean distance via EngineArena.getDistance.
   */
  function dist(x1, y1, x2, y2, state) {
    const ea = resolveSubsystem('EngineArena', state);
    return (ea && typeof ea.getDistance === 'function')
      ? ea.getDistance(x1, y1, x2, y2)
      : Math.hypot(x2 - x1, y2 - y1);
  }

  /**
   * Resolves and normalizes a team identifier via EngineArena.getNormalizedTeam / normalizeTeam.
   */
  function normTeam(unitOrRaw, state) {
    const ea = resolveSubsystem('EngineArena', state);
    if (ea) {
      if (typeof unitOrRaw === 'object' && unitOrRaw !== null && typeof ea.getNormalizedTeam === 'function') {
        const t = ea.getNormalizedTeam(unitOrRaw);
        if (t) return t;
      }
      if (typeof ea.normalizeTeam === 'function') {
        const raw = (typeof unitOrRaw === 'object' && unitOrRaw !== null)
          ? (unitOrRaw.team || unitOrRaw.side || unitOrRaw.unit?.team || unitOrRaw.unit?.side || '')
          : unitOrRaw;
        return ea.normalizeTeam(raw);
      }
    }
    const raw = (typeof unitOrRaw === 'object' && unitOrRaw !== null)
      ? (unitOrRaw.team || unitOrRaw.side || unitOrRaw.unit?.team || unitOrRaw.unit?.side || '')
      : unitOrRaw;
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'user' || s === 'player') return 'user';
    if (s === 'enemy' || s === 'ai') return 'enemy';
    return s;
  }

  /**
   * Enforces pure-coordinate lane boundary clamping via EngineArena.clampToLane.
   */
  function clampLane(x, y, radius, lane, arenaWidth, arenaHeight, state) {
    const ea = resolveSubsystem('EngineArena', state);
    if (ea && typeof ea.clampToLane === 'function') {
      return ea.clampToLane(x, y, radius, lane, arenaWidth, arenaHeight);
    }
    const r = (typeof radius === 'number' && Number.isFinite(radius) && radius >= 0) ? radius : 18;
    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0) ? arenaWidth : 1000;
    const height = (typeof arenaHeight === 'number' && Number.isFinite(arenaHeight) && arenaHeight > 0) ? arenaHeight : 1250;
    const midX = width / 2;

    const laneStr = (lane !== undefined && lane !== null) ? String(lane).trim().toLowerCase() : '';
    const isLeft = laneStr.includes('left') || laneStr === '1' || (!laneStr.includes('right') && laneStr !== '2' && (typeof x === 'number' ? x < midX : true));

    const safeX = (typeof x === 'number' && Number.isFinite(x)) ? x : (isLeft ? width * 0.25 : width * 0.75);
    const safeY = (typeof y === 'number' && Number.isFinite(y)) ? y : (height * 0.5);

    const yMin = r;
    const yMax = Math.max(yMin, height - r);
    const xMin = isLeft ? r : Math.min(width - r, Math.max(midX + r, r));
    const xMax = isLeft ? Math.max(xMin, Math.min(midX - r, width - r)) : (width - r);

    return {
      x: Math.max(xMin, Math.min(xMax, safeX)),
      y: Math.max(yMin, Math.min(yMax, safeY))
    };
  }

  /**
   * Resolves { x, y, lane, team } across an entity, its position property, and wrapped .unit.
   */
  function getUnitPosition(obj, state) {
    if (!obj || typeof obj !== 'object') {
      return { x: undefined, y: undefined, lane: undefined, team: undefined };
    }

    const u = unwrap(obj, state);
    const sources = (u && u !== obj && typeof u === 'object')
      ? [obj, obj.position, u, u.position]
      : [obj, obj.position];

    let x;
    let y;
    let lane;

    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      if (!s) continue;
      if (typeof s === 'string') {
        if (!lane) lane = s;
        continue;
      }
      if (typeof s === 'object') {
        if (x === undefined && typeof s.x === 'number' && Number.isFinite(s.x)) x = s.x;
        if (y === undefined && typeof s.y === 'number' && Number.isFinite(s.y)) y = s.y;
        if (!lane && (typeof s.lane === 'string' || typeof s.lane === 'number')) lane = s.lane;
      }
    }

    const team = normTeam(obj, state) ||
                 (obj.position && typeof obj.position === 'object' ? normTeam(obj.position, state) : '') ||
                 (u && u !== obj ? normTeam(u, state) : '') ||
                 (u?.position && typeof u.position === 'object' ? normTeam(u.position, state) : '') ||
                 undefined;

    return { x, y, lane, team };
  }

  /**
   * Checks if candidate (candX, candY) with radius candidateRadius overlaps
   * with the living master or any active unit/minion in activeEntities.
   */
  function isPositionOverlapping(candX, candY, candidateRadius, masterEntity, activeEntities, paddingBuffer, state) {
    const masterUnwrapped = unwrap(masterEntity, state);
    const masterPos = getUnitPosition(masterEntity, state);
    const masterX = masterPos.x !== undefined ? masterPos.x : (masterEntity.x ?? masterUnwrapped?.x);
    const masterY = masterPos.y !== undefined ? masterPos.y : (masterEntity.y ?? masterUnwrapped?.y);
    const masterRadius = unitRadius(masterEntity, 24, state);

    if (!isInactive(masterEntity, state) && typeof masterX === 'number' && typeof masterY === 'number') {
      if (dist(candX, candY, masterX, masterY, state) < masterRadius + candidateRadius + paddingBuffer) {
        return true;
      }
    }

    if (Array.isArray(activeEntities)) {
      for (let i = 0; i < activeEntities.length; i++) {
        const entity = activeEntities[i];
        if (!entity || entity === masterEntity || entity === masterUnwrapped) continue;

        const unwrapped = unwrap(entity, state);
        if (unwrapped === masterEntity || unwrapped === masterUnwrapped) continue;

        const pos = getUnitPosition(entity, state);
        const eX = pos.x !== undefined ? pos.x : (entity.x ?? unwrapped?.x);
        const eY = pos.y !== undefined ? pos.y : (entity.y ?? unwrapped?.y);
        if (typeof eX !== 'number' || typeof eY !== 'number') continue;

        const eRadius = unitRadius(entity, 24, state);
        if (dist(candX, candY, eX, eY, state) < candidateRadius + eRadius + Math.min(paddingBuffer, 4)) {
          return true;
        }
      }
    }

    return false;
  }

  // =========================================================================
  // ENGINE SUMMON SYSTEM CORE IMPLEMENTATION
  // =========================================================================

  const EngineSummon = {
    /**
     * Returns all living, non-despawned minions currently owned by master.
     *
     * @param {Object} state - Simulation state object.
     * @param {Object|string|number} master - Master unit entity, wrapper, or ID.
     * @returns {Array<Object>} Active minion entities belonging to master.
     */
    getActiveMinionsForMaster: function (state, master) {
      if (!state || !master) return [];
      const units = getStateEntities(state);
      if (!Array.isArray(units) || units.length === 0) return [];

      const masterId = unitId(master, state);
      const masterUnwrapped = unwrap(master, state);

      return units.filter(function (u) {
        if (!u || u.isMinion !== true || isInactive(u, state)) return false;

        const matchesOwner = (
          (masterId !== null && masterId !== undefined && (
            u.summonerId === masterId ||
            u.masterId === masterId ||
            unitId(u.masterRef, state) === masterId ||
            unitId(u.master, state) === masterId
          )) ||
          (typeof master === 'object' && master !== null && (u.masterRef === master || u.master === master)) ||
          (masterUnwrapped && typeof masterUnwrapped === 'object' && (u.masterRef === masterUnwrapped || u.master === masterUnwrapped)) ||
          (u.unit && (
            (masterId !== null && masterId !== undefined && (
              u.unit.summonerId === masterId ||
              u.unit.masterId === masterId ||
              unitId(u.unit.masterRef, state) === masterId ||
              unitId(u.unit.master, state) === masterId
            )) ||
            u.unit.masterRef === master || u.unit.master === master ||
            u.unit.masterRef === masterUnwrapped || u.unit.master === masterUnwrapped
          ))
        );

        return Boolean(matchesOwner);
      });
    },

    /**
     * Instantiates and registers a minion entity owned by master, enforcing capacity limits
     * (REPLACE_OLDEST, SACRIFICE_EXPLODE, BLOCK_CAST), +15% size scaling, dynamic stat scaling,
     * radial anti-overlap placement, and dual-array (state.entities / state.units) registration.
     *
     * @param {Object} state - Simulation state object.
     * @param {Object} master - Summoning caster unit entity.
     * @param {Object} config - Minion spawn configuration or summonParams wrapper.
     * @returns {Object|null} Spawned minion entity, or null if blocked or master is dead without allowDeadMaster/UNTETHER.
     */
    spawnMinion: function (state, master, config) {
      if (!state || !master || !config || typeof config !== 'object') return null;

      const engineUnit = resolveSubsystem('EngineUnit', state);
      const engineArena = resolveSubsystem('EngineArena', state);

      // 1. Config Normalization
      let mergedConfig = Object.assign({}, config);
      if (config.summonParams && typeof config.summonParams === 'object') {
        mergedConfig = Object.assign({}, config.summonParams, config);
      } else if (config.ability && typeof config.ability === 'object') {
        if (config.ability.summonParams && typeof config.ability.summonParams === 'object') {
          mergedConfig = Object.assign({}, config.ability.summonParams, config);
        } else {
          for (const k in config.ability) {
            if (config.ability[k] && typeof config.ability[k] === 'object' && config.ability[k].summonParams) {
              mergedConfig = Object.assign({}, config.ability[k].summonParams, config);
              break;
            }
          }
        }
      }

      const allowDeadMaster = Boolean(
        config.allowDeadMaster === true ||
        mergedConfig.allowDeadMaster === true ||
        config.deathCascadeBehavior === 'UNTETHER' ||
        mergedConfig.deathCascadeBehavior === 'UNTETHER' ||
        (config.summonParams && (
          config.summonParams.allowDeadMaster === true ||
          config.summonParams.deathCascadeBehavior === 'UNTETHER'
        ))
      );

      if (!allowDeadMaster && isInactive(master, state)) {
        return null;
      }

      const masterId = unitId(master, state);
      const masterUnwrapped = unwrap(master, state);
      const masterPos = getUnitPosition(master, state);

      const maxMinions = mergedConfig.maxMinions !== undefined ? mergedConfig.maxMinions : 30;
      const minionCapBehavior = mergedConfig.minionCapBehavior || 'REPLACE_OLDEST';

      if (typeof maxMinions === 'number' && maxMinions <= 0) {
        return null;
      }

      // 2. Capacity Enforcement
      const activeMinions = this.getActiveMinionsForMaster(state, master);

      if (activeMinions.length >= maxMinions) {
        if (minionCapBehavior === 'BLOCK_CAST') {
          return null;
        }

        activeMinions.sort((a, b) => (a.spawnSeq || 0) - (b.spawnSeq || 0));
        const excessCount = activeMinions.length - maxMinions + 1;

        for (let idx = 0; idx < excessCount && idx < activeMinions.length; idx++) {
          const oldestMinion = activeMinions[idx];
          if (oldestMinion) {
            if (minionCapBehavior === 'SACRIFICE_EXPLODE') {
              this.sacrificeExplode(state, oldestMinion, mergedConfig.explosionConfig);
              this.despawnMinion(state, oldestMinion, 'SACRIFICE_EXPLODE');
            } else {
              this.despawnMinion(state, oldestMinion, 'REPLACE_OLDEST');
            }
          }
        }
      }

      // 3. Template Resolution & Unwrapping via EngineUnit
      let rawTemplate = null;
      if (mergedConfig.template) {
        rawTemplate = mergedConfig.template;
      } else if (mergedConfig.minionType) {
        const registry = resolveUnitRegistry(state);
        if (registry) {
          if (typeof registry.get === 'function') {
            rawTemplate = registry.get(mergedConfig.minionType);
          } else if (typeof registry.createUnit === 'function') {
            rawTemplate = registry.createUnit(mergedConfig.minionType);
          } else if (typeof registry[mergedConfig.minionType] === 'object') {
            rawTemplate = registry[mergedConfig.minionType];
          }
        }
      }

      let template = unwrap(rawTemplate, state);

      if (!template || typeof template !== 'object') {
        template = {
          id: mergedConfig.id || mergedConfig.minionType || 'minion',
          name: mergedConfig.name || 'Minion',
          icon: mergedConfig.icon || '👾',
          role: mergedConfig.role || 'swarm',
          description: mergedConfig.description || '',
          main_stats: {
            health_max: 50,
            health_current: 50,
            defense: 0,
            attack_damage: 10,
            attack_speed: 1.0,
            attack_range: 1,
            attack_target_count: 1,
            attack_target_allowed: 'anything',
            movespeed: 100
          },
          secondary_stats: {
            tenacity: 0,
            critChance: 0,
            critMultiplier: 1.5,
            dodgeChance: 0,
            lifesteal: 0,
            siegeMultiplier: 1.0
          },
          model_config: {
            radius: 18,
            scale: 1.0
          },
          projectile: null,
          ability: null
        };
      }

      const mainStats = template.main_stats || template;
      const secStats = template.secondary_stats || template;
      const modelConfig = template.model_config || template;
      const projConfig = mergedConfig.projectile || template.projectile || null;

      // Deep-clone inline ability definitions via EngineUnit.cloneAbilityDefinitions
      const rawAbilitySource = mergedConfig.ability || template.ability || null;
      const clonedAbilities = (rawAbilitySource && typeof rawAbilitySource === 'object')
        ? ((engineUnit && typeof engineUnit.cloneAbilityDefinitions === 'function')
          ? engineUnit.cloneAbilityDefinitions(rawAbilitySource)
          : Object.assign({}, rawAbilitySource))
        : null;

      const abilityState = {};
      if (clonedAbilities && typeof clonedAbilities === 'object') {
        for (const abilityId in clonedAbilities) {
          if (Object.prototype.hasOwnProperty.call(clonedAbilities, abilityId)) {
            const cfg = clonedAbilities[abilityId] || {};
            const cdSec = typeof cfg.cooldown === 'number' ? cfg.cooldown : 0;
            abilityState[abilityId] = {
              cooldownRemaining: 0,
              remainingCooldownMs: 0,
              cooldownMs: cdSec * 1000,
              charges: typeof cfg.maxCharges === 'number' ? cfg.maxCharges : 1,
              rechargeTimer: 0,
              isGlobalOnCooldown: false
            };
          }
        }
      }

      // Identity & Metadata
      const minionId = mergedConfig.id || template.id || mergedConfig.minionType || 'minion';
      const rawName = mergedConfig.name || template.name || 'Minion';
      const minionName = (typeof rawName === 'string' && rawName.includes('(Summon)')) ? rawName : `${rawName} (Summon)`;
      const minionIcon = mergedConfig.icon || template.icon || '👾';
      const minionRole = mergedConfig.role || template.role || 'swarm';
      const minionDesc = mergedConfig.description || template.description || '';

      // Attack Range Inheritance Chain (supports both root and unwrapped master.unit even if master is dead)
      const resolvedAttackRange = (mergedConfig && typeof mergedConfig.attack_range === 'number' && !isNaN(mergedConfig.attack_range))
        ? mergedConfig.attack_range
        : ((mergedConfig && mergedConfig.main_stats && typeof mergedConfig.main_stats.attack_range === 'number' && !isNaN(mergedConfig.main_stats.attack_range))
          ? mergedConfig.main_stats.attack_range
          : ((template && template.main_stats && typeof template.main_stats.attack_range === 'number' && !isNaN(template.main_stats.attack_range))
            ? template.main_stats.attack_range
            : ((template && typeof template.attack_range === 'number' && !isNaN(template.attack_range))
              ? template.attack_range
              : ((masterUnwrapped && masterUnwrapped.main_stats && typeof masterUnwrapped.main_stats.attack_range === 'number' && !isNaN(masterUnwrapped.main_stats.attack_range))
                ? masterUnwrapped.main_stats.attack_range
                : ((masterUnwrapped && typeof masterUnwrapped.attack_range === 'number' && !isNaN(masterUnwrapped.attack_range))
                  ? masterUnwrapped.attack_range
                  : ((master && master.main_stats && typeof master.main_stats.attack_range === 'number' && !isNaN(master.main_stats.attack_range))
                    ? master.main_stats.attack_range
                    : ((master && typeof master.attack_range === 'number' && !isNaN(master.attack_range)) ? master.attack_range : 1)))))));

      // Primary Stats Resolution
      const baseHP = mergedConfig.health_max ?? mainStats.health_max ?? template.health_max ?? 50;
      const baseCurrentHP = mergedConfig.health_current ?? mainStats.health_current ?? template.health_current ?? baseHP;
      const baseAtk = mergedConfig.attack_damage ?? mainStats.attack_damage ?? template.attack_damage ?? 10;
      const baseAtkSpeed = mergedConfig.attack_speed ?? mainStats.attack_speed ?? template.attack_speed ?? 1.0;
      const baseDefense = mergedConfig.defense ?? mainStats.defense ?? template.defense ?? 0;
      const baseMovespeed = mergedConfig.movespeed ?? mainStats.movespeed ?? template.movespeed ?? 100;
      const baseBaseMovespeed = baseMovespeed;
      const baseAtkTargetCount = mergedConfig.attack_target_count ?? mainStats.attack_target_count ?? template.attack_target_count ?? 1;
      const baseAtkTargetAllowed = mergedConfig.attack_target_allowed || mainStats.attack_target_allowed || template.attack_target_allowed || 'anything';

      // Secondary Stats Resolution
      const tenacityVal = mergedConfig.tenacity ?? secStats.tenacity ?? template.tenacity ?? 0;
      const critChanceVal = mergedConfig.critChance ?? secStats.critChance ?? template.critChance ?? 0;
      const critMultiplierVal = mergedConfig.critMultiplier ?? secStats.critMultiplier ?? template.critMultiplier ?? 1.5;
      const dodgeChanceVal = mergedConfig.dodgeChance ?? secStats.dodgeChance ?? template.dodgeChance ?? 0;
      const lifestealVal = mergedConfig.lifesteal ?? secStats.lifesteal ?? template.lifesteal ?? 0;
      const siegeMultiplierVal = mergedConfig.siegeMultiplier ?? secStats.siegeMultiplier ?? template.siegeMultiplier ?? 1.0;

      // Model Config Resolution (+15% Default Minion Size Scaling)
      const baseRadiusVal = mergedConfig.radius ?? modelConfig.radius ?? template.radius ?? 18;
      const baseScaleVal = mergedConfig.scale ?? modelConfig.scale ?? template.scale ?? 1.0;
      const scaleVal = baseScaleVal * 1.15;
      const radiusVal = baseRadiusVal * scaleVal;

      // Dynamic Master Stat Scaling via EngineUnit (works even if master is dead)
      const queriedMasterMaxHP = (engineUnit && typeof engineUnit.getHealthMax === 'function')
        ? engineUnit.getHealthMax(master)
        : undefined;
      const masterMaxHP = (typeof queriedMasterMaxHP === 'number' && Number.isFinite(queriedMasterMaxHP) && queriedMasterMaxHP > 0)
        ? queriedMasterMaxHP
        : (masterUnwrapped?.main_stats?.health_max ??
           masterUnwrapped?.health_max ??
           masterUnwrapped?.stats?.health_max ??
           master.main_stats?.health_max ??
           master.health_max ??
           master.stats?.health_max ??
           100);
      const masterAtk = masterUnwrapped?.main_stats?.attack_damage ??
                        masterUnwrapped?.attack_damage ??
                        masterUnwrapped?.stats?.attack_damage ??
                        master.main_stats?.attack_damage ??
                        master.attack_damage ??
                        master.stats?.attack_damage ?? 0;
      const masterDefense = masterUnwrapped?.main_stats?.defense ??
                            masterUnwrapped?.defense ??
                            masterUnwrapped?.stats?.defense ??
                            master.main_stats?.defense ??
                            master.defense ??
                            master.stats?.defense ?? 0;

      const hpScalingRatio = mergedConfig.hpScalingRatio || 0;
      const atkScalingRatio = mergedConfig.atkScalingRatio || 0;
      const defScalingRatio = mergedConfig.defScalingRatio || 0;

      const scaledMaxHP = Math.round(baseHP + (masterMaxHP * hpScalingRatio));
      const scaledDamage = Math.round(baseAtk + (masterAtk * atkScalingRatio));
      const scaledDefense = Math.round(baseDefense + (masterDefense * defScalingRatio));
      const scaledCurrentHP = Math.min(scaledMaxHP, Math.round(baseCurrentHP + (masterMaxHP * hpScalingRatio)));

      // 4. Arena Dimensions, Minion Lane Resolution & Radial Anti-Overlap Spawn Placement
      const arenaWidth = (state && (
        state.arenaWidth ||
        state.arena_width ||
        state.arenaConfig?.width ||
        state.arena?.width
      )) || engineArena?.VIRTUAL_BOUNDS?.WIDTH || 1000;

      const arenaHeight = (state && (
        state.arenaHeight ||
        state.arena_height ||
        state.arenaConfig?.height ||
        state.arena?.height
      )) || engineArena?.VIRTUAL_BOUNDS?.HEIGHT || 1250;

      const masterX = masterPos.x !== undefined ? masterPos.x : (master.x ?? masterUnwrapped?.x ?? 225);
      const masterY = masterPos.y !== undefined ? masterPos.y : (master.y ?? masterUnwrapped?.y ?? 400);

      const explicitTargetX = (typeof config.targetX === 'number' && Number.isFinite(config.targetX))
        ? config.targetX
        : ((typeof mergedConfig.targetX === 'number' && Number.isFinite(mergedConfig.targetX))
          ? mergedConfig.targetX
          : undefined);
      const explicitTargetY = (typeof config.targetY === 'number' && Number.isFinite(config.targetY))
        ? config.targetY
        : ((typeof mergedConfig.targetY === 'number' && Number.isFinite(mergedConfig.targetY))
          ? mergedConfig.targetY
          : undefined);

      const rawExplicitLane = (config.lane !== undefined && config.lane !== null && String(config.lane).trim() !== '')
        ? config.lane
        : ((mergedConfig.lane !== undefined && mergedConfig.lane !== null && String(mergedConfig.lane).trim() !== '')
          ? mergedConfig.lane
          : null);

      let lane;
      if (rawExplicitLane !== null) {
        if (engineArena && typeof engineArena.getStandardizedLane === 'function') {
          const stdLane = engineArena.getStandardizedLane(
            { lane: rawExplicitLane, x: explicitTargetX },
            arenaWidth
          );
          lane = stdLane === 'left' ? 'Left Lane' : 'Right Lane';
        } else {
          const laneStr = String(rawExplicitLane).trim().toLowerCase();
          if (laneStr.includes('left') || laneStr === '1') {
            lane = 'Left Lane';
          } else if (laneStr.includes('right') || laneStr === '2') {
            lane = 'Right Lane';
          } else if (explicitTargetX !== undefined) {
            lane = explicitTargetX < arenaWidth * 0.5 ? 'Left Lane' : 'Right Lane';
          } else {
            lane = String(rawExplicitLane);
          }
        }
      } else {
        const masterRawLane = masterPos.lane || master.lane || masterUnwrapped?.lane;
        if (masterRawLane !== undefined && masterRawLane !== null && String(masterRawLane).trim() !== '') {
          if (engineArena && typeof engineArena.getStandardizedLane === 'function') {
            const stdMasterLane = engineArena.getStandardizedLane(
              { lane: masterRawLane, x: masterPos.x !== undefined ? masterPos.x : (master.x ?? masterUnwrapped?.x) },
              arenaWidth
            );
            lane = stdMasterLane === 'left' ? 'Left Lane' : 'Right Lane';
          } else {
            lane = masterRawLane;
          }
        } else if (engineArena && typeof engineArena.getStandardizedLane === 'function' && (
          masterPos.x !== undefined || master.x !== undefined || masterUnwrapped?.x !== undefined
        )) {
          const masterProbe = {
            lane: masterRawLane,
            x: masterPos.x !== undefined ? masterPos.x : (master.x ?? masterUnwrapped?.x)
          };
          const stdMasterLane = engineArena.getStandardizedLane(masterProbe, arenaWidth);
          lane = stdMasterLane === 'left' ? 'Left Lane' : 'Right Lane';
        } else if (explicitTargetX !== undefined) {
          lane = explicitTargetX < arenaWidth * 0.5 ? 'Left Lane' : 'Right Lane';
        } else {
          lane = 'Left Lane';
        }
      }

      const team = normTeam(mergedConfig, state) || normTeam(master, state) || masterPos.team || 'user';
      const side = team;

      let rawX = masterX;
      let rawY = masterY;

      if (explicitTargetX !== undefined && explicitTargetY !== undefined) {
        const clampedExplicit = clampLane(
          explicitTargetX,
          explicitTargetY,
          radiusVal,
          lane,
          arenaWidth,
          arenaHeight,
          state
        );
        rawX = clampedExplicit.x;
        rawY = clampedExplicit.y;
      } else {
        const masterRadius = unitRadius(master, 24, state);
        const minionRadius = radiusVal;
        const padding = 8;
        const minClearance = masterRadius + minionRadius + padding;

        let baseAngle = (team === 'user') ? -Math.PI / 2 : Math.PI / 2;
        let initialDist = minClearance;

        if (mergedConfig.spawnOffset && typeof mergedConfig.spawnOffset === 'object') {
          const offX = mergedConfig.spawnOffset.x || 0;
          const offY = mergedConfig.spawnOffset.y || 0;
          if (offX !== 0 || offY !== 0) {
            baseAngle = Math.atan2(offY, offX);
            initialDist = Math.max(minClearance, dist(0, 0, offX, offY, state));
          }
        }

        const rawActiveEntities = getStateEntities(state);
        const activeEntities = rawActiveEntities.filter(function (u) { return u && !isInactive(u, state); });

        const angleDeltas = [
          0,
          15 * Math.PI / 180,  -15 * Math.PI / 180,
          30 * Math.PI / 180,  -30 * Math.PI / 180,
          45 * Math.PI / 180,  -45 * Math.PI / 180,
          60 * Math.PI / 180,  -60 * Math.PI / 180,
          75 * Math.PI / 180,  -75 * Math.PI / 180,
          90 * Math.PI / 180,  -90 * Math.PI / 180,
          105 * Math.PI / 180, -105 * Math.PI / 180,
          120 * Math.PI / 180, -120 * Math.PI / 180,
          135 * Math.PI / 180, -135 * Math.PI / 180,
          150 * Math.PI / 180, -150 * Math.PI / 180,
          165 * Math.PI / 180, -165 * Math.PI / 180,
          Math.PI
        ];

        let foundValid = false;
        let candidateDist = initialDist;
        const maxRings = 6;
        const ringStep = Math.max(12, minionRadius * 0.75);

        let bestFallbackClamped = null;
        let maxFallbackMinDist = -1;

        for (let ring = 0; ring < maxRings && !foundValid; ring++) {
          for (let i = 0; i < angleDeltas.length; i++) {
            const angle = baseAngle + angleDeltas[i];
            const clampedCand = clampLane(
              masterX + candidateDist * Math.cos(angle),
              masterY + candidateDist * Math.sin(angle),
              minionRadius, lane, arenaWidth, arenaHeight, state
            );

            if (!isPositionOverlapping(clampedCand.x, clampedCand.y, minionRadius, master, activeEntities, padding, state)) {
              rawX = clampedCand.x;
              rawY = clampedCand.y;
              foundValid = true;
              break;
            } else {
              const distToMaster = dist(clampedCand.x, clampedCand.y, masterX, masterY, state);
              if (distToMaster > maxFallbackMinDist) {
                maxFallbackMinDist = distToMaster;
                bestFallbackClamped = clampedCand;
              }
            }
          }
          candidateDist += ringStep;
        }

        if (!foundValid) {
          const fallbackPos = bestFallbackClamped || clampLane(
            masterX + initialDist * Math.cos(baseAngle),
            masterY + initialDist * Math.sin(baseAngle),
            minionRadius, lane, arenaWidth, arenaHeight, state
          );
          rawX = fallbackPos.x;
          rawY = fallbackPos.y;
        }
      }

      // 5. Minion Entity Construction & Dual-Array Registration
      const clampedPos = clampLane(rawX, rawY, radiusVal, lane, arenaWidth, arenaHeight, state);
      const defaultFacingAngle = (team === 'user') ? -Math.PI / 2 : Math.PI / 2;

      const isInfiniteDuration = (
        mergedConfig.infiniteDuration === true ||
        config.infiniteDuration === true ||
        mergedConfig.lifespan === null ||
        mergedConfig.lifespan === undefined ||
        mergedConfig.lifespan === Infinity
      );
      const resolvedLifespan = (!isInfiniteDuration && typeof mergedConfig.lifespan === 'number' && Number.isFinite(mergedConfig.lifespan))
        ? mergedConfig.lifespan
        : null;
      const resolvedMaxLifespan = resolvedLifespan;

      minionSpawnSequenceCounter++;

      const minionMainStats = {
        health_max: scaledMaxHP,
        health_current: scaledCurrentHP,
        attack_damage: scaledDamage,
        attack_speed: baseAtkSpeed,
        attack_range: resolvedAttackRange,
        defense: scaledDefense,
        movespeed: baseMovespeed,
        baseMovespeed: baseBaseMovespeed,
        attack_target_count: baseAtkTargetCount,
        attack_target_allowed: baseAtkTargetAllowed
      };

      const minionSecondaryStats = {
        tenacity: tenacityVal,
        critChance: critChanceVal,
        critMultiplier: critMultiplierVal,
        dodgeChance: dodgeChanceVal,
        lifesteal: lifestealVal,
        siegeMultiplier: siegeMultiplierVal
      };

      const minionModelConfig = {
        radius: baseRadiusVal,
        scale: scaleVal
      };

      const minionStats = {
        health_max: scaledMaxHP,
        health_current: scaledCurrentHP,
        attack_damage: scaledDamage,
        attack_speed: baseAtkSpeed,
        attack_range: resolvedAttackRange,
        defense: scaledDefense,
        movespeed: baseMovespeed,
        baseMovespeed: baseBaseMovespeed,
        movespeedMult: 1.0,
        attack_speedMult: 1.0,
        damageOutputMult: 1.0,
        damageTakenMult: 1.0,
        defenseMult: 1.0,
        tenacity: tenacityVal,
        critChance: critChanceVal,
        critMultiplier: critMultiplierVal,
        dodgeChance: dodgeChanceVal,
        lifesteal: lifestealVal,
        siegeMultiplier: siegeMultiplierVal,
        shieldAmount: 0,
        isShielded: false,
        isDead: false,
        despawned: false,
        radius: radiusVal,
        scale: scaleVal
      };

      const minionEntity = {
        instanceId: `minion_${minionId}_${team}_${Date.now()}_${minionSpawnSequenceCounter}`,
        id: minionId,
        name: minionName,
        icon: minionIcon,
        role: minionRole,
        description: minionDesc,

        // Ownership & Identity
        isMinion: true,
        summonerId: masterId,
        masterId: masterId,
        masterRef: master,
        master: master,
        team: team,
        side: side,
        lane: lane,

        // Spatial Coordinates & Scale
        x: clampedPos.x,
        y: clampedPos.y,
        facingAngle: defaultFacingAngle,
        radius: radiusVal,
        scale: scaleVal,

        // Vitality & Core Attributes
        health_max: scaledMaxHP,
        health_current: scaledCurrentHP,

        // Primary Combat Stats
        attack_damage: scaledDamage,
        attack_speed: baseAtkSpeed,
        attack_range: resolvedAttackRange,
        defense: scaledDefense,
        movespeed: baseMovespeed,
        baseMovespeed: baseBaseMovespeed,
        attack_target_count: baseAtkTargetCount,
        attack_target_allowed: baseAtkTargetAllowed,

        // Secondary Stats
        tenacity: tenacityVal,
        critChance: critChanceVal,
        critMultiplier: critMultiplierVal,
        dodgeChance: dodgeChanceVal,
        lifesteal: lifestealVal,
        siegeMultiplier: siegeMultiplierVal,

        // Projectile & Cloned Abilities
        projectile: projConfig ? (typeof projConfig === 'object' ? Object.assign({}, projConfig) : projConfig) : null,
        ability: clonedAbilities,
        abilityState: abilityState,

        // Stat Multipliers
        movespeedMult: 1.0,
        attack_speedMult: 1.0,
        damageOutputMult: 1.0,
        damageTakenMult: 1.0,
        defenseMult: 1.0,

        // Status & Combat Flags
        isDead: false,
        despawned: false,
        breached: false,
        isCasting: false,
        isChanneling: false,
        isStunned: false,
        isFrozen: false,
        isSilenced: false,
        isDisarmed: false,
        isStealthed: false,
        isTaunting: false,
        isShielded: false,
        shieldAmount: 0,
        statusEffects: [],

        // Behavioral Tethers & Death Cascade Mode
        tetherMode: mergedConfig.tetherMode || 'LANE_MARCH',
        tetherRadius: mergedConfig.tetherRadius || 150,
        behavior: mergedConfig.behavior || template.behavior || null,
        deathCascadeBehavior: mergedConfig.deathCascadeBehavior || 'DESPAWN',

        // Lifespan Timers (null = infinite duration)
        lifespan: resolvedLifespan,
        maxLifespan: resolvedMaxLifespan,

        // Dynamic State Tracking
        spawnSeq: minionSpawnSequenceCounter,
        isWeakened: false,
        isUntethered: false,
        attackCooldown: 0,
        target: null,
        currentTarget: null,
        activeTarget: null,

        // Visual Customization Options
        showHealthBar: mergedConfig.showHealthBar !== undefined ? mergedConfig.showHealthBar : (template.showHealthBar !== false),
        hasShadow: mergedConfig.hasShadow !== undefined ? mergedConfig.hasShadow : (template.hasShadow !== false),

        // Standardized Sub-objects
        main_stats: minionMainStats,
        secondary_stats: minionSecondaryStats,
        model_config: minionModelConfig,
        stats: minionStats
      };

      const hasEntities = Array.isArray(state.entities);
      const hasUnits = Array.isArray(state.units);

      if (!hasEntities && !hasUnits) {
        state.entities = [minionEntity];
      } else {
        if (hasEntities && !state.entities.includes(minionEntity)) {
          state.entities.push(minionEntity);
        }
        if (hasUnits && state.units !== state.entities && !state.units.includes(minionEntity)) {
          state.units.push(minionEntity);
        }
      }

      return minionEntity;
    },

    /**
     * Canonical frame tick update entry point for all active minions: clears stale target
     * references, ticks down finite lifespans (skipping null/Infinity), evaluates master vitality
     * (across state.entities, state.units, and state._suspendedUnits for exiled/suspended masters)
     * and applies master death cascades (DESPAWN, WEAKEN, UNTETHER), and delegates movement/target
     * tethers to updateMinionTetherBehavior.
     *
     * @param {Object} state - Simulation state object.
     * @param {number} dt - Delta time elapsed in seconds.
     */
    updateSummons: function (state, dt) {
      if (!state) return;

      const engineTargeting = resolveSubsystem('EngineTargeting', state);
      const rawUnits = getStateEntities(state);
      const suspendedUnits = Array.isArray(state._suspendedUnits) ? state._suspendedUnits : [];
      const units = rawUnits.slice();
      const frameDt = (typeof dt === 'number' && dt > 0) ? dt : 0.016;

      for (let i = 0; i < units.length; i++) {
        const minion = units[i];
        if (!minion || !minion.isMinion || isInactive(minion, state)) continue;

        // Clear stale or stealthed target lock references via EngineTargeting
        if (engineTargeting && typeof engineTargeting.clearStaleTargetReferences === 'function') {
          engineTargeting.clearStaleTargetReferences(minion);
        } else {
          if (minion.target && (minion.target.isStealthed || isInactive(minion.target, state))) minion.target = null;
          if (minion.currentTarget && (minion.currentTarget.isStealthed || isInactive(minion.currentTarget, state))) minion.currentTarget = null;
          if (minion.activeTarget && (minion.activeTarget.isStealthed || isInactive(minion.activeTarget, state))) minion.activeTarget = null;
        }

        // Minion Lifespan Countdown (skip completely for null or Infinity infinite-duration summons)
        if (typeof minion.lifespan === 'number' && Number.isFinite(minion.lifespan)) {
          minion.lifespan -= frameDt;
          if (minion.lifespan <= 0) {
            minion.lifespan = 0;
            this.despawnMinion(state, minion, 'LIFESPAN_EXPIRED');
            continue;
          }
        }

        // Master Resolution & Same-Frame Death Cascade Evaluation
        let master = minion.masterRef || minion.master || null;
        const masterId = minion.summonerId ?? minion.masterId ?? unitId(master, state);
        const masterUnwrapped = unwrap(master, state);

        const matchesMaster = function (u) {
          if (!u || !isAlive(u, state)) return false;
          const uUnwrapped = unwrap(u, state);
          if (master && (u === master || u === masterUnwrapped)) return true;
          if (uUnwrapped && ((master && uUnwrapped === master) || (masterUnwrapped && uUnwrapped === masterUnwrapped))) {
            return true;
          }
          if (masterId !== null && masterId !== undefined) {
            const uId = unitId(u, state);
            if (uId !== null && uId !== undefined && uId === masterId) return true;
          }
          return false;
        };

        // Verify master is alive and present in state.entities, state.units, or state._suspendedUnits
        let resolvedLiveMaster = null;
        if (master && isAlive(master, state)) {
          const isMasterFlaggedSuspendedOrExiled = Boolean(
            master.isSuspended === true ||
            master.isExiled === true ||
            (masterUnwrapped && (masterUnwrapped.isSuspended === true || masterUnwrapped.isExiled === true))
          );

          const isPresentInMatch =
            rawUnits.some(matchesMaster) ||
            suspendedUnits.some(matchesMaster) ||
            isMasterFlaggedSuspendedOrExiled;

          if (isPresentInMatch) {
            resolvedLiveMaster = master;
          }
        }

        if (!resolvedLiveMaster && masterId !== null && masterId !== undefined) {
          const foundMaster = rawUnits.find(matchesMaster) || suspendedUnits.find(matchesMaster);
          if (foundMaster) {
            resolvedLiveMaster = foundMaster;
          }
        }

        master = resolvedLiveMaster;

        if (!master || !isAlive(master, state)) {
          const cascade = minion.deathCascadeBehavior || 'DESPAWN';

          if (cascade === 'DESPAWN') {
            this.despawnMinion(state, minion, 'MASTER_DIED');
            continue;
          } else if (cascade === 'WEAKEN') {
            minion.masterRef = null;
            minion.master = null;
            if (!minion.isWeakened) {
              const unwrappedMinion = unwrap(minion, state);
              const curAtk = unwrappedMinion?.main_stats?.attack_damage ??
                             unwrappedMinion?.attack_damage ??
                             minion.main_stats?.attack_damage ??
                             minion.attack_damage ?? 10;
              const newDmg = Math.max(1, Math.round(curAtk * 0.5));
              const newSpeed = Math.max(10, Math.round((minion.movespeed || 100) * 0.5));
              const newBaseSpeed = Math.max(10, Math.round((minion.baseMovespeed || 100) * 0.5));

              minion.attack_damage = newDmg;
              minion.movespeed = newSpeed;
              minion.baseMovespeed = newBaseSpeed;
              minion.isWeakened = true;

              const statTargets = [minion.main_stats, minion.stats, minion.unit, minion.unit?.main_stats, minion.unit?.stats];
              for (let s = 0; s < statTargets.length; s++) {
                const st = statTargets[s];
                if (st && typeof st === 'object' && st !== minion) {
                  st.attack_damage = newDmg;
                  st.movespeed = newSpeed;
                  st.baseMovespeed = newBaseSpeed;
                }
              }
            }
          } else if (cascade === 'UNTETHER') {
            minion.masterRef = null;
            minion.master = null;
            minion.isUntethered = true;
            minion.tetherMode = 'LANE_MARCH';
            if (minion.unit && typeof minion.unit === 'object' && minion.unit !== minion) {
              minion.unit.masterRef = null;
              minion.unit.master = null;
              minion.unit.isUntethered = true;
              minion.unit.tetherMode = 'LANE_MARCH';
            }
          }
        } else {
          minion.masterRef = master;
          minion.master = master;
        }

        // Behavioral Tether Evaluation
        this.updateMinionTetherBehavior(state, minion, master, frameDt);
      }
    },

    /**
     * Enforces behavioral tethers (LANE_MARCH, BODYGUARD, TETHERED) for a minion relative to its master.
     * Delegates CC/action-lock gating to EngineMovement.isMovementRestricted, BODYGUARD threat scanning
     * to EngineTargeting.findBodyguardThreat, and lane boundary clamping to EngineArena.clampToLane.
     *
     * @param {Object} state - Simulation state object.
     * @param {Object} minion - Minion entity.
     * @param {Object} master - Master unit entity.
     * @param {number} dt - Delta time elapsed in seconds.
     */
    updateMinionTetherBehavior: function (state, minion, master, dt) {
      if (!minion || isInactive(minion, state)) return;

      const engineMovement = resolveSubsystem('EngineMovement', state);
      if (engineMovement && typeof engineMovement.isMovementRestricted === 'function' && engineMovement.isMovementRestricted(minion)) {
        return;
      }

      const mode = minion.tetherMode || 'LANE_MARCH';
      if (mode === 'LANE_MARCH' || isInactive(master, state)) return;

      const masterUnwrapped = unwrap(master, state);
      const masterPos = getUnitPosition(master, state);
      const minionPos = getUnitPosition(minion, state);

      const mX = masterPos.x !== undefined ? masterPos.x : (master.x ?? masterUnwrapped?.x);
      const mY = masterPos.y !== undefined ? masterPos.y : (master.y ?? masterUnwrapped?.y);
      const uX = minionPos.x !== undefined ? minionPos.x : minion.x;
      const uY = minionPos.y !== undefined ? minionPos.y : minion.y;

      if (typeof mX !== 'number' || typeof mY !== 'number' || typeof uX !== 'number' || typeof uY !== 'number') return;

      const dx = mX - uX;
      const dy = mY - uY;
      const distToMaster = dist(uX, uY, mX, mY, state);
      const radius = minion.tetherRadius !== undefined ? minion.tetherRadius : 150;
      const frameDt = (typeof dt === 'number' && dt > 0) ? dt : 0.016;
      const arenaWidth = (state && (state.arenaWidth || state.arena_width || state.arenaConfig?.width || (state.arena && state.arena.width))) || 1000;
      const arenaHeight = (state && (state.arenaHeight || state.arena_height || state.arenaConfig?.height || (state.arena && state.arena.height))) || 1250;
      const resolvedLane = minionPos.lane || minion.lane || minion.unit?.lane;

      if (mode === 'BODYGUARD') {
        const engineTargeting = resolveSubsystem('EngineTargeting', state);
        const threatTarget = (engineTargeting && typeof engineTargeting.findBodyguardThreat === 'function')
          ? engineTargeting.findBodyguardThreat(state, minion, master)
          : null;

        if (threatTarget) {
          minion.target = threatTarget;
          minion.currentTarget = threatTarget;
          minion.activeTarget = threatTarget;
          if (minion.unit && typeof minion.unit === 'object' && minion.unit !== minion) {
            minion.unit.target = threatTarget;
            minion.unit.currentTarget = threatTarget;
            minion.unit.activeTarget = threatTarget;
          }

          if (distToMaster <= radius) {
            const threatPos = getUnitPosition(threatTarget, state);
            const tX = threatPos.x !== undefined ? threatPos.x : threatTarget.x;
            const tY = threatPos.y !== undefined ? threatPos.y : threatTarget.y;
            if (typeof tX === 'number' && typeof tY === 'number' && (tX !== uX || tY !== uY)) {
              const threatAngle = Math.atan2(tY - uY, tX - uX);
              minion.facingAngle = threatAngle;
              if (minion.unit && typeof minion.unit === 'object' && minion.unit !== minion) {
                minion.unit.facingAngle = threatAngle;
              }
            }
          }
        }
      }

      if ((mode === 'BODYGUARD' || mode === 'TETHERED') && distToMaster > radius && distToMaster > 0) {
        const pullAngle = Math.atan2(dy, dx);
        const baseSpeed = minion.main_stats?.movespeed ?? minion.movespeed ?? 100;
        const speedMult = minion.main_stats?.movespeedMult ?? minion.movespeedMult ?? 1.0;
        const rawStep = Math.max(0, baseSpeed * speedMult) * frameDt;
        const moveStep = Math.min(rawStep, distToMaster);
        const minionRadius = unitRadius(minion, 18, state);

        const clamped = clampLane(
          uX + Math.cos(pullAngle) * moveStep,
          uY + Math.sin(pullAngle) * moveStep,
          minionRadius, resolvedLane, arenaWidth, arenaHeight, state
        );

        minion.x = clamped.x;
        minion.y = clamped.y;
        minion.facingAngle = pullAngle;
        if (minion.unit && typeof minion.unit === 'object' && minion.unit !== minion) {
          minion.unit.x = clamped.x;
          minion.unit.y = clamped.y;
          minion.unit.facingAngle = pullAngle;
        }
      }
    },

    /**
     * Triggers an AoE explosion centered on a sacrificed minion, delegating damage
     * to EngineCombat.calculateAndApplyDamage and shockwave/floating text visuals
     * to EngineVFX.spawnShockwave and EngineVFX.spawnFloatingText.
     *
     * @param {Object} state - Simulation state object.
     * @param {Object} minion - Sacrificed minion entity.
     * @param {Object} [config] - Optional explosion radius, damage, and color configuration.
     */
    sacrificeExplode: function (state, minion, config) {
      if (!state || !minion || minion._sacrificeExploded) return;
      minion._sacrificeExploded = true;

      const engineUnit = resolveSubsystem('EngineUnit', state);
      const engineArena = resolveSubsystem('EngineArena', state);
      const engineCombat = resolveSubsystem('EngineCombat', state);
      const engineVFX = resolveSubsystem('EngineVFX', state);

      const minionPos = getUnitPosition(minion, state);
      const mX = minionPos.x !== undefined ? minionPos.x : minion.x;
      const mY = minionPos.y !== undefined ? minionPos.y : minion.y;

      const expRadius = (config && typeof config.radius === 'number' && Number.isFinite(config.radius))
        ? config.radius
        : 80;
      const unwrappedMinion = unwrap(minion, state);
      const minionAtk = unwrappedMinion?.main_stats?.attack_damage ??
                        unwrappedMinion?.attack_damage ??
                        minion.main_stats?.attack_damage ??
                        minion.attack_damage ?? 10;
      const baseDmg = (config && typeof config.damage === 'number' && Number.isFinite(config.damage))
        ? config.damage
        : Math.round(minionAtk * 2.0);

      const units = getStateEntities(state);
      const minionTeam = normTeam(minion, state) || minionPos.team || '';
      const minionLane = minionPos.lane || minion.lane;

      for (let i = 0; i < units.length; i++) {
        const enemy = units[i];
        if (!enemy || enemy === minion || unwrap(enemy, state) === unwrappedMinion || isInactive(enemy, state)) continue;

        const enemyPos = getUnitPosition(enemy, state);
        const enemyTeam = normTeam(enemy, state) || enemyPos.team || '';
        if (enemyTeam && minionTeam && enemyTeam === minionTeam) continue;

        const eLane = enemyPos.lane || enemy.lane;
        if (minionLane && eLane) {
          if (engineArena && typeof engineArena.isSameLane === 'function') {
            if (!engineArena.isSameLane(minionLane, eLane)) continue;
          } else {
            const normA = minionLane.toString().toLowerCase();
            const normB = eLane.toString().toLowerCase();
            if ((normA.includes('left') || normA.includes('1')) !== (normB.includes('left') || normB.includes('1'))) continue;
          }
        }

        const eX = enemyPos.x !== undefined ? enemyPos.x : enemy.x;
        const eY = enemyPos.y !== undefined ? enemyPos.y : enemy.y;
        if (typeof eX !== 'number' || typeof eY !== 'number') continue;

        if (dist(mX, mY, eX, eY, state) <= expRadius + unitRadius(enemy, 18, state)) {
          if (engineCombat && typeof engineCombat.calculateAndApplyDamage === 'function') {
            engineCombat.calculateAndApplyDamage(
              minion,
              enemy,
              { baseDamageOverride: baseDmg, isAoE: true, isExplosion: true },
              state
            );
          } else {
            const curHP = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
              ? engineUnit.getHealthCurrent(enemy)
              : (enemy.main_stats?.health_current ?? enemy.health_current ?? 0);
            const newHP = Math.max(0, curHP - baseDmg);
            if (engineUnit && typeof engineUnit.syncHealth === 'function') {
              engineUnit.syncHealth(enemy, newHP);
            } else {
              enemy.health_current = newHP;
              enemy.isDead = newHP <= 0;
              if (enemy.main_stats) enemy.main_stats.health_current = newHP;
            }
          }
        }
      }

      // Spawn expanding shockwave ring via EngineVFX
      const shockwaveConfig = {
        x: mX,
        y: mY,
        radius: 10,
        maxRadius: expRadius,
        expandSpeed: expRadius / 0.3,
        duration: 0.3,
        life: 0.3,
        alpha: 0.8,
        fadeSpeed: 0.8 / 0.3,
        color: (config && config.color) || '#f97316',
        active: true
      };

      if (engineVFX && typeof engineVFX.spawnShockwave === 'function') {
        engineVFX.spawnShockwave(state, shockwaveConfig);
      } else {
        if (!Array.isArray(state.shockwaves)) state.shockwaves = [];
        state.shockwaves.push(shockwaveConfig);
      }

      // Spawn floating 'BOOM!' text via EngineVFX
      const boomTextConfig = {
        text: 'BOOM!',
        x: mX,
        y: mY - 20,
        color: '#f97316',
        fontSize: 20
      };

      if (engineVFX && typeof engineVFX.spawnFloatingText === 'function') {
        engineVFX.spawnFloatingText(state, boomTextConfig);
      } else if (typeof state.addFloatingText === 'function') {
        state.addFloatingText(boomTextConfig);
      } else {
        if (!Array.isArray(state.floatingTexts)) state.floatingTexts = [];
        state.floatingTexts.push(boomTextConfig);
      }
    },

    /**
     * Marks a minion as dead/despawned, zeroes its health via EngineUnit.syncHealth,
     * emits a 'minion_despawn' event, and invokes lifecycle callbacks safely.
     *
     * @param {Object} state - Simulation state object.
     * @param {Object} minion - Minion entity to despawn.
     * @param {string} [reason='DESPAWN'] - Despawn reason tag.
     */
    despawnMinion: function (state, minion, reason) {
      if (
        !minion ||
        minion._despawning ||
        minion.isDead ||
        minion.despawned ||
        minion.unit?.isDead ||
        minion.unit?.despawned
      ) {
        return;
      }

      minion._despawning = true;

      const engineUnit = resolveSubsystem('EngineUnit', state);
      const despawnReason = reason || 'DESPAWN';
      const minionPos = getUnitPosition(minion, state);

      if (engineUnit && typeof engineUnit.syncHealth === 'function') {
        engineUnit.syncHealth(minion, 0);
      } else {
        minion.isDead = true;
        minion.health_current = 0;
        if (minion.main_stats && typeof minion.main_stats === 'object') minion.main_stats.health_current = 0;
        if (minion.stats && typeof minion.stats === 'object') {
          minion.stats.isDead = true;
          minion.stats.health_current = 0;
        }
      }

      minion.isDead = true;
      minion.despawned = true;
      minion.despawnReason = despawnReason;
      if (minion.stats && typeof minion.stats === 'object') {
        minion.stats.isDead = true;
        minion.stats.despawned = true;
      }

      if (minion.unit && typeof minion.unit === 'object' && minion.unit !== minion) {
        minion.unit.isDead = true;
        minion.unit.despawned = true;
        minion.unit.despawnReason = despawnReason;
        minion.unit.health_current = 0;
        if (minion.unit.main_stats && typeof minion.unit.main_stats === 'object') minion.unit.main_stats.health_current = 0;
        if (minion.unit.stats && typeof minion.unit.stats === 'object') {
          minion.unit.stats.isDead = true;
          minion.unit.stats.despawned = true;
          minion.unit.stats.health_current = 0;
        }
      }

      if (state && Array.isArray(state.events)) {
        state.events.push({
          type: 'minion_despawn',
          unit: minion,
          minion: minion,
          reason: despawnReason,
          x: minionPos.x !== undefined ? minionPos.x : minion.x,
          y: minionPos.y !== undefined ? minionPos.y : minion.y
        });
      }

      const onDeathFn = typeof minion.onDeath === 'function'
        ? minion.onDeath
        : (minion.unit && typeof minion.unit.onDeath === 'function' ? minion.unit.onDeath : null);

      if (typeof onDeathFn === 'function') {
        try {
          onDeathFn.call(minion, state, minion, despawnReason);
        } catch (e) {
          console.error('[EngineSummon] Exception in minion onDeath callback:', e);
        }
      }

      const onDespawnFn = typeof minion.onDespawn === 'function'
        ? minion.onDespawn
        : (minion.unit && typeof minion.unit.onDespawn === 'function' ? minion.unit.onDespawn : null);

      if (typeof onDespawnFn === 'function') {
        try {
          onDespawnFn.call(minion, state, minion, despawnReason);
        } catch (e) {
          console.error('[EngineSummon] Exception in minion onDespawn callback:', e);
        }
      }
    }
  };

  return EngineSummon;
}));