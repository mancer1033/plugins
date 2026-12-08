/*
 * NoNitroClips — Equicord userplugin
 * Разблокирует на клиенте опции клипов, закрытые за Nitro
 * (длина клипа, качество, fps и т.п.). Клипы хранятся локально,
 * поэтому проверка делается только в интерфейсе клиента.
 *
 * Установка: положить папку в src/userplugins/noNitroClips/
 * затем `pnpm build` и перезапустить Discord, включить плагин.
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { UserStore } from "@webpack/common";

const settings = definePluginSettings({
    spoofPremium: {
        type: OptionType.BOOLEAN,
        description: "Показывать клиенту, что у тебя есть Nitro (premiumType = 2)",
        default: true,
        restartNeeded: false
    },
    debug: {
        type: OptionType.BOOLEAN,
        description: "Логировать в консоль, когда подменяется пользователь",
        default: false
    }
});

// Кэш обёрток, чтобы useStateFromStores не уходил в бесконечный ререндер
const wrapCache = new WeakMap<object, object>();

let originalGetCurrentUser: ((...args: any[]) => any) | null = null;

/*
 * Вместо Proxy используем Object.create(user): новый объект наследует всё
 * от оригинала через прототип, а premiumType перекрывается собственным
 * геттером. Так нет проблем с read-only / non-configurable свойствами
 * (например isStaff), на которых падает Proxy.
 */
function wrapUser(user: any) {
    if (!user || typeof user !== "object") return user;

    let wrapped = wrapCache.get(user);
    if (!wrapped) {
        try {
            wrapped = Object.create(user, {
                premiumType: {
                    configurable: true,
                    enumerable: true,
                    get: () => (settings.store.spoofPremium ? 2 : user.premiumType)
                }
            });
            wrapCache.set(user, wrapped!);
            if (settings.store.debug) console.log("[NoNitroClips] user wrapped", user.id);
        } catch (e) {
            console.error("[NoNitroClips] wrap failed, returning original user", e);
            return user;
        }
    }
    return wrapped;
}

export default definePlugin({
    name: "NoNitroClips",
    description: "Открывает Nitro-опции клипов (длина, качество, fps) без подписки",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        originalGetCurrentUser = UserStore.getCurrentUser;
        UserStore.getCurrentUser = function (...args: any[]) {
            return wrapUser(originalGetCurrentUser!.apply(this, args));
        };
    },

    stop() {
        if (originalGetCurrentUser) {
            UserStore.getCurrentUser = originalGetCurrentUser;
            originalGetCurrentUser = null;
        }
    },

    /*
     * Если подмена premiumType не сработала (Discord проверяет Nitro
     * в другом месте), добавь точечный патч сюда. Найти нужный модуль:
     *   1. Включи Equicord Dev -> Ctrl+Shift+I (DevTools)
     *   2. Открой Настройки -> Клипы
     *   3. В консоли: Vencord.Webpack.search("clips")  /  search("isPremium")
     *   4. Найди функцию, которая возвращает false без Nitro, и пропиши:
     *
     * patches: [{
     *     find: "<уникальная строка из модуля>",
     *     replacement: {
     *         match: /<кусок кода проверки>/,
     *         replace: "true"
     *     }
     * }]
     */
});