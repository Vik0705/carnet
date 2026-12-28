"""Звук и языковые модели: сами модели подменены, проверяется работа нашего кода вокруг них."""
import json
import shutil
import sys
import types

import pytest

from app import audio, prefetch
from app.nlp import StanzaAnalyzer


def ns(**kw):
    return types.SimpleNamespace(**kw)


@pytest.fixture()
def stanza(monkeypatch):
    """Подмена Stanza: первый запуск — модели нет, после скачивания — есть."""
    calls = {"download": [], "pipelines": 0}

    def pipeline(lang, **kw):
        if lang not in [d[0] for d in calls["download"]]:
            raise FileNotFoundError("модель не скачана")
        calls["pipelines"] += 1
        words = [ns(text="à", lemma="à", upos="ADP"), ns(text="le", lemma=None, upos=None)]
        token = ns(words=words, start_char=0, end_char=2)  # слитная форма: au = à + le
        return lambda text: ns(sentences=[ns(tokens=[token])])

    def download(lang, model_dir, processors, verbose):
        calls["download"].append((lang, processors))

    monkeypatch.setitem(sys.modules, "stanza", ns(Pipeline=pipeline, download=download))
    return calls


def test_model_is_downloaded_once_and_reused(stanza, tmp_path):
    a = StanzaAnalyzer(str(tmp_path))
    a.analyze("au", "fr")
    tokens = a.analyze("au", "fr")
    assert stanza["download"] == [("fr", "tokenize,mwt,pos,lemma")]
    assert stanza["pipelines"] == 1
    assert [(t.text, t.lemma, t.upos, t.start, t.end) for t in tokens] == [("à", "à", "ADP", 0, 2), ("le", "le", "X", 0, 2)]


def test_language_without_contractions_uses_short_pipeline(stanza, tmp_path):
    StanzaAnalyzer(str(tmp_path)).analyze("text", "en")
    assert stanza["download"] == [("en", "tokenize,pos,lemma")]


@pytest.fixture()
def voices(monkeypatch, tmp_path):
    """Подмена каталога голосов и Piper; mp3 собирает настоящий ffmpeg."""
    key = "fr_FR-siwis-medium"
    catalog = {key: {"key": key, "quality": "medium", "num_speakers": 1, "language": {"family": "fr", "code": "fr_FR"},
                     "files": {f"fr/{key}.onnx": {}, f"fr/{key}.onnx.json": {}}}}
    downloads = []

    def retrieve(url, dest):
        downloads.append(url.rsplit("/", 1)[1])
        with open(dest, "w", encoding="utf-8") as f:
            f.write(json.dumps(catalog) if url.endswith("voices.json") else "model")

    class Piper:
        @staticmethod
        def load(path):
            return Piper()

        def synthesize_wav(self, text, wav):
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(22050)
            wav.writeframes(b"\x00\x10" * 22050)

    monkeypatch.setattr(audio.urllib.request, "urlretrieve", retrieve)
    monkeypatch.setitem(sys.modules, "piper_tts", ns(PiperVoice=Piper))
    v = audio.Voices(str(tmp_path))
    v.downloads = downloads
    return v


def test_voice_is_downloaded_once(voices):
    first = voices.ensure("fr")
    assert voices.ensure("fr") == first and first.endswith("fr_FR-siwis-medium.onnx")
    assert voices.downloads == ["voices.json", "fr_FR-siwis-medium.onnx", "fr_FR-siwis-medium.onnx.json"]


def test_no_voice_for_unknown_language(voices):
    assert voices.ensure("xx") is None
    assert voices.synth_mp3("mot", "xx") is None


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="нужен ffmpeg")
def test_word_becomes_mp3_and_recording_is_cut(voices, tmp_path):
    mp3 = voices.synth_mp3("la gare", "fr")
    assert audio.is_mp3(mp3)
    assert voices.synth_mp3("   ", "fr") is None
    record = tmp_path / "lesson.mp3"
    record.write_bytes(mp3)
    part = audio.cut_mp3(str(record), 300, 400)
    assert audio.is_mp3(part) and len(part) < len(mp3)


def test_ffmpeg_command(monkeypatch):
    seen = {}

    def run(cmd, **kw):
        seen["cmd"], seen["input"] = cmd, kw["input"]
        return ns(stdout=b"ID3")

    monkeypatch.setattr(audio.subprocess, "run", run)
    assert audio.cut_mp3("lesson.mp3", 1000, 2000) == b"ID3"
    cmd = seen["cmd"]
    assert cmd[cmd.index("-ss") + 1] == "0.850" and cmd[cmd.index("-t") + 1] == "1.300"  # запас 150 мс с каждой стороны
    assert audio.to_mp3(b"wav") == b"ID3" and seen["input"] == b"wav"


def test_prefetch_prepares_each_language(monkeypatch, capsys):
    done = []
    monkeypatch.setattr(prefetch, "StanzaAnalyzer", lambda d: ns(ensure=lambda lang: done.append(("model", lang))))
    monkeypatch.setattr(prefetch, "Voices", lambda d: ns(ensure=lambda lang: done.append(("voice", lang)) or lang))
    prefetch.main(["fr", "en"])
    assert done == [("model", "fr"), ("voice", "fr"), ("model", "en"), ("voice", "en")]
    assert "fr: голос fr" in capsys.readouterr().out
