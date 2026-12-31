// press T to run; keep the tab visible and don't touch anything
(function stressTest() {
    const dpr = window.devicePixelRatio || 1;
    const layer = (css) => {
        const el = document.createElement('canvas');
        el.style.cssText = 'position:fixed; inset:0; width:100%; height:100%; ' + css;
        document.body.appendChild(el);
        return el;
    };
    const stage = layer('z-index:15000; display:none');
    const ctx = stage.getContext('2d');
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed; top:8px; right:8px; margin:0; padding:8px; color:white; background:#000c; font:12px monospace; z-index:20000; display:none';
    document.body.appendChild(box);
    let running = false;

    // times frames for 3s after a 1s warm-up, calling draw() every frame
    function measure(draw) {
        return new Promise(done => {
            const frames = [];
            let start, last;
            requestAnimationFrame(function frame(now) {
                if (start === undefined) start = now;
                else if (now - start > 1000) frames.push(now - last);
                last = now;
                draw(now / 1000);
                if (now - start < 4000) return requestAnimationFrame(frame);
                frames.sort((a, b) => a - b);
                done({
                    fps: 1000 * frames.length / frames.reduce((a, b) => a + b, 0),
                    slow: frames[Math.floor(frames.length * 0.95)]
                });
            });
        });
    }

    async function run() {
        running = true;
        box.style.display = 'block';
        const { camera, bodies } = window.space;
        const saved = { ...camera };
        const sources = bodies.filter(b => b.el); // planet, moon, star, black hole
        let report = 'scene                   fps   95% frame ms\n';
        const test = async (name, draw = () => {}) => {
            box.textContent = report + 'testing ' + name + '...';
            const r = await measure(draw);
            report += name.padEnd(22) + r.fps.toFixed(0).padStart(5) + r.slow.toFixed(1).padStart(12) + '\n';
        };

        // hundreds of objects, every theme
        Object.assign(camera, { x: 0, y: 0, zoom: Math.min(1, Math.min(innerWidth, innerHeight) / 600) });
        await new Promise(done => setTimeout(done, 500));
        const themes = sources.map(b => b.themes());
        const pool = sources.flatMap((body, i) => themes[i].list.map(apply => ({
            body, apply, sprite: Object.assign(document.createElement('canvas'), { width: 128, height: 128 })
        })));
        const refresh = (v, time) => {
            const { el, screen } = v.body;
            v.apply();
            v.body.render(time);
            const side = screen.d * el.width / parseFloat(el.style.width); // the object's size in canvas pixels
            const g = v.sprite.getContext('2d');
            g.clearRect(0, 0, 128, 128);
            g.drawImage(el, 0, 0, side, side, 0, 0, 128, 128);
        };
        pool.forEach(v => refresh(v, 0));

        stage.style.display = '';
        stage.width = innerWidth * dpr;
        stage.height = innerHeight * dpr;
        const things = Array.from({ length: 3200 }, () => ({
            v: pool[Math.floor(Math.random() * pool.length)],
            x: Math.random() * innerWidth, y: Math.random() * innerHeight,
            size: 16 + Math.random() * 48,
            vx: Math.random() * 40 - 20, vy: Math.random() * 40 - 20
        }));
        let next = 0;
        for (const count of [200, 800, 1600, 3200]) {
            await test(count + ' objects', time => {
                for (let i = 0; i < 6; i++) refresh(pool[next++ % pool.length], time); // animate a few per frame
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx.fillStyle = '#0b1030';
                ctx.fillRect(0, 0, innerWidth, innerHeight);
                for (let i = 0; i < count; i++) {
                    const t = things[i];
                    const x = ((t.x + t.vx * time) % innerWidth + innerWidth) % innerWidth;
                    const y = ((t.y + t.vy * time) % innerHeight + innerHeight) % innerHeight;
                    ctx.drawImage(t.v.sprite, x - t.size / 2, y - t.size / 2, t.size, t.size);
                }
            });
        }
        themes.forEach(t => t.restore());
        stage.style.display = 'none';

        // one big object at a time
        const names = ['planet', 'moon', 'star', 'black hole'];
        for (let i = 0; i < sources.length; i++) {
            Object.assign(camera, { x: sources[i].x, y: sources[i].y, zoom: 6 });
            await test(names[i] + ' at 6x');
        }
        Object.assign(camera, { x: 0, y: 0, zoom: 1 });
        window.enterNebula(true);
        await new Promise(done => setTimeout(done, 3000));
        await test('inside nebula');

        window.enterNebula(false);
        Object.assign(camera, saved);
        box.textContent = report + '\npress T to run again, H to hide';
        console.log(report);
        running = false;
    }

    addEventListener('keydown', e => {
        if (e.key === 't' && !running) run();
        if (e.key === 'h' && !running) box.style.display = 'none';
    });
})();