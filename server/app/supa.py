"""Обращения к Supabase от имени пользователя.

Сервер не хранит секретных ключей: все запросы идут с токеном вошедшего пользователя,
поэтому правила доступа RLS работают так же, как для сайта, — чужой курс сервер не увидит (Ф-15).
"""
from __future__ import annotations

import base64
import json

import httpx


class Supa:
    def __init__(self, url: str, anon_key: str, token: str):
        self.url = url.rstrip("/")
        self.headers = {"apikey": anon_key, "Authorization": f"Bearer {token}"}
        self.token = token

    def user_id(self) -> str | None:
        """id пользователя из токена — только для имени папки в хранилище; проверку делает сам Supabase."""
        try:
            payload = self.token.split(".")[1]
            payload += "=" * (-len(payload) % 4)
            return json.loads(base64.urlsafe_b64decode(payload)).get("sub")
        except Exception:
            return None

    async def _get_all(self, client: httpx.AsyncClient, path: str, params: dict) -> list[dict]:
        """Supabase отдаёт не больше 1000 строк за раз — читаем по страницам."""
        rows: list[dict] = []
        step = 1000
        while True:
            r = await client.get(
                f"{self.url}/rest/v1/{path}",
                params=params,
                headers={**self.headers, "Range-Unit": "items", "Range": f"{len(rows)}-{len(rows) + step - 1}"},
            )
            r.raise_for_status()
            page = r.json()
            rows.extend(page)
            if len(page) < step:
                return rows

    async def course(self, client: httpx.AsyncClient, course_id: str) -> dict | None:
        r = await client.get(
            f"{self.url}/rest/v1/courses",
            params={"id": f"eq.{course_id}", "select": "id,type,target_lang,native_lang"},
            headers=self.headers,
        )
        if r.status_code in (400, 401, 403):
            return None
        r.raise_for_status()
        rows = r.json()
        return rows[0] if rows else None

    async def known_lemmas(self, client: httpx.AsyncClient, course_id: str) -> set[str]:
        """Слова, на которые уже есть карточка в курсе (в любом статусе), и слова из колоды Anki — Ф-5."""
        cards = await self._get_all(client, "cards", {"course_id": f"eq.{course_id}", "select": "lemma"})
        known = await self._get_all(client, "known_words", {"course_id": f"eq.{course_id}", "select": "lemma"})
        return {r["lemma"].lower() for r in cards + known if r.get("lemma")}

    async def upload(self, client: httpx.AsyncClient, bucket: str, path: str, data: bytes) -> bool:
        r = await client.post(
            f"{self.url}/storage/v1/object/{bucket}/{path}",
            content=data,
            headers={**self.headers, "Content-Type": "audio/mpeg", "x-upsert": "true"},
        )
        return r.status_code < 300

    async def insert(self, client: httpx.AsyncClient, table: str, rows: list[dict] | dict, *,
                     on_conflict: str | None = None, returning: bool = False) -> list[dict]:
        prefer = ["return=representation" if returning else "return=minimal"]
        params = {}
        if on_conflict:
            prefer.append("resolution=ignore-duplicates")
            params["on_conflict"] = on_conflict
        r = await client.post(
            f"{self.url}/rest/v1/{table}",
            params=params,
            json=rows,
            headers={**self.headers, "Prefer": ",".join(prefer)},
        )
        if r.status_code >= 300:
            raise SupaError(r.status_code, r.text)
        return r.json() if returning else []


class SupaError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"Supabase {status}: {body[:300]}")
        self.status = status
