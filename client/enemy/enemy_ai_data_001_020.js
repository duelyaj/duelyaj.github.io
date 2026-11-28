/**
 * Enemy AI Data Module: unit_001 through unit_020
 *
 * 1. Module Scope:
 *    - Holds unit definitions strictly for `unit_001` through `unit_020` using the
 *      lossless `compact_v1` tuple schema, plus the shared canonical `"meta"` block.
 *    - Tuple layouts:
 *      - `"slot_profile"`: `[front, back, solo_lane]` (3-element array)
 *      - `"matchups"` values: `[against_solo, as_solo, against_pair, as_pair, against_2v1]` (5-element array)
 *
 * 2. AI Unit-Addition & Matchup Update Rules:
 *    When a new or updated unit module (`unit_XXX`) is provided to the AI:
 *    - If `unit_XXX` is OUTSIDE `unit_001`–`unit_020` (e.g., `unit_021`–`unit_040`):
 *      - DO NOT add a top-level unit definition entry (`"unit_XXX": { ... }`) to this file.
 *      - DO update the `"matchups"` object inside every unit defined in this file
 *        (`unit_001` through `unit_020`) by adding or updating the `"unit_XXX"` 5-tuple entry:
 *        `"unit_XXX":[against_solo,as_solo,against_pair,as_pair,against_2v1]`.
 *    - If `unit_XXX` is INSIDE `unit_001`–`unit_020`:
 *      - DO add or update its top-level unit definition in ascending numerical order using
 *        `"slot_profile": [front,back,solo_lane]` and 5-tuple `"matchups"` entries
 *        `[against_solo,as_solo,against_pair,as_pair,against_2v1]`, populate its `"matchups"`
 *        against all existing units (including self), and update `"unit_XXX"` inside the
 *        `"matchups"` of all other units in `unit_001`–`unit_020`.
 *
 * 3. Concrete Reference Example (`unit_040`):
 *    Suppose the uploaded unit module is `unit_040`:
 *    - `enemy_ai_data_001_020.js` WILL NOT add `unit_040` as a top-level unit entry
 *      because `unit_040` is outside its `unit_001`–`unit_020` scope; instead, it WILL
 *      update the `"matchups"` object of `unit_001` through `unit_020` to include the
 *      5-tuple `"unit_040":[against_solo,as_solo,against_pair,as_pair,against_2v1]`
 *      (e.g., `"unit_040":[52,43,50,94,66]`).
 *    - `enemy_ai_data_021_040.js` WILL add `unit_040` as a top-level unit entry (using
 *      `"slot_profile": [front,back,solo_lane]` and 5-tuple `"matchups"`) because `unit_040`
 *      is within its `unit_021`–`unit_040` scope, and WILL also update the `"matchups"`
 *      object of `unit_021` through `unit_039` to include `"unit_040"` as a 5-tuple.
 */

const ai_data_001_020 = {
  "meta": {"scale_min":0,"scale_max":100,"neutral_score":50,"version":2,"format":"compact_v1","unit_key_prefix":"unit_","unit_key_pad":3,"slot_fields":["front","back","solo_lane"],"matchup_fields":["against_solo","as_solo","against_pair","as_pair","against_2v1"],"last_calibrated":"2026-11-26"},
  "unit_001": {
    "name": "Paladin", "role": "tank", "slot_profile": [96,22,36], "push_tempo": 40,
    "traits": ["melee","high_defense","shield","defense_buff","low_burst_tanks","slow_movespeed"],
    "counters": ["burst","single_target_dps","assassin_dive"],
    "weak_to": ["permanent_armor_shred","aoe_hazard","anti_tank","aoe_slow"],
    "matchups": {
      "unit_001":[50,43,50,41,54],"unit_002":[44,43,51,71,54],"unit_003":[45,37,52,75,54],"unit_004":[45,43,51,84,54],"unit_005":[58,43,52,37,54],"unit_006":[56,37,51,77,54],"unit_007":[43,43,59,88,54],"unit_008":[48,43,51,83,54],
      "unit_009":[70,38,52,39,54],"unit_010":[61,43,51,71,54],"unit_011":[32,43,46,86,46],"unit_012":[38,43,51,85,54],"unit_013":[44,43,52,44,54],"unit_014":[54,43,51,70,54],"unit_015":[51,37,56,92,54],"unit_016":[54,37,51,78,54],
      "unit_017":[28,43,51,72,44],"unit_018":[63,43,51,73,54],"unit_019":[51,43,51,87,54],"unit_020":[40,43,50,74,54],"unit_021":[56,43,51,79,54],"unit_022":[58,43,51,39,54],"unit_023":[44,43,47,68,52],"unit_024":[64,43,46,86,54],
      "unit_025":[58,43,54,78,54],"unit_026":[44,43,51,86,54],"unit_027":[46,43,51,78,54],"unit_028":[42,43,46,92,54],"unit_029":[48,43,50,40,54],"unit_030":[36,38,44,90,46],"unit_031":[38,37,45,90,48],"unit_032":[50,43,45,88,54],
      "unit_033":[45,43,48,39,54],"unit_034":[56,37,53,93,48],"unit_035":[38,43,42,88,48],"unit_036":[44,37,40,92,42],"unit_037":[36,43,44,44,48],"unit_038":[34,38,44,78,48],"unit_039":[30,38,36,92,42],"unit_040":[52,43,50,94,55]
    }
  },
  "unit_002": {
    "name": "Berserker", "role": "bruiser", "slot_profile": [78,24,84], "push_tempo": 84,
    "traits": ["melee","lifesteal","enrage","attack_speed_buff","crit","sustained_dps","duelist_burst"],
    "counters": ["sustained_dps","low_burst_tanks","summon_swarm"],
    "weak_to": ["aoe_disarm","crowd_control","burst","aoe_slow"],
    "matchups": {
      "unit_001":[56,69,46,71,43],"unit_002":[50,69,50,58,43],"unit_003":[54,69,46,81,43],"unit_004":[61,69,52,78,43],"unit_005":[49,69,41,56,43],"unit_006":[49,69,41,66,43],"unit_007":[47,69,41,82,43],"unit_008":[57,69,52,77,43],
      "unit_009":[62,64,46,58,43],"unit_010":[66,69,46,58,43],"unit_011":[56,69,46,80,43],"unit_012":[58,69,54,88,43],"unit_013":[38,69,46,76,43],"unit_014":[47,69,46,57,43],"unit_015":[52,69,41,82,43],"unit_016":[52,69,46,60,43],
      "unit_017":[60,69,52,69,43],"unit_018":[38,69,41,60,43],"unit_019":[60,69,46,81,43],"unit_020":[38,69,41,75,43],"unit_021":[57,69,52,64,43],"unit_022":[62,69,44,65,43],"unit_023":[46,69,46,62,43],"unit_024":[74,69,54,82,43],
      "unit_025":[54,69,52,64,43],"unit_026":[58,69,52,78,43],"unit_027":[56,69,48,78,43],"unit_028":[62,69,45,78,43],"unit_029":[48,64,44,74,37],"unit_030":[54,69,50,80,43],"unit_031":[58,69,52,80,43],"unit_032":[64,69,52,78,43],
      "unit_033":[40,69,45,74,41],"unit_034":[44,69,47,82,43],"unit_035":[54,69,52,80,43],"unit_036":[60,64,48,80,36],"unit_037":[46,69,46,58,38],"unit_038":[48,69,46,64,37],"unit_039":[60,69,52,82,40],"unit_040":[56,69,52,86,45]
    }
  },
  "unit_003": {
    "name": "Ranger", "role": "artillery", "slot_profile": [14,95,36], "push_tempo": 61,
    "traits": ["ranged","long_range","backline_snipe","multi_hit","physical_dps","backline_artillery","single_target_dps"],
    "counters": ["backline_artillery","clone_summon"],
    "weak_to": ["teleport_dive","damage_redirect","damage_reduction_aura","ultra_high_defense","summon_swarm","burst","stealth"],
    "matchups": {
      "unit_001":[55,60,49,75,26],"unit_002":[46,60,52,81,26],"unit_003":[50,54,50,36,18],"unit_004":[49,60,45,53,20],"unit_005":[52,60,52,74,26],"unit_006":[28,54,43,56,18],"unit_007":[40,60,41,37,26],"unit_008":[50,60,42,55,22],
      "unit_009":[61,55,46,60,26],"unit_010":[46,60,52,68,26],"unit_011":[56,60,52,37,26],"unit_012":[56,60,58,74,26],"unit_013":[30,60,40,79,26],"unit_014":[40,60,52,79,26],"unit_015":[44,54,52,34,18],"unit_016":[48,54,47,66,18],
      "unit_017":[48,60,52,92,26],"unit_018":[56,60,54,83,26],"unit_019":[53,60,52,35,26],"unit_020":[49,60,52,36,26],"unit_021":[32,54,43,54,22],"unit_022":[60,60,48,82,26],"unit_023":[30,60,36,82,20],"unit_024":[72,60,64,36,26],
      "unit_025":[32,54,44,80,18],"unit_026":[44,60,48,37,26],"unit_027":[38,60,44,60,20],"unit_028":[56,60,45,54,26],"unit_029":[44,55,44,80,20],"unit_030":[46,60,48,36,26],"unit_031":[54,60,52,36,26],"unit_032":[36,54,41,68,26],
      "unit_033":[34,60,42,88,24],"unit_034":[54,60,52,36,26],"unit_035":[46,60,48,36,26],"unit_036":[70,54,58,36,24],"unit_037":[44,60,48,82,22],"unit_038":[38,54,44,82,20],"unit_039":[62,60,54,36,24],"unit_040":[50,60,48,36,28]
    }
  },
  "unit_004": {
    "name": "Necromancer", "role": "summoner", "slot_profile": [20,90,34], "push_tempo": 74,
    "traits": ["ranged","summon_swarm","meatshield","armor_shred","fast_movespeed"],
    "counters": ["sniper_range","teleport_dive","burst","single_target_dps"],
    "weak_to": ["aoe_cleave","piercing","chain_bounce","aoe_hazard"],
    "matchups": {
      "unit_001":[55,66,58,84,42],"unit_002":[39,66,58,78,34],"unit_003":[51,66,64,53,34],"unit_004":[50,66,50,41,42],"unit_005":[56,66,58,85,42],"unit_006":[39,66,42,56,38],"unit_007":[26,66,46,55,42],"unit_008":[50,66,58,58,42],
      "unit_009":[71,61,63,58,42],"unit_010":[40,66,45,80,42],"unit_011":[39,66,46,54,42],"unit_012":[55,66,58,72,42],"unit_013":[40,66,58,93,42],"unit_014":[33,66,56,87,42],"unit_015":[36,58,56,63,34],"unit_016":[52,66,58,68,40],
      "unit_017":[33,66,46,92,36],"unit_018":[64,66,58,86,40],"unit_019":[32,66,46,53,42],"unit_020":[40,66,64,54,42],"unit_021":[48,66,54,78,42],"unit_022":[66,66,52,88,42],"unit_023":[62,66,58,84,42],"unit_024":[44,66,48,92,42],
      "unit_025":[44,66,44,78,36],"unit_026":[64,66,60,64,42],"unit_027":[58,66,54,64,42],"unit_028":[64,66,56,46,42],"unit_029":[64,66,58,86,42],"unit_030":[58,66,60,62,42],"unit_031":[42,66,46,64,42],"unit_032":[50,66,50,62,42],
      "unit_033":[56,66,53,88,42],"unit_034":[44,66,44,64,36],"unit_035":[64,66,58,64,42],"unit_036":[34,56,36,78,28],"unit_037":[62,66,56,80,42],"unit_038":[50,66,50,80,42],"unit_039":[56,66,54,62,40],"unit_040":[50,66,48,62,42]
    }
  },
  "unit_005": {
    "name": "Sentinel", "role": "tank", "slot_profile": [96,18,38], "push_tempo": 52,
    "traits": ["melee","high_defense","ultra_high_defense","defense_buff","lane_taunt","crowd_control","low_burst_tanks","slow_movespeed"],
    "counters": ["teleport_dive","backline_snipe","single_target_dps","ranged"],
    "weak_to": ["permanent_armor_shred","aoe_hazard","aoe_disarm","aoe_slow","summon_swarm","magic_dps"],
    "matchups": {
      "unit_001":[42,45,51,37,44],"unit_002":[51,45,51,56,44],"unit_003":[48,39,64,74,44],"unit_004":[44,45,56,85,44],"unit_005":[50,45,50,36,44],"unit_006":[61,39,56,74,44],"unit_007":[44,45,46,86,44],"unit_008":[49,45,61,83,44],
      "unit_009":[71,40,51,38,44],"unit_010":[65,45,56,56,44],"unit_011":[35,45,51,78,36],"unit_012":[38,45,48,85,44],"unit_013":[47,45,51,44,44],"unit_014":[56,45,51,56,38],"unit_015":[56,39,62,88,38],"unit_016":[60,39,56,83,44],
      "unit_017":[18,45,45,58,34],"unit_018":[52,45,45,59,44],"unit_019":[55,45,56,85,44],"unit_020":[44,45,51,72,44],"unit_021":[59,45,56,74,44],"unit_022":[56,45,51,38,44],"unit_023":[60,45,52,60,44],"unit_024":[62,45,46,84,44],
      "unit_025":[64,45,62,68,44],"unit_026":[46,45,54,84,44],"unit_027":[58,45,56,85,44],"unit_028":[38,45,46,86,36],"unit_029":[52,45,50,38,44],"unit_030":[34,40,44,88,36],"unit_031":[38,39,45,90,38],"unit_032":[46,45,42,88,44],
      "unit_033":[46,45,48,39,44],"unit_034":[56,39,53,90,38],"unit_035":[42,45,46,88,44],"unit_036":[56,39,47,90,40],"unit_037":[38,45,46,42,40],"unit_038":[60,45,56,78,42],"unit_039":[32,40,40,90,35],"unit_040":[52,45,50,92,46]
    }
  },
  "unit_006": {
    "name": "Assassin", "role": "bruiser", "slot_profile": [56,34,86], "push_tempo": 92,
    "traits": ["melee","teleport_dive","backline_assassin","burst","armor_shred","fast_movespeed","assassin_dive","duelist_burst"],
    "counters": ["backline_artillery","ranged","summon_swarm"],
    "weak_to": ["lane_taunt","damage_redirect","aoe_disarm","damage_reduction_aura","on_hit_slow"],
    "matchups": {
      "unit_001":[44,73,50,77,36],"unit_002":[51,73,50,66,34],"unit_003":[72,73,64,56,34],"unit_004":[61,73,62,56,34],"unit_005":[39,73,39,74,34],"unit_006":[50,73,50,64,34],"unit_007":[59,73,64,58,34],"unit_008":[68,73,62,56,34],
      "unit_009":[63,68,36,66,34],"unit_010":[62,73,42,65,34],"unit_011":[72,73,56,56,34],"unit_012":[45,73,46,56,34],"unit_013":[34,73,38,76,34],"unit_014":[48,73,42,64,34],"unit_015":[71,73,64,56,34],"unit_016":[68,73,64,56,34],
      "unit_017":[60,73,42,68,34],"unit_018":[33,73,38,74,34],"unit_019":[72,73,66,58,34],"unit_020":[70,73,68,42,34],"unit_021":[48,73,50,62,34],"unit_022":[59,73,54,74,34],"unit_023":[40,73,36,63,32],"unit_024":[80,73,64,56,34],
      "unit_025":[56,73,54,66,34],"unit_026":[66,73,58,56,34],"unit_027":[58,73,58,56,32],"unit_028":[70,73,56,48,34],"unit_029":[42,68,44,76,30],"unit_030":[74,73,60,56,34],"unit_031":[76,73,62,56,34],"unit_032":[44,73,42,66,30],
      "unit_033":[54,73,52,74,32],"unit_034":[74,73,62,56,34],"unit_035":[72,73,62,56,34],"unit_036":[78,68,64,46,32],"unit_037":[66,73,44,60,32],"unit_038":[62,73,44,64,32],"unit_039":[76,73,62,56,32],"unit_040":[56,73,52,74,36]
    }
  },
  "unit_007": {
    "name": "Sorcerer", "role": "artillery", "slot_profile": [16,95,36], "push_tempo": 66,
    "traits": ["ranged","magic_dps","piercing","aoe_spread","burst","backline_artillery"],
    "counters": ["summon_swarm","clone_summon","aoe_disarm","swarm_scaler"],
    "weak_to": ["teleport_dive","backline_snipe","damage_redirect","damage_reduction_aura"],
    "matchups": {
      "unit_001":[57,67,52,82,28],"unit_002":[53,67,52,82,28],"unit_003":[60,61,47,37,22],"unit_004":[74,67,58,55,28],"unit_005":[56,67,60,86,28],"unit_006":[41,61,47,58,20],"unit_007":[50,67,50,38,28],"unit_008":[68,67,58,57,28],
      "unit_009":[58,62,62,62,28],"unit_010":[62,67,58,68,28],"unit_011":[68,67,60,38,28],"unit_012":[70,67,58,76,28],"unit_013":[35,67,47,93,28],"unit_014":[45,67,52,80,28],"unit_015":[51,61,47,35,22],"unit_016":[64,61,52,55,22],
      "unit_017":[57,67,56,82,28],"unit_018":[82,67,58,83,28],"unit_019":[68,67,52,36,28],"unit_020":[61,67,52,37,28],"unit_021":[46,67,52,52,24],"unit_022":[62,67,58,90,28],"unit_023":[42,67,44,74,26],"unit_024":[56,67,44,38,28],
      "unit_025":[42,61,47,85,22],"unit_026":[46,67,48,38,28],"unit_027":[58,67,58,62,24],"unit_028":[68,67,60,58,28],"unit_029":[46,62,44,76,22],"unit_030":[52,67,50,36,28],"unit_031":[50,67,50,36,28],"unit_032":[58,67,58,68,28],
      "unit_033":[62,67,56,90,28],"unit_034":[48,67,49,36,28],"unit_035":[48,67,49,36,28],"unit_036":[64,61,54,36,25],"unit_037":[40,67,46,84,24],"unit_038":[40,61,46,84,22],"unit_039":[46,67,44,37,24],"unit_040":[50,67,48,36,30]
    }
  },
  "unit_008": {
    "name": "Marshal", "role": "summoner", "slot_profile": [26,85,66], "push_tempo": 88,
    "traits": ["ranged","summon_swarm","scaling_carry","attack_buff","fast_movespeed"],
    "counters": ["single_target_dps","high_defense","slow_movespeed"],
    "weak_to": ["teleport_dive","backline_snipe","piercing","aoe_cleave","aoe_hazard","chain_bounce","crowd_control"],
    "matchups": {
      "unit_001":[52,74,60,83,36],"unit_002":[43,74,54,77,36],"unit_003":[50,74,56,55,36],"unit_004":[50,74,54,58,36],"unit_005":[51,74,54,83,36],"unit_006":[32,74,42,56,38],"unit_007":[32,52,49,57,36],"unit_008":[50,74,50,60,36],
      "unit_009":[62,69,60,60,36],"unit_010":[36,74,44,78,36],"unit_011":[46,74,54,56,36],"unit_012":[57,74,54,54,36],"unit_013":[36,74,54,89,36],"unit_014":[34,74,52,75,36],"unit_015":[51,74,49,52,40],"unit_016":[45,74,49,57,40],
      "unit_017":[37,74,49,77,36],"unit_018":[48,74,54,80,36],"unit_019":[42,74,54,55,36],"unit_020":[43,74,54,56,36],"unit_021":[40,74,48,76,36],"unit_022":[62,74,50,85,36],"unit_023":[48,74,52,82,36],"unit_024":[74,52,54,88,36],
      "unit_025":[44,74,48,76,42],"unit_026":[60,74,54,60,36],"unit_027":[44,74,48,66,46],"unit_028":[44,74,44,54,36],"unit_029":[56,74,50,84,36],"unit_030":[56,74,50,56,36],"unit_031":[46,74,48,64,36],"unit_032":[50,74,50,62,36],
      "unit_033":[53,74,52,88,36],"unit_034":[44,74,46,64,36],"unit_035":[60,74,56,64,36],"unit_036":[43,68,39,76,27],"unit_037":[52,74,52,80,44],"unit_038":[50,74,50,80,44],"unit_039":[56,74,52,60,42],"unit_040":[50,74,48,60,52]
    }
  },
  "unit_009": {
    "name": "Guardian", "role": "tank", "slot_profile": [95,20,24], "push_tempo": 34,
    "traits": ["melee","high_defense","damage_redirect","cross_lane_peel","defense_buff","low_burst_tanks"],
    "counters": ["teleport_dive","backline_snipe","burst"],
    "weak_to": ["permanent_armor_shred","aoe_hazard","rapid_strikes","duelist_burst","solo_1v1","chain_bounce","aoe_spread"],
    "matchups": {
      "unit_001":[30,40,51,39,36],"unit_002":[38,40,51,58,36],"unit_003":[39,40,44,60,36],"unit_004":[29,40,42,58,32],"unit_005":[29,40,51,38,36],"unit_006":[37,40,62,66,36],"unit_007":[42,40,43,62,32],"unit_008":[38,40,51,60,36],
      "unit_009":[50,35,50,40,36],"unit_010":[54,40,51,58,36],"unit_011":[44,40,54,60,32],"unit_012":[28,40,51,58,36],"unit_013":[29,40,40,46,36],"unit_014":[29,40,46,57,36],"unit_015":[47,40,62,62,36],"unit_016":[52,40,51,64,36],
      "unit_017":[29,40,36,60,26],"unit_018":[46,40,51,61,36],"unit_019":[40,40,36,64,32],"unit_020":[40,40,51,58,36],"unit_021":[36,40,62,68,36],"unit_022":[32,40,50,38,36],"unit_023":[30,40,54,62,36],"unit_024":[56,40,46,78,32],
      "unit_025":[36,40,62,68,36],"unit_026":[36,40,62,66,36],"unit_027":[32,40,52,64,34],"unit_028":[28,40,44,62,36],"unit_029":[32,40,50,40,36],"unit_030":[36,35,44,68,30],"unit_031":[46,40,48,86,36],"unit_032":[50,40,46,88,36],
      "unit_033":[42,40,46,38,35],"unit_034":[56,35,53,90,26],"unit_035":[38,40,48,88,36],"unit_036":[47,35,46,88,32],"unit_037":[32,40,46,42,32],"unit_038":[32,35,48,68,32],"unit_039":[30,35,38,74,26],"unit_040":[52,40,50,90,38]
    }
  },
  "unit_010": {
    "name": "Goblin", "role": "bruiser", "slot_profile": [68,25,72], "push_tempo": 82,
    "traits": ["melee","swarm_scaler","team_haste","attack_speed_buff","fast_movespeed"],
    "counters": ["summon_swarm","clone_summon","ranged"],
    "weak_to": ["aoe_disarm","aoe_slow","burst","ultra_high_defense","high_defense"],
    "matchups": {
      "unit_001":[39,71,52,71,35],"unit_002":[34,71,52,58,35],"unit_003":[54,71,63,68,35],"unit_004":[60,71,50,80,35],"unit_005":[35,71,45,56,35],"unit_006":[38,71,47,65,35],"unit_007":[38,71,50,68,35],"unit_008":[64,71,56,78,35],
      "unit_009":[46,66,52,58,35],"unit_010":[50,71,50,58,35],"unit_011":[57,71,63,67,35],"unit_012":[57,71,56,79,35],"unit_013":[30,71,47,63,35],"unit_014":[32,71,52,57,35],"unit_015":[46,71,44,80,35],"unit_016":[60,71,58,58,35],
      "unit_017":[42,71,52,58,35],"unit_018":[32,71,47,60,35],"unit_019":[48,71,63,68,35],"unit_020":[40,71,52,74,35],"unit_021":[42,71,47,66,35],"unit_022":[42,71,48,58,35],"unit_023":[38,71,48,78,35],"unit_024":[70,71,54,76,35],
      "unit_025":[40,71,44,66,35],"unit_026":[46,71,48,68,35],"unit_027":[42,71,48,76,32],"unit_028":[56,71,52,76,35],"unit_029":[42,66,44,72,29],"unit_030":[46,71,50,76,35],"unit_031":[54,71,52,80,35],"unit_032":[50,71,50,78,35],
      "unit_033":[36,71,43,72,33],"unit_034":[46,71,48,68,35],"unit_035":[54,71,52,78,35],"unit_036":[56,66,46,76,29],"unit_037":[40,71,46,58,31],"unit_038":[46,71,48,64,30],"unit_039":[58,71,57,78,34],"unit_040":[56,71,52,80,38]
    }
  },
  "unit_011": {
    "name": "Arsonist", "role": "artillery", "slot_profile": [16,94,35], "push_tempo": 65,
    "traits": ["ranged","long_range","aoe_hazard","dot_burn","zone_control","backline_artillery"],
    "counters": ["summon_swarm","clone_summon","high_defense","ultra_high_defense","shield","stealth"],
    "weak_to": ["teleport_dive","backline_snipe","fast_movespeed","damage_redirect"],
    "matchups": {
      "unit_001":[68,66,63,86,28],"unit_002":[44,66,49,80,28],"unit_003":[44,60,52,37,22],"unit_004":[61,66,57,54,28],"unit_005":[65,66,57,78,28],"unit_006":[28,60,44,56,20],"unit_007":[32,66,42,38,28],"unit_008":[54,66,58,56,28],
      "unit_009":[56,61,46,60,28],"unit_010":[43,66,49,67,28],"unit_011":[50,66,50,38,28],"unit_012":[52,66,58,58,28],"unit_013":[42,66,57,95,28],"unit_014":[29,66,49,82,28],"unit_015":[37,60,46,35,22],"unit_016":[47,60,49,54,22],
      "unit_017":[54,66,58,80,28],"unit_018":[62,66,60,81,28],"unit_019":[46,66,52,36,28],"unit_020":[48,66,56,46,28],"unit_021":[54,66,56,52,28],"unit_022":[66,66,62,89,28],"unit_023":[40,66,48,87,26],"unit_024":[64,66,46,37,28],
      "unit_025":[38,60,46,76,22],"unit_026":[38,66,46,37,28],"unit_027":[44,66,52,58,24],"unit_028":[60,66,58,56,28],"unit_029":[66,66,58,86,28],"unit_030":[44,66,50,36,28],"unit_031":[46,66,48,40,28],"unit_032":[48,66,60,68,28],
      "unit_033":[63,66,57,90,28],"unit_034":[46,66,48,36,28],"unit_035":[46,66,48,36,28],"unit_036":[60,60,52,36,24],"unit_037":[34,66,42,82,22],"unit_038":[36,60,44,82,22],"unit_039":[52,66,50,36,26],"unit_040":[50,66,48,36,30]
    }
  },
  "unit_012": {
    "name": "Sprite", "role": "summoner", "slot_profile": [12,92,48], "push_tempo": 76,
    "traits": ["ranged","long_range","clone_summon","on_hit_slow","homing","slow_movespeed"],
    "counters": ["melee","rapid_strikes","high_defense","single_target_dps"],
    "weak_to": ["aoe_cleave","piercing","chain_bounce","backline_snipe","teleport_dive","aoe_hazard","stealth"],
    "matchups": {
      "unit_001":[62,64,63,85,62],"unit_002":[42,64,46,88,62],"unit_003":[44,58,46,74,42],"unit_004":[45,64,58,72,52],"unit_005":[62,64,55,85,62],"unit_006":[55,58,54,56,40],"unit_007":[30,64,46,76,52],"unit_008":[43,64,58,54,52],
      "unit_009":[72,59,63,58,62],"unit_010":[43,64,48,79,62],"unit_011":[48,64,58,58,52],"unit_012":[50,64,50,47,52],"unit_013":[42,64,46,91,54],"unit_014":[56,64,63,86,62],"unit_015":[36,58,46,74,42],"unit_016":[47,58,58,68,42],
      "unit_017":[40,64,52,86,62],"unit_018":[71,64,58,88,62],"unit_019":[34,64,46,74,52],"unit_020":[38,64,42,75,52],"unit_021":[36,58,44,82,52],"unit_022":[65,64,56,87,62],"unit_023":[46,64,46,78,48],"unit_024":[72,64,54,88,52],
      "unit_025":[64,64,58,82,62],"unit_026":[58,64,56,74,62],"unit_027":[56,64,52,70,52],"unit_028":[56,64,52,68,62],"unit_029":[60,64,50,85,62],"unit_030":[60,64,54,74,56],"unit_031":[38,58,45,64,62],"unit_032":[54,64,52,62,62],
      "unit_033":[54,64,52,88,60],"unit_034":[44,64,46,64,62],"unit_035":[62,64,56,66,62],"unit_036":[50,58,46,76,44],"unit_037":[60,64,56,82,56],"unit_038":[60,64,56,82,56],"unit_039":[54,64,52,68,54],"unit_040":[50,64,48,64,62]
    }
  },
  "unit_013": {
    "name": "Castellan", "role": "tank", "slot_profile": [98,24,36], "push_tempo": 38,
    "traits": ["melee","ultra_high_defense","damage_reduction_aura","armor_aura","passive_aura","slow_movespeed","low_burst_tanks"],
    "counters": ["burst","aoe_spread","backline_snipe","teleport_dive","rapid_strikes"],
    "weak_to": ["permanent_armor_shred","aoe_hazard","aoe_slow","aoe_disarm"],
    "matchups": {
      "unit_001":[56,48,51,44,52],"unit_002":[62,48,51,76,52],"unit_003":[70,42,56,79,52],"unit_004":[60,48,51,93,52],"unit_005":[53,48,51,44,52],"unit_006":[66,42,56,76,52],"unit_007":[65,48,62,93,52],"unit_008":[64,48,51,89,52],
      "unit_009":[71,43,51,46,52],"unit_010":[70,48,51,63,52],"unit_011":[58,48,45,95,52],"unit_012":[58,48,54,91,52],"unit_013":[50,48,50,52,52],"unit_014":[70,48,56,76,52],"unit_015":[72,42,56,96,52],"unit_016":[67,42,51,89,52],
      "unit_017":[34,48,45,65,44],"unit_018":[63,48,64,66,52],"unit_019":[66,48,51,86,52],"unit_020":[40,48,42,78,52],"unit_021":[62,48,56,84,52],"unit_022":[60,48,51,43,52],"unit_023":[54,48,42,72,46],"unit_024":[62,48,46,94,52],
      "unit_025":[68,48,62,84,52],"unit_026":[62,48,60,92,52],"unit_027":[62,48,58,90,52],"unit_028":[38,48,46,92,52],"unit_029":[54,48,50,44,52],"unit_030":[38,43,44,95,46],"unit_031":[38,42,45,90,52],"unit_032":[66,48,51,88,52],
      "unit_033":[48,48,49,40,52],"unit_034":[56,42,53,90,44],"unit_035":[46,48,46,92,46],"unit_036":[42,43,44,90,40],"unit_037":[40,48,48,46,48],"unit_038":[62,48,60,80,48],"unit_039":[32,43,40,92,42],"unit_040":[52,48,50,96,54]
    }
  },
  "unit_014": {
    "name": "Monk", "role": "bruiser", "slot_profile": [76,22,88], "push_tempo": 78,
    "traits": ["melee","rapid_strikes","channeled_burst","high_physical_dps","fast_movespeed","duelist_burst"],
    "counters": ["summon_swarm","shield","ranged","damage_redirect"],
    "weak_to": ["aoe_disarm","ultra_high_defense","damage_reduction_aura","on_hit_slow","aoe_slow"],
    "matchups": {
      "unit_001":[46,78,52,70,35],"unit_002":[53,78,46,57,35],"unit_003":[60,78,57,79,35],"unit_004":[67,78,57,87,35],"unit_005":[44,78,46,56,35],"unit_006":[52,78,52,64,35],"unit_007":[55,78,52,80,35],"unit_008":[66,78,57,75,35],
      "unit_009":[71,73,52,57,35],"unit_010":[68,78,46,57,35],"unit_011":[71,78,57,82,35],"unit_012":[44,78,44,86,35],"unit_013":[30,78,39,76,35],"unit_014":[50,78,50,56,35],"unit_015":[62,78,57,80,35],"unit_016":[74,78,52,58,35],
      "unit_017":[58,78,46,68,35],"unit_018":[40,78,39,59,35],"unit_019":[71,78,57,79,35],"unit_020":[39,78,44,74,35],"unit_021":[55,78,52,62,35],"unit_022":[57,78,46,63,35],"unit_023":[42,78,46,62,35],"unit_024":[75,78,54,73,35],
      "unit_025":[56,78,52,62,35],"unit_026":[58,78,52,77,35],"unit_027":[60,78,54,82,35],"unit_028":[62,78,44,82,35],"unit_029":[32,73,38,74,26],"unit_030":[52,78,50,80,35],"unit_031":[54,78,52,80,35],"unit_032":[64,78,51,78,35],
      "unit_033":[34,78,40,72,30],"unit_034":[42,78,46,82,35],"unit_035":[56,78,53,80,35],"unit_036":[58,72,46,80,29],"unit_037":[38,78,44,58,30],"unit_038":[60,78,54,62,31],"unit_039":[62,78,57,80,34],"unit_040":[56,78,52,82,38]
    }
  },
  "unit_015": {
    "name": "Marksman", "role": "artillery", "slot_profile": [12,97,38], "push_tempo": 73,
    "traits": ["ranged","sniper_range","guaranteed_crit","lane_wide_volley","burst","backline_artillery","single_target_dps","armor_ignore"],
    "counters": ["clone_summon","backline_artillery","ranged","swarm_scaler"],
    "weak_to": ["teleport_dive","damage_reduction_aura","damage_redirect","summon_swarm","stealth"],
    "matchups": {
      "unit_001":[49,62,49,92,27],"unit_002":[48,62,52,82,27],"unit_003":[56,56,58,34,18],"unit_004":[47,62,46,63,27],"unit_005":[44,62,52,88,27],"unit_006":[29,56,43,56,18],"unit_007":[49,62,58,35,27],"unit_008":[49,62,46,52,27],
      "unit_009":[53,57,46,62,27],"unit_010":[54,62,58,80,27],"unit_011":[63,62,58,35,27],"unit_012":[64,62,58,74,27],"unit_013":[28,62,41,96,27],"unit_014":[38,62,52,80,27],"unit_015":[50,56,50,32,18],"unit_016":[59,56,48,64,18],
      "unit_017":[54,62,52,94,27],"unit_018":[62,62,52,84,27],"unit_019":[61,62,58,33,27],"unit_020":[60,62,58,34,27],"unit_021":[33,56,43,52,22],"unit_022":[61,62,48,91,27],"unit_023":[32,62,44,84,22],"unit_024":[74,62,64,35,27],
      "unit_025":[38,56,43,86,18],"unit_026":[56,62,48,36,27],"unit_027":[64,62,62,64,24],"unit_028":[64,62,56,74,28],"unit_029":[46,57,44,92,21],"unit_030":[58,62,60,33,27],"unit_031":[68,62,56,36,27],"unit_032":[36,56,40,68,27],
      "unit_033":[58,62,55,90,25],"unit_034":[66,62,58,36,27],"unit_035":[54,62,52,36,27],"unit_036":[74,56,54,36,25],"unit_037":[64,62,56,84,22],"unit_038":[60,56,54,84,22],"unit_039":[68,62,60,36,25],"unit_040":[50,62,48,36,29]
    }
  },
  "unit_016": {
    "name": "Falconer", "role": "summoner", "slot_profile": [22,88,44], "push_tempo": 79,
    "traits": ["ranged","airborne_summon","backline_harass","breach_rusher","slow","fast_movespeed","attack_speed_slow"],
    "counters": ["backline_artillery","ranged","slow_movespeed"],
    "weak_to": ["teleport_dive","aoe_cleave","piercing","rapid_strikes","damage_redirect"],
    "matchups": {
      "unit_001":[46,72,54,78,35],"unit_002":[48,72,54,60,33],"unit_003":[52,66,65,66,28],"unit_004":[48,72,54,68,34],"unit_005":[40,72,54,83,35],"unit_006":[32,66,49,56,26],"unit_007":[36,72,57,55,28],"unit_008":[55,72,60,57,34],
      "unit_009":[48,67,46,64,36],"unit_010":[40,72,54,58,33],"unit_011":[53,72,62,54,29],"unit_012":[53,72,54,68,34],"unit_013":[33,72,54,89,35],"unit_014":[26,72,49,58,31],"unit_015":[41,66,56,64,27],"unit_016":[50,66,50,54,31],
      "unit_017":[39,72,49,60,32],"unit_018":[60,72,54,80,34],"unit_019":[48,72,62,63,28],"unit_020":[49,72,62,54,29],"unit_021":[37,66,49,62,31],"unit_022":[58,72,58,82,35],"unit_023":[36,72,42,72,30],"unit_024":[72,72,64,82,28],
      "unit_025":[36,66,49,62,26],"unit_026":[48,72,54,60,31],"unit_027":[36,72,42,68,28],"unit_028":[48,72,52,58,31],"unit_029":[48,67,44,80,35],"unit_030":[64,72,62,64,30],"unit_031":[50,72,46,64,26],"unit_032":[44,66,48,62,30],
      "unit_033":[54,72,52,85,34],"unit_034":[44,72,46,64,30],"unit_035":[54,72,54,64,28],"unit_036":[58,66,50,74,26],"unit_037":[54,72,54,78,32],"unit_038":[54,66,54,76,34],"unit_039":[64,72,58,64,32],"unit_040":[50,72,48,64,36]
    }
  },
  "unit_017": {
    "name": "Ironbreaker", "role": "bruiser", "slot_profile": [82,22,82], "push_tempo": 68,
    "traits": ["melee","aoe_cleave","permanent_armor_shred","anti_tank","sustained_dps"],
    "counters": ["ultra_high_defense","high_defense","summon_swarm","damage_reduction_aura","shield","damage_redirect"],
    "weak_to": ["burst","backline_snipe","on_hit_slow","aoe_slow","aoe_disarm"],
    "matchups": {
      "unit_001":[72,70,58,72,38],"unit_002":[40,70,46,69,38],"unit_003":[52,70,46,92,38],"unit_004":[67,70,63,92,38],"unit_005":[82,70,63,58,38],"unit_006":[40,70,41,68,38],"unit_007":[43,70,41,82,38],"unit_008":[63,70,58,77,38],
      "unit_009":[71,65,58,60,38],"unit_010":[58,70,52,58,38],"unit_011":[46,70,46,80,38],"unit_012":[60,70,52,86,38],"unit_013":[66,70,46,65,38],"unit_014":[42,70,46,68,38],"unit_015":[46,70,36,94,38],"unit_016":[61,70,52,60,38],
      "unit_017":[50,70,50,66,38],"unit_018":[39,70,41,58,38],"unit_019":[62,70,52,72,38],"unit_020":[36,70,41,79,38],"unit_021":[64,70,58,64,38],"unit_022":[72,70,56,64,38],"unit_023":[42,70,46,62,38],"unit_024":[76,70,58,82,38],
      "unit_025":[56,70,54,62,38],"unit_026":[58,70,54,78,38],"unit_027":[60,70,54,84,38],"unit_028":[58,70,58,84,38],"unit_029":[58,70,52,66,38],"unit_030":[52,70,50,80,38],"unit_031":[50,70,50,80,38],"unit_032":[62,70,60,78,38],
      "unit_033":[61,70,57,70,38],"unit_034":[44,70,47,82,38],"unit_035":[58,70,54,80,38],"unit_036":[56,65,45,82,31],"unit_037":[44,70,46,58,36],"unit_038":[60,70,54,64,36],"unit_039":[56,70,52,82,36],"unit_040":[56,70,52,84,40]
    }
  },
  "unit_018": {
    "name": "Woodtreant", "role": "bruiser", "slot_profile": [90,20,76], "push_tempo": 56,
    "traits": ["melee","aoe_cleave","aoe_disarm","crowd_control","slow_movespeed"],
    "counters": ["melee","rapid_strikes","teleport_dive","swarm_scaler"],
    "weak_to": ["burst","magic_dps","backline_snipe","on_hit_slow","aoe_slow","summon_swarm"],
    "matchups": {
      "unit_001":[37,59,51,73,59],"unit_002":[62,59,56,60,59],"unit_003":[44,59,46,83,59],"unit_004":[36,59,46,86,59],"unit_005":[48,59,51,59,59],"unit_006":[67,59,56,74,59],"unit_007":[18,59,41,83,59],"unit_008":[52,59,51,80,59],
      "unit_009":[54,54,51,61,59],"unit_010":[68,59,56,60,59],"unit_011":[38,59,46,81,59],"unit_012":[29,59,46,88,59],"unit_013":[37,59,46,66,59],"unit_014":[60,59,56,59,59],"unit_015":[38,59,41,84,59],"unit_016":[40,59,51,80,59],
      "unit_017":[61,59,56,58,59],"unit_018":[50,59,50,49,59],"unit_019":[28,59,41,80,59],"unit_020":[26,59,41,78,59],"unit_021":[64,59,56,64,59],"unit_022":[36,59,44,66,59],"unit_023":[58,59,54,62,59],"unit_024":[74,59,54,84,59],
      "unit_025":[64,59,56,64,59],"unit_026":[38,59,46,80,59],"unit_027":[40,59,44,84,54],"unit_028":[62,59,58,86,59],"unit_029":[46,59,48,58,59],"unit_030":[40,54,46,82,51],"unit_031":[40,59,44,82,54],"unit_032":[64,59,60,80,59],
      "unit_033":[46,59,48,58,59],"unit_034":[58,59,54,82,59],"unit_035":[48,59,50,82,59],"unit_036":[52,54,46,82,49],"unit_037":[58,59,54,58,54],"unit_038":[56,59,54,64,55],"unit_039":[48,59,46,84,44],"unit_040":[56,59,52,84,62]
    }
  },
  "unit_019": {
    "name": "Evoker", "role": "artillery", "slot_profile": [14,95,36], "push_tempo": 69,
    "traits": ["ranged","magic_dps","chain_bounce","backline_artillery"],
    "counters": ["summon_swarm","clone_summon","damage_redirect","swarm_scaler"],
    "weak_to": ["teleport_dive","backline_snipe","damage_reduction_aura","burst"],
    "matchups": {
      "unit_001":[49,65,52,87,28],"unit_002":[40,65,47,81,28],"unit_003":[47,59,47,35,22],"unit_004":[68,65,58,53,28],"unit_005":[45,65,52,85,28],"unit_006":[28,59,42,58,20],"unit_007":[32,65,42,36,28],"unit_008":[58,65,58,55,28],
      "unit_009":[60,60,62,64,28],"unit_010":[52,65,58,68,28],"unit_011":[54,65,52,36,28],"unit_012":[66,65,58,74,28],"unit_013":[34,65,40,86,28],"unit_014":[29,65,47,79,28],"unit_015":[39,59,36,33,22],"unit_016":[52,59,47,63,22],
      "unit_017":[38,65,47,82,28],"unit_018":[72,65,58,80,28],"unit_019":[50,65,50,36,28],"unit_020":[45,65,47,37,28],"unit_021":[40,65,48,50,24],"unit_022":[60,65,56,87,28],"unit_023":[38,65,44,72,26],"unit_024":[74,65,58,37,28],
      "unit_025":[46,59,52,82,26],"unit_026":[48,65,48,37,28],"unit_027":[44,65,52,64,24],"unit_028":[62,65,60,56,28],"unit_029":[46,65,44,82,24],"unit_030":[54,65,52,36,28],"unit_031":[52,65,50,36,28],"unit_032":[52,65,58,68,28],
      "unit_033":[58,65,54,88,28],"unit_034":[50,65,50,26,28],"unit_035":[48,65,48,36,28],"unit_036":[62,59,53,36,24],"unit_037":[38,65,48,82,24],"unit_038":[46,59,48,82,24],"unit_039":[54,65,52,37,26],"unit_040":[50,65,48,36,30]
    }
  },
  "unit_020": {
    "name": "Frostweaver", "role": "artillery", "slot_profile": [12,96,26], "push_tempo": 64,
    "traits": ["ranged","ultra_long_range","aoe_slow","attack_speed_slow","magic_aoe","high_ad","backline_artillery"],
    "counters": ["melee","rapid_strikes","swarm_scaler","slow_movespeed"],
    "weak_to": ["teleport_dive","backline_snipe","damage_reduction_aura","stealth"],
    "matchups": {
      "unit_001":[60,62,58,74,28],"unit_002":[62,62,58,75,28],"unit_003":[51,56,47,36,22],"unit_004":[60,62,58,54,28],"unit_005":[56,62,58,72,28],"unit_006":[30,56,42,42,20],"unit_007":[39,62,47,37,28],"unit_008":[57,62,58,56,28],
      "unit_009":[60,57,58,58,28],"unit_010":[60,62,58,74,28],"unit_011":[52,62,52,46,28],"unit_012":[62,62,58,75,28],"unit_013":[60,62,58,78,28],"unit_014":[61,62,58,74,28],"unit_015":[40,56,47,34,22],"unit_016":[51,56,47,54,22],
      "unit_017":[64,62,58,79,28],"unit_018":[74,62,58,78,28],"unit_019":[55,62,52,37,28],"unit_020":[50,62,50,36,28],"unit_021":[48,62,52,38,24],"unit_022":[64,62,58,86,28],"unit_023":[40,62,46,72,26],"unit_024":[68,62,56,37,28],
      "unit_025":[38,56,46,80,22],"unit_026":[46,62,48,37,28],"unit_027":[56,62,56,62,24],"unit_028":[58,62,58,56,28],"unit_029":[46,62,44,76,24],"unit_030":[52,62,52,36,28],"unit_031":[46,56,48,36,28],"unit_032":[48,56,56,68,28],
      "unit_033":[60,62,55,86,28],"unit_034":[48,62,48,36,28],"unit_035":[48,62,48,36,28],"unit_036":[64,56,55,36,24],"unit_037":[42,62,50,80,24],"unit_038":[46,56,48,80,24],"unit_039":[54,62,52,37,26],"unit_040":[50,62,48,36,30]
    }
  }
};

// Universal Global & CommonJS Export (Node, Browser, WebWorker)
if (typeof globalThis !== 'undefined') {
  globalThis.ai_data_001_020 = ai_data_001_020;
}
if (typeof window !== 'undefined') {
  window.ai_data_001_020 = ai_data_001_020;
}
if (typeof self !== 'undefined') {
  self.ai_data_001_020 = ai_data_001_020;
}
if (typeof module === 'object' && module.exports) {
  module.exports = ai_data_001_020;
}