// Команды терминала. Каждая возвращает строки ТЕКСТА — никакого HTML.
// Shell связывает парсер, ФС, историю и квест и ничего не знает о DOM.

import { parse, ParseError } from './parser.js';
import { Vfs, VfsError } from './vfs.js';
import { decrypt } from './cipher.js';
import { createSeed, HOME, SEED_VERSION, UNLOCK_CODE, SIGNAL_PLAIN } from './fs-seed.js';

// ---------- вывод ----------
// Line = { text, cls? } | { parts: [{ text, cls? }] }
export const line = (text = '', cls) => ({ text: String(text), cls });
export const textLines = (text, cls) => String(text).split('\n').map((t) => line(t, cls));
export const lineText = (l) => (l.parts ? l.parts.map((p) => p.text).join('') : l.text);

class CommandError extends Error {}
const fail = (msg) => {
  throw new CommandError(msg);
};

const THEMES = ['green', 'amber', 'ice'];

function splitFlags(args, allowed, cmd) {
  const flags = new Set();
  const rest = [];
  let onlyArgs = false;
  for (const a of args) {
    if (!onlyArgs && a === '--') {
      onlyArgs = true;
    } else if (!onlyArgs && a.length > 1 && a.startsWith('-')) {
      for (const f of a.slice(1)) {
        if (!allowed.includes(f)) fail(`${cmd}: неизвестный флаг -${f}`);
        flags.add(f);
      }
    } else {
      rest.push(a);
    }
  }
  return { flags, rest };
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// ---------- команды ----------
// group: для help; hidden: не показывать в help (пасхалки)

export const COMMANDS = {
  help: {
    group: 'Терминал',
    usage: 'help [команда]',
    desc: 'список команд или справка по одной',
    run({ args }) {
      if (args[0]) {
        const c = COMMANDS[args[0]];
        if (!c || c.hidden) fail(`help: нет справки по «${args[0]}»`);
        return [line(`${c.usage}`, 'accent'), line(`  ${c.desc}`)];
      }
      const groups = {};
      for (const [name, c] of Object.entries(COMMANDS)) {
        if (c.hidden) continue;
        (groups[c.group] ??= []).push(name);
      }
      const out = [line('ТЯНЬ-ШАНЬ-86 — доступные команды', 'accent'), line('')];
      for (const [g, names] of Object.entries(groups)) out.push(line(`  ${g.padEnd(10)} ${names.join('  ')}`));
      out.push(line(''));
      out.push(line('  help <команда> — подробнее.  ↑/↓ — история,  Tab — дополнение,  Ctrl+L — очистить.'));
      out.push(line('  Говорят, в системе есть и секретные команды…', 'dim'));
      return out;
    },
  },

  ls: {
    group: 'Файлы',
    usage: 'ls [-a] [-l] [путь…]',
    desc: 'содержимое каталога; -a — со скрытыми файлами, -l — подробно',
    run({ args, sh }) {
      const { flags, rest } = splitFlags(args, ['a', 'l'], 'ls');
      const paths = rest.length ? rest : ['.'];
      const out = [];
      paths.forEach((p, i) => {
        let entries;
        try {
          entries = sh.vfs.list(p, { all: flags.has('a') });
        } catch (e) {
          if (!(e instanceof VfsError)) throw e;
          out.push(line(`ls: ${p}: ${e.message}`, 'err'));
          return;
        }
        if (paths.length > 1) {
          if (i > 0) out.push(line(''));
          out.push(line(`${p}:`, 'accent'));
        }
        if (flags.has('l')) {
          for (const e of entries) {
            const size = e.type === 'file' ? String(e.node.content.length) : '-';
            const lock = e.node.locked ? '  [закрыто]' : '';
            out.push({
              parts: [
                { text: `${e.type === 'dir' ? 'd' : '-'}  ${size.padStart(6)}  ` },
                { text: e.type === 'dir' ? `${e.name}/` : e.name, cls: e.type === 'dir' ? 'dir' : undefined },
                { text: lock, cls: 'dim' },
              ],
            });
          }
        } else if (entries.length) {
          const parts = [];
          entries.forEach((e, idx) => {
            if (idx) parts.push({ text: '  ' });
            parts.push({
              text: e.type === 'dir' ? `${e.name}/` : e.name,
              cls: e.node.locked ? 'locked' : e.type === 'dir' ? 'dir' : e.name.startsWith('.') ? 'dim' : undefined,
            });
          });
          out.push({ parts });
        }
      });
      return out;
    },
  },

  cd: {
    group: 'Файлы',
    usage: 'cd [путь | ~ | - | ..]',
    desc: 'сменить каталог; без аргументов — домой, «-» — в предыдущий',
    run({ args, sh }) {
      if (args.length > 1) fail('cd: слишком много аргументов');
      try {
        sh.vfs.cd(args[0]);
      } catch (e) {
        if (!(e instanceof VfsError)) throw e;
        const out = [line(`cd: ${args[0]}: ${e.message}`, 'err')];
        if (e.message === 'доступ запрещён') out.push(line('Каталог закрыт кодом. Команда: unlock <код>', 'dim'));
        return out;
      }
      return [];
    },
  },

  pwd: {
    group: 'Файлы',
    usage: 'pwd',
    desc: 'показать текущий каталог',
    run: ({ sh }) => [line(sh.vfs.cwd)],
  },

  cat: {
    group: 'Файлы',
    usage: 'cat файл…',
    desc: 'вывести содержимое файлов',
    run({ args, sh }) {
      if (!args.length) fail('cat: укажите файл, например: cat readme.txt');
      const out = [];
      for (const p of args) {
        try {
          const content = sh.vfs.read(p);
          const text = content.endsWith('\n') ? content.slice(0, -1) : content;
          if (text !== '' || content !== '') out.push(...textLines(text));
          if (sh.quest.onRead(sh.vfs.resolve(p))) out.push(line('✓ запись в журнал расследования добавлена  (quest — прогресс)', 'ok'));
        } catch (e) {
          if (!(e instanceof VfsError)) throw e;
          out.push(line(`cat: ${p}: ${e.message}`, 'err'));
        }
      }
      return out;
    },
  },

  mkdir: {
    group: 'Файлы',
    usage: 'mkdir [-p] каталог…',
    desc: 'создать каталог; -p — со всеми родителями',
    run({ args, sh }) {
      const { flags, rest } = splitFlags(args, ['p'], 'mkdir');
      if (!rest.length) fail('mkdir: укажите имя каталога');
      const out = [];
      for (const p of rest) {
        try {
          sh.vfs.mkdir(p, { parents: flags.has('p') });
        } catch (e) {
          if (!(e instanceof VfsError)) throw e;
          out.push(line(`mkdir: ${p}: ${e.message}`, 'err'));
        }
      }
      return out;
    },
  },

  touch: {
    group: 'Файлы',
    usage: 'touch файл…',
    desc: 'создать пустой файл',
    run({ args, sh }) {
      if (!args.length) fail('touch: укажите имя файла');
      const out = [];
      for (const p of args) {
        try {
          sh.vfs.touch(p);
        } catch (e) {
          if (!(e instanceof VfsError)) throw e;
          out.push(line(`touch: ${p}: ${e.message}`, 'err'));
        }
      }
      return out;
    },
  },

  rm: {
    group: 'Файлы',
    usage: 'rm [-r] [-f] путь…',
    desc: 'удалить файл; -r — каталог целиком',
    run({ args, sh }) {
      const { flags, rest } = splitFlags(args, ['r', 'f', 'R'], 'rm');
      const recursive = flags.has('r') || flags.has('R');
      if (!rest.length) fail('rm: укажите, что удалить');
      if (recursive && rest.some((p) => sh.vfs.resolve(p) === '/')) {
        return [
          line('rm: ну уж нет.', 'err'),
          line('Эта ЭВМ стоила как три «Волги». Директор вас найдёт даже на перевале.', 'dim'),
        ];
      }
      const out = [];
      for (const p of rest) {
        try {
          sh.vfs.rm(p, { recursive });
        } catch (e) {
          if (!(e instanceof VfsError)) throw e;
          if (!(flags.has('f') && e.message.startsWith('нет такого'))) out.push(line(`rm: ${p}: ${e.message}`, 'err'));
        }
      }
      return out;
    },
  },

  tree: {
    group: 'Файлы',
    usage: 'tree [-a] [путь]',
    desc: 'дерево каталогов',
    run({ args, sh }) {
      const { flags, rest } = splitFlags(args, ['a'], 'tree');
      const start = rest[0] ?? '.';
      let root;
      try {
        root = sh.vfs.get(start);
      } catch (e) {
        if (!(e instanceof VfsError)) throw e;
        fail(`tree: ${start}: ${e.message}`);
      }
      if (!root) fail(`tree: ${start}: нет такого файла или каталога`);
      const out = [line(sh.vfs.resolve(start), 'dir')];
      let dirs = 0;
      let files = 0;
      const walk = (node, prefix) => {
        if (node.locked) return;
        const names = Object.keys(node.children)
          .filter((n) => flags.has('a') || !n.startsWith('.'))
          .sort((a, b) => a.localeCompare(b));
        names.forEach((name, i) => {
          const child = node.children[name];
          const last = i === names.length - 1;
          const isDir = child.type === 'dir';
          out.push({
            parts: [
              { text: prefix + (last ? '└── ' : '├── ') },
              { text: isDir ? `${name}/` : name, cls: child.locked ? 'locked' : isDir ? 'dir' : undefined },
              { text: child.locked ? '  [закрыто]' : '', cls: 'dim' },
            ],
          });
          if (isDir) {
            dirs++;
            walk(child, prefix + (last ? '    ' : '│   '));
          } else {
            files++;
          }
        });
      };
      if (root.type === 'dir') walk(root, '');
      out.push(line(''), line(`${dirs} каталогов, ${files} файлов`, 'dim'));
      return out;
    },
  },

  echo: {
    group: 'Файлы',
    usage: 'echo текст… [> файл | >> файл]',
    desc: 'напечатать текст; с > или >> — записать в файл',
    run: ({ args }) => [line(args.join(' '))],
  },

  history: {
    group: 'Терминал',
    usage: 'history [-c]',
    desc: 'история команд; -c — очистить',
    run({ args, sh }) {
      if (args[0] === '-c') {
        sh.history.clear();
        return [line('История очищена.', 'dim')];
      }
      const width = String(sh.history.entries.length).length;
      return sh.history.entries.map((c, i) => line(`  ${String(i + 1).padStart(width)}  ${c}`));
    },
  },

  clear: {
    group: 'Терминал',
    usage: 'clear',
    desc: 'очистить экран (или Ctrl+L)',
    run: () => ({ lines: [], effect: 'clear' }),
  },

  theme: {
    group: 'Терминал',
    usage: 'theme [green | amber | ice]',
    desc: 'цвет люминофора: зелёный, янтарный, ледяной',
    run({ args }) {
      if (!args[0]) return [line(`Темы: ${THEMES.join(', ')}. Пример: theme amber`)];
      if (!THEMES.includes(args[0])) fail(`theme: нет темы «${args[0]}». Есть: ${THEMES.join(', ')}`);
      return { lines: [line(`Люминофор переключён: ${args[0]}`, 'ok')], theme: args[0] };
    },
  },

  date: {
    group: 'Терминал',
    usage: 'date',
    desc: 'дата по часам обсерватории',
    run() {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      return [line(`${pad(d.getDate())}.${pad(d.getMonth() + 1)}.1986 ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}  (часы обсерватории отстают лет на сорок)`)];
    },
  },

  whoami: {
    group: 'Терминал',
    usage: 'whoami',
    desc: 'кто вы',
    run: () => [line('operator — временно за Асана')],
  },

  uname: {
    group: 'Терминал',
    usage: 'uname',
    desc: 'версия системы',
    run: () => [line('ТЯНЬ-ШАНЬ-86 ОС «Пик» 1.986 · ОЗУ 64 КБ · виртуальная ФС в памяти')],
  },

  reset: {
    group: 'Терминал',
    usage: 'reset',
    desc: 'вернуть файлы и квест в исходное состояние',
    run({ sh }) {
      sh.resetWorld();
      return { lines: [line('Система перезагружена: файлы и квест сброшены.', 'ok')], effect: 'clear' };
    },
  },

  // ---------- квест ----------
  quest: {
    group: 'Квест',
    usage: 'quest',
    desc: 'сюжет и прогресс расследования',
    run({ sh }) {
      const out = [
        line('СИГНАЛ С ПИКА', 'accent'),
        line('Оператор Асан пропал, а радиотелескоп поймал зашифрованный сигнал.'),
        line('Пройдите по папкам, найдите код от архива и расшифруйте перехват.'),
        line(''),
      ];
      for (const s of sh.quest.progress()) out.push(line(`  [${s.done ? 'x' : ' '}] ${s.title}`, s.done ? 'ok' : undefined));
      out.push(line(''), line(`Подсказка: ${sh.quest.hint()}`, 'dim'));
      return out;
    },
  },

  hint: {
    group: 'Квест',
    usage: 'hint',
    desc: 'подсказка к следующему шагу',
    run: ({ sh }) => [line(sh.quest.hint(), 'accent')],
  },

  scan: {
    group: 'Квест',
    usage: 'scan',
    desc: 'просканировать эфир',
    run({ sh }) {
      sh.quest.mark('scanned');
      const wave = (seed) =>
        Array.from({ length: 48 }, (_, i) => '▁▂▃▄▅▆▇█'[Math.abs(Math.round(Math.sin(i / 2.3 + seed) * 3 + Math.cos(i * 1.7 + seed) * 2 + 3)) % 8]).join('');
      return {
        delay: 220,
        lines: [
          line('РТ-12: сканирование диапазона 1420 МГц…', 'dim'),
          line(wave(0)),
          line(wave(1.1)),
          line(wave(2.4)),
          line('ОБНАРУЖЕН ПОВТОРЯЮЩИЙСЯ СИГНАЛ · период 86 с', 'accent'),
          line('Запись: /observatory/radio/signal.dat (зашифровано)'),
          line('Журналы смены: /observatory/logs', 'dim'),
        ],
      };
    },
  },

  unlock: {
    group: 'Квест',
    usage: 'unlock <код>',
    desc: 'открыть архив кодом',
    run({ args, sh }) {
      if (!args[0]) fail('unlock: введите код, например: unlock 1234');
      const archive = sh.vfs.get('/observatory/archive');
      if (!archive) fail('unlock: архив не найден (попробуйте reset)');
      if (!archive.locked) return [line('Архив уже открыт.', 'dim')];
      if (args[0] !== UNLOCK_CODE) {
        return [line('ДОСТУП ЗАПРЕЩЁН · неверный код', 'err'), line('Код из двух половин: одна у Асана, другая в журнале смены.', 'dim')];
      }
      archive.locked = false;
      sh.quest.mark('unlocked');
      return {
        delay: 180,
        lines: [
          line('Проверка кода… ████████████ OK', 'ok'),
          line('Замок архива снят. cd /observatory/archive', 'accent'),
        ],
      };
    },
  },

  decode: {
    group: 'Квест',
    usage: 'decode <файл> <ключ>',
    desc: 'расшифровать перехват',
    run({ args, sh }) {
      if (args.length < 2) fail('decode: нужно два аргумента: decode <файл> <ключ>');
      const [p, key] = args;
      let content;
      try {
        content = sh.vfs.read(p);
      } catch (e) {
        if (!(e instanceof VfsError)) throw e;
        fail(`decode: ${p}: ${e.message}`);
      }
      const body = content.split('\n').filter((l) => l && !l.startsWith('===') && !l.startsWith('Для расшифровки'));
      if (!body.length) fail(`decode: ${p}: нечего расшифровывать`);
      const plain = decrypt(body.join('\n'), key);
      if (plain === SIGNAL_PLAIN) {
        sh.quest.mark('decoded');
        return { delay: 120, lines: [line('Расшифровка…', 'dim'), ...textLines(plain, 'ok'), line(''), line('Ответить: transmit', 'accent')] };
      }
      return [...textLines(plain, 'dim'), line(''), line('decode: похоже, ключ неверный — получилась абракадабра.', 'err')];
    },
  },

  transmit: {
    group: 'Квест',
    usage: 'transmit',
    desc: 'отправить ответ на сигнал',
    run({ sh }) {
      if (!sh.quest.state.decoded) fail('transmit: нечего отвечать — сначала расшифруйте сигнал');
      const first = !sh.quest.state.done;
      sh.quest.mark('done');
      return {
        delay: 160,
        lines: [
          line('ПЕРЕДАТЧИК ВКЛЮЧЁН · 1420 МГц', 'dim'),
          line('>>> СМЕНА ПРИНЯТА. ЖДЁМ С ЧАЕМ. ОПЕРАТОР.', 'accent'),
          line(''),
          line('            /\\'),
          line('       /\\  /  \\    /\\        * рассвет над пиком *'),
          line('      /  \\/    \\  /  \\/\\'),
          line('     /    \\     \\/   /  \\'),
          line('  __/      \\    /   /    \\__'),
          line(''),
          line('Через час на тропе показался Асан — с термосом и горячими боорсоками.', 'ok'),
          line(first ? `КВЕСТ ПРОЙДЕН за ${sh.quest.state.commands} команд.` : 'Квест уже пройден. Асан передаёт привет ещё раз.', 'accent'),
        ],
      };
    },
  },

  // ---------- характер ----------
  fortune: {
    group: 'Отдых',
    usage: 'fortune',
    desc: 'случайная мудрость из /etc/fortunes (можно дописать свою: echo "…" >> /etc/fortunes)',
    run({ sh }) {
      let list;
      try {
        list = sh.vfs.read('/etc/fortunes').split('\n').filter((s) => s.trim());
      } catch {
        list = [];
      }
      if (!list.length) return [line('Мудрость закончилась. Файл /etc/fortunes пуст.', 'dim')];
      return [line(list[Math.floor(Math.random() * list.length)], 'accent')];
    },
  },

  chai: {
    group: 'Отдых',
    usage: 'chai',
    desc: 'заварить чай',
    run: () => ({
      delay: 380,
      lines: [
        line('Наливаю воду в самовар…'),
        line('Кипит при 89 °C — высота 3400 м, ничего не поделаешь.', 'dim'),
        line('[████░░░░░░] заваривается'),
        line('[██████████] готово'),
        line('      ( (    '),
        line('       ) )   '),
        line('    ........ '),
        line('    |      |]'),
        line('    \\      / '),
        line("     `----'  "),
        line('Чай даяр! Боорсоки — по желанию.', 'ok'),
      ],
    }),
  },

  hack: {
    group: 'Отдых',
    usage: 'hack [цель]',
    desc: 'как в кино',
    run({ args }) {
      const target = args.join(' ') || 'пентагон';
      const hex = () => Array.from({ length: 6 }, () => Math.floor(Math.random() * 65536).toString(16).padStart(4, '0')).join(' ');
      return {
        delay: 140,
        lines: [
          line(`Цель: ${target}`, 'accent'),
          line('Подключение через перфоленту… OK', 'dim'),
          line(hex()),
          line(hex()),
          line(hex()),
          line('Подбор пароля: ******** ', 'dim'),
          line(hex()),
          line('Обход защиты [██████████] 100%'),
          line('ДОСТУП ПОЛУЧЕН', 'ok'),
          line(''),
          line('…шутка. На ЭВМ ТЯНЬ-ШАНЬ-86 только 64 КБ памяти и виртуальная ФС.', 'dim'),
          line('Настоящий «взлом» здесь один — квест. Начните с quest.', 'dim'),
        ],
      };
    },
  },

  // ---------- пасхалки (нет в help) ----------
  yaksay: {
    hidden: true,
    group: 'Секрет',
    usage: 'yaksay текст',
    desc: 'як что-то говорит',
    run({ args }) {
      const msg = args.join(' ') || 'Муу! (по-якски: «чай кончился»)';
      const width = Math.min(Math.max([...msg].length, 2), 40);
      const chunks = [];
      for (let i = 0; i < msg.length; i += width) chunks.push(msg.slice(i, i + width));
      const out = [line(' ' + '_'.repeat(width + 2))];
      chunks.forEach((c, i) => {
        const [l, r] = chunks.length === 1 ? ['<', '>'] : i === 0 ? ['/', '\\'] : i === chunks.length - 1 ? ['\\', '/'] : ['|', '|'];
        out.push(line(`${l} ${c.padEnd(width)} ${r}`));
      });
      out.push(line(' ' + '-'.repeat(width + 2)));
      out.push(
        ...textLines(String.raw`      \
       \   _)        (_
        \ (  \_    _/  )
           \  ( o  o )  /~~~~~~~~~~~~.
               \ (__) /  ~ ~ ~ ~ ~ ~   \
                \____/ ~ ~ ~ ~ ~ ~ ~ ~  |
                   || ~ ~ ~ ~ ~ ~ ~ ~ ~ |
                   ||  ||          ||  ||
                   ^^  ^^          ^^  ^^`),
      );
      return out;
    },
  },

  cowsay: { hidden: true, run: () => [line('Коров на 3400 м нет. Здесь живут яки: yaksay <текст>', 'dim')] },
  coffee: {
    hidden: true,
    run: () => [line('Кофе на высоте 3400 м — это смело. Вода кипит при 89 °C.', 'dim'), line('Местные советуют: chai', 'accent')],
  },
  sudo: {
    hidden: true,
    run: () => [
      line('operator не входит в список sudoers.', 'err'),
      line('Об этом инциденте будет сообщено директору обсерватории.', 'dim'),
    ],
  },
  exit: { hidden: true, run: () => [line('Смена ещё не закончилась. До рассвета — несколько часов.', 'dim')] },
  vim: { hidden: true, run: () => [line('Редактор появится в ТЯНЬ-ШАНЬ-87. Пока: echo "текст" > файл', 'dim')] },
  matrix: {
    hidden: true,
    run: () => ({ lines: [line('Подключаюсь к ЭВМ-матрице… (любая клавиша — выход)', 'dim')], effect: 'matrix' }),
  },
  manas: {
    hidden: true,
    run: () => [line('«Манас» — один из самых длинных эпосов в мире: около полумиллиона строк.', 'accent'), line('В 64 КБ не влезет. Но попытка засчитана.', 'dim')],
  },
};
COMMANDS.nano = COMMANDS.vim;
COMMANDS.emacs = COMMANDS.vim;

// ---------- оболочка ----------

export class Shell {
  constructor({ storage = null, history, quest } = {}) {
    this.storage = storage;
    this.history = history;
    this.quest = quest;
    this.vfs = this.loadWorld();
  }

  loadWorld() {
    try {
      const saved = JSON.parse(this.storage?.getItem('t86.fs') ?? 'null');
      if (saved && saved.v === SEED_VERSION && saved.root?.type === 'dir') {
        const vfs = new Vfs(saved.root, { home: HOME });
        try {
          vfs.cd(saved.cwd);
        } catch {
          vfs.cwd = HOME;
        }
        vfs.prevCwd = null;
        return vfs;
      }
    } catch {
      /* битое сохранение — начнём с чистой ФС */
    }
    return new Vfs(createSeed(), { home: HOME });
  }

  saveWorld() {
    try {
      this.storage?.setItem('t86.fs', JSON.stringify({ v: SEED_VERSION, root: this.vfs.root, cwd: this.vfs.cwd }));
    } catch {
      /* нет места или приватный режим */
    }
  }

  resetWorld() {
    this.vfs = new Vfs(createSeed(), { home: HOME });
    this.quest.reset();
    this.saveWorld();
  }

  prompt() {
    const cwd = this.vfs.cwd === HOME ? '~' : this.vfs.cwd.startsWith(HOME + '/') ? '~' + this.vfs.cwd.slice(HOME.length) : this.vfs.cwd;
    return `operator@tien-shan-86:${cwd}$ `;
  }

  /** Выполняет строку. Возвращает { lines, effect?, theme?, delay? }. Никогда не бросает. */
  execute(input) {
    const raw = String(input ?? '');
    this.history?.push(raw);

    let parsed;
    try {
      parsed = parse(raw);
    } catch (e) {
      if (e instanceof ParseError) return { lines: [line(`синтаксис: ${e.message}`, 'err')] };
      throw e;
    }
    if (!parsed) return { lines: [] };

    const { cmd, args, redirect } = parsed;
    const command = Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : null;
    this.quest.countCommand();

    if (!command) {
      const visible = Object.keys(COMMANDS).filter((n) => !COMMANDS[n].hidden);
      const near = visible.filter((n) => levenshtein(n, cmd) <= (cmd.length > 3 ? 2 : 1));
      const out = [line(`${cmd}: команда не найдена. Введите help`, 'err')];
      if (near.length) out.push(line(`Может быть: ${near.join(', ')}?`, 'dim'));
      return { lines: out };
    }

    let result;
    try {
      const r = command.run({ args, sh: this });
      result = Array.isArray(r) ? { lines: r } : { lines: [], ...r };
    } catch (e) {
      if (e instanceof CommandError) return { lines: [line(e.message, 'err')] };
      if (e instanceof VfsError) return { lines: [line(`${cmd}: ${e.message}`, 'err')] };
      return { lines: [line(`${cmd}: внутренняя ошибка: ${e.message}`, 'err')] };
    }

    if (redirect) {
      const errors = result.lines.filter((l) => l.cls === 'err');
      const text = result.lines.filter((l) => l.cls !== 'err').map(lineText).join('\n');
      try {
        this.vfs.write(redirect.path, text ? text + '\n' : '', { append: redirect.mode === '>>' });
      } catch (e) {
        if (!(e instanceof VfsError)) throw e;
        errors.push(line(`${redirect.path}: ${e.message}`, 'err'));
      }
      result = { lines: errors };
    }

    this.saveWorld();
    return result;
  }

  /** Варианты автодополнения для строки ввода. */
  complete(input) {
    const m = input.match(/^(.*?)(\S*)$/s);
    const before = m[1];
    const word = m[2];
    if (!before.trim()) {
      const names = Object.keys(COMMANDS)
        .filter((n) => !COMMANDS[n].hidden && n.startsWith(word))
        .sort();
      return { before, word, options: names.map((n) => ({ value: n, suffix: ' ' })) };
    }
    const slash = word.lastIndexOf('/');
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : '';
    const prefix = slash >= 0 ? word.slice(slash + 1) : word;
    const dirPath = dirPart === '' ? '.' : dirPart;
    const options = this.vfs
      .names(dirPath)
      .filter((e) => e.name.startsWith(prefix) && (prefix.startsWith('.') || !e.name.startsWith('.')))
      .map((e) => ({ value: dirPart + e.name, suffix: e.type === 'dir' ? '/' : ' ' }))
      .sort((a, b) => a.value.localeCompare(b.value));
    return { before, word, options };
  }
}
