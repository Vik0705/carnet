"""Текст урока → черновики карточек (Ф-4 … Ф-8). Без сети и базы — удобно тестировать."""
from __future__ import annotations

import bisect
import re
import unicodedata
from dataclasses import dataclass, field

from .dictionary import Dictionary, article_for
from .nlp import Analyzer, Token
from .text import Lesson, clean_sentence, sentence_spans

# Части речи, по которым делаются карточки. Служебные слова (DET, ADP, PRON, CONJ, AUX…),
# числа (NUM) и имена собственные (PROPN) исключаются — Ф-4.
CONTENT = {"NOUN", "VERB", "ADJ", "ADV"}
MAX_CARDS = 200

# Наречия-«служебные»: отрицание и самые частые связки. По форме ADV, по сути служебные слова.
FUNCTION_ADVERBS = {
    "fr": {"ne", "pas", "plus", "non", "très", "si", "y", "là", "ici", "alors", "où", "comment", "quand", "trop", "bien"},
    "de": {"nicht", "nein", "ja", "sehr", "so", "da", "hier", "dort", "auch", "noch", "schon", "nur"},
    "en": {"not", "n't", "very", "so", "too", "here", "there", "also", "just", "then", "now"},
    "es": {"no", "sí", "muy", "también", "aquí", "allí", "ya", "más", "así"},
    "it": {"non", "sì", "molto", "anche", "qui", "lì", "già", "più", "così"},
    "pt": {"não", "sim", "muito", "também", "aqui", "ali", "já", "mais", "assim"},
}

# Определённые артикли единственного числа — по ним берём артикль из текста, если в словаре нет рода
TEXT_ARTICLES = {
    "fr": {"le", "la", "l'", "l’"},
    "de": {"der", "die", "das"},
    "es": {"el", "la"},
    "it": {"il", "lo", "la", "l'", "l’"},
    "pt": {"o", "a"},
    "nl": {"de", "het"},
}
# Неопределённый артикль подсказывает род: «un croissant» → мужской → «le croissant»
INDEFINITE_GENDER = {
    "fr": {"un": "m", "une": "f"},
    "es": {"un": "m", "una": "f"},
    "it": {"un": "m", "uno": "m", "una": "f", "un'": "f"},
    "pt": {"um": "m", "uma": "f"},
}
_LEADING_ARTICLE = re.compile(
    r"^(?:l['’]\s*|(?:le|la|les|un|une|der|die|das|ein|eine|the|an|a|el|los|las|il|lo|gli|o|os|as|um|uma|de|het|een)\s+)",
    re.IGNORECASE,
)
_LETTERS = re.compile(r"^[^\W\d_]+(?:['’-][^\W\d_]+)*$")


def key_of(lemma: str) -> str:
    """Ключ слова для поиска повторов (совпадает с ключом ручных карточек на сайте)."""
    return unicodedata.normalize("NFC", lemma).strip().lower()


@dataclass
class Draft:
    term: str
    lemma: str
    upos: str
    article: str | None = None
    transcription: str | None = None
    meaning: str | None = None
    needs_translation: bool = False
    example: str | None = None
    example_translation: str | None = None
    example_span: tuple[int, int] | None = None  # где фраза-пример в тексте урока (для нарезки аудио)
    text_article: str | None = None  # артикль перед словом в тексте урока


@dataclass
class Result:
    drafts: list[Draft] = field(default_factory=list)
    skipped_known: int = 0
    cut: int = 0  # новые слова сверх MAX_CARDS, не вошедшие в урок
    words_total: int = 0


def _glossary_key(left: str, lang: str, analyzer: Analyzer) -> tuple[str, str, Token | None]:
    """«la gare» → ключ «gare». Выражение из нескольких слов («avoir faim») — ключ по всей фразе."""
    bare = _LEADING_ARTICLE.sub("", left.strip()).strip()
    words = bare.split()
    if len(words) == 1:
        toks = [t for t in analyzer.analyze(bare, lang) if _LETTERS.match(t.text)]
        tok = toks[0] if len(toks) == 1 else None
        lemma = tok.lemma if tok and _LETTERS.match(tok.lemma or "") else bare
        if lang != "de":
            lemma = lemma.lower()
        return key_of(lemma), lemma, tok
    return key_of(bare), bare, None


def build_drafts(
    lesson: Lesson,
    lang: str,
    native: str,
    analyzer: Analyzer,
    dictionary: Dictionary | None,
    known: set[str],
) -> Result:
    result = Result()
    text = lesson.text
    tokens = analyzer.analyze(text, lang) if text.strip() else []
    spans = sentence_spans(text)
    starts = [a for a, _ in spans]

    def sentence_at(pos: int) -> tuple[int, int] | None:
        i = bisect.bisect_right(starts, pos) - 1
        if 0 <= i < len(spans) and spans[i][0] <= pos < spans[i][1]:
            return spans[i]
        return None

    # Словарик урока «la gare | вокзал»: перевод важнее словаря (Ф-6)
    glossary: dict[str, tuple[str, str, Token | None]] = {}
    for left, right in lesson.glossary:
        key, term, tok = _glossary_key(left, lang, analyzer)
        glossary[key] = (term, right, tok)
    skip_adv = FUNCTION_ADVERBS.get(lang, set())
    articles = TEXT_ARTICLES.get(lang, set())

    seen: dict[str, Draft] = {}
    unique_words: set[str] = set()
    prev: Token | None = None
    for tok in tokens:
        before, prev = prev, tok
        if tok.upos not in CONTENT or not _LETTERS.match(tok.text) or len(tok.text) < 2:
            continue
        if tok.upos == "ADV" and tok.text.lower() in skip_adv:
            continue
        lemma = tok.lemma if _LETTERS.match(tok.lemma or "") else tok.text
        # Слова, которые живут во множественном числе: vacances — «каникулы», а не vacance — «вакансия»
        if (
            tok.upos == "NOUN"
            and dictionary
            and tok.text.lower() != lemma.lower()
            and dictionary.has_noun(lang, tok.text.lower())
        ):
            lemma = tok.text.lower()
        if lang != "de":
            lemma = lemma.lower()
        key = key_of(lemma)
        if key in unique_words:
            continue
        unique_words.add(key)
        if key in known:
            result.skipped_known += 1
            continue
        span = sentence_at(tok.start)
        text_article = None
        if tok.upos == "NOUN" and before is not None:
            b = before.text.lower().replace("’", "'")
            if b in articles:
                text_article = b
            elif b in INDEFINITE_GENDER.get(lang, {}):
                text_article = article_for(lang, INDEFINITE_GENDER[lang][b], lemma)
        seen[key] = Draft(term=lemma, lemma=key, upos=tok.upos, example_span=span, text_article=text_article)

    # Слова из словарика, которых нет в самом тексте, — тоже лексика урока
    for key, (term, _right, tok) in glossary.items():
        if key in unique_words or key in known:
            continue
        unique_words.add(key)
        seen[key] = Draft(term=term, lemma=key, upos=tok.upos if tok else "X")

    result.words_total = len(unique_words)
    result.cut = max(0, len(seen) - MAX_CARDS)
    for key, d in list(seen.items())[:MAX_CARDS]:
        entry = dictionary.lookup(lang, d.term, native, d.upos) if dictionary else None
        gloss = glossary.get(key)
        d.meaning = gloss[1] if gloss else (entry.translation if entry else None)
        d.needs_translation = not d.meaning
        d.transcription = entry.transcription if entry else None
        if d.upos == "NOUN" or (d.upos == "X" and entry and entry.gender):
            d.article = (article_for(lang, entry.gender, d.term) if entry else None) or d.text_article
        if d.example_span:
            raw = text[d.example_span[0]:d.example_span[1]]
            d.example = clean_sentence(raw)
            d.example_translation = lesson.phrase_translations.get(raw.strip())
        result.drafts.append(d)
    return result


def cue_range(lesson: Lesson, span: tuple[int, int] | None) -> tuple[int, int] | None:
    """Время фразы в записи урока по субтитрам: от начала первого до конца последнего субтитра фразы."""
    if not span or not lesson.cue_spans:
        return None
    hit = [c for a, b, c in lesson.cue_spans if a < span[1] and b > span[0]]
    if not hit:
        return None
    return hit[0].start_ms, hit[-1].end_ms


@dataclass
class WordInfo:
    """Данные к слову из готового списка (Ф-14)."""
    term: str
    lemma: str
    article: str | None = None
    transcription: str | None = None
    meaning: str | None = None


def describe_word(term: str, lang: str, native: str, analyzer: Analyzer, dictionary: Dictionary | None) -> WordInfo:
    """Перевод, транскрипция и артикль одного слова. Написание учащегося сохраняется (StR-2);
    словарная форма подставляется, только если самого слова в словаре нет: «cherchons» → chercher."""
    info = WordInfo(term=term, lemma=key_of(term))
    if dictionary is None or not _LETTERS.match(term):
        return info
    toks = [t for t in analyzer.analyze(term, lang) if _LETTERS.match(t.text)]
    tok = toks[0] if len(toks) == 1 else None
    upos = tok.upos if tok else None
    lookups = [term] if lang == "de" else [term.lower()]
    if tok and _LETTERS.match(tok.lemma or ""):
        lookups.append(tok.lemma if lang == "de" else tok.lemma.lower())
    for word in dict.fromkeys(lookups):
        entry = dictionary.lookup(lang, word, native, upos)
        if entry and entry.translation:
            info.term, info.lemma = (term if key_of(word) == key_of(term) else word), key_of(word)
            info.meaning, info.transcription = entry.translation, entry.transcription
            if upos == "NOUN":
                info.article = article_for(lang, entry.gender, word)
            break
    return info
