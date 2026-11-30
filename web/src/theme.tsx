// Оформление (Ф-20): светлая/тёмная тема, свой цвет фона или изображение. Выбор хранится в профиле.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { backgroundUrl, loadProfile, saveProfile, type Profile, type Theme } from './api/profile';

const STORAGE_KEY = 'carnet-theme';

/** Тема до входа и до загрузки профиля — из памяти браузера, чтобы экран не мигал. */
export function cachedTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* хранилище недоступно — не страшно */
  }
}

async function applyBackground(p: Pick<Profile, 'bg_color' | 'bg_image_path'>) {
  const root = document.documentElement;
  if (p.bg_color) root.style.setProperty('--bg', p.bg_color);
  else root.style.removeProperty('--bg');
  const url = p.bg_image_path ? await backgroundUrl(p.bg_image_path) : null;
  document.body.style.backgroundImage = url ? `url("${url}")` : '';
  document.body.classList.toggle('has-bg-image', Boolean(url));
}

interface ProfileState {
  profile: Profile | null;
  error: string | null;
  update: (patch: Partial<Profile>) => Promise<void>;
  reload: () => Promise<void>;
}

const ProfileContext = createContext<ProfileState>({
  profile: null,
  error: null,
  update: async () => {},
  reload: async () => {},
});

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const p = await loadProfile();
      setProfile(p);
      applyTheme(p.theme);
      await applyBackground(p);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    reload();
    return () => {
      document.documentElement.style.removeProperty('--bg');
      document.body.style.backgroundImage = '';
      document.body.classList.remove('has-bg-image');
    };
  }, [reload]);

  const update = useCallback(
    async (patch: Partial<Profile>) => {
      if (!profile) return;
      const next = { ...profile, ...patch };
      setProfile(next);
      if (patch.theme) applyTheme(patch.theme);
      if ('bg_color' in patch || 'bg_image_path' in patch) await applyBackground(next);
      await saveProfile(patch);
    },
    [profile],
  );

  return <ProfileContext.Provider value={{ profile, error, update, reload }}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileState {
  return useContext(ProfileContext);
}
