/*
 * SmoothBlur - плавное размытие при открытии и закрытии окон, меню, попапов
 * Путь: src/equicordplugins/smoothBlur/index.tsx
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";

const STYLE_ID = "smooth-blur-style";

// Что анимируем: модалки, меню, попапы, тултипы, подложки, слои
const SEL = [
    '[role="dialog"]',
    '[role="menu"]',
    '[class*="backdrop_"]',
    '[class*="popout_"]',
    '[class*="tooltip_"]',
    '[class*="layer_"]'
].join(", ");

let observer: MutationObserver | null = null;

function buildCss() {
    const { blur, duration, animateOpen, animateClose, blurOnUnfocus } = settings.store;
    let css = "";

    if (animateOpen) {
        css += `
@keyframes sb-in {
    from { opacity: 0; filter: blur(${blur}px); }
}
:is(${SEL}):not(.sb-ghost) {
    animation: sb-in ${duration}ms ease-out backwards;
}`;
    }

    if (animateClose) {
        css += `
@keyframes sb-out {
    to { opacity: 0; filter: blur(${blur}px); }
}
.sb-ghost {
    pointer-events: none !important;
    animation: sb-out ${duration}ms ease-in forwards !important;
}`;
    }

    if (blurOnUnfocus) {
        css += `
#app-mount { transition: filter ${duration}ms ease-in-out; }
body.sb-unfocused #app-mount { filter: blur(${blur}px); }`;
    }

    return css;
}

function applyStyle() {
    let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
        el = document.createElement("style");
        el.id = STYLE_ID;
        document.head.appendChild(el);
    }
    el.textContent = buildCss();
}

// Если Discord сам анимирует прозрачность (react-spring) -
// привязываем размытие к ней, чтобы оно шло плавно в обе стороны
function linkBlurToOpacity(el: HTMLElement) {
    const op = parseFloat(el.style.opacity);
    if (Number.isNaN(op)) return;

    const want = op < 1 ? `blur(${((1 - op) * settings.store.blur).toFixed(2)}px)` : "";
    const ours = el.dataset.sbLink === "1";

    if (want) {
        if (el.style.filter && !ours) return;
        if (el.style.filter !== want) el.style.filter = want;
        el.dataset.sbLink = "1";
    } else if (ours) {
        el.style.filter = "";
        delete el.dataset.sbLink;
    }
}

function shouldGhost(node: HTMLElement) {
    if (node.classList.contains("sb-ghost")) return false;
    if (node.matches(SEL)) return true;
    // слои/модалки, у которых нужный элемент вложен
    const p = node.parentElement;
    const isLayerChild = !!p && (p.matches('[class*="layerContainer_"]') || p === document.body);
    return isLayerChild && !!node.querySelector(SEL);
}

function spawnGhost(node: HTMLElement, parent: Node) {
    if (!(parent as HTMLElement).isConnected) return;

    const ghost = node.cloneNode(true) as HTMLElement;
    ghost.classList.add("sb-ghost");
    ghost.removeAttribute("id");
    ghost.setAttribute("aria-hidden", "true");
    ghost.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
    parent.appendChild(ghost);

    const remove = () => ghost.remove();
    ghost.addEventListener("animationend", remove, { once: true });
    setTimeout(remove, settings.store.duration + 100);
}

function onMutations(records: MutationRecord[]) {
    for (const rec of records) {
        if (rec.type === "attributes") {
            const t = rec.target as HTMLElement;
            if (t.matches?.(SEL)) linkBlurToOpacity(t);
            continue;
        }

        if (!settings.store.animateClose) continue;

        rec.removedNodes.forEach(n => {
            if (!(n instanceof HTMLElement)) return;
            if (n.isConnected) return; // React просто переместил узел
            if (!shouldGhost(n)) return;
            spawnGhost(n, rec.target);
        });
    }
}

const onBlur = () => document.body.classList.add("sb-unfocused");
const onFocus = () => document.body.classList.remove("sb-unfocused");

const settings = definePluginSettings({
    blur: {
        type: OptionType.SLIDER,
        description: "Сила размытия (px)",
        markers: [0, 2, 4, 6, 8, 10, 15, 20, 30],
        default: 8,
        stickToMarkers: false,
        onChange: applyStyle
    },
    duration: {
        type: OptionType.SLIDER,
        description: "Длительность анимации (мс)",
        markers: [100, 150, 200, 300, 500, 800],
        default: 250,
        stickToMarkers: false,
        onChange: applyStyle
    },
    animateOpen: {
        type: OptionType.BOOLEAN,
        description: "Размытие при открытии (окна, меню, попапы)",
        default: true,
        onChange: applyStyle
    },
    animateClose: {
        type: OptionType.BOOLEAN,
        description: "Размытие при закрытии (окна, меню, попапы)",
        default: true,
        onChange: applyStyle
    },
    blurOnUnfocus: {
        type: OptionType.BOOLEAN,
        description: "Размывать весь Discord, когда окно не в фокусе",
        default: false,
        onChange: applyStyle
    }
});

export default definePlugin({
    name: "SmoothBlur",
    description: "Плавное размытие при открытии и закрытии окон, меню и попапов",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        applyStyle();

        observer = new MutationObserver(onMutations);
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["style"]
        });

        window.addEventListener("blur", onBlur);
        window.addEventListener("focus", onFocus);
        if (!document.hasFocus()) onBlur();
    },

    stop() {
        observer?.disconnect();
        observer = null;
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("focus", onFocus);
        document.body.classList.remove("sb-unfocused");
        document.querySelectorAll(".sb-ghost").forEach(e => e.remove());
        document.getElementById(STYLE_ID)?.remove();
    }
});