// Значок «разработчик» рядом с ником автора.
// Регистрируется на верхнем уровне модуля, поэтому работает у всех, у кого лежит
// хотя бы один из этих плагинов, — даже если сам плагин выключен в настройках.
import * as Badges from "@api/Badges";

// ВСТАВЬ СВОЙ Discord ID (ПКМ по себе → «Копировать ID пользователя»).
const DEV_ID = "1465379006923800616";

const DESCRIPTION = "Разработчик этих кастомных плагинов";

const ICON = "data:image/svg+xml," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>" +
    "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
    "<stop offset='0' stop-color='#5865F2'/><stop offset='1' stop-color='#EB459E'/></linearGradient></defs>" +
    "<circle cx='12' cy='12' r='12' fill='url(#g)'/>" +
    "<path d='M9.5 8 5.5 12l4 4M14.5 8l4 4-4 4M13 7l-2 10' fill='none' stroke='#fff' " +
    "stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>"
);

// Один и тот же файл лежит в каждом плагине; флаг не даёт добавить значок дважды.
const FLAG = Symbol.for("custom-plugins.dev-badge");
const g = globalThis as any;

if (/^\d{15,}$/.test(DEV_ID) && !g[FLAG]) {
    const add = (Badges as any).addProfileBadge;
    if (typeof add === "function") {
        try {
            add({
                key: "custom-plugins-dev",
                description: DESCRIPTION,
                iconSrc: ICON,
                shouldShow: ({ userId }: { userId: string; }) => userId === DEV_ID
            });
            g[FLAG] = true;
        } catch (e) {
            console.error("[devBadge] не удалось добавить значок", e);
        }
    }
}

export { };
