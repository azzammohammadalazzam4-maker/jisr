"""Text -> sign plan.

This module decides *which* signs to show for an Arabic sentence. It never
invents motion: it can only choose from signs that already have recorded
templates. Unknown words are either fingerspelled (illustrative handshapes) or
dropped, and the caller is always told the coverage.

No network calls here — the optional LLM planner lives in backend/app/llm.py.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Iterable, Literal

DIACRITICS = set("\u064b\u064c\u064d\u064e\u064f\u0650\u0651\u0652\u0653\u0654\u0655\u0670")
TATWEEL = "\u0640"
LETTER_MAP = {
    "أ": "ا",
    "إ": "ا",
    "آ": "ا",
    "ٱ": "ا",
    "ى": "ي",
    "ة": "ه",
    "ؤ": "و",
    "ئ": "ي",
}

# Prefixes stripped only when the remaining stem is itself a known sign.
PREFIXES = ("وال", "بال", "كال", "لل", "ال", "و", "ف", "ب", "ل", "ك")

TOKEN_RE = re.compile(r"[\u0621-\u064a\u0660-\u0669]+")
Mode = Literal["fingerspell", "strict"]


def normalize(text: str) -> str:
    """Normalise Arabic for lookup only (never shown back to the user)."""
    text = unicodedata.normalize("NFKC", text)
    text = text.replace(TATWEEL, "")
    text = "".join(ch for ch in text if ch not in DIACRITICS)
    text = "".join(LETTER_MAP.get(ch, ch) for ch in text)
    return text.strip().lower()


def tokenize(text: str) -> list[str]:
    # Keep the user's spelling for display (ة, أ …), normalise only for lookup.
    surface = unicodedata.normalize("NFKC", text)
    surface = surface.replace(TATWEEL, "")
    surface = "".join(ch for ch in surface if ch not in DIACRITICS)
    return TOKEN_RE.findall(surface)


def candidate_stems(token: str) -> list[str]:
    """Exact token first, then progressively stripped prefixes.

    ``وبالماء`` should still find ``ماء``, so stripping repeats until nothing
    changes. Stems shorter than two letters are not considered (too ambiguous).
    """
    out = [token]
    changed = True
    while changed:
        changed = False
        for current in list(out):
            for prefix in PREFIXES:
                if current.startswith(prefix) and len(current) - len(prefix) >= 2:
                    stem = current[len(prefix) :]
                    if stem not in out:
                        out.append(stem)
                        changed = True
    return out


@dataclass
class Vocabulary:
    """Known signs, keyed by normalised gloss and Arabic text."""

    by_key: dict[str, dict[str, Any]] = field(default_factory=dict)

    @classmethod
    def from_signs(cls, signs: Iterable[dict[str, Any]]) -> "Vocabulary":
        vocab = cls()
        for sign in signs:
            entry = {
                "sign_id": int(sign["id"]),
                "gloss": sign["gloss"],
                "arabic": sign.get("arabic") or sign["gloss"],
            }
            for key in (normalize(sign["gloss"]), normalize(sign.get("arabic") or sign["gloss"])):
                if key and key not in vocab.by_key:
                    vocab.by_key[key] = entry
        return vocab

    def lookup(self, token: str) -> dict[str, Any] | None:
        for stem in candidate_stems(token):
            if stem in self.by_key:
                return self.by_key[stem]
        return None

    def keys(self) -> list[str]:
        return sorted(self.by_key)


def plan(text: str, vocabulary: Vocabulary, mode: Mode = "fingerspell") -> dict[str, Any]:
    """Build an ordered plan of signs and fingerspelled words."""
    tokens = tokenize(text)
    items: list[dict[str, Any]] = []
    matched: list[str] = []
    unknown: list[str] = []

    for token in tokens:
        entry = vocabulary.lookup(normalize(token))
        if entry is not None:
            items.append({"kind": "sign", **entry})
            matched.append(entry["gloss"])
            continue
        unknown.append(token)
        if mode == "fingerspell":
            items.append({"kind": "letters", "word": token, "arabic": token})

    total = len(tokens)
    coverage = (len(matched) / total) if total else 0.0
    warnings: list[str] = []
    if not tokens:
        warnings.append("النص لا يحتوي كلمات عربية.")
    elif unknown:
        warnings.append(
            f"{len(unknown)} كلمة بلا تسجيل: " + "، ".join(unknown[:6])
            + (" …" if len(unknown) > 6 else "")
        )
    if mode == "fingerspell" and unknown:
        warnings.append("الكلمات غير المسجّلة تُعرض بتهجئة توضيحية، وليست أبجدية إشارة موثّقة.")

    return {
        "text": text,
        "mode": mode,
        "items": items,
        "tokens": total,
        "matched_tokens": len(matched),
        "unknown_tokens": unknown,
        "coverage": round(coverage, 4),
        "warnings": warnings,
        "source": "rules",
    }


def constrain_to_vocabulary(glosses: Iterable[str], vocabulary: Vocabulary) -> list[dict[str, Any]]:
    """Keep only glosses that exist in the vocabulary, in order (dedupe adjacent)."""
    out: list[dict[str, Any]] = []
    for gloss in glosses:
        entry = vocabulary.lookup(normalize(str(gloss)))
        if entry is None:
            continue
        if out and out[-1]["sign_id"] == entry["sign_id"]:
            continue
        out.append({"kind": "sign", **entry})
    return out
