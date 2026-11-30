// Э-8. Профиль: сводка, плашки по всем курсам, график «выучено по дням» (Ф-18).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadUserStats, type UserStats } from '../api/profile';
import { Buckets, ErrorLine } from '../components/ui';
import { formatDuration } from './Review';

export default function Profile() {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    loadUserStats()
      .then(setStats)
      .catch((e) =>
        setError(
          /user_stats/.test(e.message)
            ? 'Статистика недоступна: выполните в Supabase файл supabase/migrations/002_stats.sql'
            : e.message,
        ),
      );
  }, []);

  return (
    <main className="page">
      <div className="page-head">
        <h1>Профиль</h1>
        <button onClick={() => navigate('/settings')}>⚙ Настройки</button>
      </div>
      <ErrorLine>{error}</ErrorLine>
      {!stats && !error && <p className="muted">Загрузка…</p>}
      {stats && (
        <>
          <div className="tiles">
            <Tile n={stats.total} label="слов всего" />
            <Tile n={stats.learned} label="выучено" />
            <Tile n={stats.in_progress} label="в процессе" />
            <Tile n={stats.sessions} label={plural(stats.sessions, 'занятие', 'занятия', 'занятий')} />
            <Tile n={formatDuration(stats.time_ms)} label="время повторения" />
            <Tile n={stats.streak} label={`${plural(stats.streak, 'день', 'дня', 'дней')} подряд`} />
          </div>

          <h2 className="section-title">Плашки по всем курсам</h2>
          <Buckets bad={stats.bad} mid={stats.mid} good={stats.good} onPick={(g) => navigate(`/review?bucket=${g}`)} />

          <h2 className="section-title">Выучено по дням</h2>
          <div className="card">
            <LearnedChart data={stats.learned_by_day ?? []} />
          </div>
        </>
      )}
    </main>
  );
}

function Tile({ n, label }: { n: number | string; label: string }) {
  return (
    <div className="tile card">
      <div className="tile-n">{n}</div>
      <div className="muted small">{label}</div>
    </div>
  );
}

function LearnedChart({ data }: { data: { day: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const total = data.reduce((s, d) => s + d.n, 0);
  const W = 600;
  const H = 140;
  const bw = data.length ? W / data.length : W;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={`Выучено за 30 дней: ${total}`}>
        <line x1="0" y1={H} x2={W} y2={H} className="chart-axis" />
        {data.map((d, i) => {
          const h = (d.n / max) * (H - 14);
          return (
            <g key={d.day}>
              <title>{`${formatDay(d.day)}: ${d.n}`}</title>
              <rect x={i * bw + 2} y={H - h} width={Math.max(bw - 4, 1)} height={Math.max(h, d.n ? 2 : 0)} rx="2" className="chart-bar" />
              {d.n > 0 && (
                <text x={i * bw + bw / 2} y={H - h - 3} textAnchor="middle" className="chart-label">{d.n}</text>
              )}
            </g>
          );
        })}
        {data.length > 0 &&
          [0, Math.floor(data.length / 2), data.length - 1].map((i) => (
            <text key={i} x={i * bw + bw / 2} y={H + 16} textAnchor="middle" className="chart-label">
              {formatDay(data[i].day)}
            </text>
          ))}
      </svg>
      <p className="muted small">За 30 дней выучено: {total}. Слово считается выученным после оценки «Хорошо» на 5-й ступени.</p>
    </div>
  );
}

function formatDay(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${Number(d)}.${m}`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
