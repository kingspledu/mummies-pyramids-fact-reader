(() => {
  'use strict';

  const STORAGE_KEY = 'lr-meta:' + (document.documentElement.dataset.storyId || 'reader');
  const saved = (() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
  })();

  const state = {
    mode: saved.mode === 'spread' ? 'spread' : 'scroll',
    sceneIdx: Number.isInteger(saved.sceneIdx) ? saved.sceneIdx : 0,
    vocabScale: Number.isFinite(saved.vocabScale) ? Math.max(0.8, Math.min(8, saved.vocabScale)) : 1,
    isImmersiveFs: false,
    fsMenuOpen: false
  };

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        mode: state.mode,
        sceneIdx: state.sceneIdx,
        vocabScale: state.vocabScale
      }));
    } catch {}
  }

  // Apply persisted vocab scale immediately
  document.documentElement.style.setProperty('--vocab-scale', String(state.vocabScale));

  // 1. Extract all 179 scenes directly from the DOM (preserving 100% of text, vocab buttons, avatars, fact refs)
  const scenes = [];
  const chapters = [...document.querySelectorAll('article > section.chapter')];
  chapters.forEach(sec => {
    const chId = sec.id;
    const chTitle = sec.querySelector('.chapter-head h3')?.textContent?.trim() || chId;
    const children = [...sec.children];
    let currentScene = null;
    let pendingSub = null;

    for (const el of children) {
      if (el.matches('header.chapter-head') || el.matches('aside.fact-notes')) continue;
      if (el.matches('figure.scene-art')) {
        const img = el.querySelector('img');
        const cap = el.querySelector('figcaption')?.textContent?.trim() || '';
        currentScene = {
          idx: scenes.length,
          id: el.id || `scene_${String(scenes.length + 1).padStart(3, '0')}`,
          chapterId: chId,
          chapterTitle: chTitle,
          imgSrc: img?.getAttribute('src') || '',
          imgAlt: img?.getAttribute('alt') || cap,
          caption: cap,
          domEl: el,
          nodes: []
        };
        if (pendingSub) {
          currentScene.nodes.push(pendingSub);
          pendingSub = null;
        }
        scenes.push(currentScene);
      } else if (el.matches('h4.subsection-heading')) {
        if (currentScene && currentScene.nodes.length === 0) {
          currentScene.nodes.push(el);
        } else {
          pendingSub = el;
        }
      } else if (el.matches('p.story-text, ul.research-list')) {
        if (!currentScene) continue;
        currentScene.nodes.push(el);
      }
    }
  });

  if (!scenes.length) return;
  state.sceneIdx = Math.max(0, Math.min(scenes.length - 1, state.sceneIdx));

  // 2. Enhance existing Scroll Topbar & Floating Reader with [스크롤 | 가로모드] + [전체화면] + Vocab Scale (0.8x~8.0x)
  const topbar = document.querySelector('header.topbar');
  if (topbar) {
    const ctrlWrap = document.createElement('div');
    ctrlWrap.className = 'lr-mode-controls';
    ctrlWrap.innerHTML = `
      <div class="lr-seg" role="group" aria-label="읽기 모드 전환">
        <button type="button" data-mode="scroll" class="active">스크롤</button>
        <button type="button" data-mode="spread">가로모드</button>
      </div>
      <button type="button" class="lr-fs-btn" id="lrEnterFsTop">⛶ 전체화면</button>
    `;
    topbar.insertBefore(ctrlWrap, topbar.querySelector('#install-app') || topbar.lastElementChild);
  }

  // Add vocab scale slider (0.8x~8.0x) to scroll floating-reader and extend font slider to 12~70pt
  const fontSlider = document.getElementById('font-size');
  if (fontSlider) {
    fontSlider.min = '12';
    fontSlider.max = '70';
  }
  const readingTools = document.querySelector('.reading-tools');
  if (readingTools) {
    const vTool = document.createElement('div');
    vTool.className = 'lr-vocab-tool';
    vTool.innerHTML = `<label for="lrVocabScaleScroll">단어카드 <output id="lrVocabValScroll">${state.vocabScale.toFixed(1)}×</output></label><input id="lrVocabScaleScroll" type="range" min="0.8" max="8.0" step="0.2" value="${state.vocabScale}"/>`;
    readingTools.appendChild(vTool);
  }

  // 3. Build Landscape Spread Stage DOM
  const stage = document.createElement('div');
  stage.className = 'lr-stage';
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', '가로모드 읽기 화면');
  stage.innerHTML = `
    <button type="button" class="lr-fs-fab" id="lrFsFab" aria-label="메뉴 열기">☰ 메뉴</button>
    <header class="lr-topbar" id="lrTopbar">
      <div class="lr-topbar-group">
        <div class="lr-seg" role="group" aria-label="읽기 모드">
          <button type="button" data-mode="scroll">스크롤</button>
          <button type="button" data-mode="spread" class="active">가로모드</button>
        </div>
        <select class="lr-select" id="lrChapterSelect" aria-label="장 이동"></select>
      </div>
      <div class="lr-topbar-group">
        <label class="lr-slider-inline">본문 <output id="lrFontVal">19pt</output><input id="lrFontSlider" type="range" min="12" max="70" step="1" value="19"/></label>
        <label class="lr-slider-inline">단어카드 <output id="lrVocabVal">${state.vocabScale.toFixed(1)}×</output><input id="lrVocabSlider" type="range" min="0.8" max="8.0" step="0.2" value="${state.vocabScale}"/></label>
        <button type="button" class="lr-pill-btn" id="lrThemeBtn">◐ 테마</button>
        <button type="button" class="lr-pill-btn primary" id="lrFsToggleBtn">⛶ 전체화면</button>
      </div>
    </header>
    <div class="spread-book-wrap">
      <div class="spread-book" id="lrSpreadBook">
        <div class="spread-left">
          <div class="spread-img-frame" id="lrImgFrame" title="더블클릭/핀치로 확대 (1×~4×)">
            <img id="lrImg" src="" alt="" />
            <button type="button" class="lr-zoom-badge hidden" id="lrZoomReset">1× 초기화</button>
          </div>
          <div class="spread-left-meta">
            <span id="lrCaption"></span>
            <span class="spread-scene-tag" id="lrSceneTag"></span>
          </div>
        </div>
        <div class="spread-spine" aria-hidden="true"></div>
        <div class="spread-right">
          <div class="spread-right-head">
            <span id="lrChapterHead"></span>
            <span id="lrSceneNumRight"></span>
          </div>
          <div class="spread-verse-wrap" id="lrVerseWrap">
            <div class="spread-verse" id="lrVerse" lang="en"></div>
          </div>
          <div class="spread-right-foot">
            <span>밑줄 친 단어를 누르면 뜻과 영영 풀이가 펼쳐집니다</span>
            <span>← / → 키 · 좌우 스와이프</span>
          </div>
        </div>
      </div>
    </div>
    <nav class="spread-nav" aria-label="장면 이동">
      <button type="button" class="lr-pill-btn" id="lrPrevBtn">◀ 이전</button>
      <input type="range" id="lrScrubber" min="0" max="${scenes.length - 1}" value="${state.sceneIdx}" aria-label="장면 슬라이더"/>
      <span class="spread-nav-count" id="lrNavCount"></span>
      <button type="button" class="lr-pill-btn" id="lrNextBtn">다음 ▶</button>
    </nav>
  `;
  document.body.appendChild(stage);

  // Populate chapter dropdown
  const chSelect = document.getElementById('lrChapterSelect');
  const seenCh = new Set();
  scenes.forEach(sc => {
    if (seenCh.has(sc.chapterId)) return;
    seenCh.add(sc.chapterId);
    const opt = document.createElement('option');
    opt.value = String(sc.idx);
    opt.textContent = sc.chapterTitle;
    chSelect.appendChild(opt);
  });

  // References
  const spreadBook = document.getElementById('lrSpreadBook');
  const imgFrame = document.getElementById('lrImgFrame');
  const imgEl = document.getElementById('lrImg');
  const zoomBadge = document.getElementById('lrZoomReset');
  const capEl = document.getElementById('lrCaption');
  const sceneTagEl = document.getElementById('lrSceneTag');
  const chHeadEl = document.getElementById('lrChapterHead');
  const sceneRightEl = document.getElementById('lrSceneNumRight');
  const verseWrap = document.getElementById('lrVerseWrap');
  const verseEl = document.getElementById('lrVerse');
  const scrubber = document.getElementById('lrScrubber');
  const navCount = document.getElementById('lrNavCount');
  const prevBtn = document.getElementById('lrPrevBtn');
  const nextBtn = document.getElementById('lrNextBtn');
  const lrFontSlider = document.getElementById('lrFontSlider');
  const lrFontVal = document.getElementById('lrFontVal');
  const lrVocabSlider = document.getElementById('lrVocabSlider');
  const lrVocabVal = document.getElementById('lrVocabVal');
  const lrVocabScroll = document.getElementById('lrVocabScaleScroll');
  const lrVocabValScroll = document.getElementById('lrVocabValScroll');
  const fsFab = document.getElementById('lrFsFab');
  const fsToggleBtn = document.getElementById('lrFsToggleBtn');

  // 4. Rule 05: Pinch-to-Zoom (1x ~ 4x) & Panning
  let imgScale = 1, imgTx = 0, imgTy = 0;

  function applyZoom() {
    if (imgScale <= 1.01) {
      imgScale = 1; imgTx = 0; imgTy = 0;
      imgFrame.classList.remove('zoomed');
      zoomBadge.classList.add('hidden');
    } else {
      const r = imgFrame.getBoundingClientRect();
      const maxX = (r.width * (imgScale - 1)) / 2;
      const maxY = (r.height * (imgScale - 1)) / 2;
      imgTx = Math.max(-maxX, Math.min(maxX, imgTx));
      imgTy = Math.max(-maxY, Math.min(maxY, imgTy));
      imgFrame.classList.add('zoomed');
      zoomBadge.textContent = `${imgScale.toFixed(1)}× 초기화`;
      zoomBadge.classList.remove('hidden');
    }
    imgEl.style.transform = `translate3d(${imgTx}px, ${imgTy}px, 0) scale(${imgScale})`;
  }

  function resetZoom() {
    imgScale = 1; imgTx = 0; imgTy = 0;
    applyZoom();
  }

  zoomBadge.addEventListener('click', e => { e.stopPropagation(); resetZoom(); });

  let pinchDist = 0, pinchScale = 1, panX = 0, panY = 0, oTx = 0, oTy = 0, panning = false, lastTap = 0;
  imgFrame.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      e.preventDefault();
      panning = false;
      pinchDist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
      pinchScale = imgScale;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTap < 280) {
        e.preventDefault();
        imgScale = imgScale > 1.05 ? 1 : 2.2;
        applyZoom();
        lastTap = 0;
        return;
      }
      lastTap = now;
      if (imgScale > 1) {
        panning = true;
        panX = e.touches[0].clientX;
        panY = e.touches[0].clientY;
        oTx = imgTx;
        oTy = imgTy;
      }
    }
  }, { passive: false });

  imgFrame.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && pinchDist > 0) {
      e.preventDefault();
      const d = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
      imgScale = Math.max(1, Math.min(4, pinchScale * (d / pinchDist)));
      applyZoom();
    } else if (e.touches.length === 1 && panning && imgScale > 1) {
      e.preventDefault();
      imgTx = oTx + (e.touches[0].clientX - panX);
      imgTy = oTy + (e.touches[0].clientY - panY);
      applyZoom();
    }
  }, { passive: false });

  imgFrame.addEventListener('touchend', () => { panning = false; pinchDist = 0; }, { passive: true });

  // Desktop double-click + mouse drag pan + Ctrl/Meta wheel zoom
  imgFrame.addEventListener('dblclick', () => {
    imgScale = imgScale > 1.05 ? 1 : 2.2;
    applyZoom();
  });
  let mouseDragging = false;
  imgFrame.addEventListener('mousedown', e => {
    if (imgScale <= 1) return;
    mouseDragging = true;
    panX = e.clientX; panY = e.clientY; oTx = imgTx; oTy = imgTy;
  });
  window.addEventListener('mousemove', e => {
    if (!mouseDragging) return;
    imgTx = oTx + (e.clientX - panX);
    imgTy = oTy + (e.clientY - panY);
    applyZoom();
  });
  window.addEventListener('mouseup', () => { mouseDragging = false; });
  imgFrame.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    imgScale = Math.max(1, Math.min(4, imgScale * (e.deltaY < 0 ? 1.12 : 0.89)));
    applyZoom();
  }, { passive: false });

  // 5. Render Scene in Landscape Spread
  function renderScene(idx, direction = 0) {
    state.sceneIdx = Math.max(0, Math.min(scenes.length - 1, idx));
    const sc = scenes[state.sceneIdx];
    resetZoom();

    if (direction !== 0) {
      spreadBook.classList.add(direction > 0 ? 'turning-next' : 'turning-prev');
      setTimeout(() => spreadBook.classList.remove('turning-next', 'turning-prev'), 150);
    }

    imgEl.src = sc.imgSrc;
    imgEl.alt = sc.imgAlt;
    capEl.textContent = sc.caption;
    sceneTagEl.textContent = `Scene ${state.sceneIdx + 1} / ${scenes.length}`;
    chHeadEl.textContent = sc.chapterTitle;
    sceneRightEl.textContent = `#${String(state.sceneIdx + 1).padStart(3, '0')}`;
    scrubber.value = String(state.sceneIdx);
    navCount.textContent = `${state.sceneIdx + 1} / ${scenes.length}`;
    prevBtn.disabled = state.sceneIdx <= 0;
    nextBtn.disabled = state.sceneIdx >= scenes.length - 1;

    // Sync chapter select
    for (const opt of chSelect.options) {
      if (opt.textContent === sc.chapterTitle) { chSelect.value = opt.value; break; }
    }

    // Clone scene text nodes cleanly (keeping .vocab-word clickability & circular avatars!)
    verseEl.innerHTML = '';
    sc.nodes.forEach(node => {
      const clone = node.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('.vocab-definition').forEach(b => b.remove());
      clone.querySelectorAll('.vocab-word').forEach(b => b.setAttribute('aria-expanded', 'false'));
      verseEl.appendChild(clone);
    });
    verseWrap.scrollTop = 0;
    saveState();
  }

  // Detect nearest scene when switching from Scroll -> Spread
  function detectCurrentScrollScene() {
    let best = 0, bestDist = Infinity;
    const mid = window.innerHeight * 0.35;
    for (let i = 0; i < scenes.length; i++) {
      const rect = scenes[i].domEl.getBoundingClientRect();
      const dist = Math.abs(rect.top - mid);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return best;
  }

  // 6. Mode & Immersive Fullscreen Control (Rule 01 & Rule 04)
  function syncModeButtons() {
    document.querySelectorAll('[data-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });
  }

  function setMode(mode, fromScrollSync = true) {
    if (mode === 'spread') {
      if (state.mode !== 'spread' && fromScrollSync) {
        state.sceneIdx = detectCurrentScrollScene();
      }
      state.mode = 'spread';
      document.body.classList.add('spread-mode');
      syncFontUI();
      renderScene(state.sceneIdx);
    } else {
      state.mode = 'scroll';
      setFullscreenState(false);
      document.body.classList.remove('spread-mode');
      const target = scenes[state.sceneIdx]?.domEl;
      if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
    syncModeButtons();
    saveState();
  }

  function setFullscreenState(active) {
    state.isImmersiveFs = active;
    if (active && state.mode !== 'spread') {
      setMode('spread', true);
    }
    document.body.classList.toggle('is-fullscreen', active);
    if (!active) {
      state.fsMenuOpen = false;
      document.body.classList.remove('fs-menu-open');
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    } else {
      state.fsMenuOpen = false;
      document.body.classList.remove('fs-menu-open');
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
    fsFab.textContent = state.fsMenuOpen ? '✕ 접기' : '☰ 메뉴';
    fsToggleBtn.textContent = active ? '✕ 전체화면 종료' : '⛶ 전체화면';
  }
  // Intentionally do NOT exit isImmersiveFs on OS fullscreenchange (Rule 04: swipe-down protection!)

  fsFab.addEventListener('click', () => {
    state.fsMenuOpen = !state.fsMenuOpen;
    document.body.classList.toggle('fs-menu-open', state.fsMenuOpen);
    fsFab.textContent = state.fsMenuOpen ? '✕ 접기' : '☰ 메뉴';
  });
  fsToggleBtn.addEventListener('click', () => setFullscreenState(!state.isImmersiveFs));
  document.getElementById('lrEnterFsTop')?.addEventListener('click', () => setFullscreenState(true));

  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode, true));
  });

  // 7. Font Size (12~70pt) & Vocab Scale (0.8x~8.0x) Sync
  function syncFontUI() {
    const cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--reading')) || 19;
    lrFontSlider.value = String(cur);
    lrFontVal.textContent = cur + 'pt';
  }
  lrFontSlider.addEventListener('input', () => {
    const v = Number(lrFontSlider.value);
    document.documentElement.style.setProperty('--reading', v + 'pt');
    lrFontVal.textContent = v + 'pt';
    if (fontSlider) {
      fontSlider.value = String(v);
      fontSlider.dispatchEvent(new Event('input'));
    }
  });

  function setVocabScale(val) {
    state.vocabScale = Math.max(0.8, Math.min(8.0, Number(val)));
    document.documentElement.style.setProperty('--vocab-scale', String(state.vocabScale));
    const txt = state.vocabScale.toFixed(1) + '×';
    lrVocabSlider.value = String(state.vocabScale);
    lrVocabVal.textContent = txt;
    if (lrVocabScroll) lrVocabScroll.value = String(state.vocabScale);
    if (lrVocabValScroll) lrVocabValScroll.textContent = txt;
    saveState();
  }
  lrVocabSlider.addEventListener('input', () => setVocabScale(lrVocabSlider.value));
  lrVocabScroll?.addEventListener('input', () => setVocabScale(lrVocabScroll.value));

  // Theme button mirrors main #theme button
  document.getElementById('lrThemeBtn').addEventListener('click', () => {
    document.getElementById('theme')?.click();
  });

  // Navigation Controls
  prevBtn.addEventListener('click', () => renderScene(state.sceneIdx - 1, -1));
  nextBtn.addEventListener('click', () => renderScene(state.sceneIdx + 1, 1));
  scrubber.addEventListener('input', () => renderScene(Number(scrubber.value), 0));
  chSelect.addEventListener('change', () => renderScene(Number(chSelect.value), 0));

  // Keyboard Navigation (ArrowLeft / ArrowRight / Space / PageUp / PageDown / Escape)
  document.addEventListener('keydown', e => {
    if (state.mode !== 'spread') return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape' && state.isImmersiveFs) {
      setFullscreenState(false);
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
      e.preventDefault();
      renderScene(state.sceneIdx + 1, 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
      e.preventDefault();
      renderScene(state.sceneIdx - 1, -1);
    }
  });

  // Touch Horizontal Swipe (blocked when zoomed or during vertical text scroll!)
  let tStartX = 0, tStartY = 0;
  spreadBook.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    tStartX = e.touches[0].clientX;
    tStartY = e.touches[0].clientY;
  }, { passive: true });
  spreadBook.addEventListener('touchend', e => {
    if (imgScale > 1 || e.touches.length > 0) return;
    const dx = e.changedTouches[0].clientX - tStartX;
    const dy = e.changedTouches[0].clientY - tStartY;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    if (dx < 0) renderScene(state.sceneIdx + 1, 1);
    else renderScene(state.sceneIdx - 1, -1);
  }, { passive: true });

  // Restore saved mode on load
  if (state.mode === 'spread') {
    setMode('spread', false);
  }
})();
