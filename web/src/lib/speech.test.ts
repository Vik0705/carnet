import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', async () => (await import('../test/fakeSupabase')).module());
import { canSpeak, playOrSpeak, speak } from './speech';

function browser(voices: { lang: string }[]) {
  const said: any[] = [];
  const speechSynthesis = { getVoices: () => voices, cancel: vi.fn(), speak: (u: any) => said.push(u) };
  vi.stubGlobal('window', { speechSynthesis, alert: vi.fn() });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  return { said, alert: () => (window.alert as any).mock.calls.length };
}
afterEach(() => vi.unstubAllGlobals());

describe('произношение (Ф-9)', () => {
  it('без синтеза речи в браузере ничего не происходит', () => {
    expect(canSpeak()).toBe(false);
    expect(speak('gare', 'fr')).toBe(false);
  });

  it('читает голосом языка курса', () => {
    const b = browser([{ lang: 'en-US' }, { lang: 'fr_FR' }]);
    expect(speak('la gare', 'fr')).toBe(true);
    expect(b.said[0]).toMatchObject({ text: 'la gare', lang: 'fr-FR', voice: { lang: 'fr_FR' } });
  });

  it('чужим голосом не читает, предупреждает один раз', () => {
    const b = browser([{ lang: 'en-US' }]);
    expect(speak('Bahnhof', 'de')).toBe(false);
    expect(speak('Zug', 'de')).toBe(false);
    expect(b.alert()).toBe(1);
  });

  it('mp3 важнее синтеза; если файла нет или он не играет — синтез', async () => {
    const b = browser([{ lang: 'fr-FR' }]);
    const play = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('формат'));
    vi.stubGlobal('Audio', class { play = play; });
    await playOrSpeak('w.mp3', 'gare', 'fr');
    expect(b.said).toHaveLength(0);
    await playOrSpeak('w.mp3', 'gare', 'fr');
    await playOrSpeak('missing', 'quai', 'fr');
    await playOrSpeak(null, 'train', 'fr');
    expect(b.said.map((u) => u.text)).toEqual(['gare', 'quai', 'train']);
  });
});
