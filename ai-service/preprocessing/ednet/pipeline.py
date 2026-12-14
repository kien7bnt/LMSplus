"""11-step EdNet-KT1 + Contents preprocessing pipeline with zero student/future leakage."""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from preprocessing.ednet.license_guard import EDNET_LICENSE_NAME, EDNET_REQUIRED_LICENSE_SCOPE, assert_ednet_research_only


EDNET_PART_KEYS = {
    1: "TOEIC.PART_1",
    2: "TOEIC.PART_2",
    3: "TOEIC.PART_3",
    4: "TOEIC.PART_4",
    5: "TOEIC.PART_5",
    6: "TOEIC.PART_6",
    7: "TOEIC.PART_7",
}


def build_vocabulary(
    kc_keys: List[str],
    *,
    profile_code: str = "TOEIC_LR",
    taxonomy_code: str = "ENG_CORE",
    vocab_version: str = "1.0",
) -> Dict[str, Any]:
    ordered = sorted({str(k).strip() for k in kc_keys if str(k).strip()})
    kc_to_idx = {k: i for i, k in enumerate(ordered)}
    idx_to_kc = {str(i): k for i, k in enumerate(ordered)}
    return {
        "vocab_version": vocab_version,
        "profile_code": profile_code,
        "taxonomy_code": taxonomy_code,
        "num_kcs": len(ordered),
        "kc_stable_keys": ordered,
        "kc_to_idx": kc_to_idx,
        "idx_to_kc": idx_to_kc,
    }


def split_by_student(
    students: List[Dict[str, Any]],
    *,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> Dict[str, List[Dict[str, Any]]]:
    """Deterministic split strictly at student boundary (zero student/bundle leakage across splits)."""
    ordered = sorted(students, key=lambda s: str(s["student_id"]))
    rng = random.Random(seed)
    rng.shuffle(ordered)
    n = len(ordered)
    if n < 3:
        return {"train": ordered, "val": [], "test": []}

    n_train = max(1, int(round(n * train_ratio)))
    n_val = max(1, int(round(n * val_ratio)))
    if n_train + n_val >= n:
        n_train = max(1, n - 2)
        n_val = 1

    train = ordered[:n_train]
    val = ordered[n_train : n_train + n_val]
    test = ordered[n_train + n_val :]
    return {"train": train, "val": val, "test": test}


def load_ednet_questions(questions_csv_path: Path) -> Dict[str, Dict[str, Any]]:
    """Steps 1–2: Read and validate `contents/questions.csv` metadata."""
    questions: Dict[str, Dict[str, Any]] = {}
    with questions_csv_path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        required = {"question_id", "correct_answer", "part"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise ValueError(f"questions.csv missing required columns {required}, found {reader.fieldnames}")
        for row in reader:
            qid = str(row.get("question_id") or "").strip()
            ans = str(row.get("correct_answer") or "").strip().lower()
            if not qid or not ans:
                continue
            try:
                part_num = int(str(row.get("part") or "").strip())
            except ValueError:
                continue
            if part_num < 1 or part_num > 7:
                continue
            raw_tags = str(row.get("tags") or "").strip()
            tags = [t.strip() for t in raw_tags.split(";") if t.strip() and t.strip() != "-1"]
            questions[qid] = {
                "question_id": qid,
                "bundle_id": str(row.get("bundle_id") or "").strip() or None,
                "correct_answer": ans,
                "part": part_num,
                "tags": tags,
            }
    return questions


def run_ednet_preprocessing_pipeline(
    dataset_dir: Path | str,
    *,
    mapping_mode: str = "part",
    verified_tag_map: Optional[Dict[str, str]] = None,
    max_users: Optional[int] = None,
    min_interactions_per_user: int = 3,
    seed: int = 42,
    license_scope: str = EDNET_REQUIRED_LICENSE_SCOPE,
    allow_production: bool = False,
) -> Dict[str, Any]:
    """Execute the 11-step EdNet-KT1/Contents preprocessing pipeline safely.

    Never guesses unverified tag meanings: defaults to `part` (`PART_1..PART_7`) unless a verified
    `verified_tag_map` JSON dictionary is explicitly supplied.
    """
    license_meta = assert_ednet_research_only(
        license_scope=license_scope,
        allow_production=allow_production,
    )

    root = Path(dataset_dir)
    q_path = root / "contents" / "questions.csv"
    if not q_path.exists():
        q_path = root / "questions.csv"
    if not q_path.exists():
        raise FileNotFoundError(f"Could not find questions.csv in {root} or {root / 'contents'}")

    kt1_dir = root / "KT1"
    if not kt1_dir.exists():
        kt1_dir = root
    user_files = sorted(kt1_dir.glob("u*.csv"), key=lambda p: p.name)
    if max_users is not None and max_users > 0:
        user_files = user_files[:max_users]

    questions = load_ednet_questions(q_path)

    stats = {
        "user_files_scanned": len(user_files),
        "total_rows": 0,
        "dropped_missing_answer": 0,
        "dropped_unknown_question": 0,
        "dropped_unmapped_tag": 0,
        "dropped_short_users": 0,
        "valid_rows": 0,
        "unique_students": 0,
        "unique_bundles": 0,
    }

    students: List[Dict[str, Any]] = []
    seen_bundles: set[str] = set()
    used_kc_keys: set[str] = set()

    for uf in user_files:
        student_id = uf.stem
        raw_events: List[Tuple[int, int, str, Dict[str, Any]]] = []
        with uf.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                stats["total_rows"] += 1
                user_ans = str(row.get("user_answer") or "").strip().lower()
                if not user_ans or user_ans in {"null", "none", "-1"}:
                    stats["dropped_missing_answer"] += 1
                    continue
                qid = str(row.get("question_id") or "").strip()
                qmeta = questions.get(qid)
                if not qmeta:
                    stats["dropped_unknown_question"] += 1
                    continue

                part_num = qmeta["part"]
                dim_part = f"PART_{part_num}"
                kc_key: Optional[str] = None
                if mapping_mode == "verified_tag_map":
                    if not verified_tag_map:
                        raise ValueError("verified_tag_map must be provided when mapping_mode='verified_tag_map'")
                    for tag in qmeta["tags"]:
                        if tag in verified_tag_map:
                            kc_key = verified_tag_map[tag]
                            break
                    if not kc_key:
                        stats["dropped_unmapped_tag"] += 1
                        continue
                elif mapping_mode == "part":
                    kc_key = EDNET_PART_KEYS[part_num]
                else:
                    raise ValueError(f"Unsupported mapping_mode: {mapping_mode}")

                try:
                    ts = int(float(str(row.get("timestamp") or "0").strip()))
                except ValueError:
                    ts = 0
                try:
                    solving_id = int(str(row.get("solving_id") or "0").strip())
                except ValueError:
                    solving_id = 0

                is_correct = 1 if user_ans == qmeta["correct_answer"] else 0
                bundle_id = qmeta.get("bundle_id")
                if bundle_id:
                    seen_bundles.add(bundle_id)
                used_kc_keys.add(kc_key)

                raw_events.append(
                    (
                        ts,
                        solving_id,
                        qid,
                        {
                            "question_id": qid,
                            "kc_stable_key": kc_key,
                            "is_correct": is_correct,
                            "dimension_part": dim_part,
                            "bundle_id": bundle_id,
                            "timestamp": ts,
                        },
                    )
                )

        if len(raw_events) < min_interactions_per_user:
            stats["dropped_short_users"] += 1
            continue

        # Step 4: Sort strictly chronologically, keeping intra-bundle sequence deterministic
        raw_events.sort(key=lambda item: (item[0], item[1], item[2]))
        cleaned_events = []
        for idx, (_, _, _, ev) in enumerate(raw_events):
            ev_copy = dict(ev)
            ev_copy["sequence_index"] = idx
            cleaned_events.append(ev_copy)

        stats["valid_rows"] += len(cleaned_events)
        students.append({"student_id": student_id, "interactions": cleaned_events})

    stats["unique_students"] = len(students)
    stats["unique_bundles"] = len(seen_bundles)

    vocab_keys = sorted(used_kc_keys) if used_kc_keys else list(EDNET_PART_KEYS.values())
    vocabulary = build_vocabulary(
        vocab_keys,
        profile_code="TOEIC_LR",
        taxonomy_code="ENG_CORE" if mapping_mode == "verified_tag_map" else "EDNET_PART_GRANULARITY",
        vocab_version="1.0",
    )
    splits = split_by_student(students, seed=seed)

    return {
        "dataset_origin": "EDNET_PUBLIC_RESEARCH",
        "license_metadata": license_meta,
        "dataset_license": EDNET_LICENSE_NAME,
        "mapping_mode": mapping_mode,
        "stats": stats,
        "vocabulary": vocabulary,
        "splits": splits,
    }
