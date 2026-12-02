(function () {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;

    const W = canvas.width, H = canvas.height;
    const PIXELS = W * H;

    // ---------------------------------------------------------------
    // (0) density, built from your actual generator
    // ---------------------------------------------------------------
    const RADIUS_SCALE = 10, ARMS = 3, ARM_CONTRAST = 2, TWIST = 2, ARM_FUZZ = 0.3;
    const TOTAL_STARS = 1e11;    // 100 billion
    const TAU = Math.PI * 2;

    function f(x, n, a) {
        return x - a * Math.sin(2 * n * Math.PI * x) / (2 * n * Math.PI);
    }

    // angular pdf of (f(u)*2π + fuzz): histogram f, then convolve with the fuzz
    const BINS = 2048;
    const angular = new Float64Array(BINS);
    (function buildAngular() {
        const N = 1 << 20, hist = new Float64Array(BINS);
        for (let i = 0; i < N; i++) {
            const t = f((i + 0.5) / N, ARMS, ARM_CONTRAST);
            hist[Math.min(BINS - 1, (t * BINS) | 0)]++;
        }
        const hb = Math.max(1, Math.round(ARM_FUZZ / TAU * BINS));
        let kSum = 0;
        for (let k = -hb; k <= hb; k++) kSum += 1 - Math.abs(k) / hb;
        for (let b = 0; b < BINS; b++) {
            let s = 0;
            for (let k = -hb; k <= hb; k++)
                s += hist[(b + k + BINS) % BINS] * (1 - Math.abs(k) / hb);
            angular[b] = s / kSum / N * BINS / TAU;
        }
    })();

    // fraction of all stars per unit world area
    function density2D(x, y) {
        const r = Math.hypot(x, y);
        const phi = Math.atan2(y, x) - TWIST * r / 40;
        let t = (phi / TAU) % 1; if (t < 0) t += 1;
        const radial = Math.exp(-r / RADIUS_SCALE) / RADIUS_SCALE;
        return radial * angular[(t * BINS) | 0] / Math.max(r, 1e-3);
    }

    // ---------------------------------------------------------------
    // (1) noise image: generated once, never modified (0..1 per pixel)
    // ---------------------------------------------------------------
    const noise = new Float32Array(PIXELS);
    for (let p = 0; p < PIXELS; p++) noise[p] = Math.random();

    // ---------------------------------------------------------------
    // (2) density map: expected stars per pixel, same index as the noise
    // ---------------------------------------------------------------
    const VIEW_RADIUS = 100;
    const pxPerUnit = Math.min(W, H) / 2 / VIEW_RADIUS;
    const pixelArea = 1 / (pxPerUnit * pxPerUnit);

    const densityMap = new Float32Array(PIXELS);
    for (let py = 0; py < H; py++)
        for (let px = 0; px < W; px++) {
            const x = (px + 0.5 - W / 2) / pxPerUnit;
            const y = -(py + 0.5 - H / 2) / pxPerUnit;      // canvas y is down, Desmos y is up
            densityMap[py * W + px] = TOTAL_STARS * density2D(x, y) * pixelArea;
        }

    // ---------------------------------------------------------------
    // (3) render: log tone-mapped star count, with mild noise grain
    // ---------------------------------------------------------------
    const WHITE_PERCENTILE = 0.999;   // this brightness level (and above) maps to white
    const GRAIN = 0.5;                // 0 = no noise, 1 = noise fully modulates brightness

    // normalize against a high percentile, so the core spike doesn't dim everything else
    const sorted = Float32Array.from(densityMap).sort();
    const white = sorted[Math.floor((PIXELS - 1) * WHITE_PERCENTILE)];
    const norm = Math.log1p(white);

    const out = ctx.createImageData(W, H);
    const data = out.data;
    for (let p = 0; p < PIXELS; p++) {
        const lum = Math.min(1, Math.log1p(densityMap[p]) / norm);   // 0..1
        const g = lum * (1 - GRAIN + GRAIN * noise[p]) * 255;
        const i = p * 4;
        data[i] = data[i + 1] = data[i + 2] = g;
        data[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
})();