"""Historical correctness rate baseline fit strictly on the training split."""

from __future__ import annotations

from typing import Any, Dict, List


class MajorityRateBaseline:
    """Laplace-smoothed per-KC correctness rate predictor (fit on `train` split only)."""

    def __init__(self, smoothing_alpha: float = 1.0) -> None:
        self.alpha = float(smoothing_alpha)
        self.global_rate: float = 0.5
        self.kc_rates: Dict[str, float] = {}

    def fit(self, train_students: List[Dict[str, Any]]) -> "MajorityRateBaseline":
        total_pos = 0
        total_cnt = 0
        counts: Dict[str, List[int]] = {}
        for stu in train_students:
            for ev in stu.get("interactions", []):
                kc = str(ev["kc_stable_key"])
                y = 1 if int(ev["is_correct"]) == 1 else 0
                total_pos += y
                total_cnt += 1
                if kc not in counts:
                    counts[kc] = [0, 0]
                counts[kc][0] += y
                counts[kc][1] += 1

        self.global_rate = (total_pos + self.alpha) / (total_cnt + 2.0 * self.alpha) if total_cnt > 0 else 0.5
        self.kc_rates = {
            kc: (pos + self.alpha) / (cnt + 2.0 * self.alpha)
            for kc, (pos, cnt) in counts.items()
        }
        return self

    def predict_student_steps(self, student: Dict[str, Any]) -> List[float]:
        return [
            float(self.kc_rates.get(str(ev["kc_stable_key"]), self.global_rate))
            for ev in student.get("interactions", [])
        ]
