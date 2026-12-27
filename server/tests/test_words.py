"""Слова из готового списка: POST /words (Ф-14)."""
from .test_api import AUTH, USER, api  # noqa: F401  (api — общая заготовка)

ID = "00000000-0000-4000-8000-00000000000"


def words(client, *items):
    body = {"course_id": "c1", "words": [{"id": f"{ID}{n}", **w} for n, w in enumerate(items)]}
    return client.post("/words", json=body, headers=AUTH)


def test_single_words_get_translation_article_and_sound(api):
    client, fake = api
    r = words(client, {"term": "gare", "translate": True}, {"term": "cherchons", "translate": True}, {"term": "internet", "translate": True})
    assert r.status_code == 200, r.text
    gare, chercher, unknown = r.json()["words"]
    assert (gare["article"], gare["meaning"], gare["transcription"]) == ("la", "станция; вокзал", "/ɡaʁ/")
    assert (chercher["term"], chercher["lemma"], chercher["meaning"]) == ("chercher", "chercher", "искать")
    assert unknown["meaning"] is None and unknown["term"] == "internet"
    assert fake.uploads == [f"{USER}/c1/{ID}{n}-word.mp3" for n in range(3)]


def test_word_with_translation_keeps_spelling(api):
    client, _ = api
    w = words(client, {"term": "billets", "article": "les"}).json()["words"][0]
    assert (w["term"], w["article"], w["meaning"], w["lemma"]) == ("billets", "les", None, None)


def test_errors(api):
    client, fake = api
    assert client.post("/words", json={"course_id": "c1", "words": [{"id": f"{ID}0", "term": "gare"}]}).status_code == 401
    assert client.post("/words", json={"course_id": "c1", "words": []}, headers=AUTH).status_code == 422
    fake.course_type = "terms"
    assert words(client, {"term": "gare"}).status_code == 400
