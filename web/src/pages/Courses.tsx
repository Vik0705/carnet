// Э-2. Список курсов и форма нового курса (Ф-2, Ф-19).
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createCourse, deleteCourse, listCourses, renameCourse } from '../api/data';
import { askTitle, confirmDelete, ErrorLine } from '../components/ui';
import { LANGUAGES, NATIVE_LANGUAGES, languageName } from '../lib/languages';
import type { Course, CourseStats, CourseType } from '../lib/types';
import { validateTitle } from '../lib/validation';

type Row = Course & { stats: CourseStats };

export default function Courses() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const navigate = useNavigate();

  async function load() {
    try {
      setRows(await listCourses());
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function rename(c: Row) {
    const title = askTitle(c.title);
    if (!title) return;
    await renameCourse(c.id, title).catch((e) => setError(e.message));
    load();
  }

  async function remove(c: Row) {
    if (!confirmDelete(`курс «${c.title}» вместе с уроками и карточками`)) return;
    await deleteCourse(c.id).catch((e) => setError(e.message));
    load();
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1>Курсы</h1>
        <button className="primary" onClick={() => setShowForm(!showForm)}>
          + Курс
        </button>
      </div>
      <ErrorLine>{error}</ErrorLine>

      {showForm && (
        <NewCourseForm
          onDone={(id) => {
            setShowForm(false);
            navigate(`/course/${id}`);
          }}
          onCancel={() => setShowForm(false)}
        />
      )}

      {rows === null && <p className="muted">Загрузка…</p>}
      {rows?.length === 0 && !showForm && (
        <div className="empty">
          <p>Курсов пока нет.</p>
          <p className="muted">Создайте первый: иностранный язык или «термины и определения» по любому предмету.</p>
        </div>
      )}

      <ul className="list">
        {rows?.map((c) => (
          <li key={c.id} className="card row">
            <div className="row-main">
              <Link to={`/course/${c.id}`} className="row-title">
                {c.title}
              </Link>
              <div className="muted small">
                {c.type === 'language'
                  ? `${languageName(c.target_lang)} → ${languageName(c.native_lang)}`
                  : 'Термины и определения'}
              </div>
              <div className="counters">
                <span title="К повторению сегодня"><b>{c.stats.due}</b> к повторению</span>
                <span title="Ещё ни разу не повторялись"><b>{c.stats.new}</b> новых</span>
                <span title="Оценка «Хорошо» на 5-й ступени"><b>{c.stats.learned}</b> выучено</span>
              </div>
            </div>
            <div className="row-actions">
              <button onClick={() => navigate(`/course/${c.id}`)}>Открыть</button>
              <button className="primary" disabled={c.stats.due === 0} onClick={() => navigate(`/review?course=${c.id}`)}>
                Повторять
              </button>
              <button className="ghost" title="Переименовать" onClick={() => rename(c)}>✎</button>
              <button className="ghost danger" title="Удалить" onClick={() => remove(c)}>✕</button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function NewCourseForm({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CourseType>('language');
  const [target, setTarget] = useState('fr');
  const [native, setNative] = useState('ru');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = validateTitle(title) ?? (type === 'language' && target === native ? 'Языки должны различаться' : null);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const c = await createCourse({ title, type, target_lang: target, native_lang: native });
      onDone(c.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>Новый курс</h2>
      <label>
        Название
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например, Французский A2" maxLength={100} autoFocus />
        <span className="hint">До 100 символов</span>
      </label>
      <fieldset className="radio-group">
        <legend>Тип курса</legend>
        <label>
          <input type="radio" checked={type === 'language'} onChange={() => setType('language')} /> Иностранный язык
        </label>
        <label>
          <input type="radio" checked={type === 'terms'} onChange={() => setType('terms')} /> Термины и определения
        </label>
      </fieldset>
      {type === 'language' && (
        <div className="two-cols">
          <label>
            Изучаемый язык
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
          <label>
            Язык перевода
            <select value={native} onChange={(e) => setNative(e.target.value)}>
              {NATIVE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
            <span className="hint">Для этих языков есть словарь, из которого подбирается перевод</span>
          </label>
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="form-actions">
        <button type="button" onClick={onCancel}>Отмена</button>
        <button className="primary" type="submit" disabled={busy}>Создать</button>
      </div>
    </form>
  );
}
