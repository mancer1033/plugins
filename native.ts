// @ts-nocheck
import { IpcMainInvokeEvent } from "electron";

// Перевод идёт из основного процесса Discord, чтобы не упираться в защиту страницы (CSP).
// На сервер уходит только публичный текст описания плагина.
// Пробуем несколько бесплатных сервисов по очереди: если один заблокирован или не отвечает, берём следующий.

type Result = { text: string | null; status: number; provider?: string; error?: string; };

async function getJson(url: string, ms = 8000) {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), ms);
    try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0" } });
        if (!res.ok) return { status: res.status, data: null };
        return { status: 200, data: await res.json() };
    } catch (e) {
        return { status: 0, data: null, error: String(e?.cause?.code ?? e?.message ?? e) };
    } finally {
        clearTimeout(timeout);
    }
}

const PROVIDERS = [
    {
        name: "Google",
        async run(text: string) {
            const r = await getJson(
                "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=" + encodeURIComponent(text)
            );
            const out = Array.isArray(r.data?.[0]) ? r.data[0].map((p: any) => p?.[0] ?? "").join("").trim() : "";
            return { ...r, text: out || null };
        },
    },
    {
        name: "MyMemory",
        async run(text: string) {
            if (text.length > 450) return { status: 0, text: null };
            const r = await getJson("https://api.mymemory.translated.net/get?langpair=en|ru&q=" + encodeURIComponent(text));
            const out = r.data?.responseStatus === 200 ? String(r.data?.responseData?.translatedText ?? "").trim() : "";
            return { ...r, text: out || null };
        },
    },
    {
        name: "Lingva",
        async run(text: string) {
            const r = await getJson("https://lingva.ml/api/v1/en/ru/" + encodeURIComponent(text));
            const out = String(r.data?.translation ?? "").trim();
            return { ...r, text: out || null };
        },
    },
];

export async function translateText(_: IpcMainInvokeEvent, text: string): Promise<Result> {
    let last: Result = { text: null, status: 0 };
    for (const p of PROVIDERS) {
        const r: any = await p.run(text);
        if (r.text) return { text: r.text, status: 200, provider: p.name };
        // 429/503 важнее остальных: по ним клиент решает, что нужно подождать
        if (!last.status || r.status === 429 || r.status === 503) last = { text: null, status: r.status, provider: p.name, error: r.error };
    }
    return last;
}
