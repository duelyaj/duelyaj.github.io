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
    globalScope.Unit_019_Evoker = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getGlobalScope() {
    return (typeof globalThis !== 'undefined' && globalThis) ||
           (typeof window !== 'undefined' && window) ||
           (typeof self !== 'undefined' && self) ||
           (typeof global !== 'undefined' && global) ||
           {};
  }

  /**
   * Resolves authoritative engine subsystems from context/options, simulationState, or global scope.
   */
  function resolveEngines(simulationState, contextOrOptions) {
    const gs = getGlobalScope();
    const pick = function (name) {
      return (contextOrOptions && contextOrOptions.engines && contextOrOptions.engines[name]) ||
             (contextOrOptions && contextOrOptions[name]) ||
             (simulationState && simulationState.engines && simulationState.engines[name]) ||
             (simulationState && simulationState[name]) ||
             gs[name] ||
             null;
    };

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineTargeting: pick('EngineTargeting'),
      EngineCombat: pick('EngineCombat'),
      EngineProjectile: pick('EngineProjectile'),
      EngineVFX: pick('EngineVFX'),
      EngineAudio: pick('EngineAudio')
    };
  }

  /**
   * Validates vitality, opposing team affiliation, and targetability (including stealth rules).
   */
  function isValidEnemyTarget(candidate, caster, allowStealth, engines) {
    if (!candidate || candidate === caster) return false;

    const EngineUnit = engines && engines.EngineUnit;
    const unwrappedCandidate = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
      ? EngineUnit.unwrapUnit(candidate)
      : (candidate.unit && typeof candidate.unit === 'object' && !Array.isArray(candidate.unit) ? candidate.unit : candidate);

    if (!unwrappedCandidate || unwrappedCandidate === caster || candidate === caster) return false;

    const isAlive = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
      ? EngineUnit.isUnitAlive(candidate)
      : Boolean(
          !candidate.isDead &&
          !candidate.despawned &&
          !candidate.breached &&
          !candidate.hasReachedZone &&
          (candidate.main_stats?.health_current ?? candidate.health_current ?? 0) > 0
        );
    if (!isAlive) return false;

    const EngineArena = engines && engines.EngineArena;
    const isEnemy = (EngineArena && typeof EngineArena.isSameTeam === 'function')
      ? !EngineArena.isSameTeam(caster, candidate)
      : (candidate.team !== caster.team);
    if (!isEnemy) return false;

    if (allowStealth) {
      if (
        candidate.isUntargetable ||
        candidate.untargetable ||
        candidate.isInvulnerable ||
        candidate.invulnerable ||
        unwrappedCandidate.isUntargetable ||
        unwrappedCandidate.untargetable ||
        unwrappedCandidate.isInvulnerable ||
        unwrappedCandidate.invulnerable
      ) {
        return false;
      }
      return true;
    }

    const EngineTargeting = engines && engines.EngineTargeting;
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(candidate, caster));
    }

    if (
      candidate.isStealthed ||
      candidate.stealth ||
      candidate.main_stats?.isStealthed ||
      candidate.stats?.isStealthed ||
      candidate.isUntargetable ||
      candidate.untargetable ||
      candidate.isInvulnerable ||
      candidate.invulnerable
    ) {
      return false;
    }

    if (Array.isArray(candidate.statusEffects)) {
      for (let i = 0; i < candidate.statusEffects.length; i++) {
        const s = candidate.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        const sid = String(s.id || '').toLowerCase();
        if (
          s.isStealthed === true ||
          sid === 'stealth' ||
          sid === 'ghostly_form_stealth' ||
          sid === 'untargetable' ||
          sid === 'invulnerable' ||
          sid === 'divine_shield'
        ) {
          return false;
        }
      }
    }

    return true;
  }

  function resolveCastRangePx(castRange, EngineArena) {
    if (castRange <= 15) {
      return (EngineArena && typeof EngineArena.getPixelRange === 'function')
        ? EngineArena.getPixelRange(castRange)
        : castRange * 35;
    }
    return castRange;
  }

  function checkSameLane(unitA, unitB, EngineArena) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(unitA, unitB);
    }
    const rawA = unitA?.lane;
    const rawB = unitB?.lane;
    if (rawA === undefined || rawA === null || String(rawA).trim() === '') return true;
    if (rawB === undefined || rawB === null || String(rawB).trim() === '') return true;
    const norm = function (v) {
      const s = String(v).trim().toLowerCase();
      if (s.includes('left') || s === '1') return 'left';
      if (s.includes('right') || s === '2') return 'right';
      return s;
    };
    return norm(rawA) === norm(rawB);
  }

  function computeDistance(a, b, EngineArena) {
    if (EngineArena && typeof EngineArena.getDistance === 'function') {
      return EngineArena.getDistance(a, b);
    }
    if (!a || !b) return Infinity;
    const ax = a.x ?? a.position?.x ?? 0;
    const ay = a.y ?? a.position?.y ?? 0;
    const bx = b.x ?? b.position?.x ?? 0;
    const by = b.y ?? b.position?.y ?? 0;
    return Math.hypot(bx - ax, by - ay);
  }

  function resolveUnitRadius(u, EngineArena) {
    if (EngineArena && typeof EngineArena.getUnitRadius === 'function') {
      return EngineArena.getUnitRadius(u);
    }
    return u?.model_config?.radius ?? u?.radius ?? 24;
  }

  function resolveEntityKey(u, EngineUnit) {
    if (!u) return u;
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(u) || u._projUid || u;
    }
    return u.instanceId || u.id || u._projUid || u;
  }

  const abilityData = {
    chain_lightning: {
      id: 'chain_lightning',
      ability_name: 'Chain Lightning',
      ability_description: 'Fires a lightning bolt that bounces up to 5 times between same-lane enemies, dealing 1.6x of attack damage (-12% per bounce, 0.8x min).',
      cooldown: 3,
      castRange: 7,
      sameLaneOnly: true,
      isPhysical: false,
      soundEffect: 'chain_lightning_cast',

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const engines = resolveEngines(simulationState, options);
        const { EngineArena, EngineUnit } = engines;

        const isCasterActive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
          ? !EngineUnit.isUnitInactive(caster)
          : Boolean(caster && !caster.isDead);
        if (!isCasterActive) return false;

        const casterHp = (EngineUnit && typeof EngineUnit.getHealthCurrent === 'function')
          ? EngineUnit.getHealthCurrent(caster)
          : (caster.main_stats?.health_current ?? caster.health_current ?? 0);
        if (casterHp <= 0) return false;

        const units = simulationState?.entities || simulationState?.units || [];
        const castRange = mergedConfig?.castRange ?? 7;
        const castRangePx = resolveCastRangePx(castRange, EngineArena);
        const canDetectStealth = Boolean(
          mergedConfig?.canTargetStealth ||
          mergedConfig?.detectsStealth ||
          caster?.canDetectStealth ||
          options?.canTargetStealth
        );

        // 1. Primary Target Check if valid target parameter is provided
        if (target && isValidEnemyTarget(target, caster, canDetectStealth, engines) && checkSameLane(caster, target, EngineArena)) {
          const dist = computeDistance(caster, target, EngineArena);
          const targetRadius = resolveUnitRadius(target, EngineArena);
          if (dist <= castRangePx + targetRadius) {
            return true;
          }
        }

        // 2. Scan for any living enemy target in the same lane within range
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (isValidEnemyTarget(u, caster, canDetectStealth, engines) && checkSameLane(caster, u, EngineArena)) {
            const dist = computeDistance(caster, u, EngineArena);
            const targetRadius = resolveUnitRadius(u, EngineArena);
            if (dist <= castRangePx + targetRadius) {
              return true;
            }
          }
        }

        return false;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const globalScope = getGlobalScope();
        const engines = resolveEngines(simulationState, context);
        const {
          EngineArena,
          EngineUnit,
          EngineTargeting,
          EngineCombat,
          EngineProjectile,
          EngineVFX,
          EngineAudio
        } = engines;

        const isCasterActive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
          ? !EngineUnit.isUnitInactive(caster)
          : Boolean(caster && !caster.isDead);
        if (!isCasterActive) {
          return { success: false, reason: 'CASTER_DEAD' };
        }

        const units = simulationState?.entities || simulationState?.units || [];
        const castRange = mergedConfig?.castRange ?? 7;
        const castRangePx = resolveCastRangePx(castRange, EngineArena); // 7 grid units = 245px
        const canDetectStealth = Boolean(
          mergedConfig?.canTargetStealth ||
          mergedConfig?.detectsStealth ||
          caster?.canDetectStealth ||
          context?.canTargetStealth
        );

        if (!canDetectStealth && EngineTargeting && typeof EngineTargeting.clearStaleTargetReferences === 'function') {
          EngineTargeting.clearStaleTargetReferences(caster);
        }

        // 1. Primary Target Selection
        let primaryTarget = null;
        if (target && isValidEnemyTarget(target, caster, canDetectStealth, engines) && checkSameLane(caster, target, EngineArena)) {
          const dist = computeDistance(caster, target, EngineArena);
          const targetRadius = resolveUnitRadius(target, EngineArena);
          if (dist <= castRangePx + targetRadius) {
            primaryTarget = target;
          }
        }

        if (!primaryTarget) {
          let closestDist = Infinity;
          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (isValidEnemyTarget(u, caster, canDetectStealth, engines) && checkSameLane(caster, u, EngineArena)) {
              const dist = computeDistance(caster, u, EngineArena);
              const targetRadius = resolveUnitRadius(u, EngineArena);
              if (dist <= castRangePx + targetRadius && dist < closestDist) {
                closestDist = dist;
                primaryTarget = u;
              }
            }
          }
        }

        if (!primaryTarget) {
          return { success: false, reason: 'NO_TARGETS_IN_RANGE' };
        }

        // 2. Visual Ability Banner (Cast Start)
        if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, {
            text: 'CHAIN LIGHTNING',
            icon: '⚡',
            caster: caster,
            duration: 1.2
          });
        } else if (typeof context?.createBanner === 'function') {
          context.createBanner({
            text: 'CHAIN LIGHTNING',
            icon: '⚡',
            caster: caster,
            duration: 1.2
          });
        }

        // 3. Chain Progression State
        const casterX = caster.x ?? caster.position?.x ?? 500;
        const casterY = caster.y ?? caster.position?.y ?? 500;
        const maxBounces = 5;
        const maxBounceRadius = 250;
        const bounceSpeed = 1600;
        const baseAttack = caster.main_stats?.attack_damage ?? caster.attack_damage ?? 55;
        const baseDamage = baseAttack * 1.6;

        const visitedKeys = new Set();
        const hitUnitIds = [];

        // 4. Sequential Hop-by-Hop Projectile Arcs via EngineProjectile
        if (EngineProjectile && typeof EngineProjectile.spawnProjectile === 'function') {
          const launchBounceHop = function (fromPos, hopTarget, bounceIndex) {
            const bounceMultiplier = Math.max(0.5, 1.0 - bounceIndex * 0.12);
            const bounceDamage = baseDamage * bounceMultiplier;

            EngineProjectile.spawnProjectile(caster, hopTarget, {
              x: fromPos.x,
              y: fromPos.y,
              speed: bounceSpeed,
              radius: 8,
              damage: bounceDamage,
              color: '#b24d00',
              trailColor: '#ea8a04',
              particleColor: '#ffcb59',
              symbol: '⚡',
              hasRibbon: true,
              ribbonColor: '#ce7c08',
              ribbonWidth: 6,
              ribbonLength: 10,
              profile: 'homing',
              behavior: 'direct',
              team: EngineArena ? EngineArena.getNormalizedTeam(caster) : caster.team,
              lane: EngineArena ? EngineArena.getStandardizedLane(caster) : caster.lane,
              _hitUnitIds: hitUnitIds.slice(),
              onImpact: function (hitUnit, state) {
                const activeState = state || simulationState;

                let struckUnit = null;
                if (hitUnit && isValidEnemyTarget(hitUnit, caster, canDetectStealth, engines)) {
                  struckUnit = hitUnit;
                } else if (hopTarget && isValidEnemyTarget(hopTarget, caster, canDetectStealth, engines)) {
                  struckUnit = hopTarget;
                }

                if (!struckUnit) return;

                const impactPos = {
                  x: struckUnit.x ?? struckUnit.position?.x ?? 0,
                  y: struckUnit.y ?? struckUnit.position?.y ?? 0
                };

                const struckKey = resolveEntityKey(struckUnit, EngineUnit);
                if (!visitedKeys.has(struckKey)) {
                  visitedKeys.add(struckKey);
                  const struckId = (EngineUnit && typeof EngineUnit.getUnitId === 'function'
                    ? EngineUnit.getUnitId(struckUnit)
                    : (struckUnit.instanceId || struckUnit.id)) || struckUnit._projUid;
                  if (struckId && !hitUnitIds.includes(struckId)) {
                    hitUnitIds.push(struckId);
                  }

                  const impactMultiplier = Math.max(0.5, 1.0 - bounceIndex * 0.12);
                  const impactDamage = baseDamage * impactMultiplier;

                  if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                    EngineCombat.calculateAndApplyDamage(caster, struckUnit, {
                      baseDamageOverride: impactDamage,
                      isMagic: true,
                      isPhysical: false,
                      damageType: 'magic'
                    }, activeState);
                  }

                  // Visual Effect Layer 1: High-Voltage Lightning Beams
                  if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
                    EngineVFX.spawnBeam(activeState, {
                      type: 'lightning',
                      caster: caster,
                      target: struckUnit,
                      startX: fromPos.x,
                      startY: fromPos.y,
                      endX: impactPos.x,
                      endY: impactPos.y,
                      color: '#f35602',
                      width: 5,
                      alpha: 1.0,
                      jitter: true,
                      duration: 0.45
                    });
                  } else if (Array.isArray(activeState?.beams)) {
                    activeState.beams.push({
                      id: 'beam_' + Math.random().toString(36).substr(2, 9),
                      type: 'lightning',
                      caster: caster,
                      target: struckUnit,
                      active: true,
                      startX: fromPos.x,
                      startY: fromPos.y,
                      endX: impactPos.x,
                      endY: impactPos.y,
                      color: '#f35602',
                      width: 5,
                      jitter: true,
                      alpha: 1.0,
                      duration: 0.45,
                      life: 0.45,
                      maxDuration: 0.45,
                      fadeSpeed: 2.2
                    });
                  }

                  // Visual Effect Layer 2: Electrical Spark Particles (6 to 10 particles)
                  const particleCount = Math.floor(Math.random() * 5) + 6;
                  const colors = ['#ff6a00', '#ef8e07', '#ffda53'];
                  if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
                    for (let p = 0; p < particleCount; p++) {
                      const angle = Math.random() * Math.PI * 2;
                      const speed = Math.random() * 120 + 60;
                      const lifespan = 0.3 + Math.random() * 0.1;
                      EngineVFX.spawnParticle(activeState, {
                        type: 'impact_burst',
                        x: impactPos.x,
                        y: impactPos.y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        color: colors[p % colors.length],
                        radius: Math.random() * 2 + 2,
                        alpha: 1.0,
                        lifespan: lifespan
                      });
                    }
                  } else if (Array.isArray(activeState?.particles)) {
                    for (let p = 0; p < particleCount; p++) {
                      const angle = Math.random() * Math.PI * 2;
                      const speed = Math.random() * 120 + 60;
                      const lifespan = 0.3 + Math.random() * 0.1;
                      activeState.particles.push({
                        type: 'impact_burst',
                        x: impactPos.x,
                        y: impactPos.y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        color: colors[p % colors.length],
                        radius: Math.random() * 2 + 2,
                        alpha: 1.0,
                        lifespan: lifespan,
                        maxLife: lifespan,
                        life: lifespan,
                        elapsed: 0,
                        active: true
                      });
                    }
                  }

                  // Visual Effect Layer 3: Expanding Shockwave Rings
                  if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
                    EngineVFX.spawnShockwave(activeState, {
                      shape: 'circle',
                      x: impactPos.x,
                      y: impactPos.y,
                      radius: 6,
                      maxRadius: 36,
                      expandSpeed: 170,
                      color: '#fb4f00',
                      alpha: 0.85,
                      duration: 0.3,
                      fadeSpeed: 2.8
                    });
                  } else if (Array.isArray(activeState?.shockwaves)) {
                    activeState.shockwaves.push({
                      id: 'sw_' + Math.random().toString(36).substr(2, 9),
                      shape: 'circle',
                      x: impactPos.x,
                      y: impactPos.y,
                      radius: 6,
                      maxRadius: 36,
                      expandSpeed: 170,
                      color: '#fb4f00',
                      alpha: 0.85,
                      duration: 0.3,
                      life: 0.3,
                      maxDuration: 0.3,
                      fadeSpeed: 2.8,
                      elapsed: 0,
                      active: true
                    });
                  }

                  // Visual Effect Layer 4: Enhanced Telegraph Circles
                  if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
                    EngineVFX.createTelegraph(activeState, {
                      shape: 'circle',
                      x: impactPos.x,
                      y: impactPos.y,
                      radius: 35,
                      duration: 0.35,
                      color: 'rgba(248, 74, 0, 0.6)',
                      strokeColor: '#ff9100',
                      caster: caster,
                      target: struckUnit
                    });
                  } else if (typeof context?.createTelegraph === 'function') {
                    context.createTelegraph({
                      shape: 'circle',
                      x: impactPos.x,
                      y: impactPos.y,
                      radius: 35,
                      duration: 0.35,
                      color: 'rgba(248, 74, 0, 0.6)',
                      strokeColor: '#ff9100',
                      caster: caster,
                      target: struckUnit
                    });
                  }

                  // Spatial SFX on hit target position during chaining
                  if (EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
                    EngineAudio.playSpatialSFX('lightning_strike', impactPos.x, 0.7);
                  }
                }

                // Advance the chain to the nearest unvisited living enemy in the same lane
                if (bounceIndex + 1 < maxBounces) {
                  let nearestNext = null;

                  if (!canDetectStealth && EngineTargeting && typeof EngineTargeting.findClosestEnemyInLane === 'function') {
                    const candidate = EngineTargeting.findClosestEnemyInLane(activeState, {
                      x: impactPos.x,
                      y: impactPos.y,
                      team: EngineArena ? EngineArena.getNormalizedTeam(caster) : caster.team,
                      lane: EngineArena ? EngineArena.getStandardizedLane(caster) : caster.lane,
                      _hitUnitIds: hitUnitIds
                    }, visitedKeys);

                    if (
                      candidate &&
                      isValidEnemyTarget(candidate, caster, canDetectStealth, engines) &&
                      !visitedKeys.has(resolveEntityKey(candidate, EngineUnit)) &&
                      computeDistance(impactPos, candidate, EngineArena) <= maxBounceRadius
                    ) {
                      nearestNext = candidate;
                    }
                  } else {
                    const currentUnits = activeState?.entities || activeState?.units || [];
                    let minBounceDist = Infinity;

                    for (let i = 0; i < currentUnits.length; i++) {
                      const u = currentUnits[i];
                      if (!isValidEnemyTarget(u, caster, canDetectStealth, engines)) continue;
                      if (!checkSameLane(caster, u, EngineArena)) continue;
                      if (visitedKeys.has(resolveEntityKey(u, EngineUnit))) continue;

                      const dist = computeDistance(impactPos, u, EngineArena);
                      if (dist <= maxBounceRadius && dist < minBounceDist) {
                        minBounceDist = dist;
                        nearestNext = u;
                      }
                    }
                  }

                  if (nearestNext) {
                    launchBounceHop(impactPos, nearestNext, bounceIndex + 1);
                  }
                }
              }
            }, simulationState);
          };

          launchBounceHop({ x: casterX, y: casterY }, primaryTarget, 0);
          return { success: true, target: primaryTarget };
        }

        // 5. Synchronous Fallback Path if EngineProjectile is Unavailable
        const chain = [primaryTarget];
        visitedKeys.add(resolveEntityKey(primaryTarget, EngineUnit));

        let currentTarget = primaryTarget;
        while (chain.length < maxBounces) {
          let nearestNext = null;
          let minBounceDist = Infinity;

          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (!isValidEnemyTarget(u, caster, canDetectStealth, engines)) continue;
            if (!checkSameLane(caster, u, EngineArena)) continue;
            if (visitedKeys.has(resolveEntityKey(u, EngineUnit))) continue;

            const dist = computeDistance(currentTarget, u, EngineArena);
            if (dist <= maxBounceRadius && dist < minBounceDist) {
              minBounceDist = dist;
              nearestNext = u;
            }
          }

          if (nearestNext) {
            visitedKeys.add(resolveEntityKey(nearestNext, EngineUnit));
            chain.push(nearestNext);
            currentTarget = nearestNext;
          } else {
            break;
          }
        }

        let currentFrom = {
          x: casterX,
          y: casterY
        };
        const isHeadless = Boolean(simulationState?.isHeadless || context?.isHeadless || globalScope?.isHeadless);

        for (let index = 0; index < chain.length; index++) {
          const enemyTarget = chain[index];
          const targetPos = {
            x: enemyTarget.x ?? enemyTarget.position?.x ?? 0,
            y: enemyTarget.y ?? enemyTarget.position?.y ?? 0
          };

          const bounceMultiplier = Math.max(0.5, 1.0 - index * 0.12);
          const bounceDamage = baseDamage * bounceMultiplier;

          if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
            EngineCombat.calculateAndApplyDamage(caster, enemyTarget, {
              baseDamageOverride: bounceDamage,
              isMagic: true,
              isPhysical: false,
              damageType: 'magic'
            }, simulationState);
          }

          if (!isHeadless) {
            if (EngineVFX && typeof EngineVFX.spawnBeam === 'function') {
              EngineVFX.spawnBeam(simulationState, {
                type: 'lightning',
                caster: caster,
                target: enemyTarget,
                startX: currentFrom.x,
                startY: currentFrom.y,
                endX: targetPos.x,
                endY: targetPos.y,
                color: '#f66d3b',
                width: 5,
                alpha: 1.0,
                jitter: true,
                duration: 0.45
              });
            } else if (Array.isArray(simulationState?.beams)) {
              simulationState.beams.push({
                id: 'beam_' + Math.random().toString(36).substr(2, 9),
                type: 'lightning',
                caster: caster,
                target: enemyTarget,
                active: true,
                startX: currentFrom.x,
                startY: currentFrom.y,
                endX: targetPos.x,
                endY: targetPos.y,
                color: '#f66d3b',
                width: 5,
                jitter: true,
                alpha: 1.0,
                duration: 0.45,
                life: 0.45,
                maxDuration: 0.45,
                fadeSpeed: 2.2
              });
            }

            const particleCount = Math.floor(Math.random() * 5) + 6;
            const colors = ['#fa4f00', '#dc9a00', '#ffff01'];
            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              for (let p = 0; p < particleCount; p++) {
                const angle = Math.random() * Math.PI * 2;
                const speed = Math.random() * 120 + 60;
                const lifespan = 0.3 + Math.random() * 0.1;
                EngineVFX.spawnParticle(simulationState, {
                  type: 'impact_burst',
                  x: targetPos.x,
                  y: targetPos.y,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed,
                  color: colors[p % colors.length],
                  radius: Math.random() * 2 + 2,
                  alpha: 1.0,
                  lifespan: lifespan
                });
              }
            } else if (Array.isArray(simulationState?.particles)) {
              for (let p = 0; p < particleCount; p++) {
                const angle = Math.random() * Math.PI * 2;
                const speed = Math.random() * 120 + 60;
                const lifespan = 0.3 + Math.random() * 0.1;
                simulationState.particles.push({
                  type: 'impact_burst',
                  x: targetPos.x,
                  y: targetPos.y,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed,
                  color: colors[p % colors.length],
                  radius: Math.random() * 2 + 2,
                  alpha: 1.0,
                  lifespan: lifespan,
                  maxLife: lifespan,
                  life: lifespan,
                  elapsed: 0,
                  active: true
                });
              }
            }

            if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
              EngineVFX.spawnShockwave(simulationState, {
                shape: 'circle',
                x: targetPos.x,
                y: targetPos.y,
                radius: 6,
                maxRadius: 36,
                expandSpeed: 170,
                color: '#f69f3b',
                alpha: 0.85,
                duration: 0.3,
                fadeSpeed: 2.8
              });
            } else if (Array.isArray(simulationState?.shockwaves)) {
              simulationState.shockwaves.push({
                id: 'sw_' + Math.random().toString(36).substr(2, 9),
                shape: 'circle',
                x: targetPos.x,
                y: targetPos.y,
                radius: 6,
                maxRadius: 36,
                expandSpeed: 170,
                color: '#f69f3b',
                alpha: 0.85,
                duration: 0.3,
                life: 0.3,
                maxDuration: 0.3,
                fadeSpeed: 2.8,
                elapsed: 0,
                active: true
              });
            }

            if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
              EngineVFX.createTelegraph(simulationState, {
                shape: 'circle',
                x: targetPos.x,
                y: targetPos.y,
                radius: 35,
                duration: 0.35,
                color: 'rgba(235, 100, 3, 0.6)',
                strokeColor: '#ffc30e',
                caster: caster,
                target: enemyTarget
              });
            } else if (typeof context?.createTelegraph === 'function') {
              context.createTelegraph({
                shape: 'circle',
                x: targetPos.x,
                y: targetPos.y,
                radius: 35,
                duration: 0.35,
                color: 'rgba(235, 100, 3, 0.6)',
                strokeColor: '#ffc30e',
                caster: caster,
                target: enemyTarget
              });
            }

            if (EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
              EngineAudio.playSpatialSFX('lightning_strike', targetPos.x, 0.7);
            }
          }

          currentFrom = targetPos;
        }

        return { success: true, target: primaryTarget };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '019',
    name: 'Evoker',
    icon: '⚡',
    role: 'artillery',
    description: "Pair behind tanks to bounce Chain Lightning across up to 5 foes, melting swarms, clones & shields. Weak vs divers, snipers, auras & stealth.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 280,
      health_current: 280,
      attack_damage: 55,
      attack_speed: 1.0,
      attack_range: 6,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 75,
      defense: 8
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 480,
      radius: 6,
      color: '#ea4701',
      trailColor: '#fd8f00',
      particleColor: '#fbc251',
      symbol: '⚡',
      soundEffect: 'lightning_strike',
      profile: 'linear',
      behavior: 'direct'
    },

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS AND FUNCTIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));