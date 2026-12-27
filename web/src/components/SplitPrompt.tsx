// Подсказка на Э-4: запрос для ИИ, который делит пособие на файлы по урокам.
import { useState } from 'react';
import { SPLIT_PROMPT } from '../lib/splitPrompt';

export default function SplitPrompt() {
  const [note, setNote] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(SPLIT_PROMPT);
      setNote('Скопировано');
    } catch {
      setNote('Браузер не дал скопировать: выделите текст ниже вручную');
    }
  }

  return (
    <details className="limits">
      <summary>Как разбить целое пособие на уроки с помощью ИИ</summary>
      <p>Скопируйте запрос, отправьте его любому ИИ вместе с текстом пособия и загрузите полученные файлы сюда по одному, по порядку. Перед загрузкой сверьте пару мест с пособием: ИИ может незаметно изменить текст.</p>
      <div className="file-row prompt-copy">
        <button type="button" onClick={copy}>Скопировать запрос</button>
        <span className="hint" role="status">{note}</span>
      </div>
      <pre className="prompt-text" tabIndex={0}>{SPLIT_PROMPT}</pre>
    </details>
  );
}
