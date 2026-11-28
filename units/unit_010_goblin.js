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
    globalScope.Unit_010_Goblin = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const abilityData = {
    rage_tactics: {
      id: 'rage_tactics',
      ability_name: 'Rage Tactics',
      ability_description: 'Grants self +20% Attack Speed and +20% Damage for 12.0s per active unit in the lane.',
      type: 'active',
      targetType: 'self',
      excludeSelf: false,
      isSupport: true,
      cooldown: 15.0,              // Cooldown in seconds
      castRange: 3,                // Range in grid tiles (3 * 35 = 105px)
      sameLaneOnly: true,          // Counts units in the same lane
      isPhysical: true,            // Physical ability
      castDuration: 2.5,          // Wind-up duration in seconds for casting animation
      castAnimation: 'half_left_right_rotation',
      soundEffect: 'confirm',      // Built-in EngineAudio SFX key for ability_cast
      volume: 0.8,

      statusParams: {
        id: 'rage_tactics_buff',
        name: 'Rage Frenzy',
        type: 'buff',
        isBuff: true,
        isCrowdControl: false,
        stackingMode: 'REFRESH',
        duration: 12.0,
        tags: ['Buff']
      },

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;

        const opts = options || {};
        const EngineUnit = opts.EngineUnit ||
          (opts.engines && opts.engines.EngineUnit) ||
          (simulationState && simulationState.engines && simulationState.engines.EngineUnit) ||
          (simulationState && simulationState.EngineUnit) ||
          (typeof globalThis !== 'undefined' ? globalThis.EngineUnit : null);

        if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
          return !EngineUnit.isUnitInactive(caster);
        }

        if (caster.isDead || caster.despawned || caster.breached || caster.hasReachedZone) return false;
        if (caster.main_stats && typeof caster.main_stats.health_current === 'number') {
          return caster.main_stats.health_current > 0;
        }
        if (typeof caster.health_current === 'number') {
          return caster.health_current > 0;
        }
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        if (!caster) return { success: false, count: 0 };

        context = context || {};
        const ctxEngines = context.engines || {};
        const simEngines = (simulationState && simulationState.engines) || {};
        const gScope = typeof globalThis !== 'undefined' ? globalThis : {};

        const EngineStatus = context.EngineStatus || ctxEngines.EngineStatus || simEngines.EngineStatus || gScope.EngineStatus || null;
        const EngineUnit = context.EngineUnit || ctxEngines.EngineUnit || simEngines.EngineUnit || gScope.EngineUnit || null;
        const EngineArena = context.EngineArena || ctxEngines.EngineArena || simEngines.EngineArena || gScope.EngineArena || null;
        const EngineVFX = context.EngineVFX || ctxEngines.EngineVFX || simEngines.EngineVFX || gScope.EngineVFX || null;

        // Resolve AoE radius dynamically from mergedConfig.aoeParams.radius or mergedConfig.castRange (default 3 grid tiles = 105px)
        const rawRadius = (mergedConfig && mergedConfig.aoeParams && typeof mergedConfig.aoeParams.radius === 'number' && mergedConfig.aoeParams.radius > 0)
          ? mergedConfig.aoeParams.radius
          : ((mergedConfig && typeof mergedConfig.castRange === 'number' && mergedConfig.castRange > 0)
            ? mergedConfig.castRange
            : 3);

        const radiusPx = rawRadius <= 15
          ? ((EngineArena && typeof EngineArena.getPixelRange === 'function') ? EngineArena.getPixelRange(rawRadius) : rawRadius * 35)
          : rawRadius;

        const casterX = caster.x || 0;
        const casterY = caster.y || 0;

        // 1. Trigger Visual Banner, Telegraph, Multi-Layered Red Rage Particles & Shockwave
        const bannerPayload = {
          text: 'RAGE TACTICS',
          icon: '👺',
          caster: caster,
          duration: 1.2
        };
        if (typeof context.createBanner === 'function') {
          context.createBanner(bannerPayload);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerPayload);
        }

        const telegraphPayload = {
          shape: 'circle',
          x: casterX,
          y: casterY,
          radius: radiusPx,
          duration: 0.6,
          color: 'rgba(239, 68, 68, 0.4)',
          strokeColor: '#ef4444',
          caster: caster
        };
        if (typeof context.createTelegraph === 'function') {
          context.createTelegraph(telegraphPayload);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphPayload);
        }

        if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
          const outerColors = ['#ef4444', '#dc2626', '#f87171', '#b91c1c'];
          const outerCount = 16;
          for (let i = 0; i < outerCount; i++) {
            const baseAngle = (Math.PI * 2 * i) / outerCount;
            const angle = baseAngle + (Math.random() - 0.5) * 0.25;
            const speed = 90 + Math.random() * 90;
            const particleSize = 4 + Math.random() * 3;
            EngineVFX.spawnParticle(simulationState, {
              type: 'rage_burst',
              x: casterX + Math.cos(angle) * 8,
              y: casterY + Math.sin(angle) * 8,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              color: outerColors[i % outerColors.length],
              radius: particleSize,
              size: particleSize,
              alpha: 1.0,
              lifespan: 0.55 + Math.random() * 0.30,
              isBurst: true,
              stroke: true,
              strokeColor: '#7f1d1d',
              strokeWidth: 1.5
            });
          }

          const emberColors = ['#fca5a5', '#ef4444'];
          const emberCount = 7;
          for (let j = 0; j < emberCount; j++) {
            const emberSize = 3.5 + Math.random() * 1.5;
            EngineVFX.spawnParticle(simulationState, {
              type: 'rage_ember',
              x: casterX + (Math.random() - 0.5) * 28,
              y: casterY + (Math.random() - 0.5) * 20,
              vx: (Math.random() - 0.5) * 70,
              vy: -70 - Math.random() * 60,
              color: emberColors[j % emberColors.length],
              radius: emberSize,
              size: emberSize,
              alpha: 1.0,
              lifespan: 0.75,
              isBurst: true,
              stroke: true,
              strokeColor: '#7f1d1d',
              strokeWidth: 1.5
            });
          }
        }

        if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
          EngineVFX.spawnShockwave(simulationState, {
            shape: 'circle',
            x: casterX,
            y: casterY,
            radius: 18,
            maxRadius: radiusPx,
            color: '#ef4444',
            lineWidth: 3,
            alpha: 0.9,
            duration: 0.45
          });
        }

        // 2. Count active allied AND enemy units in the same lane
        const units = (simulationState && (simulationState.entities || simulationState.units))
          ? (simulationState.entities || simulationState.units)
          : [];
        let laneUnitCount = 0;

        units.forEach(function (unit) {
          const isInactive = (EngineUnit && typeof EngineUnit.isUnitInactive === 'function')
            ? EngineUnit.isUnitInactive(unit)
            : (!unit || Boolean(unit.isDead || unit.despawned || unit.breached || unit.hasReachedZone) ||
               (unit.main_stats && typeof unit.main_stats.health_current === 'number'
                 ? unit.main_stats.health_current <= 0
                 : (typeof unit.health_current === 'number' && unit.health_current <= 0)));
          if (isInactive) return;

          const sameLane = (EngineArena && typeof EngineArena.isSameLane === 'function')
            ? EngineArena.isSameLane(unit, caster)
            : (function () {
                const raw1 = String((unit && unit.lane) || '').trim().toLowerCase();
                const raw2 = String((caster && caster.lane) || '').trim().toLowerCase();
                const norm1 = (raw1.includes('left') || raw1 === '1') ? 'left' : ((raw1.includes('right') || raw1 === '2') ? 'right' : '');
                const norm2 = (raw2.includes('left') || raw2 === '1') ? 'left' : ((raw2.includes('right') || raw2 === '2') ? 'right' : '');
                if (!norm1 || !norm2) return true;
                return norm1 === norm2;
              })();

          if (sameLane) {
            laneUnitCount++;
          }
        });

        if (laneUnitCount < 1) laneUnitCount = 1;

        // 3. Calculate scaling multipliers (+20% attack speed, +20% attack damage per qualifying unit in lane)
        const atkSpeedMultiplier = 1.0 + (0.20 * laneUnitCount);
        const damageOutputMultiplier = 1.0 + (0.20 * laneUnitCount);

        const overrideStatusParams = (mergedConfig && mergedConfig.statusParams) || {};
        const statusConfig = Object.assign({
          id: 'rage_tactics_buff',
          name: 'Rage Frenzy',
          type: 'buff',
          isBuff: true,
          isCrowdControl: false,
          stackingMode: 'REFRESH',
          duration: 12.0,
          tags: ['Buff']
        }, overrideStatusParams, {
          id: 'rage_tactics_buff',
          name: overrideStatusParams.name || 'Rage Frenzy',
          type: 'buff',
          isBuff: true,
          isCrowdControl: false,
          stackingMode: overrideStatusParams.stackingMode || 'REFRESH',
          duration: (typeof overrideStatusParams.duration === 'number') ? overrideStatusParams.duration : 12.0,
          tags: Array.isArray(overrideStatusParams.tags) ? overrideStatusParams.tags : ['Buff'],
          modifiers: {
            attack_speedMult: atkSpeedMultiplier,
            damageOutputMult: damageOutputMultiplier
          }
        });

        // 4. Apply status buff ONLY to caster (self)
        if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
          EngineStatus.applyStatusEffect(caster, statusConfig, caster, simulationState);
        }

        // 5. Show enlarged fading floating percentage text on caster model
        const bonusPercent = laneUnitCount * 20;
        const bonusText = '+' + bonusPercent + '%';
        const casterUnitId = (EngineUnit && typeof EngineUnit.getUnitId === 'function')
          ? EngineUnit.getUnitId(caster)
          : (caster.instanceId || caster.id || null);

        const floatingTextPayload = {
          x: casterX,
          y: casterY - 20,
          text: bonusText,
          color: '#ef4444',
          fontSize: 34,
          scale: 1.15,
          strokeColor: '#000000',
          vx: 0,
          vy: -26,
          duration: 1.4,
          unitId: casterUnitId
        };

        if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
          EngineVFX.spawnFloatingText(simulationState, floatingTextPayload);
        } else if (typeof context.addFloatingText === 'function') {
          context.addFloatingText(floatingTextPayload);
        }

        return { success: true, count: laneUnitCount };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '010',
    name: 'Goblin',
    icon: '👺',
    role: 'bruiser',
    description: "Deploy front-row with summoners or tanks to boost himself per lane unit, countering swarms and ranged foes. Avoid 2v1s, high armor, burst, disarm, and slows.",
    
    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 350,
      health_current: 350,
      attack_damage: 50,
      attack_speed: 1.10,          // Basic attacks per second
      attack_range: 1,             // Grid units (1 grid = 35px, melee)
      attack_target_count: 1,      // Number of simultaneous targets hit
      attack_target_allowed: 'anything',
      movespeed: 100,              // Base velocity in px/sec
      defense: 10                  // Base armor rating (low defense)
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // Null for strictly melee units (attack_range <= 1)
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));
