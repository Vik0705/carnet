import { describe, expect, it } from 'vitest';
import {
  addDays,
  applyGrade,
  DEFAULT_SETTINGS,
  requeueGap,
  SessionQueue,
  validateGap,
  validateIntervals,
  type CardState,
  type ReviewSettings,
} from './scheduler';

const TODAY = '2026-12-01';
const NOW = '2026-12-01T10:00:00.000Z';
const fresh: CardState = { stage: 1, due_at: TODAY, last_grade: null, learned_at: null };
const daily = DEFAULT_SETTINGS;
const fewDays: ReviewSettings = { ...DEFAULT_SETTINGS, mode: 'few_days' };
const oneGo: ReviewSettings = { ...DEFAULT_SETTINGS, mode: 'one_go' };

describe('даты', () => {
  it('addDays переходит через месяц и год', () => {
    expect(addDays('2026-12-30', 2)).toBe('2027-01-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('оценки (раздел 4 SyRS)', () => {
  it('«Хорошо» — следующая ступень и её интервал', () => {
    const s = applyGrade(fresh, 'good', daily, TODAY, NOW);
    expect(s.stage).toBe(2);
    expect(s.due_at).toBe('2026-12-03'); // ступень 2 — 2 дня
    expect(s.last_grade).toBe('good');
  });

  it('«Средне» — та же ступень, интервал этой ступени', () => {
    const s = applyGrade({ ...fresh, stage: 3 }, 'mid', daily, TODAY, NOW);
    expect(s.stage).toBe(3);
    expect(s.due_at).toBe('2026-12-05'); // ступень 3 — 4 дня
  });

  it('«Плохо» — первая ступень, показ сегодня, слово больше не выучено', () => {
    const s = applyGrade({ stage: 5, due_at: TODAY, last_grade: 'good', learned_at: NOW }, 'bad', daily, TODAY, NOW);
    expect(s).toEqual({ stage: 1, due_at: TODAY, last_grade: 'bad', learned_at: null });
  });

  it('«Хорошо» на 5-й ступени — слово выучено, ступень остаётся 5', () => {
    const s = applyGrade({ ...fresh, stage: 5 }, 'good', daily, TODAY, NOW);
    expect(s.stage).toBe(5);
    expect(s.learned_at).toBe(NOW);
    expect(s.due_at).toBe(addDays(TODAY, 16));
  });

  it('переход на 5-ю ступень ещё не делает слово выученным', () => {
    expect(applyGrade({ ...fresh, stage: 4 }, 'good', daily, TODAY, NOW).learned_at).toBeNull();
  });

  it('режим «Раз в несколько дней» — интервалы 2, 4, 8, 16, 32', () => {
    expect(applyGrade(fresh, 'good', fewDays, TODAY, NOW).due_at).toBe(addDays(TODAY, 4));
    expect(applyGrade(fresh, 'mid', fewDays, TODAY, NOW).due_at).toBe(addDays(TODAY, 2));
  });

  it('режим «За один заход» между заходами — как «Ежедневно»', () => {
    expect(applyGrade(fresh, 'good', oneGo, TODAY, NOW).due_at).toBe(addDays(TODAY, 2));
  });

  it('чем лучше оценка, тем позже следующий показ', () => {
    const card = { ...fresh, stage: 3 };
    const [b, m, g] = (['bad', 'mid', 'good'] as const).map((gr) => applyGrade(card, gr, daily, TODAY, NOW).due_at);
    expect(b < m && m < g).toBe(true);
  });
});

describe('возврат в сессию', () => {
  it('«плохо» — через 50 карточек; «средне» — только в режиме «За один заход», через 100', () => {
    expect(requeueGap('bad', daily)).toBe(50);
    expect(requeueGap('mid', daily)).toBeNull();
    expect(requeueGap('mid', oneGo)).toBe(100);
    expect(requeueGap('good', oneGo)).toBeNull();
  });
});

describe('очередь сессии', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);

  it('карточка возвращается ровно через промежуток', () => {
    const q = new SessionQueue(ids(60));
    q.requeue('x', 'bad', 50);
    expect(q.ids().indexOf('x')).toBe(50);
  });

  it('очередь короче промежутка — в конец, сначала «плохо», потом «средне»', () => {
    const q = new SessionQueue(ids(3));
    q.requeue('m1', 'mid', 100);
    q.requeue('b1', 'bad', 50);
    q.requeue('m2', 'mid', 100);
    q.requeue('b2', 'bad', 50);
    expect(q.ids()).toEqual(['c0', 'c1', 'c2', 'b1', 'b2', 'm1', 'm2']);
  });

  it('одна карточка не идёт два раза подряд, если есть другие', () => {
    const q = new SessionQueue(['m1']);
    // m1 стоит в хвосте как «средне»; «плохо» должно встать после неё, а не перед — иначе x покажется дважды подряд
    q.next();
    q.requeue('m1', 'mid', 100);
    q.requeue('x', 'bad', 50);
    expect(q.peek()).toBe('m1');
  });

  it('если других карточек нет, карточка может повториться сразу', () => {
    const q = new SessionQueue([]);
    q.requeue('x', 'bad', 50);
    expect(q.next()).toBe('x');
  });
});

describe('проверка настроек на Э-7', () => {
  it('интервалы', () => {
    expect(validateIntervals([1, 2, 4, 8, 16])).toBeNull();
    expect(validateIntervals([1, 1, 1, 1, 1])).toBeNull();
    expect(validateIntervals([2, 1, 4, 8, 16])).not.toBeNull();
    expect(validateIntervals([0, 2, 4, 8, 16])).not.toBeNull();
    expect(validateIntervals([1, 2, 4, 8, 366])).not.toBeNull();
    expect(validateIntervals([1, 2.5, 4, 8, 16])).not.toBeNull();
  });

  it('промежуток в карточках', () => {
    expect(validateGap(1)).toBeNull();
    expect(validateGap(500)).toBeNull();
    expect(validateGap(0)).not.toBeNull();
    expect(validateGap(501)).not.toBeNull();
  });
});
