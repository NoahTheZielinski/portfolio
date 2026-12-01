import { createAchievements } from './achievements.js';
import { BLOBS } from './data.js';

(function HEADER_FOOTER_HANDLER() {
    const SCROLL_TOLERANCE = 0.02;

    const header = document.querySelector('header');
    const footer = document.querySelector('footer');
    const greeter = document.getElementById('greeter');

    const greeters = ['Traveler', 'Voyager', 'Globetrotter', 'Tourist', 'Wanderer', 'Explorer', 'Wayfarer'];

    // an <input> doesn't size to its content, so fit it to the placeholder/typed text.
    // In a monospace font, 1ch is exactly one character wide.
    function fitGreeter() {
        const text = greeter.value || greeter.placeholder;
        greeter.style.width = `calc(${Math.max(text.length, 1)}ch + 2px)`; // +2px so the caret doesn't clip
    }

    window.addEventListener('DOMContentLoaded', () => {
        greeter.placeholder = greeters[Math.floor(Math.random() * greeters.length)];
        fitGreeter();
    });

    greeter.addEventListener('input', fitGreeter);

    window.addEventListener('scroll', () => {
        const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
        const scrollProgress = scrollableHeight > 0 ? window.scrollY / scrollableHeight : 0;

        if (scrollProgress > SCROLL_TOLERANCE) {
            header.classList.add('header-hidden');
        } else {
            header.classList.remove('header-hidden');
        }

        if (scrollProgress >= 1 - SCROLL_TOLERANCE) {
            footer.classList.add('footer-shown');
        } else {
            footer.classList.remove('footer-shown');
        }
    });
})();

(function SIGNPOST_HANDLER() {
    const signpost = document.getElementById('signpost');

    window.addEventListener('scroll', () => {
        document.querySelector('#signpost rect').classList.add('grown');
        signpost.classList.add('grown');
    }, { once: true });

    const svg = document.querySelector('#signpost svg');
    const poleRect = document.querySelector('#signpost rect');
    const POLE_X = 100;
    const INITIAL_VISIBLE_Y = parseFloat(poleRect.getAttribute('y')) + 60;
    const SIGN_START_Y = 30;
    const SIGN_GAP = 6;
    const SIGN_WIDTH = 70;
    const SIGN_HEIGHT = 16;
    const SIGN_POINT = 6;
    const MAX_CHARS_PER_LINE = 10;
    const LINE_HEIGHT = 12;
    const FONT_SIZE = 11;

    let signCount = 0;
    const nextY = { right: SIGN_START_Y, left: SIGN_START_Y };

    const BOTTOM_PADDING = 20;
    const viewBoxParts = svg.getAttribute('viewBox').split(' ').map(Number);
    const [VB_X, VB_Y, VB_WIDTH] = viewBoxParts;
    const containerWidthPx = signpost.getBoundingClientRect().width || parseFloat(getComputedStyle(signpost).width);

    const POLE_Y = parseFloat(poleRect.getAttribute('y'));
    const POLE_HEIGHT_GROWN = 180;

    function resizeSignpost() {
        const poleBottom = POLE_Y + POLE_HEIGHT_GROWN;
        const tallestBottom = Math.max(nextY.right, nextY.left, poleBottom);
        const newViewBoxHeight = tallestBottom + BOTTOM_PADDING;

        svg.setAttribute('viewBox', `${VB_X} ${VB_Y} ${VB_WIDTH} ${newViewBoxHeight}`);

        const scale = containerWidthPx / VB_WIDTH;
        signpost.style.height = `${newViewBoxHeight * scale}px`;
    }

    resizeSignpost();

    function wrapText(text, maxChars) {
        const words = text.split(/\s+/).filter(Boolean);
        const lines = [];
        let current = '';

        function flushCurrent() {
            if (current.length) {
                lines.push(current);
                current = '';
            }
        }

        for (const word of words) {
            if (word.length > maxChars) {
                flushCurrent();
                let remaining = word;
                while (remaining.length > maxChars) {
                    lines.push(remaining.slice(0, maxChars));
                    remaining = remaining.slice(maxChars);
                }
                current = remaining;
                continue;
            }

            const candidate = current ? `${current} ${word}` : word;
            if (candidate.length > maxChars) {
                flushCurrent();
                current = word;
            } else {
                current = candidate;
            }
        }
        flushCurrent();

        return lines.length ? lines : [''];
    }

    function addSign(text) {
        const index = signCount++;
        const side = index % 2 === 0 ? 'right' : 'left';

        const lines = wrapText(text, MAX_CHARS_PER_LINE);
        const signHeight = Math.max(SIGN_HEIGHT, lines.length * LINE_HEIGHT + 6);
        const leftOffset = side === 'left' ? signHeight / 2 : 0;

        const y = nextY[side];
        nextY[side] = y + signHeight + leftOffset + SIGN_GAP;

        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.classList.add('signpost-sign');
        g.dataset.side = side;
        g.style.cursor = 'pointer';

        if (y + signHeight + leftOffset > INITIAL_VISIBLE_Y) {
            g.classList.add('sign-hidden');
        }

        const points = side === 'right'
            ? signPointsRight(POLE_X, y, signHeight)
            : signPointsLeft(POLE_X - 10, y, leftOffset, signHeight);

        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', points);
        polygon.setAttribute('fill', 'rgba(0,0,0,0)');
        polygon.setAttribute('stroke', 'var(--brdr-shadow)');
        polygon.setAttribute('stroke-width', '2');
        polygon.setAttribute('stroke-linejoin', 'round');

        const textX = side === 'right' ? POLE_X + 4 : POLE_X - 14;
        const textAnchor = side === 'right' ? 'start' : 'end';

        const blockHeight = lines.length * LINE_HEIGHT;
        const firstLineY = y + (signHeight - blockHeight) / 2 + LINE_HEIGHT - 3 + leftOffset;

        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.setAttribute('x', textX);
        label.setAttribute('y', firstLineY);
        label.setAttribute('text-anchor', textAnchor);
        label.setAttribute('fill', 'var(--txt-normal)');
        label.setAttribute('font-size', String(FONT_SIZE));

        lines.forEach((line, i) => {
            const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
            tspan.setAttribute('x', textX);
            tspan.setAttribute('dy', i === 0 ? '0' : String(LINE_HEIGHT));
            tspan.textContent = line;
            label.appendChild(tspan);
        });

        g.appendChild(polygon);
        g.appendChild(label);

        svg.appendChild(g);
        resizeSignpost();
        return g;
    }

    function signPointsRight(poleX, y, height) {
        const x0 = poleX;
        const x1 = poleX + SIGN_WIDTH;
        const xTip = x1 + SIGN_POINT;
        const yMid = y + height / 2;
        return `${x0},${y} ${x1},${y} ${xTip},${yMid} ${x1},${y + height} ${x0},${y + height}`;
    }

    function signPointsLeft(poleX, y, offset, height) {
        const x0 = poleX;
        const x1 = poleX - SIGN_WIDTH;
        const xTip = x1 - SIGN_POINT;
        const yMid = y + height / 2 + offset;
        return `${x0},${y + offset} ${x1},${y + offset} ${xTip},${yMid} ${x1},${y + height + offset} ${x0},${y + height + offset}`;
    }

    const PAGES_DIR = 'pages';

    function pageNameToLabel(fileName) {
        return fileName
            .replace(/\.html$/i, '')
            .replace(/__|_/g, m => (m === '__' ? '_' : ' '));
    }

    const FADE_MS = 500;
    const pageContent = document.getElementById('page-content');
    const wait = ms => new Promise(r => setTimeout(r, ms));

    const frame = document.createElement('iframe');
    frame.id = 'page-frame';
    document.body.appendChild(frame);

    const bar = document.createElement('div');
    bar.id = 'page-bar';
    const backBtn = document.createElement('button');
    backBtn.id = 'page-back';
    backBtn.type = 'button';
    backBtn.textContent = '\u2190 Back';
    backBtn.setAttribute('aria-label', 'Back to landing page');
    const barTitle = document.createElement('span');
    barTitle.id = 'page-bar-title';
    bar.append(backBtn, barTitle);
    document.body.appendChild(bar);

    let frameOpen = false;

    async function openPage(url, label = '') {
        if (frameOpen) return;
        frameOpen = true;
        barTitle.textContent = label;

        pageContent.classList.add('hidden');
        await wait(FADE_MS);

        await new Promise(resolve => {
            frame.addEventListener('load', resolve, { once: true });
            frame.src = url;
        });

        frame.classList.add('visible');
        bar.classList.add('visible');
        document.documentElement.classList.add('page-open');
        history.pushState({ page: url }, '');
    }

    async function closePage() {
        if (!frameOpen) return;
        frameOpen = false;

        frame.classList.remove('visible');
        bar.classList.remove('visible');
        await wait(FADE_MS);
        frame.src = 'about:blank';
        document.documentElement.classList.remove('page-open');
        pageContent.classList.remove('hidden');
    }

    window.addEventListener('popstate', closePage);

    backBtn.addEventListener('click', () => {
        if (history.state && history.state.page) history.back();
        else closePage();
    });

    frame.addEventListener('load', () => {
        if (!frameOpen) return;
        try {
            const win = frame.contentWindow;
            if (!win.location.pathname.includes(`/${PAGES_DIR}/`)) {
                history.back();
                return;
            }

            // forward keys typed inside the iframe so the secret sequences still work
            win.addEventListener('keydown', (e) => {
                window.dispatchEvent(new KeyboardEvent('keydown', {
                    key: e.key,
                    code: e.code,
                    shiftKey: e.shiftKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                    metaKey: e.metaKey,
                    bubbles: true,
                }));
            });
        } catch (e) { /* cross-origin link; leave it alone */ }
    });

    async function listPageFiles() {
        try {
            const res = await fetch(`${PAGES_DIR}/index.json`);
            if (res.ok) {
                const names = await res.json();
                if (Array.isArray(names)) return names.filter(n => /\.html$/i.test(n));
            }
        } catch (e) { /* no manifest - try the directory listing */ }

        const res = await fetch(`${PAGES_DIR}/`);
        if (!res.ok) throw new Error(`fetching ${PAGES_DIR}/ returned ${res.status}`);
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');

        return [...doc.querySelectorAll('a[href]')]
            .map(a => a.getAttribute('href').split(/[?#]/)[0])
            .filter(href => !href.endsWith('/'))
            .map(href => decodeURIComponent(href.split('/').pop()))
            .filter(name => /\.html$/i.test(name));
    }

    async function loadPageSigns() {
        try {
            const fileNames = await listPageFiles();

            fileNames.forEach(name => {
                const sign = addSign(pageNameToLabel(name));
                sign.addEventListener('click', () => {
                    openPage(`${PAGES_DIR}/${encodeURIComponent(name)}`, pageNameToLabel(name));
                });
            });
        } catch (e) {
            console.warn('loadPageSigns: could not load pages', e);
        }
    }

    loadPageSigns();
})();

(function INTRO_SEQUENCER() {
    const STEP_DELAY = 500;
    const WORD_DELAY = 150;

    const welcomeH1 = document.querySelector('header h1:not(#greeter)');
    const greeterH1 = document.getElementById('greeter');
    const introLanded = document.getElementById('intro-landed');
    const introChoose = document.getElementById('intro-choose');
    const signpost = document.getElementById('signpost');
    const safeTravels = document.getElementById('safe-travels');
    const bonVoyage = document.getElementById('bon-voyage');
    const footerP = document.querySelector('footer p');

    const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    function wrapWords(el) {
        const text = el.textContent;
        el.textContent = '';
        const words = text.split(' ');
        const spans = words.map((word, i) => {
            const span = document.createElement('span');
            span.className = 'fade-target';
            span.textContent = word;
            el.appendChild(span);
            if (i < words.length - 1) {
                el.appendChild(document.createTextNode(' '));
            }
            return span;
        });
        el.classList.add('visible');
        return spans;
    }

    async function revealWordByWord(spans) {
        for (const span of spans) {
            span.classList.add('visible');
            await wait(WORD_DELAY);
        }
    }

    function reveal(el) {
        el.classList.add('visible');
    }

    async function runIntroSequence() {
        const landedSpans = wrapWords(introLanded);
        const chooseSpans = wrapWords(introChoose);
        const safeTravelsSpans = wrapWords(safeTravels);
        const bonVoyageSpans = wrapWords(bonVoyage);
        const footerSpans = wrapWords(footerP);

        reveal(welcomeH1);
        await wait(STEP_DELAY);

        reveal(greeterH1);
        await wait(STEP_DELAY);

        await revealWordByWord(landedSpans);
        await wait(STEP_DELAY);

        await revealWordByWord(chooseSpans);
        await wait(STEP_DELAY);

        reveal(signpost);
        await wait(STEP_DELAY);

        await revealWordByWord(safeTravelsSpans);
        await wait(STEP_DELAY);

        await revealWordByWord(bonVoyageSpans);
        await wait(STEP_DELAY);

        await revealWordByWord(footerSpans);
    }

    window.addEventListener('DOMContentLoaded', runIntroSequence);
})();

const showCard = (function CARD_SYSTEM() {
    const stackEl = document.getElementById('card-stack');

    const CARD_LIFETIME = 4000;
    const CARD_GAP = 12;
    const MAX_VISIBLE_CARDS = 4;
    const DESPAWN_ANIMATION_TIME = 350;

    const stack = [];
    let nextCardId = 0;

    function repositionStack() {
        let cumulativeHeight = 0;
        for (let i = stack.length - 1; i >= 0; i--) {
            const card = stack[i];
            card.el.style.bottom = `${cumulativeHeight}px`;
            cumulativeHeight += card.el.offsetHeight + CARD_GAP;
        }
    }

    function despawnCard(cardEntry) {
        if (cardEntry.despawning) return;
        cardEntry.despawning = true;

        clearTimeout(cardEntry.timer);
        cardEntry.el.classList.remove('visible');
        cardEntry.el.classList.add('despawning');

        setTimeout(() => {
            cardEntry.el.remove();
            const idx = stack.indexOf(cardEntry);
            if (idx !== -1) stack.splice(idx, 1);
            repositionStack();
        }, DESPAWN_ANIMATION_TIME);
    }

    function showCard({ title, description = '', colors = {} } = {}) {
        const el = document.createElement('div');
        el.className = 'stack-card';
        el.dataset.cardId = nextCardId++;

        if (colors.bg) el.style.setProperty('--card-bg', colors.bg);
        if (colors.txt) el.style.setProperty('--card-txt', colors.txt);
        if (colors.brdr) el.style.setProperty('--card-brdr', colors.brdr);

        const titleEl = document.createElement('p');
        titleEl.className = 'stack-card-title';
        titleEl.textContent = title;
        el.appendChild(titleEl);

        if (description) {
            const descEl = document.createElement('p');
            descEl.className = 'stack-card-description';
            descEl.textContent = description;
            el.appendChild(descEl);
        }

        stackEl.appendChild(el);

        const cardEntry = { el, despawning: false, timer: null };
        stack.push(cardEntry);

        const activeCards = stack.filter(c => !c.despawning);
        let overflow = activeCards.length - MAX_VISIBLE_CARDS;
        for (let i = 0; overflow > 0 && i < activeCards.length; i++) {
            if (activeCards[i].despawning) continue;
            despawnCard(activeCards[i]);
            overflow--;
        }

        cardEntry.timer = setTimeout(() => despawnCard(cardEntry), CARD_LIFETIME);

        requestAnimationFrame(() => {
            el.classList.add('visible');
            repositionStack();
        });

        return cardEntry;
    }

    return showCard;
})();

const achievements = createAchievements({ showCard });
document.addEventListener('DOMContentLoaded', () => achievements.unlock('Newcomer'));

(function SECRET_LOADER() {
    const enc = new TextEncoder();
    const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

    // the only things a decrypted payload can touch
    const api = Object.freeze({ achievements });

    const MAX_LEN = Math.max(0, ...BLOBS.map(b => b.len));
    const keys = [];
    const handlers = new Map();

    async function decrypt(blob, attempt) {
        const mat = await crypto.subtle.importKey('raw', enc.encode(attempt), 'PBKDF2', false, ['deriveKey']);
        const key = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: unb64(blob.salt), iterations: 200000, hash: 'SHA-256' },
            mat, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.data));
        return new Function('api', new TextDecoder().decode(plain))(api);
    }

    async function check(blob, i, snapshot) {
        if (snapshot.length < blob.len) return;
        const attempt = snapshot.slice(-blob.len).join(',');

        const digest = await crypto.subtle.digest('SHA-256', enc.encode(attempt));
        if (toHex(digest).slice(0, 4) !== blob.tag) return;

        try {
            if (!handlers.has(i)) handlers.set(i, decrypt(blob, attempt));
            (await handlers.get(i))();
        } catch {
            handlers.delete(i);
        }
    }

    window.addEventListener('keydown', (e) => {
        keys.push(e.key.length === 1 ? e.key.toLowerCase() : e.key);
        if (keys.length > MAX_LEN) keys.shift();
        const snapshot = keys.slice();
        BLOBS.forEach((blob, i) => check(blob, i, snapshot));
    });
})();