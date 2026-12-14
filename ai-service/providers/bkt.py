"""Python Bayesian Knowledge Tracing (BKT) baseline strictly matching Phase 2 equations."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple


DEFAULT_BKT_PARAMS: Dict[str, float] = {
    "p_init": 0.20,
    "p_learn": 0.06,
    "p_guess": 0.25,
    "p_slip": 0.15,
    "p_forget": 0.03,
    "max_prior": 0.95,
    "learn_on_incorrect_scale": 0.25,
}


def bkt_next_correctness(p_know: float, p_guess: float, p_slip: float) -> float:
    val = p_know * (1.0 - p_slip) + (1.0 - p_know) * p_guess
    return min(0.9999, max(0.0001, float(val)))


def bkt_step(p_prev: float, is_correct: int, params: Dict[str, float]) -> float:
    p_learn = float(params["p_learn"])
    p_guess = float(params["p_guess"])
    p_slip = float(params["p_slip"])
    p_forget = min(1.0, max(0.0, float(params.get("p_forget", 0.0))))
    max_prior = min(1.0, max(0.0, float(params.get("max_prior", 1.0))))
    incorrect_scale = min(1.0, max(0.0, float(params.get("learn_on_incorrect_scale", 1.0))))
    prior = min(max_prior, min(1.0, max(0.0, float(p_prev))))

    if int(is_correct) == 1:
        num = prior * (1.0 - p_slip)
        den = num + (1.0 - prior) * p_guess
    else:
        num = prior * p_slip
        den = num + (1.0 - prior) * (1.0 - p_guess)
    posterior = (num / den) if den > 0 else prior
    eff_learn = p_learn if int(is_correct) == 1 else (p_learn * incorrect_scale)
    p_next = posterior * (1.0 - p_forget) + (1.0 - posterior) * eff_learn
    return min(1.0, max(0.0, p_next))


class BktBaselinePredictor:
    """Standard 4-parameter BKT model for fair next-step evaluation against DKT."""

    def __init__(self, params: Optional[Dict[str, float]] = None) -> None:
        self.params = dict(params or DEFAULT_BKT_PARAMS)

    def fit(self, train_students: List[Dict[str, Any]], max_students: int = 120) -> "BktBaselinePredictor":
        """Fit shared BKT tuple strictly on `train` sequences by grid-searching Log Loss."""
        sample = train_students[:max_students]
        if not sample:
            return self

        best_loss = float("inf")
        best_tuple = dict(self.params)
        grid = [
            (pi, pt, pg, ps)
            for pi in (0.20, 0.35, 0.50, 0.65)
            for pt in (0.08, 0.15, 0.25)
            for pg in (0.15, 0.22)
            for ps in (0.08, 0.15)
            if (pg + ps) < 0.99
        ]
        for pi, pt, pg, ps in grid:
            cand = {"p_init": pi, "p_learn": pt, "p_guess": pg, "p_slip": ps}
            loss_sum = 0.0
            n_obs = 0
            for stu in sample:
                kc_p: Dict[str, float] = {}
                for ev in stu.get("interactions", []):
                    kc = str(ev["kc_stable_key"])
                    p_prev = kc_p.get(kc, pi)
                    y_hat = bkt_next_correctness(p_prev, pg, ps)
                    y = 1 if int(ev["is_correct"]) == 1 else 0
                    loss_sum += -(y * math.log(y_hat) + (1 - y) * math.log(1.0 - y_hat))
                    n_obs += 1
                    kc_p[kc] = bkt_step(p_prev, y, cand)
            avg_loss = loss_sum / max(1, n_obs)
            if avg_loss < best_loss:
                best_loss = avg_loss
                best_tuple = cand

        self.params = best_tuple
        return self

    def predict_student_steps(self, student: Dict[str, Any]) -> List[float]:
        """Score step `t` BEFORE updating posterior with `is_correct_t` (zero target leakage)."""
        pi = float(self.params["p_init"])
        pg = float(self.params["p_guess"])
        ps = float(self.params["p_slip"])
        kc_p: Dict[str, float] = {}
        preds: List[float] = []
        for ev in student.get("interactions", []):
            kc = str(ev["kc_stable_key"])
            p_prev = kc_p.get(kc, pi)
            preds.append(bkt_next_correctness(p_prev, pg, ps))
            kc_p[kc] = bkt_step(p_prev, int(ev["is_correct"]), self.params)
        return preds
