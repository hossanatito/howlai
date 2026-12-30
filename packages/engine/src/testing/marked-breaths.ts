/**
 * Where people breathe and where they say an s, a ch or the like, marked by eye in spectrograms of
 * VocalSet: Wilkins, Seetharaman, Wahl and Pardo, CC BY 4.0, doi 10.5281/zenodo.1442513. Not every one
 * is marked. All are pairs of hops, from where each begins up to where it is over.
 */
export interface Marks {
  readonly breaths: readonly number[];
  readonly consonants: readonly number[];
}

/** By the name of the recording. */
export const marked: Readonly<Partial<Record<string, Marks>>> = {
  "f2_caro_straight.wav": {
    breaths: [1730, 1806, 2613, 2643, 3516, 3578, 4418, 4448, 5228, 5303, 7096, 7153],
    consonants: [],
  },
  "f2_dona_straight.wav": { breaths: [], consonants: [918, 954] },
  "f2_row_spoken.wav": {
    breaths: [],
    consonants: [644, 701, 1149, 1178, 1239, 1265, 2293, 2348, 2600, 2626],
  },
  "f2_row_straight.wav": { breaths: [], consonants: [1127, 1164] },
  "f3_row_spoken.wav": { breaths: [], consonants: [722, 747, 926, 964] },
  "f4_caro_straight.wav": {
    breaths: [1013, 1055, 2013, 2070, 3926, 4048, 5924, 5989],
    consonants: [2083, 2118, 6011, 6042],
  },
  "f4_dona_straight.wav": { breaths: [1882, 1981], consonants: [] },
  "f4_row_spoken.wav": { breaths: [], consonants: [827, 855] },
  "f4_row_straight.wav": { breaths: [974, 1040], consonants: [] },
  "f5_caro_straight.wav": {
    breaths: [4437, 4463, 4496, 4541],
    consonants: [2388, 2419, 3779, 3808, 6987, 7013, 8546, 8575],
  },
  "f5_dona_straight.wav": {
    breaths: [3387, 3414],
    consonants: [1493, 1517, 1865, 1893, 4003, 4029],
  },
  "f5_row_spoken.wav": { breaths: [], consonants: [1288, 1326, 2647, 2684] },
  "f5_row_straight.wav": { breaths: [], consonants: [1347, 1378] },
  "f6_caro_straight.wav": {
    breaths: [2136, 2189, 3208, 3258, 4322, 4390, 5442, 5499, 6469, 6528],
    consonants: [2210, 2260, 2492, 2523, 6552, 6588, 6821, 6851, 8112, 8144],
  },
  "f6_dona_straight.wav": { breaths: [1826, 1916], consonants: [] },
  "f6_row_straight.wav": { breaths: [1112, 1149], consonants: [1889, 1914] },
  "f7_caro_straight.wav": {
    breaths: [954, 1015, 1930, 1988, 2864, 2912, 3806, 3896, 4709, 4785, 5637, 5710, 6958, 6991],
    consonants: [80, 105, 2016, 2054, 3271, 3296, 5727, 5759, 7005, 7029],
  },
  "f7_dona_straight.wav": {
    breaths: [1034, 1091, 2016, 2115, 3145, 3208],
    consonants: [1437, 1463],
  },
  "f7_row_spoken.wav": { breaths: [840, 888], consonants: [439, 478, 677, 712] },
  "f7_row_straight.wav": { breaths: [1204, 1289], consonants: [643, 677] },
  "f8_row_spoken.wav": { breaths: [1707, 1748], consonants: [1342, 1367] },
  "f9_caro_straight.wav": {
    breaths: [2948, 2984],
    consonants: [24, 53, 1548, 1596, 3076, 3100, 3774, 3798, 5670, 5695],
  },
  "f9_dona_straight.wav": { breaths: [1907, 1959], consonants: [2957, 2993, 3459, 3483] },
  "f9_row_spoken.wav": { breaths: [1170, 1225], consonants: [603, 632, 941, 982, 1936, 1970] },
  "f9_row_straight.wav": { breaths: [], consonants: [886, 910] },
  "female1_f1_caro_straight.wav": {
    breaths: [1549, 1588, 3166, 3228, 4684, 4748],
    consonants: [853, 877, 1603, 1636, 1657, 1699, 2664, 2688, 4799, 4834, 5941, 5966],
  },
  "female1_f1_caro_vibrato.wav": {
    breaths: [1654, 1716, 3282, 3382, 4898, 4922],
    consonants: [1745, 1798, 2795, 2827, 5023, 5076, 6266, 6296],
  },
  "female1_f1_dona_straight.wav": {
    breaths: [1817, 1854],
    consonants: [968, 993, 996, 1020, 1343, 1369, 1619, 1647, 3450, 3481],
  },
  "female1_f1_dona_vibrato.wav": {
    breaths: [2010, 2090],
    consonants: [1449, 1479, 3059, 3130, 3635, 3675],
  },
  "female1_f1_row_straight.wav": { breaths: [], consonants: [668, 707, 1060, 1085] },
  "female1_f1_row_vibrato.wav": { breaths: [1297, 1345], consonants: [] },
  "female3_f3_caro_straight.wav": { breaths: [1756, 1858], consonants: [] },
  "female3_f3_caro_vibrato.wav": {
    breaths: [906, 939, 1685, 1722, 2471, 2515, 3376, 3438, 4225, 4265, 5035, 5081],
    consonants: [1731, 1768, 2912, 2937, 5092, 5127, 6349, 6380],
  },
  "female3_f3_dona_straight.wav": { breaths: [510, 623, 2379, 2482], consonants: [] },
  "female3_f3_dona_vibrato.wav": { breaths: [1868, 1959], consonants: [] },
  "female3_f3_long_straight_a.wav": { breaths: [17, 47, 1366, 1431], consonants: [] },
  "female3_f3_row_straight.wav": { breaths: [1334, 1367], consonants: [1050, 1075] },
  "female3_f3_row_vibrato.wav": { breaths: [1249, 1279], consonants: [659, 699, 979, 1003] },
  "female3_f3_scales_c_slow_forte_a.wav": { breaths: [0, 27], consonants: [] },
  "female3_f3_scales_f_slow_forte_a.wav": { breaths: [0, 42], consonants: [] },
  "female3_f3_scales_straight_a.wav": { breaths: [0, 30], consonants: [] },
  "female8_f8_caro_straight.wav": {
    breaths: [959, 984, 1875, 1932, 2757, 2782, 3759, 3841, 4736, 4763, 5667, 5746],
    consonants: [1948, 1984, 3215, 3247, 5759, 5785, 7080, 7109],
  },
  "female8_f8_caro_vibrato.wav": {
    breaths: [1876, 1935, 2791, 2831, 3742, 3807, 4716, 4763, 5630, 5687],
    consonants: [3197, 3229, 5696, 5727, 7010, 7034],
  },
  "female8_f8_dona_straight.wav": { breaths: [2085, 2187], consonants: [] },
  "female8_f8_dona_vibrato.wav": { breaths: [2077, 2179], consonants: [1830, 1859] },
  "female8_f8_long_straight_a.wav": { breaths: [1893, 1983], consonants: [] },
  "female8_f8_row_straight.wav": { breaths: [0, 52, 1862, 1932], consonants: [] },
  "female8_f8_row_vibrato.wav": { breaths: [1794, 1849], consonants: [] },
  "female8_f8_scales_f_slow_forte_a.wav": { breaths: [0, 77], consonants: [] },
  "m10_caro_straight.wav": {
    breaths: [1562, 1596, 3122, 3193, 4701, 4767],
    consonants: [1610, 1635],
  },
  "m10_row_spoken.wav": { breaths: [], consonants: [811, 835] },
  "m11_caro_straight.wav": {
    breaths: [2667, 2695, 3745, 3778],
    consonants: [1865, 1911, 3081, 3109],
  },
  "m11_dona_straight.wav": { breaths: [2018, 2045, 2065, 2104], consonants: [3894, 3918] },
  "m11_row_spoken.wav": { breaths: [], consonants: [2553, 2607] },
  "m11_row_straight.wav": { breaths: [], consonants: [1133, 1161] },
  "m1_row_spoken.wav": { breaths: [1328, 1387], consonants: [1051, 1095] },
  "m2_row_spoken.wav": { breaths: [342, 373], consonants: [592, 625] },
  "m3_caro_straight.wav": {
    breaths: [831, 883, 1773, 1805, 2685, 2717, 3743, 3827, 4792, 4848, 5746, 5809],
    consonants: [1813, 1862, 3121, 3151, 5816, 5855, 7250, 7275],
  },
  "m3_dona_straight.wav": { breaths: [2026, 2109, 3068, 3102], consonants: [] },
  "m3_row_spoken.wav": {
    breaths: [],
    consonants: [460, 486, 737, 780, 1544, 1575, 1594, 1625, 1789, 1822],
  },
  "m3_row_straight.wav": { breaths: [1284, 1335], consonants: [1009, 1033] },
  "m4_caro_straight.wav": {
    breaths: [3091, 3187, 4771, 4803],
    consonants: [1610, 1635, 4811, 4844, 5900, 5924],
  },
  "m4_dona_straight.wav": { breaths: [1544, 1616], consonants: [] },
  "m5_caro_straight.wav": {
    breaths: [2020, 2098, 2932, 2979, 5217, 5251, 6161, 6214],
    consonants: [2108, 2155, 3375, 3404, 6244, 6315, 6550, 6575, 7822, 7849, 8402, 8427],
  },
  "m5_dona_straight.wav": { breaths: [1706, 1781], consonants: [925, 949, 1200, 1229, 2658, 2706] },
  "m5_row_spoken.wav": { breaths: [], consonants: [499, 530, 1825, 1865] },
  "m5_row_straight.wav": { breaths: [], consonants: [835, 871] },
  "m6_row_spoken.wav": { breaths: [], consonants: [924, 956, 1198, 1230] },
  "m7_caro_straight.wav": {
    breaths: [1816, 1888, 3854, 3928, 5769, 5867],
    consonants: [1905, 1936, 5875, 5914, 7433, 7460],
  },
  "m7_dona_straight.wav": { breaths: [2142, 2182], consonants: [3256, 3283] },
  "m7_row_spoken.wav": { breaths: [], consonants: [910, 943] },
  "m7_row_straight.wav": { breaths: [1231, 1279], consonants: [] },
  "m8_caro_straight.wav": {
    breaths: [2095, 2147, 4214, 4288, 6301, 6375],
    consonants: [2154, 2187, 6379, 6407],
  },
  "m8_dona_straight.wav": {
    breaths: [4441, 4466],
    consonants: [1158, 1190, 3348, 3377, 3909, 3938],
  },
  "m8_row_spoken.wav": { breaths: [], consonants: [401, 429] },
  "m9_caro_straight.wav": {
    breaths: [2075, 2109, 3220, 3249, 4374, 4423, 5516, 5558, 6569, 6630],
    consonants: [6639, 6673],
  },
  "m9_dona_straight.wav": { breaths: [1874, 1992], consonants: [3131, 3156] },
  "m9_row_straight.wav": { breaths: [1277, 1301, 1310, 1353], consonants: [] },
  "male1_m1_caro_straight.wav": {
    breaths: [3223, 3272, 4187, 4220, 5185, 5218, 6168, 6232, 7135, 7179],
    consonants: [245, 277, 3294, 3336, 4642, 4667, 7233, 7273],
  },
  "male1_m1_caro_vibrato.wav": {
    breaths: [4818, 4886, 5807, 5854],
    consonants: [112, 140, 3243, 3269, 5874, 5916, 7286, 7311],
  },
  "male1_m1_dona_straight.wav": { breaths: [2088, 2213], consonants: [] },
  "male1_m1_dona_vibrato.wav": { breaths: [], consonants: [3257, 3285] },
  "male1_m1_row_straight.wav": { breaths: [1451, 1498], consonants: [1158, 1185] },
  "male1_m1_row_vibrato.wav": { breaths: [1458, 1496], consonants: [1160, 1195] },
  "male2_m2_caro_straight.wav": {
    breaths: [3111, 3165, 3973, 4041],
    consonants: [1625, 1657, 4856, 4890, 5977, 6001],
  },
  "male2_m2_caro_vibrato.wav": {
    breaths: [3150, 3210, 4779, 4843],
    consonants: [4864, 4890, 5994, 6029],
  },
  "male2_m2_dona_straight.wav": { breaths: [2098, 2155, 2180, 2205], consonants: [] },
  "male2_m2_row_straight.wav": { breaths: [1701, 1763], consonants: [] },
  "male6_m6_caro_straight.wav": {
    breaths: [1954, 2018, 3799, 3911, 5720, 5802],
    consonants: [2042, 2082, 3234, 3266, 5808, 5862, 7182, 7210],
  },
  "male6_m6_caro_vibrato.wav": {
    breaths: [2060, 2113, 4031, 4131, 6052, 6101],
    consonants: [2122, 2174, 3454, 3485, 4169, 4201, 6130, 6160, 6613, 6641],
  },
  "male6_m6_dona_straight.wav": { breaths: [1568, 1672], consonants: [2868, 2892] },
  "male6_m6_dona_vibrato.wav": { breaths: [1810, 1900], consonants: [1305, 1330] },
  "male6_m6_long_straight_a.wav": { breaths: [1833, 1868], consonants: [] },
  "male6_m6_row_straight.wav": { breaths: [1586, 1650], consonants: [1239, 1278] },
  "male6_m6_row_vibrato.wav": { breaths: [1743, 1798], consonants: [] },
  "male6_m6_scales_c_slow_forte_a.wav": { breaths: [3729, 3760], consonants: [] },
  "row_straight.wav": { breaths: [509, 566], consonants: [1628, 1664, 2747, 2775] },
};
