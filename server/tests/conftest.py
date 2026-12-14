"""Общие заготовки тестов: маленький словарь и простой анализатор без моделей."""
from __future__ import annotations

import gzip
import json
import re

import pytest

from app.build_dictionary import build
from app.dictionary import Dictionary
from app.nlp import Token

# Статьи «русского Викисловаря» в формате kaikki
RU_ENTRIES = [
    {"word": "gare", "lang_code": "fr", "pos": "noun", "categories": ["Женский род/fr"],
     "sounds": [{"ipa": "[ɡaʁ]"}], "senses": [{"glosses": ["станция; вокзал"]}]},
    {"word": "billet", "lang_code": "fr", "pos": "noun", "categories": ["Мужской род/fr"],
     "sounds": [{"ipa": "[bi.jɛ]"}],
     "senses": [{"glosses": ["письмецо, записка"]}, {"glosses": ["вексель"]}, {"glosses": ["билет"]}]},
    {"word": "chercher", "lang_code": "fr", "pos": "verb", "sounds": [{"ipa": "[ʃɛʁ.ʃe]"}],
     "senses": [{"glosses": ["искать"]}]},
    {"word": "vacances", "lang_code": "fr", "pos": "noun", "senses": [{"glosses": ["каникулы"]}]},
    {"word": "vacance", "lang_code": "fr", "pos": "noun", "categories": ["Женский род/fr"],
     "senses": [{"glosses": ["вакансия"]}]},
    {"word": "beaucoup", "lang_code": "fr", "pos": "adv",
     "senses": [{"glosses": ["много людей травмировано этими ситуациями, вызывающими обиду."]}]},
    {"word": "hôtel", "lang_code": "fr", "pos": "noun", "categories": ["Мужской род/fr"],
     "senses": [{"glosses": ["гостиница; отель"]}]},
    {"word": "partir", "lang_code": "fr", "pos": "verb",
     "senses": [{"glosses": ["(о поезде) отправляться, уезжать; уходить; убегать; улетать"]}]},
]

# Значения «английского Викисловаря» с таблицами переводов
EN_ENTRIES = [
    {"word": "ticket", "senses": [{"translations": [
        {"code": "fr", "word": "billet", "sense": "pass"},
        {"code": "ru", "word": "биле́т", "sense": "pass"},
    ]}]},
    {"word": "a lot", "senses": [{"translations": [
        {"code": "fr", "word": "beaucoup"}, {"code": "ru", "word": "мно́го"},
    ]}]},
    {"word": "station", "senses": [{"translations": [
        {"code": "fr", "word": "gare"}, {"code": "ru", "word": "вокза́л"},
    ]}]},
    {"word": "listen", "senses": [{"translations": [
        {"code": "fr", "word": "écouter"}, {"code": "ru", "word": "слу́шать"},
    ]}]},
]


def _gz(path, rows):
    with gzip.open(path, "wt", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


@pytest.fixture(scope="session")
def dict_path(tmp_path_factory):
    d = tmp_path_factory.mktemp("dict")
    ru, en = d / "ru.jsonl.gz", d / "en.jsonl.gz"
    _gz(ru, RU_ENTRIES)
    _gz(en, EN_ENTRIES)
    out = str(d / "dict.sqlite")
    build(out, str(ru), str(en))
    return out


@pytest.fixture()
def dictionary(dict_path):
    return Dictionary(dict_path)


class FakeAnalyzer:
    """Мини-анализатор для тестов: словарь «форма → (лемма, часть речи)», прочее — служебные слова."""

    FORMS = {
        "cherchons": ("chercher", "VERB"), "cherchent": ("chercher", "VERB"),
        "gare": ("gare", "NOUN"), "billets": ("billet", "NOUN"), "billet": ("billet", "NOUN"),
        "vacances": ("vacance", "NOUN"), "beaucoup": ("beaucoup", "ADV"), "pas": ("pas", "ADV"),
        "hôtel": ("hôtel", "NOUN"), "partent": ("partir", "VERB"), "écoute": ("écouter", "VERB"),
        "quai": ("quai", "NOUN"), "trois": ("trois", "NUM"), "julie": ("Julie", "PROPN"),
        "guichet": ("guichet", "NOUN"), "voiture": ("voiture", "NOUN"),
    }

    def analyze(self, text, lang):
        out = []
        for m in re.finditer(r"[^\W\d_]+(?:['’][^\W\d_]+)?|\d+|[^\w\s]", text):
            w = m.group(0)
            if re.match(r"^l['’]", w, re.I) and len(w) > 2:  # l'hôtel → l' + hôtel
                out.append(Token(w[:2], "le", "DET", m.start(), m.start() + 2))
                w2 = w[2:]
                lemma, upos = self.FORMS.get(w2.lower(), (w2.lower(), "X"))
                out.append(Token(w2, lemma, upos, m.start() + 2, m.end()))
                continue
            lemma, upos = self.FORMS.get(w.lower(), (w.lower(), "DET" if w.isalpha() else "PUNCT"))
            if w.isdigit():
                upos = "NUM"
            out.append(Token(w, lemma, upos, m.start(), m.end()))
        return out


@pytest.fixture()
def analyzer():
    return FakeAnalyzer()
