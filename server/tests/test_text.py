from app.text import clean_sentence, looks_like_srt, normalize, parse_lesson, parse_srt, sentence_spans, split_parallel

SRT = """1
00:00:01,000 --> 00:00:03,500
<i>Bonjour</i> Marc !

2
00:00:04,000 --> 00:00:06,250
Où est la gare ?
"""


def test_nfc_keeps_diacritics_as_single_characters():
    decomposed = "été"  # «été» из букв и отдельных знаков
    assert normalize(decomposed) == "été"
    assert normalize("﻿ça\r\nva") == "ça\nva"


def test_srt_parsing():
    cues = parse_srt(SRT)
    assert [(c.start_ms, c.end_ms, c.text) for c in cues] == [(1000, 3500, "Bonjour Marc !"), (4000, 6250, "Où est la gare ?")]
    assert looks_like_srt(SRT)
    assert not looks_like_srt("Bonjour Marc !")


def test_srt_lesson_keeps_positions_of_cues():
    lesson = parse_lesson(SRT, is_srt=True)
    a, b, cue = lesson.cue_spans[1]
    assert lesson.text[a:b] == "Où est la gare ?"
    assert [lesson.text[x:y] for x, y in sentence_spans(lesson.text)] == ["Bonjour Marc !", "Où est la gare ?"]
    assert cue.start_ms == 4000


def test_parallel_translation_lines():
    assert split_parallel("la gare | вокзал") == ("la gare", "вокзал")
    assert split_parallel("le quai\tплатформа") == ("le quai", "платформа")
    assert split_parallel("Texte sans traduction.") is None
    assert split_parallel("| вокзал") is None


def test_glossary_and_phrase_translation():
    lesson = parse_lesson("la gare | вокзал\nJe vais à la gare. | Я иду на вокзал.\nIls cherchent le quai.")
    assert lesson.glossary == [("la gare", "вокзал")]
    assert lesson.phrase_translations == {"Je vais à la gare.": "Я иду на вокзал."}
    # словарик не попадает в текст урока, а фразы попадают — без перевода
    assert lesson.text == "Je vais à la gare.\nIls cherchent le quai."


def test_sentences_dialogue_stays_whole():
    text = "— Nous avons nos billets ? demande Marc.\n— Oui, répond Julie. Ils cherchent le quai.\nLeçon 5"
    parts = [text[a:b] for a, b in sentence_spans(text)]
    assert parts == ["— Nous avons nos billets ? demande Marc.", "— Oui, répond Julie.", "Ils cherchent le quai.", "Leçon 5"]
    assert clean_sentence(parts[0]) == "Nous avons nos billets ? demande Marc."
