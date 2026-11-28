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
    globalScope.Unit_037_Revenant = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    siphon_barrier: {
      id: 'siphon_barrier',
      ability_name: 'Siphon Barrier',
      ability_description: "Castable at or below 20% HP; grants a 10.0s barrier to self that converts all incoming damage into healing.",
      type: 'active',
      targetType: 'self',
      cooldown: 50.0,
      castRange: 0,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'siphon_barrier_cast',

      statusParams: {
        id: 'siphon_barrier_shield',
        name: 'Siphon Barrier',
        type: 'buff',
        isBuff: true,
        isCrowdControl: false,
        isShielded: false,
        stackingMode: 'REFRESH',
        duration: 10.0,
        layerFilter: 'ground',
        tags: ['Buff', 'Shield', 'Siphon', 'Magic']
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;

        const simEngines = simulationState && simulationState.engines;
        const unitEngine = (options && (options.EngineUnit || (options.engines && options.engines.EngineUnit))) ||
                           (simEngines && simEngines.EngineUnit) ||
                           (simulationState && simulationState.EngineUnit) ||
                           (typeof globalThis !== 'undefined' && globalThis.EngineUnit) ||
                           (typeof window !== 'undefined' && window.EngineUnit) ||
                           null;

        const isInactive = (unitEngine && typeof unitEngine.isUnitInactive === 'function')
          ? unitEngine.isUnitInactive(caster, simulationState)
          : Boolean(
              caster.isDead ||
              caster.despawned ||
              caster.breached ||
              caster.hasReachedZone ||
              (caster.main_stats && caster.main_stats.health_current <= 0) ||
              (typeof caster.health_current === 'number' && caster.health_current <= 0)
            );

        if (isInactive) return false;

        // Prevent redundant recast while Siphon Barrier is already active
        const activeStatuses = Array.isArray(caster.statusEffects) ? caster.statusEffects : [];
        for (let i = 0; i < activeStatuses.length; i++) {
          const st = activeStatuses[i];
          if (
            st &&
            st.id === 'siphon_barrier_shield' &&
            !st.expired &&
            !st.isDead &&
            st.active !== false &&
            (st.duration === undefined || st.duration > 0)
          ) {
            return false;
          }
        }

        // Resolve current and max health via EngineUnit with safe fallbacks
        const resolvedMaxHp = (unitEngine && typeof unitEngine.getHealthMax === 'function')
          ? unitEngine.getHealthMax(caster)
          : undefined;
        const maxHp = (typeof resolvedMaxHp === 'number' && resolvedMaxHp > 0)
          ? resolvedMaxHp
          : (caster.main_stats?.health_max ?? caster.health_max ?? 0);

        const resolvedCurrentHp = (unitEngine && typeof unitEngine.getHealthCurrent === 'function')
          ? unitEngine.getHealthCurrent(caster)
          : undefined;
        const currentHp = (typeof resolvedCurrentHp === 'number' && Number.isFinite(resolvedCurrentHp))
          ? resolvedCurrentHp
          : (caster.main_stats?.health_current ?? caster.health_current ?? 0);

        if (maxHp <= 0 || currentHp <= 0) return false;

        // Castable only when current health is equal to or below 20% of max health
        return currentHp <= (maxHp * 0.20) + 1e-6;
      },

      execute: function (caster, target, simulationState, executionContext, mergedConfig) {
        const ctx = executionContext || {};
        const cfg = mergedConfig || {};

        const EngineStatus = ctx.EngineStatus ||
                             ctx.engines?.EngineStatus ||
                             simulationState?.engines?.EngineStatus ||
                             (typeof globalThis !== 'undefined' && globalThis.EngineStatus) ||
                             null;
        const EngineCombat = ctx.EngineCombat ||
                             ctx.engines?.EngineCombat ||
                             simulationState?.engines?.EngineCombat ||
                             (typeof globalThis !== 'undefined' && globalThis.EngineCombat) ||
                             null;
        const EngineVFX = ctx.EngineVFX ||
                          ctx.engines?.EngineVFX ||
                          simulationState?.engines?.EngineVFX ||
                          (typeof globalThis !== 'undefined' && globalThis.EngineVFX) ||
                          null;
        const EngineUnit = ctx.EngineUnit ||
                           ctx.engines?.EngineUnit ||
                           simulationState?.engines?.EngineUnit ||
                           (typeof globalThis !== 'undefined' && globalThis.EngineUnit) ||
                           null;

        const centerX = caster.x ?? caster.position?.x ?? 0;
        const centerY = caster.y ?? caster.position?.y ?? 0;

        const baseStatusParams = cfg.statusParams || abilityData.siphon_barrier.statusParams || {};
        const barrierDuration = (typeof baseStatusParams.duration === 'number' && baseStatusParams.duration > 0)
          ? baseStatusParams.duration
          : 10.0;

        let activeBarrierTelegraph = null;
        let savedPrevAuraColor = null;
        let hasSavedPrevAuraColor = false;

        // Pre-damage-taken interceptor that negates incoming damage and converts it into healing
        const siphonOnDamageTaken = function (targetUnit, status, damageDetails, state) {
          if (!damageDetails) {
            return { damage: 0, isBlocked: true };
          }

          const rawIncoming = Number(damageDetails.damage);
          const incomingDamage = (Number.isFinite(rawIncoming) && rawIncoming > 0) ? rawIncoming : 0;

          // Negate incoming damage so HP/shield is never reduced while barrier holds
          damageDetails.damage = 0;
          damageDetails.isBlocked = true;

          if (incomingDamage > 0 && targetUnit) {
            const effectiveHeal = (EngineCombat && typeof EngineCombat.calculateEffectiveHeal === 'function')
              ? EngineCombat.calculateEffectiveHeal(incomingDamage, targetUnit, targetUnit)
              : incomingDamage;

            let healedAmount = 0;
            if (EngineCombat && typeof EngineCombat.applyHeal === 'function') {
              healedAmount = EngineCombat.applyHeal(targetUnit, effectiveHeal);
            } else {
              const curHp = (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function')
                ? EngineUnit.getHealthCurrent(targetUnit)
                : (targetUnit.main_stats?.health_current ?? targetUnit.health_current ?? 0);
              const maxHp = (EngineUnit && typeof EngineUnit.getHealthMax === 'function')
                ? EngineUnit.getHealthMax(targetUnit)
                : (targetUnit.main_stats?.health_max ?? targetUnit.health_max ?? curHp);
              const nextHp = Math.min(maxHp, curHp + effectiveHeal);
              healedAmount = Math.max(0, nextHp - curHp);

              if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
                EngineUnit.syncHealth(targetUnit, nextHp, maxHp);
              } else {
                targetUnit.health_current = nextHp;
                if (targetUnit.main_stats) {
                  targetUnit.main_stats.health_current = nextHp;
                }
              }
            }

            const activeState = state || simulationState;
            if (activeState) {
              const unitX = targetUnit.x ?? targetUnit.position?.x ?? centerX;
              const unitY = targetUnit.y ?? targetUnit.position?.y ?? centerY;

              if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
                EngineVFX.spawnShockwave(activeState, {
                  shape: 'circle',
                  x: unitX,
                  y: unitY,
                  radius: 14,
                  maxRadius: 68,
                  expandSpeed: 68 / 0.30,
                  color: '#374151',
                  lineWidth: 2.5,
                  alpha: 0.85,
                  duration: 0.30
                });
              }

              if (healedAmount > 0) {
                const healTextParams = {
                  text: '+' + Math.round(healedAmount) + ' SIPHON',
                  x: unitX,
                  y: unitY - 26,
                  color: '#d1d5db',
                  isHeal: true,
                  unitId: (EngineUnit && typeof EngineUnit.getUnitId === 'function')
                    ? EngineUnit.getUnitId(targetUnit)
                    : undefined
                };

                if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
                  EngineVFX.spawnFloatingText(activeState, healTextParams);
                } else if (typeof activeState.addFloatingText === 'function') {
                  activeState.addFloatingText(healTextParams);
                }
              }
            }
          }

          return { damage: 0, isBlocked: true };
        };

        const handleBarrierApply = function (targetUnit, status) {
          if (!targetUnit) return;
          if (!hasSavedPrevAuraColor) {
            savedPrevAuraColor = Object.prototype.hasOwnProperty.call(targetUnit, 'auraColor')
              ? targetUnit.auraColor
              : null;
            hasSavedPrevAuraColor = true;
          }
          if (status) {
            status._prevAuraColor = savedPrevAuraColor;
            if (activeBarrierTelegraph) {
              status._barrierTelegraph = activeBarrierTelegraph;
            }
          }
          targetUnit.auraColor = '#4b5563';
        };

        const handleBarrierRemove = function (targetUnit, status) {
          if (targetUnit) {
            const restoreColor = (status && Object.prototype.hasOwnProperty.call(status, '_prevAuraColor'))
              ? status._prevAuraColor
              : (hasSavedPrevAuraColor ? savedPrevAuraColor : null);
            targetUnit.auraColor = (restoreColor !== undefined) ? restoreColor : null;
            hasSavedPrevAuraColor = false;
          }

          const telegraph = (status && status._barrierTelegraph) ||
                            activeBarrierTelegraph ||
                            (targetUnit && targetUnit._siphonBarrierTelegraph);
          if (telegraph) {
            telegraph.expired = true;
            telegraph.isDead = true;
            telegraph.active = false;
          }
          activeBarrierTelegraph = null;
          if (targetUnit && targetUnit._siphonBarrierTelegraph) {
            targetUnit._siphonBarrierTelegraph = null;
          }
        };

        const statusConfig = Object.assign({}, baseStatusParams, {
          id: baseStatusParams.id || 'siphon_barrier_shield',
          name: baseStatusParams.name || 'Siphon Barrier',
          type: 'buff',
          isBuff: true,
          isCrowdControl: false,
          isShielded: false,
          stackingMode: 'REFRESH',
          duration: barrierDuration,
          onApply: handleBarrierApply,
          onRemove: handleBarrierRemove,
          onDamageTaken: siphonOnDamageTaken
        });

        let appliedStatusRef = null;

        // Apply Siphon Barrier status via EngineStatus
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          appliedStatusRef = EngineStatus.applyStatusEffect(caster, statusConfig, caster, simulationState);
          if (appliedStatusRef && statusConfig.layerFilter) {
            appliedStatusRef.layerFilter = statusConfig.layerFilter;
          }
          if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
            EngineUnit.syncStats(caster);
          }
        } else {
          // Fallback when EngineStatus is unavailable
          if (!Array.isArray(caster.statusEffects)) {
            caster.statusEffects = [];
          }
          caster.statusEffects = caster.statusEffects.filter(function (s) {
            return s && s.id !== statusConfig.id;
          });
          appliedStatusRef = Object.assign({}, statusConfig, {
            maxDuration: barrierDuration,
            stacks: 1,
            maxStacks: 1,
            active: true
          });
          caster.statusEffects.push(appliedStatusRef);
          handleBarrierApply(caster, appliedStatusRef);
          if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
            EngineUnit.syncStats(caster);
          }
        }

        // Multi-Layered Siphon Barrier Activation VFX via EngineVFX
        if (simulationState) {
          // Persistent Target-Following Black & Gray Active Barrier Dome Telegraph
          if (caster._siphonBarrierTelegraph) {
            caster._siphonBarrierTelegraph.expired = true;
            caster._siphonBarrierTelegraph.isDead = true;
            caster._siphonBarrierTelegraph.active = false;
          }

          const barrierTelegraphParams = {
            shape: 'circle',
            caster: caster,
            target: caster,
            followTarget: true,
            x: centerX,
            y: centerY,
            radius: 64,
            color: 'rgba(15, 15, 18, 0.32)',
            strokeColor: '#9ca3af',
            solidStroke: true,
            radialGradient: true,
            fadeOut: false,
            renderAboveUnits: true,
            layer: 'top',
            duration: barrierDuration
          };

          if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            activeBarrierTelegraph = EngineVFX.createTelegraph(simulationState, barrierTelegraphParams);
          } else if (typeof ctx.createTelegraph === 'function') {
            activeBarrierTelegraph = ctx.createTelegraph(simulationState, barrierTelegraphParams);
          } else {
            if (!Array.isArray(simulationState.telegraphs)) {
              simulationState.telegraphs = [];
            }
            activeBarrierTelegraph = Object.assign({}, barrierTelegraphParams, {
              maxDuration: barrierDuration,
              life: barrierDuration,
              elapsed: 0,
              active: true,
              expired: false,
              isDead: false
            });
            simulationState.telegraphs.push(activeBarrierTelegraph);
          }

          caster._siphonBarrierTelegraph = activeBarrierTelegraph;
          if (appliedStatusRef && typeof appliedStatusRef === 'object') {
            appliedStatusRef._barrierTelegraph = activeBarrierTelegraph;
          }

          // Layer 2 — Dual Staggered Obsidian & Ash Tactical Waves
          if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
            EngineVFX.spawnTacticalWave(simulationState, {
              x: centerX,
              y: centerY,
              radius: 20,
              maxRadius: 96,
              expandSpeed: 96 / 0.65,
              color: '#111827',
              duration: 0.65
            });

            EngineVFX.spawnTacticalWave(simulationState, {
              x: centerX,
              y: centerY,
              radius: 12,
              maxRadius: 72,
              expandSpeed: 72 / 0.50,
              color: '#6b7280',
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
              maxRadius: 96,
              expandSpeed: 96 / 0.65,
              color: '#111827',
              duration: 0.65,
              life: 0.65,
              elapsed: 0,
              active: true,
              expired: false
            });
          }

          // Layer 3 — Concentrated Siphon Ward Telegraph
          const telegraphParams = {
            shape: 'circle',
            caster: caster,
            x: centerX,
            y: centerY,
            radius: 82,
            color: 'rgba(17, 24, 39, 0.38)',
            strokeColor: '#9ca3af',
            solidStroke: true,
            radialGradient: true,
            fadeOut: true,
            duration: 0.85
          };

          if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            EngineVFX.createTelegraph(simulationState, telegraphParams);
          } else if (typeof ctx.createTelegraph === 'function') {
            ctx.createTelegraph(simulationState, telegraphParams);
          }

          // Layer 5 — Concentric Siphon Shockwave Rings
          const shockwaveRings = [
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 16,
              maxRadius: 100,
              expandSpeed: 100 / 0.55,
              color: '#111827',
              lineWidth: 4.0,
              alpha: 0.92,
              duration: 0.55
            },
            {
              shape: 'circle',
              x: centerX,
              y: centerY,
              radius: 10,
              maxRadius: 74,
              expandSpeed: 74 / 0.42,
              color: '#9ca3af',
              lineWidth: 3.0,
              alpha: 0.88,
              duration: 0.42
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

          // Layer 5 — Swirling Siphon Motes
          const particleColors = ['#09090b', '#1f2937', '#6b7280', '#9ca3af'];
          const moteCount = 16;
          for (let i = 0; i < moteCount; i++) {
            const angle = (i / moteCount) * Math.PI * 2;
            const dist = 28 + Math.random() * 24;
            const moteParams = {
              type: 'particle',
              x: centerX + Math.cos(angle) * dist,
              y: centerY + Math.sin(angle) * dist,
              vx: -Math.cos(angle) * 24,
              vy: -45 - Math.random() * 35,
              radius: 2.5 + Math.random() * 2.0,
              color: particleColors[i % particleColors.length],
              alpha: 0.95,
              lifespan: 0.65 + Math.random() * 0.25
            };

            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              const p = EngineVFX.spawnParticle(simulationState, moteParams);
              if (p) {
                p.strokeColor = '#d1d5db';
                p.strokeWidth = 1;
              }
            } else {
              if (!Array.isArray(simulationState.particles)) {
                simulationState.particles = [];
              }
              simulationState.particles.push(Object.assign({}, moteParams, {
                strokeColor: '#d1d5db',
                strokeWidth: 1,
                elapsed: 0,
                active: true
              }));
            }
          }

          // Layer 7 — Ability Cast Banner & Floating Text
          const bannerParams = {
            text: (cfg.ability_name || 'SIPHON BARRIER').toUpperCase(),
            abilityName: cfg.ability_name || 'Siphon Barrier',
            icon: caster.icon || '🖤',
            caster: caster,
            duration: 1.5
          };

          if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
            EngineVFX.createBanner(simulationState, bannerParams);
          } else if (typeof ctx.createBanner === 'function') {
            ctx.createBanner(simulationState, bannerParams);
          }

          const floatingTextParams = {
            text: 'SIPHON BARRIER',
            x: centerX,
            y: centerY - 26,
            color: '#e5e7eb',
            unitId: (EngineUnit && typeof EngineUnit.getUnitId === 'function')
              ? EngineUnit.getUnitId(caster)
              : undefined
          };

          if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
            EngineVFX.spawnFloatingText(simulationState, floatingTextParams);
          } else if (typeof ctx.addFloatingText === 'function') {
            ctx.addFloatingText(simulationState, floatingTextParams);
          } else if (typeof simulationState.addFloatingText === 'function') {
            simulationState.addFloatingText(floatingTextParams);
          }
        }

        return { success: true, duration: barrierDuration };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '037',
    name: 'Revenant',
    icon: '🖤',
    role: 'bruiser',
    description: "Pair frontline with ranged carries; at <=20% HP, casts Siphon Barrier for 10s to turn all damage taken into healing, stalling rapid hits & AoE. Weak vs burst & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: health_max | Low stats: defense, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 350,
      health_current: 350,
      attack_damage: 45,
      attack_speed: 0.95,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 45,
      defense: 0
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE
    // Null for strictly melee units (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));