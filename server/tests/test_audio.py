import json
from pathlib import Path

from app.audio import PREFERRED, choose_voice, is_mp3


def voice(key, family, code, quality="medium", speakers=1):
    return key, {"key": key, "quality": quality, "num_speakers": speakers,
                 "language": {"family": family, "code": code}, "files": {}}


def test_preferred_voice_wins():
    catalog = dict([voice("fr_FR-mls-medium", "fr", "fr_FR", speakers=125), voice("fr_FR-siwis-medium", "fr", "fr_FR")])
    assert choose_voice(catalog, "fr") == "fr_FR-siwis-medium"


def test_multi_speaker_models_never_chosen():
    # раньше первым по алфавиту выбирался многодикторский fr_FR-mls-medium — речь была неразборчива
    catalog = dict([voice("xx_XX-aaa-medium", "xx", "xx_XX", speakers=40), voice("xx_XX-mls-medium", "xx", "xx_XX"),
                    voice("xx_XX-zed-low", "xx", "xx_XX", quality="low")])
    assert choose_voice(catalog, "xx") == "xx_XX-zed-low"


def test_every_course_language_has_a_checked_voice():
    for lang in ("fr", "en", "de", "es", "it", "pt", "nl", "pl", "cs", "sv", "fi", "tr", "uk", "ru"):
        assert lang in PREFERRED


def test_mp3_signature():
    assert is_mp3(b"ID3\x04") and is_mp3(b"\xff\xfb\x90\x00")
    assert not is_mp3(b"RIFF") and not is_mp3(b"%PDF")
