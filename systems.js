(() => {
    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const title = document.querySelector('h1');
    const left = document.querySelector('#left');
    const right = document.querySelector('#right');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const TIMES = { plot: 0.9, spool: 0.7, warp: 2.2 };
    const TYPES = ['moon', 'planet', 'star system', 'star cluster', 'galactic neighborhood'];
    const stars = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8 }));
    const nodes = new Map();

    let W, H, root, here, flight = null, angle = 0, last = performance.now();

    // ---- map ----------------------------------------------------------------
    function build(node, parent, x, y) {
        node.parent = parent;
        node.key = !parent ? '' : (parent.key ? parent.key + '/' : '') + encodeURIComponent(node.name);
        node.x = x;
        node.y = y;
        nodes.set(node.key, node);
        const kids = node.children ?? [];
        kids.forEach((kid, i) => {
            const a = (i / kids.length) * Math.PI * 2 + node.key.length;
            build(kid, node, x + Math.cos(a) * 2600, y + Math.sin(a) * 2600);
        });
        // how deep you have to go to reach a file decides how big this place is
        node.depth = node.children ? 1 + Math.max(0, ...kids.map(k => k.depth)) : 0;
    }

    const type = n => (n === root ? 'station' : TYPES[Math.min(n.depth, TYPES.length - 1)]);
    const radius = n => (n === root ? 40 : [14, 38, 50, 66, 84][Math.min(n.depth, 4)]);
    const label = n => (n === root ? 'Station' : n.name);
    const fromHash = () => nodes.get(location.hash.replace(/^#\/?/, '')) ?? root;

    // ---- interface ----------------------------------------------------------
    function button(side, key, text, action) {
        const b = document.createElement('button');
        const k = document.createElement('kbd');
        k.textContent = key;
        b.append(k, text);
        b.dataset.key = key;
        b.onclick = action;
        side.append(b);
    }

    const go = n => { location.hash = '/' + n.key; };

    function showMenu() {
        left.replaceChildren();
        right.replaceChildren();
        title.textContent = here === root ? 'Orbiting the station' : `Orbiting ${here.name}, a ${type(here)}`;
        if (here.parent) button(left, '⌫', `Back to ${label(here.parent)}`, () => go(here.parent));
        (here.children ?? []).forEach((kid, i) => {
            button(i % 2 ? left : right, i < 9 ? String(i + 1) : '•', kid.name, () => go(kid));
        });
        if (!here.children) {
            const url = 'assets/' + here.key.split('/').join('/');
            button(right, '↵', 'Open file', () => { location.href = url; });
        }
    }

    // ---- flight -------------------------------------------------------------
    const orbitPoint = (n, a) => ({ x: n.x + Math.cos(a) * (radius(n) + 55), y: n.y + Math.sin(a) * (radius(n) + 55) });

    function travel(to) {
        if (flight) arrive();
        if (to === here) return;
        if (reduced.matches) { here = to; showMenu(); return; }
        const p0 = orbitPoint(here, angle);
        const dist = Math.hypot(to.x - p0.x, to.y - p0.y);
        const dx = (to.x - p0.x) / dist, dy = (to.y - p0.y) / dist;
        const end = Math.atan2(-dx, dy);
        const p2 = orbitPoint(to, end);
        const c = { x: p2.x - dx * dist * 0.4, y: p2.y - dy * dist * 0.4 };
        flight = { from: here, to, p0, c, p2, end, t: 0, heading: angle + Math.PI / 2 };
        left.replaceChildren();
        right.replaceChildren();
        title.textContent = `Course set for ${label(to)}. Click or press Esc to skip.`;
    }

    function arrive() {
        here = flight.to;
        angle = flight.end;
        flight = null;
        showMenu();
    }

    const curve = ({ p0, c, p2 }, s) => ({
        x: (1 - s) ** 2 * p0.x + 2 * (1 - s) * s * c.x + s ** 2 * p2.x,
        y: (1 - s) ** 2 * p0.y + 2 * (1 - s) * s * c.y + s ** 2 * p2.y,
    });

    // ---- drawing ------------------------------------------------------------
    function circle(x, y, r, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    function body(n, x, y, time) {
        const r = radius(n);
        if (n === root) {
            ctx.strokeStyle = '#9fb0e8';
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            for (let i = 0; i < 4; i++) {
                const a = time * 0.2 + (i * Math.PI) / 2;
                ctx.moveTo(x, y);
                ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
            }
            ctx.stroke();
            circle(x, y, 12, '#e8ecff');
        } else if (n.depth < 2) {
            circle(x, y, r, n.depth ? '#4fb3a5' : '#aab0c4');
            circle(x + r * 0.25, y + r * 0.25, r * 0.65, '#00000030');
        } else {
            // a sun, with more orbiting lights the deeper the folder goes
            circle(x, y, r * 0.4, '#ffd27a');
            for (let i = 0; i < n.depth * 3; i++) {
                const d = r * (0.6 + (0.5 * i) / (n.depth * 3));
                const a = i * 2.4 + time * (0.5 - i * 0.03);
                circle(x + Math.cos(a) * d, y + Math.sin(a) * d, 3, '#c9b6ff');
            }
        }
        ctx.fillStyle = '#e8ecff';
        ctx.textAlign = 'center';
        ctx.fillText(label(n), x, y + r + 20, 220);
    }

    function ship(x, y, heading, thrust) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(heading);
        if (thrust) circle(-12, 0, 3 + thrust * 7, '#6fe0ff99');
        ctx.fillStyle = '#ffc45c';
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(-11, 9);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-11, -9);
        ctx.fill();
        ctx.restore();
    }

    function frame(now) {
        const dt = Math.min((now - last) / 1000, 0.1);
        const time = now / 1000;
        last = now;

        let pos, cam, heading, speed = 0, thrust = 0, dir = 0, lineFrom = 0, lineTo = 0;

        if (flight) {
            const f = flight;
            f.t += dt;
            const spool = f.t - TIMES.plot;
            const s = Math.min(Math.max((spool - TIMES.spool) / TIMES.warp, 0), 1);
            const e = s * s * s * (s * (s * 6 - 15) + 10);
            speed = 16 * s * s * (1 - s) * (1 - s);
            pos = curve(f, e);
            cam = {
                x: pos.x + (f.from.x - f.p0.x) * (1 - e) + (f.to.x - f.p2.x) * e,
                y: pos.y + (f.from.y - f.p0.y) * (1 - e) + (f.to.y - f.p2.y) * e,
            };
            // tangent of the curve
            dir = Math.atan2((1 - e) * (f.c.y - f.p0.y) + e * (f.p2.y - f.c.y), (1 - e) * (f.c.x - f.p0.x) + e * (f.p2.x - f.c.x));
            const turn = Math.atan2(Math.sin(dir - f.heading), Math.cos(dir - f.heading));
            heading = f.heading + turn * Math.min(f.t / TIMES.plot, 1);
            thrust = s > 0 ? speed : Math.min(Math.max(spool / TIMES.spool, 0), 1);
            lineFrom = e;
            lineTo = Math.min(f.t / TIMES.plot, 1);
            if (s === 1) arrive();
        }
        if (!flight) {
            angle += dt * 0.5;
            pos = orbitPoint(here, angle);
            cam = here;
            heading = angle + Math.PI / 2;
        }

        const sx = p => p.x - cam.x + W / 2;
        const sy = p => p.y - cam.y + H / 2;
        const wrap = (v, size) => ((v % size) + size) % size;

        ctx.clearRect(0, 0, W, H);
        ctx.lineCap = 'round';
        for (const star of stars) {
            const x = wrap(star.x * W - cam.x * star.z * 0.3, W);
            const y = wrap(star.y * H - cam.y * star.z * 0.3, H);
            const len = 1 + speed * 240 * star.z;
            ctx.strokeStyle = `rgba(210, 225, 255, ${star.z})`;
            ctx.lineWidth = star.z * 2;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - Math.cos(dir) * len, y - Math.sin(dir) * len);
            ctx.stroke();
        }

        ctx.font = '15px system-ui, sans-serif';
        if (flight) {
            body(flight.from, sx(flight.from), sy(flight.from), time);
            body(flight.to, sx(flight.to), sy(flight.to), time);
            ctx.strokeStyle = '#ffc45c';
            ctx.lineWidth = 2;
            ctx.setLineDash([3, 9]);
            ctx.beginPath();
            for (let i = 0; i <= 80; i++) {
                const p = curve(flight, lineFrom + (Math.max(lineTo - lineFrom, 0) * i) / 80);
                ctx.lineTo(sx(p), sy(p));
            }
            ctx.stroke();
            ctx.setLineDash([]);
        } else {
            body(here, sx(here), sy(here), time);
        }
        ship(sx(pos), sy(pos), heading, thrust);
        requestAnimationFrame(frame);
    }

    // ---- input and startup --------------------------------------------------
    function resize() {
        const dpr = devicePixelRatio || 1;
        W = innerWidth;
        H = innerHeight;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    addEventListener('resize', resize);
    addEventListener('hashchange', () => root && travel(fromHash()));
    canvas.addEventListener('click', () => flight && arrive());
    addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Escape' && flight) return arrive();
        const key = e.key === 'Backspace' ? '⌫' : e.key;
        document.querySelector(`button[data-key="${CSS.escape(key)}"]`)?.click();
    });

    fetch('tree.json', { cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(tree => {
            root = tree;
            build(root, null, 0, 0);
            here = fromHash();
            resize();
            showMenu();
            requestAnimationFrame(frame);
        })
        .catch(err => {
            console.error(err);
            title.textContent = "Couldn't load tree.json. Run node tree.mjs and serve this folder over http.";
        });
})();

(function generator() {
})();