// Квест «Сигнал с пика»: состояние прогресса и подсказки.

const KEY = 't86.quest';

const EMPTY = () => ({
  journal: false,
  stash: false,
  log: false,
  unlocked: false,
  director: false,
  scanned: false,
  decoded: false,
  done: false,
  commands: 0,
});

const READ_MARKS = {
  '/home/operator/journal.txt': 'journal',
  '/home/operator/.chai_stash': 'stash',
  '/observatory/logs/1986-12-17.log': 'log',
  '/observatory/archive/director.txt': 'director',
};

export const STEPS = [
  ['journal', 'Прочитать дневник Асана'],
  ['stash', 'Найти чайный тайник'],
  ['log', 'Найти вторую половину кода в журналах'],
  ['unlocked', 'Открыть архив'],
  ['director', 'Узнать ключ у директора'],
  ['decoded', 'Расшифровать сигнал'],
  ['done', 'Ответить на сигнал'],
];

export class Quest {
  constructor(storage = null) {
    this.storage = storage;
    this.state = EMPTY();
    try {
      const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
      if (saved && typeof saved === 'object') this.state = { ...EMPTY(), ...saved };
    } catch {
      /* начнём заново */
    }
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* без сохранения — не страшно */
    }
  }

  reset() {
    this.state = EMPTY();
    this.save();
  }

  mark(flag) {
    if (!this.state[flag]) {
      this.state[flag] = true;
      this.save();
      return true;
    }
    return false;
  }

  countCommand() {
    if (!this.state.done) this.state.commands++;
    this.save();
  }

  /** Вызывается из cat: чтение ключевых файлов двигает сюжет. */
  onRead(absPath) {
    const flag = READ_MARKS[absPath];
    return flag ? this.mark(flag) : false;
  }

  hint() {
    const s = this.state;
    if (!s.journal) return 'Начните с дневника: cd ~ и cat journal.txt';
    if (!s.stash) return 'Асан спрятал файл с точкой в начале имени. В домашней папке: ls -a';
    if (!s.log) return 'Вторая половина кода — в журналах смены: cd /observatory/logs, потом ls и cat';
    if (!s.unlocked) return 'Сложите две половины кода и введите: unlock <код>';
    if (!s.director) return 'Архив открыт. Загляните: cat /observatory/archive/director.txt';
    if (!s.decoded) return 'Расшифруйте перехват: decode /observatory/radio/signal.dat <КЛЮЧ>';
    if (!s.done) return 'Асан ждёт ответа: transmit';
    return 'Квест пройден! Теперь поищите пасхалки — их больше шести.';
  }

  progress() {
    return STEPS.map(([flag, title]) => ({ done: Boolean(this.state[flag]), title }));
  }
}
