// Интерфейс терминала. ВЕСЬ вывод идёт через textContent / createTextNode,
// поэтому `echo <script>alert(1)</script>` показывается как текст и не выполняется.

const ALLOWED_CLASSES = new Set(['dim', 'accent', 'ok', 'err', 'dir', 'locked', 'prompt', 'cmd']);
const MAX_LINES = 1500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Terminal {
  constructor({ shell, output, input, prompt, inputLine, screen, matrix, reducedMotion = false, onTheme }) {
    this.shell = shell;
    this.output = output;
    this.input = input;
    this.promptEl = prompt;
    this.inputLine = inputLine;
    this.screen = screen;
    this.matrix = matrix;
    this.reducedMotion = reducedMotion;
    this.onTheme = onTheme;
    this.busy = false;
    this.skip = false;

    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.screen.addEventListener('click', () => {
      if (!window.getSelection()?.toString()) this.focus();
    });
    document.addEventListener('keydown', (e) => {
      // e.target === input — это тот самый Enter, который запустил команду; его не считаем
      if (this.busy && e.target !== this.input && (e.key === 'Escape' || (e.ctrlKey && e.key === 'c') || e.key === 'Enter' || e.key === ' ')) {
        this.skip = true;
      }
    });
    this.refreshPrompt();
  }

  focus() {
    if (!this.busy) this.input.focus({ preventScroll: true });
  }

  refreshPrompt() {
    this.promptEl.textContent = this.shell.prompt();
  }

  // ---------- вывод ----------

  renderLine(l) {
    const div = document.createElement('div');
    div.className = 'line';
    const addClass = (el, cls) => {
      if (cls && ALLOWED_CLASSES.has(cls)) el.classList.add(`c-${cls}`);
    };
    if (l.parts) {
      for (const p of l.parts) {
        const span = document.createElement('span');
        span.textContent = p.text; // текст, не HTML
        addClass(span, p.cls);
        div.appendChild(span);
      }
    } else {
      div.textContent = l.text; // текст, не HTML
      addClass(div, l.cls);
    }
    return div;
  }

  print(lines) {
    const frag = document.createDocumentFragment();
    for (const l of lines) frag.appendChild(this.renderLine(l));
    this.output.appendChild(frag);
    while (this.output.childElementCount > MAX_LINES) this.output.firstElementChild.remove();
    this.scrollToEnd();
  }

  async animate(lines, delay) {
    for (const l of lines) {
      this.print([l]);
      if (!this.skip && !this.reducedMotion) await sleep(delay);
    }
  }

  scrollToEnd() {
    this.screen.scrollTop = this.screen.scrollHeight;
  }

  clear() {
    this.output.replaceChildren();
  }

  setBusy(on) {
    this.busy = on;
    this.skip = false;
    this.inputLine.classList.toggle('busy', on);
    this.input.disabled = on;
    if (!on) {
      this.refreshPrompt();
      this.focus();
      this.scrollToEnd();
    }
  }

  // ---------- выполнение ----------

  async run(text) {
    this.print([{ parts: [{ text: this.shell.prompt(), cls: 'prompt' }, { text, cls: 'cmd' }] }]);
    const result = this.shell.execute(text);
    this.setBusy(true);
    try {
      if (result.effect === 'clear') this.clear();
      if (result.theme) this.onTheme?.(result.theme);
      if (result.delay) await this.animate(result.lines, result.delay);
      else this.print(result.lines);
      if (result.effect === 'matrix') await this.matrixRain();
    } finally {
      this.setBusy(false);
    }
  }

  onKey(e) {
    if (this.busy) return;
    const input = this.input;

    if (e.key === 'Enter') {
      e.preventDefault();
      const text = input.value;
      input.value = '';
      this.run(text);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      input.value = this.shell.history.prev(input.value);
      this.caretToEnd();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      input.value = this.shell.history.next();
      this.caretToEnd();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this.completeInput();
    } else if (e.ctrlKey && (e.key === 'l' || e.key === 'L' || e.key === 'д' || e.key === 'Д')) {
      e.preventDefault();
      this.clear();
    } else if (e.ctrlKey && (e.key === 'c' || e.key === 'с') && !window.getSelection()?.toString()) {
      e.preventDefault();
      this.print([{ parts: [{ text: this.shell.prompt(), cls: 'prompt' }, { text: input.value }, { text: '^C', cls: 'dim' }] }]);
      input.value = '';
    }
  }

  caretToEnd() {
    const n = this.input.value.length;
    requestAnimationFrame(() => this.input.setSelectionRange(n, n));
  }

  completeInput() {
    const value = this.input.value;
    const { before, word, options } = this.shell.complete(value);
    if (options.length === 0) return;
    if (options.length === 1) {
      this.input.value = before + options[0].value + options[0].suffix;
      return;
    }
    // общий префикс + список вариантов
    let common = options[0].value;
    for (const o of options) while (!o.value.startsWith(common)) common = common.slice(0, -1);
    if (common.length > word.length) {
      this.input.value = before + common;
    } else {
      this.print([
        { parts: [{ text: this.shell.prompt(), cls: 'prompt' }, { text: value, cls: 'cmd' }] },
        { text: options.map((o) => o.value.split('/').pop() + (o.suffix === '/' ? '/' : '')).join('  '), cls: 'dim' },
      ]);
    }
  }

  // ---------- пасхалка: matrix ----------

  matrixRain() {
    const canvas = this.matrix;
    if (!canvas || this.reducedMotion) return Promise.resolve();
    return new Promise((resolve) => {
      canvas.hidden = false;
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);
      const size = 16;
      const cols = Math.ceil(rect.width / size);
      const drops = Array.from({ length: cols }, () => Math.random() * -40);
      const chars = 'ТЯНЬШАН86ЖЫҢӨҮ01アカサタナハマヤラワ<>/'.split('');
      const style = getComputedStyle(document.body);
      const fg = style.getPropertyValue('--fg').trim() || '#8cff9e';
      const bg = style.getPropertyValue('--bg').trim() || '#000';
      let frame = 0;
      let raf = 0;
      const stop = () => {
        cancelAnimationFrame(raf);
        canvas.hidden = true;
        document.removeEventListener('keydown', stop, true);
        canvas.removeEventListener('click', stop);
        clearTimeout(timer);
        resolve();
      };
      const draw = () => {
        if (frame++ % 2 === 0) {
          ctx.fillStyle = bg + 'cc';
          ctx.globalAlpha = 0.18;
          ctx.fillRect(0, 0, rect.width, rect.height);
          ctx.globalAlpha = 1;
          ctx.fillStyle = fg;
          ctx.font = `${size}px 'PT Mono', monospace`;
          drops.forEach((y, i) => {
            ctx.fillText(chars[Math.floor(Math.random() * chars.length)], i * size, y * size);
            drops[i] = y * size > rect.height && Math.random() > 0.97 ? 0 : y + 1;
          });
        }
        raf = requestAnimationFrame(draw);
      };
      const timer = setTimeout(stop, 9000);
      document.addEventListener('keydown', stop, true);
      canvas.addEventListener('click', stop);
      draw();
    });
  }
}
