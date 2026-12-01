import { createAchievements } from './achievements.js';
import { BLOBS } from './data.js';

// ===================================================================================
// WARP TRANSITION
// Fade to black, stars streak sideways past while content is swapped, then fade out.
//
//   const t = warp.start({ direction: 'left' | 'right' });   // the way the traveller is heading
//   await t.covered;   // screen is fully black: safe to swap things underneath
//   // ...load the new page...
//   await t.finish();  // warp fades out; resolves when the overlay is gone
//
// This whole section is self-contained: to split it back out, move it into
// transition.js, add `export` before the function, and import it here.
// ===================================================================================
function createWarpTransition({
    fadeInMs = 600,       // fade to black
    fadeOutMs = 800,      // fade from warp to the new screen
    minWarpMs = 1200,     // fully-black time before finish() is allowed to start the fade-out
    rampMs = 1800,        // how long the stars take to reach full speed
    starCount = 380,
    minSpeed = 0.05,      // screen widths per second for the nearest stars, at the start
    maxSpeed = 3,         // ...and at full warp
    trailFactor = 0.06,   // streak length = speed * this (in screen widths), so streaks stretch as it ramps up
} = {}) {
    let active = null;

    const ease = (t) => t * t * (3 - 2 * t);
    const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    // direction = the way the traveller is going. 'right' means the stars stream past to the left.
    function start({ direction = 'right' } = {}) {
        if (active) return active.handle; // already running: share the same handle

        // which way the stars actually move across the screen
        const flow = direction === 'left' ? 1 : -1;

        const canvas = document.createElement('canvas');
        Object.assign(canvas.style, {
            position: 'fixed', inset: '0', width: '100%', height: '100%',
            zIndex: '2147483000', background: '#000', opacity: '0',
            pointerEvents: 'all',                       // swallow clicks mid-transition
            transition: `opacity ${fadeInMs}ms ease-in`,
        });
        document.body.appendChild(canvas);
        const ctx = canvas.getContext('2d');

        let w, h;
        function resize() {
            const dpr = window.devicePixelRatio || 1;
            w = window.innerWidth; h = window.innerHeight;
            canvas.width = w * dpr; canvas.height = h * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        resize();
        window.addEventListener('resize', resize);

        // flat stars: x/y in px, l is a depth layer in (0.15, 1]. Nearer layers (bigger l) are
        // faster, longer, brighter and thicker, which is what sells the parallax.
        const stars = Array.from({ length: starCount }, () => ({
            x: Math.random() * w,
            y: Math.random() * h,
            l: 0.15 + Math.random() * 0.85,
        }));

        const t0 = performance.now();
        let last = t0;
        let raf = 0;
        const still = reducedMotion();

        function frame(now) {
            raf = requestAnimationFrame(frame);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;

            const speed = minSpeed + (maxSpeed - minSpeed) * ease(Math.min(1, (now - t0) / rampMs));

            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
            if (still) return; // reduced motion: just a plain black fade

            ctx.lineCap = 'round';
            for (const s of stars) {
                const v = speed * s.l * w;           // px per second
                const len = v * trailFactor;         // streak length in px
                s.x += flow * v * dt;

                // fully off the exit edge (trail included): come back in from the entry edge
                if (flow < 0 && s.x < -len) { s.x = w + Math.random() * w * 0.1; s.y = Math.random() * h; }
                else if (flow > 0 && s.x > w + len) { s.x = -Math.random() * w * 0.1; s.y = Math.random() * h; }

                ctx.strokeStyle = `rgba(200, 225, 255, ${0.15 + s.l * 0.85})`;
                ctx.lineWidth = 0.5 + s.l * 1.8;
                ctx.beginPath();
                ctx.moveTo(s.x - flow * len, s.y); // the trail points back toward where the star came from
                ctx.lineTo(s.x, s.y);
                ctx.stroke();
            }
        }
        raf = requestAnimationFrame(frame);

        // kick off the fade-in on the next frame so the transition actually runs
        canvas.getBoundingClientRect();
        canvas.style.opacity = '1';

        let coveredAt = 0;
        const covered = wait(fadeInMs).then(() => { coveredAt = performance.now(); });

        let finishing = null;
        function finish() {
            if (finishing) return finishing;
            finishing = (async () => {
                await covered;
                const remaining = minWarpMs - (performance.now() - coveredAt);
                if (remaining > 0) await wait(remaining);

                canvas.style.transition = `opacity ${fadeOutMs}ms ease-out`;
                canvas.style.opacity = '0';
                await wait(fadeOutMs);

                cancelAnimationFrame(raf);
                window.removeEventListener('resize', resize);
                canvas.remove();
                active = null;
            })();
            return finishing;
        }

        const handle = Object.freeze({ covered, finish });
        active = { handle };
        return handle;
    }

    return Object.freeze({ start, isActive: () => !!active });
}

// ===================================================================================

const greetingEl = (function HEADER_FOOTER_HANDLER() {
    const SCROLL_TOLERANCE = 0.02;

    const header = document.querySelector('header');
    const footer = document.querySelector('footer');

    // the greeting is plain text inside the h1; it picks up the heading's styling by inheriting it.
    // It starts empty: what it says is filled in on load by an encrypted secret.
    const greeting = document.createElement('span');
    greeting.className = 'fade-target';
    document.querySelector('header h1').appendChild(greeting);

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

    return greeting;
})();

const signpostApi = (function SIGNPOST_HANDLER() {
    const signpost = document.getElementById('signpost');
    const svg = document.querySelector('#signpost svg');
    const poleRect = document.querySelector('#signpost rect');

    // offset/rotated signs can poke outside the viewBox, so don't clip them
    svg.style.overflow = 'visible';

    const POLE_X = 100;
    const POLE_Y = parseFloat(poleRect.getAttribute('y'));
    const POLE_LEFT = parseFloat(poleRect.getAttribute('x'));
    const POLE_RIGHT = POLE_LEFT + parseFloat(poleRect.getAttribute('width'));
    const INITIAL_VISIBLE_Y = POLE_Y + 60;
    const SIGN_START_Y = 30;
    const SIGN_GAP = 4;              // space between stacked signs (stroke is 2, so ~2 units of visible air)
    const LEFT_STAGGER = 14;         // left column starts this far below the right one, once
    const SIGN_WIDTH = 70;
    const SIGN_HEIGHT = 16;
    const SIGN_POINT = 6;

    const BASE_FONT_SIZE = 9;
    const MAX_SHRINK = 1.5;          // font may shrink by up to this much
    const FONT_STEP = 0.125;         // how finely to check for a squish
    const TEXT_AREA_WIDTH = 66;      // usable text width inside a sign (viewBox units)
    const CHAR_WIDTH_EM = 0.6;       // monospace glyph width as a fraction of font size
    const LINE_HEIGHT_RATIO = 1.2;
    const BASELINE_DROP_RATIO = 3 / 11; // same baseline nudge the old "- 3" gave at size 11

    const DEFAULT_POST_LENGTH = 180; // grown length of the post, in viewBox units
    const ON_POST_TOLERANCE = 0.5;   // how close counts as touching the post

    let postLength = DEFAULT_POST_LENGTH;
    let grown = false;

    // one entry per sign, in creation order
    const signs = [];
    const nextY = { right: SIGN_START_Y, left: SIGN_START_Y + LEFT_STAGGER };

    const BOTTOM_PADDING = 20;
    const viewBoxParts = svg.getAttribute('viewBox').split(' ').map(Number);
    const [VB_X, VB_Y, VB_WIDTH] = viewBoxParts;
    const containerWidthPx = signpost.getBoundingClientRect().width || parseFloat(getComputedStyle(signpost).width);

    function grow() {
        if (grown) return;
        grown = true;
        poleRect.classList.add('grown');
        signpost.classList.add('grown');
        applyPostLength();
    }

    window.addEventListener('scroll', grow, { once: true });

    // ---- post length ----

    function applyPostLength() {
        // before the post has grown, CSS owns the height; after, this does
        // (setting it inline still animates through the CSS height transition)
        if (grown) poleRect.style.height = `${postLength}px`;
        resizeSignpost();
    }

    // instant skips the CSS height transition (so the post can follow a cursor)
    // and counts as the post having grown, even if the page hasn't been scrolled yet
    function setPostLength(length, { instant = false } = {}) {
        const n = Number(length);
        if (!Number.isFinite(n) || n < 0) return;
        postLength = n;
        poleRect.style.transition = instant ? 'none' : '';
        if (instant) grow();
        applyPostLength();
    }

    const getPostLength = () => postLength;
    const resetPostLength = () => setPostLength(DEFAULT_POST_LENGTH);

    // ---- the bottom of the post, as a screen-space target ----

    const POST_BOTTOM_ZONE = 10;   // how far up from the post's end counts as "the bottom", in viewBox units
    const POST_BOTTOM_SLACK = 6;   // extra px of forgiveness around that zone

    // true if this screen point is on the bottom end of the post - and not covered
    // by a sign, an overlay, or an opened page
    function isOverPostBottom(clientX, clientY) {
        if (!signpost.classList.contains('visible')) return false;
        if (document.getElementById('page-content').classList.contains('hidden')) return false;

        const r = poleRect.getBoundingClientRect();
        const pxPerUnit = r.width / (POLE_RIGHT - POLE_LEFT);
        const inX = clientX >= r.left - POST_BOTTOM_SLACK && clientX <= r.right + POST_BOTTOM_SLACK;
        const inY = clientY >= r.bottom - POST_BOTTOM_ZONE * pxPerUnit && clientY <= r.bottom + POST_BOTTOM_SLACK;
        if (!inX || !inY) return false;

        const hit = document.elementFromPoint(clientX, clientY);
        return !!hit && signpost.contains(hit) && !hit.closest('.signpost-sign');
    }

    // ---- sizing ----

    function resizeSignpost() {
        const poleBottom = POLE_Y + postLength;
        let tallestBottom = Math.max(nextY.right, nextY.left, poleBottom);

        // offset/rotated signs can hang below everything else
        for (const s of signs) {
            for (const [, py] of transformedPoints(s)) tallestBottom = Math.max(tallestBottom, py);
        }

        const newViewBoxHeight = tallestBottom + BOTTOM_PADDING;

        svg.setAttribute('viewBox', `${VB_X} ${VB_Y} ${VB_WIDTH} ${newViewBoxHeight}`);

        const scale = containerWidthPx / VB_WIDTH;
        signpost.style.height = `${newViewBoxHeight * scale}px`;
    }

    resizeSignpost();

    // ---- text fitting ----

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

    // Tries the base font size first, then every FONT_STEP smaller down to
    // BASE_FONT_SIZE - MAX_SHRINK. Returns the largest font size that reaches
    // the fewest lines, so text only shrinks when shrinking actually saves a line.
    function fitText(text) {
        let best = null;
        const steps = Math.round(MAX_SHRINK / FONT_STEP);

        for (let i = 0; i <= steps; i++) {
            const fontSize = BASE_FONT_SIZE - i * FONT_STEP;
            // the 1e-6 guards against float error, e.g. 66 / (0.6 * 11) coming out as 9.999999999999998
            const maxChars = Math.floor(TEXT_AREA_WIDTH / (CHAR_WIDTH_EM * fontSize) + 1e-6);
            const lines = wrapText(text, maxChars);

            // strictly fewer lines only, so the first (largest) size wins ties
            if (!best || lines.length < best.lines.length) best = { fontSize, lines };
        }
        return best;
    }

    // ---- sign shapes (arrays of [x, y]) ----

    function signPointsRight(poleX, y, height) {
        const x0 = poleX;
        const x1 = poleX + SIGN_WIDTH;
        const xTip = x1 + SIGN_POINT;
        const yMid = y + height / 2;
        return [[x0, y], [x1, y], [xTip, yMid], [x1, y + height], [x0, y + height]];
    }

    function signPointsLeft(poleX, y, height) {
        const x0 = poleX;
        const x1 = poleX - SIGN_WIDTH;
        const xTip = x1 - SIGN_POINT;
        const yMid = y + height / 2;
        return [[x0, y], [x1, y], [xTip, yMid], [x1, y + height], [x0, y + height]];
    }

    // ---- adding signs ----

    function addSign(text) {
        const side = signs.length % 2 === 0 ? 'right' : 'left';

        const { fontSize, lines } = fitText(text);
        const lineHeight = fontSize * LINE_HEIGHT_RATIO;
        const signHeight = Math.max(SIGN_HEIGHT, lines.length * lineHeight + 6);

        const y = nextY[side];
        nextY[side] = y + signHeight + SIGN_GAP;

        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.classList.add('signpost-sign');
        g.dataset.side = side;
        g.style.cursor = 'pointer';

        const attachX = side === 'right' ? POLE_X : POLE_X - 10;
        const points = side === 'right'
            ? signPointsRight(attachX, y, signHeight)
            : signPointsLeft(attachX, y, signHeight);

        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', points.map(p => p.join(',')).join(' '));
        polygon.setAttribute('fill', 'rgba(0,0,0,0)');
        polygon.setAttribute('stroke', 'var(--brdr-shadow)');
        polygon.setAttribute('stroke-width', '2');
        polygon.setAttribute('stroke-linejoin', 'round');

        const textX = side === 'right' ? POLE_X + 4 : POLE_X - 14;
        const textAnchor = side === 'right' ? 'start' : 'end';

        const blockHeight = lines.length * lineHeight;
        const firstLineY = y + (signHeight - blockHeight) / 2 + lineHeight - fontSize * BASELINE_DROP_RATIO;

        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.setAttribute('x', textX);
        label.setAttribute('y', firstLineY);
        label.setAttribute('text-anchor', textAnchor);
        label.setAttribute('fill', 'var(--txt-normal)');
        label.setAttribute('font-size', String(fontSize));

        lines.forEach((line, i) => {
            const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
            tspan.setAttribute('x', textX);
            tspan.setAttribute('dy', i === 0 ? '0' : String(lineHeight));
            tspan.textContent = line;
            label.appendChild(tspan);
        });

        g.appendChild(polygon);
        g.appendChild(label);
        svg.appendChild(g);

        const sign = {
            g, side, y, height: signHeight, points,
            pivot: [attachX, y + signHeight / 2], // where the sign meets the post; rotation swings about this
            dx: 0, dy: 0, rotation: 0,
        };
        signs.push(sign);
        updateHiddenState(sign);
        resizeSignpost();
        return g;
    }

    // ---- per-sign offset / rotation ----

    // a sign can be given as the element addSign returned, or its creation index
    function getSign(ref) {
        const s = typeof ref === 'number' ? signs[ref] : signs.find(x => x.g === ref);
        if (!s) throw new Error('signpost: no such sign');
        return s;
    }

    // signs that start below the post's initial (un-grown) end stay faded out until it grows
    function updateHiddenState(s) {
        s.g.classList.toggle('sign-hidden', s.y + s.height + s.dy > INITIAL_VISIBLE_Y);
    }

    function applySignTransform(s) {
        const parts = [];
        if (s.dx || s.dy) parts.push(`translate(${s.dx} ${s.dy})`);
        if (s.rotation) parts.push(`rotate(${s.rotation} ${s.pivot[0]} ${s.pivot[1]})`);
        if (parts.length) s.g.setAttribute('transform', parts.join(' '));
        else s.g.removeAttribute('transform');

        updateHiddenState(s);
        resizeSignpost();
    }

    // absolute offset from the sign's resting spot, in viewBox units (+x right, +y down)
    function setSignOffset(ref, dx = 0, dy = 0) {
        const s = getSign(ref);
        s.dx = Number(dx) || 0;
        s.dy = Number(dy) || 0;
        applySignTransform(s);
    }

    // absolute rotation in degrees (+ is clockwise), swinging about where the sign meets the post
    function setSignRotation(ref, degrees = 0) {
        const s = getSign(ref);
        s.rotation = Number(degrees) || 0;
        applySignTransform(s);
    }

    function resetSign(ref) {
        const s = getSign(ref);
        s.dx = s.dy = s.rotation = 0;
        applySignTransform(s);
    }

    // the sign's outline in svg coordinates after offset + rotation
    function transformedPoints(s) {
        const rad = s.rotation * Math.PI / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const [px, py] = s.pivot;
        return s.points.map(([x, y]) => [
            px + (x - px) * cos - (y - py) * sin + s.dx,
            py + (x - px) * sin + (y - py) * cos + s.dy,
        ]);
    }

    // ---- is a sign on the post? ----

    // separating-axis test: both shapes are convex, so they overlap unless some axis separates them
    function polygonTouchesRect(poly, r, tol) {
        const rectPts = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
        const axes = [[1, 0], [0, 1]];
        for (let i = 0; i < poly.length; i++) {
            const [ax, ay] = poly[i];
            const [bx, by] = poly[(i + 1) % poly.length];
            const len = Math.hypot(bx - ax, by - ay);
            if (len > 0) axes.push([-(by - ay) / len, (bx - ax) / len]);
        }

        const range = (pts, [nx, ny]) => {
            const v = pts.map(([x, y]) => x * nx + y * ny);
            return [Math.min(...v), Math.max(...v)];
        };

        return axes.every(axis => {
            const [aMin, aMax] = range(poly, axis);
            const [bMin, bMax] = range(rectPts, axis);
            return aMax >= bMin - tol && bMax >= aMin - tol;
        });
    }

    // true if the sign touches or overlaps the post. Uses the post's full length
    // (even before it has grown) and the sign's offset + rotation.
    function isOnPost(ref) {
        const s = getSign(ref);
        const post = { x0: POLE_LEFT, y0: POLE_Y, x1: POLE_RIGHT, y1: POLE_Y + postLength };
        return polygonTouchesRect(transformedPoints(s), post, ON_POST_TOLERANCE);
    }

    // ---- pages ----

    const PAGES_DIR = 'pages';

    function pageNameToLabel(fileName) {
        return fileName
            .replace(/\.html$/i, '')
            .replace(/__|_/g, m => (m === '__' ? '_' : ' '));
    }

    const FADE_MS = 500;             // the quick fade, still used when restoring after a reload
    const pageContent = document.getElementById('page-content');
    const wait = ms => new Promise(r => setTimeout(r, ms));

    const warp = createWarpTransition();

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

    const frameLoadListeners = new Set(); // called with each opened page's window

    // Where the visitor is, kept across reloads: the open page, the expanded card on it (the
    // title of a .panel.full), and how far page and card are scrolled.
    const NAV_KEY = 'siteNav';
    let nav = (() => {
        try {
            const v = JSON.parse(localStorage.getItem(NAV_KEY));
            return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
        } catch (e) { return {}; }
    })();
    function saveNav(patch) {
        nav = { ...nav, ...patch };
        try { localStorage.setItem(NAV_KEY, JSON.stringify(nav)); } catch (e) { /* storage blocked */ }
    }
    let pendingRestore = null; // { card, pageScroll, cardScroll } for the page being reopened after a reload

    let frameOpen = false;
    let currentPage = '';   // file name of the opened page, e.g. 'BlackOverlayApp.html'
    let lastOpenedPage = ''; // the most recent one, even after it's closed
    let pageNames = [];     // every stop on the signpost, as file names
    const pageSides = new Map(); // file name -> which way its sign points: 'left' | 'right'

    // restore: reopening the page a reload interrupted. That is not a new visit, so it
    //          announces nothing, keeps the saved card / scroll, and skips the warp.
    // swap:    replacing the page that's already open (used by goToPage), under one warp.
    async function openPage(url, label = '', name = '', { restore = false, swap = false } = {}) {
        if (frameOpen && !swap) return;
        frameOpen = true;
        currentPage = name;
        if (!restore) {
            lastOpenedPage = name;
            saveNav({ page: name, card: '', pageScroll: 0, cardScroll: 0 });
        }
        barTitle.textContent = label;

        // travel the way the sign points
        const t = restore ? null : warp.start({ direction: pageSides.get(name) === 'left' ? 'left' : 'right' });
        try {
            if (t) await t.covered; // fully black: everything below happens out of sight

            if (swap) {
                frame.classList.remove('visible');
                bar.classList.remove('visible');
            }
            pageContent.classList.add('hidden');
            if (!t) await wait(FADE_MS);

            await new Promise(resolve => {
                frame.addEventListener('load', resolve, { once: true });
                frame.src = url;
            });

            frame.classList.add('visible');
            bar.classList.add('visible');
            document.documentElement.classList.add('page-open');
            // a reload keeps the history entry's state, so a restored page doesn't need a second entry
            if (!(restore && history.state && history.state.page)) history.pushState({ page: url }, '');
        } finally {
            if (t) await t.finish(); // always release the overlay, even if loading threw
        }

        if (!restore) window.dispatchEvent(new CustomEvent('signpost:open', { detail: { name, label, side: pageSides.get(name) || '' } }));
    }

    // animate: false falls back to the quick fade. popstate passes an Event here, which has
    // no `animate` property, so the default (true) applies.
    async function closePage({ animate = true } = {}) {
        if (!frameOpen) return;
        // heading back, so go the opposite way to the sign that was followed out
        const back = pageSides.get(currentPage) === 'left' ? 'right' : 'left';
        frameOpen = false;
        currentPage = '';
        saveNav({ page: '', card: '', pageScroll: 0, cardScroll: 0 });

        const t = animate ? warp.start({ direction: back }) : null;
        try {
            if (t) await t.covered;

            frame.classList.remove('visible');
            bar.classList.remove('visible');
            if (!t) await wait(FADE_MS);
            frame.src = 'about:blank';
            document.documentElement.classList.remove('page-open');
            pageContent.classList.remove('hidden');
        } finally {
            if (t) await t.finish();
        }
    }

    window.addEventListener('popstate', closePage);

    backBtn.addEventListener('click', () => {
        if (history.state && history.state.page) history.back();
        else closePage();
    });

    // Saves which card is expanded and the scroll position, and puts them back after a reload.
    function watchFrame(win) {
        const doc = win.document;
        const current = () => frameOpen && frame.contentDocument === doc;
        const titleOf = (p) => (p ? (p.dataset.title || '') : '');
        let applying = false; // true while a restore is under way, so it isn't saved over

        new win.MutationObserver(() => {
            if (applying || !current()) return;
            const card = titleOf(doc.querySelector('.panel.full'));
            if (card !== (nav.card || '')) saveNav({ card, cardScroll: 0 });
        }).observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['class'] });

        let timer = 0;
        doc.addEventListener('scroll', () => {
            if (applying) return;
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (!current()) return;
                const full = doc.querySelector('.panel.full');
                const body = full && full.querySelector('.panel-body');
                saveNav({
                    pageScroll: Math.round((doc.scrollingElement || doc.documentElement).scrollTop),
                    cardScroll: body ? Math.round(body.scrollTop) : 0,
                });
            }, 200);
        }, true); // capture: element scrolls (a card's body) don't bubble

        if (!pendingRestore) return;
        const r = pendingRestore;
        pendingRestore = null;
        applying = true;

        if (r.card) {
            const panel = [...doc.querySelectorAll('.panel')].find(p => titleOf(p) === r.card);
            const button = panel && panel.querySelector('.fs-btn');
            if (button) button.click();
        }

        // content (notes, repo trees) arrives after the page loads, so keep trying for a few seconds
        let tries = 0;
        const settle = () => {
            if (!current()) { applying = false; return; }
            const page = doc.scrollingElement || doc.documentElement;
            const full = doc.querySelector('.panel.full');
            const body = full && full.querySelector('.panel-body');
            if (r.pageScroll) page.scrollTop = r.pageScroll;
            if (body && r.cardScroll) body.scrollTop = r.cardScroll;
            const pageOk = !r.pageScroll || Math.abs(page.scrollTop - r.pageScroll) <= 2;
            const cardOk = !r.cardScroll || (body && Math.abs(body.scrollTop - r.cardScroll) <= 2);
            if ((pageOk && cardOk) || ++tries > 25) { applying = false; return; }
            setTimeout(settle, 160);
        };
        settle();
    }

    frame.addEventListener('load', () => {
        if (!frameOpen) return;
        try {
            const win = frame.contentWindow;
            if (!win.location.pathname.includes(`/${PAGES_DIR}/`)) {
                history.back();
                return;
            }

            // forward keys typed inside the iframe so the main page still sees them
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

            // same for mouse buttons and the wheel. Positions inside the frame don't line up
            // with the page's zones, so only the button / direction is passed along.
            for (const type of ['mousedown', 'mouseup']) {
                win.addEventListener(type, (e) => {
                    window.dispatchEvent(new MouseEvent(type, { button: e.button, bubbles: true }));
                }, true);
            }
            win.addEventListener('wheel', (e) => {
                window.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, bubbles: true }));
            }, { passive: true });

            // announce links clicked inside the page (middle-click too, which opens a new tab).
            // Delegated, so links the page builds later are caught as well.
            const announceLink = (e) => {
                const a = e.target.closest && e.target.closest('a[href]');
                if (a) window.dispatchEvent(new CustomEvent('page:link', { detail: { page: currentPage, href: a.href } }));
            };
            win.document.addEventListener('click', announceLink, true);
            win.document.addEventListener('auxclick', announceLink, true);

            frameLoadListeners.forEach(fn => fn(win));
            watchFrame(win);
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
            pageNames = fileNames.slice();

            fileNames.forEach(name => {
                const sign = addSign(pageNameToLabel(name));
                pageSides.set(name, sign.dataset.side);
                sign.addEventListener('click', () => {
                    openPage(`${PAGES_DIR}/${encodeURIComponent(name)}`, pageNameToLabel(name), name);
                });
            });

            if (nav.page && fileNames.includes(nav.page)) {
                pendingRestore = {
                    card: String(nav.card || ''),
                    pageScroll: Number(nav.pageScroll) || 0,
                    cardScroll: Number(nav.cardScroll) || 0,
                };
                openPage(`${PAGES_DIR}/${encodeURIComponent(nav.page)}`, pageNameToLabel(nav.page), nav.page, { restore: true });
            }
        } catch (e) {
            console.warn('loadPageSigns: could not load pages', e);
        }
    }

    loadPageSigns();

    // ---- navigation (used by the dev console's go commands) ----

    // back to the landing page, the same way the Back button does it
    function goLanding() {
        if (!frameOpen) return false;
        backBtn.click();
        return true;
    }

    // opens a stop by file name. If another one is open it's swapped under a single warp,
    // rather than warping out to the landing page and back in.
    async function goToPage(name) {
        if (!pageNames.includes(name)) return false;
        if (frameOpen && currentPage === name) return true;
        await openPage(`${PAGES_DIR}/${encodeURIComponent(name)}`, pageNameToLabel(name), name, { swap: frameOpen });
        return true;
    }

    // where the visitor is right now, and putting them back there (what dev undo uses)
    function getNavState() {
        let card = '';
        try {
            const p = frameOpen && frame.contentDocument.querySelector('.panel.full');
            card = p ? (p.dataset.title || '') : '';
        } catch (e) { /* page not reachable */ }
        return { page: frameOpen ? currentPage : '', card };
    }

    function setExpandedCard(title) {
        try {
            const panels = [...frame.contentDocument.querySelectorAll('.panel')];
            const wanted = (p) => !!title && (p.dataset.title || '') === title;
            for (const p of panels) if (!wanted(p) && p.classList.contains('full')) p.querySelector('.fs-btn').click();
            for (const p of panels) if (wanted(p) && !p.classList.contains('full')) p.querySelector('.fs-btn').click();
        } catch (e) { /* page not reachable */ }
    }

    async function setNavState({ page = '', card = '' } = {}) {
        if (!page) { goLanding(); return; }
        await goToPage(page);
        setExpandedCard(card);
    }

    return Object.freeze({
        addSign,
        setSignOffset,
        setSignRotation,
        resetSign,
        isOnPost,
        setPostLength,
        getPostLength,
        resetPostLength,
        isOverPostBottom,
        getPageNames: () => pageNames.slice(),
        getPages: () => pageNames.map(name => ({ name, label: pageNameToLabel(name), side: pageSides.get(name) || '' })),
        getCurrentPage: () => (frameOpen ? currentPage : ''),
        getFrameWindow: () => (frameOpen ? frame.contentWindow : null),
        onFrameLoad: (fn) => { frameLoadListeners.add(fn); },
        goLanding,
        goToPage,
        getNavState,
        setNavState,
        getLastOpenedPage: () => lastOpenedPage,
    });
})();

(function INTRO_SEQUENCER() {
    const STEP_DELAY = 500;
    const WORD_DELAY = 150;

    const welcomeH1 = document.querySelector('header h1');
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

        reveal(greetingEl);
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

const scroll = (function SCROLL_HANDLER() {
    const REVERSE_KEY = 'reverseScroll';
    let reversed = (() => {
        try { return localStorage.getItem(REVERSE_KEY) === '1'; } catch (e) { return false; }
    })();

    const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

    // what a scroll command moves: an expanded card's body, else the opened page, else the landing page
    function target() {
        try {
            const win = signpostApi.getFrameWindow();
            if (win) {
                return win.document.querySelector('.panel.full .panel-body') || win.document.scrollingElement || win.document.documentElement;
            }
        } catch (e) { /* page not reachable: fall through */ }
        return document.scrollingElement || document.documentElement;
    }

    // rem > 0 goes down the screen. Returns how far it actually went, in rem, down positive
    // (0 = already at the end).
    function byScreen(rem) {
        const el = target();
        if (!el) return 0; // the page isn't ready yet
        const max = el.scrollHeight - el.clientHeight;
        const next = Math.min(max, Math.max(0, el.scrollTop + rem * remPx()));
        const moved = next - el.scrollTop;
        el.scrollTop = next;
        return moved / remPx();
    }

    // the go scroll direction: rem > 0 goes down, unless scrolling is reversed
    const by = (rem) => byScreen(reversed ? -rem : rem);

    // ---- reversed manual scrolling (wheel / trackpad) ----

    function scrollsIn(el, dx, dy) {
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        const y = /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight
            && (dy < 0 ? el.scrollTop > 0 : el.scrollTop < el.scrollHeight - el.clientHeight - 1);
        const x = /(auto|scroll|overlay)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth
            && (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
        return (dy !== 0 && y) || (dx !== 0 && x);
    }

    function onWheel(e) {
        if (!reversed || !e.isTrusted || e.ctrlKey) return; // ctrl + wheel is zoom
        const doc = e.target.ownerDocument;
        if (doc === document && document.documentElement.classList.contains('page-open')) return;

        const view = doc.defaultView;
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.innerHeight : 1;
        const dx = -e.deltaX * unit;
        const dy = -e.deltaY * unit;
        e.preventDefault();

        // the nearest scrollable thing under the cursor that can still go that way, else the page
        let el = e.target;
        while (el && el.nodeType === 1 && el !== doc.body && el !== doc.documentElement) {
            if (scrollsIn(el, dx, dy)) { el.scrollLeft += dx; el.scrollTop += dy; return; }
            el = el.parentElement;
        }
        const page = doc.scrollingElement || doc.documentElement;
        page.scrollLeft += dx;
        page.scrollTop += dy;
    }

    window.addEventListener('wheel', onWheel, { passive: false });
    signpostApi.onFrameLoad((win) => win.addEventListener('wheel', onWheel, { passive: false }));

    return Object.freeze({
        by,
        byScreen,
        setReversed: (on) => {
            reversed = !!on;
            try { localStorage.setItem(REVERSE_KEY, reversed ? '1' : '0'); } catch (e) { /* storage blocked */ }
        },
        isReversed: () => reversed,
    });
})();

const cards = (function CARD_SYSTEM() {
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

    const normTitle = (t) => String(t).trim().toLowerCase();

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

    // duration: ms on screen (default CARD_LIFETIME), any negative value = stays until removed.
    // capped: false = never counted toward (or bumped by) MAX_VISIBLE_CARDS.
    function showCard({ title, description = '', colors = {}, duration = CARD_LIFETIME, capped = true } = {}) {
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

        const cardEntry = { el, title: normTitle(title), capped, despawning: false, timer: null };
        stack.push(cardEntry);

        const activeCards = stack.filter(c => !c.despawning && c.capped);
        let overflow = activeCards.length - MAX_VISIBLE_CARDS;
        for (let i = 0; overflow > 0 && i < activeCards.length; i++) {
            if (activeCards[i].despawning) continue;
            despawnCard(activeCards[i]);
            overflow--;
        }

        if (duration >= 0) cardEntry.timer = setTimeout(() => despawnCard(cardEntry), duration);

        requestAnimationFrame(() => {
            el.classList.add('visible');
            repositionStack();
        });

        return cardEntry;
    }

    // returns how many cards were taken down
    function removeCards(title) {
        const wanted = normTitle(title);
        const hits = stack.filter(c => !c.despawning && c.title === wanted);
        hits.forEach(despawnCard);
        return hits.length;
    }

    function clearCards() {
        const hits = stack.filter(c => !c.despawning);
        hits.forEach(despawnCard);
        return hits.length;
    }

    return { show: showCard, remove: removeCards, clear: clearCards };
})();

const showCard = cards.show;
const achievements = createAchievements({ showCard });
document.addEventListener('DOMContentLoaded', () => achievements.unlock('Newcomer'));

const data = (function DYNAMIC_LOADER() {
    const enc = new TextEncoder();
    const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

    // the only things loaded modules can touch
    // `code` is read straight from the entries, so it needs no upkeep in here.
    const code = BLOBS.reduce((n, e) => n + (e.code | 0), 0);
    const api = Object.freeze({ achievements, cards, scroll, signpost: signpostApi, code });

    const MAX_LEN = Math.max(0, ...BLOBS.map(e => e.len));
    const history = []; // the most recent input tokens, oldest first
    const handlers = new Map();

    async function load(entry, seq) {
        const mat = await crypto.subtle.importKey('raw', enc.encode(seq), 'PBKDF2', false, ['deriveKey']);
        const key = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: unb64(entry.salt), iterations: 200000, hash: 'SHA-256' },
            mat, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(entry.iv) }, key, unb64(entry.data));
        return new Function('api', new TextDecoder().decode(plain))(api);
    }

    // Entries that share a `group` are one module sealed under several triggers: whichever fires
    // first decrypts it, and the others just reuse that copy. A `quiet` entry only decrypts the
    // module; it doesn't run it (so it can load a secret in the background).
    async function check(entry, i, snapshot) {
        if (snapshot.length < entry.len) return;
        const seq = snapshot.slice(-entry.len).join(',');

        const digest = await crypto.subtle.digest('SHA-256', enc.encode(seq));
        if (toHex(digest).slice(0, 4) !== entry.tag) return;

        const id = entry.group ?? i;
        try {
            if (!handlers.has(id)) handlers.set(id, load(entry, seq));
            const run = await handlers.get(id);
            if (!entry.quiet) run();
        } catch {
            handlers.delete(id);
        }
    }

    // Every input is a string token; entries match on a run of the latest tokens joined
    // with ','. INPUT_TOKENS below turns events into tokens.
    // replacePrefix: if the newest token starts with it, that token is swapped out
    // instead of a new one being added (used so a long hover is one entry, not many).
    function push(token, { replacePrefix = null } = {}) {
        if (replacePrefix && history.length && history[history.length - 1].startsWith(replacePrefix)) history.pop();
        history.push(token);
        if (history.length > MAX_LEN) history.shift();
        const snapshot = history.slice();
        BLOBS.forEach((entry, i) => check(entry, i, snapshot));
    }

    const last = () => history[history.length - 1];

    return Object.freeze({ push, last });
})();

// once per load: the page is ready, then did the saved achievements still match their stamp
document.addEventListener('DOMContentLoaded', () => {
    data.push('page:load');
    data.push(achievements.intact ? 'state:0' : 'state:1');
    // one token per achievement already earned, so a secret can wake up because of one
    for (const a of achievements.getEarnedRaw()) data.push(`have:${a.name}`);
});

(function INPUT_TOKENS() {
    // Token vocabulary - what the loader's entries are matched against:
    //   keyboard  'ArrowUp', 'b', ' ' ...         e.key (single characters lowercased)
    //   mouse     'mouse:<button>:<down|up>'      button = left | middle | right | back | forward
    //   wheel     'wheel:<up|down|left|right>'    one token per scroll gesture, not per tick
    //   hover     'hover:<zone>:<N>s'             N whole seconds spent continuously on the zone
    //             (not for zones listed in NO_HOVER)
    //   page      'page:load'                     once per load, as soon as the page is ready
    //   page      'page:open'                     a stop on the signpost was opened
    //   link      'link:<page>:<host>'            a link to another site was clicked inside a page
    //             (<page> = its file name, lowercased, letters and digits only; <host> without 'www.')
    //   inspector 'inspector:open'                the browser's web inspector was probably opened
    //   state     'state:0' | 'state:1'           once per load, from the stored-data check
    //   have      'have:<achievement name>'       once per load for each achievement already earned
    // Mouse and wheel tokens get '@<zone>' on the end when they happen on a named zone
    // (e.g. 'mouse:left:down@post-bottom'); anywhere else they stay bare.

    // named screen regions. Add one here, then use its name in a token. First match wins,
    // so list more specific zones first.
    const ZONES = {
        'post-bottom': (x, y) => signpostApi.isOverPostBottom(x, y),
        // the greeting word in the header (not while the header is scrolled away)
        'greeting': (x, y) => {
            if (document.querySelector('header').classList.contains('header-hidden')) return false;
            const r = greetingEl.getBoundingClientRect();
            return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        },
    };

    function zoneAt(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        for (const [name, test] of Object.entries(ZONES)) if (test(x, y)) return name;
        return null;
    }

    // zones that only mouse / wheel tokens use. A resting pointer there must not keep dropping
    // 'hover:...' tokens into the history, or they'd land between the clicks of a sequence.
    const NO_HOVER = new Set(['greeting']);

    function hoverZoneAt(x, y) {
        const zone = zoneAt(x, y);
        return zone && !NO_HOVER.has(zone) ? zone : null;
    }

    function atZone(token, x, y) {
        const zone = zoneAt(x, y);
        return zone ? `${token}@${zone}` : token;
    }

    // ---- keyboard ----

    window.addEventListener('keydown', (e) => {
        data.push(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });

    // ---- mouse buttons ----

    const BUTTON_NAMES = ['left', 'middle', 'right', 'back', 'forward']; // MouseEvent.button 0-4

    for (const [type, action] of [['mousedown', 'down'], ['mouseup', 'up']]) {
        window.addEventListener(type, (e) => {
            const button = BUTTON_NAMES[e.button];
            if (button) data.push(atZone(`mouse:${button}:${action}`, e.clientX, e.clientY));
        }, true);
    }

    // ---- wheel ----

    const WHEEL_GESTURE_GAP = 200; // ms of stillness that ends one scroll gesture
    let lastWheelTime = 0;

    window.addEventListener('wheel', (e) => {
        if (!e.deltaX && !e.deltaY) return;
        const dir = Math.abs(e.deltaX) > Math.abs(e.deltaY)
            ? (e.deltaX < 0 ? 'left' : 'right')
            : (e.deltaY < 0 ? 'up' : 'down');
        const token = atZone(`wheel:${dir}`, e.clientX, e.clientY);

        const now = performance.now();
        const continuing = data.last() === token && now - lastWheelTime < WHEEL_GESTURE_GAP;
        lastWheelTime = now;
        if (!continuing) data.push(token);
    }, { passive: true });

    // ---- hover ----

    const HOVER_MAX_SECONDS = 10;
    const HOVER_POLL_MS = 100;

    let pointerX = NaN;
    let pointerY = NaN;
    let hover = null; // { zone, since, seconds, timer } while the pointer sits on a zone

    function stopHover() {
        if (!hover) return;
        clearInterval(hover.timer);
        hover = null;
    }

    function pollHover() {
        // re-check every tick: the page can scroll out from under a still pointer
        if (hoverZoneAt(pointerX, pointerY) !== hover.zone) return stopHover();

        const seconds = Math.min(HOVER_MAX_SECONDS, Math.floor((performance.now() - hover.since) / 1000));
        while (hover.seconds < seconds) {
            hover.seconds++;
            data.push(`hover:${hover.zone}:${hover.seconds}s`, { replacePrefix: `hover:${hover.zone}:` });
        }
        // at the cap, stop counting but keep `hover` so moving inside the zone doesn't restart it
        if (hover.seconds >= HOVER_MAX_SECONDS) clearInterval(hover.timer);
    }

    window.addEventListener('pointermove', (e) => {
        pointerX = e.clientX;
        pointerY = e.clientY;

        const zone = hoverZoneAt(pointerX, pointerY);
        if (hover && hover.zone === zone) return; // still on it - keep counting
        stopHover();
        if (!zone) return;

        hover = { zone, since: performance.now(), seconds: 0, timer: null };
        hover.timer = setInterval(pollHover, HOVER_POLL_MS);
    });

    document.documentElement.addEventListener('mouseleave', stopHover);
    window.addEventListener('blur', stopHover);

    // ---- pages ----

    window.addEventListener('signpost:open', () => data.push('page:open'));

    window.addEventListener('page:link', (e) => {
        let url;
        try { url = new URL(e.detail.href); } catch (err) { return; }
        if (!url.hostname || url.origin === window.location.origin) return; // mailto:, #anchors, own pages

        const page = e.detail.page.replace(/\.html$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (page) data.push(`link:${page}:${url.hostname.replace(/^www\./, '')}`);
    });

    // ---- web inspector ----
    // Two signals: the shortcuts (F12, Ctrl/Cmd+Shift+I/J/C/K, Cmd+Alt+I/J/C), and a docked
    // inspector shrinking the viewport while the window itself stays put. A separate-window
    // inspector opened from a menu can't be seen from here.

    const INSPECTOR_TOKEN = 'inspector:open';
    const INSPECTOR_CODES = new Set(['KeyI', 'KeyJ', 'KeyC', 'KeyK']); // e.code, since Option rewrites e.key on a Mac

    window.addEventListener('keydown', (e) => {
        const chord = (e.ctrlKey && e.shiftKey) || (e.metaKey && (e.shiftKey || e.altKey));
        if (e.key === 'F12' || (chord && INSPECTOR_CODES.has(e.code))) data.push(INSPECTOR_TOKEN);
    });

    const DOCK_WIDTH_GROWTH = 250;
    const DOCK_HEIGHT_GROWTH = 220;

    const chromeSize = () => ({
        w: window.outerWidth - window.innerWidth,   // browser chrome + anything docked beside the page
        h: window.outerHeight - window.innerHeight, // toolbar + anything docked below it
        dpr: window.devicePixelRatio,
    });
    const baseline = chromeSize();
    let dockedOpen = false;

    window.addEventListener('resize', () => {
        const now = chromeSize();
        // zoom changes the ratio and moves innerWidth without any inspector being involved
        if (now.dpr !== baseline.dpr) {
            Object.assign(baseline, now);
            dockedOpen = false;
            return;
        }

        const open = now.w - baseline.w > DOCK_WIDTH_GROWTH || now.h - baseline.h > DOCK_HEIGHT_GROWTH;
        if (open && !dockedOpen) data.push(INSPECTOR_TOKEN); // once per opening, not on every resize while it's up
        dockedOpen = open;

        // the closed-inspector gap is the smallest one seen
        baseline.w = Math.min(baseline.w, now.w);
        baseline.h = Math.min(baseline.h, now.h);
    });
})();