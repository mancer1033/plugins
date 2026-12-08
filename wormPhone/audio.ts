import { settings } from "./settings";

interface Track {
    bpm: number;
    wave: OscillatorType;
    leadVol: number;
    lead: number[]; // midi, 0 = пауза, шаг = 1/8
    bass: number[];
}

const TRACKS: Record<string, Track> = {
    chiptune: {
        bpm: 128, wave: "square", leadVol: 0.09,
        lead: [72, 0, 76, 0, 79, 76, 0, 72, 74, 0, 77, 0, 81, 77, 0, 74, 72, 0, 76, 0, 79, 84, 0, 79, 77, 0, 76, 0, 74, 0, 72, 0],
        bass: [48, 0, 48, 0, 55, 0, 55, 0, 50, 0, 50, 0, 57, 0, 57, 0, 48, 0, 48, 0, 55, 0, 55, 0, 53, 0, 53, 0, 55, 0, 55, 0]
    },
    chill: {
        bpm: 92, wave: "triangle", leadVol: 0.17,
        lead: [69, 0, 0, 72, 0, 0, 76, 0, 74, 0, 0, 71, 0, 0, 67, 0, 69, 0, 0, 72, 0, 0, 79, 0, 76, 0, 74, 0, 72, 0, 0, 0],
        bass: [45, 0, 0, 0, 52, 0, 0, 0, 43, 0, 0, 0, 50, 0, 0, 0, 45, 0, 0, 0, 52, 0, 0, 0, 41, 0, 0, 0, 43, 0, 0, 0]
    },
    fast: {
        bpm: 152, wave: "sawtooth", leadVol: 0.06,
        lead: [76, 79, 83, 79, 76, 79, 83, 79, 77, 81, 84, 81, 77, 81, 84, 81, 79, 83, 86, 83, 79, 83, 86, 83, 77, 81, 84, 81, 76, 79, 83, 79],
        bass: [40, 0, 40, 0, 40, 0, 40, 0, 41, 0, 41, 0, 41, 0, 41, 0, 43, 0, 43, 0, 43, 0, 43, 0, 41, 0, 41, 0, 40, 0, 40, 0]
    }
};

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const clamp01 = (n: unknown, d: number) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d;
};

export type Sfx = "open" | "close" | "poweron" | "poweroff" | "start" | "turn" | "eat" | "die" | "record" | "pause";

export class WormAudio {
    private ctx: AudioContext | null = null;
    private noise: AudioBuffer | null = null;
    private musicGain: GainNode | null = null;
    private timer: number | null = null;
    private nextTime = 0;
    private step = 0;
    private html: HTMLAudioElement | null = null;

    /** Нужно вызывать из пользовательского клика, иначе браузер не даст играть звук. */
    unlock() {
        if (!this.ctx) {
            const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
            this.ctx = new AC();
        }
        if (this.ctx.state === "suspended") void this.ctx.resume();
    }

    private get sfxVol() {
        return settings.store.sfxEnabled ? clamp01(settings.store.sfxVolume, 0.6) : 0;
    }

    private getNoise(c: AudioContext) {
        if (!this.noise) {
            const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            this.noise = buf;
        }
        return this.noise;
    }

    private tone(f0: number, f1: number, dur: number, type: OscillatorType, vol: number, delay = 0) {
        const c = this.ctx;
        const v = this.sfxVol * vol;
        if (!c || v <= 0) return;
        const t = c.currentTime + delay;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(v, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(c.destination);
        o.start(t);
        o.stop(t + dur + 0.03);
    }

    private whoosh(dur: number, f0: number, f1: number, vol: number, delay = 0) {
        const c = this.ctx;
        const v = this.sfxVol * vol;
        if (!c || v <= 0) return;
        const t = c.currentTime + delay;
        const src = c.createBufferSource();
        src.buffer = this.getNoise(c);
        src.loop = true;
        const bp = c.createBiquadFilter();
        bp.type = "bandpass";
        bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(f0, t);
        bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(v, t + dur * 0.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(c.destination);
        src.start(t);
        src.stop(t + dur + 0.05);
    }

    sfx(name: Sfx) {
        if (!this.ctx) return;
        switch (name) {
            case "open":
                this.whoosh(0.55, 300, 2000, 0.55);
                this.tone(140, 60, 0.14, "sine", 0.6, 0.6);
                break;
            case "close":
                this.whoosh(0.5, 2000, 250, 0.5);
                break;
            case "poweron":
                this.tone(300, 1200, 0.25, "sine", 0.3);
                this.tone(660, 660, 0.09, "square", 0.18, 0.12);
                this.tone(990, 990, 0.14, "square", 0.18, 0.22);
                break;
            case "poweroff":
                this.tone(990, 220, 0.35, "sine", 0.3);
                break;
            case "start":
                [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.1, "square", 0.2, i * 0.07));
                break;
            case "turn":
                this.tone(520, 420, 0.04, "square", 0.08);
                break;
            case "eat":
                this.tone(660, 990, 0.09, "square", 0.3);
                this.tone(990, 1320, 0.1, "square", 0.25, 0.07);
                break;
            case "die":
                this.tone(320, 60, 0.55, "sawtooth", 0.35);
                this.whoosh(0.3, 900, 120, 0.3);
                break;
            case "record":
                [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.14, "square", 0.22, 0.25 + i * 0.1));
                break;
            case "pause":
                this.tone(400, 300, 0.07, "triangle", 0.3);
                break;
        }
    }

    // ───────────── Музыка ─────────────

    startMusic() {
        this.stopMusic();
        if (!settings.store.musicEnabled) return;
        const url = (settings.store.musicUrl ?? "").trim();
        if (url) {
            const a = new Audio(url);
            a.loop = true;
            a.volume = clamp01(settings.store.musicVolume, 0.3);
            this.html = a;
            a.play().catch(() => {
                // ссылка не открылась (например, CSP Discord) — играем встроенную мелодию
                if (this.html === a) {
                    this.html = null;
                    this.startSynth();
                }
            });
            return;
        }
        this.startSynth();
    }

    private startSynth() {
        const c = this.ctx;
        if (!c) return;
        this.musicGain = c.createGain();
        this.musicGain.gain.value = 0;
        this.musicGain.connect(c.destination);
        this.nextTime = c.currentTime + 0.1;
        this.step = 0;
        this.timer = window.setInterval(() => this.pump(), 60);
        this.pump();
    }

    private pump() {
        const c = this.ctx;
        const out = this.musicGain;
        if (!c || !out) return;
        out.gain.setTargetAtTime(clamp01(settings.store.musicVolume, 0.3) * 0.8, c.currentTime, 0.05);
        const tr = TRACKS[settings.store.musicTrack as string] ?? TRACKS.chiptune;
        const stepDur = 60 / tr.bpm / 2;
        while (this.nextTime < c.currentTime + 0.25) {
            this.scheduleStep(this.step, this.nextTime, tr, stepDur);
            this.nextTime += stepDur;
            this.step = (this.step + 1) % tr.lead.length;
        }
    }

    private scheduleStep(step: number, t: number, tr: Track, stepDur: number) {
        const l = tr.lead[step];
        if (l) this.mTone(midi(l), midi(l), stepDur * 0.9, tr.wave, tr.leadVol, t);
        const b = tr.bass[step];
        if (b) this.mTone(midi(b), midi(b), stepDur * 1.8, "triangle", 0.22, t);
        if (step % 8 === 0) this.mTone(150, 45, 0.18, "sine", 0.35, t);
        if (step % 2 === 1) this.mHat(t);
    }

    private mTone(f0: number, f1: number, dur: number, type: OscillatorType, vol: number, t: number) {
        const c = this.ctx;
        const out = this.musicGain;
        if (!c || !out) return;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + dur + 0.05);
    }

    private mHat(t: number) {
        const c = this.ctx;
        const out = this.musicGain;
        if (!c || !out) return;
        const src = c.createBufferSource();
        src.buffer = this.getNoise(c);
        const hp = c.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 7000;
        const g = c.createGain();
        g.gain.setValueAtTime(0.05, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.06);
    }

    stopMusic() {
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.musicGain && this.ctx) {
            const g = this.musicGain;
            this.musicGain = null;
            g.gain.cancelScheduledValues(0);
            g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
            setTimeout(() => g.disconnect(), 700);
        }
        if (this.html) {
            const a = this.html;
            this.html = null;
            let v = a.volume;
            const id = window.setInterval(() => {
                v -= 0.05;
                if (v <= 0) {
                    clearInterval(id);
                    a.pause();
                } else a.volume = v;
            }, 30);
        }
    }

    dispose() {
        this.stopMusic();
        const c = this.ctx;
        this.ctx = null;
        this.noise = null;
        if (c) setTimeout(() => void c.close().catch(() => { }), 800);
    }
}

export const wormAudio = new WormAudio();
