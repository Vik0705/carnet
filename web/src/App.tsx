import { HashRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { isConfigured, supabase } from './lib/supabase';
import CoursePage from './pages/Course';
import Courses from './pages/Courses';
import Login from './pages/Login';
import Placeholder from './pages/Placeholder';

// Граф экранов: Э-1 → Э-2 → Э-3; профиль, настройки и выход — с любого экрана.
// HashRouter: адреса вида /#/course/… работают на GitHub Pages без настройки сервера.

function NavBar() {
  return (
    <header className="nav">
      <Link to="/" className="brand">Carnet</Link>
      <nav>
        <Link to="/profile">Профиль</Link>
        <Link to="/settings">Настройки</Link>
        <button className="link" onClick={() => supabase.auth.signOut()}>Выход</button>
      </nav>
    </header>
  );
}

function Shell() {
  const { session, loading } = useAuth();
  if (loading) return <p className="muted center">Загрузка…</p>;
  if (!session) return <Login />;
  return (
    <>
      <NavBar />
      <Routes>
        <Route path="/" element={<Courses />} />
        <Route path="/course/:id" element={<CoursePage />} />
        <Route path="/review" element={<Placeholder title="Повторение" stage={2} />} />
        <Route path="/profile" element={<Placeholder title="Профиль" stage={2} />} />
        <Route path="/settings" element={<Placeholder title="Настройки" stage={2} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

function NotConfigured() {
  return (
    <main className="auth">
      <h1 className="brand">Carnet</h1>
      <div className="card">
        <h2>Не настроено подключение к базе</h2>
        <p>
          Создайте файл <code>web/.env</code> по образцу <code>web/.env.example</code> и перезапустите <code>npm run dev</code>.
          Подробно — в README.
        </p>
      </div>
    </main>
  );
}

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <AuthProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </AuthProvider>
  );
}
