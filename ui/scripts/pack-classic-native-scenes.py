"""Bake native Classic raid terrain and roofless rooms into 2048px replay assets."""

import argparse
import base64
from functools import lru_cache
import importlib.util
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image


WMO_BAKER = importlib.util.spec_from_file_location(
    "wmo_baker", Path(__file__).with_name("pack-wmo-boss-rooms.py")
)
WMO = importlib.util.module_from_spec(WMO_BAKER)
WMO_BAKER.loader.exec_module(WMO)

SIZE = 2048
CHUNK = 100 / 3
CELL = CHUNK / 8

# East and north bounds cover the actor positions in the December 3.80.2 log,
# with space around those positions to show the encounter surroundings.
ULDUAR = {
    744: (-96, 145, 180, 450),
    745: (-424, 536, -267, 627),
    746: (74, 542, 275, 679),
    747: (-96, 783, 106, 950),
}

# Native room group IDs and the lower, traversable deck in each group. Keeping
# balconies and roofs above these intervals would make the replay floor sampler
# snap to the high geometry even when players are inside a room underneath.
MOGUSHAN = {
    471: (
        (-1562.5, 3735.8, -875, 4194.2),
        {0: (480, 512), 3: (461, 490), 8: (449, 495), 12: (488, 520), 13: (464, 502)},
    ),
    472: (
        (-1677.5, 4088.3, -1245, 4376.7),
        {1: (460, 481), 2: (415, 465), 4: (443, 473), 5: (383, 432), 11: (420, 477)},
    ),
    473: (
        (-2065, 3780, -1315, 4280),
        {5: (383, 432), 6: (359, 391), 7: (352, 410), 9: (348, 396), 10: (369, 407)},
    ),
}

# UiMapAssignment ties these four floors to WMO placement 7099539. The real
# 5.5.0 challenge log crosses the shared central vault and both levels of the
# entry room. Keep the lower approach visible on 478 and the 108-yard deck
# under the 132-yard balcony in 477.
SCHOLOMANCE_ROOMS = {
    476: (587919, 7099539, (-170.5010, 134.6650, 79.5010, 301.3330), {
        32766: (116, 131), 32770: (112, 132),
        32776: (131, 145), 33710: (125, 143), 33715: (131, 145),
    }),
    477: (587919, 7099539, (-315.0002, 43.6661, 130.0002, 340.3330), {
        32767: (112, 129), 32772: (72, 135), 32773: (112, 128), 32778: (86, 115),
        33709: (112, 127), 33710: (107, 125),
        33711: (112, 125), 33712: (112, 125), 33713: (107, 126), 33714: (112, 132),
        33715: (131, 145), 33716: (100, 133), 33717: (105, 126),
    }),
    478: (587919, 7099539, (-188.75, -87.5, 73.75, 87.5), {
        32779: (73, 88), 32780: (82, 93), 32781: (82, 94), 32782: (82, 93),
        32785: (70, 83),
    }),
    479: (587919, 7099539, (-188.75, -87.5, 73.75, 87.5), {
        32779: (73, 79), 32783: (71, 82), 32784: (68, 82), 32785: (70, 82),
    }),
}

# Client UiMapAssignment rectangles and the height slices of their native rooms.
# Thunder's indoor floors share a WMO placement (8274428). Their assigned MOGP
# IDs identify each room even where the world-space rectangles overlap.
FEAR = {
    474: ((-700, -2433.3335, 0, -1966.6667), {
        2: (417, 457), 3: (418, 449), 4: (418, 459), 5: (418, 446),
        6: (418, 449), 7: (401, 452), 8: (418, 446), 9: (418, 446),
        10: (418, 446), 11: (400, 457), 22: (421, 447),
    }),
    475: ((-1430.010, -2730.0015, 9.9944, -1769.9985), {
        **{group: (569, 599) for group in range(12, 21)},
        21: (536, 607), 23: (693, 699), 24: (498, 553),
        25: (555, 710), 26: (554, 709), 28: (498, 597),
        29: (577, 670), 30: (551, 602), 31: (563, 704),
    }),
}

THUNDER = {
    508: ((-7027.5, 5256.6665, -5742.5, 6113.3335), {
        30: (106, 166), 38: (105, 175), 40: (85, 166),
        42: (118, 166), 43: (112, 157), 44: (112, 157),
        45: (112, 165), 46: (112, 165), 47: (103, 168), 48: (75, 158),
    }),
    509: ((-6175.0049, 5213.3301, -4624.9951, 6246.6699), {
        32: (169, 204), 33: (169, 204), 36: (104, 170), 41: (118, 169),
        42: (118, 169), 47: (103, 164), 54: (107, 168),
    }),
    510: ((-5245, 5919.1665, -4215, 6605.8335), {
        60: (-230, 28), 78: (-69, 26), 79: (-70, 28),
    }),
    511: ((-4609.6401, 5918.6865, -4018.3601, 6312.8735), {
        77: (-190, 30), 74: (-55, 21), 62: (-120, -64), 63: (-120, -64),
        73: (-120, -64), 72: (-120, -64), 76: (-190, -54),
        75: (-190, -13), 64: (-20, 18), 65: (-20, 18), 67: (-20, 18),
        71: (-14, 18), 66: (-20, 18),
    }),
    512: ((-5245, 5441.6665, -4215, 6128.3335), {
        12: (37, 105), 53: (-29, 57), 58: (68, 112), 61: (86, 157),
        55: (-10, 49), 68: (-13, 23), 29: (34, 103),
    }),
    513: ((-4950, 5796.1665, -4040, 6402.8335), {
        50: (145, 177), 56: (145, 180), 28: (129, 177), 1: (145, 174),
        3: (149, 194), 13: (145, 173),
    }),
    514: ((-4505, 5445, -3695, 5985), {14: (135, 210)}),
    515: ((-4978.75, 5321.6665, -4361.25, 5733.3335), {
        59: (-10, 28), 19: (-3, 15), 20: (-15, 31),
    }),
}

# These WMO groups include flat collision faces below the rendered cave,
# rookery nests and centre dais. Combat replay samples land on those faces.
THUNDER_COLLISION = {
    510: ((35758, -242.596, 0.025),),
    511: ((35896, -31.863, 0.025), (35896, -70.512, 1.1), (35896, -185.231, 0.025)),
}

# Map-art world extents 559 and 560 are cropped from their larger zone
# assignments. These are ground-only exterior floors, not the levels of the
# multi-storey Underhold WMO that overlaps them horizontally.
SIEGE_EXTERIOR = {
    556: (-1239.583, 806.25, -481.25, 1310.417),
    559: (4020.8301, 893.4033, 5162.5, 1654.5166),
    560: (3789.5840, 1318.7500, 5000.0001, 2124.9999),
}

# Client UiMapAssignment rectangles and the native WMO placement/group IDs.
# The Z windows keep the mapped deck and connecting ramps below their roofs.
# Group 36634 is mapped to two floors, with a DB2 transition at Z = -100.
SIEGE_ROOMS = {
    557: (876215, 8828976, (-1150.0100, 1095.8284, -199.9950, 1729.1716), {
        36813: (423, 455), 36812: (212, 330), 37209: (329, 482),
    }),
    558: (878976, 8775895, (-1278.75, 625, -716.25, 1000), {
        37037: (372, 388), 37040: (377, 401), 37041: (332, 395),
        37069: (334, 395), 37038: (370, 394), 37603: (357, 395),
    }),
    561: (841418, 8569704, (4163.9702, 1690.8784, 4526.0601, 1932.2716), {
        36388: (-20, 31), 36389: (4, 31),
    }),
    562: (841418, 8569704, (4237.5, 1500, 4837.5, 1900), {
        36405: (-92, -10), 36407: (-52, 30), 36634: (-100, -12),
    }),
    563: (841418, 8569704, (4582.5, 1575, 5467.5, 2165), {
        36634: (-250, -100), 36656: (-282, -180), 36647: (-257, -185),
        36645: (-261, -198), 36646: (-260, -179), 37170: (-274, -190), 37173: (-257, -181),
    }),
    564: (841418, 8569704, (4490, 1059.1666, 5700, 1865.8334), {
        36662: (-304, -200), 36661: (-310, -193), 36665: (-291, -220),
    }),
    565: (841418, 8569704, (5230, 1727.0800, 5875, 2157.0801), {36730: (-325, -252)}),
    566: (841418, 8569704, (5082.5, 1200, 5967.5, 1790), {
        36663: (-317, -255), 37172: (-307, -260), 37171: (-307, -237),
    }),
    567: (841418, 8569704, (5403.75, 960, 5876.25, 1275), {36648: (-322, -278)}),
    568: (841418, 8569704, (5179.9971, 650.8330, 6010.0029, 1204.1700), {37075: (-429, -370)}),
    # Assignment 37112 has no matching MOGP group in this build. The other
    # assigned groups carry this floor's intact central arena and wings.
    569: (841418, 8569704, (5222.5, 985, 5567.5, 1215), {
        37102: (-352, -338), 37103: (-352, -338), 37104: (-352, -338), 37763: (-366, -296),
    }),
    570: (841418, 8569704, (5709.1299, 975, 5971.6299, 1150), {
        37077: (-348, -337), 37078: (-370, -337),
    }),
}

# MoP retains these Cataclysm raids. Exact WMO assignments separate the
# traversable decks from the stacked outer roofs and low collision sheets.
BARADIN_ROOMS = {
    282: (413939, 5970718, (-1617.5, 125, -1032.5, 515), {
        29986: (159, 188), 29988: (168, 196), 29990: (169, 196),
        29989: (167, 190), 30074: (157, 190), 29982: (148, 193),
        31222: (177, 205), 32188: (168, 194),
    }),
}

FOURWINDS_ROOMS = {
    328: (418256, 5973793, (-1525, -550, -25, 450), {
        29930: (142, 215), 30069: (177, 227), 29934: (177, 227),
        29933: (177, 227), 29932: (177, 227),
    }),
}

ETERNITY_EYE_ROOMS = {
    # UiMapAssignment has no placement ID on this floor. The WDT tile's
    # NexusRaid platform carries the exact assigned group and world bounds.
    141: (248278, 2709658, (-1466.7800, 611.1280, -1036.7100, 897.8410), {24890: (245, 280)}),
}

BLACKWING_ROOMS = {
    285: (325135, 4398340, (-174.1090, -567.4620, 675.5850, -0.9996), {
        27459: (95, 220), 27460: (112, 224), 27461: (155, 226),
        27467: (70, 198), 27982: (176, 227), 28178: (189, 219),
    }),
    286: (325135, 4398340, (-249.1090, -307.4620, 750.5840, 359), {
        27458: (36, 103), 27671: (67, 105), 27682: (58, 112), 27683: (63, 103),
        28155: (76, 102), 28156: (76, 102), 28157: (76, 102),
        28158: (76, 102), 28176: (76, 99), 28177: (76, 99),
    }),
}

BASTION_ROOMS = {
    294: (355472, 5588729, (106.4355, -899.8470, 1184.7705, -180.9570), {
        28894: (776, 868), 28895: (791, 856), 28896: (780, 918), 28897: (874, 920),
        28898: (889, 920), 28899: (889, 923), 29003: (829, 851), 31119: (893, 915),
    }),
    295: (355472, 5588729, (256.4270, -1289.8500, 1034.7700, -770.9550), {
        28547: (830, 863), 29003: (829, 851), 29035: (835, 863),
        29323: (797, 862), 29715: (776, 833),
    }),
    296: (355472, 5588729, (224.9280, -1402.8500, 1267.2700, -707.9550), {28548: (390, 472)}),
}

DRAGON_SOUL_ROOMS = {
    # The summit shares UI floor 409 with the approach hundreds of yards
    # below. Only the Ultraxion encounter uses this roof scene.
    409: (534129, 6804198, (2290, -1890, 2500, -1670), {32161: (329, 358)}),
    410: (520957, 6574558, (1716.25, -1890, 2113.75, -1625), {32117: (-227, -140)}),
    411: (522661, 6574556, (2834.5, -1910, 3262, -1625), {32080: (-183, -100)}),
    412: (248278, 6638991, (-13709.0996, 13528.2666, -13523.9004, 13651.7334), {24890: (101, 136)}),
    # These two DB2 art rows contain placeholder unit-square bounds. Their
    # exact WDT placements give the actual static deck and spine coordinates.
    413: (575934, 7006171, (12080, 13338, 12190, 13520), {
        32463: (148, 158), 32464: (124, 168), 32465: (149, 163),
        32466: (145, 158), 32467: (149, 163),
    }),
    414: (530248, 6574436, (13530, -13934, 13692, -13775), {31831: (249, 288)}),
}

# Each August entry records the primary replay floor and its visible native
# structural deck, where it differs from the ground. On Kalecgos, the normal
# arena is the upper deck; the identical XY positions in the spectral realm
# do not identify its lower deck in a v9 log.
SUNWELL = {
    724: (335, (-1020, 1645, -863, 1765), 112184, {47: (16, 54)}, True),
    725: (335, (-672, 1420, -515, 1599), None, {}, True),
    726: (335, (-702, 1395, -517, 1560), None, {}, True),
    727: (335, (-683, 1765, -552, 1858), 112184, {44: (59, 78)}, False),
    728: (336, (-682, 1758, -552, 1886), 112184, {4: (32, 50)}, False),
    729: (336, (-708, 1599, -551, 1885), 112184, {0: (0, 49), 45: (19, 42)}, False),
}

ZULAMAN = {
    1189: (333, (-1460, 303, -1339, 416), 114468, {0: (47, 85), 1: (48, 85)}, True),
    1190: (333, (-1407, -142, -1270, -29), 114474, {0: (25, 52)}, True),
    1191: (333, (-1221, -91, -1083, 27), 114471, {0: (-20, 28), 1: (-23, 28)}, True),
    1192: (333, (-1165, 325, -1050, 410), 114478, {0: (7, 18), 2: (4, 16)}, False),
    1193: (333, (-1053, 59, -901, 170), 114496, {0: (28, 43), 1: (29, 43), 2: (13, 36)}, False),
    1194: (333, (-774, 56, -634, 198), 114496, {3: (25, 54), 4: (25, 54), 5: (21, 44)}, True),
}

# August 3.80.2 log samples identify the ten Zul'Gurub encounter regions.
# Their terrain and adjacent ruined decks come from the original ADTs and WMO.
ZULGURUB = {
    784: (233, (1615, -12072, 1751, -11945), 108077, {1: (24, 55)}, True),
    785: (233, (1350, -12330, 1468, -12195), 108077, {2: (115, 157)}, True),
    786: (233, (1534, -12390, 1685, -12260), 108077, {1: (110, 155), 2: (110, 155)}, True),
    787: (233, (1860, -12302, 1998, -12173), 108077, {1: (105, 158)}, True),
    788: (233, (1815, -11943, 1945, -11811), None, {}, True),
    789: (233, (1878, -11761, 2050, -11641), None, {}, True),
    790: (233, (1695, -11735, 1840, -11597), None, {}, True),
    # Arlokk's lower room shares XY with an overhead bridge and uses ADT holes.
    791: (233, (1560, -11605, 1695, -11467), 107930, {0: (35, 47), 2: (40, 47), 3: (40, 54)}, True),
    792: (233, (1195, -11613, 1350, -11477), None, {}, True),
    793: (233, (1548, -11828, 1739, -11701), 108091, {1: (32, 65)}, True),
}

# UiMapAssignment ties the upper arena to WMO group 26333, and the lower
# chamber to groups 26336 and 26337. The upper arena's removable floor is
# a separate WMO placement. Bake it only for the four fights above ground.
TRIAL = {
    172: ((-285, 485, -65, 640), (629, 633, 637, 641), {
        306815: {5: (378, 397)}, 312789: {0: (381, 396)},
    }),
    173: ((-235, 648, -55, 829), (645,), {
        306815: {2: (132, 184), 3: (115, 165)},
    }),
}

# Additional Titan rooms use exact WMOGroupIDs from UiMapAssignment. Keep
# the occupied deck in vertically overlapping rooms such as the Conservatory
# and the Spark of Imagination. These ranges crop the ceiling and upper halls.
ULDUAR_ROOMS = {
    148: ((-224.216, 1392.71, 445.235, 1839.01), {
        24075: (399, 449), 24076: (410, 445), 24077: (426, 443),
        24080: (414, 445), 24082: (403, 445), 24083: (410, 440),
        24460: (420, 447), 25906: (425, 446), 25929: (417, 445),
    }),
    149: ((-653.721, 1679.04, 674.74, 2564.68), {
        24084: (401, 445), 24086: (408, 439), 24405: (406, 436),
        24436: (394, 454), 24437: (412, 437), 24438: (412, 435),
        24439: (412, 435), 24441: (402, 455), 24442: (412, 440),
        24443: (412, 440), 24457: (407, 443), 24458: (430, 452),
        24459: (417, 445), 24669: (412, 438), 24771: (432, 449),
        25884: (416, 449), 25891: (399, 440), 25903: (411, 438),
        25931: (365, 430), 25932: (369, 430), 25933: (366, 430),
        25934: (365, 430), 25945: (400, 430), 25998: (306, 398),
        26204: (438, 460), 26205: (402, 452),
    }),
    150: ((-594.75, 1612, 315.75, 2219), {
        24084: (401, 425), 25884: (416, 437), 25905: (338, 374),
        25928: (330, 366), 26048: (320, 391), 26083: (317, 366),
    }),
    151: ((-3254.45, 2122.53, -1684.99, 3168.83), {
        25944: (411, 440), 25960: (365, 430), 25961: (369, 430),
        25962: (365, 430), 25963: (366, 430), 25973: (348, 388),
    }),
    152: ((-309.455, 1834.77, 310.014, 2247.75), {
        26003: (239, 263), 26004: (239, 260), 26005: (238, 266), 26006: (235, 260),
    }),
}

ONYXIA_ROOMS = {
    248: ((-111.383, -223.833, 371.735, 98.246), {
        13551: (-96.5, -66.7), 13552: (-11.5, 11.7), 13553: (-71, -49.2),
        13554: (-63.3, -32.8), 13555: (-4.8, 11.7), 13556: (-29, 0.2),
        13557: (-40.6, -28.9), 13558: (-33.4, -24.2),
    }),
}

EYE_ROOMS = {
    141: ((-1466.78, 611.128, -1036.71, 897.841), {24890: (231, 259)}),
}

VAULT_ROOMS = {
    156: ((-585.736, -634.08, 812.519, 298.09), {
        25740: (87, 108), 25741: (98, 120), 25742: (102, 123),
        25745: (71, 111), 25746: (150, 177), 25747: (104, 145),
        26038: (83, 112), 26039: (87, 111), 28162: (103, 124),
        28163: (87, 110), 28164: (87, 110), 28165: (98, 122),
        28166: (83, 111), 28167: (83, 111),
    }),
}

# Icecrown's fortress segments and detached upper platforms overlap in XY.
# UiMapAssignment identifies the WMO group membership for each visible floor.
ICECROWN_ROOMS = {
    186: ((-2739.8, -764.84, -1384.33, 138.807), {
        26227: (12, 59), 26277: (25, 68), 26295: (20, 60),
        26627: (27, 73), 28402: (33, 63),
    }),
    187: ((-2698, -754.667, -1631, -43.333), {26626: (182, 217), 26628: (182, 197)}),
    188: ((-2311.8, -580.313, -2116.33, -449.998), {26434: (535, 553), 26629: (525, 555)}),
    189: ((-2767.28, 4012.41, -1993.57, 4528.22), {
        26457: (197, 230), 26589: (206, 236), 26741: (219, 244),
        27052: (208, 237), 27333: (220, 243),
    }),
    190: ((-3364.8, 4002.41, -2216.06, 4768.23), {
        26452: (337, 378), 26454: (357, 382), 26470: (345, 380),
        26471: (359, 382), 26472: (339, 377), 26479: (387, 411),
        26480: (366, 398), 26481: (359, 382), 26484: (342, 378),
        26527: (350, 382), 26530: (345, 377), 26532: (357, 390),
        26536: (357, 390), 26669: (342, 378), 26740: (355, 388),
        26741: (350, 372), 26742: (345, 370), 26743: (347, 373),
        26744: (347, 373), 26746: (345, 370), 27050: (358, 374),
        27051: (362, 380), 27052: (356, 381), 27684: (349, 370),
    }),
    191: ((-2960.28, 4455.75, -2586.57, 4704.88), {
        26527: (398, 416), 26529: (384, 404), 26532: (394, 410),
        26533: (385, 409), 26534: (385, 409), 26535: (384, 404),
        26536: (394, 410), 28411: (397, 418),
    }),
    192: ((1978.29, 410.292, 2271.55, 605.799), {26438: (811, 838), 28360: (839, 861)}),
    193: ((2400.33, 414.108, 2648.26, 579.396), {28388: (1041, 1066)}),
}

# Both arenas have upwards-facing triangles on the native collision deck
# that the WMO omits from its opaque render batches.
ULDUAR_COLLISION = {148: (24083, 417.32), 151: (25973, 364.31)}


def clip_face(triangle, boundaries):
    polygon = list(triangle)
    for axis, lower, upper in boundaries:
        polygon = WMO.clip(WMO.clip(polygon, axis, lower, True), axis, upper, False)
    for index in range(1, len(polygon) - 1):
        yield np.array([polygon[0], polygon[index], polygon[index + 1]])


def ground_mesh(triangles, bounds):
    left, bottom, right, top = bounds
    vertices, indices, uv = [], [], []
    lookup = {}
    for triangle in triangles:
        face = []
        for vertex in triangle:
            xyz = tuple(round(float(axis), 4) for axis in vertex)
            if xyz not in lookup:
                lookup[xyz] = len(vertices) // 3
                vertices.extend(xyz)
                uv.extend((round((xyz[0] - left) / (right - left), 6), round((top - xyz[1]) / (top - bottom), 6)))
            face.append(lookup[xyz])
        if len(set(face)) == 3:
            indices.extend(face)
    return {"positions": vertices, "uvs": uv, "indices": indices, "floorIndices": indices}


def terrain_triangles(chunk, clips, stride=1):
    north, west, z = chunk["position"]
    heights = chunk["vertices"]

    def vertex(x, y):
        index = int(y) * 17 + (9 + int(x - 0.5) if y % 1 else int(x))
        return np.array([-west + x * CELL, north - y * CELL, z + heights[index]])

    has_holes = (any(chunk["holesHighRes"]) if chunk["flags"] & 0x10000 else bool(chunk["holesLowRes"]))
    if has_holes:
        stride = 1
    for y in range(0, 8, stride):
        for x in range(0, 8, stride):
            if chunk["flags"] & 0x10000:
                hole = chunk["holesHighRes"][y] & (1 << x)
            else:
                hole = chunk["holesLowRes"] & (1 << (y // 2 * 4 + x // 2))
            if hole:
                continue
            nw, ne = vertex(x, y), vertex(x + stride, y)
            sw, se = vertex(x, y + stride), vertex(x + stride, y + stride)
            if stride != 1:
                yield from clip_face([nw, sw, ne], clips)
                yield from clip_face([ne, sw, se], clips)
                continue
            center = vertex(x + 0.5, y + 0.5)
            for a, b in ((ne, nw), (se, ne), (sw, se), (nw, sw)):
                yield from clip_face([center, a, b], clips)


def terrain_atlas(chunks, bounds, material_dir):
    left, bottom, right, top = bounds
    x_coords = left + (np.arange(SIZE) + 0.5) * (right - left) / SIZE
    y_coords = top - (np.arange(SIZE) + 0.5) * (top - bottom) / SIZE
    bitmap = np.full((SIZE, SIZE, 3), (45, 46, 48), dtype=np.uint8)

    @lru_cache(maxsize=40)
    def texture(file_id):
        with Image.open(material_dir / f"{file_id}.png") as image:
            return np.asarray(image.convert("RGB"))

    for chunk in chunks:
        north, west, _ = chunk["position"]
        east = -west
        x_indices = np.flatnonzero((x_coords >= east) & (x_coords < east + CHUNK))
        y_indices = np.flatnonzero((y_coords <= north) & (y_coords > north - CHUNK))
        if not len(x_indices) or not len(y_indices):
            continue
        u = (x_coords[x_indices] - east) / CHUNK
        v = (north - y_coords[y_indices]) / CHUNK
        colors = None
        for layer in chunk["layers"]:
            pixels = texture(layer["id"])
            # A WoW terrain diffuse tile repeats eight times per map chunk.
            xx = (np.mod(u * 8, 1) * pixels.shape[1]).astype(int)
            yy = (np.mod(v * 8, 1) * pixels.shape[0]).astype(int)
            sample = pixels[np.ix_(yy, xx)].astype(np.float32)
            if colors is None:
                colors = sample
            else:
                alpha = np.frombuffer(base64.b64decode(layer["alpha"]), dtype=np.uint8).reshape(64, 64)
                weights = alpha[np.ix_((v * 64).astype(int), (u * 64).astype(int))][..., None] / 255
                colors = colors * (1 - weights) + sample * weights
        if colors is not None:
            bitmap[np.ix_(y_indices, x_indices)] = np.clip(colors.round(), 0, 255).astype(np.uint8)
    return Image.fromarray(bitmap)


def tile_overlaps(chunk, bounds):
    left, bottom, right, top = bounds
    north, west, _ = chunk["position"]
    east = -west
    return east <= right and east + CHUNK >= left and north >= bottom and north - CHUNK <= top


def ground_layer(data, bounds, material_dir, stride=1):
    left, bottom, right, top = bounds
    clips = ((0, left, right), (1, bottom, top))
    chunks = (chunk for entry in data["entries"] for chunk in entry["chunks"] if chunk)
    selected = [chunk for chunk in chunks if tile_overlaps(chunk, bounds)]
    mesh = ground_mesh(
        (triangle for chunk in selected for triangle in terrain_triangles(chunk, clips, stride)),
        bounds,
    )
    return mesh, terrain_atlas(selected, bounds, material_dir)


def map_directory(data):
    game = {"wow_classic_titan": "titan", "wow_classic": "pandaria"}[data["product"]]
    return f"replay3d-classic-clients/{game}/maps"


def encounter_for_client(data, titan_encounter):
    if data["product"] != "wow_classic":
        return titan_encounter
    return {
        744: 1132, 745: 1136, 746: 1139, 747: 1142,
        629: 1088, 633: 1087, 637: 1086, 641: 1089, 645: 1085,
    }.get(titan_encounter, titan_encounter)


def export_terrain(data, material_dir, output):
    result = []
    for encounter, bounds in ULDUAR.items():
        mesh, atlas = ground_layer(data, bounds, material_dir)
        encounter = encounter_for_client(data, encounter)
        stem = f"ulduar-{encounter}"
        write_json(output / f"{stem}.json", mesh)
        atlas.save(output / f"{stem}.webp", "WEBP", quality=89, method=4)
        result.append(
            dict(mesh=stem, texture=stem, directory=map_directory(data),
                 bounds=list(bounds), uiMapId=147, instanceId=data["mapId"], encounters=[encounter])
        )
        print(stem, len(mesh["indices"]) // 3, flush=True)
    return result


def room_faces(model, bounds, group_ranges, placement=None, atlas_decal_offsets=None):
    left, bottom, right, top = bounds
    if placement is None:
        placement, = model["placements"]
    for group in model["groups"]:
        interval = group_ranges.get(group["index"])
        if interval is None:
            continue
        vertices = WMO.native_vertices(group, placement)
        coords = np.column_stack((vertices, np.asarray(group["uv"]).reshape((-1, 2))))
        triangles = np.asarray(group["t"]).reshape((-1, 3))
        materials = np.full(len(triangles), -1, dtype=np.int32)
        for batch in group["b"]:
            material = batch["possibleBox2"][2] if batch["flags"] & 2 else batch["materialID"]
            first = batch["firstFace"] // 3
            materials[first:first + batch["numFaces"] // 3] = material
        bounds_3d = ((0, left, right), (1, bottom, top), (2, *interval))
        for tri, material_id in zip(triangles, materials, strict=True):
            if not (0 <= material_id < len(model["m"])):
                continue
            material = model["m"][material_id]
            tex = WMO.material_texture(material)
            if not tex or material["blendMode"] not in (0, 1, 2):
                continue
            a, b, c = vertices[tri]
            normal = np.cross(b - a, c - a)
            area = np.linalg.norm(normal)
            if area < 0.003 or normal[2] < -0.4 * area:
                continue
            up = normal[2] / area
            for triangle in clip_face(coords[tri], bounds_3d):
                blend = material["blendMode"]
                if blend and atlas_decal_offsets:
                    # Shift the decal in the orthographic baker's depth test,
                    # without adding a surface or altering actual floor height.
                    triangle[:, 2] += atlas_decal_offsets.get(tex, 0)
                yield tex, blend, up, triangle


def bake_faces(faces, bounds, material_dir, mesh_path, image_path, *, map_projection=None):
    left, bottom, right, top = bounds
    faces = list(faces)
    required = {texture for texture, _, up, _ in faces if up > 0.02}
    missing = [texture for texture in sorted(required) if not (material_dir / f"{texture}.png").is_file()]
    if missing:
        raise FileNotFoundError(f"Map material coverage incomplete: {missing}")
    return WMO.bake(faces, (np.array([left, bottom, 0]), np.array([right, top, 1])),
                    material_dir, mesh_path, image_path, map_projection=map_projection)


def bake_room(model, bounds, groups, material_dir, mesh_path, image_path):
    return bake_faces(room_faces(model, bounds, groups), bounds, material_dir, mesh_path, image_path)


def export_rooms(data, material_dir, output):
    result = []
    model, = data["models"]
    for ui_map, (bounds, groups) in MOGUSHAN.items():
        stem = f"mogushan-{ui_map}"
        metrics = bake_room(model, bounds, groups, material_dir,
                            output / f"{stem}.json", output / f"{stem}.webp")
        result.append(
            dict(mesh=stem, texture=stem, directory="replay3d-classic-clients/pandaria/maps",
                 bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"])
        )
        print(stem, metrics, flush=True)
    return result


def combine_layers(layers):
    """Put terrain and structure textures in separate padded atlas regions."""
    positions, uvs, indices, floors = [], [], [], []
    atlas = Image.new("RGB", (SIZE, SIZE))
    width, inset = SIZE // 2, 6
    for i, (mesh, texture) in enumerate(layers):
        offset = len(positions) // 3
        positions.extend(mesh["positions"])
        indices.extend(index + offset for index in mesh["indices"])
        floors.extend(index + offset for index in mesh["floorIndices"])
        image = texture.resize((width - 2 * inset, SIZE), Image.Resampling.LANCZOS)
        left = i * width + inset
        atlas.paste(image, (left, 0))
        atlas.paste(image.crop((0, 0, 1, SIZE)).resize((inset, SIZE)), (left - inset, 0))
        atlas.paste(image.crop((image.width - 1, 0, image.width, SIZE)).resize((inset, SIZE)),
                    (left + image.width, 0))
        for u, v in zip(mesh["uvs"][::2], mesh["uvs"][1::2], strict=True):
            uvs.extend((round((u * image.width + left) / SIZE, 6), v))
    return dict(positions=positions, indices=indices, uvs=uvs, floorIndices=floors), atlas


def export_august(area, data, material_dir, output):
    result = []
    models = {model["id"]: model for model in data["models"]}
    plans = {"sunwell": SUNWELL, "zulaman": ZULAMAN, "zulgurub": ZULGURUB}[area]
    for encounter, (ui_map, bounds, model_id, groups, terrain) in plans.items():
        stem = f"{area}-{encounter}"
        mesh_path, image_path = output / f"{stem}.json", output / f"{stem}.webp"
        if model_id and not terrain:
            metrics = bake_room(models[model_id], bounds, groups, material_dir, mesh_path, image_path)
            print(stem, metrics, flush=True)
        else:
            ground = ground_layer(data, bounds, material_dir)
            if model_id:
                with TemporaryDirectory(dir=material_dir.parent) as temp:
                    room_mesh, room_image = Path(temp) / "room.json", Path(temp) / "room.webp"
                    bake_room(models[model_id], bounds, groups, material_dir, room_mesh, room_image)
                    with Image.open(room_image) as image:
                        mesh, texture = combine_layers([ground, (json.loads(room_mesh.read_bytes()), image)])
            else:
                mesh, texture = ground
            write_json(mesh_path, mesh)
            texture.save(image_path, "WEBP", quality=89, method=4)
            print(stem, len(mesh["indices"]) // 3, flush=True)
        result.append(
            dict(mesh=stem, texture=stem, directory=map_directory(data),
                 bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"], encounters=[encounter])
        )
    return result


def export_terrace(data, material_dir, output):
    # UI floor 456 describes the entire exterior terrace. Keep the pool and
    # first platform plus the gazebo foundation, but omit the gazebo roof.
    bounds = (2497.916, -1258.334, 3200, -789.584)
    models = {model["id"]: model for model in data["models"]}
    def structures():
        yield from room_faces(models[577376], bounds, {0: (-13.3, 57), 1: (11.4, 13.2)})
        gazebo = models[605561]
        for placement in gazebo["placements"]:
            z = placement["position"][1]
            yield from room_faces(gazebo, bounds, {0: (z - 36, z + 11)}, placement)

    ground = ground_layer(data, bounds, material_dir)
    with TemporaryDirectory(dir=material_dir.parent) as temp:
        room_mesh, room_image = Path(temp) / "room.json", Path(temp) / "room.webp"
        bake_faces(structures(), bounds, material_dir, room_mesh, room_image)
        with Image.open(room_image) as image:
            mesh, texture = combine_layers([ground, (json.loads(room_mesh.read_bytes()), image)])
    stem = "terrace-456"
    write_json(output / f"{stem}.json", mesh)
    texture.save(output / f"{stem}.webp", "WEBP", quality=89, method=4)
    print(stem, len(mesh["indices"]) // 3, flush=True)
    return [dict(mesh=stem, texture=stem, directory="replay3d-classic-clients/pandaria/maps",
                 bounds=list(bounds), uiMapId=456, instanceId=data["mapId"])]


def export_trial(data, material_dir, output):
    result = []
    models = {model["id"]: model for model in data["models"]}
    for ui_map, (bounds, encounters, groups_by_model) in TRIAL.items():
        stem = f"trial-{ui_map}"
        faces = (
            face
            for model_id, groups in groups_by_model.items()
            for face in room_faces(models[model_id], bounds, groups)
        )
        metrics = bake_faces(faces, bounds, material_dir, output / f"{stem}.json", output / f"{stem}.webp")
        print(stem, metrics, flush=True)
        result.append(dict(mesh=stem, texture=stem, directory=map_directory(data),
                           bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"],
                           encounters=[encounter_for_client(data, encounter) for encounter in encounters]))
    return result


def export_titan_rooms(area, data, material_dir, output):
    result = []
    models = data["models"]
    name = "ulduar" if area == "ulduar-rooms" else area
    plans = {"onyxia": ONYXIA_ROOMS, "ulduar": ULDUAR_ROOMS, "eye": EYE_ROOMS,
             "vault": VAULT_ROOMS, "icecrown": ICECROWN_ROOMS}[name]
    placements = {group["groupId"]: (model, group) for model in models for group in model["groups"]}
    for ui_map, (bounds, groups) in plans.items():
        stem = f"{name}-{ui_map}"
        grouped_levels = {}
        for group_id, interval in groups.items():
            model, group = placements[group_id]
            grouped_levels.setdefault(model["id"], {})[group["index"]] = interval
        faces = (face for model in models if model["id"] in grouped_levels
                 for face in room_faces(model, bounds, grouped_levels[model["id"]]))
        mesh_path = output / f"{stem}.json"
        metrics = bake_faces(faces, bounds, material_dir, mesh_path, output / f"{stem}.webp")
        if ui_map in ULDUAR_COLLISION:
            group_id, height = ULDUAR_COLLISION[ui_map]
            model, group = placements[group_id]
            append_collision_deck(mesh_path, model, group, bounds, height)
        print(stem, metrics, flush=True)
        result.append(dict(mesh=stem, texture=stem, directory=map_directory(data),
                           bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"]))
    return result


def export_obsidian(data, material_dir, output):
    bounds = (-1133.333, 2841.6665, 29.1667, 3616.6665)
    stem = "obsidian-155"
    mesh, texture = ground_layer(data, bounds, material_dir, stride=2)
    write_json(output / f"{stem}.json", mesh)
    texture.save(output / f"{stem}.webp", "WEBP", quality=89, method=4)
    print(stem, len(mesh["floorIndices"]) // 3, flush=True)
    return [dict(mesh=stem, texture=stem, directory=map_directory(data),
                 bounds=list(bounds), uiMapId=155, instanceId=data["mapId"])]


def append_collision_deck(mesh_path, model, group, bounds, height, tolerance=0.025, *, unbatched_only=False):
    placement, = model["placements"]
    vertices = WMO.native_vertices(group, placement)
    faces = vertices[np.asarray(group["t"]).reshape((-1, 3))]
    if unbatched_only:
        collision = np.ones(len(faces), dtype=bool)
        for batch in group["b"]:
            first = batch["firstFace"] // 3
            collision[first:first + batch["numFaces"] // 3] = False
        faces = faces[collision]
    faces = faces[np.all(np.abs(faces[:, :, 2] - height) < tolerance, axis=1)]
    normals = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
    clips = ((0, bounds[0], bounds[2]), (1, bounds[1], bounds[3]))
    deck = ground_mesh((face for triangle in faces[normals[:, 2] > 0.003]
                        for face in clip_face(triangle, clips)), bounds)
    if not deck["floorIndices"]:
        raise ValueError(f"Missing collision deck for WMO group {group['groupId']}")
    mesh = json.loads(mesh_path.read_bytes())
    offset = len(mesh["positions"]) // 3
    mesh["positions"].extend(deck["positions"])
    mesh["uvs"].extend(deck["uvs"])
    mesh["floorIndices"].extend(offset + index for index in deck["floorIndices"])
    write_json(mesh_path, mesh)


def export_additional_mop(area, data, material_dir, output):
    result = []
    rooms = {"fear": FEAR, "thunder": THUNDER}.get(area)
    zones = rooms if rooms is not None else SIEGE_EXTERIOR
    for ui_map, zone in zones.items():
        stem = f"{area}-{ui_map}"
        mesh_path, image_path = output / f"{stem}.json", output / f"{stem}.webp"
        if rooms is not None:
            bounds, groups = zone
            root_id = 659858 if area == "thunder" else 588964
            model = next(model for model in data["models"] if model["id"] == root_id)
            # The Lei Shen arena's cutout artwork is 1.1–1.4 yd above its
            # native black collision platform. Include that same client decal
            # in the atlas without shifting the collision mesh.
            offsets = {791691: -1.1} if ui_map == 514 else None
            faces = room_faces(model, bounds, groups, atlas_decal_offsets=offsets)
            metrics = bake_faces(faces, bounds, material_dir, mesh_path, image_path)
            if area == "thunder":
                for group_id, height, tolerance in THUNDER_COLLISION.get(ui_map, ()):
                    group = next(group for group in model["groups"] if group["groupId"] == group_id)
                    append_collision_deck(mesh_path, model, group, bounds, height, tolerance)
            print(stem, metrics, flush=True)
        else:
            bounds = zone
            mesh, texture = ground_layer(data, bounds, material_dir, stride=2)
            write_json(mesh_path, mesh)
            texture.save(image_path, "WEBP", quality=89, method=4)
            print(stem, len(mesh["indices"]) // 3, flush=True)
        result.append(dict(mesh=stem, texture=stem, directory="replay3d-classic-clients/pandaria/maps",
                           bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"]))
    return result


def export_assigned_mop_rooms(area, plans, data, material_dir, output):
    result = []
    models = {model["id"]: model for model in data["models"]}
    for ui_map, (model_id, placement_id, bounds, groups) in plans.items():
        model = models[model_id]
        placement, = (p for p in model["placements"] if p["uniqueId"] == placement_id)
        indices = {g["groupId"]: g["index"] for g in model["groups"]}
        z_ranges = {indices[group]: interval for group, interval in groups.items()}
        stem = f"{area}-{ui_map}"
        mesh_path = output / f"{stem}.json"
        faces = room_faces(model, bounds, z_ranges, placement)
        metrics = bake_faces(faces, bounds, material_dir, mesh_path, output / f"{stem}.webp")
        if area == "siege" and ui_map == 563:
            # The Malkorok deck has cutout artwork over an unbatched collision
            # surface. Sample that surface above the machinery below the deck.
            group = next(g for g in model["groups"] if g["groupId"] == 36645)
            append_collision_deck(mesh_path, model, group, bounds, -199.4, 1.0, unbatched_only=True)
        print(stem, metrics, flush=True)
        result.append(dict(mesh=stem, texture=stem, directory="replay3d-classic-clients/pandaria/maps",
                           bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"]))
    return result


def export_siege_stormwind(data, material_dir, output):
    # UI floor 567 also maps to disconnected Stormwind coordinates during
    # Heroic Garrosh. Use the instanced harbor from Siege's own WDT.
    bounds = (-1236, -8600, -1015, -8384)
    model, = data["models"]
    placement, = (p for p in model["placements"] if p["uniqueId"] == 8996218)
    groups = {11: (0, 39), 14: (0, 39), 26: (3, 25), 28: (3, 20), 39: (0, 39), 45: (-19, 25)}
    ground = ground_layer(data, bounds, material_dir)
    stem = "siege-567-stormwind"
    top_down = f"{stem}-map"
    with TemporaryDirectory(dir=material_dir.parent) as temp:
        room_mesh, room_image = Path(temp) / "harbor.json", Path(temp) / "harbor.webp"
        bake_faces(room_faces(model, bounds, groups, placement), bounds, material_dir, room_mesh, room_image,
                   map_projection=(output / f"{top_down}.webp", ground[1]))
        with Image.open(room_image) as image:
            mesh, texture = combine_layers([ground, (json.loads(room_mesh.read_bytes()), image)])
    write_json(output / f"{stem}.json", mesh)
    texture.save(output / f"{stem}.webp", "WEBP", quality=89, method=4)
    print(stem, len(mesh["indices"]) // 3, flush=True)
    return [dict(mesh=stem, texture=stem, topDown=top_down, directory="replay3d-classic-clients/pandaria/maps",
                 bounds=list(bounds), uiMapId=567, instanceId=data["mapId"], encounters=[1623], phaseRegion=True)]


def export_dragon_soul_terrain(data, material_dir, output):
    # Floor 409 covers Dragonblight. Morchok's approach lies south of the
    # elevated Wyrmrest summit used by the other encounter on this floor.
    result = []
    for encounter, ui_map, bounds in (
        (1292, 409, (2180, -2260, 2620, -1830)),
        (1299, 415, (-12535.4258, -12254.9004, -11427.0742, -11516)),
    ):
        stem = f"dragon-soul-{ui_map}-{encounter}"
        mesh, texture = ground_layer(data, bounds, material_dir, stride=2)
        write_json(output / f"{stem}.json", mesh)
        texture.save(output / f"{stem}.webp", "WEBP", quality=89, method=4)
        print(stem, len(mesh["indices"]) // 3, flush=True)
        result.append(dict(mesh=stem, texture=stem, directory="replay3d-classic-clients/pandaria/maps",
                           bounds=list(bounds), uiMapId=ui_map, instanceId=data["mapId"], encounters=[encounter]))
    return result


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=("titan", "pandaria", "scholomance", "sunwell", "zulaman", "zulgurub", "trial", "ulduar-rooms", "onyxia",
                                         "eye", "vault", "obsidian", "icecrown",
                                         "terrace", "fear", "thunder", "siege", "siege-stormwind", "baradin", "fourwinds",
                                         "eternity-eye", "blackwing", "bastion", "dragon-soul-rooms", "dragon-soul-terrain"))
    parser.add_argument("scratch", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = json.loads((args.scratch / "native.json").read_bytes())
    args.output.mkdir(parents=True, exist_ok=True)
    material_dir = args.scratch / "mat"
    catalogue = args.output / "catalogue.json"
    previous = json.loads(catalogue.read_bytes()) if catalogue.is_file() else {"build": data["version"], "maps": []}
    if previous["build"] != data["version"]:
        raise ValueError("Existing scenes come from a different game build")
    if args.game in ("sunwell", "zulaman", "zulgurub"):
        maps = export_august(args.game, data, material_dir, args.output)
    elif args.game == "trial":
        maps = export_trial(data, material_dir, args.output)
    elif args.game in ("ulduar-rooms", "onyxia", "eye", "vault", "icecrown"):
        maps = export_titan_rooms(args.game, data, material_dir, args.output)
    elif args.game == "obsidian":
        maps = export_obsidian(data, material_dir, args.output)
    elif args.game == "terrace":
        maps = export_terrace(data, material_dir, args.output)
    elif args.game == "scholomance":
        maps = export_assigned_mop_rooms("scholomance", SCHOLOMANCE_ROOMS, data, material_dir, args.output)
    elif args.game == "siege":
        maps = export_additional_mop("siege", data, material_dir, args.output)
        maps += export_assigned_mop_rooms("siege", SIEGE_ROOMS, data, material_dir, args.output)
    elif args.game == "siege-stormwind":
        maps = export_siege_stormwind(data, material_dir, args.output)
    elif args.game in ("baradin", "fourwinds", "eternity-eye", "blackwing", "bastion"):
        rooms = {"baradin": BARADIN_ROOMS, "fourwinds": FOURWINDS_ROOMS, "eternity-eye": ETERNITY_EYE_ROOMS,
                 "blackwing": BLACKWING_ROOMS, "bastion": BASTION_ROOMS}[args.game]
        maps = export_assigned_mop_rooms(args.game, rooms, data, material_dir, args.output)
    elif args.game == "dragon-soul-rooms":
        maps = export_assigned_mop_rooms("dragon-soul", DRAGON_SOUL_ROOMS, data, material_dir, args.output)
        for entry in maps:
            if entry["uiMapId"] == 409:
                entry["encounters"] = [1297]
    elif args.game == "dragon-soul-terrain":
        maps = export_dragon_soul_terrain(data, material_dir, args.output)
    elif args.game in ("fear", "thunder"):
        maps = export_additional_mop(args.game, data, material_dir, args.output)
    else:
        exporter = export_terrain if args.game == "titan" else export_rooms
        maps = exporter(data, material_dir, args.output)
    replaced = {entry["mesh"] for entry in maps}
    maps = [entry for entry in previous["maps"] if entry["mesh"] not in replaced] + maps
    if args.game == "titan" and data["product"] == "wow_classic":
        source_name = "source-ulduar-exterior.json"
    else:
        source_name = "source.json" if args.game in ("titan", "pandaria") else f"source-{args.game}.json"
    write_json(catalogue, dict(build=data["version"], maps=maps))
    write_json(args.output / source_name, dict(
        product=data["product"], build=data["version"], buildKey=data["buildKey"], wdt=data["wdtId"],
        terrain=[{key: entry[key] for key in ("x", "y", "rootId", "textureId")} for entry in data["entries"]],
        wmo=[{"root": model["id"], "placements": model["placements"], "groups": [
            {"index": group["index"], "fileId": group["id"], "groupId": group.get("groupId"),
             "name": group.get("name")} for group in model["groups"]
        ]} for model in data["models"]],
        alignment="combat-log coordinates" if data["product"] == "wow_classic_titan"
        and args.game in ("titan", "sunwell", "zulaman", "zulgurub", "trial") else "client UiMapAssignment bounds",
        terrainStride=2 if args.game in ("siege", "obsidian", "dragon-soul-terrain") else 1,
        textureSize=[SIZE, SIZE],
    ))


if __name__ == "__main__":
    main()
