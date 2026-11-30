// Правила повторения — раздел 4 SyRS.
import type { Grade } from '../lib/types';

export type Mode = 'daily' | 'few_days' | 'one_go';

export interface ReviewSettings {
  mode: Mode;
  intervals: { daily: number[]; few_days: number[] };
  gap_bad: number; // через сколько карточек вернуть «плохо»
  gap_mid: number; // через сколько карточек вернуть «средне» в режиме «За один заход»
}

export const DEFAULT_SETTINGS: ReviewSettings = {
  mode: 'daily',
  intervals: { daily: [1, 2, 4, 8, 16], few_days: [2, 4, 8, 16, 32] },
  gap_bad: 50,
  gap_mid: 100,
};

export const MODE_LABELS: Record<Mode, string> = {
  daily: 'Ежедневно',
  few_days: 'Раз в несколько дней',
  one_go: 'За один заход',
};

/** Интервалы ступеней 1–5 для режима. «За один заход» между заходами работает как «Ежедневно». */
export function intervalsFor(s: ReviewSettings): number[] {
  return s.mode === 'few_days' ? s.intervals.few_days : s.intervals.daily;
}

export interface CardState {
  stage: number;
  due_at: string; // YYYY-MM-DD
  last_grade: Grade | null;
  learned_at: string | null;
}

/** Сегодняшняя дата пользователя в формате YYYY-MM-DD (по его часовому поясу). */
export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/**
 * Новое состояние карточки после оценки.
 * Хорошо — следующая ступень, интервал больше; на 5-й ступени слово считается выученным.
 * Средне — та же ступень, показ через интервал этой ступени.
 * Плохо — первая ступень, карточка возвращается в текущую сессию (см. requeueGap).
 */
export function applyGrade(card: CardState, grade: Grade, s: ReviewSettings, today: string, nowIso: string): CardState {
  const iv = intervalsFor(s);
  if (grade === 'good') {
    const wasLast = card.stage >= 5;
    const stage = Math.min(card.stage + 1, 5);
    return {
      stage,
      due_at: addDays(today, iv[stage - 1]),
      last_grade: 'good',
      learned_at: wasLast ? card.learned_at ?? nowIso : card.learned_at,
    };
  }
  if (grade === 'mid') {
    return { stage: card.stage, due_at: addDays(today, iv[card.stage - 1]), last_grade: 'mid', learned_at: card.learned_at };
  }
  return { stage: 1, due_at: today, last_grade: 'bad', learned_at: null };
}

/**
 * Через сколько карточек вернуть слово в текущей сессии; null — не возвращать.
 * «Плохо» возвращается всегда; «средне» — только в режиме «За один заход».
 */
export function requeueGap(grade: Grade, s: ReviewSettings): number | null {
  if (grade === 'bad') return s.gap_bad;
  if (grade === 'mid' && s.mode === 'one_go') return s.gap_mid;
  return null;
}

interface QueueItem {
  id: string;
  tail?: Grade; // карточка поставлена в конец очереди, потому что очередь короче промежутка
}

/** Очередь сессии повторения. */
export class SessionQueue {
  private items: QueueItem[];

  constructor(ids: string[]) {
    this.items = ids.map((id) => ({ id }));
  }

  get length(): number {
    return this.items.length;
  }

  peek(): string | undefined {
    return this.items[0]?.id;
  }

  next(): string | undefined {
    return this.items.shift()?.id;
  }

  ids(): string[] {
    return this.items.map((i) => i.id);
  }

  /**
   * Вернуть карточку через gap карточек. Если в очереди меньше карточек, чем промежуток,
   * карточка встаёт в конец: сначала «плохо», затем «средне».
   * Одна карточка не показывается два раза подряд, если в очереди есть другие.
   */
  requeue(id: string, grade: Grade, gap: number): void {
    if (this.items.length >= gap) {
      this.items.splice(Math.max(gap, 1), 0, { id });
      return;
    }
    let index = this.items.length;
    if (grade === 'bad') {
      const firstMid = this.items.findIndex((i) => i.tail === 'mid');
      if (firstMid !== -1) index = firstMid;
    }
    if (this.items.length > 0) index = Math.max(index, 1);
    this.items.splice(index, 0, { id, tail: grade });
  }
}

/** Проверка интервалов на Э-7: целые 1–365, не убывают. */
export function validateIntervals(values: number[]): string | null {
  const ok = values.length === 5 && values.every((v, i) => Number.isInteger(v) && v >= 1 && v <= 365 && (i === 0 || v >= values[i - 1]));
  return ok ? null : 'Интервал должен быть от 1 до 365 дней и не меньше предыдущего';
}

/** Проверка промежутка в карточках на Э-7: целое 1–500. */
export function validateGap(v: number): string | null {
  return Number.isInteger(v) && v >= 1 && v <= 500 ? null : 'Укажите число от 1 до 500';
}
