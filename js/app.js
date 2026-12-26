// App controller: binds pointer/touch/wheel/pinch/keyboard interactions, poetic caption transitions,
// floating language tooltip, searchable 117-language finder drawer, snapshot export, and photo upload.
(function () {
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('portraitCanvas');
  const introOverlay = document.getElementById('introOverlay');
  const introWord = document.getElementById('introWord');
  const btnReplay = document.getElementById('btnReplay');
  const phraseCountEl = document.getElementById('phraseCount');
  const seenCountEl = document.getElementById('seenCount');
  const heroCaption = document.getElementById('heroCaption');
  const captionText = document.getElementById('captionText');
  const captionHint = document.getElementById('captionHint');
  const tooltip = document.getElementById('langTooltip');
  const tooltipSwatch = document.getElementById('tooltipSwatch');
  const tooltipLang = document.getElementById('tooltipLang');
  const tooltipPhrase = document.getElementById('tooltipPhrase');
  const zoomReadout = document.getElementById('zoomReadout');
  const toastEl = document.getElementById('toast');

  const btnFind = document.getElementById('btnFind');
  const btnCloseDrawer = document.getElementById('btnCloseDrawer');
  const drawer = document.getElementById('langDrawer');
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const langSearch = document.getElementById('langSearch');
  const langList = document.getElementById('langList');

  const btnSnapshot = document.getElementById('btnSnapshot');
  const btnFullscreen = document.getElementById('btnFullscreen');
  const btnTilt = document.getElementById('btnTilt');
  const btnClearPaint = document.getElementById('btnClearPaint');
  const btnSweep = document.getElementById('btnSweep');
  const btnZoomOut = document.getElementById('btnZoomOut');
  const btnZoomIn = document.getElementById('btnZoomIn');
  const photoInput = document.getElementById('photoInput');
  const btnRestoreDefault = document.getElementById('btnRestoreDefault');

  const viewBtns = Array.from(document.querySelectorAll('[data-view]'));
  const modeBtns = Array.from(document.querySelectorAll('[data-mode]'));

  const LANGUAGES = window.LANGUAGES_117 || [];
  const PORTRAIT = window.PORTRAIT_DATA;

  const REGION_CAPTIONS = {
    default: ['117 languages.', 'Only one <em class="accent-word">you.</em>'],
    eyes: ['I love your <em class="accent-word">eyes.</em>'],
    lips: ['I love your <em class="accent-word">smile.</em>'],
    hand: ['I love your <em class="accent-word">grace.</em>'],
  };

  let currentMode = 'hover';
  let currentZoom = 1.0;
  let customPhotoActive = false;
  let toastTimer = null;
  let hintDismissed = false;
  let pinnedTooltip = false;
  let tooltipPos = { x: -999, y: -999, tx: -999, ty: -999 };
  let tooltipVisible = false;
  let activeLangId = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    toastEl.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastEl.setAttribute('aria-hidden', 'true');
    }, 2200);
  }

  function updateCaption(regionKey) {
    if (customPhotoActive && regionKey !== 'default') return;
    const lines = REGION_CAPTIONS[regionKey] || REGION_CAPTIONS.default;
    captionText.classList.add('is-swapping');
    setTimeout(() => {
      captionText.innerHTML = lines.map((l) => `<span class="caption-row">${l}</span>`).join('');
      captionText.classList.remove('is-swapping');
    }, 150);
  }

  function dismissHint() {
    if (hintDismissed) return;
    hintDismissed = true;
    captionHint.classList.add('is-dismissed');
  }

  function placeTooltip(x, y) {
    const pad = 16;
    const tw = tooltip.offsetWidth || 180;
    const th = tooltip.offsetHeight || 58;
    let px = x + 18;
    let py = y - th - 14;
    if (px + tw > window.innerWidth - pad) px = x - tw - 18;
    if (px < pad) px = pad;
    if (py < 68) py = y + 22;
    if (py + th > window.innerHeight - 86) py = window.innerHeight - th - 86;
    tooltipPos.tx = px;
    tooltipPos.ty = py;
    if (!tooltipVisible) {
      tooltipPos.x = px;
      tooltipPos.y = py;
    }
    tooltip.style.transform = `translate3d(${tooltipPos.tx.toFixed(1)}px, ${tooltipPos.ty.toFixed(1)}px, 0)`;
  }

  function showTooltip(info) {
    if (!info) {
      if (pinnedTooltip) return;
      tooltipVisible = false;
      tooltip.classList.remove('is-visible');
      tooltip.setAttribute('aria-hidden', 'true');
      return;
    }
    const { lang, rgb, clientX, clientY, pinned } = info;
    pinnedTooltip = !!pinned;
    if (activeLangId !== lang.id) {
      activeLangId = lang.id;
      tooltipLang.textContent = lang.name.toUpperCase();
      tooltipPhrase.textContent = lang.phrase;
      tooltipPhrase.dir = lang.rtl ? 'rtl' : 'ltr';
      tooltipPhrase.style.fontFamily = lang.fontFamily;
    }
    const colorCss = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    const borderCss = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.42)`;
    tooltipSwatch.style.background = colorCss;
    tooltipSwatch.style.color = colorCss;
    tooltip.style.borderColor = borderCss;

    placeTooltip(clientX, clientY);
    if (!tooltipVisible) {
      tooltipVisible = true;
      tooltip.classList.add('is-visible');
      tooltip.setAttribute('aria-hidden', 'false');
    }
  }

  function setActiveViewBtn(view) {
    viewBtns.forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  }

  function setMode(mode) {
    currentMode = mode;
    const map = { hover: 0, paint: 1, full: 2, mono: 3 };
    engine.setColorMode(map[mode] ?? 0);
    modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    btnClearPaint.hidden = mode !== 'paint';
    if (mode === 'paint') {
      showToast('Drag to paint lasting color');
    } else if (mode === 'full') {
      showToast('Full color portrait');
    } else if (mode === 'mono') {
      showToast('Monochrome typography');
    }
  }

  function updateZoomUI(z) {
    currentZoom = z;
    zoomReadout.textContent = `${z.toFixed(1)}×`;
    // Keep hero caption clean and out of the way when zooming tightly into features
    heroCaption.classList.toggle('is-quiet', z > 1.75);
    if (z <= 1.15) setActiveViewBtn('full');
  }

  // Build searchable 117-language drawer list
  let drawerOpen = false;
  function renderLanguageList(filter) {
    const q = (filter || '').trim().toLowerCase();
    const matches = LANGUAGES.filter((l) => {
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || l.phrase.toLowerCase().includes(q);
    });
    if (matches.length === 0) {
      langList.innerHTML = `<div class="drawer-empty">No languages match "${q}".</div>`;
      return;
    }
    const frag = document.createDocumentFragment();
    for (const lang of matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lang-row' + (engine && engine.seenLangs.has(lang.id) ? ' is-seen' : '');
      btn.setAttribute('role', 'listitem');
      btn.dataset.langId = String(lang.id);

      const nameEl = document.createElement('span');
      nameEl.className = 'lang-row-name';
      nameEl.textContent = lang.name;

      const phraseEl = document.createElement('span');
      phraseEl.className = 'lang-row-phrase';
      phraseEl.dir = lang.rtl ? 'rtl' : 'ltr';
      phraseEl.style.fontFamily = lang.fontFamily;
      phraseEl.textContent = lang.phrase;

      btn.appendChild(nameEl);
      btn.appendChild(phraseEl);
      btn.addEventListener('click', () => {
        closeDrawer();
        setActiveViewBtn('');
        engine.focusLanguage(lang.id);
        dismissHint();
      });
      frag.appendChild(btn);
    }
    langList.innerHTML = '';
    langList.appendChild(frag);
  }

  function openDrawer() {
    drawerOpen = true;
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    drawerBackdrop.classList.add('is-open');
    drawerBackdrop.setAttribute('aria-hidden', 'false');
    btnFind.setAttribute('aria-expanded', 'true');
    renderLanguageList(langSearch.value);
    setTimeout(() => langSearch.focus(), 140);
  }

  function closeDrawer() {
    drawerOpen = false;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    drawerBackdrop.classList.remove('is-open');
    drawerBackdrop.setAttribute('aria-hidden', 'true');
    btnFind.setAttribute('aria-expanded', 'false');
  }

  let baseIntroWordW = 0;
  function updateIntroOverlay(frame) {
    if (!frame || frame.done || !frame.active) {
      stage.classList.remove('is-intro');
      introOverlay.classList.add('is-done');
      introOverlay.style.background = '';
      return;
    }
    introOverlay.classList.remove('is-done');
    // Keep HUD tucked cleanly away during the giant "I Love You" shot, fade in during final 26% of reveal
    const showHud = frame.phase === 'zoomout' && frame.t > 0.74;
    stage.classList.toggle('is-intro', !showHud);

    const isHold = frame.phase === 'hold';
    introWord.classList.toggle('is-zooming', !isHold);
    introOverlay.style.background = `rgba(4, 4, 6, ${frame.backdropAlpha.toFixed(3)})`;

    if (isHold) {
      introWord.style.opacity = '1';
      introWord.style.transform = 'translate3d(-50%, -50%, 0) scale(1)';
      baseIntroWordW = 0;
    } else {
      if (baseIntroWordW <= 0) {
        const range = document.createRange();
        const textEl = introWord.querySelector('.intro-word-text') || introWord;
        range.selectNodeContents(textEl);
        baseIntroWordW = range.getBoundingClientRect().width || introWord.getBoundingClientRect().width || Math.max(120, frame.wordW);
      }
      const scale = Math.max(0.05, frame.wordW / baseIntroWordW);
      introWord.style.opacity = frame.wordAlpha.toFixed(3);
      introWord.style.transform = `translate3d(${(frame.wordX - window.innerWidth * 0.5).toFixed(1)}px, ${(frame.wordY - window.innerHeight * 0.5).toFixed(1)}px, 0) translate3d(-50%, -50%, 0) scale(${scale.toFixed(4)})`;
    }
  }

  // Initialize WebGL Engine
  let engine;
  try {
    engine = new window.PortraitEngine(canvas, LANGUAGES, {
      onReady: (info) => {
        phraseCountEl.textContent = `${info.totalPhrases.toLocaleString()} phrases`;
      },
      onIntroFrame: (frame) => updateIntroOverlay(frame),
      onCount: (total) => {
        phraseCountEl.textContent = `${total.toLocaleString()} phrases`;
      },
      onSeen: (count) => {
        seenCountEl.textContent = `${count}/${LANGUAGES.length}`;
      },
      onHover: (info) => {
        if (info && !info.pinned) pinnedTooltip = false;
        showTooltip(info);
      },
      onRegion: (reg) => updateCaption(reg),
      onZoom: (z) => updateZoomUI(z),
    });
  } catch (err) {
    introWord.innerHTML = `<span class="intro-word-text" style="font-size:20px;clip-path:none;opacity:1;">WebGL unavailable in this browser.</span>`;
    console.error(err);
    return;
  }

  // Start intro hidden-HUD state immediately so frame 0 is pure dramatic "I Love You"
  if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    stage.classList.add('is-intro');
  }

  // Load portrait immediately, then re-bake once Google Noto fonts settle (bounded wait so offline is instant!)
  async function boot() {
    await engine.loadPortrait(PORTRAIT.colorUrl, PORTRAIT.controlUrl, PORTRAIT.meta);
    engine.start();

    if (document.fonts && document.fonts.ready) {
      const fontWait = Promise.race([
        document.fonts.ready,
        new Promise((r) => setTimeout(r, 2600)),
      ]);
      fontWait.then(() => {
        engine.bakeTypographyAtlas();
      });
    }
  }
  boot();

  // Pointer & drag-pan / paint handling
  let pointerDown = false;
  let pointerMoved = false;
  let lastPtr = { x: 0, y: 0 };
  const activeTouches = new Map();
  let lastPinchDist = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (engine.introActive) {
      engine.skipIntro();
      dismissHint();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pinnedTooltip = false;
    pointerDown = true;
    pointerMoved = false;
    lastPtr = { x: e.clientX, y: e.clientY };
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activeTouches.size === 2) {
      const pts = Array.from(activeTouches.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    } else if (currentMode === 'paint') {
      engine.isPainting = true;
      engine.handlePointerMove(e.clientX, e.clientY);
    } else if (currentZoom > 1.05 && e.pointerType === 'mouse') {
      canvas.classList.add('is-dragging');
    }
    dismissHint();
  });

  window.addEventListener('pointermove', (e) => {
    if (activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Pinch-to-zoom on touch screens
    if (activeTouches.size === 2) {
      const pts = Array.from(activeTouches.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist && dist > 8) {
        const cx = (pts[0].x + pts[1].x) * 0.5;
        const cy = (pts[0].y + pts[1].y) * 0.5;
        engine.zoomAt(dist / lastPinchDist, cx, cy);
      }
      lastPinchDist = dist;
      return;
    }

    if (pointerDown) {
      const dx = e.clientX - lastPtr.x;
      const dy = e.clientY - lastPtr.y;
      if (Math.hypot(dx, dy) > 2) pointerMoved = true;

      if (currentMode === 'paint') {
        engine.isPainting = true;
        engine.handlePointerMove(e.clientX, e.clientY);
      } else if (currentZoom > 1.05 && (e.pointerType === 'mouse' || activeTouches.size === 1)) {
        engine.panByPixels(dx, dy);
        // Also reveal color while dragging when hovered/touching
        engine.handlePointerMove(e.clientX, e.clientY);
      } else {
        engine.handlePointerMove(e.clientX, e.clientY);
      }
      lastPtr = { x: e.clientX, y: e.clientY };
    } else if (!drawerOpen) {
      if (e.target === canvas && !engine.introActive) {
        pinnedTooltip = false;
        dismissHint();
        engine.handlePointerMove(e.clientX, e.clientY);
      }
    }
  }, { passive: true });

  const endPointer = (e) => {
    activeTouches.delete(e.pointerId);
    if (activeTouches.size < 2) lastPinchDist = null;
    if (activeTouches.size === 0) {
      pointerDown = false;
      engine.isPainting = false;
      canvas.classList.remove('is-dragging');
    }
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', () => {
    if (!pointerDown && !pinnedTooltip) engine.handlePointerLeave();
  });

  // Wheel zoom centered at cursor
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (engine.introActive) {
      engine.skipIntro();
      return;
    }
    dismissHint();
    pinnedTooltip = false;
    const delta = -e.deltaY;
    const factor = delta > 0 ? 1.16 : 1 / 1.16;
    engine.zoomAt(factor, e.clientX, e.clientY);
  }, { passive: false });

  // Double-click / double-tap zoom toggle
  canvas.addEventListener('dblclick', (e) => {
    dismissHint();
    pinnedTooltip = false;
    if (currentZoom > 1.6) {
      engine.setView('full');
      setActiveViewBtn('full');
    } else {
      engine.zoomAt(3.0, e.clientX, e.clientY);
      setActiveViewBtn('');
    }
  });

  // Dock button bindings
  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      pinnedTooltip = false;
      const view = btn.dataset.view;
      setActiveViewBtn(view);
      engine.setView(view);
      dismissHint();
    });
  });

  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setMode(btn.dataset.mode);
      dismissHint();
    });
  });

  btnTilt.addEventListener('click', () => {
    const next = !engine.tiltEnabled;
    engine.setTiltEnabled(next);
    btnTilt.classList.toggle('active', next);
    btnTilt.setAttribute('aria-pressed', String(next));
    showToast(next ? '3D depth tilt on' : '3D depth tilt off');
  });

  btnClearPaint.addEventListener('click', () => {
    engine.clearPaint();
    showToast('Color cleared');
  });

  btnSweep.addEventListener('click', () => {
    engine.triggerSweep();
    dismissHint();
  });

  btnZoomIn.addEventListener('click', () => {
    engine.zoomAt(1.35);
    setActiveViewBtn('');
  });

  btnZoomOut.addEventListener('click', () => {
    engine.zoomAt(1 / 1.35);
  });

  // Top bar actions
  btnReplay.addEventListener('click', () => {
    pinnedTooltip = false;
    showTooltip(null);
    setActiveViewBtn('full');
    baseIntroWordW = 0;
    // Re-trigger the CSS write-in animation cleanly
    const txt = introWord.querySelector('.intro-word-text');
    if (txt) {
      txt.style.animation = 'none';
      void txt.offsetWidth;
      txt.style.animation = '';
    }
    introWord.classList.remove('is-zooming');
    introOverlay.classList.remove('is-done');
    stage.classList.add('is-intro');
    engine.replayIntro();
  });

  btnFind.addEventListener('click', () => {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  });
  btnCloseDrawer.addEventListener('click', closeDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);
  langSearch.addEventListener('input', () => renderLanguageList(langSearch.value));

  btnSnapshot.addEventListener('click', () => {
    try {
      const url = engine.captureSnapshot();
      const a = document.createElement('a');
      a.download = '117-languages-portrait.png';
      a.href = url;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('Saved snapshot PNG');
    } catch (err) {
      showToast('Snapshot failed');
      console.error(err);
    }
  });

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Custom client-side photo upload
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    try {
      await engine.loadUserPhoto(file);
      customPhotoActive = true;
      btnRestoreDefault.hidden = false;
      updateCaption('default');
      setActiveViewBtn('full');
      closeDrawer();
      showToast('Your photo is ready');
    } catch (err) {
      showToast('Could not read that image');
      console.error(err);
    } finally {
      photoInput.value = '';
    }
  });

  btnRestoreDefault.addEventListener('click', async () => {
    await engine.loadPortrait(PORTRAIT.colorUrl, PORTRAIT.controlUrl, PORTRAIT.meta);
    customPhotoActive = false;
    btnRestoreDefault.hidden = true;
    setActiveViewBtn('full');
    closeDrawer();
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target === langSearch) {
      if (engine.introActive) {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        engine.skipIntro();
        return;
      }
    }

    if (e.key === 'Escape') {
        closeDrawer();
        btnFind.focus();
      } else if (e.key === 'Enter') {
        const first = langList.querySelector('.lang-row');
        if (first) first.click();
      }
      return;
    }

    if (engine.introActive) {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        engine.skipIntro();
        return;
      }
    }

    if (e.key === 'Escape') {
      if (drawerOpen) {
        closeDrawer();
      } else {
        pinnedTooltip = false;
        showTooltip(null);
        engine.setView('full');
        setActiveViewBtn('full');
      }
    } else if (e.key === '/') {
      e.preventDefault();
      openDrawer();
    } else if (e.key === '1') {
      setActiveViewBtn('full');
      engine.setView('full');
    } else if (e.key === '2') {
      setActiveViewBtn('eyes');
      engine.setView('eyes');
    } else if (e.key === '3') {
      setActiveViewBtn('smile');
      engine.setView('smile');
    } else if (e.key === 'c' || e.key === 'C') {
      const order = ['hover', 'paint', 'full', 'mono'];
      const next = order[(order.indexOf(currentMode) + 1) % order.length];
      setMode(next);
    } else if (e.key === ' ') {
      e.preventDefault();
      engine.triggerSweep();
    } else if (e.key === '+' || e.key === '=') {
      engine.zoomAt(1.25);
      setActiveViewBtn('');
    } else if (e.key === '-' || e.key === '_') {
      engine.zoomAt(1 / 1.25);
    } else if (e.key === 'f' || e.key === 'F') {
      btnFullscreen.click();
    } else if (e.key === 'r' || e.key === 'R') {
      pinnedTooltip = false;
      engine.setView('full');
      setActiveViewBtn('full');
      engine.clearPaint();
    }
  });

  // Responsive resize
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => engine.resize(), 40);
  });
})();
