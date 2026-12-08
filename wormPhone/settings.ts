import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

const volumeMarkers = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

export const settings = definePluginSettings({
    sfxEnabled: {
        type: OptionType.BOOLEAN,
        description: "Звуки (телефон, повороты, яблоки, проигрыш)",
        default: true
    },
    sfxVolume: {
        type: OptionType.SLIDER,
        description: "Громкость звуков",
        markers: volumeMarkers,
        default: 0.6,
        stickToMarkers: false
    },
    musicEnabled: {
        type: OptionType.BOOLEAN,
        description: "Фоновая музыка во время игры",
        default: true
    },
    musicVolume: {
        type: OptionType.SLIDER,
        description: "Громкость музыки",
        markers: volumeMarkers,
        default: 0.3,
        stickToMarkers: false
    },
    musicTrack: {
        type: OptionType.SELECT,
        description: "Встроенная мелодия",
        options: [
            { label: "Чиптюн (бодрая)", value: "chiptune", default: true },
            { label: "Чилл (спокойная)", value: "chill" },
            { label: "Быстрая (для рекордов)", value: "fast" }
        ]
    },
    musicUrl: {
        type: OptionType.STRING,
        description: "Своя песня: прямая ссылка на mp3/ogg/wav. Пусто — играет встроенная мелодия",
        default: ""
    },
    speed: {
        type: OptionType.SELECT,
        description: "Скорость червячка",
        options: [
            { label: "Медленно", value: 170 },
            { label: "Нормально", value: 130, default: true },
            { label: "Быстро", value: 95 },
            { label: "Безумно", value: 70 }
        ]
    },
    wallsKill: {
        type: OptionType.BOOLEAN,
        description: "Стены убивают (выключи — червячок будет проходить сквозь стену)",
        default: true
    },
    disconnectLabel: {
        type: OptionType.STRING,
        description: "Название красной кнопки «Отключиться» на твоём языке (нужно только если кнопка червячка не появилась)",
        default: ""
    }
}).withPrivateSettings<{ highScore: number; }>();
