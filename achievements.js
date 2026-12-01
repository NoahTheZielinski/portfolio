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

    const registry = { 'Newcomer': { rarity: 'common' } };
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
            if (!registry[name] && LEVELS[def.rarity]) registry[name] = { rarity: def.rarity };
        }
    }

    const isRegistered = (name) => name in registry;
    const has = (name) => earned.has(name);
    const levelName = (rarity) => (LEVELS[rarity] ? LEVELS[rarity].name : rarity);
    const getEarnedRaw = () => [...earned.values()];

    function clear() {
        earned.clear();
        saveEarned();
    }

    function remove(name) {
        if (!earned.delete(name)) return false;
        saveEarned();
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