// Добавление карточек готовым списком (Ф-14): черновики → проверка на Э-5.
import { supabase } from '../lib/supabase';
import type { ListRow, Skipped } from '../lib/list';
import { lemmaKey } from '../lib/text';
import type { Course } from '../lib/types';
import { allRows, createLesson, DataError, listLessons } from './data';
import { describeWords, serverAlive, type WordInfo } from './server';

export interface ListResult {
  added: number;
  skipped: Skipped[];
  lessons: { id: string; title: string; added: number }[];
  withoutTranslation: number;
  serverUsed: boolean;
}

export async function addList(
  course: Course,
  rows: ListRow[],
  parseSkipped: Skipped[],
  defaultLesson: string,
  onStatus: (s: string) => void,
): Promise<ListResult> {
  const isLanguage = course.type === 'language';
  const skipped = [...parseSkipped];
  onStatus('Проверяю, каких слов ещё нет в курсе…');

  const key = (term: string) => (isLanguage ? lemmaKey(term) : term.toLowerCase());
  const seen = new Map<string, string>(); // ключ → почему слово пропускается
  const cards = await allRows<{ term: string; lemma: string | null }>((a, b) =>
    supabase.from('cards').select('term, lemma').eq('course_id', course.id).order('id').range(a, b),
  );
  for (const c of cards) {
    if (c.lemma) seen.set(c.lemma, 'уже есть в курсе');
    seen.set(key(c.term), 'уже есть в курсе');
  }
  if (isLanguage) {
    const known = await allRows<{ lemma: string }>((a, b) =>
      supabase.from('known_words').select('lemma').eq('course_id', course.id).order('id').range(a, b),
    );
    for (const w of known) if (!seen.has(w.lemma)) seen.set(w.lemma, 'уже есть в колоде Anki');
  }

  type Item = { id: string; row: ListRow; info?: WordInfo };
  const take = (items: Item[], keyOf: (i: Item) => string) => {
    const used = new Map(seen);
    return items.filter((i) => {
      const k = keyOf(i);
      const reason = used.get(k);
      if (reason) skipped.push({ line: i.row.line, reason });
      else used.set(k, 'повтор в списке');
      return !reason;
    });
  };
  let items = take(rows.map((row) => ({ id: crypto.randomUUID(), row })), (i) => key(i.row.term));

  // Сервер подбирает перевод к одиночным словам и озвучивает все. Без него карточки тоже создаются.
  let serverUsed = false;
  if (isLanguage && items.length > 0 && (await serverAlive(8000))) {
    try {
      const info = await describeWords(
        course.id,
        items.map(({ id, row }) => ({ id, term: row.term, article: row.article, translate: !row.meaning })),
        (done) => onStatus(`Подбираю перевод и звук: ${done} из ${items.length}…`),
      );
      items = items.map((i) => ({ ...i, info: info.get(i.id) }));
      items = take(items, (i) => i.info?.lemma ?? key(i.row.term)); // «cherchons» могло оказаться известным «chercher»
      serverUsed = true;
    } catch {
      /* сервер остановился посреди работы — добавляем то, что есть */
    }
  }
  if (items.length === 0) return { added: 0, skipped, lessons: [], withoutTranslation: 0, serverUsed };

  onStatus('Сохраняю карточки…');
  const existing = await listLessons(course.id);
  const lessons = new Map<string, { id: string; title: string; added: number }>();
  for (const i of items) {
    const title = i.row.lesson ?? defaultLesson;
    const k = title.toLowerCase();
    if (!lessons.has(k)) {
      const lesson = existing.find((l) => l.title.toLowerCase() === k) ?? (await createLesson(course.id, title));
      lessons.set(k, { id: lesson.id, title: lesson.title, added: 0 });
    }
    lessons.get(k)!.added++;
  }

  const start = Date.now();
  const records = items.map(({ id, row, info }, n) => {
    const term = info?.term ?? row.term;
    const meaning = row.meaning ?? info?.meaning ?? null;
    return {
      id,
      course_id: course.id,
      lesson_id: lessons.get((row.lesson ?? defaultLesson).toLowerCase())!.id,
      term,
      article: row.article ?? info?.article ?? null,
      lemma: isLanguage ? info?.lemma ?? lemmaKey(term) : null,
      transcription: row.transcription ?? info?.transcription ?? null,
      meaning,
      needs_translation: !meaning,
      word_audio_path: info?.word_audio_path ?? null,
      status: 'draft',
      created_at: new Date(start + n).toISOString(), // порядок строк списка
    };
  });
  for (let i = 0; i < records.length; i += 200) {
    const { error } = await supabase.from('cards').insert(records.slice(i, i + 200));
    if (error) throw new DataError(error.message, error.code);
  }
  return {
    added: records.length,
    skipped,
    lessons: [...lessons.values()],
    withoutTranslation: records.filter((r) => r.needs_translation).length,
    serverUsed,
  };
}
