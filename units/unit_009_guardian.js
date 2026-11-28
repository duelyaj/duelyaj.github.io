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
    globalScope.Unit_009_Guardian = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function resolveSubsystem(name, context, simulationState) {
    if (context && context[name]) return context[name];
    if (context && context.engines && context.engines[name]) return context.engines[name];
    if (simulationState && simulationState.engines && simulationState.engines[name]) return simulationState.engines[name];
    if (simulationState && simulationState[name]) return simulationState[name];
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    if (typeof self !== 'undefined' && self[name]) return self[name];
    if (typeof global !== 'undefined' && global[name]) return global[name];
    return null;
  }

  function unwrapEntity(entity, EngineUnit) {
    if (!entity) return null;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (typeof entity === 'object' && entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function checkUnitAlive(entity, EngineUnit) {
    const unit = unwrapEntity(entity, EngineUnit);
    if (!unit || typeof unit !== 'object') return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) {
      return false;
    }
    let hp = 0;
    if (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function') {
      hp = EngineUnit.getHealthCurrent(unit);
    } else if (unit.main_stats && typeof unit.main_stats.health_current === 'number') {
      hp = unit.main_stats.health_current;
    } else if (typeof unit.health_current === 'number') {
      hp = unit.health_current;
    } else if (unit.stats && typeof unit.stats.health_current === 'number') {
      hp = unit.stats.health_current;
    }
    return Number.isFinite(hp) && hp > 0;
  }

  function areSameUnit(unitA, unitB, EngineUnit) {
    const a = unwrapEntity(unitA, EngineUnit);
    const b = unwrapEntity(unitB, EngineUnit);
    if (!a || !b) return false;
    if (a === b || unitA === unitB) return true;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      const idA = EngineUnit.getUnitId(a);
      const idB = EngineUnit.getUnitId(b);
      if (idA !== null && idA !== undefined && idA !== '' && idA === idB) {
        return true;
      }
    }
    const fallbackIdA = a.instanceId !== undefined ? a.instanceId : a.id;
    const fallbackIdB = b.instanceId !== undefined ? b.instanceId : b.id;
    return fallbackIdA !== undefined && fallbackIdA !== null && fallbackIdA !== '' && fallbackIdA === fallbackIdB;
  }

  function normalizeTeamFallback(rawTeam) {
    if (rawTeam === null || rawTeam === undefined) return '';
    const norm = String(rawTeam).trim().toLowerCase();
    if (norm === 'user' || norm === 'player') return 'user';
    if (norm === 'enemy' || norm === 'ai') return 'enemy';
    return norm;
  }

  function getTeamFallback(entity) {
    if (!entity) return '';
    if (typeof entity === 'string') return normalizeTeamFallback(entity);
    const raw = entity.team || entity.side || (entity.unit && (entity.unit.team || entity.unit.side)) || '';
    return normalizeTeamFallback(raw);
  }

  function areSameTeam(entityA, entityB, EngineArena) {
    if (!entityA || !entityB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(entityA, entityB));
    }
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      const tA = EngineArena.getNormalizedTeam(entityA);
      const tB = EngineArena.getNormalizedTeam(entityB);
      return Boolean(tA) && tA === tB;
    }
    const teamA = getTeamFallback(entityA);
    const teamB = getTeamFallback(entityB);
    return Boolean(teamA) && teamA === teamB;
  }

  const abilityData = {
    aegis_redirect: {
      id: 'aegis_redirect',
      ability_name: 'Aegis Redirect',
      ability_description: 'Grants self 1.5x Defense and redirects 100% of damage taken by all allies across all lanes to Guardian for 3.0s.',
      type: 'active',
      isPassive: false,
      isSupport: true,
      targetType: 'team',
      cooldown: 4.5,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: false,
      soundEffect: 'guardian_aegis',
      volume: 0.85,

      // Nested Sub-Configuration Parameters
      statusParams: {
        id: 'aegis_redirect_buff',
        name: 'Aegis Redirect',
        type: 'buff',
        isBuff: true,
        stackingMode: 'REFRESH',
        ccType: null,
        duration: 3.0,
        isCrowdControl: false,
        tags: ['Buff', 'Protective', 'DamageRedirect'],
        redirectRatio: 1.0,
        modifiers: {}
      },

      // Custom Validation Gate
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const EngineUnit = resolveSubsystem('EngineUnit', options, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', options, simulationState);
        const casterUnit = unwrapEntity(caster, EngineUnit);

        if (!checkUnitAlive(casterUnit, EngineUnit)) return false;

        const entities = simulationState ? (simulationState.entities || simulationState.units || []) : [];

        for (let i = 0; i < entities.length; i++) {
          const allyUnit = unwrapEntity(entities[i], EngineUnit);
          if (!allyUnit || areSameUnit(casterUnit, allyUnit, EngineUnit)) continue;
          if (!checkUnitAlive(allyUnit, EngineUnit)) continue;
          if (!areSameTeam(casterUnit, allyUnit, EngineArena)) continue;

          return true;
        }

        return false;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const cfg = mergedConfig || this;
        const ctx = context || {};
        const EngineCombat = resolveSubsystem('EngineCombat', ctx, simulationState);
        const EngineStatus = resolveSubsystem('EngineStatus', ctx, simulationState);
        const EngineUnit = resolveSubsystem('EngineUnit', ctx, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', ctx, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', ctx, simulationState);

        const casterUnit = unwrapEntity(caster, EngineUnit);
        if (!checkUnitAlive(casterUnit, EngineUnit)) {
          return {
            success: false,
            affectedUnits: 0
          };
        }

        // 1. Trigger Visual Banner
        const bannerPayload = {
          text: 'AEGIS REDIRECT',
          abilityName: cfg.ability_name || 'Aegis Redirect',
          icon: '⚜️',
          caster: casterUnit,
          duration: 1.5
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function' && simulationState) {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        // 2. Find and buff all living allies in the arena & create yellow tethers
        const entities = simulationState ? (simulationState.entities || simulationState.units || []) : [];
        const processedAllies = [];
        let protectedCount = 0;
        const statusParams = cfg.statusParams || {};
        const resolvedRatio = typeof statusParams.redirectRatio === 'number'
          ? statusParams.redirectRatio
          : (statusParams.modifiers && typeof statusParams.modifiers.damageRedirectRatio === 'number'
              ? statusParams.modifiers.damageRedirectRatio
              : 1.0);

        for (let i = 0; i < entities.length; i++) {
          const allyUnit = unwrapEntity(entities[i], EngineUnit);
          if (!allyUnit || areSameUnit(casterUnit, allyUnit, EngineUnit)) continue;
          if (!checkUnitAlive(allyUnit, EngineUnit)) continue;
          if (!areSameTeam(casterUnit, allyUnit, EngineArena)) continue;

          let alreadyProcessed = false;
          for (let j = 0; j < processedAllies.length; j++) {
            if (areSameUnit(processedAllies[j], allyUnit, EngineUnit)) {
              alreadyProcessed = true;
              break;
            }
          }
          if (alreadyProcessed) continue;
          processedAllies.push(allyUnit);

          protectedCount++;

          if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
            const cleanModifiers = Object.assign({}, statusParams.modifiers);
            delete cleanModifiers.damageRedirectRatio;

            const buffConfig = Object.assign({}, statusParams, {
              id: statusParams.id || 'aegis_redirect_buff',
              name: statusParams.name || 'Aegis Redirect',
              type: 'buff',
              isBuff: true,
              stackingMode: statusParams.stackingMode || 'REFRESH',
              ccType: statusParams.ccType !== undefined ? statusParams.ccType : null,
              duration: typeof statusParams.duration === 'number' ? statusParams.duration : 3.0,
              isCrowdControl: Boolean(statusParams.isCrowdControl),
              tags: Array.isArray(statusParams.tags) ? statusParams.tags.slice() : ['Buff', 'Protective', 'DamageRedirect'],
              redirectTarget: casterUnit,
              redirectRatio: resolvedRatio,
              modifiers: cleanModifiers,
              onDamageTaken: function (targetUnit, status, damageDetails, state) {
                // Guard 1: Abort if missing damage details or non-positive damage value
                if (!damageDetails || !(damageDetails.damage > 0)) return;

                // Guard 2: Abort if damage is already flagged as redirected or thorns damage
                if (
                  damageDetails.isRedirectedDamage === true ||
                  (damageDetails.options && damageDetails.options.isRedirectedDamage === true) ||
                  damageDetails.isThorns === true
                ) {
                  return;
                }

                // Guard 3: Re-entrancy flag check to guarantee single-pass execution
                if (damageDetails._processingRedirect === true) return;

                const activeState = state || simulationState;
                const activeEngineUnit = resolveSubsystem('EngineUnit', ctx, activeState) || EngineUnit;
                const activeEngineCombat = resolveSubsystem('EngineCombat', ctx, activeState) || EngineCombat;
                const guardianUnit = unwrapEntity(
                  (status && status.redirectTarget) || casterUnit,
                  activeEngineUnit
                );

                // Guard 4: Self-targeting check (Guardian must never redirect damage meant for itself)
                if (!guardianUnit || areSameUnit(targetUnit, guardianUnit, activeEngineUnit)) return;

                // Guard 5: Caster availability & vitality check
                if (!checkUnitAlive(guardianUnit, activeEngineUnit)) return;

                const rawRatio = status && typeof status.redirectRatio === 'number'
                  ? status.redirectRatio
                  : resolvedRatio;
                const ratio = Math.max(0, Math.min(1, rawRatio));
                const originalDamage = damageDetails.damage;
                const redirectedDamage = originalDamage * ratio;

                if (!(redirectedDamage > 0)) return;

                // Set re-entrancy flag during damage calculation dispatch
                damageDetails._processingRedirect = true;
                try {
                  if (activeEngineCombat && typeof activeEngineCombat.calculateAndApplyDamage === 'function') {
                    activeEngineCombat.calculateAndApplyDamage(null, guardianUnit, {
                      baseDamageOverride: redirectedDamage,
                      cannotDodge: true,
                      cannotCrit: true,
                      isRedirectedDamage: true
                    }, activeState);
                  }
                } finally {
                  damageDetails._processingRedirect = false;
                }

                return {
                  damage: Math.max(0, originalDamage - redirectedDamage)
                };
              }
            });

            EngineStatus.applyStatusEffect(allyUnit, buffConfig, casterUnit, simulationState);
          }

          // Create thick yellow tether beam via EngineVFX
          if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
            EngineVFX.spawnBeam(simulationState, {
              caster: casterUnit,
              target: allyUnit,
              color: '#facc15',
              width: 6,
              alpha: 0.85,
              duration: 3.0,
              isTether: true
            });
          } else if (simulationState) {
            if (!Array.isArray(simulationState.beams)) simulationState.beams = [];
            const casterId = EngineUnit && typeof EngineUnit.getUnitId === 'function'
              ? EngineUnit.getUnitId(casterUnit)
              : (casterUnit.instanceId || casterUnit.id || null);
            const targetId = EngineUnit && typeof EngineUnit.getUnitId === 'function'
              ? EngineUnit.getUnitId(allyUnit)
              : (allyUnit.instanceId || allyUnit.id || null);
            simulationState.beams.push({
              id: 'tether_aegis_' + (casterId || 'guardian') + '_' + (targetId || 'ally') + '_' + Date.now() + '_' + protectedCount,
              type: 'tether',
              caster: casterUnit,
              target: allyUnit,
              casterId: casterId,
              targetId: targetId,
              startX: casterUnit.x || 0,
              startY: casterUnit.y || 0,
              endX: allyUnit.x || 0,
              endY: allyUnit.y || 0,
              color: '#facc15',
              width: 6,
              alpha: 0.85,
              duration: 3.0,
              isTether: true,
              active: true
            });
          }
        }

        // Grant Guardian self defensive reinforcement during Aegis posture
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          EngineStatus.applyStatusEffect(casterUnit, {
            id: 'aegis_fortress_self',
            name: 'Aegis Fortress',
            type: 'buff',
            isBuff: true,
            stackingMode: 'REFRESH',
            ccType: null,
            duration: 3.0,
            isCrowdControl: false,
            tags: ['Buff', 'DefenseBoost'],
            modifiers: {
              defenseMult: 1.5
            }
          }, casterUnit, simulationState);
        }

        return {
          success: true,
          affectedUnits: protectedCount
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '009',
    name: 'Guardian',
    icon: '⚜️',
    role: 'tank',
    description: "Deploy front-row with carries across any lane to redirect 100% ally damage to self, countering divers, snipers, and burst. Avoid solo/back slots, AoE, and shred.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 1900,          // High health_max (Tank primary stat)
      health_current: 1900,
      attack_damage: 25,        // Base physical attack damage
      attack_speed: 0.85,       // Low attack_speed
      attack_range: 1,          // Low attack_range (Melee: 1 grid tile = 35px)
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 60,            // Low movespeed
      defense: 25               // High defense (Tank primary stat)
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Strictly melee unit (attack_range <= 1), set to null
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));