from app.pipeline import build_drafts, cue_range
from app.text import parse_lesson

TEXT = """Julie et Marc partent en vacances.
Ils cherchent la gare. Ce n'est pas loin de l'hôtel.
Nous cherchons nos billets, il y a beaucoup de monde.
Ils montent dans la voiture numéro trois."""


def drafts(analyzer, dictionary, text=TEXT, known=frozenset(), native="ru"):
    return build_drafts(parse_lesson(text), "fr", native, analyzer, dictionary, set(known))


def terms(result):
    return [d.term for d in result.drafts]


def test_new_words_in_order_of_appearance(analyzer, dictionary):
    r = drafts(analyzer, dictionary)
    assert terms(r) == ["partir", "vacances", "chercher", "gare", "hôtel", "billet", "beaucoup", "voiture"]


def test_function_words_names_and_numbers_excluded(analyzer, dictionary):
    t = terms(drafts(analyzer, dictionary))
    for word in ("julie", "Julie", "trois", "pas", "et", "la", "ils"):
        assert word not in t


def test_known_words_skipped(analyzer, dictionary):
    r = drafts(analyzer, dictionary, known={"gare", "chercher"})
    assert "gare" not in terms(r) and "chercher" not in terms(r)
    assert r.skipped_known == 2


def test_card_fields(analyzer, dictionary):
    r = drafts(analyzer, dictionary)
    gare = next(d for d in r.drafts if d.term == "gare")
    assert (gare.article, gare.meaning, gare.transcription) == ("la", "станция; вокзал", "/ɡaʁ/")
    assert gare.example == "Ils cherchent la gare."  # первая фраза урока со словом — Ф-8
    hotel = next(d for d in r.drafts if d.term == "hôtel")
    assert hotel.article == "l'"


def test_plural_only_noun(analyzer, dictionary):
    r = drafts(analyzer, dictionary)
    v = next(d for d in r.drafts if d.term == "vacances")
    assert v.meaning == "каникулы"


def test_article_from_text_when_dictionary_has_no_gender(analyzer, dictionary):
    voiture = next(d for d in drafts(analyzer, dictionary).drafts if d.term == "voiture")
    assert voiture.article == "la"
    assert voiture.needs_translation  # в тестовом словаре слова нет → пометка «требует перевода»


def test_glossary_overrides_dictionary_and_adds_words(analyzer, dictionary):
    text = "la gare | железнодорожный вокзал\nle guichet | касса\nIls cherchent la gare. | Они ищут вокзал.\n"
    r = drafts(analyzer, dictionary, text=text)
    by = {d.term: d for d in r.drafts}
    assert by["gare"].meaning == "железнодорожный вокзал"
    assert by["gare"].example_translation == "Они ищут вокзал."
    assert by["guichet"].meaning == "касса"  # слова нет в тексте, но оно в словарике урока


def test_all_known_gives_no_drafts(analyzer, dictionary):
    r = drafts(analyzer, dictionary, text="Ils cherchent la gare.", known={"gare", "chercher"})
    assert r.drafts == []


def test_cue_range_for_example():
    srt = "1\n00:00:01,000 --> 00:00:02,000\nIls cherchent\n\n2\n00:00:02,100 --> 00:00:03,000\nla gare.\n"
    lesson = parse_lesson(srt, is_srt=True)
    from app.text import sentence_spans
    span = sentence_spans(lesson.text)[0]
    assert cue_range(lesson, span) == (1000, 3000)


def test_words_over_limit_are_counted_and_come_next_time(analyzer, dictionary, monkeypatch):
    monkeypatch.setattr("app.pipeline.MAX_CARDS", 5)
    first = drafts(analyzer, dictionary)
    assert (len(first.drafts), first.cut) == (5, 3)
    rest = drafts(analyzer, dictionary, known={d.lemma for d in first.drafts})
    assert terms(rest) == ["billet", "beaucoup", "voiture"] and rest.cut == 0
