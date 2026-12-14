"""Сервер обработки уроков Carnet (FastAPI).

POST /lessons — текст урока (+ аудио) → черновики карточек в базе. Дальше их проверяет пользователь на Э-5.
GET  /health  — состояние сервера.
"""
from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import uuid

import httpx
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from .audio import Voices, cut_mp3, is_mp3
from .dictionary import NATIVE_LANGS, Dictionary, with_article
from .nlp import StanzaAnalyzer
from .pipeline import build_drafts, cue_range
from .supa import Supa, SupaError
from .text import looks_like_srt, parse_lesson

log = logging.getLogger("carnet")
logging.basicConfig(level=logging.INFO)

SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")
DATA_DIR = os.environ.get("DATA_DIR", os.path.expanduser("~/data"))
DICT_PATH = os.path.join(DATA_DIR, "dict.sqlite")

# Сообщения из раздела 5 SyRS
MSG_EMPTY = "Текст урока пуст"
MSG_FORMAT = "Формат не поддерживается"
MSG_AUDIO = "Аудиофайл не поддерживается"
MAX_TEXT = 20 * 1024 * 1024
MAX_AUDIO = 50 * 1024 * 1024

app = FastAPI(title="Carnet")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",")],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

analyzer = StanzaAnalyzer(os.path.join(DATA_DIR, "stanza"))
voices = Voices(DATA_DIR)
_dictionary: Dictionary | None = None
_busy = asyncio.Lock()  # тяжёлая обработка — по одному уроку за раз


def make_client() -> httpx.AsyncClient:
    """Клиент для Supabase (в тестах подменяется)."""
    return httpx.AsyncClient(timeout=60)


def dictionary() -> Dictionary | None:
    global _dictionary
    if _dictionary is None and os.path.exists(DICT_PATH):
        _dictionary = Dictionary(DICT_PATH)
    return _dictionary


@app.get("/health")
def health():
    return {"status": "ok", "dictionary": os.path.exists(DICT_PATH), "configured": bool(SUPABASE_URL)}


async def _read_limited(f: UploadFile, limit: int) -> bytes | None:
    data = await f.read(limit + 1)
    return None if len(data) > limit else data


@app.post("/lessons")
async def process_lesson(
    authorization: str = Header(default=""),
    course_id: str = Form(...),
    title: str = Form(...),
    text: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    audio: UploadFile | None = File(default=None),
):
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "Нужно войти в систему")
    title = title.strip()
    if not 1 <= len(title) <= 200:
        raise HTTPException(400, "Введите название урока (до 200 символов)")

    # ---- Текст урока: вставка или файл .txt / .srt (UTF-8), до 20 МБ
    is_srt = False
    if file is not None and file.filename:
        name = file.filename.lower()
        if not name.endswith((".txt", ".srt")):
            raise HTTPException(400, MSG_FORMAT)
        data = await _read_limited(file, MAX_TEXT)
        if data is None:
            raise HTTPException(400, MSG_FORMAT)
        try:
            raw = data.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(400, MSG_FORMAT)
        is_srt = name.endswith(".srt")
    else:
        raw = text or ""
        is_srt = looks_like_srt(raw)
    if not raw.strip():
        raise HTTPException(400, MSG_EMPTY)

    supa = Supa(SUPABASE_URL, SUPABASE_ANON_KEY, token)
    async with make_client() as client:
        course = await supa.course(client, course_id)
        if not course:
            raise HTTPException(404, "Курс не найден")
        if course["type"] != "language":
            raise HTTPException(400, "Текст урока загружается только в курс иностранного языка")
        lang, native = course["target_lang"], course["native_lang"]
        if native not in NATIVE_LANGS:
            log.info("язык перевода %s: словаря нет, переводы останутся пустыми", native)

        # ---- Аудио урока: mp3 до 50 МБ — для нарезки примеров по субтитрам
        audio_path = None
        if audio is not None and audio.filename:
            adata = await _read_limited(audio, MAX_AUDIO)
            if adata is None or not audio.filename.lower().endswith(".mp3") or not is_mp3(adata[:4]):
                raise HTTPException(400, MSG_AUDIO)
            tmp = tempfile.NamedTemporaryFile(suffix=".mp3", delete=False)
            tmp.write(adata)
            tmp.close()
            audio_path = tmp.name

        try:
            lesson = parse_lesson(raw, is_srt)
            known = await supa.known_lemmas(client, course_id)
            async with _busy:
                result = await run_in_threadpool(
                    build_drafts, lesson, lang, native if native in NATIVE_LANGS else "ru",
                    analyzer, dictionary(), known,
                )
                if native not in NATIVE_LANGS:
                    for d in result.drafts:
                        d.meaning, d.needs_translation = None, True
                if not result.drafts:
                    return {"no_new_words": True, "skipped_known": result.skipped_known}
                ids = [str(uuid.uuid4()) for _ in result.drafts]
                sounds = await run_in_threadpool(_make_audio, result.drafts, lesson, lang, audio_path)
        finally:
            if audio_path:
                os.unlink(audio_path)

        # ---- Звук в хранилище: audio/{пользователь}/{курс}/{карточка}-word.mp3
        user = supa.user_id()
        paths: list[tuple[str | None, str | None]] = []
        jobs = []
        sem = asyncio.Semaphore(8)

        async def up(path: str, data: bytes) -> str | None:
            async with sem:
                return path if await supa.upload(client, "audio", path, data) else None

        for card_id, (word_mp3, ex_mp3) in zip(ids, sounds):
            base = f"{user}/{course_id}/{card_id}"
            jobs.append(up(f"{base}-word.mp3", word_mp3) if word_mp3 and user else _none())
            jobs.append(up(f"{base}-example.mp3", ex_mp3) if ex_mp3 and user else _none())
        uploaded = await asyncio.gather(*jobs)
        paths = list(zip(uploaded[0::2], uploaded[1::2]))

        # ---- Урок и черновики карточек (status = draft) — Ф-10
        try:
            row = await supa.insert(
                client, "lessons",
                {"course_id": course_id, "title": title, "kind": "text",
                 "source_text": raw if not is_srt else None, "srt_text": raw if is_srt else None},
                returning=True,
            )
            lesson_id = row[0]["id"]
            cards = [
                {
                    "id": card_id, "course_id": course_id, "lesson_id": lesson_id,
                    "term": d.term, "lemma": d.lemma, "article": d.article,
                    "transcription": d.transcription, "meaning": d.meaning,
                    "needs_translation": d.needs_translation,
                    "example": d.example, "example_translation": d.example_translation,
                    "word_audio_path": w, "example_audio_path": e, "status": "draft",
                }
                for card_id, d, (w, e) in zip(ids, result.drafts, paths)
            ]
            await supa.insert(client, "cards", cards, on_conflict="course_id,lemma")
        except SupaError as err:
            log.error("запись в базу: %s", err)
            raise HTTPException(502, "Не удалось сохранить карточки в базе. Проверьте, выполнен ли файл 003 в Supabase.")

    return {
        "lesson_id": lesson_id,
        "cards": len(cards),
        "needs_translation": sum(1 for d in result.drafts if d.needs_translation),
        "skipped_known": result.skipped_known,
    }


async def _none():
    return None


def _make_audio(drafts, lesson, lang: str, audio_path: str | None) -> list[tuple[bytes | None, bytes | None]]:
    """Слово — синтез (с артиклем). Пример — фрагмент записи урока по субтитрам, иначе синтез."""
    out = []
    cache: dict[str, bytes | None] = {}
    for d in drafts:
        word = ex = None
        try:
            word = voices.synth_mp3(with_article(d.article, d.term), lang)
            if d.example:
                rng = cue_range(lesson, d.example_span) if audio_path else None
                if rng:
                    ex = cut_mp3(audio_path, *rng)
                else:
                    if d.example not in cache:
                        cache[d.example] = voices.synth_mp3(d.example, lang)
                    ex = cache[d.example]
        except Exception as err:  # без звука карточка всё равно нужна: на сайте сработает голос браузера
            log.warning("звук для %s: %s", d.term, err)
        out.append((word, ex))
    return out
