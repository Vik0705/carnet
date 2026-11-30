// Э-3. Курс: уроки, плашки, добавление карточки.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  addCard,
  createLesson,
  deleteLesson,
  getCourse,
  listLessons,
  renameLesson,
} from '../api/data';
import { askTitle, Buckets, confirmDelete, ErrorLine, Progress } from '../components/ui';
import { languageName } from '../lib/languages';
import type { Course, CourseStats, Lesson, LessonStats } from '../lib/types';
import { validateTitle } from '../lib/validation';

type CourseFull = Course & { stats: CourseStats };
type LessonRow = Lesson & { stats: LessonStats };

export default function CoursePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState<CourseFull | null>(null);
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'none' | 'card' | 'lesson'>('none');

  const load = useCallback(async () => {
    try {
      const [c, l] = await Promise.all([getCourse(id), listLessons(id)]);
      setCourse(c);
      setLessons(l);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function rename(l: LessonRow) {
    const title = askTitle(l.title, 200);
    if (!title) return;
    await renameLesson(l.id, title).catch((e) => setError(e.message));
    load();
  }

  async function remove(l: LessonRow) {
    if (!confirmDelete(`урок «${l.title}» и его карточки`)) return;
    await deleteLesson(l.id).catch((e) => setError(e.message));
    load();
  }

  if (!course) {
    return (
      <main className="page">
        <ErrorLine>{error}</ErrorLine>
        {!error && <p className="muted">Загрузка…</p>}
      </main>
    );
  }

  const isLanguage = course.type === 'language';
  const soon = 'Появится на следующих этапах разработки';

  return (
    <main className="page">
      <Link to="/" className="back">← Курсы</Link>
      <div className="page-head">
        <div>
          <h1>{course.title}</h1>
          <p className="muted">
            {isLanguage
              ? `${languageName(course.target_lang)} → ${languageName(course.native_lang)}`
              : 'Термины и определения'}
            {' · '}
            {course.stats.total} карточек
          </p>
        </div>
        <button className="primary" disabled={course.stats.due === 0} onClick={() => navigate(`/review?course=${course.id}`)}>
          Повторять ({course.stats.due})
        </button>
      </div>
      <ErrorLine>{error}</ErrorLine>

      <Buckets
        bad={course.stats.bad}
        mid={course.stats.mid}
        good={course.stats.good}
        onPick={(g) => navigate(`/review?course=${course.id}&bucket=${g}`)}
      />

      <div className="toolbar">
        {isLanguage && <button disabled title={soon}>Загрузить урок</button>}
        <button disabled title={soon}>Добавить список</button>
        <button onClick={() => setPanel(panel === 'card' ? 'none' : 'card')}>Добавить карточку</button>
        {isLanguage && <button disabled title={soon}>Учесть колоду Anki</button>}
        <button disabled title={soon}>Выгрузить в Anki</button>
      </div>

      {panel === 'card' && (
        <CardForm
          course={course}
          lessons={lessons}
          onAdded={load}
          onClose={() => setPanel('none')}
        />
      )}
      {panel === 'lesson' && (
        <LessonForm
          courseId={course.id}
          onDone={() => {
            setPanel('none');
            load();
          }}
          onCancel={() => setPanel('none')}
        />
      )}

      <div className="section-head">
        <h2>Уроки</h2>
        <button className="ghost" onClick={() => setPanel(panel === 'lesson' ? 'none' : 'lesson')}>+ Урок</button>
      </div>
      {lessons.length === 0 && <p className="muted">Уроков пока нет. Карточки можно добавлять и без урока.</p>}
      <ul className="list">
        {lessons.map((l) => (
          <li key={l.id} className="card row">
            <div className="row-main">
              <span className="row-title">{l.title}</span>
              <div className="muted small">
                {l.stats.total} слов · выучено {l.stats.learned}
              </div>
              <Progress value={l.stats.learned} total={l.stats.total} />
            </div>
            <div className="row-actions">
              <button className="ghost" title="Переименовать" onClick={() => rename(l)}>✎</button>
              <button className="ghost danger" title="Удалить" onClick={() => remove(l)}>✕</button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function LessonForm({ courseId, onDone, onCancel }: { courseId: string; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = validateTitle(title, 200);
    setError(problem);
    if (problem) return;
    try {
      await createLesson(courseId, title);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="card form inline-form" onSubmit={submit} noValidate>
      <label>
        Название урока
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </label>
      <ErrorLine>{error}</ErrorLine>
      <div className="form-actions">
        <button type="button" onClick={onCancel}>Отмена</button>
        <button className="primary" type="submit">Создать</button>
      </div>
    </form>
  );
}

function CardForm({
  course,
  lessons,
  onAdded,
  onClose,
}: {
  course: CourseFull;
  lessons: LessonRow[];
  onAdded: () => void;
  onClose: () => void;
}) {
  const isLanguage = course.type === 'language';
  const [term, setTerm] = useState('');
  const [meaning, setMeaning] = useState('');
  const [transcription, setTranscription] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAdded(null);
    const problem = !term.trim()
      ? isLanguage ? 'Введите слово' : 'Введите термин'
      : !meaning.trim()
        ? isLanguage ? 'Введите перевод' : 'Введите определение'
        : null;
    setError(problem);
    if (problem) return;
    try {
      await addCard({
        courseId: course.id,
        courseType: course.type,
        lessonId: lessonId || null,
        term,
        meaning,
        transcription,
      });
      setAdded(`Добавлено: ${term.trim()}`);
      setTerm('');
      setMeaning('');
      setTranscription('');
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>Новая карточка</h2>
      <div className="two-cols">
        <label>
          {isLanguage ? 'Слово (как в пособии, с артиклем)' : 'Термин'}
          <input value={term} onChange={(e) => setTerm(e.target.value)} autoFocus placeholder={isLanguage ? 'la recherche' : ''} />
        </label>
        <label>
          {isLanguage ? 'Перевод' : 'Определение'}
          <input value={meaning} onChange={(e) => setMeaning(e.target.value)} />
        </label>
      </div>
      <div className="two-cols">
        {isLanguage && (
          <label>
            Транскрипция (необязательно)
            <input value={transcription} onChange={(e) => setTranscription(e.target.value)} placeholder="/ʁə.ʃɛʁʃ/" />
          </label>
        )}
        <label>
          Урок
          <select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
            <option value="">— без урока —</option>
            {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
        </label>
      </div>
      <ErrorLine>{error}</ErrorLine>
      {added && <p className="info">{added}</p>}
      <div className="form-actions">
        <button type="button" onClick={onClose}>Закрыть</button>
        <button className="primary" type="submit">Добавить</button>
      </div>
    </form>
  );
}
