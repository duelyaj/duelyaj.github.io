/**
 * engine_combat.js - Combat Calculations & Formulas Engine
 * 
 * Sole responsibility:
 * - Defense mitigation math (positive defense reduction & negative defense shred)
 * - Compound damage output and damage taken multipliers (delegating passive Fortress Bulwark mitigation lookup to EnginePassives)
 * - Critical strike chance rolls and multiplier calculations
 * - Execution threshold evaluation and bonus damage/instant kill resolution
 * - Healing power multipliers, target heal reception, and overheal capping (synchronizing health via EngineUnit)
 * - Shield absorption depletion pipeline and Undying minimum HP capping (synchronizing health/isDead via EngineUnit)
 * - Stage breach damage calculations with siege multipliers and damage zone attacks (including attached units permitted to attack the damage zone)
 * - Attack interval and effective movement speed calculations
 * - Master combat frame loop execution and basic melee/ranged attack execution
 *   (delegating target acquisition to EngineTargeting, vitality/health checks to EngineUnit,
 *    CC/control flags to EngineStatus, and lane/distance/range helpers to EngineArena)
 */

(function (root, factory) {
  const engine = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () { return engine; });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = engine;
  }

  const globalScope = (typeof root !== 'undefined' && root) || 
                      (typeof globalThis !== 'undefined' && globalThis) || 
                      (typeof window !== 'undefined' && window) ||
                      (typeof self !== 'undefined' && self) ||
                      (typeof global !== 'undefined' && global);

  if (globalScope) { globalScope.EngineCombat = engine; }
  if (typeof globalThis !== 'undefined') { globalThis.EngineCombat = engine; }
  if (typeof window !== 'undefined') { window.EngineCombat = engine; }
  if (typeof self !== 'undefined') { self.EngineCombat = engine; }
  if (typeof global !== 'undefined') { global.EngineCombat = engine; }
}(this, function () {

  const globalScope = (typeof globalThis !== 'undefined' && globalThis) || 
                      (typeof self !== 'undefined' && self) || 
                      (typeof window !== 'undefined' && window) || 
                      (typeof global !== 'undefined' && global) ||
                      {};

  const SUBSYSTEM_FILE_MAP = {
    EngineTargeting: './engine_targeting.js',
    EnginePassives: './engine_passives.js',
    EngineArena: './engine_arena.js',
    EngineUnit: './engine_unit.js',
    EngineStatus: './engine_status.js',
    EngineAbilities: './engine_abilities.js',
    EngineProjectile: './engine_projectile.js'
  };

  /**
   * Resolves a peer engine subsystem from explicit engineRefs, simulationState, global scopes,
   * lexical bindings, or CommonJS require fallback.
   *
   * @param {string} name - Subsystem identifier (e.g. 'EngineTargeting', 'EnginePassives', 'EngineArena', 'EngineUnit').
   * @param {Object} [simulationState] - Optional active battle simulation state.
   * @param {Object} [engineRefs] - Optional explicit subsystem references map.
   * @returns {Object|null} Resolved subsystem module or null.
   */
  function resolveEngine(name, simulationState, engineRefs) {
    if (engineRefs && engineRefs[name]) {
      return engineRefs[name];
    }
    if (simulationState && typeof simulationState === 'object') {
      if (simulationState.engines && simulationState.engines[name]) {
        return simulationState.engines[name];
      }
      if (simulationState[name]) {
        return simulationState[name];
      }
    }
    if (typeof globalThis !== 'undefined' && globalThis[name]) {
      return globalThis[name];
    }
    if (typeof window !== 'undefined' && window[name]) {
      return window[name];
    }
    if (typeof self !== 'undefined' && self[name]) {
      return self[name];
    }
    if (typeof global !== 'undefined' && global[name]) {
      return global[name];
    }
    if (globalScope && globalScope[name]) {
      return globalScope[name];
    }

    if (name === 'EngineTargeting' && typeof EngineTargeting !== 'undefined') return EngineTargeting;
    if (name === 'EnginePassives' && typeof EnginePassives !== 'undefined') return EnginePassives;
    if (name === 'EngineArena' && typeof EngineArena !== 'undefined') return EngineArena;
    if (name === 'EngineUnit' && typeof EngineUnit !== 'undefined') return EngineUnit;
    if (name === 'EngineStatus' && typeof EngineStatus !== 'undefined') return EngineStatus;
    if (name === 'EngineAbilities' && typeof EngineAbilities !== 'undefined') return EngineAbilities;
    if (name === 'EngineProjectile' && typeof EngineProjectile !== 'undefined') return EngineProjectile;

    if (typeof require === 'function' && SUBSYSTEM_FILE_MAP[name]) {
      try {
        return require(SUBSYSTEM_FILE_MAP[name]);
      } catch (e) {
        return null;
      }
    }

    return null;
  }

  /**
   * Determines whether an entity is a visual-effect-only unit immune to damage, healing, and effects.
   *
   * @param {Object} entity - Entity reference.
   * @returns {boolean} True if entity or entity.unit has isVisualEffectOnly or isUnaffectedByEffects set to true.
   */
  function isUnaffectedVisualEntity(entity) {
    if (!entity || typeof entity !== 'object') return false;
    if (entity.isVisualEffectOnly === true || entity.isUnaffectedByEffects === true) {
      return true;
    }
    if (entity.unit && typeof entity.unit === 'object' && entity.unit !== entity) {
      if (entity.unit.isVisualEffectOnly === true || entity.unit.isUnaffectedByEffects === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Determines whether a unit is currently exiled, suspended, or hidden off-field.
   *
   * @param {Object} unit - Unit entity reference.
   * @returns {boolean} True if unit or unit.unit has isExiled, isSuspended, or isHidden set to true.
   */
  function isUnitExiledOrSuspended(unit) {
    if (!unit || typeof unit !== 'object') return false;
    if (unit.isExiled === true || unit.isSuspended === true || unit.isHidden === true) {
      return true;
    }
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      if (unit.unit.isExiled === true || unit.unit.isSuspended === true || unit.unit.isHidden === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Synchronizes `unit.target`, `unit.currentTarget`, and `unit.activeTarget`
   * across both root `unit` and any nested `unit.unit` wrapper.
   *
   * @param {Object} unit - Unit entity reference.
   * @param {Object|null} resolvedTarget - Target entity or null.
   */
  function syncUnitTargetLock(unit, resolvedTarget) {
    if (!unit || typeof unit !== 'object') return;
    unit.target = unit.currentTarget = unit.activeTarget = resolvedTarget;
    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit) {
      unit.unit.target = unit.unit.currentTarget = unit.unit.activeTarget = resolvedTarget;
    }
  }

  /**
   * Determines whether a target entity currently has an active, same-lane
   * Fortress Bulwark status effect entry on its status list.
   *
   * @param {Object} target - Target unit entity.
   * @param {Object} [simulationState] - Active battle simulation state.
   * @returns {boolean} True if target has an active same-lane Fortress Bulwark status entry.
   */
  function hasSameLaneFortressBulwarkStatus(target, simulationState) {
    if (!target || typeof target !== 'object') return false;
    const unwrapped = (target.unit && typeof target.unit === 'object' && !Array.isArray(target.unit)) ? target.unit : target;
    const statusList = unwrapped.statusEffects || unwrapped.statuses || target.statusEffects || target.statuses;
    if (!Array.isArray(statusList) || statusList.length === 0) return false;

    const engineArena = resolveEngine('EngineArena', simulationState);
    for (let i = 0; i < statusList.length; i++) {
      const s = statusList[i];
      if (!s || typeof s !== 'object') continue;
      if (typeof s.duration === 'number' && s.duration <= 0) continue;

      const isBulwark = (
        s.id === 'fortress_bulwark_buff' ||
        s.abilityId === 'fortress_bulwark' ||
        (Array.isArray(s.tags) && s.tags.includes('passive_fortress_bulwark'))
      );
      if (!isBulwark) continue;

      const caster = s.source || s.caster || s.owner;
      if (caster && engineArena && typeof engineArena.isSameLane === 'function') {
        if (!engineArena.isSameLane(caster, unwrapped)) continue;
      }
      return true;
    }
    return false;
  }

  /**
   * Determines whether a unit currently has any active stealth flag or stealth status effect.
   *
   * @param {Object} unit - Unit entity reference.
   * @returns {boolean} True if unit is currently stealthed.
   */
  function isUnitStealthed(unit) {
    if (!unit || typeof unit !== 'object') return false;

    if (Boolean(
      unit.isStealthed ||
      unit.stealth ||
      (unit.main_stats && (unit.main_stats.isStealthed || unit.main_stats.stealth)) ||
      (unit.stats && (unit.stats.isStealthed || unit.stats.stealth))
    )) {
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
          for (let t = 0; t < s.tags.length; t++) {
            if (String(s.tags[t] || '').toLowerCase() === 'stealth') {
              return true;
            }
          }
        }
      }
    }

    if (unit.unit && typeof unit.unit === 'object' && unit.unit !== unit && isUnitStealthed(unit.unit)) {
      return true;
    }

    return false;
  }

  /**
   * Checks whether a status effect entry represents an active stealth status.
   *
   * @param {Object} status - Status effect instance.
   * @returns {boolean} True if status grants stealth and has not expired.
   */
  function isStealthStatus(status) {
    if (!status || typeof status !== 'object') return false;
    if (typeof status.duration === 'number' && status.duration <= 0) return false;
    if (status.isStealthed === true) return true;
    const statusId = String(status.id || '').toLowerCase();
    if (statusId === 'stealth' || statusId === 'ghostly_form_stealth') return true;
    if (Array.isArray(status.tags)) {
      for (let t = 0; t < status.tags.length; t++) {
        if (String(status.tags[t] || '').toLowerCase() === 'stealth') {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Checks whether a status effect entry is a persistent (non-breaking) stealth status
   * such as Wraith's Ghostly Form (`ghostly_form_stealth` or `breakOnAttack === false`).
   *
   * @param {Object} status - Status effect instance.
   * @returns {boolean} True if status is an active stealth effect that persists through attacks.
   */
  function isPersistentStealthStatus(status) {
    if (!isStealthStatus(status)) return false;
    const statusId = String(status.id || '').toLowerCase();
    return status.breakOnAttack === false || statusId === 'ghostly_form_stealth';
  }

  /**
   * Resolves stealth state on an attacking unit upon initiating an attack.
   * Preserves stealth if the attacker has an active persistent stealth status
   * (`breakOnAttack === false` or `id === 'ghostly_form_stealth'`) or is Wraith (`id: '021'`)
   * without breakable-only stealth, while dispelling only standard breakable stealth statuses
   * and synchronizing stealth flags across root, main_stats, stats, and wrapped unit objects.
   *
   * @param {Object} attacker - Attacking unit entity.
   * @param {Object} [simulationState] - Active battle simulation state.
   * @param {Object} [engineRefs] - Optional subsystem engine references.
   */
  function handleAttackStealthBreak(attacker, simulationState, engineRefs) {
    if (!attacker || typeof attacker !== 'object') return;

    const statusList = Array.isArray(attacker.statusEffects) ? attacker.statusEffects : [];
    let hasPersistentStealthStatus = false;
    let hasBreakableStealthStatus = false;

    for (let i = 0; i < statusList.length; i++) {
      const s = statusList[i];
      if (!isStealthStatus(s)) continue;
      if (isPersistentStealthStatus(s)) {
        hasPersistentStealthStatus = true;
      } else {
        hasBreakableStealthStatus = true;
      }
    }

    const isWraithUnit = String(attacker.id || attacker.unitId || '') === '021';
    const hasPersistentStealth = hasPersistentStealthStatus ||
      (isWraithUnit && isUnitStealthed(attacker) && !hasBreakableStealthStatus);

    const engineStatus = resolveEngine('EngineStatus', simulationState, engineRefs);

    if (hasBreakableStealthStatus) {
      if (engineStatus && typeof engineStatus.dispel === 'function') {
        engineStatus.dispel(
          attacker,
          function (s) {
            return isStealthStatus(s) && !isPersistentStealthStatus(s);
          },
          simulationState
        );
      } else {
        for (let i = statusList.length - 1; i >= 0; i--) {
          const s = statusList[i];
          if (isStealthStatus(s) && !isPersistentStealthStatus(s)) {
            if (typeof s.onRemove === 'function') {
              s.onRemove(attacker, s, simulationState);
            }
            statusList.splice(i, 1);
          }
        }
      }

      if (engineStatus && typeof engineStatus.updateControlFlags === 'function') {
        engineStatus.updateControlFlags(attacker);
      }
    }

    if (hasPersistentStealth) {
      if (engineStatus && typeof engineStatus.updateControlFlags === 'function') {
        engineStatus.updateControlFlags(attacker);
      }
      attacker.isStealthed = true;
      if (attacker.main_stats && typeof attacker.main_stats === 'object') {
        attacker.main_stats.isStealthed = true;
      }
      if (attacker.stats && typeof attacker.stats === 'object') {
        attacker.stats.isStealthed = true;
      }
      if (attacker.unit && typeof attacker.unit === 'object' && attacker.unit !== attacker) {
        attacker.unit.isStealthed = true;
      }
      return;
    }

    if (engineStatus && typeof engineStatus.updateControlFlags === 'function') {
      engineStatus.updateControlFlags(attacker);
    }

    attacker.isStealthed = false;
    attacker.stealth = false;
    if (attacker.main_stats && typeof attacker.main_stats === 'object') {
      attacker.main_stats.isStealthed = false;
      attacker.main_stats.stealth = false;
    }
    if (attacker.stats && typeof attacker.stats === 'object') {
      attacker.stats.isStealthed = false;
      attacker.stats.stealth = false;
    }
    if (attacker.unit && typeof attacker.unit === 'object' && attacker.unit !== attacker) {
      attacker.unit.isStealthed = false;
      attacker.unit.stealth = false;
      if (attacker.unit.main_stats && typeof attacker.unit.main_stats === 'object') {
        attacker.unit.main_stats.isStealthed = false;
        attacker.unit.main_stats.stealth = false;
      }
      if (attacker.unit.stats && typeof attacker.unit.stats === 'object') {
        attacker.unit.stats.isStealthed = false;
        attacker.unit.stats.stealth = false;
      }
      if (engineStatus && typeof engineStatus.updateControlFlags === 'function') {
        engineStatus.updateControlFlags(attacker.unit);
      }
    }
  }

  const EngineCombat = {
    /**
     * Calculates damage mitigation based on defense rating and defense multiplier.
     * Positive Defense (effectiveDefense >= 0): DamageReceived = RawDamage * (100 / (100 + effectiveDefense))
     * Negative Defense (effectiveDefense < 0): DamageReceived = RawDamage * (2.0 - (100 / (100 - effectiveDefense)))
     * 
     * @param {number} rawDamage - Unmitigated base damage value.
     * @param {number|Object} defense - Target's defense rating or target entity object.
     * @param {number} [defenseMult=1.0] - Target's defense multiplier.
     * @returns {number} Mitigated damage received.
     */
    calculateDefenseMitigation: function (rawDamage, defense, defenseMult) {
      const damage = Math.max(0, rawDamage || 0);
      let baseDef = 0;
      let mult = (typeof defenseMult === 'number' && !isNaN(defenseMult)) ? defenseMult : 1.0;

      if (typeof defense === 'number') {
        baseDef = defense || 0;
      } else if (defense && typeof defense === 'object') {
        baseDef = defense.main_stats?.defense ?? defense.defense ?? 0;
        const unitBonusArmor = defense.bonusArmor ?? defense.main_stats?.bonusArmor ?? defense.activeModifiers?.bonusArmor ?? 0;
        const enginePassives = resolveEngine('EnginePassives');
        const zoneData = (enginePassives && typeof enginePassives.getPassiveFortressBulwarkData === 'function')
          ? enginePassives.getPassiveFortressBulwarkData(defense)
          : { bonusArmor: 0, defenseMult: 1.0, damageTakenMult: 1.0, isProtected: false };
        baseDef += (typeof unitBonusArmor === 'number' && !isNaN(unitBonusArmor) ? unitBonusArmor : 0) + (zoneData.bonusArmor || 0);
        if (defenseMult === undefined) {
          const targetDefMult = defense.defenseMult ?? defense.main_stats?.defenseMult ?? defense.activeModifiers?.defenseMult ?? 1.0;
          mult = targetDefMult * (zoneData.defenseMult ?? 1.0);
        }
      }

      const effectiveDefense = baseDef * mult;

      if (effectiveDefense >= 0) {
        return damage * (100 / (100 + effectiveDefense));
      } else {
        return damage * (2.0 - (100 / (100 - effectiveDefense)));
      }
    },

    /**
     * Calculates net damage output incorporating status effect multipliers and passive mitigation
     * delegated directly to EnginePassives.getPassiveFortressBulwarkData without double-counting
     * modifiers already aggregated by EngineStatus.recalculateStatModifiers or handled by
     * EngineStatus.processOnDamageTaken.
     * Supports `ignoreDefense` / `ignoreDefenses` to bypass defensive damage reductions while preserving vulnerability debuffs.
     * NetDamage = DamageReceived * damageOutputMult_attacker * damageTakenMult_target
     * 
     * @param {number} damageReceived - Damage after defense mitigation.
     * @param {Object} [attacker] - Attacker entity reference.
     * @param {Object} [target] - Target entity reference.
     * @param {Object} [simulationState] - Active battle simulation context.
     * @param {Object} [options] - Optional combat flags (e.g., ignoreDefense, ignoreDefenses).
     * @returns {number} Net damage output.
     */
    calculateNetDamage: function (damageReceived, attacker, target, simulationState, options) {
      const ignoreDefense = Boolean(options && (options.ignoreDefense || options.ignoreDefenses));
      const skipStatusDamageTakenMult = Boolean(options && options._skipStatusDamageTakenMult);

      const atkMult = (attacker && typeof attacker.damageOutputMult === 'number') 
        ? attacker.damageOutputMult 
        : 1.0;

      let tgtMult = 1.0;
      if (!skipStatusDamageTakenMult) {
        tgtMult = (target && typeof target.damageTakenMult === 'number') 
          ? target.damageTakenMult 
          : 1.0;

        if (ignoreDefense && tgtMult < 1.0) {
          tgtMult = 1.0;
        }
      }

      if (target) {
        const enginePassives = resolveEngine('EnginePassives', simulationState);
        const zoneData = (enginePassives && typeof enginePassives.getPassiveFortressBulwarkData === 'function')
          ? enginePassives.getPassiveFortressBulwarkData(target, simulationState)
          : { bonusArmor: 0, defenseMult: 1.0, damageTakenMult: 1.0, isProtected: false };

        if (zoneData && typeof zoneData.damageTakenMult === 'number' && zoneData.damageTakenMult !== 1.0) {
          if (!ignoreDefense || zoneData.damageTakenMult > 1.0) {
            const bulwarkStatusActiveOnTarget = hasSameLaneFortressBulwarkStatus(target, simulationState);
            const bulwarkAlreadyPreAggregated = Boolean(
              (target.activeModifiers && typeof target.activeModifiers === 'object') ||
              (typeof target.damageTakenMult === 'number' && target.damageTakenMult !== 1.0)
            );

            // Only apply zoneData.damageTakenMult when it is NOT already represented by an active
            // fortress_bulwark_buff status awaiting processOnDamageTaken or pre-aggregated on target.
            const alreadyHandledByStatus = bulwarkStatusActiveOnTarget &&
              (skipStatusDamageTakenMult || bulwarkAlreadyPreAggregated);

            if (!alreadyHandledByStatus) {
              tgtMult *= zoneData.damageTakenMult;
            }
          }
        }
      }

      return Math.max(0, damageReceived * atkMult * tgtMult);
    },

    /**
     * Rolls for a critical strike based on critChance (random(0, 1) <= critChance).
     * 
     * @param {number} critChance - Critical strike probability (0.0 to 1.0).
     * @returns {boolean} True if critical hit succeeds.
     */
    rollCrit: function (critChance) {
      const chance = Math.max(0, Math.min(1.0, critChance || 0));
      return Math.random() <= chance;
    },

    /**
     * Calculates critical damage multiplier.
     * CritDamage = BaseDamage * critMultiplier (default 1.5x)
     * 
     * @param {number} baseDamage - Damage value before critical scaling.
     * @param {number} [critMultiplier=1.5] - Critical damage multiplier.
     * @returns {number} Scaled critical damage.
     */
    calculateCritDamage: function (baseDamage, critMultiplier) {
      const mult = (typeof critMultiplier === 'number' && critMultiplier > 0) ? critMultiplier : 1.5;
      return Math.max(0, baseDamage || 0) * mult;
    },

    /**
     * Evaluates if target health percentage is below execution threshold.
     * Immediately returns false if target is missing, inactive/dead, or current health <= 0.
     * HealthPercent = health_current / health_max
     * Triggers execution if HealthPercent <= executionThreshold (default 0.20).
     * 
     * @param {Object} target - Target unit or player entity.
     * @param {number} [executionThreshold=0.20] - Health threshold ratio.
     * @returns {boolean} True if execution conditions are met.
     */
    checkExecution: function (target, executionThreshold) {
      const engineUnit = resolveEngine('EngineUnit');
      const isInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
        ? engineUnit.isUnitInactive(target)
        : (!target || target.isDead === true || (target.main_stats?.health_current ?? target.health_current ?? 0) <= 0);
      if (isInactive) return false;

      const curHP = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
        ? engineUnit.getHealthCurrent(target)
        : (target.main_stats?.health_current ?? target.health_current ?? 0);
      if (curHP <= 0) return false;

      const maxHP = (engineUnit && typeof engineUnit.getHealthMax === 'function')
        ? engineUnit.getHealthMax(target)
        : (target.main_stats?.health_max ?? target.health_max ?? 1);
      if (maxHP <= 0) return false;

      const threshold = (typeof executionThreshold === 'number') ? executionThreshold : 0.20;
      const healthPercent = curHP / maxHP;

      return healthPercent <= threshold;
    },

    /**
     * Computes effective healing output.
     * EffectiveHeal = BaseHeal * healPowerMult_caster * healReceivedMult_target
     * 
     * @param {number} baseHeal - Raw baseline heal value.
     * @param {Object} [caster] - Caster entity reference.
     * @param {Object} [target] - Target entity reference.
     * @returns {number} Effective heal amount.
     */
    calculateEffectiveHeal: function (baseHeal, caster, target) {
      const rawHeal = Math.max(0, baseHeal || 0);

      const casterMult = (caster && typeof caster.healPowerMult === 'number') 
        ? caster.healPowerMult 
        : 1.0;

      const targetMult = (target && typeof target.healReceivedMult === 'number') 
        ? target.healReceivedMult 
        : 1.0;

      return rawHeal * casterMult * targetMult;
    },

    /**
     * Applies healing to target health pool while enforcing maximum health clamping.
     * Synchronizes newHP across target properties via EngineUnit.syncHealth.
     * Returns 0 if target is missing, visual-effect-only/unaffected, exiled/suspended/hidden, inactive/dead, or current health <= 0.
     * 
     * @param {Object} target - Target entity reference.
     * @param {number} effectiveHeal - Effective heal points to apply.
     * @returns {number} Net amount of HP actually restored.
     */
    applyHeal: function (target, effectiveHeal) {
      if (isUnaffectedVisualEntity(target)) return 0;
      if (isUnitExiledOrSuspended(target)) return 0;

      const engineUnit = resolveEngine('EngineUnit');
      const isInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
        ? engineUnit.isUnitInactive(target)
        : (!target || target.isDead === true || (target.main_stats?.health_current ?? target.health_current ?? 0) <= 0);
      if (isInactive) return 0;

      const curHP = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
        ? engineUnit.getHealthCurrent(target)
        : (target.main_stats?.health_current ?? target.health_current ?? 0);
      if (curHP <= 0) return 0;

      const heal = Math.max(0, effectiveHeal || 0);
      const maxHP = (engineUnit && typeof engineUnit.getHealthMax === 'function')
        ? engineUnit.getHealthMax(target)
        : (target.main_stats?.health_max ?? target.health_max ?? 0);

      const oldHP = curHP;
      const newHP = maxHP > 0 ? Math.min(maxHP, curHP + heal) : (curHP + heal);
      const actualHealed = Math.max(0, newHP - oldHP);

      if (engineUnit && typeof engineUnit.syncHealth === 'function') {
        engineUnit.syncHealth(target, newHP);
      } else {
        if (target.main_stats) {
          target.main_stats.health_current = newHP;
        }
        if (target.health_current !== undefined || target.main_stats) {
          target.health_current = newHP;
        }
      }

      return actualHealed;
    },

    /**
     * Single source of truth for shield absorption and health pool deductions.
     * Deducts net damage from target's shield amount first before reducing health pool.
     * If target possesses active Undying status, caps incoming damage so health_current >= 1.
     * Synchronizes shieldAmount and isShielded, and delegates health_current and isDead
     * synchronization to EngineUnit.syncHealth.
     * 
     * @param {Object} target - Target entity reference.
     * @param {number} netDamage - Calculated incoming net damage.
     * @param {Object} [options] - Additional parameters (ignoreShield, isExecution).
     * @returns {Object} Resolution details { damageToShield, damageToHP, isExecuted, isDead }.
     */
    applyShieldAndDamage: function (target, netDamage, options) {
      const opts = options || {};
      let remainingDamage = Math.max(0, netDamage || 0);
      let damageToShield = 0;
      let damageToHP = 0;

      if (!target) {
        return { damageToShield: 0, damageToHP: 0, isExecuted: false, isDead: false };
      }

      const engineUnit = resolveEngine('EngineUnit');
      const isInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
        ? engineUnit.isUnitInactive(target)
        : (target.isDead === true || target.despawned === true || target.breached === true || target.hasReachedZone === true || (target.main_stats?.health_current ?? target.health_current ?? 0) <= 0);

      if (isInactive) {
        const currentHpCheck = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
          ? engineUnit.getHealthCurrent(target)
          : (target.main_stats?.health_current ?? target.health_current ?? 0);
        if (currentHpCheck <= 0 && engineUnit && typeof engineUnit.syncHealth === 'function') {
          engineUnit.syncHealth(target, 0);
        }
        return {
          damageToShield: 0,
          damageToHP: 0,
          isExecuted: Boolean(opts.isExecution),
          isDead: true
        };
      }

      // 1. Shield Absorption Pipeline & Sync
      let shield = target.main_stats?.shieldAmount ?? target.shieldAmount ?? 0;

      if (!opts.ignoreShield && shield > 0) {
        const initialShield = shield;
        if (shield >= remainingDamage) {
          damageToShield = remainingDamage;
          shield -= remainingDamage;
          remainingDamage = 0;
        } else {
          damageToShield = initialShield;
          remainingDamage -= initialShield;
          shield = 0;
        }
      }

      const isShielded = shield > 0;
      target.shieldAmount = shield;
      target.isShielded = isShielded;
      if (target.main_stats) {
        target.main_stats.shieldAmount = shield;
        target.main_stats.isShielded = isShielded;
      }

      damageToHP = remainingDamage;

      // 2. Health Deduction & Undying Status HP Cap (health_current >= 1)
      const curHP = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
        ? engineUnit.getHealthCurrent(target)
        : (target.main_stats?.health_current ?? target.health_current ?? 0);

      const isUndying = !!(
        target.isUndying || 
        target.hasUndying || 
        (target.statusEffects && target.statusEffects.some(function (s) { return s && (s.isUndying || s.id === 'undying'); }))
      );

      let newHP = curHP - damageToHP;

      if (isUndying) {
        newHP = Math.max(1, newHP);
      } else {
        newHP = Math.max(0, newHP);
      }

      if (engineUnit && typeof engineUnit.syncHealth === 'function') {
        engineUnit.syncHealth(target, newHP);
      } else {
        if (target.main_stats) {
          target.main_stats.health_current = newHP;
        }
        target.health_current = newHP;
        const fallbackDead = newHP <= 0;
        target.isDead = fallbackDead;
        if (target.main_stats) {
          target.main_stats.isDead = fallbackDead;
        }
      }

      const isDead = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
        ? engineUnit.isUnitInactive(target)
        : (newHP <= 0);

      if (target.main_stats) {
        target.main_stats.isDead = isDead;
      }

      return {
        damageToShield: damageToShield,
        damageToHP: damageToHP,
        isExecuted: Boolean(opts.isExecution),
        isDead: isDead
      };
    },

    /**
     * Calculates base stage breach damage upon reaching enemy damage thresholds.
     * StageDamage = Math.max(0, Math.round(attack_damage * siegeMultiplier))
     * 
     * @param {Object} unit - Unit reaching the opposing end zone.
     * @param {number} [siegeMultiplier] - Optional siege damage multiplier.
     * @returns {number} Calculated non-negative whole-number stage breach damage.
     */
    calculateStageDamage: function (unit, siegeMultiplier) {
      if (!unit) return 0;
      const unwrapped = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
      const atk = unit.main_stats?.attack_damage ?? unit.attack_damage ?? unwrapped?.main_stats?.attack_damage ?? unwrapped?.attack_damage ?? 0;

      const mult = (typeof siegeMultiplier === 'number' && siegeMultiplier > 0) 
        ? siegeMultiplier 
        : (unit.secondary_stats?.siegeMultiplier ?? unit.siegeMultiplier ?? unwrapped?.secondary_stats?.siegeMultiplier ?? unwrapped?.siegeMultiplier ?? 1.0);

      const rawStageDamage = atk * mult;
      return Number.isFinite(rawStageDamage) ? Math.max(0, Math.round(rawStageDamage)) : 0;
    },

    /**
     * Complete Combat Resolution Pipeline:
     * Handles Visual-Effect-Only immunity, Null Attacker Safety, Exiled/Suspended target protection, Reactive Always-On Passive Initialization Guard, Blind miss checks,
     * Defense mitigation (including passive bonus armor via EnginePassives or ignoreDefense bypass),
     * Critical rolls, Net damage scaling (incorporating passive mitigation via EnginePassives without double-applying status damageTakenMult),
     * EngineStatus.processOnDamageTaken integration (respecting isBlocked damage negation/conversion), Execution thresholds, Shield absorption,
     * Undying capping, Immediate lethal on-death passive triggers, passive cleanup & status clearing via EnginePassives/EngineStatus,
     * Dynamic Lifesteal, and Event/Floating Text logging.
     * 
     * Polymorphic Signatures Handled:
     * - Signature A: calculateAndApplyDamage(attacker, target, options)
     * - Signature B: calculateAndApplyDamage(attacker, target, damageOverride, state, options)
     * - Signature C: calculateAndApplyDamage(attacker, target, damageOverride)
     * 
     * @param {Object} attacker - Attacking entity (can be null or undefined).
     * @param {Object} target - Target entity.
     * @param {Object|number} [optionsOrDamage] - Options object or numeric damage override.
     * @param {Object} [stateOrOptions] - Simulation state context or options object.
     * @param {Object} [extraOptions] - Options object when state is passed as 4th param.
     * @returns {Object} Detailed damage resolution report.
     */
    calculateAndApplyDamage: function (attacker, target, optionsOrDamage, stateOrOptions, extraOptions) {
      if (isUnaffectedVisualEntity(target)) {
        return { hit: false, dodged: false, missed: false, damageDealt: 0, isCrit: false, isExecuted: false, damageToShield: 0, damageToHP: 0 };
      }

      let opts = {};
      let state = null;
      let baseDamageOverride = undefined;

      // Polymorphic argument parsing
      if (typeof optionsOrDamage === 'number') {
        baseDamageOverride = optionsOrDamage;
        if (extraOptions && typeof extraOptions === 'object') {
          opts = Object.assign({}, extraOptions);
          state = stateOrOptions;
        } else if (stateOrOptions && typeof stateOrOptions === 'object') {
          if (Array.isArray(stateOrOptions.entities) || Array.isArray(stateOrOptions.units) || stateOrOptions.events || stateOrOptions.dt !== undefined) {
            state = stateOrOptions;
          } else {
            opts = Object.assign({}, stateOrOptions);
          }
        }
      } else if (optionsOrDamage && typeof optionsOrDamage === 'object') {
        opts = Object.assign({}, optionsOrDamage);
        state = stateOrOptions;
      }

      if (baseDamageOverride !== undefined && opts.baseDamageOverride === undefined) {
        opts.baseDamageOverride = baseDamageOverride;
      }

      // Null Attacker Safety: Allow attacker to be null/undefined, but target must exist, not be exiled/suspended, and be alive
      if (isUnitExiledOrSuspended(target)) {
        return { hit: false, dodged: false, missed: false, damageDealt: 0, isCrit: false, isExecuted: false, damageToShield: 0, damageToHP: 0 };
      }

      const engineUnit = resolveEngine('EngineUnit', state);
      const isTargetAlive = (engineUnit && typeof engineUnit.isUnitAlive === 'function')
        ? engineUnit.isUnitAlive(target)
        : Boolean(target && !target.isDead && (target.main_stats?.health_current ?? target.health_current ?? 0) > 0);
      if (!isTargetAlive) {
        return { hit: false, dodged: false, missed: false, damageDealt: 0, isCrit: false, isExecuted: false, damageToShield: 0, damageToHP: 0 };
      }

      // Ensure reactive always-on passives on target are initialized prior to EngineStatus.processOnDamageTaken
      // even if calculateAndApplyDamage is invoked directly before the first EnginePassives.updatePassives tick.
      const enginePassivesInit = resolveEngine('EnginePassives', state);
      const engineAbilitiesInit = resolveEngine('EngineAbilities', state);
      if (
        enginePassivesInit &&
        engineAbilitiesInit &&
        typeof engineAbilitiesInit.canCast === 'function' &&
        typeof engineAbilitiesInit.executeAbility === 'function'
      ) {
        const ensureTargetPassivesInitialized = function (ownerEntity) {
          if (!ownerEntity || typeof ownerEntity !== 'object') return;
          const abilitiesObj = ownerEntity.ability;
          if (!abilitiesObj || typeof abilitiesObj !== 'object') return;

          for (const abilityId in abilitiesObj) {
            if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
            const abilityDef = abilitiesObj[abilityId];
            if (!abilityDef || typeof abilityDef !== 'object') continue;

            const isPassive = (
              (typeof abilityDef.type === 'string' && abilityDef.type.toLowerCase() === 'passive') ||
              abilityDef.isPassive === true ||
              (abilityDef.defaultConfig && (
                (typeof abilityDef.defaultConfig.type === 'string' && abilityDef.defaultConfig.type.toLowerCase() === 'passive') ||
                abilityDef.defaultConfig.isPassive === true
              ))
            );
            if (!isPassive) continue;

            const isAlreadyActive = Boolean(
              (target.passiveState && target.passiveState[abilityId] && target.passiveState[abilityId].active === true) ||
              (ownerEntity.passiveState && ownerEntity.passiveState[abilityId] && ownerEntity.passiveState[abilityId].active === true)
            );
            if (isAlreadyActive) continue;

            if (engineAbilitiesInit.canCast(ownerEntity, abilityId, null, state, { isPassiveEvaluation: true })) {
              engineAbilitiesInit.executeAbility(ownerEntity, abilityId, null, state, {
                isPassiveEvaluation: true,
                isInitialActivation: true
              });
            }
          }
        };

        ensureTargetPassivesInitialized(target);
        if (
          target.unit &&
          typeof target.unit === 'object' &&
          target.unit !== target &&
          target.unit.ability !== target.ability
        ) {
          ensureTargetPassivesInitialized(target.unit);
        }
      }

      // Base Damage Resolution
      const rawAtk = opts.baseDamageOverride !== undefined 
        ? opts.baseDamageOverride 
        : (attacker ? (attacker.main_stats?.attack_damage ?? attacker.attack_damage ?? 0) : 0);

      // Blind Check
      if (attacker && (attacker.isBlinded || attacker.isBlind) && !opts.cannotMiss) {
        if (state && Array.isArray(state.events)) {
          state.events.push({
            type: 'attack_miss',
            attacker: attacker,
            target: target,
            x: target.x,
            y: target.y
          });
        }
        if (state && typeof state.addFloatingText === 'function') {
          state.addFloatingText({
            text: 'MISS!',
            x: target.x,
            y: target.y - 20,
            color: '#ffffff'
          });
        }
        return {
          hit: false,
          dodged: false,
          missed: true,
          damageDealt: 0,
          isCrit: false,
          isExecuted: false,
          damageToShield: 0,
          damageToHP: 0
        };
      }

      const ignoreDefense = Boolean(opts.ignoreDefense || opts.ignoreDefenses);

      // Step 1: Calculate raw damage & defense mitigation with bonus armor (calculateDefenseMitigation)
      let damageReceived;
      if (ignoreDefense) {
        damageReceived = Math.max(0, rawAtk || 0);
      } else {
        const baseDefense = target.main_stats?.defense ?? target.defense ?? 0;
        const unitBonusArmor = target.bonusArmor ?? target.main_stats?.bonusArmor ?? target.activeModifiers?.bonusArmor ?? 0;
        const targetDefMult = target.defenseMult ?? target.main_stats?.defenseMult ?? target.activeModifiers?.defenseMult ?? 1.0;

        // Extract bonus armor and passive mitigation modifiers for target via EnginePassives
        const enginePassives = resolveEngine('EnginePassives', state);
        const zoneData = (enginePassives && typeof enginePassives.getPassiveFortressBulwarkData === 'function')
          ? enginePassives.getPassiveFortressBulwarkData(target, state)
          : { bonusArmor: 0, defenseMult: 1.0, damageTakenMult: 1.0, isProtected: false };
        const totalDefense = baseDefense +
          (typeof unitBonusArmor === 'number' && !isNaN(unitBonusArmor) ? unitBonusArmor : 0) +
          (zoneData.bonusArmor || 0);
        const effectiveDefMult = targetDefMult * (zoneData.defenseMult ?? 1.0);

        damageReceived = this.calculateDefenseMitigation(rawAtk, totalDefense, effectiveDefMult);
      }

      // Step 2: Roll for critical strikes and calculate scaled damage (calculateCritDamage)
      const critChance = attacker ? (attacker.secondary_stats?.critChance ?? attacker.critChance ?? 0) : 0;
      const critMultiplier = attacker ? (attacker.secondary_stats?.critMultiplier ?? attacker.critMultiplier ?? 1.5) : 1.5;
      let isCrit = false;

      if (!opts.cannotCrit && this.rollCrit(critChance)) {
        isCrit = true;
        damageReceived = this.calculateCritDamage(damageReceived, critMultiplier);
      }

      // Step 3: Compute compound net damage multipliers (calculateNetDamage)
      // Defer status-derived damageTakenMult to EngineStatus.processOnDamageTaken when available
      // so damageTakenMult is applied strictly once.
      const engineStatus = resolveEngine('EngineStatus', state);
      const hasStatusDamageTakenHandler = Boolean(engineStatus && typeof engineStatus.processOnDamageTaken === 'function');
      const targetHasAggregatedStatusMods = Boolean(
        (Array.isArray(target.statusEffects) && target.statusEffects.length > 0) ||
        (Array.isArray(target.statuses) && target.statuses.length > 0) ||
        (target.activeModifiers && typeof target.activeModifiers === 'object')
      );
      const netDamageOpts = Object.assign({}, opts, {
        _skipStatusDamageTakenMult: hasStatusDamageTakenHandler && targetHasAggregatedStatusMods
      });

      let netDamage = this.calculateNetDamage(damageReceived, attacker, target, state, netDamageOpts);

      // Step 4: Delegate status effect interceptors to EngineStatus.processOnDamageTaken(target, damageDetails, state)
      const isPhysicalDamage = (opts.isPhysical !== undefined)
        ? Boolean(opts.isPhysical)
        : !opts.isMagic;
      const isMagicDamage = (opts.isMagic !== undefined)
        ? Boolean(opts.isMagic)
        : !isPhysicalDamage;
      const resolvedDamageType = opts.damageType || (isPhysicalDamage ? 'physical' : 'magic');

      let statusProcessed = false;
      let isBlocked = false;
      if (hasStatusDamageTakenHandler) {
        const damageDetails = {
          damage: netDamage,
          rawDamage: rawAtk,
          attacker: attacker,
          target: target,
          isPhysical: isPhysicalDamage,
          isMagic: isMagicDamage,
          isRedirectedDamage: Boolean(opts.isRedirectedDamage),
          type: resolvedDamageType,
          cannotDodge: opts.cannotDodge,
          ignoreDefense: ignoreDefense,
          options: opts
        };

        const processed = engineStatus.processOnDamageTaken(target, damageDetails, state);

        if (processed) {
          statusProcessed = true;
          if (processed.isDodged && !opts.cannotDodge) {
            if (state && Array.isArray(state.events)) {
              state.events.push({
                type: 'attack_miss',
                attacker: attacker,
                target: target,
                x: target.x,
                y: target.y
              });
            }
            return {
              hit: false,
              dodged: true,
              missed: false,
              damageDealt: 0,
              isCrit: false,
              isExecuted: false,
              damageToShield: 0,
              damageToHP: 0
            };
          }
          if (processed.isBlocked || damageDetails.isBlocked) {
            isBlocked = true;
            netDamage = 0;
          } else if (typeof processed.damage === 'number') {
            netDamage = Math.max(0, processed.damage);
          }
        } else if (damageDetails.isBlocked) {
          statusProcessed = true;
          isBlocked = true;
          netDamage = 0;
        }
      }

      // Fallback Evasion / Dodge Check if EngineStatus did not handle it
      if (!statusProcessed && !isBlocked) {
        const dodgeChance = target.secondary_stats?.dodgeChance ?? target.dodgeChance ?? 0;
        if (!opts.cannotDodge && Math.random() <= dodgeChance) {
          if (state && Array.isArray(state.events)) {
            state.events.push({
              type: 'attack_miss',
              attacker: attacker,
              target: target,
              x: target.x,
              y: target.y
            });
          }
          return {
            hit: false,
            dodged: true,
            missed: false,
            damageDealt: 0,
            isCrit: false,
            isExecuted: false,
            damageToShield: 0,
            damageToHP: 0
          };
        }
      }

      // Step 5: Evaluate execution thresholds (checkExecution) — skipped when damage was blocked/converted by a barrier
      let isExecuted = false;
      const execThreshold = opts.executionThreshold !== undefined 
        ? opts.executionThreshold 
        : (attacker ? (attacker.executionThreshold ?? attacker.secondary_stats?.executionThreshold) : undefined);

      if (!isBlocked && execThreshold && this.checkExecution(target, execThreshold)) {
        isExecuted = true;
        if (opts.instantExecution) {
          netDamage = (engineUnit && typeof engineUnit.getHealthCurrent === 'function')
            ? engineUnit.getHealthCurrent(target)
            : (target.main_stats?.health_current ?? target.health_current ?? netDamage);
        } else {
          const bonusExecMult = opts.executionBonusMultiplier || 2.0;
          netDamage *= bonusExecMult;
        }
      }

      // Step 6: Call applyShieldAndDamage(target, netDamage, options) as the SINGLE source of truth for applying shield absorption and health pool deductions
      const optionsForApply = Object.assign({}, opts, { isExecution: isExecuted });
      const result = this.applyShieldAndDamage(target, netDamage, optionsForApply);
      const totalDamageDealt = result.damageToShield + result.damageToHP;
      const effectiveIsCrit = isBlocked ? false : isCrit;

      // Immediately trigger on-death passives, deactivate active passives, and clear statuses on lethal damage
      // before EngineCore.cleanupDeadEntities purges the unit (ensuring attached casters separate immediately on host death)
      if (result && result.isDead === true && target) {
        const enginePassivesForCleanup = resolveEngine('EnginePassives', state);
        if (enginePassivesForCleanup) {
          if (typeof enginePassivesForCleanup.triggerOnDeathPassives === 'function') {
            enginePassivesForCleanup.triggerOnDeathPassives(target, state);
            if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
              enginePassivesForCleanup.triggerOnDeathPassives(target.unit, state);
            }
          }
          if (typeof enginePassivesForCleanup.deactivatePassive === 'function') {
            const engineAbilitiesForCleanup = resolveEngine('EngineAbilities', state);
            const deactivateActivePassives = function (ownerEntity) {
              if (!ownerEntity || typeof ownerEntity !== 'object') return;
              const pStates = ownerEntity.passiveState;
              if (!pStates || typeof pStates !== 'object') return;
              const abilitiesMap = ownerEntity.ability || ownerEntity.abilities || {};
              for (const abilityId in pStates) {
                if (!Object.prototype.hasOwnProperty.call(pStates, abilityId)) continue;
                const pState = pStates[abilityId];
                if (pState && pState.active) {
                  const abilityDef = abilitiesMap[abilityId] || null;
                  const mergedConfig = (engineAbilitiesForCleanup && typeof engineAbilitiesForCleanup.resolveConfig === 'function' && abilityDef)
                    ? engineAbilitiesForCleanup.resolveConfig(abilityDef, null, state)
                    : (abilityDef || {});
                  enginePassivesForCleanup.deactivatePassive(ownerEntity, abilityId, abilityDef, mergedConfig, state, pState);
                }
              }
            };
            deactivateActivePassives(target);
            if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
              deactivateActivePassives(target.unit);
            }
          }
        }

        // Clear status effects immediately on death and ensure any attached caster hosted by target separates immediately
        const engineStatusForCleanup = engineStatus || resolveEngine('EngineStatus', state);
        const collectHostAttachmentStatuses = function (ownerEntity, bucket) {
          if (!ownerEntity || typeof ownerEntity !== 'object') return;
          const lists = [ownerEntity.statusEffects, ownerEntity.statuses];
          for (let l = 0; l < lists.length; l++) {
            const arr = lists[l];
            if (!Array.isArray(arr)) continue;
            for (let idx = 0; idx < arr.length; idx++) {
              const st = arr[idx];
              if (!st || typeof st !== 'object') continue;
              if (st.id === 'guardian_grace' || st.attachedCaster || st.triggerOnTargetDeath) {
                if (bucket.indexOf(st) === -1) {
                  bucket.push(st);
                }
              }
            }
          }
        };

        const hostAttachmentStatuses = [];
        collectHostAttachmentStatuses(target, hostAttachmentStatuses);
        if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
          collectHostAttachmentStatuses(target.unit, hostAttachmentStatuses);
        }

        if (engineStatusForCleanup && typeof engineStatusForCleanup.clearStatusesOnDeath === 'function') {
          engineStatusForCleanup.clearStatusesOnDeath(target, state);
          if (
            target.unit &&
            typeof target.unit === 'object' &&
            target.unit !== target &&
            Array.isArray(target.unit.statusEffects) &&
            target.unit.statusEffects.length > 0
          ) {
            engineStatusForCleanup.clearStatusesOnDeath(target.unit, state);
          }
        } else {
          const fallbackClearStatusList = function (ownerEntity) {
            if (!ownerEntity || typeof ownerEntity !== 'object') return;
            const lists = [];
            if (Array.isArray(ownerEntity.statusEffects)) lists.push(ownerEntity.statusEffects);
            if (Array.isArray(ownerEntity.statuses) && ownerEntity.statuses !== ownerEntity.statusEffects) {
              lists.push(ownerEntity.statuses);
            }
            for (let l = 0; l < lists.length; l++) {
              const arr = lists[l];
              for (let idx = arr.length - 1; idx >= 0; idx--) {
                const st = arr[idx];
                arr.splice(idx, 1);
                if (st && typeof st === 'object' && !st.expired && !st.isDead && st.active !== false) {
                  st.expired = true;
                  st.active = false;
                  if (typeof st.onRemove === 'function') {
                    st.onRemove(ownerEntity, st, state);
                  }
                }
              }
              arr.length = 0;
            }
          };

          fallbackClearStatusList(target);
          if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
            fallbackClearStatusList(target.unit);
          }

          if (engineStatusForCleanup && typeof engineStatusForCleanup.updateControlFlags === 'function') {
            engineStatusForCleanup.updateControlFlags(target);
            if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
              engineStatusForCleanup.updateControlFlags(target.unit);
            }
          }
          if (engineStatusForCleanup && typeof engineStatusForCleanup.recalculateStatModifiers === 'function') {
            engineStatusForCleanup.recalculateStatModifiers(target);
            if (target.unit && typeof target.unit === 'object' && target.unit !== target) {
              engineStatusForCleanup.recalculateStatModifiers(target.unit);
            }
          }
        }

        // Guarantee any attached caster hosted by target (e.g., guardian_grace with attachedCaster) separates immediately
        for (let h = 0; h < hostAttachmentStatuses.length; h++) {
          const hostStatus = hostAttachmentStatuses[h];
          if (!hostStatus || typeof hostStatus !== 'object') continue;
          const attachedCaster = hostStatus.attachedCaster || null;
          const unwrappedCaster = (attachedCaster && attachedCaster.unit && typeof attachedCaster.unit === 'object' && !Array.isArray(attachedCaster.unit))
            ? attachedCaster.unit
            : attachedCaster;
          const casterStillAttached = Boolean(
            attachedCaster && (
              attachedCaster.isAttached === true ||
              attachedCaster.attachedTo != null ||
              (attachedCaster._guardianGraceState && attachedCaster._guardianGraceState.active && !attachedCaster._guardianGraceState.detached) ||
              (unwrappedCaster && (
                unwrappedCaster.isAttached === true ||
                unwrappedCaster.attachedTo != null ||
                (unwrappedCaster._guardianGraceState && unwrappedCaster._guardianGraceState.active && !unwrappedCaster._guardianGraceState.detached)
              ))
            )
          );
          const statusStillPresent = Boolean(
            (Array.isArray(target.statusEffects) && target.statusEffects.indexOf(hostStatus) !== -1) ||
            (target.unit && Array.isArray(target.unit.statusEffects) && target.unit.statusEffects.indexOf(hostStatus) !== -1)
          );

          if (statusStillPresent) {
            if (Array.isArray(target.statusEffects)) {
              const idx1 = target.statusEffects.indexOf(hostStatus);
              if (idx1 !== -1) target.statusEffects.splice(idx1, 1);
            }
            if (target.unit && Array.isArray(target.unit.statusEffects)) {
              const idx2 = target.unit.statusEffects.indexOf(hostStatus);
              if (idx2 !== -1) target.unit.statusEffects.splice(idx2, 1);
            }
          }

          if ((casterStillAttached || statusStillPresent) && typeof hostStatus.onRemove === 'function') {
            hostStatus.onRemove(target, hostStatus, state);
          }
        }

        if (target.isAttached === true || target.attachedTo != null) {
          target.isAttached = false;
          target.attachedTo = null;
        }
        if (target.unit && typeof target.unit === 'object' && target.unit !== target && (target.unit.isAttached === true || target.unit.attachedTo != null)) {
          target.unit.isAttached = false;
          target.unit.attachedTo = null;
        }
      }

      // Step 7: Calculate dynamic lifesteal, trigger target.onDamageTaken, emit combat events, and add floating combat text
      if (target && !isBlocked && (totalDamageDealt > 0 || (result && result.damageToHP > 0))) {
        target.damageFlashTimer = 0.15;
      }

      // Evaluate effective lifesteal ratio from options, active status modifiers (e.g. Blood Rage buff), or base stats
      let effectiveLifestealRatio = 0;

      if (attacker) {
        const baseLifesteal = attacker.secondary_stats?.lifesteal ?? attacker.lifesteal ?? attacker.secondary_stats?.lifestealRatio ?? attacker.lifestealRatio ?? 0;
        if (typeof baseLifesteal === 'number' && !isNaN(baseLifesteal)) {
          effectiveLifestealRatio += baseLifesteal;
        }

        let statusLifesteal = 0;
        const statusList = attacker.statusEffects || attacker.statuses;
        if (Array.isArray(statusList)) {
          for (let i = 0; i < statusList.length; i++) {
            const st = statusList[i];
            if (!st) continue;
            if (st.modifiers && typeof st.modifiers === 'object') {
              if (typeof st.modifiers.lifesteal === 'number' && !isNaN(st.modifiers.lifesteal)) {
                statusLifesteal += st.modifiers.lifesteal;
              }
              if (typeof st.modifiers.lifestealRatio === 'number' && !isNaN(st.modifiers.lifestealRatio)) {
                statusLifesteal += st.modifiers.lifestealRatio;
              }
            }
            if (typeof st.lifesteal === 'number' && !isNaN(st.lifesteal)) {
              statusLifesteal += st.lifesteal;
            }
            if (typeof st.lifestealRatio === 'number' && !isNaN(st.lifestealRatio)) {
              statusLifesteal += st.lifestealRatio;
            }
          }
        }

        if (attacker.statusModifiers && typeof attacker.statusModifiers === 'object') {
          if (typeof attacker.statusModifiers.lifesteal === 'number' && !isNaN(attacker.statusModifiers.lifesteal)) {
            statusLifesteal += attacker.statusModifiers.lifesteal;
          }
          if (typeof attacker.statusModifiers.lifestealRatio === 'number' && !isNaN(attacker.statusModifiers.lifestealRatio)) {
            statusLifesteal += attacker.statusModifiers.lifestealRatio;
          }
        }

        const optLifesteal = (typeof opts.lifestealRatio === 'number' && !isNaN(opts.lifestealRatio)) 
          ? opts.lifestealRatio 
          : ((typeof opts.lifesteal === 'number' && !isNaN(opts.lifesteal)) ? opts.lifesteal : null);

        if (optLifesteal !== null) {
          if (statusLifesteal > 0 && Math.abs(optLifesteal - statusLifesteal) < 1e-6) {
            effectiveLifestealRatio += optLifesteal;
          } else {
            effectiveLifestealRatio += optLifesteal + statusLifesteal;
          }
        } else {
          effectiveLifestealRatio += statusLifesteal;
        }
      } else {
        const optLifesteal = (typeof opts.lifestealRatio === 'number' && !isNaN(opts.lifestealRatio)) 
          ? opts.lifestealRatio 
          : ((typeof opts.lifesteal === 'number' && !isNaN(opts.lifesteal)) ? opts.lifesteal : 0);
        effectiveLifestealRatio = optLifesteal;
      }

      let lifestealHealed = 0;
      const calculatedNetDamage = totalDamageDealt;

      if (!isBlocked && effectiveLifestealRatio > 0 && calculatedNetDamage > 0 && attacker) {
        const netHeal = calculatedNetDamage * effectiveLifestealRatio;
        lifestealHealed = this.applyHeal(attacker, netHeal);
      }

      if (typeof target.onDamageTaken === 'function') {
        target.onDamageTaken({
          attacker: attacker,
          damageDealt: totalDamageDealt,
          isCrit: effectiveIsCrit,
          isExecuted: isExecuted
        });
      }

      if (state) {
        const eventType = isExecuted ? 'execution_strike' : (effectiveIsCrit ? 'critical_hit' : 'basic_attack');
        if (Array.isArray(state.events)) {
          state.events.push({
            type: eventType,
            attacker: attacker,
            target: target,
            damage: totalDamageDealt,
            x: target.x,
            y: target.y
          });
        }

        if (!isBlocked && typeof state.addFloatingText === 'function') {
          const floatColor = isExecuted ? '#ff0000' : (effectiveIsCrit ? '#ff4d4d' : '#ffffff');
          state.addFloatingText({
            text: String(Math.round(totalDamageDealt)),
            x: target.x,
            y: target.y - 20,
            color: floatColor,
            isCrit: effectiveIsCrit,
            isExecution: isExecuted
          });
        }

        if (!isBlocked && lifestealHealed > 0 && attacker) {
          if (Array.isArray(state.events)) {
            state.events.push({
              type: 'lifesteal_trigger',
              attacker: attacker,
              target: target,
              amount: lifestealHealed,
              x: attacker.x,
              y: attacker.y
            });
          }
          if (typeof state.addFloatingText === 'function') {
            state.addFloatingText({
              text: '+' + Math.round(lifestealHealed),
              x: attacker.x,
              y: attacker.y - 20,
              color: '#2ecc71',
              isHeal: true
            });
          }
        }

        if (result.isDead && Array.isArray(state.events)) {
          target._deathEventEmitted = true;
          state.events.push({
            type: 'unit_death',
            unit: target,
            target: target,
            attacker: attacker,
            x: target.x,
            y: target.y
          });
        }
      }

      return {
        hit: true,
        dodged: false,
        missed: false,
        rawDamage: rawAtk,
        netDamage: netDamage,
        damageDealt: totalDamageDealt,
        damageToShield: result.damageToShield,
        damageToHP: result.damageToHP,
        isCrit: effectiveIsCrit,
        isExecuted: isExecuted,
        isDead: result.isDead,
        lifestealHealed: lifestealHealed
      };
    },

    /**
     * Computes seconds per attack interval: AttackInterval = 1.0 / (attack_speed * attack_speedMult).
     * 
     * @param {number|Object} attackSpeed - Baseline attacks per second or unit entity object.
     * @param {number} [attackSpeedMult=1.0] - Compound attack speed multiplier.
     * @returns {number} Cooldown interval in seconds between basic strikes.
     */
    getAttackInterval: function (attackSpeed, attackSpeedMult) {
      let baseSpd = 1.0;
      let resolvedMult = attackSpeedMult;
      if (typeof attackSpeed === 'number') {
        baseSpd = attackSpeed;
      } else if (attackSpeed && typeof attackSpeed === 'object') {
        const inner = (attackSpeed.unit && typeof attackSpeed.unit === 'object' && !Array.isArray(attackSpeed.unit)) ? attackSpeed.unit : null;
        baseSpd = attackSpeed.main_stats?.attack_speed ?? attackSpeed.attack_speed ?? inner?.main_stats?.attack_speed ?? inner?.attack_speed ?? 1.0;
        if (resolvedMult === undefined) {
          resolvedMult = attackSpeed.attack_speedMult ?? attackSpeed.main_stats?.attack_speedMult ?? inner?.attack_speedMult ?? inner?.main_stats?.attack_speedMult ?? 1.0;
        }
      }
      const mult = (typeof resolvedMult === 'number' && resolvedMult > 0) ? resolvedMult : 1.0;
      const effectiveSpd = baseSpd * mult;
      return effectiveSpd > 0 ? (1.0 / effectiveSpd) : 1.0;
    },

    /**
     * Calculates effective move speed velocity: effectiveSpeed = pixelSpeed * movespeedMult.
     * 
     * @param {number|Object} pixelSpeed - Base movespeed rating (px/s) or unit entity object.
     * @param {number} [movespeedMult=1.0] - Compound movement speed multiplier.
     * @returns {number} Net velocity in pixels per second.
     */
    getEffectiveSpeed: function (pixelSpeed, movespeedMult) {
      let baseSpeed = 0;
      if (typeof pixelSpeed === 'number') {
        baseSpeed = pixelSpeed;
      } else if (pixelSpeed && typeof pixelSpeed === 'object') {
        baseSpeed = pixelSpeed.main_stats?.movespeed ?? pixelSpeed.movespeed ?? 0;
      }
      const mult = (typeof movespeedMult === 'number') ? movespeedMult : 1.0;
      return baseSpeed * mult;
    },

    /**
     * Determines whether a unit is unable to perform basic attacks due to exile/suspension,
     * inactivity/death, Hard CC, Disarm, or active action locks maintained by EngineStatus.updateControlFlags.
     * 
     * @param {Object} unit - Unit entity.
     * @returns {boolean} True if unit action is locked or restricted.
     */
    isUnitUnableToAttack: function (unit) {
      if (isUnitExiledOrSuspended(unit)) return true;

      const engineUnit = resolveEngine('EngineUnit');
      const isInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
        ? engineUnit.isUnitInactive(unit)
        : (!unit || unit.isDead === true || unit.despawned === true || unit.breached === true || unit.hasReachedZone === true || (unit.main_stats?.health_current ?? unit.health_current ?? 0) <= 0);
      if (isInactive) return true;

      if (
        unit.isHardCC ||
        unit.isAttackRestricted ||
        unit.isDisarmed ||
        unit.isStunned ||
        unit.isFrozen ||
        unit.isSleeping ||
        unit.isSlept ||
        unit.isAsleep ||
        unit.isCharmed ||
        unit.isFeared ||
        unit.isIncapacitated ||
        unit.isCasting ||
        unit.isChanneling ||
        unit.actionLocked ||
        unit.isActionLocked
      ) {
        return true;
      }

      return false;
    },

    /**
     * Attacks the opposing damage zone if unit is within attack range and has no living unit target.
     * Attached units (such as Seraph `id: '040'` or any unit not explicitly opted out via
     * `canAttackDamageZoneWhileAttached === false`) may attack the opposing damage zone while
     * attached to a living host ally once no living non-stealthed enemies remain in their synced lane.
     * 
     * @param {Object} unit - Attacking unit entity.
     * @param {Object} simulationState - Master battle simulation state context.
     * @returns {boolean} True if attack was executed.
     */
    attackDamageZone: function (unit, simulationState) {
      if (!unit || this.isUnitUnableToAttack(unit)) return false;

      const engineUnit = resolveEngine('EngineUnit', simulationState);
      const unwrappedUnit = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;

      const isAttached = Boolean(
        unit.isAttached === true ||
        unit.attachedTo != null ||
        unit.attachedTarget != null ||
        (unwrappedUnit && (
          unwrappedUnit.isAttached === true ||
          unwrappedUnit.attachedTo != null ||
          unwrappedUnit.attachedTarget != null
        ))
      );

      const attachedHost = unit.attachedTo != null
        ? unit.attachedTo
        : (unit.attachedTarget != null
            ? unit.attachedTarget
            : (unwrappedUnit && unwrappedUnit.attachedTo != null
                ? unwrappedUnit.attachedTo
                : (unwrappedUnit && unwrappedUnit.attachedTarget != null
                    ? unwrappedUnit.attachedTarget
                    : null)));

      if (isAttached) {
        if (attachedHost != null) {
          const isHostAlive = (engineUnit && typeof engineUnit.isUnitAlive === 'function')
            ? engineUnit.isUnitAlive(attachedHost)
            : Boolean(
                attachedHost &&
                typeof attachedHost === 'object' &&
                !attachedHost.isDead &&
                !attachedHost.despawned &&
                !attachedHost.breached &&
                !attachedHost.hasReachedZone &&
                (attachedHost.main_stats?.health_current ?? attachedHost.health_current ?? 0) > 0
              );
          if (!isHostAlive) {
            return false;
          }
        }

        const explicitFlagValues = [
          unit.canAttackDamageZoneWhileAttached,
          unwrappedUnit ? unwrappedUnit.canAttackDamageZoneWhileAttached : undefined,
          unit.main_stats ? unit.main_stats.canAttackDamageZoneWhileAttached : undefined,
          unit.stats ? unit.stats.canAttackDamageZoneWhileAttached : undefined,
          unwrappedUnit && unwrappedUnit.main_stats ? unwrappedUnit.main_stats.canAttackDamageZoneWhileAttached : undefined,
          unwrappedUnit && unwrappedUnit.stats ? unwrappedUnit.stats.canAttackDamageZoneWhileAttached : undefined
        ];
        const hasExplicitOptIn = explicitFlagValues.indexOf(true) !== -1;
        const hasExplicitOptOut = explicitFlagValues.indexOf(false) !== -1;
        const isSeraphUnit = (
          String(unit.id || unit.unitId || '') === '040' ||
          String(unit.name || '').trim().toLowerCase() === 'seraph' ||
          (unwrappedUnit && (
            String(unwrappedUnit.id || unwrappedUnit.unitId || '') === '040' ||
            String(unwrappedUnit.name || '').trim().toLowerCase() === 'seraph'
          ))
        );

        if (!(hasExplicitOptIn || isSeraphUnit || !hasExplicitOptOut)) {
          return false;
        }
      }

      // Validation check: ensure unit has no active living non-stealthed unit target
      const currentTarget = unit.target || unit.currentTarget || unit.activeTarget ||
        (unwrappedUnit && (unwrappedUnit.target || unwrappedUnit.currentTarget || unwrappedUnit.activeTarget));
      if (currentTarget && typeof currentTarget === 'object' && !isUnitStealthed(currentTarget)) {
        const isCurrentTargetAlive = (engineUnit && typeof engineUnit.isUnitAlive === 'function')
          ? engineUnit.isUnitAlive(currentTarget)
          : (!currentTarget.isDead && !currentTarget.despawned && !currentTarget.breached && !currentTarget.hasReachedZone && (currentTarget.main_stats?.health_current ?? currentTarget.health_current ?? 0) > 0);
        if (isCurrentTargetAlive) {
          return false;
        }
      }

      const engineArena = resolveEngine('EngineArena', simulationState);
      const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width) || (simulationState.arenaConfig && simulationState.arenaConfig.width))) ||
                         (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.WIDTH) ||
                         1000;
      const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arena && simulationState.arena.height) || (simulationState.arenaConfig && simulationState.arenaConfig.height))) ||
                          (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.HEIGHT) ||
                          1250;

      const resolveCoord = function (axis) {
        if (typeof unit[axis] === 'number' && Number.isFinite(unit[axis])) return unit[axis];
        if (unit.position && typeof unit.position[axis] === 'number' && Number.isFinite(unit.position[axis])) return unit.position[axis];
        if (unwrappedUnit) {
          if (typeof unwrappedUnit[axis] === 'number' && Number.isFinite(unwrappedUnit[axis])) return unwrappedUnit[axis];
          if (unwrappedUnit.position && typeof unwrappedUnit.position[axis] === 'number' && Number.isFinite(unwrappedUnit.position[axis])) return unwrappedUnit.position[axis];
        }
        return 0;
      };
      const unitX = resolveCoord('x');
      const unitY = resolveCoord('y');

      let resolvedLane = unit.lane !== undefined ? unit.lane : (unwrappedUnit ? unwrappedUnit.lane : undefined);
      if (isAttached && attachedHost != null) {
        const unwrappedHost = (attachedHost.unit && typeof attachedHost.unit === 'object' && !Array.isArray(attachedHost.unit))
          ? attachedHost.unit
          : attachedHost;
        const hostLane = unwrappedHost.lane !== undefined ? unwrappedHost.lane : attachedHost.lane;
        const syncedHostLane = hostLane !== undefined
          ? hostLane
          : ((engineArena && typeof engineArena.getStandardizedLane === 'function')
              ? engineArena.getStandardizedLane(unwrappedHost, arenaWidth)
              : undefined);
        if (syncedHostLane !== undefined) {
          resolvedLane = syncedHostLane;
          unit.lane = syncedHostLane;
          if (unwrappedUnit) {
            unwrappedUnit.lane = syncedHostLane;
          }
        }
      }
      if (resolvedLane === undefined && engineArena && typeof engineArena.getStandardizedLane === 'function') {
        resolvedLane = engineArena.getStandardizedLane(unit, arenaWidth);
      }

      const normalizedTeam = (engineArena && typeof engineArena.getNormalizedTeam === 'function')
        ? engineArena.getNormalizedTeam(unit)
        : String(unit.team || unit.side || (unwrappedUnit && (unwrappedUnit.team || unwrappedUnit.side)) || '').trim().toLowerCase();
      const isUser = normalizedTeam === 'user' || normalizedTeam === 'player' || normalizedTeam === 'blue' || normalizedTeam === 'ally';
      const resolvedTeam = isUser ? 'user' : (normalizedTeam || 'enemy');
      const targetZoneY = isUser ? 40 : (arenaHeight - 40);

      const verticalDistance = Math.abs(unitY - targetZoneY);

      const range = unit.main_stats?.attack_range ?? unit.attack_range ?? unwrappedUnit?.main_stats?.attack_range ?? unwrappedUnit?.attack_range ?? 1;
      const pixelRange = (engineArena && typeof engineArena.getPixelRange === 'function')
        ? engineArena.getPixelRange(range)
        : (range || 0) * 35;

      const currentCooldown = typeof unit.attackCooldown === 'number'
        ? unit.attackCooldown
        : (unwrappedUnit && typeof unwrappedUnit.attackCooldown === 'number' ? unwrappedUnit.attackCooldown : 0);

      if (verticalDistance <= pixelRange) {
        if (currentCooldown <= 0) {
          const nextCooldown = this.getAttackInterval(unit);
          unit.attackCooldown = nextCooldown;
          unit.jitterTimer = 0.15;
          unit.jitterDuration = 0.15;
          if (unwrappedUnit) {
            unwrappedUnit.attackCooldown = nextCooldown;
            unwrappedUnit.jitterTimer = 0.15;
            unwrappedUnit.jitterDuration = 0.15;
          }

          handleAttackStealthBreak(unit, simulationState);

          const stageDamage = Math.max(0, Math.round(this.calculateStageDamage(unit)));

          if (range <= 1) {
            const syncRoundedMaxLives = function () {
              if (!simulationState || typeof simulationState !== 'object') return;
              if (simulationState.user_max_life !== null && Number.isFinite(Number(simulationState.user_max_life))) {
                simulationState.user_max_life = Math.max(0, Math.round(Number(simulationState.user_max_life)));
                if (simulationState.user && typeof simulationState.user === 'object') {
                  simulationState.user.max_life = simulationState.user_max_life;
                }
              }
              if (simulationState.enemy_max_life !== null && Number.isFinite(Number(simulationState.enemy_max_life))) {
                simulationState.enemy_max_life = Math.max(0, Math.round(Number(simulationState.enemy_max_life)));
                if (simulationState.enemy && typeof simulationState.enemy === 'object') {
                  simulationState.enemy.max_life = simulationState.enemy_max_life;
                }
              }
            };

            if (simulationState && typeof simulationState === 'object') {
              syncRoundedMaxLives();

              if (isUser) {
                const currentEnemyLife = (simulationState.enemy_life !== null && Number.isFinite(Number(simulationState.enemy_life)))
                  ? Number(simulationState.enemy_life)
                  : ((simulationState.enemy && typeof simulationState.enemy === 'object' && simulationState.enemy.current_life !== null && Number.isFinite(Number(simulationState.enemy.current_life)))
                      ? Number(simulationState.enemy.current_life)
                      : 0);
                simulationState.enemy_life = Math.max(0, Math.round(currentEnemyLife - stageDamage));
                if (simulationState.enemy && typeof simulationState.enemy === 'object') {
                  simulationState.enemy.current_life = simulationState.enemy_life;
                }
              } else {
                const currentUserLife = (simulationState.user_life !== null && Number.isFinite(Number(simulationState.user_life)))
                  ? Number(simulationState.user_life)
                  : ((simulationState.user && typeof simulationState.user === 'object' && simulationState.user.current_life !== null && Number.isFinite(Number(simulationState.user.current_life)))
                      ? Number(simulationState.user.current_life)
                      : 0);
                simulationState.user_life = Math.max(0, Math.round(currentUserLife - stageDamage));
                if (simulationState.user && typeof simulationState.user === 'object') {
                  simulationState.user.current_life = simulationState.user_life;
                }
              }

              syncRoundedMaxLives();
            }

            if (simulationState && Array.isArray(simulationState.events)) {
              simulationState.events.push({
                type: 'stage_breach',
                attacker: unit,
                damage: stageDamage,
                x: unitX,
                y: unitY
              });
            }

            if (simulationState && typeof simulationState.addFloatingText === 'function') {
              simulationState.addFloatingText({
                text: '-' + stageDamage,
                x: unitX,
                y: unitY - 20,
                color: '#ff4d4d'
              });
            }
            return true;
          } else {
            const projEngine = resolveEngine('EngineProjectile', simulationState);
            const projSpec = unit.projectile || (unwrappedUnit && unwrappedUnit.projectile) || {};
            const targetX = unitX;

            if (projEngine && typeof projEngine.spawnProjectile === 'function') {
              const stageBreachSpec = Object.assign({}, projSpec, {
                isStageBreach: true,
                stageDamage: stageDamage,
                damage: stageDamage,
                isDamageZoneTarget: true,
                targetZoneY: targetZoneY,
                targetX: targetX,
                targetY: targetZoneY,
                team: resolvedTeam
              });
              if (resolvedLane !== undefined && stageBreachSpec.lane === undefined) {
                stageBreachSpec.lane = resolvedLane;
              }

              projEngine.spawnProjectile(
                unit,
                { x: targetX, y: targetZoneY },
                stageBreachSpec,
                simulationState
              );
            }

            if (simulationState && Array.isArray(simulationState.events)) {
              simulationState.events.push({
                type: 'ranged_attack',
                attacker: unit,
                target: null,
                targetX: targetX,
                targetY: targetZoneY,
                x: unitX,
                y: unitY
              });
              simulationState.events.push({
                type: 'projectile_launch',
                attacker: unit,
                target: null,
                targetX: targetX,
                targetY: targetZoneY,
                x: unitX,
                y: unitY
              });
            }

            return true;
          }
        }
      }
      return false;
    },

    /**
     * Master Combat Frame Loop tick entry point called by EngineCore.run().
     * Iterates all living simulation entities to tick attack cooldowns, delegate lane target
     * acquisition directly to EngineTargeting.findLaneTarget, synchronize target lock properties,
     * enforce CC/Disarm action locks, evaluate and cast passive/active abilities, reveal stealth
     * upon attacking (unless persistent), trigger damage zone attacks, and execute Melee/Ranged basic attacks.
     * 
     * @param {Object} simulationState - Master simulation state object containing active entities.
     * @param {number} dt - Delta time elapsed since last frame (in seconds).
     * @param {Object} [engineRefs] - Optional subsystem engine references.
     */
    updateCombat: function (simulationState, dt, engineRefs) {
      const entities = (simulationState && (simulationState.entities || simulationState.units)) || (Array.isArray(simulationState) ? simulationState : null);
      if (!entities || !Array.isArray(entities)) {
        return;
      }

      const deltaTime = typeof dt === 'number' ? dt : 0;

      // Subsystem Resolution
      const engineAbilities = resolveEngine('EngineAbilities', simulationState, engineRefs);
      const engineTargeting = resolveEngine('EngineTargeting', simulationState, engineRefs);
      const engineArena = resolveEngine('EngineArena', simulationState, engineRefs);
      const engineUnit = resolveEngine('EngineUnit', simulationState, engineRefs);

      const arenaWidth = (simulationState && (simulationState.arenaWidth || (simulationState.arena && simulationState.arena.width) || (simulationState.arenaConfig && simulationState.arenaConfig.width))) ||
                         (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.WIDTH) ||
                         1000;
      const arenaHeight = (simulationState && (simulationState.arenaHeight || (simulationState.arena && simulationState.arena.height) || (simulationState.arenaConfig && simulationState.arenaConfig.height))) ||
                          (engineArena && engineArena.VIRTUAL_BOUNDS && engineArena.VIRTUAL_BOUNDS.HEIGHT) ||
                          1250;

      // Tick overall subsystem abilities if supported
      if (engineAbilities && typeof engineAbilities.updateAbilities === 'function') {
        engineAbilities.updateAbilities(simulationState, deltaTime);
      }

      for (let i = 0; i < entities.length; i++) {
        const unit = entities[i];
        const isAlive = (engineUnit && typeof engineUnit.isUnitAlive === 'function')
          ? engineUnit.isUnitAlive(unit)
          : Boolean(unit && !unit.isDead && !unit.despawned && !unit.breached && (unit.main_stats?.health_current ?? unit.health_current ?? 0) > 0);
        if (!isAlive) continue;

        // Decrement unit damage flash timer
        if (typeof unit.damageFlashTimer === 'number' && unit.damageFlashTimer > 0) {
          unit.damageFlashTimer = Math.max(0, unit.damageFlashTimer - deltaTime);
        }

        // Decrement unit jitter animation timer
        if (typeof unit.jitterTimer === 'number' && unit.jitterTimer > 0) {
          unit.jitterTimer = Math.max(0, unit.jitterTimer - deltaTime);
        }

        // Tick down attackCooldown
        if (typeof unit.attackCooldown === 'number' && unit.attackCooldown > 0) {
          unit.attackCooldown = Math.max(0, unit.attackCooldown - deltaTime);
        } else if (unit.attackCooldown === undefined) {
          unit.attackCooldown = 0;
        }

        // 1. PASSIVE ABILITY EVALUATION: Evaluated independently of basic attack cycles & action locks
        if (engineAbilities) {
          const abilitiesObj = unit.ability;
          if (abilitiesObj && typeof abilitiesObj === 'object') {
            for (const abilityId in abilitiesObj) {
              if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
              const abilityDef = abilitiesObj[abilityId];
              if (!abilityDef) continue;

              const isPassive = abilityDef.type === 'passive' || abilityDef.isPassive === true ||
                                (abilityDef.defaultConfig && (abilityDef.defaultConfig.type === 'passive' || abilityDef.defaultConfig.isPassive === true));

              if (isPassive) {
                const isAlreadyActive = Boolean(unit.passiveState && unit.passiveState[abilityId] && unit.passiveState[abilityId].active);
                if (!isAlreadyActive) {
                  // Passive evaluation does not reset attackCooldown, trigger jitter, or lock unit movement/actions
                  if (engineAbilities.canCast(unit, abilityId, null, simulationState, { isPassiveEvaluation: true })) {
                    engineAbilities.executeAbility(unit, abilityId, null, simulationState, {
                      isPassiveEvaluation: true,
                      isInitialActivation: true,
                      isInitialPassiveActivation: true,
                      ignoreCooldown: true,
                      bypassValidation: true
                    });
                  }
                }
              }
            }
          }
        }

        // Skip units afflicted by Hard CC, Disarm, or active action locks for basic attacks & active abilities
        if (this.isUnitUnableToAttack(unit)) {
          continue;
        }

        // Synchronize attached unit lane with living host ally (or kill/detach if host died) before target acquisition
        const unwrappedUnit = (unit.unit && typeof unit.unit === 'object' && !Array.isArray(unit.unit)) ? unit.unit : null;
        const isUnitAttached = Boolean(
          unit.isAttached === true ||
          (unwrappedUnit && unwrappedUnit.isAttached === true)
        );
        const attachedHost = unit.attachedTo != null
          ? unit.attachedTo
          : (unit.attachedTarget != null
              ? unit.attachedTarget
              : (unwrappedUnit && unwrappedUnit.attachedTo != null
                  ? unwrappedUnit.attachedTo
                  : (unwrappedUnit && unwrappedUnit.attachedTarget != null
                      ? unwrappedUnit.attachedTarget
                      : null)));
        let isActivelyAttachedToLivingHost = false;

        if (isUnitAttached && attachedHost != null) {
          const isHostAlive = (engineUnit && typeof engineUnit.isUnitAlive === 'function')
            ? engineUnit.isUnitAlive(attachedHost)
            : Boolean(
                attachedHost &&
                !attachedHost.isDead &&
                !attachedHost.despawned &&
                !attachedHost.breached &&
                (attachedHost.main_stats?.health_current ?? attachedHost.health_current ?? 0) > 0
              );

          if (isHostAlive) {
            isActivelyAttachedToLivingHost = true;
            const unwrappedHost = (attachedHost.unit && typeof attachedHost.unit === 'object' && !Array.isArray(attachedHost.unit))
              ? attachedHost.unit
              : attachedHost;
            const hostLane = unwrappedHost.lane !== undefined ? unwrappedHost.lane : attachedHost.lane;
            const resolvedHostLane = hostLane !== undefined
              ? hostLane
              : ((typeof unwrappedHost.x === 'number' && engineArena && typeof engineArena.getStandardizedLane === 'function')
                  ? engineArena.getStandardizedLane(unwrappedHost, arenaWidth)
                  : undefined);
            if (resolvedHostLane !== undefined) {
              unit.lane = resolvedHostLane;
              if (unwrappedUnit) {
                unwrappedUnit.lane = resolvedHostLane;
              }
            }
          } else {
            const shouldDieWithHost = Boolean(
              unit.dieWithHost === true ||
              unit.isVisualEffectOnly === true ||
              (unwrappedUnit && (unwrappedUnit.dieWithHost === true || unwrappedUnit.isVisualEffectOnly === true))
            );

            if (shouldDieWithHost) {
              const guardianState = (unwrappedUnit && unwrappedUnit._guardianGraceState) || unit._guardianGraceState;
              if (guardianState && typeof guardianState === 'object') {
                guardianState.active = false;
                guardianState.detached = true;
                if (guardianState.haloTelegraph && typeof guardianState.haloTelegraph === 'object') {
                  guardianState.haloTelegraph.active = false;
                  guardianState.haloTelegraph.expired = true;
                  guardianState.haloTelegraph.isDead = true;
                  guardianState.haloTelegraph.isPermanent = false;
                  guardianState.haloTelegraph.duration = 0;
                  guardianState.haloTelegraph.life = 0;
                }
                if (guardianState.tetherBeam && typeof guardianState.tetherBeam === 'object') {
                  guardianState.tetherBeam.active = false;
                  guardianState.tetherBeam.expired = true;
                  guardianState.tetherBeam.isDead = true;
                  guardianState.tetherBeam.isPermanent = false;
                  guardianState.tetherBeam.duration = 0;
                  guardianState.tetherBeam.life = 0;
                }
                guardianState.haloTelegraph = null;
                guardianState.tetherBeam = null;
              }

              unit.isAttached = false;
              unit.attachedTo = null;
              unit.attachedTarget = null;
              unit.attachedAllyId = null;
              unit.isVisualEffectOnly = false;
              unit.isUnaffectedByEffects = false;
              unit.dieWithHost = false;
              unit.isUntargetable = false;
              unit.untargetable = false;
              unit.isInvulnerable = false;
              unit.invulnerable = false;
              unit.isMoveRestricted = false;
              if (unwrappedUnit) {
                unwrappedUnit.isAttached = false;
                unwrappedUnit.attachedTo = null;
                unwrappedUnit.attachedTarget = null;
                unwrappedUnit.attachedAllyId = null;
                unwrappedUnit.isVisualEffectOnly = false;
                unwrappedUnit.isUnaffectedByEffects = false;
                unwrappedUnit.dieWithHost = false;
                unwrappedUnit.isUntargetable = false;
                unwrappedUnit.untargetable = false;
                unwrappedUnit.isInvulnerable = false;
                unwrappedUnit.invulnerable = false;
                unwrappedUnit.isMoveRestricted = false;
              }

              const targetUnitToKill = unwrappedUnit || unit;
              if (engineUnit && typeof engineUnit.syncHealth === 'function') {
                engineUnit.syncHealth(targetUnitToKill, 0);
                if (unit !== targetUnitToKill) {
                  engineUnit.syncHealth(unit, 0);
                }
              }

              targetUnitToKill.health_current = 0;
              targetUnitToKill.isDead = true;
              if (targetUnitToKill.main_stats && typeof targetUnitToKill.main_stats === 'object') {
                targetUnitToKill.main_stats.health_current = 0;
                targetUnitToKill.main_stats.isDead = true;
              }
              if (targetUnitToKill.stats && typeof targetUnitToKill.stats === 'object') {
                targetUnitToKill.stats.health_current = 0;
                targetUnitToKill.stats.isDead = true;
              }

              unit.health_current = 0;
              unit.isDead = true;
              if (unit.main_stats && typeof unit.main_stats === 'object') {
                unit.main_stats.health_current = 0;
                unit.main_stats.isDead = true;
              }
              if (unit.stats && typeof unit.stats === 'object') {
                unit.stats.health_current = 0;
                unit.stats.isDead = true;
              }

              if (
                simulationState &&
                Array.isArray(simulationState.events) &&
                !targetUnitToKill._deathEventEmitted &&
                !unit._deathEventEmitted
              ) {
                targetUnitToKill._deathEventEmitted = true;
                unit._deathEventEmitted = true;
                simulationState.events.push({
                  type: 'unit_death',
                  unit: targetUnitToKill,
                  target: targetUnitToKill,
                  attacker: null,
                  x: targetUnitToKill.x,
                  y: targetUnitToKill.y
                });
              }

              continue;
            }

            unit.isAttached = false;
            unit.attachedTo = null;
            if (unit.attachedTarget !== undefined) unit.attachedTarget = null;
            if (unit.attachedAllyId !== undefined) unit.attachedAllyId = null;
            unit.isUntargetable = false;
            unit.untargetable = false;
            unit.isMoveRestricted = false;
            if (unwrappedUnit) {
              unwrappedUnit.isAttached = false;
              unwrappedUnit.attachedTo = null;
              if (unwrappedUnit.attachedTarget !== undefined) unwrappedUnit.attachedTarget = null;
              if (unwrappedUnit.attachedAllyId !== undefined) unwrappedUnit.attachedAllyId = null;
              unwrappedUnit.isUntargetable = false;
              unwrappedUnit.untargetable = false;
              unwrappedUnit.isMoveRestricted = false;
            }
            const guardianState = (unwrappedUnit && unwrappedUnit._guardianGraceState) || unit._guardianGraceState;
            if (guardianState && guardianState.active && !guardianState.detached) {
              guardianState.active = false;
              guardianState.detached = true;
              if (typeof guardianState.originalScale === 'number') {
                unit.scale = guardianState.originalScale;
                if (unit.model_config && typeof unit.model_config === 'object') {
                  unit.model_config.scale = guardianState.originalScale;
                }
                if (unwrappedUnit) {
                  unwrappedUnit.scale = guardianState.originalScale;
                  if (unwrappedUnit.model_config && typeof unwrappedUnit.model_config === 'object') {
                    unwrappedUnit.model_config.scale = guardianState.originalScale;
                  }
                }
              }
              if (guardianState.haloTelegraph && typeof guardianState.haloTelegraph === 'object') {
                guardianState.haloTelegraph.active = false;
                guardianState.haloTelegraph.expired = true;
                guardianState.haloTelegraph.isDead = true;
                guardianState.haloTelegraph.duration = 0;
                guardianState.haloTelegraph.life = 0;
              }
              if (guardianState.tetherBeam && typeof guardianState.tetherBeam === 'object') {
                guardianState.tetherBeam.active = false;
                guardianState.tetherBeam.expired = true;
                guardianState.tetherBeam.isDead = true;
                guardianState.tetherBeam.duration = 0;
                guardianState.tetherBeam.life = 0;
              }
              guardianState.haloTelegraph = null;
              guardianState.tetherBeam = null;
            }
          }
        }

        // Damage Zone Override (attack_target_allowed === 'enemy_damage_zone')
        const targetAllowed = unit.main_stats?.attack_target_allowed ?? unit.attack_target_allowed;
        let target = null;

        if (targetAllowed === 'enemy_damage_zone') {
          syncUnitTargetLock(unit, null);
        } else {
          if (engineTargeting && typeof engineTargeting.clearStaleTargetReferences === 'function') {
            engineTargeting.clearStaleTargetReferences(unit);
          }

          // Clear stale or stealthed pre-existing target locks before acquiring a new target
          const existingTarget = unit.target || unit.currentTarget || unit.activeTarget;
          const isExistingInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
            ? engineUnit.isUnitInactive(existingTarget)
            : (!existingTarget || existingTarget.isDead || existingTarget.despawned || existingTarget.breached || (existingTarget.main_stats && existingTarget.main_stats.health_current <= 0) || existingTarget.health_current <= 0);
          const isExistingTargetInvalid = isExistingInactive || isUnitStealthed(existingTarget);

          if (isExistingTargetInvalid) {
            syncUnitTargetLock(unit, null);
          }

          const targetOverride = unit.targetOverride || null;

          // Delegate target acquisition directly to EngineTargeting.findLaneTarget
          let resolvedTarget = (engineTargeting && typeof engineTargeting.findLaneTarget === 'function')
            ? engineTargeting.findLaneTarget(unit, entities, arenaWidth, arenaHeight, targetOverride)
            : null;

          const isAcquiredInactive = (engineUnit && typeof engineUnit.isUnitInactive === 'function')
            ? engineUnit.isUnitInactive(resolvedTarget)
            : (!resolvedTarget || resolvedTarget.isDead || resolvedTarget.despawned || resolvedTarget.breached || (resolvedTarget.main_stats && resolvedTarget.main_stats.health_current <= 0) || resolvedTarget.health_current <= 0);
          const isTargetInvalid = isAcquiredInactive || isUnitStealthed(resolvedTarget);

          if (isTargetInvalid) {
            resolvedTarget = null;
          }

          target = resolvedTarget;
          syncUnitTargetLock(unit, resolvedTarget);
        }

        // 2. ACTIVE ABILITY EVALUATION & EXECUTION
        let activeAbilityExecuted = false;
        if (engineAbilities && !this.isUnitUnableToAttack(unit)) {
          const currentTarget = unit.target || unit.activeTarget || unit.currentTarget || null;
          const abilitiesObj = unit.ability;

          if (abilitiesObj && typeof abilitiesObj === 'object') {
            for (const abilityId in abilitiesObj) {
              if (!Object.prototype.hasOwnProperty.call(abilitiesObj, abilityId)) continue;
              const abilityDef = abilitiesObj[abilityId];
              if (!abilityDef) continue;

              const isPassive = abilityDef.type === 'passive' || abilityDef.isPassive === true ||
                                (abilityDef.defaultConfig && (abilityDef.defaultConfig.type === 'passive' || abilityDef.defaultConfig.isPassive === true));

              if (!isPassive) {
                if (this.isUnitUnableToAttack(unit)) {
                  break;
                }

                if (engineAbilities.canCast(unit, abilityId, currentTarget, simulationState)) {
                  const result = engineAbilities.executeAbility(unit, abilityId, currentTarget, simulationState);
                  if (result && result.success) {
                    activeAbilityExecuted = true;
                    break;
                  }
                }
              }
            }
          }
        }

        // Prevent immediate overlapping basic attack execution on the same frame if an active ability executed
        if (activeAbilityExecuted) {
          continue;
        }

        if (targetAllowed === 'enemy_damage_zone') {
          this.attackDamageZone(unit, simulationState);
          continue;
        }

        if (target && isUnitStealthed(target)) {
          target = null;
          syncUnitTargetLock(unit, null);
        }

        if (target && !isUnitStealthed(target)) {
          // Check attack reach (attack_range * 35 + targetRadius) via EngineArena helpers
          const range = unit.main_stats?.attack_range ?? unit.attack_range ?? 1;
          const pixelRange = (engineArena && typeof engineArena.getPixelRange === 'function')
            ? engineArena.getPixelRange(range)
            : (range || 0) * 35;
          const dist = (engineArena && typeof engineArena.getDistance === 'function')
            ? engineArena.getDistance(unit, target)
            : Math.hypot((target.x || 0) - (unit.x || 0), (target.y || 0) - (unit.y || 0));

          const targetRadius = (engineArena && typeof engineArena.getUnitRadius === 'function')
            ? engineArena.getUnitRadius(target, 24)
            : ((target ? (target.model_config?.radius ?? target.radius ?? 24) : 24) * (target ? (target.model_config?.scale ?? target.scale ?? 1.0) : 1.0));

          let effectiveReach = pixelRange + targetRadius;

          if (range <= 1) {
            const attackerRadius = (engineArena && typeof engineArena.getUnitRadius === 'function')
              ? engineArena.getUnitRadius(unit, 24)
              : ((unit.model_config?.radius ?? unit.radius ?? 24) * (unit.model_config?.scale ?? unit.scale ?? 1.0));
            const minCollisionDist = attackerRadius + targetRadius;

            effectiveReach = Math.max(pixelRange + targetRadius, minCollisionDist + 12);
          }

          // If in range, reset attackCooldown and execute basic attack
          if (dist <= effectiveReach) {
            if (unit.attackCooldown <= 0) {
              if (isUnitStealthed(target)) {
                syncUnitTargetLock(unit, null);
                continue;
              }

              const atkSpeed = unit.main_stats?.attack_speed ?? unit.attack_speed ?? 1.0;
              const atkSpeedMult = unit.attack_speedMult !== undefined ? unit.attack_speedMult : 1.0;

              // Reset attackCooldown = 1.0 / (attack_speed * attack_speedMult)
              unit.attackCooldown = this.getAttackInterval(atkSpeed, atkSpeedMult);
              unit.jitterTimer = 0.15;
              unit.jitterDuration = 0.15;

              // Stealth Break: Reveal unit when attacking unless protected by persistent stealth
              handleAttackStealthBreak(unit, simulationState, engineRefs);

              // Execute Basic Attack
              if (range <= 1) {
                if (!isActivelyAttachedToLivingHost) {
                  const attackerRadius = (engineArena && typeof engineArena.getUnitRadius === 'function')
                    ? engineArena.getUnitRadius(unit, 24)
                    : ((unit.model_config?.radius ?? unit.radius ?? 24) * (unit.model_config?.scale ?? unit.scale ?? 1.0));
                  const minCollisionDist = attackerRadius + targetRadius;

                  if (dist < minCollisionDist) {
                    const dx = unit.x - target.x;
                    const dy = unit.y - target.y;
                    const d = Math.sqrt(dx * dx + dy * dy) || 1;

                    unit.x = target.x + (dx / d) * (minCollisionDist + 2);
                    unit.y = target.y + (dy / d) * (minCollisionDist + 2);
                  }
                }

                // Melee (range <= 1): applies direct net damage immediately
                this.calculateAndApplyDamage(unit, target, {}, simulationState);
              } else {
                // Ranged (range > 1): spawns a projectile via EngineProjectile.spawnProjectile
                const projEngine = resolveEngine('EngineProjectile', simulationState, engineRefs);
                const projSpec = unit.projectile || {};
                if (projEngine && typeof projEngine.spawnProjectile === 'function') {
                  projEngine.spawnProjectile(unit, target, projSpec, simulationState);
                }

                // Ranged launch event logging
                if (simulationState && Array.isArray(simulationState.events)) {
                  simulationState.events.push({
                    type: 'ranged_attack',
                    attacker: unit,
                    target: target,
                    x: unit.x,
                    y: unit.y
                  });
                  simulationState.events.push({
                    type: 'projectile_launch',
                    attacker: unit,
                    target: target,
                    x: unit.x,
                    y: unit.y
                  });
                }
              }
            }
          }
        } else {
          // ONLY if target is null (no living non-stealthed enemy units remain in the assigned lane):
          this.attackDamageZone(unit, simulationState);
        }
      }
    }
  };

  return EngineCombat;
}));