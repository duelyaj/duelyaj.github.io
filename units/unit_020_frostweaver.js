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
    globalScope.Unit_020_Frostweaver = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Safe internal helper to resolve engine subsystems across context, state, and global scopes.
   */
  function resolveEngine(state, context, engineName) {
    if (context && context[engineName]) {
      return context[engineName];
    }
    if (context && context.engines && context.engines[engineName]) {
      return context.engines[engineName];
    }
    if (state && state.engines && state.engines[engineName]) {
      return state.engines[engineName];
    }
    if (state && state[engineName]) {
      return state[engineName];
    }
    if (typeof globalThis !== 'undefined' && globalThis[engineName]) {
      return globalThis[engineName];
    }
    if (typeof window !== 'undefined' && window[engineName]) {
      return window[engineName];
    }
    if (typeof self !== 'undefined' && self[engineName]) {
      return self[engineName];
    }
    if (typeof global !== 'undefined' && global[engineName]) {
      return global[engineName];
    }
    return null;
  }

  /**
   * Safe fallback helper to normalize lane strings ('1'/'left' -> 'left', '2'/'right' -> 'right').
   */
  function normalizeLaneStr(lane) {
    const raw = (lane && typeof lane === 'object') ? (lane.lane || (lane.unit && lane.unit.lane)) : lane;
    if (raw === undefined || raw === null || String(raw).trim() === '') return '';
    const l = String(raw).trim().toLowerCase();
    if (l.includes('left') || l === '1') return 'left';
    if (l.includes('right') || l === '2') return 'right';
    return l;
  }

  /**
   * Helper to check if two units/lanes belong to the same assigned lane via EngineArena.
   */
  function isSameLane(unitOrLaneA, unitOrLaneB, EngineArenaRef) {
    if (EngineArenaRef && typeof EngineArenaRef.isSameLane === 'function') {
      return EngineArenaRef.isSameLane(unitOrLaneA, unitOrLaneB);
    }
    const normA = normalizeLaneStr(unitOrLaneA);
    const normB = normalizeLaneStr(unitOrLaneB);
    if (!normA || !normB) return true;
    return normA === normB;
  }

  /**
   * Local fallback team string normalizer when EngineArena is unavailable.
   */
  function normalizeTeamStr(unitOrTeam) {
    if (!unitOrTeam) return '';
    const raw = (typeof unitOrTeam === 'object')
      ? (unitOrTeam.team || unitOrTeam.side || (unitOrTeam.unit && (unitOrTeam.unit.team || unitOrTeam.unit.side)))
      : unitOrTeam;
    if (raw === undefined || raw === null) return '';
    const t = String(raw).trim().toLowerCase();
    if (t === 'user' || t === 'player') return 'user';
    if (t === 'enemy' || t === 'ai') return 'enemy';
    return t;
  }

  /**
   * Helper to check if two units/teams belong to opposing sides via EngineArena.
   */
  function isOpposingTeam(unitOrTeamA, unitOrTeamB, EngineArenaRef) {
    if (
      EngineArenaRef &&
      typeof EngineArenaRef.getNormalizedTeam === 'function' &&
      typeof EngineArenaRef.isSameTeam === 'function'
    ) {
      const normA = (typeof unitOrTeamA === 'string' && typeof EngineArenaRef.normalizeTeam === 'function')
        ? EngineArenaRef.normalizeTeam(unitOrTeamA)
        : EngineArenaRef.getNormalizedTeam(unitOrTeamA);
      const normB = (typeof unitOrTeamB === 'string' && typeof EngineArenaRef.normalizeTeam === 'function')
        ? EngineArenaRef.normalizeTeam(unitOrTeamB)
        : EngineArenaRef.getNormalizedTeam(unitOrTeamB);
      if (!normA || !normB) return false;
      return !EngineArenaRef.isSameTeam(normA, normB);
    }

    const normA = normalizeTeamStr(unitOrTeamA);
    const normB = normalizeTeamStr(unitOrTeamB);
    if (!normA || !normB) return false;
    return normA !== normB;
  }

  /**
   * Helper to evaluate unit vitality via EngineUnit.isUnitAlive with safe fallback.
   */
  function isUnitAlive(unit, EngineUnitRef) {
    if (!unit) return false;
    if (EngineUnitRef && typeof EngineUnitRef.isUnitAlive === 'function') {
      return EngineUnitRef.isUnitAlive(unit);
    }
    return !unit.isDead && !unit.despawned && !unit.breached &&
      (typeof unit.health_current !== 'number' || unit.health_current > 0) &&
      (!unit.main_stats || typeof unit.main_stats.health_current !== 'number' || unit.main_stats.health_current > 0);
  }

  const abilityData = {
    glacial_touch: {
      id: 'glacial_touch',
      ability_name: 'Glacial Touch',
      ability_description: 'Empowers basic attacks for 10.0s to explode in an AoE reducing same-lane enemy Move Speed by 40% and Attack Speed by 30% for 3.0s.',
      cooldown: 5.0,
      castRange: 15, // Max is 15 for the ability to work
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'ice_explosion',
      statusParams: {
        duration: 3.0,
        movespeedMult: 0.6
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const EngineUnitRef = resolveEngine(simulationState, null, 'EngineUnit');
        const isCasterInactive = (EngineUnitRef && typeof EngineUnitRef.isUnitInactive === 'function')
          ? EngineUnitRef.isUnitInactive(caster)
          : (!caster || caster.isDead);
        if (isCasterInactive) return false;
        if (caster.isCasting || caster.isChanneling) return false;

        const statusList = caster.statusEffects || caster.statuses;
        if (Array.isArray(statusList)) {
          for (let i = 0; i < statusList.length; i++) {
            const s = statusList[i];
            if (s && (s.id === 'glacial_touch_active' || s.name === 'Glacial Touch Active')) {
              return false;
            }
          }
        }
        if (caster.hasGlacialTouchActive || caster.isGlacialTouchActive) {
          return false;
        }
        return true;
      },

      execute: function (caster, target, simulationState, executionContext, mergedConfig) {
        const ctx = executionContext || {};
        const state = simulationState || ctx.simulationState || null;
        const config = mergedConfig || {};

        const EngineUnitRef = resolveEngine(state, ctx, 'EngineUnit');
        const isCasterInactive = (EngineUnitRef && typeof EngineUnitRef.isUnitInactive === 'function')
          ? EngineUnitRef.isUnitInactive(caster)
          : (!caster || caster.isDead);
        if (isCasterInactive) return { success: false };

        const engineStatus = resolveEngine(state, ctx, 'EngineStatus');
        const EngineVFXRef = resolveEngine(state, ctx, 'EngineVFX');

        // 1. Apply Glacial Slow Status Effect to Target (if target unit is alive)
        if (engineStatus && typeof engineStatus.applyStatusEffect === 'function' && target && isUnitAlive(target, EngineUnitRef)) {
          engineStatus.applyStatusEffect(target, {
            id: 'glacial_slow',
            name: 'Glacial Slow',
            type: 'debuff',
            isDebuff: true,
            ccType: 'glacial_slow',
            isGlacialSlow: true,
            isCrowdControl: true,
            duration: config.statusParams?.duration || 3.0,
            stackingMode: 'REFRESH',
            modifiers: {
              movespeedMult: config.statusParams?.movespeedMult || 0.6,
              attack_speedMult: 0.70
            },
            tags: ['Debuff', 'CrowdControl', 'Magic', 'Slow']
          }, caster, state);
        }

        // 2. Create Floating Visual Banner via EngineVFX / executionContext delegate
        if (state) {
          const bannerConfig = {
            text: 'GLACIAL TOUCH',
            abilityName: 'Glacial Touch',
            icon: '❄️',
            caster: caster,
            duration: 1.5
          };
          if (typeof ctx.createBanner === 'function') {
            ctx.createBanner(state, bannerConfig);
          } else if (EngineVFXRef && typeof EngineVFXRef.createBanner === 'function') {
            EngineVFXRef.createBanner(state, bannerConfig);
          } else if (typeof state.createBanner === 'function') {
            state.createBanner(bannerConfig);
          }
        }

        // 3. Create Visual Telegraph via EngineVFX / executionContext delegate
        if (state && target) {
          const telegraphConfig = {
            shape: 'circle',
            radius: 50,
            caster: caster,
            target: target,
            duration: 0.5,
            color: 'rgba(56, 189, 248, 0.35)',
            strokeColor: '#38bdf8'
          };
          if (typeof ctx.createTelegraph === 'function') {
            ctx.createTelegraph(state, telegraphConfig);
          } else if (EngineVFXRef && typeof EngineVFXRef.createTelegraph === 'function') {
            EngineVFXRef.createTelegraph(state, telegraphConfig);
          } else if (typeof state.createTelegraph === 'function') {
            state.createTelegraph(telegraphConfig);
          }
        }

        // 4. Apply Active Self-Buff Status Effect ('glacial_touch_active') for 10.0 seconds
        // (Note: Cast SFX is automatically handled once by EngineAbilities.executeAbility via mergedConfig.soundEffect)
        const activeBuffConfig = {
          id: 'glacial_touch_active',
          name: 'Glacial Touch Active',
          type: 'buff',
          isBuff: true,
          duration: 10.0,
          stackingMode: 'REFRESH',
          tags: ['Buff', 'Magic'],
          onApply: function (unit, status, source, appState) {
            if (!unit) return;
            const applyState = appState || state;
            const ApplyEngineUnitRef = resolveEngine(applyState, ctx, 'EngineUnit');

            // Deep-clone baseline unit.projectile while preserving callback functions
            if (unit._originalProjectile === undefined) {
              if (unit.projectile) {
                if (ApplyEngineUnitRef && typeof ApplyEngineUnitRef.cloneAbilityDefinitions === 'function') {
                  unit._originalProjectile = ApplyEngineUnitRef.cloneAbilityDefinitions(unit.projectile);
                } else {
                  try {
                    unit._originalProjectile = JSON.parse(JSON.stringify(unit.projectile));
                  } catch (e) {
                    unit._originalProjectile = Object.assign({}, unit.projectile);
                  }
                }
              } else {
                unit._originalProjectile = null;
              }
            }

            // Override unit.projectile with Giant Ice Projectile specification
            unit.projectile = {
              symbol: '❄️',
              radius: 28,
              size: 38,
              color: '#38bdf8',
              trailColor: '#7dd3fc',
              particleColor: '#93c5fd',
              speed: 450,
              profile: 'linear',
              behavior: 'direct',
              sfxKey: 'ice_explosion',
              soundEffect: 'ice_explosion',
              onImpact: function (hitUnit, impactState) {
                const proj = this || {};
                const currentSimState = impactState || applyState;
                const projX = (typeof proj.x === 'number') ? proj.x : (hitUnit && typeof hitUnit.x === 'number' ? hitUnit.x : 0);
                const projY = (typeof proj.y === 'number') ? proj.y : (hitUnit && typeof hitUnit.y === 'number' ? hitUnit.y : 0);
                const sourceUnit = proj.source || unit;

                const EngineArenaRef = resolveEngine(currentSimState, ctx, 'EngineArena');
                const ImpactEngineUnitRef = resolveEngine(currentSimState, ctx, 'EngineUnit');
                const EngineCombatRef = resolveEngine(currentSimState, ctx, 'EngineCombat');
                const EngineStatusRef = resolveEngine(currentSimState, ctx, 'EngineStatus');
                const ImpactEngineVFXRef = resolveEngine(currentSimState, ctx, 'EngineVFX');
                const EngineAudioRef = resolveEngine(currentSimState, ctx, 'EngineAudio');

                // Trigger Spatial Audio SFX on Impact
                if (EngineAudioRef && typeof EngineAudioRef.playSpatialSFX === 'function') {
                  EngineAudioRef.playSpatialSFX('ice_explosion', projX, 0.8);
                }

                // Visual Explosion (Shockwave & Radial Ice Particles)
                if (currentSimState) {
                  if (ImpactEngineVFXRef && typeof ImpactEngineVFXRef.spawnShockwave === 'function') {
                    ImpactEngineVFXRef.spawnShockwave(currentSimState, {
                      shape: 'circle',
                      type: 'shockwave',
                      x: projX,
                      y: projY,
                      radius: 10,
                      maxRadius: 70,
                      expandSpeed: 200,
                      color: '#38bdf8',
                      lineWidth: 3,
                      alpha: 0.9,
                      duration: 0.35
                    });
                  } else {
                    if (!Array.isArray(currentSimState.shockwaves)) {
                      currentSimState.shockwaves = [];
                    }
                    currentSimState.shockwaves.push({
                      id: 'shockwave_' + Math.random().toString(36).substr(2, 9),
                      active: true,
                      shape: 'circle',
                      type: 'shockwave',
                      x: projX,
                      y: projY,
                      radius: 10,
                      maxRadius: 70,
                      expandSpeed: 200,
                      color: '#38bdf8',
                      alpha: 0.9,
                      lineWidth: 3,
                      duration: 0.35,
                      elapsed: 0
                    });
                  }

                  if (ImpactEngineVFXRef && typeof ImpactEngineVFXRef.spawnParticle === 'function') {
                    for (let i = 0; i < 12; i++) {
                      const angle = Math.random() * Math.PI * 2;
                      const speed = 50 + Math.random() * 120;
                      ImpactEngineVFXRef.spawnParticle(currentSimState, {
                        type: 'impact_burst',
                        x: projX,
                        y: projY,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        color: '#38bdf8',
                        radius: 2 + Math.random() * 4,
                        alpha: 1.0,
                        lifespan: 0.4
                      });
                    }
                  } else {
                    if (!Array.isArray(currentSimState.particles)) {
                      currentSimState.particles = [];
                    }
                    for (let i = 0; i < 12; i++) {
                      const angle = Math.random() * Math.PI * 2;
                      const speed = 50 + Math.random() * 120;
                      currentSimState.particles.push({
                        id: 'ice_part_' + Math.random().toString(36).substr(2, 9),
                        active: true,
                        type: 'impact_burst',
                        x: projX,
                        y: projY,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        color: '#38bdf8',
                        radius: 2 + Math.random() * 4,
                        alpha: 1.0,
                        lifespan: 0.4,
                        elapsed: 0
                      });
                    }
                  }
                }

                // AoE Target Scanning (70px radius in same lane)
                const explosionRadius = 70;
                const entities = (currentSimState && (currentSimState.entities || currentSimState.units)) || [];
                const sourceTeamOrUnit = sourceUnit || proj.team || 'user';
                const sourceLaneOrUnit = sourceUnit || proj.lane || '';

                const targetsHit = [];
                for (let i = 0; i < entities.length; i++) {
                  const u = entities[i];
                  if (!u || u === sourceUnit) continue;

                  // Vitality check via EngineUnit
                  if (!isUnitAlive(u, ImpactEngineUnitRef)) continue;

                  // Opposing team check via EngineArena
                  if (!isOpposingTeam(sourceTeamOrUnit, u, EngineArenaRef)) continue;

                  // Same lane check via EngineArena
                  if (!isSameLane(u, sourceLaneOrUnit, EngineArenaRef)) continue;

                  // Distance check via EngineArena
                  const uX = typeof u.x === 'number' ? u.x : 0;
                  const uY = typeof u.y === 'number' ? u.y : 0;
                  const dist = (EngineArenaRef && typeof EngineArenaRef.getDistance === 'function')
                    ? EngineArenaRef.getDistance(projX, projY, uX, uY)
                    : Math.hypot(uX - projX, uY - projY);

                  if (dist <= explosionRadius) {
                    targetsHit.push(u);
                  }
                }

                // Explicit direct hit target inclusion if missing
                if (hitUnit && hitUnit !== sourceUnit && !targetsHit.includes(hitUnit)) {
                  if (
                    isUnitAlive(hitUnit, ImpactEngineUnitRef) &&
                    isOpposingTeam(sourceTeamOrUnit, hitUnit, EngineArenaRef) &&
                    isSameLane(hitUnit, sourceLaneOrUnit, EngineArenaRef)
                  ) {
                    targetsHit.push(hitUnit);
                  }
                }

                const damageAmount = (proj.damage !== undefined)
                  ? proj.damage
                  : (sourceUnit?.main_stats?.attack_damage ?? sourceUnit?.attack_damage ?? 180);

                // Apply Damage & Glacial Slow Status Effect to all hit target units
                for (let i = 0; i < targetsHit.length; i++) {
                  const tgt = targetsHit[i];
                  if (!isUnitAlive(tgt, ImpactEngineUnitRef)) continue;

                  // Damage application via EngineCombat (with EngineUnit.syncHealth fallback)
                  if (EngineCombatRef && typeof EngineCombatRef.calculateAndApplyDamage === 'function') {
                    EngineCombatRef.calculateAndApplyDamage(sourceUnit, tgt, {
                      baseDamageOverride: damageAmount,
                      isMagic: true,
                      isPhysical: false,
                      damageType: 'magic',
                      isAoE: true
                    }, currentSimState);
                  } else {
                    let curHp = 0;
                    if (tgt.main_stats && typeof tgt.main_stats.health_current === 'number') {
                      curHp = tgt.main_stats.health_current;
                    } else if (typeof tgt.health_current === 'number') {
                      curHp = tgt.health_current;
                    }

                    const defense = (tgt.main_stats && typeof tgt.main_stats.defense === 'number')
                      ? tgt.main_stats.defense
                      : (tgt.defense || 0);
                    const mitigatedDamage = defense >= 0
                      ? damageAmount * (100 / (100 + defense))
                      : damageAmount * (2.0 - (100 / (100 - defense)));
                    const newHp = Math.max(0, curHp - mitigatedDamage);

                    if (ImpactEngineUnitRef && typeof ImpactEngineUnitRef.syncHealth === 'function') {
                      ImpactEngineUnitRef.syncHealth(tgt, newHp);
                    } else {
                      if (tgt.main_stats) {
                        tgt.main_stats.health_current = newHp;
                      }
                      tgt.health_current = newHp;
                      if (newHp <= 0) {
                        tgt.isDead = true;
                        if (tgt.main_stats) tgt.main_stats.isDead = true;
                      }
                    }
                  }

                  // Apply Glacial Slow Status Effect configuration to target
                  const glacialSlowConfig = {
                    id: 'glacial_slow',
                    name: 'Glacial Slow',
                    type: 'debuff',
                    isDebuff: true,
                    ccType: 'glacial_slow',
                    isGlacialSlow: true,
                    isCrowdControl: true,
                    duration: config.statusParams?.duration || 3.0,
                    stackingMode: 'REFRESH',
                    modifiers: {
                      movespeedMult: config.statusParams?.movespeedMult || 0.5,
                      attack_speedMult: 0.70
                    },
                    tags: ['Debuff', 'CrowdControl', 'Magic', 'Slow']
                  };

                  if (EngineStatusRef && typeof EngineStatusRef.applyStatusEffect === 'function') {
                    EngineStatusRef.applyStatusEffect(tgt, glacialSlowConfig, sourceUnit, currentSimState);
                  } else {
                    if (!Array.isArray(tgt.statusEffects)) {
                      tgt.statusEffects = [];
                    }
                    tgt.statusEffects = tgt.statusEffects.filter(s => s && s.id !== 'glacial_slow');
                    tgt.statusEffects.push({
                      id: 'glacial_slow',
                      name: 'Glacial Slow',
                      type: 'debuff',
                      isDebuff: true,
                      ccType: 'glacial_slow',
                      isGlacialSlow: true,
                      isCrowdControl: true,
                      duration: config.statusParams?.duration || 3.0,
                      maxDuration: config.statusParams?.duration || 3.0,
                      tags: ['Debuff', 'CrowdControl', 'Magic', 'Slow'],
                      modifiers: {
                        movespeedMult: config.statusParams?.movespeedMult || 0.5,
                        attack_speedMult: 0.70
                      }
                    });

                    tgt.movespeedMult = (tgt.movespeedMult || 1.0) * (config.statusParams?.movespeedMult || 0.5);
                    tgt.attack_speedMult = (tgt.attack_speedMult || 1.0) * 0.70;
                    if (tgt.main_stats) {
                      tgt.main_stats.movespeedMult = (tgt.main_stats.movespeedMult || 1.0) * (config.statusParams?.movespeedMult || 0.5);
                      tgt.main_stats.attack_speedMult = (tgt.main_stats.attack_speedMult || 1.0) * 0.70;
                    }
                  }

                  // Spawn 'SLOWED!' floating text via EngineVFX
                  const textParams = {
                    text: 'SLOWED!',
                    x: (typeof tgt.x === 'number') ? tgt.x : projX,
                    y: (typeof tgt.y === 'number') ? tgt.y - 20 : projY - 20,
                    color: '#38bdf8'
                  };
                  if (ImpactEngineVFXRef && typeof ImpactEngineVFXRef.spawnFloatingText === 'function') {
                    ImpactEngineVFXRef.spawnFloatingText(currentSimState, textParams);
                  } else if (typeof ctx.addFloatingText === 'function') {
                    ctx.addFloatingText(currentSimState, textParams);
                  } else if (currentSimState && typeof currentSimState.addFloatingText === 'function') {
                    currentSimState.addFloatingText(textParams);
                  }
                }
              }
            };
          },
          onRemove: function (unit, status, remState) {
            if (!unit) return;

            // Restore baseline projectile on buff expiration
            if (unit._originalProjectile !== undefined) {
              unit.projectile = unit._originalProjectile;
              delete unit._originalProjectile;
            }
          }
        };

        if (engineStatus && typeof engineStatus.applyStatusEffect === 'function') {
          engineStatus.applyStatusEffect(caster, activeBuffConfig, caster, state);
        } else {
          activeBuffConfig.onApply(caster, activeBuffConfig, caster, state);
          if (!Array.isArray(caster.statusEffects)) {
            caster.statusEffects = [];
          }
          caster.statusEffects.push(activeBuffConfig);
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '020',
    name: 'Frostweaver',
    icon: '❄️',
    role: 'artillery',
    description: "Pair behind tanks to lob 15-tile exploding ice orbs that slow and melt swarms, melee pushes & rapid strikers. Weak vs divers, snipers & stealth.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 320,
      health_current: 320,
      attack_damage: 180,
      attack_speed: 0.3,          // Attacks per second (low)
      attack_range: 15,             // Max is 15 for the ability to work
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 65,               // Base velocity in px/sec
      defense: 8                   // Base armor rating (low)
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 420,
      radius: 3,
      color: '#38bdf8',
      trailColor: '#bae6fd',
      particleColor: '#7dd3fc',
      symbol: '❄️',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS AND FUNCTIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));