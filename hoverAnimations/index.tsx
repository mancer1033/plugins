/*
 * HoverAnimations — userplugin для Equicord
 *
 * Установка: положи папку `hoverAnimations` в `src/userplugins/`,
 * затем `pnpm build` и `pnpm inject` (или просто пересобери и перезапусти Discord).
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findLazy, findStoreLazy } from "@webpack";
import { FluxDispatcher, GuildStore, SelectedChannelStore, UserStore } from "@webpack/common";

import { CLICK_LIST, CLICK_PERF_LIST, type ClickSettings, refreshClickEffects, startClickEffects, stopClickEffects } from "./clickEffects";
import { PARTICLE_LIST, type ParticleSettings, refreshParticles, startParticles, stopParticles } from "./particles";

const STYLE_ID = "ha-hover-animations-style";

// ───────────────────────────── селекторы ─────────────────────────────

const TARGETS = {
    // весь элемент сервера
    // «ячейка» сервера (иконка + маска-рамка + значки). Размечается из JS (tagCells), поэтому не зависит от
    // названий классов Discord. Сама ячейка стоит на месте, двигается всё внутри неё, кроме «пилюли».
    servers: ["[data-ha-cell]"],
    // участники в голосовых каналах (в списке каналов слева)
    voice: ['[class*="voiceUser_"]', '[data-list-item-id^="voice-users"]'],
    friends: ['[class*="peopleListItem"]'], // строки на странице «Друзья»
    dms: ['[data-list-item-id^="private-channels"]'], // друзья, Nitro, магазин, личные сообщения
    channels: ['[data-list-item-id^="channels___"]'],
    members: ['[data-list-item-id^="members"]'],
    settingsTabs: ['[class*="sidebarRegion"] [role="tab"]'],
    buttons: ['[class*="toolbar"] [role="button"]', '[class*="panels_"] button']
};

// самый внешний элемент-аватарка (без вложенных дублей)
const AVATAR = '[class*="avatar_"]:not([class*="avatar_"] [class*="avatar_"])';

// Рамки аватарок (avatar decoration) — отдельный элемент рядом с аватаркой. Если двигать только саму
// аватарку, рамка остаётся на месте и перекрывает её. Поэтому двигаем ближайшую обёртку, внутри которой
// лежат И аватарка, И рамка; а если рамки нет — саму аватарку (но не вложенную в такую обёртку, чтобы не удвоить).
const DECORATED = '[class*="avatarDecoration"]';
const CHAT_AVATARS = [
    `[class*="message_"] :has(> ${DECORATED})`,
    `[class*="message_"] ${AVATAR}:not(:has(> ${DECORATED}), :has(> ${DECORATED}) *)`
];

const PAGE_SELECTOR = 'main[class*="chatContent"], [class*="peopleColumn"]';

// ───────────────────────────── кривые плавности ─────────────────────────────

// Мягкое замедление в конце (easeOutCubic) без «отскока» — движение не выглядит дёрганым.
// Если хочется лёгкую пружинку, замени на "cubic-bezier(.34, 1.25, .64, 1)".
const HOVER_EASE = "cubic-bezier(.33, 1, .68, 1)";
// Для окон/меню: быстрый, но мягкий выезд.
const OPEN_EASE = "cubic-bezier(.22, 1, .36, 1)";

// ───────────────────────────── hover-анимации ─────────────────────────────

// анимации на transition (плавный переход)
const HOVER_TRANSITIONS: Record<string, string> = {
    scale: "transform: scale(calc(1 + 0.12 * var(--ha-i)))",
    lift: "transform: translateY(calc(-3px * var(--ha-i)))",
    slide: "transform: translateX(calc(5px * var(--ha-i)))",
    tilt: "transform: rotate(calc(6deg * var(--ha-i)))",
    pop: "transform: translateY(calc(-2px * var(--ha-i))) scale(calc(1 + 0.08 * var(--ha-i)))",
    glow: "filter: brightness(1.15) drop-shadow(0 0 calc(5px * var(--ha-i)) var(--ha-glow))"
};

// анимации на @keyframes (один раз проигрываются при наведении)
const HOVER_KEYFRAMES_CSS = `
@keyframes ha-hover-bounce {
    0%, 100% { transform: translateY(0); }
    40% { transform: translateY(calc(-8px * var(--ha-i))); }
    70% { transform: translateY(calc(-3px * var(--ha-i))); }
}
@keyframes ha-hover-shake {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(calc(-4px * var(--ha-i))); }
    40% { transform: translateX(calc(4px * var(--ha-i))); }
    60% { transform: translateX(calc(-3px * var(--ha-i))); }
    80% { transform: translateX(calc(3px * var(--ha-i))); }
}
@keyframes ha-hover-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(calc(1 + 0.15 * var(--ha-i))); }
}
@keyframes ha-hover-wobble {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(calc(-8deg * var(--ha-i))); }
    75% { transform: rotate(calc(8deg * var(--ha-i))); }
}
@keyframes ha-hover-jelly {
    0%, 100% { transform: scale(1, 1); }
    30% { transform: scale(calc(1 + 0.2 * var(--ha-i)), calc(1 - 0.15 * var(--ha-i))); }
    50% { transform: scale(calc(1 - 0.1 * var(--ha-i)), calc(1 + 0.12 * var(--ha-i))); }
    70% { transform: scale(calc(1 + 0.05 * var(--ha-i)), calc(1 - 0.04 * var(--ha-i))); }
}
@keyframes ha-hover-swing {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(calc(15deg * var(--ha-i))); }
    50% { transform: rotate(calc(-10deg * var(--ha-i))); }
    75% { transform: rotate(calc(5deg * var(--ha-i))); }
}
@keyframes ha-hover-spin {
    from { transform: rotate(0); }
    to { transform: rotate(360deg); }
}
`;

const HOVER_LIST: [string, string][] = [
    ["scale", "Увеличение"],
    ["lift", "Подъём вверх"],
    ["slide", "Сдвиг вправо"],
    ["tilt", "Наклон"],
    ["pop", "Подскок + увеличение"],
    ["glow", "Свечение"],
    ["bounce", "Прыжок"],
    ["shake", "Тряска"],
    ["pulse", "Пульсация"],
    ["wobble", "Покачивание"],
    ["jelly", "Желе"],
    ["swing", "Маятник"],
    ["spin", "Вращение"]
];

// только для серверов: эффект Dock из macOS — иконки рядом с курсором тоже увеличиваются
const SERVER_HOVER_LIST: [string, string][] = [
    ["dock", "Dock как в macOS (соседние иконки тоже увеличиваются)"],
    ...HOVER_LIST
];

// ───────────────────────────── анимации открытия ─────────────────────────────

const OPEN: Record<string, Keyframe[]> = {
    fade: [{ opacity: 0 }, { opacity: 1 }],
    zoom: [
        { opacity: 0, transform: "scale(0.9)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    slideUp: [
        { opacity: 0, transform: "translateY(24px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    slideDown: [
        { opacity: 0, transform: "translateY(-24px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    slideLeft: [
        { opacity: 0, transform: "translateX(32px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideRight: [
        { opacity: 0, transform: "translateX(-32px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    flip: [
        { opacity: 0, transform: "perspective(800px) rotateX(-20deg)" },
        { opacity: 1, transform: "perspective(800px) rotateX(0)" }
    ],
    // раньше тут был filter: blur(10px) — на целом окне это считается на процессоре каждый кадр и сильно тормозит.
    // Ключ "blur" оставлен, чтобы сохранённые настройки не сломались; вместо размытия — проявление с лёгким приближением.
    blur: [
        { opacity: 0, transform: "scale(1.04)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    bounce: [
        { opacity: 0, transform: "scale(0.7)" },
        { offset: 0.65, opacity: 1, transform: "scale(1.04)" },
        { opacity: 1, transform: "scale(1)" }
    ]
};

const OPEN_LIST: [string, string][] = [
    ["fade", "Плавное появление"],
    ["zoom", "Приближение"],
    ["slideUp", "Снизу вверх"],
    ["slideDown", "Сверху вниз"],
    ["slideLeft", "Справа налево"],
    ["slideRight", "Слева направо"],
    ["flip", "Переворот"],
    ["blur", "Проявление с приближением"],
    ["bounce", "Пружина"]
];

// ───────────────────────────── анимации сообщений ─────────────────────────────
//
// Играются ТОЛЬКО для нового сообщения в открытом сейчас чате (ЛС, группа или сервер), и только пока окно видно.
// Анимируется целиком строка сообщения (аватарка, ник, текст, вложения). Используется transform/opacity —
// это считается на видеокарте и почти не нагружает процессор.

const MESSAGE_ANIMS: Record<string, Keyframe[]> = {
    slideRight: [
        { opacity: 0, transform: "translateX(-36px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideLeft: [
        { opacity: 0, transform: "translateX(36px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideUp: [
        { opacity: 0, transform: "translateY(18px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    drop: [
        { opacity: 0, transform: "translateY(-18px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    fade: [{ opacity: 0 }, { opacity: 1 }],
    zoom: [
        { opacity: 0, transform: "scale(0.92)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    pop: [
        { opacity: 0, transform: "scale(0.85)" },
        { offset: 0.6, opacity: 1, transform: "scale(1.03)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    elastic: [
        { opacity: 0, transform: "translateX(-50px) scaleX(0.92)" },
        { offset: 0.65, opacity: 1, transform: "translateX(6px) scaleX(1.01)" },
        { opacity: 1, transform: "translateX(0) scaleX(1)" }
    ],
    skew: [
        { opacity: 0, transform: "translateX(-40px) skewX(-14deg)" },
        { opacity: 1, transform: "translateX(0) skewX(0deg)" }
    ],
    swing: [
        { opacity: 0, transform: "translateX(-24px) rotate(-3deg)" },
        { opacity: 1, transform: "translateX(0) rotate(0deg)" }
    ],
    flip: [
        { opacity: 0, transform: "perspective(700px) rotateX(-35deg) translateY(10px)" },
        { opacity: 1, transform: "perspective(700px) rotateX(0deg) translateY(0)" }
    ],
    blur: [ // вместо filter: blur (тормозит) — проявление с лёгким приближением
        { opacity: 0, transform: "scale(1.06)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    wipe: [
        { opacity: 0.3, clipPath: "inset(0 100% 0 0)" },
        { opacity: 1, clipPath: "inset(0 0% 0 0)" }
    ]
};

const MESSAGE_LIST: [string, string][] = [
    ["slideRight", "Слева направо"],
    ["slideLeft", "Справа налево"],
    ["slideUp", "Снизу вверх"],
    ["drop", "Сверху вниз"],
    ["fade", "Плавное появление"],
    ["zoom", "Приближение"],
    ["pop", "Пружинка"],
    ["elastic", "Резинка слева направо"],
    ["skew", "Скос слева направо"],
    ["swing", "Покачивание"],
    ["flip", "Переворот"],
    ["blur", "Проявление с приближением"],
    ["wipe", "Раскрытие слева направо"]
];

// ───────────────────────────── настройки ─────────────────────────────

function refresh(): void {
    originsDirty = true;
    needsMeasure = true;
    updateStyle();
    tagSeparator();
    syncDock();
}

const toggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def,
    onChange: refresh
});

const select = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def })),
    onChange: refresh
});

const slider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false,
    onChange: refresh
});

// хелперы для настроек частиц: при изменении перерисовывают только частицы, а не весь плагин
const pToggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def,
    onChange: () => refreshParticles()
});

const pSelect = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def })),
    onChange: () => refreshParticles()
});

const pSlider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false,
    onChange: () => refreshParticles()
});

// хелперы для настроек клика: значения читаются в момент клика, поэтому onChange не нужен
const cToggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def
});

const cSelect = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def }))
});

const cSlider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false
});

const settings = definePluginSettings({
    // ── защита от лагов ──
    openLiteBig: cToggle("🛡 Большие окна и страницы используют лёгкое появление без масштаба и сдвига", true),

    // ── эффекты при клике (по умолчанию ВЫКЛЮЧЕНЫ, как в пользовательском конфиге) ──
    clickEnabled: {
        type: OptionType.BOOLEAN as const,
        description: "🖱 Эффекты при клике (частицы в точке нажатия)",
        default: false,
        onChange: () => refreshClickEffects()
    },
    clickPerformance: cSelect("Клик: ограничение нагрузки (экономный режим снижает FPS и число частиц)", CLICK_PERF_LIST, "eco"),
    clickType: cSelect("Клик: эффект", CLICK_LIST, "snow"),
    clickCount: cSlider("Клик: сколько частиц за один клик", [4, 8, 12, 20, 30, 50, 80], 12),
    clickSize: cSlider("Клик: размер частиц (%, 100 = обычный)", [50, 75, 100, 150, 200], 100),
    clickSpeed: cSlider("Клик: сила разлёта (%, 100 = обычная)", [50, 75, 100, 150, 200], 100),
    clickDuration: cSlider("Клик: сколько живут частицы (мс)", [300, 500, 700, 1000, 1500, 2500], 700),
    clickGravity: cSelect("Клик: как движутся частицы", [
        ["down", "Подлетают и падают вниз"],
        ["none", "Разлетаются и тают (без гравитации)"],
        ["up", "Взлетают вверх"]
    ], "down"),
    clickRing: cToggle("Клик: добавить кольцо-волну", false),
    clickColor: {
        type: OptionType.STRING as const,
        description: "Клик: свой цвет частиц, например #ff4d6d (пусто = родные цвета эффекта)",
        default: ""
    },
    clickButton: cSelect("Клик: на какую кнопку мыши реагировать", [
        ["left", "Только левая"],
        ["any", "Любая"]
    ], "left"),
    clickWhere: cSelect("Клик: где показывать", [
        ["all", "По любому месту"],
        ["interactive", "Только по кнопкам, ссылкам и вкладкам"]
    ], "all"),

    // ── наведение ──
    hoverEnabled: toggle("Анимации при наведении", true),
    serverAnimation: select("Анимация для серверов (иконки слева)", SERVER_HOVER_LIST, "dock"),
    dockRange: slider("Dock: радиус увеличения в пикселях", [40, 60, 80, 100, 140, 200], 60),
    dockSmooth: slider("Dock: плавность (1 = резко и отзывчиво, 5 = очень мягко и «тягуче»)", [1, 2, 3, 4, 5], 3),
    listAnimation: select("Анимация для остальных элементов (вкладки, контакты, голосовые, каналы...)", HOVER_LIST, "slide"),
    hoverSpeed: slider("Скорость анимации при наведении (мс)", [100, 150, 200, 250, 300, 400, 600], 220),
    hoverIntensity: slider("Сила анимации (10 = обычная, 20 = вдвое сильнее)", [3, 5, 10, 12, 15, 20, 30], 12),
    glowColor: {
        type: OptionType.STRING as const,
        description: "Цвет свечения (для анимации «Свечение»), например #5865f2",
        default: "#5865f2",
        onChange: refresh
    },

    // ── что анимировать ──
    animateServers: toggle("Анимировать: серверы", true),
    animateFriends: toggle("Анимировать: список друзей на странице «Друзья» (аватарка + ник вместе)", true),
    animateDms: toggle("Анимировать: вкладки слева (друзья, Nitro, магазин) и личные сообщения/контакты", true),
    animateVoice: toggle("Анимировать: участников в голосовых каналах", true),
    animateChannels: toggle("Анимировать: каналы сервера", true),
    animateMembers: toggle("Анимировать: список участников", true),
    animateChatAvatars: toggle("Анимировать: аватарки в сообщениях чата (вместе с рамками)", false),
    animateSettingsTabs: toggle("Анимировать: вкладки в настройках", true),
    animateButtons: toggle("Анимировать: кнопки (панель сверху, панель пользователя)", false),

    // ── серверы ──
    serverSpacing: slider("Доп. расстояние между иконками серверов (px), чтобы увеличенная иконка не упиралась в соседей", [0, 2, 4, 6, 8, 10, 12, 16], 4),
    dragDebug: toggle("Отладка перетаскивания: после отпускания показывать, куда переставлен сервер", false),
    dragServers: toggle("Перетаскивание серверов: остальные расступаются. Shift при отпускании на сервере — положить в папку", true),

    folderButton: toggle("📁 Кнопка «Создать папку» под разделителем", true),

    // ── голосовое окно ──
    voiceZoom: cToggle("🔍 Приближение участника или демки по клику в голосовом канале", true),

    // ── анимации сообщений (только в открытом чате) ──
    messageEnabled: toggle("Анимации новых сообщений (только в открытом чате: ЛС, группа или сервер)", true),
    messageAnimation: select("Анимация сообщения", MESSAGE_LIST, "slideRight"),
    messageSpeed: slider("Скорость анимации сообщения (мс)", [150, 200, 250, 300, 400, 500], 300),
    messageOwn: toggle("Анимировать и мои сообщения", true),

    // ── анимации открытия ──
    openEnabled: toggle("Анимации при открытии окон", true),
    openAnimation: select("Анимация открытия", OPEN_LIST, "flip"),
    openSpeed: slider("Скорость анимации открытия (мс)", [100, 150, 200, 250, 300, 400, 500, 800], 300),
    openModals: toggle("Открытие: диалоговые окна", true),
    openSettingsWindow: toggle("Открытие: окно настроек", true),
    openPopouts: toggle("Открытие: всплывающие окна (профиль и т.д.)", true),
    openMenus: toggle("Открытие: контекстное меню", true),
    openPages: toggle("Открытие: страницы при переключении (сервер / друзья / ЛС)", true),

    // ── частицы: зимняя обнова (по умолчанию ВЫКЛЮЧЕНЫ) ──
    particlesEnabled: pToggle("❄ Фоновые частицы поверх Discord (по умолчанию выключены)", false),
    particleType: pSelect("Частицы: тип", PARTICLE_LIST, "snow"),
    particleCount: pSlider("Частицы: количество", [20, 40, 80, 120, 200, 300, 500], 80),
    particleSpeed: pSlider("Частицы: скорость (%, 100 = обычная)", [25, 50, 75, 100, 150, 200], 100),
    particleSize: pSlider("Частицы: размер (%, 100 = обычный)", [50, 75, 100, 150, 200], 100),
    particleOpacity: pSlider("Частицы: непрозрачность (%)", [20, 40, 60, 80, 100], 80),
    particleWind: pSelect("Частицы: ветер", [
        ["-80", "Сильный ветер влево"],
        ["-40", "Лёгкий ветер влево"],
        ["0", "Без ветра"],
        ["40", "Лёгкий ветер вправо"],
        ["80", "Сильный ветер вправо"]
    ], "0"),
    particleColor: {
        type: OptionType.STRING as const,
        description: "Частицы: свой цвет, например #ffffff (пусто = родные цвета выбранного типа)",
        default: "",
        onChange: () => refreshParticles()
    },
    particleRate: pSelect("Частицы: частота кадров", [
        ["0", "Как у монитора (самое плавное)"],
        ["60", "60 кадров/с"],
        ["30", "30 кадров/с (экономнее, но с рывками)"]
    ], "0"),
    particleLayer: pSelect("Частицы: где рисовать", [
        ["top", "Поверх всего"],
        ["under", "Под окнами и меню"]
    ], "top"),
    particleFrost: pToggle("Частицы: морозная кайма по краям экрана (для зимы)", false),

    // ── частицы: производительность ──
    particleDetail: pSelect("Частицы: чёткость картинки (ниже = меньше нагрузка)", [
        ["low", "Экономно"],
        ["normal", "Обычная"],
        ["high", "Максимальная (грузит сильнее)"]
    ], "low"),
    particlePauseBlur: pToggle("Частицы: ставить на паузу, пока окно Discord не в фокусе (например, когда ты в игре)", true),
    particleAuto: pToggle("Частицы: автоматически уменьшать количество, если начинает тормозить", true)
});

function getClickSettings(): ClickSettings {
    const s = settings.store;
    return {
        enabled: !!s.clickEnabled,
        type: String(s.clickType),
        count: Number(s.clickCount) || 12,
        size: Number(s.clickSize) || 100,
        speed: Number(s.clickSpeed) || 100,
        duration: Number(s.clickDuration) || 700,
        gravity: String(s.clickGravity),
        color: String(s.clickColor ?? "").trim(),
        ring: !!s.clickRing,
        button: String(s.clickButton),
        where: String(s.clickWhere),
        performance: String(s.clickPerformance)
    };
}

function getParticleSettings(): ParticleSettings {
    const s = settings.store;
    return {
        enabled: !!s.particlesEnabled,
        type: String(s.particleType),
        count: Number(s.particleCount) || 0,
        speed: Number(s.particleSpeed) || 100,
        size: Number(s.particleSize) || 100,
        wind: Number(s.particleWind) || 0,
        opacity: Number(s.particleOpacity) || 80,
        color: String(s.particleColor ?? "").trim(),
        fps: Number(s.particleRate) || 0,
        layer: String(s.particleLayer),
        frost: !!s.particleFrost,
        quality: String(s.particleDetail),
        pauseBlur: !!s.particlePauseBlur,
        auto: !!s.particleAuto
    };
}

// ───────────────────────────── генерация CSS ─────────────────────────────

function keyframesCss(name: string, frames: Keyframe[]): string {
    const body = frames
        .map((f, i) => {
            const offset = (f.offset ?? i / (frames.length - 1)) * 100;
            const decl = Object.entries(f)
                .filter(([k]) => k !== "offset" && k !== "easing" && k !== "composite")
                .map(([k, v]) => `${k.replace(/[A-Z]/g, m => "-" + m.toLowerCase())}: ${v}`)
                .join("; ");
            return `${offset}% { ${decl} }`;
        })
        .join("\n");
    return `@keyframes ${name} {\n${body}\n}`;
}

// Иконки при анимации выезжают за пределы своей «ячейки» (увеличение, Dock-сдвиг). Если у ячейки или
// у любой обёртки над ней (кроме самой прокручиваемой области) стоит overflow: hidden, иконка обрезается
// до узкой полоски. Поэтому снимаем обрезку; заодно запрещаем ячейкам сжиматься по высоте.
// Перетаскивание сервера: «слот», из которого взяли сервер, прозрачный (на его месте дыра, как в Telegram),
// а вместо него по экрану едет копия-«призрак».
const DRAG_CSS = `
[data-ha-dragsrc] {
    opacity: 0 !important;
}
.ha-drag-ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 9999;
    pointer-events: none;
    will-change: transform;
}
.ha-drag-face {
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 30%;
    display: grid;
    place-items: center;
    background: #2b2d31;
    color: #dbdee1;
    font: 600 13px var(--font-primary, sans-serif);
    transition: transform .18s ease, box-shadow .18s ease;
}
.ha-drag-face img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.ha-drag-grid {
    grid-template: 1fr 1fr / 1fr 1fr;
    gap: 2px;
    padding: 4px;
    box-sizing: border-box;
}
.ha-drag-grid img {
    min-width: 0;
    min-height: 0;
    border-radius: 50%;
}
.ha-lifted .ha-drag-face {
    transform: scale(1.15);
    box-shadow: 0 10px 18px rgba(0, 0, 0, .55);
}
.ha-drop-ring {
    outline: 2px solid #5865f2 !important;
    outline-offset: 2px;
    border-radius: 30%;
}
:root.ha-dragging {
    cursor: grabbing;
    user-select: none;
}
:root.ha-dragging [data-list-id="guildsnav"] {
    pointer-events: none;
}
`;

const PICK_CSS = `
[data-ha-sephost] {
    display: flex !important;
    flex-direction: column;
    align-items: center;
    height: auto !important;
}
.ha-folder-btn {
    position: relative;
    z-index: 400;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 32px;
    height: 22px;
    margin: 8px auto;
    --ha-i: min(var(--ha-i-base), 1.2);
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
}
.ha-folder-face {
    display: grid;
    place-items: center;
    width: 32px;
    height: 22px;
    border-radius: 7px;
    color: #b5bac1;
    background: rgba(128, 132, 142, .16);
    pointer-events: none;
    transition: background-color .15s, color .15s;
}
.ha-folder-btn:hover .ha-folder-face,
.ha-folder-btn.ha-active .ha-folder-face { color: #fff; background: #5865f2; }
[data-ha-pick] { position: relative; }
[data-ha-pick="can"] [data-ha-mover] { animation: ha-jiggle .4s ease-in-out 1 !important; }
[data-ha-pick="can"]:hover [data-ha-mover] { animation: ha-wiggle .25s ease-in-out infinite alternate !important; }
[data-ha-pick="off"] [data-ha-mover] { opacity: .3; animation: ha-dim .22s ease-out; }
[data-ha-undim][data-ha-undim] [data-ha-mover] { animation: ha-undim .22s ease-out !important; }
[data-ha-pick="on"] [data-ha-mover] { animation: ha-picked .25s ease-out both !important; }
[data-ha-pick="on"]::before,
[data-ha-pick="on"]::after,
[data-ha-unpick]::before,
[data-ha-unpick]::after {
    position: absolute;
    left: 50%;
    top: 50%;
    pointer-events: none;
    scale: var(--ha-dock-s, 1);
    translate: 0 var(--ha-dock-y, 0px);
    animation: ha-ring .28s cubic-bezier(.34, 1.56, .64, 1) backwards;
}
[data-ha-pick="on"]::before,
[data-ha-unpick]::before {
    content: "";
    width: 40px;
    height: 40px;
    margin: -22px 0 0 -22px;
    border: 2px solid #5865f2;
    border-radius: 14px;
}
[data-ha-pick="on"]::after,
[data-ha-unpick]::after {
    content: "✓";
    z-index: 40;
    width: 16px;
    height: 16px;
    margin: 6px 0 0 8px;
    translate: calc(16px * (var(--ha-dock-s, 1) - 1)) calc(var(--ha-dock-y, 0px) + 14px * (var(--ha-dock-s, 1) - 1));
    border-radius: 50%;
    background: #5865f2;
    color: #fff;
    font: 700 11px/16px sans-serif;
    text-align: center;
}
@keyframes ha-jiggle { 25% { rotate: -6deg; } 75% { rotate: 6deg; } }
@keyframes ha-wiggle { from { rotate: -4deg; } to { rotate: 4deg; } }
[data-ha-unpick] { position: relative; }
[data-ha-unpick][data-ha-unpick][data-ha-unpick] [data-ha-mover] { animation: ha-unpicked .22s ease-out !important; }
[data-ha-unpick][data-ha-unpick]::before,
[data-ha-unpick][data-ha-unpick]::after { animation: ha-ring-out .22s ease-in forwards !important; }
@keyframes ha-unpicked { from { scale: .8; } to { scale: 1; } }
@keyframes ha-ring-out { to { opacity: 0; scale: .3; } }
@keyframes ha-dim { from { opacity: 1; } }
@keyframes ha-undim { from { opacity: .3; } }
@keyframes ha-picked { from { scale: 1; } to { scale: .8; } }
@keyframes ha-ring { from { opacity: 0; scale: .4; } }
.ha-pick-panel {
    position: fixed;
    z-index: 9999;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 12px;
    border: 1px solid rgba(128, 132, 142, .3);
    border-radius: 10px;
    background: #111214;
    color: #dbdee1;
    font: 500 12px var(--font-primary, sans-serif);
    box-shadow: 0 8px 20px rgba(0, 0, 0, .45);
    animation: ha-panel .2s ease-out;
}
.ha-pick-panel button {
    border: 0;
    border-radius: 6px;
    padding: 5px 10px;
    cursor: pointer;
    color: #fff;
    background: #5865f2;
    font: inherit;
}
.ha-pick-panel button:disabled { opacity: .4; cursor: default; }
.ha-pick-panel button.ha-cancel { background: rgba(128, 132, 142, .25); }
@keyframes ha-panel { from { opacity: 0; translate: -8px 0; } }
`;

const SERVER_FIX_CSS = `
[data-ha-cell] {
    flex-shrink: 0 !important;
}
[data-ha-cell],
[data-ha-wrap] {
    overflow: visible !important;
    contain: none !important;
}
/* Весь список серверов — отдельный «слой»: любые z-index внутри него (увеличенные иконки, значки, пилюля)
   остаются внутри и никогда не перекрывают подсказки, всплывающие окна, меню и панель пользователя. */
[data-list-id="guildsnav"] {
    isolation: isolate;
}
/* «пилюля» (индикатор новых сообщений) выше увеличенных иконок и значков соседей — но только внутри списка */
[data-ha-pill] {
    z-index: 300 !important;
}
[data-ha-pill][data-ha-static] {
    position: relative !important;
}`;

// Dock: transform каждой иконки пишется из JS прямо в style (см. dockFrame), плавность даёт пружина в JS,
// поэтому CSS-переходы на этих элементах отключены.
const DOCK_CSS = `
[data-ha-mover] {
    transition: none !important;
}
.ha-folder-btn [data-ha-mover] {
    transition: background-color .2s, color .2s !important;
}`;

const NOT_SCROLLING = ":root:not(.ha-scrolling):not(.ha-dragging)";

// roots — элементы, на которые наводят курсор. Они сами НЕ двигаются, поэтому хитбокс стоит на месте
// (нет «дёрганья» на краю), а анимируется только их содержимое (аватарка, ник, иконки...).
// mode "self" — двигать сам элемент (нужно только для аватарок в чате).
function hoverRule(roots: string[], anim: string, mode: "children" | "self" = "children", child = "*"): string {
    if (!roots.length) return "";

    // Без :has() — он заставляет браузер пересчитывать стили при каждом изменении списка (а при прокрутке
    // строки постоянно создаются и удаляются). Hover-эффекты не включаем, пока идёт прокрутка (класс ha-scrolling),
    // иначе строки, пролетающие под курсором, запускают сотни анимаций и роняют fps.
    const animated = mode === "self"
        ? roots
        : roots.map(r => `${r} > ${child}`);
    const hovered = mode === "self"
        ? roots.map(r => `${NOT_SCROLLING} ${r}:hover`)
        : roots.map(r => `${NOT_SCROLLING} ${r}:hover > ${child}`);

    const base = animated.join(",\n");
    const hover = hovered.join(",\n");

    if (anim in HOVER_TRANSITIONS) {
        // Не вешаем filter/background/border/opacity transitions на каждую строку.
        // Большинству эффектов нужен только transform; glow отдельно использует filter.
        const property = anim === "glow"
            ? `filter var(--ha-dur) ease-out`
            : `transform var(--ha-dur) ${HOVER_EASE}`;
        return `
${base} {
    transition: ${property} !important;
}
${hover} {
    ${HOVER_TRANSITIONS[anim]} !important;
}`;
    }

    return `
${hover} {
    animation: ha-hover-${anim} var(--ha-dur) ease-in-out 1 !important;
}`;
}

// Серверы (не Dock): двигаются все элементы с data-ha-mover (иконка + красные/голосовые значки), а не только
// прямые дети ячейки. У каждого общая точка вращения/масштаба (центр иконки, см. fixOrigins), поэтому значки
// остаются на своих местах относительно иконки.
function serverRule(anim: string): string {
    if (anim in HOVER_TRANSITIONS) {
        // Оставляем переход только для реально меняемого свойства.
        const property = anim === "glow"
            ? `filter var(--ha-dur) ease-out`
            : `transform var(--ha-dur) ${HOVER_EASE}`;
        return `
[data-ha-mover] {
    transition: ${property} !important;
}
.ha-folder-btn [data-ha-mover] {
    transition: ${property}, background-color .2s, color .2s !important;
}
${NOT_SCROLLING} [data-ha-cell]:hover [data-ha-mover],
${NOT_SCROLLING} .ha-folder-btn:hover [data-ha-mover] {
    ${HOVER_TRANSITIONS[anim]} !important;
}`;
    }

    return `
${NOT_SCROLLING} [data-ha-cell]:hover [data-ha-mover],
${NOT_SCROLLING} .ha-folder-btn:hover [data-ha-mover] {
    animation: ha-hover-${anim} var(--ha-dur) ease-in-out 1 !important;
}`;
}

function buildCss(): string {
    const s = settings.store;
    const parts: string[] = [];
    const glow = (s.glowColor || "#5865f2").replace(/[;{}<>]/g, "");

    parts.push(`:root {
    --ha-dur: ${s.hoverSpeed}ms;
    --ha-i-base: ${s.hoverIntensity / 10};
    --ha-i: var(--ha-i-base);
    --ha-glow: ${glow};
    --ha-open-dur: ${s.openSpeed}ms;
}`);

    parts.push(DRAG_CSS, PICK_CSS);

    // серверы отодвинуты от разделителя под «Домой»
    parts.push(`[data-ha-sep] { margin-top: 4px !important; margin-bottom: ${s.folderButton ? 4 : 10}px !important; }`);

    // расстояние между иконками серверов
    if (s.serverSpacing > 0) {
        parts.push(`[data-ha-cell] { margin-top: ${s.serverSpacing}px !important; }`);
    }

    // в папке и рядом с ней анимации слабее, чтобы иконки не выходили за фон и не заезжали на него
    parts.push(`[data-ha-infolder] { --ha-i: calc(var(--ha-i-base) * .35); }
[data-ha-nearfolder] { --ha-i: calc(var(--ha-i-base) * .6); }`);

    // наведение
    if (s.hoverEnabled) {
        parts.push(HOVER_KEYFRAMES_CSS);
        parts.push(pickHoverRule(s.serverAnimation));

        const server: string[] = [];
        const list: string[] = []; // контакты, вкладки, голос, каналы... — двигается вся строка (аватарка + ник)
        if (s.animateServers) {
            server.push(...TARGETS.servers);
        }
        if (s.animateFriends) list.push(...TARGETS.friends);
        if (s.animateDms) list.push(...TARGETS.dms);
        if (s.animateVoice) list.push(...TARGETS.voice);
        if (s.animateMembers) list.push(...TARGETS.members);
        if (s.animateChannels) list.push(...TARGETS.channels);
        if (s.animateSettingsTabs) list.push(...TARGETS.settingsTabs);
        if (s.animateButtons) list.push(...TARGETS.buttons);

        if (s.serverAnimation === "dock") {
            if (server.length) parts.push(DOCK_CSS);
        } else {
            if (server.length) parts.push(serverRule(s.serverAnimation));
        }
        if (server.length) parts.push(SERVER_FIX_CSS);
        if (server.length && s.serverAnimation !== "dock") {
            // наведённая иконка рисуется поверх соседних, чтобы они её не перекрывали.
            // position: relative ставим ТОЛЬКО тем, у кого он static: у значков он absolute, и если его
            // перебить, значок «слетает» со своего места.
            parts.push(`
[data-ha-cell]:hover [data-ha-mover] { z-index: 20; }
[data-ha-cell]:hover [data-ha-mover]:is([class*="Badge"], [class*="badge"]) { z-index: 21; }
[data-ha-cell]:hover [data-ha-mover][data-ha-static] { position: relative; }`);
        }
        parts.push(hoverRule(list, s.listAnimation));
        if (s.animateChatAvatars) parts.push(hoverRule(CHAT_AVATARS, s.listAnimation, "self"));
    }

    parts.push(`${DECORATED} { pointer-events: none !important; }`);

    // открытие окон
    if (s.openEnabled) {
        const name = OPEN[s.openAnimation] ? s.openAnimation : "zoom";
        parts.push(keyframesCss(`ha-open-${name}`, OPEN[name]));

        const sel: string[] = [];
        if (s.openModals) sel.push('[aria-modal="true"]');
        if (s.openPopouts) sel.push('[class*="userPopoutOuter"]', '[class*="popout_"]');
        if (s.openMenus) sel.push('[role="menu"]');
        // Окно настроек — огромный блок: масштаб/сдвиг заставляет браузер перерисовывать его целиком, поэтому
        // в облегчённом режиме для него только прозрачность (она считается на видеокарте и почти бесплатна)
        const lite = !!s.openLiteBig;
        if (s.openSettingsWindow && !lite) sel.push('[class*="standardSidebarView"]');

        if (sel.length) {
            parts.push(`
${sel.join(",\n")} {
    animation: ha-open-${name} var(--ha-open-dur) ${OPEN_EASE} backwards !important;
}`);
        }
        if (s.openSettingsWindow && lite) {
            parts.push(`@keyframes ha-open-lite { from { opacity: 0; } to { opacity: 1; } }
[class*="standardSidebarView"] {
    animation: ha-open-lite calc(var(--ha-open-dur) * 0.7) ease-out backwards !important;
}`);
        }
        if (s.openMenus) parts.push(`[role="menu"] { transform-origin: top left; }`);
    }

    return parts.join("\n");
}

let styleEl: HTMLStyleElement | null = null;

function updateStyle(): void {
    if (!styleEl) return;
    styleEl.textContent = buildCss();
}

// ───────────────────────────── разметка ячеек серверов ─────────────────────────────

let tagTimer: number | undefined;

// «Ячейка» сервера — ближайший предок иконки, внутри которого лежит только этот один сервер
// (обычно это обёртка вместе с «пилюлей»). Ищем её по структуре, а не по названиям классов.
const GUILD_ITEM = '[data-list-item-id^="guildsnav___"]';
const CELL_STOP = '[data-list-id="guildsnav"], nav, [class*="scroller"]';

let originsDirty = true; // нужно ли заново замерить центры иконок
let needsMeasure = true; // нужно ли заново замерить положение ячеек для Dock

// Храним только узлы, размеченные самим плагином. Так повторная разметка не сканирует весь Discord DOM.
const trackedAttrs = new Map<string, Set<HTMLElement>>();
let taggedCells = new Set<HTMLElement>();

function syncAttr(attr: string, wanted: Set<HTMLElement>): boolean {
    let changed = false;
    const previous = trackedAttrs.get(attr) ?? new Set<HTMLElement>();
    for (const el of previous) {
        if (!wanted.has(el)) {
            el.removeAttribute(attr);
            if (attr === "data-ha-mover") el.style.transformOrigin = "";
            changed = true;
        }
    }
    for (const el of wanted) {
        if (!el.hasAttribute(attr)) {
            el.setAttribute(attr, "");
            changed = true;
        }
    }
    trackedAttrs.set(attr, wanted);
    return changed;
}

const PILL = '[class*="pill"]';
const BADGE = '[class*="Badge"], [class*="badge"]';

function cellItem(cell: HTMLElement): HTMLElement | null {
    return cell.matches(GUILD_ITEM) ? cell : cell.querySelector<HTMLElement>(GUILD_ITEM);
}

// «static» ли position у элемента (запоминаем при первой встрече, пока мы сами ещё ничего не меняли).
const staticCache = new WeakMap<HTMLElement, boolean>();
function isStatic(el: HTMLElement): boolean {
    let v = staticCache.get(el);
    if (v === undefined) {
        v = getComputedStyle(el).position === "static";
        staticCache.set(el, v);
    }
    return v;
}

// «Пилюля» — белая полоска/точка слева, показывающая новые сообщения. Настоящая — та, что не содержит иконку
// и не лежит внутри неё.
function findPill(cell: HTMLElement): HTMLElement | null {
    const item = cellItem(cell);
    return Array.from(cell.querySelectorAll<HTMLElement>(PILL))
        .find(p => !(item && (p.contains(item) || item.contains(p)))) ?? null;
}

// Что именно двигается вместе с иконкой: всё внутри ячейки, кроме «пилюли» (белой полоски слева) и её
// предков. То есть иконка, значки (счётчик упоминаний, голос и т.п.) — независимо от того, как они вложены.
// Вложенные друг в друга элементы не берём, чтобы transform не применился дважды.
function getMovers(cell: HTMLElement): HTMLElement[] {
    const pill = findPill(cell);

    const out: HTMLElement[] = [];
    const walk = (node: HTMLElement) => {
        for (const k of Array.from(node.children) as HTMLElement[]) {
            if (k === pill || k.matches(PILL) || k.classList.contains("ha-folder-btn")) continue;
            if (pill && k.contains(pill)) walk(k); // на пути к пилюле — спускаемся и берём «соседей»
            else out.push(k);
        }
    };
    walk(cell);

    // страховка: значки по названию класса, если они вдруг оказались вне найденных элементов
    cell.querySelectorAll<HTMLElement>(BADGE).forEach(b => {
        if (b.matches(PILL) || (pill && (pill.contains(b) || b.contains(pill)))) return;
        if (out.some(m => m.contains(b))) return;
        out.push(b);
    });

    return out.filter(a => !out.some(b => b !== a && b.contains(a)));
}

// Размечает ячейки серверов (data-ha-cell), обёртки над ними (data-ha-wrap, с них снимается обрезка)
// и двигающиеся элементы (data-ha-mover). Возвращает true, если разметка изменилась.
function tagCells(): boolean {
    const list = document.querySelector<HTMLElement>('[data-list-id="guildsnav"]');
    if (!list) {
        taggedCells = new Set();
        const a = syncAttr("data-ha-cell", new Set());
        const b = syncAttr("data-ha-wrap", new Set());
        const c = syncAttr("data-ha-mover", new Set());
        const d = syncAttr("data-ha-static", new Set());
        const e = syncAttr("data-ha-pill", new Set());
        return a || b || c || d || e;
    }

    const items = Array.from(list.querySelectorAll<HTMLElement>(GUILD_ITEM));
    const descendantCounts = new Map<HTMLElement, number>();
    for (const item of items) {
        let parent = item.parentElement;
        for (let i = 0; i < 14 && parent && !parent.matches(CELL_STOP); i++, parent = parent.parentElement) {
            descendantCounts.set(parent, (descendantCounts.get(parent) ?? 0) + 1);
        }
    }

    const cells = new Set<HTMLElement>();
    const wraps = new Set<HTMLElement>();
    for (const item of items) {
        let cell = item;
        for (let i = 0; i < 14; i++) {
            const parent = cell.parentElement;
            if (!parent || parent.matches(CELL_STOP) || (descendantCounts.get(parent) ?? 0) > 1) break;
            cell = parent;
        }
        cells.add(cell);
    }

    cells.forEach(cell => {
        let parent = cell.parentElement;
        for (let i = 0; i < 8 && parent && parent !== document.body && !parent.matches(CELL_STOP); i++) {
            wraps.add(parent);
            parent = parent.parentElement;
        }
    });

    const movers = new Set<HTMLElement>();
    const statics = new Set<HTMLElement>();
    const pills = new Set<HTMLElement>();
    cells.forEach(cell => {
        getMovers(cell).forEach(m => {
            movers.add(m);
            if (isStatic(m)) statics.add(m);
        });

        const pill = findPill(cell);
        if (pill) {
            pills.add(pill);
            if (isStatic(pill)) statics.add(pill);
            for (let p = pill.parentElement; p && p !== cell; p = p.parentElement) wraps.add(p);
        }
    });

    taggedCells = cells;
    const a = syncAttr("data-ha-cell", cells);
    const b = syncAttr("data-ha-wrap", wraps);
    const c = syncAttr("data-ha-mover", movers);
    const d = syncAttr("data-ha-static", statics);
    const e = syncAttr("data-ha-pill", pills);
    return a || b || c || d || e;
}
function untagCells(): void {
    for (const el of trackedAttrs.get("data-ha-mover") ?? []) {
        el.style.transformOrigin = "";
        el.style.transform = "";
        el.style.zIndex = "";
        el.style.willChange = "";
        if (prepared.get(el)) el.style.position = "";
        prepared.delete(el);
    }
    syncAttr("data-ha-cell", new Set());
    syncAttr("data-ha-wrap", new Set());
    syncAttr("data-ha-mover", new Set());
    syncAttr("data-ha-static", new Set());
    syncAttr("data-ha-pill", new Set());
    syncAttr("data-ha-infolder", new Set());
    syncAttr("data-ha-nearfolder", new Set());
    syncAttr("data-ha-sep", new Set());
    syncAttr("data-ha-sephost", new Set());
    document.querySelectorAll("[data-ha-unpick], [data-ha-undim]").forEach(el => {
        el.removeAttribute("data-ha-unpick");
        el.removeAttribute("data-ha-undim");
    });
    document.querySelectorAll("[data-ha-pick]").forEach(el => el.removeAttribute("data-ha-pick"));
    restoreFolders();
    folders = [];
    document.querySelectorAll(".ha-folder-bg").forEach(el => el.remove());
    taggedCells.clear();
}

// Точка, вокруг которой увеличивается иконка, — ровно центр самой иконки (а не центр обёртки, у которой
// могут быть отступы и значки). Считаем в пикселях относительно каждого дочернего элемента ячейки.
// Вызывается только при смене разметки (не каждую секунду), чтобы не вызывать лишние пересчёты вёрстки.
// Возвращает true, если замер выполнен.
function fixOrigins(): boolean {
    // во время наведения/Dock прямоугольники искажены transform-ом — повторим позже
    if (dockStates.some(st => st.active) || Array.from(taggedCells).some(cell => cell.matches(":hover"))) return false;

    const rects: { child: HTMLElement; cx: number; cy: number; }[] = [];

    // сначала читаем всё, потом пишем — чтобы не провоцировать лишние пересчёты вёрстки
    taggedCells.forEach(cell => {
        const item = cellItem(cell);
        if (!item) return;
        const ir = item.getBoundingClientRect();
        if (!ir.width || !ir.height) return;
        const cx = ir.left + ir.width / 2;
        const cy = ir.top + ir.height / 2;

        cell.querySelectorAll<HTMLElement>("[data-ha-mover]").forEach(child => rects.push({ child, cx, cy }));
    });

    const origins = rects.map(({ child, cx, cy }) => {
        const r = child.getBoundingClientRect();
        return `${(cx - r.left).toFixed(1)}px ${(cy - r.top).toFixed(1)}px`;
    });
    rects.forEach(({ child }, i) => {
        if (child.style.transformOrigin !== origins[i]) child.style.transformOrigin = origins[i];
    });
    return true;
}

// ───────────────────────────── Dock (как в macOS) ─────────────────────────────
//
// Для каждой иконки по расстоянию T от курсора:
//   масштаб  s(T) = 1 + extra * cos²(π·T / 2R)   при T < R,
//   сдвиг    = интеграл (s − 1) от 0 до T, дальше плавно сходит на нет на отрезке 3R.
// Сдвиг нужен, чтобы увеличенные иконки раздвигали соседей и не наползали друг на друга.
//
// Плавность: масштаб и сдвиг каждой иконки движутся к целевому значению по ПРУЖИНЕ (с демпфированием).
// В отличие от простого экспоненциального сглаживания, у пружины скорость нарастает постепенно, поэтому
// старт и остановка движения мягкие, а не «щелчком».
//
// Почему это не лагает:
//  • положение ячеек замеряется только при входе курсора, прокрутке и смене списка, а не в каждом кадре;
//  • в кадре — только арифметика и запись transform у тех иконок, значения которых реально изменились;
//  • CSS-переходы на этих элементах отключены (они перезапускались бы каждый кадр);
//  • цикл сам останавливается, когда все иконки на месте.

interface DockState {
    cell: HTMLElement;
    kids: HTMLElement[];
    center: number;   // координата центра ячейки по вертикали (в окне)
    s: number;        // текущий масштаб
    y: number;        // текущий сдвиг
    vs: number;       // скорость изменения масштаба (1/с)
    vy: number;       // скорость сдвига (px/с)
    key: string;      // последнее записанное значение (чтобы не писать одно и то же)
    active: boolean;  // выставлен ли сейчас transform
    badges: boolean[]; // какие из kids — значки (считаем один раз, а не matches() на каждом кадре)
    z: number;        // последний выставленный z-index (меняем только когда он реально меняется)
    h: number;        // высота самой иконки (для фона папки)
    off: number;      // добавочный сдвиг, чтобы не заходить за разделитель
}

let dockEl: Element | null = null;
let dockRaf = 0;
let dockY = 0;
let dockHover = false;
let dockLast = 0; // время прошлого кадра; 0 = цикл только что запущен
let dockMap = new Map<HTMLElement, DockState>();
let dockStates: DockState[] = [];

function dockActive(): boolean {
    const s = settings.store;
    return s.hoverEnabled && s.animateServers && s.serverAnimation === "dock";
}

// элементы, которым мы уже выставили will-change (значение — ставили ли мы им position: relative)
const prepared = new WeakMap<HTMLElement, boolean>();

// Иконка вернулась «на место»: сбрасываем только transform/z-index. Слой на видеокарте (will-change) оставляем,
// пока курсор над списком: иначе каждая иконка, в чей радиус заходит курсор, заново создавала бы слой посреди
// движения мыши — отсюда «подлагивания» при проведении по серверам.
function releaseKid(kid: HTMLElement): void {
    kid.style.transform = "";
    kid.style.zIndex = "";
}

function fullRelease(kid: HTMLElement): void {
    releaseKid(kid);
    kid.style.willChange = "";
    if (prepared.get(kid)) kid.style.position = "";
    prepared.delete(kid);
}

// Слой создаётся только для детей конкретной анимируемой ячейки; весь список серверов заранее не продвигаем.
function promoteKid(kid: HTMLElement): void {
    if (prepared.has(kid)) return;
    const wasStatic = isStatic(kid);
    if (wasStatic) kid.style.position = "relative";
    kid.style.willChange = "transform";
    prepared.set(kid, wasStatic);
}

function promoteState(st: DockState): void {
    for (const kid of st.kids) promoteKid(kid);
}

// Заранее готовим только иконки в зоне действия Dock (не весь список серверов).
function promoteNear(radius: number): void {
    for (const st of dockStates) {
        if (Math.abs(st.center - dockY) < radius * 4) promoteState(st);
    }
}

function demoteAll(): void {
    for (const st of dockStates) for (const kid of st.kids) if (prepared.has(kid)) fullRelease(kid);
}

function clearState(st: DockState): void {
    st.s = 1;
    st.y = 0;
    st.vs = 0;
    st.vy = 0;
    st.key = "";
    st.z = 0;
    st.off = 0;
    if (!st.active) return;
    for (const kid of st.kids) releaseKid(kid);
    st.active = false;
}

function resetDock(): void {
    restoreFolders();
    dockStates.forEach(clearState);
    demoteAll();
}

function dockShift(T: number, R: number): number {
    if (T <= R) return T / 2 + (R / (2 * Math.PI)) * Math.sin((Math.PI * T) / R);
    const W = 3 * R;
    if (T >= R + W) return 0;
    return (R / 2) * (1 + Math.cos((Math.PI * (T - R)) / W)) / 2;
}

function measureDock(): void {
    // все чтения подряд, без записи стилей между ними
    dockSep = document.querySelector("[data-ha-sep]")?.getBoundingClientRect() ?? null; // сама полоска
    const next = new Map<HTMLElement, DockState>();
    // кнопка папки — полноправный участник Dock: растёт, отъезжает и не заходит за полоску вместе с серверами
    const button = document.querySelector<HTMLElement>(".ha-folder-btn:not([data-leaving])");
    [...taggedCells, ...(button ? [button] : [])].forEach(cell => {
        const r = cell.getBoundingClientRect();
        const st = dockMap.get(cell) ?? { cell, kids: [], center: 0, s: 1, y: 0, vs: 0, vy: 0, key: "", active: false, badges: [], z: 0, h: 40, off: 0 };
        st.center = r.top + r.height / 2;
        st.h = cell === button ? cell.offsetHeight : cellItem(cell)?.offsetHeight || 40;

        const kids = Array.from(cell.querySelectorAll<HTMLElement>("[data-ha-mover]"));
        const same = kids.length === st.kids.length && kids.every((k, i) => k === st.kids[i]);
        if (!same) {
            // появился/пропал значок или Discord перерисовал элемент — отпускаем старые и заново применяем transform
            for (const kid of st.kids) if (!kids.includes(kid)) fullRelease(kid);
            st.kids = kids;
            st.badges = kids.map(k => k.matches(BADGE));
            st.key = "";
            st.z = 0;
        }
        next.set(cell, st);
    });
    dockMap.forEach((st, cell) => {
        if (!next.has(cell)) {
            clearState(st);
            for (const kid of st.kids) fullRelease(kid);
        }
    });
    dockMap = next;
    dockStates = Array.from(next.values());
}

function writeState(st: DockState): void {
    const y = st.y + st.off;
    const rest = st.s === 1 && st.y === 0 && st.off === 0;
    const key = rest ? "" : `${y.toFixed(2)}|${st.s.toFixed(3)}`;
    if (key === st.key) return;
    st.key = key;

    if (rest) {
        clearState(st);
        return;
    }

    const transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${st.s.toFixed(3)})`;

    // z-index меняем крупными шагами (0.1 масштаба), а не каждый кадр: каждая смена z-index заставляет браузер
    // заново пересобирать порядок слоёв
    const zn = Math.round(st.s * 10);
    const zChanged = zn !== st.z || !st.active;
    st.z = zn;

    // Подготавливаем только детей изменяемой ячейки, а не все серверы сразу.
    promoteState(st);
    for (let i = 0; i < st.kids.length; i++) {
        const kid = st.kids[i];
        const style = kid.style;
        style.transform = transform;
        if (zChanged) style.zIndex = String(st.badges[i] ? zn + 1 : zn); // значки рисуются выше своей иконки
    }
    st.active = true;
}

// Если увеличенные иконки заехали бы за разделитель, вся группа с этой стороны плавно отъезжает от него.
let dockSep: DOMRect | null = null;

function keepOffSeparator(): void {
    const sep = dockSep;
    let below = 0, above = 0;
    if (sep) {
        for (const st of dockStates) {
            const half = st.h / 2 * st.s;
            if (st.center > sep.top) below = Math.max(below, sep.bottom + 2 - (st.center + st.y - half));
            else above = Math.max(above, st.center + st.y + half - (sep.top - 2));
        }
    }
    for (const st of dockStates) st.off = !sep ? 0 : st.center > sep.top ? below : -above;
}

function dockFrame(time: number): void {
    dockRaf = 0;
    if (document.hidden) {
        dockHover = false;
        dockLast = 0;
        resetDock();
        return;
    }
    if (!dockActive()) return;

    const s = settings.store;
    const measuredDock = needsMeasure;
    if (measuredDock) {
        measureDock();
        needsMeasure = false;
        if (dockHover) promoteNear(s.dockRange); // заранее готовим только соседние с курсором иконки
    }


    const R = s.dockRange;
    const extra = 0.4 * (s.hoverIntensity / 10);

    // Шаг времени в секундах. Первый кадр после простоя считаем как 1/60 с — иначе из-за «пропущенного»
    // времени иконки делали бы резкий прыжок в самом начале движения.
    const dt = dockLast ? Math.min(0.033, (time - dockLast) / 1000) : 1 / 60;
    dockLast = time;

    // Пружина: жёсткость K задаёт скорость, демпфирование C чуть меньше критического (почти без отскока).
    // dockSmooth: 1 → быстро и отзывчиво, 5 → медленно и мягко.
    const smooth = Math.min(5, Math.max(1, s.dockSmooth || 3));
    const K = 700 / (smooth + 1);
    const C = 2 * Math.sqrt(K) * 0.92;

    let moving = false;
    // Папки и отметки выбора обновляем только когда геометрия действительно изменилась.
    // Это избегает полного прохода по всем папкам на каждом пустом кадре Dock.
    let visualStateChanged = measuredDock;
    for (const st of dockStates) {
        const previousS = st.s;
        const previousY = st.y;
        let targetS = 1;
        let targetY = 0;

        if (dockHover) {
            const u = st.center - dockY;
            const T = Math.abs(u);
            if (T < R * 4) {
                if (T < R) targetS = Math.min(1 + extra * Math.cos((Math.PI * T) / (2 * R)) ** 2, folderCap.get(st.cell) ?? Infinity);
                targetY = Math.sign(u) * extra * dockShift(T, R);
            }
        }

        // полунеявный метод Эйлера: стабилен при наших K и dt ≤ 33 мс
        st.vs += ((targetS - st.s) * K - st.vs * C) * dt;
        st.vy += ((targetY - st.y) * K - st.vy * C) * dt;
        st.s += st.vs * dt;
        st.y += st.vy * dt;

        if (
            Math.abs(targetS - st.s) < 0.0015 && Math.abs(st.vs) < 0.02 &&
            Math.abs(targetY - st.y) < 0.04 && Math.abs(st.vy) < 0.5
        ) {
            st.s = targetS;
            st.y = targetY;
            st.vs = 0;
            st.vy = 0;
        } else {
            moving = true;
        }
        if (Math.abs(st.s - previousS) > 0.0001 || Math.abs(st.y - previousY) > 0.01) {
            visualStateChanged = true;
        }
    }

    keepOffSeparator();
    for (const st of dockStates) {
        writeState(st);
        if (dockHover && !st.active && Math.abs(st.center - dockY) >= R * 4) {
            for (const kid of st.kids) if (prepared.has(kid)) fullRelease(kid);
        }
    }

    if (visualStateChanged) {
        if (folders.length) applyFolders();
        if (picking) syncPickMarks();
    }

    if (moving) dockRaf = requestAnimationFrame(dockFrame);
    else if (!dockHover) demoteAll(); // курсор ушёл и всё улеглось — освобождаем память видеокарты
}

function scheduleDock(): void {
    if (dockRaf) return;
    dockLast = 0; // цикл запускается заново — шаг времени посчитаем с нуля
    dockRaf = requestAnimationFrame(dockFrame);
}

function onDockMove(e: MouseEvent): void {
    const nextY = e.clientY;
    // Dock зависит только от вертикальной координаты. Не запускаем новый кадр,
    // когда курсор движется по горизонтали на той же высоте.
    if (dockHover && Math.abs(nextY - dockY) < 0.5) return;
    dockY = nextY;
    if (!dockHover) {
        if (!ghost) mapFolders(); // один раз при входе курсора в список
        dockHover = true;
        needsMeasure = true;
    }
    scheduleDock();
}

function onDockLeave(): void {
    dockHover = false;
    scheduleDock();
}

function onDockScroll(): void {
    needsMeasure = true;
    if (dockHover) scheduleDock();
}

function onDockResize(): void {
    needsMeasure = true;
    if (dockHover) scheduleDock();
}

function detachDock(): void {
    if (!dockEl) return;
    dockEl.removeEventListener("mousemove", onDockMove as EventListener);
    dockEl.removeEventListener("mouseleave", onDockLeave);
    dockEl.removeEventListener("scroll", onDockScroll, true);
    window.removeEventListener("resize", onDockResize);
    dockEl = null;
}

function syncDock(): void {
    const list = dockActive() ? document.querySelector('[data-list-id="guildsnav"]') : null;
    if (list === dockEl) return;

    detachDock();
    dockEl = list;
    if (dockEl) {
        dockEl.addEventListener("mousemove", onDockMove as EventListener, { passive: true });
        dockEl.addEventListener("mouseleave", onDockLeave);
        dockEl.addEventListener("scroll", onDockScroll, true);
        window.addEventListener("resize", onDockResize);
        needsMeasure = true;
    } else {
        dockHover = false;
        resetDock();
        dockMap.clear();
        dockStates = [];
    }
}

function stopDock(): void {
    if (dockRaf) cancelAnimationFrame(dockRaf);
    dockRaf = 0;
    dockHover = false;
    detachDock();
    resetDock();
    dockMap.clear();
    dockStates = [];
}

// Новые/переставленные серверы подхватываются раз в секунду (это только запросы к DOM, без замеров вёрстки)
let guildObserver: MutationObserver | null = null;
let observedList: Element | null = null;
let retagTimer: number | undefined;

function retag(): void {
    // MutationObserver срабатывает и при перестановке уже размеченных серверов: состав узлов не меняется,
    // но их координаты меняются. Поэтому после любого изменения списка пересчитываем геометрию.
    if (ghost) return; // пока тащим, ничего не пересчитываем; finishGhost запустит пересчёт
    tagCells();
    tagSeparator();
    mapFolders();
    originsDirty = true;
    needsMeasure = true;
    if (dockHover) scheduleDock();
    if (fixOrigins()) originsDirty = false;

    // Discord раскрывает папку плавно — когда закончит, меряем ещё раз
    window.clearTimeout(folderTimer);
    folderTimer = window.setTimeout(() => {
        if (ghost) return;
        mapFolders();
        needsMeasure = true;
        if (dockHover) scheduleDock();
    }, 450);
}

function scheduleRetag(): void {
    if (retagTimer !== undefined) return;
    retagTimer = window.setTimeout(() => {
        retagTimer = undefined;
        retag();
    }, 200);
}

// Внутренние обновления Discord (реакции, индикаторы, аватарки и т. п.) не меняют
// структуру списка серверов и не требуют полного retag/mapFolders.
function affectsGuildItems(mutation: MutationRecord): boolean {
    // Изменение дочернего содержимого уже существующей иконки/бейджа не меняет
    // расположение списка и не должно запускать дорогое tagCells/mapFolders.
    // Переразметка нужна только когда добавили/удалили саму ячейку сервера
    // либо обёртку, внутри которой находится ячейка.
    const hasGuildItem = (node: Node): boolean => {
        if (!(node instanceof Element)) return false;
        return node.matches(GUILD_ITEM) || !!node.querySelector(GUILD_ITEM);
    };
    for (const node of mutation.addedNodes) if (hasGuildItem(node)) return true;
    for (const node of mutation.removedNodes) if (hasGuildItem(node)) return true;
    return false;
}

function onGuildMutations(records: MutationRecord[]): void {
    for (const record of records) {
        if (affectsGuildItems(record)) {
            scheduleRetag();
            return;
        }
    }
}

function stopObserver(): void {
    guildObserver?.disconnect();
    guildObserver = null;
    observedList = null;
    window.clearTimeout(folderTimer);
    if (retagTimer !== undefined) window.clearTimeout(retagTimer);
    retagTimer = undefined;
}

// Раз в полторы секунды проверяем только наличие списка серверов. Сама разметка пересчитывается
// только при изменениях внутри этого списка, а не при изменениях всего Discord DOM.
function tick(): void {
    if (document.hidden || ghost) return; // окно свёрнуто или идёт перетаскивание
    const list = document.querySelector('[data-list-id="guildsnav"]');
    if (list !== observedList) {
        guildObserver?.disconnect();
        observedList = list;
        if (list) {
            guildObserver ??= new MutationObserver(onGuildMutations);
            guildObserver.observe(list, { childList: true, subtree: true });
        }
        retag();
    } else if (originsDirty) {
        if (fixOrigins()) originsDirty = false;
    }
    syncDock();
}

function onVisibilityChange(): void {
    if (document.hidden) {
        if (tagTimer !== undefined) window.clearInterval(tagTimer);
        tagTimer = undefined;
        stopObserver();
        if (dockRaf) cancelAnimationFrame(dockRaf);
        dockRaf = 0;
        dockHover = false;
        originsDirty = true;
        needsMeasure = true;
        resetDock();
        return;
    }
    tick();
    if (tagTimer === undefined) tagTimer = window.setInterval(tick, 1500);
}

// ───────────────────────────── перетаскивание серверов ─────────────────────────────
//
// Родное перетаскивание браузера отменяется (dragstart), и всё делает плагин по движениям мыши:
//  • за курсором едет целая иконка сервера;
//  • остальные серверы целиком расступаются, освобождая ему место;
//  • ничего не заходит выше разделителя под «Домой»;
//  • после отпускания сервер переставляется действием самого Discord (GUILD_MOVE_BY_ID) и сохраняется в настройки аккаунта.
// Поэтому не важно, что под курсором в момент отпускания — пустое место, а не сервер.

const SortedGuildStore = findStoreLazy("SortedGuildStore");
const UserSettingsActions = findLazy(m => m?.ProtoClass?.typeName?.endsWith(".PreloadedUserSettings"));

interface Unit {
    id: string;
    cells: HTMLElement[];    // одна ячейка или вся папка целиком
    top: number;             // координаты содержимого списка (с поправкой на прокрутку)
    bottom: number;
    folder: string | null;   // в какой папке лежит сервер
}

interface Drop { targetId: string; below: boolean; combine: boolean; folder: string | null; }

interface Ghost {
    units: Unit[];
    src: number;
    isFolder: boolean;
    el: HTMLElement;
    size: number;
    step: number;      // сколько места освобождают соседи
    x: number; y: number; vx: number; vy: number;
    homeX: number; homeY: number;
    startX: number; cx: number; cy: number;
    grab: number;
    scrollAcc: number;
    layoutDirty: boolean; // раскладка меняется только при движении курсора/Shift/автопрокрутке
    ended: boolean;
    endAt: number;
    drop: Drop | null;
    applied: string;   // что сейчас раздвинуто (чтобы не писать стили повторно)
    before: string;    // порядок в DOM до перестановки
    sig: string;       // порядок в самом Discord до перестановки
    waiting: boolean;  // ждём, пока Discord перерисует список
}

const GHOST_W = 30;
const SLIDE_CSS = "translate .18s cubic-bezier(.33, 1, .68, 1)";

// Один шаг критически демпфированной пружины: возвращает [новое положение, новая скорость].
function stepSpring(x: number, v: number, target: number, w: number, dt: number): [number, number] {
    const d = x - target;
    const k = v + w * d;
    const e = Math.exp(-w * dt);
    return [target + (d + k * dt) * e, (v - w * k * dt) * e];
}

let ghost: Ghost | null = null;
let dragRaf = 0;
let dragLast = 0;
let dragScroller: HTMLElement | null = null;
let shifted = new Set<HTMLElement>();
let ringed: HTMLElement | null = null;
let reportEl: HTMLElement | null = null;
let reportTimer = 0;

function findScroller(from: HTMLElement | null): HTMLElement | null {
    let fallback: HTMLElement | null = null;
    for (let el = from?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if (oy === "auto" || oy === "scroll" || oy === "overlay") {
            if (el.scrollHeight > el.clientHeight + 1) return el; // настоящий прокручиваемый список
            fallback ??= el;
        }
    }
    return fallback;
}

// Автопрокрутка: если курсор у верхнего/нижнего края списка, список прокручивается сам — можно донести сервер
// туда, куда он не помещается на экране. Чем ближе к краю (или дальше за ним), тем быстрее.
const AUTOSCROLL_EDGE = 70;     // зона у края, px
const AUTOSCROLL_SPEED = 1100;  // максимум, px/с
function autoScroll(g: Ghost, dt: number): void {
    const sc = dragScroller;
    if (!sc || sc.scrollHeight <= sc.clientHeight + 1) return;
    const r = sc.getBoundingClientRect();
    let k = 0;
    if (g.cy < r.top + AUTOSCROLL_EDGE) k = -(r.top + AUTOSCROLL_EDGE - g.cy) / AUTOSCROLL_EDGE;
    else if (g.cy > r.bottom - AUTOSCROLL_EDGE) k = (g.cy - (r.bottom - AUTOSCROLL_EDGE)) / AUTOSCROLL_EDGE;
    if (!k) return;
    k = Math.max(-1, Math.min(1, k));
    g.scrollAcc += Math.sign(k) * Math.abs(k) ** 1.4 * AUTOSCROLL_SPEED * dt;
    const whole = Math.trunc(g.scrollAcc);
    if (!whole) return;
    g.scrollAcc -= whole;
    sc.scrollTop += whole;
}

function sortByDom(cells: HTMLElement[]): HTMLElement[] {
    return cells.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function guildIdOf(cell: HTMLElement): string {
    return (cellItem(cell)?.getAttribute("data-list-item-id") ?? "").replace(/^guildsnav___/, "");
}

function findCell(id: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-list-item-id="guildsnav___${CSS.escape(id)}"]`)?.closest<HTMLElement>("[data-ha-cell]") ?? null;
}

function domOrder(): string {
    return sortByDom(Array.from(taggedCells).filter(c => c.isConnected)).map(guildIdOf).join();
}

// Граница, за которую серверы не заходят: полоска под «Домой» вместе с кнопкой папки под ней.
function separatorRect(): DOMRect | null {
    const sep = document.querySelector("[data-ha-sep]")?.getBoundingClientRect();
    if (!sep) return null;
    const btn = document.querySelector(".ha-folder-btn")?.getBoundingClientRect();
    return new DOMRect(sep.x, sep.top, sep.width, Math.max(sep.bottom, btn?.bottom ?? 0) - sep.top);
}

// Разделитель под «Домой» — тонкая полупрозрачная полоска. Отодвигаем от неё серверы и не пускаем их за неё.
function tagSeparator(): void {
    const list = document.querySelector<HTMLElement>('[data-list-id="guildsnav"]');
    const sep = list?.querySelector<HTMLElement>('[class*="guildSeparator"]') ??
        Array.from(list?.querySelectorAll<HTMLElement>("div") ?? [])
            .find(d => d.offsetHeight > 0 && d.offsetHeight <= 3 && d.offsetWidth >= 16 && d.offsetWidth <= 48);
    syncAttr("data-ha-sep", new Set(sep ? [sep] : []));
    syncFolderButton(sep ?? null);
    markPicks();
}

// сервера и папки ниже разделителя, по порядку
function buildUnits(sourceId: string): { units: Unit[]; src: number; isFolder: boolean; } {
    const folderOfGuild = new Map<string, string>();
    const folderIds = new Set<string>();
    for (const f of SortedGuildStore.getGuildFolders()) {
        if (f.folderId === undefined) continue;
        folderIds.add(String(f.folderId));
        for (const id of f.guildIds) folderOfGuild.set(id, String(f.folderId));
    }
    const isFolder = folderIds.has(sourceId);
    const sep = separatorRect();
    const sc = dragScroller?.scrollTop ?? 0;
    const units: Unit[] = [];

    for (const cell of sortByDom(Array.from(taggedCells).filter(c => c.isConnected))) {
        const id = guildIdOf(cell);
        const r = cell.getBoundingClientRect();
        if (!/^\d+$/.test(id) || !r.height || (sep && r.top < sep.top)) continue;
        const folder = folderOfGuild.get(id) ?? null;
        // папки не вкладываются друг в друга: если тащим папку, все остальные раскрытые папки — цельные блоки.
        // Саму тащимую папку тоже берём блоком.
        const parent = folder && (isFolder || folder === sourceId) ? units.find(u => u.id === folder) : undefined;
        if (parent) {
            parent.cells.push(cell);
            parent.bottom = r.bottom + sc;
        } else units.push({ id, cells: [cell], top: r.top + sc, bottom: r.bottom + sc, folder });
    }
    return { units, src: units.findIndex(u => u.id === sourceId), isFolder };
}

// Картинка сервера по данным Discord: не зависит от того, как иконка нарисована на странице.
function iconUrl(guildId: string): string {
    const guild = GuildStore.getGuild(guildId);
    return guild?.icon ? `https://cdn.discordapp.com/icons/${guildId}/${guild.icon}.webp?size=96` : "";
}

// первые буквы названия — так Discord рисует серверы без картинки
function acronym(guildId: string): string {
    const name: string = GuildStore.getGuild(guildId)?.name ?? "";
    return name.split(/\s+/).map(word => word[0] ?? "").join("").slice(0, 4);
}

// Целая иконка сервера или папки, нарисованная заново: не обрезается чужими масками и overflow.
function buildGhost(cell: HTMLElement, size: number): HTMLElement {
    const el = document.createElement("div");
    el.className = "ha-drag-ghost";
    el.style.width = el.style.height = `${size}px`;

    const face = document.createElement("div");
    face.className = "ha-drag-face";

    const id = guildIdOf(cell);
    const folder = SortedGuildStore.getGuildFolders().find((f: any) => f.folderId !== undefined && String(f.folderId) === id);
    const urls: string[] = folder
        ? folder.guildIds.map(iconUrl).filter(Boolean).slice(0, 4) // у папки — иконки серверов внутри
        : [iconUrl(id)].filter(Boolean);

    if (urls.length) {
        if (folder) face.classList.add("ha-drag-grid");
        for (const url of urls) face.appendChild(Object.assign(document.createElement("img"), { src: url }));
    } else {
        face.textContent = folder ? "📁" : acronym(id);
    }
    el.appendChild(face);
    return el;
}

function clearShift(animate: boolean): void {
    for (const cell of shifted) {
        cell.style.setProperty("transition", animate ? SLIDE_CSS : "none", "important");
        cell.style.removeProperty("translate");
    }
    ringed?.classList.remove("ha-drop-ring");
    ringed = null;
}

// Что произойдёт, если отпустить сейчас, и кто куда должен отъехать.
function layoutDrag(g: Ghost, shiftKey: boolean): void {
    const { units, src } = g;
    const me = units[src];
    const sc = dragScroller?.scrollTop ?? 0;
    const sep = separatorRect();
    const c = Math.max(g.cy, sep ? sep.bottom : 0) + sc;
    const outside = Math.abs(g.cx - g.startX) > 90; // увели в сторону от списка — отмена
    const shift = new Map<number, number>();
    let drop: Drop | null = null;
    let gapTop = me.top;
    let ring = -1;

    if (!outside && shiftKey && !g.isFolder) { // Shift: положить в папку / создать папку
        ring = units.findIndex((u, i) => i !== src && c >= u.top && c <= u.bottom);
        if (ring >= 0) drop = { targetId: units[ring].id, below: false, combine: true, folder: null };
    }

    if (!outside && ring < 0) {
        let j = src;
        for (let q = src + 1; q < units.length && c > units[q].top; q++) j = q;
        if (j === src) for (let q = src - 1; q >= 0 && c < units[q].bottom; q--) j = q;

        if (j === src) {
            if (me.folder && c > me.bottom && units[src + 1]?.folder !== me.folder) {
                drop = { targetId: me.folder, below: true, combine: false, folder: null };
            }
        } else {
            const down = j > src;
            const t = units[j];
            for (let q = Math.min(src, j); q <= Math.max(src, j); q++) if (q !== src) shift.set(q, down ? -g.step : g.step);
            gapTop = down ? (units[j + 1]?.top ?? t.bottom + (g.step - (me.bottom - me.top))) - g.step : t.top;

            drop = { targetId: t.id, below: down, combine: false, folder: t.folder };
            const firstMember = units.find(u => u.folder === t.id && u !== me);
            if (down && !g.isFolder && firstMember) { // прошли «шапку» раскрытой папки — кладём первым внутрь
                drop = { targetId: firstMember.id, below: false, combine: false, folder: t.id };
            } else if (down && t.folder && units[j + 1]?.folder !== t.folder && c > t.top + (t.bottom - t.top) * 0.6) {
                drop = { targetId: t.folder, below: true, combine: false, folder: null }; // нижний край — после папки
            }
        }
    }

    g.drop = drop;
    const into = drop ? drop.folder : me.folder;
    const key = `${[...shift].join()}|${ring}|${into}`;
    if (key === g.applied) return;
    g.applied = key;

    units.forEach((u, i) => {
        if (i === src) return;
        const dy = shift.get(i) ?? 0;
        for (const cell of u.cells) {
            cell.style.setProperty("transition", SLIDE_CSS, "important");
            if (dy) {
                cell.style.setProperty("translate", `0 ${dy}px`, "important");
                shifted.add(cell);
            } else cell.style.removeProperty("translate");
        }
    });

    ringed?.classList.remove("ha-drop-ring");
    ringed = ring >= 0 ? cellItem(units[ring].cells[0]) : null;
    ringed?.classList.add("ha-drop-ring");

    stretchFolders(g, shift, gapTop, into);
}

// Фон папки следует за её серверами: сжимается, когда сервер вынули, и растёт, когда освобождается место внутри.
function stretchFolders(g: Ghost, shift: Map<number, number>, gapTop: number, into: string | null): void {
    const me = g.units[g.src];
    for (const f of folders) {
        let top0 = Infinity, top1 = Infinity, bot0 = -Infinity, bot1 = -Infinity;
        let folderId: string | null = null;
        g.units.forEach((u, i) => {
            if (!u.cells.some(c => f.members.includes(c))) return;
            folderId ??= u.folder;
            top0 = Math.min(top0, u.top);
            bot0 = Math.max(bot0, u.bottom);
            if (i === g.src) return;
            top1 = Math.min(top1, u.top + (shift.get(i) ?? 0));
            bot1 = Math.max(bot1, u.bottom + (shift.get(i) ?? 0));
        });
        if (folderId && into === folderId) {
            top1 = Math.min(top1, gapTop);
            bot1 = Math.max(bot1, gapTop + me.bottom - me.top);
        }
        if (!Number.isFinite(top1)) continue;
        growFolder(f, top1 - top0, bot1 - bot0, true);
    }
}

// Сохраняем порядок в настройки аккаунта (названия и цвета папок остаются).
async function saveGuildOrder(dissolve?: string): Promise<void> {
    await UserSettingsActions.updateAsync("guildFolders", (data: any) => {
        const prev = new Map<string, any>(data.folders.filter((f: any) => f.id).map((f: any) => [String(f.id.value), f]));
        const next = SortedGuildStore.getGuildFolders().flatMap((f: any) => f.folderId === undefined || (String(f.folderId) === dissolve && f.guildIds.length < 2)
            ? f.guildIds.map((id: string) => ({ guildIds: [id] }))
            : [{ ...prev.get(String(f.folderId)), id: { value: String(f.folderId) }, guildIds: [...f.guildIds] }]);
        data.folders.splice(0, data.folders.length, ...next);
    }, 0);
}

function guildCount(): number {
    return SortedGuildStore.getGuildFolders().reduce((n: number, f: any) => n + f.guildIds.length, 0);
}

function report(message: string, force = false): void {
    if (!force && !settings.store.dragDebug) return;
    reportEl ??= document.body.appendChild(document.createElement("pre"));
    reportEl.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:100000;margin:0;padding:8px 10px;max-width:520px;white-space:pre-wrap;" +
        "font:11px/1.35 monospace;color:#9fe;background:rgba(0,0,0,.85);border:1px solid #3a6;border-radius:6px;pointer-events:none";
    reportEl.textContent = `HoverAnimations · перетаскивание\n${message}`;
    window.clearTimeout(reportTimer);
    reportTimer = window.setTimeout(() => { reportEl?.remove(); reportEl = null; }, 10000);
}

function moveGuild(sourceId: string, targetId: string, moveToBelow: boolean, combine: boolean): void {
    FluxDispatcher.dispatch({ type: "GUILD_MOVE_BY_ID", sourceId, targetId, moveToBelow, combine });
}

function folderIdOf(guildId: string): string | undefined {
    const folder = SortedGuildStore.getGuildFolders().find((f: any) => f.folderId !== undefined && f.guildIds.includes(guildId));
    return folder ? String(folder.folderId) : undefined;
}

function storeOrder(): string {
    return JSON.stringify(SortedGuildStore.getGuildFolders().map((f: any) => [f.folderId ?? null, f.guildIds]));
}

// сохраняем чуть позже и только если ни один сервер не потерялся
function saveLater(count: number, dissolve?: string): void {
    window.setTimeout(() => {
        if (guildCount() !== count) return report("не сохранено: изменилось число серверов", true);
        saveGuildOrder(dissolve).catch(e => report(`порядок не сохранился: ${e}`, true));
    }, 300);
}

function commitDrop(g: Ghost): void {
    const drop = g.drop;
    if (!drop) return clearShift(true);
    const sourceId = g.units[g.src].id;
    g.before = domOrder();
    g.sig = storeOrder();
    try {
        const count = guildCount();
        const from = g.isFolder ? undefined : folderIdOf(sourceId);
        moveGuild(sourceId, drop.targetId, drop.below, drop.combine);
        g.waiting = true;
        report(`${sourceId} → ${drop.below ? "после" : "перед"} ${drop.targetId}, папка: ${drop.combine}`);

        // из папки вынули сервер и остался один — папка больше не нужна
        let dissolve: string | undefined;
        if (from && folderIdOf(sourceId) !== from) {
            const left = SortedGuildStore.getGuildFolders().find((f: any) => String(f.folderId) === from);
            if (left?.guildIds.length === 1) {
                dissolve = from;
                const last: string = left.guildIds[0];
                moveGuild(last, from, true, false);
                window.setTimeout(() => popCell(last), 250);
            }
        }
        saveLater(count, dissolve);
    } catch (e) {
        report(`не удалось переставить: ${e}`, true);
        clearShift(true);
    }
}

function endDrag(cancel: boolean): void {
    const g = ghost;
    if (!g || g.ended) return;
    g.ended = true;
    g.endAt = performance.now();
    g.el.classList.remove("ha-lifted");
    if (cancel) g.drop = null;
    commitDrop(g);
}

function finishGhost(): void {
    const g = ghost;
    if (!g) return;
    ghost = null;
    g.el.remove();
    clearShift(false);
    for (const cell of shifted) cell.style.removeProperty("transition");
    shifted = new Set();
    restoreFolders();
    document.querySelectorAll("[data-ha-dragsrc]").forEach(el => el.removeAttribute("data-ha-dragsrc"));
    document.documentElement.classList.remove("ha-dragging");
    scheduleRetag();
}

function dragFrame(time: number): void {
    dragRaf = 0;
    const g = ghost;
    if (!g) { dragLast = 0; return; }
    const dt = dragLast ? Math.min(0.05, Math.max(0.001, (time - dragLast) / 1000)) : 1 / 60;
    dragLast = time;
    const age = performance.now() - g.endAt;

    let tx = g.homeX;
    let ty = g.homeY;
    if (!g.ended) {
        const scrollBefore = dragScroller?.scrollTop ?? 0;
        autoScroll(g, dt);
        const scrollAfter = dragScroller?.scrollTop ?? 0;
        // Пока курсор и прокрутка не меняются, не пересчитываем drop-зону,
        // не обходим все папки и не записываем те же стили каждый кадр.
        if (g.layoutDirty || scrollAfter !== scrollBefore) {
            layoutDrag(g, shiftHeld);
            g.layoutDirty = false;
        }
        const sep = separatorRect();
        const box = dragScroller?.getBoundingClientRect();
        ty = g.cy - g.grab - g.size / 2;
        ty = Math.max(ty, sep ? sep.bottom + 2 : 0);
        ty = Math.min(ty, (box?.bottom ?? window.innerHeight) - g.size);
    } else {
        if (g.waiting && (domOrder() !== g.before || age > 400)) {
            // Discord перерисовал список: сдвиги больше не нужны, серверы уже стоят на новых местах
            g.waiting = false;
            clearShift(false);
            restoreFolders();
            tagCells();
            if (storeOrder() === g.sig) report("Discord не переставил сервер — пришли скриншот", true);
        }
        const cell = findCell(g.units[g.src].id);
        if (g.waiting) ty = g.y;
        else if (cell) {
            const r = cell.getBoundingClientRect();
            cell.setAttribute("data-ha-dragsrc", "");
            ty = r.top + Math.min(r.height, 48) / 2 - g.size / 2;
        } else if (g.drop) { // сервер ушёл в закрытую папку — копия тает
            g.el.style.transition = "opacity .15s";
            g.el.style.opacity = "0";
            ty = g.y;
        }
    }

    [g.x, g.vx] = stepSpring(g.x, g.vx, tx, GHOST_W, dt);
    [g.y, g.vy] = stepSpring(g.y, g.vy, ty, GHOST_W, dt);
    g.el.style.transform = `translate3d(${g.x.toFixed(1)}px, ${g.y.toFixed(1)}px, 0)`;

    if (g.ended && !g.waiting && ((Math.abs(ty - g.y) < 0.5 && Math.abs(tx - g.x) < 0.5 && age > 150) || age > 1200)) {
        finishGhost();
        return;
    }
    dragRaf = requestAnimationFrame(dragFrame);
}

let shiftHeld = false;

function onGuildDragStart(e: DragEvent): void {
    if (picking) return e.preventDefault();
    if (!settings.store.dragServers) return;
    const t = e.target;
    if (!(t instanceof Element) || !t.closest('[data-list-id="guildsnav"]')) return;
    const cell = t.closest<HTMLElement>("[data-ha-cell]") ?? t.querySelector<HTMLElement>("[data-ha-cell]");
    if (!cell) return;

    if (ghost) finishGhost();
    tagSeparator();
    restoreFolders();
    mapFolders();
    dragScroller = findScroller(cell);
    const { units, src, isFolder } = buildUnits(guildIdOf(cell));
    if (src < 0) return; // «Домой», «Добавить сервер» и т.п. — не наше

    // отменяем родное перетаскивание: дальше работаем с обычными событиями мыши
    e.preventDefault();
    e.stopImmediatePropagation();

    const me = units[src];
    const r = cell.getBoundingClientRect();
    const size = cellItem(cell)?.offsetWidth || 40;
    const x = r.left + r.width / 2 - size / 2;
    const y = r.top + r.height / 2 - size / 2;
    const step = units[src + 1] ? units[src + 1].top - me.top
        : units[src - 1] ? me.bottom - units[src - 1].bottom : me.bottom - me.top + 8;

    const el = buildGhost(cell, size);
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    document.body.appendChild(el);
    void el.offsetWidth;
    el.classList.add("ha-lifted");

    ghost = {
        units, src, isFolder, el, size, step,
        x, y, vx: 0, vy: 0,
        homeX: x, homeY: y,
        startX: e.clientX, cx: e.clientX, cy: e.clientY,
        grab: e.clientY - (y + size / 2),
        scrollAcc: 0,
        layoutDirty: true,
        ended: false,
        endAt: 0,
        drop: null,
        applied: "",
        before: "",
        sig: "",
        waiting: false
    };

    shiftHeld = e.shiftKey;
    for (const c of me.cells) c.setAttribute("data-ha-dragsrc", "");
    // тащим папку целиком — её фон тоже прячем
    if (isFolder) folders.filter(f => f.members.every(m => me.cells.includes(m))).forEach(f => f.el.setAttribute("data-ha-dragsrc", ""));
    document.documentElement.classList.add("ha-dragging");
    if (dockStates.length) {
        dockHover = false;
        scheduleDock();
    }
    dragLast = 0;
    dragRaf ||= requestAnimationFrame(dragFrame);
}

function onDragMouseMove(e: MouseEvent): void {
    const g = ghost;
    if (!g || g.ended) return;
    if (e.buttons === 0) return endDrag(false);
    if (g.cx !== e.clientX || g.cy !== e.clientY || shiftHeld !== e.shiftKey) {
        g.cx = e.clientX;
        g.cy = e.clientY;
        shiftHeld = e.shiftKey;
        g.layoutDirty = true;
    }
}

// после перетаскивания браузер может прислать «клик» по серверу — гасим его, чтобы тот не открылся
function swallowClick(): void {
    const stop = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
    window.addEventListener("click", stop, true);
    window.setTimeout(() => window.removeEventListener("click", stop, true), 50);
}

function onDragMouseUp(e: MouseEvent): void {
    const g = ghost;
    if (!g || g.ended) return;
    g.cx = e.clientX;
    g.cy = e.clientY;
    layoutDrag(g, e.shiftKey);
    g.layoutDirty = false;
    swallowClick();
    endDrag(false);
}

function onDragKey(e: KeyboardEvent): void {
    if (!ghost || ghost.ended) return;
    if (shiftHeld !== e.shiftKey) {
        shiftHeld = e.shiftKey;
        ghost.layoutDirty = true;
    }
    if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        clearShift(true);
        swallowClick();
        endDrag(true);
    }
}

function onDragBlur(): void {
    endDrag(true);
}

function startServerDrag(): void {
    window.addEventListener("dragstart", onGuildDragStart, true);
    window.addEventListener("mousemove", onDragMouseMove, true);
    window.addEventListener("mouseup", onDragMouseUp, true);
    window.addEventListener("keydown", onDragKey, true);
    window.addEventListener("keyup", onDragKey, true);
    window.addEventListener("blur", onDragBlur);
}

function stopServerDrag(): void {
    window.removeEventListener("dragstart", onGuildDragStart, true);
    window.removeEventListener("mousemove", onDragMouseMove, true);
    window.removeEventListener("mouseup", onDragMouseUp, true);
    window.removeEventListener("keydown", onDragKey, true);
    window.removeEventListener("keyup", onDragKey, true);
    window.removeEventListener("blur", onDragBlur);

    finishGhost();
    if (dragRaf) cancelAnimationFrame(dragRaf);
    dragRaf = 0;
    dragLast = 0;
    dragScroller = null;
    window.clearTimeout(reportTimer);
    reportEl?.remove();
    reportEl = null;
}

// ───────────────────────────── кнопка «Создать папку» ─────────────────────────────
//
// Кнопка под полоской включает выбор: отмечаешь минимум два сервера, они слетаются в одну точку и становятся папкой.
// Выбирать можно только серверы, которые ещё не лежат в папке.

const FOLDER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M3 5a2 2 0 0 1 2-2h4.6l2.4 3H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm8 5v3H8v2h3v3h2v-3h3v-2h-3v-3Z"/></svg>';

let picking = false;
const picked = new Set<string>();
let pickPanel: HTMLElement | null = null;
let flying: HTMLElement[] = [];
let mergeTimer: number | undefined;

// кнопка сворачивается в точку и освобождает место (или наоборот разворачивается)
const BUTTON_HIDDEN: Keyframe = { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0, scale: "0.2", rotate: "-90deg", overflow: "hidden" };
const BUTTON_SHOWN: Keyframe = { height: "22px", marginTop: "8px", marginBottom: "8px", opacity: 1, scale: "1", rotate: "0deg", overflow: "hidden" };

function syncFolderButton(sep: HTMLElement | null): void {
    let btn = document.querySelector<HTMLButtonElement>(".ha-folder-btn");
    if (!styleEl || !sep) {
        btn?.remove();
        stopPicking();
        return;
    }
    if (!settings.store.folderButton) {
        stopPicking();
        if (btn && !btn.dataset.leaving) {
            const leaving = btn;
            leaving.dataset.leaving = "1";
            leaving.animate([BUTTON_SHOWN, BUTTON_HIDDEN], { duration: 280, easing: HOVER_EASE, fill: "forwards" })
                .onfinish = () => leaving.remove();
        }
        return;
    }
    if (btn && !btn.dataset.leaving && btn.previousElementSibling === sep) return;
    btn?.remove();
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ha-folder-btn";
    btn.title = "Создать папку (правой кнопкой — убрать кнопку)";
    btn.setAttribute("aria-label", "Создать папку");
    // data-ha-mover: «лицо» кнопки двигают те же правила и тот же расчёт Dock, что и иконки серверов
    btn.innerHTML = `<span class="ha-folder-face" data-ha-mover>${FOLDER_ICON}</span>`;
    btn.onclick = () => picking ? stopPicking() : startPicking();
    btn.oncontextmenu = e => {
        e.preventDefault();
        e.stopPropagation();
        settings.store.folderButton = false; // вернуть можно в настройках плагина
        refresh();
    };
    sep.after(btn);
    needsMeasure = true;
    btn.animate([BUTTON_HIDDEN, BUTTON_SHOWN], { duration: 320, easing: OPEN_EASE });
    const host = sep.parentElement;
    if (host && host.childElementCount <= 2) syncAttr("data-ha-sephost", new Set([host]));
}

// галочки и рамки повторяют за иконкой, когда Dock её двигает и увеличивает
function syncPickMarks(): void {
    if (!picking) return;
    for (const cell of taggedCells) {
        if (cell.getAttribute("data-ha-pick") !== "on") continue;
        const st = dockMap.get(cell);
        const y = `${st ? (st.y + st.off).toFixed(1) : 0}px`;
        const scale = st ? st.s.toFixed(2) : "1";
        if (cell.style.getPropertyValue("--ha-dock-y") !== y) cell.style.setProperty("--ha-dock-y", y);
        if (cell.style.getPropertyValue("--ha-dock-s") !== scale) cell.style.setProperty("--ha-dock-s", scale);
    }
}

// галочки двигаются той же анимацией, что выбрана для серверов при наведении
function pickHoverRule(anim: string): string {
    const marks = '[data-ha-pick="on"]';
    if (anim === "dock") return ""; // галочки уже растут вместе с иконкой
    if (anim in HOVER_TRANSITIONS) {
        return `
${marks}::before, ${marks}::after {
    transition: transform var(--ha-dur) ${HOVER_EASE}, filter var(--ha-dur) ease-out !important;
}
${marks}:hover::before, ${marks}:hover::after {
    ${HOVER_TRANSITIONS[anim]} !important;
}`;
    }
    return `
${marks}:hover::before, ${marks}:hover::after {
    animation: ha-ring .28s cubic-bezier(.34, 1.56, .64, 1) backwards, ha-hover-${anim} var(--ha-dur) ease-in-out 1 !important;
}`;
}

function canPick(id: string): boolean {
    return !!GuildStore.getGuild(id) && !folderIdOf(id);
}

const fadeTimers = new WeakMap<HTMLElement, number>();

// метка на время анимации исчезновения
function fadeMark(cell: HTMLElement, attr: string): void {
    cell.setAttribute(attr, "");
    window.clearTimeout(fadeTimers.get(cell));
    fadeTimers.set(cell, window.setTimeout(() => {
        cell.removeAttribute("data-ha-unpick");
        cell.removeAttribute("data-ha-undim");
    }, 240));
}

function markPicks(): void {
    for (const cell of taggedCells) {
        const id = guildIdOf(cell);
        const state = !picking || !/^\d+$/.test(id) ? null : !canPick(id) ? "off" : picked.has(id) ? "on" : "can";
        const prev = cell.getAttribute("data-ha-pick");
        if (state === prev) continue;
        if (prev === "on") fadeMark(cell, "data-ha-unpick");
        else if (prev === "off") fadeMark(cell, "data-ha-undim");
        if (state === "on" || state === "off") {
            cell.removeAttribute("data-ha-unpick");
            cell.removeAttribute("data-ha-undim");
        }
        if (state) cell.setAttribute("data-ha-pick", state);
        else cell.removeAttribute("data-ha-pick");
    }
    if (!pickPanel) return;
    pickPanel.querySelector("span")!.textContent = picked.size < 2 ? `Выбрано: ${picked.size}. Нужно минимум 2` : `Выбрано: ${picked.size}`;
    pickPanel.querySelector("button")!.disabled = picked.size < 2;
    syncPickMarks();
}

function startPicking(): void {
    const btn = document.querySelector(".ha-folder-btn");
    if (!btn || ghost || flying.length) return;
    picking = true;
    picked.clear();
    btn.classList.add("ha-active");

    pickPanel = document.createElement("div");
    pickPanel.className = "ha-pick-panel";
    const create = Object.assign(document.createElement("button"), { type: "button", textContent: "Создать", onclick: createFolder });
    const cancel = Object.assign(document.createElement("button"), { type: "button", textContent: "Отмена", onclick: stopPicking, className: "ha-cancel" });
    pickPanel.append(document.createElement("span"), create, cancel);
    const r = btn.getBoundingClientRect();
    pickPanel.style.left = `${r.right + 18}px`;
    pickPanel.style.top = `${r.top - 6}px`;
    document.body.appendChild(pickPanel);
    markPicks();
}

function stopPicking(): void {
    if (!picking) return;
    picking = false;
    picked.clear();
    const panel = pickPanel;
    pickPanel = null;
    if (panel) {
        panel.style.pointerEvents = "none";
        panel.animate([{ opacity: 1, translate: "0 0", scale: "1" }, { opacity: 0, translate: "-10px 0", scale: ".94" }],
            { duration: 200, easing: "ease-in", fill: "forwards" }).onfinish = () => panel.remove();
    }
    document.querySelector(".ha-folder-btn")?.classList.remove("ha-active");
    markPicks();
}

// пока идёт выбор, клик по серверу отмечает его, а не открывает
function onPickEvent(e: Event): void {
    if (!picking || !(e.target instanceof Element)) return;
    const cell = e.target.closest<HTMLElement>("[data-ha-cell][data-ha-pick]");
    if (!cell) return;
    const id = guildIdOf(cell);
    if (!GuildStore.getGuild(id)) return; // папку можно раскрывать как обычно
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== "click" || !canPick(id)) return;
    if (!picked.delete(id)) picked.add(id);
    markPicks();
}

function onPickKey(e: KeyboardEvent): void {
    if (!picking || e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stopPicking();
}

// «выпрыгивание» иконки; свойство scale не мешает transform от Dock
function popCell(id: string): void {
    tagCells();
    findCell(id)?.querySelectorAll<HTMLElement>("[data-ha-mover]").forEach(m =>
        m.animate([{ scale: "0.4" }, { scale: "1.2", offset: 0.6 }, { scale: "1" }], { duration: 420, easing: OPEN_EASE }));
}

function clearFlying(): void {
    flying.forEach(el => el.remove());
    flying = [];
    document.querySelectorAll("[data-ha-dragsrc]").forEach(el => el.removeAttribute("data-ha-dragsrc"));
}

function createFolder(): void {
    const ids = sortByDom(Array.from(taggedCells).filter(c => c.isConnected)).map(guildIdOf).filter(id => picked.has(id));
    if (ids.length < 2 || flying.length) return;
    stopPicking();

    // выбранные иконки слетаются к первой
    let target = "";
    ids.forEach((id, i) => {
        const cell = findCell(id);
        if (!cell) return;
        const size = cellItem(cell)?.offsetWidth || 40;
        const r = cell.getBoundingClientRect();
        const from = `translate3d(${r.left + r.width / 2 - size / 2}px, ${r.top + r.height / 2 - size / 2}px, 0)`;
        target ||= from;
        const el = buildGhost(cell, size);
        el.style.transform = from;
        document.body.appendChild(el);
        el.animate([{ transform: `${from} scale(1)` }, { transform: `${target} scale(${i ? 0.35 : 0.8})` }],
            { duration: 360, delay: i * 45, easing: "cubic-bezier(.5, 0, .3, 1)", fill: "forwards" });
        flying.push(el);
        cell.setAttribute("data-ha-dragsrc", "");
    });

    mergeTimer = window.setTimeout(() => {
        clearFlying();
        try {
            const [first, second, ...rest] = ids;
            const count = guildCount();
            moveGuild(second, first, true, true); // два сервера → новая папка
            const folder = folderIdOf(first);
            if (!folder) return report("Discord не создал папку — пришли скриншот", true);
            let last = second;
            for (const id of rest) {
                moveGuild(id, last, true, false);
                last = id;
            }
            if (ids.some(id => folderIdOf(id) !== folder)) report("в папку попали не все серверы — пришли скриншот", true);
            saveLater(count);
            window.setTimeout(() => popCell(findCell(folder) ? folder : first), 80);
        } catch (e) {
            report(`не удалось создать папку: ${e}`, true);
        }
    }, 360 + ids.length * 45);
}

function startFolderTools(): void {
    window.addEventListener("click", onPickEvent, true);
    window.addEventListener("mousedown", onPickEvent, true);
    window.addEventListener("keydown", onPickKey, true);
}

function stopFolderTools(): void {
    window.removeEventListener("click", onPickEvent, true);
    window.removeEventListener("mousedown", onPickEvent, true);
    window.removeEventListener("keydown", onPickKey, true);
    stopPicking();
    window.clearTimeout(mergeTimer);
    clearFlying();
    document.querySelector(".ha-folder-btn")?.remove();
}

// ───────────────────────────── папки серверов ─────────────────────────────
//
// Фон раскрытой папки ищем по внешнему виду (узкий высокий закрашенный блок со скруглением), а не по названию класса.
// Когда Dock увеличивает и раздвигает иконки, фон растягивается вместе с серверами своей папки.

interface Folder {
    el: HTMLElement;              // то, что у Discord рисует фон
    members: HTMLElement[];
    bg: HTMLElement;              // что растягиваем: сам пустой фон или (если на нём лежат серверы) своя подложка
    own: boolean;                 // bg — это сам элемент Discord
    grown: boolean;
    height: number;               // высота, замеренная при mapFolders (не читаем layout каждый кадр Dock)
    key: string;                  // что записано сейчас
    saved: string[];              // inline-стили Discord, чтобы вернуть их как были
}

// пустой фон просто растягиваем: его цвет и вид остаются родными
const OWN_PROPS = ["translate", "scale", "transition"];
const HOST_PROPS = ["position", "isolation", "overflow", "background", "border-color", "box-shadow", "transition"];
// для контейнера с серверами запоминаем вид один раз, пока плагин его ещё не менял
const paintCache = new WeakMap<HTMLElement, { background: string; border: string; borderRadius: string; boxShadow: string; edges: number[]; position: string; }>();
let folders: Folder[] = [];
let folderTimer: number | undefined;
const folderCap = new Map<HTMLElement, number>(); // максимум увеличения, при котором иконка не шире своей папки

function restoreFolder(f: Folder, deferTransition = false): (() => void) | null {
    if (!f.grown) return null;
    f.grown = false;
    f.key = "";
    const props = f.own ? OWN_PROPS : HOST_PROPS;
    const put = (i: number) => f.saved[i]
        ? f.el.style.setProperty(props[i], f.saved[i])
        : f.el.style.removeProperty(props[i]);
    if (!f.own) f.bg.style.display = "none";
    // Цвет возвращаем мгновенно: иначе переход Discord начался бы с прозрачного.
    f.el.style.setProperty("transition", "none", "important");
    for (let i = 0; i < props.length - 1; i++) put(i);

    // При массовом восстановлении откладываем возврат transition до одного общего
    // reflow, вместо принудительного layout отдельно для каждой папки.
    const restoreTransition = () => put(props.length - 1);
    if (!deferTransition) {
        void f.el.offsetHeight;
        restoreTransition();
        return null;
    }
    return restoreTransition;
}

function restoreFolders(): void {
    const restoreTransitions: Array<() => void> = [];
    for (const folder of folders) {
        const restore = restoreFolder(folder, true);
        if (restore) restoreTransitions.push(restore);
    }
    if (restoreTransitions.length) {
        // Один принудительный пересчёт для всех папок вместо одного на каждую.
        void document.documentElement.offsetHeight;
        for (const restore of restoreTransitions) restore();
    }
}

function mapFolders(): void {
    restoreFolders();
    folders = [];
    folderCap.clear();
    const list = document.querySelector<HTMLElement>('[data-list-id="guildsnav"]');
    const inside = new Set<HTMLElement>();
    const near = new Set<HTMLElement>();

    if (list) {
        const cells = Array.from(taggedCells).map(cell => {
            const r = cell.getBoundingClientRect();
            return { cell, mid: r.top + r.height / 2 };
        });

        for (const el of Array.from(list.querySelectorAll<HTMLElement>("div, span"))) {
            const w = el.offsetWidth;
            const h = el.offsetHeight;
            if (w < 40 || w > 60 || h < 80 || el.classList.contains("ha-folder-bg") || el.closest("[data-ha-mover]")) continue;

            const cs = getComputedStyle(el);
            const painted = paintCache.has(el) || !/^transparent$|, 0\)$/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0;
            if (!painted || parseFloat(cs.borderTopLeftRadius) < 6) continue;

            const r = el.getBoundingClientRect();
            const members = cells.filter(c => c.mid > r.top && c.mid < r.bottom).map(c => c.cell);
            if (!members.length || folders.some(f => f.members.some(m => members.includes(m)))) continue;

            const own = !el.querySelector(GUILD_ITEM);
            if (own && cs.position !== "absolute") continue;

            let bg = el;
            if (!own) {
                if (!paintCache.has(el)) {
                    paintCache.set(el, {
                        background: cs.background, border: cs.border, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow,
                        edges: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(v => parseFloat(v) || 0),
                        position: cs.position
                    });
                }
                bg = el.querySelector<HTMLElement>(":scope > .ha-folder-bg") ??
                    el.appendChild(Object.assign(document.createElement("div"), { className: "ha-folder-bg" }));
                bg.style.display = "none";
            }
            folders.push({ el, members, bg, own, grown: false, height: h || 1, key: "", saved: [] });

            for (const m of members) folderCap.set(m, Math.max(1.06, w / (cellItem(m)?.offsetHeight || 40)));
            members.forEach(m => inside.add(m));
            for (const c of cells) {
                if (c.mid > r.top - 70 && c.mid < r.bottom + 70) near.add(c.cell);
            }
        }
    }

    inside.forEach(c => near.delete(c));
    syncAttr("data-ha-infolder", inside);
    syncAttr("data-ha-nearfolder", near);
}

// Меняем только верх и низ: ширина папки всегда остаётся родной. Подложка привязана к краям элемента Discord,
// поэтому сама следует за ним, пока папка раскрывается или сворачивается.
function growFolder(f: Folder, dTop: number, dBottom: number, smooth = false): void {
    if (!ghost && Math.abs(dTop) < 0.1 && Math.abs(dBottom) < 0.1) {
        restoreFolder(f);
        return;
    }

    const paint = f.own ? null : paintCache.get(f.el)!;
    if (!f.grown) {
        f.saved = (f.own ? OWN_PROPS : HOST_PROPS).map(p => f.el.style.getPropertyValue(p));
        if (paint) {
            const [top, right, bottom, left] = paint.edges;
            Object.assign(f.bg.style, {
                display: "block", position: "absolute", zIndex: "-1", pointerEvents: "none", boxSizing: "border-box", margin: "0",
                top: `${-top}px`, right: `${-right}px`, bottom: `${-bottom}px`, left: `${-left}px`,
                background: paint.background, border: paint.border, borderRadius: paint.borderRadius, boxShadow: paint.boxShadow
            });
            f.el.style.setProperty("transition", "none", "important");
            if (paint.position === "static") f.el.style.setProperty("position", "relative");
            f.el.style.setProperty("isolation", "isolate");
            f.el.style.setProperty("overflow", "visible", "important");
            f.el.style.setProperty("background", "transparent", "important");
            f.el.style.setProperty("border-color", "transparent", "important");
            f.el.style.setProperty("box-shadow", "none", "important");
        }
        f.grown = true;
    }

    // при перетаскивании меняемся плавно, а в кадрах Dock — сразу (плавность уже даёт пружина)
    const transition = !smooth ? "none" : paint ? "top .18s, bottom .18s" : "translate .18s, scale .18s";
    if (f.bg.style.transition !== transition) {
        f.bg.style.setProperty("transition", transition, "important");
        void f.bg.offsetHeight;
    }

    const height = paint ? 0 : f.height || 1;
    const key = `${dTop.toFixed(1)}|${dBottom.toFixed(1)}|${height}`;
    if (key === f.key) return;
    f.key = key;

    if (paint) {
        f.bg.style.top = `${(dTop - paint.edges[0]).toFixed(1)}px`;
        f.bg.style.bottom = `${(-dBottom - paint.edges[2]).toFixed(1)}px`;
    } else {
        f.el.style.setProperty("translate", `0 ${((dTop + dBottom) / 2).toFixed(1)}px`, "important");
        f.el.style.setProperty("scale", `1 ${((height + dBottom - dTop) / height).toFixed(4)}`, "important");
    }
}

// Вызывается из кадра Dock: фон повторяет края увеличенных иконок своей папки.
function applyFolders(): void {
    if (ghost) return; // во время перетаскивания фоном управляет stretchFolders
    for (const f of folders) {
        let top0 = Infinity, top1 = Infinity, bot0 = -Infinity, bot1 = -Infinity;
        for (const cell of f.members) {
            const st = dockMap.get(cell);
            if (!st) continue;
            const half = st.h / 2;
            top0 = Math.min(top0, st.center - half);
            bot0 = Math.max(bot0, st.center + half);
            top1 = Math.min(top1, st.center + st.y + st.off - half * st.s);
            bot1 = Math.max(bot1, st.center + st.y + st.off + half * st.s);
        }
        if (Number.isFinite(top0)) growFolder(f, top1 - top0, bot1 - bot0);
    }
}

// ───────────────────────────── приближение в голосовом окне ─────────────────────────────
//
// Клик по участнику или демке: Discord меняет раскладку мгновенно, а мы плавно «довозим» плитку
// со старого места и размера до нового (и так же обратно).

const VOICE_TILE = '[class*="tileWrapper_"]';
const VIDEO_TILE = "[data-selenium-video-tile]";
let voiceRun = 0;

function voiceTileOf(el: Element): HTMLElement | null {
    return el.closest<HTMLElement>(VOICE_TILE) ?? el.closest<HTMLElement>(VIDEO_TILE);
}

// после клика React может пересоздать плитку — ищем самую большую с тем же участником
function findVoiceTile(id: string | null, old: HTMLElement): HTMLElement | null {
    if (old.isConnected) return old;
    if (!id) return null;
    let best: HTMLElement | null = null;
    let area = 0;
    document.querySelectorAll(`[data-selenium-video-tile="${CSS.escape(id)}"]`).forEach(v => {
        const tile = voiceTileOf(v);
        const r = tile?.getBoundingClientRect();
        if (r && r.width * r.height > area) { best = tile; area = r.width * r.height; }
    });
    return best;
}

function onVoiceClick(e: MouseEvent): void {
    if (!settings.store.voiceZoom || e.button !== 0 || !(e.target instanceof Element)) return;
    const tile = voiceTileOf(e.target);
    if (!tile) return;

    const from = tile.getBoundingClientRect();
    const id = (tile.matches(VIDEO_TILE) ? tile : tile.querySelector(VIDEO_TILE))?.getAttribute("data-selenium-video-tile") ?? null;
    const run = ++voiceRun;
    const started = performance.now();
    let lastMeasure = 0;

    const watch = () => {
        if (run !== voiceRun) return;
        const now = performance.now();
        // Размер плитки проверяем 20 раз/с: этого достаточно для подхвата новой
        // раскладки, но не заставляет браузер читать layout на каждом кадре.
        if (now - lastMeasure >= 50) {
            lastMeasure = now;
            const el = findVoiceTile(id, tile);
            const r = el?.getBoundingClientRect();
            if (el && r?.width && r.height && (Math.abs(r.width - from.width) > 8 || Math.abs(r.height - from.height) > 8)) {
                const start = `translate(${from.left - r.left}px, ${from.top - r.top}px) scale(${from.width / r.width}, ${from.height / r.height})`;
                el.animate([
                    { transformOrigin: "0 0", transform: start, zIndex: 10 },
                    { transformOrigin: "0 0", transform: "translate(0px, 0px) scale(1, 1)", zIndex: 10 }
                ], { duration: 320, easing: OPEN_EASE, composite: "add" });
                return;
            }
        }
        if (now - started < 600) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
}

// ───────────────────────────── анимация при переключении страниц ─────────────────────────────

function onNavigate(): void {
    const s = settings.store;
    if (!s.openEnabled || !s.openPages) return;

    requestAnimationFrame(() => requestAnimationFrame(() => {
        // «лёгкий» режим: для больших страниц — только плавное появление (opacity), без масштаба/сдвига
        const frames = s.openLiteBig ? OPEN.fade : (OPEN[s.openAnimation] ?? OPEN.zoom);
        document.querySelectorAll(PAGE_SELECTOR).forEach(el => {
            el.animate(frames, { duration: s.openLiteBig ? Math.min(s.openSpeed, 220) : s.openSpeed, easing: OPEN_EASE });
        });
    }));
}

// ───────────────────────────── анимация новых сообщений ─────────────────────────────

const recentNonces = new Set<string>(); // чтобы свою отправленную строку не анимировать дважды (временная → настоящая)
let messagesPlaying = 0;

function findMessageEl(channelId: string, messageId: string): HTMLElement | null {
    const byId = document.getElementById(`chat-messages-${channelId}-${messageId}`);
    if (byId) return byId;
    if (!/^\d+$/.test(messageId)) return null;
    return document.querySelector<HTMLElement>(`[id^="chat-messages-"][id$="-${messageId}"]`);
}

function animateMessage(channelId: string, messageId: string, tries: number): void {
    // сообщение рисуется React'ом не мгновенно — подождём несколько кадров, но не дольше ~0.2 с
    const el = findMessageEl(channelId, messageId);
    if (!el) {
        if (tries < 12 && SelectedChannelStore.getChannelId() === channelId) {
            requestAnimationFrame(() => animateMessage(channelId, messageId, tries + 1));
        }
        return;
    }

    const s = settings.store;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return; // за пределами экрана — незачем

    const frames = MESSAGE_ANIMS[s.messageAnimation] ?? MESSAGE_ANIMS.slideRight;
    messagesPlaying++;
    const anim = el.animate(frames, { duration: s.messageSpeed, easing: OPEN_EASE });
    const done = () => { messagesPlaying = Math.max(0, messagesPlaying - 1); };
    anim.onfinish = done;
    anim.oncancel = done;
}

function onMessageCreate(e: any): void {
    const s = settings.store;
    if (!s.messageEnabled || document.hidden) return; // окно свёрнуто — ничего не считаем

    const channelId: string | undefined = e?.channelId;
    const message = e?.message;
    if (!channelId || !message?.id || e.isPushNotification) return;

    // только чат, который открыт прямо сейчас
    if (channelId !== SelectedChannelStore.getChannelId()) return;

    if (message.nonce) {
        if (recentNonces.has(message.nonce)) return;
        recentNonces.add(message.nonce);
        if (recentNonces.size > 50) {
            const first = recentNonces.values().next().value;
            if (first !== undefined) recentNonces.delete(first);
        }
    }

    if (!s.messageOwn && message.author?.id === UserStore.getCurrentUser()?.id) return;

    // при потоке сообщений (спам) не анимируем всё подряд, чтобы не просаживать fps
    if (messagesPlaying >= 6) return;

    animateMessage(channelId, message.id, 0);
}

// ───────────────────────────── «идёт прокрутка» ─────────────────────────────
// Пока что-то прокручивается, hover-анимации выключены (см. NOT_SCROLLING). Через 120 мс после последнего
// события прокрутки включаются снова. Обработчик пассивный и очень лёгкий.

let scrollingTimer: number | undefined;

function stopScrollingClass(): void {
    document.documentElement.classList.remove("ha-scrolling");
}

function onAnyScroll(): void {
    const cl = document.documentElement.classList;
    if (!cl.contains("ha-scrolling")) cl.add("ha-scrolling");
    if (scrollingTimer !== undefined) window.clearTimeout(scrollingTimer);
    scrollingTimer = window.setTimeout(stopScrollingClass, 120);
}

// ───────────────────────────── плагин ─────────────────────────────

export default definePlugin({
    name: "HoverAnimations",
    description: "Плавные анимации наведения, новых сообщений и открытия окон. Фоновые и кликовые частицы выключены по умолчанию.",
    authors: [{ name: "You", id: 0n }],
    settings,

    start() {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.appendChild(styleEl);
        updateStyle();

        if (!document.hidden) {
            tick();
            tagTimer = window.setInterval(tick, 1500);
        }
        document.addEventListener("visibilitychange", onVisibilityChange);

        FluxDispatcher.subscribe("CHANNEL_SELECT", onNavigate);
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
        document.addEventListener("scroll", onAnyScroll, { capture: true, passive: true });

        startParticles(getParticleSettings);
        startClickEffects(getClickSettings);
        startServerDrag();
        startFolderTools();
        document.addEventListener("click", onVoiceClick, true);
    },

    stop() {
        document.removeEventListener("click", onVoiceClick, true);
        voiceRun++;
        stopFolderTools();
        stopServerDrag();
        stopParticles();
        stopClickEffects();
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", onNavigate);
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        document.removeEventListener("scroll", onAnyScroll, true);
        if (scrollingTimer !== undefined) window.clearTimeout(scrollingTimer);
        scrollingTimer = undefined;
        stopScrollingClass();
        stopObserver();
        recentNonces.clear();
        messagesPlaying = 0;

        if (tagTimer !== undefined) window.clearInterval(tagTimer);
        tagTimer = undefined;
        stopDock();
        untagCells();

        styleEl?.remove();
        styleEl = null;
    }
});