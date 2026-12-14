"""Dynamic Time Warping used to align sign sequences of different lengths."""

from __future__ import annotations

import numpy as np

DEFAULT_RESAMPLE = 32


def resample(sequence: np.ndarray, n: int = DEFAULT_RESAMPLE) -> np.ndarray:
    """Linearly resample a (frames, dims) sequence to exactly ``n`` rows."""
    seq = np.asarray(sequence, dtype=np.float32)
    if seq.ndim != 2:
        raise ValueError("sequence must be 2-D")
    if n < 2:
        raise ValueError("n must be >= 2")
    t = seq.shape[0]
    if t == n:
        return seq
    if t == 1:
        return np.repeat(seq, n, axis=0)
    src = np.linspace(0.0, 1.0, t, dtype=np.float64)
    dst = np.linspace(0.0, 1.0, n, dtype=np.float64)
    out = np.empty((n, seq.shape[1]), dtype=np.float32)
    for dim in range(seq.shape[1]):
        out[:, dim] = np.interp(dst, src, seq[:, dim].astype(np.float64))
    return out


def dtw_distance(a: np.ndarray, b: np.ndarray, band_ratio: float = 0.25) -> float:
    """Sakoe-Chiba banded DTW with path-length normalization.

    Smaller is better; 0.0 means identical sequences. The band keeps the cost
    linear-ish in sequence length, which matters for in-browser / CPU-only use.
    """
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    if a.ndim != 2 or b.ndim != 2:
        raise ValueError("both sequences must be 2-D")
    if a.shape[1] != b.shape[1]:
        raise ValueError("feature dimensions differ")
    n, m = a.shape[0], b.shape[0]
    if n == 0 or m == 0:
        return float("inf")

    band = max(2, int(round(band_ratio * max(n, m))))
    inf = float("inf")
    prev = np.full(m + 1, inf, dtype=np.float64)
    prev[0] = 0.0

    for i in range(1, n + 1):
        cur = np.full(m + 1, inf, dtype=np.float64)
        lo = max(1, i - band)
        hi = min(m, i + band)
        if lo > hi:
            prev = cur
            continue
        window = b[lo - 1 : hi]
        diff = a[i - 1][None, :] - window
        costs = np.sqrt(np.einsum("ij,ij->i", diff, diff))
        for offset, j in enumerate(range(lo, hi + 1)):
            cur[j] = costs[offset] + min(prev[j], prev[j - 1], cur[j - 1])
        prev = cur

    total = prev[m]
    if not np.isfinite(total):
        return float("inf")
    return float(total / float(n + m))


def distance_matrix(a: np.ndarray, b: np.ndarray, band_ratio: float = 0.25) -> np.ndarray:
    """Full DTW cost grid (used by tests / future segmentation work)."""
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    n, m = a.shape[0], b.shape[0]
    cm = np.full((n + 1, m + 1), np.inf)
    cm[0, 0] = 0.0
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            diff = a[i - 1] - b[j - 1]
            cost = float(np.sqrt(np.dot(diff, diff)))
            cm[i, j] = cost + min(cm[i - 1, j], cm[i, j - 1], cm[i - 1, j - 1])
    return cm
