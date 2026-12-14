// Э-6. Повторение: лицевая сторона — перевод, по нажатию — слово, транскрипция, пример, звук; три оценки.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { listAllCourses, listLessons } from '../api/data';
import { endSession, loadSessionCards, recordAnswer, startSession } from '../api/review';
import { ErrorLine } from '../components/ui';
import { playOrSpeak } from '../lib/speech';
import { answerMatchesCard, withArticle } from '../lib/text';
import type { Card, Course, Grade, Lesson } from '../lib/types';
import { applyGrade, DEFAULT_SETTINGS, localToday, MODE_LABELS, requeueGap, SessionQueue, type Mode } from '../review/scheduler';
import { useProfile } from '../theme';

const BUCKET_LABELS: Record<Grade, string> = { bad: 'Плохо', mid: 'Средне', good: 'Хорошо' };
const GRADES: { g: Grade; label: string; key: string }[] = [
  { g: 'bad', label: 'Плохо', key: '1' },
  { g: 'mid', label: 'Средне', key: '2' },
  { g: 'good', label: 'Хорошо', key: '3' },
];

export default function Review() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { profile, update } = useProfile();
  const courseId = params.get('course');
  const lessonId = params.get('lesson');
  const bucket = (params.get('bucket') as Grade | null) || null;

  const [courses, setCourses] = useState<Course[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [cards, setCards] = useState<Map<string, Card>>(new Map());
  const [queue, setQueue] = useState<SessionQueue | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [answer, setAnswer] = useState('');
  const [done, setDone] = useState({ bad: 0, mid: 0, good: 0, timeMs: 0 });
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const shownAt = useRef(new Date());
  const sessionId = useRef<Promise<string> | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());

  const settings = profile ?? { ...DEFAULT_SETTINGS };
  const mode: Mode = settings.mode;
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  // Списки для выбора курса и урока
  useEffect(() => {
    listAllCourses().then(setCourses).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (courseId) listLessons(courseId).then(setLessons).catch(() => setLessons([]));
    else setLessons([]);
  }, [courseId]);

  // Загрузка очереди при смене курса, урока или плашки
  const load = useCallback(async () => {
    setError(null);
    setFinished(false);
    setDone({ bad: 0, mid: 0, good: 0, timeMs: 0 });
    sessionId.current = null;
    try {
      const list = await loadSessionCards({ courseId, lessonId, bucket });
      setCards(new Map(list.map((c) => [c.id, c])));
      const q = new SessionQueue(list.map((c) => c.id));
      setCurrentId(q.next() ?? null);
      setQueue(q);
      setRevealed(false);
      setAnswer('');
      shownAt.current = new Date();
    } catch (e) {
      setError((e as Error).message);
    }
  }, [courseId, lessonId, bucket]);
  useEffect(() => {
    load();
  }, [load]);

  // Завершить занятие при уходе со страницы
  useEffect(
    () => () => {
      const s = sessionId.current;
      if (s) writes.current.then(() => s).then(endSession).catch(() => {});
    },
    [],
  );

  const current = currentId ? cards.get(currentId) ?? null : null;
  const lang = current ? courseMap.get(current.course_id)?.target_lang : null;
  const isLanguage = current ? courseMap.get(current.course_id)?.type !== 'terms' : true;

  const reveal = useCallback(() => {
    if (!current || revealed) return;
    setRevealed(true);
    if (isLanguage && lang) playOrSpeak(current.word_audio_path, withArticle(current.article, current.term), lang);
  }, [current, revealed, isLanguage, lang]);

  const grade = useCallback(
    (g: Grade) => {
      if (!current || !queue || !revealed) return;
      const answeredAt = new Date();
      const affectsSchedule = !bucket;
      const next = applyGrade(current, g, settings, localToday(), answeredAt.toISOString());

      // Обновить карточку в памяти: при возврате в сессию нужна её новая ступень
      const updated: Card = affectsSchedule ? { ...current, ...next } : { ...current, last_grade: g };
      setCards((m) => new Map(m).set(current.id, updated));

      // Записи в базу — по очереди в фоне, чтобы не задерживать показ следующей карточки
      if (!sessionId.current) sessionId.current = startSession(courseId, bucket ? 'bucket' : mode);
      const sid = sessionId.current;
      const shown = shownAt.current;
      writes.current = writes.current
        .then(() => sid)
        .then((id) => recordAnswer({ sessionId: id, cardId: current.id, grade: g, shownAt: shown, answeredAt, affectsSchedule, next }))
        .catch((e) => setError(`Ответ не сохранён: ${(e as Error).message}`));

      const gap = requeueGap(g, settings);
      if (gap !== null) queue.requeue(current.id, g, gap);

      const ms = answeredAt.getTime() - shown.getTime();
      setDone((d) => ({ ...d, [g]: d[g] + 1, timeMs: d.timeMs + (ms <= 120000 ? ms : 0) }));
      const nextId = queue.next() ?? null;
      setCurrentId(nextId);
      setRevealed(false);
      setAnswer('');
      shownAt.current = new Date();
      if (!nextId) {
        setFinished(true);
        writes.current = writes.current.then(() => sid).then(endSession).catch(() => {});
        sessionId.current = null;
      }
    },
    [current, queue, revealed, bucket, settings, courseId, mode],
  );

  // Клавиши: пробел/Enter — открыть, 1/2/3 — оценка
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (!revealed && (e.key === ' ' || e.key === 'Enter') && !typing) {
        e.preventDefault();
        reveal();
      } else if (revealed) {
        const item = GRADES.find((x) => x.key === e.key);
        if (item) grade(item.g);
        else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, reveal, grade]);

  function setScope(next: { course?: string | null; lesson?: string | null; bucket?: string | null }) {
    const p = new URLSearchParams();
    const c = next.course !== undefined ? next.course : courseId;
    const l = next.lesson !== undefined ? next.lesson : lessonId;
    const b = next.bucket !== undefined ? next.bucket : bucket;
    if (c) p.set('course', c);
    if (c && l) p.set('lesson', l);
    if (b) p.set('bucket', b);
    setParams(p);
  }

  function submitAnswer(e: FormEvent) {
    e.preventDefault();
    reveal();
  }

  const remaining = (queue?.length ?? 0) + (current ? 1 : 0);
  const answered = done.bad + done.mid + done.good;
  const backTo = courseId ? `/course/${courseId}` : bucket ? '/profile' : '/';
  const answerOk = current && answer.trim() ? answerMatchesCard(answer, current.term, current.article) : null;

  return (
    <main className="page review">
      <Link to={backTo} className="back">← Назад</Link>
      <div className="review-scope card">
        <label>
          Курс
          <select value={courseId ?? ''} onChange={(e) => setScope({ course: e.target.value || null, lesson: null })}>
            <option value="">Все курсы</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <label>
          Урок
          <select value={lessonId ?? ''} disabled={!courseId} onChange={(e) => setScope({ lesson: e.target.value || null })}>
            <option value="">Все уроки</option>
            {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
        </label>
        <label>
          {bucket ? 'Плашка' : 'Режим'}
          {bucket ? (
            <select value={bucket} onChange={(e) => setScope({ bucket: e.target.value || null })}>
              <option value="">— по графику —</option>
              {(['bad', 'mid', 'good'] as Grade[]).map((g) => <option key={g} value={g}>{BUCKET_LABELS[g]}</option>)}
            </select>
          ) : (
            <select value={mode} onChange={(e) => update({ mode: e.target.value as Mode })}>
              {(Object.keys(MODE_LABELS) as Mode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
            </select>
          )}
        </label>
        <button className="ghost settings-btn" onClick={() => navigate('/settings')} title="Настройки">⚙ Настройки</button>
      </div>

      <div className="review-counters">
        <span>Осталось <b>{remaining}</b></span>
        <span>Пройдено <b>{answered}</b></span>
        <span className="dot bad">{done.bad}</span>
        <span className="dot mid">{done.mid}</span>
        <span className="dot good">{done.good}</span>
        {bucket && <span className="muted small">Повторение плашки «{BUCKET_LABELS[bucket]}» — график не меняется</span>}
      </div>
      <ErrorLine>{error}</ErrorLine>

      {finished ? (
        <div className="card review-done">
          <h2>Готово!</h2>
          <p>
            Повторено {answered}: плохо {done.bad}, средне {done.mid}, хорошо {done.good}.
            <br />
            Время: {formatDuration(done.timeMs)}.
          </p>
          <button className="primary" onClick={() => navigate(backTo)}>Готово</button>
        </div>
      ) : !current ? (
        <div className="empty">
          <p>{bucket ? 'В этой плашке нет слов.' : 'Сейчас нечего повторять — все карточки повторены по графику.'}</p>
          <button onClick={() => navigate(backTo)}>Вернуться</button>
        </div>
      ) : (
        <div className="flashcard card">
          <div className="flash-meta muted small">
            Ступень {current.stage}
            {!courseId && courseMap.get(current.course_id) ? ` · ${courseMap.get(current.course_id)!.title}` : ''}
          </div>
          <div className="flash-front">{current.meaning}</div>

          {!revealed ? (
            <>
              <form onSubmit={submitAnswer} className="answer-row">
                <input
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Ответ (необязательно)"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </form>
              <button className="primary reveal" onClick={reveal}>Показать <span className="kbd">пробел</span></button>
            </>
          ) : (
            <>
              <div className="flash-back">
                <div className="flash-term">
                  {current.article && <span className="article">{withArticle(current.article, '')}</span>}
                  {current.term}
                  {isLanguage && (
                    <button className="ghost sound" title="Произношение" onClick={() => playOrSpeak(current.word_audio_path, withArticle(current.article, current.term), lang)}>🔊</button>
                  )}
                </div>
                {current.transcription && <div className="flash-ipa">{current.transcription}</div>}
                {answerOk !== null && (
                  <div className={answerOk ? 'answer-ok' : 'answer-bad'}>
                    {answerOk ? '✓ Верно' : `✗ Ваш ответ: ${answer.trim()}`} · точное написание: <b>{withArticle(current.article, current.term)}</b>
                  </div>
                )}
                {current.example && (
                  <div className="flash-example">
                    «{current.example}»
                    {isLanguage && (
                      <button className="ghost sound" title="Прослушать фразу" onClick={() => playOrSpeak(current.example_audio_path, current.example!, lang)}>🔊</button>
                    )}
                    {current.example_translation && <div className="flash-example-tr muted">{current.example_translation}</div>}
                  </div>
                )}
              </div>
              <div className="grades">
                {GRADES.map((x) => (
                  <button key={x.g} className={`grade grade-${x.g}`} onClick={() => grade(x.g)}>
                    {x.label} <span className="kbd">{x.key}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} ч ${m} мин`;
  if (m) return `${m} мин ${s} с`;
  return `${s} с`;
}
