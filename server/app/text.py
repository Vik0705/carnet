"""Приём текста урока (Ф-3): нормализация, субтитры .srt, параллельный перевод, деление на фразы."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field


def normalize(text: str) -> str:
    """Юникод NFC (диакритика хранится одним символом), единые переводы строк, без BOM."""
    text = text.lstrip("﻿").replace("\r\n", "\n").replace("\r", "\n")
    return unicodedata.normalize("NFC", text)


# ---------- Субтитры .srt ----------

@dataclass
class Cue:
    start_ms: int
    end_ms: int
    text: str


_TIME = re.compile(r"(\d+):(\d{2}):(\d{2})[,.](\d{1,3})")


def _ms(m: re.Match) -> int:
    h, mi, s, frac = m.groups()
    return ((int(h) * 60 + int(mi)) * 60 + int(s)) * 1000 + int(frac.ljust(3, "0"))


def parse_srt(text: str) -> list[Cue]:
    """Разбор .srt: номер, строка времени «00:00:01,000 --> 00:00:03,500», текст. Теги вроде <i> убираются."""
    cues: list[Cue] = []
    for block in re.split(r"\n\s*\n", normalize(text).strip()):
        lines = [l for l in block.split("\n") if l.strip()]
        idx = next((i for i, l in enumerate(lines) if "-->" in l), None)
        if idx is None:
            continue
        found = list(_TIME.finditer(lines[idx]))
        if len(found) < 2:
            continue
        body = " ".join(lines[idx + 1:])
        body = re.sub(r"<[^>]+>|\{[^}]+\}", "", body).strip()
        if body:
            cues.append(Cue(_ms(found[0]), _ms(found[1]), body))
    return cues


def looks_like_srt(text: str) -> bool:
    return bool(re.search(r"\d{2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{2}:\d{2}:\d{2}", text))


# ---------- Параллельный перевод (Ф-6) ----------

GLOSSARY_MAX_WORDS = 3
_SPLIT = re.compile(r"\s*\|\s*|\t+")
_WORD = re.compile(r"[^\W\d_]+(?:['’-][^\W\d_]+)*", re.UNICODE)


@dataclass
class Lesson:
    """Текст урока после разбора строк с переводом."""
    text: str                                   # то, что разбирается на слова
    glossary: list[tuple[str, str]] = field(default_factory=list)          # («la gare», «вокзал»)
    phrase_translations: dict[str, str] = field(default_factory=dict)      # фраза → её перевод
    cue_spans: list[tuple[int, int, Cue]] = field(default_factory=list)    # участки текста по субтитрам


def split_parallel(line: str) -> tuple[str, str] | None:
    """«текст | перевод» или «текст<Tab>перевод» → пара; иначе None."""
    if "|" not in line and "\t" not in line:
        return None
    parts = [p.strip() for p in _SPLIT.split(line.strip(), maxsplit=1)]
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return None
    return parts[0], parts[1]


def parse_lesson(raw: str, is_srt: bool = False) -> Lesson:
    raw = normalize(raw)
    if is_srt:
        cues = parse_srt(raw)
        pieces, spans, pos = [], [], 0
        for c in cues:
            start = pos
            pieces.append(c.text)
            pos += len(c.text)
            spans.append((start, pos, c))
            pieces.append(" ")  # субтитр — не граница фразы: фраза может идти через несколько субтитров
            pos += 1
        return Lesson(text="".join(pieces), cue_spans=spans)

    lesson = Lesson(text="")
    out: list[str] = []
    for line in raw.split("\n"):
        pair = split_parallel(line)
        if pair is None:
            out.append(line)
            continue
        left, right = pair
        if len(_WORD.findall(left)) <= GLOSSARY_MAX_WORDS:
            lesson.glossary.append((left, right))
        else:
            lesson.phrase_translations[left.strip()] = right
            out.append(left)
    lesson.text = "\n".join(out)
    return lesson


# ---------- Фразы ----------

_SENT_END = re.compile(r"[.!?…]+[\"»”)]*(?=\s|$)|\n")


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """Границы фраз: после . ! ? … и на переводах строк. Пустые участки пропускаются."""
    spans: list[tuple[int, int]] = []

    def add(a: int, b: int) -> None:
        piece = text[a:b]
        if piece.strip():
            a2 = a + len(piece) - len(piece.lstrip())
            spans.append((a2, a + len(piece.rstrip())))

    start = 0
    for m in _SENT_END.finditer(text):
        if m.group(0) != "\n":
            rest = text[m.end():].lstrip(" \t")
            if rest[:1].islower():  # «Nous avons nos billets ? demande Marc.» — одна фраза
                continue
        end = m.start() if m.group(0) == "\n" else m.end()
        add(start, end)
        start = m.end()
    add(start, len(text))
    return spans


def clean_sentence(s: str) -> str:
    """Пример для карточки: без диалогового тире в начале и лишних пробелов."""
    s = re.sub(r"^[\s—–-]+", "", s)
    return re.sub(r"\s+", " ", s).strip()
