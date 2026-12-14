import { HashRouter, Link, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { isConfigured, supabase } from './lib/supabase';
import CoursePage from './pages/Course';
import Check from './pages/Check';
import Courses from './pages/Courses';
import Login from './pages/Login';
import Profile from './pages/Profile';
import Review from './pages/Review';
import Settings from './pages/Settings';
import Upload from './pages/Upload';
import { applyTheme, cachedTheme, ProfileProvider, useProfile } from './theme';

// Граф экранов: Э-1 → Э-2 → Э-3; профиль, настройки и выход — с любого экрана.
// HashRouter: адреса вида /#/course/… работают на GitHub Pages без настройки сервера.

function ThemeToggle() {
  const { profile, update } = useProfile();
  const dark = (profile?.theme ?? cachedTheme()) === 'dark';
  return (
    <button
      className="ghost theme-toggle"
      title={dark ? 'Светлая тема' : 'Тёмная тема'}
      aria-label={dark ? 'Включить светлую тему' : 'Включить тёмную тему'}
      onClick={() => update({ theme: dark ? 'light' : 'dark' })}
    >
      {dark ? '☀' : '☾'}
    </button>
  );
}

function NavBar() {
  return (
    <header className="nav">
      <Link to="/" className="brand">Carnet</Link>
      <nav>
        <NavLink to="/profile">Профиль</NavLink>
        <NavLink to="/settings">Настройки</NavLink>
        <ThemeToggle />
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
    <ProfileProvider key={session.user.id}>
      <NavBar />
      <Routes>
        <Route path="/" element={<Courses />} />
        <Route path="/course/:id" element={<CoursePage />} />
        <Route path="/course/:id/upload" element={<Upload />} />
        <Route path="/course/:id/lesson/:lessonId/check" element={<Check />} />
        <Route path="/review" element={<Review />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ProfileProvider>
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

applyTheme(cachedTheme());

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
