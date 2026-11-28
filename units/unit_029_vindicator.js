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
    globalScope.Unit_029_Vindicator = unitModule;
  }

  return unitModule;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const PASSIVE_ABILITY_ID = 'retribution_bolt';
  const PASSIVE_STATUS_ID = 'retribution_bolt_passive';
  const DEFAULT_REFLECT_RATIO = 0.35;
  const DEFAULT_BOLT_SPEED = 580;

  /**
   * Fallback team normalizer used only when EngineArena is unavailable.
   */
  function fallbackNormalizeTeam(rawTeam) {
    if (rawTeam === undefined || rawTeam === null || String(rawTeam).trim() === '') return '';
    const t = String(rawTeam).trim().toLowerCase();
    if (t === 'user' || t === 'player') return 'user';
    if (t === 'enemy' || t === 'ai') return 'enemy';
    return t;
  }

  /**
   * Fallback lane normalizer used only when EngineArena is unavailable.
   */
  function fallbackNormalizeLane(rawLane) {
    if (rawLane === undefined || rawLane === null || String(rawLane).trim() === '') return '';
    const l = String(rawLane).trim().toLowerCase();
    if (l.includes('left') || l === '1') return 'left';
    if (l.includes('right') || l === '2') return 'right';
    return l;
  }

  /**
   * Resolves core engine subsystems from context, simulationState,
   * EngineAbilities.resolveEngineSubsystems, and global scopes.
   */
  function resolveEngineSubsystems(simulationState, context) {
    const cEngines = (context && context.engines) || {};
    const sEngines = (simulationState && simulationState.engines) || {};

    function getFromScopes(name) {
      if (context && context[name]) return context[name];
      if (cEngines[name]) return cEngines[name];
      if (sEngines[name]) return sEngines[name];
      if (simulationState && simulationState[name]) return simulationState[name];
      if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
      if (typeof window !== 'undefined' && window[name]) return window[name];
      if (typeof self !== 'undefined' && self[name]) return self[name];
      if (typeof global !== 'undefined' && global[name]) return global[name];
      return null;
    }

    const EngineAbilities = getFromScopes('EngineAbilities');
    const resolvedMap = (EngineAbilities && typeof EngineAbilities.resolveEngineSubsystems === 'function')
      ? (EngineAbilities.resolveEngineSubsystems(simulationState) || {})
      : {};

    function getEngine(name) {
      return getFromScopes(name) || resolvedMap[name] || null;
    }

    return {
      EngineArena: getEngine('EngineArena'),
      EngineUnit: getEngine('EngineUnit'),
      EngineStatus: getEngine('EngineStatus'),
      EnginePassives: getEngine('EnginePassives'),
      EngineTargeting: getEngine('EngineTargeting'),
      EngineProjectile: getEngine('EngineProjectile'),
      EngineCombat: getEngine('EngineCombat'),
      EngineVFX: getEngine('EngineVFX'),
      EngineAudio: getEngine('EngineAudio'),
      EngineAbilities: EngineAbilities
    };
  }

  /**
   * Unwraps polymorphic { unit, position/slot } wrappers via EngineUnit.unwrapUnit.
   */
  function unwrapEntity(entity, EngineUnit) {
    if (!entity) return entity;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (typeof entity.unit === 'object' && entity.unit !== null && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  /**
   * Resolves canonical unit ID via EngineUnit.getUnitId with safe fallback.
   */
  function getUnitIdentifier(unit, EngineUnit) {
    if (!unit) return null;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      const id = EngineUnit.getUnitId(unit);
      if (id !== null && id !== undefined) return id;
    }
    const unwrapped = unwrapEntity(unit, EngineUnit);
    return (unwrapped && (unwrapped.instanceId || unwrapped.id)) || unit.instanceId || unit.id || null;
  }

  /**
   * Evaluates unit vitality via EngineUnit.isUnitAlive / isUnitInactive with safe fallback.
   */
  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }

    const unwrapped = unwrapEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    if (unit !== unwrapped && (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone)) return false;
    if (unwrapped.stats && (unwrapped.stats.isDead || unwrapped.stats.despawned || unwrapped.stats.breached || unwrapped.stats.hasReachedZone)) return false;
    if (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number' && unwrapped.main_stats.health_current <= 0) return false;
    if (typeof unwrapped.health_current === 'number' && unwrapped.health_current <= 0) return false;
    return true;
  }

  /**
   * Extracts finite virtual arena coordinates from a flat or wrapped unit entity.
   */
  function getEntityPosition(entity, unwrapped) {
    const primary = unwrapped || entity;
    if (primary && typeof primary.x === 'number' && Number.isFinite(primary.x) &&
        typeof primary.y === 'number' && Number.isFinite(primary.y)) {
      return { x: primary.x, y: primary.y };
    }
    if (entity && entity.position &&
        typeof entity.position.x === 'number' && Number.isFinite(entity.position.x) &&
        typeof entity.position.y === 'number' && Number.isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    const x = (primary && typeof primary.x === 'number' && Number.isFinite(primary.x)) ? primary.x : 0;
    const y = (primary && typeof primary.y === 'number' && Number.isFinite(primary.y)) ? primary.y : 0;
    return { x: x, y: y };
  }

  /**
   * Verifies that `attacker` is an opposing-team unit entity (and not self or ally).
   */
  function isOpposingUnit(caster, attacker, EngineArena, EngineUnit) {
    if (!caster || !attacker || typeof attacker !== 'object') return false;
    const unwrappedCaster = unwrapEntity(caster, EngineUnit);
    const unwrappedAttacker = unwrapEntity(attacker, EngineUnit);
    if (!unwrappedCaster || !unwrappedAttacker) return false;
    if (unwrappedCaster === unwrappedAttacker) return false;

    const casterId = getUnitIdentifier(unwrappedCaster, EngineUnit);
    const attackerId = getUnitIdentifier(unwrappedAttacker, EngineUnit);
    if (casterId !== null && attackerId !== null && casterId === attackerId) return false;

    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      if (EngineArena.isSameTeam(unwrappedCaster, unwrappedAttacker)) return false;
    }

    let casterTeam = '';
    let attackerTeam = '';
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      casterTeam = EngineArena.getNormalizedTeam(unwrappedCaster);
      attackerTeam = EngineArena.getNormalizedTeam(unwrappedAttacker);
    } else {
      const normFn = (EngineArena && typeof EngineArena.normalizeTeam === 'function')
        ? EngineArena.normalizeTeam
        : fallbackNormalizeTeam;
      casterTeam = normFn(unwrappedCaster.team || unwrappedCaster.side);
      attackerTeam = normFn(unwrappedAttacker.team || unwrappedAttacker.side);
    }

    if (!casterTeam || !attackerTeam) return false;
    return casterTeam !== attackerTeam;
  }

  /**
   * Checks whether the unit currently has stealth active across flags or statusEffects.
   */
  function isUnitStealthed(rawUnit, unwrappedUnit) {
    const targets = [rawUnit, unwrappedUnit];
    for (let i = 0; i < targets.length; i++) {
      const u = targets[i];
      if (!u || typeof u !== 'object') continue;
      if (u.isStealthed === true || u.stealth === true) return true;
      if (u.main_stats && (u.main_stats.isStealthed === true || u.main_stats.stealth === true)) return true;
      if (u.stats && (u.stats.isStealthed === true || u.stats.stealth === true)) return true;

      if (Array.isArray(u.statusEffects)) {
        for (let j = 0; j < u.statusEffects.length; j++) {
          const s = u.statusEffects[j];
          if (!s) continue;
          if (typeof s.duration === 'number' && s.duration <= 0) continue;
          if (s.isStealthed === true || s.id === 'stealth' || s.id === 'ghostly_form_stealth') {
            return true;
          }
          if (Array.isArray(s.tags)) {
            for (let k = 0; k < s.tags.length; k++) {
              if (String(s.tags[k]).toLowerCase() === 'stealth') return true;
            }
          }
        }
      }
    }
    return false;
  }

  /**
   * Evaluates whether an enemy attacker is targetable and not stealthed.
   */
  function isEnemyTargetableAndVisible(rawAttacker, unwrappedAttacker, caster, EngineTargeting) {
    if (isUnitStealthed(rawAttacker, unwrappedAttacker)) {
      return false;
    }

    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      if (!EngineTargeting.isTargetable(rawAttacker, caster)) return false;
      if (unwrappedAttacker && unwrappedAttacker !== rawAttacker &&
          !EngineTargeting.isTargetable(unwrappedAttacker, caster)) {
        return false;
      }
      return true;
    }

    // Fallback targetability check when EngineTargeting is unavailable
    const targets = [rawAttacker, unwrappedAttacker];
    for (let i = 0; i < targets.length; i++) {
      const u = targets[i];
      if (!u || typeof u !== 'object') continue;
      if (u.isUntargetable === true || u.untargetable === true ||
          u.isInvulnerable === true || u.invulnerable === true) {
        return false;
      }
      if (Array.isArray(u.statusEffects)) {
        for (let j = 0; j < u.statusEffects.length; j++) {
          const s = u.statusEffects[j];
          if (!s) continue;
          if (typeof s.duration === 'number' && s.duration <= 0) continue;
          if (s.id === 'untargetable' || s.id === 'invulnerable' || s.id === 'divine_shield') {
            return false;
          }
          if (Array.isArray(s.tags)) {
            for (let k = 0; k < s.tags.length; k++) {
              const tagLower = String(s.tags[k]).toLowerCase();
              if (tagLower === 'untargetable' || tagLower === 'invulnerable') return false;
            }
          }
        }
      }
    }

    return true;
  }

  /**
   * Checks whether caster and target share the same arena lane.
   */
  function isSameLaneAligned(caster, target, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return Boolean(EngineArena.isSameLane(caster, target));
    }
    const normFn = (EngineArena && typeof EngineArena.normalizeLane === 'function')
      ? EngineArena.normalizeLane
      : fallbackNormalizeLane;
    const laneA = normFn(caster && caster.lane);
    const laneB = normFn(target && target.lane);
    if (!laneA || !laneB) return true;
    return laneA === laneB;
  }

  /**
   * Fires a Retribution Bolt at the enemy attacker for 40% of the damage received
   * whenever Vindicator receives damage from a targetable, alive, non-stealthed enemy unit.
   */
  function triggerRetributionBolt(caster, damageDetails, simulationState, context, config) {
    const subsystems = resolveEngineSubsystems(simulationState, context);
    const EngineArena = subsystems.EngineArena;
    const EngineUnit = subsystems.EngineUnit;
    const EngineTargeting = subsystems.EngineTargeting;
    const EngineProjectile = subsystems.EngineProjectile;
    const EngineCombat = subsystems.EngineCombat;
    const EngineVFX = subsystems.EngineVFX;
    const EngineAudio = subsystems.EngineAudio;

    const activeCaster = unwrapEntity(caster, EngineUnit);
    if (!activeCaster || typeof activeCaster !== 'object') {
      return { triggered: false, reason: 'NO_CASTER' };
    }

    if (!damageDetails || damageDetails.isDodged || damageDetails.isBlocked) {
      return { triggered: false, reason: 'NO_DAMAGE_RECEIVED' };
    }

    const damageReceived = Number(damageDetails.damage);
    if (!Number.isFinite(damageReceived) || damageReceived <= 0) {
      return { triggered: false, reason: 'ZERO_DAMAGE' };
    }

    const rawAttacker = damageDetails.attacker;
    if (!rawAttacker || typeof rawAttacker !== 'object') {
      return { triggered: false, reason: 'NO_ATTACKER' };
    }

    const activeAttacker = unwrapEntity(rawAttacker, EngineUnit);
    if (!activeAttacker || typeof activeAttacker !== 'object') {
      return { triggered: false, reason: 'INVALID_ATTACKER' };
    }

    // 1. Validate enemy unit affiliation
    if (!isOpposingUnit(activeCaster, activeAttacker, EngineArena, EngineUnit)) {
      return { triggered: false, reason: 'NOT_ENEMY_UNIT' };
    }

    // 2. Validate enemy unit is alive
    if (!isUnitAlive(rawAttacker, EngineUnit) || !isUnitAlive(activeAttacker, EngineUnit)) {
      return { triggered: false, reason: 'ATTACKER_DEAD' };
    }

    // 3. Validate enemy unit is not stealthed and is targetable
    if (!isEnemyTargetableAndVisible(rawAttacker, activeAttacker, activeCaster, EngineTargeting)) {
      return { triggered: false, reason: 'ATTACKER_NOT_TARGETABLE_OR_STEALTHED' };
    }

    // 4. Compute Retribution Bolt damage (35% of damage received)
    const reflectRatio = (config && typeof config.reflectRatio === 'number' && config.reflectRatio >= 0)
      ? config.reflectRatio
      : DEFAULT_REFLECT_RATIO;
    const boltDamage = damageReceived * reflectRatio;

    // Prevent negligible sub-pixel micro-damage chains
    if (!Number.isFinite(boltDamage) || boltDamage < 0.05) {
      return { triggered: false, reason: 'NEGLIGIBLE_DAMAGE' };
    }

    const casterPos = getEntityPosition(caster, activeCaster);
    const attackerPos = getEntityPosition(rawAttacker, activeAttacker);
    const casterId = getUnitIdentifier(activeCaster, EngineUnit);
    const sameLane = isSameLaneAligned(activeCaster, activeAttacker, EngineArena);
    const boltSpeed = (config && typeof config.boltSpeed === 'number' && config.boltSpeed > 0)
      ? config.boltSpeed
      : DEFAULT_BOLT_SPEED;

    const boltSpec = {
      x: casterPos.x,
      y: casterPos.y,
      targetX: attackerPos.x,
      targetY: attackerPos.y,
      lane: sameLane ? (activeCaster.lane || activeAttacker.lane) : (activeAttacker.lane || activeCaster.lane),
      profile: sameLane ? 'homing' : 'linear',
      behavior: 'direct',
      speed: boltSpeed,
      damage: boltDamage,
      radius: 7,
      size: 10,
      color: '#facc15',
      trailColor: '#fef08a',
      particleColor: '#facc15',
      symbol: '⚡',
      hasRibbon: true,
      trailType: 'ribbon',
      ribbonColor: '#facc15',
      ribbonWidth: 8,
      ribbonLength: 12,
      maxLifespan: 4.0,
      sfxKey: 'projectile_impact'
    };

    let spawnedProjectile = null;

    if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
      spawnedProjectile = EngineProjectile.spawnProjectile(activeCaster, activeAttacker, boltSpec, simulationState);
    } else if (simulationState && typeof simulationState === 'object') {
      if (!Array.isArray(simulationState.projectiles)) {
        simulationState.projectiles = [];
      }
      const dx = attackerPos.x - casterPos.x;
      const dy = attackerPos.y - casterPos.y;
      const angle = Math.atan2(dy, dx);
      spawnedProjectile = Object.assign({}, boltSpec, {
        id: 'proj_retribution_' + String(casterId || '029') + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        source: activeCaster,
        sourceId: casterId,
        target: activeAttacker,
        targetId: getUnitIdentifier(activeAttacker, EngineUnit),
        team: (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
          ? EngineArena.getNormalizedTeam(activeCaster)
          : fallbackNormalizeTeam(activeCaster.team || activeCaster.side),
        prevX: casterPos.x,
        prevY: casterPos.y,
        originX: casterPos.x,
        originY: casterPos.y,
        vx: Math.cos(angle) * boltSpeed,
        vy: Math.sin(angle) * boltSpeed,
        angle: angle,
        lifespan: 0,
        _hitUnitIds: [],
        isDead: false,
        trailHistory: []
      });
      simulationState.projectiles.push(spawnedProjectile);
    } else if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
      EngineCombat.calculateAndApplyDamage(activeCaster, activeAttacker, {
        baseDamageOverride: boltDamage,
        isRedirectedDamage: true
      }, simulationState);
    }

    // 5. Spatial Audio Feedback on Retribution Bolt Launch
    if (EngineAudio) {
      if (typeof EngineAudio.playSpatialSFX === 'function') {
        EngineAudio.playSpatialSFX('projectile_launch', casterPos.x, 0.75);
      } else if (typeof EngineAudio.triggerEvent === 'function') {
        EngineAudio.triggerEvent('projectile_launch', {
          x: casterPos.x,
          y: casterPos.y,
          sfxKey: 'projectile_launch',
          volume: 0.75
        });
      }
    }

    // 6. Visual Feedback via EngineVFX
    if (simulationState && typeof simulationState === 'object') {
      if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
        EngineVFX.spawnShockwave(simulationState, {
          shape: 'circle',
          x: casterPos.x,
          y: casterPos.y,
          radius: 14,
          maxRadius: 56,
          expandSpeed: 56 / 0.30,
          color: '#facc15',
          lineWidth: 2.5,
          alpha: 0.85,
          duration: 0.30
        });
      }

      if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
        const sparkCount = 6;
        const aimAngle = Math.atan2(attackerPos.y - casterPos.y, attackerPos.x - casterPos.x);
        for (let i = 0; i < sparkCount; i++) {
          const spread = aimAngle + (Math.random() - 0.5) * 0.9;
          const speed = 70 + Math.random() * 60;
          EngineVFX.spawnParticle(simulationState, {
            type: 'impact_burst',
            x: casterPos.x,
            y: casterPos.y,
            vx: Math.cos(spread) * speed,
            vy: Math.sin(spread) * speed,
            radius: 2.5,
            color: i % 2 === 0 ? '#facc15' : '#fef08a',
            alpha: 0.95,
            lifespan: 0.30
          });
        }
      }

      const floatingTextParams = {
        text: '⚖️ RETRIBUTION!',
        x: casterPos.x,
        y: casterPos.y - 28,
        color: '#facc15',
        fontSize: 14,
        duration: 0.75,
        unitId: casterId
      };

      if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
        EngineVFX.spawnFloatingText(simulationState, floatingTextParams);
      } else if (typeof simulationState.addFloatingText === 'function') {
        simulationState.addFloatingText(floatingTextParams);
      }
    }

    return {
      triggered: true,
      damage: boltDamage,
      target: activeAttacker,
      projectile: spawnedProjectile
    };
  }

  /**
   * Ensures the Retribution Bolt passive status effect (or fallback hook) is attached
   * to Vindicator and refreshed without duplicating listeners.
   */
  function ensureRetributionListener(caster, simulationState, context, config, passiveState) {
    const subsystems = resolveEngineSubsystems(simulationState, context);
    const EngineUnit = subsystems.EngineUnit;
    const EngineStatus = subsystems.EngineStatus;
    const activeCaster = unwrapEntity(caster, EngineUnit);

    if (!activeCaster || !isUnitAlive(caster, EngineUnit)) {
      removeRetributionListener(caster, simulationState, passiveState);
      return false;
    }

    const resolvedConfig = Object.assign({
      reflectRatio: DEFAULT_REFLECT_RATIO,
      boltSpeed: DEFAULT_BOLT_SPEED
    }, config || {});

    const statusConfig = {
      id: PASSIVE_STATUS_ID,
      name: 'Retribution Bolt',
      type: 'buff',
      isBuff: true,
      isPassiveBuff: true,
      abilityId: PASSIVE_ABILITY_ID,
      tags: ['Passive', 'passive_retribution_bolt', 'Retribution'],
      stackingMode: 'REFRESH',
      duration: 999999,
      onDamageTaken: function (target, status, damageDetails, state) {
        triggerRetributionBolt(target, damageDetails, state || simulationState, context, resolvedConfig);
      }
    };

    if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
      const existing = Array.isArray(activeCaster.statusEffects)
        ? activeCaster.statusEffects.find(function (s) { return s && s.id === PASSIVE_STATUS_ID; })
        : null;

      if (existing) {
        existing.duration = 999999;
        existing.onDamageTaken = statusConfig.onDamageTaken;
      } else {
        EngineStatus.applyStatusEffect(activeCaster, statusConfig, activeCaster, simulationState);
      }

      if (passiveState) {
        passiveState.appliedBuffs = [{
          target: activeCaster,
          statusId: PASSIVE_STATUS_ID,
          id: PASSIVE_STATUS_ID
        }];
      }
    } else {
      // Fallback only when EngineStatus is unavailable so damage never double-triggers
      if (!activeCaster._retributionFallbackHook) {
        const previousHook = (typeof activeCaster.onDamageTaken === 'function') ? activeCaster.onDamageTaken : null;
        const fallbackHook = function (attackerOrDetails, damageAmount, stateArg) {
          if (previousHook) {
            previousHook.apply(this, arguments);
          }
          const details = (attackerOrDetails && typeof attackerOrDetails === 'object' && attackerOrDetails.damage !== undefined)
            ? attackerOrDetails
            : { attacker: attackerOrDetails, damage: damageAmount };
          triggerRetributionBolt(activeCaster, details, stateArg || simulationState, context, resolvedConfig);
        };
        fallbackHook._isRetributionFallback = true;
        fallbackHook._previousHook = previousHook;
        activeCaster._retributionFallbackHook = fallbackHook;
        activeCaster.onDamageTaken = fallbackHook;
      }
    }

    return true;
  }

  /**
   * Cleans up Retribution Bolt passive status effects and fallback hooks when Vindicator dies or deactivates.
   */
  function removeRetributionListener(caster, simulationState, passiveState) {
    const subsystems = resolveEngineSubsystems(simulationState);
    const EngineUnit = subsystems.EngineUnit;
    const EngineStatus = subsystems.EngineStatus;
    const activeCaster = unwrapEntity(caster, EngineUnit);

    if (passiveState) {
      passiveState.active = false;
      passiveState.appliedBuffs = [];
      passiveState.zone = null;
      passiveState.aura = null;
      passiveState.telegraph = null;
    }

    const entitiesToClean = [activeCaster];
    if (caster && caster !== activeCaster) {
      entitiesToClean.push(caster);
    }

    for (let i = 0; i < entitiesToClean.length; i++) {
      const entity = entitiesToClean[i];
      if (!entity || typeof entity !== 'object') continue;

      if (entity.passiveState && entity.passiveState[PASSIVE_ABILITY_ID]) {
        entity.passiveState[PASSIVE_ABILITY_ID].active = false;
        entity.passiveState[PASSIVE_ABILITY_ID].appliedBuffs = [];
      }

      if (entity._retributionFallbackHook) {
        if (entity.onDamageTaken === entity._retributionFallbackHook) {
          entity.onDamageTaken = entity._retributionFallbackHook._previousHook || null;
        }
        entity._retributionFallbackHook = null;
      }

      if (Array.isArray(entity.statusEffects)) {
        if (EngineStatus && typeof EngineStatus.dispel === 'function') {
          EngineStatus.dispel(entity, [PASSIVE_STATUS_ID, 'passive_retribution_bolt'], simulationState);
        } else {
          entity.statusEffects = entity.statusEffects.filter(function (s) {
            if (!s) return false;
            if (s.id === PASSIVE_STATUS_ID || s.id === 'passive_retribution_bolt') return false;
            if (Array.isArray(s.tags) && s.tags.includes('passive_retribution_bolt')) return false;
            return true;
          });
        }
      }
    }
  }

  const abilityData = {
    retribution_bolt: {
      id: PASSIVE_ABILITY_ID,
      ability_name: 'Retribution Bolt',
      ability_description: 'Passively fires a bolt at the attacker whenever self takes damage from a targetable, non-stealthed enemy unit, dealing 35% of the damage received.',
      type: 'passive',
      isPassive: true,
      condition: 'always-on',
      cooldown: 0,
      reflectRatio: DEFAULT_REFLECT_RATIO,
      boltSpeed: DEFAULT_BOLT_SPEED,
      soundEffect: null,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveEngineSubsystems(simulationState);
        const EngineUnit = subsystems.EngineUnit;
        if (!isUnitAlive(caster, EngineUnit)) return false;

        const activeCaster = unwrapEntity(caster, EngineUnit);
        const activePState = activeCaster && activeCaster.passiveState && activeCaster.passiveState[PASSIVE_ABILITY_ID];
        const wrapperPState = caster && caster.passiveState && caster.passiveState[PASSIVE_ABILITY_ID];
        if ((activePState && activePState.active === true) || (wrapperPState && wrapperPState.active === true)) {
          return false;
        }
        return true;
      },

      onActivate: function (caster, simulationState, passiveState, config, executionContext) {
        const subsystems = resolveEngineSubsystems(simulationState, executionContext);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);

        const resolvedState = passiveState || {
          active: true,
          appliedBuffs: [],
          triggerTimer: 0,
          zone: null,
          aura: null
        };
        resolvedState.active = true;

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          if (activeCaster.passiveState[PASSIVE_ABILITY_ID] && activeCaster.passiveState[PASSIVE_ABILITY_ID] !== resolvedState) {
            Object.assign(resolvedState, activeCaster.passiveState[PASSIVE_ABILITY_ID], { active: true });
          }
          activeCaster.passiveState[PASSIVE_ABILITY_ID] = resolvedState;
        }

        if (caster && caster !== activeCaster) {
          caster.passiveState = caster.passiveState || {};
          caster.passiveState[PASSIVE_ABILITY_ID] = resolvedState;
        }

        ensureRetributionListener(activeCaster || caster, simulationState, executionContext, config, resolvedState);
        return null;
      },

      execute: function (caster, target, simulationState, context, config) {
        const subsystems = resolveEngineSubsystems(simulationState, context);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);
        let pState = null;

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          if (!activeCaster.passiveState[PASSIVE_ABILITY_ID]) {
            activeCaster.passiveState[PASSIVE_ABILITY_ID] = {
              active: true,
              appliedBuffs: [],
              triggerTimer: 0,
              zone: null,
              aura: null
            };
          }
          activeCaster.passiveState[PASSIVE_ABILITY_ID].active = true;
          pState = activeCaster.passiveState[PASSIVE_ABILITY_ID];

          if (caster && caster !== activeCaster) {
            caster.passiveState = caster.passiveState || {};
            caster.passiveState[PASSIVE_ABILITY_ID] = pState;
          }
        }

        ensureRetributionListener(activeCaster || caster, simulationState, context, config, pState);
        return null;
      },

      onUpdate: function (caster, simulationState, passiveState, config) {
        const subsystems = resolveEngineSubsystems(simulationState);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);
        if (activeCaster && passiveState) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          activeCaster.passiveState[PASSIVE_ABILITY_ID] = passiveState;
        }
        ensureRetributionListener(activeCaster || caster, simulationState, null, config, passiveState);
      },

      onDeactivate: function (caster, simulationState, passiveState, config) {
        removeRetributionListener(caster, simulationState, passiveState);
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '029',
    name: 'Vindicator',
    icon: '⚖️',
    role: 'tank',
    description: "Anchor frontline behind carries to reflect 35% of damage taken back at visible attackers, punishing rapid hits & AoE. Weak vs stealth, swarms, armor shred & slows.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: health_max, defense | Low stats: attack_damage, attack_speed, movespeed, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 1850,
      health_current: 1850,
      attack_damage: 10,
      attack_speed: 0.45,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 40,
      defense: 90
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE
    // Null since Vindicator is a melee unit (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE PASSIVE ABILITY DEFINITION
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));