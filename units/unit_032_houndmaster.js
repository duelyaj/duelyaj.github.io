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
    globalScope.Unit_032_Houndmaster = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return null;
  }

  function resolveSubsystem(name, context, simulationState) {
    const scope = getGlobalScope();
    return (context && context[name]) ||
           (context && context.engines && context.engines[name]) ||
           (simulationState && simulationState.engines && simulationState.engines[name]) ||
           (simulationState && simulationState[name]) ||
           (scope && scope[name]) ||
           null;
  }

  function unwrapEntity(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  function isEntityAlive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return false;
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return !EngineUnit.isUnitInactive(unit);
    }
    const unwrapped = unwrapEntity(unit, null) || unit;
    if (unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) return false;
    if (unwrapped.isDead || unwrapped.despawned || unwrapped.breached || unwrapped.hasReachedZone) return false;
    const curHp = unwrapped.main_stats?.health_current ??
                  unwrapped.health_current ??
                  unit.main_stats?.health_current ??
                  unit.health_current ??
                  0;
    return Number.isFinite(curHp) && curHp > 0;
  }

  function resolveArenaBounds(simulationState, EngineArena) {
    const defaultWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
    const defaultHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
    const width = (simulationState && (
      simulationState.arenaWidth ||
      simulationState.arena_width ||
      (simulationState.arenaConfig && simulationState.arenaConfig.width) ||
      (simulationState.arena && simulationState.arena.width)
    )) || defaultWidth;
    const height = (simulationState && (
      simulationState.arenaHeight ||
      simulationState.arena_height ||
      (simulationState.arenaConfig && simulationState.arenaConfig.height) ||
      (simulationState.arena && simulationState.arena.height)
    )) || defaultHeight;
    return { width, height };
  }

  function resolveOppositeLaneSlots(casterTeam, oppositeStdLane, arenaWidth, arenaHeight, EngineArena) {
    const isLeft = oppositeStdLane === 'left';
    const slotPrefix = isLeft ? 'Left' : 'Right';
    const laneLabel = isLeft ? 'Left Lane' : 'Right Lane';
    const fallbackX = isLeft ? arenaWidth * 0.25 : arenaWidth * 0.75;
    const isEnemy = casterTeam === 'enemy';
    const fallbackFrontY = isEnemy ? arenaHeight * 0.40 : arenaHeight * 0.60;
    const fallbackBackY = isEnemy ? arenaHeight * 0.20 : arenaHeight * 0.80;

    let frontCoords = null;
    let backCoords = null;

    if (EngineArena && typeof EngineArena.getSlotCoordinates === 'function') {
      frontCoords = EngineArena.getSlotCoordinates(casterTeam, slotPrefix + '-Front');
      backCoords = EngineArena.getSlotCoordinates(casterTeam, slotPrefix + '-Back');
    }

    return [
      {
        slotName: slotPrefix + '-Front',
        x: (frontCoords && Number.isFinite(frontCoords.x)) ? frontCoords.x : fallbackX,
        y: (frontCoords && Number.isFinite(frontCoords.y)) ? frontCoords.y : fallbackFrontY,
        lane: (frontCoords && frontCoords.lane) || laneLabel
      },
      {
        slotName: slotPrefix + '-Back',
        x: (backCoords && Number.isFinite(backCoords.x)) ? backCoords.x : fallbackX,
        y: (backCoords && Number.isFinite(backCoords.y)) ? backCoords.y : fallbackBackY,
        lane: (backCoords && backCoords.lane) || laneLabel
      }
    ];
  }

  function hasCircleCollision(x, y, radius, occupiedCircles, EnginePhysics) {
    for (let i = 0; i < occupiedCircles.length; i++) {
      const occ = occupiedCircles[i];
      if (EnginePhysics && typeof EnginePhysics.checkCircleOverlap === 'function') {
        if (EnginePhysics.checkCircleOverlap(x, y, radius, occ.x, occ.y, occ.radius)) {
          return true;
        }
      } else {
        const minSep = Math.max(0, radius) + Math.max(0, occ.radius);
        if (Math.hypot(x - occ.x, y - occ.y) <= minSep) {
          return true;
        }
      }
    }
    return false;
  }

  function computeCollisionFreeWolfPositions(
    packCount,
    casterTeam,
    oppositeStdLane,
    oppositeLaneLabel,
    effectiveWolfRadius,
    laneOccupants,
    arenaWidth,
    arenaHeight,
    EngineArena,
    EnginePhysics
  ) {
    const slots = resolveOppositeLaneSlots(casterTeam, oppositeStdLane, arenaWidth, arenaHeight, EngineArena);
    const slotCheckBuffer = 22;

    // 1. Identify which canonical deployed slots on the opposite lane are empty
    const emptySlots = [];
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      let isOccupied = false;
      for (let u = 0; u < laneOccupants.length; u++) {
        const occ = laneOccupants[u];
        const dist = (EngineArena && typeof EngineArena.getDistance === 'function')
          ? EngineArena.getDistance(slot.x, slot.y, occ.x, occ.y)
          : Math.hypot(slot.x - occ.x, slot.y - occ.y);
        if (dist < occ.radius + effectiveWolfRadius + slotCheckBuffer) {
          isOccupied = true;
          break;
        }
      }
      if (!isOccupied) {
        emptySlots.push(slot);
      }
    }

    // Build ordered candidate anchor points prioritizing empty deployed slots first
    const midX = arenaWidth * 0.5;
    const laneMinX = oppositeStdLane === 'left' ? 0 : midX;
    const laneMaxX = oppositeStdLane === 'left' ? midX : arenaWidth;
    const frontSlot = slots[0];
    const backSlot = slots[1];
    const midDeployY = (frontSlot.y + backSlot.y) * 0.5;

    const candidateAnchors = [];
    for (let i = 0; i < emptySlots.length; i++) {
      candidateAnchors.push({ x: emptySlots[i].x, y: emptySlots[i].y });
    }
    // Fallback deployment anchors in the opposite lane if both Front and Back slots are occupied
    const fallbackOffsetsX = [-115, 115, -75, 75, 0];
    const fallbackRowsY = [backSlot.y, midDeployY, frontSlot.y];
    for (let r = 0; r < fallbackRowsY.length; r++) {
      for (let ox = 0; ox < fallbackOffsetsX.length; ox++) {
        const rawX = frontSlot.x + fallbackOffsetsX[ox];
        const rawY = fallbackRowsY[r];
        const clamped = (EngineArena && typeof EngineArena.clampToLane === 'function')
          ? EngineArena.clampToLane(rawX, rawY, effectiveWolfRadius, oppositeLaneLabel, arenaWidth, arenaHeight)
          : {
              x: Math.max(laneMinX + effectiveWolfRadius, Math.min(laneMaxX - effectiveWolfRadius, rawX)),
              y: Math.max(effectiveWolfRadius, Math.min(arenaHeight - effectiveWolfRadius, rawY))
            };
        candidateAnchors.push(clamped);
      }
    }

    // Pick the anchor with maximum clearance from all living units on the opposite lane
    let bestAnchor = candidateAnchors[0] || { x: backSlot.x, y: backSlot.y };
    if (emptySlots.length === 0 && laneOccupants.length > 0) {
      let bestMinClearance = -Infinity;
      for (let a = 0; a < candidateAnchors.length; a++) {
        const cand = candidateAnchors[a];
        let minClearance = Infinity;
        for (let u = 0; u < laneOccupants.length; u++) {
          const occ = laneOccupants[u];
          const d = Math.hypot(cand.x - occ.x, cand.y - occ.y) - (occ.radius + effectiveWolfRadius);
          if (d < minClearance) minClearance = d;
        }
        if (minClearance > bestMinClearance) {
          bestMinClearance = minClearance;
          bestAnchor = cand;
        }
      }
    }

    // 2. Arrange the 5 melee wolves in a compact staggered pack formation centered on the empty deployed position
    const ySign = casterTeam === 'enemy' ? 1 : -1;
    const packOffsets = [
      { dx: 0, dy: 26 * ySign },
      { dx: -52, dy: 0 },
      { dx: 52, dy: 0 },
      { dx: -104, dy: -26 * ySign },
      { dx: 104, dy: -26 * ySign }
    ];

    const unitSafetyPad = 10;
    const wolfSafetyPad = 5;
    const unitCollisionZones = laneOccupants.map(function (occ) {
      return {
        x: occ.x,
        y: occ.y,
        radius: occ.radius + unitSafetyPad
      };
    });
    const placedWolfZones = [];
    const spawnPoints = [];

    for (let i = 0; i < packCount; i++) {
      const offset = packOffsets[i] || {
        dx: Math.cos((Math.PI * 2 * i) / packCount) * 60,
        dy: Math.sin((Math.PI * 2 * i) / packCount) * 60
      };

      const targetRawX = bestAnchor.x + offset.dx;
      const targetRawY = bestAnchor.y + offset.dy;
      let chosen = (EngineArena && typeof EngineArena.clampToLane === 'function')
        ? EngineArena.clampToLane(targetRawX, targetRawY, effectiveWolfRadius, oppositeLaneLabel, arenaWidth, arenaHeight)
        : {
            x: Math.max(laneMinX + effectiveWolfRadius, Math.min(laneMaxX - effectiveWolfRadius, targetRawX)),
            y: Math.max(effectiveWolfRadius, Math.min(arenaHeight - effectiveWolfRadius, targetRawY))
          };

      const collidesWithUnit = hasCircleCollision(chosen.x, chosen.y, effectiveWolfRadius, unitCollisionZones, EnginePhysics);
      const collidesWithWolf = hasCircleCollision(chosen.x, chosen.y, effectiveWolfRadius + wolfSafetyPad, placedWolfZones, EnginePhysics);

      if (collidesWithUnit || collidesWithWolf) {
        // Deterministic radial ring search around the empty deployed anchor within lane bounds
        let resolved = false;
        const ringRadii = [36, 56, 76, 96, 120, 145, 175, 205];
        const angleSteps = 16;

        for (let rIdx = 0; rIdx < ringRadii.length && !resolved; rIdx++) {
          const ringR = ringRadii[rIdx];
          for (let aIdx = 0; aIdx < angleSteps; aIdx++) {
            const theta = (Math.PI * 2 * aIdx) / angleSteps;
            const probeX = bestAnchor.x + Math.cos(theta) * ringR;
            const probeY = bestAnchor.y + Math.sin(theta) * ringR;
            const clampedProbe = (EngineArena && typeof EngineArena.clampToLane === 'function')
              ? EngineArena.clampToLane(probeX, probeY, effectiveWolfRadius, oppositeLaneLabel, arenaWidth, arenaHeight)
              : {
                  x: Math.max(laneMinX + effectiveWolfRadius, Math.min(laneMaxX - effectiveWolfRadius, probeX)),
                  y: Math.max(effectiveWolfRadius, Math.min(arenaHeight - effectiveWolfRadius, probeY))
                };

            const hitUnit = hasCircleCollision(clampedProbe.x, clampedProbe.y, effectiveWolfRadius, unitCollisionZones, EnginePhysics);
            const hitWolf = hasCircleCollision(clampedProbe.x, clampedProbe.y, effectiveWolfRadius + wolfSafetyPad, placedWolfZones, EnginePhysics);

            if (!hitUnit && !hitWolf) {
              chosen = clampedProbe;
              resolved = true;
              break;
            }
          }
        }
      }

      placedWolfZones.push({
        x: chosen.x,
        y: chosen.y,
        radius: effectiveWolfRadius
      });
      spawnPoints.push(chosen);
    }

    return {
      anchor: bestAnchor,
      spawnPoints: spawnPoints
    };
  }

  const abilityData = {
    unleash_the_pack: {
      id: 'unleash_the_pack',
      type: 'active',
      targetType: 'self',
      ability_name: 'Unleash the Pack',
      ability_description: 'Once per battle, summon 5 permanent melee 🐺 Pack Wolf units on the opposite lane at the empty deployed position (they never expire on a timer and only die if killed) to prevent collision bugs on the deployed unit in that lane.',
      cooldown: 8.0,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: false,
      soundEffect: 'confirm',
      volume: 0.85,

      summonParams: {
        minionType: 'pack_wolf',
        name: 'Pack Wolf',
        icon: '🐺',
        role: 'bruiser',
        maxMinions: 5,
        minionCapBehavior: 'REPLACE_OLDEST',
        tetherMode: 'LANE_MARCH',
        deathCascadeBehavior: 'DESPAWN',
        hpScalingRatio: 0.25,
        atkScalingRatio: 0.35,
        lifespan: null
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        const casterUnit = unwrapEntity(caster, EngineUnit) || caster;
        if (
          caster._unleashThePackCast ||
          casterUnit._unleashThePackCast ||
          caster.abilityState?.unleash_the_pack?.hasCast ||
          casterUnit.abilityState?.unleash_the_pack?.hasCast
        ) {
          return { canCast: false, reason: 'ALREADY_CAST' };
        }
        return isEntityAlive(casterUnit, EngineUnit);
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        if (!caster) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        const cfg = mergedConfig || {};
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
        const EngineArena = resolveSubsystem('EngineArena', context, simulationState);
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EnginePhysics = resolveSubsystem('EnginePhysics', context, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

        const casterUnit = unwrapEntity(caster, EngineUnit) || caster;
        if (!casterUnit) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        if (
          caster._unleashThePackCast ||
          casterUnit._unleashThePackCast ||
          caster.abilityState?.unleash_the_pack?.hasCast ||
          casterUnit.abilityState?.unleash_the_pack?.hasCast
        ) {
          return {
            success: false,
            reason: 'ALREADY_CAST',
            minionsSpawned: 0
          };
        }

        if (!isEntityAlive(casterUnit, EngineUnit)) {
          return {
            success: false,
            minionsSpawned: 0
          };
        }

        const bounds = resolveArenaBounds(simulationState, EngineArena);
        const arenaWidth = bounds.width;
        const arenaHeight = bounds.height;

        const casterTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
          ? EngineArena.getNormalizedTeam(casterUnit)
          : (String(casterUnit.team || casterUnit.side || 'user').toLowerCase() === 'enemy' ? 'enemy' : 'user');

        const casterStdLane = (EngineArena && typeof EngineArena.getStandardizedLane === 'function')
          ? EngineArena.getStandardizedLane(casterUnit, arenaWidth)
          : ((typeof casterUnit.x === 'number' && casterUnit.x < arenaWidth * 0.5) ? 'left' : 'right');

        const oppositeStdLane = casterStdLane === 'left' ? 'right' : 'left';
        const oppositeLaneLabel = oppositeStdLane === 'left' ? 'Left Lane' : 'Right Lane';

        // Collect all living units currently positioned in the opposite lane
        const entitiesList = (simulationState && (simulationState.entities || simulationState.units)) || [];
        const laneOccupants = [];

        for (let i = 0; i < entitiesList.length; i++) {
          const rawEntity = entitiesList[i];
          const unit = unwrapEntity(rawEntity, EngineUnit) || rawEntity;
          if (!unit || !isEntityAlive(unit, EngineUnit)) continue;

          const inOppositeLane = (EngineArena && typeof EngineArena.isSameLane === 'function')
            ? EngineArena.isSameLane(oppositeLaneLabel, unit)
            : (((typeof unit.x === 'number' && unit.x < arenaWidth * 0.5) ? 'left' : 'right') === oppositeStdLane);

          if (!inOppositeLane) continue;

          const ux = typeof unit.x === 'number' ? unit.x : (rawEntity.x ?? 0);
          const uy = typeof unit.y === 'number' ? unit.y : (rawEntity.y ?? 0);
          const uRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
            ? EngineArena.getUnitRadius(unit, 55)
            : ((unit.model_config?.radius ?? unit.radius ?? 55) * (unit.model_config?.scale ?? unit.scale ?? 1.0));

          laneOccupants.push({
            unit: unit,
            x: ux,
            y: uy,
            radius: uRadius
          });
        }

        // EngineSummon.spawnMinion applies a 1.15x scale multiplier
        const baseWolfRadius = 18;
        const wolfScale = 1.0;
        const effectiveWolfRadius = Math.ceil(baseWolfRadius * wolfScale * 1.15);
        const packCount = 5;

        const placement = computeCollisionFreeWolfPositions(
          packCount,
          casterTeam,
          oppositeStdLane,
          oppositeLaneLabel,
          effectiveWolfRadius,
          laneOccupants,
          arenaWidth,
          arenaHeight,
          EngineArena,
          EnginePhysics
        );

        // Visual Banner Announcement
        const bannerParams = {
          text: 'UNLEASH THE PACK',
          icon: '🐺',
          caster: casterUnit,
          duration: 1.2
        };
        if (typeof context?.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        // Visual Summon Telegraph at the Empty Deployed Position on the Opposite Lane
        const telegraphParams = {
          shape: 'circle',
          x: placement.anchor.x,
          y: placement.anchor.y,
          radius: 95,
          duration: 0.75,
          color: 'rgba(245, 158, 11, 0.30)',
          strokeColor: '#f59e0b',
          icon: '🐺',
          caster: casterUnit
        };
        if (typeof context?.createTelegraph === 'function') {
          context.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        const resolvedMaxMinions = cfg.summonParams?.maxMinions ?? cfg.maxMinions ?? 5;
        const resolvedHpScalingRatio = cfg.summonParams?.hpScalingRatio ?? cfg.hpScalingRatio ?? 0.25;
        const resolvedAtkScalingRatio = cfg.summonParams?.atkScalingRatio ?? cfg.atkScalingRatio ?? 0.35;
        const rawLifespan = (cfg.summonParams && cfg.summonParams.lifespan !== undefined)
          ? cfg.summonParams.lifespan
          : (cfg.lifespan !== undefined ? cfg.lifespan : null);
        const resolvedLifespan = rawLifespan;
        const wolfFacingAngle = casterTeam === 'enemy' ? Math.PI / 2 : -Math.PI / 2;

        let spawnedCount = 0;

        if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
          for (let i = 0; i < placement.spawnPoints.length; i++) {
            const pt = placement.spawnPoints[i];
            const wolfSpec = {
              minionType: 'pack_wolf',
              id: 'pack_wolf',
              name: 'Pack Wolf',
              icon: '🐺',
              role: 'bruiser',
              radius: baseWolfRadius,
              scale: wolfScale,
              targetX: pt.x,
              targetY: pt.y,
              lane: oppositeLaneLabel,
              team: casterTeam,
              health_max: 75,
              health_current: 75,
              attack_damage: 14,
              attack_speed: 1.35,
              attack_range: 1,
              attack_target_count: 1,
              attack_target_allowed: 'anything',
              movespeed: 125,
              defense: 4,
              maxMinions: resolvedMaxMinions,
              minionCapBehavior: 'REPLACE_OLDEST',
              tetherMode: 'LANE_MARCH',
              deathCascadeBehavior: 'DESPAWN',
              hpScalingRatio: resolvedHpScalingRatio,
              atkScalingRatio: resolvedAtkScalingRatio,
              lifespan: resolvedLifespan
            };

            const wolf = EngineSummon.spawnMinion(simulationState, casterUnit, wolfSpec);
            if (wolf) {
              // Enforce unlimited Pack Wolf duration so it only dies if killed
              wolf.lifespan = null;
              wolf.maxLifespan = null;

              // Ensure opposite-lane assignment & exact collision-free coordinates stay synchronized
              wolf.lane = oppositeLaneLabel;
              wolf.x = pt.x;
              wolf.y = pt.y;
              wolf.facingAngle = wolfFacingAngle;
              if (wolf.position && typeof wolf.position === 'object') {
                wolf.position.x = pt.x;
                wolf.position.y = pt.y;
              }
              if (wolf.unit && typeof wolf.unit === 'object') {
                wolf.unit.lifespan = null;
                wolf.unit.maxLifespan = null;
                wolf.unit.lane = oppositeLaneLabel;
                wolf.unit.x = pt.x;
                wolf.unit.y = pt.y;
                wolf.unit.facingAngle = wolfFacingAngle;
              }
              if (EngineArena && typeof EngineArena.clampToLane === 'function') {
                EngineArena.clampToLane(wolf, arenaWidth, arenaHeight);
              }
              spawnedCount++;
            }
          }
        }

        if (spawnedCount > 0) {
          caster._unleashThePackCast = true;
          casterUnit._unleashThePackCast = true;
          if (caster.abilityState && caster.abilityState.unleash_the_pack) {
            caster.abilityState.unleash_the_pack.hasCast = true;
          }
          if (casterUnit.abilityState && casterUnit.abilityState.unleash_the_pack) {
            casterUnit.abilityState.unleash_the_pack.hasCast = true;
          }
        }

        return {
          success: spawnedCount > 0,
          minionsSpawned: spawnedCount,
          targetLane: oppositeLaneLabel,
          anchorPosition: { x: placement.anchor.x, y: placement.anchor.y }
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '032',
    name: 'Houndmaster',
    icon: '🐺',
    role: 'summoner',
    description: 'Once per battle, summons 5 permanent melee Pack Wolves (25% of HP & 35% of Attack Damage) into the opposite lane at an open deployment slot.',
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High Stats: attack_speed
    // Low Stats: attack_damage, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 340,
      health_current: 340,
      attack_damage: 16,           // Low basic attack damage (16)
      attack_speed: 1.45,          // High basic attack speed (1.45 attacks/sec)
      attack_range: 1,             // Low attack range (melee: 1 grid unit)
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 85,
      defense: 12
    },

    // -------------------------------------------------------------------------
    // 5. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Null for melee basic attacks (attack_range: 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 6. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));