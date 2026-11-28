/**
 * unit_024_herbalist.js - Unit 024: Herbalist
 * Role: Artillery (Long-range botanical support artillery)
 * Ability: Verdant Infusion - Creates a green healing (+ symbol) pulse to all ally units,
 *          granting them +60 current health and +30 max health points.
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
    globalScope.Unit_024_Herbalist = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // Helper: Resolve global scope safely across browser, worker, and Node environments
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Safely resolve a single engine subsystem from context, simulationState, or global scope
  function resolveSubsystem(name, context, simulationState) {
    if (context && typeof context === 'object') {
      if (context.engines && typeof context.engines === 'object' && context.engines[name]) {
        return context.engines[name];
      }
      if (context[name]) {
        return context[name];
      }
    }
    if (simulationState && typeof simulationState === 'object') {
      if (simulationState.engines && typeof simulationState.engines === 'object' && simulationState.engines[name]) {
        return simulationState.engines[name];
      }
      if (simulationState[name]) {
        return simulationState[name];
      }
    }
    const g = getGlobalScope();
    return g ? g[name] : undefined;
  }

  // Helper: Resolve all refactored engine subsystems needed by Herbalist
  function resolveSubsystems(context, simulationState) {
    return {
      EngineUnit: resolveSubsystem('EngineUnit', context, simulationState),
      EngineArena: resolveSubsystem('EngineArena', context, simulationState),
      EngineCombat: resolveSubsystem('EngineCombat', context, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', context, simulationState),
      EngineAudio: resolveSubsystem('EngineAudio', context, simulationState)
    };
  }

  // Fallback helper: Normalize team identifier string when EngineArena is unavailable
  function fallbackNormalizeTeam(team) {
    if (team === null || team === undefined) return '';
    const str = String(team).toLowerCase().trim();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  // Fallback helper: Extract normalized team from flat or wrapped { unit } entities
  function fallbackGetNormalizedTeam(entity) {
    if (!entity || typeof entity !== 'object') {
      return fallbackNormalizeTeam(entity);
    }
    const raw = (entity.team !== undefined && entity.team !== null)
      ? entity.team
      : ((entity.side !== undefined && entity.side !== null)
        ? entity.side
        : ((entity.unit && typeof entity.unit === 'object')
          ? (entity.unit.team ?? entity.unit.side)
          : ''));
    return fallbackNormalizeTeam(raw);
  }

  // Helper: Delegate team affiliation checks to EngineArena.isSameTeam with standalone fallback
  function isAlly(caster, candidate, EngineArena) {
    if (!caster || !candidate) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return EngineArena.isSameTeam(caster, candidate);
    }
    const teamA = fallbackGetNormalizedTeam(caster);
    const teamB = fallbackGetNormalizedTeam(candidate);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  // Helper: Read maximum health via EngineUnit.getHealthMax with standalone fallback
  function readHealthMax(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return 0;
    if (EngineUnit && typeof EngineUnit.getHealthMax === 'function') {
      return EngineUnit.getHealthMax(unit);
    }
    if (unit.main_stats && typeof unit.main_stats.health_max === 'number') return unit.main_stats.health_max;
    if (typeof unit.health_max === 'number') return unit.health_max;
    if (unit.stats && typeof unit.stats.health_max === 'number') return unit.stats.health_max;
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      return readHealthMax(unit.unit, null);
    }
    return 0;
  }

  // Helper: Read current health via EngineUnit.getHealthCurrent with standalone fallback
  function readHealthCurrent(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return 0;
    if (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function') {
      return EngineUnit.getHealthCurrent(unit);
    }
    if (unit.main_stats && typeof unit.main_stats.health_current === 'number') return unit.main_stats.health_current;
    if (typeof unit.health_current === 'number') return unit.health_current;
    if (unit.stats && typeof unit.stats.health_current === 'number') return unit.stats.health_current;
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      return readHealthCurrent(unit.unit, null);
    }
    return 0;
  }

  // Helper: Delegate inactive/dead checks to EngineUnit.isUnitInactive with standalone fallback
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return !EngineUnit.isUnitAlive(unit);
    }
    const inner = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
    if (
      unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true ||
      (unit.stats && (unit.stats.isDead === true || unit.stats.despawned === true || unit.stats.breached === true || unit.stats.hasReachedZone === true)) ||
      (inner && (inner.isDead === true || inner.despawned === true || inner.breached === true || inner.hasReachedZone === true))
    ) {
      return true;
    }
    const curHp = readHealthCurrent(unit, null);
    return !Number.isFinite(curHp) || curHp <= 0;
  }

  // Helper: Resolve canonical entity deduplication key via EngineUnit.getUnitId
  function getUnitDedupeKey(unit, EngineUnit) {
    if (!unit) return unit;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      const id = EngineUnit.getUnitId(unit);
      if (id !== null && id !== undefined && id !== '') {
        return id;
      }
    }
    if (typeof unit === 'object') {
      if (unit.instanceId !== undefined && unit.instanceId !== null && unit.instanceId !== '') return unit.instanceId;
      if (unit.id !== undefined && unit.id !== null && unit.id !== '') return unit.id;
      if (unit.unit && typeof unit.unit === 'object') {
        if (unit.unit.instanceId !== undefined && unit.unit.instanceId !== null && unit.unit.instanceId !== '') return unit.unit.instanceId;
        if (unit.unit.id !== undefined && unit.unit.id !== null && unit.unit.id !== '') return unit.unit.id;
      }
    }
    return unit;
  }

  // Helper: Synchronize health_current and health_max via EngineUnit.syncHealth with standalone fallback
  function syncUnitHealth(unit, newCurrent, newMax, EngineUnit) {
    if (!unit || typeof unit !== 'object') return;
    if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
      EngineUnit.syncHealth(unit, newCurrent, newMax);
      return;
    }

    const effectiveMax = (typeof newMax === 'number' && Number.isFinite(newMax))
      ? Math.max(0, newMax)
      : readHealthMax(unit, null);
    const clampedCurrent = Math.max(0, Math.min(effectiveMax, newCurrent));
    const dead = clampedCurrent <= 0;

    unit.health_max = effectiveMax;
    unit.health_current = clampedCurrent;
    unit.isDead = dead;

    if (unit.main_stats && typeof unit.main_stats === 'object') {
      unit.main_stats.health_max = effectiveMax;
      unit.main_stats.health_current = clampedCurrent;
    }
    if (unit.stats && typeof unit.stats === 'object') {
      unit.stats.health_max = effectiveMax;
      unit.stats.health_current = clampedCurrent;
      unit.stats.isDead = dead;
    }
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      syncUnitHealth(unit.unit, clampedCurrent, effectiveMax, null);
    }
  }

  // Helper: Extract virtual arena coordinates from flat, nested position, or wrapped { unit } entities
  function getEntityCoords(entity, fallbackX, fallbackY) {
    const defX = typeof fallbackX === 'number' ? fallbackX : 0;
    const defY = typeof fallbackY === 'number' ? fallbackY : 0;
    if (!entity || typeof entity !== 'object') {
      return { x: defX, y: defY };
    }
    if (typeof entity.x === 'number' && Number.isFinite(entity.x) &&
        typeof entity.y === 'number' && Number.isFinite(entity.y)) {
      return { x: entity.x, y: entity.y };
    }
    if (entity.position && typeof entity.position === 'object' &&
        typeof entity.position.x === 'number' && Number.isFinite(entity.position.x) &&
        typeof entity.position.y === 'number' && Number.isFinite(entity.position.y)) {
      return { x: entity.position.x, y: entity.position.y };
    }
    if (entity.unit && typeof entity.unit === 'object') {
      if (typeof entity.unit.x === 'number' && Number.isFinite(entity.unit.x) &&
          typeof entity.unit.y === 'number' && Number.isFinite(entity.unit.y)) {
        return { x: entity.unit.x, y: entity.unit.y };
      }
      if (entity.unit.position && typeof entity.unit.position === 'object' &&
          typeof entity.unit.position.x === 'number' && Number.isFinite(entity.unit.position.x) &&
          typeof entity.unit.position.y === 'number' && Number.isFinite(entity.unit.position.y)) {
        return { x: entity.unit.position.x, y: entity.unit.position.y };
      }
    }
    return { x: defX, y: defY };
  }

  // Helper: Spawn green healing (+ symbol) pulse visuals via EngineVFX with standalone array fallbacks
  function spawnVerdantPulseEffects(caster, allies, simulationState, subsystems) {
    if (!simulationState || typeof simulationState !== 'object') return;

    const EngineVFX = subsystems && subsystems.EngineVFX;
    const EngineUnit = subsystems && subsystems.EngineUnit;

    const casterPos = getEntityCoords(caster, 0, 0);
    const cx = casterPos.x;
    const cy = casterPos.y;

    // 1. Expanding green tactical wave pulse from caster (Layer 2)
    if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
      EngineVFX.spawnTacticalWave(simulationState, {
        x: cx,
        y: cy,
        radius: 20,
        maxRadius: 340,
        expandSpeed: 450,
        duration: 0.75,
        color: '#22c55e',
        symbol: '+',
        shape: 'cross'
      });
    } else {
      if (!Array.isArray(simulationState.tacticalWaves)) {
        simulationState.tacticalWaves = [];
      }
      simulationState.tacticalWaves.push({
        x: cx,
        y: cy,
        radius: 20,
        maxRadius: 340,
        expandSpeed: 450,
        duration: 0.75,
        life: 0.75,
        color: '#22c55e',
        symbol: '+',
        shape: 'cross',
        active: true
      });
    }

    // 2. Expanding green shockwave ring at caster origin (Layer 5)
    if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
      EngineVFX.spawnShockwave(simulationState, {
        shape: 'circle',
        x: cx,
        y: cy,
        radius: 14,
        maxRadius: 110,
        expandSpeed: 150,
        duration: 0.5,
        alpha: 0.9,
        fadeSpeed: 0.8,
        lineWidth: 5,
        color: '#22c55e'
      });
    } else {
      if (!Array.isArray(simulationState.shockwaves)) {
        simulationState.shockwaves = [];
      }
      simulationState.shockwaves.push({
        shape: 'circle',
        x: cx,
        y: cy,
        radius: 14,
        maxRadius: 110,
        expandSpeed: 150,
        duration: 0.5,
        life: 0.5,
        alpha: 0.9,
        fadeSpeed: 0.8,
        lineWidth: 5,
        color: '#22c55e',
        active: true
      });
    }

    // 3. Per-ally green healing (+) cross particle bursts and pulse rings (Layer 5)
    const crossCountPerAlly = 6;
    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i];
      if (!ally || isUnitInactive(ally, EngineUnit)) continue;

      const allyPos = getEntityCoords(ally, cx, cy);
      const ax = allyPos.x;
      const ay = allyPos.y;

      if (ally !== caster) {
        if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simulationState, {
            shape: 'circle',
            x: ax,
            y: ay,
            radius: 10,
            maxRadius: 55,
            expandSpeed: 130,
            duration: 0.4,
            alpha: 0.85,
            fadeSpeed: 2.1,
            lineWidth: 2.5,
            color: '#4ade80'
          });
        } else {
          if (!Array.isArray(simulationState.shockwaves)) {
            simulationState.shockwaves = [];
          }
          simulationState.shockwaves.push({
            shape: 'circle',
            x: ax,
            y: ay,
            radius: 10,
            maxRadius: 55,
            expandSpeed: 130,
            duration: 0.4,
            life: 0.4,
            alpha: 0.85,
            fadeSpeed: 2.1,
            lineWidth: 2.5,
            color: '#4ade80',
            active: true
          });
        }
      }

      for (let p = 0; p < crossCountPerAlly; p++) {
        const angle = (p / crossCountPerAlly) * Math.PI * 2 + (Math.random() * 0.35);
        const speed = 28 + Math.random() * 24;
        const offsetRadius = 8 + Math.random() * 10;
        const particleSpec = {
          type: 'heal_cross',
          shape: 'cross',
          x: ax + Math.cos(angle) * offsetRadius,
          y: ay + Math.sin(angle) * offsetRadius,
          vx: Math.cos(angle) * speed * 0.5,
          vy: -28 - Math.random() * 20,
          radius: 5,
          size: 5,
          color: p % 2 === 0 ? '#22c55e' : '#4ade80',
          strokeColor: '#14532d',
          strokeWidth: 1,
          alpha: 1.0,
          lifespan: 0.85
        };

        if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
          EngineVFX.spawnParticle(simulationState, particleSpec);
        } else {
          if (!Array.isArray(simulationState.particles)) {
            simulationState.particles = [];
          }
          simulationState.particles.push({
            active: true,
            type: particleSpec.type,
            shape: particleSpec.shape,
            x: particleSpec.x,
            y: particleSpec.y,
            vx: particleSpec.vx,
            vy: particleSpec.vy,
            radius: particleSpec.radius,
            size: particleSpec.size,
            color: particleSpec.color,
            strokeColor: particleSpec.strokeColor,
            strokeWidth: particleSpec.strokeWidth,
            alpha: particleSpec.alpha,
            lifespan: particleSpec.lifespan,
            elapsed: 0.0
          });
        }
      }
    }
  }

  const abilityData = {
    verdant_infusion: {
      id: 'verdant_infusion',
      type: 'active',
      isPassive: false,
      ability_name: 'Verdant Infusion',
      ability_description: 'Heals all allied units across both lanes for 60 HP and permanently increases their Max HP by 30.',
      cooldown: 2.5,
      castRange: 10,
      sameLaneOnly: false,
      targetType: 'ally',
      isSupport: true,
      isPhysical: false,
      soundEffect: 'heal_pulse',
      volume: 1.0,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const EngineArena = subsystems.EngineArena;

        if (isUnitInactive(caster, EngineUnit)) return false;

        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        if (allUnits.length === 0) {
          return true;
        }

        for (let i = 0; i < allUnits.length; i++) {
          const u = allUnits[i];
          if (u && !isUnitInactive(u, EngineUnit) && isAlly(caster, u, EngineArena)) {
            return true;
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const subsystems = resolveSubsystems(ctx, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const EngineArena = subsystems.EngineArena;
        const EngineCombat = subsystems.EngineCombat;
        const EngineVFX = subsystems.EngineVFX;
        const EngineAudio = subsystems.EngineAudio;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false };
        }

        // 1. Gather all living ally units across the arena
        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        const allies = [];
        const seen = new Set();

        for (let i = 0; i < allUnits.length; i++) {
          const u = allUnits[i];
          if (!u || isUnitInactive(u, EngineUnit) || !isAlly(caster, u, EngineArena)) continue;
          const key = getUnitDedupeKey(u, EngineUnit);
          if (!seen.has(key)) {
            seen.add(key);
            allies.push(u);
          }
        }

        const casterKey = getUnitDedupeKey(caster, EngineUnit);
        if (!seen.has(casterKey)) {
          seen.add(casterKey);
          allies.push(caster);
        }

        if (allies.length === 0) {
          return { success: false };
        }

        // 2. Display Ability Banner via context.createBanner or EngineVFX.createBanner
        const bannerPayload = {
          text: 'VERDANT INFUSION',
          abilityName: 'Verdant Infusion',
          icon: '🌱',
          caster: caster,
          duration: 1.2
        };

        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        } else if (simulationState && Array.isArray(simulationState.abilityBanners)) {
          simulationState.abilityBanners.push({
            text: 'VERDANT INFUSION',
            abilityName: 'Verdant Infusion',
            icon: '🌱',
            caster: caster,
            unit: caster,
            duration: 1.2,
            maxDuration: 1.2,
            active: true
          });
        }

        // Fallback spatial audio only when invoked directly outside EngineAbilities
        const invokedViaEngineAbilities = Boolean(ctx && (ctx.EngineAbilities || ctx.engines));
        if (!invokedViaEngineAbilities && EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
          const sfxName = (mergedConfig && typeof mergedConfig.soundEffect === 'string' && mergedConfig.soundEffect)
            ? mergedConfig.soundEffect
            : 'heal_pulse';
          const sfxVolume = (mergedConfig && typeof mergedConfig.volume === 'number' && Number.isFinite(mergedConfig.volume))
            ? mergedConfig.volume
            : 1.0;
          const casterPos = getEntityCoords(caster, 500, 0);
          EngineAudio.playSpatialSFX(sfxName, casterPos.x, sfxVolume);
        }

        // 3. Grant +20 Max Health and +60 Current Health to Every Living Ally
        const CURRENT_HEALTH_BONUS = 60;
        const MAX_HEALTH_BONUS = 30;

        for (let i = 0; i < allies.length; i++) {
          const ally = allies[i];
          if (!ally || isUnitInactive(ally, EngineUnit)) continue;

          const maxHp = readHealthMax(ally, EngineUnit);
          const curHp = readHealthCurrent(ally, EngineUnit);
          const newMaxHp = maxHp + MAX_HEALTH_BONUS;

          // First increase max health while keeping current HP unchanged so applyHeal clamps cleanly
          syncUnitHealth(ally, curHp, newMaxHp, EngineUnit);

          const effectiveHeal = (EngineCombat && typeof EngineCombat.calculateEffectiveHeal === 'function')
            ? EngineCombat.calculateEffectiveHeal(CURRENT_HEALTH_BONUS, caster, ally)
            : CURRENT_HEALTH_BONUS;

          let healedAmount;
          if (EngineCombat && typeof EngineCombat.applyHeal === 'function') {
            const applied = EngineCombat.applyHeal(ally, effectiveHeal);
            healedAmount = (typeof applied === 'number' && Number.isFinite(applied))
              ? applied
              : Math.max(0, readHealthCurrent(ally, EngineUnit) - curHp);
          } else {
            const targetCurHp = Math.min(newMaxHp, curHp + effectiveHeal);
            syncUnitHealth(ally, targetCurHp, newMaxHp, EngineUnit);
            healedAmount = Math.max(0, targetCurHp - curHp);
          }

          const allyPos = getEntityCoords(ally, 0, 0);
          const ax = allyPos.x;
          const ay = allyPos.y;
          const rawAllyId = (EngineUnit && typeof EngineUnit.getUnitId === 'function')
            ? EngineUnit.getUnitId(ally)
            : (ally.instanceId || ally.id);
          const allyUnitId = (rawAllyId !== null && rawAllyId !== undefined && rawAllyId !== '')
            ? rawAllyId
            : undefined;
          const floatingPayload = {
            text: '+' + Math.round(healedAmount) + ' HP',
            x: ax,
            y: ay - 26,
            color: '#4ade80',
            isHeal: true,
            unitId: allyUnitId
          };

          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(simulationState, floatingPayload);
          } else if (typeof ctx.addFloatingText === 'function') {
            ctx.addFloatingText(floatingPayload);
          } else if (simulationState && typeof simulationState.addFloatingText === 'function') {
            simulationState.addFloatingText(floatingPayload);
          } else if (Array.isArray(ally._floatingTexts)) {
            ally._floatingTexts.push({
              text: floatingPayload.text,
              x: ax,
              y: ay - 26,
              color: '#4ade80',
              isHeal: true,
              unitId: allyUnitId,
              lifespan: 1.0
            });
          }
        }

        // 4. Spawn Green Healing (+ Symbol) Pulse Visuals
        spawnVerdantPulseEffects(caster, allies, simulationState, subsystems);

        return {
          success: true,
          healedCount: allies.length,
          healthGranted: CURRENT_HEALTH_BONUS,
          currentHealthGranted: CURRENT_HEALTH_BONUS,
          maxHealthGranted: MAX_HEALTH_BONUS
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '024',
    name: 'Herbalist',
    icon: '🌱',
    role: 'artillery',
    description: "Hide behind tanks or swarms to pulse +60 HP & +30 max HP globally every 2.5s, winning attrition. Weak solo, vs divers, snipers, stealth, silences & burst.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 120,
      health_current: 120,
      attack_damage: 15,
      attack_speed: 0.40,
      attack_range: 7,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 40,
      defense: 10
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 480,
      radius: 6,
      color: '#22c55e',
      trailColor: '#4ade80',
      particleColor: '#86efac',
      symbol: '🌱',
      soundEffect: 'magic_missile',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));