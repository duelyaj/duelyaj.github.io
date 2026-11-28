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
    globalScope.Unit_013_Castellan = unitModule;
  }

  return unitModule;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Fallback lane normalizer used only when EngineArena is unavailable.
   */
  function fallbackNormalizeLane(lane) {
    if (lane === undefined || lane === null || String(lane).trim() === '') return '';
    const l = String(lane).trim().toLowerCase();
    if (l.includes('left') || l === '1') return 'left';
    if (l.includes('right') || l === '2') return 'right';
    return l;
  }

  /**
   * Fallback team normalizer used only when EngineArena is unavailable.
   */
  function fallbackNormalizeTeam(team) {
    if (team === undefined || team === null || String(team).trim() === '') return '';
    const t = String(team).trim().toLowerCase();
    if (t === 'user' || t === 'player' || t === 'ally' || t === 'blue') return 'user';
    if (t === 'enemy' || t === 'ai' || t === 'foe' || t === 'red') return 'enemy';
    return t;
  }

  /**
   * Resolves refactored core engine subsystems from context, simulationState,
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
      EngineVFX: getEngine('EngineVFX'),
      EngineCombat: getEngine('EngineCombat'),
      EngineAbilities: EngineAbilities,
      EngineAudio: getEngine('EngineAudio')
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
   * Evaluates unit vitality via EngineUnit.isUnitAlive / isUnitInactive with a safe fallback.
   */
  function isUnitAlive(unit, EngineUnit) {
    if (!unit) return false;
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
   * Resolves canonical unit ID via EngineUnit.getUnitId with safe fallback.
   */
  function getUnitIdentifier(unit, EngineUnit) {
    if (!unit) return null;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      const id = EngineUnit.getUnitId(unit);
      if (id !== null && id !== undefined) return id;
    }
    const unwrapped = unwrapEntity(unit, EngineUnit);
    return (unwrapped && (unwrapped.instanceId || unwrapped.id)) || unit.instanceId || unit.id || unwrapped || unit;
  }

  /**
   * Checks team alignment via EngineArena.isSameTeam / getNormalizedTeam / normalizeTeam.
   */
  function isSameTeamAligned(caster, unit, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(caster, unit));
    }
    if (EngineArena && typeof EngineArena.getNormalizedTeam === 'function') {
      const teamA = EngineArena.getNormalizedTeam(caster);
      const teamB = EngineArena.getNormalizedTeam(unit);
      return Boolean(teamA && teamB && teamA === teamB);
    }
    const normFn = (EngineArena && typeof EngineArena.normalizeTeam === 'function')
      ? EngineArena.normalizeTeam
      : fallbackNormalizeTeam;
    const rawCasterTeam = (caster && (caster.team || caster.faction || caster.side)) || '';
    const rawUnitTeam = (unit && (unit.team || unit.faction || unit.side)) || '';
    const casterTeamNorm = normFn(rawCasterTeam);
    const unitTeamNorm = normFn(rawUnitTeam);
    if (casterTeamNorm && unitTeamNorm) {
      return casterTeamNorm === unitTeamNorm;
    }
    return Boolean(rawCasterTeam && rawCasterTeam === rawUnitTeam);
  }

  /**
   * Checks same-lane condition via EngineArena.isSameLane / normalizeLane.
   */
  function isSameLaneAligned(caster, unit, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return Boolean(EngineArena.isSameLane(caster, unit));
    }
    const normLaneFn = (EngineArena && typeof EngineArena.normalizeLane === 'function')
      ? EngineArena.normalizeLane
      : fallbackNormalizeLane;
    const casterLaneNorm = normLaneFn(caster && caster.lane);
    const unitLaneNorm = normLaneFn(unit && unit.lane);
    if (!casterLaneNorm || !unitLaneNorm) return true;
    return casterLaneNorm === unitLaneNorm;
  }

  /**
   * Extracts finite virtual coordinates from a flat or wrapped unit entity.
   */
  function getEntityPosition(entity, unwrapped) {
    const primary = unwrapped || entity;
    if (primary && typeof primary.x === 'number' && !isNaN(primary.x) && typeof primary.y === 'number' && !isNaN(primary.y)) {
      return { x: primary.x, y: primary.y };
    }
    if (entity && entity.position && typeof entity.position.x === 'number' && !isNaN(entity.position.x) && typeof entity.position.y === 'number' && !isNaN(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    const x = (primary && typeof primary.x === 'number' && !isNaN(primary.x)) ? primary.x : 0;
    const y = (primary && typeof primary.y === 'number' && !isNaN(primary.y)) ? primary.y : 0;
    return { x: x, y: y };
  }

  /**
   * Computes Euclidean distance via EngineArena.getDistance with Math.hypot fallback.
   */
  function getEntityDistance(caster, unit, casterX, casterY, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      const dist = EngineArena.getDistance(caster, unit);
      if (typeof dist === 'number' && !isNaN(dist)) {
        return dist;
      }
    }
    const uPos = getEntityPosition(unit, unit);
    return Math.hypot(uPos.x - casterX, uPos.y - casterY);
  }

  /**
   * Core frame processing for Fortress Bulwark passive effect.
   * Dynamically tracks Castellan's position, maintains boundary telegraph via EngineVFX,
   * applies/refreshes defensive buff to valid same-lane allies via EngineStatus,
   * and purges buff from invalid/exited targets.
   * Note: Contains NO audio/SFX execution calls inside this frame maintenance routine.
   */
  function processFortressBulwark(caster, simulationState, context, config, passiveState) {
    const subsystems = resolveEngineSubsystems(simulationState, context);
    const EngineArena = subsystems.EngineArena;
    const EngineUnit = subsystems.EngineUnit;
    const EngineStatus = subsystems.EngineStatus;
    const EngineVFX = subsystems.EngineVFX;

    const activeCaster = unwrapEntity(caster, EngineUnit);

    if (!activeCaster || !isUnitAlive(caster, EngineUnit)) {
      cleanUpFortressBulwark(caster, simulationState, passiveState);
      return { success: false, reason: 'CASTER_DEAD', telegraph: null };
    }

    const casterPos = getEntityPosition(caster, activeCaster);
    const casterX = casterPos.x;
    const casterY = casterPos.y;
    const casterId = getUnitIdentifier(activeCaster, EngineUnit);
    const radius = (config && typeof config.radius === 'number' && config.radius > 0) ? config.radius : 175;

    // 1. Visual Indicator Maintenance: Create or update attached telegraph circle via EngineVFX
    let telegraph = (passiveState && (passiveState.telegraph || passiveState.zone)) ||
                    activeCaster._fortressBulwarkTelegraph ||
                    (caster && caster._fortressBulwarkTelegraph);

    if (!telegraph || telegraph.expired || telegraph.isDead) {
      const telegraphParams = {
        shape: 'circle',
        type: 'circle',
        x: casterX,
        y: casterY,
        radius: radius,
        duration: 999999,
        color: 'rgba(59, 130, 246, 0.25)',
        strokeColor: '#3b82f6',
        caster: activeCaster,
        owner: activeCaster,
        casterId: casterId,
        abilityId: 'fortress_bulwark',
        isPassiveZone: true,
        isFortressBulwark: true
      };

      if (context && typeof context.createTelegraph === 'function') {
        telegraph = context.createTelegraph(simulationState, telegraphParams);
      } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
        telegraph = EngineVFX.createTelegraph(simulationState, telegraphParams);
      } else {
        telegraph = Object.assign({
          id: 'telegraph_fortress_bulwark_' + String(casterId || '013'),
          active: true,
          expired: false,
          isDead: false
        }, telegraphParams);
        if (simulationState && typeof simulationState === 'object') {
          simulationState.telegraphs = simulationState.telegraphs || [];
          simulationState.telegraphs.push(telegraph);
        }
      }
    }

    if (telegraph && !telegraph.expired && !telegraph.isDead) {
      telegraph.x = casterX;
      telegraph.y = casterY;
      telegraph.radius = radius;
      telegraph.duration = 999999;
    }

    if (passiveState) {
      passiveState.telegraph = telegraph;
      passiveState.zone = telegraph;
    }
    activeCaster._fortressBulwarkTelegraph = telegraph;
    if (caster && caster !== activeCaster) {
      caster._fortressBulwarkTelegraph = telegraph;
    }

    // 2. Ally Scanning & Buff Application: Scan same-lane living allies within radius
    const rawEntities = (simulationState && (simulationState.entities || simulationState.units)) || [];

    const damageRed = (config && typeof config.damageReduction === 'number') ? config.damageReduction : 0.60;
    const bonusArmor = (config && typeof config.bonusArmor === 'number') ? config.bonusArmor : 30;
    const defenseMult = (config && typeof config.defenseMult === 'number') ? config.defenseMult : 1.30;

    const customStatus = (config && config.statusParams && typeof config.statusParams === 'object') ? config.statusParams : {};
    const customModifiers = (customStatus.modifiers && typeof customStatus.modifiers === 'object') ? customStatus.modifiers : {};

    const derivedDamageTakenMult = Number(Math.max(0, 1.0 - damageRed).toFixed(4));
    const hasCustomDamageTakenMultOverride = (
      typeof customModifiers.damageTakenMult === 'number' &&
      Math.abs(customModifiers.damageTakenMult - 0.40) > 1e-6 &&
      Math.abs(customModifiers.damageTakenMult - derivedDamageTakenMult) > 1e-6
    );

    const resolvedModifiers = Object.assign({}, customModifiers, {
      damageTakenMult: (config && typeof config.damageReduction === 'number' && !hasCustomDamageTakenMultOverride)
        ? derivedDamageTakenMult
        : (typeof customModifiers.damageTakenMult === 'number' ? customModifiers.damageTakenMult : derivedDamageTakenMult),
      defenseMult: (config && typeof config.defenseMult === 'number' &&
        !(typeof customModifiers.defenseMult === 'number' && customModifiers.defenseMult !== 1.30))
        ? defenseMult
        : (typeof customModifiers.defenseMult === 'number' ? customModifiers.defenseMult : defenseMult),
      bonusArmor: (config && typeof config.bonusArmor === 'number' &&
        !(typeof customModifiers.bonusArmor === 'number' && customModifiers.bonusArmor !== 30))
        ? bonusArmor
        : (typeof customModifiers.bonusArmor === 'number' ? customModifiers.bonusArmor : bonusArmor)
    });

    const statusParams = Object.assign({}, customStatus, {
      id: customStatus.id || 'fortress_bulwark_buff',
      name: customStatus.name || 'Fortress Bulwark',
      type: customStatus.type || 'buff',
      isBuff: customStatus.isBuff !== undefined ? Boolean(customStatus.isBuff) : true,
      isPassiveBuff: customStatus.isPassiveBuff !== undefined ? Boolean(customStatus.isPassiveBuff) : true,
      abilityId: customStatus.abilityId || 'fortress_bulwark',
      tags: Array.isArray(customStatus.tags)
        ? customStatus.tags.slice()
        : ['Buff', 'FortressBulwark', 'passive_fortress_bulwark', 'Defense'],
      stackingMode: customStatus.stackingMode || 'REFRESH',
      duration: (typeof customStatus.duration === 'number' && customStatus.duration > 0) ? customStatus.duration : 0.4,
      modifiers: resolvedModifiers
    });

    const validAllyIds = new Set();
    const appliedBuffEntries = [];
    let affectedCount = 0;

    for (let i = 0; i < rawEntities.length; i++) {
      const rawEntry = rawEntities[i];
      const unit = unwrapEntity(rawEntry, EngineUnit);
      if (!unit || !isUnitAlive(rawEntry, EngineUnit)) continue;

      // Team Alignment Check via EngineArena
      if (!isSameTeamAligned(activeCaster, unit, EngineArena)) continue;

      // Same-Lane Condition Check via EngineArena
      if (!config || config.sameLaneOnly !== false) {
        if (!isSameLaneAligned(activeCaster, unit, EngineArena)) continue;
      }

      // Radius Reach Calculation from Dynamic Center via EngineArena
      const dist = getEntityDistance(activeCaster, unit, casterX, casterY, EngineArena);

      if (dist <= radius) {
        const uId = getUnitIdentifier(unit, EngineUnit);
        validAllyIds.add(uId);

        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          EngineStatus.applyStatusEffect(unit, statusParams, activeCaster, simulationState);
        } else {
          unit.statusEffects = unit.statusEffects || [];
          const existing = unit.statusEffects.find(function (s) { return s && s.id === statusParams.id; });
          if (existing) {
            existing.duration = statusParams.duration;
            existing.modifiers = Object.assign({}, statusParams.modifiers);
          } else {
            unit.statusEffects.push(Object.assign({}, statusParams, {
              tags: statusParams.tags.slice(),
              modifiers: Object.assign({}, statusParams.modifiers)
            }));
          }
        }

        appliedBuffEntries.push({
          target: unit,
          statusId: statusParams.id,
          id: statusParams.id
        });
        affectedCount++;
      }
    }

    if (passiveState) {
      passiveState.appliedBuffs = appliedBuffEntries;
    }

    // 3. Exited Unit Purge: Instantly remove buff from allies moving out of radius, changing lane, or leaving combat
    for (let i = 0; i < rawEntities.length; i++) {
      const unit = unwrapEntity(rawEntities[i], EngineUnit);
      if (!unit || !Array.isArray(unit.statusEffects)) continue;

      const uId = getUnitIdentifier(unit, EngineUnit);
      if (!validAllyIds.has(uId)) {
        const hasBuff = unit.statusEffects.some(function (s) {
          if (!s) return false;
          if (s.id === 'fortress_bulwark_buff' || s.id === 'passive_fortress_bulwark') return true;
          if (Array.isArray(s.tags) && (s.tags.includes('FortressBulwark') || s.tags.includes('passive_fortress_bulwark'))) return true;
          return false;
        });

        if (hasBuff) {
          if (EngineStatus && typeof EngineStatus.dispel === 'function') {
            EngineStatus.dispel(unit, ['fortress_bulwark_buff', 'FortressBulwark', 'passive_fortress_bulwark'], simulationState);
          } else {
            unit.statusEffects = unit.statusEffects.filter(function (s) {
              if (!s) return false;
              if (s.id === 'fortress_bulwark_buff' || s.id === 'passive_fortress_bulwark') return false;
              if (Array.isArray(s.tags) && (s.tags.includes('FortressBulwark') || s.tags.includes('passive_fortress_bulwark'))) return false;
              return true;
            });
          }
        }
      }
    }

    return { success: true, affectedUnits: affectedCount, telegraph: telegraph };
  }

  /**
   * Cleans up telegraphs and dispels all applied fortress bulwark buffs when Castellan dies or passive deactivates.
   */
  function cleanUpFortressBulwark(caster, simulationState, passiveState) {
    const subsystems = resolveEngineSubsystems(simulationState);
    const EngineUnit = subsystems.EngineUnit;
    const EngineStatus = subsystems.EngineStatus;
    const activeCaster = unwrapEntity(caster, EngineUnit);

    const telegraph = (passiveState && (passiveState.telegraph || passiveState.zone)) ||
                      (activeCaster && activeCaster._fortressBulwarkTelegraph) ||
                      (caster && caster._fortressBulwarkTelegraph);

    if (telegraph) {
      telegraph.expired = true;
      telegraph.isDead = true;
      telegraph.active = false;
      telegraph.duration = 0;
    }

    if (passiveState) {
      passiveState.active = false;
      passiveState.telegraph = null;
      passiveState.zone = null;
      passiveState.aura = null;
      passiveState.appliedBuffs = [];
      passiveState._sfxTriggered = false;
    }

    if (activeCaster) {
      if (activeCaster.passiveState && activeCaster.passiveState['fortress_bulwark']) {
        activeCaster.passiveState['fortress_bulwark'].active = false;
        activeCaster.passiveState['fortress_bulwark'].telegraph = null;
        activeCaster.passiveState['fortress_bulwark'].zone = null;
        activeCaster.passiveState['fortress_bulwark'].aura = null;
        activeCaster.passiveState['fortress_bulwark'].appliedBuffs = [];
        activeCaster.passiveState['fortress_bulwark']._sfxTriggered = false;
      }
      activeCaster._fortressBulwarkTelegraph = null;
    }

    if (caster && caster !== activeCaster) {
      if (caster.passiveState && caster.passiveState['fortress_bulwark']) {
        caster.passiveState['fortress_bulwark'].active = false;
        caster.passiveState['fortress_bulwark'].telegraph = null;
        caster.passiveState['fortress_bulwark'].zone = null;
        caster.passiveState['fortress_bulwark'].aura = null;
        caster.passiveState['fortress_bulwark'].appliedBuffs = [];
        caster.passiveState['fortress_bulwark']._sfxTriggered = false;
      }
      caster._fortressBulwarkTelegraph = null;
    }

    const rawEntities = (simulationState && (simulationState.entities || simulationState.units)) || [];
    for (let i = 0; i < rawEntities.length; i++) {
      const unit = unwrapEntity(rawEntities[i], EngineUnit);
      if (unit && Array.isArray(unit.statusEffects)) {
        if (EngineStatus && typeof EngineStatus.dispel === 'function') {
          EngineStatus.dispel(unit, ['fortress_bulwark_buff', 'FortressBulwark', 'passive_fortress_bulwark'], simulationState);
        } else {
          unit.statusEffects = unit.statusEffects.filter(function (s) {
            if (!s) return false;
            if (s.id === 'fortress_bulwark_buff' || s.id === 'passive_fortress_bulwark') return false;
            if (Array.isArray(s.tags) && (s.tags.includes('FortressBulwark') || s.tags.includes('passive_fortress_bulwark'))) return false;
            return true;
          });
        }
      }
    }
  }

  const abilityData = {
    fortress_bulwark: {
      id: 'fortress_bulwark',
      ability_name: 'Fortress Bulwark',
      ability_description: 'Passively grants nearby allies within the 250 radius with 60% damage reduction, 1.3x Defense, and +30 Armor.',
      type: 'passive',
      isPassive: true,
      condition: 'always-on',
      cooldown: 0,
      radius: 250,
      sameLaneOnly: true,
      damageReduction: 0.60,
      bonusArmor: 30,
      defenseMult: 1.30,
      soundEffect: null,

      statusParams: {
        id: 'fortress_bulwark_buff',
        name: 'Fortress Bulwark',
        type: 'buff',
        isBuff: true,
        isPassiveBuff: true,
        abilityId: 'fortress_bulwark',
        tags: ['Buff', 'FortressBulwark', 'passive_fortress_bulwark', 'Defense'],
        stackingMode: 'REFRESH',
        duration: 0.4,
        modifiers: {
          damageTakenMult: 0.40,
          defenseMult: 1.30,
          bonusArmor: 30
        }
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveEngineSubsystems(simulationState);
        const EngineUnit = subsystems.EngineUnit;
        if (!isUnitAlive(caster, EngineUnit)) return false;

        const activeCaster = unwrapEntity(caster, EngineUnit);
        const activePState = activeCaster && activeCaster.passiveState && activeCaster.passiveState['fortress_bulwark'];
        const wrapperPState = caster && caster.passiveState && caster.passiveState['fortress_bulwark'];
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
          aura: null,
          telegraph: null
        };
        resolvedState.active = true;

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          if (activeCaster.passiveState['fortress_bulwark'] && activeCaster.passiveState['fortress_bulwark'] !== resolvedState) {
            Object.assign(resolvedState, activeCaster.passiveState['fortress_bulwark'], { active: true });
          }
          activeCaster.passiveState['fortress_bulwark'] = resolvedState;
        }

        if (caster && caster !== activeCaster) {
          caster.passiveState = caster.passiveState || {};
          caster.passiveState['fortress_bulwark'] = resolvedState;
        }

        return resolvedState.zone || resolvedState.telegraph || null;
      },

      execute: function (caster, target, simulationState, context, config) {
        const subsystems = resolveEngineSubsystems(simulationState, context);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);
        let pState = null;

        if (activeCaster) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          if (!activeCaster.passiveState['fortress_bulwark']) {
            activeCaster.passiveState['fortress_bulwark'] = {
              active: true,
              appliedBuffs: [],
              triggerTimer: 0,
              zone: null,
              aura: null,
              telegraph: null
            };
          }
          activeCaster.passiveState['fortress_bulwark'].active = true;
          pState = activeCaster.passiveState['fortress_bulwark'];

          if (caster && caster !== activeCaster) {
            caster.passiveState = caster.passiveState || {};
            caster.passiveState['fortress_bulwark'] = pState;
          }
        }

        const outcome = processFortressBulwark(activeCaster || caster, simulationState, context, config, pState);
        return (outcome && outcome.telegraph) ? outcome.telegraph : null;
      },

      onUpdate: function (caster, simulationState, passiveState, config) {
        const subsystems = resolveEngineSubsystems(simulationState);
        const activeCaster = unwrapEntity(caster, subsystems.EngineUnit);
        if (activeCaster && passiveState) {
          activeCaster.passiveState = activeCaster.passiveState || {};
          activeCaster.passiveState['fortress_bulwark'] = passiveState;
        }
        return processFortressBulwark(caster, simulationState, null, config, passiveState);
      },

      onDeactivate: function (caster, simulationState, passiveState, config) {
        return cleanUpFortressBulwark(caster, simulationState, passiveState);
      }
    }
  };

  // Explicitly return the unit definition object directly from the module factory function
  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '013',
    name: 'Castellan',
    icon: '🏰',
    role: 'tank',
    description: "Pair with same-lane carries to grant damage reduction & +30 armor, stopping burst and dives. Weak solo, vs armor shred, AoE hazards & displacement.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 2000,
      health_current: 2000,
      attack_damage: 15,
      attack_speed: 0.55,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 70,
      defense: 0
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 6. INLINE PASSIVE ABILITY DEFINITION
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));