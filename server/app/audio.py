"""Звук (Ф-9): синтез речи Piper (открытый, работает без интернета) и нарезка записи урока по субтитрам.
Голоса скачиваются с Hugging Face (rhasspy/piper-voices) при первом обращении к языку."""
from __future__ import annotations

import io
import json
import os
import subprocess
import threading
import urllib.parse
import urllib.request
import wave

VOICES_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"

# Голоса, проверенные распознаванием речи (Whisper): фраза синтезируется и распознаётся обратно.
# Многодикторские модели (например, fr_FR-mls-medium, 125 дикторов) для отдельных слов звучат неразборчиво.
PREFERRED = {
    "fr": "fr_FR-siwis-medium", "en": "en_GB-alan-medium", "de": "de_DE-thorsten-medium",
    "es": "es_ES-davefx-medium", "it": "it_IT-paola-medium", "pt": "pt_BR-faber-medium",
    "nl": "nl_NL-ronnie-medium", "pl": "pl_PL-gosia-medium", "cs": "cs_CZ-jirka-medium",
    "sv": "sv_SE-lisa-medium", "fi": "fi_FI-harri-medium", "tr": "tr_TR-dfki-medium",
    "uk": "uk_UA-lada-medium", "ru": "ru_RU-irina-medium",
}
# Произношение по умолчанию: язык страны, где он основной
REGION = {
    "fr": "fr_FR", "en": "en_GB", "de": "de_DE", "es": "es_ES", "it": "it_IT", "pt": "pt_PT", "nl": "nl_NL",
    "pl": "pl_PL", "cs": "cs_CZ", "sv": "sv_SE", "fi": "fi_FI", "tr": "tr_TR", "uk": "uk_UA", "ru": "ru_RU",
}
QUALITY = {"medium": 0, "high": 1, "low": 2, "x_low": 3}


def choose_voice(catalog: dict, lang: str) -> str | None:
    """Проверенный голос языка; если его нет в каталоге — однодикторский, нужной страны, качество medium → high → low."""
    if PREFERRED.get(lang) in catalog:
        return PREFERRED[lang]
    candidates = [
        v for v in catalog.values()
        if v["language"]["family"] == lang and v.get("num_speakers", 1) == 1 and "mls" not in v["key"]
    ]
    if not candidates:
        return None
    region = REGION.get(lang)
    candidates.sort(key=lambda v: (v["language"]["code"] != region, QUALITY.get(v["quality"], 9), v["key"]))
    return candidates[0]["key"]


class Voices:
    def __init__(self, data_dir: str):
        self.dir = os.path.join(data_dir, "voices")
        os.makedirs(self.dir, exist_ok=True)
        self._loaded: dict[str, object] = {}
        self._lock = threading.Lock()
        self._catalog: dict | None = None

    def catalog(self) -> dict:
        if self._catalog is None:
            path = os.path.join(self.dir, "voices.json")
            if not os.path.exists(path):
                urllib.request.urlretrieve(VOICES_BASE + "voices.json", path)
            with open(path, encoding="utf-8") as f:
                self._catalog = json.load(f)
        return self._catalog

    def ensure(self, lang: str) -> str | None:
        """Скачать голос языка; путь к .onnx или None, если голоса нет."""
        key = choose_voice(self.catalog(), lang)
        if not key:
            return None
        files = self.catalog()[key]["files"]
        onnx = next(p for p in files if p.endswith(".onnx"))
        local = os.path.join(self.dir, key + ".onnx")
        for remote, dest in ((onnx, local), (onnx + ".json", local + ".json")):
            if not os.path.exists(dest):
                # в именах бывают буквы вроде «ã» (pt_PT-tugão) — адрес нужно закодировать
                urllib.request.urlretrieve(VOICES_BASE + urllib.parse.quote(remote), dest + ".part")
                os.replace(dest + ".part", dest)
        return local

    def _voice(self, lang: str):
        from piper_tts import PiperVoice

        with self._lock:
            if lang not in self._loaded:
                path = self.ensure(lang)
                self._loaded[lang] = PiperVoice.load(path) if path else None
            return self._loaded[lang]

    def synth_mp3(self, text: str, lang: str) -> bytes | None:
        voice = self._voice(lang)
        if voice is None or not text.strip():
            return None
        buf = io.BytesIO()
        with self._lock, wave.open(buf, "wb") as wav:
            voice.synthesize_wav(text, wav)
        return to_mp3(buf.getvalue())


def to_mp3(wav_bytes: bytes) -> bytes:
    return _ffmpeg(["-f", "wav", "-i", "pipe:0"], wav_bytes)


def cut_mp3(src_path: str, start_ms: int, end_ms: int) -> bytes:
    """Фрагмент записи урока: с небольшим запасом по краям."""
    start = max(0, start_ms - 150) / 1000
    length = (end_ms - start_ms + 300) / 1000
    return _ffmpeg(["-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", src_path], None)


def _ffmpeg(inputs: list[str], data: bytes | None) -> bytes:
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", *inputs, "-ac", "1", "-ar", "22050",
           "-codec:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", "pipe:1"]
    res = subprocess.run(cmd, input=data, capture_output=True, check=True, timeout=60)
    return res.stdout


def is_mp3(head: bytes) -> bool:
    """Проверка по началу файла: тег ID3 или заголовок кадра MPEG."""
    return head[:3] == b"ID3" or (len(head) > 1 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
