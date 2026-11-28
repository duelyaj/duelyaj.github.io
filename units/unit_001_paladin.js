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
    globalScope.Unit_001_Paladin = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    holy_shield: {
      id: 'holy_shield',
      ability_name: 'Holy Shield',
      ability_description:  "Grants a 250-HP shield and 2.5x Defense for 5.0s.",
      targetType: 'self',
      cooldown: 6.0,
      castRange: 0,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'holy_shield_cast',

      statusParams: {
        id: 'holy_shield_barrier',
        type: 'buff',
        isBuff: true,
        isCrowdControl: false,
        isShielded: true,
        stackingMode: 'REFRESH',
        duration: 5.0,
        layerFilter: 'ground',
        tags: ['Buff', 'Shield', 'Holy'],
        modifiers: {
          defenseMult: 2.5
        },
        shieldAmount: 250
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;

        const simEngines = simulationState && simulationState.engines;
        const unitEngine = (simEngines && simEngines.EngineUnit) ||
                           (simulationState && simulationState.EngineUnit) ||
                           (typeof globalThis !== 'undefined' && globalThis.EngineUnit) ||
                           (typeof window !== 'undefined' && window.EngineUnit) ||
                           null;

        const isInactive = (unitEngine && typeof unitEngine.isUnitInactive === 'function')
          ? unitEngine.isUnitInactive(caster)
          : Boolean(caster.isDead);

        return !isInactive;
      },

      execute: function (caster, target, simulationState, executionContext, mergedConfig) {
        const ctx = executionContext || {};
        const cfg = mergedConfig || {};

        const EngineStatus = ctx.EngineStatus ||
                             ctx.engines?.EngineStatus ||
                             (typeof globalThis !== 'undefined' && globalThis.EngineStatus) ||
                             null;
        const EngineVFX = ctx.EngineVFX ||
                          ctx.engines?.EngineVFX ||
                          (typeof globalThis !== 'undefined' && globalThis.EngineVFX) ||
                          null;
        const EngineUnit = ctx.EngineUnit ||
                           ctx.engines?.EngineUnit ||
                           (typeof globalThis !== 'undefined' && globalThis.EngineUnit) ||
                           null;

        // 1. Safe Position Extraction
        const centerX = caster.x ?? caster.position?.x ?? 0;
        const centerY = caster.y ?? caster.position?.y ?? 0;

        // 2. Apply Self-Defensive Barrier via EngineStatus (Single Source of Truth for Shield Pool)
        const baseStatusParams = cfg.statusParams || abilityData.holy_shield.statusParams || {};
        const shieldVal = (typeof baseStatusParams.shieldAmount === 'number')
          ? baseStatusParams.shieldAmount
          : 120;

        const statusConfig = Object.assign({}, baseStatusParams, {
          shieldAmount: shieldVal,
          isShielded: true
        });

        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          const appliedStatus = EngineStatus.applyStatusEffect(caster, statusConfig, caster, simulationState);
          if (appliedStatus && statusConfig.layerFilter) {
            appliedStatus.layerFilter = statusConfig.layerFilter;
          }
          if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
            EngineUnit.syncStats(caster);
          }
        } else {
          // Fallback only when EngineStatus is unavailable
          caster.shieldAmount = shieldVal;
          caster.isShielded = true;
          if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
            EngineUnit.syncStats(caster);
          } else if (caster.main_stats) {
            caster.main_stats.shieldAmount = shieldVal;
            caster.main_stats.isShielded = true;
          }
        }

        // 3. Multi-Layered Self-Centered Divine Barrier VFX via EngineVFX
        if (simulationState) {
          // Layer 2 — Dual Staggered Golden Tactical Waves
          if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
            EngineVFX.spawnTacticalWave(simulationState, {
              x: centerX,
              y: centerY,
              radius: 20,
              maxRadius: 95,
              expandSpeed: 95 / 0.65,
              color: '#facc15',
              duration: 0.65
            });

            EngineVFX.spawnTacticalWave(simulationState, {
              x: centerX,
              y: centerY,
              radius: 12,
              maxRadius: 70,
              expandSpeed: 70 / 0.50,
              color: '#fef08a',
              duration: 0.50
            });
          } else {
            if (!Array.isArray(simulationState.tacticalWaves)) {
              simulationState.tacticalWaves = [];
            }

            simulationState.tacticalWaves.push({
              x: centerX,
              y: centerY,
              radius: 20,
              maxRadius: 95,
              expandSpeed: 95 / 0.65,
              color: '#facc15',
              duration: 0.65,
              life: 0.65,
              elapsed: 0,
              active: true,
              expired: false
            });

            simulationState.tacticalWaves.push({
              x: centerX,
              y: centerY,
              radius: 12,
              maxRadius: 70,
              expandSpeed: 70 / 0.50,
              color: '#fef08a',
              duration: 0.50,
              life: 0.50,
              elapsed: 0,
              active: true,
              expired: false
            });
          }

          // Layer 3 — Concentrated Divine Ward Telegraph
          const telegraphParams = {
            shape: 'circle',
            caster: caster,
            x: centerX,
            y: centerY,
            radius: 85,
            color: 'rgba(250, 204, 21, 0.28)',
            strokeColor: '#fef08a',
            solidStroke: true,
            radialGradient: true,
            fadeOut: true,
            duration: 0.75
          };

          if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            EngineVFX.createTelegraph(simulationState, telegraphParams);
          } else if (typeof ctx.createTelegraph === 'function') {
            ctx.createTelegraph(simulationState, telegraphParams);
          }

          // Layer 4 — Descending Pillar of Holy Light
          const beamParams = {
            type: 'laser',
            caster: caster,
            startX: centerX,
            startY: centerY - 220,
            endX: centerX,
            endY: centerY,
            color: '#fef08a',
            width: 18,
            alpha: 0.85,
            jitter: false,
            duration: 0.5
          };

          if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
            EngineVFX.spawnBeam(simulationState, beamParams);
          } else {
            if (!Array.isArray(simulationState.beams)) {
              simulationState.beams = [];
            }
            simulationState.beams.push({
              caster: caster,
              casterId: (EngineUnit && typeof EngineUnit.getUnitId === 'function') ? EngineUnit.getUnitId(caster) : undefined,
              startX: beamParams.startX,
              startY: beamParams.startY,
              endX: beamParams.endX,
              endY: beamParams.endY,
              color: beamParams.color,
              width: beamParams.width,
              alpha: beamParams.alpha,
              fadeSpeed: 1.7,
              duration: beamParams.duration,
              maxDuration: beamParams.duration,
              jitter: false,
              active: true,
              expired: false
            });
          }

          // Layer 5 — Triple Concentric Holy Shockwave Rings
          const shockwaveRings = [
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 16,
              maxRadius: 105,
              expandSpeed: 105 / 0.55,
              color: '#facc15',
              lineWidth: 4.5,
              alpha: 0.95,
              duration: 0.55
            },
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 12,
              maxRadius: 80,
              expandSpeed: 80 / 0.45,
              color: '#fef08a',
              lineWidth: 3.0,
              alpha: 0.90,
              duration: 0.45
            },
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 8,
              maxRadius: 62,
              expandSpeed: 62 / 0.35,
              color: '#38bdf8',
              lineWidth: 2.5,
              alpha: 0.85,
              duration: 0.35
            }
          ];

          if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
            for (let i = 0; i < shockwaveRings.length; i++) {
              EngineVFX.spawnShockwave(simulationState, shockwaveRings[i]);
            }
          } else {
            if (!Array.isArray(simulationState.shockwaves)) {
              simulationState.shockwaves = [];
            }
            for (let i = 0; i < shockwaveRings.length; i++) {
              const ring = shockwaveRings[i];
              simulationState.shockwaves.push(Object.assign({}, ring, {
                maxLife: ring.duration,
                elapsed: 0,
                active: true,
                expired: false
              }));
            }
          }

          // Layer 5 — Radial Burst Sparks & Ascending Sanctuary Motes
          const particleColors = ['#facc15', '#fef08a', '#38bdf8', '#ffffff'];

          // 18 Outward-Bursting Radial Sparks with Motion Streaks
          const burstSparkCount = 18;
          for (let i = 0; i < burstSparkCount; i++) {
            const sparkAngle = (i / burstSparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
            const sparkSpeed = 75 + Math.random() * 65;
            const sparkOffset = 6 + Math.random() * 8;
            const sparkParams = {
              type: 'impact_burst',
              x: centerX + Math.cos(sparkAngle) * sparkOffset,
              y: centerY + Math.sin(sparkAngle) * sparkOffset,
              vx: Math.cos(sparkAngle) * sparkSpeed,
              vy: Math.sin(sparkAngle) * sparkSpeed,
              radius: 2.0 + Math.random() * 2.0,
              color: particleColors[i % particleColors.length],
              alpha: 1.0,
              lifespan: 0.45 + Math.random() * 0.2
            };

            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              const sparkParticle = EngineVFX.spawnParticle(simulationState, sparkParams);
              if (sparkParticle) {
                sparkParticle.strokeColor = '#ffffff';
                sparkParticle.strokeWidth = 1;
                sparkParticle.isBurst = true;
              }
            } else {
              if (!Array.isArray(simulationState.particles)) {
                simulationState.particles = [];
              }
              simulationState.particles.push(Object.assign({}, sparkParams, {
                strokeColor: '#ffffff',
                strokeWidth: 1,
                elapsed: 0,
                isBurst: true,
                active: true
              }));
            }
          }

          // 14 Ascending Sanctuary Light Motes
          const sanctuaryMoteCount = 14;
          for (let i = 0; i < sanctuaryMoteCount; i++) {
            const moteAngle = Math.random() * Math.PI * 2;
            const moteDist = 30 + Math.random() * 30;
            const moteParams = {
              type: 'particle',
              x: centerX + Math.cos(moteAngle) * moteDist,
              y: centerY + Math.sin(moteAngle) * moteDist,
              vx: (Math.random() - 0.5) * 20,
              vy: -55 - Math.random() * 45,
              radius: 2.5 + Math.random() * 2.0,
              color: particleColors[i % particleColors.length],
              alpha: 0.95,
              lifespan: 0.75 + Math.random() * 0.35
            };

            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              const moteParticle = EngineVFX.spawnParticle(simulationState, moteParams);
              if (moteParticle) {
                moteParticle.strokeColor = '#ffffff';
                moteParticle.strokeWidth = 1;
              }
            } else {
              if (!Array.isArray(simulationState.particles)) {
                simulationState.particles = [];
              }
              simulationState.particles.push(Object.assign({}, moteParams, {
                strokeColor: '#ffffff',
                strokeWidth: 1,
                elapsed: 0,
                active: true
              }));
            }
          }

          // Layer 7 — Ability Cast Banner & Pooled Shield Gain Floating Text
          const bannerParams = {
            text: (cfg.ability_name || 'HOLY SHIELD').toUpperCase(),
            abilityName: cfg.ability_name || 'Holy Shield',
            icon: caster.icon || '🛡️',
            caster: caster,
            duration: 1.5
          };

          if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
            EngineVFX.createBanner(simulationState, bannerParams);
          } else if (typeof ctx.createBanner === 'function') {
            ctx.createBanner(simulationState, bannerParams);
          }

          const floatingTextParams = {
            text: '+' + Math.round(shieldVal) + ' SHIELD',
            x: centerX,
            y: centerY - 24,
            color: '#38bdf8',
            unitId: (EngineUnit && typeof EngineUnit.getUnitId === 'function') ? EngineUnit.getUnitId(caster) : undefined
          };

          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(simulationState, floatingTextParams);
          } else if (typeof ctx.addFloatingText === 'function') {
            ctx.addFloatingText(simulationState, floatingTextParams);
          } else if (typeof simulationState.addFloatingText === 'function') {
            simulationState.addFloatingText(floatingTextParams);
          }
        }

        return { success: true, shieldAmount: shieldVal };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '001',
    name: 'Paladin',
    icon: '🛡️',
    role: 'tank',
    description: "Frontline tank built to shield backline artillery or stall 2v1 lanes. Strong against burst and dives, but slow—avoid solo pushes, double-tank pairings, or armor-shredding AoE.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: health_max, defense | Low stats: attack_speed, movespeed, attack_range
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 450,
      health_current: 450,
      attack_damage: 75,
      attack_speed: 0.35,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 65,
      defense: 30
    },

    // -------------------------------------------------------------------------
    // 4. DEFAULT BASIC ATTACK PROJECTILE
    // Null since Paladin is a melee unit (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 5. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));