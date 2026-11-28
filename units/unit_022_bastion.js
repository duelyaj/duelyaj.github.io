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
    globalScope.Unit_022_Bastion = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Normalizes team/owner string into canonical 'user' or 'enemy',
   * delegating to EngineArena.getNormalizedTeam when available.
   *
   * @param {Object} unit - Unit entity object.
   * @param {Object|null} EngineArenaRef - Optional EngineArena subsystem reference.
   * @returns {'user'|'enemy'} Normalized owner team identifier.
   */
  function normalizeOwnerTeam(unit, EngineArenaRef) {
    if (EngineArenaRef && typeof EngineArenaRef.getNormalizedTeam === 'function') {
      const normalized = EngineArenaRef.getNormalizedTeam(unit);
      if (normalized) {
        return normalized;
      }
      return 'user';
    }
    if (!unit) return 'user';
    const raw = String(unit.team || unit.side || 'user').trim().toLowerCase();
    if (raw === 'enemy' || raw === 'ai') return 'enemy';
    return 'user';
  }

  const abilityData = {
    stone_barricade: {
      id: 'stone_barricade',
      ability_name: 'Stone Barricade',
      ability_description: 'Raises a one-way stone wall across both lanes for 20.0s that blocks enemy units while allowing allied units to pass through.',
      cooldown: 50.0,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: true,
      soundEffect: 'confirm',
      volume: 1.0,
      wallDuration: 20.0,
      wallThickness: 24,
      centerOffsetRatio: 0.10,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;
        const EngineUnit = (simulationState && simulationState.engines && simulationState.engines.EngineUnit) ||
                           (typeof globalThis !== 'undefined' && globalThis.EngineUnit) ||
                           null;

        if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
          return Boolean(EngineUnit.isUnitAlive(caster));
        }

        if (caster.isDead || caster.despawned) return false;
        const curHp = caster.main_stats?.health_current ?? caster.health_current ?? 0;
        if (curHp <= 0) return false;
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const ctx = context || {};
        const cfg = mergedConfig || {};

        const EngineHazards = ctx.EngineHazards || (ctx.engines && ctx.engines.EngineHazards) || (typeof globalThis !== 'undefined' && globalThis.EngineHazards) || null;
        const EngineVFX = ctx.EngineVFX || (ctx.engines && ctx.engines.EngineVFX) || (typeof globalThis !== 'undefined' && globalThis.EngineVFX) || null;
        const EngineArena = ctx.EngineArena || (ctx.engines && ctx.engines.EngineArena) || (typeof globalThis !== 'undefined' && globalThis.EngineArena) || null;
        const EngineUnit = ctx.EngineUnit || (ctx.engines && ctx.engines.EngineUnit) || (typeof globalThis !== 'undefined' && globalThis.EngineUnit) || null;

        // 1. Resolve Virtual Arena Dimensions & Owner-Relative Wall Position
        // Virtual Arena: 1000 x 1250 (centerY = 625; 10% height offset = 125)
        // User side is bottom (y = 1250) -> 10% below center = 625 + 125 = 750
        // Enemy side is top (y = 0) -> 10% above center = 625 - 125 = 500
        const defaultWidth = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.WIDTH) || 1000;
        const defaultHeight = (EngineArena && EngineArena.VIRTUAL_BOUNDS && EngineArena.VIRTUAL_BOUNDS.HEIGHT) || 1250;
        const arenaWidth = (simulationState && ((simulationState.arena && simulationState.arena.width) || simulationState.arenaWidth)) || defaultWidth;
        const arenaHeight = (simulationState && ((simulationState.arena && simulationState.arena.height) || simulationState.arenaHeight)) || defaultHeight;
        const centerY = arenaHeight * 0.5;
        const offsetRatio = typeof cfg.centerOffsetRatio === 'number' ? cfg.centerOffsetRatio : 0.10;
        const offsetDistance = arenaHeight * offsetRatio;

        const ownerTeam = normalizeOwnerTeam(caster, EngineArena);
        const wallY = ownerTeam === 'user'
          ? (centerY + offsetDistance)
          : (centerY - offsetDistance);

        const wallDuration = typeof cfg.wallDuration === 'number' ? cfg.wallDuration : 10.0;
        const wallThickness = typeof cfg.wallThickness === 'number' ? cfg.wallThickness : 24;
        const casterId = caster
          ? ((EngineUnit && typeof EngineUnit.getUnitId === 'function')
              ? EngineUnit.getUnitId(caster)
              : (caster.instanceId || caster.id || null))
          : null;

        const wallStrokeColor = ownerTeam === 'user' ? '#60a5fa' : '#f87171';

        // 2. Expire Prior Active Barricades Belonging to the Same Caster
        if (simulationState && Array.isArray(simulationState.barricades)) {
          for (let i = 0; i < simulationState.barricades.length; i++) {
            const existing = simulationState.barricades[i];
            if (!existing || existing.expired || existing.isDead) continue;

            const existingSourceId = existing.source
              ? ((EngineUnit && typeof EngineUnit.getUnitId === 'function')
                  ? EngineUnit.getUnitId(existing.source)
                  : (existing.source.instanceId || existing.source.id || null))
              : null;

            const isSameCaster = Boolean(
              (caster && existing.source === caster) ||
              (casterId !== null && (existing.casterId === casterId || existingSourceId === casterId))
            );

            if (isSameCaster) {
              existing.expired = true;
              existing.isDead = true;
              existing.active = false;
              existing.duration = 0;
              existing.life = 0;
            }
          }
        }

        // 3. Create One-Way Barricade via EngineHazards.createBarricade
        const barricadeConfig = {
          source: caster,
          team: ownerTeam,
          ownerTeam: ownerTeam,
          passableByTeam: ownerTeam,
          y: wallY,
          startX: 0,
          endX: arenaWidth,
          thickness: wallThickness,
          duration: wallDuration,
          life: wallDuration,
          fillColor: '#78716c',
          strokeColor: wallStrokeColor,
          symbol: '🧱'
        };

        let barricade = null;
        if (EngineHazards && typeof EngineHazards.createBarricade === 'function') {
          barricade = EngineHazards.createBarricade(simulationState, barricadeConfig);
        } else if (simulationState) {
          if (!Array.isArray(simulationState.barricades)) {
            simulationState.barricades = [];
          }
          barricade = {
            id: 'barricade_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now(),
            source: caster,
            y: wallY,
            startX: 0,
            endX: arenaWidth,
            thickness: wallThickness,
            passableByTeam: ownerTeam,
            ownerTeam: ownerTeam,
            team: ownerTeam,
            duration: wallDuration,
            life: wallDuration,
            elapsed: 0,
            fillColor: '#78716c',
            strokeColor: wallStrokeColor,
            symbol: '🧱',
            active: true,
            expired: false,
            isDead: false
          };
          simulationState.barricades.push(barricade);
        }

        // 4. Visual Effects via EngineVFX (Banner, Rectangular Telegraph, Shockwave & Stone Dust Particles)
        if (simulationState) {
          const bannerParams = {
            text: (cfg.ability_name || 'STONE BARRICADE').toUpperCase(),
            icon: (caster && caster.icon) || '🧱',
            caster: caster,
            duration: 1.5
          };
          if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
            EngineVFX.createBanner(simulationState, bannerParams);
          } else if (typeof ctx.createBanner === 'function') {
            ctx.createBanner(bannerParams);
          }

          // Note: In EngineRendering.drawTelegraph, rectangle rotates by (angle - Math.PI / 2),
          // so angle: 0 with width: wallThickness and height: arenaWidth spans horizontally from x=0 to x=1000 centered at y=wallY.
          const telegraphParams = {
            shape: 'rectangle',
            caster: caster,
            x: 0,
            y: wallY,
            angle: 0,
            width: wallThickness,
            height: arenaWidth,
            color: ownerTeam === 'user' ? 'rgba(59, 130, 246, 0.25)' : 'rgba(239, 68, 68, 0.25)',
            strokeColor: wallStrokeColor,
            solidStroke: true,
            fadeOut: true,
            duration: wallDuration,
            maxDuration: wallDuration
          };
          if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
            EngineVFX.createTelegraph(simulationState, telegraphParams);
          } else if (typeof ctx.createTelegraph === 'function') {
            ctx.createTelegraph(telegraphParams);
          }

          const shockwaveParams = {
            shape: 'circle',
            x: arenaWidth * 0.5,
            y: wallY,
            radius: 20,
            maxRadius: 140,
            expandSpeed: 140 / 0.45,
            color: wallStrokeColor,
            alpha: 0.85,
            lineWidth: 3.0,
            duration: 0.45
          };
          if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
            EngineVFX.spawnShockwave(simulationState, shockwaveParams);
          } else {
            if (!Array.isArray(simulationState.shockwaves)) {
              simulationState.shockwaves = [];
            }
            simulationState.shockwaves.push({
              x: shockwaveParams.x,
              y: shockwaveParams.y,
              radius: shockwaveParams.radius,
              maxRadius: shockwaveParams.maxRadius,
              expandSpeed: shockwaveParams.expandSpeed,
              color: shockwaveParams.color,
              alpha: shockwaveParams.alpha,
              lineWidth: shockwaveParams.lineWidth,
              duration: shockwaveParams.duration,
              maxLife: shockwaveParams.duration,
              elapsed: 0,
              active: true,
              expired: false
            });
          }

          const stoneColors = ['#78716c', '#a8a29e', '#d6d3d1', wallStrokeColor];
          const particleCount = 24;
          for (let i = 0; i < particleCount; i++) {
            const px = ((i + 0.5) / particleCount) * arenaWidth;
            const py = wallY + (Math.random() - 0.5) * wallThickness;
            const particleParams = {
              type: 'impact_burst',
              x: px,
              y: py,
              vx: (Math.random() - 0.5) * 40,
              vy: (ownerTeam === 'user' ? -1 : 1) * (25 + Math.random() * 45),
              radius: 2.5 + Math.random() * 2.5,
              color: stoneColors[i % stoneColors.length],
              alpha: 0.95,
              lifespan: 0.45 + Math.random() * 0.25
            };
            if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
              EngineVFX.spawnParticle(simulationState, particleParams);
            } else {
              if (!Array.isArray(simulationState.particles)) {
                simulationState.particles = [];
              }
              simulationState.particles.push({
                x: particleParams.x,
                y: particleParams.y,
                vx: particleParams.vx,
                vy: particleParams.vy,
                radius: particleParams.radius,
                color: particleParams.color,
                alpha: particleParams.alpha,
                lifespan: particleParams.lifespan,
                elapsed: 0,
                isBurst: true,
                active: true
              });
            }
          }
        }

        return { success: true, barricade: barricade };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '022',
    name: 'Bastion',
    icon: '🧱',
    role: 'tank',
    description: "Pair with backline artillery to raise a 16 seconds cross-arena one-way wall that halts melee pushes. Weak vs ranged snipers, artillery, disarms & 50s cooldown.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // High stats: health_max
    // Low stats: attack_damage, attack_speed, attack_range (melee), movespeed
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 1000,
      health_current: 1000,
      attack_damage: 25,
      attack_speed: 0.5,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 55,
      defense: 110
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Melee tank unit (attack_range = 1) -> projectile is null
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));