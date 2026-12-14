"""Заранее скачать модели языков (Stanza) и голоса (Piper), чтобы первый урок не ждал загрузки.
    python -m app.prefetch fr en de es
Остальные языки скачиваются при первом обращении."""
import os
import sys

from .audio import Voices
from .nlp import StanzaAnalyzer

DATA_DIR = os.environ.get("DATA_DIR", os.path.expanduser("~/data"))

if __name__ == "__main__":
    analyzer = StanzaAnalyzer(os.path.join(DATA_DIR, "stanza"))
    voices = Voices(DATA_DIR)
    for lang in sys.argv[1:]:
        print(f"{lang}: модель…", flush=True)
        analyzer.ensure(lang)
        print(f"{lang}: голос {voices.ensure(lang)}", flush=True)
