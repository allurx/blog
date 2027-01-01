const DAY = 1440;
const TURN = 2 * Math.PI;
const ZERO_TOLERANCE = 1e-12;

export function clockMean(minutes) {
    if (!Array.isArray(minutes) || minutes.length === 0) {
        throw new TypeError("请提供非空的分钟数数组");
    }

    let sumCos = 0;
    let sumSin = 0;
    for (const minute of minutes) {
        if (!Number.isInteger(minute) || minute < 0 || minute >= DAY) {
            throw new RangeError("分钟数必须是 0 到 1439 之间的整数");
        }
        const angle = TURN * minute / DAY;
        sumCos += Math.cos(angle);
        sumSin += Math.sin(angle);
    }

    const c = sumCos / minutes.length;
    const s = sumSin / minutes.length;
    const r = Math.hypot(c, s);
    if (r < ZERO_TOLERANCE) {
        return { minute: null, r };
    }

    const offset = Math.atan2(s, c) * DAY / TURN;
    return { minute: (offset + DAY) % DAY, r };
}

function formatClock(minute) {
    if (minute === null) return "—";
    const rounded = Math.round(minute) % DAY;
    const hours = Math.floor(rounded / 60);
    const minutes = rounded % 60;
    return [hours, minutes].map(value => String(value).padStart(2, "0")).join(":");
}

if (import.meta.main) {
    const samples = [
        [1430, 10],
        [0, 0, 360],
        [360, 1078],
        [360, 1080],
        [360, 1082],
        [1439, 0, 0],
    ];
    for (const sample of samples) {
        const { minute, r } = clockMean(sample);
        console.log(sample.map(formatClock).join(", "), "->", formatClock(minute), "R=" + r.toFixed(6));
    }
}
