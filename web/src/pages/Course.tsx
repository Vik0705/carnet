// Э-3. Курс: уроки, плашки, добавление карточки.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  addCard,
  createLesson,
  deleteCard,
  deleteLesson,
  draftCounts,
  getCourse,
  listCards,
  listLessons,
  renameLesson,
  updateCard,
} from '../api/data';
import { exportToAnki } from '../api/anki';
import AnkiPanel from '../components/AnkiPanel';
import { askTitle, Buckets, confirmDelete, ErrorLine, Progress } from '../components/ui';
import { languageName } from '../lib/languages';
import { playOrSpeak } from '../lib/speech';
import { withArticle } from '../lib/text';
import type { Card, Course, CourseStats, Lesson, LessonStats } from '../lib/types';
import { validateTitle } from '../lib/validation';
import { plural } from './Profile';

type CourseFull = Course & { stats: CourseStats };
type LessonRow = Lesson & { stats: LessonStats };

export default function CoursePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState<CourseFull | null>(null);
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'none' | 'card' | 'lesson' | 'anki'>('none');
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const load = useCallback(async () => {
    try {
      const [c, l, k, d] = await Promise.all([getCourse(id), listLessons(id), listCards(id), draftCounts(id)]);
      setCourse(c);
      setLessons(l);
      setCards(k);
      setDrafts(d);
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

  async function exportAnki(lessonId: string | null) {
    if (!course) return;
    setError(null);
    setNotice(null);
    setExporting('Готовлю выгрузку…');
    try {
      const r = await exportToAnki(course, lessons, lessonId, setExporting);
      setNotice(
        `Выгружено ${r.cards} ${plural(r.cards, 'карточка', 'карточки', 'карточек')}: файл «${r.file}» в загрузках. Откройте его двойным щелчком — Anki предложит импорт.` +
          (r.silent ? ` Без звука: ${r.silent} — чтобы озвучить их, запустите сервер обработки и выгрузите ещё раз.` : ''),
      );
      load();
    } catch (e) {
      setError((e as Error).message);
    }
    setExporting(null);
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
            {course.stats.total} {plural(course.stats.total, 'карточка', 'карточки', 'карточек')}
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
        {isLanguage && <button onClick={() => navigate(`/course/${course.id}/upload`)}>Загрузить урок</button>}
        <button onClick={() => navigate(`/course/${course.id}/upload?mode=list`)}>Добавить список</button>
        <button onClick={() => setPanel(panel === 'card' ? 'none' : 'card')}>Добавить карточку</button>
        {isLanguage && <button onClick={() => setPanel(panel === 'anki' ? 'none' : 'anki')}>Учесть колоду Anki</button>}
        <button disabled={course.stats.total === 0 || exporting !== null} onClick={() => exportAnki(null)}>Выгрузить в Anki</button>
      </div>
      {exporting && <div className="progress-box" role="status"><div className="spinner" /><div>{exporting}</div></div>}
      {notice && <div className="info-box" role="status">{notice}</div>}
      {panel === 'anki' && <AnkiPanel course={course} onClose={() => setPanel('none')} />}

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
      {lessons.length === 0 && cards.length === 0 && (
        <p className="muted">Уроков пока нет. Карточки можно добавлять и без урока.</p>
      )}
      <ul className="list">
        {lessons.map((l) => (
          <li key={l.id} className="card">
            <div className="row">
              <button className="row-main row-toggle" onClick={() => toggle(l.id)} aria-expanded={open.has(l.id)}>
                <span className="row-title">{open.has(l.id) ? '▾' : '▸'} {l.title}</span>
                <span className="muted small">
                  {l.stats.total} {plural(l.stats.total, 'слово', 'слова', 'слов')} · выучено {l.stats.learned}
                </span>
                <Progress value={l.stats.learned} total={l.stats.total} />
              </button>
              {drafts[l.id] > 0 && (
                <Link className="draft-badge" to={`/course/${course.id}/lesson/${l.id}/check`}>
                  Не проверено: {drafts[l.id]} — проверить
                </Link>
              )}
              <div className="row-actions">
                <button disabled={l.stats.total === 0} onClick={() => navigate(`/review?course=${course.id}&lesson=${l.id}`)}>
                  Повторять
                </button>
                <button className="ghost" title="Выгрузить урок в Anki" disabled={l.stats.total === 0 || exporting !== null} onClick={() => exportAnki(l.id)}>⇩ Anki</button>
                <button className="ghost" title="Переименовать" onClick={() => rename(l)}>✎</button>
                <button className="ghost danger" title="Удалить" onClick={() => remove(l)}>✕</button>
              </div>
            </div>
            {open.has(l.id) && (
              <CardList cards={cards.filter((c) => c.lesson_id === l.id)} course={course} onChanged={load} onError={setError} />
            )}
          </li>
        ))}
        {cards.some((c) => !c.lesson_id) && (
          <li className="card">
            <div className="row">
              <button className="row-main row-toggle" onClick={() => toggle('none')} aria-expanded={open.has('none')}>
                <span className="row-title">{open.has('none') ? '▾' : '▸'} Без урока</span>
                <span className="muted small">
                  {cards.filter((c) => !c.lesson_id).length} {plural(cards.filter((c) => !c.lesson_id).length, 'слово', 'слова', 'слов')}
                </span>
              </button>
            </div>
            {open.has('none') && (
              <CardList cards={cards.filter((c) => !c.lesson_id)} course={course} onChanged={load} onError={setError} />
            )}
          </li>
        )}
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
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
        <span className="hint">До 200 символов</span>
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
        lang: course.target_lang,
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
          <input value={term} onChange={(e) => setTerm(e.target.value)} autoFocus maxLength={500} placeholder={isLanguage ? 'la recherche' : ''} />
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

const GRADE_LABEL = { bad: 'Плохо', mid: 'Средне', good: 'Хорошо' } as const;

function CardList({
  cards,
  course,
  onChanged,
  onError,
}: {
  cards: Card[];
  course: CourseFull;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const isLanguage = course.type === 'language';

  async function remove(c: Card) {
    if (!confirmDelete(`карточку «${c.term}»`)) return;
    await deleteCard(c.id).catch((e) => onError(e.message));
    onChanged();
  }

  if (cards.length === 0) return <p className="muted small card-list-empty">В уроке пока нет карточек.</p>;

  return (
    <ul className="card-list">
      {cards.map((c) =>
        editing === c.id ? (
          <li key={c.id}>
            <CardEdit
              card={c}
              course={course}
              onDone={() => {
                setEditing(null);
                onChanged();
              }}
              onCancel={() => setEditing(null)}
            />
          </li>
        ) : (
          <li key={c.id} className="card-item">
            <div className="card-item-main">
              <span className="card-term">
                {c.article && <span className="article">{withArticle(c.article, '')}</span>}
                {c.term}
              </span>
              {c.transcription && <span className="muted small"> {c.transcription}</span>}
              <div className="card-meaning">{c.meaning}</div>
              {c.example && <div className="muted small card-example">«{c.example}»</div>}
              {c.example_translation && <div className="muted small">{c.example_translation}</div>}
            </div>
            <div className="card-item-side">
              <span className={`badge ${c.last_grade ? `badge-${c.last_grade}` : ''}`} title="Последняя оценка">
                {c.learned_at ? 'Выучено' : c.last_grade ? GRADE_LABEL[c.last_grade] : 'Новая'}
              </span>
              <span className="muted small" title="Ступень и дата следующего показа">
                ступень {c.stage} · {formatDue(c.due_at)}
              </span>
              <div className="row-actions">
                {isLanguage && (
                  <button className="ghost" title="Произношение" onClick={() => playOrSpeak(c.word_audio_path, withArticle(c.article, c.term), course.target_lang)}>🔊</button>
                )}
                <button className="ghost" title="Изменить" onClick={() => setEditing(c.id)}>✎</button>
                <button className="ghost danger" title="Удалить" onClick={() => remove(c)}>✕</button>
              </div>
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

function formatDue(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'завтра';
  return `через ${days} ${plural(days, 'день', 'дня', 'дней')}`;
}

function CardEdit({ card, course, onDone, onCancel }: { card: Card; course: CourseFull; onDone: () => void; onCancel: () => void }) {
  const isLanguage = course.type === 'language';
  const [term, setTerm] = useState(withArticle(card.article, card.term));
  const [meaning, setMeaning] = useState(card.meaning ?? '');
  const [transcription, setTranscription] = useState(card.transcription ?? '');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = !term.trim() ? 'Поле не может быть пустым' : !meaning.trim() ? (isLanguage ? 'Введите перевод' : 'Введите определение') : null;
    setError(problem);
    if (problem) return;
    try {
      await updateCard(card, course, { term, meaning, transcription });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="form card-edit" onSubmit={submit} noValidate>
      <div className="two-cols">
        <label>
          {isLanguage ? 'Слово' : 'Термин'}
          <input value={term} onChange={(e) => setTerm(e.target.value)} autoFocus />
        </label>
        <label>
          {isLanguage ? 'Перевод' : 'Определение'}
          <input value={meaning} onChange={(e) => setMeaning(e.target.value)} />
        </label>
      </div>
      {isLanguage && (
        <label>
          Транскрипция
          <input value={transcription} onChange={(e) => setTranscription(e.target.value)} />
        </label>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="form-actions">
        <button type="button" onClick={onCancel}>Отмена</button>
        <button className="primary" type="submit">Сохранить</button>
      </div>
    </form>
  );
}
