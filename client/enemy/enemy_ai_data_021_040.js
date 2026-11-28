/**
 * Enemy AI Data Module: unit_021 through unit_040
 *
 * 1. Module Scope:
 *    - Holds unit definitions strictly for `unit_021` through `unit_040`
 *      (currently populated with `unit_021` through `unit_040`)
 *      and includes the `"meta"` configuration block (`"format": "compact_v1"`).
 *
 * 2. AI Unit-Addition & Matchup Update Rules:
 *    When a new or updated unit module (`unit_XXX`) is provided to the AI:
 *    - If `unit_XXX` is INSIDE `unit_021`–`unit_040`:
 *      - DO add or update its top-level unit definition
 *        (`"unit_XXX": { name, role, slot_profile, push_tempo, traits, counters, weak_to, matchups }`)
 *        in ascending numerical order within this file, using the compact tuple schema:
 *        - `"slot_profile"`: `[front, back, solo_lane]` (strict 3-element numeric tuple).
 *        - `"matchups"`: map of `"unit_001"`..`"unit_NNN"` ->
 *          `[against_solo, as_solo, against_pair, as_pair, against_2v1]` (strict 5-element numeric tuple).
 *      - DO populate `"unit_XXX"`'s own `"matchups"` against every existing unit
 *        in the roster (including self-matchup `"unit_XXX"`).
 *      - DO update the `"matchups"` object of every other populated unit within
 *        `unit_021`–`unit_040` to include `"unit_XXX"`:
 *        `[against_solo, as_solo, against_pair, as_pair, against_2v1]`.
 *    - If `unit_XXX` is OUTSIDE `unit_021`–`unit_040` (e.g., `unit_001`–`unit_020`):
 *      - DO NOT add a top-level unit definition entry (`"unit_XXX": { ... }`) to this file.
 *      - DO update the `"matchups"` object of every populated unit in
 *        `unit_021`–`unit_040` to include `"unit_XXX"`:
 *        `[against_solo, as_solo, against_pair, as_pair, against_2v1]`.
 *
 * 3. Concrete Reference Example (`unit_040`):
 *    Suppose the uploaded unit module is `unit_040`:
 *    - `enemy_ai_data_001_020.js` WILL NOT add `unit_040` as a top-level unit entry
 *      because `unit_040` is outside its `unit_001`–`unit_020` scope; instead, it WILL
 *      update the `"matchups"` object of `unit_001` through `unit_020` to include
 *      `"unit_040": [against_solo, as_solo, against_pair, as_pair, against_2v1]`.
 *    - `enemy_ai_data_021_040.js` WILL add `unit_040` as a top-level unit entry
 *      (with `"slot_profile": [front, back, solo_lane]` and 5-tuple `"matchups"`)
 *      because `unit_040` is within its `unit_021`–`unit_040` scope, and WILL also
 *      update the `"matchups"` object of `unit_021` through `unit_039` to include
 *      `"unit_040": [against_solo, as_solo, against_pair, as_pair, against_2v1]`.
 */

const ai_data_021_040 = {
  "meta": {"scale_min":0,"scale_max":100,"neutral_score":50,"version":2,"format":"compact_v1","unit_key_prefix":"unit_","unit_key_pad":3,"slot_fields":["front","back","solo_lane"],"matchup_fields":["against_solo","as_solo","against_pair","as_pair","against_2v1"],"last_calibrated":"2026-11-26"},
  "unit_021": {
    "name": "Wraith", "role": "bruiser", "slot_profile": [54,32,72], "push_tempo": 78,
    "traits": ["melee","stealth","untargetable","aggro_drop","projectile_dodge","fast_movespeed","high_ad","duelist_burst","backline_assassin"],
    "counters": ["backline_artillery","ranged","single_target_dps","homing","backline_snipe","sniper_range"],
    "weak_to": ["aoe_hazard","aoe_disarm","crowd_control","aoe_slow","burst","chain_bounce","aoe_spread"],
    "matchups": {
      "unit_001":[44,72,49,79,36],"unit_002":[43,72,48,64,34],"unit_003":[68,72,57,54,36],"unit_004":[52,72,46,78,36],"unit_005":[41,72,44,74,34],"unit_006":[52,72,50,62,34],"unit_007":[54,72,48,52,34],"unit_008":[60,72,52,76,36],
      "unit_009":[64,72,38,68,36],"unit_010":[58,72,53,66,34],"unit_011":[46,72,44,52,34],"unit_012":[64,72,56,82,36],"unit_013":[38,72,44,84,34],"unit_014":[45,72,48,62,34],"unit_015":[67,72,57,52,36],"unit_016":[63,72,51,62,36],
      "unit_017":[36,72,42,64,34],"unit_018":[36,72,44,64,34],"unit_019":[60,72,52,50,34],"unit_020":[52,72,48,38,34],"unit_021":[50,72,50,60,34],"unit_022":[55,72,52,64,36],"unit_023":[60,72,56,62,36],"unit_024":[46,72,54,52,34],
      "unit_025":[56,72,52,62,34],"unit_026":[64,72,55,52,36],"unit_027":[58,72,55,76,34],"unit_028":[66,72,54,48,34],"unit_029":[66,72,57,78,34],"unit_030":[72,72,60,52,34],"unit_031":[54,72,52,50,34],"unit_032":[42,72,40,74,24],
      "unit_033":[60,72,55,76,36],"unit_034":[72,72,61,50,34],"unit_035":[70,72,60,50,34],"unit_036":[80,67,66,42,34],"unit_037":[66,72,58,60,36],"unit_038":[64,72,57,62,34],"unit_039":[74,72,60,52,34],"unit_040":[80,72,58,50,36]
    }
  },
  "unit_022": {
    "name": "Bastion", "role": "tank", "slot_profile": [95,20,32], "push_tempo": 40,
    "traits": ["melee","high_defense","zone_control","cross_lane_peel","low_burst_tanks","slow_movespeed"],
    "counters": ["melee","summon_swarm","rapid_strikes","fast_movespeed"],
    "weak_to": ["permanent_armor_shred","anti_tank","aoe_hazard","teleport_dive","airborne_summon","long_range","magic_dps","stealth"],
    "matchups": {
      "unit_001":[42,41,49,39,52],"unit_002":[38,41,56,65,52],"unit_003":[40,35,52,82,52],"unit_004":[34,41,48,88,52],"unit_005":[44,41,49,38,52],"unit_006":[41,35,46,66,46],"unit_007":[38,41,42,90,52],"unit_008":[38,41,50,85,52],
      "unit_009":[68,36,50,38,52],"unit_010":[58,41,52,58,52],"unit_011":[34,41,38,89,52],"unit_012":[35,41,44,87,52],"unit_013":[40,41,49,43,52],"unit_014":[43,41,54,63,52],"unit_015":[39,35,52,91,52],"unit_016":[42,35,42,82,46],
      "unit_017":[28,41,44,64,42],"unit_018":[64,41,56,66,52],"unit_019":[40,41,44,87,52],"unit_020":[36,41,42,86,52],"unit_021":[45,41,48,64,52],"unit_022":[50,36,50,37,52],"unit_023":[58,41,52,63,52],"unit_024":[62,41,43,86,52],
      "unit_025":[62,41,56,68,52],"unit_026":[40,41,50,85,52],"unit_027":[56,41,54,86,52],"unit_028":[36,41,44,86,52],"unit_029":[42,41,49,40,52],"unit_030":[34,36,44,90,46],"unit_031":[34,35,43,90,52],"unit_032":[66,41,57,88,52],
      "unit_033":[46,41,48,40,52],"unit_034":[34,35,42,90,42],"unit_035":[38,41,44,88,52],"unit_036":[56,35,48,90,52],"unit_037":[38,41,46,44,52],"unit_038":[40,41,46,76,52],"unit_039":[34,41,42,90,42],"unit_040":[66,41,54,92,54]
    }
  },
  "unit_023": {
    "name": "Flailer", "role": "bruiser", "slot_profile": [82,24,80], "push_tempo": 74,
    "traits": ["melee","crowd_control","multi_target","high_ad","duelist_burst"],
    "counters": ["backline_artillery","ranged","channeled_burst","backline_snipe","sniper_range"],
    "weak_to": ["stealth","summon_swarm","clone_summon","aoe_disarm","aoe_slow","attack_speed_slow","ultra_high_defense"],
    "matchups": {
      "unit_001":[58,73,53,68,46],"unit_002":[54,73,54,62,44],"unit_003":[66,73,64,82,46],"unit_004":[38,73,42,84,40],"unit_005":[40,73,48,60,44],"unit_006":[62,67,64,63,44],"unit_007":[58,73,56,82,44],"unit_008":[52,73,48,82,44],
      "unit_009":[70,67,46,62,46],"unit_010":[62,73,52,78,46],"unit_011":[60,73,56,87,44],"unit_012":[58,73,54,78,42],"unit_013":[46,73,58,72,46],"unit_014":[58,73,54,62,44],"unit_015":[68,73,60,84,46],"unit_016":[62,73,51,72,44],
      "unit_017":[58,73,54,62,40],"unit_018":[40,73,45,62,40],"unit_019":[62,73,60,84,46],"unit_020":[60,73,58,84,44],"unit_021":[40,67,44,62,38],"unit_022":[42,73,48,63,46],"unit_023":[50,73,50,59,44],"unit_024":[72,73,51,79,44],
      "unit_025":[58,73,55,62,42],"unit_026":[56,73,53,80,46],"unit_027":[56,73,53,90,44],"unit_028":[52,73,44,80,44],"unit_029":[46,73,49,70,44],"unit_030":[50,73,50,82,44],"unit_031":[58,73,54,82,44],"unit_032":[56,73,53,78,44],
      "unit_033":[42,73,46,76,44],"unit_034":[44,73,47,82,44],"unit_035":[56,73,53,82,44],"unit_036":[76,67,64,80,46],"unit_037":[62,73,56,58,46],"unit_038":[58,73,54,64,44],"unit_039":[60,73,58,84,42],"unit_040":[74,73,56,82,46]
    }
  },
  "unit_024": {
    "name": "Herbalist", "role": "artillery", "slot_profile": [14,95,36], "push_tempo": 48,
    "traits": ["ranged","long_range","backline_artillery","team_heal","max_hp_buff","global_support","sustained_sustain"],
    "counters": ["low_burst_tanks","aoe_spread","dot_burn","sustained_dps"],
    "weak_to": ["teleport_dive","backline_snipe","assassin_dive","burst","stealth","solo_1v1","backline_harass"],
    "matchups": {
      "unit_001":[36,50,54,86,38],"unit_002":[26,50,46,82,22],"unit_003":[28,46,36,36,18],"unit_004":[56,50,52,92,30],"unit_005":[38,50,54,84,38],"unit_006":[20,46,36,66,18],"unit_007":[44,50,56,38,40],"unit_008":[26,50,46,88,22],
      "unit_009":[44,46,54,78,40],"unit_010":[30,50,46,76,22],"unit_011":[36,50,54,37,24],"unit_012":[28,50,46,88,22],"unit_013":[38,50,54,94,38],"unit_014":[25,50,46,73,22],"unit_015":[26,46,36,35,18],"unit_016":[28,46,36,82,20],
      "unit_017":[24,50,42,82,22],"unit_018":[26,50,46,84,24],"unit_019":[26,50,42,37,22],"unit_020":[32,50,44,37,22],"unit_021":[54,46,46,52,28],"unit_022":[38,50,57,86,38],"unit_023":[28,50,49,79,22],"unit_024":[50,46,50,32,20],
      "unit_025":[22,46,39,44,18],"unit_026":[26,46,44,39,22],"unit_027":[26,46,45,84,20],"unit_028":[26,50,45,88,22],"unit_029":[48,50,58,86,42],"unit_030":[26,45,44,38,18],"unit_031":[32,50,42,36,22],"unit_032":[58,50,52,68,30],
      "unit_033":[36,50,43,90,36],"unit_034":[28,45,39,36,18],"unit_035":[28,46,40,38,18],"unit_036":[40,45,44,38,18],"unit_037":[32,46,44,50,20],"unit_038":[26,50,44,84,22],"unit_039":[58,50,54,36,22],"unit_040":[56,50,46,34,20]
    }
  },
  "unit_025": {
    "name": "Shinobi", "role": "bruiser", "slot_profile": [46,68,52], "push_tempo": 91,
    "traits": ["melee","breach_rusher","teleport_dive","high_physical_dps","duelist_burst","burst","fast_movespeed","high_ad","unopposed_flank","split_push"],
    "counters": ["backline_artillery","sniper_range","low_burst_tanks","slow_movespeed","single_target_dps"],
    "weak_to": ["aoe_disarm","on_hit_slow","aoe_slow","attack_speed_slow","summon_swarm","clone_summon","burst","ultra_high_defense","damage_reduction_aura","crowd_control","aoe_hazard","cross_lane_swarm"],
    "matchups": {
      "unit_001":[42,72,46,78,36],"unit_002":[46,72,48,64,34],"unit_003":[68,72,56,44,36],"unit_004":[60,72,56,44,34],"unit_005":[36,72,38,68,34],"unit_006":[44,72,46,66,34],"unit_007":[58,72,53,46,36],"unit_008":[56,72,52,44,36],
      "unit_009":[64,67,38,68,36],"unit_010":[60,72,56,66,36],"unit_011":[62,72,54,44,36],"unit_012":[36,72,42,46,34],"unit_013":[32,72,38,84,34],"unit_014":[44,72,48,62,34],"unit_015":[62,72,57,46,36],"unit_016":[64,72,51,42,36],
      "unit_017":[44,72,46,62,34],"unit_018":[34,72,42,64,34],"unit_019":[54,72,48,46,34],"unit_020":[62,72,54,44,34],"unit_021":[44,72,48,62,34],"unit_022":[38,72,44,68,34],"unit_023":[42,72,45,62,34],"unit_024":[78,72,61,44,36],
      "unit_025":[50,72,50,64,36],"unit_026":[64,72,57,44,36],"unit_027":[46,72,51,44,34],"unit_028":[64,72,53,44,36],"unit_029":[40,67,44,78,30],"unit_030":[70,72,60,46,36],"unit_031":[72,72,60,44,36],"unit_032":[52,72,44,34,36],
      "unit_033":[62,72,56,76,36],"unit_034":[72,72,61,46,36],"unit_035":[70,72,60,44,36],"unit_036":[78,67,64,44,36],"unit_037":[64,72,56,60,36],"unit_038":[58,72,54,62,36],"unit_039":[74,72,60,44,34],"unit_040":[80,72,58,46,36]
    }
  },
  "unit_026": {
    "name": "Ashborn", "role": "artillery", "slot_profile": [24,94,42], "push_tempo": 64,
    "traits": ["ranged","backline_artillery","single_target_dps","sustained_dps","physical_dps","sustained_sustain"],
    "counters": ["sustained_dps","single_target_dps","dot_burn","permanent_armor_shred","backline_artillery"],
    "weak_to": ["summon_swarm","clone_summon","breach_rusher","burst","teleport_dive","damage_redirect","damage_reduction_aura","aoe_disarm","attack_speed_slow"],
    "matchups": {
      "unit_001":[56,65,49,86,30],"unit_002":[42,65,48,78,30],"unit_003":[56,65,52,37,30],"unit_004":[36,65,40,64,24],"unit_005":[54,65,46,84,30],"unit_006":[34,59,42,82,22],"unit_007":[54,65,52,38,30],"unit_008":[40,65,46,60,26],
      "unit_009":[64,60,38,66,30],"unit_010":[54,65,52,68,30],"unit_011":[62,65,54,37,30],"unit_012":[42,65,44,74,28],"unit_013":[38,65,40,92,30],"unit_014":[42,65,48,77,30],"unit_015":[44,65,52,36,26],"unit_016":[52,60,46,60,28],
      "unit_017":[42,65,46,78,30],"unit_018":[62,65,54,80,30],"unit_019":[52,65,52,37,30],"unit_020":[54,65,52,37,30],"unit_021":[36,60,45,52,24],"unit_022":[60,65,50,85,30],"unit_023":[44,65,47,80,30],"unit_024":[74,65,56,39,30],
      "unit_025":[36,59,43,44,22],"unit_026":[50,65,50,36,30],"unit_027":[58,65,55,66,28],"unit_028":[52,65,46,64,30],"unit_029":[52,65,50,86,30],"unit_030":[54,65,50,36,30],"unit_031":[50,65,50,36,30],"unit_032":[34,59,43,68,30],
      "unit_033":[40,65,45,90,30],"unit_034":[46,65,48,36,30],"unit_035":[48,65,49,36,30],"unit_036":[66,60,54,36,30],"unit_037":[38,65,46,80,28],"unit_038":[38,65,45,80,30],"unit_039":[50,65,50,36,28],"unit_040":[72,65,52,36,32]
    }
  },
  "unit_027": {
    "name": "Bombardier", "role": "summoner", "slot_profile": [20,91,44], "push_tempo": 68,
    "traits": ["ranged","long_range","summon_swarm","aoe_spread","physical_dps","burst","slow_movespeed"],
    "counters": ["summon_swarm","clone_summon","backline_artillery","single_target_dps","slow_movespeed"],
    "weak_to": ["ultra_high_defense","damage_reduction_aura","aoe_slow","piercing","permanent_armor_shred","stealth","damage_redirect"],
    "matchups": {
      "unit_001":[54,74,49,78,54],"unit_002":[44,74,52,78,50],"unit_003":[62,74,56,60,54],"unit_004":[44,74,48,64,48],"unit_005":[42,68,44,85,54],"unit_006":[42,74,42,76,42],"unit_007":[42,74,42,62,44],"unit_008":[56,74,52,66,54],
      "unit_009":[68,69,48,64,54],"unit_010":[58,74,52,76,54],"unit_011":[56,74,48,58,50],"unit_012":[46,74,48,70,52],"unit_013":[38,68,42,90,54],"unit_014":[40,74,46,82,48],"unit_015":[34,74,38,64,28],"unit_016":[64,74,58,68,50],
      "unit_017":[40,74,46,84,44],"unit_018":[60,74,56,84,54],"unit_019":[56,74,48,64,46],"unit_020":[44,74,44,62,46],"unit_021":[42,74,45,76,44],"unit_022":[44,74,46,86,54],"unit_023":[44,74,47,90,48],"unit_024":[74,74,55,84,54],
      "unit_025":[54,74,49,44,44],"unit_026":[42,74,45,66,48],"unit_027":[50,74,50,52,54],"unit_028":[58,74,52,62,48],"unit_029":[42,74,46,85,32],"unit_030":[42,74,44,66,28],"unit_031":[62,68,56,64,54],"unit_032":[54,74,52,62,54],
      "unit_033":[52,74,51,88,54],"unit_034":[58,74,54,64,54],"unit_035":[58,74,54,64,54],"unit_036":[66,68,54,76,50],"unit_037":[42,74,48,78,48],"unit_038":[42,74,46,78,48],"unit_039":[48,74,44,54,46],"unit_040":[74,74,56,64,54]
    }
  },
  "unit_028": {
    "name": "Illusionist", "role": "summoner", "slot_profile": [18,92,34], "push_tempo": 74,
    "traits": ["ranged","long_range","clone_summon","summon_swarm","high_hp","slow_movespeed"],
    "counters": ["high_ad","high_defense","ultra_high_defense","single_target_dps","burst","backline_artillery"],
    "weak_to": ["aoe_cleave","piercing","chain_bounce","aoe_hazard","aoe_spread","teleport_dive","backline_assassin","duelist_burst"],
    "matchups": {
      "unit_001":[58,64,55,92,54],"unit_002":[38,64,52,78,44],"unit_003":[44,64,52,54,46],"unit_004":[36,64,44,46,44],"unit_005":[62,64,54,92,54],"unit_006":[30,64,42,48,40],"unit_007":[32,64,42,58,42],"unit_008":[56,64,56,54,46],
      "unit_009":[72,59,52,62,54],"unit_010":[44,64,48,76,46],"unit_011":[40,64,44,56,42],"unit_012":[44,64,48,68,46],"unit_013":[66,64,56,94,56],"unit_014":[38,64,56,82,44],"unit_015":[36,64,44,74,44],"unit_016":[52,64,48,58,48],
      "unit_017":[42,64,52,84,42],"unit_018":[38,64,44,86,48],"unit_019":[38,64,44,56,42],"unit_020":[42,64,44,56,46],"unit_021":[34,64,46,48,42],"unit_022":[64,64,56,86,54],"unit_023":[48,64,56,80,46],"unit_024":[74,64,55,88,54],
      "unit_025":[36,64,47,44,42],"unit_026":[48,64,54,64,48],"unit_027":[42,64,48,62,46],"unit_028":[50,64,50,44,46],"unit_029":[60,64,52,86,46],"unit_030":[60,64,50,60,46],"unit_031":[46,58,58,64,46],"unit_032":[46,64,48,80,46],
      "unit_033":[48,64,49,88,46],"unit_034":[64,64,57,64,46],"unit_035":[64,64,57,64,46],"unit_036":[60,58,52,76,42],"unit_037":[58,64,54,76,46],"unit_038":[40,64,46,78,46],"unit_039":[52,64,52,54,44],"unit_040":[74,64,54,62,48]
    }
  },
  "unit_029": {
    "name": "Vindicator", "role": "tank", "slot_profile": [95,20,44], "push_tempo": 44,
    "traits": ["melee","high_defense","damage_redirect","low_burst_tanks","slow_movespeed"],
    "counters": ["rapid_strikes","multi_hit","burst","single_target_dps","backline_artillery","assassin_dive"],
    "weak_to": ["stealth","untargetable","summon_swarm","clone_summon","permanent_armor_shred","anti_tank","armor_ignore","aoe_hazard","aoe_slow"],
    "matchups": {
      "unit_001":[52,47,50,40,52],"unit_002":[52,47,56,74,52],"unit_003":[56,47,56,80,52],"unit_004":[36,41,42,86,46],"unit_005":[48,47,50,38,52],"unit_006":[58,47,56,78,52],"unit_007":[54,47,56,76,52],"unit_008":[44,47,50,84,48],
      "unit_009":[68,42,50,40,52],"unit_010":[58,47,56,72,52],"unit_011":[34,41,42,86,42],"unit_012":[40,47,50,85,48],"unit_013":[46,47,50,44,52],"unit_014":[68,47,62,74,54],"unit_015":[54,47,56,92,52],"unit_016":[52,47,56,80,52],
      "unit_017":[42,41,48,66,42],"unit_018":[54,47,52,58,52],"unit_019":[54,47,56,82,52],"unit_020":[54,47,56,76,50],"unit_021":[34,41,43,78,42],"unit_022":[58,47,51,40,52],"unit_023":[54,47,51,70,52],"unit_024":[52,47,42,86,52],
      "unit_025":[60,47,56,78,52],"unit_026":[48,47,50,86,52],"unit_027":[58,47,54,85,50],"unit_028":[40,47,48,86,48],"unit_029":[50,47,50,40,52],"unit_030":[58,47,48,90,44],"unit_031":[46,41,48,90,52],"unit_032":[50,47,50,88,52],
      "unit_033":[48,47,49,40,52],"unit_034":[36,41,43,90,42],"unit_035":[44,47,47,88,52],"unit_036":[58,41,54,90,52],"unit_037":[36,47,46,42,52],"unit_038":[42,47,47,76,52],"unit_039":[34,47,42,90,40],"unit_040":[68,47,54,92,54]
    }
  },
  "unit_030": {
    "name": "Rifleman", "role": "artillery", "slot_profile": [8,98,29], "push_tempo": 72,
    "traits": ["ranged","ultra_long_range","armor_ignore","stationary","backline_artillery","single_target_dps","physical_dps"],
    "counters": ["high_defense","ultra_high_defense","damage_reduction_aura","slow_movespeed","low_burst_tanks"],
    "weak_to": ["teleport_dive","backline_assassin","stealth","summon_swarm","clone_summon","fast_movespeed","damage_redirect"],
    "matchups": {
      "unit_001":[64,52,56,90,24],"unit_002":[46,52,50,80,24],"unit_003":[56,52,52,36,18],"unit_004":[42,52,40,62,20],"unit_005":[66,52,56,88,24],"unit_006":[26,47,40,86,18],"unit_007":[48,52,50,36,24],"unit_008":[44,52,50,56,22],
      "unit_009":[64,48,56,68,24],"unit_010":[54,52,50,76,24],"unit_011":[56,52,50,36,24],"unit_012":[42,52,46,74,22],"unit_013":[62,52,56,95,24],"unit_014":[48,52,50,80,24],"unit_015":[42,47,40,33,18],"unit_016":[36,47,38,64,20],
      "unit_017":[48,52,50,80,24],"unit_018":[60,52,55,83,24],"unit_019":[46,52,48,36,24],"unit_020":[48,52,48,36,24],"unit_021":[28,47,40,52,18],"unit_022":[66,52,56,90,24],"unit_023":[50,52,50,82,24],"unit_024":[74,52,56,38,24],
      "unit_025":[30,47,40,46,18],"unit_026":[46,52,50,36,24],"unit_027":[44,52,50,66,20],"unit_028":[40,52,50,60,20],"unit_029":[42,48,52,90,20],"unit_030":[50,47,50,32,18],"unit_031":[48,52,48,36,24],"unit_032":[28,47,40,68,18],
      "unit_033":[62,52,56,92,24],"unit_034":[50,52,50,36,24],"unit_035":[56,52,53,36,24],"unit_036":[76,52,63,36,24],"unit_037":[62,52,56,84,24],"unit_038":[46,52,48,84,24],"unit_039":[70,52,60,36,22],"unit_040":[78,52,56,36,26]
    }
  },
  "unit_031": {
    "name": "Tidecaller", "role": "artillery", "slot_profile": [16,94,29], "push_tempo": 54,
    "traits": ["ranged","long_range","line_aoe","crowd_control","backline_artillery","slow_movespeed"],
    "counters": ["stealth","untargetable","melee","summon_swarm","clone_summon","high_defense","ultra_high_defense"],
    "weak_to": ["teleport_dive","backline_assassin","sniper_range","backline_snipe","fast_movespeed","burst"],
    "matchups": {
      "unit_001":[62,54,55,90,28],"unit_002":[40,54,46,80,28],"unit_003":[46,49,48,36,22],"unit_004":[58,54,54,64,28],"unit_005":[62,54,55,90,28],"unit_006":[24,49,38,80,20],"unit_007":[50,54,50,36,28],"unit_008":[54,54,52,64,28],
      "unit_009":[54,50,52,86,28],"unit_010":[46,54,48,80,28],"unit_011":[54,54,52,40,28],"unit_012":[62,54,55,64,28],"unit_013":[62,54,55,90,28],"unit_014":[46,54,48,80,28],"unit_015":[32,54,42,36,22],"unit_016":[50,54,54,64,28],
      "unit_017":[50,54,50,80,28],"unit_018":[60,54,56,82,30],"unit_019":[48,54,50,36,28],"unit_020":[54,54,52,36,28],"unit_021":[46,54,48,50,28],"unit_022":[66,54,57,90,28],"unit_023":[42,49,46,82,28],"unit_024":[68,54,58,36,28],
      "unit_025":[28,49,40,44,20],"unit_026":[50,54,50,36,28],"unit_027":[38,49,44,64,28],"unit_028":[54,49,42,64,28],"unit_029":[54,54,52,90,28],"unit_030":[52,54,52,36,28],"unit_031":[50,49,50,36,28],"unit_032":[58,54,60,68,34],
      "unit_033":[62,54,55,90,28],"unit_034":[46,54,48,36,28],"unit_035":[48,54,49,36,28],"unit_036":[70,49,60,36,28],"unit_037":[62,54,56,80,28],"unit_038":[62,54,56,80,28],"unit_039":[56,54,52,36,26],"unit_040":[72,54,52,36,30]
    }
  },
  "unit_032": {
    "name": "Houndmaster", "role": "summoner", "slot_profile": [34,58,42], "push_tempo": 68,
    "traits": ["melee","summon_swarm","rapid_strikes","fast_movespeed","physical_dps","cross_lane_swarm","anti_flank"],
    "counters": ["single_target_dps","backline_artillery","sniper_range","high_defense","slow_movespeed","teleport_dive","breach_rusher"],
    "weak_to": ["aoe_cleave","aoe_spread","aoe_hazard","chain_bounce","piercing","high_defense","duelist_burst","crowd_control","solo_1v1"],
    "matchups": {
      "unit_001":[50,58,50,88,52],"unit_002":[36,58,44,78,48],"unit_003":[64,58,56,68,52],"unit_004":[50,58,50,62,48],"unit_005":[54,58,52,88,52],"unit_006":[56,54,58,78,48],"unit_007":[42,58,46,68,52],"unit_008":[50,58,50,62,50],
      "unit_009":[50,54,50,88,52],"unit_010":[50,58,50,78,52],"unit_011":[52,58,42,68,36],"unit_012":[46,58,48,62,48],"unit_013":[34,58,44,88,36],"unit_014":[36,58,44,78,48],"unit_015":[64,58,56,68,50],"unit_016":[56,58,52,62,50],
      "unit_017":[38,58,46,78,46],"unit_018":[36,58,44,80,48],"unit_019":[48,58,48,68,52],"unit_020":[52,58,50,68,52],"unit_021":[58,54,60,78,48],"unit_022":[34,54,43,88,46],"unit_023":[44,58,47,78,48],"unit_024":[42,58,48,68,36],
      "unit_025":[58,58,62,34,44],"unit_026":[66,58,57,68,52],"unit_027":[46,54,48,62,48],"unit_028":[54,58,52,80,50],"unit_029":[50,54,50,88,52],"unit_030":[72,58,60,68,52],"unit_031":[42,58,40,68,38],"unit_032":[50,58,50,56,50],
      "unit_033":[42,58,46,88,52],"unit_034":[60,58,55,64,52],"unit_035":[62,58,56,78,52],"unit_036":[58,54,46,78,48],"unit_037":[40,58,46,76,48],"unit_038":[42,58,46,76,50],"unit_039":[60,58,54,56,48],"unit_040":[76,58,56,82,52]
    }
  },
  "unit_033": {
    "name": "Geode", "role": "tank", "slot_profile": [96,18,46], "push_tempo": 38,
    "traits": ["melee","ultra_high_defense","high_hp","summon_swarm","low_burst_tanks","slow_movespeed"],
    "counters": ["burst","single_target_dps","backline_snipe","sniper_range","backline_artillery","rapid_strikes"],
    "weak_to": ["permanent_armor_shred","anti_tank","armor_ignore","aoe_cleave","aoe_spread","aoe_hazard","magic_aoe","chain_bounce","teleport_dive","backline_assassin","stealth"],
    "matchups": {
      "unit_001":[55,47,52,39,54],"unit_002":[60,47,55,74,54],"unit_003":[66,47,59,88,55],"unit_004":[44,42,47,88,53],"unit_005":[54,47,52,39,54],"unit_006":[46,42,48,74,53],"unit_007":[38,41,44,90,42],"unit_008":[47,47,48,88,53],
      "unit_009":[58,43,54,38,54],"unit_010":[64,47,57,72,54],"unit_011":[37,41,43,90,42],"unit_012":[46,47,48,88,53],"unit_013":[52,47,51,40,54],"unit_014":[66,47,60,72,55],"unit_015":[42,41,45,90,43],"unit_016":[46,42,47,85,53],
      "unit_017":[39,41,43,70,40],"unit_018":[54,47,52,58,54],"unit_019":[42,41,46,88,44],"unit_020":[40,41,45,86,43],"unit_021":[40,42,45,76,53],"unit_022":[54,47,52,40,54],"unit_023":[58,47,54,76,54],"unit_024":[64,47,57,90,55],
      "unit_025":[38,42,44,76,53],"unit_026":[60,47,55,90,54],"unit_027":[48,47,49,88,53],"unit_028":[52,47,51,88,53],"unit_029":[52,47,51,40,54],"unit_030":[38,41,44,92,42],"unit_031":[38,41,45,90,42],"unit_032":[58,47,54,88,54],
      "unit_033":[50,47,50,40,54],"unit_034":[38,41,44,90,42],"unit_035":[42,41,46,90,44],"unit_036":[60,47,52,94,54],"unit_037":[40,41,46,46,44],"unit_038":[60,47,55,76,54],"unit_039":[32,41,42,92,40],"unit_040":[68,47,56,94,55]
    }
  },
  "unit_034": {
    "name": "Timekeeper", "role": "artillery", "slot_profile": [16,95,32], "push_tempo": 58,
    "traits": ["ranged","long_range","crowd_control","temporal_exile","backline_artillery"],
    "counters": ["summon_swarm","clone_summon","scaling_carry","channeled_burst","aoe_hazard","active_ability"],
    "weak_to": ["teleport_dive","backline_assassin","stealth","backline_snipe","sniper_range","burst","ultra_high_defense"],
    "matchups": {
      "unit_001":[44,58,47,93,36],"unit_002":[56,58,53,82,36],"unit_003":[46,53,48,36,24],"unit_004":[58,58,56,64,24],"unit_005":[54,58,46,90,32],"unit_006":[26,53,38,82,22],"unit_007":[52,58,51,36,36],"unit_008":[56,58,54,64,24],
      "unit_009":[44,53,47,90,36],"unit_010":[54,58,52,68,36],"unit_011":[54,58,52,36,36],"unit_012":[56,58,54,64,24],"unit_013":[44,58,47,90,36],"unit_014":[58,58,54,82,36],"unit_015":[34,53,36,36,20],"unit_016":[56,58,54,64,24],
      "unit_017":[56,58,53,82,36],"unit_018":[42,58,46,82,36],"unit_019":[50,58,50,26,36],"unit_020":[52,58,52,36,36],"unit_021":[28,53,39,50,22],"unit_022":[62,58,52,90,26],"unit_023":[56,58,53,82,36],"unit_024":[72,58,61,36,36],
      "unit_025":[28,53,39,46,22],"unit_026":[54,58,52,36,36],"unit_027":[42,58,46,64,24],"unit_028":[36,58,43,64,24],"unit_029":[64,58,57,90,36],"unit_030":[46,53,42,36,22],"unit_031":[54,58,52,36,36],"unit_032":[40,58,45,64,24],
      "unit_033":[62,58,56,90,36],"unit_034":[50,58,50,36,36],"unit_035":[54,58,52,36,36],"unit_036":[68,53,55,36,36],"unit_037":[64,58,56,82,36],"unit_038":[60,58,55,82,36],"unit_039":[66,58,62,36,38],"unit_040":[72,58,52,36,38]
    }
  },
  "unit_035": {
    "name": "Starcaller", "role": "artillery", "slot_profile": [14,94,35], "push_tempo": 64,
    "traits": ["ranged","long_range","magic_aoe","aoe_spread","backline_artillery"],
    "counters": ["summon_swarm","clone_summon","low_burst_tanks","slow_movespeed"],
    "weak_to": ["teleport_dive","backline_assassin","stealth","backline_snipe","sniper_range","burst"],
    "matchups": {
      "unit_001":[62,62,58,88,32],"unit_002":[46,62,48,80,28],"unit_003":[54,56,52,36,22],"unit_004":[36,62,42,64,28],"unit_005":[58,62,54,88,28],"unit_006":[28,56,38,82,20],"unit_007":[52,62,51,36,28],"unit_008":[40,62,44,64,28],
      "unit_009":[62,57,52,88,28],"unit_010":[46,62,48,78,28],"unit_011":[54,62,52,36,28],"unit_012":[38,62,44,66,28],"unit_013":[54,62,54,92,32],"unit_014":[44,62,47,80,28],"unit_015":[46,56,48,36,22],"unit_016":[46,56,46,64,22],
      "unit_017":[42,62,46,80,28],"unit_018":[56,62,53,82,28],"unit_019":[52,62,52,36,28],"unit_020":[52,62,52,36,28],"unit_021":[30,56,40,50,22],"unit_022":[62,62,56,88,28],"unit_023":[44,62,47,82,28],"unit_024":[72,62,60,38,28],
      "unit_025":[30,56,40,44,20],"unit_026":[52,62,51,36,28],"unit_027":[42,62,46,64,28],"unit_028":[36,62,43,64,28],"unit_029":[56,62,53,88,28],"unit_030":[44,56,47,36,22],"unit_031":[52,62,51,36,28],"unit_032":[38,62,44,78,28],
      "unit_033":[58,62,54,90,28],"unit_034":[46,62,48,36,28],"unit_035":[50,62,50,36,28],"unit_036":[66,56,54,36,28],"unit_037":[40,62,46,80,28],"unit_038":[44,62,47,80,28],"unit_039":[52,62,51,36,26],"unit_040":[72,62,52,36,30]
    }
  },
  "unit_036": {
    "name": "Abjurer", "role": "artillery", "slot_profile": [10,95,20], "push_tempo": 56,
    "traits": ["ranged","long_range","magic_dps","global_silence","channel","slow","attack_speed_slow","crowd_control","homing","backline_artillery","global_support"],
    "counters": ["summon_swarm","clone_summon","active_ability","channeled_burst","melee","rapid_strikes","sustained_dps","attack_speed_buff","fast_movespeed"],
    "weak_to": ["teleport_dive","backline_snipe","assassin_dive","burst","solo_1v1","fast_movespeed","stealth","untargetable","crowd_control"],
    "matchups": {
      "unit_001":[56,54,60,92,26],"unit_002":[40,54,52,80,22],"unit_003":[30,48,42,36,18],"unit_004":[66,54,64,78,26],"unit_005":[44,54,53,94,22],"unit_006":[22,48,36,46,18],"unit_007":[36,54,46,36,22],"unit_008":[57,54,61,76,22],
      "unit_009":[53,48,54,88,22],"unit_010":[44,54,54,76,22],"unit_011":[40,54,48,36,22],"unit_012":[50,54,54,76,22],"unit_013":[58,54,56,90,26],"unit_014":[42,54,54,80,22],"unit_015":[26,48,46,36,18],"unit_016":[42,48,50,74,18],
      "unit_017":[44,54,55,82,22],"unit_018":[48,54,54,82,22],"unit_019":[38,54,47,36,22],"unit_020":[36,54,45,36,22],"unit_021":[20,48,34,42,18],"unit_022":[44,54,52,90,22],"unit_023":[28,54,42,80,22],"unit_024":[60,54,56,38,22],
      "unit_025":[22,48,36,44,18],"unit_026":[34,48,46,36,18],"unit_027":[34,54,46,76,22],"unit_028":[40,54,48,76,22],"unit_029":[42,48,46,90,22],"unit_030":[24,48,37,36,18],"unit_031":[30,54,40,36,22],"unit_032":[42,54,54,78,22],
      "unit_033":[40,54,48,94,22],"unit_034":[32,48,45,36,18],"unit_035":[34,48,46,36,18],"unit_036":[50,48,50,34,18],"unit_037":[66,54,58,80,22],"unit_038":[40,54,54,80,22],"unit_039":[72,54,60,36,24],"unit_040":[60,54,52,34,22]
    }
  },
  "unit_037": {
    "name": "Revenant", "role": "bruiser", "slot_profile": [86,20,58], "push_tempo": 46,
    "traits": ["melee","slow_movespeed","active_ability","sustained_sustain","lifesteal","sustained_dps"],
    "counters": ["sustained_dps","rapid_strikes","multi_hit","aoe_spread","aoe_hazard","dot_burn","magic_aoe","chain_bounce","low_burst_tanks"],
    "weak_to": ["burst","duelist_burst","guaranteed_crit","sniper_range","backline_snipe","global_silence","crowd_control","temporal_exile","aoe_disarm"],
    "matchups": {
      "unit_001":[64,60,56,44,50],"unit_002":[54,58,54,58,44],"unit_003":[56,58,52,82,46],"unit_004":[38,56,44,80,38],"unit_005":[62,60,54,42,50],"unit_006":[34,54,42,60,34],"unit_007":[60,60,54,84,48],"unit_008":[48,58,48,80,44],
      "unit_009":[68,60,54,42,52],"unit_010":[60,60,54,58,48],"unit_011":[66,60,58,82,50],"unit_012":[40,56,44,82,38],"unit_013":[60,60,52,46,50],"unit_014":[62,60,56,58,48],"unit_015":[36,54,44,84,34],"unit_016":[46,58,46,78,44],
      "unit_017":[56,58,54,58,46],"unit_018":[42,56,46,58,36],"unit_019":[62,60,52,82,48],"unit_020":[58,58,50,80,46],"unit_021":[34,54,42,60,34],"unit_022":[62,60,54,44,50],"unit_023":[38,54,44,58,34],"unit_024":[68,60,56,50,52],
      "unit_025":[36,54,44,60,34],"unit_026":[62,60,54,80,48],"unit_027":[58,58,52,78,46],"unit_028":[42,56,46,76,38],"unit_029":[64,60,54,42,50],"unit_030":[38,54,44,84,34],"unit_031":[38,54,44,80,34],"unit_032":[60,60,54,76,48],
      "unit_033":[60,60,54,46,50],"unit_034":[36,54,44,82,34],"unit_035":[60,60,54,80,48],"unit_036":[34,54,42,80,32],"unit_037":[50,58,50,56,44],"unit_038":[58,58,52,58,46],"unit_039":[50,60,50,80,48],"unit_040":[68,60,56,52,52]
    }
  },
  "unit_038": {
    "name": "Drake", "role": "bruiser", "slot_profile": [80,22,82], "push_tempo": 76,
    "traits": ["melee","rapid_strikes","scaling_carry","enrage","high_hp","fast_movespeed","physical_dps","sustained_dps","duelist_burst"],
    "counters": ["summon_swarm","clone_summon","low_burst_tanks","backline_artillery","ranged","single_target_dps"],
    "weak_to": ["aoe_disarm","crowd_control","aoe_slow","attack_speed_slow","ultra_high_defense","damage_reduction_aura","burst"],
    "matchups": {
      "unit_001":[66,74,56,78,48],"unit_002":[52,74,54,64,44],"unit_003":[62,74,56,82,48],"unit_004":[50,74,50,80,44],"unit_005":[40,68,44,78,38],"unit_006":[38,68,44,64,38],"unit_007":[60,74,54,84,48],"unit_008":[50,74,50,80,44],
      "unit_009":[68,69,52,68,48],"unit_010":[54,74,52,64,44],"unit_011":[64,74,56,82,48],"unit_012":[40,68,44,82,38],"unit_013":[38,68,40,80,38],"unit_014":[40,68,46,62,38],"unit_015":[40,68,46,84,38],"unit_016":[46,74,46,76,48],
      "unit_017":[40,74,46,64,44],"unit_018":[44,68,46,64,38],"unit_019":[54,74,52,82,48],"unit_020":[54,68,52,80,38],"unit_021":[36,68,43,62,38],"unit_022":[60,74,54,76,48],"unit_023":[42,68,46,64,38],"unit_024":[74,74,56,84,48],
      "unit_025":[42,68,46,62,38],"unit_026":[62,74,55,80,48],"unit_027":[58,74,54,78,48],"unit_028":[60,74,54,78,48],"unit_029":[58,74,53,76,48],"unit_030":[54,74,52,84,44],"unit_031":[38,68,44,80,38],"unit_032":[58,74,54,76,48],
      "unit_033":[40,68,45,76,38],"unit_034":[40,68,45,82,38],"unit_035":[56,74,53,80,48],"unit_036":[60,68,46,80,44],"unit_037":[42,68,48,58,38],"unit_038":[50,74,50,64,44],"unit_039":[62,68,54,68,44],"unit_040":[74,74,56,84,50]
    }
  },
  "unit_039": {
    "name": "Sandshaper", "role": "artillery", "slot_profile": [18,96,36], "push_tempo": 58,
    "traits": ["ranged","backline_artillery","magic_dps","magic_aoe","aoe_hazard","active_ability","global_support"],
    "counters": ["ultra_high_defense","high_defense","low_burst_tanks","high_hp","summon_swarm","clone_summon","high_ad","sustained_dps"],
    "weak_to": ["teleport_dive","backline_assassin","assassin_dive","breach_rusher","backline_snipe","sniper_range","burst","duelist_burst","global_silence","crowd_control","temporal_exile","stealth","team_heal"],
    "matchups": {
      "unit_001":[70,56,64,92,30],"unit_002":[40,48,48,70,22],"unit_003":[32,46,42,36,20],"unit_004":[48,52,56,54,24],"unit_005":[68,56,60,92,26],"unit_006":[24,46,38,56,20],"unit_007":[54,52,56,38,26],"unit_008":[48,52,56,52,24],
      "unit_009":[70,58,62,88,28],"unit_010":[42,48,48,66,22],"unit_011":[48,52,50,36,22],"unit_012":[48,52,56,54,24],"unit_013":[68,56,60,94,26],"unit_014":[38,48,48,68,22],"unit_015":[32,46,42,36,20],"unit_016":[38,48,54,52,22],
      "unit_017":[44,48,48,68,22],"unit_018":[52,54,52,80,24],"unit_019":[48,52,50,38,22],"unit_020":[48,52,50,38,22],"unit_021":[26,46,38,56,20],"unit_022":[66,56,60,90,26],"unit_023":[40,48,48,82,22],"unit_024":[42,54,46,36,22],
      "unit_025":[26,46,38,54,20],"unit_026":[50,52,50,36,22],"unit_027":[52,52,56,54,28],"unit_028":[48,52,56,54,24],"unit_029":[66,56,60,90,26],"unit_030":[30,46,40,36,20],"unit_031":[44,48,48,36,22],"unit_032":[40,48,54,56,22],
      "unit_033":[68,58,62,92,28],"unit_034":[34,48,38,36,20],"unit_035":[48,52,50,38,22],"unit_036":[28,46,40,36,20],"unit_037":[50,54,52,80,24],"unit_038":[38,48,48,68,22],"unit_039":[50,52,50,36,22],"unit_040":[44,54,48,36,22]
    }
  },
  "unit_040": {
    "name": "Seraph", "role": "artillery", "slot_profile": [10,96,22], "push_tempo": 42,
    "traits": ["ranged","long_range","backline_artillery","team_heal","defense_buff","global_support"],
    "counters": ["dot_burn","aoe_spread","burst","assassin_dive","low_burst_tanks"],
    "weak_to": ["solo_1v1","teleport_dive","backline_snipe","backline_assassin","stealth","global_silence"],
    "matchups": {
      "unit_001":[44,41,48,94,18],"unit_002":[38,41,46,86,18],"unit_003":[42,37,50,36,18],"unit_004":[42,41,50,62,18],"unit_005":[48,41,50,92,18],"unit_006":[44,37,48,84,18],"unit_007":[50,41,52,36,18],"unit_008":[50,41,52,60,18],
      "unit_009":[48,37,50,90,20],"unit_010":[44,41,48,80,18],"unit_011":[50,41,52,36,18],"unit_012":[42,41,50,64,18],"unit_013":[44,41,48,96,18],"unit_014":[44,41,48,82,18],"unit_015":[50,37,52,36,18],"unit_016":[50,37,52,64,18],
      "unit_017":[44,41,48,84,18],"unit_018":[38,41,47,84,18],"unit_019":[50,41,52,36,18],"unit_020":[50,41,52,36,18],"unit_021":[20,37,42,50,18],"unit_022":[34,41,46,92,18],"unit_023":[26,41,44,82,18],"unit_024":[44,41,54,34,22],
      "unit_025":[20,37,42,46,18],"unit_026":[28,41,48,36,18],"unit_027":[26,41,44,64,18],"unit_028":[26,41,46,62,18],"unit_029":[32,41,46,92,18],"unit_030":[22,37,44,36,18],"unit_031":[28,41,48,36,18],"unit_032":[24,41,44,82,18],
      "unit_033":[32,41,46,94,18],"unit_034":[28,36,48,36,18],"unit_035":[28,41,48,36,18],"unit_036":[40,36,48,34,18],"unit_037":[32,37,44,52,18],"unit_038":[26,41,44,84,18],"unit_039":[56,41,52,36,22],"unit_040":[50,36,50,30,18]
    }
  }
};

// Export globally so both browser scripts and Node/CommonJS test runners can import it
if (typeof globalThis !== 'undefined') {
  globalThis.ai_data_021_040 = ai_data_021_040;
}
if (typeof window !== 'undefined') {
  window.ai_data_021_040 = ai_data_021_040;
}
if (typeof self !== 'undefined') {
  self.ai_data_021_040 = ai_data_021_040;
}
if (typeof module === 'object' && module.exports) {
  module.exports = ai_data_021_040;
}