import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findStoreLazy } from "@webpack";

// В актуальном Discord хранилище называется QuestStore (единственное число).
// На старых сборках оно встречалось как QuestsStore — оставляем совместимость.
const QuestStore = findStoreLazy("QuestStore");
const LegacyQuestsStore = findStoreLazy("QuestsStore");

function getQuestsMap(): Map<string, any> | undefined {
    for (const store of [QuestStore, LegacyQuestsStore]) {
        try {
            const quests = (store as any)?.quests;
            if (quests instanceof Map) return quests;
        } catch {
            // Это имя хранилища отсутствует в данной версии Discord — проверяем следующее.
        }
    }
    return undefined;
}

const settings = definePluginSettings({
    command: {
        type: OptionType.STRING,
        description: "Код/команда, которая выполнится после принятия квеста",
        default: "",
        multiline: true
    },
    delay: {
        type: OptionType.NUMBER,
        description: "Задержка перед запуском (мс)",
        default: 1000
    },
    execute: {
        type: OptionType.BOOLEAN,
        description: "Выполнять код (выключено = только вывести в консоль)",
        default: true
    },
    rerunOnStart: {
        type: OptionType.BOOLEAN,
        description: "При перезаходе проверять незавершённые квесты и запускать команду снова",
        default: true
    },
    showButton: {
        type: OptionType.BOOLEAN,
        description: "Показывать кнопку «Старт» в плитках принятых заданий",
        default: true
    }
});

const BTN_ATTR = "data-quest-autorun-btn";
const BUTTON_SELECTOR = 'button, [role="button"]';
// запасной вариант, если плитка не найдена по id: ищем кнопку по тексту
const ACCEPTED_TEXTS = ["задание принято", "quest accepted"];

const ranFor = new Set<string>();
let startupChecked = false;
let retryTimer: ReturnType<typeof setInterval> | null = null;
let observer: MutationObserver | null = null;
let rafId = 0;
let updateTimer: ReturnType<typeof setTimeout> | null = null;
let observing = false;
let fallbackAt = 0;
let fallbackTargets: Target[] = [];

interface Injected {
    anchor: HTMLElement;      // элемент, после которого вставлена наша кнопка
    parent: HTMLElement;      // ряд с кнопками
    parentCss: string;
    childCss: Map<HTMLElement, string>;
}
// наша кнопка -> исходные стили, чтобы вернуть всё как было
const injected = new Map<HTMLElement, Injected>();

function runCommand(reason: string, questId?: string, customDelay?: number) {
    const { command, delay, execute } = settings.store;
    if (!command.trim()) {
        console.warn("[QuestAutoRun] Команда пустая — заполни её в настройках плагина");
        return;
    }

    setTimeout(() => {
        console.log(`[QuestAutoRun] ${reason}${questId ? ` (${questId})` : ""}, запускаю:\n${command}`);

        if (!execute) return;
        try {
            // eslint-disable-next-line no-eval
            (0, eval)(command);
        } catch (err) {
            console.error("[QuestAutoRun] Ошибка выполнения:", err);
        }
    }, customDelay ?? delay);
}

function isQuestActive(q: any): boolean {
    const status = q?.userStatus;
    if (!status?.enrolledAt) return false;
    if (status.completedAt) return false;
    const expires = q.config?.expiresAt ? new Date(q.config.expiresAt).getTime() : Infinity;
    return expires > Date.now();
}

function getPendingQuests(): any[] {
    const quests = getQuestsMap();
    if (!quests || quests.size === 0) return [];
    return [...quests.values()].filter(isQuestActive);
}

function checkOnStartup() {
    if (startupChecked) return;
    if (!settings.store.rerunOnStart) return;

    const size = getQuestsMap()?.size ?? 0;
    if (size === 0) return;

    startupChecked = true;
    if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
    }

    const pending = getPendingQuests().filter(q => !ranFor.has(q.id));
    if (!pending.length) {
        console.log("[QuestAutoRun] Незавершённых принятых квестов нет");
        return;
    }

    pending.forEach(q => ranFor.add(q.id));
    console.log(`[QuestAutoRun] Найдены незавершённые квесты: ${pending.map(q => q.id).join(", ")}`);
    runCommand("Перезаход: квест принят, но не завершён", pending[0].id);
}

// ---------- Кнопка «Старт» в плитках заданий ----------

interface Target {
    anchor: HTMLElement;
    questId?: string;
}

/** Берёт последнюю кнопку с текстом в плитке (Задание принято / Продолжить 2 мин. / Смотреть видео и т.п.) */
function getTileAnchor(tile: HTMLElement): HTMLElement | null {
    const buttons = [...tile.querySelectorAll<HTMLElement>(BUTTON_SELECTOR)].filter(el => {
        if (el.hasAttribute(BTN_ATTR)) return false;
        if (!(el.textContent ?? "").trim()) return false;      // иконки без текста (play, «···»)
        if (el.querySelector(BUTTON_SELECTOR)) return false;   // контейнеры
        return true;
    });
    let anchor = buttons[buttons.length - 1];
    if (!anchor) return null;

    // если кнопка обёрнута в div с единственным ребёнком — поднимаемся до общего ряда
    while (
        anchor.parentElement &&
        anchor.parentElement !== tile &&
        anchor.parentElement.children.length === 1
    ) {
        anchor = anchor.parentElement;
    }
    return anchor;
}

function findTargets(): Target[] {
    const targets: Target[] = [];

    // основной способ: по плиткам квестов + статус из стора
    document.querySelectorAll<HTMLElement>('[id^="quest-tile-"]').forEach(tile => {
        const questId = tile.id.replace("quest-tile-", "");
        const quest = getQuestsMap()?.get(questId);
        if (!quest || !isQuestActive(quest)) return;

        const anchor = getTileAnchor(tile);
        if (anchor) targets.push({ anchor, questId });
    });

    // запасной способ: кнопка «Задание принято» вне плитки.
    // Это перебор ВСЕХ кнопок на странице, поэтому делаем его не чаще раза в 1.5 с, а между проверками
    // используем прошлый результат (отбрасывая то, что уже убрано из DOM).
    const now = Date.now();
    if (now - fallbackAt > 1500) {
        fallbackAt = now;
        fallbackTargets = [];
        document.querySelectorAll<HTMLElement>(BUTTON_SELECTOR).forEach(el => {
            if (el.hasAttribute(BTN_ATTR)) return;
            if (el.closest('[id^="quest-tile-"]')) return;
            const text = (el.textContent ?? "").trim().toLowerCase();
            if (text.length > 40) return;
            if (ACCEPTED_TEXTS.includes(text)) fallbackTargets.push({ anchor: el });
        });
    }
    for (const t of fallbackTargets) if (t.anchor.isConnected) targets.push(t);

    return targets;
}

function createStartButton(anchor: HTMLElement, questId?: string): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.setAttribute(BTN_ATTR, "1");
    btn.type = "button";
    btn.textContent = "▶ Старт";
    btn.title = "Выполнить команду из настроек QuestAutoRun";

    const radius = getComputedStyle(anchor).borderRadius || "8px";
    Object.assign(btn.style, {
        flex: "0 0 auto",
        padding: "0 14px",
        minHeight: "32px",
        border: "none",
        borderRadius: radius,
        background: "#5865f2",
        color: "#fff",
        fontSize: "14px",
        fontWeight: "600",
        cursor: "pointer",
        whiteSpace: "nowrap"
    } as CSSStyleDeclaration);

    btn.onmouseenter = () => (btn.style.background = "#4752c4");
    btn.onmouseleave = () => (btn.style.background = "#5865f2");

    btn.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        runCommand("Ручной запуск по кнопке", questId, 0);
    };
    return btn;
}

function restore(btn: HTMLElement) {
    const info = injected.get(btn);
    if (info) {
        info.parent.style.cssText = info.parentCss;
        info.childCss.forEach((css, el) => (el.style.cssText = css));
        injected.delete(btn);
    }
    btn.remove();
}

// Есть ли вообще, что показывать: активные принятые квесты или уже вставленные нами кнопки.
// Если нет — плагин ничего не делает и даже не наблюдает за DOM.
function hasWork(): boolean {
    return injected.size > 0 || getPendingQuests().length > 0;
}

function syncObserver() {
    const need = hasWork();
    if (need && !observing && observer) {
        observer.observe(document.body, { childList: true, subtree: true });
        observing = true;
    } else if (!need && observing) {
        observer?.disconnect();
        observing = false;
    }
}

function updateButtons() {
    rafId = 0;
    updateTimer = null;

    if (document.hidden) return;
    if (!hasWork()) {
        syncObserver();
        return;
    }

    const targets = settings.store.showButton ? findTargets() : [];
    const anchors = new Set(targets.map(t => t.anchor));

    // убрать кнопки, у которых пропал/сменился сосед или квест больше не активен
    for (const [btn, info] of [...injected]) {
        const valid =
            btn.isConnected &&
            info.anchor.isConnected &&
            btn.previousElementSibling === info.anchor &&
            anchors.has(info.anchor);
        if (!valid) restore(btn);
    }
    // на случай «осиротевших» кнопок
    document.querySelectorAll<HTMLElement>(`[${BTN_ATTR}]`).forEach(btn => {
        if (!injected.has(btn)) btn.remove();
    });

    for (const { anchor, questId } of targets) {
        const parent = anchor.parentElement;
        if (!parent) continue;
        if (anchor.nextElementSibling?.hasAttribute(BTN_ATTR)) continue; // уже добавлена

        const childCss = new Map<HTMLElement, string>();
        for (const child of Array.from(parent.children) as HTMLElement[]) {
            childCss.set(child, child.style.cssText);
        }
        const info: Injected = { anchor, parent, parentCss: parent.style.cssText, childCss };

        // ряд: [ ... кнопки плитки ... ][ ▶ Старт ]
        if (getComputedStyle(parent).display !== "flex") {
            parent.style.display = "flex";
            parent.style.gap = "8px";
        }
        childCss.forEach((_, el) => (el.style.minWidth = "0"));

        const btn = createStartButton(anchor, questId);
        anchor.insertAdjacentElement("afterend", btn);
        injected.set(btn, info);
    }

    syncObserver();
}

// Обновление не чаще раза в ~400 мс (раньше — на каждый кадр при любом изменении в Discord)
function scheduleUpdate() {
    if (updateTimer) return;
    updateTimer = setTimeout(() => {
        rafId = requestAnimationFrame(updateButtons);
    }, 400);
}

function removeAllButtons() {
    for (const btn of [...injected.keys()]) restore(btn);
    document.querySelectorAll(`[${BTN_ATTR}]`).forEach(b => b.remove());
}

export default definePlugin({
    name: "QuestAutoRun",
    description: "Запускает заданную команду в консоли после принятия квеста, при перезаходе и по кнопке «Старт» в плитках принятых заданий",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        startupChecked = false;

        let tries = 0;
        retryTimer = setInterval(() => {
            checkOnStartup();
            if (startupChecked || ++tries >= 15) {
                clearInterval(retryTimer!);
                retryTimer = null;
            }
        }, 2000);

        observer = new MutationObserver(scheduleUpdate);
        observing = false;
        syncObserver(); // подключаем наблюдение только если есть принятые квесты
        scheduleUpdate();
    },

    stop() {
        if (retryTimer) clearInterval(retryTimer);
        retryTimer = null;
        observer?.disconnect();
        observer = null;
        observing = false;
        if (updateTimer) clearTimeout(updateTimer);
        updateTimer = null;
        fallbackTargets = [];
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        removeAllButtons();
        ranFor.clear();
    },

    flux: {
        QUESTS_ENROLL_SUCCESS(event: { questId?: string; }) {
            if (event?.questId) ranFor.add(event.questId);
            runCommand("Квест принят", event?.questId);
            scheduleUpdate();
        },

        QUESTS_FETCH_CURRENT_QUESTS_SUCCESS() {
            checkOnStartup();
            scheduleUpdate();
        },

        QUESTS_USER_STATUS_UPDATE() {
            scheduleUpdate();
        },

        CONNECTION_OPEN() {
            checkOnStartup();
        }
    }
});