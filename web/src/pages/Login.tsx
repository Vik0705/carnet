// Э-1. Вход и регистрация (Ф-1).
import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { authErrorMessage, validateEmail, validatePassword, validateRegistration } from '../lib/validation';

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setInfo(null);
    const problem =
      mode === 'register' ? validateRegistration(email, password, repeat) : validateEmail(email) ?? validatePassword(password);
    setError(problem);
    if (problem) return;

    setBusy(true);
    const creds = { email: email.trim(), password };
    const { data, error: err } =
      mode === 'login' ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
    setBusy(false);

    if (err) {
      setError(authErrorMessage(mode, err.message));
      return;
    }
    // Если адрес уже занят, Supabase возвращает пользователя без «identities».
    if (mode === 'register' && data.user && data.user.identities?.length === 0) {
      setError(authErrorMessage('register', 'already registered'));
      return;
    }
    if (mode === 'register' && !data.session) {
      setInfo('Проверьте почту: Supabase отправил письмо для подтверждения адреса.');
    }
    // При успешном входе AuthProvider сам переключит на список курсов.
  }

  function switchMode() {
    setMode(mode === 'login' ? 'register' : 'login');
    setError(null);
    setInfo(null);
  }

  return (
    <main className="auth">
      <h1 className="brand">Carnet</h1>
      <p className="muted">Учебные карточки с интервальным повторением</p>
      <form className="card form" onSubmit={submit} noValidate>
        <h2>{mode === 'login' ? 'Вход' : 'Регистрация'}</h2>
        <label>
          Электронная почта
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Пароль
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {mode === 'register' && (
          <label>
            Повтор пароля
            <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {info && <p className="info">{info}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>
        <button type="button" className="link" onClick={switchMode}>
          {mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
        </button>
      </form>
    </main>
  );
}
