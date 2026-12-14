"""Feature layout shared by the browser extractor and the Python core.

One frame == 105 floats, all coordinates normalized by the torso so that the
same sign produces roughly the same vector regardless of camera distance or
where the signer stands in the frame.

    [ 0:18]   pose   9 points * (x, y)   -> nose, shoulders, elbows, wrists, hips
    [18:60]   left hand 21 points * (x, y)
    [60:102]  right hand 21 points * (x, y)
    [102]     pose present   (0/1)
    [103]     left hand present
    [104]     right hand present

MediaPipe pose indices: nose=0, l_shoulder=11, r_shoulder=12, l_elbow=13,
r_elbow=14, l_wrist=15, r_wrist=16, l_hip=23, r_hip=24.
"""

from __future__ import annotations

import math
from typing import Iterable, Sequence

import numpy as np

POSE_INDEX: tuple[int, ...] = (0, 11, 12, 13, 14, 15, 16, 23, 24)
POSE_POINTS = len(POSE_INDEX)
HAND_POINTS = 21
HAND_COUNT = 2
PRESENCE_OFFSET = POSE_POINTS * 2 + HAND_POINTS * 2 * HAND_COUNT
FEATURE_DIM = PRESENCE_OFFSET + 3  # 18 + 84 + 3 = 105


def validate_sequence(sequence: Sequence[Sequence[float]] | np.ndarray) -> np.ndarray:
    """Return a float32 matrix (frames, FEATURE_DIM) or raise ValueError."""
    arr = np.asarray(sequence, dtype=np.float32)
    if arr.ndim != 2:
        raise ValueError("sequence must be a 2-D array of shape (frames, 105)")
    if arr.shape[0] == 0:
        raise ValueError("sequence is empty")
    if arr.shape[0] > 600:
        raise ValueError("sequence too long (max 600 frames)")
    if arr.shape[1] != FEATURE_DIM:
        raise ValueError(f"expected {FEATURE_DIM} features per frame, got {arr.shape[1]}")
    if not np.isfinite(arr).all():
        raise ValueError("sequence contains NaN or Infinity")
    return arr


def split_feature(frame: Sequence[float]) -> dict[str, np.ndarray]:
    """Split a single 105-vector back into pose / hands / presence.

    Used by the avatar renderer and by tests, so that recognised or enrolled
    motion can be replayed without storing a second copy of the data.
    """
    v = np.asarray(frame, dtype=np.float32)
    if v.shape != (FEATURE_DIM,):
        raise ValueError(f"expected a {FEATURE_DIM}-vector")
    pose = v[0:18].reshape(POSE_POINTS, 2)
    left = v[18:60].reshape(HAND_POINTS, 2)
    right = v[60:102].reshape(HAND_POINTS, 2)
    presence = v[102:105]
    return {
        "pose": pose,
        "left": left if presence[1] > 0.5 else np.zeros_like(left),
        "right": right if presence[2] > 0.5 else np.zeros_like(right),
        "presence": presence,
    }


def motion_energy(sequence: np.ndarray, from_frame: int, to_frame: int) -> float:
    """Mean per-frame displacement of the hand points inside a window."""
    seq = np.asarray(sequence, dtype=np.float32)
    lo = max(0, from_frame)
    hi = min(seq.shape[0], to_frame)
    if hi - lo < 2:
        return 0.0
    hands = seq[lo:hi, 18:102]
    diffs = np.abs(np.diff(hands, axis=0))
    return float(diffs.mean())


def finite_or(value: float, fallback: float = 0.0) -> float:
    return value if math.isfinite(value) else fallback


def as_sequence(points: Iterable[Sequence[float]]) -> np.ndarray:
    return np.asarray(list(points), dtype=np.float32)
