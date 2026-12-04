/**
 * Pixel Ajie: a small cat that lives along the bottom of the Ajie page.
 *
 * He wanders, sits, grooms and falls asleep when nobody is around. Pet him (click / tap), pick him
 * up and drop him (drag), or click an empty spot and he comes over. The page tells him about likes,
 * view switches and opened posts (react); while a post is open he hops into it and sits on its
 * bottom edge, beside the like button. He climbs onto things (spots): the Instagram link, where he
 * bats a paw at its icon as if to say "click here", the music player, where he nods along while it
 * plays, and the tops of the post tiles. When the mouse rests near him he stalks it and pounces. He
 * remembers the visitor: shy the first time, overjoyed after a long absence. Only the cat itself takes pointer events, so the page
 * underneath stays usable; he is decorative (aria-hidden) and pauses while the tab is hidden.
 */
import { ANIMS, FRAME, SHEET_SRC, buildSheet, type Anim } from './sprite';

export type PetEvent = 'like' | 'unlike' | 'view' | 'open' | 'close' | 'album-end';
export interface Pet {
  react(e: PetEvent, el?: HTMLElement): void;
  destroy(): void;
}

type Mode = 'idle' | 'walk' | 'run' | 'sit' | 'lie' | 'play' | 'stretch' | 'arch' | 'groom' | 'sleep' | 'jump' | 'happy' | 'held' | 'fall' | 'surprised' | 'stalk';
/** Something he can sit on: the Instagram link, the music player's bar, a post tile. */
type SpotKind = 'ig' | 'bgm' | 'tile';
interface Spot {
  el: HTMLElement;
  kind: SpotKind;
  /** Where along its top he sits (0 left, 1 right); the Instagram link uses its icon instead. */
  at: number;
}

const ANIM_OF: Record<Mode, Anim> = {
  idle: 'idle',
  walk: 'walk',
  run: 'run',
  sit: 'sit',
  lie: 'lie',
  play: 'play',
  stretch: 'stretch',
  arch: 'arch',
  groom: 'groom',
  sleep: 'sleep',
  jump: 'jump',
  fall: 'jump',
  happy: 'happy',
  held: 'held',
  surprised: 'surprised',
  stalk: 'jump', // the crouch frame, wiggling
};
const FPS: Partial<Record<Anim, number>> = { idle: 2.5, walk: 10, run: 14, sit: 2.5, lie: 2, play: 3.5, stretch: 3, arch: 3, groom: 5, sleep: 1, happy: 8, held: 3, surprised: 6 };
/** Elements a click on which is the page's business, not the cat's. */
const INTERACTIVE = 'a,button,input,select,textarea,label,summary,video,audio,dialog,[role="button"],[contenteditable],.ajie-pet__cat';
/** How far (sprite pixels) he sinks into what he sits on: a pill's rounded top would otherwise leave
 * a gap under him, as if he floated. */
const SINK: Record<SpotKind, number> = { ig: 3, bgm: 3, tile: 1 };
/** Remembers the visitor (last visit, number of visits) in localStorage. */
const SEEN_KEY = 'ajie:pet:seen:v1';
/** Away this long: a big welcome. */
const LONG_AWAY = 3 * 24 * 3600_000;
/** One pass of a stretch row (4 frames at 3 fps), so it plays once and does not start over. */
const STRETCH_MS = 1300;
const HEART = '<svg viewBox="0 0 7 6" shape-rendering="crispEdges"><path fill="#e2474f" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"/><path fill="#ffb3b8" d="M1 1h1v1H1z"/></svg>';

const CSS = `
.ajie-pet{position:fixed;left:0;bottom:env(safe-area-inset-bottom,0px);width:0;height:0;z-index:40;pointer-events:none}
.ajie-pet__cat{position:absolute;left:0;bottom:0;pointer-events:auto;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;will-change:transform}
.ajie-pet__cat.is-held{cursor:grabbing}
.ajie-pet__cat canvas{display:block;width:100%;height:100%;image-rendering:pixelated}
.ajie-pet__fx{position:absolute;inset:0;pointer-events:none}
.ajie-pet__heart{position:absolute;left:50%;top:10%;width:14px;height:12px;animation:ajie-pet-up 1.1s ease-out forwards}
.ajie-pet__heart svg{display:block;width:100%;height:100%}
.ajie-pet__say{position:absolute;left:50%;bottom:92%;translate:-50% 0;padding:1px 8px;border:2px solid #4a2a12;border-radius:6px;background:#fff8ee;color:#4a2a12;font:700 12px/1.5 system-ui,sans-serif;white-space:nowrap;animation:ajie-pet-pop .18s ease-out}
.ajie-pet__z{position:absolute;left:68%;top:30%;color:var(--muted,#8a94a6);font:700 13px/1 ui-monospace,monospace;animation:ajie-pet-z 2.2s ease-out forwards}
@keyframes ajie-pet-up{from{opacity:0;transform:translate(-50%,0) scale(.5)}20%{opacity:1}to{opacity:0;transform:translate(calc(-50% + var(--dx,0px)),-40px) scale(1.1)}}
@keyframes ajie-pet-pop{from{opacity:0;scale:.6}}
@keyframes ajie-pet-z{from{opacity:0;transform:translate(0,0) scale(.7)}25%{opacity:1}to{opacity:0;transform:translate(14px,-30px) scale(1.2)}}
`;

export function startPet(opts: { meow: () => string; perch?: HTMLElement | null }): Pet {
  const igEl = opts.perch ?? null;
  const bgmEl = () => document.querySelector<HTMLElement>('[data-bgm]');
  const spot0 = (el: HTMLElement | null, kind: SpotKind): Spot | null => (el ? { el, kind, at: 0.5 } : null);
  /** What he sits on now (perched) or is heading for. */
  let spot: Spot | null = null;
  if (!document.getElementById('ajie-pet-css')) {
    const style = document.createElement('style');
    style.id = 'ajie-pet-css';
    style.textContent = CSS;
    document.head.append(style);
  }
  const host = document.createElement('div');
  host.className = 'ajie-pet';
  host.setAttribute('aria-hidden', 'true');
  const cat = document.createElement('div');
  cat.className = 'ajie-pet__cat';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FRAME;
  const fx = document.createElement('div');
  fx.className = 'ajie-pet__fx';
  cat.append(canvas, fx);
  host.append(cat);
  document.body.append(host);
  const g = canvas.getContext('2d')!;

  let sheet: CanvasImageSource = buildSheet();
  // Sheet pixels per grid unit: 1 for the 32 px placeholder, more for a detailed drawn sheet, which
  // is then scaled smoothly instead of as hard pixels.
  let px = 1;
  if (SHEET_SRC) {
    const img = new Image();
    img.onload = () => {
      px = Math.max(1, Math.round(img.naturalWidth / (6 * FRAME)));
      canvas.width = canvas.height = FRAME * px;
      if (px > 1) canvas.style.imageRendering = 'auto';
      sheet = img;
      drawn = '';
    };
    img.src = SHEET_SRC;
  }

  // ---- State. x: centre, y: height of the feet above the floor (px), facing: 1 right, -1 left.
  // room: the open post he is in (its bottom edge is his floor), or null for the page.
  // perched: resting on a spot (see Spot), scrolling with the page (or fixed, on the music player).
  let room: HTMLElement | null = null;
  let perched = false;
  let scale = 3, size = FRAME * scale, k = 1;
  const resize = () => {
    scale = room || perched || innerWidth < 640 ? 2 : 3;
    size = FRAME * scale;
    k = scale / 3;
    cat.style.width = cat.style.height = `${size}px`;
    x = clampX(x);
  };
  /** Where he may stand: the page's width, or the text side of an open post (clear of its corners and arrows). */
  /** Where he stands on a spot. On the Instagram link his reaching paw (sprite column 9) comes down on its icon. */
  const spotX = (s: Spot) => {
    if (s.kind === 'ig') {
      const icon = (s.el.querySelector('svg') ?? s.el).getBoundingClientRect();
      return icon.left + icon.width / 2 - 9 * scale + size / 2;
    }
    const r = s.el.getBoundingClientRect();
    const lo = r.left + size * 0.35, hi = r.right - size * 0.35;
    return lo < hi ? lo + s.at * (hi - lo) : (r.left + r.right) / 2;
  };
  const bgmOpen = () => !!bgmEl()?.querySelector<HTMLElement>('[data-bgm-panel]:not([hidden])');
  const bgmPlaying = () => bgmEl()?.dataset.state === 'playing';
  const visible = (s: Spot | null): s is Spot => {
    if (!s || !s.el.isConnected) return false;
    if (s.kind === 'bgm' && bgmOpen()) return false; // the open panel sits right above the bar
    const r = s.el.getBoundingClientRect();
    if (!(r.width > 0 && r.top > 70)) return false;
    if (s.kind === 'bgm') return r.bottom <= innerHeight;
    if (s.kind === 'tile') return r.top < innerHeight - 160; // a tall tile: its top edge in view is enough
    return r.bottom < innerHeight - 40;
  };
  /** The spots in view: every tile (to drop him on one), or one of them at random (to pick where to go, the tiles together as likely as the link or the player). */
  const spotsInView = (allTiles = false): Spot[] => {
    const tiles = [...document.querySelectorAll<HTMLElement>('.ajie__tile')]
      .map((el): Spot => ({ el, kind: 'tile', at: 0.15 + Math.random() * 0.7 }))
      .filter(visible);
    const pickTiles = allTiles ? tiles : tiles.length ? [tiles[Math.floor(Math.random() * tiles.length)]] : [];
    const bar = bgmEl()?.querySelector<HTMLElement>('.bgm__bar') ?? null;
    return [spot0(igEl, 'ig'), spot0(bar, 'bgm'), ...pickTiles].filter(visible);
  };
  const bounds = (): [number, number] => {
    if (perched && spot) return [spotX(spot), spotX(spot)];
    if (!room) return [size * 0.4, innerWidth - size * 0.4];
    const box = (room.querySelector<HTMLElement>('.ajie-post__text') ?? room).getBoundingClientRect();
    const inset = 24;
    const lo = box.left + inset + size / 2, hi = box.right - inset - size / 2;
    return lo < hi ? [lo, hi] : [(box.left + box.right) / 2, (box.left + box.right) / 2];
  };
  const clampX = (v: number) => {
    const [lo, hi] = bounds();
    return Math.min(hi, Math.max(lo, v));
  };
  /** Height of his floor above the bottom of the screen. */
  let lift = 0;
  const placeFloor = () => {
    if (perched && spot) {
      const r = spot.el.getBoundingClientRect();
      host.style.bottom = 'auto';
      if (spot.kind === 'bgm') {
        // The player is fixed to the screen, and so is he; above it (it is on a higher layer than he is).
        host.style.position = 'fixed';
        host.style.top = `${r.top + SINK.bgm * scale}px`;
        host.style.zIndex = '71';
        return;
      }
      // In the page (absolute), so he scrolls with it instead of trailing a frame behind.
      const base = getComputedStyle(document.body).position === 'static' ? -scrollY : document.body.getBoundingClientRect().top;
      host.style.position = 'absolute';
      host.style.top = `${r.top - base + SINK[spot.kind] * scale}px`;
      host.style.zIndex = '';
      return;
    }
    host.style.position = '';
    host.style.top = '';
    host.style.zIndex = '';
    if (room && !room.hasAttribute('open')) return; // closing: keep the last edge (it has no box now)
    // In a post he stands on its bottom edge, or on top of its bottom bar (phones).
    const bar = room?.querySelector<HTMLElement>('.ajie-post__bar');
    const floor = bar && bar.offsetParent ? bar.getBoundingClientRect().top : room?.getBoundingClientRect().bottom;
    lift = room && floor !== undefined ? Math.max(0, innerHeight - floor + 1) : 0;
    host.style.bottom = room ? `${lift}px` : '';
  };
  let x = -size, y = 0, vy = 0, facing = 1;
  let mode: Mode = 'walk', since = 0, until = Infinity, target = 0;
  let then: (() => void) | null = null;
  let crouchUntil = 0, blinkUntil = 0, nextZ = 0;
  /** Sideways speed in a jump (a pounce), px/s. */
  let vx = 0;
  let lastTouch = performance.now();
  let pets: number[] = [];
  let drawn = '';
  resize();
  x = -size * 0.5;
  target = innerWidth * (0.15 + Math.random() * 0.3);

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  let climbing = false;
  const set = (m: Mode, ms = Infinity, next: (() => void) | null = null) => {
    climbing = false;
    mode = m;
    since = performance.now();
    until = since + ms;
    then = next;
  };
  const touch = () => (lastTouch = performance.now());
  const goTo = (to: number, next: (() => void) | null = null, run?: boolean) => {
    target = clampX(to);
    if (Math.abs(target - x) < 8) return next ? next() : rest();
    set(run ?? Math.abs(target - x) > 260 ? 'run' : 'walk', Infinity, next);
  };
  /** Sits, or lies down, and watches. */
  const rest = (min = 3000, max = 7000) => set(Math.random() < 0.5 ? 'sit' : 'lie', rand(min, max));
  const jump = (power: number, next: (() => void) | null = null) => {
    set('jump', Infinity, next);
    crouchUntil = performance.now() + 120;
    vy = power * k;
  };

  /** Waking up on his own: a long stretch forward, then the back arched, then up. */
  const wake = () =>
    set('stretch', STRETCH_MS, () => set('arch', STRETCH_MS, () => (perched ? rest(3000, 6000) : set('idle', rand(1500, 3000)))));

  // ---- Spots (perches).
  const enterPerch = (from = 0, s: Spot | null = spot) => {
    if (!s) return;
    spot = s;
    perched = true;
    room = null;
    if (host.parentElement !== document.body) document.body.append(host);
    resize();
    placeFloor();
    x = spotX(s);
    y = from;
    vy = 0;
    vx = 0;
    if (from > 0) set('fall', Infinity, () => rest(4000, 8000));
    else rest(4000, 8000);
  };
  /** Down to the floor of the screen, from wherever the spot is (above the screen: drops in from the top). */
  const leavePerch = (next: (() => void) | null = null) => {
    if (!perched || !spot) return;
    const top = spot.el.getBoundingClientRect().top + SINK[spot.kind] * scale;
    perched = false;
    spot = null;
    placeFloor();
    resize();
    y = Math.max(0, Math.min(innerHeight + size, innerHeight - top));
    vy = 0;
    set('fall', Infinity, next);
  };
  let climbTo = 0;
  /** A big jump up onto the spot. */
  const climb = () => {
    if (!visible(spot)) return ((spot = null), rest());
    climbTo = innerHeight - spot.el.getBoundingClientRect().top;
    jump(Math.sqrt(2 * 1600 * k * (climbTo + 30)) / k);
    climbing = true;
  };
  const perchDecide = () => {
    const quiet = performance.now() - lastTouch;
    const r = Math.random();
    // On the player while the music plays: he sits and nods along, and dozes off sooner.
    if (spot?.kind === 'bgm' && bgmPlaying()) {
      if (quiet > 20_000 && r < 0.35) return set('sleep', rand(20_000, 40_000), wake);
      if (r < 0.8) return set('sit', rand(5000, 10_000));
      if (r < 0.9) return set('groom', rand(2500, 4000));
      return leavePerch();
    }
    if (quiet > 45_000 && r < 0.25) return set('sleep', rand(20_000, 40_000), wake);
    if (r < 0.4) return set('play', rand(2500, 4000));
    if (r < 0.85) return rest(4000, 9000);
    if (r < 0.93) return set('groom', rand(2500, 4000));
    leavePerch();
  };

  /** What to do next when nothing is going on. */
  const decide = () => {
    if (perched) return perchDecide();
    if (!room && Math.random() < 0.25) {
      const spots = spotsInView();
      if (spots.length) {
        spot = spots[Math.floor(Math.random() * spots.length)];
        return goTo(spotX(spot), climb);
      }
    }
    const quiet = performance.now() - lastTouch;
    if (quiet > 45_000 && mode !== 'sleep' && Math.random() < 0.6) return set('sleep', rand(40_000, 90_000), wake);
    const r = Math.random();
    const [lo, hi] = bounds();
    if (r < 0.45 && hi - lo > 150) {
      let to = rand(lo, hi);
      if (Math.abs(to - x) < 120) to = x < (lo + hi) / 2 ? x + rand(150, 300) : x - rand(150, 300);
      goTo(to, () => (Math.random() < 0.6 ? rest() : set('idle', rand(1500, 3500))), false);
    } else if (r < 0.75) rest();
    else if (r < 0.88) set('groom', rand(2500, 4500));
    else if (r < 0.94) set('idle', rand(2000, 5000));
    else set('stretch', STRETCH_MS, () => set('idle', rand(1500, 3000)));
  };

  // ---- Effects.
  const heart = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const h = document.createElement('span');
      h.className = 'ajie-pet__heart';
      h.innerHTML = HEART;
      h.style.setProperty('--dx', `${rand(-18, 18)}px`);
      h.style.animationDelay = `${i * 120}ms`;
      h.addEventListener('animationend', () => h.remove());
      fx.append(h);
    }
  };
  let sayTimer = 0;
  const say = (text: string) => {
    fx.querySelector('.ajie-pet__say')?.remove();
    const s = document.createElement('span');
    s.className = 'ajie-pet__say';
    s.textContent = text;
    fx.append(s);
    clearTimeout(sayTimer);
    sayTimer = window.setTimeout(() => s.remove(), 1600);
  };
  const zzz = () => {
    const z = document.createElement('span');
    z.className = 'ajie-pet__z';
    z.textContent = 'z';
    z.addEventListener('animationend', () => z.remove());
    fx.append(z);
  };

  // ---- Petting.
  const pet = () => {
    touch();
    const now = performance.now();
    pets = pets.filter((t) => now - t < 4000);
    pets.push(now);
    if (mode === 'sleep') {
      say('!?');
      return set('surprised', 800, () => set('idle', 2000));
    }
    if (pets.length >= 6) {
      // Enough is enough: off to the other side.
      pets = [];
      say('!!');
      const [lo, hi] = bounds();
      return set('surprised', 450, () => (perched ? leavePerch(rest) : goTo(x < (lo + hi) / 2 ? hi : lo, rest, true)));
    }
    heart(pets.length > 2 ? 2 : 1);
    if (pets.length === 1 || Math.random() < 0.4) say(opts.meow());
    set('happy', 1400, () => set('idle', rand(1500, 3000)));
  };

  // ---- Pointer on the cat: tap to pet, drag to carry.
  let down: { id: number; x0: number; y0: number; dragging: boolean } | null = null;
  const holdAt = (cx: number, cy: number) => {
    const floor = host.getBoundingClientRect().bottom;
    x = clampX(cx);
    y = Math.max(0, Math.min(innerHeight - size, floor - cy - size * 0.78));
  };
  const onCatDown = (e: PointerEvent) => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    cat.setPointerCapture(e.pointerId);
    down = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dragging: false };
  };
  const onCatMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    if (!down.dragging && Math.hypot(e.clientX - down.x0, e.clientY - down.y0) > 6) {
      down.dragging = true;
      touch();
      vx = 0;
      if (perched) leavePerch();
      cat.classList.add('is-held');
      set('held');
    }
    if (down.dragging) holdAt(e.clientX, e.clientY);
  };
  const onCatUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const was = down;
    down = null;
    if (was.dragging) {
      cat.classList.remove('is-held');
      vy = 0;
      // Let go over a spot (the Instagram link, the player, a tile): he settles on it.
      const near = room
        ? undefined
        : spotsInView(true).find(({ el }) => {
            const r = el.getBoundingClientRect();
            return e.clientX > r.left - 30 && e.clientX < r.right + 30 && e.clientY > r.top - 90 && e.clientY < r.top + 30;
          });
      if (near) {
        if (near.kind === 'tile') near.at = Math.min(1, Math.max(0, (e.clientX - near.el.getBoundingClientRect().left) / near.el.getBoundingClientRect().width));
        enterPerch(size * 0.3, near);
      } else set('fall');
    } else if (e.type === 'pointerup') pet();
  };
  cat.addEventListener('pointerdown', onCatDown);
  cat.addEventListener('pointermove', onCatMove);
  cat.addEventListener('pointerup', onCatUp);
  cat.addEventListener('pointercancel', onCatUp);
  cat.addEventListener('click', (e) => e.stopPropagation());
  cat.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- The page around him.
  const onPageClick = (e: MouseEvent) => {
    if (mode === 'held' || (e.target as Element).closest?.(INTERACTIVE)) return;
    if (document.querySelector('dialog[open]')) return;
    touch();
    const come = () => goTo(e.clientX, () => set('sit', rand(2500, 5000)));
    if (perched) leavePerch(come);
    else if (mode === 'sleep') set('surprised', 500, come);
    else if (mode !== 'jump' && mode !== 'fall') come();
  };
  // The mouse: where it is and since when it has been still (for stalking).
  let mx = -1, my = -1, stillSince = 0, nextStalk = performance.now() + 8000;
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    if (Math.hypot(e.clientX - mx, e.clientY - my) > 4) stillSince = performance.now();
    mx = e.clientX;
    my = e.clientY;
    // Stalking: the mouse moved off, so he gives up.
    if (mode === 'stalk' && (Math.abs(mx - x) > 460 || my < innerHeight - 280)) return set('sit', rand(1500, 3000));
    // Turns to look at the mouse when it is not busy.
    if (!(mode === 'idle' || mode === 'sit' || mode === 'lie')) return;
    if (Math.abs(e.clientX - x) > 30) facing = e.clientX > x ? 1 : -1;
  };
  /** The mouse resting low on the screen, not too near and not too far: crouch, wiggle, pounce. */
  const maybeStalk = (now: number) => {
    if (now < nextStalk || mx < 0 || room || perched || !(mode === 'idle' || mode === 'sit' || mode === 'lie')) return;
    if (now - stillSince < 700 || my < innerHeight - 220) return;
    const d = mx - x;
    if (Math.abs(d) < 70 || Math.abs(d) > 420) return;
    nextStalk = now + rand(9000, 16_000);
    touch();
    facing = d > 0 ? 1 : -1;
    set('stalk', rand(900, 1500), pounce);
  };
  const pounce = () => {
    const d = clampX(mx) - x;
    if (Math.abs(d) < 20) return set('sit', rand(2000, 4000));
    facing = d > 0 ? 1 : -1;
    const power = 420;
    const air = (2 * power * k) / (1600 * k); // seconds in the air
    vx = d / air;
    jump(power, () => {
      if (Math.random() < 0.5) say('!');
      set('sit', rand(2500, 4500));
    });
    crouchUntil = 0; // already crouched
  };
  const onResize = () => resize();
  document.addEventListener('click', onPageClick);
  document.addEventListener('pointermove', onPointerMove, { passive: true });
  addEventListener('resize', onResize);

  // ---- Loop.
  let raf = 0, last = performance.now();
  const step = (now: number, dt: number) => {
    switch (mode) {
      case 'walk':
      case 'run': {
        const speed = (mode === 'run' ? 200 : 55) * k;
        const d = target - x;
        facing = d > 0 ? 1 : -1;
        if (Math.abs(d) <= speed * dt) {
          x = target;
          const next = then;
          if (next) (then = null), next();
          else decide();
        } else x += Math.sign(d) * speed * dt;
        break;
      }
      case 'jump':
      case 'fall': {
        if (now < crouchUntil) break;
        vy -= 1600 * k * dt;
        y += vy * dt;
        if (vx) x = clampX(x + vx * dt);
        // Climbing: at the top of the jump, onto the link.
        if (climbing && vy <= 0) return enterPerch(Math.max(0, y - climbTo));
        if (y <= 0) {
          const hard = vy < -900 * k;
          y = 0;
          vy = 0;
          vx = 0;
          const next = then;
          then = null;
          if (next) next();
          else if (hard) set('surprised', 600, () => set('idle', 2000));
          else set('idle', rand(1500, 3000));
        }
        break;
      }
      case 'held':
        break;
      case 'sleep':
        if (now > nextZ) (zzz(), (nextZ = now + 1500));
      // falls through
      default:
        if (now >= until) {
          const next = then;
          then = null;
          if (next) next();
          else decide();
        }
    }
  };
  const draw = (now: number) => {
    const anim = ANIM_OF[mode];
    const { row, frames } = ANIMS[anim];
    let f = 0;
    if (mode === 'stalk') f = 0;
    else if (anim === 'jump') f = mode === 'jump' && now < crouchUntil ? 0 : vy > 0 ? 1 : 2;
    else if (anim === 'idle') {
      if (now > blinkUntil + 2500 && Math.random() < 0.01) blinkUntil = now + 160;
      f = now < blinkUntil ? 3 : [0, 1, 2, 1][Math.floor(((now - since) / 1000) * (FPS.idle ?? 1)) % 4];
    } else f = Math.floor(((now - since) / 1000) * (FPS[anim] ?? 1)) % frames;
    const key = `${anim}:${f}:${facing}`;
    if (key !== drawn) {
      drawn = key;
      const n = FRAME * px;
      g.clearRect(0, 0, n, n);
      g.drawImage(sheet, f * n, row * n, n, n, 0, 0, n, n);
      canvas.style.transform = facing < 0 && anim !== 'play' ? 'scaleX(-1)' : '';
    }
    // Stalking: the rear end wiggles. On the playing music player: a nod to the beat.
    const wiggle = mode === 'stalk' ? Math.sin(now / 45) * 1.5 * k : 0;
    const nod = perched && spot?.kind === 'bgm' && mode === 'sit' && bgmPlaying() ? -Math.abs(Math.sin((now / 1000) * Math.PI * 2)) * 2 * k : 0;
    cat.style.transform = `translate(${(x - size / 2 + wiggle).toFixed(1)}px, ${(-y - nod).toFixed(1)}px)`;
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (perched && spot) {
      // Scrolled away from the spot (or it went away, or the player opened): he jumps down and follows.
      const r = spot.el.getBoundingClientRect();
      if (!spot.el.isConnected || r.width === 0 || r.bottom < 0 || r.top > innerHeight || (spot.kind === 'bgm' && bgmOpen())) leavePerch();
      else if (mode !== 'held') x = spotX(spot);
    }
    maybeStalk(now);
    if (room || perched) placeFloor();
    step(now, dt);
    draw(now);
    raf = requestAnimationFrame(tick);
  };
  const onVisibility = () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  // Hovering the link: he plays with its icon.
  const onPerchEnter = () => {
    if (perched && spot?.kind === 'ig' && (mode === 'sit' || mode === 'lie' || mode === 'idle' || mode === 'groom')) set('play', rand(2500, 3500));
  };
  igEl?.addEventListener('pointerenter', onPerchEnter);
  // ---- Remembering the visitor.
  let seen: { last: number; visits: number } | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null');
  } catch {}
  const visits = (seen?.visits ?? 0) + 1;
  /** Saved on arrival and again on leaving, so a long stay counts from its end. */
  const remember = () => {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify({ last: Date.now(), visits }));
    } catch {}
  };
  remember();
  const ig = spot0(igEl, 'ig');
  if (!seen) {
    // First visit: shy. He peeks in at the edge and watches for a while before he comes out.
    target = Math.max(size * 0.6, innerWidth * 0.06);
    set('walk', Infinity, () => (say('?'), set('lie', rand(7000, 10_000))));
  } else if (Date.now() - seen.last > LONG_AWAY) {
    // Back after a long time: he runs over, all hearts.
    target = innerWidth * 0.45;
    set('run', Infinity, () => (heart(3), say(opts.meow()), set('happy', 1800, () => set('idle', rand(1500, 3000)))));
  } else if (visible(ig)) enterPerch(0, ig); // starts on the link when it is in view
  else set('walk', Infinity, rest);
  raf = requestAnimationFrame(tick);

  /** Settles in the post's corner, looking at the text. */
  const settle = () => {
    facing = -1;
    rest(8000, 15000);
  };
  /** Hops into an open post: drops onto its bottom edge, beside the like button. */
  const visit = (d: HTMLElement) => {
    const slot = d.querySelector<HTMLElement>('[data-pet-slot]');
    if (!slot) return set('sit', rand(4000, 8000));
    const moving = room !== null; // stepping from one post to the next: already inside
    perched = false;
    host.style.position = '';
    host.style.top = '';
    room = d;
    slot.append(host);
    resize();
    placeFloor();
    x = bounds()[1];
    if (moving) return settle();
    // The post's opening animation (a scale) would carry him along: wait it out, then drop in.
    cat.style.visibility = 'hidden';
    set('held');
    window.setTimeout(() => {
      cat.style.visibility = '';
      if (room !== d || mode !== 'held') return;
      placeFloor();
      x = bounds()[1];
      y = size * 1.2;
      vy = 0;
      set('fall', Infinity, settle);
    }, 380);
  };
  /** Back to the page when the post closes: drops from where the post's edge was. */
  const leave = () => {
    const from = lift;
    room = null;
    document.body.append(host);
    placeFloor();
    resize();
    y = from;
    vy = 0;
    set('fall');
  };

  return {
    react(e, el) {
      if (mode === 'held' && e !== 'close') return;
      touch();
      if (e === 'like') jump(560, () => (heart(3), set('happy', 1500, () => set('idle', 2000))));
      else if (e === 'unlike') set('sit', rand(2500, 4000));
      else if (e === 'view') jump(380);
      else if (e === 'album-end') (heart(1), set('happy', 1200));
      else if (e === 'open' && el) visit(el);
      else if (e === 'close') {
        // Stepping to the next post closes the old one after the new one opened: stay there.
        if (!room || room.hasAttribute('open')) return;
        leave();
      }
    },
    destroy() {
      remember();
      cancelAnimationFrame(raf);
      clearTimeout(sayTimer);
      document.removeEventListener('click', onPageClick);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('resize', onResize);
      igEl?.removeEventListener('pointerenter', onPerchEnter);
      host.remove();
    },
  };
}
