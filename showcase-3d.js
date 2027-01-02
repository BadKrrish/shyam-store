/**
 * SHYAM — Interactive 3D Real-Photo Lookbook Showcase (Three.js)
 * Displays the store's actual model & product photographs inside an interactive 3D spatial gallery.
 * Supports Arc, 360° Carousel, and Depth Stack layouts + Gallery, Dramatic, and Monochrome moods.
 * Syncs automatically with live db.products (including Admin-uploaded photos).
 * Touch-friendly mobile scrolling: horizontal swipe spins photos, vertical swipe scrolls the page.
 */
(function () {
  'use strict';

  const THREE_CDNS = [
    'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
    'https://unpkg.com/three@0.170.0/build/three.module.js'
  ];

  // Persistent state across SPA re-renders
  const state = {
    layout: 'arc',       // 'arc' | 'carousel' | 'stack'
    mood: 'gallery',     // 'gallery' | 'dramatic' | 'mono'
    activeIndex: 0,
    hasInteracted: false
  };

  let threePromise = null;
  let THREE = null;
  let activeInstance = null;
  let photoProvider = null;

  function loadThree() {
    if (THREE) return Promise.resolve(THREE);
    if (threePromise) return threePromise;
    threePromise = (async () => {
      for (const url of THREE_CDNS) {
        try {
          const mod = await import(url);
          if (mod && mod.Scene) {
            THREE = mod;
            return mod;
          }
        } catch (_) {
          // Try next CDN
        }
      }
      throw new Error('Could not load Three.js');
    })();
    return threePromise;
  }

  function formatINR(num) {
    const n = Number(num || 0);
    try {
      return '₹' + n.toLocaleString('en-IN');
    } catch (_) {
      return '₹' + n;
    }
  }

  function wrapIndex(i, len) {
    if (len <= 0) return 0;
    return ((i % len) + len) % len;
  }

  function shortestDelta(from, to, len) {
    let d = (to - from) % len;
    if (d > len / 2) d -= len;
    if (d < -len / 2) d += len;
    return d;
  }

  function getPhotos() {
    if (typeof photoProvider === 'function') {
      const list = photoProvider();
      if (Array.isArray(list) && list.length > 0) return list;
    }
    if (typeof window.getShyamShowcasePhotos === 'function') {
      const list = window.getShyamShowcasePhotos();
      if (Array.isArray(list) && list.length > 0) return list;
    }
    return [];
  }

  function loadImageElement(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function drawPlaceholderCard(ctx, w, h, item) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1f1e1b');
    grad.addColorStop(1, '#10100f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(201,179,140,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FAF8F5';
    ctx.font = '600 58px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('SHYAM', w / 2, h * 0.44);
    ctx.fillStyle = '#C9B38C';
    ctx.font = '500 22px Inter, system-ui, sans-serif';
    ctx.fillText((item.category || 'COLLECTION 04').toUpperCase(), w / 2, h * 0.54);
  }

  function makePhotoTexture(img, item, mono = false) {
    const w = 720;
    const h = 960; // Exact 3:4 luxury fashion portrait ratio
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      // High-fashion "cover" crop biased slightly upward (20%) so faces & collars stay crisp
      const imgAspect = img.naturalWidth / img.naturalHeight;
      const targetAspect = w / h;
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (imgAspect > targetAspect) {
        sw = img.naturalHeight * targetAspect;
        sx = (img.naturalWidth - sw) * 0.5;
      } else {
        sh = img.naturalWidth / targetAspect;
        sy = (img.naturalHeight - sh) * 0.18;
      }
      ctx.save();
      if (mono) {
        ctx.filter = 'grayscale(100%) contrast(1.08) brightness(0.96)';
      } else {
        ctx.filter = 'contrast(1.03) saturate(1.02)';
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      ctx.restore();

      // Ultra-subtle inner edge vignette to seat the photo seamlessly inside the obsidian frame
      const vig = ctx.createRadialGradient(w / 2, h * 0.46, w * 0.34, w / 2, h / 2, h * 0.68);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(8,8,7,0.22)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Subtle hairline champagne inner border
      ctx.strokeStyle = 'rgba(230,223,213,0.18)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, w - 2, h - 2);
    } else {
      drawPlaceholderCard(ctx, w, h, item);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      const test = current ? current + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 3);
  }

  function makeBackPlacardTexture(item) {
    const w = 512;
    const h = 682;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#171614');
    grad.addColorStop(1, '#0d0d0c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(201,179,140,0.42)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = 'rgba(201,179,140,0.85)';
    ctx.font = '500 15px Inter, system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
    ctx.fillText('COLLECTION 04', w / 2, 130);

    ctx.fillStyle = '#FAF8F5';
    ctx.font = '600 64px "Cormorant Garamond", Georgia, serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '14px';
    ctx.fillText('SHYAM', w / 2, 235);

    ctx.strokeStyle = 'rgba(201,179,140,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 70, 290);
    ctx.lineTo(w / 2 + 70, 290);
    ctx.stroke();

    ctx.fillStyle = '#EDE7DC';
    ctx.font = '500 28px "Cormorant Garamond", Georgia, serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
    const lines = wrapCanvasText(ctx, item.name || 'Archive Piece', w - 96);
    lines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, 360 + idx * 36);
    });

    ctx.fillStyle = '#C9B38C';
    ctx.font = '500 16px Inter, system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
    ctx.fillText((item.category || '').toUpperCase(), w / 2, 488);

    ctx.fillStyle = '#FAF8F5';
    ctx.font = '600 28px Inter, system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
    ctx.fillText(formatINR(item.price), w / 2, 540);

    ctx.fillStyle = 'rgba(230,223,213,0.48)';
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.fillText('TAP TO OPEN PRODUCT', w / 2, 608);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function makeFloorGlowTexture() {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(244,244,242,0.22)');
    grad.addColorStop(0.36, 'rgba(230,223,213,0.09)');
    grad.addColorStop(0.68, 'rgba(201,179,140,0.03)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }

  function disposeTree(obj) {
    if (!obj) return;
    obj.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(m => {
          if (m.map) m.map.dispose();
          if (m.dispose) m.dispose();
        });
      }
    });
  }

  function syncActiveUI(rootEl, photos) {
    if (!rootEl) return;
    const total = photos.length;
    const active = photos[wrapIndex(state.activeIndex, total)] || null;

    rootEl.querySelectorAll('[data-3d-layout]').forEach(btn => {
      const isActive = btn.dataset['3dLayout'] === state.layout;
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.classList.toggle('is-active', isActive);
    });

    rootEl.querySelectorAll('[data-3d-mood]').forEach(btn => {
      const isActive = btn.dataset['3dMood'] === state.mood;
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.classList.toggle('is-active', isActive);
    });

    const titleEl = rootEl.querySelector('#hero-3d-title');
    const metaEl = rootEl.querySelector('#hero-3d-meta');
    const priceEl = rootEl.querySelector('#hero-3d-price');
    const countEl = rootEl.querySelector('#hero-3d-count');
    const openBtn = rootEl.querySelector('#hero-3d-open-product');
    const addBtn = rootEl.querySelector('#hero-3d-add-bag');
    const sizeEl = rootEl.querySelector('#hero-3d-size');
    const colorEl = rootEl.querySelector('#hero-3d-color');
    const swatchEl = rootEl.querySelector('#hero-3d-swatch-dot');

    if (active) {
      if (titleEl) titleEl.textContent = active.name;
      if (metaEl) metaEl.textContent = (active.category || 'Collection 04').toUpperCase();
      if (priceEl) priceEl.textContent = formatINR(active.price);
      if (countEl) countEl.textContent = `${String(wrapIndex(state.activeIndex, total) + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
      if (openBtn) openBtn.dataset.openProduct = active.id;
      if (addBtn) addBtn.dataset.quickAdd = active.id;
      if (sizeEl) sizeEl.textContent = (Array.isArray(active.sizes) && active.sizes[0]) || 'M';
      const firstCol = Array.isArray(active.colors) && active.colors[0];
      if (colorEl) colorEl.textContent = firstCol ? firstCol.name : 'Archive Tone';
      if (swatchEl) swatchEl.style.background = firstCol ? firstCol.hex : '#181816';
    }

    // Highlight active photo thumbnail button
    rootEl.querySelectorAll('[data-3d-photo-idx]').forEach(btn => {
      const idx = Number(btn.dataset['3dPhotoIdx']);
      const isActive = idx === wrapIndex(state.activeIndex, total);
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  function renderThumbnailStrip(rootEl, photos) {
    const strip = rootEl.querySelector('#hero-3d-thumbs');
    if (!strip) return;
    strip.innerHTML = photos.map((p, idx) => `
      <button type="button" data-3d-photo-idx="${idx}" aria-label="View ${String(p.name || 'photo').replace(/"/g, '&quot;')} in 3D"
        aria-pressed="${idx === wrapIndex(state.activeIndex, photos.length) ? 'true' : 'false'}"
        class="ctrl-3d-thumb ${idx === wrapIndex(state.activeIndex, photos.length) ? 'is-active' : ''}">
        <img src="${p.img}" alt="${String(p.name || '').replace(/"/g, '&quot;')}" loading="lazy" />
      </button>
    `).join('');
  }

  function mount() {
    unmount();
    const rootEl = document.getElementById('hero-3d-showcase');
    const stageEl = document.getElementById('hero-3d-stage');
    if (!rootEl || !stageEl) return;

    let photos = getPhotos();
    if (photos.length === 0) return;
    state.activeIndex = wrapIndex(state.activeIndex, photos.length);

    renderThumbnailStrip(rootEl, photos);
    syncActiveUI(rootEl, photos);

    const loaderEl = rootEl.querySelector('#hero-3d-loader');
    const hintEl = rootEl.querySelector('#hero-3d-hint');
    const fallbackEl = rootEl.querySelector('#hero-3d-fallback');

    let disposed = false;
    let rafId = null;
    let resizeObserver = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let cardsGroup = null;
    let dustPoints = null;
    let keyLight = null;
    let rimLight = null;
    let hemiLight = null;
    let floorMesh = null;

    let cards = []; // { group, frontMesh, frontMat, colorTex, monoTex, index, item, curPos, curRot, curScale, targetOp }
    let photoSig = '';

    // Smooth continuous scroll position along items
    let scrollPos = state.activeIndex;
    let targetScrollPos = state.activeIndex;
    let vel = 0;

    // Gentle pointer parallax tilt (desktop mouse hover)
    let pointerParallaxX = 0;
    let pointerParallaxY = 0;
    let smoothParallaxX = 0;
    let smoothParallaxY = 0;

    // Drag tracking
    let isDragging = false;
    let dragMoved = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let touchAxis = null; // 'h' | 'v' | null
    let lastInteract = performance.now();

    const CARD_W = 1.54;
    const CARD_H = 2.05;
    const CARD_D = 0.058;

    function getPhotosSignature(list) {
      return list.map(p => `${p.id}::${(p.img || '').slice(0, 64)}::${(p.img || '').length}::${p.price}::${p.name}`).join('|');
    }

    function applyMoodLighting() {
      if (!hemiLight || !keyLight || !rimLight) return;
      if (state.mood === 'gallery') {
        hemiLight.intensity = 1.1;
        keyLight.color.set('#FFFDF9');
        keyLight.intensity = 1.85;
        keyLight.position.set(1.6, 2.8, 5.2);
        rimLight.color.set('#E6D5B8');
        rimLight.intensity = 1.15;
        if (floorMesh) floorMesh.material.opacity = 0.92;
      } else if (state.mood === 'dramatic') {
        hemiLight.intensity = 0.42;
        keyLight.color.set('#FFE7C2');
        keyLight.intensity = 2.65;
        keyLight.position.set(3.4, 2.5, 4.2);
        rimLight.color.set('#F5D7A1');
        rimLight.intensity = 2.1;
        if (floorMesh) floorMesh.material.opacity = 1.0;
      } else {
        // mono editorial
        hemiLight.intensity = 0.95;
        keyLight.color.set('#FFFFFF');
        keyLight.intensity = 2.05;
        keyLight.position.set(0.6, 2.8, 5.0);
        rimLight.color.set('#DCE2EA');
        rimLight.intensity = 1.35;
        if (floorMesh) floorMesh.material.opacity = 0.72;
      }

      const isMono = state.mood === 'mono';
      cards.forEach(c => {
        const nextMap = isMono ? c.monoTex : c.colorTex;
        if (c.frontMat.map !== nextMap) {
          c.frontMat.map = nextMap;
          c.frontMat.needsUpdate = true;
        }
      });
    }

    async function buildCards(list) {
      if (!scene || !cardsGroup) return;
      const nextSig = getPhotosSignature(list);
      if (nextSig === photoSig && cards.length > 0) return;
      photoSig = nextSig;

      // Clear previous cards
      cards.forEach(c => {
        cardsGroup.remove(c.group);
        if (c.colorTex) c.colorTex.dispose();
        if (c.monoTex) c.monoTex.dispose();
        disposeTree(c.group);
      });
      cards = [];

      // Load all owner model photos in parallel
      const loadedImgs = await Promise.all(list.map(p => loadImageElement(p.img)));
      if (disposed) return;

      const bodyGeo = new THREE.BoxGeometry(CARD_W + 0.08, CARD_H + 0.08, CARD_D);
      const trimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(CARD_W + 0.095, CARD_H + 0.095, CARD_D + 0.008));
      const frontGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
      const backGeo = new THREE.PlaneGeometry(CARD_W + 0.04, CARD_H + 0.04);

      const trimMat = new THREE.LineBasicMaterial({
        color: '#C9B38C',
        transparent: true,
        opacity: 0.58
      });

      list.forEach((item, index) => {
        const g = new THREE.Group();
        const imgEl = loadedImgs[index];
        const colorTex = makePhotoTexture(imgEl, item, false);
        const monoTex = makePhotoTexture(imgEl, item, true);
        const backTex = makeBackPlacardTexture(item);

        // Brushed obsidian architectural slab backing
        const bodyMat = new THREE.MeshStandardMaterial({
          color: '#141413',
          roughness: 0.42,
          metalness: 0.55
        });
        const slab = new THREE.Mesh(bodyGeo, bodyMat);
        g.add(slab);

        // Delicate champagne-brass architectural edge frame
        const edge = new THREE.LineSegments(trimGeo, trimMat);
        g.add(edge);

        // Crisp REAL model photo front face
        const frontMat = new THREE.MeshBasicMaterial({
          map: state.mood === 'mono' ? monoTex : colorTex,
          color: new THREE.Color('#FFFFFF'),
          transparent: true,
          opacity: 1
        });
        const frontMesh = new THREE.Mesh(frontGeo, frontMat);
        frontMesh.position.z = CARD_D / 2 + 0.004;
        frontMesh.userData.cardIndex = index;
        frontMesh.userData.productId = item.id;
        g.add(frontMesh);

        // Subtle glass specular rim gleam layer (responds to light/angle subtly)
        const sheenMat = new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.14,
          metalness: 0.1,
          transparent: true,
          opacity: 0.04,
          depthWrite: false
        });
        const sheenMesh = new THREE.Mesh(frontGeo, sheenMat);
        sheenMesh.position.z = CARD_D / 2 + 0.006;
        g.add(sheenMesh);

        // Back editorial placard (name, category, real ₹ price)
        const backMat = new THREE.MeshBasicMaterial({
          map: backTex,
          transparent: true,
          opacity: 1
        });
        const backMesh = new THREE.Mesh(backGeo, backMat);
        backMesh.position.z = -(CARD_D / 2 + 0.004);
        backMesh.rotation.y = Math.PI;
        g.add(backMesh);

        cardsGroup.add(g);
        cards.push({
          group: g,
          frontMesh,
          frontMat,
          bodyMat,
          backMat,
          colorTex,
          monoTex,
          index,
          item
        });
      });

      applyMoodLighting();
      if (loaderEl) loaderEl.classList.add('is-ready');
      renderThumbnailStrip(rootEl, list);
      syncActiveUI(rootEl, list);
    }

    function selectIndex(idx, instant = false) {
      const len = cards.length || photos.length;
      if (!len) return;
      const wrapped = wrapIndex(idx, len);
      const delta = shortestDelta(wrapIndex(targetScrollPos, len), wrapped, len);
      targetScrollPos += delta;
      if (instant) scrollPos = targetScrollPos;
      state.activeIndex = wrapped;
      lastInteract = performance.now();
      syncActiveUI(rootEl, photos);
    }

    function openProductById(productId) {
      if (!productId) return;
      // Trigger the site's existing click delegation handler cleanly
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.openProduct = productId;
      btn.style.display = 'none';
      document.body.appendChild(btn);
      btn.click();
      btn.remove();
    }

    function onClick(e) {
      const layoutBtn = e.target.closest('[data-3d-layout]');
      if (layoutBtn) {
        const next = layoutBtn.dataset['3dLayout'];
        if (next && next !== state.layout) {
          state.layout = next;
          lastInteract = performance.now();
          syncActiveUI(rootEl, photos);
        }
        return;
      }
      const moodBtn = e.target.closest('[data-3d-mood]');
      if (moodBtn) {
        const next = moodBtn.dataset['3dMood'];
        if (next && next !== state.mood) {
          state.mood = next;
          applyMoodLighting();
          syncActiveUI(rootEl, photos);
        }
        return;
      }
      const thumbBtn = e.target.closest('[data-3d-photo-idx]');
      if (thumbBtn) {
        selectIndex(Number(thumbBtn.dataset['3dPhotoIdx']));
        if (!state.hasInteracted && hintEl) {
          state.hasInteracted = true;
          hintEl.classList.add('is-hidden');
        }
        return;
      }
      if (e.target.closest('#hero-3d-prev')) {
        const len = cards.length || photos.length;
        if (!len) return;
        targetScrollPos = Math.round(targetScrollPos) - 1;
        state.activeIndex = wrapIndex(Math.round(targetScrollPos), len);
        lastInteract = performance.now();
        syncActiveUI(rootEl, photos);
        return;
      }
      if (e.target.closest('#hero-3d-next')) {
        const len = cards.length || photos.length;
        if (!len) return;
        targetScrollPos = Math.round(targetScrollPos) + 1;
        state.activeIndex = wrapIndex(Math.round(targetScrollPos), len);
        lastInteract = performance.now();
        syncActiveUI(rootEl, photos);
        return;
      }
    }

    function onPointerDown(e) {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      startY = e.clientY;
      dragMoved = false;
      vel = 0;
      touchAxis = e.pointerType === 'mouse' ? 'h' : null;
      isDragging = e.pointerType === 'mouse';
      if (e.pointerType === 'mouse') {
        stageEl.classList.add('is-dragging');
        try { stageEl.setPointerCapture(pointerId); } catch (_) {}
      }
    }

    function onPointerMove(e) {
      // Soft mouse parallax across the gallery even when not dragging
      if (e.pointerType === 'mouse' && !isDragging) {
        const rect = stageEl.getBoundingClientRect();
        if (rect.width && rect.height) {
          pointerParallaxX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          pointerParallaxY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        }
      }

      if (pointerId === null || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      const totalX = Math.abs(e.clientX - startX);
      const totalY = Math.abs(e.clientY - startY);
      lastX = e.clientX;

      if (e.pointerType !== 'mouse' && touchAxis === null) {
        if (totalX + totalY < 7) return;
        if (totalX > totalY * 1.12) {
          touchAxis = 'h';
          isDragging = true;
          stageEl.classList.add('is-dragging');
        } else {
          // Allow vertical scroll on phones effortlessly!
          touchAxis = 'v';
          pointerId = null;
          return;
        }
      }

      if (!isDragging) return;
      if (totalX > 5) dragMoved = true;

      const sensitivity = e.pointerType === 'mouse' ? 0.0044 : 0.0056;
      targetScrollPos -= dx * sensitivity;
      vel = -dx * sensitivity;
      lastInteract = performance.now();

      if (!state.hasInteracted && hintEl && totalX > 10) {
        state.hasInteracted = true;
        hintEl.classList.add('is-hidden');
      }
    }

    function onPointerUp(e) {
      const wasDragging = isDragging;
      const hadMoved = dragMoved;
      if (pointerId !== null && e.pointerId === pointerId) {
        try { stageEl.releasePointerCapture(pointerId); } catch (_) {}
      }
      pointerId = null;
      isDragging = false;
      touchAxis = null;
      stageEl.classList.remove('is-dragging');

      // Handle crisp tap/click directly on a 3D photo panel via raycasting
      if (wasDragging && !hadMoved && camera && cards.length > 0 && THREE) {
        const rect = stageEl.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
        const hits = ray.intersectObjects(cards.map(c => c.frontMesh), false);
        if (hits.length > 0) {
          const hit = hits[0].object;
          const idx = hit.userData.cardIndex;
          if (idx === state.activeIndex) {
            openProductById(hit.userData.productId);
          } else {
            selectIndex(idx);
          }
          return;
        }
      }

      // Magnetic snap to nearest real photo when drag ends
      if (wasDragging && hadMoved && cards.length > 0) {
        targetScrollPos = Math.round(targetScrollPos + vel * 6.5);
        vel = 0;
        const newIdx = wrapIndex(Math.round(targetScrollPos), cards.length);
        if (newIdx !== state.activeIndex) {
          state.activeIndex = newIdx;
          syncActiveUI(rootEl, photos);
        }
      }
    }

    function onPointerLeave() {
      pointerParallaxX = 0;
      pointerParallaxY = 0;
    }

    rootEl.addEventListener('click', onClick);
    stageEl.addEventListener('pointerdown', onPointerDown, { passive: true });
    stageEl.addEventListener('pointermove', onPointerMove, { passive: true });
    stageEl.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    const refresh = () => {
      if (disposed) return;
      photos = getPhotos();
      if (photos.length === 0) return;
      state.activeIndex = wrapIndex(state.activeIndex, photos.length);
      buildCards(photos);
    };

    const cleanup = () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      rootEl.removeEventListener('click', onClick);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      stageEl.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      cards.forEach(c => {
        if (c.colorTex) c.colorTex.dispose();
        if (c.monoTex) c.monoTex.dispose();
        disposeTree(c.group);
      });
      cards = [];
      if (floorMesh) {
        if (floorMesh.material.map) floorMesh.material.map.dispose();
        floorMesh.material.dispose();
        floorMesh.geometry.dispose();
      }
      if (dustPoints) {
        dustPoints.geometry.dispose();
        dustPoints.material.dispose();
      }
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode === stageEl) {
          stageEl.removeChild(renderer.domElement);
        }
      }
    };

    activeInstance = { cleanup, refresh };

    loadThree()
      .then(() => {
        if (disposed) return;

        const testCanvas = document.createElement('canvas');
        if (!(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'))) {
          throw new Error('WebGL unsupported');
        }

        const w = Math.max(stageEl.clientWidth, 280);
        const h = Math.max(stageEl.clientHeight, 260);

        scene = new THREE.Scene();

        camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 40);
        camera.position.set(0, 0.08, w < 440 ? 4.95 : 4.55);

        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance'
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.04;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        stageEl.appendChild(renderer.domElement);

        renderer.domElement.addEventListener('webglcontextlost', (evt) => {
          evt.preventDefault();
          if (fallbackEl) fallbackEl.classList.remove('hidden');
        });

        // Gallery Lighting Rig
        hemiLight = new THREE.HemisphereLight('#FFFDF9', '#191815', 1.1);
        keyLight = new THREE.DirectionalLight('#FFFDF9', 1.85);
        keyLight.position.set(1.6, 2.8, 5.2);
        rimLight = new THREE.DirectionalLight('#E6D5B8', 1.15);
        rimLight.position.set(-2.2, 2.2, -3.5);
        scene.add(hemiLight, keyLight, rimLight);

        // Subtle warm champagne gallery horizon glow disc beneath floating photos
        const floorTex = makeFloorGlowTexture();
        floorMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(7.2, 3.6),
          new THREE.MeshBasicMaterial({
            map: floorTex,
            transparent: true,
            opacity: 0.92,
            depthWrite: false
          })
        );
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set(0, -1.28, -0.35);
        scene.add(floorMesh);

        // Sparse luxury floating atmospheric dust motes for genuine spatial depth
        const dustCount = 46;
        const dustPos = new Float32Array(dustCount * 3);
        for (let i = 0; i < dustCount; i++) {
          dustPos[i * 3] = (Math.random() - 0.5) * 9.0;
          dustPos[i * 3 + 1] = (Math.random() - 0.5) * 3.8;
          dustPos[i * 3 + 2] = -2.8 + Math.random() * 4.5;
        }
        const dustGeo = new THREE.BufferGeometry();
        dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
        const dustMat = new THREE.PointsMaterial({
          color: '#E6D5B8',
          size: 0.026,
          transparent: true,
          opacity: 0.42,
          depthWrite: false
        });
        dustPoints = new THREE.Points(dustGeo, dustMat);
        scene.add(dustPoints);

        cardsGroup = new THREE.Group();
        scene.add(cardsGroup);

        buildCards(photos);

        const updateSize = () => {
          if (disposed || !renderer || !camera) return;
          const nw = Math.max(stageEl.clientWidth, 240);
          const nh = Math.max(stageEl.clientHeight, 240);
          camera.aspect = nw / nh;
          camera.position.z = nw < 440 ? 4.95 : (nw < 640 ? 4.75 : 4.55);
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
        };

        if ('ResizeObserver' in window) {
          resizeObserver = new ResizeObserver(updateSize);
          resizeObserver.observe(stageEl);
        }

        const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let prevTime = performance.now();

        function animate(now) {
          if (disposed) return;
          rafId = requestAnimationFrame(animate);
          const dt = Math.min((now - prevTime) / 1000, 0.05);
          prevTime = now;

          const len = cards.length;
          if (len > 0) {
            // Smooth gentle auto-advance every ~5.2s when untouched
            if (!isDragging && !prefersReduced && now - lastInteract > 5200) {
              targetScrollPos = Math.round(targetScrollPos) + 1;
              lastInteract = now;
              state.activeIndex = wrapIndex(Math.round(targetScrollPos), len);
              syncActiveUI(rootEl, photos);
            }

            // Smooth spring-damped interpolation
            const lerpF = 1 - Math.pow(0.0018, dt);
            scrollPos += (targetScrollPos - scrollPos) * lerpF;
            smoothParallaxX += (pointerParallaxX - smoothParallaxX) * (1 - Math.pow(0.01, dt));
            smoothParallaxY += (pointerParallaxY - smoothParallaxY) * (1 - Math.pow(0.01, dt));

            const floatBase = prefersReduced ? 0 : Math.sin(now * 0.00125) * 0.04;
            const isMobile = stageEl.clientWidth < 500;
            const spread = isMobile ? 1.52 : 1.92;

            cards.forEach((c) => {
              const rawOffset = shortestDelta(wrapIndex(scrollPos, len), c.index, len);
              const absO = Math.abs(rawOffset);

              let tx = 0, ty = floatBase, tz = 0;
              let rx = 0, ry = 0, rz = 0;
              let sc = 1;
              let brightness = 1;

              if (state.layout === 'arc') {
                // Dramatic curved luxury lookbook gallery arc
                tx = rawOffset * spread;
                tz = 0.35 - absO * absO * 0.62;
                ty = floatBase - absO * 0.04 + (prefersReduced ? 0 : Math.sin(now * 0.001 + c.index) * 0.025);
                ry = Math.max(-0.82, Math.min(0.82, -rawOffset * 0.42));
                rz = -rawOffset * 0.025;
                sc = Math.max(0.68, 1.04 - absO * 0.14);
                brightness = state.mood === 'dramatic'
                  ? Math.max(0.28, 1.04 - absO * 0.40)
                  : Math.max(0.45, 1.02 - absO * 0.25);
              } else if (state.layout === 'carousel') {
                // Full 360° circular fashion runway ring
                const angle = (rawOffset / len) * Math.PI * 2;
                const radius = isMobile ? 1.95 : 2.38;
                tx = Math.sin(angle) * radius;
                tz = Math.cos(angle) * radius - radius + 0.55;
                ty = floatBase + Math.cos(angle) * 0.06;
                ry = angle * 0.92;
                sc = 0.80 + (Math.cos(angle) * 0.5 + 0.5) * 0.22;
                brightness = state.mood === 'dramatic'
                  ? 0.26 + (Math.cos(angle) * 0.5 + 0.5) * 0.78
                  : 0.48 + (Math.cos(angle) * 0.5 + 0.5) * 0.54;
              } else {
                // Depth Stack: layered editorial Z-axis cover-flow prints
                if (rawOffset >= -0.05) {
                  tx = rawOffset * (isMobile ? 0.58 : 0.78);
                  tz = 0.45 - rawOffset * 1.15;
                  ty = floatBase + rawOffset * 0.08;
                  ry = -Math.min(0.42, Math.max(0, rawOffset * 0.18));
                  rz = -rawOffset * 0.04;
                  sc = Math.max(0.66, 1.02 - rawOffset * 0.11);
                  brightness = Math.max(0.32, 1.02 - rawOffset * 0.26);
                } else {
                  // Previous card gracefully glides out to left foreground
                  tx = rawOffset * (isMobile ? 1.65 : 2.05);
                  tz = 0.55 + rawOffset * 0.45;
                  ry = Math.min(0.55, -rawOffset * 0.28);
                  sc = Math.max(0.75, 1.02 + rawOffset * 0.08);
                  brightness = Math.max(0.18, 1.0 + rawOffset * 0.65);
                }
              }

              // Add subtle interactive mouse parallax tilt
              if (absO < 0.75) {
                ry += smoothParallaxX * 0.14 * (1 - absO);
                rx += -smoothParallaxY * 0.09 * (1 - absO);
              }

              const cLerp = 1 - Math.pow(0.002, dt);
              c.group.position.x += (tx - c.group.position.x) * cLerp;
              c.group.position.y += (ty - c.group.position.y) * cLerp;
              c.group.position.z += (tz - c.group.position.z) * cLerp;
              c.group.rotation.x += (rx - c.group.rotation.x) * cLerp;
              c.group.rotation.y += (ry - c.group.rotation.y) * cLerp;
              c.group.rotation.z += (rz - c.group.rotation.z) * cLerp;

              const cs = c.group.scale.x + (sc - c.group.scale.x) * cLerp;
              c.group.scale.set(cs, cs, cs);

              const curB = c.frontMat.color.r;
              const nextB = curB + (brightness - curB) * cLerp;
              c.frontMat.color.setRGB(nextB, nextB, nextB);

              // Ensure smooth fade on extreme depth stack cards
              const vis = state.layout === 'stack' && rawOffset < -1.25 ? 0 : 1;
              c.frontMat.opacity += (vis - c.frontMat.opacity) * cLerp;
            });

            // Subtle camera parallax sway
            if (!prefersReduced) {
              camera.position.x += (smoothParallaxX * 0.22 - camera.position.x) * (1 - Math.pow(0.02, dt));
              camera.position.y += ((0.08 - smoothParallaxY * 0.12) - camera.position.y) * (1 - Math.pow(0.02, dt));
              camera.lookAt(0, 0.02, 0);
            }
          }

          if (dustPoints && !prefersReduced) {
            dustPoints.rotation.y = now * 0.000045;
          }

          renderer.render(scene, camera);
        }

        rafId = requestAnimationFrame(animate);
      })
      .catch(() => {
        if (disposed) return;
        if (loaderEl) loaderEl.classList.add('is-ready');
        if (fallbackEl) fallbackEl.classList.remove('hidden');
      });
  }

  function unmount() {
    if (activeInstance) {
      activeInstance.cleanup();
      activeInstance = null;
    }
  }

  function refreshPhotos() {
    if (activeInstance) activeInstance.refresh();
  }

  // ---------- Smooth 3D Tilt Hover Effect for Product & Category Cards ----------
  function initProductCardTilt() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    document.querySelectorAll('.product-card, .cat-tilt-card, .hero-3d-tilt').forEach(card => {
      if (card.dataset.tiltBound === '1') return;
      card.dataset.tiltBound = '1';

      const surface = card.querySelector('.product-tilt-surface') || card.firstElementChild;
      if (!surface) return;

      let raf = null;
      let targetRx = 0;
      let targetRy = 0;
      let currentRx = 0;
      let currentRy = 0;
      let active = false;

      function tick() {
        currentRx += (targetRx - currentRx) * 0.16;
        currentRy += (targetRy - currentRy) * 0.16;

        if (!active && Math.abs(currentRx) < 0.04 && Math.abs(currentRy) < 0.04) {
          surface.style.transform = '';
          surface.style.setProperty('--tilt-glare-o', '0');
          raf = null;
          return;
        }
        surface.style.transform = `perspective(920px) rotateX(${currentRx.toFixed(2)}deg) rotateY(${currentRy.toFixed(2)}deg) translateZ(0)`;
        raf = requestAnimationFrame(tick);
      }

      card.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        active = true;
        card.classList.add('is-tilting');
        if (!raf) raf = requestAnimationFrame(tick);
      });

      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const maxDeg = card.classList.contains('cat-tilt-card') ? 5.5 : 6.5;
        targetRy = (px - 0.5) * 2 * maxDeg;
        targetRx = (0.5 - py) * 2 * maxDeg;
        surface.style.setProperty('--tilt-glare-x', `${(px * 100).toFixed(1)}%`);
        surface.style.setProperty('--tilt-glare-y', `${(py * 100).toFixed(1)}%`);
        surface.style.setProperty('--tilt-glare-o', '1');
        if (!raf) raf = requestAnimationFrame(tick);
      });

      card.addEventListener('pointerleave', () => {
        active = false;
        card.classList.remove('is-tilting');
        targetRx = 0;
        targetRy = 0;
        surface.style.setProperty('--tilt-glare-o', '0');
        if (!raf) raf = requestAnimationFrame(tick);
      });
    });
  }

  // ---------- Product Detail Page 360° Interactive Viewer ----------
  let activePdpInstance = null;

  function buildPdpGarmentSilhouette(product) {
    const g = new THREE.Group();
    const cat = String(product.category || '').toLowerCase();
    const isHoodie = cat.includes('hoodie') || cat.includes('sweat');
    const isJacket = cat.includes('jacket');
    const hex = (Array.isArray(product.colors) && product.colors[0] && product.colors[0].hex) || '#191918';
    const baseColor = new THREE.Color(hex);
    const isLight = (baseColor.r * 0.299 + baseColor.g * 0.587 + baseColor.b * 0.114) > 0.62;

    // Subtle matte woven fabric bump map
    const bs = 128;
    const bc = document.createElement('canvas');
    bc.width = bs; bc.height = bs;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, bs, bs);
    for (let y = 0; y < bs; y += 2) {
      for (let x = 0; x < bs; x += 2) {
        const v = Math.round(120 + (((x + y) % 4 === 0) ? 14 : -10) + Math.sin(x * 0.9) * 8);
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(x, y, 2, 2);
      }
    }
    const bumpMap = new THREE.CanvasTexture(bc);
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(5, 6);

    const fabricMat = new THREE.MeshPhysicalMaterial({
      color: baseColor,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap,
      bumpScale: 0.015,
      sheen: 0.48,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(isLight ? '#FFFFFF' : '#7a756c'),
      side: THREE.DoubleSide
    });
    const ribMat = new THREE.MeshPhysicalMaterial({
      color: baseColor.clone().multiplyScalar(0.84),
      roughness: 0.94,
      metalness: 0.02,
      bumpMap,
      bumpScale: 0.022,
      side: THREE.DoubleSide
    });
    const innerMat = new THREE.MeshStandardMaterial({
      color: isLight ? '#bfb8ac' : '#0b0b0a',
      roughness: 0.96,
      side: THREE.DoubleSide
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isLight ? '#6e6a63' : '#C9B38C',
      roughness: 0.35,
      metalness: 0.85
    });

    // Smooth regularized torso shell
    const profileFn = (theta, v) => {
      const ct = Math.cos(theta), st = Math.sin(theta);
      const eps = 0.05;
      const p = 2 / 2.45;
      const y = -0.98 + v * 1.92;
      let rx = 0.68 + Math.sin(v * Math.PI * 0.76) * (isHoodie ? 0.13 : 0.10);
      let rz = 0.28 + Math.sin(v * Math.PI * 0.8) * (isHoodie ? 0.09 : 0.06);
      if (v > 0.76) {
        const sv = (v - 0.76) / 0.24;
        const ease = sv * sv * (3 - 2 * sv);
        rx *= (1 - ease * 0.60);
        rz *= (1 - ease * 0.36);
      }
      let x = ct * Math.pow(ct * ct + eps, (p - 1) * 0.5) * rx;
      let z = st * Math.pow(st * st + eps, (p - 1) * 0.5) * rz;
      const chest = Math.max(0, st) * Math.exp(-Math.pow((v - 0.64) / 0.28, 2)) * 0.05;
      z += chest;
      const fold = (Math.sin(theta * 5 + v * 2.5) * 0.014 + Math.cos(theta * 9 - v * 3.1) * 0.009) * (1 - v * 0.45);
      const l = Math.hypot(x, z) || 1;
      return { x: x + (x / l) * fold, y, z: z + (z / l) * fold };
    };

    const rSegs = 68, hSegs = 40;
    const pos = [], uvs = [], idx = [];
    for (let j = 0; j <= hSegs; j++) {
      const v = j / hSegs;
      for (let i = 0; i <= rSegs; i++) {
        const u = i / rSegs;
        const pt = profileFn(u * Math.PI * 2, v);
        pos.push(pt.x, pt.y, pt.z);
        uvs.push(u, v);
      }
    }
    for (let j = 0; j < hSegs; j++) {
      for (let i = 0; i < rSegs; i++) {
        const a = j * (rSegs + 1) + i, b = a + 1, c = a + rSegs + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const torsoGeo = new THREE.BufferGeometry();
    torsoGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    torsoGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    torsoGeo.setIndex(idx);
    torsoGeo.computeVertexNormals();
    g.add(new THREE.Mesh(torsoGeo, fabricMat));

    // Collar / Hood / Zipper accents
    const collarPts = [];
    for (let i = 0; i < 48; i++) {
      const pt = profileFn((i / 48) * Math.PI * 2, 0.99);
      collarPts.push(new THREE.Vector3(pt.x, pt.y + 0.02, pt.z));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(collarPts, true), 56, isHoodie ? 0.062 : 0.044, 14, true), ribMat));

    // Bottom hem band
    const hemPts = [];
    for (let i = 0; i < 56; i++) {
      const pt = profileFn((i / 56) * Math.PI * 2, 0.0);
      hemPts.push(new THREE.Vector3(pt.x, pt.y, pt.z));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hemPts, true), 64, isHoodie ? 0.032 : 0.016, 10, true), ribMat));

    // Recessed neck interior
    const neckCap = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), innerMat);
    neckCap.rotation.x = -Math.PI / 2;
    neckCap.position.y = 0.72;
    g.add(neckCap);

    // Center front zip for jackets
    if (isJacket) {
      const zPts = [];
      for (let j = 0; j <= 18; j++) {
        const pt = profileFn(Math.PI / 2, j / 18);
        zPts.push(new THREE.Vector3(pt.x, pt.y, pt.z + 0.012));
      }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zPts), 24, 0.012, 8, false), trimMat));
    }

    // Seamless shoulder gussets + sleeves
    [-1, 1].forEach(side => {
      const gusset = new THREE.Mesh(new THREE.SphereGeometry(0.275, 24, 18), fabricMat);
      gusset.position.set(side * 0.50, 0.54, 0.0);
      gusset.scale.set(1.22, 0.96, 1.04);
      g.add(gusset);

      const isLong = isHoodie || isJacket;
      const curve = isLong
        ? new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.44, 0.55, 0),
            new THREE.Vector3(side * 0.78, 0.42, 0.02),
            new THREE.Vector3(side * 0.94, 0.0, 0.05),
            new THREE.Vector3(side * 0.92, -0.68, 0.10)
          ])
        : new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.42, 0.56, 0),
            new THREE.Vector3(side * 0.72, 0.48, 0.01),
            new THREE.Vector3(side * 1.12, 0.08, 0.03)
          ]);

      const sR = 28, sL = 22;
      const frames = curve.computeFrenetFrames(sL, false);
      const sp = [], su = [], si = [];
      for (let j = 0; j <= sL; j++) {
        const t = j / sL;
        const cPt = curve.getPointAt(t);
        const N = frames.normals[j], B = frames.binormals[j];
        const rx = isLong ? 0.25 * (1 - t * 0.34) : 0.24 + t * 0.03;
        const rz = rx * 0.92;
        for (let i = 0; i <= sR; i++) {
          const a = (i / sR) * Math.PI * 2;
          const lx = Math.cos(a) * rx, lz = Math.sin(a) * rz;
          sp.push(cPt.x + N.x * lx + B.x * lz, cPt.y + N.y * lx + B.y * lz, cPt.z + N.z * lx + B.z * lz);
          su.push(i / sR, t);
        }
      }
      for (let j = 0; j < sL; j++) {
        for (let i = 0; i < sR; i++) {
          const a = j * (sR + 1) + i, b = a + 1, c = a + sR + 1, d = c + 1;
          si.push(a, c, b, b, c, d);
        }
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
      sg.setIndex(si);
      sg.computeVertexNormals();
      g.add(new THREE.Mesh(sg, fabricMat));
    });

    // Subtle subtle studio tilt echoing photo-2 floating garment energy
    g.rotation.z = 0.05;
    g.position.y = 0.06;
    return g;
  }

  function unmountProduct360() {
    if (activePdpInstance) {
      activePdpInstance.cleanup();
      activePdpInstance = null;
    }
  }

  function mountProduct360(product) {
    unmountProduct360();
    const wrap = document.getElementById('pdp-360-wrap');
    const stageEl = document.getElementById('pdp-360-stage');
    if (!wrap || !stageEl || !product) return;

    const loaderEl = wrap.querySelector('#pdp-360-loader');
    const angleEl = wrap.querySelector('#pdp-360-angle');
    const spinBtn = wrap.querySelector('#pdp-360-autospin');

    let disposed = false;
    let rafId = null;
    let resizeObserver = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let pivot = null;
    let lookGroup = null;
    let formGroup = null;
    let mode = 'look'; // 'look' | 'form'
    let autoSpin = true;

    let rotY = 0.18;
    let rotX = 0.04;
    let targetRotY = 0.18;
    let targetRotX = 0.04;
    let velY = 0;
    let zoomZ = 4.25;
    let targetZoomZ = 4.25;

    let isDragging = false;
    let pointerId = null;
    let startX = 0, lastX = 0, startY = 0, lastY = 0;
    let touchAxis = null;

    function syncModeButtons() {
      wrap.querySelectorAll('[data-pdp360-mode]').forEach(btn => {
        const active = btn.dataset.pdp360Mode === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (lookGroup) lookGroup.visible = mode === 'look';
      if (formGroup) formGroup.visible = mode === 'form';
      if (spinBtn) {
        spinBtn.classList.toggle('is-active', autoSpin);
        spinBtn.textContent = autoSpin ? 'Auto: On' : 'Auto: Off';
      }
    }

    function onClick(e) {
      const mBtn = e.target.closest('[data-pdp360-mode]');
      if (mBtn) {
        mode = mBtn.dataset.pdp360Mode === 'form' ? 'form' : 'look';
        syncModeButtons();
        return;
      }
      const aBtn = e.target.closest('[data-pdp360-angle]');
      if (aBtn) {
        const deg = Number(aBtn.dataset.pdp360Angle || 0);
        targetRotY = (deg * Math.PI) / 180;
        targetRotX = deg === 35 ? 0.10 : 0.03;
        velY = 0;
        autoSpin = false;
        syncModeButtons();
        return;
      }
      if (e.target.closest('#pdp-360-autospin')) {
        autoSpin = !autoSpin;
        syncModeButtons();
        return;
      }
      if (e.target.closest('#pdp-360-zoom-in')) {
        targetZoomZ = Math.max(2.95, targetZoomZ - 0.45);
        return;
      }
      if (e.target.closest('#pdp-360-zoom-out')) {
        targetZoomZ = Math.min(5.6, targetZoomZ + 0.45);
        return;
      }
    }

    function onPointerDown(e) {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      touchAxis = e.pointerType === 'mouse' ? 'h' : null;
      isDragging = e.pointerType === 'mouse';
      velY = 0;
      if (e.pointerType === 'mouse') {
        autoSpin = false;
        syncModeButtons();
        stageEl.classList.add('is-dragging');
        try { stageEl.setPointerCapture(pointerId); } catch (_) {}
      }
    }

    function onPointerMove(e) {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      if (e.pointerType !== 'mouse' && touchAxis === null) {
        const tx = Math.abs(e.clientX - startX);
        const ty = Math.abs(e.clientY - startY);
        if (tx + ty < 6) return;
        if (tx > ty * 1.12) {
          touchAxis = 'h';
          isDragging = true;
          autoSpin = false;
          syncModeButtons();
          stageEl.classList.add('is-dragging');
        } else {
          touchAxis = 'v';
          pointerId = null;
          return;
        }
      }

      if (!isDragging) return;
      targetRotY += dx * 0.012;
      velY = dx * 0.008;
      if (e.pointerType === 'mouse') {
        targetRotX = Math.max(-0.42, Math.min(0.45, targetRotX + dy * 0.007));
      }
    }

    function onPointerUp(e) {
      if (pointerId !== null && e.pointerId === pointerId) {
        try { stageEl.releasePointerCapture(pointerId); } catch (_) {}
      }
      pointerId = null;
      isDragging = false;
      touchAxis = null;
      stageEl.classList.remove('is-dragging');
    }

    wrap.addEventListener('click', onClick);
    stageEl.addEventListener('pointerdown', onPointerDown, { passive: true });
    stageEl.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    const cleanup = () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      wrap.removeEventListener('click', onClick);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (lookGroup) disposeTree(lookGroup);
      if (formGroup) disposeTree(formGroup);
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode === stageEl) {
          stageEl.removeChild(renderer.domElement);
        }
      }
    };

    activePdpInstance = { cleanup };
    syncModeButtons();

    loadThree()
      .then(async () => {
        if (disposed) return;
        const w = Math.max(stageEl.clientWidth, 260);
        const h = Math.max(stageEl.clientHeight, 320);

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
        camera.position.set(0, 0.1, zoomZ);

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        stageEl.appendChild(renderer.domElement);

        // Dramatic studio 3-point lighting
        scene.add(new THREE.HemisphereLight('#FFFDF9', '#191815', 1.15));
        const key = new THREE.DirectionalLight('#FFF8EC', 2.4);
        key.position.set(3.2, 4.0, 4.5);
        const fill = new THREE.DirectionalLight('#DCE4EE', 0.9);
        fill.position.set(-3.8, 1.4, 2.8);
        const rim = new THREE.DirectionalLight('#E8D4AE', 2.2);
        rim.position.set(0, 2.5, -4.4);
        scene.add(key, fill, rim);

        // Studio floor spotlight pool (echoing floating tee photo-2)
        const floor = new THREE.Mesh(
          new THREE.PlaneGeometry(4.4, 2.8),
          new THREE.MeshBasicMaterial({ map: makeFloorGlowTexture(), transparent: true, opacity: 0.95, depthWrite: false })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, -1.26, 0);
        scene.add(floor);

        // Subtle orbital floor ring showing 360° turntable plane
        const turntable = new THREE.Mesh(
          new THREE.TorusGeometry(1.18, 0.008, 10, 96),
          new THREE.MeshBasicMaterial({ color: '#C9B38C', transparent: true, opacity: 0.35 })
        );
        turntable.rotation.x = Math.PI / 2;
        turntable.position.y = -1.22;
        scene.add(turntable);

        pivot = new THREE.Group();
        scene.add(pivot);

        // MODE 1: 360° Real-Photo Monolith (uses real front/model + real back photo or editorial placard!)
        lookGroup = new THREE.Group();
        const imgs = product.images || {};
        const frontSrc = imgs.front || imgs.model || product.img;
        const backSrc = imgs.back || null;
        const [frontImg, backImg] = await Promise.all([
          loadImageElement(frontSrc),
          backSrc ? loadImageElement(backSrc) : Promise.resolve(null)
        ]);
        if (disposed) return;

        const W = 1.48, H = 1.98, D = 0.095;
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(W + 0.08, H + 0.08, D),
          new THREE.MeshStandardMaterial({ color: '#151513', roughness: 0.34, metalness: 0.65 })
        );
        lookGroup.add(slab);

        const edge = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.095, H + 0.095, D + 0.01)),
          new THREE.LineBasicMaterial({ color: '#C9B38C', transparent: true, opacity: 0.72 })
        );
        lookGroup.add(edge);

        const fTex = makePhotoTexture(frontImg, product, false);
        const fMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(W, H),
          new THREE.MeshBasicMaterial({ map: fTex })
        );
        fMesh.position.z = D / 2 + 0.004;
        lookGroup.add(fMesh);

        const bTex = backImg ? makePhotoTexture(backImg, product, false) : makeBackPlacardTexture(product);
        const bMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(W, H),
          new THREE.MeshBasicMaterial({ map: bTex })
        );
        bMesh.position.z = -(D / 2 + 0.004);
        bMesh.rotation.y = Math.PI;
        lookGroup.add(bMesh);
        pivot.add(lookGroup);

        // MODE 2: 360° Volumetric Floating Garment Silhouette (matched to product category & color!)
        formGroup = buildPdpGarmentSilhouette(product);
        pivot.add(formGroup);

        syncModeButtons();
        if (loaderEl) loaderEl.classList.add('is-ready');

        if ('ResizeObserver' in window) {
          resizeObserver = new ResizeObserver(() => {
            if (disposed || !renderer || !camera) return;
            const nw = Math.max(stageEl.clientWidth, 240);
            const nh = Math.max(stageEl.clientHeight, 260);
            camera.aspect = nw / nh;
            camera.updateProjectionMatrix();
            renderer.setSize(nw, nh);
          });
          resizeObserver.observe(stageEl);
        }

        const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let prev = performance.now();

        function animate(now) {
          if (disposed) return;
          rafId = requestAnimationFrame(animate);
          const dt = Math.min((now - prev) / 1000, 0.05);
          prev = now;

          if (!isDragging) {
            if (Math.abs(velY) > 0.0002) {
              targetRotY += velY;
              velY *= Math.pow(0.06, dt);
            } else if (autoSpin && !prefersReduced) {
              targetRotY += dt * 0.55;
            }
          }

          const lf = 1 - Math.pow(0.002, dt);
          rotY += (targetRotY - rotY) * lf;
          rotX += (targetRotX - rotX) * lf;
          zoomZ += (targetZoomZ - zoomZ) * lf;

          pivot.rotation.y = rotY;
          pivot.rotation.x = rotX;
          if (!prefersReduced) {
            pivot.position.y = Math.sin(now * 0.0014) * 0.04;
          }
          camera.position.z = zoomZ;

          if (angleEl) {
            const normDeg = (((Math.round((rotY * 180) / Math.PI)) % 360) + 360) % 360;
            angleEl.textContent = `${String(normDeg).padStart(3, '0')}°`;
          }

          renderer.render(scene, camera);
        }

        rafId = requestAnimationFrame(animate);
      })
      .catch(() => {
        if (loaderEl) loaderEl.classList.add('is-ready');
      });
  }

  window.ShyamShowcase3D = {
    mount,
    unmount,
    mountProduct360,
    unmountProduct360,
    refreshPhotos,
    setPhotoProvider: (fn) => { photoProvider = fn; },
    initProductCardTilt,
    getState: () => ({ ...state })
  };

  function bootIfReady() {
    if (document.getElementById('hero-3d-showcase')) mount();
    initProductCardTilt();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootIfReady, { once: true });
  } else {
    bootIfReady();
  }
})();
