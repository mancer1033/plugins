import { wormAudio } from "./audio";
import { settings } from "./settings";
import { CHEVRON_DOWN, wormSvg } from "./styles";

const COLS = 22;
const ROWS = 22;
const CELL = 12;
const SIZE = COLS * CELL;

type Vec = { x: number; y: number; };
type State = "idle" | "running" | "paused" | "over";

const UP: Vec = { x: 0, y: -1 };
const DOWN: Vec = { x: 0, y: 1 };
const LEFT: Vec = { x: -1, y: 0 };
const RIGHT: Vec = { x: 1, y: 0 };

// По e.code, поэтому WASD работает и на русской раскладке
const KEYS: Record<string, Vec> = {
    ArrowUp: UP, KeyW: UP,
    ArrowDown: DOWN, KeyS: DOWN,
    ArrowLeft: LEFT, KeyA: LEFT,
    ArrowRight: RIGHT, KeyD: RIGHT
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const same = (a: Vec, b: Vec) => a.x === b.x && a.y === b.y;
const opposite = (a: Vec, b: Vec) => a.x === -b.x && a.y === -b.y;

class WormPhone {
    private root!: HTMLDivElement;
    private phone!: HTMLElement;
    private screenIn!: HTMLElement;
    private boot!: HTMLElement;
    private power!: HTMLElement;
    private board!: HTMLElement;
    private msg!: HTMLElement;
    private scoreEl!: HTMLElement;
    private bestEl!: HTMLElement;
    private scoreBox!: HTMLElement;
    private bestBox!: HTMLElement;
    private g!: CanvasRenderingContext2D;

    private state: State = "idle";
    private snake: Vec[] = [];
    private prev: Vec[] = [];
    private dir: Vec = RIGHT;
    private queue: Vec[] = [];
    private apples: Vec[] = [];
    private score = 0;
    private best = 0;
    private newRecord = false;

    private lastTick = 0;
    private tickMs = 130;
    private holdT = 1;
    private raf = 0;
    private timers: number[] = [];
    private ready = false;
    private closing = false;

    constructor(private onClosed: () => void) {
        this.best = Number(settings.store.highScore) || 0;
        this.build();
        this.resetGame();
    }

    // ───────────── DOM ─────────────

    private build() {
        const root = document.createElement("div");
        root.className = "wp-backdrop";
        root.innerHTML = `
<div class="wp-stage">
  <div class="wp-phone wp-pull">
    <i class="wp-btn wp-btn-power"></i><i class="wp-btn wp-btn-v1"></i><i class="wp-btn wp-btn-v2"></i>
    <div class="wp-screen">
      <div class="wp-screen-in">
        <div class="wp-app">
          <div class="wp-notch"></div>
          <div class="wp-hud">
            <div class="wp-stat wp-score-box"><span>🍎</span><b class="wp-score">0</b></div>
            <div class="wp-title">WORM</div>
            <div class="wp-stat wp-best-box"><span>🏆</span><b class="wp-best">0</b></div>
          </div>
          <div class="wp-board">
            <canvas class="wp-canvas"></canvas>
            <div class="wp-msg"></div>
          </div>
          <div class="wp-hint">↑ ↓ ← → или W A S D — движение<br>Пробел — пауза</div>
          <button class="wp-close" type="button" aria-label="Убрать телефон">${CHEVRON_DOWN}</button>
        </div>
        <div class="wp-boot">
          <div class="wp-boot-in">
            <div>${wormSvg("wp-logo-mask", 64)}</div>
            <div class="wp-boot-name">WORM</div>
            <div class="wp-bar"><i></i></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>`;
        this.root = root;

        const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
        this.phone = q(".wp-phone");
        this.screenIn = q(".wp-screen-in");
        this.boot = q(".wp-boot");
        this.power = q(".wp-btn-power");
        this.board = q(".wp-board");
        this.msg = q(".wp-msg");
        this.scoreEl = q(".wp-score");
        this.bestEl = q(".wp-best");
        this.scoreBox = q(".wp-score-box");
        this.bestBox = q(".wp-best-box");

        const cv = q<HTMLCanvasElement>(".wp-canvas");
        const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
        cv.width = SIZE * dpr;
        cv.height = SIZE * dpr;
        this.g = cv.getContext("2d")!;
        this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
        cv.style.width = `${SIZE}px`;
        cv.style.height = `${SIZE}px`;
        this.board.style.width = `${SIZE}px`;
        this.board.style.height = `${SIZE}px`;

        // Фон не должен реагировать вообще: гасим всё, что долетает до подложки
        const swallow = (e: Event) => e.stopPropagation();
        for (const ev of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "wheel"]) {
            root.addEventListener(ev, swallow, { passive: true });
        }
        root.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); });

        q(".wp-close").addEventListener("click", () => this.close());
    }

    private fit = () => {
        const s = Math.min(1, (window.innerHeight - 24) / 610, (window.innerWidth - 24) / 330);
        this.root.style.setProperty("--wp-scale", String(Math.max(0.4, s)));
    };

    private later(fn: () => void, ms: number) {
        this.timers.push(window.setTimeout(fn, ms));
    }

    // ───────────── Жизненный цикл ─────────────

    open() {
        document.body.appendChild(this.root);
        (document.activeElement as HTMLElement | null)?.blur?.();
        this.fit();
        window.addEventListener("resize", this.fit);
        for (const t of ["keydown", "keyup", "keypress"]) window.addEventListener(t, this.onKey, true);

        wormAudio.unlock();
        wormAudio.sfx("open");

        this.later(() => this.phone.classList.remove("wp-pull"), 800);
        this.later(() => {
            this.power.classList.add("press");
            this.later(() => this.power.classList.remove("press"), 180);
            this.boot.classList.add("on");
            wormAudio.sfx("poweron");
        }, 900);
        this.later(() => {
            this.boot.classList.add("done");
            this.ready = true;
            wormAudio.sfx("start");
            wormAudio.startMusic();
        }, 2700);

        this.raf = requestAnimationFrame(this.frame);
    }

    close(immediate = false) {
        if (this.closing) return;
        if (!immediate && !this.ready) return; // пока телефон включается — не закрываем
        this.closing = true;
        this.persist();
        if (this.state === "running") this.state = "paused";

        if (immediate) {
            this.teardown();
            return;
        }
        wormAudio.stopMusic();
        wormAudio.sfx("poweroff");
        this.screenIn.classList.add("wp-off");
        this.later(() => {
            this.phone.classList.add("wp-put");
            this.root.classList.add("wp-out");
            wormAudio.sfx("close");
        }, 480);
        this.later(() => this.teardown(), 1150);
    }

    private teardown() {
        cancelAnimationFrame(this.raf);
        this.timers.forEach(clearTimeout);
        this.timers = [];
        window.removeEventListener("resize", this.fit);
        for (const t of ["keydown", "keyup", "keypress"]) window.removeEventListener(t, this.onKey, true);
        wormAudio.stopMusic();
        this.root.remove();
        this.onClosed();
    }

    private persist() {
        if (this.best > (Number(settings.store.highScore) || 0)) settings.store.highScore = this.best;
    }

    // ───────────── Ввод ─────────────

    private onKey = (e: KeyboardEvent) => {
        // Пока телефон открыт — Discord вообще не должен видеть клавиатуру
        e.stopImmediatePropagation();
        if (e.type !== "keydown") return;
        if (!this.ready || this.closing) return;

        const dir = KEYS[e.code];
        if (dir) {
            e.preventDefault();
            this.input(dir);
        } else if (e.code === "Space" || e.code === "KeyP") {
            e.preventDefault();
            if (this.state === "running") this.pause();
            else if (this.state === "paused") this.resume();
            else if (this.state === "over") this.restart();
        } else if (e.code === "Enter" && this.state === "over") {
            e.preventDefault();
            this.restart();
        }
    };

    private input(dir: Vec) {
        if (this.state === "over") return;
        if (this.state === "idle") {
            if (opposite(dir, this.dir)) {
                this.snake.reverse();
                this.prev = this.snake.map(s => ({ ...s }));
            }
            this.dir = dir;
            this.run();
            return;
        }
        if (this.state === "paused") this.resume();

        const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
        if (same(dir, last) || opposite(dir, last)) return;
        if (this.queue.length < 2) {
            const wasEmpty = this.queue.length === 0;
            this.queue.push(dir);
            wormAudio.sfx("turn");
            // Если визуально червячок уже доехал до клетки — поворачиваем сразу, не ждём следующего такта
            const now = performance.now();
            if (wasEmpty && this.state === "running" && now - this.lastTick >= this.tickMs * 0.6) {
                this.tick();
                this.lastTick = now;
                this.holdT = 0;
            }
        }
    }

    // ───────────── Игра ─────────────

    private resetGame() {
        const cy = Math.floor(ROWS / 2);
        const cx = Math.floor(COLS / 2);
        this.snake = [{ x: cx + 1, y: cy }, { x: cx, y: cy }, { x: cx - 1, y: cy }];
        this.prev = this.snake.map(s => ({ ...s }));
        this.dir = RIGHT;
        this.queue = [];
        this.score = 0;
        this.newRecord = false;
        this.holdT = 1;
        this.state = "idle";
        this.apples = [];
        this.fillApples();
        this.updateHud();
        this.showMsg("Червячок", "Нажми ↑ ↓ ← → или W A S D,<br>чтобы начать");
    }

    private restart() {
        this.resetGame();
        wormAudio.sfx("start");
    }

    private run() {
        this.tickMs = Number(settings.store.speed) || 130;
        this.lastTick = performance.now();
        this.state = "running";
        this.hideMsg();
        wormAudio.sfx("start");
    }

    private pause() {
        this.state = "paused";
        wormAudio.sfx("pause");
        this.showMsg("Пауза", "Пробел — продолжить");
    }

    private resume() {
        this.lastTick = performance.now() - this.holdT * this.tickMs;
        this.state = "running";
        this.hideMsg();
        wormAudio.sfx("pause");
    }

    /** Сколько яблок должно лежать на поле: 1, +1 за каждые 10 очков, максимум 11 (на 100 очках). */
    private targetApples() {
        return 1 + Math.min(10, Math.floor(this.score / 10));
    }

    private fillApples() {
        const taken = new Set([...this.snake, ...this.apples].map(s => s.y * COLS + s.x));
        const free: number[] = [];
        for (let i = 0; i < COLS * ROWS; i++) if (!taken.has(i)) free.push(i);
        while (this.apples.length < this.targetApples() && free.length) {
            const j = Math.floor(Math.random() * free.length);
            const i = free.splice(j, 1)[0];
            this.apples.push({ x: i % COLS, y: Math.floor(i / COLS) });
        }
        return this.apples.length > 0;
    }

    private tick() {
        if (this.queue.length) this.dir = this.queue.shift()!;
        const head = this.snake[0];
        let nx = head.x + this.dir.x;
        let ny = head.y + this.dir.y;

        if (settings.store.wallsKill ?? true) {
            if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return this.die();
        } else {
            nx = (nx + COLS) % COLS;
            ny = (ny + ROWS) % ROWS;
        }

        const ai = this.apples.findIndex(a => a.x === nx && a.y === ny);
        const eating = ai >= 0;
        const body = eating ? this.snake : this.snake.slice(0, -1); // хвост уходит, туда можно
        if (body.some(s => s.x === nx && s.y === ny)) return this.die();

        this.prev = this.snake.map(s => ({ ...s }));
        this.snake.unshift({ x: nx, y: ny });

        if (eating) {
            this.prev.push({ ...this.prev[this.prev.length - 1] });
            this.score++;
            wormAudio.sfx("eat");
            this.pop(this.scoreBox);
            if (this.score > this.best) {
                this.best = this.score;
                this.newRecord = true;
                this.bestBox.classList.add("rec");
                this.pop(this.bestBox);
            }
            this.apples.splice(ai, 1);
            this.updateHud();
            if (!this.fillApples()) this.finish(true);
        } else {
            this.snake.pop();
        }
    }

    private die() {
        this.holdT = 1;
        this.finish(false);
    }

    private finish(won: boolean) {
        this.state = "over";
        this.holdT = 1;
        this.persist();
        wormAudio.sfx(won ? "record" : "die");
        if (this.newRecord) this.later(() => wormAudio.sfx("record"), 450);
        this.board.classList.remove("shake");
        void this.board.offsetWidth;
        this.board.classList.add("shake");
        this.showMsg(
            won ? "Идеально!" : "Игра окончена",
            `Счёт: <b>${this.score}</b>` +
            (this.newRecord ? `<br><em>Новый рекорд!</em>` : `<br>Рекорд: ${this.best}`) +
            `<br>Enter — ещё раз`
        );
    }

    private pop(el: HTMLElement) {
        el.classList.remove("pop");
        void el.offsetWidth;
        el.classList.add("pop");
    }

    private updateHud() {
        this.scoreEl.textContent = String(this.score);
        this.bestEl.textContent = String(this.best);
        if (!this.newRecord) this.bestBox.classList.remove("rec");
    }

    private showMsg(title: string, html: string) {
        this.msg.innerHTML = `<h3>${title}</h3><p>${html}</p>`;
        this.msg.classList.add("show");
    }

    private hideMsg() {
        this.msg.classList.remove("show");
    }

    // ───────────── Рендер ─────────────

    private frame = (now: number) => {
        this.raf = requestAnimationFrame(this.frame);
        if (this.state === "running") {
            if (now - this.lastTick > this.tickMs * 4) this.lastTick = now - this.tickMs;
            while (this.state === "running" && now - this.lastTick >= this.tickMs) {
                this.tick();
                this.lastTick += this.tickMs;
            }
            if (this.state === "running") this.holdT = Math.min(1, (now - this.lastTick) / this.tickMs);
        }
        this.draw(now);
    };

    private draw(now: number) {
        const g = this.g;
        const t = this.state === "running" ? this.holdT : this.state === "over" ? 1 : this.holdT;

        // поле
        for (let y = 0; y < ROWS; y++) {
            for (let x = 0; x < COLS; x++) {
                g.fillStyle = (x + y) & 1 ? "#102419" : "#0d1e15";
                g.fillRect(x * CELL, y * CELL, CELL, CELL);
            }
        }

        // яблоки
        const k = CELL / 15;
        for (const ap of this.apples) {
            const ax = (ap.x + 0.5) * CELL;
            const ay = (ap.y + 0.5) * CELL;
            const r = CELL * 0.36 * (1 + 0.07 * Math.sin(now / 170 + ap.x * 1.7 + ap.y));
            g.save();
            g.shadowColor = "rgba(255,70,70,.7)";
            g.shadowBlur = 8;
            g.fillStyle = "#ff4d4d";
            g.beginPath();
            g.arc(ax, ay, r, 0, Math.PI * 2);
            g.fill();
            g.restore();
            g.fillStyle = "rgba(255,255,255,.55)";
            g.beginPath();
            g.arc(ax - r * 0.35, ay - r * 0.35, r * 0.25, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = "#7a4a21";
            g.lineWidth = 1.4 * k;
            g.beginPath();
            g.moveTo(ax, ay - r);
            g.lineTo(ax + 1.5 * k, ay - r - 3.5 * k);
            g.stroke();
            g.fillStyle = "#5ef06a";
            g.beginPath();
            g.ellipse(ax + 4 * k, ay - r - 2 * k, 3.2 * k, 1.6 * k, -0.5, 0, Math.PI * 2);
            g.fill();
        }

        // червячок: визуально доезжает до новой клетки за 60% такта, чтобы не отставать от логики
        const tv = Math.min(1, t / 0.6);
        const e = 1 - (1 - tv) * (1 - tv);
        const n = this.snake.length;
        const pts = this.snake.map((s, i) => {
            const p = this.prev[i] ?? s;
            const dx = s.x - p.x;
            const dy = s.y - p.y;
            if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) return { x: (s.x + 0.5) * CELL, y: (s.y + 0.5) * CELL };
            return { x: (p.x + dx * e + 0.5) * CELL, y: (p.y + dy * e + 0.5) * CELL };
        });

        g.lineCap = "round";
        g.lineJoin = "round";
        for (let i = n - 1; i >= 0; i--) {
            const k = n > 1 ? i / (n - 1) : 0;
            const rad = i === 0 ? CELL * 0.5 : CELL * (0.43 - 0.13 * k);
            const col = `rgb(${lerp(124, 38, k) | 0},${lerp(255, 150, k) | 0},${lerp(107, 70, k) | 0})`;
            g.fillStyle = col;
            g.strokeStyle = col;
            if (i < n - 1) {
                g.lineWidth = rad * 2;
                g.beginPath();
                g.moveTo(pts[i + 1].x, pts[i + 1].y);
                g.lineTo(pts[i].x, pts[i].y);
                g.stroke();
            }
            g.beginPath();
            g.arc(pts[i].x, pts[i].y, rad, 0, Math.PI * 2);
            g.fill();
        }

        // глазки
        const d = this.dir;
        const h = pts[0];
        for (const s of [-1, 1]) {
            const ex = h.x + d.x * CELL * 0.14 + -d.y * s * CELL * 0.2;
            const ey = h.y + d.y * CELL * 0.14 + d.x * s * CELL * 0.2;
            g.fillStyle = "#fff";
            g.beginPath();
            g.arc(ex, ey, CELL * 0.17, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = this.state === "over" ? "#d33" : "#111";
            g.beginPath();
            g.arc(ex + d.x * CELL * 0.05, ey + d.y * CELL * 0.05, CELL * 0.085, 0, Math.PI * 2);
            g.fill();
        }
    }
}

let current: WormPhone | null = null;

let closedCb: (() => void) | null = null;

/** Вызывается, когда телефон полностью убрали (чтобы вернуть кнопку в панель). */
export function onPhoneClosed(cb: (() => void) | null) {
    closedCb = cb;
}

export function openPhone() {
    if (current) return;
    current = new WormPhone(() => {
        current = null;
        closedCb?.();
    });
    current.open();
}

export function closePhone(immediate = false) {
    current?.close(immediate);
}