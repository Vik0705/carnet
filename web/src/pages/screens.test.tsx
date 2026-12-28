// @vitest-environment jsdom
// Экраны целиком: приложение открывается с базой в памяти, проверяется то, что видит и делает пользователь.
import { readFileSync } from 'node:fs';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { add, auth, db, failNext, fakeServer, healthy, removed, reset, today, uploaded, USER } from '../test/fakeSupabase';

vi.mock('../lib/supabase', async () => (await import('../test/fakeSupabase')).module());
vi.mock('../anki/sqlite', async () => {
  const init = (await import('sql.js')).default;
  return { loadSqlite: () => init() };
});

import App from '../App';

configure({ asyncUtilTimeout: 8000 }); // запас для медленных машин
const played: string[] = [];
const spoken: string[] = [];
let courseId: string;
let lessonId: string;

beforeEach(() => {
  reset();
  localStorage.clear();
  played.length = spoken.length = 0;
  vi.stubGlobal('Audio', class { constructor(private url: string) {} async play() { played.push(this.url); } });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', { getVoices: () => [{ lang: 'fr-FR' }], cancel: () => {}, speak: (u: { text: string }) => spoken.push(u.text) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  fakeServer({ '/health': healthy });
  courseId = add('courses', { title: 'Français', type: 'language', target_lang: 'fr', native_lang: 'ru' }).id;
  lessonId = add('lessons', { course_id: courseId, title: 'Leçon 1' }).id;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const card = (term: string, meaning: string | null, extra = {}) => add('cards', { course_id: courseId, lesson_id: lessonId, term, lemma: term, meaning, ...extra });
const open = async (hash: string) => {
  window.location.hash = hash;
  await act(async () => { render(<App />); });
};
const click = (name: string | RegExp, i = 0) => act(async () => { fireEvent.click(screen.getAllByRole('button', { name })[i]); });
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const pickFile = (accept: string, file: File) => act(async () => {
  fireEvent.change(document.querySelector(`input[type=file][accept*="${accept}"]`)!, { target: { files: [file] } });
});
const seen = (text: string | RegExp) => screen.findByText(text);
const at = (hash: string) => waitFor(() => expect(window.location.hash).toBe(hash));

describe('Э-1. Вход', () => {
  const field = (label: string) => screen.getByLabelText(label);

  it('ошибки ввода, неверный пароль, успешный вход', async () => {
    auth.session = null;
    await open('#/');
    type(field('Электронная почта'), 'не почта');
    await click('Войти');
    expect(screen.getByRole('alert').textContent).toBe('Введите корректный адрес');
    type(field('Электронная почта'), 'a@b.ru');
    type(field('Пароль'), '12345678');
    auth.error = { message: 'Invalid login credentials' };
    await click('Войти');
    expect(screen.getByRole('alert').textContent).toBe('Неверный адрес или пароль');
    auth.error = null;
    await click('Войти');
    await seen('Курсы');
    await click('Выход');
    await seen('Вход');
  });

  it('регистрация: пароли, занятый адрес, письмо', async () => {
    auth.session = null;
    await open('#/');
    await click(/Нет аккаунта/);
    type(field('Электронная почта'), 'a@b.ru');
    type(field('Пароль'), '12345678');
    type(field('Повтор пароля'), '1234567');
    await click('Зарегистрироваться');
    expect(screen.getByRole('alert').textContent).toBe('Пароли не совпадают');
    type(field('Повтор пароля'), '12345678');
    auth.user = { identities: [] };
    await click('Зарегистрироваться');
    expect(screen.getByRole('alert').textContent).toBe('Такой адрес уже зарегистрирован');
    auth.user = { identities: [{}] };
    await click('Зарегистрироваться');
    await seen(/Проверьте почту/);
  });
});

describe('Э-2. Курсы', () => {
  it('создание курса с проверкой полей', async () => {
    db.courses = [];
    await open('#/');
    await seen('Курсов пока нет.');
    await click('+ Курс');
    await click('Создать');
    expect(screen.getByRole('alert')).toBeTruthy();
    type(screen.getByLabelText(/Название/), 'English');
    type(screen.getByLabelText('Изучаемый язык'), 'en');
    type(screen.getByLabelText(/Язык перевода/), 'en');
    await click('Создать');
    expect(screen.getByRole('alert').textContent).toBe('Языки должны различаться');
    fireEvent.click(screen.getByLabelText('Термины и определения'));
    failNext['courses.insert'] = { message: 'нет связи' };
    await click('Создать');
    expect(screen.getByRole('alert').textContent).toBe('нет связи');
    await click('Создать');
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/course\//));
    expect(db.courses[0]).toMatchObject({ title: 'English', type: 'terms' });
  });

  it('переименование и удаление', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValueOnce(null).mockReturnValueOnce('  ').mockReturnValueOnce('Français A2');
    await open('#/');
    await seen('Français');
    await click('✎');
    await click('✎');
    expect(window.alert).toHaveBeenCalledTimes(1);
    await click('✎');
    await seen('Français A2');
    expect(prompt).toHaveBeenCalledTimes(3);
    await click('✕');
    await seen('Курсов пока нет.');
  });

  it('ошибка загрузки показана', async () => {
    failNext['courses.select'] = { message: 'нет связи' };
    await open('#/');
    await seen('нет связи');
  });
});

describe('Э-3. Курс', () => {
  it('уроки: добавление, переименование, удаление', async () => {
    await open(`#/course/${courseId}`);
    await seen(/Leçon 1/);
    await click('+ Урок');
    await click('Создать');
    expect(screen.getByRole('alert')).toBeTruthy();
    type(screen.getByLabelText(/Название урока/), 'Leçon 2');
    await click('Создать');
    await seen(/Leçon 2/);
    vi.spyOn(window, 'prompt').mockReturnValue('Leçon 3');
    await click('✎', 1);
    await seen(/Leçon 3/);
    await click('✕', 1);
    await waitFor(() => expect(db.lessons).toHaveLength(1));
  });

  it('карточка добавляется через форму, повтор отклоняется', async () => {
    await open(`#/course/${courseId}`);
    await seen(/Leçon 1/);
    await click('Добавить карточку');
    await click('Добавить');
    expect(screen.getByRole('alert').textContent).toBe('Введите слово');
    type(screen.getByLabelText(/^Слово/), 'la gare');
    await click('Добавить');
    expect(screen.getByRole('alert').textContent).toBe('Введите перевод');
    type(screen.getByLabelText('Перевод'), 'вокзал');
    type(screen.getByLabelText(/Транскрипция/), '/ɡaʁ/');
    type(screen.getByLabelText('Урок'), lessonId);
    await click('Добавить');
    await seen('Добавлено: la gare');
    expect(db.cards[0]).toMatchObject({ term: 'gare', article: 'la', lesson_id: lessonId });
    type(screen.getByLabelText(/^Слово/), 'gare');
    type(screen.getByLabelText('Перевод'), 'станция');
    await click('Добавить');
    expect(screen.getByRole('alert').textContent).toBe('Такая карточка уже есть в курсе');
    await click('Закрыть');
  });

  it('слова урока: звук, правка, удаление; сроки и оценки', async () => {
    const plus = (d: number) => { const t = new Date(); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
    card('gare', 'вокзал', { article: 'la', word_audio_path: 'w.mp3', transcription: '/ɡaʁ/', example: 'À la gare.', example_translation: 'На вокзале.', due_at: plus(1), last_grade: 'good' });
    card('quai', 'платформа', { due_at: plus(4), learned_at: 'x', lesson_id: null });
    await open(`#/course/${courseId}`);
    await click(/Leçon 1/);
    await click(/Без урока/);
    await seen(/завтра/);
    await seen(/через 4 дня/);
    await seen('Выучено');
    await click('🔊');
    expect(played).toEqual(['http://files.test/w.mp3']);
    const li = screen.getByText('«À la gare.»').closest('li')!;
    fireEvent.click(within(li).getByTitle('Изменить'));
    type(screen.getByLabelText('Перевод'), '');
    await click('Сохранить');
    expect(screen.getByRole('alert').textContent).toBe('Введите перевод');
    type(screen.getByLabelText('Перевод'), 'станция');
    type(screen.getByLabelText('Транскрипция'), '/x/');
    type(screen.getByLabelText('Слово'), 'la gare');
    await click('Сохранить');
    await seen('станция');
    fireEvent.click(within(screen.getByText('станция').closest('li')!).getByTitle('Изменить'));
    await click('Отмена');
    await act(async () => { fireEvent.click(within(screen.getByText('станция').closest('li.card-item') as HTMLElement).getByTitle('Удалить')); });
    await waitFor(() => expect(db.cards).toHaveLength(1));
    expect(removed).toContain('audio/w.mp3');
    await seen('В уроке пока нет карточек.');
  });

  it('кнопки ведут на нужные экраны', async () => {
    card('gare', 'вокзал', { last_grade: 'bad' });
    card('x', null, { status: 'draft' });
    const go = async (name: string | RegExp, hash: string, i = 0) => {
      await open(`#/course/${courseId}`);
      await seen(/Не проверено: 1/);
      await click(name, i);
      await at(hash);
      cleanup();
    };
    await go(/^Повторять \(1\)/, `#/review?course=${courseId}`);
    await go('Повторять', `#/review?course=${courseId}&lesson=${lessonId}`);
    await go(/Плохо/, `#/review?course=${courseId}&bucket=bad`);
    await go('Загрузить урок', `#/course/${courseId}/upload`);
    await go('Добавить список', `#/course/${courseId}/upload?mode=list`);
  });

  it('выгрузка в Anki и учёт выгруженной колоды (Ф-13, Ф-5)', async () => {
    let file: Blob | null = null;
    let name = '';
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { file = b; return 'blob:x'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    card('gare', 'вокзал', { word_audio_path: 'w.mp3', example: 'À la gare.', example_audio_path: 'missing' });
    card('quai', 'платформа', { lesson_id: null });
    fakeServer({ '/health': healthy, '/words': (b) => ({ json: { words: b.words.map((w: any) => ({ id: w.id, term: w.term, article: 'le', word_audio_path: 'q.mp3' })) } }) });
    await open(`#/course/${courseId}`);
    await seen(/Leçon 1/);
    await click('Выгрузить в Anki');
    await seen(/Выгружено 2 карточки/);
    expect(name).toBe('Français.apkg');
    expect(db.cards[1]).toMatchObject({ word_audio_path: 'q.mp3', article: 'le' }); // недостающий звук добавлен
    await click('⇩ Anki');
    await seen(/Выгружено 1 карточка/);

    await click('Учесть колоду Anki');
    const bytes = await new Promise<ArrayBuffer>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(file!); });
    await pickFile('.apkg', Object.assign(new File([bytes], 'd.apkg'), { arrayBuffer: async () => bytes }));
    await seen('Найдено: gare');
    type(screen.getByLabelText(/Где в заметках/), '-1');
    await seen(/не найдено — выберите другое поле/);
    type(screen.getByLabelText(/Где в заметках/), '0');
    await click(/^Учесть \d/);
    await seen(/^Учтено: 1 слово/);
    expect(db.known_words).toHaveLength(1);
    await click('Забыть');
    await waitFor(() => expect(db.known_words).toHaveLength(0));
    const bad = new Uint8Array([1, 2, 3]).buffer;
    await pickFile('.apkg', Object.assign(new File([bad], 'x.apkg'), { arrayBuffer: async () => bad }));
    await seen('Файл не является колодой Anki');
    await click('Закрыть');
  });

  it('ошибка адреса; курс терминов без языковых кнопок', async () => {
    await open('#/course/нет');
    await seen('Не найдено: проверьте адрес страницы');
    cleanup();
    const t = add('courses', { title: 'Химия', type: 'terms', target_lang: null, native_lang: null }).id;
    await open(`#/course/${t}`);
    await seen('Химия');
    expect(screen.queryByText('Загрузить урок')).toBeNull();
    await click('Добавить карточку');
    type(screen.getByLabelText('Термин'), 'Атом');
    type(screen.getByLabelText('Определение'), 'частица');
    await click('Добавить');
    await seen('Добавлено: Атом');
  });
});

describe('Э-4. Загрузка', () => {
  it('урок обрабатывается и открывается проверка с предупреждением о лишних словах', async () => {
    card('gare', 'вокзал', { status: 'draft' });
    let sent: FormData | null = null;
    fakeServer({ '/health': healthy, '/lessons': (b) => { sent = b; return { json: { lesson_id: lessonId, cards: 1, needs_translation: 0, skipped_known: 0, cut: 7 } }; } });
    await open(`#/course/${courseId}/upload`);
    await seen('● Сервер обработки запущен');
    type(screen.getByLabelText('Название урока'), 'Leçon 1');
    await click('Обработать');
    expect(screen.getByRole('alert').textContent).toBe('Текст урока пуст');
    type(screen.getByLabelText('Текст урока'), 'La gare.');
    await click('Обработать');
    await seen(/не вошло 7/);
    expect(sent!.get('text')).toBe('La gare.');
  });

  it('файл и аудио, нет новых слов, ошибка сервера', async () => {
    let answer: any = { json: { no_new_words: true, skipped_known: 3 } };
    let sent: FormData | null = null;
    fakeServer({ '/health': healthy, '/lessons': (b) => { sent = b; return answer; } });
    await open(`#/course/${courseId}/upload`);
    type(screen.getByLabelText('Название урока'), 'L');
    await pickFile('.srt', new File(['x'], 'a.srt'));
    await pickFile('.mp3', new File(['x'], 'a.mp3', { type: 'audio/mpeg' }));
    await click('Обработать');
    await seen('Новых слов нет.');
    expect((sent!.get('file') as File).name).toBe('a.srt');
    expect((sent!.get('audio') as File).name).toBe('a.mp3');
    answer = { status: 400, json: { detail: 'Формат не поддерживается' } };
    await click('Обработать');
    await seen('Формат не поддерживается');
    await click('Убрать', 1);
    await click('Убрать');
    expect(screen.queryByText(/Файл: /)).toBeNull();
  });

  it('сервер выключен: сообщение и повторная проверка', async () => {
    fakeServer({});
    await open(`#/course/${courseId}/upload`);
    await seen(/Сервер обработки уроков не запущен/);
    fakeServer({ '/health': healthy });
    await click('Проверить снова');
    await seen('● Сервер обработки запущен');
  });

  it('запрос для ИИ копируется; если нельзя — подсказка', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    await open(`#/course/${courseId}/upload`);
    const copy = () => act(async () => { fireEvent.click(screen.getByText('Скопировать запрос')); });
    await copy();
    await seen('Скопировано');
    expect(writeText.mock.calls[0][0]).toContain('Один урок — один файл .txt');
    await copy();
    await seen(/выделите текст ниже вручную/);
  });

  it('список: отчёт о пропущенных строках и переход к проверке', async () => {
    fakeServer({});
    await open(`#/course/${courseId}/upload?mode=list`);
    await seen(/Список добавится, но без звука/);
    await click('Обработать');
    expect(screen.getByRole('alert')).toBeTruthy();
    type(screen.getByLabelText(/^Урок/), 'Leçon 9');
    type(screen.getByLabelText(/^Список/), 'la gare ; вокзал\nchercher\n; пусто');
    await click('Обработать');
    await seen('Добавлено 2, пропущено 1: строки 3');
    await seen(/Без перевода: 1/);
    await click(/Проверить «Leçon 9»/);
    await seen('Проверка карточек');
  });

  it('список из файла; неверная кодировка; ошибка базы', async () => {
    fakeServer({});
    const make = (bytes: Uint8Array) => Object.assign(new File([bytes as BlobPart], 'l.md'), { arrayBuffer: async () => bytes });
    await open(`#/course/${courseId}/upload?mode=list`);
    await seen(/Список добавится/);
    await pickFile('.md', make(new Uint8Array([0xff, 0xfe, 0x20])));
    await click('Обработать');
    await seen(/UTF-8$/);
    await click('Убрать');
    await pickFile('.md', make(new TextEncoder().encode('la gare ; вокзал')));
    failNext['cards.insert'] = { message: 'сбой записи' };
    await click('Обработать');
    await seen('сбой записи');
    await click('Обработать');
    await seen(/Добавлено 1/);
  });

  it('в курс терминов текст не загружается', async () => {
    const t = add('courses', { title: 'Химия', type: 'terms', target_lang: null, native_lang: null }).id;
    await open(`#/course/${t}/upload`);
    await seen(/Для курса терминов используйте список/);
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Список' })); });
    await screen.findByPlaceholderText(/Фотосинтез/);
  });
});

describe('Э-5. Проверка карточек', () => {
  const path = () => `#/course/${courseId}/lesson/${lessonId}/check`;

  it('без перевода подтвердить нельзя; выключенная карточка исключается', async () => {
    card('gare', 'вокзал', { status: 'draft', article: 'la', transcription: '/ɡaʁ/', example: 'À la gare.', example_translation: 'На вокзале.' });
    card('klaxonner', null, { status: 'draft' });
    card('car', 'потому что', { status: 'draft' });
    await open(path());
    await seen(/без перевода: 1/);
    const all = () => screen.getByRole('button', { name: /Подтвердить все/ }) as HTMLButtonElement;
    expect(all().disabled).toBe(true);
    const only = screen.getByLabelText('Только требующие внимания');
    fireEvent.click(only);
    expect(screen.queryByText('gare')).toBeNull();
    type(screen.getByPlaceholderText('требует перевода'), 'сигналить');
    fireEvent.click(only);
    expect(all().disabled).toBe(false);
    fireEvent.click(screen.getByLabelText('Включить карточку car'));
    await click('🔊');
    await click('💬');
    expect(spoken.length).toBe(2);
    failNext['cards.upsert'] = { message: 'сбой' };
    await click(/Подтвердить все \(2\)/);
    await seen('сбой');
    await click(/Подтвердить все/);
    await at(`#/course/${courseId}`);
    expect(db.cards.map((c) => c.status)).toEqual(['active', 'active', 'excluded']);
  });

  it('«Отмена» удаляет черновики; пустой урок', async () => {
    card('gare', 'вокзал', { status: 'draft' });
    await open(path());
    await seen('gare');
    failNext['cards.delete'] = { message: 'сбой' };
    await click('Отмена');
    await seen('сбой');
    await click('Отмена');
    await at(`#/course/${courseId}`);
    expect(db.cards).toHaveLength(0);
    cleanup();
    lessonId = add('lessons', { course_id: courseId, title: 'Пустой' }).id;
    await open(path());
    await seen('В уроке нет непроверенных карточек.');
    await click('Вернуться к курсу');
    cleanup();
    await open(`#/course/${courseId}/lesson/нет/check`);
    await seen('Не найдено: проверьте адрес страницы');
  });
});

describe('Э-6. Повторение', () => {
  it('ответ, оценки кнопками и клавишами, журнал и итог', async () => {
    card('gare', 'вокзал', { article: 'la', transcription: '/ɡaʁ/', example: 'À la gare.', example_translation: 'На вокзале.' });
    card('quai', 'платформа');
    await open('#/review');
    await seen('вокзал');
    const input = screen.getByPlaceholderText('Ответ (необязательно)');
    type(input, 'La Gare');
    await act(async () => { fireEvent.submit(input.closest('form')!); });
    await seen(/✓ Верно/);
    expect(spoken).toEqual(['la gare']);
    await click('🔊');
    await click('🔊', 1);
    await click(/Плохо/);
    await seen('платформа');
    type(screen.getByPlaceholderText('Ответ (необязательно)'), 'gare');
    fireEvent.keyDown(window, { key: ' ' });
    await seen(/✗ Ваш ответ: gare/);
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: '2' });
    await seen('вокзал'); // «плохо» вернулось в это же занятие
    await click(/Показать/);
    await act(async () => { fireEvent.keyDown(window, { key: '3' }); });
    await seen('Готово!');
    await waitFor(() => expect(db.reviews.map((r) => r.grade)).toEqual(['bad', 'mid', 'good']));
    await waitFor(() => expect(db.study_sessions[0].ended_at).toBeTruthy());
    expect(db.cards[0].stage).toBe(2);
    await click('Готово');
    await at('#/');
  });

  it('повторение плашки не меняет график (Ф-17)', async () => {
    card('gare', 'вокзал', { last_grade: 'bad', stage: 3, due_at: '2099-01-01' });
    await open('#/review?bucket=bad');
    await seen(/график не меняется/);
    await seen('вокзал');
    await click(/Показать/);
    await click(/^Хорошо/);
    await waitFor(() => expect(db.cards[0]).toMatchObject({ last_grade: 'good', stage: 3, due_at: '2099-01-01' }));
    type(screen.getByLabelText('Плашка'), 'mid');
    await seen('В этой плашке нет слов.');
    type(screen.getByLabelText('Плашка'), '');
    await seen(/Сейчас нечего повторять/);
    await click('Вернуться');
  });

  it('выбор курса, урока и режима; уход со страницы завершает занятие', async () => {
    card('gare', 'вокзал');
    card('quai', 'платформа');
    await open('#/review');
    await seen('вокзал');
    type(screen.getByLabelText('Курс'), courseId);
    await at(`#/review?course=${courseId}`);
    await screen.findByRole('option', { name: 'Leçon 1' });
    type(screen.getByLabelText('Урок'), lessonId);
    await at(`#/review?course=${courseId}&lesson=${lessonId}`);
    await act(async () => { type(screen.getByLabelText('Режим'), 'one_go'); });
    expect(db.profiles[0].review_mode).toBe('one_go');
    await seen('вокзал');
    await click(/Показать/);
    await click(/^Хорошо/);
    await click(/Настройки/);
    await waitFor(() => expect(db.study_sessions[0].ended_at).toBeTruthy());
  });

  it('несохранённый ответ и ошибка загрузки видны', async () => {
    card('gare', 'вокзал');
    await open('#/review');
    await seen('вокзал');
    failNext['reviews.insert'] = { message: 'нет связи' };
    await click(/Показать/);
    await click(/^Хорошо/);
    await seen('Ответ не сохранён: нет связи');
    cleanup();
    failNext['cards.select'] = { message: 'сбой загрузки' };
    await open('#/review');
    await seen('сбой загрузки');
  });
});

describe('Э-7. Настройки', () => {
  it('проверка значений, сохранение, возврат по умолчанию', async () => {
    await open('#/settings');
    await seen('Повторение');
    const numbers = () => screen.getAllByRole('spinbutton') as HTMLInputElement[];
    type(numbers()[0], '0');
    type(numbers()[5], '501');
    await click('Сохранить');
    await seen('Интервал должен быть от 1 до 365 дней и не меньше предыдущего');
    await seen('Укажите число от 1 до 500');
    type(numbers()[0], '1');
    type(numbers()[5], '40');
    fireEvent.click(screen.getByLabelText('Раз в несколько дней'));
    fireEvent.click(screen.getByLabelText('За один заход'));
    type(numbers()[6], '80');
    fireEvent.click(screen.getByLabelText('Тёмная'));
    fireEvent.click(screen.getByLabelText('Свой цвет фона'));
    type(document.querySelector('input[type=color]')!, '#112233');
    failNext['profiles.update'] = { message: 'нет связи' };
    await click('Сохранить');
    await seen('нет связи');
    await click('Сохранить');
    await seen('Сохранено');
    expect(db.profiles[0]).toMatchObject({ review_mode: 'one_go', gap_bad: 40, gap_mid: 80, theme: 'dark', bg_color: '#112233' });
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(screen.getByLabelText('Светлая'));
    await click('Вернуть по умолчанию');
    await click('Сохранить');
    expect(db.profiles[0]).toMatchObject({ review_mode: 'daily', gap_bad: 50, gap_mid: 100, theme: 'light', bg_color: null });
  });

  it('изображение фона: проверка, замена, удаление', async () => {
    await open('#/settings');
    await seen('Оформление');
    await pickFile('image/jpeg', new File(['x'], 'a.gif', { type: 'image/gif' }));
    await seen('Изображение должно быть JPG или PNG и не больше 5 МБ');
    await pickFile('image/jpeg', new File(['x'], 'a.png', { type: 'image/png' }));
    await seen('Заменить');
    expect(document.body.classList.contains('has-bg-image')).toBe(true);
    await pickFile('image/jpeg', new File(['x'], 'b.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(removed).toHaveLength(1));
    await click('Убрать');
    await waitFor(() => expect(db.profiles[0].bg_image_path).toBeNull());
    expect(uploaded).toHaveLength(2);
    failNext['storage.upload'] = { message: 'мало места' };
    await pickFile('image/jpeg', new File(['x'], 'c.jpg', { type: 'image/jpeg' }));
    await seen('мало места');
    await click('← Назад');
  });
});

describe('Э-8. Профиль и общее', () => {
  it('статистика, график, переход в плашку', async () => {
    card('gare', 'вокзал', { last_grade: 'bad' });
    await open('#/profile');
    await seen('1 мин 5 с');
    await seen('дней подряд');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Выучено за 30 дней: 4');
    await click(/Плохо/);
    await at('#/review?bucket=bad');
  });

  it('ошибки статистики', async () => {
    failNext.user_stats = { message: 'function user_stats does not exist' };
    await open('#/profile');
    await seen(/002_stats\.sql/);
    await click('⚙ Настройки');
    await at('#/settings');
  });

  it('тема переключается и сохраняется в профиле', async () => {
    await open('#/');
    await seen('Français');
    await click('Включить тёмную тему');
    expect(db.profiles.find((p) => p.user_id === USER)!.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await click('Включить светлую тему');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('неизвестный адрес ведёт к курсам; стартовый файл запускает приложение', async () => {
    window.location.hash = '#/нет-такой-страницы';
    document.body.innerHTML = '<div id="root"></div>';
    await act(async () => { await import('../main'); });
    await seen('Français');
    await at('#/');
    document.body.innerHTML = '';
    expect(today()).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(readFileSync('index.html', 'utf-8')).toContain('src/main.tsx');
  });
});
