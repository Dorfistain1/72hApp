import { useLayoutEffect, useRef, useState } from 'react';

/** How wide an element is, following resizes; 0 until it is in the page. Pass `ref` to the element. */
export function useWidth() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { ref: setElement, width };
}

/** Each control's share of the way, in steps of the dock's course; `length` adds them up. */
const TRIP = 140;
/** Steps between one control setting off and the next: by then the one before has turned down. */
const GAP = 50;
/** How long docking (or undocking) takes, all controls together. */
const DOCK_MS = 650;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

const stacks = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-dock-stack]')];
const itemsOf = (stack: HTMLElement) => [...stack.querySelectorAll<HTMLElement>('[data-dock-item]')];

/** Steps until every control has docked: the longest stack's. */
function length(root: HTMLElement): number {
  return Math.max(TRIP, ...stacks(root).map((s) => (itemsOf(s).length - 1) * GAP + TRIP));
}

/**
 * Places every docking control for `travelled`, how far the dock has run (0: all in the toolbar at the top;
 * `length`: all docked).
 *
 * Each `[data-dock-item]` lives in a `[data-dock-stack]` (its first child is what moves); undocked it is drawn over
 * its `[data-dock-ghost]` twin, an invisible copy in the toolbar's place. The controls leave one after another, the
 * one nearest the stack first (`data-dock-from="start"`: the first; else the last), each sliding sideways to the
 * stack and then into its place. A stack marked `data-dock-grow` opens up just before the first one arrives. Once all
 * have docked, `data-docked` is set on the root. The toolbar's place (`data-dock-slot`, `data-dock-collapse`) closes
 * up as they leave.
 */
function place(root: HTMLElement, travelled: number) {
  const total = length(root);
  const snap = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const at = (x: number) => (snap ? (travelled >= total / 2 ? 1 : 0) : clamp(x));
  root.toggleAttribute('data-docked', travelled >= total);

  // The places the controls leave close up behind them.
  const gone = ease(at(travelled / total));
  root.querySelectorAll<HTMLElement>('[data-dock-slot], [data-dock-collapse]').forEach((place) => {
    place.style.height = '';
    place.style.height = gone === 0 ? '' : `${place.offsetHeight * (1 - gone)}px`;
  });

  stacks(root).forEach((stack) => {
    if (stack.dataset.dockGrow !== undefined) {
      const open = ease(at(travelled / (TRIP / 2)));
      stack.style.height = '';
      stack.style.height = open === 1 ? '' : `${stack.offsetHeight * open}px`;
    }
    const items = itemsOf(stack);
    if (stack.dataset.dockFrom !== 'start') items.reverse();
    items.forEach((item, i) => {
      const mover = item.firstElementChild as HTMLElement | null;
      const ghost = root.querySelector<HTMLElement>(`[data-dock-ghost="${item.dataset.dockItem}"]`);
      if (!mover) return;
      const done = at((travelled - i * GAP) / TRIP);
      if (!ghost || done === 1) {
        mover.style.transform = '';
        return;
      }
      const across = ease(clamp(done * 2));
      const down = ease(clamp(done * 2 - 1));
      const from = ghost.getBoundingClientRect();
      const to = item.getBoundingClientRect();
      mover.style.transform = `translate(${(from.left - to.left) * (1 - across)}px, ${(from.top - to.top) * (1 - down)}px)`;
    });
  });
}

/** Whether something under the pointer, inside the page, scrolls the wheel's way itself (e.g. a long history). */
function scrollsItself(target: EventTarget | null, page: HTMLElement, deltaY: number): boolean {
  for (let e = target instanceof Element ? target : null; e && e !== page; e = e.parentElement) {
    const { overflowY } = getComputedStyle(e);
    if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
    if (deltaY > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0) return true;
  }
  return false;
}

function reset(root: HTMLElement) {
  root.removeAttribute('data-docked');
  root.querySelectorAll<HTMLElement>('[data-dock-item] > *').forEach((e) => (e.style.transform = ''));
  root.querySelectorAll<HTMLElement>('[data-dock-grow], [data-dock-slot], [data-dock-collapse]').forEach((e) => (e.style.height = ''));
}

/**
 * Toolbars that sit at the top of the page while it is at the top, and in stacks in the rails beside it while it is
 * scrolled (see `place`); nothing in between. Turning the wheel down at the top docks them, control by control, the
 * page holding still until they are all in place and then scrolling by what was turned meanwhile; coming back to the
 * top undocks them the same way, on its own. A
 * page too short to scroll keeps its toolbar. Returns the ref for the element holding the stacks and ghosts.
 * `enabled`: there are rails to dock in.
 */
export function useScrollDock(enabled: boolean) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const update = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const scroller = root?.closest<HTMLElement>('.editor');
    if (!enabled || !root || !scroller) return;
    const scrollable = () => scroller.scrollHeight - scroller.clientHeight > 1;
    let progress = scroller.scrollTop > 0 ? length(root) : 0;
    let target = progress;
    let frame = 0;
    let last = 0;
    /** Wheel turning down held back while docking; the page scrolls by it once the controls are in place. */
    let held = 0;

    const draw = () => place(root, progress);
    // Runs the dock to its end at an even pace; each control eases along its own share of it.
    const tween = (now: number) => {
      const elapsed = last ? Math.min(now - last, 64) : 16;
      last = now;
      const step = (length(root) * elapsed) / DOCK_MS;
      progress = target > progress ? Math.min(target, progress + step) : Math.max(target, progress - step);
      draw();
      frame = progress === target ? 0 : requestAnimationFrame(tween);
      if (!frame && progress > 0 && held > 0) scroller.scrollBy({ top: held, behavior: 'smooth' });
      if (!frame) held = 0;
    };
    const glideTo = (to: number) => {
      target = to;
      if (frame) return;
      last = 0;
      frame = requestAnimationFrame(tween);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || scrollsItself(e.target, scroller, e.deltaY)) return;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroller.clientHeight : 1);
      // The page holds still while the controls move; what is turned meanwhile is scrolled afterwards.
      if (frame) {
        e.preventDefault();
        if (target > 0 && delta > 0) held += delta;
        return;
      }
      if (scroller.scrollTop > 0) return;
      if (delta > 0 && target === 0 && scrollable()) {
        e.preventDefault();
        held = delta;
        glideTo(length(root));
      } else if (e.deltaY < 0 && target > 0) {
        e.preventDefault();
        glideTo(0);
      }
    };
    // Scrolled another way (scroll bar, keys): docked away from the top, undocked back at it.
    const onScroll = () => {
      if (scroller.scrollTop > 0 && target === 0) glideTo(length(root));
      else if (scroller.scrollTop === 0 && target > 0) glideTo(0);
      else if (!frame) draw();
    };

    update.current = draw;
    draw();
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(() => {
      if (!frame) draw();
    });
    observer.observe(root);
    return () => {
      stop();
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('scroll', onScroll);
      observer.disconnect();
      update.current = () => {};
      reset(root);
    };
  }, [enabled, root]);

  // Any render may change a control's size or place.
  useLayoutEffect(() => update.current());

  return setRoot;
}
