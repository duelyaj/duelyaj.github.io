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
    globalScope.Unit_006_Assassin = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Resolves authoritative engine subsystems consistently across execution contexts,
   * simulation state containers, and global scopes.
   * @param {Object} ctx - Execution context or options object.
   * @param {Object} simulationState - Active battle simulation state.
   * @returns {Object} Resolved subsystem references.
   */
  function resolveSubsystems(ctx, simulationState) {
    const contextObj = ctx || {};
    const ctxEngines = contextObj.engines || {};
    const simEngines = (simulationState && simulationState.engines) || {};
    const gThis = typeof globalThis !== 'undefined' ? globalThis : null;
    const win = typeof window !== 'undefined' ? window : null;
    const selfScope = typeof self !== 'undefined' ? self : null;
    const glob = typeof global !== 'undefined' ? global : null;

    function pick(name) {
      return contextObj[name] ||
             ctxEngines[name] ||
             simEngines[name] ||
             (simulationState && simulationState[name]) ||
             (gThis && gThis[name]) ||
             (win && win[name]) ||
             (selfScope && selfScope[name]) ||
             (glob && glob[name]) ||
             null;
    }

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineTargeting: pick('EngineTargeting'),
      EngineCombat: pick('EngineCombat'),
      EngineStatus: pick('EngineStatus'),
      EngineVFX: pick('EngineVFX'),
      EngineAudio: pick('EngineAudio')
    };
  }

  const abilityData = {
    shadow_strike: {
      id: 'shadow_strike',
      ability_name: 'Shadow Strike',
      ability_description: 'Teleports behind the same-lane enemy with the highest Attack Damage, dealing 2.5x attack damage and reducing target Defense by 25% for 2.5s.',
      cooldown: 8.0,
      castRange: 12,
      sameLaneOnly: true,
      isPhysical: true,
      soundEffect: 'ability_cast',

      statusParams: {
        id: 'shadow_mark',
        name: 'Shadow Mark',
        type: 'debuff',
        isDebuff: true,
        stackingMode: 'REFRESH',
        duration: 2.5,
        tags: ['Debuff', 'Mark'],
        modifiers: {
          defenseMult: 0.75
        }
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;
        const EngineTargeting = subsystems.EngineTargeting;

        if (!caster) return false;

        const casterAlive = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
          ? EngineUnit.isUnitAlive(caster)
          : (!caster.isDead && !caster.despawned && !caster.breached && !caster.hasReachedZone &&
             ((caster.main_stats && typeof caster.main_stats.health_current === 'number')
               ? caster.main_stats.health_current > 0
               : (typeof caster.health_current === 'number' ? caster.health_current > 0 : true)));

        if (!casterAlive) return false;

        const unwrappedCaster = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
          ? EngineUnit.unwrapUnit(caster)
          : ((caster && typeof caster.unit === 'object' && !Array.isArray(caster.unit)) ? caster.unit : caster);

        let candidateUnits = [];
        if (simulationState) {
          if (typeof simulationState.getEnemiesForUnit === 'function') {
            candidateUnits = simulationState.getEnemiesForUnit(caster) || [];
          } else if (Array.isArray(simulationState.entities)) {
            candidateUnits = simulationState.entities;
          } else if (Array.isArray(simulationState.units)) {
            candidateUnits = simulationState.units;
          }
        }

        const validTargets = candidateUnits.filter(function (rawEntry) {
          if (!rawEntry) return false;

          const u = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
            ? EngineUnit.unwrapUnit(rawEntry)
            : ((rawEntry && typeof rawEntry.unit === 'object' && !Array.isArray(rawEntry.unit)) ? rawEntry.unit : rawEntry);

          if (!u || u === caster || u === unwrappedCaster) return false;

          const living = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
            ? EngineUnit.isUnitAlive(u)
            : (!u.isDead && !u.despawned && !u.breached && !u.hasReachedZone &&
               ((u.main_stats && typeof u.main_stats.health_current === 'number')
                 ? u.main_stats.health_current > 0
                 : (typeof u.health_current === 'number' ? u.health_current > 0 : true)));
          if (!living) return false;

          const isOpposite = (EngineArena && typeof EngineArena.isSameTeam === 'function' && typeof EngineArena.getNormalizedTeam === 'function')
            ? (Boolean(EngineArena.getNormalizedTeam(u)) && !EngineArena.isSameTeam(caster, u))
            : ((u.team !== undefined ? u.team : u.side) !== (caster.team !== undefined ? caster.team : caster.side));
          if (!isOpposite) return false;

          const sameLane = (EngineArena && typeof EngineArena.isSameLane === 'function')
            ? EngineArena.isSameLane(caster, u)
            : (String(caster.lane || '').toLowerCase() === String(u.lane || '').toLowerCase() || !caster.lane || !u.lane);
          if (!sameLane) return false;

          const targetable = (EngineTargeting && typeof EngineTargeting.isTargetable === 'function')
            ? EngineTargeting.isTargetable(u, caster)
            : (!u.isStealthed && !u.stealth && !u.isUntargetable && !u.untargetable && !u.isInvulnerable && !u.invulnerable);

          return targetable;
        });

        return validTargets.length > 0;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const subsystems = resolveSubsystems(ctx, simulationState);
        const EngineArena = subsystems.EngineArena;
        const EngineUnit = subsystems.EngineUnit;
        const EngineTargeting = subsystems.EngineTargeting;
        const EngineCombat = subsystems.EngineCombat;
        const EngineStatus = subsystems.EngineStatus;
        const EngineVFX = subsystems.EngineVFX;

        const casterAlive = caster && ((EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
          ? EngineUnit.isUnitAlive(caster)
          : (!caster.isDead && !caster.despawned && !caster.breached && !caster.hasReachedZone &&
             ((caster.main_stats && typeof caster.main_stats.health_current === 'number')
               ? caster.main_stats.health_current > 0
               : (typeof caster.health_current === 'number' ? caster.health_current > 0 : true))));

        if (!casterAlive) {
          return { success: false, reason: 'Caster is dead' };
        }

        const unwrappedCaster = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
          ? EngineUnit.unwrapUnit(caster)
          : ((caster && typeof caster.unit === 'object' && !Array.isArray(caster.unit)) ? caster.unit : caster);

        // 1. Target Selection (Highest Attack Damage Living, Targetable, Non-Stealthed, Same-Lane Opposing Unit)
        let candidateUnits = [];
        if (simulationState) {
          if (typeof simulationState.getEnemiesForUnit === 'function') {
            candidateUnits = simulationState.getEnemiesForUnit(caster) || [];
          } else if (Array.isArray(simulationState.entities)) {
            candidateUnits = simulationState.entities;
          } else if (Array.isArray(simulationState.units)) {
            candidateUnits = simulationState.units;
          }
        }

        const validCandidates = [];
        for (let i = 0; i < candidateUnits.length; i++) {
          const rawEntry = candidateUnits[i];
          if (!rawEntry) continue;

          const u = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
            ? EngineUnit.unwrapUnit(rawEntry)
            : ((rawEntry && typeof rawEntry.unit === 'object' && !Array.isArray(rawEntry.unit)) ? rawEntry.unit : rawEntry);

          if (!u || u === caster || u === unwrappedCaster) continue;

          const living = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
            ? EngineUnit.isUnitAlive(u)
            : (!u.isDead && !u.despawned && !u.breached && !u.hasReachedZone &&
               ((u.main_stats && typeof u.main_stats.health_current === 'number')
                 ? u.main_stats.health_current > 0
                 : (typeof u.health_current === 'number' ? u.health_current > 0 : true)));
          if (!living) continue;

          const isOpposite = (EngineArena && typeof EngineArena.isSameTeam === 'function' && typeof EngineArena.getNormalizedTeam === 'function')
            ? (Boolean(EngineArena.getNormalizedTeam(u)) && !EngineArena.isSameTeam(caster, u))
            : ((u.team !== undefined ? u.team : u.side) !== (caster.team !== undefined ? caster.team : caster.side));
          if (!isOpposite) continue;

          const sameLane = (EngineArena && typeof EngineArena.isSameLane === 'function')
            ? EngineArena.isSameLane(caster, u)
            : (String(caster.lane || '').toLowerCase() === String(u.lane || '').toLowerCase() || !caster.lane || !u.lane);
          if (!sameLane) continue;

          const targetable = (EngineTargeting && typeof EngineTargeting.isTargetable === 'function')
            ? EngineTargeting.isTargetable(u, caster)
            : (!u.isStealthed && !u.stealth && !u.isUntargetable && !u.untargetable && !u.isInvulnerable && !u.invulnerable);
          if (!targetable) continue;

          validCandidates.push(u);
        }

        if (validCandidates.length === 0) {
          return { success: false, reason: 'No valid high-damage target found' };
        }

        let primaryTarget = null;
        let maxDamage = -1;

        for (let i = 0; i < validCandidates.length; i++) {
          const u = validCandidates[i];
          const dmg = (u.main_stats && u.main_stats.attack_damage !== undefined)
            ? u.main_stats.attack_damage
            : (u.attack_damage || 0);

          if (dmg > maxDamage) {
            maxDamage = dmg;
            primaryTarget = u;
          }
        }

        if (!primaryTarget) {
          return { success: false, reason: 'No valid high-damage target found' };
        }

        // 2. Visual Effects (Departure)
        const departureX = caster.x;
        const departureY = caster.y;

        const createBannerFn = ctx.createBanner || (EngineVFX && EngineVFX.createBanner);
        if (typeof createBannerFn === 'function') {
          createBannerFn(simulationState, {
            text: 'SHADOW STRIKE',
            abilityName: 'SHADOW STRIKE',
            icon: '🗡️',
            caster: caster,
            duration: 1.2
          });
        }

        const createTelegraphFn = ctx.createTelegraph || (EngineVFX && EngineVFX.createTelegraph);
        if (typeof createTelegraphFn === 'function') {
          createTelegraphFn(simulationState, {
            shape: 'circle',
            x: departureX,
            y: departureY,
            radius: 35,
            duration: 0.6,
            color: 'rgba(75, 0, 130, 0.5)',
            caster: caster
          });
        }

        // 3. Teleport Positioning & Direction
        const isUser = (EngineArena && typeof EngineArena.isUserSide === 'function')
          ? EngineArena.isUserSide(caster)
          : (caster.team === 'user' || caster.team === 'player' || caster.side === 'user');
        const targetY = isUser ? (primaryTarget.y - 35) : (primaryTarget.y + 35);
        const targetX = primaryTarget.x;

        // 4. Clamping & Target Lock
        caster.x = targetX;
        caster.y = targetY;

        const defaultWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
        const defaultHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arenaConfig && simulationState.arenaConfig.width) || (simulationState.arena && simulationState.arena.width))) || defaultWidth;
        const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arenaConfig && simulationState.arenaConfig.height) || (simulationState.arena && simulationState.arena.height))) || defaultHeight;

        if (EngineArena && typeof EngineArena.clampToLane === 'function') {
          EngineArena.clampToLane(caster, arenaWidth, arenaHeight);
        } else {
          const radius = (caster.model_config && caster.model_config.radius) || caster.radius || 55;
          const midX = arenaWidth / 2;
          const isLeft = String(caster.lane || '').toLowerCase().includes('left') || String(caster.lane) === '1' || caster.x < midX;
          const minX = isLeft ? radius : (midX + radius);
          const maxX = isLeft ? (midX - radius) : (arenaWidth - radius);
          caster.x = Math.max(minX, Math.min(maxX, caster.x));
          caster.y = Math.max(radius, Math.min(arenaHeight - radius, caster.y));
        }

        caster.target = primaryTarget;
        caster.currentTarget = primaryTarget;
        caster.activeTarget = primaryTarget;

        caster.facingAngle = Math.atan2(primaryTarget.y - caster.y, primaryTarget.x - caster.x);

        // 5. Visual Effects (Arrival)
        if (typeof createTelegraphFn === 'function') {
          createTelegraphFn(simulationState, {
            shape: 'circle',
            x: caster.x,
            y: caster.y,
            radius: 45,
            duration: 0.5,
            color: 'rgba(220, 38, 38, 0.6)',
            caster: caster
          });
        }

        // 6. Damage Application (2.5x base attack damage, physical, cannotCrit: true)
        const baseAtk = (caster.main_stats && caster.main_stats.attack_damage !== undefined)
          ? caster.main_stats.attack_damage
          : (caster.attack_damage || 60);

        const criticalDamage = baseAtk * 2.5;

        if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
          EngineCombat.calculateAndApplyDamage(caster, primaryTarget, {
            baseDamageOverride: criticalDamage,
            isPhysical: true,
            cannotCrit: true
          }, simulationState);
        }

        // 7. Debuff Application
        const statusConfig = (mergedConfig && mergedConfig.statusParams) || abilityData.shadow_strike.statusParams;
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && statusConfig) {
          EngineStatus.applyStatusEffect(primaryTarget, statusConfig, caster, simulationState);
        }

        // 8. Return Value
        return { success: true, target: primaryTarget };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '006',
    name: 'Assassin',
    icon: '🗡️',
    role: 'bruiser',
    description:"Deploy solo or front-row to teleport behind top-AD foes, shredding armor and bursting artillery and swarms. Avoid 2v1s, taunts, redirects, disarm, and on-hit slows.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 150,
      health_current: 150,
      attack_damage: 60,
      attack_speed: 1.25,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 120,
      defense: 1
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Melee unit (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));