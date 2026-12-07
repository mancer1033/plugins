// Чистые функции без зависимостей: чистка текста сообщения и определение «это английский?»

const STOP = new Set((
    "the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all " +
    "would there their what so up out if about who get which go me when make can like time no just him know take people into year your good " +
    "some could them see other than then now look only come its over think also back after use two how our work first well way even new want " +
    "because any these give day most us is are was were been has had did does am im dont thats its lol yeah yes hey hello thanks please " +
    "really very much more here where why too still going got need should let see right never always something nothing everyone"
).split(" "));

/** Убирает то, что переводить не нужно: код, ссылки, упоминания, эмодзи, разметку */
export function stripMarkup(text: string): string {
    return text
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/`[^`\n]*`/g, " ")
        .replace(/https?:\/\/\S+/g, " ")
        .replace(/<(?:@[!&]?|#|a?:\w+:)\d*>/g, " ")
        .replace(/<a?:\w+:\d+>/g, " ")
        .replace(/:[a-z0-9_]{2,}:/gi, " ")
        .replace(/[*_~|>#]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

export interface Stats { lat: number; cyr: number; other: number; words: string[]; }

export function letterStats(text: string): Stats {
    let lat = 0, cyr = 0, other = 0;
    for (const ch of text) {
        if (/[A-Za-z]/.test(ch)) lat++;
        else if (/[А-Яа-яЁё]/.test(ch)) cyr++;
        else if (/\p{L}/u.test(ch)) other++;
    }
    return { lat, cyr, other, words: (text.toLowerCase().match(/[a-z']+/g) ?? []) };
}

/** Похоже ли на английский текст, который нужно перевести на русский */
export function looksEnglish(text: string, minLetters = 8): boolean {
    const clean = stripMarkup(text);
    const { lat, cyr, other, words } = letterStats(clean);
    const letters = lat + cyr + other;
    if (letters < minLetters || lat === 0) return false;
    if (cyr / letters > 0.2 || other / letters > 0.2) return false;

    const hits = words.filter(w => STOP.has(w.replace(/'/g, ""))).length;
    if (words.length < 2) return false;
    return hits / words.length >= 0.2 || (words.length >= 6 && hits >= 2);
}

/** Режим «любой язык»: текст не на русском (язык определит сам переводчик) */
export function looksForeign(text: string, minLetters = 8): boolean {
    const clean = stripMarkup(text);
    const { lat, cyr, other } = letterStats(clean);
    const letters = lat + cyr + other;
    if (letters < minLetters) return false;
    return cyr / letters < 0.3;
}

export function hashText(text: string): string {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + "." + text.length;
}

// Куски сообщения, которые переводить нельзя: код, ссылки, упоминания, эмодзи сервера, метки времени
const PROTECTED = /(```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+|<(?:@[!&]?|#)\d+>|<a?:\w+:\d+>|<t:\d+(?::[a-zA-Z])?>|:[a-z0-9_]{2,}:)/gi;

export interface Part { text: string; protected: boolean; }

/** Делит сообщение на обычный текст и защищённые куски (их потом вставим обратно как есть) */
export function splitProtected(content: string): Part[] {
    return content.split(PROTECTED).map((text, i) => ({ text, protected: i % 2 === 1 })).filter(p => p.text !== "");
}

/** Есть ли в куске что переводить: хотя бы 2 буквы и это не в основном кириллица */
export function needsTranslation(text: string): boolean {
    const { lat, cyr, other } = letterStats(text);
    const letters = lat + cyr + other;
    return letters >= 2 && cyr / letters < 0.5;
}
