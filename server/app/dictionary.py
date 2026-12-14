"""Свободный словарь (Ф-6, Ф-7): перевод, транскрипция, род для артикля.

Источник — Wiktionary в выгрузке kaikki.org:
* русский Викисловарь — статьи слов изучаемых языков с русскими толкованиями, транскрипцией и родом;
* английский Викисловарь — таблицы переводов: какие слова разных языков стоят в одном значении.
  По ним выбирается основное значение («billet» → «билет», а не «записка»),
  и из них же берётся перевод на английский и перевод слов, которых нет в русском Викисловаре.
"""
from __future__ import annotations

import re
import sqlite3
import unicodedata
from dataclasses import dataclass
from pathlib import Path

LANGS = ("fr", "en", "de", "es", "it", "pt", "nl", "pl", "cs", "sv", "fi", "tr", "uk", "ru")
NATIVE_LANGS = ("ru", "en")  # языки перевода, для которых есть полноценные данные

UPOS_TO_WIKT = {"NOUN": "noun", "VERB": "verb", "ADJ": "adj", "ADV": "adv"}


@dataclass
class Entry:
    translation: str | None
    transcription: str | None
    gender: str | None  # m, f, n


_CYR_STRESS = re.compile("([Ѐ-ӿ])[̀́]")


def strip_stress(word: str) -> str:
    """«биле́т» → «билет»: знаки ударения в кириллице не нужны для сравнения.
    Акценты латиницы («écouter», «está») — часть написания, их не трогаем."""
    w = _CYR_STRESS.sub(r"\1", unicodedata.normalize("NFD", word))
    return unicodedata.normalize("NFC", w).strip()


def _looks_like_junk(gloss: str) -> bool:
    """В выгрузке иногда вместо толкования попадает пример — длинное предложение с точкой."""
    g = gloss.strip()
    return len(g.split()) > 5 and g.endswith((".", "!", "?"))


def _parts(sense: str) -> list[str]:
    """«станция; вокзал (ж.-д.)» → ['станция', 'вокзал']."""
    sense = re.sub(r"\([^)]*\)", "", sense)
    sense = re.sub(r"^(?:[а-яё]{2,6}\.\s*)+", "", sense.strip())  # «перен.», «разг.», «мн. ч.»
    return [p.strip().lower() for p in re.split(r"[;,]", sense) if p.strip()]


def shorten(translation: str, max_parts: int = 3) -> str:
    """Перевод для карточки: без пометок в скобках, не больше трёх вариантов.
    «идти (в разн. знач.), ходить (обычно …)» → «идти, ходить»."""
    text = re.sub(r"\s*\([^)]*\)", "", translation)
    text = re.sub(r"^(?:[а-яё][а-яё.-]{0,7}\.\s*)+", "", text.strip())  # «трансп.», «разг.», «ж.-д.»
    pieces = re.split(r"\s*([;,])\s*", text)
    out: list[str] = []
    count = 0
    for i in range(0, len(pieces), 2):
        word = pieces[i].strip()
        if not word:
            continue
        count += 1
        if count > max_parts:
            break
        if out:
            out.append(pieces[i - 1] + " ")
        out.append(word)
    return "".join(out)[:120]


def format_ipa(ipa: str | None) -> str | None:
    if not ipa:
        return None
    core = ipa.strip().strip("[]/").strip()
    return f"/{core}/" if core else None


# ---------- Артикли (Ф-7) ----------

_VOWEL_START = re.compile(r"^[aeiouyàâäéèêëîïôöùûüœæh]", re.IGNORECASE)


def article_for(lang: str, gender: str | None, word: str) -> str | None:
    if not gender:
        return None
    w = word.lower()
    if lang == "fr":
        if _VOWEL_START.match(w):
            return "l'"
        return {"m": "le", "f": "la"}.get(gender)
    if lang == "de":
        return {"m": "der", "f": "die", "n": "das"}.get(gender)
    if lang == "es":
        return {"m": "el", "f": "la"}.get(gender)
    if lang == "it":
        if re.match(r"^[aeiouàèéìòù]", w):
            return "l'"
        if gender == "m":
            return "lo" if re.match(r"^(s[^aeiou]|z|gn|ps|x|y)", w) else "il"
        return {"f": "la"}.get(gender)
    if lang == "pt":
        return {"m": "o", "f": "a"}.get(gender)
    if lang == "nl":
        return {"n": "het", "m": "de", "f": "de"}.get(gender)
    return None


def with_article(article: str | None, term: str) -> str:
    if not article:
        return term
    return f"{article}{term}" if article.endswith(("'", "’")) else f"{article} {term}"


class Dictionary:
    def __init__(self, path: str | Path):
        self.db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, check_same_thread=False)

    # Статьи русского Викисловаря
    def _entries(self, lang: str, word: str) -> list[tuple[str | None, str | None, str | None, str | None]]:
        return self.db.execute(
            "select pos, gender, ipa, gloss from entries where lang = ? and word = ?", (lang, word)
        ).fetchall()

    def has_noun(self, lang: str, word: str) -> bool:
        return any(pos == "noun" and gloss for pos, _, _, gloss in self._entries(lang, word))

    # Таблицы переводов английского Викисловаря
    def pivot(self, lang: str, word: str, native: str) -> list[tuple[str, int]]:
        return self.db.execute(
            """select word, count(*) from pivot
               where lang = ? and sense_id in (select sense_id from pivot where lang = ? and word = ?)
               group by word order by 2 desc, min(rowid) limit 12""",
            (native, lang, word),
        ).fetchall()

    def lookup(self, lang: str, word: str, native: str, upos: str | None = None) -> Entry | None:
        rows = self._entries(lang, word)
        pos = UPOS_TO_WIKT.get(upos or "")
        same_pos = [r for r in rows if r[0] == pos] if pos else []
        ranked = same_pos + [r for r in rows if r not in same_pos]

        gender = next((g for _, g, _, _ in (same_pos if pos else ranked) if g), None)
        ipa = format_ipa(next((i for _, _, i, _ in ranked if i), None))
        pivot = [(strip_stress(w), n) for w, n in self.pivot(lang, word, native)]
        pivot = [(w, n) for w, n in pivot if w and w.lower() != word.lower()]

        translation = None
        if native == "ru":
            senses = [
                s.strip()
                for _, _, _, gloss in ranked
                if gloss
                for s in gloss.split(" | ")
                if s.strip() and not _looks_like_junk(s)
            ]
            weights = {w.lower(): n for w, n in pivot}
            if senses:
                best = max(
                    enumerate(senses),
                    key=lambda item: (sum(weights.get(p, 0) for p in _parts(item[1])), -item[0]),
                )
                translation = best[1]
        if translation is None and pivot:
            translation = ", ".join(w for w, _ in pivot[:2])
        if translation:
            translation = shorten(translation)

        if not (translation or ipa or gender):
            return None
        return Entry(translation=translation, transcription=ipa, gender=gender)
