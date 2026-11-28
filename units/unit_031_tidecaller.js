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
    globalScope.Unit_031_Tidecaller = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const ENGINE_SUBSYSTEM_KEYS = [
    'EngineUnit',
    'EngineArena',
    'EngineTargeting',
    'EngineCombat',
    'EngineStatus',
    'EngineHazards',
    'EngineMovement',
    'EngineVFX'
  ];

  // Helper: Resolve global scope safely for optional engine subsystem delegation
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Centralized engine subsystem resolver across context, simulationState, and global scope
  function resolveEngines(context, simulationState) {
    const ctx = (context && typeof context === 'object') ? context : {};
    const ctxEngines = (ctx.engines && typeof ctx.engines === 'object') ? ctx.engines : {};
    const state = (simulationState && typeof simulationState === 'object') ? simulationState : {};
    const stateEngines = (state.engines && typeof state.engines === 'object') ? state.engines : {};
    const globalScope = getGlobalScope();

    const resolved = {};
    for (let i = 0; i < ENGINE_SUBSYSTEM_KEYS.length; i++) {
      const name = ENGINE_SUBSYSTEM_KEYS[i];
      resolved[name] =
        ctx[name] ||
        ctxEngines[name] ||
        stateEngines[name] ||
        state[name] ||
        (globalScope && globalScope[name]) ||
        null;
    }
    return resolved;
  }

  // Helper: Unwrap polymorphic { unit, position/slot } deployment wrappers via EngineUnit
  function unwrapUnitEntity(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.unwrapUnit === 'function') {
      return EngineUnit.unwrapUnit(obj);
    }
    if (obj && typeof obj === 'object' && obj.unit && typeof obj.unit === 'object' && !Array.isArray(obj.unit)) {
      return obj.unit;
    }
    return obj;
  }

  // Helper: Resolve canonical unit identifier via EngineUnit
  function resolveUnitId(obj, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.getUnitId === 'function') {
      return EngineUnit.getUnitId(obj);
    }
    if (obj === null || obj === undefined) return null;
    if (typeof obj === 'string' || typeof obj === 'number') return obj;
    if (typeof obj === 'object') {
      if (obj.instanceId !== undefined && obj.instanceId !== null) return obj.instanceId;
      if (obj.id !== undefined && obj.id !== null) return obj.id;
      if (obj.unit && typeof obj.unit === 'object') {
        if (obj.unit.instanceId !== undefined && obj.unit.instanceId !== null) return obj.unit.instanceId;
        if (obj.unit.id !== undefined && obj.unit.id !== null) return obj.unit.id;
      }
    }
    return null;
  }

  // Helper: Compare two unit references or wrappers for entity identity
  function isSameEntity(a, b, EngineUnit) {
    if (!a || !b) return false;
    const unwrappedA = unwrapUnitEntity(a, EngineUnit);
    const unwrappedB = unwrapUnitEntity(b, EngineUnit);
    if (a === b || unwrappedA === unwrappedB || a === unwrappedB || unwrappedA === b) {
      return true;
    }

    const idA = resolveUnitId(a, EngineUnit);
    const idB = resolveUnitId(b, EngineUnit);
    if (idA !== null && idB !== null && idA === idB) {
      const instA = (unwrappedA && unwrappedA.instanceId) || (a && a.instanceId);
      const instB = (unwrappedB && unwrappedB.instanceId) || (b && b.instanceId);
      if (instA || instB) {
        return instA === instB;
      }
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is dead, despawned, breached, or inactive via EngineUnit
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return EngineUnit.isUnitInactive(unit);
    }
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return !EngineUnit.isUnitAlive(unit);
    }

    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return true;
    if (
      unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true ||
      u.isDead === true || u.despawned === true || u.breached === true || u.hasReachedZone === true
    ) {
      return true;
    }
    if (u.main_stats && typeof u.main_stats.health_current === 'number' && u.main_stats.health_current <= 0) {
      return true;
    }
    if (typeof u.health_current === 'number' && u.health_current <= 0) {
      return true;
    }
    return false;
  }

  // Helper: Determine whether a unit is currently alive and active via EngineUnit
  function isUnitAlive(unit, EngineUnit) {
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      return EngineUnit.isUnitAlive(unit);
    }
    return !isUnitInactive(unit, EngineUnit);
  }

  // Helper: Fallback team normalization when EngineArena is unavailable
  function getFallbackNormalizedTeam(unit, EngineUnit) {
    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return '';
    const raw = (u.team !== undefined && u.team !== null && String(u.team).trim() !== '')
      ? u.team
      : ((u.side !== undefined && u.side !== null) ? u.side : '');
    const str = String(raw).trim().toLowerCase();
    if (str === 'user' || str === 'player') return 'user';
    if (str === 'enemy' || str === 'ai') return 'enemy';
    return str;
  }

  // Helper: Verify unit is an opposing enemy relative to caster via EngineArena
  function isOpposingUnit(caster, unit, EngineArena, EngineUnit) {
    if (!caster || !unit || typeof unit !== 'object') return false;
    if (isSameEntity(caster, unit, EngineUnit)) return false;

    if (
      EngineArena &&
      typeof EngineArena.getNormalizedTeam === 'function' &&
      typeof EngineArena.isSameTeam === 'function'
    ) {
      const casterTeam = EngineArena.getNormalizedTeam(caster);
      const unitTeam = EngineArena.getNormalizedTeam(unit);
      if (!casterTeam || !unitTeam) return false;
      return !EngineArena.isSameTeam(caster, unit);
    }

    const casterTeam = getFallbackNormalizedTeam(caster, EngineUnit);
    const unitTeam = getFallbackNormalizedTeam(unit, EngineUnit);
    if (!casterTeam || !unitTeam) return false;
    return casterTeam !== unitTeam;
  }

  // Helper: Resolve standardized lane ('left' | 'right') via EngineArena
  function resolveStandardizedLane(unit, arenaWidth, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.getStandardizedLane === 'function') {
      return EngineArena.getStandardizedLane(unit, arenaWidth);
    }
    const u = unwrapUnitEntity(unit, EngineUnit);
    const rawLane = (u && u.lane !== undefined) ? u.lane : (unit && unit.lane !== undefined ? unit.lane : '');
    const str = String(rawLane || '').toLowerCase().trim();
    if (str.indexOf('left') !== -1 || str === '1') return 'left';
    if (str.indexOf('right') !== -1 || str === '2') return 'right';
    const x = (u && typeof u.x === 'number') ? u.x : (unit && typeof unit.x === 'number' ? unit.x : arenaWidth * 0.25);
    return x < (arenaWidth * 0.5) ? 'left' : 'right';
  }

  // Helper: Verify whether two units share the same lane via EngineArena
  function isSameLaneForCast(caster, unit, arenaWidth, EngineArena, EngineUnit) {
    if (EngineArena && typeof EngineArena.isSameLane === 'function') {
      return EngineArena.isSameLane(caster, unit);
    }
    return resolveStandardizedLane(caster, arenaWidth, EngineArena, EngineUnit) ===
           resolveStandardizedLane(unit, arenaWidth, EngineArena, EngineUnit);
  }

  // Helper: Check whether a unit can be caught by the sweeping wave
  function isCatchableByWave(unit, caster, catchStealthed, EngineTargeting, EngineUnit) {
    const u = unwrapUnitEntity(unit, EngineUnit);
    if (!u || typeof u !== 'object') return false;

    if (
      u.isVisualEffectOnly || u.isUnaffectedByEffects ||
      unit.isVisualEffectOnly || unit.isUnaffectedByEffects ||
      u.isUntargetable || u.untargetable || u.isInvulnerable || u.invulnerable ||
      unit.isUntargetable || unit.untargetable || unit.isInvulnerable || unit.invulnerable
    ) {
      return false;
    }

    if (catchStealthed) {
      return true;
    }

    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      return Boolean(EngineTargeting.isTargetable(unit, caster));
    }

    return !(u.isStealthed || u.stealth || unit.isStealthed || unit.stealth);
  }

  // Helper: Gather all living opposing units currently in the caster's lane
  function getSameLaneEnemies(caster, simulationState, catchStealthed, engines) {
    const EngineUnit = engines.EngineUnit;
    const EngineArena = engines.EngineArena;
    const EngineTargeting = engines.EngineTargeting;

    if (!caster || isUnitInactive(caster, EngineUnit)) return [];

    const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
      (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
      1000;

    const rawEntities = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const results = [];
    const seen = new Set();

    for (let i = 0; i < rawEntities.length; i++) {
      const candidate = rawEntities[i];
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
      const unwrapped = unwrapUnitEntity(candidate, EngineUnit);
      if (!unwrapped || typeof unwrapped !== 'object' || seen.has(unwrapped)) continue;
      seen.add(unwrapped);

      if (!isOpposingUnit(caster, candidate, EngineArena, EngineUnit)) continue;
      if (!isUnitAlive(candidate, EngineUnit)) continue;
      if (!isSameLaneForCast(caster, candidate, arenaWidth, EngineArena, EngineUnit)) continue;
      if (!isCatchableByWave(candidate, caster, catchStealthed, EngineTargeting, EngineUnit)) continue;

      results.push(unwrapped);
    }

    return results;
  }

  // Helper: Clear wave-drag forcedPull lock when a unit leaves or finishes a fallback wave
  function clearWaveDragPull(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object') return;
    const unwrapped = unwrapUnitEntity(unit, EngineUnit);
    if (unit.forcedPull && unit.forcedPull.isWaveDrag === true) {
      unit.forcedPull = null;
    }
    if (unwrapped && unwrapped !== unit && unwrapped.forcedPull && unwrapped.forcedPull.isWaveDrag === true) {
      unwrapped.forcedPull = null;
    }
  }

  const abilityData = {
    tidal_wave: {
      id: 'tidal_wave',
      ability_name: 'Tidal Wave',
      ability_description: 'Sends a tidal wave across the same lane to the enemy damage zone, dragging all enemies (including stealthed) and dealing 100 magic damage upon arrival.',
      cooldown: 20.0,              // Cooldown in seconds
      castRange: 0,               // Global lane-wide cast (wave starts at owner damage zone and sweeps full lane)
      sameLaneOnly: true,         // Sweeps only the casting unit's assigned lane
      isPhysical: false,          // Magical oceanic wave (blocked by Silence, bypasses Disarm)
      soundEffect: 'tidal_wave_cast',

      // Nested Sub-Configuration Parameters (deep-merged by EngineAbilities.resolveConfig)
      waveParams: {
        speed: 420,               // Wave travel speed in virtual px/sec across the lane
        height: 72,               // Wave crest front depth/thickness in virtual pixels
        damage: 0,                // Deals 0 contact damage while sweeping across the lane
        destinationDamage: 100,   // Flat magic damage dealt when the wave reaches the enemy damage zone
        color: 'rgba(14, 165, 233, 0.42)',
        crestColor: '#e0f2fe',
        strokeColor: '#0284c7',
        symbol: '🐬',
        dragEnemies: true,
        catchStealthed: true
      },

      // Custom Validation Gate: requires at least one opposing enemy unit in the same lane
      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const engines = resolveEngines(options, simulationState);
        if (isUnitInactive(caster, engines.EngineUnit)) {
          return false;
        }

        const cfg = mergedConfig || {};
        const rawWave = (cfg.waveParams && typeof cfg.waveParams === 'object') ? cfg.waveParams : this.waveParams;
        const catchStealthed = rawWave && rawWave.catchStealthed !== undefined ? Boolean(rawWave.catchStealthed) : true;

        const laneEnemies = getSameLaneEnemies(caster, simulationState, catchStealthed, engines);
        return laneEnemies.length >= 1;
      },

      // Execution Logic
      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const engines = resolveEngines(ctx, simulationState);
        const EngineUnit = engines.EngineUnit;
        const EngineArena = engines.EngineArena;
        const EngineCombat = engines.EngineCombat;
        const EngineHazards = engines.EngineHazards;
        const EngineVFX = engines.EngineVFX;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false };
        }

        const cfg = Object.assign({}, this, ctx, mergedConfig || {});
        const rawWave = Object.assign(
          {},
          this.waveParams,
          (cfg.waveParams && typeof cfg.waveParams === 'object') ? cfg.waveParams : {}
        );

        const waveSpeed = (typeof rawWave.speed === 'number' && Number.isFinite(rawWave.speed) && rawWave.speed > 0)
          ? rawWave.speed
          : 420;
        const waveHeight = (typeof rawWave.height === 'number' && Number.isFinite(rawWave.height) && rawWave.height > 0)
          ? rawWave.height
          : 72;
        const contactDamage = (typeof rawWave.damage === 'number' && Number.isFinite(rawWave.damage))
          ? rawWave.damage
          : 0;
        const destinationDamage = (typeof rawWave.destinationDamage === 'number' && Number.isFinite(rawWave.destinationDamage))
          ? rawWave.destinationDamage
          : 100;
        const waveColor = rawWave.color || 'rgba(14, 165, 233, 0.42)';
        const crestColor = rawWave.crestColor || '#e0f2fe';
        const strokeColor = rawWave.strokeColor || '#0284c7';
        const waveSymbol = rawWave.symbol || '🐬';
        const dragEnemies = rawWave.dragEnemies !== undefined ? Boolean(rawWave.dragEnemies) : true;
        const catchStealthed = rawWave.catchStealthed !== undefined ? Boolean(rawWave.catchStealthed) : true;

        // 1. Resolve Virtual Arena Geometry, Team Ownership & Damage Zone Endpoints
        const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width))) ||
          (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) ||
          1000;
        const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arena && simulationState.arena.height))) ||
          (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) ||
          1250;

        const standardizedLane = resolveStandardizedLane(caster, arenaWidth, EngineArena, EngineUnit);
        const laneLabel = standardizedLane === 'left' ? 'Left Lane' : 'Right Lane';
        const laneWidth = arenaWidth * 0.5;
        const laneStartX = standardizedLane === 'left' ? 0 : laneWidth;
        const laneEndX = laneStartX + laneWidth;
        const laneCenterX = laneStartX + (laneWidth * 0.5);

        const casterTeam = EngineArena
          ? EngineArena.getNormalizedTeam(caster)
          : getFallbackNormalizedTeam(caster, EngineUnit);
        const isUserTeam = (casterTeam === 'user');

        // Start on the casting unit owner's damage zone and travel to the opposing enemy damage zone
        const damageZoneInset = 40;
        const startY = isUserTeam ? (arenaHeight - damageZoneInset) : damageZoneInset;
        const endY = isUserTeam ? damageZoneInset : (arenaHeight - damageZoneInset);
        const dirY = endY < startY ? -1 : 1;
        const travelDistance = Math.abs(endY - startY);
        const travelDuration = Math.max(0.25, travelDistance / waveSpeed);

        // 2. Display Ability Cast Banner
        const bannerPayload = {
          text: 'TIDAL WAVE',
          abilityName: 'Tidal Wave',
          icon: (caster && caster.icon && caster.icon !== '成') ? caster.icon : '🐬',
          caster: caster,
          duration: 1.2
        };
        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        // 3. Spawn Moving Lane-Sweeping Tidal Wave via EngineHazards (or synchronized fallback state pool)
        const waveSpec = {
          id: 'tidal_wave_' + String(resolveUnitId(caster, EngineUnit) || '031') + '_' + Date.now(),
          source: caster,
          caster: caster,
          team: casterTeam || 'user',
          lane: laneLabel,
          standardizedLane: standardizedLane,
          x: laneCenterX,
          y: startY,
          startX: laneStartX,
          endX: laneEndX,
          width: laneWidth,
          height: waveHeight,
          startY: startY,
          endY: endY,
          dirY: dirY,
          speed: waveSpeed,
          duration: travelDuration,
          maxDuration: travelDuration,
          damage: contactDamage,
          destinationDamage: destinationDamage,
          dragEnemies: dragEnemies,
          catchStealthed: catchStealthed,
          color: waveColor,
          crestColor: crestColor,
          strokeColor: strokeColor,
          symbol: waveSymbol
        };

        let createdWave = null;
        if (EngineHazards && typeof EngineHazards.createLaneWave === 'function') {
          createdWave = EngineHazards.createLaneWave(simulationState, waveSpec);
        } else if (simulationState && typeof simulationState === 'object') {
          if (!Array.isArray(simulationState.laneWaves)) {
            simulationState.laneWaves = [];
          }

          const casterId = resolveUnitId(caster, EngineUnit);
          const minBoundY = Math.min(startY, endY);
          const maxBoundY = Math.max(startY, endY);

          createdWave = Object.assign({}, waveSpec, {
            prevY: startY,
            speed: waveSpeed,
            height: waveHeight,
            startY: startY,
            endY: endY,
            dirY: dirY,
            duration: travelDuration,
            maxDuration: travelDuration,
            damage: contactDamage,
            destinationDamage: destinationDamage,
            dragEnemies: dragEnemies,
            elapsed: 0,
            active: true,
            expired: false,
            isDead: false,
            _hitUnitIds: [],
            _caughtUnits: [],
            onUpdate: function (arg1, arg2) {
              if (!createdWave || createdWave.isDead || createdWave.expired || createdWave.active === false) {
                return;
              }

              let frameDt = 0.016;
              let activeState = simulationState;
              if (typeof arg1 === 'number' && Number.isFinite(arg1)) {
                frameDt = arg1 > 0 ? arg1 : 0.016;
                if (arg2 && typeof arg2 === 'object') {
                  activeState = arg2;
                }
              } else if (arg1 && typeof arg1 === 'object') {
                activeState = arg1;
                if (typeof arg2 === 'number' && Number.isFinite(arg2) && arg2 > 0) {
                  frameDt = arg2;
                }
              }

              const halfWaveH = createdWave.height * 0.5;
              const visualBandHalfH = createdWave.height * 0.35;
              const prevY = (typeof createdWave.y === 'number' && Number.isFinite(createdWave.y))
                ? createdWave.y
                : createdWave.startY;
              createdWave.prevY = prevY;
              createdWave.elapsed += frameDt;
              createdWave.duration -= frameDt;

              let nextY = prevY + createdWave.dirY * createdWave.speed * frameDt;
              let reachedDestination = false;
              if (
                (createdWave.dirY < 0 && nextY <= createdWave.endY) ||
                (createdWave.dirY > 0 && nextY >= createdWave.endY) ||
                createdWave.duration <= 0
              ) {
                nextY = createdWave.endY;
                reachedDestination = true;
              }
              createdWave.y = nextY;
              const waveDeltaY = createdWave.y - prevY;

              const sweptMinY = Math.min(prevY, createdWave.y) - halfWaveH;
              const sweptMaxY = Math.max(prevY, createdWave.y) + halfWaveH;

              // Prune dead, inactive, or out-of-lane units from _caughtUnits
              const validCaught = [];
              for (let c = 0; c < createdWave._caughtUnits.length; c++) {
                const entry = createdWave._caughtUnits[c];
                if (!entry || typeof entry !== 'object') continue;
                if (!createdWave.dragEnemies || !isUnitAlive(entry, EngineUnit) || !isSameLaneForCast(caster, entry, arenaWidth, EngineArena, EngineUnit)) {
                  clearWaveDragPull(entry, EngineUnit);
                  continue;
                }
                if (validCaught.indexOf(entry) === -1) {
                  validCaught.push(entry);
                }
              }
              createdWave._caughtUnits = validCaught;

              // Sweep opposing lane units overlapping the wave's vertical interval
              const laneEnemies = getSameLaneEnemies(caster, activeState, catchStealthed, engines);
              for (let i = 0; i < laneEnemies.length; i++) {
                const enemy = laneEnemies[i];
                const enemyY = (typeof enemy.y === 'number' && Number.isFinite(enemy.y)) ? enemy.y : 0;
                const enemyRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
                  ? EngineArena.getUnitRadius(enemy, 55)
                  : 55;
                const overlapsWave = (sweptMaxY >= (enemyY - enemyRadius)) && (sweptMinY <= (enemyY + enemyRadius));
                const alreadyCaught = createdWave._caughtUnits.indexOf(enemy) !== -1;

                if (!overlapsWave && !alreadyCaught) {
                  continue;
                }

                const enemyId = resolveUnitId(enemy, EngineUnit);
                const isFirstHit = (enemyId !== null && enemyId !== undefined)
                  ? (createdWave._hitUnitIds.indexOf(enemyId) === -1)
                  : (!alreadyCaught);

                if (isFirstHit) {
                  if (enemyId !== null && enemyId !== undefined) {
                    createdWave._hitUnitIds.push(enemyId);
                  }
                  if (createdWave.damage > 0 && EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                    EngineCombat.calculateAndApplyDamage(caster, enemy, {
                      baseDamageOverride: createdWave.damage,
                      isMagic: true,
                      isPhysical: false,
                      cannotDodge: true
                    }, activeState);
                  }
                }

                if (createdWave.dragEnemies && isUnitAlive(enemy, EngineUnit) && !alreadyCaught) {
                  createdWave._caughtUnits.push(enemy);
                }
              }

              // Translate caught units in lockstep with the wave visual band
              if (createdWave.dragEnemies && createdWave._caughtUnits.length > 0) {
                const waveBandMinY = createdWave.y - visualBandHalfH;
                const waveBandMaxY = createdWave.y + visualBandHalfH;
                const pullRemaining = Math.max(frameDt + 0.05, Math.max(0, createdWave.duration));

                for (let c = 0; c < createdWave._caughtUnits.length; c++) {
                  const caughtUnit = createdWave._caughtUnits[c];
                  if (!isUnitAlive(caughtUnit, EngineUnit)) continue;

                  const currentY = (typeof caughtUnit.y === 'number' && Number.isFinite(caughtUnit.y))
                    ? caughtUnit.y
                    : createdWave.y;
                  const draggedY = currentY + waveDeltaY;
                  const bandClampedY = Math.max(waveBandMinY, Math.min(waveBandMaxY, draggedY));
                  const finalY = Math.max(minBoundY, Math.min(maxBoundY, bandClampedY));

                  caughtUnit.y = finalY;
                  if (caughtUnit.position && typeof caughtUnit.position === 'object') {
                    caughtUnit.position.y = finalY;
                  }
                  if (EngineArena && typeof EngineArena.clampToLane === 'function') {
                    EngineArena.clampToLane(caughtUnit, arenaWidth, arenaHeight);
                  }

                  caughtUnit.forcedPull = {
                    caster: caster,
                    casterId: casterId,
                    targetX: caughtUnit.x,
                    targetY: caughtUnit.y,
                    speed: createdWave.speed,
                    stopDistance: 0,
                    remainingDuration: pullRemaining,
                    duration: createdWave.maxDuration,
                    isWaveDrag: true,
                    keepAliveUntilCleared: true
                  };
                }
              }

              if (reachedDestination || createdWave.y === createdWave.endY) {
                const endMinY = createdWave.endY - halfWaveH;
                const endMaxY = createdWave.endY + halfWaveH;
                for (let i = 0; i < laneEnemies.length; i++) {
                  const enemy = laneEnemies[i];
                  if (!isUnitAlive(enemy, EngineUnit)) continue;
                  const enemyY = (typeof enemy.y === 'number' && Number.isFinite(enemy.y)) ? enemy.y : 0;
                  const enemyRadius = (EngineArena && typeof EngineArena.getUnitRadius === 'function')
                    ? EngineArena.getUnitRadius(enemy, 55)
                    : 55;
                  if ((endMaxY >= (enemyY - enemyRadius)) && (endMinY <= (enemyY + enemyRadius))) {
                    if (createdWave._caughtUnits.indexOf(enemy) === -1) {
                      createdWave._caughtUnits.push(enemy);
                    }
                  }
                }

                if (createdWave.destinationDamage > 0 && EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
                  for (let c = 0; c < createdWave._caughtUnits.length; c++) {
                    const victim = createdWave._caughtUnits[c];
                    if (!isUnitAlive(victim, EngineUnit)) continue;
                    EngineCombat.calculateAndApplyDamage(caster, victim, {
                      baseDamageOverride: createdWave.destinationDamage,
                      isMagic: true,
                      isPhysical: false,
                      cannotDodge: true
                    }, activeState);

                    if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
                      EngineVFX.spawnFloatingText(activeState, {
                        text: '-' + Math.round(createdWave.destinationDamage),
                        x: victim.x || createdWave.x,
                        y: (victim.y || createdWave.y) - 24,
                        color: '#38bdf8'
                      });
                    }
                  }
                }

                for (let c = 0; c < createdWave._caughtUnits.length; c++) {
                  clearWaveDragPull(createdWave._caughtUnits[c], EngineUnit);
                }

                createdWave.active = false;
                createdWave.expired = true;
                createdWave.isDead = true;

                if (activeState && Array.isArray(activeState.laneWaves)) {
                  const remainingWaves = activeState.laneWaves.filter(function (w) {
                    return w && !w.isDead && !w.expired && w.active !== false;
                  });
                  activeState.laneWaves.length = 0;
                  for (let k = 0; k < remainingWaves.length; k++) {
                    activeState.laneWaves.push(remainingWaves[k]);
                  }
                }
              }
            }
          });
          simulationState.laneWaves.push(createdWave);

          // Fallback lane path telegraph when EngineHazards.createLaneWave is unavailable
          const telegraphPayload = {
            shape: 'rectangle',
            x: laneCenterX,
            y: (startY + endY) * 0.5,
            width: laneWidth,
            height: travelDistance,
            duration: Math.min(0.9, travelDuration),
            color: waveColor,
            strokeColor: strokeColor,
            icon: waveSymbol,
            persistWithoutUnit: true
          };
          if (typeof ctx.createTelegraph === 'function') {
            ctx.createTelegraph(telegraphPayload);
          } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            EngineVFX.createTelegraph(simulationState, telegraphPayload);
          }
        }

        // 4. Emit Initial Splash Particles at the Owner's Damage Zone
        if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
          const splashCount = 10;
          for (let i = 0; i < splashCount; i++) {
            const frac = (i + 0.5) / splashCount;
            const px = laneStartX + (laneWidth * frac);
            EngineVFX.spawnParticle(simulationState, {
              type: 'tidal_splash',
              x: px,
              y: startY,
              vx: (Math.random() - 0.5) * 40,
              vy: dirY * (waveSpeed * 0.45 + Math.random() * 60),
              color: i % 2 === 0 ? '#38bdf8' : '#e0f2fe',
              radius: 5,
              alpha: 0.9,
              lifespan: 0.55
            });
          }
        }

        return {
          success: true,
          wave: createdWave
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '031',
    name: 'Tidecaller',
    icon: '🐬',
    role: 'artillery',
    description: "Pair behind tanks to sweep the whole lane with Tidal Wave, dragging & clumping all enemies (even stealthed) for 100 magic damage. Weak vs divers, snipers, burst & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: attack_range | Low: movespeed
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 120,
      health_current: 120,
      attack_damage: 25,
      attack_speed: 1.2,
      attack_range: 15,           // High stat: 10 grid tiles * 35px = 350px
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 35,              // Low stat: slow movement speed in px/sec
      defense: 2
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 500,
      radius: 6,
      color: '#0ea5e9',
      trailColor: '#38bdf8',
      particleColor: '#bae6fd',
      symbol: '🐬',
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