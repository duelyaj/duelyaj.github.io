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
    globalScope.Unit_040_Seraph = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const ATTACH_OFFSET_X = 22;
  const ATTACH_OFFSET_Y = -24;
  const ATTACHED_SCALE_MULTIPLIER = 0.60;
  const GUARDIAN_STATUS_ID = 'guardian_grace';

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  function resolveSubsystems(simulationState, contextOrOptions) {
    const root = getGlobalScope();
    const ctx = (contextOrOptions && typeof contextOrOptions === 'object') ? contextOrOptions : {};
    const sim = (simulationState && typeof simulationState === 'object') ? simulationState : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};
    const simEngines = (sim.engines && typeof sim.engines === 'object') ? sim.engines : {};

    const abilitiesEngine =
      ctx.EngineAbilities ||
      ctxEngines.EngineAbilities ||
      simEngines.EngineAbilities ||
      sim.EngineAbilities ||
      root.EngineAbilities ||
      null;

    const resolvedMap =
      (abilitiesEngine && typeof abilitiesEngine.resolveEngineSubsystems === 'function')
        ? (abilitiesEngine.resolveEngineSubsystems(simulationState) || {})
        : {};

    function pick(subsystemName) {
      return (
        ctx[subsystemName] ||
        ctxEngines[subsystemName] ||
        resolvedMap[subsystemName] ||
        simEngines[subsystemName] ||
        sim[subsystemName] ||
        root[subsystemName] ||
        null
      );
    }

    return {
      EngineAbilities: abilitiesEngine,
      EngineArena: pick('EngineArena'),
      EngineCombat: pick('EngineCombat'),
      EngineStatus: pick('EngineStatus'),
      EngineTargeting: pick('EngineTargeting'),
      EngineUnit: pick('EngineUnit'),
      EngineVFX: pick('EngineVFX')
    };
  }

  function unwrapUnitEntity(entity, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity && typeof entity === 'object' && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function getCanonicalUnitId(entity, EngineUnit) {
    if (!entity || typeof entity !== 'object') return null;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(entity);
    }
    const unwrapped = unwrapUnitEntity(entity, EngineUnit);
    return (
      unwrapped.instanceId ??
      unwrapped.id ??
      entity.instanceId ??
      entity.id ??
      null
    );
  }

  function isUnitAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return Boolean(EngineUnit.isUnitAlive(unit));
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) {
      return false;
    }
    const hp = unwrapped.main_stats?.health_current ?? unwrapped.health_current ?? unwrapped.stats?.health_current;
    if (typeof hp === 'number' && Number.isFinite(hp) && hp <= 0) {
      return false;
    }
    return true;
  }

  function isUnitExiledOrHidden(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    return Boolean(
      unit.isExiled || unit.isSuspended || unit.isHidden ||
      (unwrapped && (unwrapped.isExiled || unwrapped.isSuspended || unwrapped.isHidden))
    );
  }

  function isSameTeam(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(unitA, unitB));
    }
    const extractTeam = function (u) {
      const raw = u.team !== undefined ? u.team : (u.side !== undefined ? u.side : (u.unit && (u.unit.team ?? u.unit.side)));
      if (raw === null || raw === undefined) return '';
      const str = String(raw).toLowerCase().trim();
      if (str === 'player' || str === 'user') return 'user';
      if (str === 'ai' || str === 'enemy') return 'enemy';
      return str;
    };
    const teamA = extractTeam(unitA);
    const teamB = extractTeam(unitB);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  function getDistance(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(unitA, unitB);
    }
    const ax = (unitA && typeof unitA.x === 'number') ? unitA.x : 0;
    const ay = (unitA && typeof unitA.y === 'number') ? unitA.y : 0;
    const bx = (unitB && typeof unitB.x === 'number') ? unitB.x : 0;
    const by = (unitB && typeof unitB.y === 'number') ? unitB.y : 0;
    return Math.hypot(bx - ax, by - ay);
  }

  function getHealthCurrent(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function') {
      return EngineUnit.getHealthCurrent(unit);
    }
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    return unwrapped?.main_stats?.health_current ?? unwrapped?.health_current ?? unwrapped?.stats?.health_current ?? 0;
  }

  function getHealthMax(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getHealthMax === 'function') {
      return EngineUnit.getHealthMax(unit);
    }
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    return unwrapped?.main_stats?.health_max ?? unwrapped?.health_max ?? unwrapped?.stats?.health_max ?? 0;
  }

  /**
   * Verifies that `candidate` is a genuine deployed ally unit
   * (i.e., not a summon, minion, clone, or entity created by an ability or effect).
   */
  function isDeployedAllyUnit(caster, candidate, subsystems) {
    if (!caster || !candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return false;
    }

    const { EngineArena, EngineUnit } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    const unwrappedCandidate = unwrapUnitEntity(candidate, EngineUnit);

    if (!unwrappedCaster || !unwrappedCandidate || typeof unwrappedCandidate !== 'object') {
      return false;
    }
    if (candidate === caster || unwrappedCandidate === unwrappedCaster) {
      return false;
    }

    // Must be a unit entity rather than a coordinate pair or damage zone marker
    const isUnitEntity = Boolean(
      unwrappedCandidate.id ||
      unwrappedCandidate.instanceId ||
      unwrappedCandidate.main_stats ||
      unwrappedCandidate.health_max !== undefined
    );
    if (!isUnitEntity) {
      return false;
    }
    if (
      unwrappedCandidate.isDamageZone ||
      unwrappedCandidate.isStageBreach ||
      candidate.isVisualEffectOnly === true ||
      unwrappedCandidate.isVisualEffectOnly === true
    ) {
      return false;
    }

    // Must be alive and actively present on the battlefield
    if (!isUnitAlive(unwrappedCandidate, EngineUnit)) {
      return false;
    }
    if (isUnitExiledOrHidden(candidate, EngineUnit)) {
      return false;
    }

    // Must belong to the same team
    if (!isSameTeam(unwrappedCaster, unwrappedCandidate, EngineArena)) {
      return false;
    }

    // Exclude any unit created by an ability or effect (minions, summons, clones, illusions)
    const rawInstanceId = String(
      unwrappedCandidate.instanceId ?? candidate.instanceId ?? ''
    ).toLowerCase();

    if (
      candidate.isMinion === true ||
      unwrappedCandidate.isMinion === true ||
      candidate.isSummon === true ||
      unwrappedCandidate.isSummon === true ||
      candidate.isSummoned === true ||
      unwrappedCandidate.isSummoned === true ||
      candidate.isClone === true ||
      unwrappedCandidate.isClone === true ||
      candidate.isIllusion === true ||
      unwrappedCandidate.isIllusion === true ||
      candidate.createdByAbility === true ||
      unwrappedCandidate.createdByAbility === true ||
      candidate.createdByEffect === true ||
      unwrappedCandidate.createdByEffect === true ||
      candidate.summonerId != null ||
      unwrappedCandidate.summonerId != null ||
      candidate.masterId != null ||
      unwrappedCandidate.masterId != null ||
      candidate.masterRef != null ||
      unwrappedCandidate.masterRef != null ||
      candidate.master != null ||
      unwrappedCandidate.master != null ||
      rawInstanceId.indexOf('minion_') === 0
    ) {
      return false;
    }

    return true;
  }

  function hasActiveGuardianGrace(unit, EngineUnit) {
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    const lists = [unit && unit.statusEffects, unwrapped && unwrapped.statusEffects];
    for (let l = 0; l < lists.length; l++) {
      const arr = lists[l];
      if (!Array.isArray(arr)) continue;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (!s || typeof s !== 'object') continue;
        if (s.expired || s.isDead || s.active === false) continue;
        if (!s.isPermanent && typeof s.duration === 'number' && s.duration <= 0) continue;
        if (s.id === GUARDIAN_STATUS_ID) {
          return true;
        }
      }
    }
    return false;
  }

  function isCasterCurrentlyAttached(caster, simulationState, subsystems) {
    const { EngineUnit } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    if (!unwrappedCaster) return false;

    const stateData = unwrappedCaster._guardianGraceState || caster._guardianGraceState;
    if (stateData && stateData.active && stateData.hostUnit) {
      if (!isUnitAlive(stateData.hostUnit, EngineUnit)) {
        // Host died: immediately kill Seraph
        killAttachedCaster(caster, stateData.hostUnit, simulationState, subsystems);
        return false;
      }
      if (hasActiveGuardianGrace(stateData.hostUnit, EngineUnit)) {
        return true;
      }
      // Status ended externally while host is alive; ensure clean separation
      detachCasterFromAlly(caster, stateData.hostUnit, simulationState, subsystems);
      return false;
    }

    return Boolean(unwrappedCaster.isAttached || caster.isAttached);
  }

  function syncAttachedCasterPosition(caster, hostUnit, simulationState, subsystems) {
    if (!caster || !hostUnit) return;
    const { EngineArena, EngineUnit } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    const unwrappedHost = unwrapUnitEntity(hostUnit, EngineUnit);
    if (!unwrappedCaster || !unwrappedHost) return;

    const arenaWidth =
      simulationState?.arenaWidth ??
      simulationState?.arena?.width ??
      EngineArena?.VIRTUAL_BOUNDS?.WIDTH ??
      1000;
    const arenaHeight =
      simulationState?.arenaHeight ??
      simulationState?.arena?.height ??
      EngineArena?.VIRTUAL_BOUNDS?.HEIGHT ??
      1250;

    // Mirror host lane so Seraph targets and attacks enemies in the host's lane while attached
    if (unwrappedHost.lane !== undefined) {
      unwrappedCaster.lane = unwrappedHost.lane;
      caster.lane = unwrappedHost.lane;
    }

    const hostX = typeof unwrappedHost.x === 'number' ? unwrappedHost.x : (hostUnit.x ?? 0);
    const hostY = typeof unwrappedHost.y === 'number' ? unwrappedHost.y : (hostUnit.y ?? 0);

    let nextX = hostX + ATTACH_OFFSET_X;
    let nextY = hostY + ATTACH_OFFSET_Y;

    if (EngineArena && typeof EngineArena.clampToLane === 'function') {
      const clamped = EngineArena.clampToLane(nextX, nextY, 20, unwrappedCaster.lane, arenaWidth, arenaHeight);
      if (clamped && typeof clamped.x === 'number' && typeof clamped.y === 'number') {
        nextX = clamped.x;
        nextY = clamped.y;
      }
    }

    unwrappedCaster.x = nextX;
    unwrappedCaster.y = nextY;
    caster.x = nextX;
    caster.y = nextY;

    if (unwrappedCaster.position && typeof unwrappedCaster.position === 'object') {
      unwrappedCaster.position.x = nextX;
      unwrappedCaster.position.y = nextY;
    }
    if (caster.position && typeof caster.position === 'object') {
      caster.position.x = nextX;
      caster.position.y = nextY;
    }
    if (typeof unwrappedHost.facingAngle === 'number' && Number.isFinite(unwrappedHost.facingAngle)) {
      unwrappedCaster.facingAngle = unwrappedHost.facingAngle;
      caster.facingAngle = unwrappedHost.facingAngle;
    }
  }

  function expireVfxReference(ref) {
    if (!ref || typeof ref !== 'object') return;
    ref.active = false;
    ref.expired = true;
    ref.isDead = true;
    ref.isPermanent = false;
    ref.duration = 0;
    ref.life = 0;
  }

  function attachCasterToAlly(caster, hostUnit, simulationState, subsystems) {
    const { EngineUnit, EngineVFX } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    const unwrappedHost = unwrapUnitEntity(hostUnit, EngineUnit);
    if (!unwrappedCaster || !unwrappedHost) return null;

    // Detach any prior attachment first
    const priorState = unwrappedCaster._guardianGraceState || caster._guardianGraceState;
    if (priorState && priorState.active) {
      detachCasterFromAlly(caster, priorState.hostUnit, simulationState, subsystems);
    }

    const originalScale =
      unwrappedCaster.model_config?.scale ??
      unwrappedCaster.scale ??
      1.0;
    const originalLane = unwrappedCaster.lane;
    const originalZIndex = unwrappedCaster.zIndex;
    const originalRenderAboveHost = unwrappedCaster.renderAboveHost;
    const originalShowHealthBar =
      unwrappedCaster.showHealthBar !== undefined
        ? unwrappedCaster.showHealthBar
        : (caster.showHealthBar !== undefined ? caster.showHealthBar : true);
    const originalHasShadow =
      unwrappedCaster.hasShadow !== undefined
        ? unwrappedCaster.hasShadow
        : (caster.hasShadow !== undefined ? caster.hasShadow : true);

    const attachmentState = {
      active: true,
      detached: false,
      caster: unwrappedCaster,
      hostUnit: unwrappedHost,
      hostId: getCanonicalUnitId(unwrappedHost, EngineUnit),
      originalScale: originalScale,
      originalLane: originalLane,
      originalZIndex: originalZIndex,
      originalRenderAboveHost: originalRenderAboveHost,
      originalShowHealthBar: originalShowHealthBar,
      originalHasShadow: originalHasShadow,
      haloTelegraph: null,
      tetherBeam: null
    };

    unwrappedCaster._guardianGraceState = attachmentState;
    caster._guardianGraceState = attachmentState;

    // Configure Seraph as a pure visual-effect-only model riding the host ally
    const applyFlags = function (obj) {
      if (!obj || typeof obj !== 'object') return;
      obj.isAttached = true;
      obj.attachedTo = unwrappedHost;
      obj.attachedTarget = unwrappedHost;
      obj.attachedAllyId = attachmentState.hostId;
      obj.isVisualEffectOnly = true;
      obj.isUnaffectedByEffects = true;
      obj.dieWithHost = true;
      obj.isUntargetable = true;
      obj.untargetable = true;
      obj.isInvulnerable = true;
      obj.invulnerable = true;
      obj.isMoveRestricted = true;
      obj.isAttackRestricted = false;
      obj.isDisarmed = false;
      obj.canAttackDamageZoneWhileAttached = true;
      obj.zIndex = 100;
      obj.renderAboveHost = true;
      obj.showHealthBar = false;
      obj.hasShadow = false;
      obj.scale = originalScale * ATTACHED_SCALE_MULTIPLIER;
      if (obj.model_config && typeof obj.model_config === 'object') {
        obj.model_config.scale = originalScale * ATTACHED_SCALE_MULTIPLIER;
      }
      if (obj.main_stats && typeof obj.main_stats === 'object') {
        obj.main_stats.isUntargetable = true;
        obj.main_stats.untargetable = true;
        obj.main_stats.isInvulnerable = true;
        obj.main_stats.invulnerable = true;
      }
      if (obj.stats && typeof obj.stats === 'object') {
        obj.stats.isUntargetable = true;
        obj.stats.untargetable = true;
        obj.stats.isInvulnerable = true;
        obj.stats.invulnerable = true;
      }
    };

    applyFlags(caster);
    applyFlags(unwrappedCaster);

    if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
      EngineUnit.syncStats(unwrappedCaster);
      if (caster !== unwrappedCaster) {
        EngineUnit.syncStats(caster);
      }
    }

    // Re-apply visual and protection flags after syncStats to ensure none are overwritten
    applyFlags(caster);
    applyFlags(unwrappedCaster);

    syncAttachedCasterPosition(caster, hostUnit, simulationState, subsystems);

    // Create permanent golden halo telegraph following the attached ally
    const telegraphParams = {
      shape: 'circle',
      x: unwrappedHost.x,
      y: unwrappedHost.y,
      radius: 56,
      duration: Infinity,
      isPermanent: true,
      followTarget: true,
      target: unwrappedHost,
      targetId: attachmentState.hostId,
      caster: unwrappedCaster,
      icon: '🪽',
      pulseIcon: true,
      color: 'rgba(253, 224, 71, 0.20)',
      strokeColor: '#facc15'
    };

    if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
      attachmentState.haloTelegraph = EngineVFX.createTelegraph(simulationState, telegraphParams);
    }

    // Create permanent radiant tether beam between Seraph and the attached ally
    if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
      attachmentState.tetherBeam = EngineVFX.spawnBeam(simulationState, {
        type: 'tether',
        isTether: true,
        caster: unwrappedCaster,
        target: unwrappedHost,
        color: '#facc15',
        width: 3,
        duration: Infinity,
        isPermanent: true
      });
    }

    return attachmentState;
  }

  function clearAttachmentProperties(caster, unwrappedCaster, attachmentState) {
    const restoredScale = (attachmentState && typeof attachmentState.originalScale === 'number')
      ? attachmentState.originalScale
      : 1.0;
    const restoredZIndex = attachmentState ? attachmentState.originalZIndex : undefined;
    const restoredRenderAboveHost = (attachmentState && attachmentState.originalRenderAboveHost !== undefined)
      ? attachmentState.originalRenderAboveHost
      : false;
    const restoredShowHealthBar = (attachmentState && attachmentState.originalShowHealthBar !== undefined)
      ? attachmentState.originalShowHealthBar
      : true;
    const restoredHasShadow = (attachmentState && attachmentState.originalHasShadow !== undefined)
      ? attachmentState.originalHasShadow
      : true;

    const clearFlags = function (obj) {
      if (!obj || typeof obj !== 'object') return;
      obj.isAttached = false;
      obj.canAttackDamageZoneWhileAttached = false;
      obj.attachedTo = null;
      obj.attachedTarget = null;
      obj.attachedAllyId = null;
      obj.isVisualEffectOnly = false;
      obj.isUnaffectedByEffects = false;
      obj.dieWithHost = false;
      obj.isUntargetable = false;
      obj.untargetable = false;
      obj.isInvulnerable = false;
      obj.invulnerable = false;
      obj.isMoveRestricted = false;
      if (restoredZIndex !== undefined) {
        obj.zIndex = restoredZIndex;
      } else {
        obj.zIndex = undefined;
        delete obj.zIndex;
      }
      obj.renderAboveHost = restoredRenderAboveHost;
      obj.showHealthBar = restoredShowHealthBar;
      obj.hasShadow = restoredHasShadow;
      obj.scale = restoredScale;
      if (obj.model_config && typeof obj.model_config === 'object') {
        obj.model_config.scale = restoredScale;
      }
      if (obj.main_stats && typeof obj.main_stats === 'object') {
        obj.main_stats.isUntargetable = false;
        obj.main_stats.untargetable = false;
        obj.main_stats.isInvulnerable = false;
        obj.main_stats.invulnerable = false;
      }
      if (obj.stats && typeof obj.stats === 'object') {
        obj.stats.isUntargetable = false;
        obj.stats.untargetable = false;
        obj.stats.isInvulnerable = false;
        obj.stats.invulnerable = false;
      }
    };

    clearFlags(caster);
    clearFlags(unwrappedCaster);
  }

  function killAttachedCaster(caster, hostUnit, simulationState, subsystems) {
    if (!caster) return;
    const { EngineUnit, EngineStatus } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    if (!unwrappedCaster) return;

    const attachmentState = unwrappedCaster._guardianGraceState || caster._guardianGraceState;

    // 1. Guard against duplicate execution
    if ((attachmentState && attachmentState.detached) || unwrappedCaster._seraphHostDeathHandled || caster._seraphHostDeathHandled) {
      return;
    }
    unwrappedCaster._seraphHostDeathHandled = true;
    caster._seraphHostDeathHandled = true;

    const resolvedHost = hostUnit || (attachmentState && attachmentState.hostUnit) || unwrappedCaster.attachedTo;

    // 2. Expire haloTelegraph and tetherBeam via expireVfxReference
    if (attachmentState) {
      attachmentState.active = false;
      attachmentState.detached = true;
      expireVfxReference(attachmentState.haloTelegraph);
      expireVfxReference(attachmentState.tetherBeam);
      attachmentState.haloTelegraph = null;
      attachmentState.tetherBeam = null;
    }

    // 3. Clear attachment, visual-only, protection, zIndex, and renderAboveHost flags
    clearAttachmentProperties(caster, unwrappedCaster, attachmentState);

    if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
      EngineUnit.syncStats(unwrappedCaster);
      if (caster !== unwrappedCaster) {
        EngineUnit.syncStats(caster);
      }
    }

    // Ensure Guardian Grace status on host is removed if still present
    if (resolvedHost && EngineStatus && typeof EngineStatus.dispel === 'function') {
      const casterId = getCanonicalUnitId(unwrappedCaster, EngineUnit);
      EngineStatus.dispel(resolvedHost, function (s) {
        if (!s || s.id !== GUARDIAN_STATUS_ID) return false;
        if (!s.source) return true;
        return getCanonicalUnitId(s.source, EngineUnit) === casterId;
      }, simulationState);
    }

    // 4. Immediately kill Seraph via EngineUnit.syncHealth(unwrappedCaster, 0) with fallback
    if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
      EngineUnit.syncHealth(unwrappedCaster, 0);
      if (caster !== unwrappedCaster) {
        EngineUnit.syncHealth(caster, 0);
      }
    }

    const markUnitDead = function (obj) {
      if (!obj || typeof obj !== 'object') return;
      obj.health_current = 0;
      obj.isDead = true;
      if (obj.main_stats && typeof obj.main_stats === 'object') {
        obj.main_stats.health_current = 0;
        obj.main_stats.isDead = true;
      }
      if (obj.stats && typeof obj.stats === 'object') {
        obj.stats.health_current = 0;
        obj.stats.isDead = true;
      }
    };

    markUnitDead(caster);
    markUnitDead(unwrappedCaster);

    // 5. Emit unit_death event to simulationState.events if not already emitted
    if (simulationState && typeof simulationState === 'object') {
      if (!Array.isArray(simulationState.events)) {
        simulationState.events = [];
      }
      if (!unwrappedCaster._deathEventEmitted && !caster._deathEventEmitted) {
        unwrappedCaster._deathEventEmitted = true;
        caster._deathEventEmitted = true;
        simulationState.events.push({
          type: 'unit_death',
          unit: unwrappedCaster,
          target: unwrappedCaster,
          attacker: null,
          x: unwrappedCaster.x,
          y: unwrappedCaster.y
        });
      }
    }
  }

  function detachCasterFromAlly(caster, hostUnit, simulationState, subsystems) {
    const { EngineArena, EngineUnit, EngineStatus } = subsystems || {};
    const unwrappedCaster = unwrapUnitEntity(caster, EngineUnit);
    if (!unwrappedCaster) return;

    const attachmentState = unwrappedCaster._guardianGraceState || caster._guardianGraceState;
    if (attachmentState && attachmentState.detached) {
      return;
    }

    const resolvedHost = hostUnit || (attachmentState && attachmentState.hostUnit) || unwrappedCaster.attachedTo;

    if (attachmentState) {
      attachmentState.active = false;
      attachmentState.detached = true;
      expireVfxReference(attachmentState.haloTelegraph);
      expireVfxReference(attachmentState.tetherBeam);
      attachmentState.haloTelegraph = null;
      attachmentState.tetherBeam = null;
    }

    clearAttachmentProperties(caster, unwrappedCaster, attachmentState);

    if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
      EngineUnit.syncStats(unwrappedCaster);
      if (caster !== unwrappedCaster) {
        EngineUnit.syncStats(caster);
      }
    }

    // Clamp separated caster safely inside its current lane bounds
    if (EngineArena && typeof EngineArena.clampToLane === 'function') {
      const arenaWidth =
        simulationState?.arenaWidth ??
        simulationState?.arena?.width ??
        EngineArena?.VIRTUAL_BOUNDS?.WIDTH ??
        1000;
      const arenaHeight =
        simulationState?.arenaHeight ??
        simulationState?.arena?.height ??
        EngineArena?.VIRTUAL_BOUNDS?.HEIGHT ??
        1250;
      EngineArena.clampToLane(unwrappedCaster, arenaWidth, arenaHeight);
      if (caster !== unwrappedCaster) {
        caster.x = unwrappedCaster.x;
        caster.y = unwrappedCaster.y;
      }
    }

    // Ensure Guardian Grace status on host is removed if still present
    if (resolvedHost && EngineStatus && typeof EngineStatus.dispel === 'function') {
      const casterId = getCanonicalUnitId(unwrappedCaster, EngineUnit);
      EngineStatus.dispel(resolvedHost, function (s) {
        if (!s || s.id !== GUARDIAN_STATUS_ID) return false;
        if (!s.source) return true;
        return getCanonicalUnitId(s.source, EngineUnit) === casterId;
      }, simulationState);
    }
  }

  const abilityData = {
    guardian_grace: {
      id: 'guardian_grace',
      ability_name: 'Guardian Grace',
      ability_description: "Permanently attaches self to a deployed ally anywhere in the arena until the ally dies, becoming untargetable and immune to effects while continuing basic attacks in the ally's lane and restoring 35% of the ally's missing HP every 1.0s (self dies when the ally dies).",
      type: 'active',
      isPassive: false,
      isPhysical: false,
      isSupport: true,
      targetType: 'ally',
      excludeSelf: true,
      canTargetSelf: false,
      sameLaneOnly: false,
      castRange: 9999,
      cooldown: 12.0,
      duration: Infinity,
      isPermanent: true,
      healMissingHealthPercent: 0.35,
      tickInterval: 1.0,
      soundEffect: 'heal_applied',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(simulationState, options);
        const { EngineUnit } = subsystems;

        if (!isUnitAlive(caster, EngineUnit) || isUnitExiledOrHidden(caster, EngineUnit)) {
          return false;
        }

        // Cannot re-cast while already attached to an ally
        if (isCasterCurrentlyAttached(caster, simulationState, subsystems)) {
          return false;
        }

        if (target && isDeployedAllyUnit(caster, target, subsystems)) {
          return true;
        }

        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        for (let i = 0; i < allUnits.length; i++) {
          if (isDeployedAllyUnit(caster, allUnits[i], subsystems)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const cfg = mergedConfig || this;
        const subsystems = resolveSubsystems(simulationState, ctx);
        const {
          EngineArena,
          EngineCombat,
          EngineStatus,
          EngineUnit,
          EngineVFX
        } = subsystems;

        if (!isUnitAlive(caster, EngineUnit) || isUnitExiledOrHidden(caster, EngineUnit)) {
          return { success: false, reason: 'CASTER_DEAD' };
        }

        if (isCasterCurrentlyAttached(caster, simulationState, subsystems)) {
          return { success: false, reason: 'ALREADY_ATTACHED' };
        }

        // 1. Resolve eligible deployed ally units anywhere in the arena
        let selectedAlly = null;
        if (target && isDeployedAllyUnit(caster, target, subsystems)) {
          selectedAlly = unwrapUnitEntity(target, EngineUnit);
        } else {
          const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
          const candidates = [];
          for (let i = 0; i < allUnits.length; i++) {
            if (isDeployedAllyUnit(caster, allUnits[i], subsystems)) {
              candidates.push(unwrapUnitEntity(allUnits[i], EngineUnit));
            }
          }

          if (candidates.length > 0) {
            // Prioritize deployed allies not already guarded, then lowest HP ratio, then closest distance
            candidates.sort(function (a, b) {
              const guardedA = hasActiveGuardianGrace(a, EngineUnit) ? 1 : 0;
              const guardedB = hasActiveGuardianGrace(b, EngineUnit) ? 1 : 0;
              if (guardedA !== guardedB) return guardedA - guardedB;

              const maxA = Math.max(1, getHealthMax(a, EngineUnit));
              const maxB = Math.max(1, getHealthMax(b, EngineUnit));
              const ratioA = getHealthCurrent(a, EngineUnit) / maxA;
              const ratioB = getHealthCurrent(b, EngineUnit) / maxB;
              if (Math.abs(ratioA - ratioB) > 0.05) {
                return ratioA - ratioB;
              }

              return getDistance(caster, a, EngineArena) - getDistance(caster, b, EngineArena);
            });

            selectedAlly = candidates[0];
          }
        }

        if (!selectedAlly || !isDeployedAllyUnit(caster, selectedAlly, subsystems)) {
          return { success: false, reason: 'NO_VALID_TARGET' };
        }

        const missingHealPct = (typeof cfg.healMissingHealthPercent === 'number' && Number.isFinite(cfg.healMissingHealthPercent))
          ? cfg.healMissingHealthPercent
          : 0.35;
        const tickInterval = (typeof cfg.tickInterval === 'number' && Number.isFinite(cfg.tickInterval) && cfg.tickInterval > 0)
          ? cfg.tickInterval
          : 1.0;

        // 2. Visual Ability Banner
        const bannerParams = {
          text: 'GUARDIAN GRACE',
          abilityName: 'Guardian Grace',
          icon: '🪽',
          caster: caster,
          duration: 1.5
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // 3. Attach Seraph to the chosen deployed ally
        const attachmentState = attachCasterToAlly(caster, selectedAlly, simulationState, subsystems);

        // 4. Apply permanent Guardian Grace status effect on the attached ally until host dies
        const statusConfig = {
          id: GUARDIAN_STATUS_ID,
          name: 'Guardian Grace',
          type: 'buff',
          isBuff: true,
          tags: ['Buff', 'Magic', 'GuardianGrace', 'Healing'],
          stackingMode: 'OVERWRITE',
          duration: Infinity,
          isPermanent: true,
          tickInterval: tickInterval,
          _healAccum: 0,
          requiresLivingSource: true,
          triggerOnTargetDeath: true,
          attachedCaster: unwrapUnitEntity(caster, EngineUnit),

          onTick: function (hostUnit, status, dt, state) {
            const activeState = state || simulationState;
            const liveSubsystems = resolveSubsystems(activeState, ctx);
            const liveUnitEngine = liveSubsystems.EngineUnit;
            const liveCombatEngine = liveSubsystems.EngineCombat;
            const liveVfxEngine = liveSubsystems.EngineVFX;

            // Kill Seraph when the attached host ally dies
            if (!isUnitAlive(hostUnit, liveUnitEngine)) {
              killAttachedCaster(caster, hostUnit, activeState, liveSubsystems);
              return;
            }

            // Detach cleanly if Seraph dies independently
            if (!isUnitAlive(caster, liveUnitEngine)) {
              detachCasterFromAlly(caster, hostUnit, activeState, liveSubsystems);
              return;
            }

            // Keep Seraph spatially attached and lane-synced to the host ally every frame
            syncAttachedCasterPosition(caster, hostUnit, activeState, liveSubsystems);

            // Accumulate elapsed frame time and heal 35% of missing current health every tickInterval
            const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016;
            status._healAccum = (typeof status._healAccum === 'number' && Number.isFinite(status._healAccum) ? status._healAccum : 0) + frameDt;

            while (status._healAccum >= tickInterval) {
              status._healAccum -= tickInterval;

              const maxHp = getHealthMax(hostUnit, liveUnitEngine);
              const curHp = getHealthCurrent(hostUnit, liveUnitEngine);
              const missingHp = Math.max(0, maxHp - curHp);

              if (missingHp > 0) {
                const rawHeal = missingHp * missingHealPct;
                const effectiveHeal = (liveCombatEngine && typeof liveCombatEngine.calculateEffectiveHeal === 'function')
                  ? liveCombatEngine.calculateEffectiveHeal(rawHeal, caster, hostUnit)
                  : rawHeal;

                let healedAmount = effectiveHeal;
                if (liveCombatEngine && typeof liveCombatEngine.applyHeal === 'function') {
                  healedAmount = liveCombatEngine.applyHeal(hostUnit, effectiveHeal);
                } else if (liveUnitEngine && typeof liveUnitEngine.syncHealth === 'function') {
                  const nextHp = Math.min(maxHp, curHp + effectiveHeal);
                  healedAmount = Math.max(0, nextHp - curHp);
                  liveUnitEngine.syncHealth(hostUnit, nextHp, maxHp);
                }

                if (healedAmount > 0 && liveVfxEngine) {
                  const unwrappedHost = unwrapUnitEntity(hostUnit, liveUnitEngine);
                  if (typeof liveVfxEngine.spawnFloatingText === 'function') {
                    liveVfxEngine.spawnFloatingText(activeState, {
                      text: '+' + Math.max(1, Math.round(healedAmount)),
                      x: unwrappedHost.x,
                      y: unwrappedHost.y - 34,
                      color: '#22c55e',
                      isHeal: true,
                      duration: 0.9
                    });
                  }
                  if (typeof liveVfxEngine.spawnTacticalWave === 'function') {
                    liveVfxEngine.spawnTacticalWave(activeState, {
                      x: unwrappedHost.x,
                      y: unwrappedHost.y,
                      radius: 16,
                      maxRadius: 68,
                      color: '#fde047',
                      symbol: '+',
                      shape: 'cross',
                      duration: 0.55
                    });
                  }
                }
              }
            }
          },

          onRemove: function (hostUnit, status, state) {
            const activeState = state || simulationState;
            const liveSubsystems = resolveSubsystems(activeState, ctx);
            const liveUnitEngine = liveSubsystems.EngineUnit;
            if (!hostUnit || !isUnitAlive(hostUnit, liveUnitEngine)) {
              killAttachedCaster(caster, hostUnit, activeState, liveSubsystems);
            } else {
              detachCasterFromAlly(caster, hostUnit, activeState, liveSubsystems);
            }
          }
        };

        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          EngineStatus.applyStatusEffect(selectedAlly, statusConfig, caster, simulationState);
        } else {
          if (!Array.isArray(selectedAlly.statusEffects)) {
            selectedAlly.statusEffects = [];
          }
          selectedAlly.statusEffects.push(statusConfig);
        }

        // Initial radiant pulse at attachment moment
        if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
          EngineVFX.spawnTacticalWave(simulationState, {
            x: selectedAlly.x,
            y: selectedAlly.y,
            radius: 18,
            maxRadius: 85,
            color: '#facc15',
            symbol: '+',
            shape: 'cross',
            duration: 0.65
          });
        }

        return {
          success: true,
          attachedTarget: selectedAlly,
          attachmentState: attachmentState
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '040',
    name: 'Seraph',
    icon: '🪽',
    role: 'artillery',
    description: "Pair backline with high-HP tanks; attaches globally to become untargetable, heal 35% missing HP/s & attack at range 12 until host dies. Weak vs burst, dispels & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: move_speed | Low: health_max, defense
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 190,
      health_current: 190,
      attack_damage: 15,
      attack_speed: 1.0,
      attack_range: 12,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 130,
      defense: 4
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 550,
      radius: 5,
      color: '#fde047',
      trailColor: '#fef08a',
      particleColor: '#facc15',
      symbol: '🪽',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));