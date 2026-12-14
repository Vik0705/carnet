from app.dictionary import article_for, format_ipa, shorten, strip_stress, with_article


def test_stress_marks_removed_only_in_cyrillic():
    assert strip_stress("биле́т") == "билет"
    assert strip_stress("écouter") == "écouter"  # французский акцент — часть слова
    assert strip_stress("está") == "está"
    assert strip_stress("йод") == "йод" and strip_stress("ёлка") == "ёлка"


def test_translation_tables_choose_the_main_sense(dictionary):
    # в русском Викисловаре «билет» только третье значение, но по таблицам переводов оно основное
    e = dictionary.lookup("fr", "billet", "ru", "NOUN")
    assert e.translation == "билет"
    assert e.transcription == "/bi.jɛ/"
    assert e.gender == "m"


def test_junk_gloss_skipped_and_pivot_used(dictionary):
    e = dictionary.lookup("fr", "beaucoup", "ru", "ADV")
    assert e.translation == "много"


def test_english_translation_from_tables(dictionary):
    assert dictionary.lookup("fr", "billet", "en", "NOUN").translation == "ticket"
    assert dictionary.lookup("fr", "écouter", "en", "VERB").translation == "listen"


def test_unknown_word_returns_none(dictionary):
    assert dictionary.lookup("fr", "internet", "ru", "NOUN") is None


def test_shorten():
    assert shorten("отправляться, уезжать; пускаться в путь; уходить; убегать") == "отправляться, уезжать; пускаться в путь"
    assert shorten("идти (в разн. знач.), ходить (обычно …)") == "идти, ходить"
    assert shorten("трансп. станция; вокзал") == "станция; вокзал"


def test_articles():
    assert article_for("fr", "f", "gare") == "la"
    assert article_for("fr", "m", "billet") == "le"
    assert article_for("fr", "m", "hôtel") == "l'"
    assert article_for("de", "n", "Haus") == "das"
    assert article_for("it", "m", "studente") == "lo"
    assert article_for("ru", "m", "вокзал") is None
    assert with_article("l'", "hôtel") == "l'hôtel"
    assert with_article("la", "gare") == "la gare"
    assert format_ipa("[ɡaʁ]") == "/ɡaʁ/"
