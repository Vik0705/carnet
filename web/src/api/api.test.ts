// Обращения к базе и серверу обработки. База — в памяти (src/test/fakeSupabase.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { add, db, failNext, fakeServer, healthy, removed, reset, today, uploaded, auth } from '../test/fakeSupabase';
import type { Card, Course } from '../lib/types';
import { applyGrade, DEFAULT_SETTINGS } from '../review/scheduler';

vi.mock('../lib/supabase', async () => (await import('../test/fakeSupabase')).module());

import * as data from './data';
import { addList } from './list';
import * as profile from './profile';
import * as review from './review';
import * as server from './server';
import * as anki from './anki';

let course: Course;
const say = () => {};
beforeEach(() => {
  reset();
  vi.unstubAllGlobals();
  course = add('courses', { title: 'Français', type: 'language', target_lang: 'fr', native_lang: 'ru' }) as Course;
});

describe('курсы и уроки (Ф-2)', () => {
  it('курс создаётся, переименовывается и удаляется вместе со звуком', async () => {
    const c = await data.createCourse({ title: '  Химия ', type: 'terms', target_lang: 'fr', native_lang: 'ru' });
    expect(c).toMatchObject({ title: 'Химия', target_lang: null });
    await data.renameCourse(course.id, ' Français A2 ');
    expect((await data.getCourse(course.id)).title).toBe('Français A2');
    add('cards', { course_id: course.id, term: 'gare', lemma: 'gare', meaning: 'вокзал', word_audio_path: 'a-word.mp3', example_audio_path: 'a-example.mp3' });
    expect((await data.listCourses())[0].stats.total).toBe(1);
    await data.deleteCourse(course.id);
    expect((await data.listAllCourses()).map((x) => x.title)).toEqual(['Химия']);
    expect(removed).toEqual(['audio/a-word.mp3', 'audio/a-example.mp3']);
  });

  it('счётчики берутся из запасного источника, если функции в базе нет', async () => {
    failNext.course_stats_at = { message: 'нет функции' };
    expect((await data.listCourses())[0].stats).toMatchObject({ total: 0, due: 0 });
  });

  it('чужой или несуществующий курс — понятное сообщение', async () => {
    await expect(data.getCourse('чужой')).rejects.toThrow('Не найдено: проверьте адрес страницы');
    failNext['courses.select'] = { message: 'сбой базы' };
    await expect(data.listAllCourses()).rejects.toThrow('сбой базы');
  });

  it('уроки: создание, прогресс, переименование, удаление', async () => {
    expect(await data.listLessons(course.id)).toEqual([]);
    const l = await data.createLesson(course.id, ' Leçon 1 ');
    add('cards', { course_id: course.id, lesson_id: l.id, term: 'gare', lemma: 'gare', learned_at: 'x', word_audio_path: 'w.mp3' });
    expect((await data.listLessons(course.id))[0]).toMatchObject({ title: 'Leçon 1', stats: { total: 1, learned: 1 } });
    await data.renameLesson(l.id, 'Leçon 2');
    expect((await data.getLesson(l.id)).title).toBe('Leçon 2');
    await data.deleteLesson(l.id);
    expect(db.cards).toHaveLength(0);
    expect(removed).toEqual(['audio/w.mp3']);
  });
});

describe('карточки (Ф-10, Ф-14)', () => {
  const input = () => ({ courseId: course.id, courseType: 'language' as const, lang: 'fr', lessonId: null, term: 'la gare', meaning: ' вокзал ' });

  it('артикль отделяется от слова, повтор не добавляется', async () => {
    await data.addCard(input());
    expect(db.cards[0]).toMatchObject({ term: 'gare', article: 'la', lemma: 'gare', meaning: 'вокзал', status: 'active' });
    await expect(data.addCard({ ...input(), term: 'Gare' })).rejects.toThrow(data.DUPLICATE_CARD);
  });

  it('смена перевода сохраняет звук, смена слова — удаляет', async () => {
    const card = add('cards', { course_id: course.id, term: 'gare', article: 'la', lemma: 'gare', meaning: 'станция', word_audio_path: 'w.mp3' }) as Card;
    const c = { type: 'language' as const, target_lang: 'fr' };
    await data.updateCard({ ...card }, c, { term: 'la gare', meaning: 'вокзал', transcription: '' });
    expect(db.cards[0]).toMatchObject({ meaning: 'вокзал', word_audio_path: 'w.mp3' });
    await data.updateCard({ ...card }, c, { term: 'le quai', meaning: 'платформа', transcription: '/kɛ/' });
    expect(db.cards[0]).toMatchObject({ term: 'quai', lemma: 'quai', word_audio_path: null, transcription: '/kɛ/' });
    expect(removed).toEqual(['audio/w.mp3']);
    failNext['cards.update'] = { message: 'duplicate', code: '23505' };
    await expect(data.updateCard(card, { type: 'terms', target_lang: null }, { term: 'x', meaning: 'y', transcription: '' })).rejects.toThrow(data.DUPLICATE_CARD);
    await data.deleteCard(card.id);
    expect(await data.listCards(course.id)).toEqual([]);
  });

  it('больше 1000 карточек читаются страницами', async () => {
    for (let i = 0; i < 1005; i++) add('cards', { course_id: course.id, term: `t${i}`, meaning: 'x' });
    expect(await data.listCards(course.id)).toHaveLength(1005);
  });

  it('подтверждение: включённые — в повторение, выключенные — исключены', async () => {
    const l = add('lessons', { course_id: course.id, title: 'L' });
    for (const t of ['a', 'b']) add('cards', { course_id: course.id, lesson_id: l.id, term: t, lemma: t, meaning: null, needs_translation: true, status: 'draft' });
    expect(await data.draftCounts(course.id)).toEqual({ [l.id]: 2 });
    const drafts = await data.listDrafts(l.id);
    await data.confirmDrafts(course.id, [{ card: drafts[0], include: true, meaning: ' перевод ' }, { card: drafts[1], include: false, meaning: '' }], today());
    expect(db.cards.map((c) => [c.status, c.meaning])).toEqual([['active', 'перевод'], ['excluded', null]]);
  });

  it('отмена удаляет черновики; урок остаётся, если в нём есть другие карточки', async () => {
    const l = add('lessons', { course_id: course.id, title: 'L' });
    add('cards', { course_id: course.id, lesson_id: l.id, term: 'old', lemma: 'old' });
    add('cards', { course_id: course.id, lesson_id: l.id, term: 'new', lemma: 'new', status: 'draft' });
    await data.cancelLesson(l.id, await data.listDrafts(l.id));
    expect(db.lessons).toHaveLength(1);
    await data.cancelLesson(l.id, await data.listCards(course.id));
    expect(db.lessons).toHaveLength(0);
  });
});

describe('список (Ф-14)', () => {
  const row = (line: number, term: string, extra = {}) => ({ line, term, article: null, meaning: null, transcription: null, lesson: null, ...extra }) as any;

  it('сервер подбирает перевод; известные слова и повторы пропускаются', async () => {
    add('cards', { course_id: course.id, term: 'train', lemma: 'train' });
    add('known_words', { course_id: course.id, lemma: 'billet' });
    fakeServer({
      '/health': healthy,
      '/words': (b) => ({ json: { words: b.words.map((w: any) => ({ id: w.id, term: w.term, lemma: w.term, article: 'la', transcription: '/x/', meaning: w.translate ? 'из словаря' : null, word_audio_path: 'w.mp3' })) } }),
    });
    const r = await addList(course, [row(1, 'gare'), row(2, 'train'), row(3, 'billet'), row(4, 'gare'), row(5, 'valise', { meaning: 'чемодан', lesson: 'Leçon 6' })], [{ line: 6, reason: 'нет слова' }], 'Список', say);
    expect(r).toMatchObject({ added: 2, serverUsed: true, withoutTranslation: 0 });
    expect(r.skipped.map((s) => [s.line, s.reason])).toEqual([[6, 'нет слова'], [2, 'уже есть в курсе'], [3, 'уже есть в колоде Anki'], [4, 'повтор в списке']]);
    expect(r.lessons.map((l) => l.title)).toEqual(['Список', 'Leçon 6']);
    expect(db.cards.filter((c) => c.status === 'draft').map((c) => c.meaning)).toEqual(['из словаря', 'чемодан']);
  });

  it('без сервера карточки создаются, слово без перевода помечается', async () => {
    fakeServer({});
    const r = await addList(course, [row(1, 'gare')], [], 'Список', say);
    expect(r).toMatchObject({ added: 1, withoutTranslation: 1, serverUsed: false });
    expect(await addList(course, [row(1, 'gare')], [], 'Список', say)).toMatchObject({ added: 0 });
  });

  it('сбой сервера посреди работы не теряет список; сбой базы сообщается', async () => {
    fakeServer({ '/health': healthy, '/words': () => ({ status: 500, json: {} }) });
    expect(await addList(course, [row(1, 'gare')], [], 'Список', say)).toMatchObject({ added: 1, serverUsed: false });
    failNext['cards.insert'] = { message: 'сбой записи' };
    await expect(addList(course, [row(1, 'quai')], [], 'Список', say)).rejects.toThrow('сбой записи');
  });
});

describe('журнал ответов (Ф-16, Ф-17)', () => {
  const answer = (card: Card, affectsSchedule: boolean) => review.recordAnswer({
    sessionId: 's', cardId: card.id, grade: 'good', shownAt: new Date(1000), answeredAt: new Date(4000), affectsSchedule,
    next: applyGrade(card, 'good', DEFAULT_SETTINGS, today(), 'now'),
  });

  it('обычный ответ меняет график, ответ в плашке — только оценку', async () => {
    const card = add('cards', { course_id: course.id, lesson_id: 'l', term: 'gare', meaning: 'вокзал' }) as Card;
    await answer({ ...card }, false);
    expect(db.cards[0]).toMatchObject({ stage: 1, last_grade: 'good', due_at: today() });
    await answer({ ...card }, true);
    expect(db.cards[0].stage).toBe(2);
    expect(db.reviews.map((r) => [r.duration_ms, r.affects_schedule])).toEqual([[3000, false], [3000, true]]);
    expect(await review.loadSessionCards({ courseId: course.id, lessonId: 'l' })).toHaveLength(0); // срок ещё не наступил
    expect(await review.loadSessionCards({ bucket: 'good' })).toHaveLength(1);
  });

  it('занятие начинается и завершается; ошибки базы не скрываются', async () => {
    const id = await review.startSession(course.id, 'daily');
    await review.endSession(id);
    expect(db.study_sessions[0].ended_at).toBeTruthy();
    const card = add('cards', { course_id: course.id, term: 'x' }) as Card;
    for (const [key, call] of [
      ['study_sessions.insert', () => review.startSession(null, 'daily')],
      ['cards.select', () => review.loadSessionCards({})],
      ['reviews.insert', () => answer(card, true)],
      ['cards.update', () => answer(card, true)],
    ] as const) {
      failNext[key] = { message: `сбой ${key}` };
      await expect(call()).rejects.toThrow(`сбой ${key}`);
    }
  });
});

describe('профиль (Ф-12, Ф-18, Ф-20)', () => {
  it('настройки читаются со значениями по умолчанию и сохраняются', async () => {
    expect((await profile.loadProfile()).intervals).toEqual(DEFAULT_SETTINGS.intervals);
    await profile.saveProfile({ theme: 'dark', mode: 'one_go', gap_bad: 10, gap_mid: 20, bg_color: '#ffffff', bg_image_path: 'p', intervals: DEFAULT_SETTINGS.intervals });
    expect(db.profiles[0]).toMatchObject({ theme: 'dark', review_mode: 'one_go', gap_bad: 10, bg_color: '#ffffff' });
    failNext['profiles.update'] = { message: 'нет связи' };
    await expect(profile.saveProfile({ theme: 'light' })).rejects.toThrow('нет связи');
    failNext['profiles.select'] = { message: 'нет профиля' };
    await expect(profile.loadProfile()).rejects.toThrow('нет профиля');
  });

  it('фон: проверка файла, загрузка, удаление, адрес', async () => {
    const png = new File(['x'], 'bg.png', { type: 'image/png' });
    expect(profile.validateBackground(png)).toBeNull();
    expect(profile.validateBackground(new File(['x'], 'bg.gif', { type: 'image/gif' }))).toBe(profile.BG_MESSAGE);
    const path = await profile.uploadBackground('u', png);
    expect(uploaded[0]).toMatch(/^backgrounds\/u\/background-\d+\.png$/);
    expect(await profile.backgroundUrl(path)).toContain(path);
    expect(await profile.backgroundUrl('missing')).toBeNull();
    await profile.removeBackground(path);
    expect(removed).toEqual([`backgrounds/${path}`]);
    failNext['storage.upload'] = { message: 'мало места' };
    await expect(profile.uploadBackground('u', png)).rejects.toThrow('мало места');
  });

  it('статистика', async () => {
    expect((await profile.loadUserStats()).streak).toBe(5);
    failNext.user_stats = { message: 'user_stats не найдена' };
    await expect(profile.loadUserStats()).rejects.toThrow('user_stats');
  });
});

describe('сервер обработки', () => {
  it('недоступный сервер и ошибки — понятные сообщения', async () => {
    fakeServer({});
    expect(await server.serverAlive()).toBe(false);
    await expect(server.processLesson(new FormData(), say)).rejects.toThrow(server.SERVER_DOWN);
    fakeServer({ '/health': healthy });
    await expect(server.processLesson(new FormData(), say)).rejects.toThrow(server.SERVER_DOWN);
    fakeServer({ '/health': healthy, '/lessons': () => ({ status: 400, json: { detail: 'Текст урока пуст' } }) });
    await expect(server.processLesson(new FormData(), say)).rejects.toThrow('Текст урока пуст');
    fakeServer({ '/health': healthy, '/lessons': () => ({ status: 500, json: {} }) });
    await expect(server.processLesson(new FormData(), say)).rejects.toThrow('Ошибка сервера (500)');
  });

  it('слова отправляются по 50; без входа запросов нет', async () => {
    const f = fakeServer({ '/words': (b) => ({ json: { words: b.words } }) });
    const words = Array.from({ length: 60 }, (_, i) => ({ id: `${i}`, term: 't', article: null, translate: true }));
    expect((await server.describeWords('c', words, say)).size).toBe(60);
    expect(f).toHaveBeenCalledTimes(2);
    auth.session = null;
    await expect(server.describeWords('c', words, say)).rejects.toThrow('войти');
    await expect(server.processLesson(new FormData(), say)).rejects.toThrow('войти');
  });
});

describe('учтённые слова Anki (Ф-5)', () => {
  it('сохраняются без повторов и забываются', async () => {
    await anki.saveKnown(course.id, ['gare', 'quai']);
    await anki.saveKnown(course.id, ['gare']);
    expect(await anki.knownCount(course.id)).toBe(2);
    await anki.forgetKnown(course.id);
    expect(await anki.knownCount(course.id)).toBe(0);
  });

  it('ошибки базы сообщаются', async () => {
    for (const [key, call] of [
      ['known_words.select', () => anki.knownCount('c')],
      ['known_words.upsert', () => anki.saveKnown('c', ['a'])],
      ['known_words.delete', () => anki.forgetKnown('c')],
    ] as const) {
      failNext[key] = { message: 'сбой' };
      await expect(call()).rejects.toThrow('сбой');
    }
  });
});
