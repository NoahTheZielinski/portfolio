/* Project status page. Every panel loads independently and asynchronously:
   the wrapper page renders immediately, panels fill in as their content arrives. */
(() => {
  "use strict";

  const SLOW_MS = 8000;      // show a "still loading" hint after this long
  const FETCH_MS = 20000;    // give up on text/markdown/API fetches after this long
  const MARKED = "https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js";
  const PURIFY = "https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js";

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  /* ---------- summary header ---------- */
  const project = document.getElementById("project");
  if (project) {
    const labels = { "on-track": "On track", "at-risk": "At risk", blocked: "Blocked", paused: "Paused", done: "Done" };
    document.getElementById("project-badge").textContent = labels[project.dataset.status] || project.dataset.status;
    const pct = Math.max(0, Math.min(100, Number(project.dataset.progress) || 0));
    const fill = project.querySelector(".progress-fill");
    requestAnimationFrame(() => { fill.style.width = pct + "%"; });
    project.querySelector(".progress").setAttribute("title", pct + "% complete");
  }

  /* ---------- AI involvement ---------- */
  const ai = document.getElementById("ai");
  if (ai) {
    const levels = {
      1: ["Yes, assisted", "A human made this. AI only suggested, fixed or reviewed."],
      2: ["Yes, co-created", "Shared work. AI wrote parts of it; a human directed and checked it."],
      3: ["Yes, mostly AI", "Mostly made by AI. A human gave instructions and checked the result."],
    };
    const yes = ai.dataset.ai === "yes";
    const lvl = Math.max(1, Math.min(3, Number(ai.dataset.level) || 1));
    ai.querySelector(".ai-answer").textContent = yes ? levels[lvl][0] : "No";
    ai.querySelector(".ai-meaning").textContent = yes ? levels[lvl][1] : "Made entirely by a human.";
    const pips = ai.querySelector(".ai-pips");
    for (let i = 1; i <= 3; i++) pips.append(h("i", i <= lvl ? "on" : ""));
    pips.title = yes ? `AI level ${lvl} of 3` : "";
  }

  /* ---------- helpers ---------- */
  const scriptCache = {};
  const loadScript = (src) => (scriptCache[src] ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => rej(new Error("Could not load " + src));
    document.head.appendChild(s);
  }));

  async function fetchJSON(url) {
    const r = await timedFetch(url);
    if (r.status === 403 || r.status === 429) throw new Error("GitHub rate limit reached (60 requests/hour without a token). Try again later.");
    if (r.status === 404) throw new Error("Not found. Is the repo public and the URL correct?");
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function timedFetch(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), FETCH_MS);
    try { return await fetch(url, { signal: ctl.signal }); }
    catch (e) { throw new Error(e.name === "AbortError" ? "Timed out after " + FETCH_MS / 1000 + "s." : "Could not reach " + url + " (blocked by CORS, offline, or opened as file:// instead of via a server)."); }
    finally { clearTimeout(t); }
  }

  async function fetchText(url) {
    const r = await timedFetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
    return r.text();
  }

  async function renderMarkdown(text, baseUrl) {
    const box = h("article", "md");
    try {
      await loadScript(MARKED);
      let html = window.marked.parse(text);
      try { await loadScript(PURIFY); html = window.DOMPurify.sanitize(html); } catch (_) { /* fall through unsanitised only if CDN fails */ }
      box.innerHTML = html;
      const base = new URL(baseUrl, location.href);
      box.querySelectorAll("img[src]").forEach(i => { i.src = new URL(i.getAttribute("src"), base).href; });
      box.querySelectorAll("a[href]").forEach(a => {
        const href = a.getAttribute("href");
        if (href.startsWith("#")) return;
        a.href = new URL(href, base).href; a.target = "_blank"; a.rel = "noopener";
      });
    } catch (_) {
      return h("pre", "txt", text); // markdown library unavailable: show raw text
    }
    return box;
  }

  /* ---------- panel loaders: each returns a node to place in the body ---------- */
  function frameLoader(body, src, type) {
    const f = document.createElement("iframe");
    f.title = body.closest(".panel").dataset.title || type;
    f.loading = "lazy";
    f.referrerPolicy = "no-referrer";
    if (type === "embed") { f.allow = "fullscreen; picture-in-picture; autoplay; encrypted-media"; f.allowFullscreen = true; }
    else if (type === "page") f.sandbox = "allow-scripts allow-same-origin allow-forms allow-popups";
    f.src = type === "pdf" ? src + (src.includes("#") ? "" : "#view=FitH") : src;
    f.style.opacity = 0; // hidden until loaded so the "Loading" message stays visible
    return new Promise((resolve) => {
      f.addEventListener("load", () => { f.style.opacity = 1; resolve(f); }, { once: true });
      body.appendChild(f);
    });
  }

  const loaders = {
    async txt(src) { const p = h("pre", "txt"); p.textContent = await fetchText(src); return p; },
    async md(src) { return renderMarkdown(await fetchText(src), src); },
    pdf: (src, body) => frameLoader(body, src, "pdf"),
    page: (src, body) => frameLoader(body, src, "page"),
    embed: (src, body) => frameLoader(body, src, "embed"),
    github: (src, body, panel) => loadGithub(panel, body),
  };

  /* ---------- panel shell: header, fullscreen toggle, async load ---------- */
  const panels = [...document.querySelectorAll(".panel")];

  function setFull(panel, on) {
    panel.classList.toggle("full", on);
    document.body.classList.toggle("no-scroll", !!document.querySelector(".panel.full"));
    const b = panel.querySelector(".fs-btn");
    b.textContent = on ? "Collapse" : "Expand";
    b.setAttribute("aria-pressed", on);
    if (on) b.focus();
  }

  function setup(panel) {
    const type = panel.dataset.type;
    const src = panel.dataset.src || panel.dataset.repo || "";
    if (type === "github" && !/github\.com\/[^/]+\/[^/\s?#]+/.test(src)) { panel.remove(); return; } // optional section

    const head = h("div", "panel-head");
    head.append(h("h2", "panel-title", panel.dataset.title || type));
    if (type !== "github" || src) {
      const open = h("a", null, "Open"); open.href = src; open.target = "_blank"; open.rel = "noopener";
      head.append(open);
    }
    const fs = h("button", "fs-btn", "Expand"); fs.type = "button";
    fs.addEventListener("click", () => setFull(panel, !panel.classList.contains("full")));
    head.append(fs);
    const body = h("div", "panel-body");
    panel.replaceChildren(head, body);
    load(panel, body, type, src);
  }

  async function load(panel, body, type, src) {
    body.replaceChildren(h("p", "status-msg loading", "Loading"));
    const slow = setTimeout(() => {
      const s = h("div", "slow", "Still loading. This is taking longer than usual; the rest of the page is unaffected.");
      s.setAttribute("role", "status"); body.appendChild(s);
    }, SLOW_MS);
    try {
      const node = await loaders[type](src, body, panel);
      clearTimeout(slow);
      if (node instanceof HTMLIFrameElement) { body.querySelectorAll(".status-msg,.slow").forEach(n => n.remove()); }
      else body.replaceChildren(node);
    } catch (err) {
      clearTimeout(slow);
      const m = h("div", "status-msg error"); m.append(h("p", null, err.message || "Failed to load."));
      const retry = h("button", null, "Retry"); retry.type = "button"; retry.addEventListener("click", () => load(panel, body, type, src));
      m.append(retry); body.replaceChildren(m);
    }
  }

  /* ---------- GitHub: repo header, lazy-loaded folder tree, README ---------- */
  const fmtSize = (n) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";

  async function loadGithub(panel, body) {
    const [, owner, repoRaw] = panel.dataset.repo.match(/github\.com\/([^/]+)\/([^/\s?#]+)/);
    const repo = repoRaw.replace(/\.git$/, "");
    const api = `https://api.github.com/repos/${owner}/${repo}`;

    // fetch repo info and root listing together
    const [info, root] = await Promise.all([fetchJSON(api), fetchJSON(api + "/contents")]);

    const wrap = h("div");
    const head = h("div", "gh-head");
    const name = h("strong"); const link = h("a", null, `${owner}/${repo}`); link.href = info.html_url; link.target = "_blank"; link.rel = "noopener"; link.style.color = "inherit";
    name.append(link); head.append(name);
    if (info.description) head.append(h("p", null, info.description));
    head.append(h("p", "gh-stats", `branch ${info.default_branch}  ·  ★ ${info.stargazers_count}  ·  updated ${info.pushed_at.slice(0, 10)}`));
    const tree = h("ul", "gh-tree");
    tree.setAttribute("role", "tree");
    wrap.append(head, tree);
    renderEntries(tree, root, 0);

    // README renders under the tree, as on GitHub (non-fatal if missing)
    const readme = root.find(f => /^readme(\.md|\.markdown|\.txt)?$/i.test(f.name));
    if (readme && /\.(md|markdown)$/i.test(readme.name)) {
      const sec = h("div", "gh-readme"); sec.append(h("h3", null, readme.name));
      wrap.append(sec);
      fetchText(readme.download_url).then(t => renderMarkdown(t, readme.download_url)).then(n => sec.append(n)).catch(() => sec.remove());
    }
    return wrap;
  }

  function renderEntries(ul, entries, depth) {
    [...entries].sort((a, b) => (a.type === "dir" ? 0 : 1) - (b.type === "dir" ? 0 : 1) || a.name.localeCompare(b.name))
      .forEach(entry => {
        const li = h("li"); li.setAttribute("role", "treeitem");
        if (entry.type === "dir") {
          li.className = "gh-dir";
          const row = h("button", "gh-row"); row.type = "button"; row.style.setProperty("--d", depth);
          const icon = h("span", "gh-icon", "▸");
          row.append(icon, h("span", "gh-name", entry.name + "/"));
          row.setAttribute("aria-expanded", "false");
          const kids = h("ul", "gh-kids"); kids.hidden = true; kids.setAttribute("role", "group");
          let loaded = false;
          row.addEventListener("click", async () => {
            const open = kids.hidden;
            kids.hidden = !open; icon.textContent = open ? "▾" : "▸"; row.setAttribute("aria-expanded", open);
            if (open && !loaded) {
              loaded = true;
              const msg = h("li", "status-msg loading", "Loading"); kids.append(msg);
              try { renderEntries(kids, await fetchJSON(entry.url), depth + 1); }
              catch (e) { loaded = false; kids.replaceChildren(Object.assign(h("li", "status-msg error", e.message))); }
              msg.remove();
            }
          });
          li.append(row, kids);
        } else {
          const row = h("a", "gh-row"); row.href = entry.html_url; row.target = "_blank"; row.rel = "noopener"; row.style.setProperty("--d", depth);
          row.append(h("span", "gh-icon", "·"), h("span", "gh-name", entry.name), h("span", "gh-size", fmtSize(entry.size)));
          li.append(row);
        }
        ul.append(li);
      });
  }

  /* ---------- keyboard + init ---------- */
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { const p = document.querySelector(".panel.full"); if (p) setFull(p, false); }
  });
  panels.forEach(setup); // all start at once; none waits on another
})();