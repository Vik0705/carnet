"""API сервера целиком: Supabase и синтез речи подменены, остальное настоящее."""
import base64
import json

import httpx
import pytest
from fastapi.testclient import TestClient

import app.main as main

USER = "11111111-1111-1111-1111-111111111111"
TOKEN = "x." + base64.urlsafe_b64encode(json.dumps({"sub": USER}).encode()).decode().rstrip("=") + ".y"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


class FakeSupabase:
    def __init__(self, course_type="language", known=()):
        self.course_type = course_type
        self.known = list(known)
        self.inserted: dict[str, list] = {}
        self.uploads: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        assert request.headers["authorization"] == f"Bearer {TOKEN}"  # всё — от имени пользователя
        if request.method == "GET" and path.endswith("/courses"):
            return httpx.Response(200, json=[{"id": "c1", "type": self.course_type, "target_lang": "fr", "native_lang": "ru"}])
        if request.method == "GET" and path.endswith("/cards"):
            return httpx.Response(200, json=[{"lemma": k} for k in self.known])
        if request.method == "GET" and path.endswith("/known_words"):
            return httpx.Response(200, json=[])
        if request.method == "POST" and "/storage/v1/object/audio/" in path:
            self.uploads.append(path.split("/audio/")[1])
            return httpx.Response(200, json={})
        if request.method == "POST" and "/rest/v1/" in path:
            table = path.rsplit("/", 1)[1]
            body = json.loads(request.content)
            self.inserted.setdefault(table, []).append(body)
            if table == "lessons":
                return httpx.Response(201, json=[{"id": "lesson-1"}])
            return httpx.Response(201)
        return httpx.Response(404)


class FakeVoices:
    def synth_mp3(self, text, lang):
        return b"ID3fake"


@pytest.fixture()
def api(monkeypatch, analyzer, dictionary):
    fake = FakeSupabase()
    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon")
    monkeypatch.setattr(main, "analyzer", analyzer)
    monkeypatch.setattr(main, "voices", FakeVoices())
    monkeypatch.setattr(main, "dictionary", lambda: dictionary)
    monkeypatch.setattr(main, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))
    return TestClient(main.app), fake


def post(client, **fields):
    files = fields.pop("files", None)
    data = {"course_id": "c1", "title": "Leçon 1", **fields}
    return client.post("/lessons", data=data, files=files, headers=AUTH)


def test_lesson_becomes_draft_cards(api):
    client, fake = api
    r = post(client, text="Ils cherchent la gare.\nNous cherchons nos billets.")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"lesson_id": "lesson-1", "cards": 3, "needs_translation": 0, "skipped_known": 0, "cut": 0}
    cards = fake.inserted["cards"][0]
    assert [c["term"] for c in cards] == ["chercher", "gare", "billet"]
    assert cards[1]["article"] == "la" and cards[1]["meaning"] == "станция; вокзал"
    assert all(c["status"] == "draft" and c["lesson_id"] == "lesson-1" for c in cards)
    assert all(c["word_audio_path"].startswith(f"{USER}/c1/") for c in cards)
    assert len(fake.uploads) == 6  # слово и пример для каждой карточки


def test_known_words_message(api):
    client, fake = api
    fake.known = ["gare", "chercher", "billet"]
    r = post(client, text="Ils cherchent la gare. Nous cherchons nos billets.")
    assert r.json() == {"no_new_words": True, "skipped_known": 3}
    assert "lessons" not in fake.inserted  # урок без новых слов не создаётся


@pytest.mark.parametrize(
    "fields,message",
    [
        ({"text": "   "}, "Текст урока пуст"),
        ({"files": {"file": ("lecon.pdf", b"%PDF", "application/pdf")}}, "Формат не поддерживается"),
        ({"files": {"file": ("lecon.txt", "été".encode("cp1252"), "text/plain")}}, "Формат не поддерживается"),
        ({"text": "Ils cherchent la gare.", "files": {"audio": ("a.mp3", b"not audio", "audio/mpeg")}}, "Аудиофайл не поддерживается"),
    ],
)
def test_input_errors_use_syrs_messages(api, fields, message):
    client, _ = api
    r = post(client, **fields)
    assert r.status_code == 400
    assert r.json()["detail"] == message


def test_srt_file_accepted(api):
    client, fake = api
    srt = "1\n00:00:01,000 --> 00:00:02,000\nIls cherchent\n\n2\n00:00:02,100 --> 00:00:03,000\nla gare.\n"
    r = post(client, files={"file": ("lecon.srt", srt.encode(), "application/x-subrip")})
    assert r.status_code == 200, r.text
    assert fake.inserted["lessons"][0]["srt_text"].startswith("1\n")


def test_terms_course_rejected(api):
    client, fake = api
    fake.course_type = "terms"
    assert post(client, text="Ils cherchent la gare.").status_code == 400


def test_login_required(api):
    client, _ = api
    r = client.post("/lessons", data={"course_id": "c1", "title": "x", "text": "y"})
    assert r.status_code == 401
