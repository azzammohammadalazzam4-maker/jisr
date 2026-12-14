"""Tests for Arabic text normalisation and the text -> sign planner.

The planner is deterministic and never invents signs: every assertion here is
about *coverage and constraint*, not about translation quality.
"""

from __future__ import annotations

import numpy as np

from jisr_ai.text import (
    Vocabulary,
    candidate_stems,
    constrain_to_vocabulary,
    normalize,
    plan,
    tokenize,
)

SIGNS = [
    {"id": 1, "gloss": "مرحبا", "arabic": "مرحبا"},
    {"id": 2, "gloss": "ماء", "arabic": "ماء"},
    {"id": 3, "gloss": "طبيب", "arabic": "طبيب"},
    {"id": 4, "gloss": "أريد", "arabic": "أريد"},
]


def vocab() -> Vocabulary:
    return Vocabulary.from_signs(SIGNS)


def test_normalize_strips_diacritics_and_tatweel():
    assert normalize("مَــرْحَبًا") == "مرحبا"


def test_normalize_unifies_alef_and_ta_marbuta():
    assert normalize("إلى") == "الي"
    assert normalize("مدرسة") == "مدرسه"


def test_tokenize_drops_punctuation_and_latin():
    assert tokenize("مرحبا، كيف حالك؟ hello ٢٠٢٤") == ["مرحبا", "كيف", "حالك", "٢٠٢٤"]


def test_candidate_stems_progressive_prefixes():
    stems = candidate_stems("وبالماء")
    assert "وبالماء" in stems
    assert "ماء" in stems


def test_plan_matches_known_words_in_order():
    result = plan("أريد ماء من فضلك", vocab())
    kinds = [item["kind"] for item in result["items"]]
    assert kinds[0] == "sign"
    assert result["items"][0]["gloss"] == "أريد"
    assert result["items"][1]["gloss"] == "ماء"
    assert result["coverage"] >= 0.5
    assert "من" in result["unknown_tokens"]


def test_plan_fingerspells_unknown_by_default():
    result = plan("ماء تفاحة", vocab(), mode="fingerspell")
    letters = [item for item in result["items"] if item["kind"] == "letters"]
    assert [item["word"] for item in letters] == ["تفاحة"]
    assert "تهجئة" in " ".join(result["warnings"])


def test_plan_strict_drops_unknown():
    result = plan("ماء تفاحة", vocab(), mode="strict")
    assert all(item["kind"] == "sign" for item in result["items"])
    assert result["unknown_tokens"] == ["تفاحة"]
    assert result["coverage"] < 1.0


def test_plan_empty_text_is_honest():
    result = plan("   ", vocab())
    assert result["items"] == []
    assert result["coverage"] == 0.0
    assert result["warnings"]


def test_constrain_to_vocabulary_drops_unknown_and_dedupes():
    items = constrain_to_vocabulary(["ماء", "غير موجود", "ماء", "طبيب"], vocab())
    assert [item["gloss"] for item in items] == ["ماء", "طبيب"]


def test_constrain_to_vocabulary_normalises_glosses():
    items = constrain_to_vocabulary(["أَرِيدُ"], vocab())
    assert items and items[0]["sign_id"] == 4


def test_vocabulary_does_not_share_state_between_instances():
    a = vocab()
    a.by_key.pop("ماء")
    assert Vocabulary.from_signs(SIGNS).lookup("ماء") is not None


def test_feature_contract_is_unchanged_by_text_module():
    # The planner must never touch the 105-dim feature contract.
    from jisr_ai.features import FEATURE_DIM

    assert FEATURE_DIM == 105
    assert np.zeros((2, FEATURE_DIM)).shape[1] == 105
