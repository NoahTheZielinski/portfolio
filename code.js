(function () {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    canvas.style.touchAction = 'none';

    // ---------------------------------------------------------------
    // (0) config
    // ---------------------------------------------------------------
    const IMAGE_SRC = 'assets/Milky_Way_Galaxy.jpg'; // put it next to index.html
    const BASE = 2048;       // LOD 0 is the image resampled to BASE x BASE (assumed square)
    const TILE = 256;        // pixels per tile side, at every LOD
    const MAX_LOD = 17;      // LOD L = 2^L screen px per base px; 17 is ~3e5x the fit-to-screen zoom
    const MAX_TILES = 900;   // memory safety. Evicted tiles regenerate identically.
    const EVICT_AT = 0.75;   // stale tiles are trimmed as soon as the cache passes this share of MAX_TILES ...
    const EVICT_TO = 0.5;    // ... down to this share, so lookahead prefetch (which needs headroom) is never starved by a cache of stale tiles
    const EVICT_IDLE = 8;    // frames a tile must have gone unused AND outside the wanted ranges before it can be evicted
    const MARGIN = 1;        // extra tiles generated around the view
    const FADE_MS = 250;     // a new tile fades in over whatever was there (at rest)
    const FADE_FLY_MS = 90;  // ... and this fast while the camera is moving: motion hides the pop, and detail lands sooner
    const ZOOM_TAU = 110;    // ms; zoom smoothing (~0.8 s for the full 17 octaves)
    const GALAXY_LY = 100000; // assumed width of the image in light years (only used for the readout)
    const WORKERS = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    const INFLIGHT = 2;      // jobs queued per worker; 2 keeps a worker busy while the main thread handles its result

    // navigation feel
    const CROSS_SECONDS = 10;   // flying (WASD / arrows) crosses the whole galaxy in this long, at any zoom
    const BOOST = 3;            // Shift multiplies flight speed
    const ZOOM_KEY_OCT = 14;    // octaves per second while Q/E (or +/-) is held
    const WHEEL_GAIN = 0.003;
    const LOOKAHEAD = 1.5;      // s; tiles are generated for where the camera will be this far ahead, from held-key intent (not lagging measured speed)
    const MAX_AHEAD = 1.7;      // screens; ... but never further than this, however fast the flight (the cache is finite: tiles that arrive long before they are used get evicted)
    const LOOKAHEAD_WARP = 0.35; // s; same, for Shift-warp and drags, from measured speed (a long look at warp speed would sweep enormous areas)
    const CLARITY_FIRST = true; // flight is governed to what the tile workers can sustain, so the view is never stretched/soft. false = old behaviour
    const CLARITY_LOAD = 0.8;   // share of measured worker capacity the governor lets flight use (lower = more margin, slower flight)
    const MAX_TILE_RATE = 500;  // tiles/s the main thread is asked to take in (bitmap upload + draw) while flying; workers alone could make more
    const MIN_FLY_PX = 40;      // screen px/s; the governor never slows flight below this
    const FLING_TAU = 0.35;     // s; how long a released drag keeps gliding
    const PREFETCH_FRAC = 0.6;  // zoom-column prefetch covers this fraction of the view, at every deeper LOD

    // ---------------------------------------------------------------
    // (1) base image -> workers
    // ---------------------------------------------------------------
    let baseCanvas = null;
    const workers = [];

    function say(text) {
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.fillText(text, 20, 40);
    }

    function startWorkers(data) {
        for (let i = 0; i < WORKERS; i++) {
            const w = new Worker('worker.js');
            w.inflight = 0;
            w.onmessage = e => onTile(w, e.data);
            w.onerror = ev => say('Worker error: ' + ev.message + ' (serve over http, worker.js next to index.html)');
            w.postMessage({ type: 'init', base: BASE, tile: TILE, maxLod: MAX_LOD, data });
            workers.push(w);
        }
    }

    const img = new Image();
    img.onload = () => {
        baseCanvas = document.createElement('canvas');
        baseCanvas.width = baseCanvas.height = BASE;
        const b = baseCanvas.getContext('2d');
        b.imageSmoothingQuality = 'high';
        b.drawImage(img, 0, 0, BASE, BASE);
        let data;
        try {
            data = b.getImageData(0, 0, BASE, BASE).data;
        } catch (e) {
            say('Canvas is tainted. Serve the folder over http (e.g. "python -m http.server"), not file://');
            return;
        }
        for (let ty = 0; ty < BASE / TILE; ty++)              // LOD 0 is cut once, here, and never evicted
            for (let tx = 0; tx < BASE / TILE; tx++) {
                const c = makeTileCanvas();
                c.getContext('2d').drawImage(baseCanvas, tx * TILE, ty * TILE, TILE, TILE, 0, 0, TILE, TILE);
                cache.set(keyOf(0, tx, ty), { c, t: -1e9, u: 0, L: 0 });
            }
        startWorkers(data);
        needDraw = true;
        schedule();
    };
    img.onerror = () => say('Could not load ' + IMAGE_SRC);
    img.src = IMAGE_SRC;
    say('Loading...');

    // ---------------------------------------------------------------
    // (2) tile cache
    // ---------------------------------------------------------------
    const cache = new Map();                        // key -> { c: bitmap|canvas, t: arrival time, u: last frame used, L }
    const pending = new Set();                      // keys being generated right now
    const KS = 2097152;                             // 2^21 tiles per side is plenty for LOD 17
    const keyOf = (L, tx, ty) => (L * KS + ty) * KS + tx;
    const msL = new Float32Array(MAX_LOD + 2);            // generation time per LOD (ms): priors, then a running average of what the workers report
    for (let L = 0; L < msL.length; L++) msL[L] = L <= 8 ? 20 : L === 9 ? 15 : L === 10 ? 11 : L === 11 ? 10 : L === 12 ? 8 : L === 13 ? 5 : L === 14 ? 3.5 : 2.5;
    let frameNo = 0, needDraw = true, wantDirty = true;

    function makeTileCanvas() {
        const c = document.createElement('canvas');
        c.width = c.height = TILE;
        return c;
    }

    function evict() {                              // plain LRU over everything except LOD 0; never touches tiles used just now
        const arr = [];
        for (const [k, e] of cache) if (e.L > 0 && e.u < frameNo - EVICT_IDLE) arr.push([k, e.u, e]);
        arr.sort((a, b) => a[1] - b[1]);
        const n = cache.size - Math.floor(MAX_TILES * EVICT_TO);
        for (let i = 0; i < n && i < arr.length; i++) {
            if (arr[i][2].c.close) arr[i][2].c.close();
            cache.delete(arr[i][0]);
        }
        wantDirty = true;
    }

    function onTile(w, m) {
        w.inflight--;
        const key = keyOf(m.L, m.tx, m.ty);
        pending.delete(key);
        let c = m.bitmap;
        if (!c) {                                   // fallback when the worker could not make an ImageBitmap
            c = makeTileCanvas();
            c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.buf), TILE, TILE), 0, 0);
        }
        cache.set(key, { c, t: performance.now(), u: frameNo, L: m.L });
        if (m.ms) msL[m.L] += (m.ms - msL[m.L]) * 0.15;
        if (cache.size > MAX_TILES * EVICT_AT) evict();
        needDraw = true;
        pump();
        schedule();
    }

    // ---------------------------------------------------------------
    // (3) camera + view math. Zoom is always about the screen centre.
    // ---------------------------------------------------------------
    let W = 0, H = 0, fitS = 1;
    const cam = { x: BASE / 2, y: BASE / 2 };      // centre, in base pixels
    let s = 1, sTarget = 1;                         // screen pixels per base pixel (current / wanted)
    let vx = 0, vy = 0;                             // glide / flight velocity, base px per second
    let mvx = 0, mvy = 0;                           // measured camera velocity (smoothed), base px per second
    let pcx = cam.x, pcy = cam.y;
    let lvx = 0, lvy = 0, lookT = LOOKAHEAD;        // velocity the prefetch plans for (held-key intent while flying governed, measured otherwise) and how far ahead it looks
    let Ldyn = MAX_LOD;                             // finest LOD the workers can sustain at the current speed

    function resize() {
        W = canvas.width = canvas.clientWidth;
        H = canvas.height = canvas.clientHeight;
        const first = fitS === 1 && s === 1;
        fitS = Math.min(W, H) / BASE;
        s = first ? fitS : Math.max(s, fitS);
        sTarget = first ? fitS : Math.max(sTarget, fitS);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        needDraw = true; wantDirty = true;
        schedule();
    }

    function rangeAt(L, cx, cy, hw, hh, margin) {   // tiles of LOD L covering a box (centre, half sizes in base px)
        const ts = TILE / (1 << L), n = (BASE / TILE) << L;
        const cl = v => Math.max(0, Math.min(n - 1, v));
        return {
            ts, n,
            x0: cl(Math.floor((cx - hw) / ts) - margin), x1: cl(Math.floor((cx + hw) / ts) + margin),
            y0: cl(Math.floor((cy - hh) / ts) - margin), y1: cl(Math.floor((cy + hh) / ts) + margin),
        };
    }
    const tileRange = (L, margin) => rangeAt(L, cam.x, cam.y, W / 2 / s, H / 2 / s, margin);

    // ---------------------------------------------------------------
    // (4) what to generate, in priority order
    //     tier 0: what is on screen now (the drawn LOD and the next one)
    //     tier 1: a ring around it, stretched towards where the camera is heading
    //     tier 2: the zoom column: the middle of the view at every deeper LOD, so a dive finds tiles waiting
    // ---------------------------------------------------------------
    let wanted = [], wi = 0;

    function buildWanted(Lc, Le) {
        const out = [];
        const room1 = cache.size < MAX_TILES * 0.8, room2 = cache.size < MAX_TILES * 0.65;   // extras only while there is headroom
        const calm = Le === Lc;                     // false while flying fast: only the sustainable coarse LOD is worth making
        // The zoom-gate / zoom-column tiles sit at the screen centre, which is where the camera is NOT going to be a
        // moment later while it flies: made then, they are discarded unseen. So they wait until the camera is nearly
        // still, or a zoom is actually asked for.
        const diving = Math.hypot(lvx, lvy) * s / W < 0.3 || Math.abs(Math.log(sTarget / s)) > 1e-3 || down('KeyE', 'Equal', 'NumpadAdd', 'PageUp', 'KeyQ', 'Minus', 'NumpadSubtract', 'PageDown');
        const add = (L, r, tier) => {
            if (L < 1 || L > MAX_LOD) return;
            for (let ty = r.y0; ty <= r.y1; ty++)
                for (let tx = r.x0; tx <= r.x1; tx++) {
                    const key = keyOf(L, tx, ty), have = cache.get(key);
                    if (have) { have.u = frameNo; continue; }   // wanted and present: part of the working set, so not evictable
                    if (pending.has(key)) continue;
                    const dx = (tx + 0.5) * r.ts - cam.x, dy = (ty + 0.5) * r.ts - cam.y;
                    out.push({ L, tx, ty, key, tier, d: Math.hypot(dx, dy) / r.ts });
                }
        };
        const hw = W / 2 / s, hh = H / 2 / s;
        const spd = Math.hypot(lvx, lvy) * s / W;                        // screens per second
        const look = spd > 0 ? Math.min(lookT, MAX_AHEAD / spd) : lookT;
        const px = Math.max(0, Math.min(BASE, cam.x + lvx * look)), py = Math.max(0, Math.min(BASE, cam.y + lvy * look));
        const sweep = L => {
            const a = rangeAt(L, cam.x, cam.y, hw, hh, MARGIN), b = rangeAt(L, px, py, hw, hh, MARGIN);
            return { ts: a.ts, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
        };
        add(Le, tileRange(Le, 0), 0);
        if (calm) {
            add(Le + 1, tileRange(Le + 1, 0), 0);
            // what the zoom gate needs to move on: the next level, full view at its own scale (made whenever the camera is still or a zoom is asked for).
            if (diving && Lc + 2 <= MAX_LOD) add(Lc + 2, rangeAt(Lc + 2, cam.x, cam.y, W / 2 / 2 ** (Lc + 2), H / 2 / 2 ** (Lc + 2), 0), 0);
        }
        if (room1) add(Le, sweep(Le), 1);
        if (room1 && calm) add(Le + 1, sweep(Le + 1), 1);
        if (room2 && calm && diving)
            for (let L = Lc + 2; L <= MAX_LOD; L++) {
                const h = PREFETCH_FRAC / 2 ** L;   // half view at s = 2^L is W/2/2^L base px
                add(L, rangeAt(L, cam.x, cam.y, W * h / 2, H * h / 2, 0), 2);
            }
        out.sort((a, b) => a.tier - b.tier || a.L - b.L || a.d - b.d);
        if (out.length > 600) out.length = 600;
        return out;
    }

    function pump() {                               // hand the best jobs to workers with room; true if work remains
        for (const w of workers) {
            while (w.inflight < INFLIGHT && wi < wanted.length) {
                const j = wanted[wi++];
                if (cache.has(j.key) || pending.has(j.key)) continue;
                pending.add(j.key);
                w.inflight++;
                w.postMessage({ type: 'gen', L: j.L, tx: j.tx, ty: j.ty });
            }
        }
        return wi < wanted.length || pending.size > 0;
    }

    // ---------------------------------------------------------------
    // (5) speed limiter. Crossing the galaxy at 17x zoom is thousands of screens per second, and no tile
    //     pipeline can invent that much fresh detail. So the faster the camera moves, the coarser the LOD
    //     that is generated and shown (motion hides it anyway); detail fades back in as the camera slows.
    // ---------------------------------------------------------------
    function pickLdyn(Lc) {
        const vp = Math.hypot(mvx, mvy);
        if (vp * s < 2) return Lc;                  // under 2 screen px/s: effectively still
        for (let L = Lc; L > 0; L--) {
            const ts = TILE / (1 << L), q = ts * s;
            const perAxis = Math.max(W, H) / q + 1;
            const demand = vp / ts * perAxis * 1.3;                         // new tiles needed per second
            const cap = workers.length * 1000 / msL[L] * 0.6 * (L === Ldyn ? 1.4 : 1);   // hysteresis keeps it from flickering
            if (demand <= cap) return L;
        }
        return 0;
    }

    // Clarity governor. The fastest flight at which the workers can keep BOTH levels the picture is made of (the
    // current one and the next, which the octave crossfade needs) fully generated ahead of the camera. Same demand
    // model as pickLdyn, summed over both levels; below this speed pickLdyn never has to drop to a coarser LOD.
    function clearSpeed(Lc) {                       // base px per second
        if (Lc < 1) return Infinity;                // LOD 0 is pre-cut, nothing to generate
        let load = 0, tiles = 0;                    // worker-seconds / tiles needed per base px travelled
        for (let L = Lc; L <= Math.min(Lc + 1, MAX_LOD); L++) {
            const ts = TILE / (1 << L), perAxis = Math.max(W, H) / (ts * s) + 1;
            tiles += perAxis * 1.3 / ts;
            load += perAxis * 1.3 / ts / (workers.length * 1000 / msL[L] * 0.6);
        }
        return Math.min(CLARITY_LOAD / load, MAX_TILE_RATE / tiles);
    }

    // Zoom gate: never zoom into a level whose view is not fully generated yet. The zoom-column prefetch makes
    // this almost always pass instantly; when it does not, the zoom holds for a few frames instead of letting
    // late tiles pop in (which looks like pulsing / flicker).
    function ready(L, r) {
        if (L === 0) return true;
        for (let ty = r.y0; ty <= r.y1; ty++)
            for (let tx = r.x0; tx <= r.x1; tx++)
                if (!cache.has(keyOf(L, tx, ty))) return false;
        return true;
    }
    function canZoomTo(sNew) {
        const Ld = Math.min(Math.floor(Math.log2(Math.max(sNew, 1))), MAX_LOD);
        if (!ready(Ld, rangeAt(Ld, cam.x, cam.y, W / 2 / sNew, H / 2 / sNew, 0))) return false;
        if (Ld + 1 <= MAX_LOD && !ready(Ld + 1, rangeAt(Ld + 1, cam.x, cam.y, W / 2 / 2 ** (Ld + 1), H / 2 / 2 ** (Ld + 1), 0))) return false;
        return true;
    }

    // ---------------------------------------------------------------
    // (6) draw. Layers, coarse to fine: the finest level that is fully on screen and fully faded in, then every
    //     finer level up to the drawn one (each tile fading in over what is below), then the next LOD at the
    //     zoom-octave fraction. Missing tiles are simply skipped, the layer below shows through.
    // ---------------------------------------------------------------
    let fading = false, fadeMs = FADE_MS;

    function blit(img, x, y, size, alpha) {         // draw a tile at (x, y), clipped to the canvas so huge sizes stay exact
        const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + size + 0.5), y1 = Math.min(H, y + size + 0.5);
        if (x1 <= x0 || y1 <= y0) return;
        const k = TILE / size;
        const sx = (x0 - x) * k, sy = (y0 - y) * k;
        let dw = x1 - x0, dh = y1 - y0, sw = dw * k, sh = dh * k;
        if (sx + sw > TILE) { sw = TILE - sx; dw = sw / k; }
        if (sy + sh > TILE) { sh = TILE - sy; dh = sh / k; }   // +0.5 px overlap hides seams between tiles
        if (sw <= 0 || sh <= 0) return;
        if (alpha < 1) ctx.globalAlpha = alpha;
        ctx.drawImage(img, sx, sy, sw, sh, x0, y0, dw, dh);
        if (alpha < 1) ctx.globalAlpha = 1;
    }

    function drawLevel(L, am, now) {
        const r = tileRange(L, 0), size = r.ts * s;
        for (let ty = r.y0; ty <= r.y1; ty++) {
            const y = (ty * r.ts - cam.y) * s + H / 2;
            for (let tx = r.x0; tx <= r.x1; tx++) {
                const e = cache.get(keyOf(L, tx, ty));
                if (!e) continue;
                e.u = frameNo;
                let a = am;
                const age = now - e.t;
                if (age < fadeMs) { a *= age / fadeMs; fading = true; }
                if (a > 0.003) blit(e.c, (tx * r.ts - cam.x) * s + W / 2, y, size, a);
            }
        }
    }

    function complete(L, now) {                     // every visible tile of this level exists and is fully faded in
        const r = tileRange(L, 0);
        for (let ty = r.y0; ty <= r.y1; ty++)
            for (let tx = r.x0; tx <= r.x1; tx++) {
                const e = cache.get(keyOf(L, tx, ty));
                if (!e || now - e.t < fadeMs) return false;
                e.u = frameNo;
            }
        return true;
    }

    function fmt(v) { return v >= 100 ? Math.round(v).toLocaleString() : v.toPrecision(3); }

    let showStats = false, fps = 60;
    function hud(Lc, Le) {
        const ly = W / s * GALAXY_LY / BASE;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '12px sans-serif';
        ctx.fillText('zoom x' + fmt(s / fitS) + '   view ~ ' + fmt(ly) + ' ly across', 12, H - 12);
        if (showStats)
            ctx.fillText('LOD ' + Le + '/' + Lc + '   tiles ' + cache.size + '   pending ' + pending.size + '   ' + Math.round(fps) + ' fps' + (govern ? '   [clarity-governed]' : ''), 12, H - 28);
    }

    function draw(now, Lc, Le, ls) {
        fading = false;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        let lb = Le;
        while (lb > 0 && !complete(lb, now)) lb--;
        for (let L = lb; L <= Le; L++) drawLevel(L, 1, now);
        if (Le === Lc && Lc < MAX_LOD && ls - Lc > 0.001) drawLevel(Lc + 1, ls - Lc, now);
        hud(Lc, Le);
    }

    // ---------------------------------------------------------------
    // (7) frame loop
    // ---------------------------------------------------------------
    const keys = new Set();
    let drag = null, queued = false, last = 0, govern = false;
    let bcx = -1, bcy = -1, bs = -1, bLe = -1, dLe = -1;   // dLe: LOD of the last draw      // view the wanted list was built for

    function schedule() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(frame);
    }

    const down = (...c) => c.some(k => keys.has(k));

    function frame(now) {
        queued = false;
        if (!workers.length) return;
        const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
        last = now;
        frameNo++;
        fps += (1 / dt - fps) * 0.05;

        // keyboard zoom, then smoothing towards the target. There is no gating: if tiles are late the coarser
        // level is stretched for a moment and the real ones fade in as they arrive.
        const zin = down('KeyE', 'Equal', 'NumpadAdd', 'PageUp'), zout = down('KeyQ', 'Minus', 'NumpadSubtract', 'PageDown');
        if (zin !== zout)
            sTarget = Math.max(fitS, Math.min(2 ** MAX_LOD, sTarget * Math.exp((zin ? 1 : -1) * ZOOM_KEY_OCT * Math.LN2 * dt)));
        const gap = Math.log(sTarget / s);
        let zooming = false;
        if (Math.abs(gap) < 1e-4) { if (s !== sTarget) { s = sTarget; zooming = true; } }   // final snap still gets drawn
        else {
            let sNew = s * Math.exp(gap * (1 - Math.exp(-dt * 1000 / ZOOM_TAU)));
            if (sNew > s) {
                // The gate may only ask for tiles the generator is actually producing: this level, the next, and the
                // one after that. So a step is capped to < 2 octaves, and if even that is not ready, to the end of
                // the current octave; if that is not ready either, hold (the tiles are on their way).
                const Lg = Math.min(Math.floor(Math.log2(Math.max(s, 1))), MAX_LOD);
                sNew = Math.min(sNew, Lg + 2 >= MAX_LOD ? 2 ** MAX_LOD : 2 ** (Lg + 2) * 0.9999);
                if (!canZoomTo(sNew)) sNew = Math.min(sNew, Lg + 1 >= MAX_LOD ? 2 ** MAX_LOD : 2 ** (Lg + 1) * 0.9999);
                s = sNew > s && canZoomTo(sNew) ? sNew : s;
            } else s = sNew;
            zooming = true;
        }

        // flight / glide
        const dx = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
        const dy = (down('KeyS', 'ArrowDown') ? 1 : 0) - (down('KeyW', 'ArrowUp') ? 1 : 0);
        const flying = dx !== 0 || dy !== 0;
        const warp = down('ShiftLeft', 'ShiftRight');                       // Shift = warp: full speed, the limiter coarsens the LOD
        let vmax = Math.max(BASE / CROSS_SECONDS, 1.2 * W / s) * (warp ? BOOST : 1);
        if (CLARITY_FIRST && !warp) vmax = Math.min(vmax, Math.max(clearSpeed(Math.min(Math.floor(Math.log2(Math.max(s, 1))), MAX_LOD)), MIN_FLY_PX / s));
        govern = vmax < Math.max(BASE / CROSS_SECONDS, 1.2 * W / s) * 0.999;
        const nn = Math.hypot(dx, dy) || 1;
        if (!drag && flying && !warp) { lvx = dx / nn * vmax; lvy = dy / nn * vmax; lookT = LOOKAHEAD; }
        if (!drag) {
            const n = nn;
            const k = 1 - Math.exp(-dt / (flying ? 0.3 : FLING_TAU));
            vx += (dx / n * vmax - vx) * k;
            vy += (dy / n * vmax - vy) * k;
            if (!flying && Math.hypot(vx, vy) * s < 0.3) vx = vy = 0;
            cam.x += vx * dt; cam.y += vy * dt;
            clampCam();
        }
        const km = 1 - Math.exp(-dt / 0.08);
        mvx += ((cam.x - pcx) / dt - mvx) * km;
        mvy += ((cam.y - pcy) / dt - mvy) * km;
        const camMoved = cam.x !== pcx || cam.y !== pcy;
        pcx = cam.x; pcy = cam.y;
        if (Math.hypot(mvx, mvy) * s < 0.05) mvx = mvy = 0;
        if (drag || !flying || warp) { lvx = mvx; lvy = mvy; lookT = LOOKAHEAD_WARP; }
        const flySpeed = Math.hypot(mvx, mvy) * s;                          // screen px/s
        fadeMs += ((flySpeed > 200 ? FADE_FLY_MS : FADE_MS) - fadeMs) * (1 - Math.exp(-dt / 0.15));

        const ls = Math.log2(Math.max(s, 1));
        const Lc = Math.min(Math.floor(ls), MAX_LOD);
        Ldyn = pickLdyn(Lc);
        const Le = Math.min(Lc, Ldyn);

        if (wantDirty || cam.x !== bcx || cam.y !== bcy || s !== bs || Le !== bLe) {
            wanted = buildWanted(Lc, Le); wi = 0;
            bcx = cam.x; bcy = cam.y; bs = s; bLe = Le; wantDirty = false;
        }
        pump();

        if (needDraw || zooming || camMoved || fading || Le !== dLe) {
            draw(now, Lc, Le, ls);
            needDraw = false; dLe = Le;
        }

        // keep frames coming only while something is changing; tile arrivals wake the loop themselves
        if (zooming || camMoved || flying || zin !== zout || drag || vx || vy || mvx || mvy || fading || Le < Lc) schedule();
    }

    // ---------------------------------------------------------------
    // (8) input: drag (with glide), wheel, keys. Zoom is about the screen centre.
    // ---------------------------------------------------------------
    function clampCam() {
        cam.x = Math.max(0, Math.min(BASE, cam.x));
        cam.y = Math.max(0, Math.min(BASE, cam.y));
    }

    function toggleDive() { sTarget = sTarget < 2 ** (MAX_LOD - 1) ? 2 ** MAX_LOD : fitS; schedule(); }

    canvas.addEventListener('pointerdown', e => {
        drag = { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 };
        vx = vy = 0;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!drag) return;
        const now = performance.now(), dts = Math.max(1, now - drag.t) / 1000;
        const mx = -(e.clientX - drag.x) / s, my = -(e.clientY - drag.y) / s;
        cam.x += mx; cam.y += my;
        clampCam();
        const k = 1 - Math.exp(-dts / 0.06);
        drag.vx += (mx / dts - drag.vx) * k;
        drag.vy += (my / dts - drag.vy) * k;
        drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
        schedule();
    });
    const release = () => {
        if (!drag) return;
        if ((performance.now() - drag.t) < 80) { vx = drag.vx; vy = drag.vy; }   // fling only if the pointer was still moving
        drag = null;
        schedule();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('dblclick', toggleDive);
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;   // some browsers report lines, not pixels
        sTarget = Math.max(fitS, Math.min(2 ** MAX_LOD, sTarget * Math.exp(-dy * WHEEL_GAIN)));
        schedule();
    }, { passive: false });

    const HANDLED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
        'KeyQ', 'KeyE', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'PageUp', 'PageDown']);
    window.addEventListener('keydown', e => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (HANDLED.has(e.code)) { keys.add(e.code); e.preventDefault(); schedule(); }
        else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add(e.code);
        else if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) toggleDive(); }   // dive to full zoom / back out
        else if (e.code === 'KeyP' && !e.repeat) { showStats = !showStats; needDraw = true; schedule(); }
    });
    window.addEventListener('keyup', e => { keys.delete(e.code); schedule(); });
    window.addEventListener('blur', () => keys.clear());
    window.addEventListener('resize', resize);

    resize();
})();