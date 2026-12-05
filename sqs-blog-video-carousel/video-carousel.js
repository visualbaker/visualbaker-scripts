/* Blog Video Carousel — renders a blog's posts as video cards */
(function () {
  'use strict';

  /* ── SETTINGS (overridable per block with data-* attributes) ── */
  var CONFIG = {
    rootSelector: '[data-vb-video-carousel]',
    source: '',             // data-source — the blog to pull posts from (required, e.g. "/portfolio")
    limit: 12,              // data-limit
    sort: '',               // data-sort="order" to sort by each post's data-order number
    columns: 4,             // data-columns — cards across on desktop
    showCategory: true,     // data-category="false" to hide
    showTags: true,         // data-tags="false" to hide
    autoplay: false,        // data-autoplay="true" to start videos when they scroll into view
    debug: false            // data-debug="true"
  };

  var ICONS = {
    play:  '<svg class="vb-i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z" fill="currentColor"/></svg>',
    pause: '<svg class="vb-i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
    muted: '<svg class="vb-i-muted" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
    sound: '<svg class="vb-i-sound" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    prev:  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4l-8 8 8 8"/></svg>',
    next:  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4l8 8-8 8"/></svg>'
  };

  var VIDEO_FILE = /[^"'\s()<>]+\.(mp4|webm|mov)(\?[^"'\s()<>]*)?/i;

  var cards = [];        // every card on the page, across blocks
  var soundCard = null;  // only one card may play sound
  var rafId = 0;
  var debug = false;

  function log() { if (debug) console.warn.apply(console, ['[Video Carousel]'].concat([].slice.call(arguments))); }

  function attr(root, name, fallback) {
    var v = root.getAttribute('data-' + name);
    return v === null || v === '' ? fallback : v;
  }

  function isOff(value) { return String(value).toLowerCase() === 'false'; }

  /* ── Find a post's video file ── */
  function findVideo(html, base) {
    if (!html) return null;
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var el = doc.querySelector('[data-thumb-video]');
    var url = el && el.getAttribute('data-thumb-video');
    if (!url) { el = doc.querySelector('video[src], video source[src]'); url = el && el.getAttribute('src'); }
    if (!url) { el = doc.querySelector('a[href*=".mp4"], a[href*=".webm"], a[href*=".mov"]'); url = el && el.getAttribute('href'); }
    if (!url) { var m = html.match(VIDEO_FILE); url = m && m[0]; }
    if (!url) return null;
    var origin = location.href;
    try { origin = new URL(base || location.href, location.href).href; } catch (err) {}
    try { return new URL(url.replace(/&amp;/g, '&'), origin).href; } catch (err) { return null; }
  }

  /* ── Find a post's position number (data-order="10" in a Code Block) ── */
  function findOrder(html) {
    if (!html) return null;
    var els = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('[data-order]');
    for (var i = 0; i < els.length; i++) {
      var value = els[i].getAttribute('data-order').trim();
      if (value !== '' && isFinite(Number(value))) return Number(value);
    }
    return null;
  }

  /* ── Fetch one post's body ── */
  function fetchBody(href) {
    var base = href.split('#')[0];
    var url = base + (base.indexOf('?') > -1 ? '&' : '?') + 'format=json';
    return fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (text) {
        try { return JSON.parse(text).item.body || ''; } catch (err) { return ''; }
      });
  }

  /* ── Numbered posts first (low to high), the rest keep the blog's order ── */
  function sortByOrder(posts) {
    return Promise.all(posts.map(function (post, index) {
      var entry = { post: post, index: index, order: findOrder(post.body) };
      // Fetch only when the collection data shows neither a number nor a video
      if (entry.order !== null || findVideo(post.body, post.fullUrl) || !post.fullUrl) return entry;
      return fetchBody(post.fullUrl)
        .then(function (body) {
          if (body) post.body = body;   // reused for the video, so no second request
          entry.order = findOrder(body);
          return entry;
        })
        .catch(function (err) { log('Lookup failed', post.fullUrl, err); return entry; });
    })).then(function (entries) {
      entries.sort(function (a, b) {
        if (a.order === b.order) return a.index - b.index;
        if (a.order === null) return 1;
        if (b.order === null) return -1;
        return a.order - b.order;
      });
      return entries.map(function (e) {
        log(e.post.fullUrl, 'order:', e.order === null ? 'none' : e.order);
        return e.post;
      });
    });
  }

  /* ── Playback ── */
  function playCard(card, retried) {
    if (!card.video || !card.src || card.userPaused || !card.autoplay && !card.userStarted) return;
    if (!card.video.getAttribute('src')) card.video.src = card.src;
    card.item.classList.add('is-loading');
    var p = card.video.play();
    if (p && p.catch) p.catch(function (err) {
      card.item.classList.remove('is-loading');
      if (!card.video.muted && !retried) { setSound(null); playCard(card, true); return; }
      log('Could not play', card.src, err && err.name);
    });
  }

  function pauseCard(card) {
    if (card.video) card.video.pause();
  }

  function togglePlay(card) {
    var v = card.video;
    if (!v) return;
    if (!v.paused) { card.userPaused = true; v.pause(); return; }  // stays paused until pressed again
    card.userPaused = false;
    card.userStarted = true;
    setSound(card);   // pressing play is a user gesture, so the browser allows sound
    playCard(card);
  }

  // Only one card anywhere may have sound; pass null to mute everything
  function setSound(card) {
    soundCard = card;
    cards.forEach(function (c) {
      if (c.video) c.video.muted = c !== card;
      // A video started by hand stops when another one takes the sound
      if (card && c !== card && !c.autoplay) { c.userStarted = false; pauseCard(c); }
      c.item.classList.toggle('is-sound-on', c === card);
      sync(c);
    });
  }

  function sync(card) {
    if (!card.playBtn) return;
    var playing = card.video && !card.video.paused;
    card.item.classList.toggle('is-playing', !!playing);
    card.playBtn.setAttribute('aria-label', (playing ? 'Pause video: ' : 'Play video: ') + card.title);
    card.soundBtn.setAttribute('aria-label', card === soundCard ? 'Mute video' : 'Unmute video');
  }

  function startTicker() {
    if (rafId) return;
    rafId = requestAnimationFrame(function tick() {
      var running = false;
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        if (!c.video || c.video.paused) continue;
        running = true;
        var d = c.video.duration;
        if (d && isFinite(d)) c.bar.style.transform = 'scaleX(' + (c.video.currentTime / d) + ')';
      }
      rafId = running ? requestAnimationFrame(tick) : 0;
    });
  }

  /* ── Add the video layer to a card once its file is known ── */
  function buildVideo(card) {
    if (!card.src || card.video || !card.media) return;
    var item = card.item;
    var media = card.media;

    var v = document.createElement('video');
    v.className = 'vb-vc-video';
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.loop = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('preload', 'none');
    v.setAttribute('disablepictureinpicture', '');
    v.setAttribute('disableremoteplayback', '');
    v.setAttribute('aria-hidden', 'true');
    media.appendChild(v);
    card.video = v;

    // The thumbnail plays and pauses instead of opening the post; the title still links
    media.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.vb-vc-btn')) return;
      e.preventDefault();
      togglePlay(card);
    });
    media.setAttribute('tabindex', '-1');
    media.style.cursor = 'pointer';

    var ui = document.createElement('div');
    ui.className = 'vb-vc-ui';
    ui.innerHTML =
      '<button type="button" class="vb-vc-btn vb-vc-play">' + ICONS.play + ICONS.pause + '</button>' +
      '<button type="button" class="vb-vc-btn vb-vc-sound">' + ICONS.muted + ICONS.sound + '</button>' +
      '<div class="vb-vc-track-line" aria-hidden="true"><div class="vb-vc-bar"></div></div>';
    media.appendChild(ui);

    card.playBtn = ui.querySelector('.vb-vc-play');
    card.soundBtn = ui.querySelector('.vb-vc-sound');
    card.bar = ui.querySelector('.vb-vc-bar');

    card.playBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      togglePlay(card);
    });

    card.soundBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      setSound(card === soundCard ? null : card);
      if (card !== soundCard) return;
      card.userPaused = false;
      card.userStarted = true;
      playCard(card);
    });

    v.addEventListener('playing', function () {
      item.classList.add('is-started');
      item.classList.remove('is-loading');
      sync(card);
      startTicker();
    });
    v.addEventListener('pause', function () { sync(card); });
    v.addEventListener('waiting', function () { item.classList.add('is-loading'); });
    v.addEventListener('canplay', function () { item.classList.remove('is-loading'); });
    v.addEventListener('error', function () {
      if (!v.getAttribute('src')) return;
      log('Video file failed to load', card.src);
      item.classList.remove('is-started', 'is-loading');
    });

    sync(card);
    if (card.visible) playCard(card);
  }

  /* ── Collection data often omits post bodies; fetch the post itself ── */
  function resolve(card) {
    if (card.src || card.lookup || !card.href) return;
    var base = card.href.split('#')[0];
    card.lookup = fetchBody(card.href)
      .then(function (body) {
        card.src = findVideo(body, base);
        log(base, '\u2192', card.src || 'no .mp4 found in this post');
        buildVideo(card);
      })
      .catch(function (err) { log('Lookup failed', base, err); });
  }

  var fetchIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      fetchIO.unobserve(e.target);
      if (e.target.vbCard) resolve(e.target.vbCard);
    });
  }, { rootMargin: '600px' });

  var viewIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var card = e.target.vbCard;
      if (!card) return;
      card.visible = e.intersectionRatio >= 0.4;
      if (!card.video) return;
      if (card.visible) playCard(card);
      else if (card !== soundCard) pauseCard(card);
    });
  }, { threshold: [0, 0.4] });

  /* ── Build one card ── */
  function makeCard(data, opts) {
    var item = document.createElement('li');
    item.className = 'vb-vc-item';

    var href = data.sourceUrl || data.fullUrl;
    var external = /^https?:\/\//i.test(href) && href.indexOf(location.host) === -1;

    var media = document.createElement(href ? 'a' : 'div');
    media.className = 'vb-vc-media';
    if (href) {
      media.href = href;
      media.setAttribute('aria-label', data.title || 'Open project');
      if (external) { media.target = '_blank'; media.rel = 'noopener'; }
    }

    if (data.assetUrl) {
      var img = document.createElement('img');
      img.className = 'vb-vc-image';
      img.src = data.assetUrl + (data.assetUrl.indexOf('?') > -1 ? '&' : '?') + 'format=1000w';
      img.alt = data.title || '';
      img.loading = 'lazy';
      img.decoding = 'async';
      media.appendChild(img);
    }

    var card = {
      item: item,
      media: media,
      href: data.fullUrl,
      title: (data.title || 'project').trim(),
      src: findVideo(data.body, data.fullUrl),
      autoplay: opts.autoplay,
      visible: false
    };
    item.vbCard = card;
    buildVideo(card);

    item.appendChild(media);

    /* Text below the thumbnail */
    var text = document.createElement('div');
    text.className = 'vb-vc-text';

    var title = document.createElement(href ? 'a' : 'span');
    title.className = 'vb-vc-title';
    if (href) {
      title.href = href;
      if (external) { title.target = '_blank'; title.rel = 'noopener'; }
    }
    title.textContent = card.title;
    text.appendChild(title);

    if (opts.showCategory && data.categories && data.categories.length) {
      var cat = document.createElement('span');
      cat.className = 'vb-vc-category';
      cat.textContent = data.categories[0];
      text.appendChild(cat);
    }

    if (opts.showTags && data.tags && data.tags.length) {
      var tags = document.createElement('ul');
      tags.className = 'vb-vc-tags';
      data.tags.forEach(function (name) {
        var li = document.createElement('li');
        li.textContent = name;
        tags.appendChild(li);
      });
      text.appendChild(tags);
    }

    item.appendChild(text);

    cards.push(card);
    viewIO.observe(item);
    if (!card.src) fetchIO.observe(item);
    return item;
  }

  /* ── Editor detection — the preview runs in an iframe, so ask the frame around it ── */
  function editorCheck() {
    var editing = false;
    var b = document.body;
    if (b && (b.classList.contains('sqs-edit-mode') || b.classList.contains('sqs-edit-mode-active'))) editing = true;
    if (!editing && /[?&](sqs_edit|editMode)=/.test(location.search)) editing = true;
    if (!editing && window !== window.top) {
      try {
        var outer = window.parent.document;
        editing = outer.documentElement.classList.contains('editing-page') ||
                  outer.body.classList.contains('squarespace-editable');
      } catch (err) {}
    }
    document.documentElement.classList.toggle('vb-edit-mode', editing);
  }

  function watchEditor() {
    editorCheck();
    var opts = { attributes: true, attributeFilter: ['class'] };
    if (document.body) new MutationObserver(editorCheck).observe(document.body, opts);
    if (window === window.top) return;
    try {
      var outer = window.parent.document;
      new MutationObserver(editorCheck).observe(outer.documentElement, opts);
      new MutationObserver(editorCheck).observe(outer.body, opts);
    } catch (err) {}
  }

  /* ── Editor-only note (hidden from visitors by CSS) ── */
  function makeNote(opts) {
    var note = document.createElement('div');
    note.className = 'vb-vc-note';
    note.innerHTML =
      '<p class="vb-vc-note-title">Video carousel</p>' +
      '<p>Pulling posts from <code>' + (opts.source || 'nothing yet — add data-source') + '</code>' +
      ', showing up to ' + opts.limit + ' in ' + opts.columns + ' columns.</p>' +
      '<p>Each card plays the video from that post. To change a video, edit the post. ' +
      'To change this section, edit this Code Block: <code>data-source</code> picks the blog, ' +
      '<code>data-limit</code> how many posts, <code>data-columns</code> how many across, ' +
      '<code>data-sort="order"</code> sorts by the <code>data-order</code> number in each post, ' +
      '<code>data-autoplay="true"</code> starts videos on their own.</p>' +
      '<p class="vb-vc-note-small">This box only shows while editing. Visitors never see it.</p>';
    return note;
  }

  /* ── Build one carousel ── */
  function build(root) {
    if (root.hasAttribute('data-vb-ready')) return;
    root.setAttribute('data-vb-ready', '');

    var opts = {
      source: attr(root, 'source', CONFIG.source),
      limit: parseInt(attr(root, 'limit', CONFIG.limit), 10) || CONFIG.limit,
      sort: String(attr(root, 'sort', CONFIG.sort)).toLowerCase(),
      columns: parseInt(attr(root, 'columns', CONFIG.columns), 10) || CONFIG.columns,
      showCategory: !isOff(attr(root, 'category', CONFIG.showCategory)),
      showTags: !isOff(attr(root, 'tags', CONFIG.showTags)),
      autoplay: String(attr(root, 'autoplay', CONFIG.autoplay)).toLowerCase() === 'true' &&
                !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
                !(navigator.connection && navigator.connection.saveData)
    };
    if (String(attr(root, 'debug', CONFIG.debug)).toLowerCase() === 'true') debug = true;

    root.classList.add('vb-vc');

    if (!opts.source) {
      log('No data-source set on this block — add data-source="/your-blog-url"');
      root.classList.add('is-empty');
      root.innerHTML = '';
      root.appendChild(makeNote(opts));
      return;
    }

    root.style.setProperty('--vb-vc-columns', opts.columns);
    root.innerHTML =
      '<div class="vb-vc-viewport"><ul class="vb-vc-list"></ul></div>' +
      '<div class="vb-vc-nav">' +
        '<button type="button" class="vb-vc-arrow vb-vc-prev" aria-label="Previous">' + ICONS.prev + '</button>' +
        '<button type="button" class="vb-vc-arrow vb-vc-next" aria-label="Next">' + ICONS.next + '</button>' +
      '</div>';

    root.appendChild(makeNote(opts));

    var viewport = root.querySelector('.vb-vc-viewport');
    var list = root.querySelector('.vb-vc-list');
    var prev = root.querySelector('.vb-vc-prev');
    var next = root.querySelector('.vb-vc-next');

    function step() {
      var one = list.firstElementChild;
      return one ? one.getBoundingClientRect().width + 20 : viewport.clientWidth;
    }
    function updateArrows() {
      var max = viewport.scrollWidth - viewport.clientWidth - 2;
      prev.disabled = viewport.scrollLeft <= 2;
      next.disabled = viewport.scrollLeft >= max;
      root.classList.toggle('is-static', max <= 2);
    }
    prev.addEventListener('click', function () { viewport.scrollBy({ left: -step(), behavior: 'smooth' }); });
    next.addEventListener('click', function () { viewport.scrollBy({ left: step(), behavior: 'smooth' }); });
    viewport.addEventListener('scroll', updateArrows, { passive: true });
    window.addEventListener('resize', updateArrows);

    var url = opts.source.split('#')[0];
    url += (url.indexOf('?') > -1 ? '&' : '?') + 'format=json';

    fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var items = (data && data.items) || [];
        log(items.length + ' post(s) from ' + opts.source);
        if (!items.length) { root.classList.add('is-empty'); return; }
        // Sort before applying the limit, so a low number is never cut off
        var ordered = opts.sort === 'order' ? sortByOrder(items) : Promise.resolve(items);
        return ordered.then(function (posts) {
          posts.slice(0, opts.limit).forEach(function (post) {
            list.appendChild(makeCard(post, opts));
          });
          root.classList.add('is-ready');
          updateArrows();

          // Arrows sit level with the middle of the thumbnails
          var media = list.querySelector('.vb-vc-media');
          if (media) {
            var setHeight = function () {
              root.style.setProperty('--vb-vc-media-h', media.getBoundingClientRect().height + 'px');
            };
            setHeight();
            if (window.ResizeObserver) new ResizeObserver(setHeight).observe(media);
            else window.addEventListener('resize', setHeight);
          }
        });
      })
      .catch(function (err) { log('Could not load ' + opts.source, err); root.classList.add('is-empty'); });
  }

  function scan() { document.querySelectorAll(CONFIG.rootSelector).forEach(build); }

  function init() {
    watchEditor();
    scan();
    // The editor renders Code Blocks after page load, so catch blocks that arrive late
    if (document.body) {
      var queued = 0;
      new MutationObserver(function () {
        cancelAnimationFrame(queued);
        queued = requestAnimationFrame(scan);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  document.addEventListener('visibilitychange', function () {
    cards.forEach(function (card) {
      if (!card.video || !card.src) return;
      if (document.hidden) card.video.pause();
      else if (card.visible) playCard(card);
    });
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
