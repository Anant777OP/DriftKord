/* DriftKord bridge for Spotify, Apple Music, TIDAL and Amazon Music web players.
 * Runs at the start of every document in the embedded service view. `window.__DK_SERVICE` is set
 * by the host just before this script. It only observes and remote-controls the page's own player:
 *  - finds the playing media element (including detached `new Audio()` elements) by watching play()
 *  - reads now-playing info from the Media Session API the service already publishes
 *  - drives play/pause/next/prev/seek through the service's own Media Session handlers or buttons
 * For services marked routable (Bandcamp, SoundCloud, radio, your own website) unprotected audio can
 * also be handed to DriftKord's engine; anything with DRM media keys is always left alone.
 */
(function () {
  'use strict';
  if (window.__WA || window.top !== window) return;
  const SERVICE = window.__DK_SERVICE || 'web';

  // ------------------------------------------------------------ media elements
  const elements = new Set();
  let current = null;
  let ended = false;
  let announced = ''; // song last reported as 'play'
  function track(el) {
    if (!el || elements.has(el)) return;
    elements.add(el);
    el.addEventListener('play', () => { current = el; ended = false; report('play'); });
    el.addEventListener('pause', () => { if (el === current) report('pause'); });
    el.addEventListener('ended', () => { if (el === current) { ended = true; report('ended'); } });
    el.addEventListener('loadedmetadata', () => { if (el === current) report('state'); });
  }
  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    track(this);
    current = this;
    return origPlay.apply(this, arguments);
  };
  function scan() { document.querySelectorAll('audio,video').forEach(track); }
  // Services keep short looping helper clips (silence/keep-alive) next to the real stream; those
  // must never be taken for the song, or the song length shows as a few seconds that keep looping.
  function isHelper(el) {
    const d = el.duration;
    return el.loop || (isFinite(d) && d > 0 && d < 20);
  }
  function score(el) {
    let s = 0;
    if (!el.paused) s += 4;
    if (!isHelper(el)) s += 2;
    if (el.readyState > 0) s += 1;
    return s;
  }
  function media() {
    let best = null, bestScore = -1;
    for (const el of elements) {
      const sc = score(el) + (el === current ? 0.5 : 0);
      if (sc > bestScore) { best = el; bestScore = sc; }
    }
    if (best) current = best;
    return best;
  }

  // ------------------------------------------------------------ sound quality of the stream
  // Read from the audio's own header (never from protected content): codec, sample rate, bit depth.
  const LOSSLESS = { FLAC: 1, ALAC: 1, WAV: 1 };
  function sniff(u) {
    const n = Math.min(u.length, 65536);
    const find = (s) => {
      const a = s.charCodeAt(0), b = s.charCodeAt(1), c = s.charCodeAt(2), d = s.charCodeAt(3);
      for (let i = u.indexOf(a); i >= 0 && i + 4 <= n; i = u.indexOf(a, i + 1)) if (u[i + 1] === b && u[i + 2] === c && u[i + 3] === d) return i;
      return -1;
    };
    const q = (codec, rate, bits, kbps) => ({ codec, lossless: !!LOSSLESS[codec], rate: rate || 0, bits: bits || 0, kbps: kbps || 0 });
    const flac = (s) => (s + 14 <= u.length ? q('FLAC', (u[s + 10] << 12) | (u[s + 11] << 4) | (u[s + 12] >> 4), (((u[s + 12] & 1) << 4) | (u[s + 13] >> 4)) + 1) : q('FLAC'));
    const at = (s) => String.fromCharCode(u[0], u[1], u[2], u[3]) === s;
    if (at('fLaC')) return flac(8);
    if (at('RIFF')) return q('WAV', u[24] | (u[25] << 8) | (u[26] << 16), u[34]);
    let i = 0;
    if (u[0] === 73 && u[1] === 68 && u[2] === 51) i = 10 + ((u[6] << 21) | (u[7] << 14) | (u[8] << 7) | u[9]); // ID3 tag before MP3
    if (u[i] === 255 && (u[i + 1] & 0xe6) === 0xe2) {
      const v1 = (u[i + 1] & 24) === 24, k = u[i + 2] >> 4;
      return q('MP3', [44100, 48000, 32000][(u[i + 2] >> 2) & 3] / (v1 ? 1 : 2), 0, (v1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[k]);
    }
    if (i) return q('MP3');
    if (u[0] === 255 && (u[1] & 0xf6) === 0xf0) return q('AAC');
    let p = find('dfLa');
    if (p >= 0) return flac(p + 12);
    p = find('alac');
    if (p >= 0) return q('ALAC');
    p = find('ec-3');
    if (p >= 0) return q('Dolby Digital Plus');
    if (find('Opus') >= 0) return q('Opus', 48000);
    p = find('mp4a');
    if (p >= 0) return q('AAC', (u[p + 28] << 8) | u[p + 29]);
    if (at('OggS')) return q('Vorbis');
    return null;
  }
  const fromMime = (m) => (/flac/i.test(m) ? 'FLAC' : /alac/i.test(m) ? 'ALAC' : /opus/i.test(m) ? 'Opus' : /ec-3/i.test(m) ? 'Dolby Digital Plus' : /mp4a|aac/i.test(m) ? 'AAC' : /mpeg|mp3/i.test(m) ? 'MP3' : null);
  const msQuality = new WeakMap(), bufOwner = new WeakMap(), urlQuality = new Map();
  let msLatest = null;
  const setQ = (ms2, q) => { msQuality.set(ms2, q); msLatest = q; };
  try {
    const add = MediaSource.prototype.addSourceBuffer;
    MediaSource.prototype.addSourceBuffer = function (mime) {
      const b = add.apply(this, arguments);
      const c = fromMime(String(mime));
      if (c && !/^video/i.test(mime)) { bufOwner.set(b, this); setQ(this, { codec: c, lossless: !!LOSSLESS[c], rate: 0, bits: 0, kbps: 0 }); }
      return b;
    };
    const app = SourceBuffer.prototype.appendBuffer;
    SourceBuffer.prototype.appendBuffer = function (data) {
      const owner = bufOwner.get(this);
      if (owner) {
        try {
          const u = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          // only a header piece (ftyp / moov / WebM / raw file start) says anything new
          const box = String.fromCharCode(u[4], u[5], u[6], u[7]);
          if (box === 'ftyp' || box === 'moov' || u[0] === 0x1a || u[0] === 0x66) { const q = sniff(u); if (q) setQ(owner, q); }
          else if (!msQuality.get(owner).kbps && msQuality.get(owner).codec === 'MP3') { const q = sniff(u); if (q && q.kbps) setQ(owner, q); }
        } catch (_) {}
      }
      return app.apply(this, arguments);
    };
    const mk = URL.createObjectURL;
    URL.createObjectURL = function (o) {
      const u = mk.apply(this, arguments);
      if (o instanceof MediaSource) { if (urlQuality.size > 50) urlQuality.delete(urlQuality.keys().next().value); urlQuality.set(u, o); }
      return u;
    };
  } catch (_) {}
  /** What is known about the playing song's quality, or null. `tier` is the service's own badge. */
  function quality(el) {
    const src = srcOf(el);
    const known = urlQuality.get(src);
    let q = known instanceof MediaSource ? msQuality.get(known) : known || (el && (el.srcObject || /^blob:/.test(src)) ? msLatest : null);
    if (!q && /^https?:/.test(src)) {
      const m = src.split(/[?#]/)[0].match(/\.(flac|wav|mp3|m4a|aac|opus|ogg)$/i);
      if (m) { const c = { flac: 'FLAC', wav: 'WAV', mp3: 'MP3', m4a: 'AAC', aac: 'AAC', opus: 'Opus', ogg: 'Vorbis' }[m[1].toLowerCase()]; q = { codec: c, lossless: !!LOSSLESS[c], rate: 0, bits: 0, kbps: 0 }; }
    }
    if (q) return q;
    const b = SERVICE === 'tidal' && document.querySelector('[data-test^="mediastate-indicator-streamingQuality"], [data-test="footer-player"] [data-test*="uality"]');
    const t = b && b.textContent.trim();
    return t && t.length < 24 ? { tier: t } : null;
  }

  // ------------------------------------------------------------ Media Session (metadata, handlers, position)
  const actions = {};
  let posState = null; // { duration, position, rate, at }
  const ms = navigator.mediaSession;
  if (ms) {
    // patch the prototype as well as the instance, whichever way the page calls them
    const proto = Object.getPrototypeOf(ms);
    try {
      const origSet = proto.setActionHandler;
      proto.setActionHandler = function (action, handler) {
        actions[action] = handler;
        return origSet.call(this, action, handler);
      };
    } catch (_) {}
    try {
      const origPos = proto.setPositionState;
      if (origPos) {
        proto.setPositionState = function (st) {
          if (st && isFinite(st.duration) && st.duration > 0) posState = { duration: st.duration, position: st.position || 0, rate: st.playbackRate || 1, at: performance.now() };
          else posState = null;
          return origPos.call(this, st);
        };
      }
    } catch (_) {}
  }
  /** Is the song playing? The page's own Media Session state is the most reliable signal. */
  function isPlaying(el) {
    const st = ms && ms.playbackState;
    if (st === 'playing') return true;
    if (st === 'paused') return false;
    return !!(el && !el.paused && !isHelper(el));
  }

  // ------------------------------------------------------------ the service's own time display
  const TIME_SELECTORS = {
    spotify: ['[data-testid="playback-position"]', '[data-testid="playback-duration"]'],
    tidal: ['[data-test="current-time"]', '[data-test="duration"]'],
    apple: ['.playback-time .playback-time__current, [data-testid="playback-time-current"]', '.playback-time .playback-time__total, [data-testid="playback-time-total"]'],
    amazon: ['[data-testid="PlaybackPosition"], [data-testid="Transport_ElapsedTime"]', '[data-testid="PlaybackDuration"], [data-testid="Transport_Duration"]'],
  };
  function parseTime(s) {
    if (!s) return NaN;
    const neg = /^\s*[-−]/.test(s);
    const m = s.match(/(\d+):(\d{2})(?::(\d{2}))?/);
    if (!m) return NaN;
    const v = m[3] !== undefined ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    return neg ? -v : v;
  }
  function domRaw() {
    const sel = TIME_SELECTORS[SERVICE];
    if (!sel) return null;
    const p = parseTime(document.querySelector(sel[0])?.textContent);
    let d = parseTime(document.querySelector(sel[1])?.textContent);
    if (!isFinite(p) || !isFinite(d)) return null;
    if (d < 0) d = p - d; // "remaining time" display
    return d > 0 ? { position: Math.min(p, d), duration: d } : null;
  }
  // The page only shows whole seconds. Sample it 10×/s and remember the moment the number ticks
  // over: that moment is exactly "N.0 s", so the position between ticks is known to ~0.1 s.
  let anchor = null; // { p, d, at }
  setInterval(() => {
    const r = domRaw();
    if (!r) { anchor = null; return; }
    if (!anchor || r.position !== anchor.p || r.duration !== anchor.d) anchor = { p: r.position, d: r.duration, at: performance.now(), fresh: !!anchor && r.position === anchor.p + 1 };
  }, 100);
  function domTime() {
    const r = domRaw();
    if (!r) return null;
    if (!anchor || anchor.p !== r.position) return r;
    // only trust the sub-second phase when we actually saw the tick happen
    const frac = anchor.fresh && isPlaying(media()) ? Math.min(0.999, (performance.now() - anchor.at) / 1000) : 0;
    return { position: Math.min(r.duration, r.position + frac), duration: r.duration };
  }
  function act(name, extra) {
    const h = actions[name];
    if (!h) return false;
    try { h(Object.assign({ action: name }, extra || {})); return true; } catch (_) { return false; }
  }

  // ------------------------------------------------------------ the service's own transport controls
  const BAR_SELECTORS = [
    'aside[data-testid="now-playing-bar"]', // Spotify
    '[data-testid="chrome-player"]', // Apple Music
    '[data-test="footer-player"]', '#footerPlayer', // TIDAL
    '[data-testid="Transport"]', '[data-testid="NowPlayingBar"]', 'music-transport', '#transport', // Amazon Music
  ];
  const CONTROLS = {
    spotify: { next: '[data-testid="control-button-skip-forward"]', prev: '[data-testid="control-button-skip-back"]', toggle: '[data-testid="control-button-playpause"]', progress: '[data-testid="playback-progressbar"]' },
    tidal: { next: '[data-test="next"]', prev: '[data-test="previous"]', toggle: '[data-test="play"], [data-test="pause"]', progress: '[data-test="progress-bar"], [data-test="interaction-layer"]' },
    apple: { progress: '[data-testid="chrome-player"] input[type="range"], amp-lcd input[type="range"], [data-testid="chrome-player"] [role="slider"]' },
    amazon: { progress: '[data-testid*="rogress" i], [data-testid*="Scrubber" i], [data-testid*="Seek" i]' },
  };
  const LABELS = {
    next: /^(next|skip forward|skip to next|next track|next song)\b/i,
    prev: /^(previous|prev|skip back|skip to previous|previous track|previous song)\b/i,
    toggle: /^(play|pause)\b/i,
  };
  const label = (b) => (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').trim();
  /** The service's player bar (known selector, or the strip that holds previous + play + next). */
  function playerBar() {
    for (const s of BAR_SELECTORS) { const e = document.querySelector(s); if (e) return e; }
    return document.querySelector('[data-dk-bar]');
  }
  function control(kind) {
    const sel = (CONTROLS[SERVICE] || {})[kind];
    if (sel) { const e = document.querySelector(sel); if (e) return e; }
    // by label, inside the player bar only (pages also have "Next" buttons for carousels and history)
    const bar = playerBar();
    if (!bar || !LABELS[kind]) return null;
    return [...bar.querySelectorAll('button,[role="button"],music-button')].find((b) => LABELS[kind].test(label(b))) || null;
  }
  function click(kind) {
    const b = control(kind);
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
    b.click();
    return true;
  }
  const songKey = () => { const md = ms && ms.metadata; return md ? (md.title || '') + '|' + (md.artist || '') : ''; };
  /** Skip with the service's own button; if that isn't there or nothing changes, use its Media
   *  Session handler (each is tried once, never both blindly, so a song is never skipped twice). */
  function skip(kind) {
    const action = kind === 'next' ? 'nexttrack' : 'previoustrack';
    const before = songKey();
    const t0 = timing(media()).position;
    const changed = () => songKey() !== before || timing(media()).position < Math.min(t0, 3) - 0.5 || (kind === 'prev' && t0 > 4 && timing(media()).position < 3);
    if (click(kind)) {
      setTimeout(() => { if (!changed()) act(action); }, 1500);
    } else if (!act(action)) {
      return;
    }
    setTimeout(() => report('state'), 600);
  }

  // ------------------------------------------------------------ seeking
  function fireMouse(target, type, x, y) {
    const Ctor = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: type.endsWith('up') ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window }));
  }
  /** Seek through the service's own progress bar (a range input, or a slider clicked at a spot). */
  function seekByBar(frac) {
    const sel = (CONTROLS[SERVICE] || {}).progress;
    const root = (sel && document.querySelector(sel)) || null;
    const bar = playerBar();
    const scope = root || bar;
    if (!scope) return false;
    const range = scope.matches('input[type="range"]') ? scope : [...scope.querySelectorAll('input[type="range"]')].find((r) => !/volume/i.test(label(r) + ' ' + (r.closest('[class*="olume"],[data-testid*="olume"]') ? 'volume' : '')));
    if (range && +range.max > 0 && !/volume/i.test(label(range))) {
      const max = +range.max, min = +range.min || 0;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(range, String(min + (max - min) * frac));
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
      // some players commit the seek on pointer release
      const r = range.getBoundingClientRect();
      if (r.width > 0) { const x = r.left + r.width * frac, y = r.top + r.height / 2; fireMouse(range, 'pointerup', x, y); fireMouse(range, 'mouseup', x, y); }
      return true;
    }
    const slider = scope.matches('[role="slider"]') ? scope : root || [...scope.querySelectorAll('[role="slider"],[class*="progress" i],[class*="scrub" i]')].filter((e) => !/volume/i.test(label(e) + ' ' + (e.className || '')) && e.getBoundingClientRect().width > 80).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    if (!slider) return false;
    const r = slider.getBoundingClientRect();
    if (r.width <= 0) return false;
    const x = r.left + r.width * frac, y = r.top + r.height / 2;
    for (const type of ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup', 'click']) fireMouse(slider, type, x, y);
    return true;
  }

  // ------------------------------------------------------------ reporting
  function post(msg) {
    try { window.chrome.webview.postMessage('WAYT:' + JSON.stringify(msg)); } catch (_) {}
  }
  /** Song position and length: Media Session position state → the service's own time display →
   *  the media element (only when it really holds the whole song). */
  function timing(el) {
    if (posState) {
      const p = posState.position + (isPlaying(el) ? ((performance.now() - posState.at) / 1000) * posState.rate : 0);
      return { position: Math.max(0, Math.min(posState.duration, p)), duration: posState.duration };
    }
    const dom = domTime();
    if (dom) return dom;
    if (el && !isHelper(el) && isFinite(el.duration)) return { position: el.currentTime, duration: el.duration };
    return { position: 0, duration: 0 };
  }
  /** Pages without song details (many smaller sites): use the page title and the site's name. */
  function pageMeta() {
    if (SERVICE !== 'web' && SERVICE !== 'bandcamp') return null;
    const el = media();
    if (!el || isHelper(el) || (el.paused && !el.currentTime)) return null;
    if (SERVICE === 'bandcamp') {
      const text = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
      const bar = document.querySelector('.player-bar'); // Discover and other lists: "Song by Artist 00:02 …"
      const m = bar && bar.innerText.replace(/\s+/g, ' ').trim().match(/^(.+?) by (.+?) \d+:\d\d/);
      const img = document.querySelector(m ? '.floating-player img' : '#tralbumArt img');
      const artwork = img && img.src ? [{ src: img.src }] : null;
      if (m) return { title: m[1], artist: m[2], album: '', artwork };
      const by = [...document.querySelectorAll('#name-section h3 a')].map((a) => a.textContent.trim());
      const title = text('.track_info .title') || text('#name-section .trackTitle');
      if (title) return { title, artist: by[by.length - 1] || '', album: by.length > 1 ? by[0] : text('.track_info .title') ? text('#name-section .trackTitle') : '', artwork };
    }
    return { title: (document.title || location.hostname).trim(), artist: location.hostname.replace(/^www\./, ''), album: '', artwork: null };
  }
  function report(kind) {
    const el = media();
    const t = timing(el);
    const md = (ms && ms.metadata && ms.metadata.title ? ms.metadata : null) || pageMeta();
    const title = md && md.title ? md.title : '';
    const artist = md && md.artist ? md.artist : '';
    if (kind === 'play' && title) announced = title + '|' + artist;
    let art = null;
    if (md && md.artwork && md.artwork.length) {
      let best = md.artwork[0], bestSize = 0;
      for (const a of md.artwork) {
        const n = parseInt(String(a.sizes || '0').split('x')[0], 10) || 0;
        if (n >= bestSize) { best = a; bestSize = n; }
      }
      art = best.src || null;
    }
    post({
      kind: kind || 'state',
      service: SERVICE,
      videoId: title ? 'svc:' + SERVICE + ':' + title + '|' + artist : null,
      title,
      artist,
      album: md && md.album ? md.album : '',
      artUrl: art,
      position: t.position,
      duration: t.duration,
      paused: !isPlaying(el),
      volume: el ? el.volume : 1,
      adsSkipped: 0,
      routed: ROUTABLE ? wantRoute : false,
      routeBlocked: ROUTABLE ? routeBlocked : undefined,
      quality: quality(el),
      url: location.href,
    });
  }
  let lastSig = '';
  setInterval(() => {
    scan();
    const el = media();
    const md = (ms && ms.metadata && ms.metadata.title ? ms.metadata : null) || pageMeta();
    const song = md && md.title ? md.title + '|' + (md.artist || '') : '';
    const playing = isPlaying(el);
    const sig = song + playing;
    ensureStyle();
    if (integrated) hideBars();
    if (playing && song && song !== announced) {
      // a new song is playing (or its details just arrived): announce it like a fresh play
      announced = song;
      report('play');
    } else if (playing || sig !== lastSig) {
      // report every second while playing, and whenever the play state changes
      report('state');
    }
    lastSig = sig;
  }, 1000);

  // ------------------------------------------------------------ hide the service's own player bar
  // When DriftKord's player bar is in charge ("DriftKord controls"), the page's duplicate transport is
  // hidden. It stays in the page (only invisible), so the service keeps working normally.
  let integrated = false;
  function hideBars() {
    // fallback for layouts without a known selector: the slim, wide strip that holds the
    // previous + play/pause + next buttons together
    const nexts = [...document.querySelectorAll('button,[role="button"]')].filter((b) => LABELS.next.test(label(b)) && b.getBoundingClientRect().width > 0);
    for (const nx of nexts) {
      let el = nx.parentElement, bar = null;
      while (el && el !== document.body) {
        const r = el.getBoundingClientRect();
        if (r.height > 140) break;
        const btns = [...el.querySelectorAll('button,[role="button"]')].map(label);
        if (btns.some((l) => LABELS.prev.test(l)) && btns.some((l) => /^(play|pause)/i.test(l)) && r.width >= innerWidth * 0.4) bar = el;
        el = el.parentElement;
      }
      if (bar) bar.setAttribute('data-dk-bar', '');
    }
  }
  let style = null;
  function ensureStyle() {
    const root = document.documentElement;
    if (!root) return;
    if (!style) {
      style = document.createElement('style');
      style.textContent = 'html.dk-integrated [data-dk-bar],' + BAR_SELECTORS.map((s) => 'html.dk-integrated ' + s).join(',') + '{position:fixed!important;left:0!important;right:0!important;bottom:0!important;top:auto!important;opacity:0!important;pointer-events:none!important;z-index:-1!important}';
    }
    if (!style.isConnected) (document.head || root).appendChild(style);
    root.classList.toggle('dk-integrated', integrated);
  }


  // ------------------------------------------------------------ route plain (non-DRM) radio audio into DriftKord's engine
  // Only for services the host marks routable (internet radio). The page's own element is never
  // hooked: when the station's server allows it (CORS), a private copy of the same live stream is
  // played through Web Audio, captured as PCM for DriftKord's engine (EQ, DSP, output device), and
  // the page's element is muted. Streams that don't allow it (or HLS/MSE, or anything with DRM
  // media keys) simply keep playing directly, and the host is told `routeBlocked`.
  var ROUTABLE = !!window.__DK_ROUTABLE;
  var wantRoute = false, routeBlocked = false, routing = false;
  // On-demand services (whole songs you can seek in). Their MSE streams (blob:) are hooked directly:
  // the page fetched that data itself, so Web Audio may read it. Progressive files use the private
  // copy like radio, kept in step with the page's playback position.
  const ONDEMAND = SERVICE === 'bandcamp' || SERVICE === 'soundcloud' || SERVICE === 'web';
  const hookNodes = new WeakMap();
  // elements the page already wired into its own Web Audio graph: they can't be hooked, and must
  // then count as "not copyable" every time, or the route state would flip on/off forever
  const unhookable = new WeakSet();
  let hookedEl = null;
  function flushPcm() { try { window.chrome.webview.postMessage('WAPCMFLUSH'); } catch (_) {} }

  // Pages with their own Web Audio mixer (SoundCloud): their player is already wired into that mixer
  // and can't be hooked again. Everything such a page sends to the speakers passes through a small
  // tap (in -> out -> speakers), so DriftKord can take the sound there and silence the direct path.
  const pageSource = new WeakMap(); // media element -> the page's own source node
  const taps = new WeakMap(); // AudioContext -> tap
  let activeTap = null, ownNodes = false;
  const nodeConnect = AudioNode.prototype.connect, nodeDisconnect = AudioNode.prototype.disconnect;
  function tapOf(ctx) {
    let t = taps.get(ctx);
    if (!t) {
      t = { ctx, in: new GainNode(ctx), out: new GainNode(ctx), cap: null, state: 'idle' };
      nodeConnect.call(t.in, t.out);
      nodeConnect.call(t.out, ctx.destination);
      taps.set(ctx, t);
    }
    return t;
  }
  const tapped = (node, dest) => dest instanceof AudioDestinationNode && node.context instanceof AudioContext && node.context !== ractx;
  if (ONDEMAND && ROUTABLE) {
    AudioNode.prototype.connect = function (dest) {
      if (!tapped(this, dest)) return nodeConnect.apply(this, arguments);
      nodeConnect.call(this, tapOf(this.context).in, ...[].slice.call(arguments, 1));
      return dest;
    };
    AudioNode.prototype.disconnect = function (dest) {
      if (!tapped(this, dest)) return nodeDisconnect.apply(this, arguments);
      return nodeDisconnect.call(this, tapOf(this.context).in, ...[].slice.call(arguments, 1));
    };
    const pageMes = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (el) {
      const n = pageMes.apply(this, arguments);
      if (!ownNodes) pageSource.set(el, n);
      return n;
    };
  }
  /** Our own capture sources, not the page's. */
  function ownSource(el) { ownNodes = true; try { return rctx().createMediaElementSource(el); } finally { ownNodes = false; } }
  function sendPcm(buf) { try { window.chrome.webview.postMessage('WAPCM:' + b64(buf)); } catch (_) {} }
  function startTap(t, el) {
    if (activeTap === t) return true;
    deviceless(t.ctx, true);
    if (t.state === 'idle') {
      t.state = 'loading';
      if (t.ctx.sampleRate === 48000) {
        t.ctx.audioWorklet.addModule('/__driftkord__/capture.js').then(() => {
          t.cap = new AudioWorkletNode(t.ctx, 'dk-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
          t.cap.port.onmessage = (e) => { if (routing && activeTap === t && isPlaying(media())) sendPcm(e.data); };
          nodeConnect.call(t.cap, t.ctx.destination); // the worklet writes silence; this only keeps it running
          t.state = 'ready';
          syncRoute();
        }).catch(() => { t.state = 'failed'; syncRoute(); });
      } else if (rstate === 'ready') {
        // another sample rate: carry it into our 48 kHz context, which converts it
        t.cap = t.ctx.createMediaStreamDestination();
        t.bridge = rctx().createMediaStreamSource(t.cap.stream);
        t.bridge.connect(rnode);
        t.state = 'ready';
      } else { t.state = 'idle'; ensureNode(); }
    }
    if (t.state === 'failed') { unhookable.add(el); return false; }
    if (t.state !== 'ready') return false;
    stopTap();
    activeTap = t;
    nodeConnect.call(t.in, t.cap);
    t.out.gain.value = 0;
    el.volume = 1; // DriftKord's volume control takes over
    flushPcm();
    return true;
  }
  // DriftKord's exclusive output takes the sound device away from the browser, which would freeze a
  // running mixer (and the song with it). While routed, mixers therefore run without any device.
  function deviceless(ctx, on) {
    if (!ctx || !ctx.setSinkId) return;
    const want = on ? 'none' : '';
    if (ctx.__dkSink === want) return;
    ctx.__dkSink = want;
    ctx.setSinkId(on ? { type: 'none' } : '').then(() => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }).catch(() => { ctx.__dkSink = undefined; });
  }
  function stopTap() {
    const t = activeTap;
    if (!t) return;
    activeTap = null;
    try { nodeDisconnect.call(t.in, t.cap); } catch (_) {}
    t.out.gain.value = 1;
    deviceless(t.ctx, false);
  }

  // Files whose server doesn't allow other pages to read them (Bandcamp): DriftKord downloads the
  // same unprotected file and hands it back, and the private copy plays that.
  let fetched = null; // { src, url: blob url | null while loading | false when refused }
  function viaHost(src) {
    if (fetched && fetched.src === src) return fetched.url;
    if (fetched && fetched.url) URL.revokeObjectURL(fetched.url);
    const mine = (fetched = { src, url: null });
    fetch('/__driftkord__/media?k=__DK_TOKEN__&u=' + encodeURIComponent(src), { cache: 'no-store' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then(async (b) => {
        const q = sniff(new Uint8Array(await b.slice(0, 65536).arrayBuffer()));
        if (q) urlQuality.set(src, q);
        if (fetched === mine) mine.url = URL.createObjectURL(b);
      })
      .catch(() => { mine.url = false; })
      .then(() => { if (fetched === mine) { syncRoute(); report('state'); } });
    return null;
  }
  function hookOf(el) {
    let n = hookNodes.get(el);
    if (!n) {
      try { n = ownSource(el); } catch (_) { return null; }
      hookNodes.set(el, n);
      ['seeking', 'emptied', 'loadstart'].forEach((ev) => el.addEventListener(ev, () => { if (routing && hookedEl === el) flushPcm(); }));
    }
    return n;
  }
  function wireHook(el, toEngine) {
    const n = hookNodes.get(el);
    if (!n) return;
    try { n.disconnect(); } catch (_) {}
    n.connect(toEngine ? rnode : ractx.destination);
    deviceless(ractx, toEngine);
  }
  function unhook() { if (hookedEl) { wireHook(hookedEl, false); hookedEl = null; } }
  let ractx = null, rsink = null, rnode = null, rstate = 'idle', shadow = null, shadowSrc = null, mutedEl = null;
  const corsOk = new Map(); // origin -> true | false | Promise
  function b64(i16) {
    const u8 = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function rctx() {
    if (!ractx) {
      ractx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
      rsink = ractx.createGain();
      rsink.gain.value = 0; // the page stays silent; DriftKord plays the audio
      rsink.connect(ractx.destination);
    }
    if (ractx.state === 'suspended') ractx.resume().catch(() => {});
    return ractx;
  }
  function ensureNode() {
    if (rstate !== 'idle') return;
    rstate = 'loading';
    rctx().audioWorklet.addModule('/__driftkord__/capture.js').then(() => {
      rnode = new AudioWorkletNode(ractx, 'dk-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      rnode.port.onmessage = (e) => {
        if (!routing) return;
        if (activeTap ? !activeTap.bridge : hookedEl ? hookedEl.paused : (!shadow || shadow.paused)) return;
        sendPcm(e.data);
      };
      rnode.connect(rsink);
      rstate = 'ready';
      syncRoute();
    }).catch(() => { rstate = 'failed'; routeBlocked = true; report('state'); });
  }
  function srcOf(el) { return el ? (el.currentSrc || el.src || '') : ''; }
  function probe(url) {
    let origin;
    try { origin = new URL(url).origin; } catch (_) { return false; }
    const known = corsOk.get(origin);
    if (known === true || known === false) return known;
    if (!known) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 6000);
      corsOk.set(origin, fetch(url, { mode: 'cors', cache: 'no-store', signal: ac.signal })
        .then(async (r) => {
          if (r.ok && r.body) { try { const c = await r.body.getReader().read(); const q = c.value && sniff(c.value); if (q) urlQuality.set(url, q); } catch (_) {} }
          try { ac.abort(); } catch (_) {}
          return r.ok;
        })
        .catch(() => false)
        .then((ok) => { clearTimeout(timer); corsOk.set(origin, ok); syncRoute(); report('state'); return ok; }));
    }
    return null; // still finding out
  }
  /** Can the current stream be copied? true / false / null (checking). */
  function copyable(el) {
    if (!el || el.mediaKeys || unhookable.has(el) || rstate === 'failed') return false;
    if (pageSource.has(el)) return true; // taken from the page's own mixer
    const src = srcOf(el);
    if (hookable(el)) return true; // MSE: the page's own data, hooked directly
    if (!/^https:\/\//i.test(src)) return false; // blob: (HLS via MSE), data:, http:
    const open = probe(src);
    if (open !== false || !ONDEMAND || !isFinite(el.duration)) return open;
    const u = viaHost(src);
    return u === null ? null : !!u;
  }
  /** Audio the page itself loaded (MSE or a stream object): Web Audio may read it directly. */
  const hookable = (el) => ONDEMAND && (!!el.srcObject || /^blob:/i.test(srcOf(el)));
  function stopShadow() {
    routing = false;
    stopTap();
    unhook();
    if (shadow) { try { shadow.pause(); } catch (_) {} shadow.removeAttribute('src'); try { shadow.load(); } catch (_) {} shadowSrc = null; }
    if (mutedEl) { mutedEl.muted = false; mutedEl = null; }
  }
  function syncRoute() {
    if (!ROUTABLE) return;
    const el = media();
    const ok = copyable(el);
    const blocked = ok === false && !!el && !!(srcOf(el) || el.srcObject);
    if (blocked !== routeBlocked) { routeBlocked = blocked; report('state'); }
    if (!wantRoute || ok !== true || !isPlaying(el)) {
      if (!wantRoute || ok === false || (el && el.paused)) stopShadow();
      return;
    }
    if (pageSource.has(el)) {
      unhook();
      if (shadow && !shadow.paused) { try { shadow.pause(); } catch (_) {} }
      if (mutedEl) { mutedEl.muted = false; mutedEl = null; }
      if (startTap(tapOf(pageSource.get(el).context), el)) routing = true;
      else if (unhookable.has(el)) { stopShadow(); routeBlocked = true; report('state'); }
      return;
    }
    stopTap();
    ensureNode();
    if (rstate !== 'ready') return;
    if (hookable(el)) {
      if (shadow && !shadow.paused) { try { shadow.pause(); } catch (_) {} }
      if (mutedEl) { mutedEl.muted = false; mutedEl = null; }
      if (hookedEl !== el) {
        unhook();
        if (!hookOf(el)) { unhookable.add(el); routeBlocked = true; report('state'); return; }
        hookedEl = el;
        el.volume = 1; // DriftKord's volume control takes over
        wireHook(el, true);
        flushPcm();
      }
      routing = true;
      return;
    }
    unhook();
    if (!shadow) {
      shadow = new Audio();
      shadow.crossOrigin = 'anonymous';
      shadow.preload = 'none';
      const node = ownSource(shadow);
      node.connect(rnode);
    }
    const page = srcOf(el);
    const src = fetched && fetched.src === page && fetched.url ? fetched.url : page;
    if (shadowSrc !== src || shadow.paused) {
      shadowSrc = src;
      shadow.src = src;
      try { window.chrome.webview.postMessage('WAPCMFLUSH'); } catch (_) {}
      const at = isFinite(el.duration) ? el.currentTime : 0;
      origPlay.call(shadow).then(() => { if (at > 1) shadow.currentTime = el.currentTime; }).catch(() => { stopShadow(); });
    } else if (ONDEMAND && isFinite(el.duration) && shadow.readyState > 0 && Math.abs(shadow.currentTime - el.currentTime) > 0.4) {
      shadow.currentTime = el.currentTime; // follow seeks in the page's player
      flushPcm();
    }
    if (mutedEl && mutedEl !== el) mutedEl.muted = false;
    el.muted = true;
    mutedEl = el;
    routing = true;
  }
  if (ROUTABLE) {
    ['play', 'pause', 'loadstart', 'emptied', 'ended', 'seeked'].forEach((ev) => document.addEventListener(ev, () => setTimeout(syncRoute, 50), true));
    setInterval(syncRoute, 1500);
  }

  // ------------------------------------------------------------ remote control API
  let fadeTimer = null;
  window.__WA = {
    // Prefer the service's own Media Session handlers (they keep its UI and queue in step); if one
    // doesn't take effect, act on the playing element directly.
    play() {
      const el = media();
      if (isPlaying(el)) return;
      const acted = act('play');
      if (!el || isHelper(el)) { if (!acted) click('toggle'); return; }
      setTimeout(() => { if (el.paused) el.play().catch(() => click('toggle')); }, 400);
    },
    pause() {
      const el = media();
      if (!isPlaying(el)) return;
      const acted = act('pause');
      if (!el || isHelper(el)) { if (!acted) click('toggle'); return; }
      setTimeout(() => { if (!el.paused) el.pause(); }, 400);
    },
    toggle() { if (isPlaying(media())) window.__WA.pause(); else window.__WA.play(); },
    route(on) { wantRoute = !!on && ROUTABLE; syncRoute(); report('state'); },
    next() { skip('next'); },
    prev() { skip('prev'); },
    seek(t) {
      // 1. the service's own seek handler  2. the song's media element (when it holds the whole song)
      // 3. the service's progress bar. Each next step only runs if the previous one didn't land.
      const el = media();
      const dur = timing(el).duration;
      const near = () => Math.abs(timing(media()).position - t) < 3 || (el && !isHelper(el) && Math.abs(el.currentTime - t) < 3);
      const songElement = el && !isHelper(el) && isFinite(el.duration) && el.duration > 20 && (!dur || Math.abs(el.duration - dur) < 3);
      const steps = [];
      if (actions.seekto) steps.push(() => act('seekto', { seekTime: t, fastSeek: false }));
      if (songElement) steps.push(() => { el.currentTime = t; return true; });
      if (dur > 0) steps.push(() => seekByBar(Math.max(0, Math.min(1, t / dur))));
      const run = (k) => {
        while (k < steps.length && !steps[k]()) k++;
        if (k >= steps.length) return;
        setTimeout(() => { if (!near()) run(k + 1); else report('state'); }, 700);
      };
      run(0);
    },    debug() {
      const el = media();
      return JSON.stringify({ actions: Object.keys(actions), posState, dom: domTime(), timing: timing(el), playing: isPlaying(el), song: songKey(),
        els: [...elements].map((e) => ({ paused: e.paused, t: e.currentTime, d: e.duration, loop: e.loop })),
        bar: !!playerBar(), next: !!control('next'), prev: !!control('prev'), progress: !!((CONTROLS[SERVICE] || {}).progress && document.querySelector(CONTROLS[SERVICE].progress)) });
    },
    volume(x) { const v = Math.max(0, Math.min(1, x)); elements.forEach((el) => { el.volume = v; }); },
    fade(to, ms2) {
      const el = media(); if (!el) return;
      clearInterval(fadeTimer);
      const from = el.volume, start = performance.now();
      fadeTimer = setInterval(() => {
        const t = Math.min(1, (performance.now() - start) / Math.max(1, ms2));
        el.volume = from + (to - from) * t;
        if (t >= 1) { clearInterval(fadeTimer); if (to === 0) window.__WA.pause(); }
      }, 30);
    },
    startSilent() { elements.forEach((el) => { el.volume = 0; }); },
    report,
    integrate(on) { integrated = !!on; ensureStyle(); if (integrated) hideBars(); },
  };
})();
