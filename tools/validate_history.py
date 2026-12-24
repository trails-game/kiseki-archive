#!/usr/bin/env python3
"""Validates schema, sortKey determinism, chronological ordering, and entity references for data/history.latest.json."""

import json
import os
import sys
from collections import Counter

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HISTORY_PATH = os.path.join(REPO_ROOT, "data", "history.latest.json")
ZEMURIA_PATH = os.path.join(REPO_ROOT, "data", "zemuria.latest.json")

EPOCH_CODE = {"pre_collapse": 0, "dark_age": 1, "septian": 2}
SEASON_SLOT = {"spring": 7, "summer": 13, "autumn": 19, "winter": 25}
VALID_ERAS = {"ancient", "early_septian", "post_orbal", "modern_arcs"}
VALID_REGIONS = {"liberl", "crossbell", "erebonia", "calvard", "continental"}
VALID_CATEGORIES = {"sept_terrion", "war", "politics", "tech", "society", "story"}
VALID_IMPORTANCE = {"milestone", "major", "detail"}


def clamp(v: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, int(v)))


def compute_sort_key(date_obj: dict) -> int:
    epoch_code = EPOCH_CODE.get(date_obj.get("epoch", ""), 2)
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


def main() -> int:
    if not os.path.isfile(HISTORY_PATH):
        print(f"ERROR: History dataset not found at {HISTORY_PATH}", file=sys.stderr)
        return 1
    if not os.path.isfile(ZEMURIA_PATH):
        print(f"ERROR: Relation dataset not found at {ZEMURIA_PATH}", file=sys.stderr)
        return 1

    with open(HISTORY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    with open(ZEMURIA_PATH, "r", encoding="utf-8") as f:
        zemuria = json.load(f)

    valid_entities = {e["id"] for e in zemuria.get("entities", [])}
    eras = data.get("eras", [])
    regions = data.get("regions", [])
    games = data.get("games", [])
    events = data.get("events", [])

    if not eras or not regions or not games or not events:
        print("ERROR: eras, regions, games, and events must all be non-empty.", file=sys.stderr)
        return 1

    game_ids = {g["id"] for g in games}
    seen_ids = set()
    prev_pair = None

    for idx, ev in enumerate(events):
        eid = ev.get("id", "")
        if not eid or eid in seen_ids:
            print(f"ERROR: Invalid or duplicate event id at index {idx}: {eid!r}", file=sys.stderr)
            return 1
        seen_ids.add(eid)

        date_obj = ev.get("date")
        if not isinstance(date_obj, dict) or date_obj.get("epoch") not in EPOCH_CODE:
            print(f"ERROR: Event {eid} has invalid date object: {date_obj!r}", file=sys.stderr)
            return 1

        expected_sk = compute_sort_key(date_obj)
        if ev.get("sortKey") != expected_sk:
            print(f"ERROR: Event {eid} sortKey={ev.get('sortKey')} != expected {expected_sk}", file=sys.stderr)
            return 1

        pair = (expected_sk, eid)
        if prev_pair is not None and pair < prev_pair:
            print(f"ERROR: Events out of chronological order at {eid}: {pair} < {prev_pair}", file=sys.stderr)
            return 1
        prev_pair = pair

        if ev.get("eraId") not in VALID_ERAS:
            print(f"ERROR: Event {eid} invalid eraId: {ev.get('eraId')!r}", file=sys.stderr)
            return 1
        if ev.get("category") not in VALID_CATEGORIES:
            print(f"ERROR: Event {eid} invalid category: {ev.get('category')!r}", file=sys.stderr)
            return 1
        if ev.get("importance") not in VALID_IMPORTANCE:
            print(f"ERROR: Event {eid} invalid importance: {ev.get('importance')!r}", file=sys.stderr)
            return 1
        rids = ev.get("regionIds", [])
        if not rids or any(r not in VALID_REGIONS for r in rids):
            print(f"ERROR: Event {eid} invalid regionIds: {rids!r}", file=sys.stderr)
            return 1
        gid = ev.get("gameId")
        if gid is not None and gid not in game_ids:
            print(f"ERROR: Event {eid} unknown gameId: {gid!r}", file=sys.stderr)
            return 1
        if not str(ev.get("bodyMd", "")).strip():
            print(f"ERROR: Event {eid} has empty bodyMd.", file=sys.stderr)
            return 1
        for ent_id in ev.get("entityIds", []):
            if ent_id not in valid_entities:
                print(f"ERROR: Event {eid} references unknown entityId: {ent_id!r}", file=sys.stderr)
                return 1

    # Check Sen III typo regression specifically
    for ev in events:
        if ev.get("gameId") == "sen3" and ev["date"].get("year") == 1205:
            print(f"ERROR: Unfixed Sen III 1205 typo on {ev['id']}", file=sys.stderr)
            return 1

    # H2 guard: Kuro II cards 106..137 must preserve exact source order without interleaving
    kuro2_seq = [
        int(ev["id"].split("_")[-1])
        for ev in events
        if ev["id"].startswith("ev_39699_") and 106 <= int(ev["id"].split("_")[-1]) <= 137
    ]
    if kuro2_seq != sorted(kuro2_seq):
        print(f"ERROR: Kuro II 3/20..3/22 rewind events interleaved: {kuro2_seq}", file=sys.stderr)
        return 1

    # H3 guard: ensure '克洛斯贝尔' does not false-match Crow Armbrust ('克洛')
    ev_by_id = {ev["id"]: ev for ev in events}
    if "ev_15222_001" in ev_by_id and "crow-armbrust" in ev_by_id["ev_15222_001"].get("entityIds", []):
        print("ERROR: False positive crow-armbrust link on Crossbell event ev_15222_001", file=sys.stderr)
        return 1

    era_milestones = Counter(e["eraId"] for e in events if e["importance"] in ("milestone", "major"))
    for era_id in VALID_ERAS:
        if era_milestones[era_id] < 3:
            print(f"ERROR: Era {era_id} has too few milestone/major events ({era_milestones[era_id]})", file=sys.stderr)
            return 1

    print(
        f"PASS: Validated {len(events)} history events across {len(eras)} eras, "
        f"{len(regions)} regions, {len(games)} games; "
        f"core highlights={sum(era_milestones.values())}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
