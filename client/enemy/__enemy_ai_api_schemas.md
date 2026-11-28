==========================================
ENTER THIS TO UPDATE THIS FILE BEFORE CREATING OR UPDATING ENEMY AI MODULES
==========================================
!!! WHEN UPDATING THE API AND SCHEMA USE THE FOLLOWING PROMPT !!!!!
==========================================
* extract the uploaded enemy ai file public API and schemas and store them to _enemy_ai_api_schema.md
* if the enemy ai file public API and schemas already exist inside _enemy_ai_api_schema.md then
* just update it instead but if it does not contain any then add it instead
* remember to update the time and date of the engine file added/updated inside _enemy_ai_api_schema.md
==========================================

# Enemy AI Modules — Public API & Schemas Reference

> **Purpose:** Authoritative API and schema reference extracted from Enemy AI subsystem source files (`enemy_ai_brain.js`, `enemy_ai_helper.js`, and `enemy_ai_utils.js`). Consult this document before creating, updating, or integrating Enemy AI modules.

### Document Update Log

| Enemy AI File | Exported Symbol | Last Added / Updated |
| :--- | :--- | :--- |
| `enemy_ai_brain.js` | `EnemyAIBrain` | 2026-11-26  --> 7:51 PM |
| `enemy_ai_helper.js` | `EnemyAIHelper` | 2026-11-26  --> 7:53 PM |
| `enemy_ai_utils.js` | `EnemyAIUtils` | 2026-11-25  --> 3:35 AM |

---

## Table of Contents

- [1. EnemyAIBrain (`enemy_ai_brain.js`)](#1-enemyaibrain-enemy_ai_brainjs)
  - [1.1 Constants, Guards & Runtime Dependencies](#11-constants-guards--runtime-dependencies)
  - [1.2 Public API Summary](#12-public-api-summary)
  - [1.3 Detailed Method Reference](#13-detailed-method-reference)
  - [1.4 Tactical Scoring & Optimization Pipeline](#14-tactical-scoring--optimization-pipeline)
  - [1.5 Data, Options & Output Schemas](#15-data-options--output-schemas)
- [2. EnemyAIHelper (`enemy_ai_helper.js`)](#2-enemyaihelper-enemy_ai_helperjs)
  - [2.1 Constants & Registry Dependencies](#21-constants--registry-dependencies)
  - [2.2 Public API Summary](#22-public-api-summary)
  - [2.3 Detailed Method Reference](#23-detailed-method-reference)
  - [2.4 Analytics, Bayesian Calibration & Adjustment Formulas](#24-analytics-bayesian-calibration--adjustment-formulas)
  - [2.5 Data, Analytics & Profile Schemas](#25-data-analytics--profile-schemas)
- [3. EnemyAIUtils (`enemy_ai_utils.js`)](#3-enemyaiutils-enemy_ai_utilsjs)
  - [3.1 Shared Constants, Internal Caches & Dynamic Getters](#31-shared-constants-internal-caches--dynamic-getters)
  - [3.2 Public API Summary](#32-public-api-summary)
  - [3.3 Detailed Method Reference](#33-detailed-method-reference)
  - [3.4 Dataset (`ai_data` v2) & Match-History Schemas](#34-dataset-ai_data-v2--match-history-schemas)

---

## 1. EnemyAIBrain (`enemy_ai_brain.js`)

**Last Updated:** 2026-11-26  --> 7:51 PM  
**Exported Symbol:** `EnemyAIBrain` (UMD: AMD `define`, CommonJS `module.exports` + `globalThis.EnemyAIBrain`, browser globals `root.EnemyAIBrain`, `globalThis.EnemyAIBrain`, `window.EnemyAIBrain`, `self.EnemyAIBrain`)  
**Role:** Context-Aware Tactical Matchup & Multi-Lane AI Engine. Evaluates candidate multi-lane deployments across `Left Lane` and `Right Lane` (`2+2`, `2+1`, `2+0`, `1+1`, `1+0`) against observable opponent hand/scouted units using `ai_data` (v2) across four weighted dimensions (Positional Slot Suitability, Situational Matchup Matrix, Trait/Counter/Aura/Solo-Aura-Guard/Dive/Unopposed-Flank & `cross_lane_swarm` Anti-Synergy/Cross-Lane Peel/Anti-Illusionist/No-Frontline Punish Synergy, and Macro Multi-Lane Optimization including `Guardian` + split-carry counter-guards, zero-frontline split-lane `Abjurer` (`global_silence`) / artillery contesting, and zero-frontline board discipline). Integrates read-only match history calibration via `EnemyAIHelper` and excludes visual-effect-only / untargetable entities (such as an attached Seraph via `guardian_grace`) via multi-level local guards and `EngineTargeting`.

### 1.1 Constants, Guards & Runtime Dependencies

| Internal Constant | Value | Description |
| :--- | :--- | :--- |
| `TIE_BREAK_WINDOW` | `2.5` | Default score delta threshold (`<= 2.5`) within which canonical `(unit -> lane)` deployment plans compete in quadratic weighted random selection. |
| `LOSING_STREAK_TIE_BREAK_WINDOW` | `0.75` | Tightened tie-break score delta window applied when `historyProfile` shows an active opponent win streak (`currentStreak.side === 'user' && currentStreak.count >= 2`). |
| `SNIPER_LINE_AOE_TAGS` | `Set(['sniper_range', 'backline_snipe', 'line_aoe', 'armor_ignore'])` | Trait tags qualifying an AI `artillery` unit in `*-back` for no-frontline punish bonuses (`+6.5`) and qualifying units as backline pressure units. |
| `AOE_CARRY_UNIT_KEYS` | `Set(['unit_009', 'unit_010', 'unit_011', 'unit_012', 'unit_031', 'unit_032'])` | Canonical AoE carry unit keys (`Evoker`, `Sorcerer`, `Arsonist`, `Frostweaver`, `Tidecaller`, `Starcaller`) that exempt paired single-target tanks from anti-Illusionist penalties. |
| `REQUIRED_UTIL_METHODS` | 18 method names | Validated on any resolved `EnemyAIUtils` instance (throws an `Error` if any required method is missing): `resolveAiData`, `resolveMatchHistory`, `normalizeUnitKey`, `normalizeToAiKey`, `deepCloneUnit`, `combinations`, `permutations`, `getNeutralScore`, `getSafeStats`, `computeStatPower`, `resolveUnitRoleWithFallback`, `getSlotProfile`, `getUnitPushTempo`, `getMatchupScore`, `getAverageRosterMetric`, `getUnitTagProfile`, `hasAnyTraitInSet`, `parseLaneSide`. |

- **Visual-Effect & Targetability Guards (`isIgnoredVisualEffectUnit` & `hasRuntimeCombatState`):**
  - Unwraps up to 4 levels of nested `unit.unit` wrappers and inspects the root object, `main_stats`, and `stats` for `isVisualEffectOnly === true`, `isUnaffectedByEffects === true`, `isUntargetable === true`, or `untargetable === true`.
  - When `EngineTargeting` is available and `hasRuntimeCombatState(unit)` detects runtime combat/instance fields (`health_current`, `instanceId`, `team`, `side`, numeric `x`, `isDead`, `despawned`, `breached`, `hasReachedZone`, `isExiled`, `isSuspended`, `isHidden`, `isStealthed`, `stealth`, `isInvulnerable`, `invulnerable`, `statusEffects`, `statuses`), also filters out any unit where `EngineTargeting.isTargetable(unit, observerTeam) === false`.
- **Threat, Role & Trait Inspection Helpers:**
  - `hasUnopposedFlankTrait(aiData, unitKey, unit, utils)`: Returns `true` if `unitKey === 'unit_025'` or `'unopposed_flank'` is present in `aiData[unitKey].traits` or runtime `unit.traits`.
  - `hasCrossLaneSwarmTrait(aiData, unitKey, unit, utils)`: Returns `true` if `unitKey === 'unit_032'` (`Houndmaster`) or `'cross_lane_swarm'` is present in merged traits.
  - `hasGlobalSilenceTrait(aiData, unitKey, unit, utils)`: Returns `true` if `unitKey === 'unit_036'` (`Abjurer`) or `'global_silence'` is present in merged traits.
  - `hasFlankOrSplitThreat(aiData, unitKey, unit, utils)`: Returns `true` if `hasUnopposedFlankTrait` is `true` or `'split_push'` is present in `aiData[unitKey].traits` or runtime `unit.traits`.
  - `getMergedUnitTraits(aiData, unitKey, unit, utils)`: Deduplicates and merges `aiData[unitKey].traits` with runtime `unit.traits`.
  - `isProtectiveAuraTank(aiData, unitKey, unit, utils)`: Returns `true` if resolved role is `'tank'` and merged traits contain any tag in `utils.PROTECTIVE_AURA_TAGS` or `'passive_aura'`.
  - `isDamageRedirectTank(aiData, unitKey, unit, utils)`: Returns `true` if `unitKey === 'unit_009'` (`Guardian`) or merged traits include `'damage_redirect'`.
  - `isBacklineCarryRole(aiData, unitKey, unit, utils)`: Returns `true` if resolved role is `'artillery'` or `'summoner'`.
  - `hasZeroEnemyFrontline(aiData, observableEnemies, utils)`: Returns `true` when `observableEnemies` contains at least one valid unit and zero `tank`/`bruiser` units.
  - `hasObservableIllusionist(aiData, observableEnemies, utils)`: Returns `true` when `observableEnemies` includes `unit_028` (`Illusionist`) or any unit with `'clone_summon'`.
  - `hasAoeOrChainCarryCapability(aiData, unitKey, unit, utils)`: Returns `true` if `unitKey` is in `AOE_CARRY_UNIT_KEYS`, has any tag in `utils.AOE_CHAIN_HAZARD_TAGS`, or has `'aoe_cleave'`.
  - `isBacklinePressureUnit(aiData, entry, utils)`: Returns `true` when `entry.unit` is an `artillery` unit, has `push_tempo >= 70`, or possesses any trait in `utils.BACKLINE_DIVE_TAGS` or `SNIPER_LINE_AOE_TAGS`.
- **Optional Runtime Dependencies (with Safe Inline Fallbacks):**
  - `EnemyAIUtils` (`enemy_ai_utils.js`): Resolved via `options.aiUtils`, global scopes, or `require('./enemy_ai_utils.js')`. Falls back to `buildFallbackAiUtils()` when absent, which merges split datasets (`ai_data_001_020`, `ai_data_021_040`, `ai_data` / `EnemyAIData`) and hydrates compact v2 array tuples (`slot_profile: [front, back, solo_lane]` and `matchups[target]: [against_solo, as_solo, against_pair, as_pair, against_2v1]`) with `WeakMap` caching.
  - `EnemyAIHelper` (`enemy_ai_helper.js`): Resolved via `options.aiHelper`, global scopes, or `require('./enemy_ai_helper.js')`. Skipped cleanly when unavailable or when `options.useMatchHistory === false`.
  - `EngineTargeting` (`engine_targeting.js`): Resolved via `options.EngineTargeting`, `options.engines.EngineTargeting`, or global scopes (`EngineTargeting`, `globalThis`, `window`, `self`, `global`, `root`).

---

### 1.2 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `selectBestDeployment` | `(userData, enemyHandUnits, options?)` | `{ deployments: Array<{ unit: Object, position: string }>, score: number, formationType: 'same-lane' \| 'split-lane' }` | Evaluates all valid multi-lane deployment plans for `enemyHandUnits` against observable player hand/scouted state in `userData` and returns the optimal deep-cloned deployment plan. |
| `normalizeUnitKey` | `(unitOrId, aiData?)` | `string \| null` | Delegates unit ID, name, or object normalization to `EnemyAIUtils.normalizeUnitKey`, returning canonical `'unit_XXX'` or `null`. |
| `normalizeToAiKey` | `(unitOrId, aiData?)` | `string \| null` | Backwards-compatible alias delegating to `EnemyAIUtils.normalizeToAiKey`. |

---

### 1.3 Detailed Method Reference

#### `EnemyAIBrain.selectBestDeployment(userData, enemyHandUnits, options?)`
- **`userData`** (`Object`): Player state object. Reads only observable hand/scouted fields (`userData.hand_units` $\rightarrow$ `userData.active_units` $\rightarrow$ `userData.visible_deployed_units`) and optional match history (`userData.match_history` / `userData.battle_data.match_history`). Never peeks at hidden `userData.deployed_units`.
- **`enemyHandUnits`** (`Array<Object>`): Available AI hand units (up to 4). Visual-effect-only and untargetable units are excluded via `isIgnoredVisualEffectUnit`.
- **`options`** (`Object`, optional): Configuration overrides for dataset (`aiData` / `customAiData`), utilities (`aiUtils`), helper (`aiHelper`), targeting engine (`EngineTargeting` / `engines.EngineTargeting`), deployment count (`maxDeployments` / `deployCount` / `slotsToFill`, clamped to `[1, 4]`, default `2`), scouted enemy lanes (`visibleEnemyLanes`), determinism/difficulty, PRNG (`rng`), and match-history profile (`useMatchHistory`, `historyProfile`, `matchHistory`, `battleData`, `systemGameData`).
- **Execution Pipeline:**
  1. Resolves `EnemyAIUtils` and merges `ai_data` (v2) datasets via `utils.resolveAiData(safeOpts)`.
  2. Filters `enemyHandUnits` to valid targetable unit objects (`validHand`). If empty, returns `{ deployments: [], score: 0, formationType: 'same-lane' }`.
  3. Computes `deployCount = Math.min(maxDeploy, validHand.length, validSlots.length)` where `maxDeploy` defaults to `2` (or `Math.min(4, Math.floor(maxDeployments ?? deployCount ?? slotsToFill))`).
  4. When `options.useMatchHistory !== false`, resolves `EnemyAIHelper` and obtains `historyProfile` either from pre-computed `options.historyProfile` (with finite numeric `sampleCount`) or by calling `aiHelper.analyzeMatchHistory(utils.resolveMatchHistory(safeOpts, userData), { aiData })`.
  5. Extracts observable opponent state (`handUnits` and optional `visibleLanes` from `options.visibleEnemyLanes` or `userData.visible_deployed_units`), then generates weighted opponent 2-lane hypotheses `{ left, right, weight }` (using `roleComplementMultiplier = 1.05` for Front+Back or Summoner+Artillery stacks, `0.80` for Double-Tank or Double-Artillery, `1.20x` `splitMultiplier` when `Guardian` / `damage_redirect` is paired in a split lane opposite an `artillery`/`summoner` carry, and calibrating weights via `aiHelper.computeHypothesisWeights` when opponent lanes are hidden and `historyProfile.sampleCount > 0`).
  6. Generates all valid full-board deployment plans (`generateBoardPlans`) across `['left-front', 'left-back', 'right-front', 'right-back']` and scores each plan across all opponent hypotheses (`evaluateFullBoardPlan`).
  7. Sorts candidates descending by `score` ($\epsilon = 10^{-6}$), `statPower`, `slotRank`, and `tieKey`, deduplicates row permutations by canonical unordered `(unitKey -> laneSide)` signature (`getLaneAssignmentSignature`), and selects the winner via `pickCandidateWithControlledTieBreak`.
  8. Deep-clones winning unit objects via `utils.deepCloneUnit(entry.unit)` and returns `{ deployments, score: Number(chosen.score.toFixed(4)), formationType }`.

#### `EnemyAIBrain.normalizeUnitKey(unitOrId, aiData?)` & `EnemyAIBrain.normalizeToAiKey(unitOrId, aiData?)`
- Both methods resolve `EnemyAIUtils` and forward `(unitOrId, aiData)` directly to `EnemyAIUtils.normalizeUnitKey` / `EnemyAIUtils.normalizeToAiKey`.

---

### 1.4 Tactical Scoring & Optimization Pipeline

1. **Dimension 1 — Positional Slot Suitability (`slot_profile`):**
   - **Solo Lane ($A = 1$):** Starts at `profile.solo_lane`; applies `-18` if `solo_lane < 40`, `traits` includes `'cross_lane_peel'`, or `weak_to` includes `'solo_1v1'` (else `-8` if `solo_lane < 50`). Applies a **Solo Protective-Aura Tank Guard** (`isProtectiveAuraTank`: `-18.0` if an `artillery`/`summoner` carry is available in `validHand`, else `-14.0` when `validHandCount >= 2`). Applies an Unguarded Fragile Solo Carry penalty (`-20.0` if `health_max <= 220`, else `-14.0`) for `summoner`/`artillery` units with `health_max <= 400`, unless forced by `!handHasFrontline && effectiveDeployCount === 1`, or awards `+4.0` when `validHand` is an all-squishy ranged/summoner hand (`!handHasFrontline && !handHasDurableRangedDecoy`) with `effectiveDeployCount >= 2` and `entry.position.endsWith('-back')`. Enforces row placement: `*-front` adds `+4.0` if `front >= back`, `-22.0` if `front < 40` (plus `-16.0` for fragile `summoner`/`artillery` with `health_max <= 400` unless exempt top durable decoy), else `-10.0`; `*-back` adds `+4.0` if `back >= front`, `-18.0` if `back < 45`, else `-10.0`.
   - **Paired Lane ($A = 2$):** Averages `front` (with `-24` penalty when `front < 40`, plus `-16.0` for fragile `summoner`/`artillery` in `*-front` with `health_max <= 400` unless exempt top durable decoy, or `-12.0` when pairing two ranged/summoner units without a durable decoy) and `back` (with `-20` penalty when `back < 45`). When `validHand` has zero frontline units and `effectiveDeployCount >= 2`, awards `+24.0` (top durable ranged decoy in hand) or `+18.0` (other durable ranged decoy with `health_max >= 450` or `defense >= 15`) when placed in `*-front` ahead of an equal-or-less durable backline carry.
2. **Dimension 2 — Situational Matchup Matrix (`matchups` & `push_tempo`):**
   - **$A = 0$ (Conceded Lane):** Returns `neutral` (`50`) if $E = 0$; otherwise `neutral - (24 * E) - Math.max(0, (avgEnemyPushTempo - 55) * 0.35 * E)`.
   - **$A = 1, E = 0$ (Unopposed Solo):** `0.45 * soloProfile.solo_lane + 0.30 * (0.50 * rosterAvgAsSolo + 0.50 * observableAsSolo) + 0.25 * pushTempo`, minus `10.0` if `pushTempo < 40`, `'cross_lane_peel'`, or `'damage_redirect'`.
   - **$A = 1, E = 1$ (1v1 Duel):** `0.55 * against_solo + 0.25 * as_solo + 0.20 * soloProfile.solo_lane`.
   - **$A = 1, E \ge 2$ (1v2 Stall):** `0.70 * avgAgainst2v1 + 0.30 * soloProfile.solo_lane`, with `-16` if `avgAgainst2v1 < 38` and `+4` if `avgAgainst2v1 >= 60`.
   - **$A = 2$ (Paired Front + Back):** Computes `mutualPairSynergy = 0.50 * (as_pair(u1, u2) + as_pair(u2, u1))` plus `compAdjustment` (`-18` double-tank, `-18` double-artillery, `+5` front+back mix). If $E = 0$: `0.70 * (0.65 * mutualPairSynergy + 0.35 * avgRosterPair) + 0.30 * avgPairPushTempo - sinkPenalty + compAdjustment` (`sinkPenalty = 8.0` if either unit has `pushTempo < 40`, `'cross_lane_peel'`, or `'damage_redirect'`). If $E > 0$: `0.55 * avg(0.70 * against_pair + 0.30 * as_pair) + 0.45 * mutualPairSynergy + compAdjustment`.
3. **Dimension 3 — Trait, Counter, Aura, Solo-Aura-Guard, Dive, Unopposed-Flank, Anti-Illusionist, No-Frontline Punish & Cross-Lane Peel Synergy:**
   - **Solo Protective-Aura Tank Guard:** Deducts `-18.0` (if `validHand` has an `artillery`/`summoner` carry) or `-14.0` (otherwise) when `isSoloLane && validHandCount >= 2` and the unit is a protective-aura tank (`Castellan` / `PROTECTIVE_AURA_TAGS` / `'passive_aura'`).
   - `-8.0` in 1v1 solo duels when `weak_to` includes `'solo_1v1'`.
   - **No-Frontline Enemy Punish (`+6.5`):** When observable enemies lack frontline (`hasZeroEnemyFrontline`) or `historyProfile.userDeploymentPatterns.noFrontlineRate >= 0.65` (`sampleCount >= 2`), awards `+6.5` to AI `artillery` units with `SNIPER_LINE_AOE_TAGS` (`sniper_range`, `backline_snipe`, `line_aoe`, `armor_ignore`) deployed in `*-back` behind a `tank`, `bruiser`, or `health_max >= 450` front protector.
   - **Anti-Illusionist Single-Target Tank Penalty (`-5.0`):** When observable enemies include `Illusionist` (`unit_028` / `'clone_summon'`), deducts `-5.0` from single-target AI `tank` units (lacking `AOE_CHAIN_HAZARD_TAGS` and `'aoe_cleave'`) unless paired in the same lane with an AoE/chain carry (`hasAoeOrChainCarryCapability`).
   - **Unopposed Flank (`Smoke Step` / `unit_025`) Self-Anti-Synergy & Fragile Frontline Guard:** `-18.0` if any allied unit is deployed in the opposite lane (preventing `Smoke Step` from triggering), `-16.0` additional penalty if any allied `cross_lane_swarm` unit (`Houndmaster` / `unit_032`) is deployed anywhere on the board (whose opposite-lane wolf spawns also break `Smoke Step`), plus `-8.0` if a fragile (`health_max <= 250`) `unopposed_flank` unit is placed in `*-front` without a same-lane `tank`/`bruiser` ally.
   - `+6.0 * min(3, counterMatches)` and `-7.5 * min(3, vulnerabilityMatches)` deduplicated per same-lane enemy.
   - `cross_lane_peel` (checked in `aiData` traits or runtime `unit.traits`): `+9.5 * otherLaneCarries + 6.5 * sameLaneCarries` (or `-16.0` if no `artillery`/`summoner` ally exists), minus `6.5` per same-lane enemy with `AOE_CHAIN_HAZARD_TAGS`.
   - Protective-Aura Carry Synergy: `+5.0` when a `tank` with `PROTECTIVE_AURA_TAGS` shares a lane with an `artillery`/`summoner` having `health_max <= 380`.
   - Backline-Dive Synergy: `+4.5` when a `bruiser` with `BACKLINE_DIVE_TAGS` faces a same-lane `artillery`/`summoner` having `health_max <= 380`.
   - Multiplies total modifier by `0.75` when $A = 2$.
4. **Dimension 4 — Single-Lane & Macro Multi-Lane Aggregation:**
   - $\text{LaneScore} = (0.35 \times \text{slotScore}) + (0.65 \times \text{matchupScore}) + \text{traitBonus} + \text{pairedSynergyForceBonus} + \text{unopposedBonus}$, where `pairedSynergyForceBonus` is `+10.5` for Front (`tank`/`bruiser` in `*-front`) + Back (`artillery`/`summoner` in `*-back`) pairs or `+4.0` for other valid non-degenerate, non-inverted pairs (excluding `artillery`/`summoner` front + `tank`/`bruiser` back, `bruiser` front + `tank` back, and `artillery` front + `summoner` back), and `unopposedBonus` is `+3.5` ($A = 1, E = 0$) or `+5.0` ($A = 2, E = 0$).
   - **Zero-Frontline Opponent Split-Lane Punish & `Abjurer` (`global_silence`) Contest Priority:** When `deployCount >= 2` and the opponent has zero frontline (observable OR `noFrontlineRate >= 0.65` with `sampleCount >= 2`) alongside $\ge 2$ `artillery`/`summoner` units or `Abjurer` (`unit_036` / `'global_silence'`), deducts `-14.0` from AI `same-lane` (`2+0`) plans that leave an opponent artillery/global-silence lane empty, and awards `+8.5` to AI `split-lane` (`1+1`) plans deploying a backline-pressure unit (`isBacklinePressureUnit`) to contest `global_silence` or artillery lanes.
   - **Opponent `unopposed_flank` / `split_push` Counter-Guard:** When observable opponent units include an `'unopposed_flank'` / `'split_push'` threat (`unit_025`) and the AI plan leaves one lane completely empty, deducts `-22.0` if the hypothesis leaves that flank lane uncontested by the opponent (`0` opponent units in the AI's empty lane and `> 0` in the opposite lane) or `-16.0` base empty-lane exposure otherwise.
   - **Opponent `Guardian` (`damage_redirect`) + Cross-Lane Carry Split-Lane Counter-Guard:** When observable opponent units include both a `damage_redirect` tank (`unit_009` / `'damage_redirect'`) and an `artillery`/`summoner` carry, and a hypothesis places `Guardian` in one lane and the carry in the opposite lane, deducts `-12.0` from AI `same-lane` plans that stack both AI units into `Guardian`'s lane while leaving the opponent's carry lane empty, and awards `+6.5` to AI `split-lane` plans contesting the opponent's carry lane.
   - **History-Informed Dominant-Lane Contesting Check (`-7.5`):** When `historyProfile.sampleCount >= 2` and `userDeploymentPatterns.formationBias.sameLane >= 0.75` with `dominantSlot.slot` targeting a specific lane (`'left'` or `'right'`), deducts `-7.5` if the AI deploys `0` units in that target lane (and `>= 2` in the opposite lane) unless `aiRaceTempo - oppRaceTempo >= 12`.
   - **Opposite-lane base-race delta (`2v0` vs `0v2`):** `clamp((aiRaceTempo - oppRaceTempo) * 0.35, -10, 10)`.
   - **Board composition discipline (`deployCount >= 2`):** `+6.0` when deploying both frontline and backline roles; `-18.0` when `deployedFrontCount === 0 && handHasFrontline` (preventing all-backline deployments when a tank/bruiser is in hand); `-10.0` when `handHasFrontline && handHasBack && deployedBackCount === 0`.
   - **Hypothesis risk aggregation:** `0.82 * expectedScore + 0.18 * worstScore` when opponent lanes are hidden (`hypotheses.length > 1`), or `0.92 * expectedScore + 0.08 * worstScore` when visible (`hypotheses.length === 1`).
   - **Secondary match-history adjustment:** Adds `clamp(aiHelper.scorePlanHistoryAdjustment(...), -maxAdjustment, +maxAdjustment)` (`maxAdjustment = utils.MAX_HISTORY_SCORE_ADJUSTMENT ?? 24`) when `historyProfile.sampleCount > 0`.

---

### 1.5 Data, Options & Output Schemas

#### `selectBestDeployment` Input `userData` Schema
```javascript
{
  hand_units: [                     // Primary observable opponent hand cards
    {
      id: '001',
      name: 'Knight',
      role: 'tank',
      traits: [],                   // Optional runtime traits array (e.g., ['unopposed_flank'], ['split_push'], ['cross_lane_peel'], ['cross_lane_swarm'], ['global_silence'], ['clone_summon'], ['damage_redirect'], ['passive_aura'])
      isVisualEffectOnly: false,    // Optional targetability/VFX guard flags (also checked on main_stats/stats)
      isUnaffectedByEffects: false,
      isUntargetable: false,
      untargetable: false,
      main_stats: { health_max: 600, defense: 30, attack_damage: 45, attack_range: 1 }
    }
  ],
  active_units: [],                 // Fallback observable hand list if hand_units is absent/empty
  visible_deployed_units: [         // Optional scouted board units (used when visibleEnemyLanes is unset)
    { unit: Object, position: 'left-front', lane: 'Left Lane' }
  ],
  match_history: [],                // Optional match history fallback
  battle_data: {                    // Optional nested battle_data fallback
    match_history: []
  }
}
```

#### `selectBestDeployment` `options` Schema
```javascript
{
  customAiData: Object,             // Optional ai_data v2 dataset override (alias: aiData)
  aiData: Object,                   // Optional ai_data v2 dataset override
  aiUtils: Object,                  // Optional EnemyAIUtils override
  aiHelper: Object,                 // Optional EnemyAIHelper override
  EngineTargeting: Object,          // Optional EngineTargeting override (also checked at options.engines.EngineTargeting)
  engines: {                        // Optional nested engines container
    EngineTargeting: Object
  },
  maxDeployments: 2,                // Optional integer in [1, 4] (aliases: deployCount, slotsToFill; default 2)
  deployCount: 2,                   // Optional alias for maxDeployments
  slotsToFill: 2,                   // Optional alias for maxDeployments
  deterministic: false,             // Optional boolean; disables randomized tie-breaking when true
  difficulty: 'normal',              // Optional string; 'hard' or 'insane' forces deterministic top pick
  tieBreakWindow: 2.5,              // Optional number >= 0; score delta window for weighted tie-breaking
  rng: Math.random,                 // Optional PRNG function () => number in [0, 1)
  visibleEnemyLanes: {              // Optional explicit scouted enemy lane assignments
    left: [],
    right: []
  },
  useMatchHistory: true,            // Optional boolean; set false to disable historical calibration
  historyProfile: Object,           // Optional pre-computed output from EnemyAIHelper.analyzeMatchHistory
  matchHistory: [],                 // Optional explicit match_history array
  battleData: { match_history: [] },// Optional battleData containing match_history
  systemGameData: Object            // Optional SystemGameData instance override
}
```

#### `selectBestDeployment` Return Output Schema
```javascript
{
  deployments: [                    // Deep-cloned unit objects paired with target slot positions
    {
      unit: Object,                 // Deep-cloned via EnemyAIUtils.deepCloneUnit
      position: 'left-front'        // 'left-front' | 'left-back' | 'right-front' | 'right-back'
    }
  ],
  score: 74.825,                    // Composite board evaluation score rounded to 4 decimal places
  formationType: 'same-lane'        // 'same-lane' | 'split-lane'
}
```

---

## 2. EnemyAIHelper (`enemy_ai_helper.js`)

**Last Updated:** 2026-11-26  --> 7:53 PM  
**Exported Symbol:** `EnemyAIHelper` (UMD: AMD `define`, CommonJS `module.exports` + `globalThis.EnemyAIHelper`, browser globals `root.EnemyAIHelper`, `globalThis.EnemyAIHelper`, `window.EnemyAIHelper`, `self.EnemyAIHelper`)  
**Role:** Historical Match Analytics & Tactical Coordination Helper. Performs read-only recency-weighted analysis across concluded rounds in `battle_data.match_history` (including dominant-slot occupancy, no-frontline & `noFrontlineSplitBacklineRate` round rates, `damage_redirect` + split-carry round rates, fragile ranged-frontline exposure outcomes, solo aura-tank outcomes, and zero-frontline AI deployment outcomes), resolves canonical unit `main_stats.health_max` dynamically from `SystemUnitRegistry` (`system_units.js`), calibrates Bayesian weights for hidden opponent lane hypotheses, and computes bounded secondary tactical score adjustments (`[-24, +24]`) for `EnemyAIBrain` (including ranged-frontline loss penalties, solo aura-tank & zero-frontline guards, `Shinobi` + `Houndmaster` anti-synergy guards, zero-frontline split-backline counter-alignment, dominant-slot/no-frontline punish bonuses, historical flank-breach & `global_silence` empty-lane guards, and redirect + split-carry counter-alignment).

### 2.1 Constants & Registry Dependencies

| Internal Constant | Value | Description |
| :--- | :--- | :--- |
| `DEFAULT_DECAY` | `0.78` | Default exponential recency decay factor per round (`w_i = Math.pow(decay, roundsAgo)`). |
| `CONFIDENCE_SCALE_DIVISOR` | `1.5` | Scale divisor used in sample confidence saturation `1 - Math.exp(-effectiveWeight / 1.5)`. |
| `DEFAULT_MAX_HISTORY_ADJUSTMENT` | `24` | Fallback maximum absolute score adjustment (`[-24, +24]`) when `EnemyAIUtils.MAX_HISTORY_SCORE_ADJUSTMENT` is unavailable. |
| `FRAGILE_SOLO_HEALTH_THRESHOLD` | `350` | Maximum `health_max` threshold (`<= 350`) classifying a solo unit as fragile when exposed to a stacked opponent lane. |
| `FRAGILE_RANGED_FRONTLINE_HEALTH_THRESHOLD` | `400` | Maximum `health_max` threshold (`<= 400`) classifying an `artillery` or `summoner` placed in `*-front` as fragile ranged frontline exposure. |
| `BACKLINE_CONTEST_TAGS` | `Set(['teleport_dive', 'backline_assassin', 'backline_harass', 'backline_snipe', 'line_aoe', 'sniper_range', 'armor_ignore'])` | Trait tags qualifying an AI unit as a backline-contest unit for dominant-slot / no-frontline punish bonuses, zero-frontline split-backline counter-alignment, and redirect split-carry counter-alignment. |
| `FLANK_BREACH_TAGS` | `Set(['unopposed_flank', 'split_push'])` | Trait tags qualifying an opponent unit as a flank-breach / split-push threat when the AI leaves an empty lane. |
| `PROTECTIVE_AURA_FALLBACK_TAGS` | `Set(['damage_reduction_aura', 'armor_aura', 'defense_aura', 'passive_aura'])` | Fallback trait tags (combined with `EnemyAIUtils.PROTECTIVE_AURA_TAGS` and `'unit_013'`) identifying a protective-aura tank (`Castellan`). |
| `DAMAGE_REDIRECT_TAGS` | `Set(['damage_redirect'])` | Trait tag (combined with `'unit_009'` / `Guardian`) identifying a cross-lane damage-redirect defender. |
| `GLOBAL_SILENCE_TAGS` | `Set(['global_silence'])` | Trait tag (combined with `'unit_036'` / `Abjurer`) identifying a global-silence caster whose unpressured lane should be contested. |
| `UNOPPOSED_FLANK_TAGS` | `Set(['unopposed_flank'])` | Trait tag (combined with `'unit_025'` / `Shinobi`) identifying an unopposed-flank unit whose trigger breaks if an ally occupies the opposite lane. |
| `CROSS_LANE_SWARM_TAGS` | `Set(['cross_lane_swarm'])` | Trait tag (combined with `'unit_032'` / `Houndmaster`) identifying a cross-lane swarm summoner whose opposite-lane spawns break `unopposed_flank`. |

- **Two-Tier `SystemUnitRegistry` Max-Health Resolution (`getEffectiveMaxHealth`):**
  1. Checks runtime/instance override (`main_stats.health_max` $\rightarrow$ `stats.health_max` $\rightarrow$ `stats.health` $\rightarrow$ `health_max`).
  2. Queries `SystemUnitRegistry` (resolved from `options.unitRegistry`, `options.systemUnitRegistry`, global scopes `SystemUnitRegistry` / `globalThis` / `window` / `self` / `global` / `root`, or `require('./system_units.js')`):
     - **Tier 1:** Direct `registry.getUnit(...)` across canonical `'unit_029'`, stripped `'029'`, unpadded `'29'` / `29`, object IDs (`id`, `unitId`, `unit_id` on `unitObj` and `unitObj.unit`), and unit names (`unitObj.name`, `unitObj.unitName`, `unitObj.unit.name`, `aiData[unitKey].name`).
     - **Tier 2:** Normalized scan fallback across `registry.getAllUnits()` matching normalized `'unit_XXX'` key or case-insensitive unit name.
  3. Falls back to `aiData[unitKey].health_max`, then `utils.getSafeStats(unitObj).health_max`, then `400`.
- **Optional `EnemyAIUtils` Dependency (`resolveAiUtils`):**
  - Resolved via `options.aiUtils`, global scopes (`EnemyAIUtils`, `globalThis`, `window`, `self`, `root`), or `require('./enemy_ai_utils.js')`.
  - When absent in standalone test environments, falls back to `buildSafeFallbackUtils()`, which merges split datasets (`ai_data_001_020`, `ai_data_021_040`, `ai_data` / `EnemyAIData`) and hydrates compact v2 array tuples (`slot_profile: [front, back, solo_lane]` and `matchups[target]: [against_solo, as_solo, against_pair, as_pair, against_2v1]`) with `WeakMap` caching (`hydratedDatasetCache`).

---

### 2.2 Public API Summary

| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `analyzeMatchHistory` | `(matchHistory?, options?)` | `HistoryProfile` | Analyzes concluded match rounds in read-only mode using exponential recency decay and returns a 4-dimension `HistoryProfile`. |
| `computeHypothesisWeights` | `(baseHypotheses, handUnits, historyProfile, aiData?)` | `Array<{ left: Array<Object>, right: Array<Object>, weight: number }>` | Applies Bayesian likelihood multipliers from `historyProfile` to candidate opponent 2-lane hypotheses and normalizes weights (`sum = 1.0`) without mutating inputs. |
| `scorePlanHistoryAdjustment` | `(plan, historyProfile, aiData?, allObservableEnemies?, options?)` | `number` | Computes a bounded secondary tactical score modifier strictly clamped within `[-24, +24]` (rounded to 4 decimals). |
| `normalizeUnitKey` | `(unitOrId, aiData?)` | `string \| null` | Resolves `ai_data` via `EnemyAIUtils.resolveAiData` and delegates normalization to `EnemyAIUtils.normalizeUnitKey`. |

---

### 2.3 Detailed Method Reference

#### `EnemyAIHelper.analyzeMatchHistory(matchHistory?, options?)`
- **`matchHistory`** (`Array<Object>`, optional): Array of match round records (also resolved via `options.matchHistory`, `options.battleData.match_history`, or `SystemGameData`).
- **`options`** (`Object`, optional): `{ aiData, customAiData, aiUtils, unitRegistry, systemUnitRegistry, systemGameData, battleData, matchHistory, decay, useMatchHistory }`.
- **Analyzed Dimensions:**
  1. **`userDeploymentPatterns`**: Recency-weighted and raw `laneBias` (`left`/`right`), `formationBias` (`sameLane`/`splitLane`), `slotOccupancy` across all 4 slots, `dominantSlot` (`{ slot, rate }` when the highest-occupancy slot has share `>= 0.40`, otherwise `{ slot: null, rate: 0 }`), `noFrontlineRate` (recency-weighted fraction of rounds where the user deployed zero `tank`/`bruiser` units), `noFrontlineSplitBacklineRate` (recency-weighted fraction of rounds where the user deployed zero frontline units across both lanes simultaneously), `redirectSplitCarryRate` (recency-weighted fraction of rounds where the user deployed a `damage_redirect` unit (`unit_009` / `'damage_redirect'`) in one lane and an `artillery`/`summoner` backline carry in the opposite lane), `preferredSameLaneSide` (`'left' | 'right' | 'balanced'` using a `1.15x` threshold), and `frontBackInversionRate`.
  2. **`userUnitMatchPatterns`**: Per-unit `unitPickRates` (offered vs. deployed counts, raw & weighted pick rates, win rate when deployed), `pairCoDeploymentRates` (`'unit_XXX|unit_YYY'`), `rolePreferences` (`tank`, `bruiser`, `artillery`, `summoner`), and consecutive-round `postOutcomeBehavior` transitions.
  3. **`aiDeploymentEffectiveness`**: Overall win rate, `formationStats` (`same-lane`, `split-lane`), `formationMatchupStats` (`2x2` matrix), `laneStats` (`left-heavy`, `right-heavy`, `split`), `laneExposureStats` (`soloIntoUserHeavyLane` with `fragileSoloRounds`/`fragileSoloLosses`/`soloHeavyLaneUnitStats`, `unguardedLaneAgainstSplit`, `rangedFrontlineRounds`/`rangedFrontlineWins`/`rangedFrontlineLosses`/`rangedFrontlineDraws`/`rangedFrontlineWinRate`/`rangedFrontlineExposure` tracking fragile `artillery`/`summoner` units with `health_max <= 400` deployed in `*-front`, `soloAuraTankRounds`/`soloAuraTankWins`/`soloAuraTankLosses`/`soloAuraTankDraws`/`soloAuraTankWinRate` tracking protective-aura tanks deployed alone in a lane, and `zeroFrontlineRounds`/`zeroFrontlineWins`/`zeroFrontlineLosses`/`zeroFrontlineDraws`/`zeroFrontlineWinRate` tracking all-backline AI deployments with 0 frontline units), `unitEffectiveness`, `pairEffectiveness`, `headToHeadResults` (`'unit_XXX_vs_unit_YYY'` with same-lane win rate tracking), and chronological `recentDeployments`.
  4. **`matchObservations`**: Round duration `tempoProfile` (`< 25s` $\rightarrow$ `'fast_burst'`, `<= 65s` $\rightarrow$ `'standard'`, `> 65s` $\rightarrow$ `'prolonged_attrition'`, else `'unknown'`), `currentStreak`, and ranked `repeatedUserCoreUnits`.

#### `EnemyAIHelper.computeHypothesisWeights(baseHypotheses, handUnits, historyProfile, aiData?)`
- Returns `[]` if `!Array.isArray(baseHypotheses) || baseHypotheses.length === 0`.
- Returns normalized `baseHypotheses` unchanged when `historyProfile` is missing or `sampleCount <= 0` / `confidence <= 0`.
- Otherwise scales each hypothesis's base weight by the clamped product (`[0.10, 6.00]`) of four reliability-damped Bayesian multipliers (`effectiveReliability = clamp(max(1 - 0.25^sampleCount, confidence), 0, 1)`):
  1. **Formation Multiplier:** Piecewise maps `splitLane` / `sameLane` probability into `[0.35x, 2.40x]` (`>= 0.75` $\rightarrow$ `1.90..2.40`, `>= 0.50` $\rightarrow$ `1.00..1.90`, `> 0.25` $\rightarrow$ `0.55..1.00`, `<= 0.25` $\rightarrow$ `0.35..0.55`).
  2. **Lane Multiplier:** Maps `left` / `right` share into `[0.40x, 2.20x]` for single-lane hypotheses (`>= 0.50` $\rightarrow$ `1.00..2.20`, `< 0.50` $\rightarrow$ `0.40..1.00`), or `1 - 0.15 * |leftShare - rightShare|` for split-lane hypotheses.
  3. **Unit Pick Multiplier:** Multiplies `0.72 + 0.56 * weightedPickRate` for included units and applies `1 - 0.20 * (benchedRate - 0.50)` when a frequently picked hand unit (`offered >= 2 && weightedPickRate > 0.65`) is omitted.
  4. **Pair Co-Deployment Multiplier:** Applies `0.85 + 0.50 * weightedCoDeployRate` when pair history exists (`'unit_XXX|unit_YYY'` or `'unit_XXX+unit_YYY'`).

#### `EnemyAIHelper.scorePlanHistoryAdjustment(plan, historyProfile, aiData?, allObservableEnemies?, options?)`
- Returns `0` when `plan` or `historyProfile` is invalid or `historyProfile.sampleCount <= 0`.
- Combines eleven tactical adjustments before clamping to `[-maxAdjustment, +maxAdjustment]` (`maxAdjustment = utils.MAX_HISTORY_SCORE_ADJUSTMENT || 24`):
  1. **Slot-Row Discipline Guard & Ranged-Frontline Loss Penalty:** `-3.0` per unit placed in an inverted row (`tank`/`bruiser` in `*-back` or `artillery`/`summoner` in `*-front`), plus `-5.0` if the plan places a fragile (`health_max <= 400`) `artillery` or `summoner` in `*-front` and `rangedFrontlineLosses >= 1` (`rangedFrontlineRounds >= 1 && rangedFrontlineWinRate < 0.40`).
  2. **Solo Aura-Tank Guard & Zero-Frontline AI Plan Guard:** Deducts `-6.0` (or `-9.0` when `laneExposureStats.soloAuraTankLosses >= 1`) if a `tank` with protective aura tags (`Castellan` / `'unit_013'`) is deployed alone in a lane (`laneEntries.length === 1`), and deducts `-6.5` if the candidate plan deploys `0` frontline units (`tank`/`bruiser`) across both lanes and `laneExposureStats.zeroFrontlineLosses >= 1`.
  3. **`Shinobi` (`unopposed_flank` / `unit_025`) + `Houndmaster` (`cross_lane_swarm` / `unit_032`) Anti-Synergy Guard (`-10.0`):** Deducts `-10.0` when a plan deploys both `unit_025` / `'unopposed_flank'` and `unit_032` / `'cross_lane_swarm'`, preventing opposite-lane Pack Wolves from negating `Smoke Step`.
  4. **Formation Counter-Alignment:**
     - If user `splitLaneRate >= 0.60`: awards `+8.0` to `+14.0` to AI `split-lane` plans (`-1.0` per unit with `solo_lane < 42`, floored at `+8.0`) and deducts `-8.0` to `-14.0` from AI `same-lane` plans leaving an unguarded lane.
     - If user `sameLaneRate >= 0.65` and user favors `left` or `right` (`>= 0.60`, or `>= 0.55` matching `preferredSameLaneSide`): deducts `-10.0` to `-14.0` from AI `split-lane` plans placing a fragile solo unit (`health_max <= 350`) into that lane, or awards `+3.5` to AI `same-lane` plans contesting that lane with 2 units.
  5. **Zero-Frontline Split-Backline Counter-Alignment (`-8.5` / `+5.5`):** When `sampleCount >= 2` and `(noFrontlineSplitBacklineRate >= 0.60 || (noFrontlineRate >= 0.75 && splitLaneRate >= 0.70))`, deducts `-8.5` from AI `same-lane` (`2+0`) plans so the AI stops conceding a free lane, and awards `+5.5` to AI `split-lane` plans deploying at least one `bruiser` or `artillery`/`summoner` unit with `BACKLINE_CONTEST_TAGS`.
  6. **Dominant Slot / No-Frontline Punish (`+5.0` to `+8.5`, or `-6.0` for fragile ranged front):** When `sampleCount >= 2` and `userDeploymentPatterns.dominantSlot.slot` is non-null with `rate >= 0.40`, parses `targetLane` and deducts `-6.0` if a fragile (`health_max <= 400`) `artillery`/`summoner` is placed in `*-front` in `targetLane`; otherwise awards `+5.0` (plus `+3.5` when `noFrontlineRate >= 0.50`) if the AI deploys a unit with any trait in `BACKLINE_CONTEST_TAGS` (checked across `aiData[unitKey].traits` and runtime `unit.traits`) in `targetLane` on `*-back` or as a `tank`/`bruiser` diver on `*-front`.
  7. **Historical Flank-Breach & Global Silence Empty-Lane Guard (`-10.0` / `-6.0`):** When `plan` leaves either lane empty (`leftEntries.length === 0 || rightEntries.length === 0`), deducts `-10.0` if `allObservableEnemies` includes any unit with a trait in `FLANK_BREACH_TAGS` (`'unopposed_flank'`, `'split_push'`) or `unit_025` has `weightedPickRate >= 0.40` (or `pickRate >= 0.40`), and deducts `-6.0` if `allObservableEnemies` includes `unit_036` (`Abjurer`) / `'global_silence'` or `unit_036` has `weightedPickRate >= 0.40` (or `pickRate >= 0.40`).
  8. **Redirect + Split Carry Counter-Alignment (`+4.5`):** When `allObservableEnemies` includes `damage_redirect` (`'unit_009'` / `Guardian`) or `userDeploymentPatterns.redirectSplitCarryRate >= 0.35`, awards `+4.5` to `split-lane` AI plans (`leftEntries.length > 0 && rightEntries.length > 0`) that deploy at least one frontline unit (`tank`/`bruiser`) and at least one backline carry or `BACKLINE_CONTEST_TAGS` dive/snipe threat.
  9. **Repeated Losing Composition Penalty (`-7.0` to `-11.0`):** Penalizes exact unit pairs (`-7.0` to `-11.0`) or same-formation + shared-primary-unit plans (`-7.0` to `-9.5`) that lost within the last 4 rounds (`roundsAgo <= 4`) against overlapping opponent hand archetypes (`archetypeOverlap >= 0.30`), with fallback to `pairEffectiveness` (`losses >= 1 && winRate < 0.40`).
  10. **High-Pick User Hand Counter Bonus:** Awards `+2.5` per matched counter tag (capped at `+6.0`) against high-pick opponent units (`weightedPickRate >= 0.50`, `deployed >= 2`, or in `repeatedUserCoreUnits`), plus `+0.75` per matched counter tag (capped at `+2.0`) against other observable opponent units.

---

### 2.4 Analytics, Bayesian Calibration & Adjustment Formulas

- **Recency Weight & Sample Confidence:**
  $$w_i = \text{decay}^{\text{roundsAgo}} \quad (\text{default } \text{decay} = 0.78), \qquad \text{confidence} = 1 - \exp\left(-\frac{\sum w_i}{1.5}\right)$$

- **Weighted Win Rate (with `0.5` Draw Credit):**
  $$\text{WinRate} = \frac{W_{\text{wins}} + 0.5 \cdot W_{\text{draws}}}{W_{\text{total}}}$$

- **Hypothesis Reliability Damping:**
  $$r_{\text{eff}} = \text{clamp}\left(\max\left(1 - 0.25^{\text{sampleCount}},\ \text{confidence}\right),\ 0,\ 1\right), \qquad M_{\text{damped}} = 1 + r_{\text{eff}} \cdot (M_{\text{raw}} - 1)$$

---

### 2.5 Data, Analytics & Profile Schemas

#### `analyzeMatchHistory` & `scorePlanHistoryAdjustment` `options` Schema
```javascript
{
  aiData: Object,                   // Optional ai_data v2 dataset override (alias: customAiData)
  customAiData: Object,             // Optional alias for aiData
  aiUtils: Object,                  // Optional EnemyAIUtils override
  unitRegistry: Object,             // Optional SystemUnitRegistry override (alias: systemUnitRegistry)
  systemUnitRegistry: Object,       // Optional alias for unitRegistry
  systemGameData: Object,           // Optional SystemGameData instance override
  battleData: { match_history: [] },// Optional battleData containing match_history
  matchHistory: [],                 // Optional explicit match_history array
  decay: 0.78,                      // Optional recency decay factor in (0, 1] (default 0.78)
  useMatchHistory: true             // Optional boolean; set false to bypass history resolution
}
```

#### `scorePlanHistoryAdjustment` Input `plan` Schema
```javascript
{
  entries: [                        // Candidate plan entries (alias: deployments)
    {
      unit: Object,
      position: 'left-front',       // 'left-front' | 'left-back' | 'right-front' | 'right-back'
      unitKey: 'unit_001'           // Optional pre-normalized key
    }
  ],
  leftEntries: [],                  // Optional pre-partitioned Left Lane entries
  rightEntries: [],                 // Optional pre-partitioned Right Lane entries
  formationType: 'same-lane'        // Optional 'same-lane' | 'split-lane' (inferred if omitted)
}
```

#### `HistoryProfile` Schema (returned by `analyzeMatchHistory`)
```javascript
{
  sampleCount: 4,
  confidence: 0.8694,
  decay: 0.78,
  currentStreak: {
    side: 'user',                   // 'user' | 'enemy' | 'none'
    count: 2
  },
  userDeploymentPatterns: {
    laneBias: { left: 0.65, right: 0.35, rawLeftCount: 5, rawRightCount: 3 },
    formationBias: { sameLane: 0.25, splitLane: 0.75, rawSameLaneCount: 1, rawSplitLaneCount: 3 },
    slotOccupancy: { 'left-front': 0.35, 'left-back': 0.30, 'right-front': 0.20, 'right-back': 0.15 },
    dominantSlot: {
      slot: 'left-front',           // Highest-occupancy slot when share >= 0.40, else null
      rate: 0.45                    // Share in [0, 1] when slot !== null, else 0
    },
    noFrontlineRate: 0.50,          // Recency-weighted fraction of rounds where user deployed 0 tank/bruiser units
    noFrontlineSplitBacklineRate: 0.25, // Recency-weighted fraction of rounds where user deployed 0 frontline units across both lanes
    redirectSplitCarryRate: 0.25,   // Recency-weighted fraction of rounds where user paired damage_redirect with an opposite-lane carry
    preferredSameLaneSide: 'left',  // 'left' | 'right' | 'balanced'
    frontBackInversionRate: 0.0
  },
  userUnitMatchPatterns: {
    unitPickRates: {
      unit_001: { offered: 4, deployed: 3, pickRate: 0.75, weightedPickRate: 0.7812, winRateWhenDeployed: 0.6667 }
    },
    pairCoDeploymentRates: {
      'unit_001|unit_003': { coOffered: 3, coDeployed: 2, coDeployRate: 0.6667, weightedCoDeployRate: 0.7015, winRate: 0.5 }
    },
    rolePreferences: { tank: 0.35, bruiser: 0.25, artillery: 0.25, summoner: 0.15 },
    postOutcomeBehavior: {
      afterUserWinSameLaneRate: 0.5,
      afterUserWinSameFormationRate: 0.8,
      afterWinSamples: 2,
      afterUserWinRepeatRate: 0.65,
      afterUserWinRetainUnitRate: 0.75,
      afterUserLossSwitchLaneRate: 1.0,
      afterUserLossSwitchFormationRate: 0.5,
      afterLossSamples: 1,
      lastRoundWinner: 'user',
      lastUserFormation: 'split-lane',
      lastUserPrimaryLane: 'split',
      lastUserLaneStreakCount: 2,
      lastUserDeployedKeys: ['unit_001', 'unit_003']
    }
  },
  aiDeploymentEffectiveness: {
    overallWinRate: 0.42,
    formationStats: {
      'same-lane': { rounds: 2, wins: 1, losses: 1, draws: 0, winRate: 0.5, contestedRounds: 2, contestedWins: 1, contestedLosses: 1, contestedDraws: 0, contestedWinRate: 0.5 },
      'split-lane': { rounds: 2, wins: 1, losses: 1, draws: 0, winRate: 0.5, contestedRounds: 2, contestedWins: 1, contestedLosses: 1, contestedDraws: 0, contestedWinRate: 0.5 }
    },
    formationMatchupStats: {
      'same-lane_vs_same-lane': Object,
      'same-lane_vs_split-lane': Object,
      'split-lane_vs_same-lane': Object,
      'split-lane_vs_split-lane': Object
    },
    laneStats: { 'left-heavy': Object, 'right-heavy': Object, 'split': Object },
    laneExposureStats: {
      soloIntoUserHeavyLane: {
        rounds: 1, wins: 0, losses: 1, draws: 0, winRate: 0,
        contestedRounds: 1, contestedWins: 0, contestedLosses: 1, contestedDraws: 0, contestedWinRate: 0,
        fragileSoloRounds: 1,
        fragileSoloLosses: 1,
        soloHeavyLaneUnitStats: { unit_021: { rounds: 1, wins: 0, losses: 1, isFragile: true } }
      },
      unguardedLaneAgainstSplit: Object,
      rangedFrontlineRounds: 1,
      rangedFrontlineWins: 0,
      rangedFrontlineLosses: 1,
      rangedFrontlineDraws: 0,
      rangedFrontlineWinRate: 0,
      rangedFrontlineExposure: Object,// Finalized outcome bucket for fragile artillery/summoner (health_max <= 400) in *-front
      soloAuraTankRounds: 0,
      soloAuraTankWins: 0,
      soloAuraTankLosses: 0,
      soloAuraTankDraws: 0,
      soloAuraTankWinRate: 0.5,
      zeroFrontlineRounds: 0,
      zeroFrontlineWins: 0,
      zeroFrontlineLosses: 0,
      zeroFrontlineDraws: 0,
      zeroFrontlineWinRate: 0.5
    },
    unitEffectiveness: {
      unit_002: { deployed: 2, rounds: 2, wins: 1, losses: 1, draws: 0, winRate: 0.5, deltaFromNeutral: 0, contestedRounds: 2, contestedWins: 1, contestedLosses: 1, contestedDraws: 0, contestedWinRate: 0.5 }
    },
    pairEffectiveness: {
      'unit_002|unit_004': { deployed: 2, rounds: 2, wins: 1, losses: 1, draws: 0, winRate: 0.5, deltaFromNeutral: 0, contestedRounds: 2, contestedWins: 1, contestedLosses: 1, contestedDraws: 0, contestedWinRate: 0.5 }
    },
    headToHeadResults: {
      'unit_002_vs_unit_001': { aiUnitKey: 'unit_002', userUnitKey: 'unit_001', encounters: 2, wins: 1, losses: 1, draws: 0, sameLaneEncounters: 2, sameLaneWins: 1, sameLaneLosses: 1, sameLaneDraws: 0, sameLaneWinRate: 0.5, winRate: 0.5, deltaFromNeutral: 0 }
    },
    recentDeployments: [
      {
        roundCount: 4,
        roundsAgo: 0,
        weight: 1.0,
        winner: 'user',
        aiFormation: 'same-lane',
        aiPrimaryLane: 'left',
        aiUnitKeys: ['unit_002', 'unit_004'],
        aiPairKey: 'unit_002|unit_004',
        aiEntries: [{ unitKey: 'unit_002', lane: 'left', row: 'front', role: 'tank', healthMax: 600, isAuraTank: false }],
        userFormation: 'split-lane',
        userPrimaryLane: 'split',
        userUnitKeys: ['unit_001', 'unit_003']
      }
    ]
  },
  matchObservations: {
    tempoProfile: {
      averageDurationSec: 34.5,
      sampleCount: 4,
      classification: 'standard'    // 'fast_burst' | 'standard' | 'prolonged_attrition' | 'unknown'
    },
    currentStreak: { side: 'user', count: 2 },
    repeatedUserCoreUnits: ['unit_001', 'unit_003']
  }
}
```

#### Candidate Hypothesis Schema (`computeHypothesisWeights`)
```javascript
{
  left: [Object],                   // Units assigned to Left Lane
  right: [Object],                  // Units assigned to Right Lane
  weight: 0.25                      // Normalized probability weight (sum across array = 1.0)
}
```

---

## 3. EnemyAIUtils (`enemy_ai_utils.js`)

**Last Updated:** 2026-11-25  --> 3:35 AM  
**Exported Symbol:** `EnemyAIUtils` (UMD: AMD `define`, CommonJS `module.exports` + `globalThis.EnemyAIUtils`, browser globals `root.EnemyAIUtils`, `globalThis.EnemyAIUtils`, `window.EnemyAIUtils`, `self.EnemyAIUtils`)  
**Role:** Shared Tactical Constants, Dataset/State Resolvers (merging and hydrating split `enemy_ai_data_001_020.js` and `enemy_ai_data_021_040.js` datasets from compact v2 tuples or canonical v2 objects with `WeakMap` memoization), Unit/Slot/Lane/Role Normalizers, `ai_data` (v2) & Unit Stat Accessors, Combinatorics/Cloning Helpers, and Match-History Entry/Time Parsers shared across `enemy_ai_brain.js` and `enemy_ai_helper.js`.

### 3.1 Shared Constants, Internal Caches & Dynamic Getters

| Exported Constant / Getter | Type & Value | Description |
| :--- | :--- | :--- |
| `VALID_SLOTS` | `Object.freeze(['left-front', 'left-back', 'right-front', 'right-back'])` | Canonical 4-slot deployment positions. |
| `SLOT_PRIORITY` | `Object.freeze({ 'left-front': 0, 'left-back': 1, 'right-front': 2, 'right-back': 3 })` | Canonical slot tie-break priority order. |
| `CANONICAL_ROLES` | `Object.freeze(['tank', 'bruiser', 'artillery', 'summoner'])` | Four canonical tactical archetypes. |
| `DEFAULT_NEUTRAL_SCORE` | `50` | Neutral baseline score on the 0–100 v2 scale. |
| `MAX_HISTORY_SCORE_ADJUSTMENT` | `24` | Maximum absolute score adjustment allowed from historical analytics (`[-24, +24]`). |
| `FRONTLINE_ROLES` | `Set(['tank', 'defender', 'bruiser', 'fighter', 'melee', 'warrior', 'vanguard'])` | Role tokens recognized as frontline archetypes. |
| `BACKLINE_ROLES` | `Set(['artillery', 'summoner', 'ranged', 'burst', 'ranger', 'mage', 'marksman', 'support', 'healer'])` | Role tokens recognized as backline archetypes. |
| `AOE_CHAIN_HAZARD_TAGS` | `Set(['chain_bounce', 'aoe_hazard', 'aoe_spread', 'magic_aoe', 'line_aoe'])` | Trait tags triggering `cross_lane_peel` same-lane AoE penalties. |
| `PROTECTIVE_AURA_TAGS` | `Set(['damage_reduction_aura', 'armor_aura', 'defense_aura'])` | Trait tags enabling tank-to-squishy-carry protective aura synergy. |
| `BACKLINE_DIVE_TAGS` | `Set(['teleport_dive', 'backline_assassin'])` | Trait tags enabling bruiser backline-dive synergy against squishy carries. |
| `NAME_TO_UNIT_KEY_FALLBACK` | Enumerable Getter $\rightarrow$ `Object.freeze(Record<string, string>)` | Dynamically builds a frozen lowercase `entry.name -> 'unit_XXX'` map from `resolveAiData()`. |

- **Internal Hydration Structures:**
  - `MATCHUP_METRIC_INDEX`: `Object.freeze({ against_solo: 0, as_solo: 1, against_pair: 2, as_pair: 3, against_2v1: 4 })` — maps canonical metric names to compact v2 5-tuple array indices.
  - `hydratedDatasetCache`: `WeakMap<Object, Object>` — memoizes hydrated canonical v2 datasets keyed by source dataset object reference (and maps the hydrated dataset to itself) for $O(1)$ reuse without mutating or adding keys to the source object.

---

### 3.2 Public API Summary

#### Group A — General Math, Cloning & Combinatorics Utilities
| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `clamp` | `(val, min, max)` | `number` | Clamps `val` within `[min, max]`, returning `min` if `!Number.isFinite(val)`. |
| `deepCloneUnit` | `(value, seen?)` | `any` | Deep-clones a hydrated unit object while preserving functions, `Date`, `RegExp`, nested arrays/objects, and circular references via `WeakMap`. |
| `combinations` | `(items, k)` | `Array<Array<any>>` | Generates all $k$-element combinations from `items`. |
| `permutations` | `(items)` | `Array<Array<any>>` | Generates all orderings (permutations) of `items`. |

#### Group B — Safe Dataset & State Resolvers (Read-Only)
| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `resolveAiData` | `(options?, explicitAiData?)` | `Object` | Resolves, hydrates compact v2 tuple arrays into canonical v2 objects (`WeakMap`-cached), and merges split `ai_data_001_020` + `ai_data_021_040` + `ai_data` datasets across explicit args, `options`, global scopes, or CommonJS `require`. |
| `resolveSystemGameData` | `(options?)` | `Object \| null` | Resolves `SystemGameData` across `options.systemGameData`, global scopes, or `require('./system_gamedata.js')`. |
| `resolveMatchHistory` | `(options?, extraContext?)` | `Array<Object>` | Non-mutating resolver returning a shallow copy of `match_history` from `options`, `SystemGameData`, or `userData` (`[]` when `useMatchHistory === false`). |

#### Group C — Unit Key, Slot, Lane & Role Normalizers
| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `buildNameToUnitKeyMap` | `(aiData?)` | `Object<string, string>` | Builds a lowercase `entry.name -> 'unit_XXX'` lookup dictionary from `aiData` entries matching `/^unit_\d+$/i`. |
| `lookupUnitKeyByName` | `(rawName, aiData?)` | `string \| null` | Case-insensitive lookup of `rawName` (stripping `.js` suffix) against `aiData` entries. |
| `normalizeUnitKey` | `(unitOrId, aiData?)` | `string \| null` | Normalizes any unit wrapper, unit object, numeric/string ID, or unit name into lowercase `'unit_XXX'` (honoring `aiData.meta.unit_key_prefix` & `unit_key_pad`). |
| `normalizeToAiKey` | `(unitOrId, aiData?)` | `string \| null` | Backwards-compatible alias for `normalizeUnitKey`. |
| `normalizeSlotPosition` | `(rawPos)` | `'left-front' \| 'left-back' \| 'right-front' \| 'right-back' \| null` | Trims, lowercases, and validates `rawPos` against `VALID_SLOTS`. |
| `parseLaneSide` | `(rawLane)` | `'left' \| 'right' \| null` | Normalizes lane tokens (`'left*'`, `'1'` $\rightarrow$ `'left'`; `'right*'`, `'2'` $\rightarrow$ `'right'`). |
| `normalizeWinner` | `(rawWinner)` | `'user' \| 'enemy' \| 'draw' \| null` | Normalizes winner tokens (`'user'`/`'player'`, `'enemy'`/`'ai'`, `'draw'`/`'tie'`). |
| `resolveUnitRoleWithFallback` | `(unit, unitMeta?)` | `string` | Resolves role from `unitMeta.role` or `unit.role`, falling back to stat heuristics (`attack_range > 1` $\rightarrow$ `'artillery'`, `defense >= 25 \|\| health_max >= 540` $\rightarrow$ `'tank'`, else `'bruiser'`). |
| `resolveCanonicalUnitRole` | `(unitObj, unitKey, aiData)` | `'tank' \| 'bruiser' \| 'artillery' \| 'summoner' \| null` | Strictly maps unit role into one of the 4 canonical roles, returning `null` if unknown. |

#### Group D — `ai_data` & Unit Stat Accessors
| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `getNeutralScore` | `(aiData)` | `number` | Returns `aiData.meta.neutral_score` if finite, else `50`. |
| `getSafeStats` | `(unit)` | `{ health_max: number, defense: number, attack_damage: number, attack_range: number }` | Extracts canonical stats from `unit.main_stats` or legacy `unit.stats` with safe defaults (`400`, `10`, `40`, `1`). |
| `computeStatPower` | `(unit)` | `number` | Computes tie-break stat power: `health_max + attack_damage * 4`. |
| `getSlotProfile` | `(aiData, unitKey, unit)` | `{ front: number, back: number, solo_lane: number }` | Retrieves `aiData[unitKey].slot_profile` from either a canonical object `{ front, back, solo_lane }` or a compact 3-tuple `[front, back, solo_lane]`, with role-based fallbacks. |
| `getUnitPushTempo` | `(aiData, unitKey, unit?)` | `number` | Retrieves `aiData[unitKey].push_tempo` or computes a deterministic fallback in `[30, 95]` from role, traits, and `attack_damage`. |
| `getMatchupScore` | `(aiData, sourceKey, targetKey, metric)` | `number` | Retrieves `against_solo`, `as_solo`, `against_pair`, `as_pair`, or `against_2v1` from compact v2 5-tuples, canonical v2 objects (`0–100`), or legacy v1 (`1–5`) scales (`(val - 1) * 20 + 10`). |
| `getAverageRosterMetric` | `(aiData, unitKey, metric)` | `number` | Averages a unit's `metric` across all `unit_\d+` entries in `aiData` (supporting both compact v2 5-tuples and canonical v2 objects). |
| `getUnitTagProfile` | `(aiData, unitKey)` | `{ traits: Array<string>, counters: Array<string>, weak_to: Array<string> }` | Safely extracts `traits`, `counters`, and `weak_to` arrays from `aiData[unitKey]`. |
| `hasAnyTraitInSet` | `(traits, targetSet)` | `boolean` | Returns `true` if any element of `traits` exists in `targetSet`. |

#### Group E — Match-History Entry & Time Parsing Helpers
| Method | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `extractUniqueUnitKeys` | `(rawUnits, aiData?)` | `Array<string>` | Extracts deduplicated normalized `'unit_XXX'` keys from an array or object map of units/IDs. |
| `makePairKey` | `(keyA, keyB)` | `string` | Builds a canonically sorted plus-delimited pair key (`'unit_XXX+unit_YYY'`). |
| `extractDeployedEntries` | `(sideData, aiData?)` | `Array<DeployedEntryDescriptor>` | Parses `sideData.deployed_units` (supporting both array `[{ unit, position }]` and slot-keyed object maps `{ 'left-front': unit }`). |
| `getOrderedValidRounds` | `(rawHistory, aiData?)` | `Array<OrderedValidRound>` | Filters `rawHistory` to concluded rounds with valid `winner` and non-empty deployments on both sides, sorted by `roundCount` then index. |
| `classifySideDeployment` | `(deployedEntries)` | `SideDeploymentClassification` | Classifies a side's deployment into `leftCount`, `rightCount`, `formation`, `primaryLane`, and `laneDistribution`. |
| `parseClockTimeSeconds` | `(timeStr)` | `number \| null` | Parses 12-hour (`"8:12:09 PM"`) or 24-hour (`"20:12:09"`) clock strings into seconds from midnight. |
| `computeRoundDurationSec` | `(roundEntry)` | `number \| null` | Computes round duration in seconds from `start_time` and `end_time` (handling midnight wrap-around and `[0, 3600]` bounds). |

---

### 3.3 Detailed Method Reference

#### `EnemyAIUtils.resolveAiData(options?, explicitAiData?)`
- **Resolution & Hydration Precedence:**
  1. `explicitAiData` (if non-null object) $\rightarrow$ hydrated via `hydrateAiDataset`.
  2. `options.aiData` $\rightarrow$ `options.customAiData` $\rightarrow$ hydrated via `hydrateAiDataset`.
  3. Merges split dataset chunks in order (`ai_data_001_020` $\rightarrow$ `ai_data_021_040` $\rightarrow$ `ai_data` / `EnemyAIData`) from lexical scope, `globalThis`, `window`, `self`, `global`, `root`, or CommonJS `require('./enemy_ai_data_001_020.js')` & `require('./enemy_ai_data_021_040.js')` (falling back to `require('./enemy_ai_data.js')` only if neither split chunk is found). Returns `{}` if none exist.
- **Non-Mutating Tuple Hydration (`hydrateAiDataset` & `hydrateUnitEntry`):**
  - Converts compact v2 3-tuples `slot_profile: [front, back, solo_lane]` into `{ front, back, solo_lane }` and 5-tuples `matchups[targetKey]: [against_solo, as_solo, against_pair, as_pair, against_2v1]` into `{ against_solo, as_solo, against_pair, as_pair, against_2v1 }` without mutating or adding keys to the source dataset object.
  - Memoizes the hydrated object in `hydratedDatasetCache` (`WeakMap`) keyed by both source and hydrated dataset references for $O(1)$ subsequent lookups.

#### `EnemyAIUtils.resolveMatchHistory(options?, extraContext?)`
- Returns `[]` immediately if `options.useMatchHistory === false` or `extraContext.useMatchHistory === false`.
- Supports polymorphic `(options, userData)`, `(options, matchHistoryArray)`, and `(matchHistoryArray, options)` call styles.
- Checks `options.matchHistory` $\rightarrow$ `options.battleData.match_history` $\rightarrow$ `SystemGameData.rawState.battle_data.match_history` $\rightarrow$ `SystemGameData.get('battle_data').match_history` $\rightarrow$ `extraContext.match_history` $\rightarrow$ `extraContext.battle_data.match_history`, always returning a shallow array copy (`slice()`).

#### `EnemyAIUtils.normalizeUnitKey(unitOrId, aiData?)`
- Reads `aiData.meta.unit_key_prefix` (default `'unit_'`) and `aiData.meta.unit_key_pad` (default `3`).
- Unwraps `{ unit: Object }` wrappers and inspects `id`, `unitId`, `unit_id`, `unit`, `name`, and `unitName`.
- Converts bare digits (`1`, `'001'`) or prefixed identifiers (`'unit_001'`, `'unit-1'`, `'unit_001_knight.js'`) into `'unit_001'`, or falls back to case-insensitive `lookupUnitKeyByName`.

---

### 3.4 Dataset (`ai_data` v2) & Match-History Schemas

#### `ai_data` (v2) Dataset Entry Schema (`aiData['unit_XXX']`)
```javascript
{
  meta: {
    version: 2,
    neutral_score: 50,
    unit_key_prefix: 'unit_',
    unit_key_pad: 3
  },
  unit_001: {
    name: 'Knight',
    role: 'tank',                   // 'tank' | 'bruiser' | 'artillery' | 'summoner'
    health_max: 600,                // Optional static max HP fallback
    push_tempo: 48,                 // Optional 0-100 lane push tempo score
    slot_profile: {                 // Canonical object or compact 3-tuple [front, back, solo_lane] (hydrated by resolveAiData)
      front: 92,
      back: 24,
      solo_lane: 64
    },
    traits: ['damage_reduction_aura'],
    counters: ['backline_assassin'],
    weak_to: ['magic_aoe'],
    matchups: {
      unit_002: {                   // Canonical object or compact 5-tuple [against_solo, as_solo, against_pair, as_pair, against_2v1]
        against_solo: 58,
        as_solo: 54,
        against_pair: 62,
        as_pair: 68,
        against_2v1: 60
      }
    }
  }
}
```

#### Match-History Round Entry Schema (`battle_data.match_history[]`)
```javascript
{
  round_count: 1,
  winner: 'user',                   // 'user' | 'player' | 'enemy' | 'ai' | 'draw' | 'tie'
  start_time: '3:58:12 PM',         // Optional 12h or 24h clock string
  end_time: '3:58:49 PM',           // Optional 12h or 24h clock string
  user_data: {
    hand_units: [Object],
    deployed_units: [               // Supports Array<{ unit, position }> or { 'left-front': unit }
      { unit: Object, position: 'left-front' }
    ]
  },
  enemy_data: {
    hand_units: [Object],
    deployed_units: [
      { unit: Object, position: 'left-front' }
    ]
  }
}
```

#### Normalized Deployed Entry & Classification Schemas (`extractDeployedEntries` / `classifySideDeployment`)
```javascript
// DeployedEntryDescriptor (returned by extractDeployedEntries)
{
  unitKey: 'unit_001',
  position: 'left-front',           // 'left-front' | 'left-back' | 'right-front' | 'right-back' | null
  lane: 'left',                     // 'left' | 'right' | null
  row: 'front',                     // 'front' | 'back' | null
  role: 'tank',                     // 'tank' | 'bruiser' | 'artillery' | 'summoner' | null
  rawUnit: Object
}

// SideDeploymentClassification (returned by classifySideDeployment)
{
  leftCount: 1,
  rightCount: 1,
  formation: 'split-lane',          // 'same-lane' | 'split-lane' | null
  primaryLane: 'split',             // 'left' | 'right' | 'split' | null
  laneDistribution: 'split'         // 'left-heavy' | 'right-heavy' | 'split' | null
}
```