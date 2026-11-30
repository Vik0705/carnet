// Профиль пользователя: настройки повторения и оформления (Э-7), статистика (Э-8).
import { supabase } from '../lib/supabase';
import { DEFAULT_SETTINGS, type Mode, type ReviewSettings } from '../review/scheduler';

export type Theme = 'light' | 'dark';

export interface Profile extends ReviewSettings {
  user_id: string;
  theme: Theme;
  bg_color: string | null;
  bg_image_path: string | null;
}

export const DEFAULT_APPEARANCE = { theme: 'light' as Theme, bg_color: null, bg_image_path: null };

export async function loadProfile(): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('user_id, theme, bg_color, bg_image_path, review_mode, intervals, gap_bad, gap_mid')
    .single();
  if (error) throw new Error(error.message);
  return {
    user_id: data.user_id,
    theme: data.theme,
    bg_color: data.bg_color,
    bg_image_path: data.bg_image_path,
    mode: data.review_mode as Mode,
    intervals: { ...DEFAULT_SETTINGS.intervals, ...(data.intervals ?? {}) },
    gap_bad: data.gap_bad,
    gap_mid: data.gap_mid,
  };
}

export async function saveProfile(p: Partial<Profile>): Promise<void> {
  const row: Record<string, unknown> = {};
  if (p.theme !== undefined) row.theme = p.theme;
  if (p.bg_color !== undefined) row.bg_color = p.bg_color;
  if (p.bg_image_path !== undefined) row.bg_image_path = p.bg_image_path;
  if (p.mode !== undefined) row.review_mode = p.mode;
  if (p.intervals !== undefined) row.intervals = p.intervals;
  if (p.gap_bad !== undefined) row.gap_bad = p.gap_bad;
  if (p.gap_mid !== undefined) row.gap_mid = p.gap_mid;
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('profiles').update(row).eq('user_id', u.user?.id ?? '');
  if (error) throw new Error(error.message);
}

export const BG_MESSAGE = 'Изображение должно быть JPG или PNG и не больше 5 МБ';

export function validateBackground(file: File): string | null {
  const okType = ['image/jpeg', 'image/png'].includes(file.type) || /\.(jpe?g|png)$/i.test(file.name);
  return okType && file.size <= 5 * 1024 * 1024 ? null : BG_MESSAGE;
}

/** Загрузка фона в приватное хранилище: backgrounds/{user_id}/background.{jpg|png}. */
export async function uploadBackground(userId: string, file: File): Promise<string> {
  const ext = /\.png$/i.test(file.name) || file.type === 'image/png' ? 'png' : 'jpg';
  const path = `${userId}/background-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('backgrounds').upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeBackground(path: string): Promise<void> {
  await supabase.storage.from('backgrounds').remove([path]);
}

export async function backgroundUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('backgrounds').createSignedUrl(path, 60 * 60 * 24);
  return data?.signedUrl ?? null;
}

export interface UserStats {
  total: number;
  learned: number;
  in_progress: number;
  bad: number;
  mid: number;
  good: number;
  sessions: number;
  answers: number;
  time_ms: number;
  streak: number;
  learned_by_day: { day: string; n: number }[];
}

export async function loadUserStats(): Promise<UserStats> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { data, error } = await supabase.rpc('user_stats', { p_tz: tz });
  if (error) throw new Error(error.message);
  return data as UserStats;
}
