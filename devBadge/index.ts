import * as Badges from "@api/Badges";
import definePlugin from "@utils/types";

// Значок разработчика рядом с ником автора. Плагин обязательный: его нельзя выключить.
const DEV_ID = "1465379006923800616";

const ICON = "data:image/svg+xml," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>" +
    "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
    "<stop offset='0' stop-color='#5865F2'/><stop offset='1' stop-color='#EB459E'/></linearGradient></defs>" +
    "<circle cx='12' cy='12' r='12' fill='url(#g)'/>" +
    "<path d='M9.5 8 5.5 12l4 4M14.5 8l4 4-4 4M13 7l-2 10' fill='none' stroke='#fff' " +
    "stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>"
);

const badge: any = {
    id: "custom-plugins-dev",
    key: "custom-plugins-dev",
    name: "Разработчик плагинов",
    label: "Разработчик плагинов",
    description: "Разработчик этих кастомных плагинов",
    iconSrc: ICON,
    position: (Badges as any).BadgePosition?.START,
    shouldShow: (info: any) => info?.userId === DEV_ID
};

export default definePlugin({
    name: "DevBadge",
    description: "Показывает значок разработчика кастомных плагинов рядом с ником автора",
    authors: [{ name: "dev", id: BigInt(DEV_ID) }],
    required: true,

    start() {
        try {
            (Badges as any).addProfileBadge(badge);
        } catch (e) {
            console.error("[DevBadge] не удалось добавить значок", e);
        }
    },

    stop() {
        try {
            (Badges as any).removeProfileBadge(badge);
        } catch { }
    }
});
