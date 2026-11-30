// Правила ввода из раздела 5 SyRS. Сообщения — дословно оттуда.

export const MSG = {
  email: 'Введите корректный адрес',
  emailTaken: 'Такой адрес уже зарегистрирован',
  passwordShort: 'Не менее 8 символов',
  passwordMismatch: 'Пароли не совпадают',
  badLogin: 'Неверный адрес или пароль',
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | null {
  return EMAIL_RE.test(email.trim()) ? null : MSG.email;
}

export function validatePassword(password: string): string | null {
  return password.length >= 8 ? null : MSG.passwordShort;
}

export function validateRegistration(email: string, password: string, repeat: string): string | null {
  return validateEmail(email) ?? validatePassword(password) ?? (password === repeat ? null : MSG.passwordMismatch);
}

/** Перевод ошибки Supabase Auth в сообщение из SyRS (без уточнений при входе). */
export function authErrorMessage(mode: 'login' | 'register', raw: string): string {
  const m = raw.toLowerCase();
  if (mode === 'register' && (m.includes('already') || m.includes('registered') || m.includes('exists'))) {
    return MSG.emailTaken;
  }
  if (mode === 'register' && m.includes('password')) return MSG.passwordShort;
  if (mode === 'register' && m.includes('email') && (m.includes('invalid') || m.includes('valid'))) return MSG.email;
  // При регистрации непредвиденную ошибку показываем как есть — иначе её причину не найти.
  if (mode === 'register') return `Не удалось зарегистрироваться: ${raw}`;
  return MSG.badLogin;
}

/** Название курса, урока: не пустое и не длиннее max. */
export function validateTitle(title: string, max = 100): string | null {
  const t = title.trim();
  if (!t) return 'Введите название';
  if (t.length > max) return `Не длиннее ${max} символов`;
  return null;
}
