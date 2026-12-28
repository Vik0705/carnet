"""Ответы сервера при сбоях и нештатных данных."""
import asyncio
import os

import httpx
import pytest
from tests.test_api import AUTH, api, post  # noqa: F401  (api — заготовка pytest)

import app.main as main
from app import build_dictionary
from app.supa import Supa, SupaError

WORD_ID = "33333333-3333-3333-3333-333333333333"


def with_handler(monkeypatch, handler):
    monkeypatch.setattr(main, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))


def words(client, **extra):
    body = {"course_id": "c1", "words": [{"id": WORD_ID, "term": "gare", "translate": True}], **extra}
    return client.post("/words", json=body, headers=AUTH)


def test_health(api, monkeypatch, dict_path):
    client, _ = api
    monkeypatch.setattr(main, "DICT_PATH", dict_path)
    assert client.get("/health").json() == {"status": "ok", "dictionary": True, "configured": True}


def test_title_is_required(api):
    client, _ = api
    r = post(client, title="  ", text="Bonjour")
    assert r.status_code == 400 and "название" in r.json()["detail"]


def test_oversized_text_is_rejected(api, monkeypatch):
    client, _ = api
    monkeypatch.setattr(main, "MAX_TEXT", 10)
    r = post(client, files={"file": ("lesson.txt", b"a" * 11)})
    assert r.status_code == 400 and r.json()["detail"] == main.MSG_FORMAT


def test_foreign_course_is_not_found(api, monkeypatch):
    client, _ = api
    with_handler(monkeypatch, lambda req: httpx.Response(200, json=[]))
    assert post(client, text="La gare").status_code == 404
    assert words(client).status_code == 404


def test_expired_login_is_not_found(api, monkeypatch):
    client, _ = api
    with_handler(monkeypatch, lambda req: httpx.Response(401, json={}))
    assert post(client, text="La gare").status_code == 404


def test_database_failure_is_reported(api, monkeypatch):
    client, fake = api

    def handler(req):
        if req.method == "POST" and req.url.path.endswith("/rest/v1/cards"):
            return httpx.Response(500, text="нет столбца")
        return fake.handler(req)

    with_handler(monkeypatch, handler)
    r = post(client, text="Ils cherchent la gare.")
    assert r.status_code == 502 and "Не удалось сохранить" in r.json()["detail"]


def test_card_is_created_when_sound_fails(api, monkeypatch):
    client, fake = api

    class Broken:
        def synth_mp3(self, text, lang):
            raise RuntimeError("нет голоса")

    monkeypatch.setattr(main, "voices", Broken())
    assert post(client, text="Ils cherchent la gare.").json()["cards"] == 2
    assert all(c["word_audio_path"] is None for c in fake.inserted["cards"][0])
    assert words(client).json()["words"][0]["word_audio_path"] is None


def test_native_language_without_dictionary_leaves_translation_empty(api, monkeypatch):
    client, fake = api

    def handler(req):
        if req.method == "GET" and req.url.path.endswith("/courses"):
            return httpx.Response(200, json=[{"id": "c1", "type": "language", "target_lang": "fr", "native_lang": "ja"}])
        return fake.handler(req)

    with_handler(monkeypatch, handler)
    r = post(client, text="Ils cherchent la gare.").json()
    assert r["cards"] == r["needs_translation"] == 2
    assert words(client).json()["words"][0]["meaning"] is None


def test_words_need_login_and_language_course(api):
    client, fake = api
    assert client.post("/words", json={"course_id": "c1", "words": [{"id": WORD_ID, "term": "gare"}]}).status_code == 401
    fake.course_type = "terms"
    assert words(client).status_code == 400


def test_dictionary_is_opened_once(monkeypatch, dict_path):
    monkeypatch.setattr(main, "_dictionary", None)
    monkeypatch.setattr(main, "DICT_PATH", dict_path)
    assert main.dictionary() is main.dictionary() is not None


def test_real_client_has_timeout():
    client = main.make_client()
    assert client.timeout.read == 60
    asyncio.run(client.aclose())


def test_broken_token_and_long_lists():
    supa = Supa("https://x.supabase.co/", "anon", "broken-token")
    assert supa.user_id() is None
    ranges = []

    def handler(req):
        ranges.append(req.headers["range"])
        return httpx.Response(200, json=[{"lemma": "a"}] * (1000 if len(ranges) == 1 else 3))

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await supa._get_all(c, "cards", {})

    assert len(asyncio.run(go())) == 1003 and ranges == ["0-999", "1000-1999"]  # читаем страницами
    assert SupaError(500, "x").status == 500


def test_dictionary_builder_downloads_missing_sources(monkeypatch, tmp_path):
    from tests.conftest import EN_ENTRIES, RU_ENTRIES, _gz

    def retrieve(url, dest):
        _gz(dest, RU_ENTRIES if url == build_dictionary.RU_EDITION else EN_ENTRIES)

    monkeypatch.setattr(build_dictionary.urllib.request, "urlretrieve", retrieve)
    out = tmp_path / "data" / "dict.sqlite"
    build_dictionary.main(["--out", str(out)])
    from app.dictionary import Dictionary
    assert Dictionary(str(out)).lookup("fr", "billet", "ru", "NOUN").translation == "билет"
    assert os.path.exists(out)
