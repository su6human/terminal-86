import { Shell, line } from './commands.js';
import { History } from './history.js';
import { Quest } from './quest.js';
import { Terminal } from './terminal.js';

// localStorage может быть недоступен (приватный режим, запрет cookies) — тогда работаем без сохранения.
function safeStorage() {
  try {
    const s = window.localStorage;
    const probe = '__t86_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

const storage = safeStorage();
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const THEMES = ['green', 'amber', 'ice'];

function applyTheme(name) {
  if (!THEMES.includes(name)) return;
  THEMES.forEach((t) => document.body.classList.toggle(`theme-${t}`, t === name));
  try {
    storage?.setItem('t86.theme', name);
  } catch {
    /* не страшно */
  }
}
applyTheme(storage?.getItem('t86.theme') ?? 'green');

const history = new History(storage);
const quest = new Quest(storage);
const shell = new Shell({ storage, history, quest });

const term = new Terminal({
  shell,
  output: document.getElementById('output'),
  input: document.getElementById('input'),
  prompt: document.getElementById('prompt'),
  inputLine: document.getElementById('input-line'),
  screen: document.getElementById('screen'),
  matrix: document.getElementById('matrix'),
  reducedMotion,
  onTheme: applyTheme,
});

// ---------- загрузка ----------

const BANNER = String.raw`
                    /\
               /\  /  \        /\
          /\  /  \/    \  /\  /  \       Т Я Н Ь - Ш А Н Ь - 8 6
         /  \/   /      \/  \/    \      радиообсерватория «Пик» · 3400 м
    ____/   /   /        \   \     \___  ночная смена`;

function welcome() {
  const done = quest.progress().filter((s) => s.done).length;
  const narrow = window.innerWidth < 640;
  const banner = narrow
    ? [String.raw`   /\  /\    Т Я Н Ь - Ш А Н Ь - 8 6`, String.raw`  /  \/  \   обсерватория «Пик» · 3400 м`, String.raw` /   /    \  ночная смена`]
    : BANNER.split('\n').slice(1);
  const lines = [...banner.map((t) => line(t, 'accent')), line('')];
  if (done === 0) {
    lines.push(line('Оператор Асан пропал. Радиотелескоп поймал странный сигнал.'));
    lines.push({
      parts: [
        { text: 'Введите ' },
        { text: 'cat readme.txt', cls: 'accent' },
        { text: ', чтобы начать, или ' },
        { text: 'help', cls: 'accent' },
        { text: ' — список команд.' },
      ],
    });
  } else {
    lines.push(line(`С возвращением, оператор. Прогресс расследования: ${done}/7.`));
    lines.push({ parts: [{ text: 'Подсказка: ' }, { text: 'hint', cls: 'accent' }, { text: '   Прогресс: ' }, { text: 'quest', cls: 'accent' }] });
  }
  lines.push(line(''));
  return lines;
}

async function boot() {
  let firstTime = true;
  try {
    firstTime = !sessionStorage.getItem('t86.booted');
    sessionStorage.setItem('t86.booted', '1');
  } catch {
    /* sessionStorage недоступен — просто показываем загрузку */
  }

  term.setBusy(true);
  if (firstTime && !reducedMotion) {
    const skip = () => (term.skip = true);
    window.addEventListener('keydown', skip, { once: true });
    window.addEventListener('pointerdown', skip, { once: true });

    await term.animate(
      [
        line('ТЯНЬ-ШАНЬ-86 BIOS v1.986   (c) НИИ «Пик», 1986', 'accent'),
        line('Процессор К1810ВМ86 ............ OK'),
      ],
      260,
    );
    // счётчик памяти
    const mem = document.createElement('div');
    mem.className = 'line';
    document.getElementById('output').appendChild(mem);
    for (let kb = 0; kb <= 64; kb += 4) {
      mem.textContent = `Проверка ОЗУ: ${String(kb).padStart(2)} КБ`;
      if (!term.skip) await new Promise((r) => setTimeout(r, 45));
    }
    mem.textContent = 'Проверка ОЗУ: 64 КБ ................ OK';
    await term.animate(
      [
        line('Виртуальная ФС в памяти ........... OK'),
        line('Антенна РТ-12 ..................... ОБЛЕДЕНЕНИЕ (некритично)', 'dim'),
        line('Связь с оператором ................ НЕТ ОТВЕТА', 'err'),
        line(''),
        line('Загрузка ОС «Пик» [██████████████████] 100%'),
      ],
      300,
    );
    if (!term.skip) await new Promise((r) => setTimeout(r, 500));
    window.removeEventListener('keydown', skip);
    window.removeEventListener('pointerdown', skip);
    term.clear();
  }
  term.print(welcome());
  term.setBusy(false);
}

boot();
