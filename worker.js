// Tile generator. Runs in a Web Worker; every tile is a pure function of (L, tx, ty).
'use strict';
//
// THE IDEA: the glow IS the stars. Light is conserved, so every bit of light that becomes an individual
// star at some zoom level is taken out of the diffuse glow at that same level.
//
//   glow(L)      = image * U(L) * clumping        U(L) = share of the light still unresolved (1 -> ~0)
//   star class j = the stars that become individually visible at LOD j. They carry U(j-1) - U(j) of the light.
//
// So zooming in, the haze dims a little each level while a new, fainter-than-the-last crop of stars comes
// out of it, and every star that is already out keeps getting brighter (4x flux per level, tone-mapped).
// Clumping is one multi-octave "cascade" shared by the glow and the star density, so the bright lumps in
// the blur are exactly where the stars come out: lumps of lumps of lumps, down to single stars.
//
// WHAT THE ZOOM LOOKS LIKE (image = ~100,000 ly across; view widths assume a ~1200 px wide canvas)
//   L 0-2    60k-15k ly   the picture itself: bulge, bar, arms, dust lanes. Nothing resolved.
//   L 3-5    7k-1.8k ly   arm segments, star-forming complexes. Lumps in the glow sharpen, first faint
//                         grain shows in the brightest lumps. Unresolved star clouds.
//   L 6-8    900-230 ly   associations and open clusters: knots made of grain. The bright end of the
//                         population (supergiants) is now clearly pointlike.
//   L 9-11   115-28 ly    clusters come apart into members. Haze is mostly gone, thousands of points.
//   L 12-14  14-3.6 ly    the near neighbourhood: dozens of stars, black between them.
//   L 15-17  1.8-0.45 ly  a handful of stars, the physical star budget caps the density. Like the Sun, alone.

let BASE = 2048, TILE = 256, MAX_LOD = 17, baseData = null, SUM_LUM = 1;
const sig = [0], cvar = [0], unres = [];

// ---- look + physical scale (all tunable) ----
const SEED = 20260202;

// light budget
const GLOW_L0 = 2;           // up to here the image is shown as is
const GLOW_TAU = 6;          // bigger = the haze lasts deeper into the zoom
const GLOW_POW = 1.6;        // >1 = slow start: the first levels only peel a little light off the glow

// clumping cascade (shared by glow and star density)
const CL_SIGMA = 1.2;        // log-space amplitude of octave 1
const CL_ROUGH = 0.88;       // amplitude multiplier per octave: closer to 1 = more small-scale clustering
const NOISE_VAR = 0.2;       // approx variance of the value noise (keeps the mean brightness)
const GLOW_CLUMP = 0.3;      // how much of the clumping the diffuse glow itself shows
const GLOW_OCTAVES = 10;     // glow is smooth below this octave (it is mostly gone by then anyway)
const CL_MAX = 25;           // cap on the local clump density multiplier

// stars
const STARS_TOTAL = 4e11;    // physical cap: stars in the whole galaxy, spread by brightness^2
const CELL0 = 2;             // candidate cell of a freshly emerged class, in tile pixels
const Q = 0.25;              // chance of a star per candidate cell at reference brightness, no clumping
const BREF = 100;            // reference image brightness (0..255) for Q
const STAR_SIGMA = 0.9;      // core radius in tile pixels (constant on screen)
const BLOOM = 0.12;          // very bright stars grow a soft halo: sigma * (1 + BLOOM * log2(brightness))
const BLOOM_MAX = 3.5;       // ... up to this many times the core radius
const TAIL = 0.4;            // heavy tail of star brightness (bigger = more spread)
const TAIL_CAP = 8;          // brightest star is this many times the average of its class
const TONE = 0.7;            // <1 compresses star brightness so it grows slower than 4x per level
const WHITEN = 6;            // very bright stars burn out to white (bigger = later)

// ---------------------------------------------------------------
// base image sampling (bicubic)
// ---------------------------------------------------------------
const wx = new Float64Array(4), wy = new Float64Array(4);
function weights(t, w) {                        // Catmull-Rom
    const t2 = t * t, t3 = t2 * t;
    w[0] = -0.5 * t3 + t2 - 0.5 * t;
    w[1] = 1.5 * t3 - 2.5 * t2 + 1;
    w[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
    w[3] = 0.5 * t3 - 0.5 * t2;
}

let sr = 0, sg = 0, sb = 0;
function sampleBase(x, y) {                     // x, y in texel space; result in sr, sg, sb
    const x0 = Math.floor(x), y0 = Math.floor(y);
    weights(x - x0, wx); weights(y - y0, wy);
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < 4; j++) {
        const yy = Math.min(BASE - 1, Math.max(0, y0 - 1 + j)) * BASE;
        for (let i = 0; i < 4; i++) {
            const xx = Math.min(BASE - 1, Math.max(0, x0 - 1 + i));
            const w = wx[i] * wy[j], p = (yy + xx) * 4;
            r += baseData[p] * w; g += baseData[p + 1] * w; b += baseData[p + 2] * w;
        }
    }
    sr = r; sg = g; sb = b;
}

// ---------------------------------------------------------------
// noise
// ---------------------------------------------------------------
function hash(ix, iy, k) {                      // -> [0, 1)
    let h = Math.imul(ix, 0x27D4EB2D) ^ Math.imul(iy, 0x165667B1) ^ Math.imul(k + 1, 0x9E3779B1) ^ SEED;
    h ^= h >>> 15; h = Math.imul(h, 0x85EBCA6B);
    h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

// Lattice-corner cache: consecutive lookups (neighbouring pixels / star cells) mostly stay inside the same
// lattice cell of an octave, so its 4 corner hashes are reused instead of recomputed. Values are identical.
const cIx = new Int32Array(64).fill(0x7fffffff), cIy = new Int32Array(64);
const cA = new Float64Array(64), cB = new Float64Array(64), cC = new Float64Array(64), cD = new Float64Array(64);

// value noise on a per-octave rotated lattice, so the grid is not axis-aligned. -1..1
const ROT_C = [], ROT_S = [], OFF_U = [], OFF_V = [];
for (let k = 0; k < 64; k++) { ROT_C[k] = Math.cos(k * 0.9); ROT_S[k] = Math.sin(k * 0.9); OFF_U[k] = k * 17.3; OFF_V[k] = k * 9.1; }
function rnoise(x, y, k) {
    const u = x * ROT_C[k] - y * ROT_S[k] + OFF_U[k], v = x * ROT_S[k] + y * ROT_C[k] + OFF_V[k];
    const ix = Math.floor(u), iy = Math.floor(v);
    if (ix !== cIx[k] || iy !== cIy[k]) {
        cIx[k] = ix; cIy[k] = iy;
        cA[k] = hash(ix, iy, k); cB[k] = hash(ix + 1, iy, k);
        cC[k] = hash(ix, iy + 1, k); cD[k] = hash(ix + 1, iy + 1, k);
    }
    let fx = u - ix, fy = v - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = cA[k], b = cB[k];
    return (a + (b - a) * fx + (cC[k] + (cD[k] - cC[k]) * fx - a - (b - a) * fx) * fy) * 2 - 1;
}

// clumping cascade: octaves 1..kmax summed in log space. (bx, by) in base pixels.
// Octave k has features about 2^-k base pixels across, so it is what makes lumps at LOD k.
function clumpLog(bx, by, kmax) {
    let n = 0;
    for (let k = 1; k <= kmax; k++) {
        const fr = 1 << (k - 1);
        n += sig[k] * rnoise(bx * fr, by * fr, k);
    }
    return n;
}

// ---------------------------------------------------------------
// init
// ---------------------------------------------------------------
let BOOST_MEAN = 1;

// share of the light still unresolved (diffuse) once LOD L is reached
function unresolvedAt(L) {
    const x = Math.max(0, L - GLOW_L0);
    return Math.exp(-Math.pow(x / GLOW_TAU, GLOW_POW));
}

function init(m) {
    BASE = m.base; TILE = m.tile; MAX_LOD = m.maxLod; baseData = m.data;

    for (let k = 1; k <= MAX_LOD; k++) {
        sig[k] = CL_SIGMA * CL_ROUGH ** (k - 1);
        cvar[k] = cvar[k - 1] + NOISE_VAR * sig[k] * sig[k];     // variance of the cascade up to octave k
    }
    for (let L = 0; L <= MAX_LOD; L++) unres[L] = unresolvedAt(L);

    const umin = TAIL_CAP ** (-1 / TAIL);                        // mean of min(TAIL_CAP, u^-TAIL), so a class's
    BOOST_MEAN = (1 - umin ** (1 - TAIL)) / (1 - TAIL) + TAIL_CAP * umin;   // average star is exactly 1x

    let acc = 0;                                // total brightness^2: turns the star budget into a density
    for (let p = 0; p < baseData.length; p += 4) {
        const l = (0.2126 * baseData[p] + 0.7152 * baseData[p + 1] + 0.0722 * baseData[p + 2]) / 255;
        acc += l * l;
    }
    SUM_LUM = Math.max(acc, 1);
}

// ---------------------------------------------------------------
// tile = what is left of the glow + every star that has come out of it by this level
// ---------------------------------------------------------------
let BUF = null, GRID = null;
const EX = new Float64Array(64);
let COL = new Float64Array(1024);
function generate(L, tx, ty) {
    const out = new Uint8ClampedArray(TILE * TILE * 4);     // clamps + rounds on write
    if (!BUF) { BUF = new Float32Array(TILE * TILE * 3); GRID = new Float32Array((TILE + 1) * (TILE + 1) * 3); }
    const buf = BUF; buf.fill(0);
    const inv = 1 / (1 << L), ox = tx * TILE, oy = ty * TILE;
    const U = unres[L];

    // 1. diffuse glow: the image, smoothly upsampled, lumpy, scaled by the unresolved share.
    //    Smooth at high LODs, so it is computed on a coarse grid and bilinearly interpolated.
    if (U > 1e-4) {
        const step = L >= 11 ? 8 : L >= 10 ? 4 : L >= 9 ? 2 : 1;
        const G = TILE / step + 1, grid = GRID;
        const dk = Math.min(L, GLOW_OCTAVES), norm = 0.5 * GLOW_CLUMP * GLOW_CLUMP * cvar[dk];
        // base colour: separable bicubic. For each grid row, first blend the 4 base rows into one row of
        // columns (vertical pass), then every grid point only needs 4 of those columns (horizontal pass).
        const bxFirst = (ox + 0.5) * inv - 0.5, bxLast = (ox + (G - 1) * step + 0.5) * inv - 0.5;
        const lo = Math.max(0, Math.floor(bxFirst) - 1), hi = Math.min(BASE - 1, Math.floor(bxLast) + 2);
        const nc = hi - lo + 1;
        if (COL.length < nc * 3) COL = new Float64Array(nc * 3 + 12);
        for (let gy = 0; gy < G; gy++) {
            const by = (oy + gy * step + 0.5) * inv;
            const yb = by - 0.5, y0 = Math.floor(yb);
            weights(yb - y0, wy);
            const r0 = Math.min(BASE - 1, Math.max(0, y0 - 1)) * BASE, r1 = Math.min(BASE - 1, Math.max(0, y0)) * BASE;
            const r2 = Math.min(BASE - 1, Math.max(0, y0 + 1)) * BASE, r3 = Math.min(BASE - 1, Math.max(0, y0 + 2)) * BASE;
            const w0 = wy[0], w1 = wy[1], w2 = wy[2], w3 = wy[3];
            for (let c = 0, xx = lo; c < nc; c++, xx++) {
                const p0 = (r0 + xx) * 4, p1 = (r1 + xx) * 4, p2 = (r2 + xx) * 4, p3 = (r3 + xx) * 4, o = c * 3;
                COL[o] = baseData[p0] * w0 + baseData[p1] * w1 + baseData[p2] * w2 + baseData[p3] * w3;
                COL[o + 1] = baseData[p0 + 1] * w0 + baseData[p1 + 1] * w1 + baseData[p2 + 1] * w2 + baseData[p3 + 1] * w3;
                COL[o + 2] = baseData[p0 + 2] * w0 + baseData[p1 + 2] * w1 + baseData[p2 + 2] * w2 + baseData[p3 + 2] * w3;
            }
            for (let gx = 0; gx < G; gx++) {
                const bx = (ox + gx * step + 0.5) * inv;
                const xb = bx - 0.5, x0 = Math.floor(xb);
                weights(xb - x0, wx);
                const c0 = (Math.min(BASE - 1, Math.max(0, x0 - 1)) - lo) * 3, c1 = (Math.min(BASE - 1, Math.max(0, x0)) - lo) * 3;
                const c2 = (Math.min(BASE - 1, Math.max(0, x0 + 1)) - lo) * 3, c3 = (Math.min(BASE - 1, Math.max(0, x0 + 2)) - lo) * 3;
                const a0 = wx[0], a1 = wx[1], a2 = wx[2], a3 = wx[3];
                const m = Math.exp(GLOW_CLUMP * clumpLog(bx, by, dk) - norm) * U, q = (gy * G + gx) * 3;
                grid[q] = (COL[c0] * a0 + COL[c1] * a1 + COL[c2] * a2 + COL[c3] * a3) * m;
                grid[q + 1] = (COL[c0 + 1] * a0 + COL[c1 + 1] * a1 + COL[c2 + 1] * a2 + COL[c3 + 1] * a3) * m;
                grid[q + 2] = (COL[c0 + 2] * a0 + COL[c1 + 2] * a1 + COL[c2 + 2] * a2 + COL[c3 + 2] * a3) * m;
            }
        }
        if (step === 1) {                       // grid == pixels: plain copy (rows are G wide)
            for (let j = 0; j < TILE; j++) {
                const a = j * G * 3, q = j * TILE * 3;
                for (let n = 0; n < TILE * 3; n++) buf[q + n] = grid[a + n];
            }
        } else
        for (let j = 0; j < TILE; j++) {
            const v = j / step, gy = Math.floor(v), fy = v - gy;
            for (let i = 0; i < TILE; i++) {
                const u = i / step, gx = Math.floor(u), fx = u - gx;
                const a = (gy * G + gx) * 3, b = a + 3, c = a + G * 3, d = c + 3, q = (j * TILE + i) * 3;
                for (let ch = 0; ch < 3; ch++) {
                    const top = grid[a + ch] + (grid[b + ch] - grid[a + ch]) * fx;
                    const bot = grid[c + ch] + (grid[d + ch] - grid[c + ch]) * fx;
                    buf[q + ch] = top + (bot - top) * fy;
                }
            }
        }
    }

    // 2. stars. Class j (j = GLOW_L0+1 .. L) is the crop that came out of the glow at LOD j.
    //    - candidate cells are CELL0 * 2^(L-j) px wide, so a class thins out 4x per level while its stars
    //      keep their position and get 4x more flux (the same stars, magnified)
    //    - its total light is share f = U(j-1) - U(j) of the local brightness: conserved
    //    - the chance of a star in a cell follows the clump cascade up to octave j and the image brightness,
    //      so stars come out where the glow is lumpy and bright; the flux of one star stays constant within
    //      a class (a real luminosity class), a heavy tail makes a few of them much brighter
    //    - at deep zoom the physical star budget caps the chance; fewer, brighter stars carry the same light
    const R = Math.ceil(3 * STAR_SIGMA * BLOOM_MAX);
    const perBase = STARS_TOTAL / SUM_LUM;                  // stars per base pixel at brightness^2 = 1
    const core = 1 / (2 * Math.PI * STAR_SIGMA * STAR_SIGMA);
    for (let j = GLOW_L0 + 1; j <= L && j <= MAX_LOD; j++) {
        const fj = unres[j - 1] - unres[j];
        if (fj <= 0) continue;
        const cs = CELL0 * 2 ** (L - j), kk = 100 + j * 8;   // cell size in tile pixels
        const cap = perBase * CELL0 * CELL0 / 4 ** j;        // max chance per cell at brightness^2 = 1
        const bound = Math.min(1, cap);                      // cheap early out
        const cx0 = Math.floor((ox - R) / cs), cx1 = Math.floor((ox + TILE + R) / cs);
        const cy0 = Math.floor((oy - R) / cs), cy1 = Math.floor((oy + TILE + R) / cs);
        const area = cs * cs;
        for (let iy = cy0; iy <= cy1; iy++) {
            for (let ix = cx0; ix <= cx1; ix++) {
                const h0 = hash(ix, iy, kk);
                if (h0 > bound) continue;
                const bx = (ix + 0.5) * cs * inv, by = (iy + 0.5) * cs * inv;
                sampleBase(bx - 0.5, by - 0.5);
                const bl = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;           // 0..255
                const lum = Math.min(1, bl / 255);
                if (h0 > cap * lum * lum || h0 > Q * CL_MAX * bl / BREF) continue;   // q can not reach h0 even at max clumping
                const ct = Math.min(CL_MAX, Math.exp(clumpLog(bx, by, j) - 0.5 * cvar[j]));
                const q = Math.min(1, Q * ct * bl / BREF, cap * lum * lum);
                if (h0 > q) continue;

                const boost = Math.min(TAIL_CAP, (1 - hash(ix, iy, kk + 3)) ** -TAIL) / BOOST_MEAN;
                const raw = fj * bl * area * ct / q * boost * core;             // peak at constant exposure
                const v = raw / 255;
                const peak = 255 * (1 - Math.exp(-(v ** TONE)));                // tone map: soft, slower growth
                if (peak < 0.5) continue;
                const ssig = STAR_SIGMA * Math.min(BLOOM_MAX, 1 + BLOOM * Math.log2(Math.max(1, v)));
                const inv2 = 1 / (2 * ssig * ssig), Rs = Math.ceil(3 * ssig);

                const px = (ix + hash(ix, iy, kk + 1)) * cs - ox;               // tile-space position
                const py = (iy + hash(ix, iy, kk + 2)) * cs - oy;
                const t = hash(ix, iy, kk + 4) - 0.5;                           // temperature: warm <-> blue
                const mx = Math.max(sr, sg, sb, 1);
                const wh = 1 - Math.exp(-v / WHITEN);                           // burn out to white when very bright
                let c0 = 0.5 * (1 - t) + 0.5 * sr / mx;
                let c1 = 0.5 + 0.5 * sg / mx;
                let c2 = 0.5 * (1 + t) + 0.5 * sb / mx;
                c0 += (1 - c0) * wh; c1 += (1 - c1) * wh; c2 += (1 - c2) * wh;

                const j0 = Math.max(0, Math.floor(py - Rs)), j1 = Math.min(TILE - 1, Math.ceil(py + Rs));
                const i0 = Math.max(0, Math.floor(px - Rs)), i1 = Math.min(TILE - 1, Math.ceil(px + Rs));
                for (let ii = i0; ii <= i1; ii++) { const dx = ii + 0.5 - px; EX[ii - i0] = Math.exp(-dx * dx * inv2); }
                for (let jj = j0; jj <= j1; jj++) {
                    const dy = jj + 0.5 - py, wy = peak * Math.exp(-dy * dy * inv2);   // gaussian is separable
                    let o = (jj * TILE + i0) * 3;
                    for (let ii = i0; ii <= i1; ii++, o += 3) {
                        const w = wy * EX[ii - i0];
                        buf[o] += w * c0; buf[o + 1] += w * c1; buf[o + 2] += w * c2;
                    }
                }
            }
        }
    }

    for (let p = 0, q = 0; p < out.length; p += 4, q += 3) {
        out[p] = buf[q]; out[p + 1] = buf[q + 1]; out[p + 2] = buf[q + 2]; out[p + 3] = 255;
    }
    return out.buffer;
}

self.onmessage = e => {
    const m = e.data;
    if (m.type === 'init') { init(m); return; }
    const t0 = performance.now();
    const buf = generate(m.L, m.tx, m.ty);
    const ms = performance.now() - t0;
    if (typeof createImageBitmap === 'function' && typeof ImageData === 'function') {
        createImageBitmap(new ImageData(new Uint8ClampedArray(buf), TILE, TILE)).then(
            bm => self.postMessage({ L: m.L, tx: m.tx, ty: m.ty, bitmap: bm, ms }, [bm]),
            () => self.postMessage({ L: m.L, tx: m.tx, ty: m.ty, buf, ms }, [buf]));
    } else {
        self.postMessage({ L: m.L, tx: m.tx, ty: m.ty, buf, ms }, [buf]);
    }
};