/**
 * engine_core.js - Battle Simulation Orchestrator
 *
 * Sole responsibility:
 * - Master simulation state initialization (init)
 * - Deterministic frame tick orchestration (run)
 * - Sudden-death periodic life decay
 * - Victory/defeat evaluation & frame cleanup
 *
 * Delegates geometry/slots to EngineArena, unit instantiation/normalization to EngineUnit,
 * logging/formatting to EngineLogger, and frame subsystems to EngineStatus, EngineHazards,
 * EngineAbilities, EngineMovement, EngineCombat, EngineProjectile, EngineSummon, EngineVFX,
 * EngineAudio, and EngineRendering.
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

  if (globalScope) { globalScope.EngineCore = moduleExport; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineCore = moduleExport; }
  if (typeof window !== 'undefined') { window.EngineCore = moduleExport; }
  if (typeof self !== 'undefined') { self.EngineCore = moduleExport; }
  if (typeof global !== 'undefined') { global.EngineCore = moduleExport; }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* ==========================================================================
     SECTION 1: PRIVATE STATE
     ========================================================================== */

  /**
   * Master Battle Simulation Data object reference.
   * Holds entities, suspended units, projectiles, hazards, barricades, lane waves, weathers, particle pools, combat state, and canvas refs.
   * @type {Object|null}
   */
  let activeBattleData = null;

  /**
   * Cached references to the active battle <canvas> element and its 2D rendering context.
   * Used as fallbacks during cleanup when state references are partial or cleared.
   * @type {HTMLCanvasElement|null}
   */
  let lastCanvas = null;

  /**
   * @type {CanvasRenderingContext2D|null}
   */
  let lastCtx = null;

  /**
   * Diagnostic flag tracking whether a missing EngineAbilities warning has been emitted during run tick.
   * @type {boolean}
   */
  let hasWarnedMissingEngineAbilities = false;

  /* ==========================================================================
     SECTION 2: INTERNAL HELPER FUNCTIONS
     ========================================================================== */

  /**
   * Resolves sub-engine module references across globalThis, window, self, or global environment.
   *
   * @param {string} engineName - Module identifier (e.g. 'EngineArena', 'EngineUnit', 'EngineLogger').
   * @returns {Object|null} Sub-engine instance if loaded, or null.
   */
  function getSubEngine(engineName) {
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
   * Normalizes, clamps, and rounds both user and enemy current life and max life to whole integers,
   * synchronizing them across flat state fields (`user_life`, `user_max_life`, `enemy_life`, `enemy_max_life`)
   * and nested team objects (`state.user`, `state.enemy`).
   *
   * @param {Object|null} state - Battle simulation state object.
   */
  function syncAndRoundTeamLives(state) {
    if (!state || typeof state !== 'object') return;

    const rawUserMaxLife = (typeof state.user_max_life === 'number' && Number.isFinite(state.user_max_life))
      ? state.user_max_life
      : ((state.user && typeof state.user === 'object' && typeof state.user.max_life === 'number' && Number.isFinite(state.user.max_life))
          ? state.user.max_life
          : 1000);
    const userMaxLife = Math.max(0, Math.round(rawUserMaxLife));

    const rawEnemyMaxLife = (typeof state.enemy_max_life === 'number' && Number.isFinite(state.enemy_max_life))
      ? state.enemy_max_life
      : ((state.enemy && typeof state.enemy === 'object' && typeof state.enemy.max_life === 'number' && Number.isFinite(state.enemy.max_life))
          ? state.enemy.max_life
          : 1000);
    const enemyMaxLife = Math.max(0, Math.round(rawEnemyMaxLife));

    const rawUserLife = (typeof state.user_life === 'number' && Number.isFinite(state.user_life))
      ? state.user_life
      : ((state.user && typeof state.user === 'object' && typeof state.user.current_life === 'number' && Number.isFinite(state.user.current_life))
          ? state.user.current_life
          : userMaxLife);
    const userLife = Math.min(userMaxLife, Math.max(0, Math.round(rawUserLife)));

    const rawEnemyLife = (typeof state.enemy_life === 'number' && Number.isFinite(state.enemy_life))
      ? state.enemy_life
      : ((state.enemy && typeof state.enemy === 'object' && typeof state.enemy.current_life === 'number' && Number.isFinite(state.enemy.current_life))
          ? state.enemy.current_life
          : enemyMaxLife);
    const enemyLife = Math.min(enemyMaxLife, Math.max(0, Math.round(rawEnemyLife)));

    state.user_life = userLife;
    state.user_max_life = userMaxLife;
    state.enemy_life = enemyLife;
    state.enemy_max_life = enemyMaxLife;

    if (state.user && typeof state.user === 'object') {
      state.user.current_life = state.user_life;
      state.user.max_life = state.user_max_life;
    }
    if (state.enemy && typeof state.enemy === 'object') {
      state.enemy.current_life = state.enemy_life;
      state.enemy.max_life = state.enemy_max_life;
    }
  }

  /**
   * Clears all active VFX pools/collections and wipes the physical <canvas> backing buffer
   * to prevent residual pixels or lingering effects from persisting across battle rounds.
   *
   * @param {Object|null} state - Battle simulation state containing optional canvas/ctx and VFX collections.
   */
  function clearPhysicalCanvasAndVFX(state) {
    if (state && Array.isArray(state.laneWaves)) {
      state.laneWaves.length = 0;
    }
    if (state && Array.isArray(state.weathers)) {
      state.weathers.length = 0;
    }

    const EngineVFX = getSubEngine('EngineVFX');
    if (EngineVFX) {
      if (typeof EngineVFX.clearAllVFX === 'function') {
        EngineVFX.clearAllVFX(state);
      }
      if (typeof EngineVFX.resetPool === 'function') {
        EngineVFX.resetPool();
      }
    }

    let canvas = (state && state.canvas) || lastCanvas || null;
    if (!canvas && state && state.canvasId && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      canvas = document.getElementById(state.canvasId);
    }

    let ctx = (state && state.ctx) || lastCtx || null;
    if (!ctx && canvas && typeof canvas.getContext === 'function') {
      try {
        ctx = canvas.getContext('2d');
      } catch (err) {
        ctx = null;
      }
    }
    if (!canvas && ctx && ctx.canvas) {
      canvas = ctx.canvas;
    }

    const EngineRendering = getSubEngine('EngineRendering');
    if (EngineRendering && typeof EngineRendering.clearCanvas === 'function') {
      try {
        EngineRendering.clearCanvas(ctx || canvas);
      } catch (err) {
        // Isolate optional EngineRendering.clearCanvas errors in headless/mock environments
      }
    }

    if (ctx && ctx.canvas && typeof ctx.clearRect === 'function') {
      if (typeof ctx.save === 'function') {
        ctx.save();
      }
      if (typeof ctx.setTransform === 'function') {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      if (typeof ctx.restore === 'function') {
        ctx.restore();
      }
    }
  }

  /**
   * Resolves a normalized owner label ('User', 'Enemy', or 'Unknown') via EngineArena.getNormalizedTeam.
   *
   * @param {Object} unit - Unit or entity object.
   * @returns {string} Normalized team owner string ('User', 'Enemy', or 'Unknown').
   */
  function getUnitOwnerLabel(unit) {
    if (!unit) return 'Unknown';

    const EngineArena = getSubEngine('EngineArena');
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      const normalized = EngineArena.getNormalizedTeam(unit);
      if (normalized === 'user') return 'User';
      if (normalized === 'enemy') return 'Enemy';
    }

    return 'Unknown';
  }

  /**
   * Formats a unit reference into standard `[Owner] UnitName` string representation.
   *
   * @param {Object} unit - Unit or entity object.
   * @returns {string} Formatted unit owner label string (e.g. '[User] Knight').
   */
  function formatUnitWithOwner(unit) {
    if (!unit) return '[Unknown] Unknown Unit';
    const owner = getUnitOwnerLabel(unit);
    let name = unit.name || unit.id;
    if (!name && unit.unit && typeof unit.unit === 'object') {
      name = unit.unit.name || unit.unit.id;
    }
    name = name || 'Unknown Unit';
    return `[${owner}] ${name}`;
  }

  /**
   * Triggers on-death passives, deactivates active passives, clears status effects on death
   * (invoking onRemove callbacks and detaching/killing linked attached units), interrupts active casts/channels,
   * finalizes cleanup for any attached units killed during host death callbacks, emits unit_death events,
   * and purges dead units (isDead === true) and expired projectiles/hazards/laneWaves/weathers
   * from simulation state while preserving any new living entities spawned during death passive callbacks.
   * Inspects only active battlefield entities (`entities` / `units`) and ignores `_suspendedUnits`.
   *
   * @param {Object} battleData - Active master simulation data object.
   */
  function cleanupDeadEntities(battleData) {
    if (!battleData) return;

    const EnginePassives = getSubEngine('EnginePassives');
    const EngineStatus =
      (battleData.engines && battleData.engines.EngineStatus) ||
      battleData.EngineStatus ||
      getSubEngine('EngineStatus');
    const suspendedUnits = Array.isArray(battleData._suspendedUnits) ? battleData._suspendedUnits : null;
    const hasInitialEntitiesArray = Array.isArray(battleData.entities);
    const hasInitialUnitsArray = Array.isArray(battleData.units);

    if (hasInitialEntitiesArray || hasInitialUnitsArray) {
      // Capture a deduplicated snapshot of pre-cleanup entities so newly spawned living
      // entities added during on-death passive callbacks can be safely preserved, and any
      // attached units killed during host onRemove callbacks can be finalized in the same tick.
      const preCleanupUnits = [];
      const snapshotSet = new Set();

      if (hasInitialEntitiesArray) {
        battleData.entities.forEach(function (unit) {
          if (unit && !snapshotSet.has(unit)) {
            snapshotSet.add(unit);
            preCleanupUnits.push(unit);
          }
        });
      }
      if (hasInitialUnitsArray && battleData.units !== battleData.entities) {
        battleData.units.forEach(function (unit) {
          if (unit && !snapshotSet.has(unit)) {
            snapshotSet.add(unit);
            preCleanupUnits.push(unit);
          }
        });
      }

      const isUnitSuspended = function (unit, unwrappedUnit) {
        if (!suspendedUnits) return false;
        return (
          suspendedUnits.indexOf(unit) !== -1 ||
          (unwrappedUnit != null && suspendedUnits.indexOf(unwrappedUnit) !== -1)
        );
      };

      const deactivateUnitPassives = function (unit, unwrappedUnit) {
        const passiveStateMap = (unit.passiveState && typeof unit.passiveState === 'object')
          ? unit.passiveState
          : (unwrappedUnit && unwrappedUnit.passiveState && typeof unwrappedUnit.passiveState === 'object'
              ? unwrappedUnit.passiveState
              : null);

        if (passiveStateMap) {
          Object.keys(passiveStateMap).forEach(function (abilityId) {
            const pState = passiveStateMap[abilityId];
            if (pState && pState.active && EnginePassives && typeof EnginePassives.deactivatePassive === 'function') {
              const abilityDef = (unit.ability && unit.ability[abilityId]) ||
                                 (unwrappedUnit && unwrappedUnit.ability && unwrappedUnit.ability[abilityId]);
              try {
                EnginePassives.deactivatePassive(
                  unit,
                  abilityId,
                  abilityDef,
                  null,
                  battleData,
                  pState
                );
              } catch (err) {
                // Isolate passive deactivation callback failures during dead-entity cleanup
              }
            }
          });
        }
      };

      const clearUnitStatusesOnDeath = function (unit, unwrappedUnit) {
        if (EngineStatus && typeof EngineStatus.clearStatusesOnDeath === 'function') {
          try {
            EngineStatus.clearStatusesOnDeath(unit, battleData);
          } catch (err) {
            // Isolate status death cleanup callback failures during dead-entity cleanup
          }
        } else {
          const statusLists = [];
          if (Array.isArray(unit.statusEffects)) {
            statusLists.push(unit.statusEffects);
          }
          if (unwrappedUnit && Array.isArray(unwrappedUnit.statusEffects) && unwrappedUnit.statusEffects !== unit.statusEffects) {
            statusLists.push(unwrappedUnit.statusEffects);
          }

          if (statusLists.length > 0) {
            const processedStatuses = new Set();
            statusLists.forEach(function (list) {
              const snapshot = list.slice();
              list.length = 0;
              snapshot.forEach(function (status) {
                if (!status || typeof status !== 'object' || processedStatuses.has(status)) return;
                processedStatuses.add(status);
                if (!status._onRemoveCalled) {
                  status._onRemoveCalled = true;
                  if (typeof status.onRemove === 'function') {
                    try {
                      status.onRemove(unit, status, battleData);
                    } catch (err) {
                      // Isolate status onRemove callback failures during dead-entity cleanup
                    }
                  }
                }
              });
            });
          }

          if (EngineStatus && typeof EngineStatus.updateControlFlags === 'function') {
            try {
              EngineStatus.updateControlFlags(unit);
            } catch (err) {
              // Isolate control flag refresh failures during dead-entity cleanup
            }
          }
        }
      };

      const clearUnitAttachmentRefs = function (unit, unwrappedUnit) {
        if (
          unit.isAttached === true ||
          unit.attachedTo != null ||
          unit.attachedTarget != null ||
          (unwrappedUnit && (
            unwrappedUnit.isAttached === true ||
            unwrappedUnit.attachedTo != null ||
            unwrappedUnit.attachedTarget != null
          ))
        ) {
          unit.isAttached = false;
          unit.attachedTo = null;
          unit.attachedTarget = null;
          if (unit.attachedAllyId !== undefined) {
            unit.attachedAllyId = null;
          }
          if (unwrappedUnit) {
            unwrappedUnit.isAttached = false;
            unwrappedUnit.attachedTo = null;
            unwrappedUnit.attachedTarget = null;
            if (unwrappedUnit.attachedAllyId !== undefined) {
              unwrappedUnit.attachedAllyId = null;
            }
          }
        }
      };

      const interruptUnitCastsAndChannels = function (unit, unwrappedUnit) {
        const hasActiveCast = Boolean(
          unit.isCasting || unit.currentCast || unit.castState ||
          (unwrappedUnit && (unwrappedUnit.isCasting || unwrappedUnit.currentCast || unwrappedUnit.castState))
        );

        if (hasActiveCast) {
          const castState =
            unit.currentCast || unit.castState ||
            (unwrappedUnit && (unwrappedUnit.currentCast || unwrappedUnit.castState)) ||
            null;
          const castAbilityId = (castState && castState.abilityId) || null;
          unit.isCasting = false;
          if (unit.castTimer !== undefined) unit.castTimer = 0;
          if (unit.currentCast !== undefined) unit.currentCast = null;
          if (unit.castState !== undefined) unit.castState = null;
          if (unwrappedUnit) {
            unwrappedUnit.isCasting = false;
            if (unwrappedUnit.castTimer !== undefined) unwrappedUnit.castTimer = 0;
            if (unwrappedUnit.currentCast !== undefined) unwrappedUnit.currentCast = null;
            if (unwrappedUnit.castState !== undefined) unwrappedUnit.castState = null;
          }

          try {
            if (castState && typeof castState.onInterrupt === 'function') {
              castState.onInterrupt(unit, 'CASTER_DEAD');
            } else if (castAbilityId && unit.ability?.[castAbilityId] && typeof unit.ability[castAbilityId].onInterrupt === 'function') {
              unit.ability[castAbilityId].onInterrupt(unit, 'CASTER_DEAD');
            } else if (castAbilityId && unwrappedUnit?.ability?.[castAbilityId] && typeof unwrappedUnit.ability[castAbilityId].onInterrupt === 'function') {
              unwrappedUnit.ability[castAbilityId].onInterrupt(unit, 'CASTER_DEAD');
            } else if (typeof unit.onInterrupt === 'function') {
              unit.onInterrupt(unit, 'CASTER_DEAD');
            } else if (unwrappedUnit && typeof unwrappedUnit.onInterrupt === 'function') {
              unwrappedUnit.onInterrupt(unit, 'CASTER_DEAD');
            }
          } catch (err) {
            // Isolate cast interrupt callback failures during dead-entity cleanup
          }

          if (Array.isArray(battleData.events)) {
            battleData.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: castAbilityId,
              reason: 'CASTER_DEAD',
              x: unit.x,
              y: unit.y
            });
          }
        }

        const hasActiveChannel = Boolean(
          unit.isChanneling || unit.currentChannel || unit.channelState ||
          (unwrappedUnit && (unwrappedUnit.isChanneling || unwrappedUnit.currentChannel || unwrappedUnit.channelState))
        );

        if (hasActiveChannel) {
          const channelState =
            unit.currentChannel || unit.channelState ||
            (unwrappedUnit && (unwrappedUnit.currentChannel || unwrappedUnit.channelState)) ||
            null;
          const channelAbilityId = (channelState && channelState.abilityId) || null;
          unit.isChanneling = false;
          if (unit.channelTimer !== undefined) unit.channelTimer = 0;
          if (unit.currentChannel !== undefined) unit.currentChannel = null;
          if (unit.channelState !== undefined) unit.channelState = null;
          if (unwrappedUnit) {
            unwrappedUnit.isChanneling = false;
            if (unwrappedUnit.channelTimer !== undefined) unwrappedUnit.channelTimer = 0;
            if (unwrappedUnit.currentChannel !== undefined) unwrappedUnit.currentChannel = null;
            if (unwrappedUnit.channelState !== undefined) unwrappedUnit.channelState = null;
          }

          try {
            if (channelState && typeof channelState.onInterrupt === 'function') {
              channelState.onInterrupt(unit, 'CASTER_DEAD');
            } else if (channelAbilityId && unit.ability?.[channelAbilityId] && typeof unit.ability[channelAbilityId].onInterrupt === 'function') {
              unit.ability[channelAbilityId].onInterrupt(unit, 'CASTER_DEAD');
            } else if (channelAbilityId && unwrappedUnit?.ability?.[channelAbilityId] && typeof unwrappedUnit.ability[channelAbilityId].onInterrupt === 'function') {
              unwrappedUnit.ability[channelAbilityId].onInterrupt(unit, 'CASTER_DEAD');
            } else if (typeof unit.onInterrupt === 'function') {
              unit.onInterrupt(unit, 'CASTER_DEAD');
            } else if (unwrappedUnit && typeof unwrappedUnit.onInterrupt === 'function') {
              unwrappedUnit.onInterrupt(unit, 'CASTER_DEAD');
            }
          } catch (err) {
            // Isolate channel interrupt callback failures during dead-entity cleanup
          }

          if (Array.isArray(battleData.events)) {
            battleData.events.push({
              type: 'ability_interrupt',
              unit: unit,
              caster: unit,
              abilityId: channelAbilityId,
              reason: 'CASTER_DEAD',
              x: unit.x,
              y: unit.y
            });
          }
        }
      };

      const emitUnitDeathOnce = function (unit, unwrappedUnit) {
        const alreadyEmitted = Boolean(
          unit._deathEventEmitted ||
          (unwrappedUnit && unwrappedUnit._deathEventEmitted)
        );
        if (!alreadyEmitted) {
          unit._deathEventEmitted = true;
          if (unwrappedUnit) {
            unwrappedUnit._deathEventEmitted = true;
          }
          if (Array.isArray(battleData.events)) {
            battleData.events.push({
              type: 'unit_death',
              unit: unit,
              x: unit.x,
              y: unit.y
            });
          }
        }
      };

      // Collect initial dead units snapshot prior to triggering on-death / onRemove callbacks
      const deadUnits = preCleanupUnits.filter(function (unit) {
        if (!unit) return false;
        const unwrappedUnit = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit))
          ? unit.unit
          : null;
        if (isUnitSuspended(unit, unwrappedUnit)) return false;
        return Boolean(unit.isDead === true || (unwrappedUnit && unwrappedUnit.isDead === true));
      });

      const processedDeadUnits = new Set();

      // Initial deadUnits cleanup pass
      deadUnits.forEach(function (unit) {
        if (!unit || processedDeadUnits.has(unit)) return;
        processedDeadUnits.add(unit);

        const unwrappedDeadUnit = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit))
          ? unit.unit
          : null;

        const isDespawnedOrBreached = Boolean(
          unit.despawned ||
          unit.breached ||
          (unwrappedDeadUnit && (unwrappedDeadUnit.despawned || unwrappedDeadUnit.breached))
        );

        // Trigger on-death passive abilities before deactivating passive states
        if (
          EnginePassives &&
          typeof EnginePassives.triggerOnDeathPassives === 'function' &&
          !isDespawnedOrBreached
        ) {
          try {
            EnginePassives.triggerOnDeathPassives(unit, battleData);
          } catch (err) {
            // Isolate on-death passive callback failures during dead-entity cleanup
          }
        }

        // Deactivate any active passive abilities before purging the dead entity
        deactivateUnitPassives(unit, unwrappedDeadUnit);

        // Clear status effects on death so status onRemove callbacks fire and attached units separate/die immediately
        clearUnitStatusesOnDeath(unit, unwrappedDeadUnit);

        // Clear attachment references if the dead unit itself was attached to a host
        clearUnitAttachmentRefs(unit, unwrappedDeadUnit);

        // Cleanly reset active wind-up cast and channel states
        interruptUnitCastsAndChannels(unit, unwrappedDeadUnit);

        // Emit unit_death once
        emitUnitDeathOnce(unit, unwrappedDeadUnit);
      });

      // Secondary cleanup pass: inspect preCleanupUnits for any attached unit that became dead
      // (u.isDead === true or u.unit?.isDead === true) during the on-death / onRemove callbacks.
      let foundNewlyDeadUnit = true;
      while (foundNewlyDeadUnit) {
        foundNewlyDeadUnit = false;
        preCleanupUnits.forEach(function (u) {
          if (!u || processedDeadUnits.has(u)) return;
          const unwrappedNewlyDead = (u.unit && typeof u.unit === 'object' && !Array.isArray(u.unit))
            ? u.unit
            : null;
          if (isUnitSuspended(u, unwrappedNewlyDead)) return;

          const becameDead = Boolean(u.isDead === true || (unwrappedNewlyDead && unwrappedNewlyDead.isDead === true));
          if (!becameDead) return;

          processedDeadUnits.add(u);
          foundNewlyDeadUnit = true;

          // Deactivate any active passives on the newly-killed attached unit
          deactivateUnitPassives(u, unwrappedNewlyDead);

          // Clear any remaining status effects and attachment references
          clearUnitStatusesOnDeath(u, unwrappedNewlyDead);
          clearUnitAttachmentRefs(u, unwrappedNewlyDead);

          // Interrupt any active casts/channels
          interruptUnitCastsAndChannels(u, unwrappedNewlyDead);

          // Emit 'unit_death' once if !_deathEventEmitted
          emitUnitDeathOnce(u, unwrappedNewlyDead);
        });
      }

      // Rebuild active entity list retaining surviving pre-cleanup units AND any new living
      // entities spawned onto battleData.entities / battleData.units during death passive callbacks,
      // while excluding all dead units (including attached units killed during host death).
      const retainedEntities = [];
      const retainedSet = new Set();

      const retainIfLivingActive = function (candidate) {
        if (!candidate || retainedSet.has(candidate)) return;
        if (suspendedUnits && (suspendedUnits.indexOf(candidate) !== -1 || (candidate.unit && suspendedUnits.indexOf(candidate.unit) !== -1))) {
          return;
        }
        if (candidate.isDead) return;
        if (candidate.unit && typeof candidate.unit === 'object' && candidate.unit.isDead) return;
        retainedSet.add(candidate);
        retainedEntities.push(candidate);
      };

      preCleanupUnits.forEach(retainIfLivingActive);
      if (Array.isArray(battleData.entities)) {
        battleData.entities.forEach(retainIfLivingActive);
      }
      if (Array.isArray(battleData.units) && battleData.units !== battleData.entities) {
        battleData.units.forEach(retainIfLivingActive);
      }

      const hasPostEntitiesArray = Array.isArray(battleData.entities);
      const hasPostUnitsArray = Array.isArray(battleData.units);
      const unitsWasSeparateArray = hasPostEntitiesArray && hasPostUnitsArray && battleData.units !== battleData.entities;

      if (hasPostEntitiesArray) {
        battleData.entities = retainedEntities;
      } else if (hasPostUnitsArray) {
        battleData.units = retainedEntities;
      }

      if (unitsWasSeparateArray) {
        battleData.units = retainedEntities.slice();
      }
    }

    if (Array.isArray(battleData.projectiles)) {
      battleData.projectiles = battleData.projectiles.filter(function (proj) {
        return proj && !proj.isDead && !proj.expired;
      });
    }

    const filterHazard = function (h) {
      if (!h || h.expired === true || h.isDead === true) return false;
      if (typeof h.duration === 'number' && h.duration <= 0) return false;
      return true;
    };

    if (Array.isArray(battleData.groundHazards)) {
      battleData.groundHazards = battleData.groundHazards.filter(filterHazard);
    }
    if (Array.isArray(battleData.hazards) && battleData.hazards !== battleData.groundHazards) {
      battleData.hazards = battleData.hazards.filter(filterHazard);
    }

    if (Array.isArray(battleData.laneWaves)) {
      const activeLaneWaves = battleData.laneWaves.filter(function (w) {
        if (!w) return false;
        if (w.isDead === true || w.expired === true || w.active === false) return false;
        if (typeof w.duration === 'number' && w.duration <= 0) return false;
        return true;
      });
      battleData.laneWaves.length = 0;
      battleData.laneWaves.push(...activeLaneWaves);
    }

    if (Array.isArray(battleData.weathers)) {
      const activeWeathers = battleData.weathers.filter(function (w) {
        return Boolean(
          w &&
          !w.expired &&
          !w.isDead &&
          w.active !== false &&
          (typeof w.duration !== 'number' || w.duration > 0)
        );
      });
      battleData.weathers.length = 0;
      battleData.weathers.push(...activeWeathers);
    }
  }

  /**
   * Dispatches frame simulation events to EngineLogger for battle log recording.
   *
   * @param {Object} battleData - Active master simulation data object.
   */
  function recordFrameEvents(battleData) {
    if (!battleData || !Array.isArray(battleData.events)) return;

    const EngineLogger = getSubEngine('EngineLogger');
    if (!EngineLogger || typeof EngineLogger.log !== 'function') return;

    const EngineArena = getSubEngine('EngineArena');

    battleData.events.forEach(function (event) {
      if (!event) return;

      if (event.type === 'ability_cast') {
        const caster = event.caster || event.unit;
        const abilityId = event.abilityId || event.abilityKey || event.ability_id || event.ability || 'ability';
        EngineLogger.log(battleData, `[Ability Cast] ${formatUnitWithOwner(caster)} casted ${abilityId}`);
      } else if (event.type === 'unit_death') {
        const attacker = event.attacker;
        const target = event.unit || event.target;
        if (target && !target.isMinion) {
          if (attacker) {
            EngineLogger.log(battleData, `[Unit Kill] ${formatUnitWithOwner(attacker)} killed ${formatUnitWithOwner(target)}`);
          } else {
            EngineLogger.log(battleData, `[Unit Kill] ${formatUnitWithOwner(target)} was killed`);
          }
        }
      } else if (event.type === 'stage_breach') {
        const attacker = event.attacker || event.unit;
        const damage = event.damage ?? event.amount ?? 0;
        const normalizedAttackerTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
          ? EngineArena.getNormalizedTeam(attacker)
          : '';
        const breachedZoneOwner = normalizedAttackerTeam === 'user' ? 'enemy' : 'user';
        EngineLogger.log(battleData, `[Stage Breach] ${formatUnitWithOwner(attacker)} breached the ${breachedZoneOwner} defense zone for ${damage} damage`);
      } else if (event.type === 'critical_hit') {
        const attacker = event.attacker || event.source;
        const target = event.target || event.unit;
        const damage = event.damage ?? event.amount ?? 0;
        EngineLogger.log(battleData, `[Critical Hit] ${formatUnitWithOwner(attacker)} landed a critical hit on ${formatUnitWithOwner(target)} for ${damage} damage`);
      } else if (event.type === 'execution_strike') {
        const attacker = event.attacker || event.source;
        const target = event.target || event.unit;
        const damage = event.damage ?? event.amount ?? 0;
        EngineLogger.log(battleData, `[Execution Strike] ${formatUnitWithOwner(attacker)} executed ${formatUnitWithOwner(target)} for ${damage} damage`);
      }
    });
  }

  /* ==========================================================================
     SECTION 3: MAIN ENGINE CORE CONTROLLER PUBLIC INTERFACE
     ========================================================================== */

  const EngineCore = {

    /**
     * Initializes a new combat simulation.
     * Constructs master activeBattleData, binds EngineLogger & EngineVFX helpers, spawns all user
     * and enemy deployed units exclusively via EngineUnit.createUnit, clears canvas/VFX pools,
     * and runs the initial pre-combat render.
     *
     * @param {Object} initData - Setup parameters passed from SystemEngine.
     * @returns {Object} Master activeBattleData object.
     */
    init: function (initData) {
      initData = initData || {};

      // Clear any leftover suspended units from a previous round before reconstructing simulation state
      if (activeBattleData && Array.isArray(activeBattleData._suspendedUnits)) {
        activeBattleData._suspendedUnits.length = 0;
      }

      const canvasId = initData.canvasId || initData.canvas_id || 'battleCanvas';
      let canvas = initData.canvas || null;
      if (!canvas && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        canvas = document.getElementById(canvasId);
      }

      let ctx = initData.ctx || null;
      if (!ctx && canvas && typeof canvas.getContext === 'function') {
        try {
          ctx = canvas.getContext('2d');
        } catch (err) {
          ctx = null;
        }
      }

      lastCanvas = canvas;
      lastCtx = ctx;

      const EngineArena = getSubEngine('EngineArena');
      const virtualBounds = (EngineArena && EngineArena.VIRTUAL_BOUNDS) || { WIDTH: 1000, HEIGHT: 1250 };

      const arenaWidth = initData.arenaWidth || initData.arena_width || (canvas && canvas.width ? canvas.width : virtualBounds.WIDTH);
      const arenaHeight = initData.arenaHeight || initData.arena_height || (canvas && canvas.height ? canvas.height : virtualBounds.HEIGHT);

      const rawUserMaxLife = initData.user?.max_life ?? initData.user_max_life ?? initData.user_data?.max_life ?? 1000;
      const userMaxLife = Math.max(0, Math.round(typeof rawUserMaxLife === 'number' && Number.isFinite(rawUserMaxLife) ? rawUserMaxLife : 1000));

      const rawUserLife = initData.user?.current_life ?? initData.user_life ?? initData.user_data?.current_life ?? userMaxLife;
      const userLife = Math.min(userMaxLife, Math.max(0, Math.round(typeof rawUserLife === 'number' && Number.isFinite(rawUserLife) ? rawUserLife : userMaxLife)));

      const rawEnemyMaxLife = initData.enemy?.max_life ?? initData.enemy_max_life ?? initData.enemy_data?.max_life ?? 1000;
      const enemyMaxLife = Math.max(0, Math.round(typeof rawEnemyMaxLife === 'number' && Number.isFinite(rawEnemyMaxLife) ? rawEnemyMaxLife : 1000));

      const rawEnemyLife = initData.enemy?.current_life ?? initData.enemy_life ?? initData.enemy_data?.current_life ?? enemyMaxLife;
      const enemyLife = Math.min(enemyMaxLife, Math.max(0, Math.round(typeof rawEnemyLife === 'number' && Number.isFinite(rawEnemyLife) ? rawEnemyLife : enemyMaxLife)));

      const userUnits = initData.user?.deployed_units || initData.user_deployed_units || initData.user_data?.deployed_units || initData.user_units || [];
      const enemyUnits = initData.enemy?.deployed_units || initData.enemy_deployed_units || initData.enemy_data?.deployed_units || initData.enemy_units || [];

      let currentRound = 1;
      if (initData.round !== undefined && initData.round !== null) {
        currentRound = initData.round;
      } else if (initData.current_round !== undefined && initData.current_round !== null) {
        currentRound = initData.current_round;
      } else if (initData.roundNumber !== undefined && initData.roundNumber !== null) {
        currentRound = initData.roundNumber;
      }

      // Resolve initial battle logs from init parameters or SystemGameData
      let initialLogs = (initData && initData.battle_logs) || (initData && initData.battle_data && initData.battle_data.battle_logs);
      if (initialLogs === undefined || initialLogs === null) {
        const sysData = (typeof SystemGameData !== 'undefined' ? SystemGameData : null) || getSubEngine('SystemGameData');
        if (sysData && sysData.battle_logs) {
          initialLogs = sysData.battle_logs;
        }
      }

      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

      activeBattleData = {
        round: currentRound,
        canvasId: canvasId,
        canvas: canvas,
        ctx: ctx,
        arenaWidth: arenaWidth,
        arenaHeight: arenaHeight,
        arena: { width: arenaWidth, height: arenaHeight },
        arenaConfig: { width: arenaWidth, height: arenaHeight },
        user_life: userLife,
        user_max_life: userMaxLife,
        enemy_life: enemyLife,
        enemy_max_life: enemyMaxLife,
        user: (initData.user && typeof initData.user === 'object')
          ? Object.assign({}, initData.user, { current_life: userLife, max_life: userMaxLife })
          : { current_life: userLife, max_life: userMaxLife },
        enemy: (initData.enemy && typeof initData.enemy === 'object')
          ? Object.assign({}, initData.enemy, { current_life: enemyLife, max_life: enemyMaxLife })
          : { current_life: enemyLife, max_life: enemyMaxLife },
        periodicLifeTimer: 0,
        emptyArenaTimer: 0,
        emptyArenaExtraDecay: 0,
        entities: [],
        _suspendedUnits: [],
        projectiles: [],
        hazards: [],
        barricades: [],
        laneWaves: [],
        weathers: [],
        particles: [],
        abilityBanners: [],
        telegraphs: [],
        beams: [],
        tacticalWaves: [],
        shockwaves: [],
        floatingTexts: [],
        decals: [],
        events: [],
        battle_logs: Array.isArray(initialLogs) ? [...initialLogs] : [],
        lastTimestamp: now,
        currentTimeMs: now,
        isInitialized: true,
        isFinished: false
      };

      syncAndRoundTeamLives(activeBattleData);

      // Bind logger reference directly to activeBattleData delegating to EngineLogger
      activeBattleData.log = function (entry) {
        const EngineLogger = getSubEngine('EngineLogger');
        if (EngineLogger && typeof EngineLogger.log === 'function') {
          return EngineLogger.log(activeBattleData, entry);
        }
      };

      // Bind floating text helper directly to activeBattleData delegating to EngineVFX.spawnFloatingText
      activeBattleData.addFloatingText = function (arg1, arg2, arg3, arg4) {
        const EngineVFX = getSubEngine('EngineVFX');
        if (!EngineVFX || typeof EngineVFX.spawnFloatingText !== 'function') return null;

        if (arg1 === activeBattleData) {
          return EngineVFX.spawnFloatingText(activeBattleData, arg2, arg3, arg4);
        }
        if (typeof arg1 === 'string' || typeof arg1 === 'number') {
          return EngineVFX.spawnFloatingText(activeBattleData, arg1, arg2);
        }
        if ((!arg1 || (typeof arg1 === 'object' && arg2 === undefined)) && (arg1 || arg2)) {
          return arg1
            ? EngineVFX.spawnFloatingText(activeBattleData, arg1)
            : EngineVFX.spawnFloatingText(activeBattleData, arg2, arg3, arg4);
        }
        return EngineVFX.spawnFloatingText(arg1, arg2, arg3, arg4 || activeBattleData);
      };

      // Define property getter/setter alias `units` referencing `entities` for multi-module compatibility
      Object.defineProperty(activeBattleData, 'units', {
        get: function () {
          return this.entities;
        },
        set: function (val) {
          this.entities = val;
        },
        enumerable: true,
        configurable: true
      });

      // Define property getter/setter alias `groundHazards` referencing `hazards`
      Object.defineProperty(activeBattleData, 'groundHazards', {
        get: function () {
          return this.hazards;
        },
        set: function (val) {
          this.hazards = val;
        },
        enumerable: true,
        configurable: true
      });

      // Spawn all deployed units exclusively via EngineUnit.createUnit
      const EngineUnit = getSubEngine('EngineUnit');
      if (EngineUnit && typeof EngineUnit.createUnit === 'function') {
        userUnits.forEach(function (unitDef) {
          const created = EngineUnit.createUnit(unitDef, {
            team: 'user',
            round: currentRound,
            arenaWidth: arenaWidth,
            arenaHeight: arenaHeight
          });
          if (Array.isArray(created)) {
            activeBattleData.entities.push(...created);
          } else if (created) {
            activeBattleData.entities.push(created);
          }
        });

        enemyUnits.forEach(function (unitDef) {
          const created = EngineUnit.createUnit(unitDef, {
            team: 'enemy',
            round: currentRound,
            arenaWidth: arenaWidth,
            arenaHeight: arenaHeight
          });
          if (Array.isArray(created)) {
            activeBattleData.entities.push(...created);
          } else if (created) {
            activeBattleData.entities.push(created);
          }
        });
      }

      const EngineRendering = getSubEngine('EngineRendering');
      if (
        canvas &&
        Number.isFinite(canvas.width) &&
        canvas.width > 0 &&
        Number.isFinite(canvas.height) &&
        canvas.height > 0 &&
        EngineRendering &&
        typeof EngineRendering.setViewportMetrics === 'function'
      ) {
        const hasClientDims = Number.isFinite(canvas.clientWidth) && canvas.clientWidth > 0 &&
                              Number.isFinite(canvas.clientHeight) && canvas.clientHeight > 0;
        const cssWidth = hasClientDims ? canvas.clientWidth : canvas.width;
        const cssHeight = hasClientDims ? canvas.clientHeight : canvas.height;
        const dpr = hasClientDims
          ? (canvas.width / canvas.clientWidth)
          : ((typeof initData.dpr === 'number' && Number.isFinite(initData.dpr) && initData.dpr > 0) ? initData.dpr : 1);

        EngineRendering.setViewportMetrics({
          cssWidth: cssWidth,
          cssHeight: cssHeight,
          dpr: dpr
        });
      }

      // Wipe residual pixels and pooled VFX from any previous round before initial deployment render
      clearPhysicalCanvasAndVFX(activeBattleData);

      // Execute pre-combat rendering pass ONCE to draw static deployment battlefield
      if (EngineRendering && typeof EngineRendering.renderAllLayers === 'function') {
        EngineRendering.renderAllLayers(activeBattleData);
      }

      return activeBattleData;
    },

    /**
     * Main deterministic frame execution routine called every tick by SystemEngine.run().
     * Executes subsystems in strict deterministic order:
     * 1. Sudden-death periodic life decay (1 life / 0.1s, escalating by +10/s when arena has no active or suspended units)
     * 2. EngineStatus.updateStatusEffects(activeBattleData, dt)
     * 3. EngineHazards.updateHazards(activeBattleData, dt)
     * 4. EngineAbilities.updateAbilities(activeBattleData, dt)
     * 5. EngineMovement.updateMovement(activeBattleData, dt)
     * 6. EngineCombat.updateCombat(activeBattleData, dt)
     * 7. EngineProjectile.updateProjectiles(activeBattleData, dt)
     * 8. EngineSummon.updateSummons(activeBattleData, dt)
     * 9. EngineVFX.updateVFX(activeBattleData, dt)
     * 10. Victory/defeat evaluation, dead entity/projectile/hazard cleanup, EngineLogger event recording,
     *     EngineAudio.processFrameEvents(activeBattleData), and EngineRendering.renderAllLayers(activeBattleData, dt)
     *
     * @returns {{ user_life: number, enemy_life: number, isFinished: boolean, battle_logs: Array }} Updated simulation state.
     */
    run: function () {
      if (!activeBattleData || !activeBattleData.isInitialized) {
        return { user_life: 0, enemy_life: 0, isFinished: true, battle_logs: [] };
      }

      if (activeBattleData.isFinished === true) {
        syncAndRoundTeamLives(activeBattleData);
        return {
          user_life: activeBattleData.user_life,
          enemy_life: activeBattleData.enemy_life,
          isFinished: true,
          battle_logs: activeBattleData.battle_logs
        };
      }

      if (!Array.isArray(activeBattleData._suspendedUnits)) {
        activeBattleData._suspendedUnits = [];
      }

      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const dt = Math.max(0.001, Math.min((now - (activeBattleData.lastTimestamp || now)) / 1000, 0.1));
      activeBattleData.lastTimestamp = now;
      activeBattleData.currentTimeMs = now;
      activeBattleData.events = [];

      // Step 1: Sudden-death periodic life decay (1 life / 0.1s, escalating by +10/s when arena has no active or suspended living units)
      const EngineUnit = getSubEngine('EngineUnit');
      const canCheckUnitAlive = Boolean(EngineUnit && typeof EngineUnit.isUnitAlive === 'function');
      const hasAliveInEntities = canCheckUnitAlive &&
        Array.isArray(activeBattleData.entities) &&
        activeBattleData.entities.some(function (unit) {
          return EngineUnit.isUnitAlive(unit);
        });
      const hasAliveInUnits = canCheckUnitAlive &&
        Array.isArray(activeBattleData.units) &&
        activeBattleData.units !== activeBattleData.entities &&
        activeBattleData.units.some(function (unit) {
          return EngineUnit.isUnitAlive(unit);
        });
      const hasAliveInSuspended = canCheckUnitAlive &&
        Array.isArray(activeBattleData._suspendedUnits) &&
        activeBattleData._suspendedUnits.some(function (unit) {
          return EngineUnit.isUnitAlive(unit);
        });
      const hasLivingUnits = Boolean(hasAliveInEntities || hasAliveInUnits || hasAliveInSuspended);

      if (!hasLivingUnits) {
        activeBattleData.emptyArenaTimer = (activeBattleData.emptyArenaTimer || 0) + dt;
        activeBattleData.emptyArenaExtraDecay = Math.floor(activeBattleData.emptyArenaTimer);
      } else {
        activeBattleData.emptyArenaTimer = 0;
        activeBattleData.emptyArenaExtraDecay = 0;
      }

      activeBattleData.periodicLifeTimer = (activeBattleData.periodicLifeTimer || 0) + dt;
      if (activeBattleData.periodicLifeTimer >= 0.1) {
        activeBattleData.periodicLifeTimer -= 0.1;
        const tickDecay = Math.round(1 + ((activeBattleData.emptyArenaExtraDecay || 0) * 10));
        activeBattleData.user_life = Math.max(0, Math.round(activeBattleData.user_life - tickDecay));
        activeBattleData.enemy_life = Math.max(0, Math.round(activeBattleData.enemy_life - tickDecay));
        syncAndRoundTeamLives(activeBattleData);
      }

      // Step 2: Status Effects & Crowd Control Ticks
      const EngineStatus = getSubEngine('EngineStatus');
      if (EngineStatus && typeof EngineStatus.updateStatusEffects === 'function') {
        EngineStatus.updateStatusEffects(activeBattleData, dt);
      }

      // Step 3: Environmental Ground Hazards & One-Way Barricade Walls
      const EngineHazards = getSubEngine('EngineHazards');
      if (EngineHazards && typeof EngineHazards.updateHazards === 'function') {
        EngineHazards.updateHazards(activeBattleData, dt);
      }

      // Step 4: Ability Cooldowns & Cast Validation
      const EngineAbilities = getSubEngine('EngineAbilities');
      if (EngineAbilities && typeof EngineAbilities.updateAbilities === 'function') {
        EngineAbilities.updateAbilities(activeBattleData, dt);
      } else if (!EngineAbilities && !hasWarnedMissingEngineAbilities) {
        hasWarnedMissingEngineAbilities = true;
        console.warn('[EngineCore] EngineAbilities subsystem reference missing during run tick.');
      }

      // Step 5: Movement, Pursuit & Boundary Clamping
      const EngineMovement = getSubEngine('EngineMovement');
      if (EngineMovement && typeof EngineMovement.updateMovement === 'function') {
        EngineMovement.updateMovement(activeBattleData, dt);
      }

      // Step 6: Basic Attacks & Combat Calculations
      const EngineCombat = getSubEngine('EngineCombat');
      if (EngineCombat && typeof EngineCombat.updateCombat === 'function') {
        EngineCombat.updateCombat(activeBattleData, dt);
      }

      // Step 7: Projectile Trajectories & Impact Payloads
      const EngineProjectile = getSubEngine('EngineProjectile');
      if (EngineProjectile && typeof EngineProjectile.updateProjectiles === 'function') {
        EngineProjectile.updateProjectiles(activeBattleData, dt);
      }

      // Step 8: Minion Lifespans & Summon Tethers
      const EngineSummon = getSubEngine('EngineSummon');
      if (EngineSummon && typeof EngineSummon.updateSummons === 'function') {
        EngineSummon.updateSummons(activeBattleData, dt);
      }

      // Step 9: Visual Effects, Floating Texts & Particle Pools
      const EngineVFX = getSubEngine('EngineVFX');
      if (EngineVFX && typeof EngineVFX.updateVFX === 'function') {
        EngineVFX.updateVFX(activeBattleData, dt);
      }

      // Step 10: Victory/defeat evaluation, cleanup, logging, audio, and rendering
      syncAndRoundTeamLives(activeBattleData);

      let justFinished = false;
      if (!activeBattleData.isFinished) {
        if (activeBattleData.enemy_life <= 0) {
          activeBattleData.isFinished = true;
          justFinished = true;
          activeBattleData.events.push({ type: 'victory' });
        } else if (activeBattleData.user_life <= 0) {
          activeBattleData.isFinished = true;
          justFinished = true;
          activeBattleData.events.push({ type: 'defeat' });
        }
      }

      cleanupDeadEntities(activeBattleData);
      recordFrameEvents(activeBattleData);

      if (justFinished) {
        if (Array.isArray(activeBattleData._suspendedUnits)) {
          activeBattleData._suspendedUnits.length = 0;
        }
        if (Array.isArray(activeBattleData.laneWaves)) {
          activeBattleData.laneWaves.length = 0;
        }
        if (Array.isArray(activeBattleData.weathers)) {
          activeBattleData.weathers.length = 0;
        }
        if (EngineVFX && typeof EngineVFX.purgeLingeringEffects === 'function') {
          EngineVFX.purgeLingeringEffects(activeBattleData, 0);
        }
      }

      const EngineAudio = getSubEngine('EngineAudio');
      if (EngineAudio && typeof EngineAudio.processFrameEvents === 'function') {
        EngineAudio.processFrameEvents(activeBattleData);
      }

      const EngineRendering = getSubEngine('EngineRendering');
      if (EngineRendering && typeof EngineRendering.renderAllLayers === 'function') {
        EngineRendering.renderAllLayers(activeBattleData, dt);
      }

      syncAndRoundTeamLives(activeBattleData);

      return {
        user_life: activeBattleData.user_life,
        enemy_life: activeBattleData.enemy_life,
        isFinished: activeBattleData.isFinished,
        battle_logs: activeBattleData.battle_logs
      };
    },

    /**
     * Delegates battle log recording to EngineLogger.log(activeBattleData, entry).
     *
     * @param {string|Object} entry - Log message or battle event entry to record.
     * @returns {string|Object|null|undefined} Formatted log entry if recorded.
     */
    log: function (entry) {
      if (!activeBattleData) return;
      const EngineLogger = getSubEngine('EngineLogger');
      if (EngineLogger && typeof EngineLogger.log === 'function') {
        return EngineLogger.log(activeBattleData, entry);
      }
    },

    /**
     * Retrieves reference to the active Battle Simulation Data object.
     *
     * @returns {Object|null} Active battle simulation data state.
     */
    getBattleData: function () {
      return activeBattleData;
    },

    /**
     * Resets active simulation data container, clears suspended units, weathers, VFX pools and canvas backing buffer,
     * and resets diagnostic flags.
     */
    reset: function () {
      if (activeBattleData && Array.isArray(activeBattleData._suspendedUnits)) {
        activeBattleData._suspendedUnits.length = 0;
      }
      if (activeBattleData && Array.isArray(activeBattleData.weathers)) {
        activeBattleData.weathers.length = 0;
      }
      clearPhysicalCanvasAndVFX(activeBattleData);
      activeBattleData = null;
      lastCanvas = null;
      lastCtx = null;
      hasWarnedMissingEngineAbilities = false;
    }
  };

  return EngineCore;
}));