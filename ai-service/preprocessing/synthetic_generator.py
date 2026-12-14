"""Deterministic synthetic dataset & EdNet-KT1 CSV fixture generator for verification only."""

from __future__ import annotations

import csv
import math
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from preprocessing.ednet.pipeline import build_vocabulary, split_by_student

# Canonical 44 assessable TOEIC L&R stable keys seeded in `seedSystemCatalog.mjs` (`ENG_CORE` v1.0)
TOEIC_LR_44_KCS: List[Tuple[str, str]] = [
    ("ENG.GRAM.WORD_CLASS", "PART_5"),
    ("ENG.GRAM.SENTENCE_STRUCT", "PART_5"),
    ("ENG.GRAM.VERB_TENSE", "PART_5"),
    ("ENG.GRAM.SV_AGREEMENT", "PART_5"),
    ("ENG.GRAM.VOICE_PASSIVE", "PART_5"),
    ("ENG.GRAM.PRONOUN", "PART_5"),
    ("ENG.GRAM.PREPOSITION", "PART_5"),
    ("ENG.GRAM.CONJUNCTION", "PART_6"),
    ("ENG.GRAM.REL_CLAUSE", "PART_5"),
    ("ENG.GRAM.ADV_CLAUSE", "PART_6"),
    ("ENG.GRAM.CONDITIONAL", "PART_5"),
    ("ENG.GRAM.COMPARISON", "PART_5"),
    ("ENG.GRAM.INFINITIVE_GERUND", "PART_5"),
    ("ENG.GRAM.MODAL_VERB", "PART_6"),
    ("ENG.VOCAB.BASIC", "PART_1"),
    ("ENG.VOCAB.TOPIC", "PART_5"),
    ("ENG.VOCAB.CONTEXT", "PART_6"),
    ("ENG.VOCAB.COLLOCATION", "PART_5"),
    ("ENG.VOCAB.WORD_FORM", "PART_5"),
    ("ENG.VOCAB.SYNONYM", "PART_7"),
    ("ENG.VOCAB.ANTONYM", "PART_7"),
    ("ENG.VOCAB.PHRASAL_VERB", "PART_6"),
    ("ENG.LIST.KEYWORD", "PART_1"),
    ("ENG.LIST.PHONETIC_WORD", "PART_1"),
    ("ENG.LIST.MAIN_IDEA", "PART_3"),
    ("ENG.LIST.DETAIL", "PART_3"),
    ("ENG.LIST.QUESTION_INTENT", "PART_2"),
    ("ENG.LIST.DIRECT_RESPONSE", "PART_2"),
    ("ENG.LIST.INDIRECT_RESPONSE", "PART_2"),
    ("ENG.LIST.INFERENCE", "PART_3"),
    ("ENG.LIST.SPEAKER_PURPOSE", "PART_4"),
    ("ENG.LIST.COMM_CONTEXT", "PART_4"),
    ("ENG.LIST.MULTI_SPEAKER", "PART_3"),
    ("ENG.LIST.INFO_LINKING", "PART_4"),
    ("ENG.READ.MAIN_IDEA", "PART_7"),
    ("ENG.READ.DETAIL", "PART_7"),
    ("ENG.READ.SKIMMING", "PART_7"),
    ("ENG.READ.SCANNING", "PART_7"),
    ("ENG.READ.INFERENCE", "PART_7"),
    ("ENG.READ.VOCAB_IN_CONTEXT", "PART_7"),
    ("ENG.READ.TEXT_PURPOSE", "PART_6"),
    ("ENG.READ.SENTENCE_COHESION", "PART_6"),
    ("ENG.READ.PARAGRAPH_COHESION", "PART_7"),
    ("ENG.READ.CROSS_TEXT", "PART_7"),
]


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, x))))


def generate_synthetic_dataset(
    *,
    num_students: int = 240,
    min_seq_len: int = 40,
    max_seq_len: int = 85,
    kc_pairs: Optional[List[Tuple[str, str]]] = None,
    profile_code: str = "TOEIC_LR",
    taxonomy_code: str = "ENG_CORE",
    seed: int = 42,
) -> Dict[str, Any]:
    """Generate controlled synthetic student trajectories with realistic learning curves,
    skill-level correlation, bundle passages (`PART_3/4/6/7`), and student-level splits.

    IMPORTANT: Intended ONLY for software/ML pipeline verification; NOT proof of real-world accuracy.
    """
    rng = random.Random(seed)
    active_pairs = kc_pairs if kc_pairs else TOEIC_LR_44_KCS
    vocab = build_vocabulary(
        [k for k, _ in active_pairs],
        profile_code=profile_code,
        taxonomy_code=taxonomy_code,
        vocab_version="1.0",
    )
    part_by_kc = {k: p for k, p in active_pairs}
    k_keys = vocab["kc_stable_keys"]
    bundle_parts = {"PART_3", "PART_4", "PART_6", "PART_7"}

    students: List[Dict[str, Any]] = []
    base_ts = 1_760_000_000_000

    for s_idx in range(num_students):
        sid = f"syn_stu_{s_idx:04d}"
        seq_len = rng.randint(min_seq_len, max_seq_len)
        # Global learner aptitude + per-KC initial knowledge state + KC mastery momentum
        aptitude = rng.gauss(0.0, 0.85)
        skill_theta = {
            k: max(-2.2, min(2.2, aptitude + rng.gauss(0.0, 0.65)))
            for k in k_keys
        }
        interactions: List[Dict[str, Any]] = []
        t = 0
        bundle_seq = 0
        while t < seq_len:
            anchor_kc = rng.choice(k_keys)
            dim_part = part_by_kc.get(anchor_kc, "PART_5")
            if dim_part in bundle_parts and (seq_len - t) >= 3:
                bundle_seq += 1
                bid = f"bnd_{s_idx}_{bundle_seq}"
                same_part_kcs = [k for k in k_keys if part_by_kc.get(k) == dim_part]
                group_size = min(3, seq_len - t)
                chosen_kcs = [rng.choice(same_part_kcs) for _ in range(group_size)]
            else:
                bid = None
                chosen_kcs = [anchor_kc]

            for kc in chosen_kcs:
                theta = skill_theta[kc]
                # Realistic BKT/IRT hybrid emission: guess ~0.18, slip ~0.08
                p_know = _sigmoid(theta)
                p_corr = p_know * 0.92 + (1.0 - p_know) * 0.18
                y = 1 if rng.random() < p_corr else 0
                interactions.append(
                    {
                        "kc_stable_key": kc,
                        "is_correct": y,
                        "dimension_part": part_by_kc.get(kc, dim_part),
                        "bundle_id": bid,
                        "timestamp": base_ts + t * 45_000,
                        "sequence_index": t,
                    }
                )
                # Learning progression step (slightly higher gain when practicing)
                skill_theta[kc] = min(3.0, skill_theta[kc] + (0.28 if y == 1 else 0.14))
                t += 1

        students.append({"student_id": sid, "interactions": interactions})

    splits = split_by_student(students, seed=seed)
    return {
        "dataset_origin": "SYNTHETIC",
        "license_scope": "INTERNAL_PROPRIETARY",
        "allow_production": False,
        "seed": seed,
        "vocabulary": vocab,
        "splits": splits,
    }


def write_ednet_schema_csv_fixture(
    target_dir: Path | str,
    *,
    num_students: int = 90,
    min_seq_len: int = 35,
    max_seq_len: int = 65,
    seed: int = 123,
) -> Path:
    """Create a realistic local EdNet-KT1 + `contents/questions.csv` directory for schema & pipeline tests."""
    rng = random.Random(seed)
    root = Path(target_dir)
    contents_dir = root / "contents"
    kt1_dir = root / "KT1"
    contents_dir.mkdir(parents=True, exist_ok=True)
    kt1_dir.mkdir(parents=True, exist_ok=True)

    # 70 questions across Part 1..7, including multi-question bundles in Parts 3,4,6,7
    choices = ["a", "b", "c", "d"]
    questions: List[Dict[str, Any]] = []
    q_counter = 1
    b_counter = 1
    for part in range(1, 8):
        if part in (3, 4, 6, 7):
            for _ in range(4):
                bid = f"b{b_counter:04d}"
                b_counter += 1
                for _child in range(3):
                    questions.append(
                        {
                            "question_id": f"q{q_counter:05d}",
                            "bundle_id": bid,
                            "explanation_id": f"e{q_counter:05d}",
                            "correct_answer": rng.choice(choices),
                            "part": part,
                            "tags": f"{100 + part};{200 + (q_counter % 9)}",
                        }
                    )
                    q_counter += 1
        else:
            for _ in range(8):
                bid = f"b{b_counter:04d}"
                b_counter += 1
                questions.append(
                    {
                        "question_id": f"q{q_counter:05d}",
                        "bundle_id": bid,
                        "explanation_id": f"e{q_counter:05d}",
                        "correct_answer": rng.choice(choices),
                        "part": part,
                        "tags": f"{100 + part}",
                    }
                )
                q_counter += 1

    with (contents_dir / "questions.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=["question_id", "bundle_id", "explanation_id", "correct_answer", "part", "tags"])
        writer.writeheader()
        writer.writerows(questions)

    base_ts = 1_560_000_000_000
    for s_idx in range(num_students):
        u_path = kt1_dir / f"u{s_idx + 1:04d}.csv"
        part_theta = {p: rng.gauss(0.0, 0.7) for p in range(1, 8)}
        n_steps = rng.randint(min_seq_len, max_seq_len)
        rows: List[Dict[str, Any]] = []
        for step in range(n_steps):
            q = rng.choice(questions)
            p = q["part"]
            p_know = _sigmoid(part_theta[p])
            p_corr = p_know * 0.90 + (1.0 - p_know) * 0.22
            if rng.random() < 0.03:
                # Inject realistic blank/unanswered row for cleaning validation
                user_ans = ""
            elif rng.random() < p_corr:
                user_ans = q["correct_answer"]
                part_theta[p] = min(2.5, part_theta[p] + 0.16)
            else:
                wrong = [c for c in choices if c != q["correct_answer"]]
                user_ans = rng.choice(wrong)
                part_theta[p] = min(2.5, part_theta[p] + 0.06)

            rows.append(
                {
                    "timestamp": base_ts + step * 30_000,
                    "solving_id": step + 1,
                    "question_id": q["question_id"],
                    "user_answer": user_ans,
                    "elapsed_time": rng.randint(8000, 55000),
                }
            )
        # Shuffle a bit to test timestamp chronological re-sorting in pipeline
        rng.shuffle(rows)
        with u_path.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=["timestamp", "solving_id", "question_id", "user_answer", "elapsed_time"])
            writer.writeheader()
            writer.writerows(rows)

    return root
