"""Выделение слов (Ф-4): токены, словарные формы и части речи.

Модель — Stanza (Stanford NLP, открытая лицензия Apache 2.0). Она учитывает контекст:
«Julie lit un roman» → lit = lire (глагол), а не lit (кровать); имена помечаются как PROPN.
Модели скачиваются с Hugging Face при первом обращении к языку и хранятся в DATA_DIR.
"""
from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Protocol


@dataclass
class Token:
    text: str       # как в тексте: «cherchons»
    lemma: str      # словарная форма: «chercher»
    upos: str       # часть речи по Universal Dependencies: NOUN, VERB, ADJ, ADV, PROPN, DET…
    start: int      # позиция в тексте
    end: int


class Analyzer(Protocol):
    def analyze(self, text: str, lang: str) -> list[Token]: ...


# Языки, у которых в Stanza есть разбор слитных форм (au = à + le, del = de + el)
_MWT = {"fr", "de", "es", "it", "pt", "pl", "cs", "tr", "fi"}


class StanzaAnalyzer:
    def __init__(self, model_dir: str):
        self.model_dir = model_dir
        self._pipelines: dict[str, object] = {}
        self._lock = threading.Lock()

    def ensure(self, lang: str) -> None:
        """Скачать модель языка, если её ещё нет (используется и при сборке сервера)."""
        import stanza

        processors = "tokenize,mwt,pos,lemma" if lang in _MWT else "tokenize,pos,lemma"
        stanza.download(lang, model_dir=self.model_dir, processors=processors, verbose=False)

    def _pipeline(self, lang: str):
        import stanza

        with self._lock:
            if lang not in self._pipelines:
                processors = "tokenize,mwt,pos,lemma" if lang in _MWT else "tokenize,pos,lemma"
                try:
                    p = stanza.Pipeline(
                        lang, model_dir=self.model_dir, processors=processors,
                        verbose=False, use_gpu=False, download_method=None,
                    )
                except Exception:
                    self.ensure(lang)
                    p = stanza.Pipeline(
                        lang, model_dir=self.model_dir, processors=processors, verbose=False, use_gpu=False,
                    )
                self._pipelines[lang] = p
            return self._pipelines[lang]

    def analyze(self, text: str, lang: str) -> list[Token]:
        doc = self._pipeline(lang)(text)
        out: list[Token] = []
        for sentence in doc.sentences:
            for token in sentence.tokens:
                for word in token.words:
                    out.append(
                        Token(
                            text=word.text,
                            lemma=word.lemma or word.text,
                            upos=word.upos or "X",
                            start=token.start_char,
                            end=token.end_char,
                        )
                    )
        return out
