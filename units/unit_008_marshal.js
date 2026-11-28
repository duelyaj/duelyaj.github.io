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
    globalScope.Unit_008_Marshal = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return null;
  }

  function resolveSubsystem(name, context, simulationState) {
    const scope = getGlobalScope();
    return (context && context[name]) ||
           (context && context.engines && context.engines[name]) ||
           (simulationState && simulationState.engines && simulationState.engines[name]) ||
           (simulationState && simulationState[name]) ||
           (scope && scope[name]) ||
           null;
  }

  function unwrapEntity(obj, engineUnit) {
    if (engineUnit && typeof engineUnit.unwrapUnit === 'function') {
      return engineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  function resolveEntityId(obj, engineUnit) {
    if (obj === null || obj === undefined) return null;
    if (engineUnit && typeof engineUnit.getUnitId === 'function') {
      return engineUnit.getUnitId(obj);
    }
    if (typeof obj === 'string' || typeof obj === 'number') return obj;
    const unwrapped = unwrapEntity(obj, null);
    return (unwrapped && (unwrapped.instanceId ?? unwrapped.id)) ??
           obj.instanceId ??
           obj.id ??
           null;
  }

  function isSameEntity(a, b, engineUnit) {
    if (!a || !b) return false;
    if (a === b) return true;
    const ua = unwrapEntity(a, engineUnit);
    const ub = unwrapEntity(b, engineUnit);
    if (ua && ub && ua === ub) return true;
    const idA = resolveEntityId(a, engineUnit);
    const idB = resolveEntityId(b, engineUnit);
    return idA !== null && idB !== null && String(idA) === String(idB);
  }

  function isUnitInactiveSafe(unit, engineUnit) {
    if (engineUnit && typeof engineUnit.isUnitInactive === 'function') {
      return engineUnit.isUnitInactive(unit);
    }
    if (!unit || typeof unit !== 'object') return true;
    const unwrapped = unwrapEntity(unit, null);
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return true;
    if (unwrapped && (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone)) return true;
    const curHP = unwrapped?.main_stats?.health_current ??
                  unwrapped?.health_current ??
                  unit?.main_stats?.health_current ??
                  unit?.health_current ??
                  0;
    return !Number.isFinite(curHP) || curHP <= 0;
  }

  function isMarshalOwnedGeneral(candidate, caster, engineUnit) {
    if (!candidate || !caster) return false;
    const u = unwrapEntity(candidate, engineUnit);
    if (!u || typeof u !== 'object') return false;

    const isGeneralFlag = Boolean(
      u._isMarshalGeneral ||
      candidate._isMarshalGeneral ||
      (u.isMinion && (u.id === 'general' || u.minionType === 'general'))
    );
    if (!isGeneralFlag) return false;

    if (
      isSameEntity(u._marshalOwner, caster, engineUnit) ||
      isSameEntity(candidate._marshalOwner, caster, engineUnit) ||
      isSameEntity(u.masterRef, caster, engineUnit) ||
      isSameEntity(candidate.masterRef, caster, engineUnit) ||
      isSameEntity(u.master, caster, engineUnit) ||
      isSameEntity(candidate.master, caster, engineUnit)
    ) {
      return true;
    }

    const casterId = resolveEntityId(caster, engineUnit);
    if (casterId !== null) {
      const ownerId = u.masterId ?? candidate.masterId ?? u.summonerId ?? candidate.summonerId ?? null;
      if (ownerId !== null && String(ownerId) === String(casterId)) {
        return true;
      }
    }

    return false;
  }

  const abilityData = {
    glorious_sacrifice: {
      id: 'glorious_sacrifice',
      type: 'active',
      targetType: 'self',
      ability_name: 'Glorious Sacrifice',
      ability_description: 'Once per battle, summons 8 Military Generals (10% of HP & Atk. Dmg). Each fallen General grants Marshal +8 ATK, +6% Attack Speed, and +6% Move Speed.',
      cooldown: 999.0,
      castRange: 0,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'confirm',

      summonParams: {
        minionType: 'general',
        name: 'Military General',
        icon: '🎖️',
        maxMinions: 8,
        minionCapBehavior: 'REPLACE_OLDEST',
        deathCascadeBehavior: 'DESPAWN',
        hpScalingRatio: 0.1,
        atkScalingRatio: 0.1,
        lifespan: 200,
        tetherMode: 'LANE_MARCH'
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        if (isUnitInactiveSafe(caster, EngineUnit)) return false;

        const unwrappedCaster = unwrapEntity(caster, EngineUnit);
        if (
          caster._gloriousSacrificeCast ||
          caster.gloriousSacrificeCast ||
          (unwrappedCaster && (unwrappedCaster._gloriousSacrificeCast || unwrappedCaster.gloriousSacrificeCast))
        ) {
          return false;
        }
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        if (!caster) return { success: false };

        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

        if (isUnitInactiveSafe(caster, EngineUnit)) {
          return { success: false };
        }

        const unwrappedCaster = unwrapEntity(caster, EngineUnit) || caster;
        caster._gloriousSacrificeCast = true;
        unwrappedCaster._gloriousSacrificeCast = true;

        const casterX = typeof unwrappedCaster.x === 'number' ? unwrappedCaster.x : (caster.x || 500);
        const casterY = typeof unwrappedCaster.y === 'number' ? unwrappedCaster.y : (caster.y || 300);

        const bannerParams = {
          text: 'GLORIOUS SACRIFICE',
          icon: '🎖️',
          caster: unwrappedCaster,
          duration: 1.2
        };
        if (typeof context?.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        const telegraphParams = {
          shape: 'circle',
          x: casterX,
          y: casterY,
          radius: 125,
          duration: 0.8,
          color: 'rgba(234, 179, 8, 0.35)',
          strokeColor: '#eab308',
          caster: unwrappedCaster
        };
        if (typeof context?.createTelegraph === 'function') {
          context.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        if (!Array.isArray(unwrappedCaster._marshalGenerals)) {
          unwrappedCaster._marshalGenerals = [];
        }
        caster._marshalGenerals = unwrappedCaster._marshalGenerals;

        if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
          const summonConfig = Object.assign(
            {},
            abilityData.glorious_sacrifice.summonParams,
            mergedConfig && mergedConfig.summonParams
          );

          const count = summonConfig.maxMinions || 8;
          for (let i = 0; i < count; i++) {
            const minion = EngineSummon.spawnMinion(simulationState, unwrappedCaster, summonConfig);
            if (minion) {
              const unwrappedMinion = unwrapEntity(minion, EngineUnit) || minion;
              unwrappedMinion._isMarshalGeneral = true;
              unwrappedMinion._marshalOwner = unwrappedCaster;
              unwrappedMinion._gloriousSacrificeProcessed = false;
              minion._isMarshalGeneral = true;
              minion._marshalOwner = unwrappedCaster;
              minion._gloriousSacrificeProcessed = false;
              unwrappedCaster._marshalGenerals.push(unwrappedMinion);
            }
          }
        }

        return { success: true };
      }
    },

    glorious_sacrifice_passive: {
      id: 'glorious_sacrifice_passive',
      name: 'Glorious Sacrifice Listener',
      type: 'passive',
      isPassive: true,
      condition: 'always-on',

      onUpdate: function (caster, simulationState, passiveState, mergedConfig) {
        if (!caster) return;

        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        if (isUnitInactiveSafe(caster, EngineUnit)) return;

        const targetMarshal = unwrapEntity(caster, EngineUnit) || caster;
        const EngineStatus = resolveSubsystem('EngineStatus', null, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', null, simulationState);
        const EngineAudio = resolveSubsystem('EngineAudio', null, simulationState);

        const generalsToInspect = [];
        const addUniqueGeneral = function (candidate) {
          if (!candidate) return;
          const unwrapped = unwrapEntity(candidate, EngineUnit) || candidate;
          for (let j = 0; j < generalsToInspect.length; j++) {
            if (isSameEntity(generalsToInspect[j], unwrapped, EngineUnit)) {
              return;
            }
          }
          generalsToInspect.push(unwrapped);
        };

        if (Array.isArray(targetMarshal._marshalGenerals)) {
          for (let i = 0; i < targetMarshal._marshalGenerals.length; i++) {
            addUniqueGeneral(targetMarshal._marshalGenerals[i]);
          }
        }
        if (caster !== targetMarshal && Array.isArray(caster._marshalGenerals)) {
          for (let i = 0; i < caster._marshalGenerals.length; i++) {
            addUniqueGeneral(caster._marshalGenerals[i]);
          }
        }

        const stateUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        if (Array.isArray(stateUnits)) {
          for (let i = 0; i < stateUnits.length; i++) {
            const u = stateUnits[i];
            if (isMarshalOwnedGeneral(u, targetMarshal, EngineUnit)) {
              addUniqueGeneral(u);
            }
          }
        }

        for (let i = 0; i < generalsToInspect.length; i++) {
          const minion = generalsToInspect[i];
          if (!minion || minion._gloriousSacrificeProcessed) continue;

          if (isUnitInactiveSafe(minion, EngineUnit)) {
            minion._gloriousSacrificeProcessed = true;

            const originX = typeof minion.x === 'number' ? minion.x : (targetMarshal.x || 500);
            const originY = typeof minion.y === 'number' ? minion.y : (targetMarshal.y || 300);
            const marshalX = typeof targetMarshal.x === 'number' ? targetMarshal.x : 500;
            const marshalY = typeof targetMarshal.y === 'number' ? targetMarshal.y : 300;

            // Golden energy tether & particle surge from fallen Military General to Marshal
            if (EngineVFX) {
              if (typeof EngineVFX.spawnBeam === 'function') {
                EngineVFX.spawnBeam(simulationState, {
                  type: 'tether',
                  caster: minion,
                  target: targetMarshal,
                  startX: originX,
                  startY: originY,
                  endX: marshalX,
                  endY: marshalY,
                  color: '#fde047',
                  width: 5,
                  duration: 0.35,
                  isTether: true
                });
              }

              if (typeof EngineVFX.spawnParticle === 'function') {
                for (let p = 0; p < 8; p++) {
                  const angle = (Math.PI * 2 * p) / 8;
                  EngineVFX.spawnParticle(simulationState, {
                    type: 'particle',
                    x: marshalX,
                    y: marshalY,
                    vx: Math.cos(angle) * 65,
                    vy: Math.sin(angle) * 65 - 20,
                    color: p % 2 === 0 ? '#fde047' : '#eab308',
                    radius: 4,
                    alpha: 1.0,
                    lifespan: 0.45
                  });
                }
              }
            }

            // Permanent +8 Attack Damage synced cleanly across root and main_stats
            const currentAtk = targetMarshal.main_stats?.attack_damage ??
                               targetMarshal.attack_damage ??
                               28;
            const updatedAtk = currentAtk + 8;
            if (targetMarshal.main_stats) {
              targetMarshal.main_stats.attack_damage = updatedAtk;
            }
            targetMarshal.attack_damage = updatedAtk;
            if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
              EngineUnit.syncStats(targetMarshal);
            }

            // Stacking +6% Attack Speed & +6% Movement Speed via EngineStatus
            if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
              EngineStatus.applyStatusEffect(
                targetMarshal,
                {
                  id: 'glorious_sacrifice_emp',
                  name: 'Glorious Sacrifice',
                  type: 'buff',
                  tags: ['PassiveStack'],
                  stackingMode: 'STACK_INTENSITY',
                  maxStacks: 8,
                  duration: 9999,
                  modifiers: {
                    attack_speedMult: function (t, s) {
                      return 1 + 0.06 * (s.stacks || 1);
                    },
                    movespeedMult: function (t, s) {
                      return 1 + 0.06 * (s.stacks || 1);
                    }
                  }
                },
                targetMarshal,
                simulationState
              );
            } else {
              const nextStacks = Math.min(6, (targetMarshal._gloriousSacrificeStacks || 0) + 1);
              targetMarshal._gloriousSacrificeStacks = nextStacks;
              const speedMult = 1 + 0.06 * nextStacks;
              targetMarshal.attack_speedMult = speedMult;
              targetMarshal.movespeedMult = speedMult;
              if (targetMarshal.main_stats) {
                targetMarshal.main_stats.attack_speedMult = speedMult;
                targetMarshal.main_stats.movespeedMult = speedMult;
              }
              if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
                EngineUnit.syncStats(targetMarshal);
              }
            }

            // Pooled floating combat text feedback
            const marshalId = resolveEntityId(targetMarshal, EngineUnit);
            if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
              EngineVFX.spawnFloatingText(simulationState, {
                text: '+8 ATK! +6% SPD!',
                x: marshalX,
                y: marshalY - 30,
                color: '#fde047',
                unitId: marshalId
              });
            } else if (simulationState && typeof simulationState.addFloatingText === 'function') {
              simulationState.addFloatingText({
                text: '+8 ATK! +6% SPD!',
                x: marshalX,
                y: marshalY - 30,
                color: '#fde047'
              });
            }

            // Subtle spatial audio cue on empowerment stack grant
            if (EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
              EngineAudio.playSpatialSFX('purchase', marshalX, 0.7);
            }
          }
        }
      },

      onDeactivate: function (caster, simulationState, passiveState, mergedConfig) {
        if (!caster) return;
        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        const unwrappedCaster = unwrapEntity(caster, EngineUnit);

        if (Array.isArray(caster._marshalGenerals)) {
          caster._marshalGenerals.length = 0;
        }
        delete caster._marshalGenerals;

        if (unwrappedCaster && unwrappedCaster !== caster) {
          if (Array.isArray(unwrappedCaster._marshalGenerals)) {
            unwrappedCaster._marshalGenerals.length = 0;
          }
          delete unwrappedCaster._marshalGenerals;
        }
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '008',
    name: 'Marshal',
    icon: '🎖️',
    role: 'summoner',
    description: "Pair in back row behind a tank to summon 8 generals that empower Marshal as they fall, overwhelming single-target foes. Avoid front/2v1 slots, divers, and AoE.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: attack_range, movespeed
    // Low stats: defense, attack_speed
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 50,
      health_current: 50,
      attack_damage: 10,
      attack_speed: 0.3,
      attack_range: 4,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 30,
      defense: 0
    },
    
    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 420,
      radius: 5,
      color: '#eab308',
      trailColor: '#fde047',
      particleColor: '#ca8a04',
      symbol: '🎖️',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));