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
    globalScope.Unit_038_Drake = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const DAMAGE_BAR_CAPACITY = 300;
  const AWAKENED_MODEL_SCALE_MULTIPLIER = 1.30;
  const AWAKENED_ATTACK_RANGE = 4;
  const AWAKENED_STAT_MULTIPLIER = 2.0;

  const DRACONIC_KING_PROJECTILE = {
    profile: 'linear',
    behavior: 'direct',
    speed: 520,
    radius: 10,
    size: 14,
    color: '#f97316',
    trailColor: '#ef4444',
    particleColor: '#facc15',
    symbol: '櫨',
    hasRibbon: true,
    trailType: 'ribbon',
    ribbonColor: '#ea580c',
    ribbonWidth: 10,
    ribbonLength: 10,
    sfxKey: 'projectile_launch'
  };

  /**
   * Resolves engine subsystems across execution context, simulation state, and global scope.
   * @param {Object} ctx - Execution context or options object.
   * @param {Object} simulationState - Active battle simulation state.
   * @returns {Object} Resolved subsystem references.
   */
  function resolveSubsystems(ctx, simulationState) {
    const contextObj = ctx || {};
    const ctxEngines = contextObj.engines || {};
    const simEngines = (simulationState && simulationState.engines) || {};
    const gThis = typeof globalThis !== 'undefined' ? globalThis : null;
    const win = typeof window !== 'undefined' ? window : null;
    const selfScope = typeof self !== 'undefined' ? self : null;
    const glob = typeof global !== 'undefined' ? global : null;

    function pick(name) {
      return contextObj[name] ||
             ctxEngines[name] ||
             simEngines[name] ||
             (simulationState && simulationState[name]) ||
             (gThis && gThis[name]) ||
             (win && win[name]) ||
             (selfScope && selfScope[name]) ||
             (glob && glob[name]) ||
             null;
    }

    return {
      EngineArena: pick('EngineArena'),
      EngineUnit: pick('EngineUnit'),
      EngineStatus: pick('EngineStatus'),
      EngineVFX: pick('EngineVFX'),
      EngineAudio: pick('EngineAudio')
    };
  }

  /**
   * Synchronizes damage bar state across root entity and wrapped `.unit` object if present.
   * @param {Object} caster - Drake unit entity.
   * @param {Object} barState - Damage bar descriptor.
   */
  function syncDamageBarState(caster, barState) {
    if (!caster || !barState) return;
    caster.damageBar = barState;
    caster.damageBarCurrent = barState.current;
    caster.damageBarMax = barState.max;

    if (caster.unit && typeof caster.unit === 'object' && caster.unit !== caster) {
      caster.unit.damageBar = barState;
      caster.unit.damageBarCurrent = barState.current;
      caster.unit.damageBarMax = barState.max;
    }
  }

  /**
   * Executes the permanent transformation from Drake into Draconic King once 300 damage is received.
   * @param {Object} caster - Drake unit entity.
   * @param {Object} awakeningState - Internal tracking state for Draconic Awakening.
   * @param {Object} simulationState - Active battle simulation state.
   * @param {Object} context - Execution context.
   */
  function transformToDraconicKing(caster, awakeningState, simulationState, context) {
    if (!caster || !awakeningState || awakeningState.isTransformed) return;

    const subsystems = resolveSubsystems(context, simulationState);
    const EngineUnit = subsystems.EngineUnit;
    const EngineVFX = subsystems.EngineVFX;
    const EngineAudio = subsystems.EngineAudio;

    const alive = (EngineUnit && typeof EngineUnit.isUnitAlive === 'function')
      ? EngineUnit.isUnitAlive(caster)
      : (!caster.isDead && !caster.despawned && !caster.breached && !caster.hasReachedZone &&
         ((caster.main_stats && typeof caster.main_stats.health_current === 'number')
           ? caster.main_stats.health_current > 0
           : (typeof caster.health_current === 'number' ? caster.health_current > 0 : true)));

    if (!alive) return;

    awakeningState.isTransformed = true;

    const unwrapped = (EngineUnit && typeof EngineUnit.unwrapUnit === 'function')
      ? EngineUnit.unwrapUnit(caster)
      : ((caster.unit && typeof caster.unit === 'object' && !Array.isArray(caster.unit)) ? caster.unit : caster);

    const targets = (unwrapped && unwrapped !== caster) ? [caster, unwrapped] : [caster];

    // 1. Update Form Identity (🐉 Draconic King)
    for (let i = 0; i < targets.length; i++) {
      targets[i].name = 'Draconic King';
      targets[i].icon = '🐉';
      targets[i]._isDraconicKing = true;
    }

    // 2. Increase Model Size by 40%
    const newScale = Number((awakeningState.initialScale * AWAKENED_MODEL_SCALE_MULTIPLIER).toFixed(4));
    const newRadius = Number((awakeningState.baseRadius * newScale).toFixed(2));

    for (let i = 0; i < targets.length; i++) {
      const u = targets[i];
      if (!u.model_config || typeof u.model_config !== 'object') {
        u.model_config = { radius: awakeningState.baseRadius, scale: newScale };
      } else {
        u.model_config.radius = awakeningState.baseRadius;
        u.model_config.scale = newScale;
      }
      u.scale = newScale;
      u.radius = newRadius;
    }

    // 3. Double Base Attack Damage & Attack Speed, and Set Attack Range to 4
    const doubledDamage = Math.round(awakeningState.initialAttackDamage * AWAKENED_STAT_MULTIPLIER);
    const doubledSpeed = Number((awakeningState.initialAttackSpeed * AWAKENED_STAT_MULTIPLIER).toFixed(4));

    for (let i = 0; i < targets.length; i++) {
      const u = targets[i];
      u.attack_damage = doubledDamage;
      u.attack_speed = doubledSpeed;
      u.attack_range = AWAKENED_ATTACK_RANGE;

      if (u.main_stats && typeof u.main_stats === 'object') {
        u.main_stats.attack_damage = doubledDamage;
        u.main_stats.attack_speed = doubledSpeed;
        u.main_stats.attack_range = AWAKENED_ATTACK_RANGE;
      }
      if (u.stats && typeof u.stats === 'object') {
        u.stats.attack_damage = doubledDamage;
        u.stats.attack_speed = doubledSpeed;
        u.stats.attack_range = AWAKENED_ATTACK_RANGE;
      }

      // Equip ranged fiery projectile for range-4 basic attacks
      u.projectile = { ...DRACONIC_KING_PROJECTILE };
    }

    // 4. Reset Current Health to Max Health
    const resolvedMaxHp = (EngineUnit && typeof EngineUnit.getHealthMax === 'function')
      ? EngineUnit.getHealthMax(caster)
      : (caster.main_stats?.health_max ?? caster.health_max ?? 375);
    const maxHp = (typeof resolvedMaxHp === 'number' && resolvedMaxHp > 0) ? resolvedMaxHp : 375;

    if (EngineUnit && typeof EngineUnit.syncHealth === 'function') {
      EngineUnit.syncHealth(caster, maxHp, maxHp);
    } else {
      for (let i = 0; i < targets.length; i++) {
        const u = targets[i];
        u.health_max = maxHp;
        u.health_current = maxHp;
        u.isDead = false;
        if (u.main_stats) {
          u.main_stats.health_max = maxHp;
          u.main_stats.health_current = maxHp;
        }
        if (u.stats) {
          u.stats.health_max = maxHp;
          u.stats.health_current = maxHp;
        }
      }
    }

    if (EngineUnit && typeof EngineUnit.syncStats === 'function') {
      EngineUnit.syncStats(caster);
    }

    // 5. Hide/Finalize Damage Bar Upon Awakening
    awakeningState.damageBar.current = awakeningState.capacity;
    awakeningState.damageBar.isAwakened = true;
    awakeningState.damageBar.visible = false;
    awakeningState.damageBar.active = false;
    syncDamageBarState(caster, awakeningState.damageBar);

    // 6. Transformation Visual & Spatial Audio Effects
    if (simulationState) {
      const createBannerFn = (context && context.createBanner) || (EngineVFX && EngineVFX.createBanner);
      if (typeof createBannerFn === 'function') {
        createBannerFn(simulationState, {
          text: 'DRACONIC AWAKENING',
          abilityName: 'DRACONIC AWAKENING',
          icon: '🐉',
          caster: caster,
          duration: 1.8
        });
      }

      const createTelegraphFn = (context && context.createTelegraph) || (EngineVFX && EngineVFX.createTelegraph);
      if (typeof createTelegraphFn === 'function') {
        createTelegraphFn(simulationState, {
          shape: 'circle',
          x: caster.x,
          y: caster.y,
          radius: newRadius + 30,
          duration: 0.7,
          color: 'rgba(249, 115, 22, 0.45)',
          strokeColor: '#facc15',
          caster: caster
        });
      }

      if (EngineVFX && typeof EngineVFX.spawnShockwave === 'function') {
        EngineVFX.spawnShockwave(simulationState, {
          shape: 'circle',
          x: caster.x,
          y: caster.y,
          radius: 20,
          maxRadius: 140,
          color: '#f97316',
          lineWidth: 4,
          duration: 0.45
        });
      }

      if (EngineVFX && typeof EngineVFX.spawnParticle === 'function') {
        for (let i = 0; i < 16; i++) {
          const angle = (Math.PI * 2 * i) / 16;
          const speed = 110 + (i % 4) * 35;
          EngineVFX.spawnParticle(simulationState, {
            type: 'impact_burst',
            x: caster.x,
            y: caster.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            color: i % 2 === 0 ? '#facc15' : '#ef4444',
            radius: 5,
            lifespan: 0.55
          });
        }
      }

      const floatingTextFn = (context && context.addFloatingText) || (EngineVFX && EngineVFX.spawnFloatingText);
      if (typeof floatingTextFn === 'function') {
        if (EngineVFX && typeof EngineVFX.spawnFloatingText === 'function') {
          EngineVFX.spawnFloatingText(simulationState, {
            text: 'DRACONIC KING!',
            x: caster.x,
            y: (caster.y || 0) - newRadius - 36,
            color: '#facc15',
            fontSize: 20,
            scale: 1.25,
            duration: 1.4,
            unitId: caster.instanceId || caster.id
          });
        } else {
          floatingTextFn(caster, 'DRACONIC KING!', '#facc15', simulationState);
        }
      }
    }

    if (EngineAudio && typeof EngineAudio.playSpatialSFX === 'function') {
      EngineAudio.playSpatialSFX('ability_cast', caster.x ?? 500, 1.0);
    }
  }

  /**
   * Idempotently initializes the Draconic Awakening damage bar and damage listener on Drake.
   */
  function initializeDraconicAwakening(caster, simulationState, context, mergedConfig) {
    if (!caster) return;

    if (!caster.passiveState || typeof caster.passiveState !== 'object') {
      caster.passiveState = {};
    }

    const pState = caster.passiveState.draconic_awakening || (caster.passiveState.draconic_awakening = {});
    if (pState.initialized && caster._draconicAwakeningState) {
      return;
    }

    const capacity = (mergedConfig && typeof mergedConfig.capacity === 'number' && mergedConfig.capacity > 0)
      ? mergedConfig.capacity
      : DAMAGE_BAR_CAPACITY;

    const baseRadius = (caster.model_config && typeof caster.model_config.radius === 'number' && caster.model_config.radius > 0)
      ? caster.model_config.radius
      : (typeof caster.radius === 'number' && caster.radius > 0 ? caster.radius : 45);
    const initialScale = (caster.model_config && typeof caster.model_config.scale === 'number' && caster.model_config.scale > 0)
      ? caster.model_config.scale
      : (typeof caster.scale === 'number' && caster.scale > 0 ? caster.scale : 1.0);

    const initialAttackDamage = (caster.main_stats && typeof caster.main_stats.attack_damage === 'number')
      ? caster.main_stats.attack_damage
      : (typeof caster.attack_damage === 'number' ? caster.attack_damage : 28);
    const initialAttackSpeed = (caster.main_stats && typeof caster.main_stats.attack_speed === 'number')
      ? caster.main_stats.attack_speed
      : (typeof caster.attack_speed === 'number' ? caster.attack_speed : 1.5);

    const damageBar = {
      id: 'draconic_awakening_bar',
      label: 'AWAKENING',
      current: 0,
      max: capacity,
      active: true,
      visible: true,
      isAwakened: false,
      color: '#f97316',
      fillColor: '#f59e0b',
      borderColor: '#fbbf24'
    };

    const awakeningState = {
      capacity: capacity,
      damageAccumulated: 0,
      isTransformed: false,
      baseRadius: baseRadius,
      initialScale: initialScale,
      initialAttackDamage: initialAttackDamage,
      initialAttackSpeed: initialAttackSpeed,
      damageBar: damageBar,
      previousOnDamageTaken: typeof caster.onDamageTaken === 'function' ? caster.onDamageTaken : null
    };

    pState.initialized = true;
    pState.awakeningState = awakeningState;
    caster._draconicAwakeningState = awakeningState;

    syncDamageBarState(caster, damageBar);

    // Attach damage listener (preserving any pre-existing onDamageTaken callback)
    const wrappedOnDamageTaken = function (damageInfo) {
      if (typeof awakeningState.previousOnDamageTaken === 'function') {
        awakeningState.previousOnDamageTaken.call(this, damageInfo);
      }

      if (awakeningState.isTransformed) return;

      const dealt = damageInfo && typeof damageInfo.damageDealt === 'number' && Number.isFinite(damageInfo.damageDealt)
        ? Math.max(0, damageInfo.damageDealt)
        : 0;

      if (dealt <= 0) return;

      awakeningState.damageAccumulated = Math.min(
        awakeningState.capacity,
        awakeningState.damageAccumulated + dealt
      );
      awakeningState.damageBar.current = awakeningState.damageAccumulated;
      syncDamageBarState(caster, awakeningState.damageBar);

      if (awakeningState.damageAccumulated >= awakeningState.capacity) {
        transformToDraconicKing(caster, awakeningState, simulationState, context);
      }
    };

    wrappedOnDamageTaken._isDraconicAwakeningHook = true;
    caster.onDamageTaken = wrappedOnDamageTaken;
    if (caster.unit && typeof caster.unit === 'object' && caster.unit !== caster) {
      caster.unit.onDamageTaken = wrappedOnDamageTaken;
    }

    // Register non-dispellable passive status marker so status inspectors see Draconic Awakening
    const subsystems = resolveSubsystems(context, simulationState);
    if (subsystems.EngineStatus && typeof subsystems.EngineStatus.applyStatusEffect === 'function') {
      subsystems.EngineStatus.applyStatusEffect(caster, {
        id: 'draconic_awakening_tracker',
        name: 'Draconic Awakening',
        type: 'passive',
        isPermanent: true,
        stackingMode: 'REFRESH',
        tags: ['Passive', 'DraconicAwakening']
      }, caster, simulationState);
    }
  }

  const abilityData = {
    draconic_awakening: {
      id: 'draconic_awakening',
      ability_name: 'Draconic Awakening',
      ability_description: "Passively charges a 300-damage bar as self takes damage; at 100%, transforms into Draconic King, restoring full HP, setting Attack Range to 4, and doubling Attack Damage and Attack Speed.",
      type: 'passive',
      isPassive: true,
      condition: 'always-on',
      cooldown: 0,
      castRange: 0,
      sameLaneOnly: false,
      capacity: DAMAGE_BAR_CAPACITY,
      soundEffect: null,

      execute: function (caster, target, simulationState, context, mergedConfig) {
        initializeDraconicAwakening(caster, simulationState, context, mergedConfig);
        return { success: true };
      },

      onActivate: function (caster, simulationState, passiveState, mergedConfig, context) {
        initializeDraconicAwakening(caster, simulationState, context, mergedConfig);
      },

      onUpdate: function (caster, simulationState, passiveState, mergedConfig) {
        const awakeningState = (passiveState && passiveState.awakeningState) || (caster && caster._draconicAwakeningState);
        if (caster && awakeningState && awakeningState.damageBar) {
          syncDamageBarState(caster, awakeningState.damageBar);
        }
      },

      onDeactivate: function (caster, simulationState, passiveState) {
        if (!caster) return;
        const awakeningState = (passiveState && passiveState.awakeningState) || caster._draconicAwakeningState;

        if (awakeningState && awakeningState.damageBar) {
          awakeningState.damageBar.active = false;
          awakeningState.damageBar.visible = false;
          syncDamageBarState(caster, awakeningState.damageBar);
        }

        if (caster.onDamageTaken && caster.onDamageTaken._isDraconicAwakeningHook) {
          caster.onDamageTaken = awakeningState ? awakeningState.previousOnDamageTaken : null;
        }
        if (caster.unit && caster.unit.onDamageTaken && caster.unit.onDamageTaken._isDraconicAwakeningHook) {
          caster.unit.onDamageTaken = awakeningState ? awakeningState.previousOnDamageTaken : null;
        }

        if (passiveState) {
          passiveState.initialized = false;
        }
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '038',
    name: 'Drake',
    icon: '🐲',
    role: 'bruiser',
    description: "Pair frontline with healers; after taking 300 damage, awakens into Draconic King at full HP with range 4 & 2x AD/AS, winning skirmishes. Weak vs burst, CC & disarms.",
    
    // -------------------------------------------------------------------------
    // MAIN COMBAT STATS (main_stats)
    // High: attack_speed | Low: attack_damage, attack_range (melee)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 375,
      health_current: 375,
      attack_damage: 40,
      attack_speed: 0.9,
      attack_range: 1,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 75,
      defense: 40
    },

    // -------------------------------------------------------------------------
    // MODEL CONFIGURATION (model_config)
    // -------------------------------------------------------------------------
    model_config: {
      radius: 45,
      scale: 1.0
    },

    // -------------------------------------------------------------------------
    // DEFAULT BASIC ATTACK PROJECTILE
    // Null initially while melee (attack_range: 1); populated upon awakening
    // -------------------------------------------------------------------------
    projectile: null,

    // -------------------------------------------------------------------------
    // INLINE ABILITY DEFINITIONS
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));