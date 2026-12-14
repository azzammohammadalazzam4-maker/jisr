"""JISR AI core.

A small, honest, dependency-light recognition core:

* landmarks are extracted in the browser (MediaPipe) and sent as a normalized
  feature vector per frame,
* sequences are matched with Dynamic Time Warping (DTW) against templates the
  user records themselves ("enrolment"),
* nothing here is a pretrained sign-language model. This is a real,
  measurable baseline with documented limits (see docs/LIMITATIONS.md).
"""

from .features import FEATURE_DIM, POSE_INDEX, split_feature, validate_sequence
from .dtw import dtw_distance, resample
from .recognizer import Template, recognize, build_templates

__all__ = [
    "FEATURE_DIM",
    "POSE_INDEX",
    "split_feature",
    "validate_sequence",
    "dtw_distance",
    "resample",
    "Template",
    "recognize",
    "build_templates",
]
__version__ = "0.1.0"
