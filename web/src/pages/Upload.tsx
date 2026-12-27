// Э-4. Загрузка урока: текст (вставка, .txt или .srt) и необязательное аудио mp3 → черновики карточек.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getCourse } from '../api/data';
import { processLesson, serverAlive, serverConfigured, SERVER_DOWN } from '../api/server';
import ListForm from '../components/ListForm';
import SplitPrompt from '../components/SplitPrompt';
import { ErrorLine } from '../components/ui';
import { checkLessonInput } from '../lib/lessonInput';
import type { Course } from '../lib/types';
import { validateTitle } from '../lib/validation';

export default function Upload() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [course, setCourse] = useState<Course | null>(null);
  const [mode, setMode] = useState<'text' | 'list'>(params.get('mode') === 'list' ? 'list' : 'text');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [noNew, setNoNew] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [alive, setAlive] = useState<boolean | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    getCourse(id).then(setCourse).catch((e) => setError(e.message));
    serverAlive().then(setAlive);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNoNew(null);
    const problem = validateTitle(title, 200) ?? checkLessonInput(text, file, audio);
    setError(problem);
    if (problem) return;

    const form = new FormData();
    form.append('course_id', id);
    form.append('title', title.trim());
    if (file) form.append('file', file);
    else form.append('text', text);
    if (audio) form.append('audio', audio);

    const started = Date.now();
    setElapsed(0);
    timer.current = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    try {
      const res = await processLesson(form, setStatus);
      if ('no_new_words' in res) setNoNew(res.skipped_known);
      else navigate(`/course/${id}/lesson/${res.lesson_id}/check`, { state: { cut: res.cut ?? 0 } });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      if (timer.current) window.clearInterval(timer.current);
      setStatus(null);
    }
  }

  const busy = status !== null;
  const isTerms = course?.type === 'terms';

  return (
    <main className="page">
      <Link to={`/course/${id}`} className="back">← {course?.title ?? 'Курс'}</Link>
      <h1>Загрузка</h1>

      <div className="segmented" role="tablist">
        <button role="tab" aria-selected={mode === 'text'} className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')} disabled={isTerms}>
          Текст урока
        </button>
        <button role="tab" aria-selected={mode === 'list'} className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>
          Список
        </button>
      </div>

      {mode === 'list' ? (
        course ? <ListForm course={course} serverUp={alive} /> : <ErrorLine>{error}</ErrorLine>
      ) : isTerms ? (
        <div className="empty"><p>Текст урока загружается в курсы иностранного языка. Для курса терминов используйте список.</p></div>
      ) : !serverConfigured ? (
        <div className="empty">
          <p>Сервер обработки уроков ещё не подключён.</p>
          <p className="muted small">Нужна переменная VITE_SERVER_URL — см. README, раздел «Сервер обработки».</p>
        </div>
      ) : (
        <form className="card form" onSubmit={submit} noValidate>
          <div className={`server-status ${alive === false ? 'down' : alive ? 'up' : ''}`}>
            {alive === null && 'Проверяю сервер обработки…'}
            {alive === true && '● Сервер обработки запущен'}
            {alive === false && (
              <>
                ● {SERVER_DOWN}{' '}
                <button type="button" className="link" onClick={() => { setAlive(null); serverAlive().then(setAlive); }}>
                  Проверить снова
                </button>
              </>
            )}
          </div>
          <label>
            Название урока
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Leçon 5. À la gare" disabled={busy} />
          </label>

          <label>
            Текст урока
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={10}
              disabled={busy || Boolean(file)}
              placeholder={'Вставьте текст урока из пособия…\n\nla gare | вокзал\nJe vais à la gare. | Я иду на вокзал.'}
            />
          </label>
          <details className="limits">
            <summary>Как указать свой перевод</summary>
            <p>Строка вида <code>текст | перевод</code> (или через Tab) задаёт перевод:</p>
            <ul>
              <li><code>la gare | вокзал</code> — до трёх слов слева: перевод слова. Он важнее словаря, а слово попадёт в карточки, даже если его нет в тексте.</li>
              <li><code>Je vais à la gare. | Я иду на вокзал.</code> — фраза слева: перевод примера, он показывается на обороте карточки.</li>
              <li>Строки без «|» — обычный текст урока, перевод слов берётся из словаря Wiktionary.</li>
              <li>За один урок создаётся не больше 200 карточек. Урок длиннее разделите на части.</li>
            </ul>
          </details>
          <SplitPrompt />

          <div className="file-row">
            <label className="file-btn">
              {file ? `Файл: ${file.name}` : 'Или выбрать файл .txt / .srt'}
              <input type="file" accept=".txt,.srt,text/plain" hidden disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {file && <button type="button" className="ghost" onClick={() => setFile(null)} disabled={busy}>Убрать</button>}
            <span className="hint">.txt в UTF-8 или субтитры .srt, до 20 МБ</span>
          </div>
          <div className="file-row">
            <label className="file-btn">
              {audio ? `Аудио: ${audio.name}` : 'Аудио урока mp3 (необязательно)'}
              <input type="file" accept=".mp3,audio/mpeg" hidden disabled={busy} onChange={(e) => setAudio(e.target.files?.[0] ?? null)} />
            </label>
            {audio && <button type="button" className="ghost" onClick={() => setAudio(null)} disabled={busy}>Убрать</button>}
            <span className="hint">mp3 до 50 МБ. Вместе с субтитрами .srt примеры озвучиваются фрагментами записи.</span>
          </div>

          <ErrorLine>{error}</ErrorLine>
          {noNew !== null && (
            <div className="info-box">
              <b>Новых слов нет.</b> Все слова урока уже есть в курсе{noNew ? ` (${noNew})` : ''}.
              <div className="form-actions"><button type="button" onClick={() => navigate(`/course/${id}`)}>Вернуться к курсу</button></div>
            </div>
          )}
          {busy && (
            <div className="progress-box" role="status">
              <div className="spinner" />
              <div>
                <div>{status}</div>
                <div className="muted small">{elapsed} с · урок на 40 слов обычно готов меньше чем за минуту</div>
              </div>
            </div>
          )}
          <div className="form-actions">
            <button className="primary" type="submit" disabled={busy}>Обработать</button>
          </div>
        </form>
      )}
    </main>
  );
}
