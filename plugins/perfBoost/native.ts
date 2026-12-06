/*
 * PerfBoost — нативная часть (выполняется в главном процессе Electron).
 *
 * Быстрое скачивание вложений: файл режется на куски по 4 МБ, и несколько соединений качают их параллельно
 * (HTTP Range). Куски пишутся сразу на диск, поэтому большие файлы не копятся в памяти.
 * Скачивание идёт в папку «Загрузки». Если сервер не поддерживает Range, файл маленький или что-то пошло не так,
 * плагин вернёт причину, и обычное скачивание Discord сработает как раньше.
 */

import { app, IpcMainInvokeEvent, shell } from "electron";
import { access, open, unlink } from "fs/promises";
import { basename, join, parse, resolve, sep } from "path";

// скачивать разрешаем только с CDN Discord
const ALLOWED_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const SEGMENT = 4 * 1024 * 1024;

export interface DownloadResult {
    ok: boolean;
    reason?: string; // "host" | "norange" | "small" | текст ошибки
    path?: string;
    bytes?: number;
    ms?: number;
}

function safeName(name: string): string {
    const base = basename(name)
        // eslint-disable-next-line no-control-regex
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .trim()
        .slice(0, 150);
    return base || "file";
}

async function exists(path: string): Promise<boolean> {
    try {
        await access(path);
        return true;
    } catch {
        return false;
    }
}

// Не затираем существующие файлы: file.zip → file (1).zip
async function uniquePath(dir: string, name: string): Promise<string> {
    const { name: stem, ext } = parse(name);
    for (let i = 0; i < 1000; i++) {
        const candidate = join(dir, i === 0 ? name : `${stem} (${i})${ext}`);
        if (!(await exists(candidate))) return candidate;
    }
    return join(dir, `${Date.now()}_${name}`);
}

async function fetchSegment(url: string, from: number, to: number): Promise<Buffer> {
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
            if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length !== to - from + 1) throw new Error("Неполный кусок");
            return buf;
        } catch (e) {
            if (attempt >= 3) throw e;
            await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
        }
    }
}

export async function fastDownload(
    _: IpcMainInvokeEvent,
    url: string,
    filename: string,
    connections: number,
    minBytes: number
): Promise<DownloadResult> {
    let path = "";

    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
            return { ok: false, reason: "host" };
        }

        // Пробный запрос одного байта: узнаём полный размер и поддержку Range
        const probe = await fetch(url, { headers: { Range: "bytes=0-0" } });
        await probe.arrayBuffer().catch(() => undefined);
        const match = probe.status === 206 ? /\/(\d+)\s*$/.exec(probe.headers.get("content-range") ?? "") : null;
        const total = match ? Number(match[1]) : 0;

        if (!total) return { ok: false, reason: "norange" };
        if (total < minBytes) return { ok: false, reason: "small" };

        path = await uniquePath(app.getPath("downloads"), safeName(filename));
        const started = Date.now();
        const handle = await open(path, "w");

        try {
            const segments = Math.ceil(total / SEGMENT);
            const workers = Math.max(1, Math.min(Math.floor(connections) || 1, 16, segments));
            let next = 0;
            let failed = false;

            const worker = async () => {
                while (!failed) {
                    const i = next++;
                    if (i >= segments) return;

                    const from = i * SEGMENT;
                    const to = Math.min(total - 1, from + SEGMENT - 1);
                    try {
                        const buf = await fetchSegment(url, from, to);
                        await handle.write(buf, 0, buf.length, from);
                    } catch (e) {
                        failed = true;
                        throw e;
                    }
                }
            };

            // ждём все потоки, прежде чем закрывать файл
            const results = await Promise.allSettled(Array.from({ length: workers }, worker));
            const rejected = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
            if (rejected) throw rejected.reason;
        } finally {
            await handle.close();
        }

        return { ok: true, path, bytes: total, ms: Date.now() - started };
    } catch (e) {
        if (path) await unlink(path).catch(() => undefined);
        return { ok: false, reason: String(e) };
    }
}

// Показать файл в проводнике — только если он лежит в папке «Загрузки»
export function showInFolder(_: IpcMainInvokeEvent, path: string): void {
    const dir = resolve(app.getPath("downloads"));
    const file = resolve(path);
    if (file.startsWith(dir + sep)) shell.showItemInFolder(file);
}
