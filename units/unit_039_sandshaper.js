/**
 * unit_039_sandshaper.js - Unit 039: Sandshaper
 * Role: Artillery (Fast-attacking desert geomancer with low defense)
 * Ability: Scouring Sandstorm - Creates a sandstorm weather across the arena for 10 seconds.
 *          All enemy units in the arena receive damage equal to 10% of their max health and a
 *          1.5% permanent reduction in attack damage every second until their attack damage reaches 5 points.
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
    globalScope.Unit_039_Sandshaper = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const DEFAULT_SANDSTORM_DURATION = 10.0;
  const DEFAULT_SANDSTORM_TICK_INTERVAL = 1.0;
  const DEFAULT_MAX_HP_DAMAGE_PERCENT = 0.10;
  const DEFAULT_ATK_REDUCTION_PERCENT = 0.015;
  const MIN_ATTACK_DAMAGE = 5;

  // Helper: Resolve global scope safely across browser, worker, and Node environments
  function getGlobalScope() {
    if (typeof globalThis !== 'undefined') return globalThis;
    if (typeof window !== 'undefined') return window;
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return {};
  }

  // Helper: Safely resolve a single engine subsystem from context, simulationState, or global scope
  function resolveSubsystem(name, contextOrOptions, simulationState) {
    if (contextOrOptions && typeof contextOrOptions === 'object') {
      if (contextOrOptions.engines && typeof contextOrOptions.engines === 'object' && contextOrOptions.engines[name]) {
        return contextOrOptions.engines[name];
      }
      if (contextOrOptions[name]) {
        return contextOrOptions[name];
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

  // Helper: Resolve all engine subsystems required by Sandshaper
  function resolveSubsystems(contextOrOptions, simulationState) {
    return {
      EngineUnit: resolveSubsystem('EngineUnit', contextOrOptions, simulationState),
      EngineArena: resolveSubsystem('EngineArena', contextOrOptions, simulationState),
      EngineCombat: resolveSubsystem('EngineCombat', contextOrOptions, simulationState),
      EngineHazards: resolveSubsystem('EngineHazards', contextOrOptions, simulationState),
      EngineVFX: resolveSubsystem('EngineVFX', contextOrOptions, simulationState),
      EngineAudio: resolveSubsystem('EngineAudio', contextOrOptions, simulationState)
    };
  }

  // Fallback helper: Normalize team identifier string
  function fallbackNormalizeTeam(raw) {
    if (raw === null || raw === undefined) return '';
    const str = String(raw).toLowerCase().trim();
    if (str === 'player' || str === 'user') return 'user';
    if (str === 'ai' || str === 'enemy') return 'enemy';
    return str;
  }

  // Fallback helper: Extract normalized team from flat or wrapped { unit } entities
  function fallbackGetNormalizedTeam(entity) {
    if (!entity || typeof entity !== 'object') {
      return fallbackNormalizeTeam(entity);
    }
    const inner = (entity.unit && typeof entity.unit === 'object' && !Array.isArray(entity.unit)) ? entity.unit : null;
    const raw = (entity.team !== undefined && entity.team !== null)
      ? entity.team
      : ((entity.side !== undefined && entity.side !== null)
        ? entity.side
        : (inner ? (inner.team ?? inner.side) : ''));
    return fallbackNormalizeTeam(raw);
  }

  // Helper: Delegate team comparison to EngineArena.isSameTeam with standalone fallback
  function isSameTeam(unitA, unitB, EngineArena) {
    if (!unitA || !unitB) return false;
    if (EngineArena && typeof EngineArena.isSameTeam === 'function') {
      return Boolean(EngineArena.isSameTeam(unitA, unitB));
    }
    const teamA = fallbackGetNormalizedTeam(unitA);
    const teamB = fallbackGetNormalizedTeam(unitB);
    if (!teamA || !teamB) return false;
    return teamA === teamB;
  }

  // Helper: Check whether a unit is exiled, suspended, or hidden across root and wrapped objects
  function isUnitExiledOrHidden(unit) {
    let curr = unit;
    let depth = 0;
    while (curr && typeof curr === 'object' && depth < 4) {
      if (curr.isExiled === true || curr.isSuspended === true || curr.isHidden === true) {
        return true;
      }
      curr = (curr.unit && typeof curr.unit === 'object' && curr.unit !== curr) ? curr.unit : null;
      depth++;
    }
    return false;
  }

  // Helper: Check whether a unit is visual-effect-only or unaffected by effects across root, stat layers, and wrapped objects
  function isUnitEffectImmune(unit) {
    let curr = unit;
    let depth = 0;
    while (curr && typeof curr === 'object' && depth < 4) {
      if (
        curr.isVisualEffectOnly === true ||
        curr.isUnaffectedByEffects === true ||
        (curr.main_stats && (curr.main_stats.isVisualEffectOnly === true || curr.main_stats.isUnaffectedByEffects === true)) ||
        (curr.stats && (curr.stats.isVisualEffectOnly === true || curr.stats.isUnaffectedByEffects === true))
      ) {
        return true;
      }
      curr = (curr.unit && typeof curr.unit === 'object' && curr.unit !== curr) ? curr.unit : null;
      depth++;
    }
    return false;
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

  // Helper: Read current attack_damage across main_stats, root, stats, and wrapped unit layers
  function readAttackDamage(unit) {
    if (!unit || typeof unit !== 'object') return 0;
    if (unit.main_stats && typeof unit.main_stats.attack_damage === 'number' && Number.isFinite(unit.main_stats.attack_damage)) {
      return unit.main_stats.attack_damage;
    }
    if (typeof unit.attack_damage === 'number' && Number.isFinite(unit.attack_damage)) {
      return unit.attack_damage;
    }
    if (unit.stats && typeof unit.stats.attack_damage === 'number' && Number.isFinite(unit.stats.attack_damage)) {
      return unit.stats.attack_damage;
    }
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      return readAttackDamage(unit.unit);
    }
    return 0;
  }

  // Internal helper: Recursively apply attack_damage across root, stat layers, and nested unit wrappers
  function writeAttackDamageRecursive(target, nextAttackDamage, visited) {
    if (!target || typeof target !== 'object' || visited.has(target)) return;
    visited.add(target);

    target.attack_damage = nextAttackDamage;
    if (target.main_stats && typeof target.main_stats === 'object') {
      target.main_stats.attack_damage = nextAttackDamage;
    }
    if (target.stats && typeof target.stats === 'object') {
      target.stats.attack_damage = nextAttackDamage;
    }
    if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
      writeAttackDamageRecursive(target.unit, nextAttackDamage, visited);
    }
  }

  // Helper: Permanently write attack_damage across all stat layers and synchronize via EngineUnit.syncStats
  function writeAttackDamage(unit, nextAttackDamage, EngineUnit) {
    if (!unit || typeof unit !== 'object') return;
    writeAttackDamageRecursive(unit, nextAttackDamage, new Set());
    if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
      EngineUnit.syncStats(unit);
    }
  }

  // Helper: Delegate inactive/dead checks to EngineUnit.isUnitInactive with standalone fallback
  function isUnitInactive(unit, EngineUnit) {
    if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return true;
    if (isUnitExiledOrHidden(unit)) return true;
    if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
      return Boolean(EngineUnit.isUnitInactive(unit));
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
      return getEntityCoords(entity.unit, defX, defY);
    }
    return { x: defX, y: defY };
  }

  // Helper: Resolve virtual arena dimensions
  function getArenaBounds(simulationState, EngineArena) {
    const defaultW = (EngineArena && EngineArena.VIRTUAL_BOUNDS && typeof EngineArena.VIRTUAL_BOUNDS.WIDTH === 'number')
      ? EngineArena.VIRTUAL_BOUNDS.WIDTH
      : 1000;
    const defaultH = (EngineArena && EngineArena.VIRTUAL_BOUNDS && typeof EngineArena.VIRTUAL_BOUNDS.HEIGHT === 'number')
      ? EngineArena.VIRTUAL_BOUNDS.HEIGHT
      : 1250;

    if (!simulationState || typeof simulationState !== 'object') {
      return { width: defaultW, height: defaultH };
    }

    const width = (typeof simulationState.arenaWidth === 'number' && simulationState.arenaWidth > 0)
      ? simulationState.arenaWidth
      : ((simulationState.arena && typeof simulationState.arena.width === 'number' && simulationState.arena.width > 0)
        ? simulationState.arena.width
        : defaultW);
    const height = (typeof simulationState.arenaHeight === 'number' && simulationState.arenaHeight > 0)
      ? simulationState.arenaHeight
      : ((simulationState.arena && typeof simulationState.arena.height === 'number' && simulationState.arena.height > 0)
        ? simulationState.arena.height
        : defaultH);

    return { width: width, height: height };
  }

  // Helper: Gather all living, non-exiled, effect-eligible enemy units across both lanes of the arena
  function getAllArenaEnemies(ownerOrTeam, simulationState, subsystems) {
    const EngineUnit = subsystems.EngineUnit;
    const EngineArena = subsystems.EngineArena;

    const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
    const enemies = [];
    const seen = new Set();

    for (let i = 0; i < allUnits.length; i++) {
      const candidate = allUnits[i];
      if (!candidate || candidate === ownerOrTeam) continue;
      if (isUnitInactive(candidate, EngineUnit)) continue;
      if (isUnitEffectImmune(candidate)) continue;
      if (isSameTeam(ownerOrTeam, candidate, EngineArena)) continue;

      const key = getUnitDedupeKey(candidate, EngineUnit);
      if (!seen.has(key)) {
        seen.add(key);
        enemies.push(candidate);
      }
    }

    return enemies;
  }

  // Helper: Apply one sandstorm scouring damage tick (10% of max health) to all living enemies in the arena
  function applySandstormTickDamage(weather, simulationState, subsystems) {
    const EngineUnit = subsystems.EngineUnit;
    const EngineCombat = subsystems.EngineCombat;
    const EngineVFX = subsystems.EngineVFX;

    const ownerRef = weather.source || { team: weather.team };
    const enemies = getAllArenaEnemies(ownerRef, simulationState, subsystems);
    const dmgPercent = (typeof weather.maxHealthDamagePercent === 'number' && Number.isFinite(weather.maxHealthDamagePercent))
      ? Math.max(0, weather.maxHealthDamagePercent)
      : DEFAULT_MAX_HP_DAMAGE_PERCENT;

    let hitCount = 0;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy || isUnitInactive(enemy, EngineUnit)) continue;

      const maxHp = readHealthMax(enemy, EngineUnit);
      if (!Number.isFinite(maxHp) || maxHp <= 0) continue;

      const rawSandDamage = Math.max(1, Math.round(maxHp * dmgPercent));
      let appliedDamage = rawSandDamage;

      if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
        const report = EngineCombat.calculateAndApplyDamage(
          weather.source || null,
          enemy,
          {
            baseDamageOverride: rawSandDamage,
            isMagic: true,
            isPhysical: false,
            damageType: 'magic',
            cannotDodge: true,
            isDoT: true
          },
          simulationState
        );
        if (report && typeof report === 'object') {
          if (!report.hit) continue;
          if (typeof report.damageDealt === 'number' && Number.isFinite(report.damageDealt)) {
            appliedDamage = report.damageDealt;
          }
        }
      } else {
        const curHp = readHealthCurrent(enemy, EngineUnit);
        const nextHp = Math.max(0, curHp - rawSandDamage);
        if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
          EngineUnit.syncHealth(enemy, nextHp, maxHp);
        } else {
          enemy.health_current = nextHp;
          enemy.isDead = nextHp <= 0;
          if (enemy.main_stats) enemy.main_stats.health_current = nextHp;
        }
      }

      hitCount++;

      if (appliedDamage > 0) {
        const pos = getEntityCoords(enemy, 0, 0);
        const rawId = getUnitDedupeKey(enemy, EngineUnit);
        const unitId = (typeof rawId === 'string' || typeof rawId === 'number') ? rawId : undefined;
        const textPayload = {
          text: '-' + Math.round(appliedDamage),
          x: pos.x,
          y: pos.y - 24,
          color: '#f59e0b',
          unitId: unitId
        };

        if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
          EngineVFX.spawnFloatingText(simulationState, textPayload);
        } else if (simulationState && typeof simulationState.addFloatingText === 'function') {
          simulationState.addFloatingText(textPayload);
        }
      }
    }

    return hitCount;
  }

  // Helper: Apply a permanent 1.5% attack_damage reduction per tick down to a 5-point floor
  function applySandstormAttackReduction(weather, simulationState, subsystems) {
    const EngineUnit = subsystems.EngineUnit;
    const EngineVFX = subsystems.EngineVFX;

    const ownerRef = weather.source || { team: weather.team };
    const enemies = getAllArenaEnemies(ownerRef, simulationState, subsystems);
    const reductionPercent = (typeof weather.atkReductionPercent === 'number' && Number.isFinite(weather.atkReductionPercent) && weather.atkReductionPercent > 0)
      ? weather.atkReductionPercent
      : DEFAULT_ATK_REDUCTION_PERCENT;
    const minAtk = (typeof weather.minAttackDamage === 'number' && Number.isFinite(weather.minAttackDamage) && weather.minAttackDamage >= 0)
      ? weather.minAttackDamage
      : MIN_ATTACK_DAMAGE;

    const pctDisplay = Number((reductionPercent * 100).toFixed(2));
    let reducedCount = 0;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy || isUnitInactive(enemy, EngineUnit)) continue;

      const currentAtk = readAttackDamage(enemy);
      if (!Number.isFinite(currentAtk) || currentAtk <= minAtk) continue;

      const nextAtk = Math.max(minAtk, Number((currentAtk * (1 - reductionPercent)).toFixed(4)));
      if (nextAtk >= currentAtk) continue;

      writeAttackDamage(enemy, nextAtk, EngineUnit);
      reducedCount++;

      const pos = getEntityCoords(enemy, 0, 0);
      const rawId = getUnitDedupeKey(enemy, EngineUnit);
      const unitId = (typeof rawId === 'string' || typeof rawId === 'number') ? rawId : undefined;
      const textPayload = {
        x: pos.x,
        y: pos.y - 42,
        text: '-' + pctDisplay + '% ATK',
        color: '#fbbf24',
        fontSize: 13,
        unitId: unitId
      };

      if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
        EngineVFX.spawnFloatingText(simulationState, textPayload);
      } else if (simulationState && typeof simulationState.addFloatingText === 'function') {
        simulationState.addFloatingText(textPayload);
      }
    }

    return reducedCount;
  }

  // Helper: Emit sweeping desert sandstorm particles across the full arena
  function emitSandstormParticles(simulationState, bounds, EngineVFX, count) {
    if (!simulationState || typeof simulationState !== 'object') return;
    const particleCount = typeof count === 'number' ? count : 14;
    const palette = ['#f59e0b', '#d97706', '#fbbf24', '#fde68a'];

    for (let i = 0; i < particleCount; i++) {
      const startX = Math.random() * bounds.width;
      const startY = Math.random() * bounds.height;
      const vx = 180 + Math.random() * 220;
      const vy = -45 + Math.random() * 90;
      const size = 2.5 + Math.random() * 3.5;
      const color = palette[i % palette.length];
      const spec = {
        type: 'sandstorm_dust',
        x: startX,
        y: startY,
        vx: vx,
        vy: vy,
        radius: size,
        size: size,
        color: color,
        alpha: 0.75,
        lifespan: 0.65 + Math.random() * 0.35
      };

      if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
        EngineVFX.spawnParticle(simulationState, spec);
      } else {
        if (!Array.isArray(simulationState.particles)) {
          simulationState.particles = [];
        }
        simulationState.particles.push({
          active: true,
          type: spec.type,
          x: spec.x,
          y: spec.y,
          vx: spec.vx,
          vy: spec.vy,
          radius: spec.radius,
          size: spec.size,
          color: spec.color,
          alpha: spec.alpha,
          lifespan: spec.lifespan,
          elapsed: 0
        });
      }
    }
  }

  // Helper: Standalone fallback weather progression when EngineHazards.createWeather is not yet installed
  function registerFallbackSandstormWeather(caster, simulationState, weatherSpec, subsystems) {
    if (!simulationState || typeof simulationState !== 'object') return null;

    const EngineUnit = subsystems.EngineUnit;
    const EngineArena = subsystems.EngineArena;
    const EngineHazards = subsystems.EngineHazards;
    const EngineVFX = subsystems.EngineVFX;

    const bounds = getArenaBounds(simulationState, EngineArena);
    const normalizedTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
      ? EngineArena.getNormalizedTeam(caster)
      : fallbackGetNormalizedTeam(caster);
    const sourceId = getUnitDedupeKey(caster, EngineUnit);

    if (!Array.isArray(simulationState.weathers)) {
      simulationState.weathers = [];
    }

    // Expire any existing sandstorm owned by the same caster to refresh cleanly
    for (let i = 0; i < simulationState.weathers.length; i++) {
      const existing = simulationState.weathers[i];
      if (existing && existing.weatherType === 'sandstorm' && existing.sourceId === sourceId) {
        existing.active = false;
        existing.expired = true;
        existing.isDead = true;
        existing.duration = 0;
        if (existing._telegraph) {
          existing._telegraph.expired = true;
          existing._telegraph.active = false;
          existing._telegraph.isDead = true;
          existing._telegraph.duration = 0;
        }
      }
    }

    const duration = weatherSpec.duration || DEFAULT_SANDSTORM_DURATION;
    const tickInterval = weatherSpec.tickInterval || DEFAULT_SANDSTORM_TICK_INTERVAL;
    const atkReductionPercent = (typeof weatherSpec.atkReductionPercent === 'number' && Number.isFinite(weatherSpec.atkReductionPercent) && weatherSpec.atkReductionPercent > 0)
      ? weatherSpec.atkReductionPercent
      : DEFAULT_ATK_REDUCTION_PERCENT;
    const minAttackDamage = (typeof weatherSpec.minAttackDamage === 'number' && Number.isFinite(weatherSpec.minAttackDamage) && weatherSpec.minAttackDamage >= 0)
      ? weatherSpec.minAttackDamage
      : MIN_ATTACK_DAMAGE;

    let arenaTelegraph = null;
    if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
      arenaTelegraph = EngineVFX.createTelegraph(simulationState, {
        coverage: 'arena',
        coverArena: true,
        persistWithoutUnit: true,
        duration: duration,
        color: 'rgba(217, 119, 6, 0.22)',
        strokeColor: '#f59e0b',
        icon: '🏜️',
        symbol: '🏜️',
        pulseIcon: true,
        renderAboveUnits: true,
        layer: 'top'
      });
    }

    const weatherObj = {
      id: 'weather_sandstorm_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      weatherType: 'sandstorm',
      type: 'sandstorm',
      name: 'Scouring Sandstorm',
      source: caster,
      sourceId: sourceId,
      team: normalizedTeam || 'user',
      x: bounds.width * 0.5,
      y: bounds.height * 0.5,
      width: bounds.width,
      height: bounds.height,
      duration: duration,
      maxDuration: duration,
      elapsed: 0,
      tickInterval: tickInterval,
      tickTimer: 0,
      particleTimer: 0,
      maxHealthDamagePercent: weatherSpec.maxHealthDamagePercent || DEFAULT_MAX_HP_DAMAGE_PERCENT,
      atkReductionPercent: atkReductionPercent,
      minAttackDamage: minAttackDamage,
      damagePerTick: 0,
      color: 'rgba(217, 119, 6, 0.22)',
      accentColor: '#f59e0b',
      symbol: '🏜️',
      onTick: (typeof weatherSpec.onTick === 'function') ? weatherSpec.onTick : null,
      active: true,
      expired: false,
      isDead: false,
      _telegraph: arenaTelegraph
    };

    simulationState.weathers.push(weatherObj);

    // Hook EngineHazards.updateHazards once if native updateWeathers does not exist yet
    if (EngineHazards && typeof EngineHazards.updateWeathers !== 'function' && !EngineHazards._sandstormFallbackHooked) {
      const origUpdateHazards = (typeof EngineHazards.updateHazards === 'function')
        ? EngineHazards.updateHazards.bind(EngineHazards)
        : null;

      EngineHazards.updateHazards = function (state, dt) {
        const res = origUpdateHazards ? origUpdateHazards(state, dt) : undefined;
        if (!state || !Array.isArray(state.weathers) || state.weathers.length === 0) {
          return res;
        }

        const frameDt = (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016;
        const liveSubsystems = resolveSubsystems(null, state);
        const arenaBounds = getArenaBounds(state, liveSubsystems.EngineArena);

        for (let i = 0; i < state.weathers.length; i++) {
          const w = state.weathers[i];
          if (!w || w.expired || w.isDead || w.active === false || w.duration <= 0) continue;

          const activeDt = Math.min(frameDt, Math.max(0, w.duration));
          w.duration = Math.max(0, w.duration - activeDt);
          w.elapsed = (w.elapsed || 0) + activeDt;
          w.tickTimer = (w.tickTimer || 0) + activeDt;
          w.particleTimer = (w.particleTimer || 0) + activeDt;

          if (w.particleTimer >= 0.2) {
            w.particleTimer = 0;
            emitSandstormParticles(state, arenaBounds, liveSubsystems.EngineVFX, 6);
          }

          let safetyCounter = 0;
          while (w.tickTimer >= w.tickInterval && safetyCounter < 10) {
            w.tickTimer -= w.tickInterval;
            safetyCounter++;
            applySandstormTickDamage(w, state, liveSubsystems);
            if (typeof w.onTick === 'function') {
              w.onTick(w, state);
            } else {
              applySandstormAttackReduction(w, state, liveSubsystems);
            }
          }

          if (w.duration <= 0) {
            w.active = false;
            w.expired = true;
            w.isDead = true;
            w.tickTimer = 0;
            if (w._telegraph) {
              w._telegraph.expired = true;
              w._telegraph.active = false;
              w._telegraph.isDead = true;
              w._telegraph.duration = 0;
            }
          }
        }

        const remaining = state.weathers.filter(function (w) {
          return w && !w.expired && !w.isDead && w.active !== false && w.duration > 0;
        });
        state.weathers.length = 0;
        for (let j = 0; j < remaining.length; j++) {
          state.weathers.push(remaining[j]);
        }

        return res;
      };
      EngineHazards._sandstormFallbackHooked = true;
    }

    return weatherObj;
  }

  const abilityData = {
    scouring_sandstorm: {
      id: 'scouring_sandstorm',
      type: 'active',
      isPassive: false,
      ability_name: 'Scouring Sandstorm',
      ability_description: "Summons an arena-wide sandstorm for 10.0s, dealing 10% Max HP magic damage and permanently reducing Attack Damage by 1.5% (down to a minimum of 5) to all enemies every 1.0s.",
      cooldown: 50.0,
      duration: DEFAULT_SANDSTORM_DURATION,
      tickInterval: DEFAULT_SANDSTORM_TICK_INTERVAL,
      maxHealthDamagePercent: DEFAULT_MAX_HP_DAMAGE_PERCENT,
      atkReductionPercent: DEFAULT_ATK_REDUCTION_PERCENT,
      minAttackDamage: MIN_ATTACK_DAMAGE,
      castRange: 0,
      sameLaneOnly: false,
      targetType: 'enemy',
      isPhysical: false,
      soundEffect: 'sandstorm',
      volume: 1.0,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        const subsystems = resolveSubsystems(options, simulationState);
        if (isUnitInactive(caster, subsystems.EngineUnit)) {
          return false;
        }

        const allUnits = (simulationState && (simulationState.entities || simulationState.units)) || [];
        if (allUnits.length === 0) {
          return true;
        }

        const enemies = getAllArenaEnemies(caster, simulationState, subsystems);
        return enemies.length > 0;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const subsystems = resolveSubsystems(ctx, simulationState);
        const EngineUnit = subsystems.EngineUnit;
        const EngineArena = subsystems.EngineArena;
        const EngineHazards = subsystems.EngineHazards;
        const EngineVFX = subsystems.EngineVFX;
        const EngineAudio = subsystems.EngineAudio;

        if (isUnitInactive(caster, EngineUnit)) {
          return { success: false };
        }

        const config = mergedConfig || {};
        const stormDuration = (typeof config.duration === 'number' && Number.isFinite(config.duration) && config.duration > 0)
          ? config.duration
          : DEFAULT_SANDSTORM_DURATION;
        const tickInterval = (typeof config.tickInterval === 'number' && Number.isFinite(config.tickInterval) && config.tickInterval > 0)
          ? config.tickInterval
          : DEFAULT_SANDSTORM_TICK_INTERVAL;
        const maxHealthDamagePercent = (typeof config.maxHealthDamagePercent === 'number' && Number.isFinite(config.maxHealthDamagePercent) && config.maxHealthDamagePercent > 0)
          ? config.maxHealthDamagePercent
          : DEFAULT_MAX_HP_DAMAGE_PERCENT;
        const atkReductionPercent = (typeof config.atkReductionPercent === 'number' && Number.isFinite(config.atkReductionPercent) && config.atkReductionPercent > 0)
          ? config.atkReductionPercent
          : DEFAULT_ATK_REDUCTION_PERCENT;
        const minAttackDamage = (typeof config.minAttackDamage === 'number' && Number.isFinite(config.minAttackDamage) && config.minAttackDamage >= 0)
          ? config.minAttackDamage
          : MIN_ATTACK_DAMAGE;

        const bounds = getArenaBounds(simulationState, EngineArena);
        const casterPos = getEntityCoords(caster, bounds.width * 0.5, bounds.height * 0.5);
        const normalizedTeam = (EngineArena && typeof EngineArena.getNormalizedTeam === 'function')
          ? EngineArena.getNormalizedTeam(caster)
          : fallbackGetNormalizedTeam(caster);

        // 1. Display Ability Banner
        const bannerPayload = {
          text: 'SCOURING SANDSTORM',
          abilityName: 'Scouring Sandstorm',
          icon: '🏜️',
          caster: caster,
          duration: 1.5
        };

        if (typeof ctx.createBanner === 'function') {
          ctx.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        } else if (simulationState && Array.isArray(simulationState.abilityBanners)) {
          simulationState.abilityBanners.push({
            text: 'SCOURING SANDSTORM',
            abilityName: 'Scouring Sandstorm',
            icon: '🏜️',
            caster: caster,
            unit: caster,
            duration: 1.5,
            maxDuration: 1.5,
            active: true
          });
        }

        // Fallback spatial audio only when invoked directly outside EngineAbilities
        const invokedViaEngineAbilities = Boolean(ctx && (ctx.EngineAbilities || ctx.engines));
        if (!invokedViaEngineAbilities && EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
          const sfxName = (typeof config.soundEffect === 'string' && config.soundEffect)
            ? config.soundEffect
            : 'sandstorm';
          const sfxVolume = (typeof config.volume === 'number' && Number.isFinite(config.volume))
            ? config.volume
            : 1.0;
          EngineAudio.playSpatialSFX(sfxName, casterPos.x, sfxVolume);
        }

        // 2. Spawn initial sandstorm burst visuals across the arena
        if (EngineVFX && typeof EngineVFX.spawnTacticalWave === 'function') {
          EngineVFX.spawnTacticalWave(simulationState, {
            x: casterPos.x,
            y: casterPos.y,
            radius: 28,
            maxRadius: 460,
            expandSpeed: 580,
            duration: 0.85,
            color: '#f59e0b',
            symbol: '🏜️',
            shape: 'circle'
          });
        }
        emitSandstormParticles(simulationState, bounds, EngineVFX, 18);

        // 3. Create 10-second Arena-Wide Sandstorm Weather
        const weatherSpec = {
          weatherType: 'sandstorm',
          type: 'sandstorm',
          name: 'Scouring Sandstorm',
          source: caster,
          team: normalizedTeam || 'user',
          replaceExisting: true,
          duration: stormDuration,
          tickInterval: tickInterval,
          maxHealthDamagePercent: maxHealthDamagePercent,
          atkReductionPercent: atkReductionPercent,
          minAttackDamage: minAttackDamage,
          damagePerTick: 0,
          affectAllEnemies: true,
          color: 'rgba(217, 119, 6, 0.22)',
          accentColor: '#f59e0b',
          symbol: '🏜️',
          onTick: function (weather, state) {
            const liveSubsystems = resolveSubsystems(null, state);
            if (!liveSubsystems.EngineUnit && subsystems.EngineUnit) liveSubsystems.EngineUnit = subsystems.EngineUnit;
            if (!liveSubsystems.EngineArena && subsystems.EngineArena) liveSubsystems.EngineArena = subsystems.EngineArena;
            if (!liveSubsystems.EngineVFX && subsystems.EngineVFX) liveSubsystems.EngineVFX = subsystems.EngineVFX;
            applySandstormAttackReduction(weather, state, liveSubsystems);
          }
        };

        let weatherObj = null;
        if (EngineHazards && typeof EngineHazards.createWeather === 'function') {
          weatherObj = EngineHazards.createWeather(simulationState, weatherSpec);
        } else {
          weatherObj = registerFallbackSandstormWeather(caster, simulationState, weatherSpec, subsystems);
        }

        return {
          success: true,
          weatherType: 'sandstorm',
          duration: stormDuration,
          tickInterval: tickInterval,
          maxHealthDamagePercent: maxHealthDamagePercent,
          atkReductionPercent: atkReductionPercent,
          minAttackDamage: minAttackDamage,
          weather: weatherObj
        };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '039',
    name: 'Sandshaper',
    icon: '🏜️',
    role: 'artillery',
    description: "Pair behind tanks to summon a 10s global sandstorm dealing 10% max HP/s & -1.5% ATK/s (min 5) to all enemies, melting tanks & swarms. Weak vs divers, burst & silences.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High: attack_speed | Low: defense
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 320,
      health_current: 320,
      attack_damage: 15,
      attack_speed: 1.60,
      attack_range: 6,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 75,
      defense: 4
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 520,
      radius: 5,
      color: '#d97706',
      trailColor: '#f59e0b',
      particleColor: '#fde68a',
      symbol: '🏜️',
      sfxKey: 'magic_missile',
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