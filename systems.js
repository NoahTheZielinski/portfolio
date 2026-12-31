(function systems() {
    const color_palettes = {
        planets: {
            // [clouds, base, level 2, level 3, ...]
            auto: ['white', 'blue', 'green'],
            earth: ['white', '#1e5aa8/#2468b8', '#3f8f3a/#57a044', '#8a7a4a', '#e8eef0'],
            ocean: ['#e8f6ff', '#0b3d91/#0f4fa8', '#1c7ed6', '#e6d59a', '#4c9a52'],
            desert: ['#f3e3c3', '#d9a95b/#cf9a4c', '#b97a3a', '#8c5427'],
            barren: ['orange', 'red', 'brown'],
            mars: ['#e7b89a', '#b5482a/#a63f24', '#8a2f1c', '#d0744a'],
            lava: ['#6b6468', '#2a1a1a/#351f1c', '#a1220f', '#f2641a', '#ffc93c'],
            ice: ['white', '#a9d8ef/#b8e2f5', '#e6f6fc', '#7fb6d9'],
            pandora: ['#d9f3ff', '#0e5f7a/#11708a', '#1f7a5c/#2b8a4e', '#6a4ca3', '#3fe0d0'],
            jungle: ['#dff5e1', '#1d6b5f', '#1f7a2e/#2a8c35', '#135221', '#7fbf3f'],
            toxic: ['#d7f25a', '#3b2a55', '#5f8f1f', '#a6e22e'],
            candy: ['#fff0f8', '#ff9ecb/#ffadd4', '#9ee6e0', '#fff3a6'],
            venus: ['#f7e6b0/#ecd38a', '#d9a441', '#c78a32/#e3bc62'],
            jupiter: ['#f4ead8', '#c9a57b/#d8bc94', '#a9714b', '#e9dcc3', '#b5432f'],
            uranus: ['#d8f7f7', '#8fd6dc', '#9ddfe3', '#abe6e9'],
            neptune: ['#cfe0ff', '#3457c9/#3b62d6', '#2a449f', '#5b86ea']
        },
        moons: {
            // [base, spot colors...]
            grey: ['#b8b8b8', '#989898', '#808080'],
            sandy: ['#d9c7a3', '#bfa97f', '#a89068'],
            icy: ['#cfe8f5', '#a9cfe6', '#ffffff'],
            sulfur: ['#e0c14a', '#c4722c', '#8a3b1e'],
            rusty: ['#8a5a4a', '#6e4438', '#a87462']
        },
        stars: {
            // [flare, base, spots, hot spots]
            yellowSun: ['#ff8a1f', '#ffc832', '#ffa51f', '#ffe680'],
            redDwarf: ['#c8321e', '#e8562a', '#c93d20', '#ff8a4a'],
            blueGiant: ['#4a8cff', '#9cc8ff', '#70aaff', '#e4f2ff'],
            whiteDwarf: ['#cfd8ff', '#f4f6ff', '#d8e0ff', '#ffffff']
        },
        holes: {
            // [hot, middle, outer]
            violet: ['#fff2d9', '#bf73ff', '#5c38b3'],
            ember: ['#fff3c4', '#ff9a26', '#b8401a'],
            ice: ['#f0fbff', '#46c8ff', '#2450a8'],
            toxic: ['#f4ffd9', '#5fe08a', '#1c6b62'],
            crimson: ['#ffffff', '#ff5d7a', '#8a1538']
        },
        nebulas: {
            // [outer, middle, inner]
            orchid: ['#5b2a86', '#b8438f', '#ff9ecb'],
            lagoon: ['#1d3f8f', '#1f9aa8', '#9cf0d8'],
            sunset: ['#7a1f3d', '#d4572f', '#ffc56b']
        }
    };

    const pick = list => list[Math.floor(Math.random() * list.length)];
    const jitter = n => (Math.random() * 2 - 1) * n;

    function addBlobs(grid, colors, count, radius, canPaint = () => true, squash = 1) {
        const w = grid[0].length;
        const spots = [];
        grid.forEach((row, y) => row.forEach((cell, x) => canPaint(cell) && spots.push([x, y])));

        for (let n = 0; n < count && spots.length; n++) {
            const [cx, cy] = pick(spots);
            const color = colors[n % colors.length];

            // 3 overlapping circles make one lumpy blob
            for (let i = 0; i < 3; i++) {
                const bx = cx + jitter(radius), by = cy + jitter(radius / squash);
                grid.forEach((row, y) => row.forEach((cell, x) => {
                    let dx = Math.abs(x - bx) % w;
                    dx = Math.min(dx, w - dx); // wraps around the seam
                    if (Math.hypot(dx, (y - by) * squash) <= radius && canPaint(cell)) row[x] = color;
                }));
            }
        }
    }

    function planet(size = 20, color_palette = 'auto') {
        const [cloudColors, ...levels] = color_palettes.planets[color_palette].map(c => c.split('/'));
        const strip = fill => Array.from({ length: size }, () => Array(size * 2).fill(fill));
        const ground = strip(levels[0][0]);
        const clouds = strip(null);

        levels.forEach((colors, i) => {
            const below = levels[Math.max(i - 1, 0)];
            const list = i ? colors : colors.slice(1);
            if (list.length) addBlobs(ground, list, 12, size * 0.13 * 0.7 ** Math.max(i - 1, 0), c => below.includes(c));
        });

        addBlobs(clouds, cloudColors, size / 2, size * 0.09, undefined, 2);

        return { size, ground, clouds, groundColors: levels.flat(), cloudColors };
    }

    // draws one strip, one color at a time, lowest first
    function drawStrip(ctx, grid, colors, turn, size, px, range) {
        const h = px / 2;
        const first = Math.floor(turn);
        const shift = turn - first;

        colors.forEach((color, rank) => {
            const filled = (x, y) => {
                const row = grid[Math.min(Math.max(y, 0), size - 1)];
                return colors.indexOf(row[(x + first + size * 2) % (size * 2)]) >= rank;
            };

            ctx.beginPath();
            for (let y = range.y0; y < range.y1; y++) {
                for (let x = range.x0; x < range.x1; x++) {
                    const left = (x - shift) * px, top = y * px;

                    // top-left, top-right, bottom-right, bottom-left
                    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

                    if (filled(x, y)) {
                        const radii = corners.map(([sx, sy]) =>
                            filled(x + sx, y) || filled(x, y + sy) || filled(x + sx, y + sy) ? 0 : h);
                        ctx.roundRect(left, top, px, px, radii);
                    } else {
                        // round off the inside corners too
                        for (const [sx, sy] of corners) {
                            if (!filled(x + sx, y) || !filled(x, y + sy)) continue;
                            const mx = left + h, my = top + h;
                            const cornerX = mx + sx * h, cornerY = my + sy * h;
                            ctx.moveTo(mx, cornerY);
                            ctx.arcTo(cornerX, cornerY, cornerX, my, h);
                            ctx.lineTo(cornerX, cornerY);
                            ctx.closePath();
                        }
                    }
                }
            }
            ctx.fillStyle = color;
            ctx.fill();
        });
    }

    const dpr = window.devicePixelRatio || 1;
    const rand = (a, b) => a + Math.random() * (b - a);
    const parser = document.createElement('canvas').getContext('2d');
    const rgb = name => {
        parser.fillStyle = name;
        return [1, 3, 5].map(i => parseInt(parser.fillStyle.slice(i, i + 2), 16) / 255);
    };

    // a named palette, or a random one from the group
    const choose = (group, name) => color_palettes[group][name] || pick(Object.values(color_palettes[group]));
    const bodies = [];
    const camera = { x: 0, y: 0, zoom: 1, dragged: false };

    function createPlanet(name) {
    const size = 20, px = 20, display = size * px;
    const CLOUD_SCALE = 1.05;
    const W = size * 2;                    // strip width in cells
    const outer = display * CLOUD_SCALE;   // the clouds need a bigger canvas
    const pad = (outer - display) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = outer * dpr;
    canvas.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); width:${outer}px; height:${outer}px; z-index:9999`;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const MORPH_SPEED = 1; // lower = slower cloud changes
    const R = size * CLOUD_SCALE / 2; // cloud sphere radius in cells

    const layer = document.createElement('canvas');
    layer.width = layer.height = canvas.width;
    const gl = layer.getContext('webgl2');

    const program = gl.createProgram();
    for (const [type, source] of [
        [gl.VERTEX_SHADER, `#version 300 es
        void main() {
            gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1);
        }`],
        [gl.FRAGMENT_SHADER, `#version 300 es
        precision highp float;
        uniform vec4 P[24], C[24];
        uniform float cell, height, turn;
        uniform vec2 offset;
        out vec4 result;

        const float W = ${W.toFixed(1)}, R = ${R.toFixed(3)}, PLANET = ${(size / 2).toFixed(1)};
        vec4 clouds(vec2 s) { // rgb = color, a = coverage
            float field = 100.0, near = 100.0, k = 0.5;
            vec3 color = vec3(1);
            for (int i = 0; i < 24; i++) {
                if (P[i].z <= 0.0 || abs(s.y - P[i].y) > 1.3) continue; // too far to matter
                float dx = mod(s.x - P[i].x + W * 0.5, W) - W * 0.5;
                float r = min(P[i].z, P[i].w);
                vec2 q = abs(vec2(dx, s.y - P[i].y)) - P[i].zw + r;
                float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r + C[i].w;
                float h = max(k - abs(field - d), 0.0) / k;
                field = min(field, d) - h * h * k * 0.25;
                if (d < near) { near = d; color = C[i].rgb; }
            }
            return vec4(color, clamp(0.5 - field / cell, 0.0, 1.0));
        }

        void main() {
            vec2 d0 = (vec2(gl_FragCoord.x, height - gl_FragCoord.y) + offset) * cell - R;
            float dist = length(d0);
            if (dist > R + cell) { result = vec4(0); return; } // nothing out here

            // bend each row around the sphere
            float chord = sqrt(max(R * R - d0.y * d0.y, 0.0001));
            float across = asin(clamp(d0.x / chord, -1.0, 1.0)) / 3.14159265 * W * 0.5;
            float y = d0.y / ${CLOUD_SCALE.toFixed(3)} + PLANET;

            vec4 front = clouds(vec2(turn + W * 0.25 + across, y));
            vec4 color = vec4(front.rgb * front.a, front.a);

            // far side shows only where the planet doesn't block it
            float open = clamp((dist - PLANET) / cell + 0.5, 0.0, 1.0);
            if (open > 0.0) {
                vec4 back = clouds(vec2(turn + W * 0.75 - across, y));
                color += vec4(back.rgb * 0.7, 1.0) * back.a * open * (1.0 - color.a);
            }

            // shadow on the planet, under the clouds
            if (open < 1.0 && color.a < 1.0) {
                vec2 q = d0 - 0.4;
                float c2 = sqrt(max(R * R - q.y * q.y, 0.0001));
                float a2 = asin(clamp(q.x / c2, -1.0, 1.0)) / 3.14159265 * W * 0.5;
                float shade = clouds(vec2(turn + W * 0.25 + a2, q.y / ${CLOUD_SCALE.toFixed(3)} + PLANET)).a;
                color.a += 0.25 * shade * (1.0 - open) * (1.0 - color.a);
            }

            result = color * clamp((R - dist) / cell + 0.5, 0.0, 1.0);
        }`]
    ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const loc = name => gl.getUniformLocation(program, name);

    function makeClouds(colors) {
        const puffs = [];
        for (let n = 0; n < 8; n++) {
            const x = rand(0, W), row = Math.floor(rand(1, size - 3)), color = rgb(pick(colors));
            for (let i = 0; i < 3; i++) {
                puffs.push({
                    x: x + rand(-2, 2), y: row + i + 0.5, w: rand(1, 2.5),
                    phase: rand(0, 6.28), speed: rand(0.04, 0.09), color
                });
            }
        }
        return puffs;
    }

    function renderClouds(puffs, t, turn) {
        const shapes = [], colors = [];
        for (const c of puffs) {
            const a = t * MORPH_SPEED * c.speed + c.phase;
            const half = c.w * Math.max(0, Math.min(1, Math.sin(a) + 0.7));
            shapes.push(c.x + Math.sin(a * 0.6) * 1.5, c.y, half, Math.min(0.5, half));
            colors.push(...c.color, Math.max(0, 0.5 - half));
        }
        gl.uniform4fv(loc('P'), shapes);
        gl.uniform4fv(loc('C'), colors);
        gl.uniform1f(loc('turn'), turn);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    let visible = { left: 0, top: 0, right: outer, bottom: outer }; // part of the planet on screen

    function drawGround(p, turn) {
        ctx.save();
        ctx.translate(pad, pad);
        ctx.beginPath();
        ctx.arc(display / 2, display / 2, display / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = p.groundColors[0];
        ctx.fillRect(0, 0, display, display);
        drawStrip(ctx, p.ground, p.groundColors, turn, size, px, {
            x0: Math.max(0, Math.floor((visible.left - pad) / px)),
            x1: Math.min(size + 1, Math.ceil((visible.right - pad) / px) + 1),
            y0: Math.max(0, Math.floor((visible.top - pad) / px)),
            y1: Math.min(size, Math.ceil((visible.bottom - pad) / px))
        });
        ctx.restore();
    }

    function newPlanet(name) {
        const p = planet(size, name);
        p.puffs = makeClouds(p.cloudColors);
        return p;
    }

    const current = newPlanet(color_palettes.planets[name] ? name : pick(Object.keys(color_palettes.planets)));

    function renderPlanet(t) {
        ctx.clearRect(0, 0, outer, outer);
        drawGround(current, (t * 0.7) % W);
        renderClouds(current.puffs, t, (t * 1.0) % W);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(layer, 0, 0);
        ctx.restore();
    }

    return {
        el: canvas, context: gl, render: renderPlanet, color: () => current.groundColors[0], scale: CLOUD_SCALE,
        // left/top: where the canvas starts inside the planet's box, in screen pixels
        setView: (width, height, left, top, d) => {
            const q = Math.min(dpr, 2);
            const w = Math.round(width * q), h = Math.round(height * q);
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = layer.width = w;
                canvas.height = layer.height = h;
                gl.viewport(0, 0, w, h);
            }
            const k = d * q / outer;
            ctx.setTransform(k, 0, 0, k, -left * q, -top * q);
            gl.uniform1f(loc('cell'), size * CLOUD_SCALE / (d * q));
            gl.uniform1f(loc('height'), h);
            gl.uniform2f(loc('offset'), left * q, top * q);
            const unit = outer / d;
            visible = { left: left * unit, top: top * unit,
                        right: (left + width) * unit, bottom: (top + height) * unit };
        }
    };
    }

    // ---- moon ----
    const MOON_PERIOD = 40; // seconds per rotation

    function moon(diameter, name) {
        const palette = choose('moons', name);
        const [base, ...spots] = palette;
        const moonCanvas = document.createElement('canvas');
        moonCanvas.width = moonCanvas.height = diameter * dpr;
        moonCanvas.style.cssText = `width:${diameter}px; height:${diameter}px`;

        const moonCtx = moonCanvas.getContext('2d');
        moonCtx.scale(dpr, dpr);

        const circle = (x, y, r, color) => {
            moonCtx.beginPath();
            moonCtx.arc(x, y, r, 0, Math.PI * 2);
            moonCtx.fillStyle = color;
            moonCtx.fill();
        };

        // spots live on a wrapping strip, 2 faces wide, generated once
        const r = diameter / 2, strip = diameter * 2;
        const marks = Array.from({ length: 28 }, () => ({
            x: rand(0, strip), y: rand(0, diameter),
            r: rand(0.04, 0.14) * diameter, color: pick(spots)
        }));

        moonCanvas.setRes = res => {
            moonCanvas.width = moonCanvas.height = res;
            moonCtx.setTransform(res / diameter, 0, 0, res / diameter, 0, 0);
        };
        moonCanvas.color = () => palette[0];
        moonCanvas.render = seconds => {
            const turn = seconds / MOON_PERIOD * strip;

            moonCtx.clearRect(0, 0, diameter, diameter);
            moonCtx.save();
            circle(r, r, r, base);
            moonCtx.clip(); // keep the spots on the moon

            for (const m of marks) {
                const x = ((m.x - turn) % strip + strip) % strip;
                circle(x, m.y, m.r, m.color);
                circle(x - strip, m.y, m.r, m.color); // covers the seam
            }

            moonCtx.restore();
        };

        return moonCanvas;
    }

    // ---- star ----

    function star(diameter, name) {
        const starCanvas = document.createElement('canvas');
        starCanvas.width = starCanvas.height = diameter * dpr;
        const g = starCanvas.getContext('webgl2');

        const prog = g.createProgram();
        for (const [type, source] of [
            [g.VERTEX_SHADER, `#version 300 es
            void main() {
                gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1);
            }`],
            [g.FRAGMENT_SHADER, `#version 300 es
            precision highp float;
            uniform vec3 S[18], F[12], colors[4];
            uniform float res, turn, pulse;
            out vec4 result;
            float cell;

            float smin(float a, float b, float k) {
                float h = max(k - abs(a - b), 0.0) / k;
                return min(a, b) - h * h * k * 0.25;
            }
            float cover(float d) { return clamp(0.5 - d / cell, 0.0, 1.0); }
            vec4 over(vec4 under, vec3 color, float a) { return vec4(color * a, a) + under * (1.0 - a); }

            void main() {
                cell = 32.0 / res; // the star's radius is 10 cells
                vec2 p = (gl_FragCoord.xy - res * 0.5) * cell;
                float dist = length(p);

                // stepped glow rings
                vec4 col = over(vec4(0), colors[0], 0.10 * cover(dist - 13.5 - pulse * 0.5));
                col = over(col, colors[0], 0.22 * cover(dist - 11.5 - pulse * 0.3));

                // flares melt out of the rim and pinch off
                float field = dist - 10.0;
                for (int i = 0; i < 12; i++) field = smin(field, length(p - F[i].xy) - F[i].z, 1.6);
                col = over(col, colors[0], cover(field));

                // surface: two layers of merging blobs on a wrapping strip
                vec2 s = vec2(p.x + turn, p.y);
                float spots = 100.0, hot = 100.0;
                for (int i = 0; i < 18; i++) {
                    float dx = mod(s.x - S[i].x + 20.0, 40.0) - 20.0;
                    float d = length(vec2(dx, s.y - S[i].y)) - S[i].z;
                    if (i < 12) spots = smin(spots, d, 1.2);
                    else hot = smin(hot, d, 1.2);
                }
                vec3 surface = mix(colors[1], colors[2], cover(spots));
                surface = mix(surface, colors[3], cover(hot));
                result = over(col, surface, cover(dist - 10.0));
            }`]
        ]) {
            const shader = g.createShader(type);
            g.shaderSource(shader, source);
            g.compileShader(shader);
            if (!g.getShaderParameter(shader, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(shader));
            g.attachShader(prog, shader);
        }
        g.linkProgram(prog);
        g.useProgram(prog);
        const at = name => g.getUniformLocation(prog, name);
        g.uniform1f(at('res'), starCanvas.width);

        const colors = choose('stars', name);
        g.uniform3fv(at('colors'), colors.flatMap(rgb));

        const cells = Array.from({ length: 18 }, (_, i) => ({
            x: rand(0, 40), y: rand(-9, 9), r: i < 12 ? rand(0.8, 2) : rand(0.4, 1.3),
            phase: rand(0, 6.28), speed: rand(0.15, 0.4)
        }));
        const flares = Array.from({ length: 6 }, (_, i) => ({
            angle: i + rand(0, 0.7), phase: Math.random(), speed: rand(0.05, 0.1)
        }));

        starCanvas.setRes = res => {
            starCanvas.width = starCanvas.height = res;
            g.viewport(0, 0, res, res);
            g.uniform1f(at('res'), res);
        };
        starCanvas.color = () => colors[1];
        starCanvas.render = t => {
            g.uniform3fv(at('S'), cells.flatMap(c => [
                c.x + Math.sin(t * c.speed + c.phase),
                c.y + Math.cos(t * c.speed * 0.8 + c.phase),
                c.r * (1 + 0.35 * Math.sin(t * c.speed * 1.3 + c.phase))
            ]));
            // each flare is a root on the rim plus a tip that drifts away
            g.uniform3fv(at('F'), flares.flatMap(f => {
                const life = (t * f.speed + f.phase) % 1;
                const r = Math.sin(life * Math.PI) * 1.9 - 0.5;
                const x = Math.cos(f.angle), y = Math.sin(f.angle), far = 9.8 + life * 4;
                return [x * 9.5, y * 9.5, r, x * far, y * far, r * 0.8];
            }));
            g.uniform1f(at('turn'), (t * 0.5) % 40);
            g.uniform1f(at('pulse'), Math.sin(t * 1.2));
            g.drawArrays(g.TRIANGLES, 0, 3);
        };

        starCanvas.context = g;
        return starCanvas;
    }

    // ---- background stars ----
    const sky = document.createElement('canvas');
    sky.style.cssText = 'position:fixed; inset:0; width:100%; height:100%; z-index:-1; pointer-events:none';
    document.body.appendChild(sky);
    const skyCtx = sky.getContext('2d');
    const dots = [];
    const starfield = (count = 160) => dots.splice(0, dots.length, ...Array.from({ length: count }, (_, i) => ({
        x: Math.random(), y: Math.random(), sparkle: i < 10,
        r: i < 10 ? rand(4, 7) : rand(0.6, 1.8),
        phase: rand(0, 6.28), speed: rand(0.5, 2)
    })));

    (function twinkle(ms) {
        const w = innerWidth, h = innerHeight;
        if (sky.width !== w * dpr || sky.height !== h * dpr) {
            sky.width = w * dpr;
            sky.height = h * dpr;
        }
        skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        skyCtx.clearRect(0, 0, w, h);
        skyCtx.fillStyle = 'white';

        for (const d of dots) {
            const x = d.x * w, y = d.y * h, r = d.r;
            skyCtx.globalAlpha = 0.6 + 0.4 * Math.sin(ms / 1000 * d.speed + d.phase);
            skyCtx.beginPath();
            if (d.sparkle) {
                skyCtx.moveTo(x, y - r);
                for (const [ex, ey] of [[r, 0], [0, r], [-r, 0], [0, -r]]) {
                    skyCtx.quadraticCurveTo(x, y, x + ex, y + ey);
                }
            } else {
                skyCtx.arc(x, y, r, 0, Math.PI * 2);
            }
            skyCtx.fill();
        }
        // far away objects turn into twinkling points
        for (const b of bodies) {
            const { x, y, d, fade } = b.screen;
            if (fade >= 1) continue;
            skyCtx.globalAlpha = (1 - fade) * (0.8 + 0.2 * Math.sin(ms / 400 + b.x));
            skyCtx.fillStyle = b.color();
            skyCtx.beginPath();
            skyCtx.arc(x, y, Math.max(0.9, Math.min(5, d * 0.3)), 0, Math.PI * 2);
            skyCtx.fill();
        }
        requestAnimationFrame(twinkle);
    })(0);

    // ---- shared setup for a full-canvas shader ----
    function shaderCanvas(width, fragment) {
        const el = document.createElement('canvas');
        el.width = el.height = width * dpr;
        const g = el.getContext('webgl2');
        const prog = g.createProgram();
        for (const [type, source] of [
            [g.VERTEX_SHADER, `#version 300 es
            void main() {
                gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1);
            }`],
            [g.FRAGMENT_SHADER, `#version 300 es
            precision highp float;
            uniform float res, t;
            out vec4 result;
            vec4 over(vec4 under, vec3 color, float a) { return vec4(color * a, a) + under * (1.0 - a); }
            ${fragment}`]
        ]) {
            const shader = g.createShader(type);
            g.shaderSource(shader, source);
            g.compileShader(shader);
            if (!g.getShaderParameter(shader, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(shader));
            g.attachShader(prog, shader);
        }
        g.linkProgram(prog);
        g.useProgram(prog);
        const at = name => g.getUniformLocation(prog, name);
        g.uniform1f(at('res'), el.width);
        const draw = seconds => {
            g.uniform1f(at('t'), seconds);
            g.drawArrays(g.TRIANGLES, 0, 3);
        };
        return { el, g, at, draw };
    }

    function createHole(name) {
    // ---- black hole: cloud-style streaks spiralling in ----
    const hole = shaderCanvas(300, `
    uniform vec4 P[20]; // angle, radius, half length, half thickness
    uniform vec3 colors[3]; // hot, middle, outer
    void main() {
        float cell = 8.0 / res;
        vec2 p = (gl_FragCoord.xy - res * 0.5) * cell;
        float rho = length(p), a = atan(p.y, p.x);

        float field = 100.0;
        for (int i = 0; i < 20; i++) {
            if (P[i].w <= 0.0) continue;
            float along = (mod(a - P[i].x + 3.14159265, 6.2831853) - 3.14159265) * rho;
            float r = min(P[i].z, P[i].w);
            vec2 q = abs(vec2(along, rho - P[i].y)) - P[i].zw + r;
            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
            float h = max(0.35 - abs(field - d), 0.0) / 0.35;
            field = min(field, d) - h * h * 0.0875;
        }

        // hotter the closer it gets
        vec3 gas = rho < 1.7 ? colors[0] : rho < 2.5 ? colors[1] : colors[2];
        vec4 col = over(vec4(0), gas, clamp(0.5 - field / cell, 0.0, 1.0));
        col = over(col, colors[1], clamp(0.5 - (rho - 1.22) / cell, 0.0, 1.0));
        col = over(col, vec3(0), clamp(0.5 - (rho - 1.12) / cell, 0.0, 1.0));
        result = col;
    }`);
    document.body.appendChild(hole.el);
    const colors = choose('holes', name);
    hole.g.uniform3fv(hole.at('colors'), colors.flatMap(rgb));

    const streaks = Array.from({ length: 20 }, (_, i) => ({ phase: (i + Math.random()) / 20, angle: i * 2.4 }));

    function renderHole(s) {
        hole.g.uniform4fv(hole.at('P'), streaks.flatMap(k => {
            const life = (s * 0.06 + k.phase) % 1;           // 0 = far out, 1 = swallowed
            const radius = 3.6 - 2.5 * life;
            const size = Math.sin(life * Math.PI);
            return [(k.angle + s * 0.25 + life * life * 7) % 6.2832, radius,
                    size * (0.5 + life * 1.4), size * 0.24];
        }));
        hole.draw(0);
    }

    return {
        el: hole.el, context: hole.g, render: renderHole, color: () => colors[1],
        setRes: res => {
            hole.el.width = hole.el.height = res;
            hole.g.viewport(0, 0, res, res);
            hole.g.uniform1f(hole.at('res'), res);
        }
    };
    }

    function createNebula(name) {
    // ---- nebula: one full-screen shader, small until you fly in ----

    const nebula = shaderCanvas(1, `
    uniform vec3 B[24], colors[3];
    uniform vec2 center, focus;
    uniform float unit, depth, height;

    void main() {
        vec2 screen = vec2(gl_FragCoord.x, height - gl_FragCoord.y);
        vec4 col = vec4(0);

        for (int layer = 0; layer < 3; layer++) {
            // nearer layers grow faster, which gives parallax
            float f = 1.0 + depth * float(layer) * 0.45;
            float scale = unit * f;
            vec2 p = (screen - focus - (center - focus) * f) / scale;
            // edges turn wispy once you're inside
            p += depth * 0.35 * sin(p.yx * 2.3 + t * 0.2 + float(layer) * 2.0);

            float field = 100.0;
            for (int i = layer * 8; i < layer * 8 + 8; i++) {
                float d = length(p - B[i].xy) - B[i].z;
                float h = max(2.0 - abs(field - d), 0.0) / 2.0;
                field = min(field, d) - h * h * 0.5;
            }
            col = over(col, colors[layer], mix(0.3, 0.13, depth) * clamp(0.5 - field * scale, 0.0, 1.0));
        }
        result = col;
    }`);
    const nebulaColors = choose('nebulas', name);
    nebula.g.uniform3fv(nebula.at('colors'), nebulaColors.flatMap(rgb));
    const wisps = Array.from({ length: 24 }, (_, i) => {
        const layer = Math.floor(i / 8), along = rand(-5, 5) * (1 - layer * 0.25);
        return { x: along, y: along * 0.4 + rand(-2, 2), r: rand(1.4, 2.6) - layer * 0.5, phase: rand(0, 6.28) };
    });
    nebula.el.style.cssText = 'position:fixed; inset:0; width:100%; height:100%; z-index:-1; pointer-events:none';
    document.body.appendChild(nebula.el);

    let inside = false, progress = 0, last = 0;
    const FLY_TIME = 2.5; // seconds to fly in or out

    function drift(s, spot) {
        const step = Math.min(0.05, s - last) / FLY_TIME;
        progress = Math.max(0, Math.min(1, progress + (inside ? step : -step)));
        const depth = progress * progress * (3 - 2 * progress); // ease in and out
        last = s;

        const q = Math.min(dpr, 1.5); // full screen is expensive, so cap it
        const w = Math.round(innerWidth * q), h = Math.round(innerHeight * q);
        if (nebula.el.width !== w || nebula.el.height !== h) {
            nebula.el.width = w;
            nebula.el.height = h;
            nebula.g.viewport(0, 0, w, h);
        }
        const corner = spot.d * q;
        // zoom about one fixed point so nothing appears to pan
        const x0 = spot.x * q, y0 = spot.y * q;
        const u0 = corner / 20, u1 = Math.max(Math.hypot(w, h) / 9, u0 * 1.5);
        const fx = (u1 * x0 - u0 * w / 2) / (u1 - u0);
        const fy = (u1 * y0 - u0 * h / 2) / (u1 - u0);
        const unit = u0 * (u1 / u0) ** depth;
        nebula.g.uniform2f(nebula.at('focus'), fx, fy);
        nebula.g.uniform2f(nebula.at('center'), fx + (x0 - fx) * unit / u0, fy + (y0 - fy) * unit / u0);
        nebula.g.uniform1f(nebula.at('unit'), unit);
        nebula.g.uniform1f(nebula.at('depth'), depth);
        nebula.g.uniform1f(nebula.at('height'), h);
        nebula.g.uniform3fv(nebula.at('B'), wisps.flatMap(c => [
            c.x + Math.sin(s * 0.12 + c.phase),
            c.y + Math.cos(s * 0.09 + c.phase),
            c.r * (1 + 0.25 * Math.sin(s * 0.15 + c.phase * 2))
        ]));
        const seen = Math.max(spot.fade, depth);
        const reach = spot.d * 0.55; // the blobs never get further than this
        const onScreen = depth > 0 || (spot.x + reach > 0 && spot.x - reach < innerWidth
                                    && spot.y + reach > 0 && spot.y - reach < innerHeight);
        const shown = seen > 0 && onScreen;
        nebula.el.style.display = shown ? '' : 'none';
        nebula.el.style.opacity = seen;
        if (shown) {
            // while small, only shade the box around the nebula, not the whole screen
            const g = nebula.g;
            if (depth === 0) {
                g.enable(g.SCISSOR_TEST);
                g.scissor(Math.floor((spot.x - reach) * q), Math.floor(h - (spot.y + reach) * q),
                          Math.ceil(reach * 2 * q), Math.ceil(reach * 2 * q));
            } else {
                g.disable(g.SCISSOR_TEST);
            }
            nebula.draw(s % 628.3185);
        }
    }

    return {
        context: nebula.g, element: nebula.el, color: () => nebulaColors[1], frame: drift,
        enter: () => inside = true,
        exit: () => inside = false,
        get inside() { return inside; }
    };
    }

    // ---- public API ----
    // x, y are world positions (0, 0 is the middle of the screen at the start), size is a diameter
    function add(part, { x = 0, y = 0, size }, zIndex) {
        const body = { ...part, x, y, size: size * (part.scale || 1), res: 0,
                       screen: { x: 0, y: 0, d: 0, fade: 0 } };
        if (body.el) {
            Object.assign(body.el.style, { position: 'fixed', left: '0', top: '0', zIndex, display: 'none' });
            document.body.appendChild(body.el);
        }
        bodies.push(body);

        const handle = {
            get x() { return body.x; }, set x(v) { body.x = v; },
            get y() { return body.y; }, set y(v) { body.y = v; },
            get size() { return body.size / (part.scale || 1); }, set size(v) { body.size = v * (part.scale || 1); },
            remove() {
                const index = bodies.indexOf(body);
                if (index < 0) return;
                bodies.splice(index, 1);
                (body.el || body.element).remove();
                body.context?.getExtension('WEBGL_lose_context')?.loseContext();
            }
        };
        if (part.enter) {
            body.handle = Object.defineProperty(handle, 'inside', { get: () => part.inside });
            Object.assign(handle, { enter: part.enter, exit: part.exit });
        }
        return handle;
    }

    const flying = () => bodies.some(b => b.enter && b.handle.inside);

    // click a nebula to fly in, click anywhere to fly out
    addEventListener('click', e => {
        const active = bodies.find(b => b.enter && b.handle.inside);
        if (active) return active.exit();
        if (e.target.tagName === 'CANVAS' || camera.dragged) return;
        bodies.find(b => b.enter && b.screen.fade > 0.5
            && Math.hypot(e.clientX - b.screen.x, e.clientY - b.screen.y) < b.screen.d * 0.35)?.enter();
    }, true);

    window.Space = {
        palettes: color_palettes,
        camera,
        starfield,
        planet: ({ palette, size = 400, ...at } = {}) => add(createPlanet(palette), { size, ...at }, 9999),
        moon: ({ palette, size = 90, ...at } = {}) => {
            const el = moon(size, palette);
            return add({ el, render: el.render, setRes: el.setRes, color: el.color }, { size, ...at }, 10000);
        },
        star: ({ palette, size = 160, ...at } = {}) => {
            const el = star(size, palette);
            // the canvas is bigger than the disc, to leave room for flares and glow
            return add({ el, context: el.context, render: el.render, setRes: el.setRes, color: el.color, scale: 1.6 },
                       { size, ...at }, 9998);
        },
        blackHole: ({ palette, size = 300, ...at } = {}) => add(createHole(palette), { size, ...at }, 9998),
        nebula: ({ palette, size = 520, ...at } = {}) => add(createNebula(palette), { size, ...at })
    };

    let tick = 0;
    function view(ms) {
        tick++;
        const maxRes = Math.min(2048, Math.ceil(Math.max(innerWidth, innerHeight) * dpr * 1.25));

        bodies.forEach((b, i) => {
            const d = b.size * camera.zoom;
            const x = innerWidth / 2 + (b.x - camera.x) * camera.zoom;
            const y = innerHeight / 2 + (b.y - camera.y) * camera.zoom;
            const k = Math.max(0, Math.min(1, (d - 8) / 24));
            const fade = k * k * (3 - 2 * k); // 0 = a point of light, 1 = fully detailed
            b.screen = { x, y, d, fade };
            if (!b.el) return b.frame(ms / 1000, b.screen);

            const visible = fade > 0 && x + d / 2 > 0 && x - d / 2 < innerWidth
                                     && y + d / 2 > 0 && y - d / 2 < innerHeight;
            b.el.style.display = visible ? '' : 'none';
            if (!visible) return;

            b.el.style.opacity = fade;
            if (b.setView) {
                // cover only the on-screen part, in 32px steps to avoid constant resizing
                const boxX = x - d / 2, boxY = y - d / 2;
                const x0 = Math.floor(Math.max(0, boxX)), y0 = Math.floor(Math.max(0, boxY));
                const step = v => Math.ceil(v / 32) * 32;
                const width = step(Math.min(innerWidth, boxX + d) - x0);
                const height = step(Math.min(innerHeight, boxY + d) - y0);
                b.el.style.width = width + 'px';
                b.el.style.height = height + 'px';
                b.el.style.transform = `translate(${x0}px, ${y0}px)`;
                b.setView(width, height, x0 - boxX, y0 - boxY, d);
                b.res = 1;
                // redraw every frame: the view may have moved
                b.render(ms / 1000);
                return;
            }
            b.el.style.width = b.el.style.height = d + 'px';
            b.el.style.transform = `translate(${x - d / 2}px, ${y - d / 2}px)`;

            // resolution moves in steps so canvases aren't resized every frame
            const want = Math.max(32, d * dpr);
            const res = Math.min(maxRes, Math.round(2 ** (Math.ceil(Math.log2(want) * 3) / 3)));
            const resized = res !== b.res;
            if (resized) b.setRes(b.res = res);

            // small objects redraw less often
            if (resized || d > 140 || (tick + i) % 3 === 0) b.render(ms / 1000);
        });
        requestAnimationFrame(view);
    }
    view(0);

    // scroll or pinch to zoom, drag to move
    function zoomAt(px, py, factor) {
        const zoom = Math.max(0.01, Math.min(6, camera.zoom * factor));
        const shift = 1 / camera.zoom - 1 / zoom; // keeps the point under the cursor still
        camera.x += (px - innerWidth / 2) * shift;
        camera.y += (py - innerHeight / 2) * shift;
        camera.zoom = zoom;
    }
    document.documentElement.style.touchAction = 'none';
    document.documentElement.style.overflow = 'hidden';
    addEventListener('wheel', e => {
        e.preventDefault();
        if (!flying()) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });

    const fingers = new Map();
    let travelled = 0;
    addEventListener('pointerdown', e => {
        if (!fingers.size) { travelled = 0; camera.dragged = false; }
        fingers.set(e.pointerId, e);
    });
    addEventListener('pointermove', e => {
        const last = fingers.get(e.pointerId);
        if (!last || flying()) return;
        const other = [...fingers.values()].find(f => f.pointerId !== e.pointerId);
        const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
        travelled += Math.hypot(dx, dy);
        if (travelled > 6) camera.dragged = true;

        if (other) { // pinch
            const before = Math.hypot(last.clientX - other.clientX, last.clientY - other.clientY);
            const after = Math.hypot(e.clientX - other.clientX, e.clientY - other.clientY);
            zoomAt((e.clientX + other.clientX) / 2, (e.clientY + other.clientY) / 2, after / (before || 1));
        }
        camera.x -= dx / camera.zoom / fingers.size;
        camera.y -= dy / camera.zoom / fingers.size;
        fingers.set(e.pointerId, e);
    });
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => fingers.delete(e.pointerId));
})();