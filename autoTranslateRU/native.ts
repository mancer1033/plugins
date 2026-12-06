// @ts-nocheck
import { IpcMainInvokeEvent } from "electron";

// Перевод идёт из основного процесса Discord, чтобы не упираться в защиту страницы (CSP).
// На сервер Google Translate уходит только текст переводимого сообщения.
export async function translate(_: IpcMainInvokeEvent, text: string): Promise<{ text: string | null; src: string; status: number; error?: string; }> {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 8000);

    try {
        const url =
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=" +
            encodeURIComponent(text);
        const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0" } });
        if (!res.ok) return { text: null, src: "", status: res.status };

        const data = await res.json();
        const out = Array.isArray(data?.[0]) ? data[0].map((part: any) => part?.[0] ?? "").join("") : "";
        return { text: out || null, src: typeof data?.[2] === "string" ? data[2] : "", status: 200 };
    } catch (e) {
        return { text: null, src: "", status: 0, error: String(e?.message ?? e) };
    } finally {
        clearTimeout(timeout);
    }
}
