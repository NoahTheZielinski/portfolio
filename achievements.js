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

    function loadEarned() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            const entries = Array.isArray(parsed)
                ? parsed.filter(e => e && typeof e.name === 'string')
                : [];
            return new Map(entries.map(e => [e.name, e]));
        } catch (e) {
            return new Map();
        }
    }

    function saveEarned() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify([...earned.values()]));
        } catch (e) { /* storage blocked */ }
    }

    const earned = loadEarned();

    function register(defs) {
        for (const [name, def] of Object.entries(defs)) {
            if (!LEVELS[def.rarity]) continue;
            if (!registry[name]) registry[name] = { rarity: def.rarity };
            // always take the newest cleanup: a payload that re-ran owns the live state
            if (def.onRemove) registry[name].onRemove = def.onRemove;
        }
    }

    const isRegistered = (name) => name in registry;
    const has = (name) => earned.has(name);
    const levelName = (rarity) => (LEVELS[rarity] ? LEVELS[rarity].name : rarity);
    const getEarnedRaw = () => [...earned.values()];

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
        saveEarned();
        names.forEach(name => runCleanup(name, quiet));
    }

    function remove(name, { quiet = false } = {}) {
        if (!earned.delete(name)) return false;
        saveEarned();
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

    return Object.freeze({ register, isRegistered, has, unlock, remove, clear, getEarnedRaw, levelName });
}