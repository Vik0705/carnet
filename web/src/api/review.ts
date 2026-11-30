// Сессии повторения и журнал ответов (Ф-11, Ф-16, Ф-17).
import { supabase } from '../lib/supabase';
import type { Card, Grade } from '../lib/types';
import { localToday, type CardState } from '../review/scheduler';
import { CARD_FIELDS } from './data';

export interface SessionScope {
  courseId?: string | null;
  lessonId?: string | null;
  bucket?: Grade | null; // повторение плашки: только слова с этой последней оценкой
}

/** Карточки для сессии: по графику (срок наступил) или все слова плашки. */
export async function loadSessionCards(scope: SessionScope): Promise<Card[]> {
  let q = supabase.from('cards').select(CARD_FIELDS).eq('status', 'active');
  if (scope.courseId) q = q.eq('course_id', scope.courseId);
  if (scope.lessonId) q = q.eq('lesson_id', scope.lessonId);
  q = scope.bucket ? q.eq('last_grade', scope.bucket) : q.lte('due_at', localToday());
  const { data, error } = await q.order('due_at').order('stage').order('created_at').limit(1000);
  if (error) throw new Error(error.message);
  return data as Card[];
}

export async function startSession(courseId: string | null, mode: string): Promise<string> {
  const { data, error } = await supabase.from('study_sessions').insert({ course_id: courseId, mode }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function endSession(sessionId: string): Promise<void> {
  await supabase.from('study_sessions').update({ ended_at: new Date().toISOString() }).eq('id', sessionId);
}

/**
 * Записать ответ. В обычном повторении меняется график карточки;
 * в повторении плашки — только последняя оценка (плашка), график не трогается.
 */
export async function recordAnswer(a: {
  sessionId: string;
  cardId: string;
  grade: Grade;
  shownAt: Date;
  answeredAt: Date;
  affectsSchedule: boolean;
  next: CardState;
}): Promise<void> {
  const review = await supabase.from('reviews').insert({
    session_id: a.sessionId,
    card_id: a.cardId,
    grade: a.grade,
    shown_at: a.shownAt.toISOString(),
    answered_at: a.answeredAt.toISOString(),
    duration_ms: Math.max(0, a.answeredAt.getTime() - a.shownAt.getTime()),
    affects_schedule: a.affectsSchedule,
  });
  if (review.error) throw new Error(review.error.message);

  const patch = a.affectsSchedule
    ? { stage: a.next.stage, due_at: a.next.due_at, last_grade: a.next.last_grade, learned_at: a.next.learned_at }
    : { last_grade: a.grade };
  const card = await supabase.from('cards').update(patch).eq('id', a.cardId);
  if (card.error) throw new Error(card.error.message);
}
