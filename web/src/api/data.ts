// Все запросы к базе. Доступ к чужим строкам закрыт правилами RLS в самой базе.
import { supabase } from '../lib/supabase';
import { lemmaKey, nfc } from '../lib/text';
import type { Card, Course, CourseStats, CourseType, Lesson, LessonStats } from '../lib/types';
import { EMPTY_STATS } from '../lib/types';
import { localToday } from '../review/scheduler';

function check<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new DataError(res.error.message, res.error.code);
  return res.data as T;
}

export class DataError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

// ---------- Курсы ----------

/** Счётчики курсов на сегодняшнюю дату пользователя. Без миграции 002 — по дате сервера. */
async function courseStats(): Promise<CourseStats[]> {
  const res = await supabase.rpc('course_stats_at', { p_today: localToday() });
  if (!res.error) return res.data as CourseStats[];
  return check(await supabase.from('course_stats').select('*')) as CourseStats[];
}

export async function listCourses(): Promise<(Course & { stats: CourseStats })[]> {
  const courses = check(await supabase.from('courses').select('*').order('created_at')) as Course[];
  const stats = await courseStats();
  return courses.map((c) => ({
    ...c,
    stats: stats.find((s) => s.course_id === c.id) ?? { course_id: c.id, ...EMPTY_STATS },
  }));
}

export async function getCourse(id: string): Promise<Course & { stats: CourseStats }> {
  const course = check(await supabase.from('courses').select('*').eq('id', id).single()) as Course;
  const stats = (await courseStats()).find((s) => s.course_id === id);
  return { ...course, stats: stats ?? { course_id: id, ...EMPTY_STATS } };
}

export async function createCourse(input: {
  title: string;
  type: CourseType;
  target_lang?: string;
  native_lang?: string;
}): Promise<Course> {
  const row = {
    title: input.title.trim(),
    type: input.type,
    target_lang: input.type === 'language' ? input.target_lang : null,
    native_lang: input.type === 'language' ? input.native_lang : null,
  };
  return check(await supabase.from('courses').insert(row).select().single()) as Course;
}

export async function renameCourse(id: string, title: string): Promise<void> {
  check(await supabase.from('courses').update({ title: title.trim() }).eq('id', id));
}

export async function deleteCourse(id: string): Promise<void> {
  check(await supabase.from('courses').delete().eq('id', id));
}

// ---------- Уроки ----------

export async function listLessons(courseId: string): Promise<(Lesson & { stats: LessonStats })[]> {
  const lessons = check(
    await supabase.from('lessons').select('id, course_id, title, kind, created_at').eq('course_id', courseId).order('created_at'),
  ) as Lesson[];
  const ids = lessons.map((l) => l.id);
  const stats = ids.length
    ? (check(await supabase.from('lesson_stats').select('*').in('lesson_id', ids)) as LessonStats[])
    : [];
  return lessons.map((l) => ({
    ...l,
    stats: stats.find((s) => s.lesson_id === l.id) ?? { lesson_id: l.id, total: 0, learned: 0 },
  }));
}

export async function createLesson(courseId: string, title: string): Promise<Lesson> {
  return check(
    await supabase.from('lessons').insert({ course_id: courseId, title: title.trim(), kind: 'list' }).select().single(),
  ) as Lesson;
}

export async function renameLesson(id: string, title: string): Promise<void> {
  check(await supabase.from('lessons').update({ title: title.trim() }).eq('id', id));
}

export async function deleteLesson(id: string): Promise<void> {
  check(await supabase.from('lessons').delete().eq('id', id));
}

// ---------- Карточки ----------

export const DUPLICATE_CARD = 'Такая карточка уже есть в курсе';

/** Ручное добавление одной карточки (Ф-14, форма). Сразу попадает в повторение. */
export async function addCard(input: {
  courseId: string;
  courseType: CourseType;
  lessonId: string | null;
  term: string;
  meaning: string;
  transcription?: string;
}): Promise<void> {
  const term = nfc(input.term.trim());
  const row = {
    course_id: input.courseId,
    lesson_id: input.lessonId,
    term,
    lemma: input.courseType === 'language' ? lemmaKey(term) : null,
    meaning: nfc(input.meaning.trim()),
    transcription: input.transcription?.trim() || null,
    status: 'active',
  };
  const res = await supabase.from('cards').insert(row);
  if (res.error?.code === '23505') throw new DataError(DUPLICATE_CARD, '23505');
  check(res);
}

export const CARD_FIELDS =
  'id, course_id, lesson_id, term, lemma, article, transcription, meaning, example, example_translation, needs_translation, word_audio_path, example_audio_path, status, stage, due_at, last_grade, learned_at';

/** Карточки курса для списка на Э-3. */
export async function listCards(courseId: string): Promise<Card[]> {
  return check(
    await supabase.from('cards').select(CARD_FIELDS).eq('course_id', courseId).eq('status', 'active').order('created_at'),
  ) as Card[];
}

export async function updateCard(
  card: Card,
  courseType: CourseType,
  input: { term: string; meaning: string; transcription: string },
): Promise<void> {
  const term = nfc(input.term.trim());
  const res = await supabase
    .from('cards')
    .update({
      term,
      lemma: courseType === 'language' ? lemmaKey(term) : null,
      meaning: nfc(input.meaning.trim()),
      transcription: input.transcription.trim() || null,
      needs_translation: false,
    })
    .eq('id', card.id);
  if (res.error?.code === '23505') throw new DataError(DUPLICATE_CARD, '23505');
  check(res);
}

export async function deleteCard(id: string): Promise<void> {
  check(await supabase.from('cards').delete().eq('id', id));
}

export async function listAllCourses(): Promise<Course[]> {
  return check(await supabase.from('courses').select('*').order('created_at')) as Course[];
}

// ---------- Проверка карточек урока (Э-5, Ф-10) ----------

/** Сколько непроверенных карточек в каждом уроке курса. */
export async function draftCounts(courseId: string): Promise<Record<string, number>> {
  const rows = check(
    await supabase.from('cards').select('lesson_id').eq('course_id', courseId).eq('status', 'draft'),
  ) as { lesson_id: string | null }[];
  const out: Record<string, number> = {};
  for (const r of rows) if (r.lesson_id) out[r.lesson_id] = (out[r.lesson_id] ?? 0) + 1;
  return out;
}

export async function getLesson(id: string): Promise<Lesson> {
  return check(await supabase.from('lessons').select('id, course_id, title, kind, created_at').eq('id', id).single()) as Lesson;
}

export async function listDrafts(lessonId: string): Promise<Card[]> {
  return check(
    await supabase.from('cards').select(CARD_FIELDS).eq('lesson_id', lessonId).eq('status', 'draft').order('created_at'),
  ) as Card[];
}

/** «Подтвердить все»: включённые карточки — в повторение, выключенные — исключены (слово больше не предлагается). */
export async function confirmDrafts(
  courseId: string,
  cards: { card: Card; include: boolean; meaning: string }[],
  today: string,
): Promise<void> {
  const rows = cards.map(({ card, include, meaning }) => ({
    id: card.id,
    course_id: courseId,
    term: card.term,
    meaning: include ? nfc(meaning.trim()) : card.meaning,
    needs_translation: include ? false : card.needs_translation,
    status: include ? 'active' : 'excluded',
    due_at: today,
  }));
  for (let i = 0; i < rows.length; i += 200) {
    check(await supabase.from('cards').upsert(rows.slice(i, i + 200), { onConflict: 'id' }));
  }
}

/** «Отмена»: урок удаляется вместе с черновиками, звук — из хранилища. */
export async function cancelLesson(lessonId: string, cards: Card[]): Promise<void> {
  const paths = cards.flatMap((c) => [c.word_audio_path, c.example_audio_path]).filter(Boolean) as string[];
  if (paths.length) await supabase.storage.from('audio').remove(paths);
  check(await supabase.from('lessons').delete().eq('id', lessonId));
}
