// Э-4, вкладка «Список»: готовые карточки вставкой или файлом .txt / .md (Ф-14).
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { addList, type ListResult } from '../api/list';
import { checkListInput, listReport, MSG_LIST_FORMAT, parseList } from '../lib/list';
import type { Course } from '../lib/types';
import { plural } from '../pages/Profile';
import { ErrorLine } from './ui';

export default function ListForm({ course, serverUp }: { course: Course; serverUp: boolean | null }) {
  const navigate = useNavigate();
  const isLanguage = course.type === 'language';
  const [lesson, setLesson] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<ListResult | null>(null);
  const busy = status !== null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    const problem = checkListInput(text, file);
    setError(problem);
    if (problem) return;
    let raw = text;
    if (file) {
      try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        return setError(`${MSG_LIST_FORMAT}: сохраните файл в кодировке UTF-8`);
      }
    }
    const { rows, skipped } = parseList(raw, course);
    setStatus('Разбираю список…');
    try {
      const title = lesson.trim() || `Список ${new Date().toLocaleDateString('ru-RU')}`;
      const res = await addList(course, rows, skipped, title, setStatus);
      setResult(res);
      if (res.added > 0) {
        setText('');
        setFile(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStatus(null);
    }
  }

  return (
    <form className="card form" onSubmit={submit} noValidate>
      {isLanguage && (
        <div className={`server-status ${serverUp === false ? 'down' : serverUp ? 'up' : ''}`}>
          {serverUp === null && 'Проверяю сервер обработки…'}
          {serverUp === true && '● Сервер обработки запущен: перевод к одиночным словам и звук подберутся сами'}
          {serverUp === false && '● Сервер обработки не запущен. Список добавится, но без звука, а одиночным словам перевод нужно будет вписать на экране проверки.'}
        </div>
      )}
      <label>
        Урок (необязательно)
        <input value={lesson} onChange={(e) => setLesson(e.target.value)} maxLength={200} placeholder="Для строк, где урок не указан" disabled={busy} />
      </label>
      <label>
        Список: одна карточка на строку
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
          disabled={busy || Boolean(file)}
          placeholder={
            isLanguage
              ? 'la gare ; вокзал ; /ɡaʁ/ ; Leçon 5\nle billet ; билет\nchercher'
              : 'Фотосинтез ; образование органических веществ на свету\nМитоз ; деление клетки'
          }
        />
      </label>
      <p className="hint">
        Поля через «;»: {isLanguage ? 'слово ; перевод ; транскрипция ; урок' : 'термин ; определение ; (пусто) ; урок'}. Последние два необязательны.
        {isLanguage && ' Можно указать одно слово без перевода.'} Строки с ошибками пропускаются и перечисляются в отчёте.
      </p>
      <div className="file-row">
        <label className="file-btn">
          {file ? `Файл: ${file.name}` : 'Или выбрать файл .txt / .md'}
          <input type="file" accept=".txt,.md,text/plain,text/markdown" hidden disabled={busy} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
        {file && <button type="button" className="ghost" onClick={() => setFile(null)} disabled={busy}>Убрать</button>}
        <span className="hint">UTF-8, до 5 МБ</span>
      </div>

      <ErrorLine>{error}</ErrorLine>
      {busy && (
        <div className="progress-box" role="status">
          <div className="spinner" />
          <div>{status}</div>
        </div>
      )}
      {result && (
        <div className="info-box" role="status">
          <b>{listReport(result.added, result.skipped)}</b>
          {result.skipped.length > 0 && (
            <ul className="report">
              {[...result.skipped].sort((a, b) => a.line - b.line).map((s) => <li key={s.line}>строка {s.line}: {s.reason}</li>)}
            </ul>
          )}
          {result.withoutTranslation > 0 && <div>Без перевода: {result.withoutTranslation} — впишите его на экране проверки.</div>}
          {result.lessons.length > 0 && <div className="muted small">Карточки попадут в повторение после проверки:</div>}
          <div className="report-actions">
            {result.lessons.map((l) => (
              <button key={l.id} type="button" className="primary" onClick={() => navigate(`/course/${course.id}/lesson/${l.id}/check`)}>
                Проверить «{l.title}» ({l.added} {plural(l.added, 'карточка', 'карточки', 'карточек')})
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="form-actions">
        <button className="primary" type="submit" disabled={busy}>Обработать</button>
      </div>
    </form>
  );
}
