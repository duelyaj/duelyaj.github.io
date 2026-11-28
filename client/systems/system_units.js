/**
 * system_units.js - Standalone Dedicated Game Unit Registry
 * 
 * Reusable UMD (Universal Module Definition) module designed exclusively for
 * registering, indexing, querying, and managing game unit definitions.
 * 
 * Compatibility & Usage:
 * - AMD (e.g., RequireJS): Standard module definition via `define([], factory)`.
 * - CommonJS (e.g., Node.js): Exported directly via `module.exports = factory()`.
 * - Browser / Global context: Exposed on `window` / `self` / `globalThis` as `SystemUnitRegistry`.
 * 
 * The default module export provides a singleton instance of `Registry` while also
 * exposing the underlying class constructor under `.RegistryClass` for custom instantiations.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    // Expose global singleton
    root.SystemUnitRegistry = factory();
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Registry class managing game unit definitions, state resets, queries, and event dispatches.
   */
  class Registry {

    /* ==========================================================================
       Section 1: Constructor & Core State Initialization
       ========================================================================== */

    /**
     * Creates a new instance of the Registry class.
     * Initializes internal map storage for units and a Set for event listeners.
     */
    constructor() {
      /**
       * Internal lookup storage mapping unit key (ID or name) to unit definition object.
       * @type {Map<string|number, Object>}
       * @private
       */
      this._units = new Map();

      /**
       * Internal set storing registered event listener callback functions.
       * @type {Set<Function>}
       * @private
       */
      this._listeners = new Set();
    }

    /**
     * Clears all registered unit definitions and unregisters all event listeners.
     * Restores internal storage structures to initial empty states.
     * 
     * @returns {void}
     */
    reset() {
      this._units.clear();
      this._listeners.clear();
    }

    /* ==========================================================================
       Section 2: Unit Registration & Mutation
       ========================================================================== */

    /**
     * Registers a unit definition object within the registry index.
     * 
     * Dynamic Validation & Side Effects:
     * - Logs a warning and returns false if `unitModule` is falsy.
     * - Evaluates key using fallback pattern (`unitModule.id || unitModule.name`).
     * - Logs an error and returns false if neither `id` nor `name` is specified.
     * - Logs a warning if registering a key that already exists in the registry.
     * - Triggers 'unitRegistered' event notification to all listeners upon success.
     * 
     * @param {Object} unitModule - Unit definition object containing an 'id' or 'name' property.
     * @returns {boolean} True if registration succeeded; false if validation failed.
     */
    register(unitModule) {
      if (!unitModule) {
        console.warn('[SystemUnitRegistry] Attempted to register empty unit module.');
        return false;
      }

      // Dynamic lookup key fallback: preferred 'id' falling back to 'name'
      const key = unitModule.id || unitModule.name;
      if (!key) {
        console.error('[SystemUnitRegistry] Unit module missing required "id" or "name" property:', unitModule);
        return false;
      }

      if (this._units.has(key)) {
        console.warn(`[SystemUnitRegistry] Overwriting existing unit key: "${key}"`);
      }

      this._units.set(key, unitModule);

      // Console log reporting unit registration
      const displayName = unitModule.name ? `${unitModule.name} (ID: ${key})` : `ID: ${key}`;
      //console.log(`[SystemUnitRegistry] Successfully registered unit: ${displayName}`, unitModule);

      this._emit('unitRegistered', unitModule);
      return true;
    }

    /**
     * Removes a registered unit definition by its identifier or name key.
     * Triggers 'unitUnregistered' event with the removed unit payload upon removal.
     * 
     * @param {string|number} id - Unique identifier or key of the unit to remove.
     * @returns {boolean} True if unit existed and was removed; false if key was not found.
     */
    unregister(id) {
      if (!this._units.has(id)) return false;
      const removed = this._units.get(id);
      this._units.delete(id);
      this._emit('unitUnregistered', removed);
      return true;
    }

    /* ==========================================================================
       Section 3: Unit Query & Inspection
       ========================================================================== */

    /**
     * Retrieves a unit definition object by its identifier or key.
     * 
     * @param {string|number} id - Unique identifier or key of the requested unit.
     * @returns {Object|null} The matching unit definition object, or null if not found.
     */
    getUnit(id) {
      return this._units.get(id) || null;
    }

    /**
     * Checks whether a unit definition exists in the registry for a given key.
     * 
     * @param {string|number} id - Unique identifier or key to check.
     * @returns {boolean} True if the unit key exists in the registry; false otherwise.
     */
    hasUnit(id) {
      return this._units.has(id);
    }

    /**
     * Returns an array containing all currently registered unit definition objects.
     * 
     * @returns {Array<Object>} List of all registered unit definition objects.
     */
    getAllUnits() {
      return Array.from(this._units.values());
    }

    /**
     * Filters registered unit definitions based on a custom predicate function.
     * Evaluates predicate type and safe-guards against non-function inputs.
     * 
     * @param {Function} predicate - Callback function executed for each unit (unit => boolean).
     * @returns {Array<Object>} Filtered list of unit objects, or empty array if predicate is invalid.
     */
    filterUnits(predicate) {
      if (typeof predicate !== 'function') return [];
      return this.getAllUnits().filter(predicate);
    }

    /* ==========================================================================
       Section 4: Event Subscription System
       ========================================================================== */

    /**
     * Subscribes a listener callback to registry event notifications.
     * Validates that callback is a function prior to subscription.
     * 
     * @param {Function} callback - Callback function receiving arguments `(eventType, data)`.
     * @returns {void}
     */
    on(callback) {
      if (typeof callback === 'function') {
        this._listeners.add(callback);
      }
    }

    /**
     * Removes a previously registered event listener callback.
     * 
     * @param {Function} callback - The callback function to unregister.
     * @returns {void}
     */
    off(callback) {
      this._listeners.delete(callback);
    }

    /**
     * Internal event emitter method that iterates through registered listeners.
     * Encapsulates listener execution inside try...catch blocks to prevent
     * individual listener errors from crashing the execution loop or registry state.
     * 
     * @param {string} event - Name of the event being broadcasted (e.g., 'unitRegistered').
     * @param {*} payload - Payload data associated with the event dispatch.
     * @private
     * @returns {void}
     */
    _emit(event, payload) {
      this._listeners.forEach(fn => {
        try {
          fn(event, payload);
        } catch (err) {
          console.error('[SystemUnitRegistry] Error executing listener:', err);
        }
      });
    }
  }

  /* ==========================================================================
     Exports & Global Exposure
     ========================================================================== */

  // Create primary global singleton instance
  const singleton = new Registry();

  // Expose class constructor on singleton for custom instantiation needs
  singleton.RegistryClass = Registry;

  // Return singleton instance as default module payload
  return singleton;
}));