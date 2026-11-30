// Все запросы к базе. Доступ к чужим строкам закрыт правилами RLS в самой базе.
import { supabase } from '../lib/supabase';
import { lemmaKey, nfc } from '../lib/text';
import type { Course, CourseStats, CourseType, Lesson, LessonStats } from '../lib/types';
import { EMPTY_STATS } from '../lib/types';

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

export async function listCourses(): Promise<(Course & { stats: CourseStats })[]> {
  const courses = check(await supabase.from('courses').select('*').order('created_at')) as Course[];
  const stats = check(await supabase.from('course_stats').select('*')) as CourseStats[];
  return courses.map((c) => ({
    ...c,
    stats: stats.find((s) => s.course_id === c.id) ?? { course_id: c.id, ...EMPTY_STATS },
  }));
}

export async function getCourse(id: string): Promise<Course & { stats: CourseStats }> {
  const course = check(await supabase.from('courses').select('*').eq('id', id).single()) as Course;
  const stats = check(await supabase.from('course_stats').select('*').eq('course_id', id).maybeSingle()) as CourseStats | null;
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
