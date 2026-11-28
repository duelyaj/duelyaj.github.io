/**
 * engine_logger.js - Battle & Simulation Logger
 *
 * Sole authority for formatting, prefixing, recording, and retrieving combat
 * and simulation log entries in `battle_logs`.
 */

(function (root, factory) {
  const EngineLogger = factory();

  if (typeof define === 'function' && define.amd) {
    define([], function () {
      return EngineLogger;
    });
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = EngineLogger;
  }

  if (typeof globalThis !== 'undefined') globalThis.EngineLogger = EngineLogger;
  if (typeof window !== 'undefined') window.EngineLogger = EngineLogger;
  if (typeof self !== 'undefined') self.EngineLogger = EngineLogger;
  if (typeof global !== 'undefined') global.EngineLogger = EngineLogger;
  if (root && typeof root === 'object') root.EngineLogger = EngineLogger;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * Returns `target` when it is a non-null, non-array object; otherwise `null`.
   *
   * @param {*} target
   * @returns {Object|null}
   */
  function asStateObject(target) {
    return target && typeof target === 'object' && !Array.isArray(target) ? target : null;
  }

  /**
   * Validates and normalizes a round candidate to a finite number, preserving `0`
   * and explicit integers while falling back when `NaN`, non-finite, or non-numeric.
   *
   * @param {*} candidate
   * @param {number} [fallback=1]
   * @returns {number}
   */
  function resolveRound(candidate, fallback = 1) {
    if (typeof candidate === 'number') {
      return Number.isFinite(candidate) ? candidate : fallback;
    }
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      const parsed = Number(candidate);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    return fallback;
  }

  /**
   * Formats a combat or simulation log entry with round context and metadata.
   *
   * @param {string|Object} entry - Raw log message string or structured event object.
   * @param {number} [round=1] - Current simulation round number.
   * @returns {string|Object} Formatted log entry.
   */
  function formatEntry(entry, round = 1) {
    const resolvedRound = resolveRound(round, 1);

    if (typeof entry === 'string') {
      return entry.startsWith('[Round ') ? entry : `[Round ${resolvedRound}] ${entry}`;
    }

    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const existingRound = entry.round ?? resolvedRound;
      return Object.assign({}, entry, {
        round: resolveRound(existingRound, resolvedRound),
        timestamp: entry.timestamp ?? Date.now()
      });
    }

    return entry;
  }

  /**
   * Formats and appends a log entry to `battle_logs` on a simulation state object
   * or directly into a `battle_logs` array.
   *
   * @param {Object|Array} stateOrLogs - Simulation state object or direct `battle_logs` array.
   * @param {string|Object} entry - Log message string or structured event object.
   * @param {number} [roundOverride] - Optional explicit round overriding `state.round`.
   * @returns {string|Object|null} The formatted entry, or `null` if `entry` is nullish.
   */
  function log(stateOrLogs, entry, roundOverride) {
    if (entry === undefined || entry === null) {
      return null;
    }

    const state = asStateObject(stateOrLogs);
    const stateRound = state ? resolveRound(state.round, 1) : 1;
    const round = resolveRound(roundOverride, stateRound);
    const formatted = formatEntry(entry, round);

    if (Array.isArray(stateOrLogs)) {
      if (Object.isExtensible(stateOrLogs)) {
        try {
          stateOrLogs.push(formatted);
        } catch (_err) {
          // Safely ignore push failures on locked arrays
        }
      }
    } else if (state) {
      if (!Array.isArray(state.battle_logs)) {
        if (Object.isExtensible(state) || Object.prototype.hasOwnProperty.call(state, 'battle_logs')) {
          try {
            state.battle_logs = [];
          } catch (_err) {
            // Safely ignore assignment failures on frozen/read-only state objects
          }
        }
      }
      if (Array.isArray(state.battle_logs) && Object.isExtensible(state.battle_logs)) {
        try {
          state.battle_logs.push(formatted);
        } catch (_err) {
          // Safely ignore push failures on locked battle_logs arrays
        }
      }
    }

    return formatted;
  }

  /**
   * Safely retrieves the `battle_logs` array from a simulation state object.
   *
   * @param {Object} state - Simulation state object.
   * @returns {Array<string|Object>} The `state.battle_logs` array, or `[]` if unavailable.
   */
  function getLogs(state) {
    const target = asStateObject(state);
    return Array.isArray(target?.battle_logs) ? target.battle_logs : [];
  }

  /**
   * Clears `battle_logs` in-place for an array or resets `state.battle_logs = []` on a state object.
   *
   * @param {Object|Array} state - Simulation state object or `battle_logs` array.
   * @returns {Array} The cleared `battle_logs` array.
   */
  function clearLogs(state) {
    if (Array.isArray(state)) {
      const lengthDesc = Object.getOwnPropertyDescriptor(state, 'length');
      if (!lengthDesc || lengthDesc.writable !== false) {
        try {
          state.length = 0;
        } catch (_err) {
          // Safely ignore truncation failures on locked arrays
        }
      }
      return state;
    }

    const target = asStateObject(state);
    if (!target) {
      return [];
    }

    if (Object.isExtensible(target) || Object.prototype.hasOwnProperty.call(target, 'battle_logs')) {
      try {
        target.battle_logs = [];
        return target.battle_logs;
      } catch (_err) {
        // Fall back to in-place array truncation if property assignment is blocked
      }
    }

    if (Array.isArray(target.battle_logs)) {
      const lengthDesc = Object.getOwnPropertyDescriptor(target.battle_logs, 'length');
      if (!lengthDesc || lengthDesc.writable !== false) {
        try {
          target.battle_logs.length = 0;
        } catch (_err) {
          // Safely ignore truncation failures on locked arrays
        }
      }
      return target.battle_logs;
    }

    return [];
  }

  return {
    formatEntry,
    log,
    getLogs,
    clearLogs
  };
}));