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
    globalScope.Unit_012_Sprite = unitModule;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // Helper: Safely resolve engine subsystems across execution context, state, and global scopes
  function resolveSubsystem(name, context, state) {
    if (context && context[name]) return context[name];
    if (context && context.engines && context.engines[name]) return context.engines[name];
    if (state && state.engines && state.engines[name]) return state.engines[name];
    if (state && state[name]) return state[name];
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    if (typeof self !== 'undefined' && self[name]) return self[name];
    if (typeof global !== 'undefined' && global[name]) return global[name];
    return null;
  }

  // Fallback Helper: Determine whether a target unit is currently stealthed when EngineTargeting is unavailable
  function isUnitStealthed(unit) {
    if (!unit || typeof unit !== 'object') return false;

    if (
      Boolean(
        unit.isStealthed ||
        unit.stealth ||
        (unit.main_stats && unit.main_stats.isStealthed) ||
        (unit.stats && unit.stats.isStealthed)
      )
    ) {
      return true;
    }

    if (Array.isArray(unit.statusEffects)) {
      for (let i = 0; i < unit.statusEffects.length; i++) {
        const s = unit.statusEffects[i];
        if (!s || typeof s !== 'object') continue;
        if (s.isStealthed === true) return true;
        const statusId = String(s.id || '').toLowerCase();
        if (statusId === 'stealth' || statusId === 'ghostly_form_stealth') return true;
        if (Array.isArray(s.tags)) {
          for (let j = 0; j < s.tags.length; j++) {
            if (String(s.tags[j] || '').toLowerCase() === 'stealth') {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  // Movement Slow Status Definition
  const SPRITE_SLOW_STATUS = {
    id: 'sprite_slow',
    name: 'Sprite Slow',
    type: 'debuff',
    isDebuff: true,
    stackingMode: 'REFRESH',
    duration: 2.5,
    tags: ['Debuff', 'Slow', 'Movement'],
    modifiers: { movespeedMult: 0.65 }
  };

  // Shared Projectile Impact Handler for Sprite & Twin Sprites
  function handleSpriteProjectileImpact(proj, fallbackAttacker, hitUnit, state) {
    if (!hitUnit) return;

    const EngineUnit = resolveSubsystem('EngineUnit', null, state);
    const EngineTargeting = resolveSubsystem('EngineTargeting', null, state);
    const EngineCombat = resolveSubsystem('EngineCombat', null, state);
    const EngineStatus = resolveSubsystem('EngineStatus', null, state);

    // Canonical vitality check
    if (EngineUnit && typeof EngineUnit.isUnitAlive === 'function') {
      if (!EngineUnit.isUnitAlive(hitUnit)) return;
    } else {
      const isAlive = !hitUnit.isDead &&
                      !hitUnit.despawned &&
                      (!hitUnit.main_stats || hitUnit.main_stats.health_current > 0);
      if (!isAlive) return;
    }

    const attacker = (proj && proj.source) || fallbackAttacker || null;
    const observer = attacker || (proj && proj.team) || null;

    // Canonical targetability check (stealth, untargetable, invulnerable)
    if (EngineTargeting && typeof EngineTargeting.isTargetable === 'function') {
      if (!EngineTargeting.isTargetable(hitUnit, observer)) return;
    } else if (isUnitStealthed(hitUnit)) {
      return;
    }

    const damageAmount = (proj && typeof proj.damage === 'number')
      ? proj.damage
      : (attacker && attacker.main_stats && typeof attacker.main_stats.attack_damage === 'number'
          ? attacker.main_stats.attack_damage
          : (attacker && typeof attacker.attack_damage === 'number' ? attacker.attack_damage : 15));

    // Apply damage through authoritative EngineCombat pipeline
    if (EngineCombat && typeof EngineCombat.calculateAndApplyDamage === 'function') {
      EngineCombat.calculateAndApplyDamage(
        attacker,
        hitUnit,
        { baseDamageOverride: damageAmount },
        state
      );
    }

    // Apply Movement Slow status effect
    if (EngineStatus && typeof EngineStatus.applyStatusEffect === 'function') {
      EngineStatus.applyStatusEffect(hitUnit, SPRITE_SLOW_STATUS, attacker, state);
    }
  }

  const abilityData = {
    twin_sprites: {
      id: 'twin_sprites',
      ability_name: 'Twin Sprites',
      ability_description: 'Once per battle, summons 2 Twin Sprites with identical stats whose attacks slow enemy Move Speed by 35% for 2.5s.',
      cooldown: 0,
      castRange: 0,
      sameLaneOnly: false,
      isPhysical: false,
      soundEffect: 'ability_cast',
      volume: 0.8,

      summonParams: {
        minionType: 'twin_sprite',
        maxMinions: 2,
        minionCapBehavior: 'REPLACE_OLDEST',
        hpScalingRatio: 0,
        atkScalingRatio: 0
      },

      statusParams: SPRITE_SLOW_STATUS,

      canCast: function (caster, target, simulationState, options, mergedConfig) {
        if (!caster) return false;

        const EngineUnit = resolveSubsystem('EngineUnit', null, simulationState);
        if (EngineUnit && typeof EngineUnit.isUnitInactive === 'function') {
          if (EngineUnit.isUnitInactive(caster)) return false;
        } else if (caster.isDead || caster.despawned) {
          return false;
        }

        if (caster._twinSpritesCasted || caster.hasCastedTwinSprites) return false;
        return true;
      },

      execute: function (caster, target, simulationState, context, mergedConfig) {
        const EngineSummon = resolveSubsystem('EngineSummon', context, simulationState);
        const EngineUnit = resolveSubsystem('EngineUnit', context, simulationState);
        const EngineVFX = resolveSubsystem('EngineVFX', context, simulationState);

        // Once-Per-Battle Enforcement
        caster._twinSpritesCasted = true;

        // Visual Feedback (Audio is handled once by EngineAbilities via mergedConfig.soundEffect)
        const bannerParams = {
          text: 'TWIN SPRITES',
          icon: '🧚',
          caster: caster,
          duration: 1.2
        };
        if (context && typeof context.createBanner === 'function') {
          context.createBanner(bannerParams);
        } else if (EngineVFX && typeof EngineVFX.createBanner === 'function') {
          EngineVFX.createBanner(simulationState, bannerParams);
        }

        const telegraphParams = {
          shape: 'circle',
          x: caster.x,
          y: caster.y,
          radius: 105,
          duration: 0.8,
          color: 'rgba(244, 114, 182, 0.4)',
          caster: caster
        };
        if (context && typeof context.createTelegraph === 'function') {
          context.createTelegraph(telegraphParams);
        } else if (EngineVFX && typeof EngineVFX.createTelegraph === 'function') {
          EngineVFX.createTelegraph(simulationState, telegraphParams);
        }

        // Resolve Caster Primary & Secondary Stats for Identical Cloning
        const mainStats = (caster && caster.main_stats) || {};
        const secondaryStats = (caster && caster.secondary_stats) || {};

        const casterHealthMax = (EngineUnit && typeof EngineUnit.getHealthMax === 'function' && EngineUnit.getHealthMax(caster) > 0)
          ? EngineUnit.getHealthMax(caster)
          : (typeof mainStats.health_max === 'number' && mainStats.health_max > 0
              ? mainStats.health_max
              : (typeof caster.health_max === 'number' && caster.health_max > 0 ? caster.health_max : 200));

        const casterAttackDamage = typeof mainStats.attack_damage === 'number'
          ? mainStats.attack_damage
          : (typeof caster.attack_damage === 'number' ? caster.attack_damage : 15);

        const casterAttackSpeed = typeof mainStats.attack_speed === 'number'
          ? mainStats.attack_speed
          : (typeof caster.attack_speed === 'number' ? caster.attack_speed : 0.95);

        const casterAttackRange = typeof mainStats.attack_range === 'number'
          ? mainStats.attack_range
          : (typeof caster.attack_range === 'number' ? caster.attack_range : 12);

        const casterDefense = typeof mainStats.defense === 'number'
          ? mainStats.defense
          : (typeof caster.defense === 'number' ? caster.defense : 8);

        const casterMovespeed = typeof mainStats.movespeed === 'number'
          ? mainStats.movespeed
          : (typeof caster.movespeed === 'number' ? caster.movespeed : 60);

        const casterAttackTargetCount = typeof mainStats.attack_target_count === 'number'
          ? mainStats.attack_target_count
          : (typeof caster.attack_target_count === 'number' ? caster.attack_target_count : 1);

        const casterAttackTargetAllowed = typeof mainStats.attack_target_allowed === 'string'
          ? mainStats.attack_target_allowed
          : (typeof caster.attack_target_allowed === 'string' ? caster.attack_target_allowed : 'anything');

        const casterTenacity = typeof secondaryStats.tenacity === 'number'
          ? secondaryStats.tenacity
          : (typeof caster.tenacity === 'number' ? caster.tenacity : 0);

        const casterCritChance = typeof secondaryStats.critChance === 'number'
          ? secondaryStats.critChance
          : (typeof caster.critChance === 'number' ? caster.critChance : 0);

        const casterCritMultiplier = typeof secondaryStats.critMultiplier === 'number'
          ? secondaryStats.critMultiplier
          : (typeof caster.critMultiplier === 'number' ? caster.critMultiplier : 1.5);

        const casterDodgeChance = typeof secondaryStats.dodgeChance === 'number'
          ? secondaryStats.dodgeChance
          : (typeof caster.dodgeChance === 'number' ? caster.dodgeChance : 0);

        const casterLifesteal = typeof secondaryStats.lifesteal === 'number'
          ? secondaryStats.lifesteal
          : (typeof caster.lifesteal === 'number' ? caster.lifesteal : 0);

        const casterSiegeMultiplier = typeof secondaryStats.siegeMultiplier === 'number'
          ? secondaryStats.siegeMultiplier
          : (typeof caster.siegeMultiplier === 'number' ? caster.siegeMultiplier : 1.0);

        // Spawn 2 Identical Twin Sprites
        if (EngineSummon && typeof EngineSummon.spawnMinion === 'function') {
          const numSprites = 2;

          for (let i = 0; i < numSprites; i++) {
            EngineSummon.spawnMinion(simulationState, caster, {
              minionType: 'twin_sprite',
              name: 'Twin Sprite',
              icon: '🧚',
              maxMinions: 2,
              minionCapBehavior: 'REPLACE_OLDEST',
              hpScalingRatio: 0,
              atkScalingRatio: 0,
              health_max: casterHealthMax,
              health_current: casterHealthMax,
              attack_damage: casterAttackDamage,
              attack_speed: casterAttackSpeed,
              attack_range: casterAttackRange,
              defense: casterDefense,
              movespeed: casterMovespeed,
              attack_target_count: casterAttackTargetCount,
              attack_target_allowed: casterAttackTargetAllowed,
              tenacity: casterTenacity,
              critChance: casterCritChance,
              critMultiplier: casterCritMultiplier,
              dodgeChance: casterDodgeChance,
              lifesteal: casterLifesteal,
              siegeMultiplier: casterSiegeMultiplier,
              spawnOffset: {
                x: (i === 0 ? -30 : 30),
                y: (Math.random() - 0.5) * 20
              },
              tetherMode: 'BODYGUARD',
              behavior: 'evasive_distractor',
              projectile: {
                speed: 420,
                radius: 5,
                color: '#f472b6',
                trailColor: '#fbcfe8',
                particleColor: '#ec4899',
                symbol: '✨',
                sfxKey: 'ranged_attack',
                soundEffect: 'ranged_attack',
                profile: 'homing',
                behavior: 'direct',
                onImpact: function (hitUnit, state) {
                  handleSpriteProjectileImpact(this, caster, hitUnit, state);
                }
              }
            });
          }
        }

        return { success: true };
      }
    }
  };

  return {
    // -------------------------------------------------------------------------
    // 1. ROOT IDENTIFICATION & METADATA
    // -------------------------------------------------------------------------
    id: '012',
    name: 'Sprite',
    icon: '🧚',
    role: 'summoner',
    description: "Pair behind tanks to spawn 2 identical bodyguard clones that slow melee & single-target foes from 12 tiles. Weak to AoE, piercing, divers & stealth.",

    // -------------------------------------------------------------------------
    // 2. MAIN COMBAT STATS (main_stats)
    // -------------------------------------------------------------------------
    main_stats: {
      health_max: 200,
      health_current: 200,
      attack_damage: 15,
      attack_speed: 0.95,
      attack_range: 12,
      attack_target_count: 1,
      attack_target_allowed: 'anything',
      movespeed: 60,
      defense: 8
    },

    // -------------------------------------------------------------------------
    // 3. DEFAULT BASIC ATTACK PROJECTILE (projectile)
    // -------------------------------------------------------------------------
    projectile: {
      speed: 420,
      radius: 5,
      color: '#f472b6',
      trailColor: '#fbcfe8',
      particleColor: '#ec4899',
      symbol: '🧚',
      sfxKey: 'ranged_attack',
      soundEffect: 'ranged_attack',
      profile: 'homing',
      behavior: 'direct',
      onImpact: function (hitUnit, state) {
        handleSpriteProjectileImpact(this, null, hitUnit, state);
      }
    },

    // -------------------------------------------------------------------------
    // 4. INLINE ABILITY DEFINITIONS (ability)
    // -------------------------------------------------------------------------
    ability: abilityData
  };
}));