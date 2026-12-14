"""PyTorch Deep Knowledge Tracing (DKT) LSTM model with strict next-step indexing."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple
import torch
import torch.nn as nn


class DktLstmModel(nn.Module):
    """Standard LSTM-based Deep Knowledge Tracing model parametrized by dynamic vocabulary size K."""

    def __init__(
        self,
        num_kcs: int,
        embedding_dim: int = 64,
        hidden_dim: int = 128,
        num_layers: int = 1,
        dropout: float = 0.2,
    ) -> None:
        super().__init__()
        if num_kcs < 1:
            raise ValueError("num_kcs must be >= 1")
        self.num_kcs = int(num_kcs)
        self.embedding_dim = int(embedding_dim)
        self.hidden_dim = int(hidden_dim)
        self.num_layers = int(num_layers)
        self.dropout_rate = float(dropout)

        # Token layout:
        #   0          -> padding_idx
        #   1 .. K     -> (kc_idx, incorrect)
        #   K+1 .. 2K  -> (kc_idx, correct)
        #   2K + 1     -> <BOS> start token (used at step 0 before observing first response)
        self.bos_token_id = 2 * self.num_kcs + 1
        self.vocab_input_size = 2 * self.num_kcs + 2

        self.embedding = nn.Embedding(self.vocab_input_size, self.embedding_dim, padding_idx=0)
        lstm_dropout = self.dropout_rate if self.num_layers > 1 else 0.0
        self.lstm = nn.LSTM(
            input_size=self.embedding_dim,
            hidden_size=self.hidden_dim,
            num_layers=self.num_layers,
            batch_first=True,
            dropout=lstm_dropout,
        )
        self.dropout = nn.Dropout(self.dropout_rate)
        self.head = nn.Linear(self.hidden_dim, self.num_kcs)

    def encode_interaction(self, kc_idx: int, is_correct: int) -> int:
        if kc_idx < 0 or kc_idx >= self.num_kcs:
            raise ValueError(f"kc_idx {kc_idx} out of range [0, {self.num_kcs - 1}]")
        correct_bit = 1 if int(is_correct) == 1 else 0
        return kc_idx + correct_bit * self.num_kcs + 1

    def forward(
        self,
        token_ids: torch.Tensor,
        hx: Optional[Tuple[torch.Tensor, torch.Tensor]] = None,
    ) -> Tuple[torch.Tensor, Tuple[torch.Tensor, torch.Tensor]]:
        emb = self.embedding(token_ids)
        out, next_hx = self.lstm(emb, hx)
        out = self.dropout(out)
        logits = self.head(out)
        return logits, next_hx

    @torch.no_grad()
    def initial_state_and_probs(self, device: torch.device | str = "cpu") -> Tuple[Tuple[torch.Tensor, torch.Tensor], torch.Tensor]:
        """Run <BOS> through the LSTM to obtain initial hidden state before event 0."""
        was_training = self.training
        self.eval()
        try:
            bos = torch.tensor([[self.bos_token_id]], dtype=torch.long, device=device)
            logits, hx = self.forward(bos, None)
            probs = torch.sigmoid(logits[0, -1])
            return hx, probs
        finally:
            if was_training:
                self.train()

    @torch.no_grad()
    def step_tokens(
        self,
        interaction_tokens: Sequence[int],
        hx: Optional[Tuple[torch.Tensor, torch.Tensor]] = None,
        device: torch.device | str = "cpu",
    ) -> Tuple[Tuple[torch.Tensor, torch.Tensor], torch.Tensor]:
        """Advance LSTM incrementally by observing new already-graded interaction tokens."""
        was_training = self.training
        self.eval()
        try:
            if hx is None:
                hx, init_probs = self.initial_state_and_probs(device=device)
                if not interaction_tokens:
                    return hx, init_probs
            elif not interaction_tokens:
                # Recompute logits cleanly from current top-layer hidden state
                h_top = hx[0][-1, 0]  # [hidden_dim]
                probs = torch.sigmoid(self.head(h_top))
                return hx, probs

            toks = torch.tensor([list(interaction_tokens)], dtype=torch.long, device=device)
            logits, next_hx = self.forward(toks, hx)
            probs = torch.sigmoid(logits[0, -1])
            return next_hx, probs
        finally:
            if was_training:
                self.train()

    @torch.no_grad()
    def replay_interactions(
        self,
        interaction_tokens: Sequence[int],
        device: torch.device | str = "cpu",
    ) -> Tuple[Tuple[torch.Tensor, torch.Tensor], torch.Tensor, List[torch.Tensor]]:
        """Run full history `[<BOS>, x_0, ..., x_{T-1}]` from zero state.

        Returns `(final_hx, final_next_step_probs, per_step_pre_observation_probs)`.
        Note: `per_step_pre_observation_probs[t]` is the predicted correctness probability BEFORE
        observing token `t` (output at position `t` from `[<BOS>, x_0, ..., x_{t-1}]`).
        """
        was_training = self.training
        self.eval()
        try:
            seq = [self.bos_token_id] + list(interaction_tokens)
            inp = torch.tensor([seq], dtype=torch.long, device=device)
            logits, final_hx = self.forward(inp, None)
            all_probs = torch.sigmoid(logits[0])  # [T + 1, K]
            per_step_probs = [all_probs[i] for i in range(len(interaction_tokens))]
            final_probs = all_probs[-1]
            return final_hx, final_probs, per_step_probs
        finally:
            if was_training:
                self.train()


def serialize_hidden_state(hx: Tuple[torch.Tensor, torch.Tensor]) -> Dict[str, Any]:
    h_n, c_n = hx
    return {
        "h": h_n.detach().cpu().to(torch.float32).tolist(),
        "c": c_n.detach().cpu().to(torch.float32).tolist(),
    }


def deserialize_hidden_state(
    payload: Optional[Dict[str, Any]],
    num_layers: int,
    hidden_dim: int,
    device: torch.device | str = "cpu",
) -> Optional[Tuple[torch.Tensor, torch.Tensor]]:
    if not payload or not isinstance(payload, dict):
        return None
    h_raw = payload.get("h")
    c_raw = payload.get("c")
    if h_raw is None or c_raw is None:
        return None
    h_t = torch.tensor(h_raw, dtype=torch.float32, device=device)
    c_t = torch.tensor(c_raw, dtype=torch.float32, device=device)
    expected = (num_layers, 1, hidden_dim)
    if tuple(h_t.shape) != expected or tuple(c_t.shape) != expected:
        raise ValueError(f"Hidden state shape mismatch: got {tuple(h_t.shape)} / {tuple(c_t.shape)}, expected {expected}")
    return h_t, c_t
