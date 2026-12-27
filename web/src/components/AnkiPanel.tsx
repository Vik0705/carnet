// Э-3, «Учесть колоду Anki»: слова колоды не будут попадать в новые карточки (Ф-5, StR-3).
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { NoteType } from '../anki/read';
import { collectWords, guessField } from '../anki/read';
import { forgetKnown, knownCount, readDeck, saveKnown } from '../api/anki';
import type { Course } from '../lib/types';
import { plural } from '../pages/Profile';
import { confirmDelete, ErrorLine } from './ui';

export default function AnkiPanel({ course, onClose }: { course: Course; onClose: () => void }) {
  const lang = course.target_lang ?? '';
  const [types, setTypes] = useState<NoteType[] | null>(null);
  const [fieldOf, setFieldOf] = useState<Record<string, number>>({});
  const [known, setKnown] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => knownCount(course.id).then(setKnown).catch((e) => setError(e.message));
  useEffect(() => {
    refresh();
  }, [course.id]);

  const words = useMemo(() => (types ? collectWords(types, fieldOf, lang) : []), [types, fieldOf, lang]);
  const count = (n: number) => `${n} ${plural(n, 'слово', 'слова', 'слов')}`;

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTypes(null);
    run(async () => {
      const t = await readDeck(file);
      setFieldOf(Object.fromEntries(t.map((x) => [x.id, guessField(x, lang)])));
      setTypes(t);
    });
  }

  return (
    <section className="card form">
      <h2>Учесть колоду Anki</h2>
      <p className="muted small">
        Слова из колоды не будут предлагаться в новых уроках и списках: вы их уже учите. В Anki колоду сохраняют так: «Экспорт» → «Пакет колоды (.apkg)».
      </p>
      <div className="file-row">
        <label className="file-btn">
          {busy && !types ? 'Читаю колоду…' : 'Выбрать файл .apkg'}
          <input type="file" accept=".apkg" hidden disabled={busy} onChange={pick} />
        </label>
        {known !== null && known > 0 && (
          <>
            <span className="muted small">Уже учтено: {count(known)}</span>
            <button
              type="button"
              className="ghost danger"
              disabled={busy}
              onClick={() => confirmDelete('список учтённых слов Anki') && run(async () => { await forgetKnown(course.id); await refresh(); })}
            >
              Забыть
            </button>
          </>
        )}
      </div>

      {types?.map((t) => (
        <label key={t.id}>
          Где в заметках «{t.name}» ({t.notes.length}) слово изучаемого языка?
          <select value={fieldOf[t.id] ?? -1} onChange={(e) => setFieldOf({ ...fieldOf, [t.id]: Number(e.target.value) })}>
            <option value={-1}>— не учитывать —</option>
            {t.fields.map((f, i) => (
              <option key={i} value={i}>{f}: {t.notes.slice(0, 3).map((n) => (n[i] ?? '').slice(0, 25) || '—').join(', ')}</option>
            ))}
          </select>
        </label>
      ))}
      {types && (
        <p className="muted small">
          {words.length ? `Найдено: ${words.slice(0, 8).join(', ')}${words.length > 8 ? '…' : ''}` : 'Слов изучаемого языка не найдено — выберите другое поле.'}
        </p>
      )}
      <ErrorLine>{error}</ErrorLine>
      {info && <p className="info">{info}</p>}
      <div className="form-actions">
        <button type="button" onClick={onClose}>Закрыть</button>
        {types && (
          <button
            type="button"
            className="primary"
            disabled={busy || words.length === 0}
            onClick={() => run(async () => { await saveKnown(course.id, words); setInfo(`Учтено: ${count(words.length)}`); setTypes(null); await refresh(); })}
          >
            Учесть {count(words.length)}
          </button>
        )}
      </div>
    </section>
  );
}
