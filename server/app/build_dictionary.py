"""Сборка словаря из выгрузок Wiktionary (kaikki.org) в один файл SQLite.

Запускается при сборке сервера (Dockerfile), примерно 3 минуты.
    python -m app.build_dictionary --out /path/dict.sqlite
"""
from __future__ import annotations

import argparse
import collections
import gzip
import json
import os
import sqlite3
import sys
import tempfile
import time
import urllib.request

from .dictionary import LANGS, strip_stress

RU_EDITION = "https://kaikki.org/dictionary/downloads/ru/ru-extract.jsonl.gz"
EN_ENGLISH = "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz"

GENDER_MARKS = (
    ("m", ("Мужской род", "masculine")),
    ("f", ("Женский род", "feminine")),
    ("n", ("Средний род", "neuter")),
)


def gender_of(entry: dict) -> str | None:
    marks = " ".join(map(str, entry.get("categories") or [])) + " " + " ".join(entry.get("tags") or [])
    for g, keys in GENDER_MARKS:
        if any(k in marks for k in keys):
            return g
    return None


def ru_rows(lines):
    """Статьи русского Викисловаря → (lang, word, pos, gender, ipa, gloss)."""
    for line in lines:
        d = json.loads(line)
        lang, word = d.get("lang_code"), d.get("word")
        if lang not in LANGS or not word:
            continue
        glosses = [g for s in d.get("senses") or [] for g in (s.get("glosses") or [])]
        ipa = next((s["ipa"] for s in d.get("sounds") or [] if s.get("ipa")), None)
        yield (lang, word, d.get("pos"), gender_of(d), ipa, " | ".join(glosses[:6]) if glosses else None)


def pivot_rows(lines):
    """Значения английского Викисловаря → строки (номер значения, язык, слово).
    Сам английский заголовок тоже добавляется — из него берётся перевод на английский."""
    sense_id = 0
    for line in lines:
        d = json.loads(line)
        head = d.get("word")
        for sense in d.get("senses") or []:
            groups: dict[str, set] = collections.defaultdict(set)
            for t in sense.get("translations") or []:
                code = t.get("code") or t.get("lang_code")
                if code in LANGS and t.get("word"):
                    groups[t.get("sense") or ""].add((code, strip_stress(t["word"])))
            for items in groups.values():
                sense_id += 1
                if head:
                    items = items | {("en", head)}
                for code, word in items:
                    yield (sense_id, code, word)


def download(url: str, dest: str) -> str:
    t = time.time()
    print(f"Скачиваю {url}", flush=True)
    urllib.request.urlretrieve(url, dest)
    print(f"  {os.path.getsize(dest) // 2**20} МБ за {time.time() - t:.0f} с", flush=True)
    return dest


def build(out: str, ru_path: str, en_path: str) -> None:
    tmp = out + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    db = sqlite3.connect(tmp)
    db.executescript(
        """
        pragma journal_mode = off; pragma synchronous = off;
        create table entries (lang text, word text, pos text, gender text, ipa text, gloss text);
        create table pivot (sense_id integer, lang text, word text);
        """
    )
    for name, path, rows, sql, size in (
        ("entries", ru_path, ru_rows, "insert into entries values (?,?,?,?,?,?)", 6),
        ("pivot", en_path, pivot_rows, "insert into pivot values (?,?,?)", 3),
    ):
        t = time.time()
        batch = []
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for row in rows(f):
                batch.append(row)
                if len(batch) >= 50000:
                    db.executemany(sql, batch)
                    batch.clear()
        db.executemany(sql, batch)
        count = db.execute(f"select count(*) from {name}").fetchone()[0]
        print(f"  {name}: {count} строк за {time.time() - t:.0f} с", flush=True)
    db.executescript(
        """
        create index entries_word on entries (lang, word);
        create index pivot_word on pivot (lang, word);
        create index pivot_sense on pivot (sense_id, lang);
        """
    )
    db.commit()
    db.execute("vacuum")
    db.close()
    os.replace(tmp, out)
    print(f"Готово: {out}, {os.path.getsize(out) // 2**20} МБ", flush=True)


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--ru", help="уже скачанный ru-extract.jsonl.gz")
    p.add_argument("--en", help="уже скачанный kaikki.org-dictionary-English.jsonl.gz")
    a = p.parse_args(argv)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        ru = a.ru or download(RU_EDITION, os.path.join(d, "ru.jsonl.gz"))
        en = a.en or download(EN_ENGLISH, os.path.join(d, "en.jsonl.gz"))
        build(a.out, ru, en)


if __name__ == "__main__":
    main(sys.argv[1:])
