(function () {
  'use strict';

  const SELECTOR = '.counter';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const seen = new WeakSet();   // counters already set up
  const pending = new Set();    // counters waiting to animate

  const toInt = (value, fallback) => {
    const n = parseInt(value, 10);
    return Number.isNaN(n) ? fallback : n;
  };

  // Adds thousands separators (3,500) when the counter has data-separator
  const format = (el, n) =>
    el.hasAttribute('data-separator') ? n.toLocaleString('en-US') : n;

  /* ---------- Visibility checks ---------- */

  function isShowing(el) {
    if (el.checkVisibility) {
      return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    }
    return el.offsetParent !== null;
  }

  function inViewport(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
  }

  /* ---------- Animation ---------- */

  function release(el) {
    pending.delete(el);
    io.unobserve(el);
  }

  function showFinal(el) {
    release(el);
    el.textContent = format(el, toInt(el.dataset.end, 0));
  }

  function animate(el) {
    if (reduceMotion.matches) return showFinal(el);
    release(el);

    const start = toInt(el.dataset.start, 0);
    const end = toInt(el.dataset.end, 0);
    const duration = toInt(el.dataset.duration, 2000);
    let t0 = null;

    function step(ts) {
      if (t0 === null) t0 = ts;
      const p = Math.min((ts - t0) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3); // ease-out: fast start, gentle landing
      el.textContent = format(el, p < 1 ? Math.floor(start + eased * (end - start)) : end);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  /* ---------- Observers ---------- */

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && isShowing(entry.target)) animate(entry.target);
    }
  });

  function register(el) {
    if (seen.has(el)) return;
    seen.add(el);

    if (reduceMotion.matches) {
      el.textContent = format(el, toInt(el.dataset.end, 0));
      return;
    }

    el.textContent = format(el, toInt(el.dataset.start, 0));
    pending.add(el);
    io.observe(el);
  }

  // Catches counters inside tabs that were visible-but-transparent when
  // IntersectionObserver fired, and only loops over counters still waiting.
  function recheck() {
    for (const el of pending) {
      if (el.isConnected && inViewport(el) && isShowing(el)) animate(el);
    }
  }

  let queued = false;
  function update() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      document.querySelectorAll(SELECTOR).forEach(register);
      recheck();
    });
  }

  // New or moved counters (tabs plugin), ignoring the counters' own text updates
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.addedNodes.length && !m.target.closest?.(SELECTOR)) return update();
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Tab switches by mouse or keyboard, plus CSS fade completions
  function onInteraction() {
    if (!pending.size) return;
    update();
    setTimeout(update, 400); // fallback for JS-driven fades with no transitionend
  }
  document.addEventListener('click', onInteraction, { passive: true });
  document.addEventListener('keydown', onInteraction, { passive: true });
  document.addEventListener('transitionend', () => pending.size && update(), { passive: true });

  // If the user turns on reduced motion mid-visit, settle everything
  reduceMotion.addEventListener?.('change', (e) => {
    if (e.matches) [...pending].forEach(showFinal);
  });

  /* ---------- Init ---------- */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', update);
  } else {
    update();
  }
  window.addEventListener('load', update);
})();
