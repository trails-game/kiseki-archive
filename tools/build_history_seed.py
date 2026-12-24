#!/usr/bin/env python3
"""
Builds canonical data/history.latest.json from tools/hz2_history_raw.json and data/zemuria.latest.json.
Preserves all 563 historical events & 13 game milestones, applies verified chronology fixes
(cross-checked with trails-script-astro), normalizes dates, classifies regions/categories/importance,
and auto-links entities from data/zemuria.latest.json.
"""

import json
import os
import re
from collections import Counter

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_PATH = os.path.join(REPO_ROOT, "tools", "hz2_history_raw.json")
ZEMURIA_PATH = os.path.join(REPO_ROOT, "data", "zemuria.latest.json")
OUT_PATH = os.path.join(REPO_ROOT, "data", "history.latest.json")

EPOCH_CODE = {"pre_collapse": 0, "dark_age": 1, "septian": 2}
SEASON_SLOT = {"spring": 7, "summer": 13, "autumn": 19, "winter": 25}

ERAS = [
    {
        "id": "ancient",
        "name": "古代塞姆利亚 · 大崩坏前",
        "shortName": "古代文明",
        "rangeLabel": "大崩坏以前 ~ 大崩坏",
        "order": 10,
        "accent": "#c084fc",
    },
    {
        "id": "early_septian",
        "name": "暗黑时代与七耀历中近世",
        "shortName": "中近世",
        "rangeLabel": "七耀历前 ~ S.1149",
        "order": 20,
        "accent": "#f59e0b",
    },
    {
        "id": "post_orbal",
        "name": "导力革命与列强激荡",
        "shortName": "导力革命后",
        "rangeLabel": "S.1150 ~ S.1200",
        "order": 30,
        "accent": "#38bdf8",
    },
    {
        "id": "modern_arcs",
        "name": "七耀历激变期（正作时代）",
        "shortName": "正作时代",
        "rangeLabel": "S.1201 ~ S.1209+",
        "order": 40,
        "accent": "#34d399",
    },
]

REGIONS = [
    {"id": "liberl", "name": "利贝尔王国", "shortName": "利贝尔", "order": 10, "accent": "#34d399"},
    {"id": "crossbell", "name": "克洛斯贝尔自治州", "shortName": "克洛斯贝尔", "order": 20, "accent": "#60a5fa"},
    {"id": "erebonia", "name": "埃雷波尼亚帝国", "shortName": "埃雷波尼亚", "order": 30, "accent": "#f59e0b"},
    {"id": "calvard", "name": "卡尔瓦德共和国", "shortName": "卡尔瓦德", "order": 40, "accent": "#38bdf8"},
    {"id": "continental", "name": "法典国 · 自由都市群 · 全大陆", "shortName": "法典国 / 其他", "order": 50, "accent": "#a78bfa"},
]

GAME_DIVIDER_MAP = {
    "空之轨迹FC": ("sora_fc", "Trails in the Sky FC", "S.1202", "liberl", "#34d399", 10),
    "空之轨迹SC": ("sora_sc", "Trails in the Sky SC", "S.1202–1203", "liberl", "#10b981", 20),
    "空之轨迹3RD": ("sora_3rd", "Trails in the Sky the 3rd", "S.1203秋", "liberl", "#2dd4bf", 30),
    "零之轨迹": ("zero", "Trails from Zero", "S.1204", "crossbell", "#60a5fa", 40),
    "碧之轨迹": ("ao", "Trails to Azure", "S.1204", "crossbell", "#3b82f6", 50),
    "闪之轨迹Ⅰ": ("sen1", "Trails of Cold Steel", "S.1204", "erebonia", "#f59e0b", 60),
    "闪之轨迹Ⅱ": ("sen2", "Trails of Cold Steel II", "S.1204–1205", "erebonia", "#f97316", 70),
    "闪之轨迹Ⅲ": ("sen3", "Trails of Cold Steel III", "S.1206", "erebonia", "#fb7185", 80),
    "闪之轨迹Ⅳ": ("sen4", "Trails of Cold Steel IV", "S.1206", "erebonia", "#e11d48", 90),
    "创之轨迹": ("hajimari", "Trails into Reverie", "S.1207", "crossbell", "#a78bfa", 100),
    "黎之轨迹": ("kuro1", "Trails through Daybreak", "S.1208", "calvard", "#38bdf8", 110),
    "黎之轨迹Ⅱ": ("kuro2", "Trails through Daybreak II", "S.1209初", "calvard", "#fb7185", 120),
    "界之轨迹": ("kai", "Trails beyond the Horizon", "S.1209", "calvard", "#c084fc", 130),
}

VARIANT_NAME_TO_CANONICAL = {
    "约书亚": "约修亚·布莱特",
    "缇妲": "提妲·拉赛尔",
    "特务支援科": "特务支援课",
    "亚尔特里亚": "亚尔特利亚法典国",
    "法典国": "亚尔特利亚法典国",
    "托尔兹士官学校": "托尔兹军官学院",
    "托尔兹士官学院": "托尔兹军官学院",
    "托尔兹第二分校": "托尔兹第Ⅱ分校",
    "结社": "噬身之蛇",
    "铁血宰相": "吉利亚斯·奥斯本",
    "克洛斯贝尔": "克洛斯贝尔自治州",
    "利贝尔": "利贝尔王国",
    "埃雷波尼亚": "埃雷波尼亚帝国",
    "卡尔瓦德": "卡尔瓦德共和国",
    "雷米菲利亚": "雷米菲利亚公国",
    "诺森比亚": "诺森比亚自治州",
    "诺桑比亚": "诺森比亚自治州",
    "奥雷德": "奥雷德自治州",
    "艾尔萨姆": "艾尔萨姆公国",
    "马尔铎克": "马尔铎克综合警备公司",
    "MK社": "马尔铎克综合警备公司",
    "MK公司": "马尔铎克综合警备公司",
    "爱普斯坦恩财团": "爱普斯坦财团",
    "亚克莱德事务所": "亚克莱德解决事务所",
    "地下万事屋": "亚克莱德解决事务所",
    "克洛德·爱普斯坦恩": "克洛德·爱普斯坦",
}

STOP_TERMS = {
    "帝国", "王国", "共和国", "教会", "博士", "宰相", "大佐", "元帅",
    "会长", "理事", "总督", "议长", "市长", "总统", "女王", "皇子",
    "公主", "老师", "教官", "学院", "学校", "支部", "协会", "部队",
    "军团", "警察", "政府", "家族", "大陆", "都市", "基地", "要塞",
    "遗迹", "事件",
}

REGION_KEYWORDS = {
    "liberl": [
        "利贝尔", "洛连特", "柏斯", "卢安", "蔡斯", "格兰赛尔", "哈肯大门",
        "瓦雷利亚湖", "利贝尔·方舟", "利贝尔=方舟", "埃尔赛尤", "艾莉茜亚",
        "杰尼丝王立学院", "卡西乌斯", "艾丝蒂尔", "约修亚", "拉塞尔", "拉赛尔",
    ],
    "crossbell": [
        "克洛斯贝尔", "米修拉姆", "兰花塔", "乌尔斯拉", "唐古拉姆", "贝尔加德门",
        "特务支援科", "特务支援课", "鲁巴彻", "IBC", "库罗伊斯", "库洛伊斯",
        "碧之大树", "零之至宝", "罗伊德", "迪塔", "亚里欧斯", "彩虹剧团", "玛因茨",
    ],
    "erebonia": [
        "埃雷波尼亚", "海姆达尔", "托尔兹", "托利斯塔", "克罗伊森", "拉玛尔",
        "沙萨兰特", "诺尔德", "欧尔迪斯", "卢雷", "巴利亚哈特", "雷格拉姆",
        "悠米尔", "利弗斯", "哈梅尔", "加雷利亚", "朱诺海上要塞", "诺森比亚",
        "诺桑比亚", "德莱凯尔斯", "奥斯本", "黎恩", "Ⅶ班", "骑神", "莱恩福尔特",
        "魔女", "霭琳", "霭灵", "煌魔城", "巨硕黄昏", "卡雷贾斯", "黑色星杯",
    ],
    "calvard": [
        "卡尔瓦德", "伊帝斯", "兰波特", "煌都", "克雷优", "萨尔巴德", "梅瑟达姆",
        "巴泽尔", "奥拉西翁", "隆莱", "亚拉密斯", "迪尔克", "希娜·迪尔克",
        "格兰哈特", "洛克史密斯", "范恩", "亚妮艾丝", "阿玛塔", "黑月", "CID",
        "海克力士", "创世", "摘星者", "大重置", "宇宙军基地", "特里昂塔", "涅梅丝岛",
    ],
    "continental": [
        "亚尔特利亚", "亚尔特里亚", "法典国", "七耀教会", "星杯骑士团", "列曼",
        "爱普斯坦", "奥雷德", "马尔铎克", "MK社", "MK公司", "雷米菲利亚",
        "艾尔萨姆", "噬身之蛇", "结社", "D∴G教团", "大崩坏", "塞姆利亚",
        "七之至宝", "盐之桩", "影之国", "童话庭园", "黑色庭园", "西塞姆利亚通商会议",
    ],
}

TEMPLATE_DEFAULT_REGION = {
    15232: "continental",
    15229: "continental",
    14983: "liberl",
    15222: "crossbell",
    15226: "erebonia",
    15339: "crossbell",
    39699: "calvard",
}

# Hand-verified date overrides for known typos, missing Sky/Crossbell dates, and fuzzy/causal entries
EXACT_CARD_DATE_OVERRIDES = {
    # Template 14983 (Liberl / Sky FC-SC-3rd) cross-checked against trails-script-astro
    (14983, 4): {"epoch": "septian", "year": 1202, "tieBreaker": 100},
    (14983, 5): {"epoch": "septian", "year": 1202, "season": "spring", "tieBreaker": 10},
    (14983, 6): {"epoch": "septian", "year": 1202, "season": "spring", "tieBreaker": 20},
    (14983, 7): {"epoch": "septian", "year": 1202, "season": "summer", "tieBreaker": 10},
    (14983, 8): {"epoch": "septian", "year": 1202, "season": "summer", "tieBreaker": 20},
    (14983, 10): {
        "epoch": "septian",
        "year": 1202,
        "season": "autumn",
        "endYear": 1203,
        "displayOverride": "S.1202年秋~1203年初",
        "tieBreaker": 10,
    },
    (14983, 11): {"epoch": "septian", "year": 1203, "month": 2, "tieBreaker": 10},
    (14983, 12): {"epoch": "septian", "year": 1203, "month": 2, "tieBreaker": 20},
    (14983, 13): {"epoch": "septian", "year": 1203, "month": 2, "tieBreaker": 30},
    (14983, 14): {"epoch": "septian", "year": 1203, "month": 3, "tieBreaker": 10},
    (14983, 15): {"epoch": "septian", "year": 1203, "month": 3, "tieBreaker": 20},
    (14983, 17): {"epoch": "septian", "year": 1203, "season": "autumn", "tieBreaker": 10},
    (14983, 18): {"epoch": "septian", "year": 1203, "season": "autumn", "tieBreaker": 20},
    # Template 15222 (Crossbell): Azure Tree climax occurs in S.1204 Dec
    (15222, 24): {"epoch": "septian", "year": 1204, "month": 12, "tieBreaker": 50},
    # Template 15226 (Sen III): fix 1205 -> 1206 typos
    (15226, 56): {"epoch": "septian", "year": 1206, "month": 6, "tieBreaker": 10},
    (15226, 57): {"epoch": "septian", "year": 1206, "month": 6, "tieBreaker": 20},
    (15226, 58): {"epoch": "septian", "year": 1206, "month": 6, "day": 10, "tieBreaker": 10},
    (15226, 65): {"epoch": "septian", "year": 1206, "month": 7, "day": 9, "tieBreaker": 10},
    (15226, 66): {"epoch": "septian", "year": 1206, "month": 7, "day": 9, "tieBreaker": 20},
    (15226, 67): {"epoch": "septian", "year": 1206, "month": 7, "day": 10, "tieBreaker": 10},
    (15226, 68): {"epoch": "septian", "year": 1206, "month": 7, "day": 12, "tieBreaker": 10},
    (15226, 69): {"epoch": "septian", "year": 1206, "month": 7, "day": 15, "tieBreaker": 10},
    # Template 39699: mid-month and post-April fuzzy entries
    (39699, 19): {"epoch": "septian", "year": 1208, "month": 9, "sortDayHint": 15, "tieBreaker": 10},
    (39699, 146): {
        "epoch": "septian",
        "year": 1209,
        "month": 4,
        "sortDayHint": 25,
        "displayOverride": "S.1209年4月下旬",
        "tieBreaker": 10,
    },
}

# Milestone headline rules: (substring match -> concise milestone title, category)
MILESTONE_RULES = [
    ("七之至宝（Sept-Terrion）的古代人民", "古代塞姆利亚七派与七之至宝", "sept_terrion"),
    ("大崩坏", "大崩坏爆发与暗黑时代降临", "sept_terrion"),
    ("七耀历元年", "七耀教会确立与七耀历元年", "politics"),
    ("利贝尔王国建立", "利贝尔王国建国", "politics"),
    ("狮子战役", "埃雷波尼亚狮子战役爆发", "war"),
    ("终结内战，成为埃雷波尼亚帝", "德莱凯尔斯终结狮子战役并即位", "war"),
    ("建立托尔兹士官学校", "托尔兹军官学院创立", "society"),
    ("领导卡尔瓦德民主化革命", "卡尔瓦德民主化革命与共和国成立", "politics"),
    ("克洛斯贝尔成为自治州", "克洛斯贝尔自治州成立", "politics"),
    ("发明『导力器』，『导力革命』开始", "爱普斯坦博士发明导力器·导力革命开始", "tech"),
    ("爱普斯坦恩财团设立", "爱普斯坦财团与游击士协会筹建", "tech"),
    ("盐之桩", "诺森比亚「盐之桩」灾难", "sept_terrion"),
    ("哈梅尔惨案发生", "哈梅尔惨案", "war"),
    ("百日战役", "百日战役爆发", "war"),
    ("D∴G教团", "D∴G教团歼灭作战", "society"),
    ("以情报局的领头理查德大佐为首的军事政变", "利贝尔王国政变事件", "war"),
    ("利贝尔=方舟", "「利贝尔·方舟」现世与利贝尔异变", "sept_terrion"),
    ("导力停止事件", "利贝尔全境导力停止现象", "sept_terrion"),
    ("浮游都市「利贝尔·方舟」崩坏", "利贝尔·方舟崩坏·异变终结", "sept_terrion"),
    ("影之国", "「影之国」事件", "sept_terrion"),
    ("特务支援科设立", "克洛斯贝尔警察·特务支援课成立", "story"),
    ("西塞姆利亚通商会议", "西塞姆利亚通商会议召开", "politics"),
    ("「零之至宝」诞生", "「零之至宝」诞生与克洛斯贝尔独立宣言", "sept_terrion"),
    ("改革派与贵族派的内战", "埃雷波尼亚帝国内战爆发", "war"),
    ("「碧之大树」", "「碧之大树」出现与零之至宝消逝", "sept_terrion"),
    ("第Ⅶ班」成立", "托尔兹军官学院特科《Ⅶ班》成立", "story"),
    ("无血占领克洛斯贝尔", "帝国占领克洛斯贝尔自治州", "war"),
    ("诺森比亚并入帝国", "北方战役与诺森比亚并入帝国", "war"),
    ("卡雷尔离宫发生异界化", "黑色星杯现世与《巨硕黄昏》序幕", "sept_terrion"),
    ("大地之龙作战计划", "国家总动员法与「大地之龙作战」", "war"),
    ("千之阳炎会议", "帕坦古艾「千之阳炎」联合会议", "politics"),
    ("巨硕黄昏", "《巨硕黄昏》终结与相克落幕", "sept_terrion"),
    ("再次独立", "克洛斯贝尔再独立与黑衣卫士事变", "politics"),
    ("巴比伦", "「天雷计划」与巴比伦攻防战", "war"),
    ("克雷优村", "克雷优村核爆惨案", "war"),
    ("亚克莱德事务所", "亚妮艾丝委托地下万事屋寻找《创世》", "story"),
    ("泛魔化", "首都伊帝斯泛魔化事件", "sept_terrion"),
    ("绯红魔装鬼", "绯红魔装鬼现身与第八创世回溯", "sept_terrion"),
    ("虚白焉庭", "虚白焉庭决战与奥古斯都伏诛", "sept_terrion"),
    ("摘星者计划", "卡尔瓦德公布「摘星者计划」", "tech"),
    ("通过八创世入侵《大重置》", "《摘星者计划》决战与《大重置》触发", "sept_terrion"),
]


def clamp(v: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, int(v)))


def compute_sort_key(date_obj: dict) -> int:
    epoch_code = EPOCH_CODE.get(date_obj["epoch"], 2)
    year_val = clamp(date_obj.get("year", 0) or 0, 0, 9999)
    month = date_obj.get("month")
    season = date_obj.get("season")
    if isinstance(month, int) and 1 <= month <= 12:
        month_slot = month * 2
    elif season in SEASON_SLOT:
        month_slot = SEASON_SLOT[season]
    else:
        month_slot = 0
    day_src = date_obj.get("sortDayHint")
    if day_src is None:
        day_src = date_obj.get("day", 0) or 0
    day_val = clamp(day_src, 0, 31)
    tie_val = clamp(date_obj.get("tieBreaker", 0) or 0, 0, 999)
    return (
        epoch_code * 100_000_000_000
        + year_val * 10_000_000
        + month_slot * 100_000
        + day_val * 1_000
        + tie_val
    )


def derive_era(date_obj: dict) -> str:
    if date_obj["epoch"] == "pre_collapse":
        return "ancient"
    if date_obj["epoch"] == "dark_age":
        return "early_septian"
    y = date_obj.get("year", 0) or 0
    if y < 1150:
        return "early_septian"
    if y <= 1200:
        return "post_orbal"
    return "modern_arcs"


def parse_meta_date(meta: str, in_ancient_section: bool, tie: int) -> dict | None:
    s = meta.strip()
    if not s:
        return None
    if "七耀历以前" in s or "大崩坏" in s:
        return {"epoch": "pre_collapse" if in_ancient_section else "dark_age", "tieBreaker": tie}

    branch_label = None
    m_br = re.search(r"[（(]([^）)]+)[）)]\s*$", s)
    if m_br:
        branch_label = m_br.group(1).strip()
        s = s[: m_br.start()].strip()

    approx = False
    if s.startswith("约"):
        approx = True
        s = s[1:].strip()
    if s.endswith("左右"):
        approx = True
        s = s[:-2].strip()

    # e.g. 600-700年 or 900年-1000年
    m_yr_rng = re.match(r"^(\d{1,4})年?[-~～](\d{1,4})年$", s)
    if m_yr_rng:
        d = {
            "epoch": "septian",
            "year": int(m_yr_rng.group(1)),
            "endYear": int(m_yr_rng.group(2)),
            "tieBreaker": tie,
        }
        if approx:
            d["approx"] = True
        return d

    # e.g. 949年秋, 1205年秋
    m_season = re.match(r"^(\d{1,4})年(春|夏|秋|冬)$", s)
    if m_season:
        smap = {"春": "spring", "夏": "summer", "秋": "autumn", "冬": "winter"}
        return {
            "epoch": "septian",
            "year": int(m_season.group(1)),
            "season": smap[m_season.group(2)],
            "tieBreaker": tie,
        }

    # e.g. 1208-8月中旬
    m_mid = re.match(r"^(\d{1,4})[-年](\d{1,2})月(上旬|中旬|下旬)$", s)
    if m_mid:
        hint = {"上旬": 5, "中旬": 15, "下旬": 25}[m_mid.group(3)]
        return {
            "epoch": "septian",
            "year": int(m_mid.group(1)),
            "month": int(m_mid.group(2)),
            "sortDayHint": hint,
            "displayOverride": f"S.{m_mid.group(1)}年{int(m_mid.group(2))}月{m_mid.group(3)}",
            "tieBreaker": tie,
        }

    # e.g. 1209-5月~6月
    m_mrng = re.match(r"^(\d{1,4})[-年](\d{1,2})月[~～-](\d{1,2})月$", s)
    if m_mrng:
        return {
            "epoch": "septian",
            "year": int(m_mrng.group(1)),
            "month": int(m_mrng.group(2)),
            "endMonth": int(m_mrng.group(3)),
            "tieBreaker": tie,
        }

    # e.g. 1206年4月21-23日 or 1209-3-21~22
    m_drng = re.match(r"^(\d{1,4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[~～-](\d{1,2})日?$", s)
    if m_drng:
        d = {
            "epoch": "septian",
            "year": int(m_drng.group(1)),
            "month": int(m_drng.group(2)),
            "day": int(m_drng.group(3)),
            "endDay": int(m_drng.group(4)),
            "tieBreaker": tie,
        }
        if branch_label:
            d["branchLabel"] = branch_label
        return d

    # Standard Y / Y-M / Y-M-D
    m_std = re.match(r"^(\d{1,4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})日?$", s)
    if m_std:
        d = {
            "epoch": "septian",
            "year": int(m_std.group(1)),
            "month": int(m_std.group(2)),
            "day": int(m_std.group(3)),
            "tieBreaker": tie,
        }
        if approx:
            d["approx"] = True
        if branch_label:
            d["branchLabel"] = branch_label
        return d

    m_ym = re.match(r"^(\d{1,4})(?:年|-)(\d{1,2})月?$", s)
    if m_ym:
        d = {
            "epoch": "septian",
            "year": int(m_ym.group(1)),
            "month": int(m_ym.group(2)),
            "tieBreaker": tie,
        }
        if approx:
            d["approx"] = True
        if branch_label:
            d["branchLabel"] = branch_label
        return d

    m_y = re.match(r"^(\d{1,4})年?$", s)
    if m_y:
        d = {
            "epoch": "septian",
            "year": int(m_y.group(1)),
            "tieBreaker": tie,
        }
        if approx:
            d["approx"] = True
        if branch_label:
            d["branchLabel"] = branch_label
        return d

    raise ValueError(f"Unparsed meta date: {meta!r}")


MASK_NON_ENTITY_TERMS = [
    "克洛斯贝尔自治州",
    "克洛斯贝尔",
    "卡尔瓦德共和国",
    "卡尔瓦德",
    "埃雷波尼亚帝国",
    "埃雷波尼亚",
    "利贝尔王国",
    "亚尔特利亚法典国",
    "亚尔特里亚",
    "雷米菲利亚公国",
    "雷米菲利亚",
    "诺森比亚自治州",
    "诺森比亚",
    "诺桑比亚",
    "奥雷德自治州",
    "奥雷德",
    "艾尔萨姆公国",
    "艾尔萨姆",
    "亚兰德尔",
    "塞莉丝",
    "菲莉丝",
    "莎希娜",
    "奈特哈尔",
    "克洛伊",
    "亚拉密斯",
    "米修拉姆",
    "乌尔斯拉",
    "雷克鲁斯",
    "阿斯兰",
    "罗兰·范德尔",
    "罗兰",
]


def build_entity_matcher(entities: list[dict]):
    by_canonical = {e["canonicalName"].replace("・", "·"): e for e in entities}

    # Track term -> set of entity ids (None = mask-only non-entity term)
    term_owners: dict[str, set[str | None]] = {}
    term_priority: dict[str, int] = {}

    def register(term: str, eid: str | None, prio: int):
        t = term.replace("・", "·").strip()
        if len(t) < 2 or t in STOP_TERMS:
            return
        if re.match(r"^[A-Za-z0-9._-]+$", t) and len(t) < 3:
            return
        term_owners.setdefault(t, set()).add(eid)
        if prio > term_priority.get(t, -1):
            term_priority[t] = prio

    # 1. Variant names (explicitly curated unambiguous mappings)
    for variant, canonical in VARIANT_NAME_TO_CANONICAL.items():
        ent = by_canonical.get(canonical)
        if ent:
            register(variant, ent["id"], 30)

    # 2. Place / non-entity mask tokens (map to nation entity if exact canonical/variant, else mask-only None)
    for mt in MASK_NON_ENTITY_TERMS:
        if mt in by_canonical:
            register(mt, by_canonical[mt]["id"], 35)
        elif mt in VARIANT_NAME_TO_CANONICAL and VARIANT_NAME_TO_CANONICAL[mt] in by_canonical:
            register(mt, by_canonical[VARIANT_NAME_TO_CANONICAL[mt]]["id"], 30)
        else:
            # Pure mask token to consume longer words containing short given names
            term_owners[mt] = {None}
            term_priority[mt] = 40

    # 3. Canonical names, aliases, and character given-name prefixes
    for ent in entities:
        cname = ent["canonicalName"].replace("・", "·")
        register(cname, ent["id"], 40)
        for al in ent.get("aliases") or []:
            register(al, ent["id"], 20)
        if ent.get("entityType") == "character" and "·" in cname:
            first = cname.split("·")[0].strip()
            if not re.match(r"^[A-Za-z0-9._-]+$", first):
                register(first, ent["id"], 10)

    # Keep only unambiguous terms (single entity owner OR mask-only None)
    compiled_tokens: list[tuple[str, str | None, int]] = []
    for term, owners in term_owners.items():
        non_null = [o for o in owners if o is not None]
        if None in owners and not non_null:
            compiled_tokens.append((term, None, term_priority.get(term, 0)))
        elif len(non_null) == 1:
            compiled_tokens.append((term, non_null[0], term_priority.get(term, 0)))
        # Ambiguous terms owned by >=2 entities (e.g. 大君, 拉冈, 亚历克斯) are dropped

    # Longest term first so longer proper nouns consume their spans before shorter given names
    compiled_tokens.sort(key=lambda item: (-len(item[0]), -item[2], item[0]))

    def match(text: str, limit: int = 12) -> list[str]:
        working = text.replace("・", "·")
        scores: dict[str, int] = {}
        for term, eid, prio in compiled_tokens:
            if term in working:
                if eid is not None:
                    sc = len(term) + prio
                    if sc > scores.get(eid, 0):
                        scores[eid] = sc
                working = working.replace(term, "\u0000" * len(term))
        return [eid for eid, _ in sorted(scores.items(), key=lambda x: (-x[1], x[0]))[:limit]]

    return match


def classify_regions(text: str, template_id: int, game_id: str | None) -> list[str]:
    found: list[str] = []
    for rid, kws in REGION_KEYWORDS.items():
        if any(kw in text for kw in kws):
            found.append(rid)

    default_reg = TEMPLATE_DEFAULT_REGION.get(template_id, "continental")
    if game_id in ("sora_fc", "sora_sc", "sora_3rd"):
        default_reg = "liberl"
    elif game_id in ("zero", "ao"):
        default_reg = "crossbell"
    elif game_id in ("sen1", "sen2", "sen3", "sen4"):
        default_reg = "erebonia"
    elif game_id in ("kuro1", "kuro2", "kai"):
        default_reg = "calvard"

    if not found:
        return [default_reg]

    # Put template/game primary region first when present so parallel view places it cleanly
    if default_reg in found and found[0] != default_reg:
        found.remove(default_reg)
        found.insert(0, default_reg)
    elif template_id in (14983, 15222, 15226, 39699) and default_reg not in found:
        # For game-specific arcs (e.g. Kuro II / Kai diary entries without repeating "卡尔瓦德"), anchor primary nation
        found.insert(0, default_reg)
    return found


def classify_category(text: str, game_id: str | None) -> str:
    if any(k in text for k in ("至宝", "大崩坏", "方舟", "大树", "异界化", "星杯", "巨硕黄昏", "盐之桩", "影之国", "泛魔化", "大重置", "创世", "魔装鬼", "骑神", "相克", "诅咒", "虚白焉庭")):
        return "sept_terrion"
    if any(k in text for k in ("战役", "战争", "开战", "内战", "政变", "袭击", "暗杀", "惨案", "猎兵", "占领", "要塞", "列车炮", "轰炸", "爆炸", "阵亡", "枪击", "起兵")):
        return "war"
    if any(k in text for k in ("导力器", "导力革命", "导力网络", "飞行船", "巡洋舰", "战舰", "导力装甲", "魔煌", "财团", "轨道", "宇宙军", "卫星", "摘星者", "Xipha", "RAMDA", "空洞核心", "发明")):
        return "tech"
    if any(k in text for k in ("结社", "噬身之蛇", "执行者", "使徒", "教团", "黑之工房", "阿玛塔", "庭园", "星杯骑士", "守护骑士", "鲁巴彻", "黑月")):
        return "society"
    if any(k in text for k in ("建国", "共和国", "自治州", "条约", "通商会议", "议会", "独立宣言", "大统领", "大总统", "总统", "选举", "总动员", "革命", "即位", "登基", "总督", "市长", "议长", "教会", "七耀历")):
        return "politics"
    return "story" if game_id else "politics"


def classify_importance_and_title(text: str, date_obj: dict, game_id: str | None, matched_milestones: set[str]):
    for substr, m_title, m_cat in MILESTONE_RULES:
        if substr in text and m_title not in matched_milestones:
            matched_milestones.add(m_title)
            return "milestone", m_title, m_cat

    # Major events: ancient/early pivotal moments, key births/foundations, major game climax beats
    major_signals = (
        "诞生", "成立", "创立", "建立", "建国", "设立", "颁布", "签署", "独立",
        "宣战", "终结", "崩坏", "伏诛", "政变", "惨案", "战役", "通商会议",
        "成为启动者", "启动者", "大统领", "总督", "执行者", "使徒", "守护骑士",
        "星杯骑士", "晋升", "入学", "毕业", "回归", "去世", "复活", "失踪",
        "解放", "攻防战", "首映", "升空", "核爆", "歼灭",
    )
    if date_obj["epoch"] in ("pre_collapse", "dark_age"):
        return "major", None, None
    if len(text) >= 95 and any(sig in text for sig in major_signals):
        return "major", None, None
    if not game_id and any(sig in text for sig in ("成立", "创立", "建立", "设立", "战役", "惨案", "革命", "导力", "独立")):
        return "major", None, None
    return "detail", None, None


def main() -> int:
    with open(RAW_PATH, "r", encoding="utf-8") as f:
        raw_templates = json.load(f)
    with open(ZEMURIA_PATH, "r", encoding="utf-8") as f:
        zemuria = json.load(f)

    match_entities = build_entity_matcher(zemuria.get("entities", []))

    events: list[dict] = []
    games_map: dict[str, dict] = {}
    matched_milestones: set[str] = set()
    event_seq = 0

    for tpl in raw_templates:
        tid = tpl["templateId"]
        current_game_id: str | None = None
        in_ancient_section = tid == 15232
        last_date: dict | None = None
        kuro2_causal_step = 0

        for idx, card in enumerate(tpl["cards"]):
            meta = card.get("item_meta", "").strip()
            title = card.get("item_title", "").strip()
            desc = card.get("item_desc", "").strip()
            img_url = card.get("item_image_url", "").strip()

            # Divider card
            if title and not desc:
                if "暗黑时代" in title:
                    in_ancient_section = False
                    last_date = {"epoch": "dark_age", "tieBreaker": 0}
                if title in GAME_DIVIDER_MAP:
                    gid, sub, yr_label, reg_id, accent, gorder = GAME_DIVIDER_MAP[title]
                    current_game_id = gid
                    games_map[gid] = {
                        "id": gid,
                        "title": title,
                        "subtitle": sub,
                        "yearLabel": yr_label,
                        "eraId": "modern_arcs",
                        "regionId": reg_id,
                        "logoUrl": img_url or None,
                        "accent": accent,
                        "anchorSortKey": 0,
                        "order": gorder,
                    }
                continue

            if not desc:
                continue

            event_seq += 1
            override = EXACT_CARD_DATE_OVERRIDES.get((tid, idx))
            if override is not None:
                date_obj = dict(override)
            elif meta:
                date_obj = parse_meta_date(meta, in_ancient_section, tie=10)
            else:
                if last_date is None:
                    # Fallback if first card had no meta
                    date_obj = {
                        "epoch": "pre_collapse" if in_ancient_section else "septian",
                        "tieBreaker": 10,
                    }
                else:
                    date_obj = dict(last_date)
                    date_obj.pop("displayOverride", None)
                    date_obj["tieBreaker"] = min(999, int(date_obj.get("tieBreaker", 10)) + 10)

            # Kuro II Act III causal rewind sequence (Template 39699 #111..#137: S.1209-03-20..22)
            # Start tieBreaker at 110 so cards #106..#110 (3/20 with ties 10..50) stay strictly before #111..#137
            if tid == 39699 and 111 <= idx <= 137:
                kuro2_causal_step += 1
                date_obj["sortDayHint"] = 20
                date_obj["tieBreaker"] = 100 + kuro2_causal_step * 10
                if not date_obj.get("branchLabel") and last_date and last_date.get("branchLabel") and idx != 137:
                    date_obj["branchLabel"] = last_date["branchLabel"]

            # Pre-collapse / dark_age monotonic tieBreaker
            if date_obj["epoch"] in ("pre_collapse", "dark_age"):
                if last_date and last_date["epoch"] == date_obj["epoch"]:
                    date_obj["tieBreaker"] = min(999, int(last_date.get("tieBreaker", 0)) + 10)
                else:
                    date_obj["tieBreaker"] = 10

            # Avoid duplicate tieBreaker when consecutive cards share exact same parsed date
            if (
                last_date
                and not (tid == 39699 and 111 <= idx <= 137)
                and compute_sort_key(date_obj) <= compute_sort_key(last_date)
                and date_obj.get("epoch") == last_date.get("epoch")
                and date_obj.get("year") == last_date.get("year")
                and date_obj.get("month") == last_date.get("month")
                and date_obj.get("day") == last_date.get("day")
            ):
                date_obj["tieBreaker"] = min(999, int(last_date.get("tieBreaker", 0)) + 10)

            last_date = dict(date_obj)
            era_id = derive_era(date_obj)
            sort_key = compute_sort_key(date_obj)
            region_ids = classify_regions(desc, tid, current_game_id)
            imp, auto_title, forced_cat = classify_importance_and_title(
                desc, date_obj, current_game_id, matched_milestones
            )
            cat = forced_cat or classify_category(desc, current_game_id)
            entity_ids = match_entities(f"{auto_title or ''} {desc}")

            ev_record = {
                "id": f"ev_{tid}_{idx:03d}",
                "date": date_obj,
                "sortKey": sort_key,
                "eraId": era_id,
                "bodyMd": desc,
                "category": cat,
                "importance": imp,
                "regionIds": region_ids,
                "entityIds": entity_ids,
                "status": "published",
            }
            if auto_title:
                ev_record["title"] = auto_title
            if current_game_id:
                ev_record["gameId"] = current_game_id
            events.append(ev_record)

            if current_game_id and games_map[current_game_id]["anchorSortKey"] == 0:
                games_map[current_game_id]["anchorSortKey"] = sort_key

    # Final deterministic chronological sort
    events.sort(key=lambda e: (e["sortKey"], e["id"]))
    games = sorted(games_map.values(), key=lambda g: g["order"])
    for g in games:
        if g["logoUrl"] is None:
            del g["logoUrl"]

    dataset = {
        "schemaVersion": 1,
        "version": 1,
        "updatedAt": "2026-12-23T08:00:00Z",
        "updatedBy": "history-seed-builder",
        "eras": ERAS,
        "regions": REGIONS,
        "games": games,
        "events": events,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(dataset, f, ensure_ascii=False, indent=2)

    imp_counts = Counter(e["importance"] for e in events)
    era_counts = Counter(e["eraId"] for e in events)
    reg_counts = Counter(e["regionIds"][0] for e in events)
    linked_events = sum(1 for e in events if e["entityIds"])
    print(f"Wrote {OUT_PATH}")
    print(f"  Events: {len(events)}, Games: {len(games)}, Linked with entities: {linked_events}/{len(events)}")
    print(f"  Importance: {dict(imp_counts)}")
    print(f"  Eras: {dict(era_counts)}")
    print(f"  Primary Regions: {dict(reg_counts)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
