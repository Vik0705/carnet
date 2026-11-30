// Э-7. Настройки: режим и интервалы повторения (Ф-12), оформление (Ф-20).
import { useEffect, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { removeBackground, uploadBackground, validateBackground, type Theme } from '../api/profile';
import { ErrorLine } from '../components/ui';
import { DEFAULT_SETTINGS, MODE_LABELS, validateGap, validateIntervals, type Mode } from '../review/scheduler';
import { useProfile } from '../theme';

type Draft = {
  mode: Mode;
  daily: string[];
  few_days: string[];
  gap_bad: string;
  gap_mid: string;
  theme: Theme;
  customColor: boolean;
  bg_color: string;
};

const toStr = (a: number[]) => a.map(String);

export default function Settings() {
  const { profile, update } = useProfile();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);

  useEffect(() => {
    if (profile && !draft) {
      setDraft({
        mode: profile.mode,
        daily: toStr(profile.intervals.daily),
        few_days: toStr(profile.intervals.few_days),
        gap_bad: String(profile.gap_bad),
        gap_mid: String(profile.gap_mid),
        theme: profile.theme,
        customColor: Boolean(profile.bg_color),
        bg_color: profile.bg_color ?? '#f6f7f9',
      });
    }
  }, [profile, draft]);

  if (!profile || !draft) return <main className="page"><p className="muted">Загрузка…</p></main>;

  const set = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    setSaved(false);
  };
  const intervalKey: 'daily' | 'few_days' = draft.mode === 'few_days' ? 'few_days' : 'daily';

  async function save() {
    if (!draft) return;
    const daily = draft.daily.map(Number);
    const few = draft.few_days.map(Number);
    const gapBad = Number(draft.gap_bad);
    const gapMid = Number(draft.gap_mid);
    const errs = {
      daily: validateIntervals(daily),
      few_days: validateIntervals(few),
      gap_bad: validateGap(gapBad),
      gap_mid: validateGap(gapMid),
    };
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    try {
      await update({
        mode: draft.mode,
        intervals: { daily, few_days: few },
        gap_bad: gapBad,
        gap_mid: gapMid,
        theme: draft.theme,
        bg_color: draft.customColor ? draft.bg_color : null,
      });
      setSaved(true);
    } catch (e) {
      setErrors({ save: (e as Error).message });
    }
    setBusy(false);
  }

  function resetDefaults() {
    if (!draft) return;
    setDraft({
      ...draft,
      mode: DEFAULT_SETTINGS.mode,
      daily: toStr(DEFAULT_SETTINGS.intervals.daily),
      few_days: toStr(DEFAULT_SETTINGS.intervals.few_days),
      gap_bad: String(DEFAULT_SETTINGS.gap_bad),
      gap_mid: String(DEFAULT_SETTINGS.gap_mid),
      theme: 'light',
      customColor: false,
    });
    setErrors({});
    setSaved(false);
  }

  async function onImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;
    const problem = validateBackground(file);
    setBgError(problem);
    if (problem) return;
    try {
      const old = profile.bg_image_path;
      const path = await uploadBackground(profile.user_id, file);
      await update({ bg_image_path: path });
      if (old) await removeBackground(old);
    } catch (err) {
      setBgError((err as Error).message);
    }
  }

  async function clearImage() {
    if (!profile?.bg_image_path) return;
    const old = profile.bg_image_path;
    await update({ bg_image_path: null });
    await removeBackground(old);
  }

  return (
    <main className="page">
      <button className="link back" onClick={() => navigate(-1)}>← Назад</button>
      <h1>Настройки</h1>

      <section className="card form">
        <h2>Повторение</h2>
        <fieldset className="radio-group">
          <legend>Режим</legend>
          {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
            <label key={m}>
              <input type="radio" checked={draft.mode === m} onChange={() => set({ mode: m })} /> {MODE_LABELS[m]}
            </label>
          ))}
        </fieldset>
        <p className="muted small">
          {draft.mode === 'daily' && 'Повторять каждый день понемногу.'}
          {draft.mode === 'few_days' && 'Повторять раз в несколько дней: интервалы вдвое длиннее.'}
          {draft.mode === 'one_go' &&
            'Пройти всё за один заход: «плохо» и «средне» возвращаются в ту же сессию. Между заходами — интервалы режима «Ежедневно».'}
        </p>

        <div>
          <div className="label">
            Интервалы по ступеням, дней{draft.mode === 'one_go' ? ' (как в режиме «Ежедневно»)' : ''}
          </div>
          <div className="stages">
            {draft[intervalKey].map((v, i) => (
              <label key={i} className="stage-input">
                <span>{i + 1}</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={v}
                  onChange={(e) => {
                    const arr = [...draft[intervalKey]];
                    arr[i] = e.target.value;
                    set({ [intervalKey]: arr } as Partial<Draft>);
                  }}
                />
              </label>
            ))}
          </div>
          <p className="hint">Целые числа от 1 до 365 дней; каждая ступень не меньше предыдущей.</p>
          <ErrorLine>{errors[intervalKey]}</ErrorLine>
        </div>

        <div className="two-cols">
          <label>
            «Плохо» — повтор через, карточек
            <input type="number" min={1} max={500} value={draft.gap_bad} onChange={(e) => set({ gap_bad: e.target.value })} />
            <span className="hint">От 1 до 500</span>
            <ErrorLine>{errors.gap_bad}</ErrorLine>
          </label>
          <label>
            «Средне» — повтор через, карточек
            <input
              type="number"
              min={1}
              max={500}
              value={draft.gap_mid}
              disabled={draft.mode !== 'one_go'}
              title={draft.mode !== 'one_go' ? 'В этом режиме «средне» показывается по интервалу ступени' : ''}
              onChange={(e) => set({ gap_mid: e.target.value })}
            />
            <span className="hint">{draft.mode === 'one_go' ? 'От 1 до 500' : 'Используется только в режиме «За один заход»'}</span>
            <ErrorLine>{errors.gap_mid}</ErrorLine>
          </label>
        </div>
        <details className="limits">
          <summary>Как работают оценки и ограничения</summary>
          <ul>
            <li><b>Хорошо</b> — карточка переходит на следующую ступень, интервал увеличивается. «Хорошо» на 5-й ступени — слово выучено.</li>
            <li><b>Средне</b> — карточка остаётся на своей ступени и показывается через её интервал.</li>
            <li><b>Плохо</b> — карточка возвращается на 1-ю ступень и снова появляется в этой же сессии.</li>
            <li>Интервалы — целые числа от 1 до 365 дней, каждая ступень не меньше предыдущей.</li>
            <li>Промежутки «плохо» и «средне» — от 1 до 500 карточек. Если в очереди меньше карточек, слово встаёт в конец.</li>
            <li>За одну сессию загружается до 1000 карточек.</li>
            <li>Фон — JPG или PNG не больше 5 МБ.</li>
          </ul>
        </details>
      </section>

      <section className="card form">
        <h2>Оформление</h2>
        <fieldset className="radio-group">
          <legend>Тема</legend>
          <label><input type="radio" checked={draft.theme === 'light'} onChange={() => set({ theme: 'light' })} /> Светлая</label>
          <label><input type="radio" checked={draft.theme === 'dark'} onChange={() => set({ theme: 'dark' })} /> Тёмная</label>
        </fieldset>
        <div className="color-row">
          <label className="check">
            <input type="checkbox" checked={draft.customColor} onChange={(e) => set({ customColor: e.target.checked })} />
            Свой цвет фона
          </label>
          {draft.customColor && (
            <input type="color" value={draft.bg_color} onChange={(e) => set({ bg_color: e.target.value })} />
          )}
        </div>
        <div className="color-row">
          <span className="label">Изображение фона</span>
          <label className="file-btn">
            {profile.bg_image_path ? 'Заменить' : 'Выбрать JPG или PNG'}
            <input type="file" accept="image/jpeg,image/png" onChange={onImage} hidden />
          </label>
          {profile.bg_image_path && <button className="ghost danger" onClick={clearImage}>Убрать</button>}
          <span className="hint">JPG или PNG, не больше 5 МБ</span>
        </div>
        <ErrorLine>{bgError}</ErrorLine>
        <p className="muted small">Изображение сохраняется сразу. Тема и цвет — по кнопке «Сохранить».</p>
      </section>

      <ErrorLine>{errors.save}</ErrorLine>
      <div className="form-actions">
        {saved && <span className="info">Сохранено</span>}
        <button onClick={resetDefaults}>Вернуть по умолчанию</button>
        <button className="primary" onClick={save} disabled={busy}>Сохранить</button>
      </div>
    </main>
  );
}
