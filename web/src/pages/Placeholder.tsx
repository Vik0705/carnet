import { Link } from 'react-router-dom';

/** Экраны, которые появятся на следующих этапах. */
export default function Placeholder({ title, stage }: { title: string; stage: number }) {
  return (
    <main className="page">
      <Link to="/" className="back">← Курсы</Link>
      <h1>{title}</h1>
      <div className="empty">
        <p>Этот экран появится на этапе {stage} разработки.</p>
      </div>
    </main>
  );
}
