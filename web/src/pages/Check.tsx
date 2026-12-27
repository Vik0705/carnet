// Э-5. Проверка карточек урока перед повторением (Ф-10, StR-7).
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { cancelLesson, confirmDrafts, getCourse, getLesson, listDrafts } from '../api/data';
import { ErrorLine } from '../components/ui';
import { playOrSpeak } from '../lib/speech';
import { withArticle } from '../lib/text';
import type { Card, Course, Lesson } from '../lib/types';
import { localToday } from '../review/scheduler';
import { plural } from './Profile';

interface Row {
  card: Card;
  include: boolean;
  meaning: string;
}

export default function Check() {
  const { id = '', lessonId = '' } = useParams();
  const navigate = useNavigate();
  const cut = (useLocation().state as { cut?: number } | null)?.cut ?? 0;
  const [course, setCourse] = useState<Course | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getCourse(id), getLesson(lessonId), listDrafts(lessonId)])
      .then(([c, l, cards]) => {
        setCourse(c);
        setLesson(l);
        // Карточки без перевода — вверху
        const sorted = [...cards].sort((a, b) => Number(Boolean(a.meaning)) - Number(Boolean(b.meaning)));
        setRows(sorted.map((card) => ({ card, include: true, meaning: card.meaning ?? '' })));
      })
      .catch((e) => setError(e.message));
  }, [id, lessonId]);

  const needsFix = (r: Row) => r.include && !r.meaning.trim();
  const attention = (r: Row) => !r.card.meaning || needsFix(r);
  const blocking = rows?.filter(needsFix).length ?? 0;
  const included = rows?.filter((r) => r.include).length ?? 0;
  const visible = useMemo(() => (rows ?? []).filter((r) => !onlyAttention || attention(r)), [rows, onlyAttention]);

  function update(cardId: string, patch: Partial<Row>) {
    setRows((rs) => rs!.map((r) => (r.card.id === cardId ? { ...r, ...patch } : r)));
  }

  async function confirmAll() {
    if (!rows || blocking) return;
    setBusy(true);
    try {
      await confirmDrafts(id, rows, localToday());
      navigate(`/course/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function cancel() {
    if (!rows) return;
    setBusy(true);
    try {
      await cancelLesson(lessonId, rows.map((r) => r.card));
      navigate(`/course/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!rows) {
    return (
      <main className="page">
        <ErrorLine>{error}</ErrorLine>
        {!error && <p className="muted">Загрузка…</p>}
      </main>
    );
  }

  const lang = course?.target_lang;

  return (
    <main className="page wide">
      <Link to={`/course/${id}`} className="back">← {course?.title ?? 'Курс'}</Link>
      <div className="page-head">
        <div>
          <h1>Проверка карточек</h1>
          <p className="muted">
            {lesson?.title} · {rows.length} {plural(rows.length, 'новое слово', 'новых слова', 'новых слов')}
            {rows.some((r) => !r.card.meaning) && ` · без перевода: ${rows.filter((r) => !r.card.meaning).length}`}
          </p>
        </div>
      </div>

      {cut > 0 && (
        <div className="info-box">
          В уроке слишком много новых слов: взяты первые {rows.length}, не вошло {cut}. Подтвердите эти карточки, затем загрузите тот же текст ещё раз как следующий урок: в него попадут оставшиеся слова.
        </div>
      )}
      {rows.length === 0 ? (
        <div className="empty">
          <p>В уроке нет непроверенных карточек.</p>
          <button onClick={() => navigate(`/course/${id}`)}>Вернуться к курсу</button>
        </div>
      ) : (
        <>
          <div className="check-toolbar">
            <label className="check">
              <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} />
              Только требующие внимания
            </label>
            <span className="muted small">Снимите флажок «вкл.», если карточка не нужна — слово больше не будет предлагаться.</span>
          </div>

          <div className="check-table" role="table">
            <div className="check-row check-head" role="row">
              <span>вкл.</span>
              <span>Перевод</span>
              <span>Слово</span>
              <span>Пример</span>
              <span />
            </div>
            {visible.map((r) => (
              <div key={r.card.id} className={`check-row ${!r.card.meaning ? 'attention' : ''} ${r.include ? '' : 'off'}`} role="row">
                <span>
                  <input
                    type="checkbox"
                    aria-label={`Включить карточку ${r.card.term}`}
                    checked={r.include}
                    onChange={(e) => update(r.card.id, { include: e.target.checked })}
                  />
                </span>
                <span>
                  <input
                    className={needsFix(r) ? 'invalid' : ''}
                    value={r.meaning}
                    placeholder="требует перевода"
                    onChange={(e) => update(r.card.id, { meaning: e.target.value })}
                    disabled={!r.include}
                  />
                </span>
                <span>
                  <b>
                    {r.card.article && <span className="article">{withArticle(r.card.article, '')}</span>}
                    {r.card.term}
                  </b>
                  {r.card.transcription && <span className="muted small"> {r.card.transcription}</span>}
                </span>
                <span className="small">
                  {r.card.example}
                  {r.card.example_translation && <div className="muted">{r.card.example_translation}</div>}
                </span>
                <span className="row-actions">
                  <button className="ghost" title="Произношение слова" onClick={() => playOrSpeak(r.card.word_audio_path, withArticle(r.card.article, r.card.term), lang)}>🔊</button>
                  {r.card.example && (
                    <button className="ghost" title="Прослушать пример" onClick={() => playOrSpeak(r.card.example_audio_path, r.card.example!, lang)}>💬</button>
                  )}
                </span>
              </div>
            ))}
          </div>

          <ErrorLine>{error}</ErrorLine>
          {blocking > 0 && (
            <p className="error">
              Впишите перевод или снимите флажок «вкл.» у {blocking} {plural(blocking, 'карточки', 'карточек', 'карточек')} — иначе подтвердить нельзя.
            </p>
          )}
          <div className="form-actions sticky-actions">
            <button onClick={cancel} disabled={busy}>Отмена</button>
            <button className="primary" onClick={confirmAll} disabled={busy || blocking > 0}>
              Подтвердить все ({included})
            </button>
          </div>
        </>
      )}
    </main>
  );
}
