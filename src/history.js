// История команд: без пустых строк и подряд идущих повторов,
// переживает перезагрузку страницы (если доступен localStorage).

export class History {
  constructor(storage = null, { key = 't86.history', limit = 200 } = {}) {
    this.storage = storage;
    this.key = key;
    this.limit = limit;
    this.entries = [];
    this.index = 0;
    this.draft = '';
    this.load();
  }

  load() {
    try {
      const raw = this.storage?.getItem(this.key);
      const parsed = raw ? JSON.parse(raw) : [];
      this.entries = Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
    } catch {
      this.entries = []; // битые данные или запрет на storage — просто начинаем с нуля
    }
    this.entries = this.entries.slice(-this.limit);
    this.index = this.entries.length;
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
    } catch {
      /* приватный режим / переполнение — терминал работает дальше */
    }
  }

  push(line) {
    const cmd = String(line ?? '').trim();
    this.index = this.entries.length;
    this.draft = '';
    if (!cmd) return false;
    if (this.entries.at(-1) === cmd) return false;
    this.entries.push(cmd);
    if (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length;
    this.save();
    return true;
  }

  /** Стрелка вверх. current — то, что сейчас в строке ввода (запоминается как черновик). */
  prev(current = '') {
    if (this.entries.length === 0) return current;
    if (this.index === this.entries.length) this.draft = current;
    if (this.index > 0) this.index--;
    return this.entries[this.index];
  }

  /** Стрелка вниз. В конце возвращает черновик. */
  next() {
    if (this.index < this.entries.length - 1) {
      this.index++;
      return this.entries[this.index];
    }
    this.index = this.entries.length;
    return this.draft;
  }

  clear() {
    this.entries = [];
    this.index = 0;
    this.save();
  }
}
