/**
 * Unit Module: Monk (#014)
 * Role: Bruiser (Melee damage)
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
    globalScope.Unit_014_Monk = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const SUBSYSTEM_NAMES = [
    'EngineUnit',
    'EngineArena',
    'EngineTargeting',
    'EngineCombat',
    'EngineVFX',
    'EngineAbilities'
  ];

  /**
   * Resolves a single engine subsystem across context, simulationState, and global scope.
   */
  function resolveSingleSubsystem(name, context, simulationState) {
    if (context && typeof context === 'object') {
      if (context[name]) return context[name];
      if (context.engines && typeof context.engines === 'object' && context.engines[name]) {
        return context.engines[name];
      }
    }
    if (simulationState && typeof simulationState === 'object') {
      if (simulationState.engines && typeof simulationState.engines === 'object' && simulationState.engines[name]) {
        return simulationState.engines[name];
      }
      if (simulationState[name]) return simulationState[name];
    }
    if (typeof globalThis !== 'undefined' && globalThis && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window && window[name]) return window[name];
    if (typeof self !== 'undefined' && self && self[name]) return self[name];
    if (typeof global !== 'undefined' && global && global[name]) return global[name];
    return null;
  }

  /**
   * Centralized engine subsystem resolver.
   */
  function resolveSubsystems(context, simulationState) {
    const resolved = {};
    for (let i = 0; i < SUBSYSTEM_NAMES.length; i++) {
      const name = SUBSYSTEM_NAMES[i];
      resolved[name] = resolveSingleSubsystem(name, context, simulationState);
    }
    return resolved;
  }

  /**
   * Safely unwraps polymorphic `{ unit }` entity wrappers via EngineUnit.unwrapUnit.
   */
  function unwrapEntity(obj, EngineUnit) {
    if (!obj) return obj;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(obj);
    }
    return (typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit))
      ? obj.unit
      : obj;
  }

  /**
   * Validates that the target is a living, targetable opposing enemy unit in the same lane
   * and is never the Monk caster itself or an allied unit.
   */
  function isValidEnemyTarget(casterObj, targetObj, subsystems) {
    const subs = subsystems || resolveSubsystems(null, null);
    const EngineUnit = subs.EngineUnit;
    const EngineTargeting = subs.EngineTargeting;
    const EngineArena = subs.EngineArena;

    const c = unwrapEntity(casterObj, EngineUnit);
    const t = unwrapEntity(targetObj, EngineUnit);

    if (!c || !t || typeof c !== 'object' || typeof t !== 'object') return false;

    // Reject self-targeting via reference and canonical ID
    if (t === c || casterObj === targetObj) return false;
    const getCanonicalId = function (obj) {
      if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
        return EngineUnit.getUnitId(obj);
      }
      return obj?.instanceId ?? obj?.id ?? obj?.unit?.instanceId ?? obj?.unit?.id ?? null;
    };
    const casterId = getCanonicalId(casterObj);
    const targetId = getCanonicalId(targetObj);
    if (casterId != null && targetId != null && casterId === targetId) {
      return false;
    }

    // Reject dead, despawned, breached, or zero-HP targets via EngineUnit
    let isTargetAlive = false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      isTargetAlive = EngineUnit.isUnitAlive(targetObj);
    } else if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      isTargetAlive = !EngineUnit.isUnitInactive(targetObj);
    } else {
      const hp = (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function')
        ? EngineUnit.getHealthCurrent(targetObj)
        : (t.main_stats?.health_current ?? t.health_current ?? t.stats?.health_current ?? 0);
      isTargetAlive = !(
        t.isDead ||
        t.despawned ||
        t.breached ||
        t.hasReachedZone ||
        targetObj?.isDead ||
        targetObj?.despawned ||
        targetObj?.breached ||
        targetObj?.hasReachedZone ||
        hp <= 0
      );
    }
    if (!isTargetAlive) {
      return false;
    }

    // Reject stealthed, untargetable, or invulnerable enemy targets via EngineTargeting
    const canDetectStealth = Boolean(
      c.canTargetStealth ||
      c.detectsStealth ||
      casterObj?.canTargetStealth ||
      casterObj?.detectsStealth
    );

    if (!canDetectStealth) {
      if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
        if (!EngineTargeting.isTargetable(targetObj, casterObj)) {
          return false;
        }
      } else {
        const hasBlockingStatus = Array.isArray(t.statusEffects) && t.statusEffects.some(function (s) {
          if (!s || (typeof s.duration === 'number' && s.duration <= 0)) return false;
          const sid = String(s.id || '').toLowerCase();
          const tags = Array.isArray(s.tags) ? s.tags.map(function (tag) { return String(tag).toLowerCase(); }) : [];
          return Boolean(
            s.isStealthed ||
            sid === 'stealth' ||
            sid === 'ghostly_form_stealth' ||
            tags.includes('stealth') ||
            sid === 'untargetable' ||
            tags.includes('untargetable') ||
            sid === 'invulnerable' ||
            sid === 'divine_shield' ||
            tags.includes('invulnerable')
          );
        });
        const isBlocked = Boolean(
          t.isStealthed || t.stealth || targetObj?.isStealthed || targetObj?.stealth ||
          t.isUntargetable || t.untargetable || targetObj?.isUntargetable || targetObj?.untargetable ||
          t.isInvulnerable || t.invulnerable || targetObj?.isInvulnerable || targetObj?.invulnerable ||
          hasBlockingStatus
        );
        if (isBlocked) {
          return false;
        }
      }
    } else {
      const hasHardUntargetableStatus = Array.isArray(t.statusEffects) && t.statusEffects.some(function (s) {
        if (!s || (typeof s.duration === 'number' && s.duration <= 0)) return false;
        const sid = String(s.id || '').toLowerCase();
        const tags = Array.isArray(s.tags) ? s.tags.map(function (tag) { return String(tag).toLowerCase(); }) : [];
        return Boolean(
          sid === 'untargetable' ||
          tags.includes('untargetable') ||
          sid === 'invulnerable' ||
          sid === 'divine_shield' ||
          tags.includes('invulnerable')
        );
      });
      if (
        t.isUntargetable || t.untargetable || targetObj?.isUntargetable || targetObj?.untargetable ||
        t.isInvulnerable || t.invulnerable || targetObj?.isInvulnerable || targetObj?.invulnerable ||
        hasHardUntargetableStatus
      ) {
        return false;
      }
    }

    // Verify opposing teams via EngineArena
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      const casterTeam = EngineArena.getNormalizedTeam(casterObj);
      const targetTeam = EngineArena.getNormalizedTeam(targetObj);
      if (!casterTeam || !targetTeam) {
        return false;
      }
      if (typeof EngineArena.isSameTeam === 'function') {
        if (EngineArena.isSameTeam(casterObj, targetObj)) {
          return false;
        }
      } else if (casterTeam === targetTeam) {
        return false;
      }
    } else {
      const fallbackNormalizeTeam = function (entity) {
        const raw = String(entity?.team || entity?.side || entity?.unit?.team || entity?.unit?.side || '').trim().toLowerCase();
        if (raw === 'user' || raw === 'player') return 'user';
        if (raw === 'enemy' || raw === 'ai') return 'enemy';
        return '';
      };
      const casterTeam = fallbackNormalizeTeam(casterObj);
      const targetTeam = fallbackNormalizeTeam(targetObj);
      if (!casterTeam || !targetTeam || casterTeam === targetTeam) {
        return false;
      }
    }

    // Enforce same-lane rule (sameLaneOnly: true) via EngineArena
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      if (!EngineArena.isSameLane(casterObj, targetObj)) {
        return false;
      }
    } else {
      const fallbackNormalizeLane = function (entity) {
        const raw = String(entity?.lane ?? entity?.unit?.lane ?? '').trim().toLowerCase();
        if (!raw) return '';
        if (raw.includes('left') || raw === '1') return 'left';
        if (raw.includes('right') || raw === '2') return 'right';
        return raw;
      };
      const casterLane = fallbackNormalizeLane(casterObj);
      const targetLane = fallbackNormalizeLane(targetObj);
      if (casterLane && targetLane && casterLane !== targetLane) {
        return false;
      }
    }

    return true;
  }

  /**
   * Evaluates whether the target enemy is within Monk's melee cast reach in virtual arena coordinates,
   * matching EngineArena geometry and EngineAbilities.canCastDetailed reach formulas.
   */
  function isWithinMeleeCastRange(casterObj, targetObj, mergedConfig, subsystems) {
    const subs = subsystems || resolveSubsystems(null, null);
    const EngineUnit = subs.EngineUnit;
    const EngineArena = subs.EngineArena;

    const c = unwrapEntity(casterObj, EngineUnit);
    const t = unwrapEntity(targetObj, EngineUnit);

    if (!c || !t) return false;

    const extractCoords = function (obj, unwrapped) {
      if (typeof unwrapped?.x === 'number' && !Number.isNaN(unwrapped.x) &&
          typeof unwrapped?.y === 'number' && !Number.isNaN(unwrapped.y)) {
        return { x: unwrapped.x, y: unwrapped.y };
      }
      if (typeof obj?.x === 'number' && !Number.isNaN(obj.x) &&
          typeof obj?.y === 'number' && !Number.isNaN(obj.y)) {
        return { x: obj.x, y: obj.y };
      }
      if (typeof obj?.position?.x === 'number' && !Number.isNaN(obj.position.x) &&
          typeof obj?.position?.y === 'number' && !Number.isNaN(obj.position.y)) {
        return { x: obj.position.x, y: obj.position.y };
      }
      return null;
    };

    const casterCoords = extractCoords(casterObj, c);
    const targetCoords = extractCoords(targetObj, t);
    if (!casterCoords || !targetCoords) {
      return true;
    }

    const casterRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
      ? EngineArena.getUnitRadius(casterObj, 55)
      : ((c.model_config?.radius ?? c.radius ?? 55) * (c.model_config?.scale ?? c.scale ?? 1.0));

    const targetRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
      ? EngineArena.getUnitRadius(targetObj, 55)
      : ((t.model_config?.radius ?? t.radius ?? 55) * (t.model_config?.scale ?? t.scale ?? 1.0));

    const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
      ? EngineArena.getDistance(casterObj, targetObj)
      : Math.hypot(targetCoords.x - casterCoords.x, targetCoords.y - casterCoords.y);

    const rawRange = mergedConfig?.castRange ?? abilityData.flurry_strikes.castRange ?? 1.5;
    if (typeof rawRange !== 'number' || Number.isNaN(rawRange) || rawRange <= 0) {
      return true;
    }

    const isPhysical = Boolean(mergedConfig?.isPhysical ?? abilityData.flurry_strikes.isPhysical ?? true);
    const baseRangeInPixels = (rawRange <= 15)
      ? ((EngineArena && typeof EngineArena.getPixelRange === 'function')
          ? EngineArena.getPixelRange(rawRange)
          : (rawRange * 35))
      : rawRange;

    const isMeleeRange = (rawRange <= 1.5) || (isPhysical && rawRange <= 2);
    const effectiveReach = isMeleeRange
      ? Math.max(baseRangeInPixels + targetRadius, casterRadius + targetRadius + 10)
      : (baseRangeInPixels + targetRadius);

    return dist <= effectiveReach;
  }

  /**
   * Resolves a valid, in-range opposing enemy target in strict priority order:
   * 1. Explicit target argument and caster target locks
   * 2. EngineTargeting.findLaneTarget lane acquisition
   * 3. Nearest valid in-range enemy from simulationState entities/units
   */
  function resolveEnemyTarget(casterObj, targetObj, simulationState, mergedConfig, subsystems) {
    const subs = subsystems || resolveSubsystems(null, simulationState);
    const EngineUnit = subs.EngineUnit;
    const EngineArena = subs.EngineArena;
    const EngineTargeting = subs.EngineTargeting;

    const c = unwrapEntity(casterObj, EngineUnit);
    const isCasterInactive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
      ? EngineUnit.isUnitInactive(casterObj)
      : (!c ||
          Boolean(c.isDead || c.despawned || c.breached || c.hasReachedZone) ||
          ((c.main_stats?.health_current ?? c.health_current ?? 0) <= 0));

    if (isCasterInactive) return null;

    const priorityCandidates = [
      targetObj,
      c?.target,
      c?.activeTarget,
      c?.currentTarget,
      casterObj?.target,
      casterObj?.activeTarget,
      casterObj?.currentTarget
    ];

    for (let i = 0; i < priorityCandidates.length; i++) {
      const cand = priorityCandidates[i];
      if (!cand) continue;
      if (isValidEnemyTarget(casterObj, cand, subs) && isWithinMeleeCastRange(casterObj, cand, mergedConfig, subs)) {
        return unwrapEntity(cand, EngineUnit);
      }
    }

    const defaultWidth = EngineArena?.VIRTUAL_BOUNDS?.WIDTH ?? 1000;
    const defaultHeight = EngineArena?.VIRTUAL_BOUNDS?.HEIGHT ?? 1250;
    const arenaWidth = simulationState?.arenaWidth ?? simulationState?.arena?.width ?? simulationState?.arenaConfig?.width ?? defaultWidth;
    const arenaHeight = simulationState?.arenaHeight ?? simulationState?.arena?.height ?? simulationState?.arenaConfig?.height ?? defaultHeight;

    if (EngineTargeting && typeof EngineTargeting.findLaneTarget === 'function' && simulationState) {
      const laneTarget = EngineTargeting.findLaneTarget(casterObj, simulationState, arenaWidth, arenaHeight, targetObj);
      if (laneTarget && isValidEnemyTarget(casterObj, laneTarget, subs) && isWithinMeleeCastRange(casterObj, laneTarget, mergedConfig, subs)) {
        return unwrapEntity(laneTarget, EngineUnit);
      }
    }

    const pool = (Array.isArray(simulationState?.entities) && simulationState.entities.length > 0)
      ? simulationState.entities
      : (simulationState?.entities || simulationState?.units);

    if (Array.isArray(pool)) {
      let nearestEnemy = null;
      let smallestDist = Infinity;
      const cx = (typeof c?.x === 'number' && !Number.isNaN(c.x)) ? c.x : (casterObj?.x ?? 0);
      const cy = (typeof c?.y === 'number' && !Number.isNaN(c.y)) ? c.y : (casterObj?.y ?? 0);

      for (let i = 0; i < pool.length; i++) {
        const ent = pool[i];
        if (!ent) continue;
        const unwrappedEnt = unwrapEntity(ent, EngineUnit);
        if (!unwrappedEnt) continue;

        if (isValidEnemyTarget(casterObj, ent, subs) && isWithinMeleeCastRange(casterObj, ent, mergedConfig, subs)) {
          const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
            ? EngineArena.getDistance(casterObj, ent)
            : Math.hypot(
                ((typeof unwrappedEnt.x === 'number' && !Number.isNaN(unwrappedEnt.x)) ? unwrappedEnt.x : 0) - cx,
                ((typeof unwrappedEnt.y === 'number' && !Number.isNaN(unwrappedEnt.y)) ? unwrappedEnt.y : 0) - cy
              );
          if (dist < smallestDist) {
            smallestDist = dist;
            nearestEnemy = unwrappedEnt;
          }
        }
      }

      if (nearestEnemy) {
        return nearestEnemy;
      }
    }

    return null;
  }

  /**
   * Clears channeling flags across both unwrapped and wrapped caster references.
   */
  function clearChannelFlags(casterObj, fallbackCaster, EngineUnit) {
    const raw = casterObj || fallbackCaster;
    const unwrapped = unwrapEntity(raw, EngineUnit);
    if (unwrapped && typeof unwrapped === 'object') {
      unwrapped.isChanneling = false;
      unwrapped.currentChannel = null;
      unwrapped.channelState = null;
      unwrapped.channelTimer = 0;
    }
    if (raw && raw !== unwrapped && typeof raw === 'object') {
      raw.isChanneling = false;
      raw.currentChannel = null;
      raw.channelState = null;
      raw.channelTimer = 0;
    }
  }

  const abilityData = {
    flurry_strikes: {
      id: 'flurry_strikes',
      type: 'active',
      ability_name: 'Flurry Strikes',
      ability_description: 'Channels for 0.85s to deliver 7 rapid melee strikes to a same-lane enemy, dealing 0.75x attack damage per hit.',
      targetType: 'enemy',
      targetTeam: 'enemy',
      targeting: 'enemy',
      targetAllowed: 'enemy',
      excludeSelf: true,
      canTargetSelf: false,
      isOffensive: true,
      cooldown: 2.5,
      castRange: 1.5,
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'flurry_strikes',
      strikeCount: 7,
      damageRatio: 0.75,
      channelDuration: 0.85,
      tickInterval: 0.1,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const actualCaster = unwrapEntity(caster, EngineUnit);

        const isCasterInactive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
          ? EngineUnit.isUnitInactive(caster)
          : (!actualCaster ||
              Boolean(actualCaster.isDead || actualCaster.despawned || actualCaster.breached || actualCaster.hasReachedZone) ||
              ((actualCaster.main_stats?.health_current ?? actualCaster.health_current ?? 0) <= 0));

        if (isCasterInactive) return false;
        if (actualCaster.isCasting || actualCaster.isChanneling || caster?.isCasting || caster?.isChanneling) {
          return false;
        }

        const resolvedTarget = resolveEnemyTarget(caster, target, simulationState, mergedConfig, subsystems);
        return Boolean(resolvedTarget);
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const subsystems = resolveSubsystems(context, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const EngineVFX = subsystems.EngineVFX;
        const actualCaster = unwrapEntity(caster, EngineUnit);

        const isCasterInactive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
          ? EngineUnit.isUnitInactive(caster)
          : (!actualCaster ||
              Boolean(actualCaster.isDead || actualCaster.despawned || actualCaster.breached || actualCaster.hasReachedZone) ||
              ((actualCaster.main_stats?.health_current ?? actualCaster.health_current ?? 0) <= 0));

        if (isCasterInactive) return { success: false };

        const actualTarget = resolveEnemyTarget(caster, target, simulationState, mergedConfig, subsystems);
        if (!actualTarget) return { success: false };

        const strikeCount = Math.max(1, Math.floor(mergedConfig?.strikeCount ?? abilityData.flurry_strikes.strikeCount ?? 7));
        const damageRatio = mergedConfig?.damageRatio ?? abilityData.flurry_strikes.damageRatio ?? 0.75;
        const channelDuration = mergedConfig?.channelDuration ?? abilityData.flurry_strikes.channelDuration ?? 0.85;
        const tickInterval = mergedConfig?.tickInterval ?? abilityData.flurry_strikes.tickInterval ?? 0.1;

        const casterX = (typeof actualCaster.x === 'number' && !Number.isNaN(actualCaster.x)) ? actualCaster.x : 500;
        const casterY = (typeof actualCaster.y === 'number' && !Number.isNaN(actualCaster.y)) ? actualCaster.y : 500;
        const targetX = (typeof actualTarget.x === 'number' && !Number.isNaN(actualTarget.x)) ? actualTarget.x : casterX;
        const targetY = (typeof actualTarget.y === 'number' && !Number.isNaN(actualTarget.y)) ? actualTarget.y : casterY;

        if (targetX !== casterX || targetY !== casterY) {
          const facing = Math.atan2(targetY - casterY, targetX - casterX);
          actualCaster.facingAngle = facing;
          if (caster && caster !== actualCaster && typeof caster === 'object') {
            caster.facingAngle = facing;
          }
        }

        // 1. Visual Banner & Telegraph Setup via EngineVFX
        const bannerParams = {
          text: 'FLURRY STRIKES',
          abilityName: 'Flurry Strikes',
          icon: '📿',
          caster: actualCaster,
          duration: 1.2
        };
        if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        } else if (context && typeof context.createBanner === 'function') {
          context.createBanner(simulationState, bannerParams);
        } else if (simulationState && typeof simulationState.createBanner === 'function') {
          simulationState.createBanner(bannerParams);
        }

        const telegraphParams = {
          shape: 'circle',
          x: targetX,
          y: targetY,
          radius: 45,
          duration: 0.7,
          color: 'rgba(245, 158, 11, 0.45)',
          strokeColor: '#f59e0b',
          caster: actualCaster,
          target: actualTarget
        };
        if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        } else if (context && typeof context.createTelegraph === 'function') {
          context.createTelegraph(simulationState, telegraphParams);
        } else if (simulationState && typeof simulationState.createTelegraph === 'function') {
          simulationState.createTelegraph(telegraphParams);
        }

        // 2. Channeled Sequence Registration
        const channelState = {
          abilityId: 'flurry_strikes',
          duration: channelDuration,
          timer: channelDuration,
          tickInterval: tickInterval,
          tickTimer: 0.0,
          strikeCount: strikeCount,
          strikesPerformed: 0,
          isPhysical: true,
          mergedConfig: mergedConfig || abilityData.flurry_strikes,
          target: actualTarget,

          onTick: function (c, simState) {
            const tickSubsystems = resolveSubsystems(context, simState);
            const TickEngineUnit = tickSubsystems.EngineUnit;
            const TickEngineCombat = tickSubsystems.EngineCombat;
            const TickEngineVFX = tickSubsystems.EngineVFX;

            const rawCaster = c || actualCaster;
            const currentCaster = unwrapEntity(rawCaster, TickEngineUnit);
            const rawTarget = channelState.target || actualTarget;
            const currentTarget = unwrapEntity(rawTarget, TickEngineUnit);

            const isDeadCaster = (TickEngineUnit && typeof TickEngineUnit.isUnitInactive === 'function')
              ? TickEngineUnit.isUnitInactive(rawCaster)
              : (!currentCaster ||
                  Boolean(currentCaster.isDead || currentCaster.despawned || currentCaster.breached || currentCaster.hasReachedZone) ||
                  ((currentCaster.main_stats?.health_current ?? currentCaster.health_current ?? 0) <= 0));

            if (isDeadCaster || !isValidEnemyTarget(currentCaster, currentTarget, tickSubsystems)) {
              clearChannelFlags(rawCaster, actualCaster, TickEngineUnit);
              return;
            }

            const hitX = (typeof currentTarget.x === 'number' && !Number.isNaN(currentTarget.x)) ? currentTarget.x : targetX;
            const hitY = (typeof currentTarget.y === 'number' && !Number.isNaN(currentTarget.y)) ? currentTarget.y : targetY;
            const curCasterX = (typeof currentCaster.x === 'number' && !Number.isNaN(currentCaster.x)) ? currentCaster.x : casterX;
            const curCasterY = (typeof currentCaster.y === 'number' && !Number.isNaN(currentCaster.y)) ? currentCaster.y : casterY;

            if (hitX !== curCasterX || hitY !== curCasterY) {
              const strikeFacing = Math.atan2(hitY - curCasterY, hitX - curCasterX);
              currentCaster.facingAngle = strikeFacing;
              if (rawCaster && rawCaster !== currentCaster && typeof rawCaster === 'object') {
                rawCaster.facingAngle = strikeFacing;
              }
            }

            // Calculate 75% AD damage per strike
            const baseAD = currentCaster.main_stats?.attack_damage ?? currentCaster.attack_damage ?? 25;
            const damagePerStrike = baseAD * damageRatio;

            if (TickEngineCombat && typeof TickEngineCombat.calculateAndApplyDamage === 'function') {
              TickEngineCombat.calculateAndApplyDamage(
                currentCaster,
                currentTarget,
                { baseDamageOverride: damagePerStrike, isPhysical: true },
                simState
              );
            }

            // Spawn multi-strike golden/amber particle burst & directional gold rectangular shockwave via EngineVFX
            if (simState) {
              const particleCount = 8;
              if (TickEngineVFX && typeof TickEngineVFX.spawnParticle === 'function') {
                for (let p = 0; p < particleCount; p++) {
                  const angle = Math.random() * Math.PI * 2;
                  const speed = 60 + Math.random() * 60;
                  const particleColor = (p % 2 === 0) ? '#f59e0b' : '#fbbf24';

                  TickEngineVFX.spawnParticle(simState, {
                    type: 'impact_burst',
                    x: hitX,
                    y: hitY,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    color: particleColor,
                    radius: 3 + Math.random() * 2,
                    lifespan: 0.35
                  });
                }
              } else {
                simState.particles = simState.particles || [];
                if (Array.isArray(simState.particles)) {
                  for (let p = 0; p < particleCount; p++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = 60 + Math.random() * 60;
                    const particleColor = (p % 2 === 0) ? '#f59e0b' : '#fbbf24';

                    simState.particles.push({
                      type: 'impact_burst',
                      x: hitX,
                      y: hitY,
                      vx: Math.cos(angle) * speed,
                      vy: Math.sin(angle) * speed,
                      color: particleColor,
                      radius: 3 + Math.random() * 2,
                      lifespan: 0.35,
                      elapsed: 0,
                      active: true
                    });
                  }
                }
              }

              const strikeAngle = Math.atan2(hitY - curCasterY, hitX - curCasterX);
              const shockwaveParams = {
                shape: 'rectangle',
                x: (curCasterX + hitX) * 0.5,
                y: (curCasterY + hitY) * 0.5,
                angle: strikeAngle,
                width: 150,
                maxWidth: 300,
                height: 60,
                maxHeight: 110,
                color: '#ffd700',
                fillColor: 'rgba(251, 191, 36, 0.25)',
                lineWidth: 4,
                duration: 0.5,
                expandSpeed: 300
              };

              if (TickEngineVFX && typeof TickEngineVFX.spawnShockwave === 'function') {
                TickEngineVFX.spawnShockwave(simState, shockwaveParams);
              } else {
                simState.shockwaves = simState.shockwaves || [];
                if (Array.isArray(simState.shockwaves)) {
                  simState.shockwaves.push({
                    shape: shockwaveParams.shape,
                    x: shockwaveParams.x,
                    y: shockwaveParams.y,
                    angle: shockwaveParams.angle,
                    width: shockwaveParams.width,
                    maxWidth: shockwaveParams.maxWidth,
                    height: shockwaveParams.height,
                    maxHeight: shockwaveParams.maxHeight,
                    color: shockwaveParams.color,
                    fillColor: shockwaveParams.fillColor,
                    lineWidth: shockwaveParams.lineWidth,
                    duration: shockwaveParams.duration,
                    maxLife: shockwaveParams.duration,
                    life: shockwaveParams.duration,
                    elapsed: 0,
                    expandSpeed: shockwaveParams.expandSpeed,
                    active: true
                  });
                }
              }
            }

            channelState.strikesPerformed++;
            if (channelState.strikesPerformed >= strikeCount) {
              clearChannelFlags(rawCaster, actualCaster, TickEngineUnit);
            }
          },

          onComplete: function (c, simState) {
            const completeSubsystems = resolveSubsystems(context, simState);
            clearChannelFlags(c, actualCaster, completeSubsystems.EngineUnit);
          },

          onInterrupt: function (c, reason) {
            const interruptSubsystems = resolveSubsystems(context, simulationState);
            clearChannelFlags(c, actualCaster, interruptSubsystems.EngineUnit);
          }
        };

        actualCaster.isChanneling = true;
        actualCaster.currentChannel = channelState;
        actualCaster.channelState = channelState;
        actualCaster.channelTimer = channelDuration;
        if (caster && caster !== actualCaster && typeof caster === 'object') {
          caster.isChanneling = true;
          caster.currentChannel = channelState;
          caster.channelState = channelState;
          caster.channelTimer = channelDuration;
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '014',
    name: 'Monk',
    icon: '📿',
    role: 'bruiser',
    description: "Rushes gaps with 7-hit Flurry Strikes to shred ranged carries & shields. Weak vs heavy armor, disarms, slows & 2v1 swarms.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 550,
      health_current: 550,
      attack_damage: 25,
      attack_speed: 1.4,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 130,
      defense: 25
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));