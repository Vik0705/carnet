import type { ReactNode } from 'react';
import { validateTitle } from '../lib/validation';

/** Подтверждение запрашивается только при удалении (раздел 2 SyRS). */
export function confirmDelete(what: string): boolean {
  return window.confirm(`Удалить ${what}? Это действие нельзя отменить.`);
}

/** Запрос нового названия; null — если пользователь отменил или ввёл некорректное. */
export function askTitle(current: string, max = 100): string | null {
  const value = window.prompt('Новое название', current);
  if (value === null) return null;
  const problem = validateTitle(value, max);
  if (problem) {
    window.alert(problem);
    return null;
  }
  return value.trim();
}

export function Buckets({ bad, mid, good, onPick }: { bad: number; mid: number; good: number; onPick?: (g: 'bad' | 'mid' | 'good') => void }) {
  const items: [('bad' | 'mid' | 'good'), string, number][] = [
    ['bad', 'Плохо', bad],
    ['mid', 'Средне', mid],
    ['good', 'Хорошо', good],
  ];
  return (
    <div className="buckets">
      {items.map(([g, label, n]) => (
        <button key={g} className={`bucket bucket-${g}`} disabled={!onPick || n === 0} onClick={() => onPick?.(g)}>
          <span className="bucket-n">{n}</span>
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

export function Progress({ value, total }: { value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="progress" title={`Выучено ${value} из ${total}`}>
      <div className="progress-bar" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}
