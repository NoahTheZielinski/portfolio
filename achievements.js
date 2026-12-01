// Stamps the saved list so a load can tell whether it was changed outside the page.
// A small 53-bit string hash (cyrb53): it only has to notice edits, not resist anyone.
const STAMP_SALT = 'wayfarer';
function stamp(text) {
    const str = STAMP_SALT + text;
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function createAchievements({ showCard }) {
    const LEVELS = {
        common:       { name: 'Common',       bg: '#1a2e05', txt: '#e3ffb8', brdr: '#84cc16' },
        uncommon:     { name: 'Uncommon',     bg: '#052e16', txt: '#bbf7d0', brdr: '#20c35c' },
        rare:         { name: 'Rare',         bg: '#0c1a2e', txt: '#bfdbfe', brdr: '#3b82f6' },
        super_rare:   { name: 'Super Rare',   bg: '#1a1433', txt: '#c7d2fe', brdr: '#6366f1' },
        epic:         { name: 'Epic',         bg: '#2a0e3d', txt: '#e9d5ff', brdr: '#a855f7' },
        mythic:       { name: 'Mythic',       bg: '#052e30', txt: '#bcf7fa', brdr: '#22d3ee' },
        legendary:    { name: 'Legendary',    bg: '#332701', txt: '#fef3c7', brdr: '#eab308' },
        transcendent: { name: 'Transcendent', bg: '#330606', txt: '#fecaca', brdr: '#ef4444' },
        eternal:      { name: 'Eternal',      bg: '#1c1c1c', txt: '#cccccc', brdr: '#ffffff' },
    };

    // onRemove({ name, quiet }) is an optional cleanup that runs when an achievement is
    // removed (remove / clear), undoing whatever earning it switched on.
    // quiet = the removal is part of a bigger action, so skip anything disruptive (like a reload).
    const RELOAD_DELAY_MS = 500; // lets the console's reply be seen before the page goes

    const registry = {
        'Newcomer': {
            rarity: 'common',
            onRemove: ({ quiet }) => { if (!quiet) setTimeout(() => location.reload(), RELOAD_DELAY_MS); },
        },
    };
    const STORAGE_KEY = 'earnedAchievements';
    const STAMP_KEY = 'achievementStamp';

    // ok = the saved list still matches its stamp. An empty store has nothing to check.
    function loadEarned() {
        let raw, stored;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
            stored = localStorage.getItem(STAMP_KEY);
        } catch (e) {
            return { map: new Map(), ok: true }; // storage blocked
        }

        try {
            const parsed = raw ? JSON.parse(raw) : [];
            const entries = Array.isArray(parsed)
                ? parsed.filter(e => e && typeof e.name === 'string')
                : [];
            return { map: new Map(entries.map(e => [e.name, e])), ok: raw === null || stamp(raw) === stored };
        } catch (e) {
            return { map: new Map(), ok: false };
        }
    }

    // After a failed check the stamps written from then on stay wrong, so the list can't
    // pass again by simply being saved. Clearing everything starts over.
    let stale = false;

    function saveEarned() {
        try {
            const raw = JSON.stringify([...earned.values()]);
            localStorage.setItem(STORAGE_KEY, raw);
            localStorage.setItem(STAMP_KEY, stamp(stale ? raw + '\0' : raw));
        } catch (e) { /* storage blocked */ }
    }

    const { map: earned, ok: intact } = loadEarned();
    stale = !intact;

    // Progress toward an achievement (e.g. which stops have been visited), kept apart from the
    // achievement itself. Removing or clearing an achievement wipes its progress even if the
    // module that wrote it isn't loaded this session, so it can't just hand the achievement back.
    const PROGRESS_KEY = 'achievementProgress';

    function loadProgress() {
        try {
            const parsed = JSON.parse(localStorage.getItem(PROGRESS_KEY));
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function saveProgress() {
        try {
            localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
        } catch (e) { /* storage blocked */ }
    }

    const progress = loadProgress();
    const getProgress = (name, fallback = null) => (name in progress ? progress[name] : fallback);

    function setProgress(name, value) {
        progress[name] = value;
        saveProgress();
    }

    function register(defs) {
        for (const [name, def] of Object.entries(defs)) {
            if (!LEVELS[def.rarity]) continue;
            if (!registry[name]) registry[name] = { rarity: def.rarity };
            // always take the newest cleanup: a module that re-ran owns the live state
            if (def.onRemove) registry[name].onRemove = def.onRemove;
        }
    }

    const isRegistered = (name) => name in registry;
    const has = (name) => earned.has(name);
    const rarities = () => Object.keys(LEVELS);
    const levelColors = (rarity) => (LEVELS[rarity]
        ? { bg: LEVELS[rarity].bg, txt: LEVELS[rarity].txt, brdr: LEVELS[rarity].brdr }
        : null);
    const levelName = (rarity) => (LEVELS[rarity] ? LEVELS[rarity].name : rarity);
    const getEarnedRaw = () => [...earned.values()];
    const registeredNames = () => Object.keys(registry);

    // achievements that aren't registered this session have nothing running, so nothing to undo
    function runCleanup(name, quiet) {
        const entry = registry[name];
        if (!entry || !entry.onRemove) return;
        try {
            entry.onRemove({ name, quiet });
        } catch (e) {
            console.warn(`achievements: cleanup for "${name}" failed`, e);
        }
    }

    function clear({ quiet = false } = {}) {
        const names = [...earned.keys()];
        earned.clear();
        stale = false;
        saveEarned();
        for (const key of Object.keys(progress)) delete progress[key];
        saveProgress();
        names.forEach(name => runCleanup(name, quiet));
    }

    function remove(name, { quiet = false } = {}) {
        if (!earned.delete(name)) return false;
        saveEarned();
        delete progress[name];
        saveProgress();
        runCleanup(name, quiet);
        return true;
    }

    function unlock(name, viaConsole = false) {
        if (earned.has(name)) return;
        const entry = registry[name];
        if (!entry) return;

        const level = LEVELS[entry.rarity];
        earned.set(name, { name, rarity: entry.rarity, viaConsole });
        saveEarned();

        showCard({
            title: name,
            description: level.name,
            colors: { bg: level.bg, txt: level.txt, brdr: level.brdr },
        });
    }

    return Object.freeze({ intact, register, isRegistered, registeredNames, has, unlock, remove, clear, getEarnedRaw, getProgress, setProgress, levelName, levelColors, rarities });
}