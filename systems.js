/**
 * Destination: abstract base class for a navigable "folder-like" node
 * (neighborhood -> star system -> planet -> moon -> moon-moon ...).
 *
 * NOT registered and cannot be instantiated directly. Subclass it, implement
 * draw(ctx, canvas), and register the subclass yourself:
 *
 *   class StarSystem extends Destination {
 *     draw(ctx, canvas) { ctx.fillStyle = '#fc6'; ctx.fillRect(0, 0, 20, 20); }
 *   }
 *   customElements.define('star-system', StarSystem);
 *
 *   <star-system name="Sol" level="3" path="/galaxy/sol/">
 *     <planet-dest name="Earth" level="2" path="/galaxy/sol/earth/"></planet-dest>
 *     <planet-dest name="Mars"  level="2" path="/galaxy/sol/mars/"></planet-dest>
 *   </star-system>
 *
 * Exposes:
 *   1. canvas      - draw(ctx, canvas) is called exactly once
 *   2. title card  - shows `name` (attribute or property)
 *   3. level       - integer; may not exceed its parent Destination's level
 *   4. path        - string, syntactically validated as a directory path
 *   5. physics(dt, time) - called every animation frame while connected and
 *                  not paused; parents are stepped before their children.
 *                  Optional to override (default is a no-op). Add the `paused`
 *                  attribute to freeze an element and everything inside it.
 *
 * Children must all be the same type: either the subclass's static
 * `childType`, or (if that's null) whatever type the first child is.
 */
class Destination extends HTMLElement {
  static get observedAttributes() { return ['name', 'level', 'path']; }

  /** Override to pin the allowed child class. null = inferred from first child. */
  static get childType() { return null; }

  /** Intrinsic canvas resolution. Override in subclasses if needed. */
  static get canvasSize() { return { width: 256, height: 256 }; }

  /** Syntactic check only; a browser can't confirm a directory exists. */
  static isValidDirectoryPath(p) {
    if (typeof p !== 'string') return false;
    const s = p.trim();
    if (!s) return false;
    if (/[\u0000-\u001f\u007f<>"|?*]/.test(s)) return false;
    return true;
  }

  #level = null;       // null = inherit from parent
  #path = '';
  #drawn = false;
  #observer = null;
  #canvas;
  #titleCard;

  // One shared requestAnimationFrame loop for every connected Destination.
  static #active = new Set();
  static #raf = 0;
  static #last = 0;

  /** Longest dt (seconds) ever passed to physics(); avoids jumps after tab stalls. */
  static get maxDelta() { return 0.1; }

  static #start(el) {
    Destination.#active.add(el);
    if (!Destination.#raf) {
      Destination.#last = performance.now();
      Destination.#raf = requestAnimationFrame(Destination.#tick);
    }
  }

  static #stop(el) {
    Destination.#active.delete(el);
    if (!Destination.#active.size && Destination.#raf) {
      cancelAnimationFrame(Destination.#raf);
      Destination.#raf = 0;
    }
  }

  static #tick = (now) => {
    const dt = Math.min(Math.max((now - Destination.#last) / 1000, 0), Destination.maxDelta);
    Destination.#last = now;
    // Step only roots; each node steps its own children (parent first).
    for (const el of [...Destination.#active]) {
      if (!el.parentDestination) el.#step(dt, now / 1000);
    }
    Destination.#raf = Destination.#active.size
      ? requestAnimationFrame(Destination.#tick)
      : 0;
  };

  constructor() {
    super();
    if (new.target === Destination) {
      throw new TypeError('Destination is abstract and cannot be instantiated directly.');
    }
    if (this.draw === Destination.prototype.draw) {
      throw new TypeError(`${new.target.name} must implement draw(ctx, canvas).`);
    }

    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; position: relative; }
        canvas { display: block; width: 100%; height: auto; }
        .title-card { position: absolute; left: 0; right: 0; bottom: 0;
          padding: .4em .8em; font: 600 1rem system-ui, sans-serif;
          color: #fff; background: rgba(0, 0, 0, .55); }
        .title-card:empty { display: none; }
        slot { display: contents; }
      </style>
      <canvas part="canvas"></canvas>
      <div class="title-card" part="title-card"></div>
      <slot></slot>`;
    this.#canvas = root.querySelector('canvas');
    this.#titleCard = root.querySelector('.title-card');

    const { width, height } = new.target.canvasSize;
    this.#canvas.width = width;
    this.#canvas.height = height;
  }

  /** ABSTRACT. Called exactly once after the element connects. May be async. */
  draw(ctx, canvas) {
    throw new TypeError('Destination.draw() is abstract.');
  }

  /**
   * Called every tick. dt = seconds since last tick (clamped to maxDelta),
   * time = seconds since page load. Override in subclasses; default no-op.
   */
  physics(dt, time) {}

  get paused() { return this.hasAttribute('paused'); }
  set paused(v) { this.toggleAttribute('paused', Boolean(v)); }

  // ---- public API -------------------------------------------------------

  get canvas() { return this.#canvas; }
  get titleCard() { return this.#titleCard; }

  get name() { return this.getAttribute('name') ?? ''; }
  set name(v) { this.setAttribute('name', String(v)); }

  get path() { return this.#path; }
  set path(v) {
    if (!Destination.isValidDirectoryPath(v)) {
      throw new TypeError(`Invalid directory path: ${JSON.stringify(v)}`);
    }
    const s = v.trim();
    this.#path = /[\\/]$/.test(s) ? s : s + '/';
  }

  /** Explicit level if set, otherwise the parent's, otherwise 0. */
  get level() {
    if (this.#level !== null) return this.#level;
    return this.parentDestination ? this.parentDestination.level : 0;
  }
  set level(v) {
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isInteger(n)) throw new TypeError(`level must be an integer, got ${v}`);
    const parent = this.parentDestination;
    if (parent && n > parent.level) {
      throw new RangeError(`level ${n} exceeds parent's level ${parent.level}`);
    }
    this.#assertDescendantsFit(n);
    this.#level = n;
  }

  get parentDestination() {
    const p = this.parentElement;
    return p instanceof Destination ? p : null;
  }

  get childDestinations() {
    return [...this.children].filter(c => c instanceof Destination);
  }

  // ---- lifecycle --------------------------------------------------------

  connectedCallback() {
    Destination.#start(this);
    this.#observer = new MutationObserver(() => this.#validateChildren());
    this.#observer.observe(this, { childList: true });
    this.#validateChildren();
    this.#checkOwnLevel();

    if (!this.#drawn) {
      this.#drawn = true;
      queueMicrotask(async () => {
        try {
          await this.draw(this.#canvas.getContext('2d'), this.#canvas);
        } catch (err) {
          console.error(`[Destination "${this.name}"] draw() failed:`, err);
        }
      });
    }
  }

  disconnectedCallback() {
    Destination.#stop(this);
    this.#observer?.disconnect();
    this.#observer = null;
  }

  attributeChangedCallback(attr, _old, value) {
    try {
      if (attr === 'name') {
        this.#titleCard.textContent = value ?? '';
      } else if (attr === 'level') {
        if (value === null) this.#level = null;
        else this.level = value;
      } else if (attr === 'path') {
        if (value !== null) this.path = value;
      }
    } catch (err) {
      console.error(`[Destination "${this.name}"] bad "${attr}" attribute:`, err.message);
    }
  }

  // ---- internals --------------------------------------------------------

  #step(dt, time) {
    if (this.paused) return; // freezes this node and its whole subtree
    try {
      this.physics(dt, time);
    } catch (err) {
      console.error(`[Destination "${this.name}"] physics() failed:`, err);
    }
    for (const c of this.childDestinations) c.#step(dt, time);
  }

  #assertDescendantsFit(cap) {
    for (const c of this.childDestinations) {
      const eff = c.#level ?? cap;
      if (eff > cap) throw new RangeError(`child level ${eff} would exceed ${cap}`);
      c.#assertDescendantsFit(eff);
    }
  }

  #checkOwnLevel() {
    const parent = this.parentDestination;
    if (parent && this.#level !== null && this.#level > parent.level) {
      this.#reject(`level ${this.#level} exceeds parent's level ${parent.level}`);
    }
  }

  #validateChildren() {
    let expected = this.constructor.childType;
    const pinned = expected !== null;

    for (const el of [...this.children]) {
      // Custom elements not defined yet can't be judged; revalidate once they are.
      if (el.localName.includes('-') && !customElements.get(el.localName)) {
        customElements.whenDefined(el.localName).then(() => this.#validateChildren());
        continue;
      }
      if (!(el instanceof Destination)) {
        this.#rejectChild(el, 'children must be Destination subclasses');
        continue;
      }
      expected ??= el.constructor;
      const ok = pinned ? el instanceof expected : el.constructor === expected;
      if (!ok) {
        this.#rejectChild(el, `expected <${expected.name}>, got <${el.constructor.name}>`);
      }
    }
  }

  #rejectChild(el, reason) {
    console.error(`[Destination "${this.name}"] rejected child:`, reason, el);
    this.dispatchEvent(new CustomEvent('destination-error', {
      bubbles: true, detail: { element: el, reason },
    }));
    el.remove();
  }

  #reject(reason) {
    const parent = this.parentDestination;
    if (parent) parent.#rejectChild(this, reason);
  }
}

class Moon extends Destination {
  #angle = 0;
  physics(dt) {
    this.#angle += dt * 0.5;
    // update state here
  }
  draw(ctx, canvas) { /* ... */ }
}

customElements.define('moon-dest', Moon);