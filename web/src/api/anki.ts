// Обмен с Anki в браузере: учёт колоды (Ф-5) и выгрузка в .apkg со звуком (Ф-13).
import { supabase } from '../lib/supabase';
import type { Card, Course, Lesson } from '../lib/types';
import type { NoteType } from '../anki/read';
import { DataError, listCards } from './data';
import { describeWords, serverAlive } from './server';

export async function readDeck(file: File): Promise<NoteType[]> {
  const [{ loadSqlite }, { readApkg }] = await Promise.all([import('../anki/sqlite'), import('../anki/read')]);
  return readApkg(await loadSqlite(), new Uint8Array(await file.arrayBuffer()));
}

export async function knownCount(courseId: string): Promise<number> {
  const { count, error } = await supabase.from('known_words').select('id', { count: 'exact', head: true }).eq('course_id', courseId);
  if (error) throw new DataError(error.message, error.code);
  return count ?? 0;
}

export async function saveKnown(courseId: string, words: string[]): Promise<void> {
  for (let i = 0; i < words.length; i += 500) {
    const rows = words.slice(i, i + 500).map((lemma) => ({ course_id: courseId, lemma, source: 'anki' }));
    const { error } = await supabase.from('known_words').upsert(rows, { onConflict: 'course_id,lemma', ignoreDuplicates: true });
    if (error) throw new DataError(error.message, error.code);
  }
}

export async function forgetKnown(courseId: string): Promise<void> {
  const { error } = await supabase.from('known_words').delete().eq('course_id', courseId);
  if (error) throw new DataError(error.message, error.code);
}

async function inParallel<T>(jobs: (() => Promise<T>)[], limit = 6): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]();
      }
    }),
  );
  return out;
}

async function download(path: string | null | undefined): Promise<Uint8Array | null> {
  if (!path) return null;
  const { data } = await supabase.storage.from('audio').download(path);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}

/** Озвучить карточки без mp3 (добавленные вручную), если сервер запущен. */
async function voiceMissing(course: Course, cards: Card[], onStatus: (s: string) => void): Promise<void> {
  const silent = cards.filter((c) => !c.word_audio_path);
  if (course.type !== 'language' || silent.length === 0 || !(await serverAlive())) return;
  try {
    const info = await describeWords(
      course.id,
      silent.map((c) => ({ id: c.id, term: c.term, article: c.article, translate: false })),
      (n) => onStatus(`Озвучиваю карточки без звука: ${n} из ${silent.length}…`),
    );
    for (const c of silent) {
      const w = info.get(c.id);
      if (!w?.word_audio_path) continue;
      c.word_audio_path = w.word_audio_path;
      c.article ??= w.article; // в записи слово звучит с артиклем — на карточке он тоже нужен (Ф-7)
      await supabase.from('cards').update({ word_audio_path: c.word_audio_path, article: c.article }).eq('id', c.id);
    }
  } catch {
    /* выгрузим без звука и сообщим об этом */
  }
}

/** Выгрузить курс или один урок: файл сохраняется в загрузки. */
export async function exportToAnki(
  course: Course,
  lessons: Lesson[],
  lessonId: string | null,
  onStatus: (s: string) => void,
): Promise<{ cards: number; silent: number; file: string }> {
  onStatus('Собираю карточки…');
  const cards = (await listCards(course.id)).filter((c) => !lessonId || c.lesson_id === lessonId);
  if (cards.length === 0) throw new Error('Нет подтверждённых карточек для выгрузки');
  await voiceMissing(course, cards, onStatus);

  let done = 0;
  const audio = await inParallel(
    cards.map((c) => async () => {
      const pair = [await download(c.word_audio_path), await download(c.example_audio_path)] as const;
      onStatus(`Скачиваю звук: ${++done} из ${cards.length}…`);
      return pair;
    }),
  );
  onStatus('Собираю файл…');
  const [{ loadSqlite }, { apkgFileName, buildApkg }] = await Promise.all([import('../anki/sqlite'), import('../anki/write')]);
  const titles = new Map(lessons.map((l) => [l.id, l.title]));
  const bytes = await buildApkg(
    await loadSqlite(),
    course,
    cards.map((c, i) => ({
      ...c,
      lesson: c.lesson_id ? titles.get(c.lesson_id) ?? null : null,
      wordAudio: audio[i][0],
      exampleAudio: audio[i][1],
    })),
  );
  const file = lessonId ? apkgFileName(course.title, titles.get(lessonId) ?? '') : apkgFileName(course.title);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { cards: cards.length, silent: course.type === 'language' ? audio.filter((p) => !p[0]).length : 0, file };
}
