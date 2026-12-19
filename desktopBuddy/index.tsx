/*
 * DesktopBuddy — Equicord userplugin
 * Положи в: src/userplugins/desktopBuddy/index.tsx
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { cache } from "@webpack";
import * as WebpackCommon from "@webpack/common";
import {
    ChannelStore,
    ReactDOM,
    RelationshipStore,
    useEffect,
    UserStore,
    UserUtils,
    useRef,
    useState
} from "@webpack/common";
import type { PointerEvent as ReactPointerEvent, ReactElement } from "react";

/* ------------------------------------------------------------------ */
/* Настройки                                                           */
/* ------------------------------------------------------------------ */

const settings = definePluginSettings({
    // Хранит ID выбранного друга. Скрыто: выбирается через список.
    friendUserId: {
        type: OptionType.STRING,
        description: "ID выбранного друга (выбирается в списке «Друг для головы»).",
        default: "",
        hidden: true
    },
    friendPicker: {
        type: OptionType.COMPONENT,
        component: () => <FriendPicker />
    },
    avatarSource: {
        type: OptionType.SELECT,
        description: "Чья аватарка будет у человечка вместо головы.",
        options: [
            { label: "Аватарка лучшего друга (выбранного выше)", value: "bestFriend", default: true },
            { label: "Моя аватарка", value: "self" },
            { label: "Своя ссылка на картинку", value: "customUrl" }
        ]
    },
    customAvatarUrl: {
        type: OptionType.STRING,
        description:
            "Необязательная прямая ссылка на картинку. Если заполнено — используется вместо аватарки друга.",
        default: ""
    },
    walkEnabled: {
        type: OptionType.BOOLEAN,
        description: "Человечек ходит по нижней границе окна, останавливается и осматривается.",
        default: true
    },
    idleActivities: {
        type: OptionType.BOOLEAN,
        description:
            "Иногда останавливается и занимается делом: машет рукой (глядя прямо на экран), садится и пьёт воду, танцует, делает зарядку и растяжку, думает, дремлет и крутит сальто.",
        default: true
    },
    interactWithDiscord: {
        type: OptionType.BOOLEAN,
        description:
            "Раз в 8–15 секунд человечек выбирает вкладку/канал/сервер, бежит, допрыгивает и кликает по нему.",
        default: false
    },
    quickClickPush: {
        type: OptionType.BOOLEAN,
        description: "Быстрый клик по человечку толкает его в сторону от курсора.",
        default: false
    },
    standOnUi: {
        type: OptionType.BOOLEAN,
        description:
            "Можно ставить человечка на элементы интерфейса Discord (окна, панели, кнопки): он стоит на их верхней грани и падает, если сойдёт с края. Если выключено — он ходит только по низу окна.",
        default: false
    },
    scale: {
        type: OptionType.SLIDER,
        description: "Размер человечка.",
        default: 1,
        markers: [0.75, 1, 1.25, 1.5],
        stickToMarkers: false
    },

    // Гардероб. Всё скрыто — меняется в блоке «Гардероб». По умолчанию — как в первой версии.
    outfit: { type: OptionType.STRING, description: "Старое поле (миграция)", default: "tshirt", hidden: true },
    topId: { type: OptionType.STRING, description: "Верх", default: "tshirt", hidden: true },
    bottomId: { type: OptionType.STRING, description: "Низ", default: "pants", hidden: true },
    shoesId: { type: OptionType.STRING, description: "Обувь", default: "sneakers", hidden: true },
    hatId: { type: OptionType.STRING, description: "Головной убор", default: "none", hidden: true },
    faceId: { type: OptionType.STRING, description: "Очки", default: "none", hidden: true },
    extraId: { type: OptionType.STRING, description: "Аксессуар", default: "none", hidden: true },
    shirtColor: { type: OptionType.STRING, description: "Цвет верха", default: "#5865f2", hidden: true },
    pantsColor: { type: OptionType.STRING, description: "Цвет низа", default: "#2b2d31", hidden: true },
    shoeColor: { type: OptionType.STRING, description: "Цвет обуви", default: "#111214", hidden: true },
    hatColor: { type: OptionType.STRING, description: "Цвет головного убора", default: "#d64545", hidden: true },
    extraColor: { type: OptionType.STRING, description: "Цвет аксессуара", default: "#e5484d", hidden: true },
    skinColor: { type: OptionType.STRING, description: "Цвет кожи", default: "#f2c9a5", hidden: true },
    // положение и размер аксессуаров (меняются в блоке «Гардероб»)
    hatX: { type: OptionType.NUMBER, description: "Головной убор: сдвиг X", default: 0, hidden: true },
    hatY: { type: OptionType.NUMBER, description: "Головной убор: сдвиг Y", default: 0, hidden: true },
    hatScale: { type: OptionType.NUMBER, description: "Головной убор: размер", default: 1, hidden: true },
    faceX: { type: OptionType.NUMBER, description: "Очки: сдвиг X", default: 0, hidden: true },
    faceY: { type: OptionType.NUMBER, description: "Очки: сдвиг Y", default: 0, hidden: true },
    faceScale: { type: OptionType.NUMBER, description: "Очки: размер", default: 1, hidden: true },
    extraX: { type: OptionType.NUMBER, description: "Аксессуар: сдвиг X", default: 0, hidden: true },
    extraY: { type: OptionType.NUMBER, description: "Аксессуар: сдвиг Y", default: 0, hidden: true },
    extraScale: { type: OptionType.NUMBER, description: "Аксессуар: размер", default: 1, hidden: true },
    buddyEditor: {
        type: OptionType.COMPONENT,
        component: () => <BuddyEditor />
    }
});

/* ------------------------------------------------------------------ */
/* Константы                                                           */
/* ------------------------------------------------------------------ */

const ROOT_ID = "equicord-desktop-buddy-root";
const STYLE_ID = "equicord-desktop-buddy-style";
const DEFAULT_AVATAR = "https://cdn.discordapp.com/embed/avatars/0.png";

const BASE_W = 80;
const BASE_H = 120;
const GRAVITY = 2400;
const RESTITUTION = 0.45;
const WALK_SPEED = 75;
const RUN_SPEED = 300;
const MAX_THROW = 2600;
const MAX_JUMP_VX = 650;
const HAND_DX = 14;
const HAND_Y = 23;

const WAVE_DUR = 2.4;
const DRINK_AT = 0.6; // сколько он садится, прежде чем достать бутылку
const DRINK_SEQ = 5.7; // длина последовательности «достал → выпил → убрал»
const DRINK_DUR = DRINK_AT + DRINK_SEQ + 0.7;
const STRETCH_DUR = 3.4;
const THINK_DUR = 3.8;
const FLIP_VY = 900;
const FEET_Y = 116; // где в рисунке (из 120) находятся подошвы

// точка бутылки на земле за спиной (там же оказывается рука при наклоне назад)
const REACH_ANGLE = -42;
const BOTTLE_BACK_X = 34 + 29 * Math.sin((REACH_ANGLE * Math.PI) / 180);
const BOTTLE_BACK_Y = 52 + 29 * Math.cos((REACH_ANGLE * Math.PI) / 180);
const BOTTLE_HIDDEN_X = 36;

const TARGET_SELECTOR =
    'nav a[href], [role="tab"], [data-list-item-id^="channels___"], [data-list-item-id^="guildsnav___"]';
const BLOCKING_LAYERS = '[role="dialog"], [aria-modal="true"], [class*="standardSidebarView"]';
const DANGEROUS =
    /log\s?out|sign\s?out|logout|выйти|выход|выйд|delete|remove|удал|send|отправ|call|звон|вызов|disconnect|отключ|leave|покинут|settings|настройк|report|пожалов|block|заблок|\bkick|\bban\b|mute|мут|deafen|camera|камер|screen|демонстр|purchase|buy|купить|subscribe|gift|подар/i;
const TEXT_CHANNEL_TYPES = new Set([0, 5, 11, 12, 15, 16]);

const CSS = `
#${ROOT_ID}{position:fixed;inset:0;z-index:100000;pointer-events:none;overflow:hidden}
#${ROOT_ID} .db-buddy{position:absolute;left:0;top:0;width:${BASE_W}px;height:${BASE_H}px;
  transform-origin:0 0;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none;will-change:transform}
#${ROOT_ID} .db-svg *{pointer-events:auto;cursor:grab}
#${ROOT_ID} .db-head{pointer-events:auto;cursor:grab}
#${ROOT_ID} .db-buddy.db-grabbing .db-head,
#${ROOT_ID} .db-buddy.db-grabbing .db-svg *{cursor:grabbing}
`;

/* ------------------------------------------------------------------ */
/* Типы и утилиты                                                      */
/* ------------------------------------------------------------------ */

type Dir = 1 | -1;
type BuddyState =
    | "idle" | "walk" | "approach" | "grabbed" | "thrown" | "land" | "jumpClick" | "pushed"
    | "wave" | "sit" | "drink" | "dance" | "stretch" | "think" | "exercise" | "sleep" | "flip";

const ACTIVITY_STATES: BuddyState[] = ["wave", "sit", "drink", "dance", "stretch", "think", "exercise", "sleep"];
const GROUND_STATES: BuddyState[] = ["idle", "walk", "approach", "land", ...ACTIVITY_STATES];

const ACTIVITY_WEIGHTS: { kind: BuddyState; w: number; }[] = [
    { kind: "wave", w: 14 },
    { kind: "sit", w: 10 },
    { kind: "drink", w: 13 },
    { kind: "dance", w: 12 },
    { kind: "stretch", w: 9 },
    { kind: "think", w: 9 },
    { kind: "exercise", w: 9 },
    { kind: "sleep", w: 7 },
    { kind: "flip", w: 10 }
];

interface Sample { x: number; y: number; t: number; }

interface PoseValues {
    armF: number;
    armB: number;
    legF: number;
    legB: number;
    bob: number;
    headRot: number;
}

interface ExtraState {
    bottleMode: 0 | 1 | 2; // 0 — нет, 1 — стоит на земле за спиной, 2 — в руке
    bottleTilt: number;
    bottleX: number;
    water: number;
    fx: 0 | 1 | 2; // 1 — «Zzz», 2 — «?»
    fxT: number;
}

interface ViewState {
    turn: number; // -1…1: куда повёрнут (меняется плавно, поворот виден)
    front: number; // 0…1: смотрит прямо на экран
}

interface PoseTarget extends PoseValues, ExtraState {
    sx: number;
    sy: number;
}

interface Sim extends ExtraState, ViewState {
    x: number; y: number; vx: number; vy: number;
    grounded: boolean;
    grabbed: boolean;
    state: BuddyState;
    stateTime: number;
    t: number;
    facing: Dir;
    dir: Dir;
    phase: number;
    rot: number;
    av: number;
    swing: number;
    swingV: number;
    hvx: number;
    px: number;
    landPower: number;
    nextDecision: number;
    nextTurn: number;
    nextInteract: number;
    nextActivity: number;
    activityDur: number;
    drinkAt: number; // когда в «сидении» начать пить (меньше 0 — не пить)
    platform: HTMLElement | null; // элемент интерфейса, на котором он стоит
    slackUntil: number;
    target: HTMLElement | null;
    approachStart: number;
    jumpEl: HTMLElement | null;
    jumpClicked: boolean;
    pressT: number;
    grabDX: number; grabDY: number;
    downX: number; downY: number; downT: number;
    moved: number;
    samples: Sample[];
    pose: PoseValues;
    sx: number;
    sy: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (x: number) => x * x * (3 - 2 * x);
const rad = (d: number) => (d * Math.PI) / 180;
const flipDir = (d: Dir): Dir => (d === 1 ? -1 : 1);
const wrapAngle = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

function getScale(): number {
    const v = Number(settings.store.scale);
    return Number.isFinite(v) ? clamp(v, 0.5, 2) : 1;
}

function createSim(): Sim {
    return {
        x: Math.max(0, window.innerWidth / 2 - BASE_W / 2),
        y: -BASE_H * 2,
        vx: 0, vy: 0,
        grounded: false,
        grabbed: false,
        state: "thrown",
        stateTime: 0,
        t: 0,
        facing: 1,
        dir: 1,
        phase: 0,
        rot: 0, av: 0,
        swing: 0, swingV: 0,
        hvx: 0, px: 0,
        landPower: 1,
        nextDecision: 1.5,
        nextTurn: 3,
        nextInteract: rand(8, 15),
        nextActivity: rand(6, 12),
        activityDur: 3,
        drinkAt: -1,
        platform: null,
        slackUntil: 0,
        target: null,
        approachStart: 0,
        jumpEl: null,
        jumpClicked: false,
        pressT: -1,
        grabDX: 0, grabDY: 0,
        downX: 0, downY: 0, downT: 0,
        moved: 0,
        samples: [],
        pose: { armF: 0, armB: 0, legF: 0, legB: 0, bob: 0, headRot: 0 },
        sx: 1, sy: 1,
        bottleMode: 0, bottleTilt: 0, bottleX: BOTTLE_HIDDEN_X, water: 1,
        fx: 0, fxT: 0,
        turn: 1, front: 0
    };
}

function pickActivity(): BuddyState {
    const total = ACTIVITY_WEIGHTS.reduce((a, b) => a + b.w, 0);
    let r = Math.random() * total;
    for (const a of ACTIVITY_WEIGHTS) {
        r -= a.w;
        if (r <= 0) return a.kind;
    }
    return "wave";
}

function activityDuration(kind: BuddyState): number {
    switch (kind) {
        case "wave": return WAVE_DUR;
        case "sit": return rand(4, 9);
        case "drink": return DRINK_DUR;
        case "dance": return rand(4, 7);
        case "stretch": return STRETCH_DUR;
        case "think": return THINK_DUR;
        case "exercise": return rand(4, 6.5);
        case "sleep": return rand(7, 11);
        default: return 3;
    }
}

/* ------------------------------------------------------------------ */
/* Аватарка                                                            */
/* ------------------------------------------------------------------ */

interface AvatarUserLike {
    username?: string;
    globalName?: string | null;
    getAvatarURL?: (guildId?: string, size?: number, canAnimate?: boolean) => string;
}

const requestedUsers = new Set<string>();

function avatarOf(user: AvatarUserLike | null | undefined, size = 128, animate = true): string | null {
    try {
        return user?.getAvatarURL?.(undefined, size, animate) ?? null;
    } catch {
        return null;
    }
}

function friendAvatar(): string {
    const manual = settings.store.friendUserId.trim();
    let id = manual;
    if (!id) {
        try {
            id = RelationshipStore?.getFriendIDs?.()?.[0] ?? "";
        } catch {
            id = "";
        }
    }
    if (!id || !/^\d{5,25}$/.test(id)) return DEFAULT_AVATAR;

    const user = UserStore.getUser(id);
    if (!user) {
        if (!requestedUsers.has(id)) {
            requestedUsers.add(id);
            UserUtils?.getUser?.(id)?.catch?.(() => requestedUsers.delete(id));
        }
        return DEFAULT_AVATAR;
    }
    return avatarOf(user) ?? DEFAULT_AVATAR;
}

function resolveAvatarUrl(): string {
    const st = settings.store;
    const custom = st.customAvatarUrl.trim();
    switch (st.avatarSource) {
        case "self":
            return avatarOf(UserStore.getCurrentUser()) ?? DEFAULT_AVATAR;
        default:
            return custom || friendAvatar();
    }
}

function useAvatarUrl(): [string, () => void] {
    const { avatarSource, friendUserId, customAvatarUrl } = settings.use([
        "avatarSource",
        "friendUserId",
        "customAvatarUrl"
    ]);
    const failed = useRef(new Set<string>());
    const compute = () => {
        const next = resolveAvatarUrl();
        return failed.current.has(next) ? DEFAULT_AVATAR : next;
    };
    const [url, setUrl] = useState(compute);

    useEffect(() => {
        const update = () => setUrl(compute());
        update();
        const id = window.setInterval(update, 4000);
        return () => window.clearInterval(id);
    }, [avatarSource, friendUserId, customAvatarUrl]);

    const onError = () => {
        failed.current.add(url);
        setUrl(DEFAULT_AVATAR);
    };
    return [url, onError];
}

/* ------------------------------------------------------------------ */
/* Выбор друга в настройках                                            */
/* ------------------------------------------------------------------ */

interface FriendInfo {
    id: string;
    name: string;
    avatar: string;
}

function getFriends(): FriendInfo[] {
    let ids: string[] = [];
    try {
        ids = RelationshipStore?.getFriendIDs?.() ?? [];
    } catch {
        ids = [];
    }
    const out: FriendInfo[] = [];
    for (const id of ids) {
        const u = UserStore.getUser(id) as unknown as AvatarUserLike | undefined;
        if (!u) continue;
        out.push({
            id,
            name: u.globalName || u.username || id,
            avatar: avatarOf(u, 40, false) ?? DEFAULT_AVATAR
        });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

function FriendRow(props: { name: string; avatar: string; selected: boolean; onPick: () => void; }): ReactElement {
    return (
        <div
            onClick={props.onPick}
            style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "6px 10px",
                borderRadius: 6,
                cursor: "pointer",
                color: "var(--text-default, var(--text-normal))",
                background: props.selected ? "var(--background-modifier-selected)" : "transparent"
            }}
            onMouseEnter={e => {
                if (!props.selected) e.currentTarget.style.background = "var(--background-modifier-hover)";
            }}
            onMouseLeave={e => {
                if (!props.selected) e.currentTarget.style.background = "transparent";
            }}
        >
            <img
                src={props.avatar}
                alt=""
                draggable={false}
                style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
            />
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {props.name}
            </span>
            {props.selected && <span style={{ opacity: 0.8 }}>✓</span>}
        </div>
    );
}

function FriendPicker(): ReactElement {
    const { friendUserId } = settings.use(["friendUserId"]);
    const [query, setQuery] = useState("");
    const [, setTick] = useState(0);

    useEffect(() => {
        const id = window.setInterval(() => setTick(n => n + 1), 3000);
        return () => window.clearInterval(id);
    }, []);

    const friends = getFriends();
    const q = query.trim().toLowerCase();
    const filtered = q ? friends.filter(f => f.name.toLowerCase().includes(q)) : friends;
    const current = friends.find(f => f.id === friendUserId);

    return (
        <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 4, color: "var(--header-primary, var(--text-default))" }}>
                Друг для головы
            </div>
            <div style={{ fontSize: 13, marginBottom: 8, color: "var(--text-muted)" }}>
                Сейчас:{" "}
                {friendUserId
                    ? current?.name ?? `пользователь ${friendUserId}`
                    : "автоматически (первый друг из списка)"}
            </div>
            <input
                value={query}
                onChange={e => setQuery(e.currentTarget.value)}
                placeholder="Поиск по друзьям…"
                style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 10px",
                    marginBottom: 6,
                    borderRadius: 6,
                    border: "none",
                    outline: "none",
                    color: "var(--text-default, var(--text-normal))",
                    background: "var(--input-background, var(--background-tertiary))"
                }}
            />
            <div
                style={{
                    maxHeight: 260,
                    overflowY: "auto",
                    padding: 4,
                    borderRadius: 8,
                    background: "var(--background-secondary, var(--background-base-low))"
                }}
            >
                {!q && (
                    <FriendRow
                        name="Автоматически (первый друг)"
                        avatar={DEFAULT_AVATAR}
                        selected={!friendUserId}
                        onPick={() => { settings.store.friendUserId = ""; }}
                    />
                )}
                {filtered.map(f => (
                    <FriendRow
                        key={f.id}
                        name={f.name}
                        avatar={f.avatar}
                        selected={f.id === friendUserId}
                        onPick={() => { settings.store.friendUserId = f.id; }}
                    />
                ))}
                {filtered.length === 0 && (
                    <div style={{ padding: 10, color: "var(--text-muted)" }}>
                        {friends.length === 0 ? "Список друзей пока пуст или ещё не загрузился." : "Никого не найдено."}
                    </div>
                )}
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Гардероб: данные                                                    */
/* ------------------------------------------------------------------ */

type TopId = "tshirt" | "tank" | "shirt" | "sweater" | "hoodie" | "suit" | "jacket";
type BottomId = "pants" | "jeans" | "shorts" | "joggers" | "skirt";
type ShoesId = "sneakers" | "hightops" | "boots" | "barefoot";
type HatId = "none" | "cap" | "beanie" | "santa" | "crown" | "tophat" | "headphones";
type FaceId = "none" | "glasses" | "sunglasses";
type ExtraId = "none" | "scarf" | "backpack" | "cape";

interface Look {
    top: TopId;
    bottom: BottomId;
    shoes: ShoesId;
    hat: HatId;
    face: FaceId;
    extra: ExtraId;
}

interface OptionDef<T extends string> { id: T; label: string; }

const TOPS: OptionDef<TopId>[] = [
    { id: "tshirt", label: "Футболка" },
    { id: "tank", label: "Майка" },
    { id: "shirt", label: "Рубашка" },
    { id: "sweater", label: "Свитер" },
    { id: "hoodie", label: "Худи" },
    { id: "suit", label: "Костюм" },
    { id: "jacket", label: "Куртка" }
];
const BOTTOMS: OptionDef<BottomId>[] = [
    { id: "pants", label: "Штаны" },
    { id: "jeans", label: "Джинсы" },
    { id: "joggers", label: "Спортивки" },
    { id: "shorts", label: "Шорты" },
    { id: "skirt", label: "Юбка" }
];
const SHOES: OptionDef<ShoesId>[] = [
    { id: "sneakers", label: "Кеды" },
    { id: "hightops", label: "Высокие кеды" },
    { id: "boots", label: "Ботинки" },
    { id: "barefoot", label: "Босиком" }
];
const HATS: OptionDef<HatId>[] = [
    { id: "none", label: "Без шапки" },
    { id: "cap", label: "Кепка" },
    { id: "beanie", label: "Шапка" },
    { id: "santa", label: "Колпак" },
    { id: "crown", label: "Корона" },
    { id: "tophat", label: "Цилиндр" },
    { id: "headphones", label: "Наушники" }
];
const FACES: OptionDef<FaceId>[] = [
    { id: "none", label: "Без очков" },
    { id: "glasses", label: "Очки" },
    { id: "sunglasses", label: "Тёмные очки" }
];
const EXTRAS: OptionDef<ExtraId>[] = [
    { id: "none", label: "Ничего" },
    { id: "scarf", label: "Шарф" },
    { id: "backpack", label: "Рюкзак" },
    { id: "cape", label: "Плащ" }
];

function pickId<T extends string>(list: OptionDef<T>[], v: string, fallback: T): T {
    return list.find(o => o.id === v)?.id ?? fallback;
}

const DEFAULT_COLORS = {
    shirt: "#5865f2",
    pants: "#2b2d31",
    shoe: "#111214",
    hat: "#d64545",
    extra: "#e5484d",
    skin: "#f2c9a5"
};
const COLOR_PRESETS = [
    "#5865f2", "#3b82f6", "#1abc9c", "#3ba55d", "#f2c94c", "#f5a524",
    "#e5484d", "#ec4899", "#a855f7", "#f2f3f5", "#6b7280", "#2b2d31"
];
const SKIN_PRESETS = ["#ffe0c7", "#f2c9a5", "#e0ac69", "#c68642", "#8d5524", "#5c3a21"];

interface Palette {
    shirt: string; shirtDark: string;
    pants: string; pantsDark: string;
    shoe: string; shoeDark: string;
    hat: string; hatDark: string;
    extra: string; extraDark: string;
    skin: string; skinDark: string;
}

const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

function shade(hex: string, f: number): string {
    const n = parseInt(hex.slice(1), 16);
    const ch = (v: number) => clamp(Math.round(v * f), 0, 255).toString(16).padStart(2, "0");
    return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

function hexOr(v: string, fallback: string): string {
    return isHex(v) ? v.toLowerCase() : fallback;
}

interface RawColors {
    shirtColor: string;
    pantsColor: string;
    shoeColor: string;
    hatColor: string;
    extraColor: string;
    skinColor: string;
}

function buildPalette(raw: RawColors): Palette {
    const shirt = hexOr(raw.shirtColor, DEFAULT_COLORS.shirt);
    const pants = hexOr(raw.pantsColor, DEFAULT_COLORS.pants);
    const shoe = hexOr(raw.shoeColor, DEFAULT_COLORS.shoe);
    const hat = hexOr(raw.hatColor, DEFAULT_COLORS.hat);
    const extra = hexOr(raw.extraColor, DEFAULT_COLORS.extra);
    const skin = hexOr(raw.skinColor, DEFAULT_COLORS.skin);
    return {
        shirt,
        shirtDark: shirt === DEFAULT_COLORS.shirt ? "#4752c4" : shade(shirt, 0.8),
        pants,
        pantsDark: pants === DEFAULT_COLORS.pants ? "#1e1f22" : shade(pants, 0.7),
        shoe,
        shoeDark: shoe === DEFAULT_COLORS.shoe ? "#0b0b0d" : shade(shoe, 0.75),
        hat,
        hatDark: shade(hat, 0.72),
        extra,
        extraDark: shade(extra, 0.72),
        skin,
        skinDark: skin === DEFAULT_COLORS.skin ? "#d9a982" : shade(skin, 0.86)
    };
}

// Положение и размер аксессуаров (в единицах рисунка 80×120)
type TweakSlot = "hat" | "face" | "extra";

interface Tweak { x: number; y: number; s: number; }
type Tweaks = Record<TweakSlot, Tweak>;

const TWEAK_KEYS = {
    hat: { x: "hatX", y: "hatY", s: "hatScale" },
    face: { x: "faceX", y: "faceY", s: "faceScale" },
    extra: { x: "extraX", y: "extraY", s: "extraScale" }
} as const;

// центр масштабирования и размер рамки для перетаскивания
const TWEAK_ANCHOR: Record<TweakSlot, { cx: number; cy: number; w: number; h: number; }> = {
    hat: { cx: 40, cy: 8, w: 62, h: 40 },
    face: { cx: 40, cy: 23, w: 44, h: 18 },
    extra: { cx: 40, cy: 62, w: 56, h: 50 }
};

const TWEAK_LIMIT = 40;
const TWEAK_MIN_SCALE = 0.4;
const TWEAK_MAX_SCALE = 2.5;

function tweakTransform(t: Tweak, slot: TweakSlot): string {
    const a = TWEAK_ANCHOR[slot];
    return `translate(${t.x} ${t.y}) translate(${a.cx} ${a.cy}) scale(${t.s}) translate(${-a.cx} ${-a.cy})`;
}

const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);

function useLook(): { look: Look; palette: Palette; tweaks: Tweaks; } {
    const s = settings.use([
        "topId", "bottomId", "shoesId", "hatId", "faceId", "extraId",
        "shirtColor", "pantsColor", "shoeColor", "hatColor", "extraColor", "skinColor",
        "hatX", "hatY", "hatScale", "faceX", "faceY", "faceScale", "extraX", "extraY", "extraScale"
    ]);
    const look: Look = {
        top: pickId(TOPS, s.topId, "tshirt"),
        bottom: pickId(BOTTOMS, s.bottomId, "pants"),
        shoes: pickId(SHOES, s.shoesId, "sneakers"),
        hat: pickId(HATS, s.hatId, "none"),
        face: pickId(FACES, s.faceId, "none"),
        extra: pickId(EXTRAS, s.extraId, "none")
    };
    const tw = (x: unknown, y: unknown, sc: unknown): Tweak => ({
        x: clamp(num(x, 0), -TWEAK_LIMIT, TWEAK_LIMIT),
        y: clamp(num(y, 0), -TWEAK_LIMIT, TWEAK_LIMIT),
        s: clamp(num(sc, 1), TWEAK_MIN_SCALE, TWEAK_MAX_SCALE)
    });
    const tweaks: Tweaks = {
        hat: tw(s.hatX, s.hatY, s.hatScale),
        face: tw(s.faceX, s.faceY, s.faceScale),
        extra: tw(s.extraX, s.extraY, s.extraScale)
    };
    return { look, palette: buildPalette(s), tweaks };
}

/* ------------------------------------------------------------------ */
/* Гардероб: рисунки                                                   */
/* ------------------------------------------------------------------ */

function armShapes(top: TopId, c: Palette, back: boolean): ReactElement {
    const sleeve = back ? c.shirtDark : c.shirt;
    const skin = back ? c.skinDark : c.skin;

    if (top === "tank") {
        return (
            <g>
                <line x1="0" y1="0" x2="0" y2="25" stroke={skin} strokeWidth="6.5" strokeLinecap="round" />
                <circle cx="0" cy="26" r="4.2" fill={skin} />
            </g>
        );
    }
    if (top === "hoodie" || top === "sweater" || top === "suit" || top === "jacket") {
        const cuff = top === "suit" ? "#f2f3f5" : shade(sleeve, top === "jacket" ? 0.7 : 0.82);
        return (
            <g>
                <line x1="0" y1="0" x2="0" y2="24" stroke={sleeve} strokeWidth="8.5" strokeLinecap="round" />
                {top === "sweater" && (
                    <g stroke={shade(sleeve, 0.72)} strokeWidth="1.8">
                        <line x1="-4.2" y1="9" x2="4.2" y2="9" />
                        <line x1="-4.2" y1="14" x2="4.2" y2="14" />
                    </g>
                )}
                <line x1="0" y1="21.5" x2="0" y2="24" stroke={cuff} strokeWidth={top === "suit" ? 7 : 8.8} strokeLinecap="butt" />
                <circle cx="0" cy="26.5" r="4.2" fill={skin} />
            </g>
        );
    }
    // футболка, рубашка — короткий рукав
    return (
        <g>
            <line x1="0" y1="0" x2="0" y2="15" stroke={sleeve} strokeWidth="8" strokeLinecap="round" />
            <line x1="0" y1="14" x2="0" y2="25" stroke={skin} strokeWidth="6.5" strokeLinecap="round" />
            <circle cx="0" cy="26" r="4.2" fill={skin} />
        </g>
    );
}

function topShapes(top: TopId, c: Palette): ReactElement {
    switch (top) {
        case "tank":
            return (
                <g>
                    <rect x="31" y="46" width="18" height="38" rx="8" fill={c.shirt} />
                    <polygon points="35,46 45,46 40,57" fill={c.skin} />
                </g>
            );
        case "shirt":
            return (
                <g>
                    <rect x="30" y="46" width="20" height="38" rx="9" fill={c.shirt} />
                    <polygon points="34,46 40,57 33,55" fill={shade(c.shirt, 1.18)} />
                    <polygon points="46,46 40,57 47,55" fill={shade(c.shirt, 1.18)} />
                    <g fill={shade(c.shirt, 0.65)}>
                        <circle cx="40" cy="62" r="1" />
                        <circle cx="40" cy="69" r="1" />
                        <circle cx="40" cy="76" r="1" />
                    </g>
                    <rect x="43" y="60" width="5" height="6" rx="1" fill="none" stroke={shade(c.shirt, 0.78)} strokeWidth="0.8" />
                </g>
            );
        case "sweater":
            return (
                <g>
                    <rect x="29" y="46" width="22" height="38" rx="9" fill={c.shirt} />
                    <g stroke={shade(c.shirt, 0.74)} strokeWidth="2">
                        <line x1="30" y1="58" x2="50" y2="58" />
                        <line x1="29.5" y1="66" x2="50.5" y2="66" />
                        <line x1="29.5" y1="74" x2="50.5" y2="74" />
                    </g>
                    <rect x="33" y="45" width="14" height="8" rx="3" fill={shade(c.shirt, 0.82)} />
                </g>
            );
        case "hoodie":
            return (
                <g>
                    <rect x="28" y="46" width="24" height="38" rx="10" fill={c.shirt} />
                    <path d="M30 48 Q40 57 50 48" stroke={c.shirtDark} strokeWidth="3.2" fill="none" strokeLinecap="round" />
                    <rect x="32" y="64" width="16" height="10" rx="3.5" fill={shade(c.shirt, 0.88)} />
                    <line x1="37" y1="51" x2="37" y2="61" stroke="#f2f3f5" strokeWidth="1.3" strokeLinecap="round" />
                    <line x1="43" y1="51" x2="43" y2="61" stroke="#f2f3f5" strokeWidth="1.3" strokeLinecap="round" />
                </g>
            );
        case "suit":
            return (
                <g>
                    <rect x="29" y="46" width="22" height="38" rx="8" fill={c.shirt} />
                    <polygon points="35,46 45,46 40,64" fill="#f2f3f5" />
                    <polygon points="39,52 41,52 42.4,66 40,70 37.6,66" fill="#c93c4a" />
                    <path d="M35 46 L40 64 L45 46" stroke={c.shirtDark} strokeWidth="1.6" fill="none" strokeLinejoin="round" />
                    <circle cx="40" cy="74" r="1.2" fill={c.shirtDark} />
                </g>
            );
        case "jacket":
            return (
                <g>
                    <rect x="28" y="46" width="24" height="38" rx="8" fill={c.shirt} />
                    <rect x="33" y="45" width="14" height="6" rx="2.5" fill={shade(c.shirt, 0.7)} />
                    <line x1="40" y1="51" x2="40" y2="84" stroke={shade(c.shirt, 0.6)} strokeWidth="1.4" />
                    <rect x="28" y="79" width="24" height="5" rx="2" fill={shade(c.shirt, 0.7)} />
                    <rect x="31" y="60" width="6" height="1.6" rx="0.8" fill={shade(c.shirt, 0.6)} />
                    <rect x="43" y="60" width="6" height="1.6" rx="0.8" fill={shade(c.shirt, 0.6)} />
                </g>
            );
        default:
            return <rect x="30" y="46" width="20" height="38" rx="9" fill={c.shirt} />;
    }
}

function pelvisShapes(bottom: BottomId, c: Palette): ReactElement {
    if (bottom === "skirt") return <rect x="31" y="74" width="18" height="8" rx="4" fill={c.pants} />;
    return (
        <g>
            <rect x="31" y="76" width="18" height="12" rx="6" fill={c.pants} />
            {bottom === "jeans" && <rect x="31" y="76" width="18" height="2.6" rx="1.2" fill={shade(c.pants, 0.62)} />}
            {bottom === "joggers" && (
                <g>
                    <rect x="31" y="76" width="18" height="3" rx="1.5" fill={shade(c.pants, 0.78)} />
                    <line x1="39" y1="79" x2="38.5" y2="83" stroke="#f2f3f5" strokeWidth="0.9" />
                    <line x1="41" y1="79" x2="41.5" y2="83" stroke="#f2f3f5" strokeWidth="0.9" />
                </g>
            )}
        </g>
    );
}

function footShapes(shoes: ShoesId, c: Palette, back: boolean): ReactElement {
    const shoe = back ? c.shoeDark : c.shoe;
    const skin = back ? c.skinDark : c.skin;
    switch (shoes) {
        case "barefoot":
            return <ellipse cx="3" cy="29" rx="6.5" ry="3.2" fill={skin} />;
        case "boots":
            return (
                <g>
                    <line x1="0" y1="17" x2="0" y2="27" stroke={shoe} strokeWidth="10.6" strokeLinecap="butt" />
                    <ellipse cx="3" cy="29.4" rx="7.6" ry="4" fill={shoe} />
                    <rect x="-4.8" y="16" width="9.6" height="2.6" rx="1" fill="rgba(255,255,255,0.25)" />
                </g>
            );
        case "hightops":
            return (
                <g>
                    <line x1="0" y1="18" x2="0" y2="27" stroke={shoe} strokeWidth="9.6" strokeLinecap="butt" />
                    <ellipse cx="3" cy="29" rx="7" ry="3.6" fill={shoe} />
                    <ellipse cx="6.6" cy="29.6" rx="3.2" ry="2.5" fill="#f2f3f5" />
                    <g stroke="#f2f3f5" strokeWidth="0.9">
                        <line x1="-3" y1="21" x2="3" y2="21" />
                        <line x1="-3" y1="24" x2="3" y2="24" />
                    </g>
                </g>
            );
        default:
            return <ellipse cx="3" cy="29" rx="7" ry="3.6" fill={shoe} />;
    }
}

function legShapes(bottom: BottomId, shoes: ShoesId, c: Palette, back: boolean, footRef?: Ref<SVGGElement>): ReactElement {
    const pants = back ? c.pantsDark : c.pants;
    const skin = back ? c.skinDark : c.skin;
    const foot = <g ref={footRef}>{footShapes(shoes, c, back)}</g>;
    const sock = shoes !== "barefoot" && shoes !== "boots";

    if (bottom === "skirt" || bottom === "shorts") {
        return (
            <g>
                <line x1="0" y1="0" x2="0" y2="26" stroke={skin} strokeWidth="6.5" strokeLinecap="round" />
                {sock && <line x1="0" y1="19" x2="0" y2="25" stroke="#f2f3f5" strokeWidth="6.8" strokeLinecap="butt" />}
                {bottom === "shorts" && <line x1="0" y1="0" x2="0" y2="12" stroke={pants} strokeWidth="10" strokeLinecap="round" />}
                {foot}
            </g>
        );
    }
    if (bottom === "jeans") {
        return (
            <g>
                <line x1="0" y1="0" x2="0" y2="26" stroke={pants} strokeWidth="9" strokeLinecap="round" />
                <line x1="3.6" y1="2" x2="3.6" y2="21" stroke={shade(pants, 1.35)} strokeWidth="0.7" />
                <line x1="0" y1="21.5" x2="0" y2="26" stroke={shade(pants, 1.3)} strokeWidth="9.6" strokeLinecap="butt" />
                {foot}
            </g>
        );
    }
    if (bottom === "joggers") {
        return (
            <g>
                <line x1="0" y1="0" x2="0" y2="26" stroke={pants} strokeWidth="9.4" strokeLinecap="round" />
                <line x1="2.8" y1="3" x2="2.8" y2="21" stroke="#f2f3f5" strokeWidth="1.1" />
                <line x1="0" y1="22" x2="0" y2="26" stroke={shade(pants, 0.72)} strokeWidth="9.8" strokeLinecap="butt" />
                {foot}
            </g>
        );
    }
    return (
        <g>
            <line x1="0" y1="0" x2="0" y2="26" stroke={pants} strokeWidth="9" strokeLinecap="round" />
            {foot}
        </g>
    );
}

function skirtShape(c: Palette): ReactElement {
    return (
        <path
            d="M31 76 L49 76 L57 101 Q40 106 23 101 Z"
            fill={c.pants}
            stroke={shade(c.pants, 0.8)}
            strokeWidth="0.8"
            strokeLinejoin="round"
        />
    );
}

function extraBackShapes(extra: ExtraId, c: Palette): ReactElement | null {
    if (extra === "backpack") {
        return (
            <g>
                <rect x="20" y="50" width="17" height="28" rx="6" fill={c.extra} />
                <rect x="22" y="60" width="9" height="9" rx="2.5" fill={c.extraDark} />
                <rect x="18" y="64" width="3.4" height="10" rx="1.5" fill={c.extraDark} />
            </g>
        );
    }
    if (extra === "cape") {
        return (
            <g>
                <path d="M33 48 Q18 66 13 97 Q27 102 37 95 L45 60 Z" fill={c.extra} />
                <path d="M33 48 Q23 68 20 93 Q28 96 34 92 L40 62 Z" fill={c.extraDark} opacity="0.5" />
            </g>
        );
    }
    return null;
}

function extraFrontShapes(extra: ExtraId, c: Palette): ReactElement | null {
    if (extra === "backpack") {
        return <line x1="34" y1="50" x2="36" y2="74" stroke={c.extraDark} strokeWidth="2.4" strokeLinecap="round" />;
    }
    if (extra === "scarf") {
        return (
            <g>
                <rect x="28" y="44.5" width="24" height="8" rx="4" fill={c.extra} />
                <rect x="28" y="48.4" width="24" height="1.8" fill={c.extraDark} />
                <rect x="44" y="49" width="7" height="19" rx="2.5" fill={c.extra} />
                <rect x="44" y="58" width="7" height="2.2" fill={c.extraDark} />
                <rect x="44" y="63.5" width="7" height="2.2" fill={c.extraDark} />
            </g>
        );
    }
    return null;
}

function hatShapes(hat: HatId, c: Palette): ReactElement | null {
    switch (hat) {
        case "cap":
            return (
                <g>
                    <path d="M19 17 C19 -3 61 -3 61 17 Z" fill={c.hat} stroke={c.hatDark} strokeWidth="1" />
                    <path d="M54 14 Q70 12 77 19 Q66 22 54 18 Z" fill={c.hatDark} />
                    <circle cx="40" cy="-1.5" r="2.2" fill={c.hatDark} />
                </g>
            );
        case "beanie":
            return (
                <g>
                    <path d="M18 17 C16 -7 64 -7 62 17 Z" fill={c.hat} />
                    <g stroke={c.hatDark} strokeWidth="1">
                        <line x1="28" y1="-1" x2="26" y2="12" />
                        <line x1="40" y1="-3" x2="40" y2="12" />
                        <line x1="52" y1="-1" x2="54" y2="12" />
                    </g>
                    <rect x="16.5" y="11" width="47" height="9" rx="4" fill={c.hatDark} />
                    <circle cx="40" cy="-6" r="5" fill="#f2f3f5" />
                </g>
            );
        case "santa":
            return (
                <g>
                    <path d="M19 14 C21 -2 36 -10 52 -8 C62 -6 68 0 71 8 C62 4 58 8 61 14 Z" fill={c.hat} />
                    <rect x="16.5" y="9.5" width="47" height="9" rx="4.5" fill="#f2f3f5" />
                    <circle cx="71" cy="8" r="5" fill="#f2f3f5" />
                </g>
            );
        case "crown":
            return (
                <g>
                    <path
                        d="M21 10 L23 -6 L32 2 L40 -9 L48 2 L57 -6 L59 10 Z"
                        fill={c.hat}
                        stroke={c.hatDark}
                        strokeWidth="1"
                        strokeLinejoin="round"
                    />
                    <rect x="21" y="8" width="38" height="5" rx="1.5" fill={c.hatDark} />
                    <circle cx="40" cy="-4" r="1.8" fill="#e5484d" />
                    <circle cx="26" cy="-2" r="1.3" fill="#3b82f6" />
                    <circle cx="54" cy="-2" r="1.3" fill="#3b82f6" />
                </g>
            );
        case "tophat":
            return (
                <g>
                    <ellipse cx="40" cy="7" rx="27" ry="4.5" fill={c.hatDark} />
                    <rect x="27" y="-22" width="26" height="28" rx="2.5" fill={c.hat} />
                    <rect x="27" y="-2" width="26" height="6" fill={c.hatDark} />
                </g>
            );
        case "headphones":
            return (
                <g>
                    <path d="M17 24 C15 -8 65 -8 63 24" stroke={c.hatDark} strokeWidth="3.4" fill="none" strokeLinecap="round" />
                    <rect x="11.5" y="17" width="8" height="16" rx="3.5" fill={c.hat} />
                    <rect x="60.5" y="17" width="8" height="16" rx="3.5" fill={c.hat} />
                </g>
            );
        default:
            return null;
    }
}

function faceShapes(face: FaceId): ReactElement | null {
    if (face === "glasses") {
        return (
            <g fill="rgba(255,255,255,0.12)" stroke="#1e1f22" strokeWidth="2">
                <circle cx="31" cy="23" r="7" />
                <circle cx="49" cy="23" r="7" />
                <line x1="38" y1="23" x2="42" y2="23" />
            </g>
        );
    }
    if (face === "sunglasses") {
        return (
            <g fill="#111214">
                <path d="M22 19 H38 V25 Q38 31 30 31 Q22 31 22 25 Z" />
                <path d="M42 19 H58 V25 Q58 31 50 31 Q42 31 42 25 Z" />
                <rect x="37" y="19" width="6" height="2" />
            </g>
        );
    }
    return null;
}

function bottleShape(waterRef: Ref<SVGRectElement>): ReactElement {
    return (
        <g>
            <rect x="-5" y="-7" width="10" height="20" rx="3.2" fill="rgba(205,232,255,0.55)" stroke="#dbe8f5" strokeWidth="0.8" />
            <rect ref={waterRef} x="-4" y="0" width="8" height="12" rx="2" fill="#4aa8ff" opacity="0.85" />
            <rect x="-2.6" y="-11" width="5.2" height="5" rx="1.5" fill="rgba(205,232,255,0.6)" stroke="#dbe8f5" strokeWidth="0.7" />
            <rect x="-3.2" y="-14" width="6.4" height="3.4" rx="1" fill="#f2f3f5" />
        </g>
    );
}

/* ------------------------------------------------------------------ */
/* Фигурка: общий SVG для оверлея и предпросмотра                      */
/* ------------------------------------------------------------------ */

interface Ref<T> { current: T | null; }

interface FigureRefs {
    inner: Ref<HTMLDivElement>;
    flip: Ref<SVGGElement>;
    body: Ref<SVGGElement>;
    armF: Ref<SVGGElement>;
    armB: Ref<SVGGElement>;
    legF: Ref<SVGGElement>;
    legB: Ref<SVGGElement>;
    footB: Ref<SVGGElement>;
    shadow: Ref<SVGEllipseElement>;
    head: Ref<HTMLImageElement>;
    bottleBack: Ref<SVGGElement>;
    waterBack: Ref<SVGRectElement>;
    frontBody: Ref<SVGGElement>;
    frontFlip: Ref<SVGGElement>;
    bottleFront: Ref<SVGGElement>;
    waterFront: Ref<SVGRectElement>;
    handFront: Ref<SVGCircleElement>;
    gear: Ref<SVGGElement>;
    gearFlip: Ref<SVGGElement>;
    fxZ: Ref<SVGGElement>;
    fxQ: Ref<SVGGElement>;
}

function useFigureRefs(): FigureRefs {
    return {
        inner: useRef<HTMLDivElement>(null),
        flip: useRef<SVGGElement>(null),
        body: useRef<SVGGElement>(null),
        armF: useRef<SVGGElement>(null),
        armB: useRef<SVGGElement>(null),
        legF: useRef<SVGGElement>(null),
        legB: useRef<SVGGElement>(null),
        footB: useRef<SVGGElement>(null),
        shadow: useRef<SVGEllipseElement>(null),
        head: useRef<HTMLImageElement>(null),
        bottleBack: useRef<SVGGElement>(null),
        waterBack: useRef<SVGRectElement>(null),
        frontBody: useRef<SVGGElement>(null),
        frontFlip: useRef<SVGGElement>(null),
        bottleFront: useRef<SVGGElement>(null),
        waterFront: useRef<SVGRectElement>(null),
        handFront: useRef<SVGCircleElement>(null),
        gear: useRef<SVGGElement>(null),
        gearFlip: useRef<SVGGElement>(null),
        fxZ: useRef<SVGGElement>(null),
        fxQ: useRef<SVGGElement>(null)
    };
}

const SVG_BASE_STYLE = {
    position: "absolute" as const,
    left: 0,
    top: 0,
    width: BASE_W,
    height: BASE_H,
    overflow: "visible" as const,
    pointerEvents: "none" as const
};

const FX_TEXT_PROPS = {
    fontSize: 10,
    fontWeight: 700,
    fill: "#f2f3f5",
    stroke: "#1e1f22",
    strokeWidth: 0.8,
    paintOrder: "stroke",
    textAnchor: "middle" as const,
    fontFamily: "sans-serif"
};

function BuddyFigure(props: {
    refs: FigureRefs;
    look: Look;
    palette: Palette;
    tweaks: Tweaks;
    avatar: string;
    onAvatarError?: () => void;
}): ReactElement {
    const { refs: r, look: l, palette: c, tweaks: tw } = props;
    return (
        <div
            ref={r.inner}
            className="db-inner"
            style={{
                position: "absolute",
                inset: 0,
                filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.35))",
                willChange: "transform"
            }}
        >
            <svg className="db-svg" viewBox={`0 0 ${BASE_W} ${BASE_H}`} xmlns="http://www.w3.org/2000/svg" style={SVG_BASE_STYLE}>
                <ellipse ref={r.shadow} cx="40" cy="116" rx="20" ry="3" fill="rgba(0,0,0,0.35)" style={{ opacity: 0, pointerEvents: "none" }} />
                <g ref={r.flip}>
                    <g ref={r.body}>
                        {l.top === "hoodie" && <circle cx="40" cy="26" r="25.5" fill={c.shirtDark} />}
                        <g transform={tweakTransform(tw.extra, "extra")}>{extraBackShapes(l.extra, c)}</g>
                        {/* бутылка на земле за спиной (за торсом, поэтому «выезжает» из-за него) */}
                        <g ref={r.bottleBack} display="none">{bottleShape(r.waterBack)}</g>
                        <g ref={r.legB} transform="translate(36 84)">{legShapes(l.bottom, l.shoes, c, true, r.footB)}</g>
                        <g ref={r.armB} transform="translate(34 52)">{armShapes(l.top, c, true)}</g>
                        {topShapes(l.top, c)}
                        {pelvisShapes(l.bottom, c)}
                        <g ref={r.legF} transform="translate(44 84)">{legShapes(l.bottom, l.shoes, c, false)}</g>
                        {l.bottom === "skirt" && skirtShape(c)}
                        <g transform={tweakTransform(tw.extra, "extra")}>{extraFrontShapes(l.extra, c)}</g>
                        <g ref={r.armF} transform="translate(46 52)">{armShapes(l.top, c, false)}</g>
                    </g>
                </g>
            </svg>
            <img
                ref={r.head}
                className="db-head"
                src={props.avatar}
                alt=""
                draggable={false}
                onError={props.onAvatarError}
                style={{
                    position: "absolute",
                    left: 18,
                    top: 2,
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    objectFit: "cover",
                    boxSizing: "border-box",
                    border: "2px solid #f2f3f5",
                    background: "#313338",
                    transformOrigin: "50% 90%",
                    userSelect: "none"
                }}
            />
            {/* передний слой: бутылка в руке, шапка, очки и эффекты — поверх головы */}
            <svg className="db-front" viewBox={`0 0 ${BASE_W} ${BASE_H}`} xmlns="http://www.w3.org/2000/svg" style={SVG_BASE_STYLE}>
                <g ref={r.frontBody}>
                    <g ref={r.frontFlip}>
                        <g ref={r.bottleFront} display="none">{bottleShape(r.waterFront)}</g>
                        <circle ref={r.handFront} r="4.2" fill={c.skinDark} display="none" />
                    </g>
                    <g ref={r.gear}>
                        <g ref={r.gearFlip}>
                            <g transform={tweakTransform(tw.face, "face")}>{faceShapes(l.face)}</g>
                            <g transform={tweakTransform(tw.hat, "hat")}>{hatShapes(l.hat, c)}</g>
                        </g>
                    </g>
                    <g ref={r.fxZ} display="none">
                        <text {...FX_TEXT_PROPS}>z</text>
                        <text {...FX_TEXT_PROPS}>Z</text>
                        <text {...FX_TEXT_PROPS}>z</text>
                    </g>
                    <g ref={r.fxQ} display="none">
                        <text {...FX_TEXT_PROPS} fontSize={14}>?</text>
                    </g>
                </g>
            </svg>
        </div>
    );
}

function applyFigure(r: FigureRefs, p: PoseValues, b: ExtraState & ViewState, shadowOn: boolean) {
    // Поворот: тело, бутылка, шапка, очки, шарф, рюкзак и плащ крутятся одним и тем же значением turn,
    // поэтому все аксессуары поворачиваются вместе с ним в ту сторону, куда он смотрит.
    const turn = b.turn;
    const sgn = turn >= 0 ? 1 : -1;
    const bodyScale = Math.abs(turn) < 0.05 ? sgn * 0.05 : turn;
    const flipT = `translate(40 0) scale(${bodyScale.toFixed(3)} 1) translate(-40 0)`;
    r.flip.current?.setAttribute("transform", flipT);
    r.frontFlip.current?.setAttribute("transform", flipT);
    // голова чуть «сужается» посреди поворота
    const hw = 1 - 0.25 * (1 - Math.abs(turn));
    r.gearFlip.current?.setAttribute("transform", `translate(40 0) scale(${(sgn * hw).toFixed(3)} 1) translate(-40 0)`);
    // когда смотрит на экран, ступни разворачиваются в стороны
    r.footB.current?.setAttribute("transform", `scale(${(1 - 2 * b.front).toFixed(2)} 1)`);
    // взгляд: в сторону поворота, а при взгляде на экран — строго по центру
    const yaw = turn * (1 - b.front);

    const bobT = `translate(0 ${p.bob.toFixed(2)})`;
    r.body.current?.setAttribute("transform", bobT);
    r.frontBody.current?.setAttribute("transform", bobT);

    r.armF.current?.setAttribute("transform", `translate(46 52) rotate(${(-p.armF).toFixed(1)})`);
    r.armB.current?.setAttribute("transform", `translate(34 52) rotate(${(-p.armB).toFixed(1)})`);
    r.legF.current?.setAttribute("transform", `translate(44 84) rotate(${(-p.legF).toFixed(1)})`);
    r.legB.current?.setAttribute("transform", `translate(36 84) rotate(${(-p.legB).toFixed(1)})`);

    if (r.head.current) {
        r.head.current.style.transform =
            `translate(${(yaw * 2.5).toFixed(2)}px, ${p.bob.toFixed(2)}px) rotate(${p.headRot.toFixed(2)}deg) scale(${hw.toFixed(3)}, 1)`;
    }
    // шапка и очки двигаются вместе с головой (bob уже учтён в frontBody)
    r.gear.current?.setAttribute(
        "transform",
        `translate(${(yaw * 2.5).toFixed(2)} 0) rotate(${p.headRot.toFixed(2)} 40 41.6)`
    );
    if (r.shadow.current) r.shadow.current.style.opacity = shadowOn ? "0.6" : "0";

    // бутылка: на земле за спиной (1) или в руке (2)
    const back = r.bottleBack.current;
    if (b.bottleMode === 1) {
        back?.setAttribute("display", "inline");
        back?.setAttribute("transform", `translate(${b.bottleX.toFixed(2)} ${BOTTLE_BACK_Y.toFixed(2)})`);
    } else {
        back?.setAttribute("display", "none");
    }
    const front = r.bottleFront.current;
    const hand = r.handFront.current;
    if (b.bottleMode === 2) {
        const hx = 34 + 29 * Math.sin(rad(p.armB));
        const hy = 52 + 29 * Math.cos(rad(p.armB));
        front?.setAttribute("display", "inline");
        front?.setAttribute("transform", `translate(${hx.toFixed(2)} ${hy.toFixed(2)}) rotate(${b.bottleTilt.toFixed(1)})`);
        hand?.setAttribute("display", "inline");
        hand?.setAttribute("cx", hx.toFixed(2));
        hand?.setAttribute("cy", hy.toFixed(2));
    } else {
        front?.setAttribute("display", "none");
        hand?.setAttribute("display", "none");
    }
    const wh = 18 * clamp(b.water, 0, 1);
    for (const w of [r.waterBack.current, r.waterFront.current]) {
        if (!w) continue;
        w.setAttribute("height", wh.toFixed(2));
        w.setAttribute("y", (12 - wh).toFixed(2));
    }

    // эффекты: «Zzz» и «?»
    const fxZ = r.fxZ.current;
    const fxQ = r.fxQ.current;
    if (b.fx === 1 && fxZ) {
        fxZ.setAttribute("display", "inline");
        const kids = fxZ.children;
        for (let i = 0; i < kids.length; i++) {
            const ph = (b.fxT * 0.45 + i / 3) % 1;
            const el = kids[i];
            el.setAttribute(
                "transform",
                `translate(${(56 + ph * 12).toFixed(1)} ${(14 - ph * 22).toFixed(1)}) scale(${(0.7 + ph * 0.7).toFixed(2)})`
            );
            el.setAttribute("opacity", Math.sin(Math.PI * ph).toFixed(2));
        }
    } else {
        fxZ?.setAttribute("display", "none");
    }
    if (b.fx === 2 && fxQ) {
        const k = clamp(b.fxT / 0.35, 0, 1);
        const sc = k < 1 ? ease(k) * 1.3 : 1 + Math.sin(b.fxT * 6) * 0.06;
        fxQ.setAttribute("display", "inline");
        fxQ.setAttribute("transform", `translate(64 8) scale(${sc.toFixed(2)})`);
    } else {
        fxQ?.setAttribute("display", "none");
    }
}

/* ------------------------------------------------------------------ */
/* Поза                                                                */
/* ------------------------------------------------------------------ */

// сидение: плавно сел → сидит → плавно встал (D — полная длительность)
function sitEnvelope(tau: number, D: number): number {
    return ease(clamp(tau / 0.5, 0, 1)) * (1 - ease(clamp((tau - (D - 0.7)) / 0.6, 0, 1)));
}

interface DrinkPhase {
    armB: number;
    tilt: number;
    mode: 0 | 1 | 2;
    water: number;
    head: number;
    bx: number;
}

// «Достал бутылку из-за спины → выпил → поставил обратно». u — секунды от начала, rest — поза руки в покое.
function drinkPhase(u: number, rest: number): DrinkPhase {
    const REACH = REACH_ANGLE;
    const SIP = 125;
    const r: DrinkPhase = { armB: rest, tilt: 0, mode: 0, water: 1, head: 0, bx: BOTTLE_HIDDEN_X };

    if (u < 0.5) {
        // бутылка выезжает из-за спины (за торсом) на землю
        r.mode = 1;
        r.bx = lerp(BOTTLE_HIDDEN_X, BOTTLE_BACK_X, ease(u / 0.5));
    } else if (u < 1.1) {
        // тянется рукой назад
        const k = ease((u - 0.5) / 0.6);
        r.mode = 1;
        r.bx = BOTTLE_BACK_X;
        r.armB = lerp(rest, REACH, k);
        r.head = -6 * k;
    } else if (u < 1.3) {
        // берёт (рука и бутылка в одной точке — без рывка)
        r.mode = 2;
        r.armB = REACH;
        r.head = -6;
    } else if (u < 2.1) {
        const k = ease((u - 1.3) / 0.8);
        r.mode = 2;
        r.armB = lerp(REACH, SIP, k);
        r.tilt = lerp(0, -70, ease(clamp((k - 0.3) / 0.7, 0, 1)));
        r.head = lerp(-6, -2, k);
    } else if (u < 3.7) {
        const k = (u - 2.1) / 1.6;
        r.mode = 2;
        r.armB = SIP + Math.sin(u * 9) * 2.5;
        r.tilt = -70 - 8 * Math.max(0, Math.sin((u - 2.1) * 5));
        r.water = lerp(1, 0.55, k);
        r.head = -9;
    } else if (u < 4.5) {
        const k = ease((u - 3.7) / 0.8);
        r.mode = 2;
        r.armB = lerp(SIP, REACH, k);
        r.tilt = lerp(-70, 0, ease(clamp(k * 1.4, 0, 1)));
        r.water = 0.55;
        r.head = lerp(-9, -6, k);
    } else if (u < 4.7) {
        // ставит на землю за спиной
        r.mode = 1;
        r.bx = BOTTLE_BACK_X;
        r.armB = REACH;
        r.water = 0.55;
        r.head = -6;
    } else if (u < 5.2) {
        const k = ease((u - 4.7) / 0.5);
        r.mode = 1;
        r.bx = BOTTLE_BACK_X;
        r.armB = lerp(REACH, rest, k);
        r.head = lerp(-6, 0, k);
        r.water = 0.55;
    } else if (u < DRINK_SEQ) {
        // бутылка уезжает обратно за спину и прячется за торсом
        const k = ease((u - 5.2) / 0.5);
        r.mode = 1;
        r.bx = lerp(BOTTLE_BACK_X, BOTTLE_HIDDEN_X, k);
        r.water = 0.55;
    }
    return r;
}

// Углы «вперёд — положительные», в SVG инвертируются.
function computePose(s: Sim): PoseTarget {
    const t = s.t;
    const tau = s.stateTime;
    const out: PoseTarget = {
        armF: 0, armB: 0, legF: 0, legB: 0, bob: 0, headRot: 0,
        sx: 1, sy: 1,
        bottleMode: 0, bottleTilt: 0, bottleX: BOTTLE_HIDDEN_X, water: 1,
        fx: 0, fxT: 0
    };

    switch (s.state) {
        case "idle": {
            const b = Math.sin(t * 2.4);
            out.bob = b * 0.9;
            out.armF = 6 + b * 2.5;
            out.armB = -6 - b * 2.5;
            out.headRot = Math.sin(t * 0.9) * 4 + Math.sin(t * 0.37) * 3;
            break;
        }
        case "walk":
        case "approach": {
            const run = s.state === "approach";
            const amp = run ? 55 : 36;
            const sn = Math.sin(s.phase);
            out.legF = sn * amp;
            out.legB = -sn * amp;
            out.armF = -sn * amp * 0.8;
            out.armB = sn * amp * 0.8;
            out.bob = -Math.abs(Math.cos(s.phase)) * (run ? 4 : 2.2);
            out.headRot = sn * 2.5;
            break;
        }
        case "grabbed": {
            out.legF = clamp(-s.swing * 0.5, -40, 40) + Math.sin(t * 8) * 7;
            out.legB = clamp(-s.swing * 0.5, -40, 40) - Math.sin(t * 8 + 1) * 7;
            out.armF = 35 + Math.sin(t * 10) * 14;
            out.armB = -35 + Math.sin(t * 10 + 2) * 14;
            out.headRot = -s.swing * 0.6 + Math.sin(t * 6) * 3;
            break;
        }
        case "thrown": {
            out.armF = 150 + Math.sin(t * 16) * 12;
            out.armB = -150 + Math.sin(t * 16 + 1) * 12;
            out.legF = 24 + Math.sin(t * 14) * 10;
            out.legB = -24 + Math.sin(t * 14 + 2) * 10;
            break;
        }
        case "land": {
            const p = Math.min(1, tau / 0.42);
            const e = (0.45 + 0.55 * s.landPower) * Math.exp(-5.5 * p) * Math.cos(p * 8);
            out.sx = 1 + 0.22 * e;
            out.sy = 1 - 0.2 * e;
            out.legF = 26 * e;
            out.legB = -26 * e;
            out.armF = 45 * e;
            out.armB = -45 * e;
            break;
        }
        case "jumpClick": {
            const press = s.pressT >= 0 ? Math.sin(s.pressT * 34) * 14 : 0;
            out.armF = 165 + press;
            out.armB = -35;
            out.legF = 38;
            out.legB = -14;
            out.headRot = 4;
            break;
        }
        case "pushed": {
            out.armF = 110 + Math.sin(t * 18) * 25;
            out.armB = -110 + Math.sin(t * 18 + 2) * 25;
            out.legF = 40 + Math.sin(t * 16) * 12;
            out.legB = -40 + Math.sin(t * 16 + 1.5) * 12;
            out.headRot = Math.sin(t * 20) * 8;
            break;
        }
        case "wave": {
            const raise = clamp(Math.min(tau / 0.3, (WAVE_DUR - tau) / 0.3), 0, 1);
            const w = Math.sin(tau * 11);
            out.bob = Math.sin(t * 2.4) * 0.9;
            out.armF = lerp(6, 120 + w * 20, raise);
            out.armB = -6;
            out.legF = 5 * raise;
            out.legB = -5 * raise;
            out.headRot = 5 * raise + Math.sin(t * 0.9) * 2;
            break;
        }
        case "sit":
        case "drink": {
            // «drink» — сел и пьёт; «sit» — просто сидит, а иногда посреди сидения тоже достаёт бутылку
            const drinkAt = s.state === "drink" ? DRINK_AT : s.drinkAt;
            const D = s.state === "drink" ? DRINK_DUR : s.activityDur;
            const k = sitEnvelope(tau, D);
            const b = Math.sin(t * 1.8);
            const restArm = 26;
            out.bob = (25 + b * 0.6) * k;
            out.legF = 84 * k;
            out.legB = 78 * k;
            out.armF = lerp(6, 42, k) + b * 2 * k;
            out.armB = lerp(-6, restArm, k) + b * 2 * k;
            out.headRot = (Math.sin(t * 0.8) * 5 + Math.sin(t * 0.31) * 4) * k;

            const u = tau - drinkAt;
            if (drinkAt >= 0 && u >= 0 && u < DRINK_SEQ) {
                const d = drinkPhase(u, restArm);
                out.armB = d.armB;
                out.headRot = d.head;
                out.bottleMode = d.mode;
                out.bottleTilt = d.tilt;
                out.bottleX = d.bx;
                out.water = d.water;
            }
            break;
        }
        case "sleep": {
            const k = sitEnvelope(tau, s.activityDur);
            const b = Math.sin(t * 1.2);
            out.bob = (25 + b * 0.9) * k;
            out.legF = 84 * k;
            out.legB = 78 * k;
            out.armF = lerp(6, 42, k);
            out.armB = lerp(-6, 26, k);
            out.headRot = (20 + b * 4) * k;
            out.fx = k > 0.9 ? 1 : 0;
            out.fxT = tau;
            break;
        }
        case "dance": {
            const b = Math.sin(tau * 9);
            out.bob = -Math.abs(b) * 4;
            out.armF = 110 + b * 40;
            out.armB = -110 + b * 40;
            out.legF = b * 24;
            out.legB = -b * 24;
            out.headRot = b * 9;
            break;
        }
        case "exercise": {
            const open = (1 - Math.cos(tau * 7.5)) / 2;
            out.armF = lerp(8, 165, open);
            out.armB = -lerp(8, 165, open);
            out.legF = lerp(0, 22, open);
            out.legB = -lerp(0, 22, open);
            out.bob = -open * 5;
            out.headRot = Math.sin(tau * 3.75) * 3;
            break;
        }
        case "stretch": {
            const raise = clamp(Math.min(tau / 0.7, (STRETCH_DUR - tau) / 0.7), 0, 1);
            out.armF = lerp(6, 172, raise) + Math.sin(tau * 18) * 2 * raise;
            out.armB = -lerp(6, 172, raise);
            out.legF = 6 * raise;
            out.legB = -6 * raise;
            out.bob = -2.5 * raise;
            out.headRot = -10 * raise;
            break;
        }
        case "think": {
            const raise = clamp(Math.min(tau / 0.4, (THINK_DUR - tau) / 0.4), 0, 1);
            out.bob = Math.sin(t * 2.4) * 0.9;
            out.armF = lerp(6, 142 + Math.sin(tau * 14) * 6, raise);
            out.armB = -6;
            out.headRot = 8 * raise + Math.sin(t * 0.9) * 2;
            out.fx = tau > 0.5 && tau < THINK_DUR - 0.3 ? 2 : 0;
            out.fxT = tau - 0.5;
            break;
        }
        case "flip": {
            const u = clamp(tau / (2 * FLIP_VY / GRAVITY), 0, 1);
            const tuck = Math.sin(Math.PI * u);
            out.armF = lerp(150, 55, tuck);
            out.armB = -lerp(150, 55, tuck);
            out.legF = 25 + 65 * tuck;
            out.legB = 20 + 60 * tuck;
            out.headRot = 6 * tuck;
            break;
        }
    }
    return out;
}

function stepPose(s: Sim, dt: number) {
    const target = computePose(s);
    const a = Math.min(1, dt * 20);
    const p = s.pose;
    p.armF += (target.armF - p.armF) * a;
    p.armB += (target.armB - p.armB) * a;
    p.legF += (target.legF - p.legF) * a;
    p.legB += (target.legB - p.legB) * a;
    p.bob += (target.bob - p.bob) * a;
    p.headRot += (target.headRot - p.headRot) * a;
    s.sx = target.sx;
    s.sy = target.sy;
    s.bottleMode = target.bottleMode;
    s.bottleTilt = target.bottleTilt;
    s.bottleX = target.bottleX;
    s.water = target.water;
    s.fx = target.fx;
    s.fxT = target.fxT;
    // поворот в сторону движения — плавный; при махании смотрит прямо на экран
    s.turn += (s.facing - s.turn) * Math.min(1, dt * 14);
    s.front += ((s.state === "wave" ? 1 : 0) - s.front) * Math.min(1, dt * 9);
}

// наклон корпуса в зависимости от состояния
function leanTarget(s: Sim): number {
    switch (s.state) {
        case "walk": return 6 * s.facing;
        case "approach": return 12 * s.facing;
        case "thrown":
        case "jumpClick": return clamp(s.vx * 0.02, -25, 25);
        case "dance": return Math.sin(s.stateTime * 4.5) * 7;
        case "stretch": {
            const raise = clamp(Math.min(s.stateTime / 0.7, (STRETCH_DUR - s.stateTime) / 0.7), 0, 1);
            return -7 * s.facing * raise;
        }
        default: return 0;
    }
}

/* ------------------------------------------------------------------ */
/* Редактор гардероба                                                  */
/* ------------------------------------------------------------------ */

type PreviewMode =
    | "idle" | "walk" | "turn" | "wave" | "sit" | "drink" | "dance" | "exercise" | "stretch" | "think" | "sleep" | "flip";

const PREVIEW_MODES: { id: PreviewMode; label: string; loop: number; }[] = [
    { id: "idle", label: "Стоит", loop: 1e9 },
    { id: "walk", label: "Идёт", loop: 1e9 },
    { id: "turn", label: "Поворот", loop: 1e9 },
    { id: "wave", label: "Машет", loop: WAVE_DUR + 0.6 },
    { id: "sit", label: "Сидит", loop: 7.6 },
    { id: "drink", label: "Пьёт сидя", loop: DRINK_DUR + 0.6 },
    { id: "dance", label: "Танец", loop: 1e9 },
    { id: "exercise", label: "Зарядка", loop: 1e9 },
    { id: "stretch", label: "Растяжка", loop: STRETCH_DUR + 0.5 },
    { id: "think", label: "Думает", loop: THINK_DUR + 0.6 },
    { id: "sleep", label: "Спит", loop: 6.8 },
    { id: "flip", label: "Сальто", loop: 1.6 }
];

type CatKey = "top" | "bottom" | "shoes" | "hat" | "face" | "extra" | "skin";
type IdKey = "topId" | "bottomId" | "shoesId" | "hatId" | "faceId" | "extraId";
type ColorKey = "shirtColor" | "pantsColor" | "shoeColor" | "hatColor" | "extraColor" | "skinColor";

interface CatDef {
    key: CatKey;
    label: string;
    idKey?: IdKey;
    colorKey?: ColorKey;
    colorLabel?: string;
    options?: OptionDef<string>[];
}

const CATEGORIES: CatDef[] = [
    { key: "top", label: "Верх", idKey: "topId", colorKey: "shirtColor", colorLabel: "Цвет верха", options: TOPS },
    { key: "bottom", label: "Низ", idKey: "bottomId", colorKey: "pantsColor", colorLabel: "Цвет низа", options: BOTTOMS },
    { key: "shoes", label: "Обувь", idKey: "shoesId", colorKey: "shoeColor", colorLabel: "Цвет обуви", options: SHOES },
    { key: "hat", label: "Голова", idKey: "hatId", colorKey: "hatColor", colorLabel: "Цвет головного убора", options: HATS },
    { key: "face", label: "Очки", idKey: "faceId", options: FACES },
    { key: "extra", label: "Аксессуары", idKey: "extraId", colorKey: "extraColor", colorLabel: "Цвет аксессуара", options: EXTRAS },
    { key: "skin", label: "Кожа", colorKey: "skinColor", colorLabel: "Цвет кожи" }
];

const chipStyle = (active: boolean, small = false) => ({
    padding: small ? "4px 8px" : "6px 12px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: small ? 12 : 13,
    border: "none",
    color: active ? "#fff" : "var(--text-default, var(--text-normal))",
    background: active ? "var(--brand-500, #5865f2)" : "var(--background-modifier-hover, rgba(255,255,255,0.08))"
});

// Миниатюра варианта одежды, нарисованная теми же фигурами и текущими цветами.
function OptionThumb(props: { cat: CatKey; id: string; look: Look; palette: Palette; }): ReactElement {
    const { cat, id, palette: c } = props;
    const l = { ...props.look, [cat]: id } as unknown as Look;

    if (id === "none") {
        return (
            <svg viewBox="0 0 24 24" width="46" height="46">
                <circle cx="12" cy="12" r="8" fill="none" stroke="var(--text-muted, #949ba4)" strokeWidth="1.8" />
                <line x1="6.5" y1="17.5" x2="17.5" y2="6.5" stroke="var(--text-muted, #949ba4)" strokeWidth="1.8" />
            </svg>
        );
    }

    switch (cat) {
        case "top":
            return (
                <svg viewBox="16 42 48 50" width="46" height="46">
                    <g transform="translate(34 52)">{armShapes(l.top, c, true)}</g>
                    {topShapes(l.top, c)}
                    <g transform="translate(46 52)">{armShapes(l.top, c, false)}</g>
                </svg>
            );
        case "bottom":
            return (
                <svg viewBox="16 70 48 48" width="46" height="46">
                    {pelvisShapes(l.bottom, c)}
                    <g transform="translate(36 84)">{legShapes(l.bottom, l.shoes, c, true)}</g>
                    <g transform="translate(44 84)">{legShapes(l.bottom, l.shoes, c, false)}</g>
                    {l.bottom === "skirt" && skirtShape(c)}
                </svg>
            );
        case "shoes":
            return (
                <svg viewBox="22 92 36 28" width="46" height="46">
                    <g transform="translate(40 84)">{legShapes("pants", l.shoes, c, false)}</g>
                </svg>
            );
        case "hat":
            return (
                <svg viewBox="2 -28 76 76" width="46" height="46">
                    <circle cx="40" cy="24" r="22" fill="#4a4d55" />
                    {hatShapes(l.hat, c)}
                </svg>
            );
        case "face":
            return (
                <svg viewBox="8 0 64 48" width="46" height="46">
                    <circle cx="40" cy="24" r="22" fill="#4a4d55" />
                    {faceShapes(l.face)}
                </svg>
            );
        default:
            return (
                <svg viewBox="4 40 72 64" width="46" height="46">
                    {extraBackShapes(l.extra, c)}
                    {topShapes(l.top, c)}
                    {extraFrontShapes(l.extra, c)}
                </svg>
            );
    }
}

function OptionCard(props: { selected: boolean; label: string; onPick: () => void; children: ReactElement; }): ReactElement {
    return (
        <div
            onClick={props.onPick}
            title={props.label}
            style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4,
                padding: "8px 4px 6px",
                borderRadius: 10,
                cursor: "pointer",
                boxSizing: "border-box",
                border: props.selected ? "2px solid var(--brand-500, #5865f2)" : "2px solid transparent",
                background: props.selected
                    ? "var(--background-modifier-selected, rgba(255,255,255,0.1))"
                    : "var(--background-modifier-hover, rgba(255,255,255,0.05))"
            }}
        >
            {props.children}
            <span style={{ fontSize: 12, textAlign: "center", color: "var(--text-default, var(--text-normal))" }}>
                {props.label}
            </span>
        </div>
    );
}

function Swatch(props: { color: string; selected: boolean; onPick: () => void; }): ReactElement {
    return (
        <div
            onClick={props.onPick}
            style={{
                width: 26,
                height: 26,
                borderRadius: "50%",
                cursor: "pointer",
                background: props.color,
                boxSizing: "border-box",
                border: props.selected ? "3px solid var(--brand-500, #5865f2)" : "2px solid rgba(0,0,0,0.3)"
            }}
        />
    );
}

interface DragInfo {
    slot: TweakSlot;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
}

const PREVIEW_K = 2;
const PREVIEW_W = 200;
const PREVIEW_H = 300;
const PREVIEW_FIG_LEFT = (PREVIEW_W - BASE_W * PREVIEW_K) / 2;
const PREVIEW_FIG_TOP = PREVIEW_H - 24 - BASE_H * PREVIEW_K + 10;

function BuddyEditor(): ReactElement {
    const refs = useFigureRefs();
    const { look, palette, tweaks } = useLook();
    const [avatar, onAvatarError] = useAvatarUrl();
    const [mode, setMode] = useState<PreviewMode>("idle");
    const [tab, setTab] = useState<CatKey>("top");
    const modeRef = useRef<PreviewMode>(mode);
    modeRef.current = mode;
    const dragRef = useRef<DragInfo | null>(null);

    useEffect(() => {
        const s = createSim();
        s.grounded = true;
        s.facing = 1;
        s.turn = 1;
        let cur: PreviewMode = modeRef.current;
        let rot = 0;
        let raf = 0;
        let last = performance.now();

        const enter = (m: PreviewMode) => {
            cur = m;
            s.state = m === "turn" ? "idle" : m;
            s.stateTime = 0;
            s.drinkAt = -1;
            s.activityDur = 6;
            if (m === "drink") {
                s.drinkAt = DRINK_AT;
                s.activityDur = DRINK_DUR;
            }
            if (m === "sit") s.activityDur = 7;
        };
        enter(cur);

        const frame = (now: number) => {
            raf = requestAnimationFrame(frame);
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            if (dt <= 0) return;

            s.t += dt;
            s.stateTime += dt;
            if (modeRef.current !== cur) enter(modeRef.current);

            const loop = PREVIEW_MODES.find(m => m.id === cur)?.loop ?? 1e9;
            if (s.stateTime > loop) s.stateTime = 0;
            if (cur === "walk") s.phase += WALK_SPEED * dt * 0.09;
            // «Поворот»: разворачивается туда-сюда, видно, как аксессуары поворачиваются вместе с ним
            s.facing = cur === "turn" ? (Math.floor(s.t / 1.3) % 2 === 0 ? 1 : -1) : 1;

            stepPose(s, dt);
            applyFigure(refs, s.pose, s, true);

            const inner = refs.inner.current;
            if (inner) {
                if (cur === "flip") {
                    const u = clamp(s.stateTime / ((2 * FLIP_VY) / GRAVITY), 0, 1);
                    inner.style.transformOrigin = "50% 55%";
                    inner.style.transform = `translateY(${(-4 * u * (1 - u) * 16).toFixed(1)}px) rotate(${(-360 * u).toFixed(1)}deg)`;
                    rot = 0;
                } else {
                    rot += (leanTarget(s) - rot) * Math.min(1, dt * 12);
                    inner.style.transformOrigin = "50% 100%";
                    inner.style.transform = `rotate(${rot.toFixed(2)}deg)`;
                }
            }
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, []);

    const K = PREVIEW_K;
    const setStr = (key: IdKey | ColorKey, v: string) => {
        settings.store[key] = v;
    };
    const currentId: Record<IdKey, string> = {
        topId: look.top,
        bottomId: look.bottom,
        shoesId: look.shoes,
        hatId: look.hat,
        faceId: look.face,
        extraId: look.extra
    };
    const colorOf: Record<ColorKey, string> = {
        shirtColor: palette.shirt,
        pantsColor: palette.pants,
        shoeColor: palette.shoe,
        hatColor: palette.hat,
        extraColor: palette.extra,
        skinColor: palette.skin
    };

    /* ---------- положение и размер аксессуара ---------- */
    const setTweak = (slot: TweakSlot, patch: Partial<Tweak>) => {
        const k = TWEAK_KEYS[slot];
        if (patch.x !== undefined) settings.store[k.x] = clamp(Math.round(patch.x * 10) / 10, -TWEAK_LIMIT, TWEAK_LIMIT);
        if (patch.y !== undefined) settings.store[k.y] = clamp(Math.round(patch.y * 10) / 10, -TWEAK_LIMIT, TWEAK_LIMIT);
        if (patch.s !== undefined) settings.store[k.s] = clamp(Math.round(patch.s * 100) / 100, TWEAK_MIN_SCALE, TWEAK_MAX_SCALE);
    };
    // «Вернуть на базовое место» возвращает и положение, и размер
    const resetTweak = (slot: TweakSlot) => setTweak(slot, { x: 0, y: 0, s: 1 });

    const slotOf = (key: CatKey): TweakSlot | null => (key === "hat" || key === "face" || key === "extra" ? key : null);
    const slot = slotOf(tab);
    const slotActive = slot === "hat" ? look.hat !== "none" : slot === "face" ? look.face !== "none" : slot === "extra" ? look.extra !== "none" : false;

    const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (!slot) return;
        e.preventDefault();
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* ignore */ }
        dragRef.current = { slot, sx: e.clientX, sy: e.clientY, ox: tweaks[slot].x, oy: tweaks[slot].y };
    };
    const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        const d = dragRef.current;
        if (!d) return;
        setTweak(d.slot, { x: d.ox + (e.clientX - d.sx) / K, y: d.oy + (e.clientY - d.sy) / K });
    };
    const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
        dragRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* ignore */ }
    };

    const pickTab = (key: CatKey) => {
        setTab(key);
        if (slotOf(key)) setMode("idle"); // чтобы рамка перетаскивания стояла на месте
    };

    const resetAll = () => {
        settings.store.topId = "tshirt";
        settings.store.bottomId = "pants";
        settings.store.shoesId = "sneakers";
        settings.store.hatId = "none";
        settings.store.faceId = "none";
        settings.store.extraId = "none";
        settings.store.shirtColor = DEFAULT_COLORS.shirt;
        settings.store.pantsColor = DEFAULT_COLORS.pants;
        settings.store.shoeColor = DEFAULT_COLORS.shoe;
        settings.store.hatColor = DEFAULT_COLORS.hat;
        settings.store.extraColor = DEFAULT_COLORS.extra;
        settings.store.skinColor = DEFAULT_COLORS.skin;
        (["hat", "face", "extra"] as TweakSlot[]).forEach(resetTweak);
    };
    const randomize = () => {
        const any = <T extends string>(list: OptionDef<T>[]) => list[Math.floor(Math.random() * list.length)].id;
        const col = () => COLOR_PRESETS[Math.floor(Math.random() * COLOR_PRESETS.length)];
        settings.store.topId = any(TOPS);
        settings.store.bottomId = any(BOTTOMS);
        settings.store.shoesId = any(SHOES);
        settings.store.hatId = any(HATS);
        settings.store.faceId = any(FACES);
        settings.store.extraId = any(EXTRAS);
        settings.store.shirtColor = col();
        settings.store.pantsColor = col();
        settings.store.shoeColor = col();
        settings.store.hatColor = col();
        settings.store.extraColor = col();
        (["hat", "face", "extra"] as TweakSlot[]).forEach(resetTweak);
    };

    const cat = CATEGORIES.find(c => c.key === tab) ?? CATEGORIES[0];
    const presets = cat.key === "skin" ? SKIN_PRESETS : COLOR_PRESETS;

    const nudgeBtn = (label: string, dx: number, dy: number) => (
        <button
            type="button"
            style={{ ...chipStyle(false, true), minWidth: 30 }}
            onClick={() => slot && setTweak(slot, { x: tweaks[slot].x + dx, y: tweaks[slot].y + dy })}
        >
            {label}
        </button>
    );

    return (
        <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 8, color: "var(--header-primary, var(--text-default))" }}>
                Гардероб
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
                {/* предпросмотр в полный рост */}
                <div style={{ width: PREVIEW_W }}>
                    <div
                        style={{
                            position: "relative",
                            width: PREVIEW_W,
                            height: PREVIEW_H,
                            borderRadius: 12,
                            overflow: "hidden",
                            background: "var(--background-secondary, var(--background-base-low))"
                        }}
                    >
                        <div
                            style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                bottom: 0,
                                height: 24,
                                background: "var(--background-tertiary, rgba(0,0,0,0.25))"
                            }}
                        />
                        <div
                            style={{
                                position: "absolute",
                                left: PREVIEW_FIG_LEFT,
                                top: PREVIEW_FIG_TOP,
                                width: BASE_W * K,
                                height: BASE_H * K
                            }}
                        >
                            <div
                                style={{
                                    position: "absolute",
                                    left: 0,
                                    top: 0,
                                    width: BASE_W,
                                    height: BASE_H,
                                    transform: `scale(${K})`,
                                    transformOrigin: "0 0"
                                }}
                            >
                                <BuddyFigure
                                    refs={refs}
                                    look={look}
                                    palette={palette}
                                    tweaks={tweaks}
                                    avatar={avatar}
                                    onAvatarError={onAvatarError}
                                />
                            </div>
                        </div>

                        {/* рамка: аксессуар можно перетащить мышкой */}
                        {slot && slotActive && mode === "idle" && (() => {
                            const a = TWEAK_ANCHOR[slot];
                            const t = tweaks[slot];
                            const w = a.w * t.s;
                            const h = a.h * t.s;
                            return (
                                <div
                                    onPointerDown={onHandleDown}
                                    onPointerMove={onHandleMove}
                                    onPointerUp={onHandleUp}
                                    onPointerCancel={onHandleUp}
                                    title="Перетащи, чтобы подвинуть"
                                    style={{
                                        position: "absolute",
                                        left: PREVIEW_FIG_LEFT + (a.cx + t.x - w / 2) * K,
                                        top: PREVIEW_FIG_TOP + (a.cy + t.y - h / 2) * K,
                                        width: w * K,
                                        height: h * K,
                                        boxSizing: "border-box",
                                        border: "2px dashed rgba(88,101,242,0.95)",
                                        borderRadius: 8,
                                        background: "rgba(88,101,242,0.08)",
                                        cursor: "move",
                                        touchAction: "none"
                                    }}
                                />
                            );
                        })()}
                    </div>
                    <div style={{ margin: "8px 0 4px", fontSize: 12, color: "var(--text-muted)" }}>Показать анимацию</div>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {PREVIEW_MODES.map(m => (
                            <button key={m.id} type="button" style={chipStyle(mode === m.id, true)} onClick={() => setMode(m.id)}>
                                {m.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* выбор одежды */}
                <div style={{ flex: 1, minWidth: 260 }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                        {CATEGORIES.map(ct => (
                            <button key={ct.key} type="button" style={chipStyle(tab === ct.key)} onClick={() => pickTab(ct.key)}>
                                {ct.label}
                            </button>
                        ))}
                    </div>

                    {cat.options && cat.idKey && (
                        <div
                            style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))",
                                gap: 8,
                                marginBottom: 14
                            }}
                        >
                            {cat.options.map(o => (
                                <OptionCard
                                    key={o.id}
                                    label={o.label}
                                    selected={currentId[cat.idKey as IdKey] === o.id}
                                    onPick={() => setStr(cat.idKey as IdKey, o.id)}
                                >
                                    <OptionThumb cat={cat.key} id={o.id} look={look} palette={palette} />
                                </OptionCard>
                            ))}
                        </div>
                    )}

                    {cat.colorKey && (
                        <div style={{ marginBottom: 14 }}>
                            <div style={{ marginBottom: 6, fontSize: 13, color: "var(--text-muted)" }}>{cat.colorLabel}</div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                                {presets.map(col => (
                                    <Swatch
                                        key={col}
                                        color={col}
                                        selected={colorOf[cat.colorKey as ColorKey] === col}
                                        onPick={() => setStr(cat.colorKey as ColorKey, col)}
                                    />
                                ))}
                                <input
                                    type="color"
                                    value={colorOf[cat.colorKey]}
                                    onChange={e => setStr(cat.colorKey as ColorKey, e.currentTarget.value)}
                                    title="Свой цвет"
                                    style={{ width: 36, height: 28, padding: 0, border: "none", background: "none", cursor: "pointer" }}
                                />
                            </div>
                        </div>
                    )}

                    {/* положение и размер выбранного аксессуара */}
                    {slot && (
                        <div
                            style={{
                                marginBottom: 14,
                                padding: 10,
                                borderRadius: 10,
                                background: "var(--background-modifier-hover, rgba(255,255,255,0.05))"
                            }}
                        >
                            <div style={{ marginBottom: 6, fontSize: 13, color: "var(--text-muted)" }}>
                                Положение и размер
                            </div>
                            {slotActive ? (
                                <div>
                                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>
                                        Перетащи рамку на человечке слева или двигай стрелками.
                                    </div>
                                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                                        <button
                                            type="button"
                                            style={{ ...chipStyle(false, true), minWidth: 30 }}
                                            onClick={() => setTweak(slot, { s: tweaks[slot].s - 0.05 })}
                                        >
                                            −
                                        </button>
                                        <input
                                            type="range"
                                            min={TWEAK_MIN_SCALE}
                                            max={TWEAK_MAX_SCALE}
                                            step={0.05}
                                            value={tweaks[slot].s}
                                            onChange={e => setTweak(slot, { s: Number(e.currentTarget.value) })}
                                            style={{ flex: 1 }}
                                        />
                                        <button
                                            type="button"
                                            style={{ ...chipStyle(false, true), minWidth: 30 }}
                                            onClick={() => setTweak(slot, { s: tweaks[slot].s + 0.05 })}
                                        >
                                            +
                                        </button>
                                        <span style={{ width: 44, textAlign: "right", color: "var(--text-default, var(--text-normal))" }}>
                                            {Math.round(tweaks[slot].s * 100)}%
                                        </span>
                                    </div>
                                    <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
                                        {nudgeBtn("←", -1, 0)}
                                        {nudgeBtn("↑", 0, -1)}
                                        {nudgeBtn("↓", 0, 1)}
                                        {nudgeBtn("→", 1, 0)}
                                    </div>
                                    <button type="button" style={chipStyle(false)} onClick={() => resetTweak(slot)}>
                                        Вернуть на базовое место и размер
                                    </button>
                                </div>
                            ) : (
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                                    Сначала выбери предмет выше — потом его можно будет двигать и менять размер.
                                </div>
                            )}
                        </div>
                    )}

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button type="button" style={chipStyle(false)} onClick={randomize}>Случайный образ</button>
                        <button type="button" style={chipStyle(false)} onClick={resetAll}>Сбросить всё</button>
                    </div>
                </div>
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Выбор цели для взаимодействия с Discord                             */
/* ------------------------------------------------------------------ */

function isTextualChannel(id: string): boolean {
    const ch = ChannelStore.getChannel(id);
    return !!ch && TEXT_CHANNEL_TYPES.has(ch.type);
}

function hrefAllowed(href: string): boolean {
    const m = href.match(/^\/channels\/(@me|\d+)(?:\/(\d+))?\/?$/);
    if (m) {
        if (m[1] === "@me" || !m[2]) return true;
        return isTextualChannel(m[2]);
    }
    return /^\/(store|shop|library|discovery|message-requests|activities|quest-home|guild-discovery)\/?$/.test(href);
}

function isSafeTarget(el: HTMLElement): boolean {
    if (el.closest(`#${ROOT_ID}`) || el.closest("form")) return false;

    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    if (rect.left < 0 || rect.top < 24 || rect.right > window.innerWidth || rect.bottom > window.innerHeight - 40) {
        return false;
    }
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!top || !el.contains(top)) return false;

    const id = el.getAttribute("data-list-item-id") ?? "";
    if (id.startsWith("guildsnav___") && !/^guildsnav___(home|\d+)$/.test(id)) return false;
    if (id.startsWith("channels___") && !isTextualChannel(id.slice("channels___".length))) return false;

    if (el instanceof HTMLAnchorElement && !hrefAllowed(el.getAttribute("href") ?? "")) return false;

    const label = `${el.getAttribute("aria-label") ?? ""} ${(el.textContent ?? "").slice(0, 80)}`;
    return !DANGEROUS.test(label);
}

function pickTarget(): HTMLElement | null {
    if (document.querySelector(BLOCKING_LAYERS)) return null;
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(TARGET_SELECTOR)).filter(isSafeTarget);
    return candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
}

// Ищет верхнюю грань элемента интерфейса, которую подошвы пересекли между y0 и y1 (падая сверху вниз).
function findPlatform(cx: number, y0: number, y1: number): { el: HTMLElement; top: number; } | null {
    if (y1 < 0 || y1 > window.innerHeight || cx < 0 || cx > window.innerWidth) return null;
    const now = document.elementsFromPoint(cx, y1);
    if (!now.length) return null;
    const before =
        y0 >= 0 && y0 <= window.innerHeight ? new Set<Element>(document.elementsFromPoint(cx, y0)) : new Set<Element>();

    let best: { el: HTMLElement; top: number; width: number; } | null = null;
    for (const e of now) {
        if (before.has(e) || !(e instanceof HTMLElement)) continue;
        if (e.closest(`#${ROOT_ID}`)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 40 || r.height < 14) continue;
        if (r.width >= window.innerWidth - 2 && r.height >= window.innerHeight - 2) continue;
        if (r.top < y0 - 1 || r.top > y1 + 1) continue;
        if (cx < r.left || cx > r.right) continue;
        if (!best || r.top < best.top - 1 || (Math.abs(r.top - best.top) <= 1 && r.width > best.width)) {
            best = { el: e, top: r.top, width: r.width };
        }
    }
    return best ? { el: best.el, top: best.top } : null;
}

function activate(el: HTMLElement) {
    const t = el.matches("a[href], [role='tab'], [role='button']")
        ? el
        : el.querySelector<HTMLElement>("a[href]") ?? el;
    t.click();
}

/* ------------------------------------------------------------------ */
/* Оверлей                                                             */
/* ------------------------------------------------------------------ */

function BuddyOverlay(): ReactElement {
    const [avatar, onAvatarError] = useAvatarUrl();
    const { look, palette, tweaks } = useLook();

    const buddyRef = useRef<HTMLDivElement>(null);
    const refs = useFigureRefs();
    const sim = useRef<Sim>(createSim());

    useEffect(() => {
        const s = sim.current;
        let raf = 0;
        let last = performance.now();

        const setState = (next: BuddyState) => {
            if (s.state !== next) {
                s.state = next;
                s.stateTime = 0;
            }
        };

        const render = (sc: number) => {
            const buddy = buddyRef.current;
            const inner = refs.inner.current;
            if (!buddy || !inner) return;

            buddy.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scale(${sc})`;
            inner.style.transformOrigin =
                s.state === "grabbed" ? "50% 8%"
                : s.state === "pushed" || s.state === "flip" ? "50% 55%"
                : "50% 100%";
            inner.style.transform = `rotate(${(s.rot + s.swing).toFixed(2)}deg) scale(${s.sx.toFixed(3)}, ${s.sy.toFixed(3)})`;

            applyFigure(refs, s.pose, s, s.grounded && !s.grabbed);
            buddy.classList.toggle("db-grabbing", s.grabbed);
        };

        const frame = (now: number) => {
            raf = requestAnimationFrame(frame);
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            if (dt <= 0) return;

            const st = settings.store;
            const sc = getScale();
            const w = BASE_W * sc;
            const h = BASE_H * sc;
            const maxX = Math.max(0, window.innerWidth - w);
            const floor = Math.max(0, window.innerHeight - h);
            let groundY = floor; // уровень «земли» под ногами: низ окна или верх элемента интерфейса

            s.t += dt;
            s.stateTime += dt;

            if (s.grabbed) {
                /* ---------- схвачен курсором ---------- */
                const ivx = (s.x - s.px) / dt;
                s.hvx += (ivx - s.hvx) * Math.min(1, dt * 10);
                s.px = s.x;
                const target = clamp(-s.hvx * 0.03, -40, 40);
                s.swingV += ((target - s.swing) * 160 - s.swingV * 10) * dt;
                s.swing += s.swingV * dt;
                s.rot += (0 - s.rot) * Math.min(1, dt * 10);
                s.grounded = false;
                s.state = "grabbed";
            } else {
                s.swingV += ((0 - s.swing) * 160 - s.swingV * 10) * dt;
                s.swing += s.swingV * dt;

                // опора: низ окна или верхняя грань любого элемента интерфейса
                if (s.platform && !s.grounded) s.platform = null;
                if (s.platform && !st.standOnUi) {
                    // опцию выключили, пока он стоял на элементе — он падает
                    s.platform = null;
                    s.grounded = false;
                }
                if (s.platform) {
                    const el = s.platform;
                    const r = el.isConnected ? el.getBoundingClientRect() : null;
                    const cx = s.x + w / 2;
                    const py = r ? r.top - FEET_Y * sc : -1;
                    if (!r || r.width < 8 || cx < r.left || cx > r.right || py < 0 || py > floor) {
                        // сошёл с края или элемент исчез — падает
                        s.platform = null;
                        s.grounded = false;
                    } else {
                        groundY = py;
                        s.y = py; // следуем за элементом, если он сдвинулся
                    }
                }
                if (!s.platform) {
                    if (s.y > floor) s.y = floor;
                    if (s.grounded && s.y < floor - 1) s.grounded = false;
                }

                /* ---------- поведение ---------- */
                const approach = () => {
                    const el = s.target;
                    if (!el || !el.isConnected || s.t - s.approachStart > 10) {
                        s.target = null;
                        setState("idle");
                        s.nextDecision = s.t + 1;
                        return;
                    }
                    const r = el.getBoundingClientRect();
                    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) {
                        s.target = null;
                        setState("idle");
                        return;
                    }
                    const tx = clamp(
                        r.left + r.width / 2,
                        w / 2 + HAND_DX * sc + 4,
                        window.innerWidth - w / 2 - HAND_DX * sc - 4
                    );
                    const ty = Math.max(r.top + r.height / 2, (HAND_Y + 2) * sc);
                    const rise = groundY + HAND_Y * sc - ty;
                    const apexH = Math.max(rise, 60 * sc) + 6 * sc;
                    const vyJ = Math.sqrt(2 * GRAVITY * apexH);
                    const T = vyJ / GRAVITY;
                    const side: Dir = tx >= s.x + w / 2 ? 1 : -1;
                    const handX = s.x + w / 2 + side * HAND_DX * sc;
                    const dx = tx - handX;
                    s.facing = side;

                    if (Math.abs(dx) <= MAX_JUMP_VX * 0.8 * T) {
                        s.vx = dx / T;
                        s.vy = -vyJ;
                        s.grounded = false;
                        s.jumpEl = el;
                        s.jumpClicked = false;
                        s.pressT = -1;
                        s.target = null;
                        setState("jumpClick");
                    } else {
                        s.dir = dx > 0 ? 1 : -1;
                        s.vx = s.dir * RUN_SPEED * sc;
                    }
                };

                const groundAi = () => {
                    if (st.interactWithDiscord) {
                        if (s.state !== "approach" && s.t >= s.nextInteract) {
                            s.nextInteract = s.t + rand(8, 15);
                            const el = pickTarget();
                            if (el) {
                                s.target = el;
                                s.approachStart = s.t;
                                setState("approach");
                            }
                        }
                    } else if (s.state === "approach") {
                        s.target = null;
                        setState("idle");
                    }

                    if (s.state === "approach") {
                        approach();
                        return;
                    }

                    if (s.state === "idle") {
                        s.vx *= Math.exp(-10 * dt);

                        // занятия
                        if (st.idleActivities && s.t >= s.nextActivity) {
                            const kind = pickActivity();
                            if (kind === "flip") {
                                // сальто назад: прыжок с вращением
                                s.nextActivity = s.t + rand(10, 20);
                                s.vy = -FLIP_VY;
                                s.vx = -s.facing * 130 * sc;
                                s.av = -s.facing * (360 / ((2 * FLIP_VY) / GRAVITY));
                                s.grounded = false;
                                setState("flip");
                                return;
                            }
                            s.activityDur = activityDuration(kind);
                            s.drinkAt = -1;
                            if (kind === "sit" && Math.random() < 0.6) {
                                // сидит и пьёт воду
                                s.drinkAt = DRINK_AT + rand(0.8, 2.2);
                                s.activityDur = s.drinkAt + DRINK_SEQ + rand(0.4, 1.4) + 0.7;
                            } else if (kind === "drink") {
                                s.drinkAt = DRINK_AT;
                                s.activityDur = DRINK_DUR;
                            }
                            s.nextActivity = s.t + s.activityDur + rand(8, 18);
                            s.vx = 0;
                            setState(kind);
                            return;
                        }

                        if (s.t >= s.nextTurn) {
                            if (Math.random() < 0.5) s.facing = flipDir(s.facing);
                            s.nextTurn = s.t + rand(2.5, 6);
                        }
                        if (st.walkEnabled && s.t >= s.nextDecision) {
                            s.dir = Math.random() < 0.5 ? 1 : -1;
                            if (s.x < w * 0.5) s.dir = 1;
                            else if (s.x > maxX - w * 0.5) s.dir = -1;
                            s.facing = s.dir;
                            s.nextDecision = s.t + rand(2, 6);
                            setState("walk");
                        }
                    } else if (s.state === "walk") {
                        if (!st.walkEnabled) {
                            setState("idle");
                            return;
                        }
                        if (s.x <= 1) s.dir = 1;
                        else if (s.x >= maxX - 1) s.dir = -1;
                        s.facing = s.dir;
                        s.vx = s.dir * WALK_SPEED * sc;
                        if (s.t >= s.nextDecision) {
                            s.nextDecision = s.t + rand(1.2, 3.5);
                            setState("idle");
                        }
                    }
                };

                if (!s.grounded && GROUND_STATES.includes(s.state)) {
                    s.target = null;
                    setState("thrown");
                }

                if (s.grounded) {
                    if (ACTIVITY_STATES.includes(s.state)) {
                        s.vx *= Math.exp(-10 * dt);
                        if (
                            !st.idleActivities ||
                            s.stateTime > s.activityDur ||
                            (st.interactWithDiscord && s.t >= s.nextInteract)
                        ) {
                            s.nextDecision = s.t + rand(0.5, 1.5);
                            setState("idle");
                        }
                    } else {
                        switch (s.state) {
                            case "thrown":
                            case "jumpClick":
                            case "flip":
                                s.jumpEl = null;
                                setState("idle");
                                break;
                            case "land":
                                s.vx *= Math.exp(-10 * dt);
                                if (s.stateTime > 0.45) {
                                    s.nextDecision = s.t + rand(0.3, 1.2);
                                    setState("idle");
                                }
                                break;
                            case "pushed": {
                                s.vx *= Math.exp(-3.2 * dt);
                                s.av *= Math.exp(-6 * dt);
                                const tg = Math.round(s.rot / 360) * 360;
                                if (Math.abs(s.vx) < 25 && s.stateTime > 0.5 && Math.abs(s.rot - tg) < 6) {
                                    s.rot = 0;
                                    s.av = 0;
                                    s.vx = 0;
                                    s.landPower = 0.5;
                                    setState("land");
                                }
                                break;
                            }
                            default:
                                groundAi();
                        }
                    }
                }

                /* ---------- вращение ---------- */
                if (s.state === "flip") {
                    s.rot += s.av * dt;
                } else if (s.state === "pushed") {
                    s.rot += s.av * dt;
                    if (s.grounded) {
                        const tg = Math.round(s.rot / 360) * 360;
                        s.rot += (tg - s.rot) * Math.min(1, dt * 7);
                    } else {
                        s.av *= Math.exp(-0.3 * dt);
                    }
                } else {
                    s.rot += (leanTarget(s) - s.rot) * Math.min(1, dt * 12);
                }

                /* ---------- физика ---------- */
                const prevY = s.y;
                if (s.grounded) s.vy = 0;
                else s.vy += GRAVITY * dt;

                s.x += s.vx * dt;
                s.y += s.vy * dt;

                if (s.x < 0) {
                    s.x = 0;
                    s.vx = Math.abs(s.vx) * RESTITUTION;
                } else if (s.x > maxX) {
                    s.x = maxX;
                    s.vx = -Math.abs(s.vx) * RESTITUTION;
                }
                if (s.y < 0) {
                    s.y = 0;
                    s.vy = Math.abs(s.vy) * RESTITUTION;
                }

                // посадка на верхнюю грань любого элемента интерфейса (окно, панель, кнопка…)
                let landEl: HTMLElement | null = null;
                let landY = floor;
                if (st.standOnUi && !s.grounded && s.vy > 0) {
                    const slack = s.t < s.slackUntil ? 36 * sc : 0;
                    const hit = findPlatform(s.x + w / 2, prevY + FEET_Y * sc - slack, s.y + FEET_Y * sc);
                    if (hit) {
                        const ly = hit.top - FEET_Y * sc;
                        if (ly >= 0 && ly < floor) {
                            landEl = hit.el;
                            landY = ly;
                        }
                    }
                }

                const settle = (el: HTMLElement | null, y: number) => {
                    s.y = y;
                    const impact = s.vy;
                    const bouncy = s.state === "thrown" || s.state === "pushed";
                    if (bouncy && impact * RESTITUTION > 140) {
                        s.vy = -impact * RESTITUTION;
                        s.vx *= 0.85;
                        return;
                    }
                    s.vy = 0;
                    s.grounded = true;
                    s.platform = el;
                    if (s.state === "flip") {
                        // оборот завершён — выпрямляемся без «обратной прокрутки»
                        s.rot = 0;
                        s.av = 0;
                    }
                    if (s.state !== "pushed") {
                        if (impact > 260) {
                            s.landPower = clamp(impact / 1400, 0.35, 1);
                            setState("land");
                            s.stateTime = 0;
                        } else {
                            setState("idle");
                        }
                    }
                };

                if (landEl) {
                    settle(landEl, landY);
                } else if (!s.platform && s.y >= floor) {
                    s.y = floor;
                    if (!s.grounded) settle(null, floor);
                }

                /* ---------- клик по Discord на вершине прыжка ---------- */
                if (s.state === "jumpClick") {
                    if (!s.jumpClicked && s.vy >= 0) {
                        s.jumpClicked = true;
                        s.pressT = 0;
                        const el = s.jumpEl;
                        if (el && el.isConnected) {
                            try {
                                activate(el);
                            } catch (err) {
                                console.error("[DesktopBuddy] click failed", err);
                            }
                        }
                    }
                    if (s.pressT >= 0) s.pressT += dt;
                }

                if (s.state === "walk" || s.state === "approach") {
                    s.phase += (Math.abs(s.vx) / sc) * dt * 0.09;
                }
            }

            stepPose(s, dt);
            render(sc);
        };

        const onResize = () => {
            const sc = getScale();
            s.x = clamp(s.x, 0, Math.max(0, window.innerWidth - BASE_W * sc));
            s.y = Math.min(s.y, Math.max(0, window.innerHeight - BASE_H * sc));
        };

        window.addEventListener("resize", onResize);
        raf = requestAnimationFrame(frame);

        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("resize", onResize);
        };
    }, []);

    /* ---------- перетаскивание / бросок / толчок ---------- */

    const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const s = sim.current;
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* ignore */ }

        s.grabbed = true;
        s.target = null;
        s.jumpEl = null;
        s.platform = null;
        s.grabDX = e.clientX - s.x;
        s.grabDY = e.clientY - s.y;
        s.downX = e.clientX;
        s.downY = e.clientY;
        s.downT = performance.now();
        s.moved = 0;
        s.samples = [{ x: e.clientX, y: e.clientY, t: s.downT }];
        s.vx = 0;
        s.vy = 0;
        s.hvx = 0;
        s.av = 0;
        s.px = s.x;
        s.rot = wrapAngle(s.rot);
        s.grounded = false;
        s.state = "grabbed";
        s.stateTime = 0;
    };

    const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        const s = sim.current;
        if (!s.grabbed) return;
        const sc = getScale();
        s.x = clamp(e.clientX - s.grabDX, 0, Math.max(0, window.innerWidth - BASE_W * sc));
        s.y = clamp(e.clientY - s.grabDY, 0, Math.max(0, window.innerHeight - BASE_H * sc));
        s.moved = Math.max(s.moved, Math.hypot(e.clientX - s.downX, e.clientY - s.downY));
        s.samples.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (s.samples.length > 5) s.samples.shift();
    };

    const release = (e: ReactPointerEvent<HTMLDivElement>, allowThrow: boolean) => {
        const s = sim.current;
        if (!s.grabbed) return;
        s.grabbed = false;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* ignore */ }

        const now = performance.now();
        const held = now - s.downT;
        const sc = getScale();
        s.grounded = false;
        s.platform = null;
        s.stateTime = 0;
        // отпустили у самой поверхности — он «притянется» и встанет на её верхнюю грань
        s.slackUntil = s.t + 0.2;

        // быстрый клик — толчок
        if (allowThrow && s.moved < 6 && held < 220) {
            s.vx = 0;
            s.vy = 0;
            if (settings.store.quickClickPush) {
                const cx = s.x + (BASE_W * sc) / 2;
                let dir: Dir = cx >= e.clientX ? 1 : -1;
                if (Math.abs(cx - e.clientX) < 3) dir = Math.random() < 0.5 ? 1 : -1;
                s.vx = dir * rand(520, 760);
                s.vy = -rand(300, 420);
                s.av = dir * rand(420, 640);
                s.facing = flipDir(dir);
                s.state = "pushed";
            } else {
                s.state = "thrown";
            }
            return;
        }

        // бросок со средней скоростью по последним сэмплам
        let vx = 0;
        let vy = 0;
        if (allowThrow) {
            const smp = s.samples.filter(p => now - p.t < 120);
            if (smp.length >= 2) {
                const a = smp[0];
                const b = smp[smp.length - 1];
                const d = (b.t - a.t) / 1000;
                if (d > 0.004) {
                    vx = (b.x - a.x) / d;
                    vy = (b.y - a.y) / d;
                }
            }
            const sp = Math.hypot(vx, vy);
            if (sp > MAX_THROW) {
                vx *= MAX_THROW / sp;
                vy *= MAX_THROW / sp;
            } else if (sp < 60) {
                vx = 0;
                vy = 0;
            }
        }
        s.vx = vx;
        s.vy = vy;
        s.state = "thrown";
    };

    return (
        <div
            ref={buddyRef}
            className="db-buddy"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={e => release(e, true)}
            onPointerCancel={e => release(e, false)}
            onContextMenu={e => e.preventDefault()}
        >
            <BuddyFigure
                refs={refs}
                look={look}
                palette={palette}
                tweaks={tweaks}
                avatar={avatar}
                onAvatarError={onAvatarError}
            />
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Монтирование React                                                  */
/* ------------------------------------------------------------------ */

interface RootLike {
    render(node: ReactElement): void;
    unmount(): void;
}

type CreateRootFn = (c: Element) => RootLike;

function pickCreateRoot(o: unknown): CreateRootFn | null {
    if (!o || (typeof o !== "object" && typeof o !== "function")) return null;
    try {
        const fn = (o as { createRoot?: unknown; }).createRoot;
        return typeof fn === "function" ? (fn as CreateRootFn).bind(o) : null;
    } catch {
        return null;
    }
}

let cachedCreateRoot: CreateRootFn | null | undefined;

// Ищем createRoot везде, где он может прятаться: common, ReactDOM, любой модуль webpack.
function findCreateRoot(): CreateRootFn | null {
    if (cachedCreateRoot) return cachedCreateRoot;

    const direct = pickCreateRoot(WebpackCommon) ?? pickCreateRoot(ReactDOM);
    if (direct) return (cachedCreateRoot = direct);

    const modules: unknown[] = [];
    for (const id in cache) {
        try {
            modules.push(cache[id]?.exports);
        } catch { /* ignore */ }
    }

    for (const ex of modules) {
        const hit = pickCreateRoot(ex) ?? pickCreateRoot((ex as { default?: unknown; } | undefined)?.default);
        if (hit) return (cachedCreateRoot = hit);
    }

    for (const ex of modules) {
        if (!ex || typeof ex !== "object") continue;
        try {
            const keys = Object.keys(ex);
            if (keys.length > 60) continue;
            for (const k of keys) {
                const hit = pickCreateRoot((ex as Record<string, unknown>)[k]);
                if (hit) return (cachedCreateRoot = hit);
            }
        } catch { /* ignore */ }
    }
    return null;
}

function mountReact(node: ReactElement, el: HTMLElement): RootLike | null {
    const create = findCreateRoot();
    if (create) {
        const r = create(el);
        r.render(node);
        return r;
    }

    const legacy = ReactDOM as unknown as {
        render?: (n: ReactElement, c: Element) => void;
        unmountComponentAtNode?: (c: Element) => boolean;
    };
    if (typeof legacy.render === "function") {
        legacy.render(node, el);
        return {
            render: n => { legacy.render?.(n, el); },
            unmount: () => { legacy.unmountComponentAtNode?.(el); }
        };
    }

    console.error("[DesktopBuddy] Не удалось найти createRoot / ReactDOM.render. ReactDOM keys:", Object.keys(ReactDOM ?? {}));
    return null;
}

/* ------------------------------------------------------------------ */
/* Плагин                                                              */
/* ------------------------------------------------------------------ */

let container: HTMLDivElement | null = null;
let styleEl: HTMLStyleElement | null = null;
let root: RootLike | null = null;

// Перенос выбора из первой версии (одно поле «outfit») в раздельные слоты.
function migrateLegacyOutfit() {
    const legacy = settings.store.outfit;
    if (!legacy || legacy === "tshirt") return;
    if (legacy === "hoodie" || legacy === "suit") settings.store.topId = legacy;
    if (legacy === "skirt") settings.store.bottomId = "skirt";
    if (legacy === "shorts") settings.store.bottomId = "shorts";
    settings.store.outfit = "tshirt";
}

export default definePlugin({
    name: "DesktopBuddy",
    description:
        "Маленький человечек с аватаркой друга вместо головы ходит по окну Discord: машет рукой, садится попить из бутылки, танцует, делает зарядку, крутит сальто. Его можно хватать и бросать, одевать по слотам, а ещё он умеет прыгать и кликать по вкладкам.",
    authors: [{ name: "DesktopBuddy", id: 0n }],
    settings,

    start() {
        this.stop();
        migrateLegacyOutfit();

        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        styleEl.textContent = CSS;
        document.head.appendChild(styleEl);

        container = document.createElement("div");
        container.id = ROOT_ID;
        document.body.appendChild(container);

        root = mountReact(<BuddyOverlay />, container);
    },

    stop() {
        try {
            root?.unmount();
        } catch (err) {
            console.error("[DesktopBuddy] unmount failed", err);
        }
        root = null;
        container?.remove();
        container = null;
        styleEl?.remove();
        styleEl = null;
        requestedUsers.clear();
    }
});