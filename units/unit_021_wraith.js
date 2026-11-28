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
    globalScope.Unit_021_Wraith = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // DEFENSIVE ENGINE SUBSYSTEM RESOLVER
  // ---------------------------------------------------------------------------
  function resolveSubsystems(executionContext, options, simulationState) {
    const ctx = executionContext || {};
    const opts = options || {};
    const state = simulationState || {};

    const sources = [
      ctx.engines,
      ctx,
      opts.engines,
      opts,
      state.engines,
      state,
      typeof globalThis !== 'undefined' ? globalThis : null,
      typeof window !== 'undefined' ? window : null,
      typeof self !== 'undefined' ? self : null,
      typeof global !== 'undefined' ? global : null
    ];

    function pick(name) {
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        if (src && typeof src === 'object' && src[name] && typeof src[name] === 'object') {
          return src[name];
        }
      }
      return null;
    }

    return {
      EngineUnit: pick('EngineUnit'),
      EngineArena: pick('EngineArena'),
      EngineStatus: pick('EngineStatus'),
      EngineTargeting: pick('EngineTargeting'),
      EngineVFX: pick('EngineVFX')
    };
  }

  // ---------------------------------------------------------------------------
  // CANONICAL ENGINE-DELEGATED HELPERS (WITH SAFE ISOLATED FALLBACKS)
  // ---------------------------------------------------------------------------
  function unwrapEntity(entity, engines) {
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(entity);
    }
    if (entity && typeof entity === 'object' && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) {
      return entity.unit;
    }
    return entity;
  }

  function resolveUnitId(entity, engines) {
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(entity);
    }
    if (entity === null || entity === undefined) return null;
    if (typeof entity === 'string' || typeof entity === 'number') return entity;
    const unwrapped = unwrapEntity(entity, engines);
    if (unwrapped && unwrapped.instanceId !== undefined && unwrapped.instanceId !== null) return unwrapped.instanceId;
    if (entity.instanceId !== undefined && entity.instanceId !== null) return entity.instanceId;
    if (unwrapped && unwrapped.id !== undefined && unwrapped.id !== null) return unwrapped.id;
    if (entity.id !== undefined && entity.id !== null) return entity.id;
    return null;
  }

  function normalizeTeam(rawTeam, engines) {
    const EngineArena = engines && engines.EngineArena;
    if (EngineArena && typeof EngineArena.normalizeTeam === 'function') {
      return EngineArena.normalizeTeam(rawTeam);
    }
    if (rawTeam === null || rawTeam === undefined) return '';
    const str = String(rawTeam).toLowerCase().trim();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  function isEnemy(unitA, unitB, engines) {
    if (!unitA || !unitB) return false;
    const EngineArena = engines && engines.EngineArena;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return !EngineArena.isSameTeam(unitA, unitB);
    }
    const unwrappedA = unwrapEntity(unitA, engines) || unitA;
    const unwrappedB = unwrapEntity(unitB, engines) || unitB;
    const rawA = unitA.team ?? unitA.side ?? unwrappedA.team ?? unwrappedA.side;
    const rawB = unitB.team ?? unitB.side ?? unwrappedB.team ?? unwrappedB.side;
    const teamA = normalizeTeam(rawA, engines);
    const teamB = normalizeTeam(rawB, engines);
    if (!teamA || !teamB) return rawA !== rawB;
    return teamA !== teamB;
  }

  function getStandardizedLane(unit, arenaWidth, engines) {
    const EngineArena = engines && engines.EngineArena;
    const width = (typeof arenaWidth === 'number' && Number.isFinite(arenaWidth) && arenaWidth > 0)
      ? arenaWidth
      : ((EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000);

    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      return EngineArena.getStandardizedLane(unit, width);
    }

    if (!unit || typeof unit !== 'object') return 'right';
    const unwrapped = unwrapEntity(unit, engines) || unit;
    const rawLane = unit.lane ?? (typeof unit.position === 'string' ? unit.position : null) ??
                    unwrapped.lane ?? (typeof unwrapped.position === 'string' ? unwrapped.position : null);
    if (rawLane !== null && rawLane !== undefined) {
      const str = String(rawLane).toLowerCase().trim();
      if (str.includes('left') || str === '1') return 'left';
      if (str.includes('right') || str === '2') return 'right';
    }
    const x = unit.x ?? unit.position?.x ?? unwrapped.x ?? unwrapped.position?.x;
    if (typeof x === 'number' && Number.isFinite(x)) {
      return x < width / 2 ? 'left' : 'right';
    }
    return 'right';
  }

  function isSameLane(unitA, unitB, simulationState, engines) {
    if (!unitA || !unitB) return false;
    const EngineArena = engines && engines.EngineArena;
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(unitA, unitB);
    }
    const arenaWidth = (simulationState && (simulationState.arenaWidth || simulationState.arena?.width || simulationState.arenaConfig?.width)) || 1000;
    return getStandardizedLane(unitA, arenaWidth, engines) === getStandardizedLane(unitB, arenaWidth, engines);
  }

  function isLivingUnit(unit, simulationState, engines) {
    if (!unit) return false;
    const EngineUnit = engines && engines.EngineUnit;
    if (EngineUnit) {
      if (typeof EngineUnit.isUnitInactive === 'function') {
        return !EngineUnit.isUnitInactive(unit, simulationState);
      }
      if (typeof EngineUnit.isUnitAlive === 'function') {
        return Boolean(EngineUnit.isUnitAlive(unit));
      }
    }

    const unwrapped = unwrapEntity(unit, engines);
    if (!unwrapped || typeof unwrapped !== 'object') return false;
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    if (unwrapped.stats && (unwrapped.stats.isDead || unwrapped.stats.despawned || unwrapped.stats.breached || unwrapped.stats.hasReachedZone)) {
      return false;
    }

    const hp = (unwrapped.main_stats && typeof unwrapped.main_stats.health_current === 'number')
      ? unwrapped.main_stats.health_current
      : (typeof unwrapped.health_current === 'number'
        ? unwrapped.health_current
        : (unwrapped.stats && typeof unwrapped.stats.health_current === 'number' ? unwrapped.stats.health_current : null));

    if (hp !== null && (!Number.isFinite(hp) || hp <= 0)) return false;
    return true;
  }

  function isTargetableUnit(candidate, caster, engines) {
    if (!candidate || typeof candidate !== 'object') return false;
    const EngineTargeting = engines && engines.EngineTargeting;
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(candidate, caster));
    }

    const unwrapped = unwrapEntity(candidate, engines) || candidate;
    if (
      candidate.isStealthed || candidate.stealth ||
      unwrapped.isStealthed || unwrapped.stealth ||
      candidate.isUntargetable || candidate.untargetable ||
      unwrapped.isUntargetable || unwrapped.untargetable ||
      candidate.isInvulnerable || candidate.invulnerable ||
      unwrapped.isInvulnerable || unwrapped.invulnerable
    ) {
      return false;
    }

    const effects = unwrapped.statusEffects || candidate.statusEffects;
    if (Array.isArray(effects)) {
      for (let i = 0; i < effects.length; i++) {
        const s = effects[i];
        if (!s || (typeof s.duration === 'number' && s.duration <= 0)) continue;
        if (s.isStealthed || s.stealth || s.id === 'stealth' || s.id === 'ghostly_form_stealth') return false;
        if (s.isUntargetable || s.untargetable || s.id === 'untargetable') return false;
        if (s.isInvulnerable || s.invulnerable || s.id === 'invulnerable' || s.id === 'divine_shield') return false;
        if (Array.isArray(s.tags)) {
          for (let j = 0; j < s.tags.length; j++) {
            const tag = String(s.tags[j] || '').toLowerCase();
            if (tag === 'stealth' || tag === 'untargetable' || tag === 'invulnerable') return false;
          }
        }
      }
    }

    return true;
  }

  function syncStealthFlagsFallback(target, isStealthedValue, engines) {
    if (!target || typeof target !== 'object') return;
    const flag = Boolean(isStealthedValue);
    const unwrapped = unwrapEntity(target, engines);
    const entities = (unwrapped && unwrapped !== target) ? [target, unwrapped] : [target];

    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      ent.isStealthed = flag;
      ent.stealth = flag;
      if (ent.main_stats && typeof ent.main_stats === 'object') {
        ent.main_stats.isStealthed = flag;
        ent.main_stats.stealth = flag;
      }
      if (ent.stats && typeof ent.stats === 'object') {
        ent.stats.isStealthed = flag;
        ent.stats.stealth = flag;
      }
    }
  }

  function clearUnitTargetLocksFallback(unit, caster, unwrappedCaster, casterId, engines) {
    if (!unit || typeof unit !== 'object') return;
    const unwrapped = unwrapEntity(unit, engines);
    const targetsToInspect = (unwrapped && unwrapped !== unit) ? [unit, unwrapped] : [unit];
    const lockKeys = ['target', 'currentTarget', 'activeTarget'];

    for (let i = 0; i < targetsToInspect.length; i++) {
      const obj = targetsToInspect[i];
      for (let k = 0; k < lockKeys.length; k++) {
        const key = lockKeys[k];
        const ref = obj[key];
        if (!ref) continue;
        const refUnwrapped = unwrapEntity(ref, engines);
        const refId = resolveUnitId(ref, engines);
        if (
          ref === caster ||
          ref === unwrappedCaster ||
          refUnwrapped === caster ||
          refUnwrapped === unwrappedCaster ||
          (casterId !== null && refId !== null && refId === casterId)
        ) {
          obj[key] = null;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // ABILITY DEFINITIONS
  // ---------------------------------------------------------------------------
  const abilityData = {
    ghostly_form: {
      id: 'ghostly_form',
      ability_name: 'Ghostly Form',
      ability_description: 'Enters Stealth and gains +20% Move Speed for 4.0s, breaking enemy target locks without breaking on attack.',
      targetType: 'self',
      cooldown: 8.0,
      castRange: 12,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'ghostly_form_cast',

      statusParams: {
        id: 'ghostly_form_stealth',
        name: 'Ghostly Form',
        type: 'buff',
        isBuff: true,
        ccType: 'none',
        duration: 4.0,
        isCrowdControl: false,
        isStealthed: true,
        breakOnAttack: false,
        stackingMode: 'REFRESH',
        tags: ['Buff', 'Stealth', 'Ghostly'],
        modifiers: {
          movespeedMult: 1.2
        },
        onApply: function (target, status, source, state) {
          if (!target) return;
          const engines = resolveSubsystems(null, null, state);
          if (engines.EngineStatus && typeof engines.EngineStatus.updateControlFlags === 'function') {
            engines.EngineStatus.updateControlFlags(target);
          } else {
            syncStealthFlagsFallback(target, true, engines);
          }
        },
        onRemove: function (target, removedStatus, state) {
          if (!target) return;
          const engines = resolveSubsystems(null, null, state);
          if (engines.EngineStatus && typeof engines.EngineStatus.updateControlFlags === 'function') {
            engines.EngineStatus.updateControlFlags(target);
          } else {
            const unwrapped = unwrapEntity(target, engines) || target;
            const statusList = Array.isArray(unwrapped.statusEffects)
              ? unwrapped.statusEffects
              : (Array.isArray(target.statusEffects) ? target.statusEffects : []);

            const hasOtherStealth = statusList.some(function (s) {
              if (!s || s === removedStatus) return false;
              if (!removedStatus && s.id === 'ghostly_form_stealth') return false;
              if (typeof s.duration === 'number' && s.duration <= 0) return false;
              return Boolean(
                s.isStealthed === true ||
                s.stealth === true ||
                s.id === 'stealth' ||
                s.id === 'ghostly_form_stealth' ||
                (Array.isArray(s.tags) && s.tags.some(function (tag) {
                  return String(tag || '').toLowerCase() === 'stealth';
                }))
              );
            });

            syncStealthFlagsFallback(target, hasOtherStealth, engines);
          }
        }
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const engines = resolveSubsystems(null, options, simulationState);
        if (!isLivingUnit(caster, simulationState, engines)) return false;

        const unwrappedCaster = unwrapEntity(caster, engines) || caster;
        if (
          caster.isStealthed || caster.stealth ||
          unwrappedCaster.isStealthed || unwrappedCaster.stealth
        ) {
          return false;
        }

        const config = mergedConfig || {};
        const isSameLaneOnly = config.sameLaneOnly !== undefined ? Boolean(config.sameLaneOnly) : Boolean(this.sameLaneOnly);
        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];

        const isCandidateValidEnemy = function (candidate) {
          if (!candidate || typeof candidate !== 'object') return false;
          if (unwrapEntity(candidate, engines) === unwrappedCaster) return false;
          if (!isLivingUnit(candidate, simulationState, engines)) return false;
          if (!isEnemy(caster, candidate, engines)) return false;
          if (isSameLaneOnly && !isSameLane(caster, candidate, simulationState, engines)) return false;
          if (!isTargetableUnit(candidate, caster, engines)) return false;
          return true;
        };

        for (let i = 0; i < allUnits.length; i++) {
          if (isCandidateValidEnemy(allUnits[i])) {
            return true;
          }
        }

        if (target && typeof target === 'object' && !Array.isArray(target) && isCandidateValidEnemy(target)) {
          return true;
        }

        return false;
      },

      execute: function (caster, target, simulationState, executionContext, mergedConfig) {
        const ctx = executionContext || {};
        const cfg = mergedConfig || {};
        const engines = resolveSubsystems(ctx, null, simulationState);
        const { EngineStatus, EngineVFX, EngineTargeting } = engines;

        // 1. Safe Position & Identity Extraction
        const unwrappedCaster = unwrapEntity(caster, engines) || caster;
        const centerX = caster.x ?? caster.position?.x ?? unwrappedCaster.x ?? 0;
        const centerY = caster.y ?? caster.position?.y ?? unwrappedCaster.y ?? 0;
        const casterId = resolveUnitId(caster, engines);

        // 2. Apply Stealth Status Effect & Synchronize Untargetable State
        const statusCfg = cfg.statusParams || this.statusParams;
        const stealthDuration = (statusCfg && typeof statusCfg.duration === 'number')
          ? statusCfg.duration
          : 4.0;

        let appliedStatus = null;
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function' && statusCfg) {
          appliedStatus = EngineStatus.applyStatusEffect(caster, statusCfg, caster, simulationState);
        }

        if (appliedStatus) {
          if (EngineStatus && typeof EngineStatus.updateControlFlags === 'function') {
            EngineStatus.updateControlFlags(caster);
          } else {
            syncStealthFlagsFallback(caster, true, engines);
          }
        } else if (!EngineStatus || typeof EngineStatus.applyStatusEffect !== 'function') {
          syncStealthFlagsFallback(caster, true, engines);
        }

        // Drop active opposing unit target locks on the Wraith
        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        for (let i = 0; i < allUnits.length; i++) {
          const u = allUnits[i];
          if (!u || unwrapEntity(u, engines) === unwrappedCaster) continue;
          if (!isLivingUnit(u, simulationState, engines)) continue;
          if (!isEnemy(caster, u, engines)) continue;

          if (EngineTargeting && typeof EngineTargeting.clearStaleTargetReferences === 'function') {
            EngineTargeting.clearStaleTargetReferences(u);
          } else {
            clearUnitTargetLocksFallback(u, caster, unwrappedCaster, casterId, engines);
          }
        }

        // Break active opposing homing projectile locks on the Wraith
        if (simulationState && Array.isArray(simulationState.projectiles)) {
          for (let i = 0; i < simulationState.projectiles.length; i++) {
            const proj = simulationState.projectiles[i];
            if (!proj || proj.expired || proj.isDead || proj.active === false) continue;

            const projOwner = proj.team !== undefined
              ? { team: proj.team }
              : (proj.side !== undefined
                ? { side: proj.side }
                : (proj.source || proj.caster || proj.owner || proj));
            if (!isEnemy(caster, projOwner, engines)) continue;

            const projTargetId = resolveUnitId(proj.target, engines);
            const isTargetMatch =
              proj.target === caster ||
              proj.target === unwrappedCaster ||
              (casterId !== null && projTargetId !== null && projTargetId === casterId) ||
              (proj.targetId !== undefined && proj.targetId !== null && (
                (casterId !== null && proj.targetId === casterId) ||
                (caster.id !== undefined && proj.targetId === caster.id) ||
                (caster.instanceId !== undefined && proj.targetId === caster.instanceId)
              ));

            if (isTargetMatch) {
              proj.target = null;
              proj.targetId = null;
            }
          }
        }

        // 3. Ethereal Phase-Out VFX at Cast Origin
        if (simulationState) {
          // Layer 2 — Spectral Tactical Wave at Vanish Point
          const waveParams = {
            x: centerX,
            y: centerY,
            radius: 14,
            maxRadius: 75,
            expandSpeed: 75 / 0.55,
            color: '#c084fc',
            duration: 0.55
          };
          if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
            EngineVFX.spawnTacticalWave(simulationState, waveParams);
          } else {
            if (!Array.isArray(simulationState.tacticalWaves)) {
              simulationState.tacticalWaves = [];
            }
            simulationState.tacticalWaves.push({
              x: waveParams.x,
              y: waveParams.y,
              radius: waveParams.radius,
              maxRadius: waveParams.maxRadius,
              expandSpeed: waveParams.expandSpeed,
              color: waveParams.color,
              duration: waveParams.duration,
              life: waveParams.duration,
              elapsed: 0,
              active: true,
              expired: false
            });
          }

          // Layer 5 — Ethereal Phase-Shift Shockwave Rings
          const shockwaveSpecs = [
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 12,
              maxRadius: 85,
              expandSpeed: 85 / 0.45,
              color: '#a855f7',
              alpha: 0.9,
              lineWidth: 3.5,
              duration: 0.45
            },
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 8,
              maxRadius: 58,
              expandSpeed: 58 / 0.35,
              color: '#38bdf8',
              alpha: 0.85,
              lineWidth: 2.0,
              duration: 0.35
            }
          ];

          for (let sIdx = 0; sIdx < shockwaveSpecs.length; sIdx++) {
            const sw = shockwaveSpecs[sIdx];
            if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
              EngineVFX.spawnShockwave(simulationState, sw);
            } else {
              if (!Array.isArray(simulationState.shockwaves)) {
                simulationState.shockwaves = [];
              }
              simulationState.shockwaves.push({
                shape: sw.shape,
                x: sw.x,
                y: sw.y,
                radius: sw.radius,
                maxRadius: sw.maxRadius,
                expandSpeed: sw.expandSpeed,
                color: sw.color,
                alpha: sw.alpha,
                lineWidth: sw.lineWidth,
                duration: sw.duration,
                maxLife: sw.duration,
                elapsed: 0,
                active: true,
                expired: false
              });
            }
          }

          // Layer 5 — Dissipating Spectral Wisp Particles
          const wispColors = ['#c084fc', '#a855f7', '#38bdf8', '#e9d5ff'];
          const wispCount = 16;
          for (let i = 0; i < wispCount; i++) {
            const angle = (i / wispCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
            const speed = 45 + Math.random() * 55;
            const offset = 4 + Math.random() * 10;
            const particleParams = {
              type: 'particle',
              x: centerX + Math.cos(angle) * offset,
              y: centerY + Math.sin(angle) * offset,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 20,
              radius: 2.2 + Math.random() * 2.2,
              color: wispColors[i % wispColors.length],
              alpha: 0.9,
              lifespan: 0.5 + Math.random() * 0.25
            };

            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              EngineVFX.spawnParticle(simulationState, particleParams);
            } else {
              if (!Array.isArray(simulationState.particles)) {
                simulationState.particles = [];
              }
              simulationState.particles.push({
                type: particleParams.type,
                x: particleParams.x,
                y: particleParams.y,
                vx: particleParams.vx,
                vy: particleParams.vy,
                radius: particleParams.radius,
                color: particleParams.color,
                alpha: particleParams.alpha,
                lifespan: particleParams.lifespan,
                elapsed: 0,
                active: true
              });
            }
          }

          // Layer 7 — Ability Cast Banner & Pooled Stealth Floating Text
          const bannerParams = {
            text: (cfg.ability_name || 'GHOSTLY FORM').toUpperCase(),
            abilityName: cfg.ability_name || 'Ghostly Form',
            icon: caster.icon || '👻',
            caster: caster,
            unitId: casterId,
            duration: 1.5
          };

          if (typeof ctx.createBanner === 'function') {
            ctx.createBanner(simulationState, bannerParams);
          } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
            EngineVFX.createBanner(simulationState, bannerParams);
          }

          const floatingTextParams = {
            text: 'GHOSTLY FORM',
            x: centerX,
            y: centerY - 24,
            color: '#c084fc',
            unitId: casterId
          };

          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(simulationState, floatingTextParams);
          } else if (typeof ctx.addFloatingText === 'function') {
            ctx.addFloatingText(simulationState, floatingTextParams);
          } else if (typeof simulationState.addFloatingText === 'function') {
            simulationState.addFloatingText(floatingTextParams);
          } else {
            if (!Array.isArray(simulationState.floatingTexts)) {
              simulationState.floatingTexts = [];
            }
            simulationState.floatingTexts.push(floatingTextParams);
          }
        }

        const isNowStealthed = Boolean(
          caster.isStealthed ||
          caster.stealth ||
          (unwrappedCaster && (unwrappedCaster.isStealthed || unwrappedCaster.stealth))
        );

        return {
          success: true,
          isStealthed: isNowStealthed,
          duration: stealthDuration
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '021',
    name: 'Wraith',
    icon: '👻',
    role: 'bruiser',
    description:"Pair behind tanks to slip past lines in untargetable Ghostly Form and delete backliners. Weak vs AoE splash, silences, stealth detection & 4s downtime.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: attack_damage, movespeed | Low stats: health_max, defense, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 200,
      health_current: 200,
      attack_damage: 55,
      attack_speed: 1.05,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 135,
      defense: 6
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE
    // Null since Wraith is a melee unit (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));