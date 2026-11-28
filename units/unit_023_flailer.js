/**
 * unit_023_flailer.js - Unit 023: Flailer
 * Unit Module Definition
 *
 * Role: Bruiser
 * High Stats: attack_damage
 * Low Stats: attack_speed, attack_range (melee)
 * Ability: Chain Hold - Sends chains to all enemy units within the same lane,
 *          stunning them for 3.5 seconds and dragging them all towards the position of the caster.
 */

(function (root, factory) {
  const unitModule = factory();

  // AMD Module Registration
  if (typeof define === 'function' && define.amd) {
    define([], function () { return unitModule; });
  }
  // CommonJS / Node Module Registration
  else if (typeof module === 'object' && module.exports) {
    module.exports = unitModule;
  }

  // Universal Global Scope Registration
  const globalScope = (typeof globalThis !== 'undefined' && globalThis) ||
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global) ||
                      root;

  if (globalScope) {
    if (globalScope.SystemUnitRegistry && typeof globalScope.SystemUnitRegistry.register === 'function') {
      globalScope.SystemUnitRegistry.register(unitModule);
    }
    globalScope.Unit_023_Flailer = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves the active global scope safely across browser, worker, and Node environments.
   *
   * @returns {Object|null} Active global object or null.
   */
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined' && globalThis) return globalThis;
    if (typeof window !== 'undefined' && window) return window;
    if (typeof self !== 'undefined' && self) return self;
    if (typeof global !== 'undefined' && global) return global;
    return null;
  }

  /**
   * Resolves required engine subsystems from execution context, options,
   * simulation state, EngineAbilities.resolveEngineSubsystems, or global scope.
   *
   * @param {Object|null} simulationState - Active battle simulation state.
   * @param {Object|null} contextOrOptions - Execution context or cast options object.
   * @returns {{
   *   EngineArena: Object|null,
   *   EngineUnit: Object|null,
   *   EngineTargeting: Object|null,
   *   EngineStatus: Object|null,
   *   EngineVFX: Object|null,
   *   EngineAudio: Object|null
   * }} Resolved engine subsystem references.
   */
  function resolveSubsystems(simulationState, contextOrOptions) {
    const globalScope = getGlobalScope();
    const ctx = (contextOrOptions && typeof contextOrOptions === 'object') ? contextOrOptions : null;
    const state = (simulationState && typeof simulationState === 'object') ? simulationState : null;

    const EngineAbilities = (ctx && ctx.EngineAbilities) ||
                            (ctx && ctx.engines && ctx.engines.EngineAbilities) ||
                            (state && state.engines && state.engines.EngineAbilities) ||
                            (state && state.EngineAbilities) ||
                            (globalScope && globalScope.EngineAbilities) || null;

    const abilitiesSubsystems = (EngineAbilities && typeof EngineAbilities.resolveEngineSubsystems === 'function')
      ? (EngineAbilities.resolveEngineSubsystems(state) || {})
      : {};

    function pick(name) {
      return (ctx && ctx[name]) ||
             (ctx && ctx.engines && ctx.engines[name]) ||
             abilitiesSubsystems[name] ||
             (state && state.engines && state.engines[name]) ||
             (state && state[name]) ||
             (globalScope && globalScope[name]) ||
             null;
    }

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineTargeting: pick('EngineTargeting'),
      EngineStatus: pick('EngineStatus'),
      EngineVFX: pick('EngineVFX'),
      EngineAudio: pick('EngineAudio')
    };
  }

  /**
   * Evaluates whether a unit entity is dead, despawned, or breached.
   * Delegates to EngineUnit.isUnitInactive when available, with isolated fallback.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object|null} EngineUnit - Optional EngineUnit subsystem reference.
   * @returns {boolean} True if unit is inactive/dead.
   */
  function isEntityDead(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(unit);
    }
    if (!unit || typeof unit !== 'object') return true;
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return true;
    if (inner && (inner.isDead || inner.despawned || inner.breached || inner.hasReachedZone)) return true;
    if (typeof unit.health_current === 'number' && unit.health_current <= 0) return true;
    if (unit.main_stats && typeof unit.main_stats.health_current === 'number' && unit.main_stats.health_current <= 0) return true;
    if (unit.stats && typeof unit.stats.health_current === 'number' && unit.stats.health_current <= 0) return true;
    if (inner) {
      if (typeof inner.health_current === 'number' && inner.health_current <= 0) return true;
      if (inner.main_stats && typeof inner.main_stats.health_current === 'number' && inner.main_stats.health_current <= 0) return true;
    }
    return false;
  }

  /**
   * Normalizes and compares team identifiers ('user'|'player' vs 'enemy'|'ai').
   * Delegates to EngineArena.isSameTeam when available, with isolated fallback.
   *
   * @param {Object} u1 - First unit entity.
   * @param {Object} u2 - Second unit entity.
   * @param {Object|null} EngineArena - Optional EngineArena subsystem reference.
   * @returns {boolean} True if both units belong to the same team.
   */
  function isSameTeam(u1, u2, EngineArena) {
    if (!u1 || !u2) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return EngineArena.isSameTeam(u1, u2);
    }
    const raw1 = u1.team || u1.side || (u1.unit && (u1.unit.team || u1.unit.side)) || '';
    const raw2 = u2.team || u2.side || (u2.unit && (u2.unit.team || u2.unit.side)) || '';
    const t1 = String(raw1).trim().toLowerCase();
    const t2 = String(raw2).trim().toLowerCase();
    if (!t1 || !t2) return false;
    if (t1 === t2) return true;
    if ((t1 === 'user' || t1 === 'player') && (t2 === 'user' || t2 === 'player')) return true;
    if ((t1 === 'enemy' || t1 === 'ai') && (t2 === 'enemy' || t2 === 'ai')) return true;
    return false;
  }

  /**
   * Evaluates whether two units occupy the same battle lane.
   * Delegates to EngineArena.isSameLane (with getStandardizedLane / string fallback).
   *
   * @param {Object} u1 - First unit entity.
   * @param {Object} u2 - Second unit entity.
   * @param {Object|null} EngineArena - Optional EngineArena subsystem reference.
   * @param {number} [arenaWidth=1000] - Optional virtual arena width for coordinate fallback.
   * @returns {boolean} True if both units are in the same lane.
   */
  function isSameLane(u1, u2, EngineArena, arenaWidth) {
    if (!u1 || !u2) return false;
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(u1, u2);
    }
    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      const width = (typeof arenaWidth === 'number' && !isNaN(arenaWidth) && arenaWidth > 0) ? arenaWidth : 1000;
      return EngineArena.getStandardizedLane(u1, width) === EngineArena.getStandardizedLane(u2, width);
    }
    const raw1 = u1.lane || (u1.unit && u1.unit.lane) || '';
    const raw2 = u2.lane || (u2.unit && u2.unit.lane) || '';
    const l1 = String(raw1).trim().toLowerCase();
    const l2 = String(raw2).trim().toLowerCase();
    if (!l1 || !l2) return true;
    const norm1 = (l1.includes('left') || l1 === '1') ? 'left' : 'right';
    const norm2 = (l2.includes('left') || l2 === '1') ? 'left' : 'right';
    return norm1 === norm2;
  }

  /**
   * Extracts scaled physical collision radius for a unit entity.
   * Delegates to EngineArena.getUnitRadius when available, with isolated fallback.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object|null} EngineArena - Optional EngineArena subsystem reference.
   * @returns {number} Scaled collision radius in virtual coordinate units.
   */
  function getEntityRadius(unit, EngineArena) {
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(unit, 55);
    }
    if (!unit) return 55;
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    const baseRadius = (unit.model_config && typeof unit.model_config.radius === 'number' && !isNaN(unit.model_config.radius) && unit.model_config.radius > 0)
      ? unit.model_config.radius
      : ((typeof unit.radius === 'number' && !isNaN(unit.radius) && unit.radius > 0)
        ? unit.radius
        : ((inner && inner.model_config && typeof inner.model_config.radius === 'number' && inner.model_config.radius > 0)
          ? inner.model_config.radius
          : ((inner && typeof inner.radius === 'number' && inner.radius > 0) ? inner.radius : 55)));

    const scale = (unit.model_config && typeof unit.model_config.scale === 'number' && !isNaN(unit.model_config.scale) && unit.model_config.scale > 0)
      ? unit.model_config.scale
      : ((typeof unit.scale === 'number' && !isNaN(unit.scale) && unit.scale > 0)
        ? unit.scale
        : ((inner && inner.model_config && typeof inner.model_config.scale === 'number' && inner.model_config.scale > 0)
          ? inner.model_config.scale
          : ((inner && typeof inner.scale === 'number' && inner.scale > 0) ? inner.scale : 1.0)));

    return baseRadius * scale;
  }

  /**
   * Resolves canonical unit identifier via EngineUnit.getUnitId with safe fallback.
   *
   * @param {Object} unit - Target unit entity.
   * @param {Object|null} EngineUnit - Optional EngineUnit subsystem reference.
   * @returns {string|number|null} Canonical unit ID or null.
   */
  function resolveUnitId(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(unit);
    }
    if (!unit || typeof unit !== 'object') return null;
    return unit.instanceId ||
           unit.id ||
           (unit.unit && (unit.unit.instanceId || unit.unit.id)) ||
           null;
  }

  /**
   * Computes Euclidean distance between two unit entities via EngineArena.getDistance with fallback.
   *
   * @param {Object} u1 - First unit entity.
   * @param {Object} u2 - Second unit entity.
   * @param {Object|null} EngineArena - Optional EngineArena subsystem reference.
   * @returns {number} Euclidean distance in virtual pixels.
   */
  function getDistanceBetween(u1, u2, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(u1, u2);
    }
    const x1 = (u1 && typeof u1.x === 'number') ? u1.x : 0;
    const y1 = (u1 && typeof u1.y === 'number') ? u1.y : 0;
    const x2 = (u2 && typeof u2.x === 'number') ? u2.x : 0;
    const y2 = (u2 && typeof u2.y === 'number') ? u2.y : 0;
    return Math.hypot(x2 - x1, y2 - y1);
  }

  const abilityData = {
    chain_hold: {
      id: 'chain_hold',
      ability_name: 'Chain Hold',
      ability_description: 'Stuns all same-lane enemies for 3.5s and pulls them toward self.',
      cooldown: 18.0,
      castRange: 15, // 15 is Full-lane reach in grid units
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'ability_cast',

      statusParams: {
        id: 'chain_hold_stun',
        name: 'Chain Hold',
        ccType: 'stun',
        duration: 3.5,
        isCrowdControl: true,
        tags: ['Debuff', 'CrowdControl', 'Stun']
      },

      pullParams: {
        pullSpeed: 650,
        pullDuration: 0.60,
        stopBuffer: 4
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(simulationState, options);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;
        const EngineTargeting = subsystems.EngineTargeting;

        if (isEntityDead(caster, EngineUnit)) return false;

        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) || 1000;
        const sameLaneOnly = !mergedConfig || mergedConfig.sameLaneOnly !== false;
        const canTargetStealth = Boolean(
          (mergedConfig && mergedConfig.canTargetStealth) ||
          (options && options.canTargetStealth) ||
          (caster && caster.detectsStealth)
        );

        const units = (simulationState && (simulationState.units || simulationState.entities))
          ? (simulationState.units || simulationState.entities)
          : (target && !isEntityDead(target, EngineUnit) ? [target] : []);

        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (isEntityDead(u, EngineUnit) || isSameTeam(caster, u, EngineArena)) continue;

          if (!canTargetStealth) {
            if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
              if (!EngineTargeting.isTargetable(u, caster)) continue;
            } else if (u.isStealthed || u.stealth) {
              continue;
            }
          }

          if (!sameLaneOnly || isSameLane(caster, u, EngineArena, arenaWidth)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        context = context || {};
        mergedConfig = mergedConfig || this;

        const subsystems = resolveSubsystems(simulationState, context);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;
        const EngineTargeting = subsystems.EngineTargeting;
        const EngineStatus = subsystems.EngineStatus;
        const EngineVFX = subsystems.EngineVFX;
        const EngineAudio = subsystems.EngineAudio;

        // 1. Trigger Visual Banner & Full-Lane Rectangular Telegraph
        const bannerPayload = {
          text: 'CHAIN HOLD',
          icon: '⛓️',
          caster: caster,
          duration: 1.4
        };
        if (typeof context.createBanner === 'function') {
          context.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        const telegraphPayload = {
          shape: 'rectangle',
          caster: caster,
          coverage: 'caster_lane',
          duration: 0.65,
          color: 'rgba(148, 163, 184, 0.45)',
          strokeColor: '#cbd5e1'
        };
        if (typeof context.createTelegraph === 'function') {
          context.createTelegraph(telegraphPayload);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphPayload);
        }

        // Only trigger fallback audio when invoked standalone without EngineAbilities ExecutionContext
        const hasExecutionContext = Boolean(
          context &&
          (context.engines || typeof context.createBanner === 'function' || typeof context.createTelegraph === 'function')
        );
        if (!hasExecutionContext && EngineAudio && typeof EngineAudio.triggerEvent === 'function') {
          const posX = (typeof caster.x === 'number' && !isNaN(caster.x)) ? caster.x : 500;
          EngineAudio.triggerEvent('ability_cast', { caster: caster, x: posX });
        }

        // 2. Acquire All Living, Targetable Enemy Units in the Same Lane
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) || 1000;
        const unitsList = (simulationState && (simulationState.units || simulationState.entities))
          ? (simulationState.units || simulationState.entities)
          : (target && !isEntityDead(target, EngineUnit) ? [target] : []);

        const sameLaneOnly = mergedConfig.sameLaneOnly !== false;
        const canTargetStealth = Boolean(
          (mergedConfig && mergedConfig.canTargetStealth) ||
          (context && context.canTargetStealth) ||
          (caster && caster.detectsStealth)
        );
        const enemies = [];

        for (let i = 0; i < unitsList.length; i++) {
          const unit = unitsList[i];
          if (isEntityDead(unit, EngineUnit) || isSameTeam(caster, unit, EngineArena)) continue;

          if (!canTargetStealth) {
            if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
              if (!EngineTargeting.isTargetable(unit, caster)) continue;
            } else if (unit.isStealthed || unit.stealth) {
              continue;
            }
          }

          if (sameLaneOnly && !isSameLane(caster, unit, EngineArena, arenaWidth)) continue;
          enemies.push(unit);
        }

        const casterId = resolveUnitId(caster, EngineUnit);
        const casterRadius = getEntityRadius(caster, EngineArena);
        const pullCfg = mergedConfig.pullParams || { pullSpeed: 650, pullDuration: 0.60, stopBuffer: 4 };
        const pullSpeed = typeof pullCfg.pullSpeed === 'number' ? pullCfg.pullSpeed : 650;
        const pullDuration = typeof pullCfg.pullDuration === 'number' ? pullCfg.pullDuration : 0.60;
        const stopBuffer = typeof pullCfg.stopBuffer === 'number' ? pullCfg.stopBuffer : 4;

        let hookedCount = 0;
        let closestEnemy = null;
        let closestDist = Infinity;

        // 3. Stun (3.5s), Attach Forced Drag Vector, and Spawn Chain Tether Beams
        for (let i = 0; i < enemies.length; i++) {
          const enemy = enemies[i];
          const enemyId = resolveUnitId(enemy, EngineUnit);
          const enemyRadius = getEntityRadius(enemy, EngineArena);
          const stopDistance = casterRadius + enemyRadius + stopBuffer;

          const forcedPullData = {
            casterId: casterId,
            targetId: enemyId,
            target: caster,
            caster: caster,
            targetX: caster.x,
            targetY: caster.y,
            speed: pullSpeed,
            duration: pullDuration,
            remainingDuration: pullDuration,
            stopDistance: stopDistance
          };

          // Apply 3.5s Stun via EngineStatus and respect CC immunity
          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
            const stunConfig = Object.assign({
              id: 'chain_hold_stun',
              name: 'Chain Hold',
              ccType: 'stun',
              duration: 3.5,
              isCrowdControl: true,
              tags: ['Debuff', 'CrowdControl', 'Stun']
            }, mergedConfig.statusParams || {}, {
              forcedPull: forcedPullData
            });

            const statusInstance = EngineStatus.applyStatusEffect(enemy, stunConfig, caster, simulationState);
            if (!statusInstance) {
              continue;
            }
            enemy.forcedPull = forcedPullData;
          } else {
            enemy.forcedPull = forcedPullData;
            enemy.isStunned = true;
            enemy.isIncapacitated = true;
            enemy.isHardCC = true;
            enemy.isControlRestricted = true;
            enemy.isMoveRestricted = true;
            enemy.isAttackRestricted = true;
            enemy.isCastRestricted = true;
          }

          hookedCount++;

          // Spawn dynamic chain tether beam from caster to hooked enemy
          if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
            EngineVFX.spawnBeam(simulationState, {
              type: 'chain',
              caster: caster,
              target: enemy,
              isChain: true,
              isTether: true,
              color: '#cbd5e1',
              width: 3.5,
              alpha: 0.95,
              duration: pullDuration + 0.2
            });
          } else if (simulationState) {
            if (!Array.isArray(simulationState.beams)) {
              simulationState.beams = [];
            }
            simulationState.beams.push({
              id: 'beam_chain_hold_' + Date.now() + '_' + i,
              type: 'chain',
              caster: caster,
              source: caster,
              target: enemy,
              casterId: casterId,
              targetId: enemyId,
              startX: (typeof caster.x === 'number') ? caster.x : 0,
              startY: (typeof caster.y === 'number') ? caster.y : 0,
              endX: (typeof enemy.x === 'number') ? enemy.x : 0,
              endY: (typeof enemy.y === 'number') ? enemy.y : 0,
              isChain: true,
              isTether: true,
              color: '#cbd5e1',
              width: 3.5,
              alpha: 0.95,
              duration: pullDuration + 0.2,
              maxDuration: pullDuration + 0.2,
              active: true
            });
          }

          const dist = getDistanceBetween(caster, enemy, EngineArena);
          if (dist < closestDist) {
            closestDist = dist;
            closestEnemy = enemy;
          }
        }

        // Focus Flailer's melee target onto the closest hooked enemy
        if (closestEnemy) {
          caster.target = closestEnemy;
          caster.currentTarget = closestEnemy;
          caster.activeTarget = closestEnemy;
          if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
            EngineUnit.syncStats(caster);
          }
        }

        return { success: true, hookedTargets: hookedCount };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '023',
    name: 'Flailer',
    icon: '⛓️',
    role: 'bruiser',
    description: "Pair with AoE carries to stun & yank the whole lane for 3.5s, collapsing backliners & channels. Weak solo, vs disarms, CC immunity, stealth & swarms.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: attack_damage | Low: attack_speed, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 450,
      health_current: 450,
      attack_damage: 30,
      attack_speed: 0.40,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 40,
      defense: 20
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Melee unit (attack_range = 1) -> projectile is null
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));