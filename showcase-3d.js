/**
 * SHYAM — Interactive 3D Showcase (Three.js)
 * Procedural luxury streetwear models: Oversized Tee, Archival Hoodie, Brand Emblem.
 * Designed for 60fps desktop & touch-friendly mobile scrolling (horizontal drag spins, vertical scrolls).
 */
(function () {
  'use strict';

  const THREE_CDNS = [
    'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
    'https://unpkg.com/three@0.170.0/build/three.module.js'
  ];

  const PALETTES = {
    black: {
      label: 'Black',
      swatch: '#181816',
      fabric: '#191918',
      rib: '#121211',
      inner: '#0c0c0b',
      print: '#EDE7DC',
      printSub: '#B8A98E',
      stitch: '#2e2c28',
      sheen: '#5c564d',
      metal: '#22211f',
      metalAccent: '#C9B38C',
      metalDark: '#10100f'
    },
    'off-white': {
      label: 'Off-White',
      swatch: '#EDE7DC',
      fabric: '#EAE3D6',
      rib: '#DDD5C6',
      inner: '#cfc6b6',
      print: '#171614',
      printSub: '#5A5348',
      stitch: '#cfc6b7',
      sheen: '#FFFFFF',
      metal: '#E6DFD3',
      metalAccent: '#8F7753',
      metalDark: '#bdb4a4'
    },
    charcoal: {
      label: 'Charcoal',
      swatch: '#3E4145',
      fabric: '#3D4044',
      rib: '#2F3236',
      inner: '#232528',
      print: '#F2EEE6',
      printSub: '#C9BEAA',
      stitch: '#54585e',
      sheen: '#7d838b',
      metal: '#3A3E43',
      metalAccent: '#D2C09E',
      metalDark: '#232629'
    },
    olive: {
      label: 'Olive',
      swatch: '#525A43',
      fabric: '#4E5640',
      rib: '#3E4532',
      inner: '#2f3525',
      print: '#F0E9DC',
      printSub: '#D0C3A8',
      stitch: '#667054',
      sheen: '#8c9973',
      metal: '#4B533E',
      metalAccent: '#D4BE92',
      metalDark: '#2d3324'
    }
  };

  const MODEL_META = {
    tee: {
      label: 'Oversized Tee',
      spec: '280 GSM Heavyweight Boxy Jersey',
      detail: 'Dropped Shoulder · Ribbed Crew Neck'
    },
    hoodie: {
      label: 'Archival Hoodie',
      spec: '460 GSM Brushed French Terry',
      detail: 'Double-Layer Hood · Sculpted Fit'
    },
    emblem: {
      label: 'Brand Emblem',
      spec: 'Edition 04 Atelier Monogram',
      detail: 'Beveled Brushed Core · Orbital Rings'
    }
  };

  // Persistent UI state across SPA re-renders
  const state = {
    model: 'tee',
    color: 'black',
    lighting: 'studio',
    hasInteracted: false
  };

  let threePromise = null;
  let THREE = null;
  let activeInstance = null;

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

  // ---------- Procedural Canvas Textures ----------
  function makeFabricTextures(isRib = false, isFleece = false) {
    const size = 256;
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bctx = bumpCanvas.getContext('2d');

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    if (isRib) {
      for (let x = 0; x < size; x += 2) {
        const wave = Math.sin((x / size) * Math.PI * 64) * 0.5 + 0.5;
        const v = Math.round(92 + wave * 76);
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(x, 0, 2, size);
      }
    } else if (isFleece) {
      // Plush diagonal French-terry micro weave
      for (let y = 0; y < size; y += 2) {
        for (let x = 0; x < size; x += 2) {
          const n = Math.sin(x * 0.6 + y * 0.4) * 14 + Math.cos(x * 0.3 - y * 0.8) * 12;
          const g = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
          const v = Math.max(40, Math.min(220, Math.round(128 + n + (g - 0.5) * 32)));
          bctx.fillStyle = `rgb(${v},${v},${v})`;
          bctx.fillRect(x, y, 2, 2);
        }
      }
    } else {
      // Crisp heavy jersey cotton weave
      for (let y = 0; y < size; y += 2) {
        for (let x = 0; x < size; x += 2) {
          const checker = ((x + y) % 4 === 0) ? 10 : -8;
          const weave = Math.sin(x * 1.15) * 8 + Math.cos(y * 1.35) * 6;
          const g = ((Math.sin(x * 41.3 + y * 17.7) * 9137.1) % 1 + 1) % 1;
          const v = Math.max(60, Math.min(200, Math.round(128 + checker + weave + (g - 0.5) * 20)));
          bctx.fillStyle = `rgb(${v},${v},${v})`;
          bctx.fillRect(x, y, 2, 2);
        }
      }
    }

    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(isRib ? 6 : 5, isRib ? 2 : 6);
    bumpMap.anisotropy = 4;
    return bumpMap;
  }

  function makeBrushedMetalBump() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const s = ((Math.sin(y * 19.73) * 4375.3) % 1 + 1) % 1;
      const v = Math.round(108 + s * 40);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function makeBrandPrintTexture(opts) {
    const {
      width = 512,
      height = 512,
      fg = '#EDE7DC',
      sub = '#B8A98E',
      title = 'SHYAM',
      subtitle = 'WEAR YOUR IDENTITY',
      meta = 'EDITION 04',
      style = 'front-tee'
    } = opts;

    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, width, height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (style === 'front-tee') {
      ctx.fillStyle = fg;
      ctx.font = '600 62px "Cormorant Garamond", Georgia, serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '14px';
      ctx.fillText(title, width / 2, height * 0.36);

      ctx.strokeStyle = sub;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(width * 0.32, height * 0.48);
      ctx.lineTo(width * 0.68, height * 0.48);
      ctx.stroke();

      ctx.fillStyle = sub;
      ctx.font = '500 18px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
      ctx.fillText(subtitle, width / 2, height * 0.56);

      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.65;
      ctx.font = '500 14px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
      ctx.fillText(meta, width / 2, height * 0.64);
      ctx.globalAlpha = 1;
    } else if (style === 'back-editorial') {
      // Minimal geometric square emblem + wordmark
      ctx.strokeStyle = fg;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 3;
      ctx.strokeRect(width / 2 - 46, height * 0.19, 92, 92);

      ctx.globalAlpha = 0.92;
      ctx.fillStyle = fg;
      ctx.font = '500 62px "Cormorant Garamond", Georgia, serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.fillText('S', width / 2, height * 0.19 + 49);

      ctx.globalAlpha = 1;
      ctx.fillStyle = fg;
      ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '15px';
      ctx.fillText(title, width / 2, height * 0.50);

      ctx.fillStyle = sub;
      ctx.font = '500 19px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
      ctx.fillText(subtitle, width / 2, height * 0.60);

      ctx.strokeStyle = sub;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(width * 0.28, height * 0.68);
      ctx.lineTo(width * 0.72, height * 0.68);
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.72;
      ctx.font = '500 15px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
      ctx.fillText(meta, width / 2, height * 0.75);
      ctx.globalAlpha = 1;
    } else if (style === 'front-hoodie') {
      ctx.fillStyle = fg;
      ctx.font = '600 52px "Cormorant Garamond", Georgia, serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '16px';
      ctx.fillText(title, width / 2, height * 0.44);

      ctx.fillStyle = sub;
      ctx.font = '500 16px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
      ctx.fillText('ARCHIVE · 04', width / 2, height * 0.57);
    } else if (style === 'neck-tag') {
      ctx.fillStyle = '#151514';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#C9B38C';
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, width - 36, height - 36);
      ctx.fillStyle = '#FAF8F5';
      ctx.font = '600 72px "Cormorant Garamond", Georgia, serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '18px';
      ctx.fillText('SHYAM', width / 2, height * 0.46);
      ctx.fillStyle = '#C9B38C';
      ctx.font = '500 22px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '8px';
      ctx.fillText('SIZE M · INDIA', width / 2, height * 0.72);
    } else if (style === 'emblem-ring') {
      const cx = width / 2;
      const cy = height / 2;
      const r = width * 0.405;
      const text = 'SHYAM  ·  WEAR YOUR IDENTITY  ·  COLLECTION 04  ·  ';
      ctx.fillStyle = fg;
      ctx.font = '600 19px Inter, system-ui, sans-serif';
      ctx.save();
      ctx.translate(cx, cy);
      const step = (Math.PI * 2) / text.length;
      for (let i = 0; i < text.length; i++) {
        ctx.save();
        ctx.rotate(i * step - Math.PI / 2);
        ctx.fillText(text[i], 0, -r);
        ctx.restore();
      }
      ctx.restore();
    } else if (style === 'emblem-back') {
      const cx = width / 2;
      const cy = height / 2;
      ctx.fillStyle = fg;
      ctx.font = '500 156px "Cormorant Garamond", Georgia, serif';
      ctx.fillText('04', cx, cy - 18);
      ctx.fillStyle = sub;
      ctx.font = '500 22px Inter, system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '8px';
      ctx.fillText('IDENTITY', cx, cy + 78);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function makeShadowDiscTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }

  // ---------- Smooth Sculpted Superellipse Torso Helper ----------
  function superellipsePoint(theta, rx, rz, exp = 2.45) {
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const p = 2 / Math.max(2, exp);
    // Epsilon regularization removes the vertical derivative pinch at center front/back
    const eps = 0.045;
    const x = ct * Math.pow(ct * ct + eps, (p - 1) * 0.5) * rx * 1.015;
    const z = st * Math.pow(st * st + eps, (p - 1) * 0.5) * rz * 1.015;
    return { x, z };
  }

  function buildLoftedShell(options) {
    const {
      radialSegs = 72,
      heightSegs = 44,
      profileFn
    } = options;

    const positions = [];
    const uvs = [];
    const indices = [];

    for (let j = 0; j <= heightSegs; j++) {
      const v = j / heightSegs;
      for (let i = 0; i <= radialSegs; i++) {
        const u = i / radialSegs;
        const theta = u * Math.PI * 2;
        const p = profileFn(theta, v);
        positions.push(p.x, p.y, p.z);
        uvs.push(u, v);
      }
    }

    const stride = radialSegs + 1;
    for (let j = 0; j < heightSegs; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = (j + 1) * stride + i;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function buildCurvedDecal(options) {
    const {
      uMin, uMax, vMin, vMax,
      uSegs = 22, vSegs = 16,
      offset = 0.008,
      profileFn
    } = options;

    const positions = [];
    const uvs = [];
    const indices = [];

    for (let j = 0; j <= vSegs; j++) {
      const tv = j / vSegs;
      const v = vMin + (vMax - vMin) * tv;
      for (let i = 0; i <= uSegs; i++) {
        const tu = i / uSegs;
        const theta = uMin + (uMax - uMin) * tu;
        const p = profileFn(theta, v);
        // Push gently outward along XZ radial direction
        const len = Math.hypot(p.x, p.z) || 1;
        positions.push(p.x + (p.x / len) * offset, p.y, p.z + (p.z / len) * offset);
        uvs.push(tu, tv);
      }
    }

    const stride = uSegs + 1;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = (j + 1) * stride + i;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function buildTubeSleeve(curve, radialSegs, lengthSegs, radiusFn, drapeAmp = 0.014) {
    const frames = curve.computeFrenetFrames(lengthSegs, false);
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let j = 0; j <= lengthSegs; j++) {
      const t = j / lengthSegs;
      const center = curve.getPointAt(t);
      const N = frames.normals[j];
      const B = frames.binormals[j];
      const { rx, rz } = radiusFn(t);

      for (let i = 0; i <= radialSegs; i++) {
        const u = i / radialSegs;
        const ang = u * Math.PI * 2;
        const drape = drapeAmp * (Math.sin(ang * 4 + t * 5.2) * 0.65 + Math.cos(ang * 7 - t * 3.8) * 0.35) * Math.sin(t * Math.PI * 0.85 + 0.15);
        const lx = Math.cos(ang) * (rx + drape);
        const lz = Math.sin(ang) * (rz + drape * 0.9);
        const vx = center.x + N.x * lx + B.x * lz;
        const vy = center.y + N.y * lx + B.y * lz;
        const vz = center.z + N.z * lx + B.z * lz;
        positions.push(vx, vy, vz);
        uvs.push(u, t);
      }
    }

    const stride = radialSegs + 1;
    for (let j = 0; j < lengthSegs; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = (j + 1) * stride + i;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // ---------- Garment Profile Functions ----------
  function teeProfile(theta, v) {
    const height = 2.02;
    const baseY = -1.04;
    let y = baseY + v * height;

    // Boxy oversized silhouette width curve
    let rx = 0.72 + Math.sin(v * Math.PI * 0.72) * 0.10;
    let rz = 0.285 + Math.sin(v * Math.PI * 0.75) * 0.055;
    let exp = 2.55;

    // Gentle shoulder slope toward neck opening near top
    if (v > 0.78) {
      const sv = (v - 0.78) / 0.22;
      const ease = sv * sv * (3 - 2 * sv);
      rx = rx * (1 - ease * 0.61);
      rz = rz * (1 - ease * 0.37);
      y += Math.sin(ease * Math.PI) * 0.045;
      exp = 2.55 - ease * 0.45;
    }

    // Subtle neck scoop lower in front (+Z), higher in back (-Z)
    if (v > 0.85) {
      const nv = (v - 0.85) / 0.15;
      const frontFactor = Math.max(0, Math.sin(theta));
      y -= frontFactor * nv * 0.115;
      y -= Math.max(0, -Math.sin(theta)) * nv * 0.025;
    }

    // Natural bottom hem slight curve
    if (v < 0.08) {
      const bv = 1 - v / 0.08;
      y -= Math.sin(theta) * bv * 0.012;
    }

    const pt = superellipsePoint(theta, rx, rz, exp);
    let x = pt.x;
    let z = pt.z;

    // Subtle chest anatomical fullness in front (+Z)
    const chestBulge = Math.max(0, Math.sin(theta)) * Math.exp(-Math.pow((v - 0.68) / 0.24, 2)) * 0.045;
    z += chestBulge;

    // Organic heavyweight cotton drape folds
    const foldEnv = (1 - Math.pow(v, 1.4)) * 0.85 + 0.15;
    const folds = (
      Math.sin(theta * 5 + v * 2.1) * 0.013 +
      Math.cos(theta * 8 - v * 2.8) * 0.008 +
      Math.sin(theta * 3 - v * 1.4) * 0.010
    ) * foldEnv;

    const len = Math.hypot(x, z) || 1;
    x += (x / len) * folds;
    z += (z / len) * folds;

    return { x, y, z };
  }

  function hoodieProfile(theta, v) {
    const height = 1.94;
    const baseY = -0.92;
    let y = baseY + v * height;

    // Plush boxy archival fleece volume that blossoms slightly above the ribbed waistband
    let rx = 0.74 + Math.sin(Math.pow(v, 0.78) * Math.PI * 0.88) * 0.125;
    let rz = 0.315 + Math.sin(Math.pow(v, 0.82) * Math.PI * 0.9) * 0.085;
    let exp = 2.65;

    // Slight cinch right into waistband seam
    if (v < 0.12) {
      const bv = 1 - v / 0.12;
      const cinch = bv * bv * 0.075;
      rx *= (1 - cinch);
      rz *= (1 - cinch);
    }

    // Soft padded dropped shoulder slope
    if (v > 0.77) {
      const sv = (v - 0.77) / 0.23;
      const ease = sv * sv * (3 - 2 * sv);
      rx = rx * (1 - ease * 0.59);
      rz = rz * (1 - ease * 0.36);
      y += Math.sin(ease * Math.PI) * 0.055;
      exp = 2.65 - ease * 0.5;
    }

    // Chest fullness & slight back slouch
    const pt = superellipsePoint(theta, rx, rz, exp);
    let x = pt.x;
    let z = pt.z;
    const chestBulge = Math.max(0, Math.sin(theta)) * Math.exp(-Math.pow((v - 0.62) / 0.28, 2)) * 0.058;
    const backBulge = Math.max(0, -Math.sin(theta)) * Math.exp(-Math.pow((v - 0.56) / 0.30, 2)) * 0.032;
    z += chestBulge - backBulge;

    // Deeper plush French-terry folds gathered above waist
    const lowerGather = Math.exp(-Math.pow((v - 0.16) / 0.20, 2)) * 0.018;
    const generalFold = (1 - v * 0.55) * 0.012;
    const folds = (
      Math.sin(theta * 6 + v * 3.1) * (generalFold + lowerGather * 0.8) +
      Math.cos(theta * 10 - v * 4.2) * (generalFold * 0.55 + lowerGather * 0.45)
    );

    const len = Math.hypot(x, z) || 1;
    x += (x / len) * folds;
    z += (z / len) * folds;

    return { x, y, z };
  }

  // ---------- Model Builders ----------
  function createMaterialSet(palette, lighting, textures) {
    const isWire = lighting === 'wireframe';

    const fabricMat = isWire
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color('#C9B38C'),
          wireframe: true,
          transparent: true,
          opacity: 0.58
        })
      : new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(palette.fabric),
          roughness: 0.89,
          metalness: 0.02,
          bumpMap: textures.jerseyBump,
          bumpScale: 0.012,
          sheen: 0.42,
          sheenRoughness: 0.72,
          sheenColor: new THREE.Color(palette.sheen),
          side: THREE.DoubleSide
        });

    const fleeceMat = isWire
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color('#C9B38C'),
          wireframe: true,
          transparent: true,
          opacity: 0.56
        })
      : new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(palette.fabric),
          roughness: 0.94,
          metalness: 0.01,
          bumpMap: textures.fleeceBump,
          bumpScale: 0.018,
          sheen: 0.58,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color(palette.sheen),
          side: THREE.DoubleSide
        });

    const ribMat = isWire
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color('#EAE3D6'),
          wireframe: true,
          transparent: true,
          opacity: 0.72
        })
      : new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(palette.rib),
          roughness: 0.92,
          metalness: 0.02,
          bumpMap: textures.ribBump,
          bumpScale: 0.026,
          sheen: 0.35,
          sheenRoughness: 0.78,
          sheenColor: new THREE.Color(palette.sheen),
          side: THREE.DoubleSide
        });

    const innerMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isWire ? '#141413' : palette.inner),
      roughness: 0.95,
      metalness: 0.0,
      transparent: isWire,
      opacity: isWire ? 0.45 : 1,
      side: THREE.DoubleSide
    });

    const seamMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isWire ? '#E6DFD5' : palette.stitch),
      roughness: 0.85,
      metalness: 0.05,
      transparent: isWire,
      opacity: isWire ? 0.8 : 0.85
    });

    const metalMat = isWire
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color('#C9B38C'),
          wireframe: true,
          transparent: true,
          opacity: 0.75
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(palette.metal),
          roughness: 0.32,
          metalness: 0.82,
          bumpMap: textures.metalBump,
          bumpScale: 0.008
        });

    const accentMetalMat = isWire
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color('#FAF8F5'),
          wireframe: true,
          transparent: true,
          opacity: 0.85
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(palette.metalAccent),
          roughness: 0.24,
          metalness: 0.90,
          bumpMap: textures.metalBump,
          bumpScale: 0.006
        });

    return { fabricMat, fleeceMat, ribMat, innerMat, seamMat, metalMat, accentMetalMat };
  }

  function buildOversizedTee(palette, lighting, textures) {
    const group = new THREE.Group();
    const mats = createMaterialSet(palette, lighting, textures);
    const isWire = lighting === 'wireframe';

    // Torso
    const torsoGeo = buildLoftedShell({ radialSegs: 76, heightSegs: 44, profileFn: teeProfile });
    const torso = new THREE.Mesh(torsoGeo, mats.fabricMat);
    torso.castShadow = true;
    torso.receiveShadow = true;
    group.add(torso);

    // Subtle dark ghost core in wireframe mode so silhouette stays ultra clean
    if (isWire) {
      const coreMat = new THREE.MeshBasicMaterial({ color: '#0F0F0E', transparent: true, opacity: 0.72 });
      const core = new THREE.Mesh(torsoGeo, coreMat);
      core.scale.set(0.985, 0.985, 0.985);
      group.add(core);
    }

    // Bottom hem thickness ring
    const hemCurvePts = [];
    for (let i = 0; i < 64; i++) {
      const theta = (i / 64) * Math.PI * 2;
      const p = teeProfile(theta, 0.0);
      hemCurvePts.push(new THREE.Vector3(p.x, p.y, p.z));
    }
    const hemCurve = new THREE.CatmullRomCurve3(hemCurvePts, true);
    const hemBand = new THREE.Mesh(new THREE.TubeGeometry(hemCurve, 72, 0.014, 10, true), mats.ribMat);
    group.add(hemBand);

    // Double-needle stitched hem line accent
    const stitchPts = [];
    for (let i = 0; i < 64; i++) {
      const theta = (i / 64) * Math.PI * 2;
      const p = teeProfile(theta, 0.045);
      stitchPts.push(new THREE.Vector3(p.x * 1.005, p.y, p.z * 1.005));
    }
    const stitchLine = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stitchPts, true), 64, 0.004, 6, true),
      mats.seamMat
    );
    group.add(stitchLine);

    // Mock-neck ribbed crew collar hugging neck opening
    const collarPts = [];
    for (let i = 0; i < 56; i++) {
      const theta = (i / 56) * Math.PI * 2;
      const p = teeProfile(theta, 0.995);
      collarPts.push(new THREE.Vector3(p.x * 0.99, p.y + 0.018, p.z * 0.99));
    }
    const collarCurve = new THREE.CatmullRomCurve3(collarPts, true);
    const collar = new THREE.Mesh(new THREE.TubeGeometry(collarCurve, 64, 0.048, 16, true), mats.ribMat);
    group.add(collar);

    // Dark recessed inside neck depth cap so top-down angles feel solid
    const neckCapPts = [];
    for (let i = 0; i < 36; i++) {
      const theta = (i / 36) * Math.PI * 2;
      const p = teeProfile(theta, 0.96);
      neckCapPts.push(new THREE.Vector3(p.x * 0.94, p.y - 0.16, p.z * 0.92));
    }
    const neckInsideShape = new THREE.Shape();
    neckCapPts.forEach((p, idx) => {
      if (idx === 0) neckInsideShape.moveTo(p.x, p.z);
      else neckInsideShape.lineTo(p.x, p.z);
    });
    neckInsideShape.closePath();
    const neckDepth = new THREE.Mesh(new THREE.ShapeGeometry(neckInsideShape), mats.innerMat);
    neckDepth.rotation.x = Math.PI / 2;
    neckDepth.position.y = 0.72;
    group.add(neckDepth);

    // Subtle woven inner back-neck SHYAM label
    if (!isWire) {
      const labelTex = makeBrandPrintTexture({ width: 256, height: 128, style: 'neck-tag' });
      const labelMat = new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.78, side: THREE.DoubleSide });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.085), labelMat);
      label.position.set(0, 0.87, -0.175);
      label.rotation.x = -0.15;
      group.add(label);
    }

    // Dropped-shoulder boxy sleeves (Left & Right) with seamless shoulder bridges
    [-1, 1].forEach(side => {
      // Sculpted shoulder bridge gusset closing any armhole slit from all angles
      const gusset = new THREE.Mesh(new THREE.SphereGeometry(0.285, 28, 22), mats.fabricMat);
      gusset.position.set(side * 0.54, 0.58, 0.0);
      gusset.scale.set(1.18, 0.96, 1.02);
      gusset.castShadow = true;
      group.add(gusset);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.42, 0.60, -0.005),
        new THREE.Vector3(side * 0.68, 0.54, 0.008),
        new THREE.Vector3(side * 0.96, 0.32, 0.02),
        new THREE.Vector3(side * 1.19, 0.06, 0.025)
      ]);
      const sleeveGeo = buildTubeSleeve(curve, 36, 24, (t) => ({
        rx: 0.258 + t * 0.032,
        rz: 0.242 + t * 0.028
      }), 0.011);
      const sleeve = new THREE.Mesh(sleeveGeo, mats.fabricMat);
      sleeve.castShadow = true;
      group.add(sleeve);

      // Sleeve cuff hem band
      const end = curve.getPointAt(0.995);
      const tangent = curve.getTangentAt(0.995).normalize();
      const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.276, 0.014, 10, 36), mats.ribMat);
      cuffRing.position.copy(end);
      cuffRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
      cuffRing.scale.set(1.04, 0.94, 1);
      group.add(cuffRing);

      // Shoulder seam trim
      const seamPts = [];
      for (let k = 0; k <= 12; k++) {
        const t = 0.22 + (k / 12) * 0.78;
        const p = curve.getPointAt(t);
        seamPts.push(new THREE.Vector3(p.x, p.y + 0.245, p.z));
      }
      const shoulderSeam = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 16, 0.0045, 6, false),
        mats.seamMat
      );
      group.add(shoulderSeam);
    });

    // Subtle Center Back Vertical Seam
    const backSeamPts = [];
    for (let j = 0; j <= 16; j++) {
      const v = 0.02 + (j / 16) * 0.92;
      const p = teeProfile(Math.PI * 1.5, v);
      backSeamPts.push(new THREE.Vector3(p.x, p.y, p.z - 0.006));
    }
    group.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(backSeamPts), 20, 0.004, 6, false),
      mats.seamMat
    ));

    // Printed Curved Brand Marks (Front Chest + Editorial Back)
    if (!isWire) {
      const frontTex = makeBrandPrintTexture({
        fg: palette.print,
        sub: palette.printSub,
        title: 'SHYAM',
        subtitle: 'WEAR YOUR IDENTITY',
        meta: '280 GSM · DROP 04',
        style: 'front-tee'
      });
      const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        transparent: true,
        roughness: 0.72,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        depthWrite: false
      });
      const frontDecalGeo = buildCurvedDecal({
        uMin: Math.PI * 0.24,
        uMax: Math.PI * 0.76,
        vMin: 0.42,
        vMax: 0.79,
        offset: 0.008,
        profileFn: teeProfile
      });
      // Flip UVs horizontally so text reads left-to-right on front (+Z)
      const fuv = frontDecalGeo.attributes.uv;
      for (let i = 0; i < fuv.count; i++) fuv.setX(i, 1 - fuv.getX(i));
      group.add(new THREE.Mesh(frontDecalGeo, frontMat));

      const backTex = makeBrandPrintTexture({
        fg: palette.print,
        sub: palette.printSub,
        title: 'SHYAM',
        subtitle: 'WEAR YOUR IDENTITY',
        meta: 'COLLECTION 04 · 2026–27',
        style: 'back-editorial'
      });
      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        transparent: true,
        roughness: 0.75,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        depthWrite: false
      });
      const backDecalGeo = buildCurvedDecal({
        uMin: Math.PI * 1.18,
        uMax: Math.PI * 1.82,
        vMin: 0.28,
        vMax: 0.80,
        offset: 0.008,
        profileFn: teeProfile
      });
      // Back reads left-to-right when viewed from -Z
      const buv = backDecalGeo.attributes.uv;
      for (let i = 0; i < buv.count; i++) buv.setX(i, 1 - buv.getX(i));
      group.add(new THREE.Mesh(backDecalGeo, backMat));
    }

    group.position.y = 0.05;
    return group;
  }

  function buildArchivalHoodie(palette, lighting, textures) {
    const group = new THREE.Group();
    const mats = createMaterialSet(palette, lighting, textures);
    const isWire = lighting === 'wireframe';

    // Heavyweight Fleece Torso
    const torsoGeo = buildLoftedShell({ radialSegs: 76, heightSegs: 44, profileFn: hoodieProfile });
    const torso = new THREE.Mesh(torsoGeo, mats.fleeceMat);
    torso.castShadow = true;
    group.add(torso);

    if (isWire) {
      const coreMat = new THREE.MeshBasicMaterial({ color: '#0F0F0E', transparent: true, opacity: 0.72 });
      const core = new THREE.Mesh(torsoGeo, coreMat);
      core.scale.set(0.985, 0.985, 0.985);
      group.add(core);
    }

    // Thick Ribbed Waistband Hem
    const hemGeo = buildLoftedShell({
      radialSegs: 68,
      heightSegs: 12,
      profileFn: (theta, v) => {
        const y = -1.12 + v * 0.22;
        const flare = 0.98 + v * 0.04;
        const pt = superellipsePoint(theta, 0.69 * flare, 0.305 * flare, 2.55);
        return { x: pt.x, y, z: pt.z };
      }
    });
    group.add(new THREE.Mesh(hemGeo, mats.ribMat));

    // Sculpted Double-Layer Archival Hood
    const hoodGeo = buildLoftedShell({
      radialSegs: 52,
      heightSegs: 28,
      profileFn: (theta, v) => {
        // v = 0 rests seamlessly on shoulders/neck, v = 1 rises to softly slouched hood crown
        const y = 0.80 + v * 0.62 - Math.pow(v, 2.2) * 0.07;
        const arch = Math.sin(v * Math.PI * 0.88);
        const rx = 0.34 + arch * 0.14 - Math.pow(v, 3.0) * 0.15;
        const rz = 0.28 + arch * 0.16 - Math.pow(v, 2.8) * 0.11;
        const pt = superellipsePoint(theta, rx, rz, 2.1);

        // Shift backward naturally so front opens to frame the neck & chest
        let zShift = -0.06 - v * 0.23;
        let x = pt.x;
        let z = pt.z + zShift;

        // Open front notch slightly lower and flatter
        if (Math.sin(theta) > 0.35 && v < 0.72) {
          const openAmt = (Math.sin(theta) - 0.35) * (1 - v / 0.72);
          z -= openAmt * 0.06;
        }
        // Soft natural fleece hood fold waves
        const wave = Math.sin(theta * 3 + v * 4.2) * 0.014;
        return { x: x + (x / (Math.hypot(x, z) || 1)) * wave, y, z: z + wave * 0.5 };
      }
    });
    const hood = new THREE.Mesh(hoodGeo, mats.fleeceMat);
    group.add(hood);

    // Rolled front hood collar rim
    const collarRimPts = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const ang = -Math.PI * 0.16 + t * Math.PI * 1.32;
      const cx = Math.cos(ang) * 0.33;
      const cy = 0.90 + Math.sin(ang) * 0.40;
      const cz = 0.14 - Math.sin(ang) * 0.14;
      collarRimPts.push(new THREE.Vector3(cx, cy, cz));
    }
    const hoodRim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(collarRimPts), 36, 0.055, 12, false),
      mats.fleeceMat
    );
    group.add(hoodRim);

    // Inner neck shadow disc
    const innerDisc = new THREE.Mesh(new THREE.CircleGeometry(0.26, 28), mats.innerMat);
    innerDisc.position.set(0, 0.87, -0.04);
    innerDisc.rotation.x = -Math.PI / 2.2;
    group.add(innerDisc);

    // Braided Drawcords with Metallic Eyelets & Aglets (sampled directly on outer chest surface)
    [-1, 1].forEach(side => {
      const thTop = Math.PI * 0.5 - side * 0.24;
      const pTop = hoodieProfile(thTop, 0.87);
      const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.008, 8, 18), mats.accentMetalMat);
      eyelet.position.set(pTop.x, pTop.y + 0.04, pTop.z + 0.075);
      eyelet.rotation.x = 0.25;
      eyelet.rotation.y = side * -0.18;
      group.add(eyelet);

      const cordLen = side === -1 ? 0.56 : 0.49;
      const pMid1 = hoodieProfile(thTop, 0.72);
      const pMid2 = hoodieProfile(thTop, 0.58);
      const cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(pTop.x, pTop.y + 0.04, pTop.z + 0.088),
        new THREE.Vector3(pMid1.x + side * 0.014, pMid1.y + 0.02, pMid1.z + 0.055),
        new THREE.Vector3(pMid2.x + side * 0.004, pMid2.y, pMid2.z + 0.052),
        new THREE.Vector3(pMid2.x + side * 0.016, (pTop.y + 0.04) - cordLen, Math.max(pMid2.z, pMid1.z) + 0.058)
      ]);
      const cordMat = isWire ? mats.seamMat : new THREE.MeshStandardMaterial({
        color: new THREE.Color(palette.print),
        roughness: 0.86,
        metalness: 0.02
      });
      group.add(new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 28, 0.014, 10, false), cordMat));

      const agletTip = cordCurve.getPointAt(1.0);
      const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.068, 14), mats.accentMetalMat);
      aglet.position.set(agletTip.x, agletTip.y - 0.026, agletTip.z);
      group.add(aglet);
    });

    // Sculpted Kangaroo Front Pocket (clean outward radial offset, zero z-fighting)
    const pocketProfile = (theta, v) => {
      const p = hoodieProfile(theta, v);
      const topFactor = (v - 0.09) / 0.25;
      return {
        x: p.x * (1 - topFactor * 0.22),
        y: p.y,
        z: p.z
      };
    };
    const pocketGeo = buildCurvedDecal({
      uMin: Math.PI * 0.26,
      uMax: Math.PI * 0.74,
      vMin: 0.09,
      vMax: 0.34,
      uSegs: 26,
      vSegs: 16,
      offset: 0.056,
      profileFn: pocketProfile
    });
    const pocketMat = isWire ? mats.fleeceMat : mats.fleeceMat.clone();
    if (!isWire) {
      pocketMat.polygonOffset = true;
      pocketMat.polygonOffsetFactor = -3;
    }
    group.add(new THREE.Mesh(pocketGeo, pocketMat));

    // Pocket crisp top-stitch borders positioned cleanly proud of pocket surface
    const pBottom = [];
    const pTop = [];
    for (let i = 0; i <= 20; i++) {
      const th = Math.PI * 0.26 + (i / 20) * Math.PI * 0.48;
      const pb = pocketProfile(th, 0.09);
      const pt = pocketProfile(th, 0.34);
      const lb = Math.hypot(pb.x, pb.z) || 1;
      const lt = Math.hypot(pt.x, pt.z) || 1;
      pBottom.push(new THREE.Vector3(pb.x + (pb.x / lb) * 0.061, pb.y, pb.z + (pb.z / lb) * 0.061));
      pTop.push(new THREE.Vector3(pt.x + (pt.x / lt) * 0.061, pt.y, pt.z + (pt.z / lt) * 0.061));
    }
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pBottom), 22, 0.0055, 6, false), mats.seamMat));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pTop), 22, 0.0055, 6, false), mats.seamMat));

    // Angled side hand-entry trims closing cleanly back to torso
    [-1, 1].forEach(side => {
      const entryPts = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        const v = 0.09 + t * 0.25;
        const th = side === 1 ? Math.PI * 0.26 : Math.PI * 0.74;
        const p = pocketProfile(th, v);
        const l = Math.hypot(p.x, p.z) || 1;
        entryPts.push(new THREE.Vector3(p.x + (p.x / l) * 0.060, p.y, p.z + (p.z / l) * 0.060));
      }
      group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(entryPts), 14, 0.012, 8, false), mats.seamMat));
    });

    // Long Plush Dropped Sleeves + Seamless Shoulder Gussets + Thick Ribbed Wrist Cuffs
    [-1, 1].forEach(side => {
      const gusset = new THREE.Mesh(new THREE.SphereGeometry(0.305, 28, 22), mats.fleeceMat);
      gusset.position.set(side * 0.56, 0.57, 0.01);
      gusset.scale.set(1.20, 1.00, 1.05);
      gusset.castShadow = true;
      group.add(gusset);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.44, 0.60, -0.005),
        new THREE.Vector3(side * 0.76, 0.46, 0.02),
        new THREE.Vector3(side * 0.96, 0.04, 0.05),
        new THREE.Vector3(side * 1.00, -0.44, 0.09),
        new THREE.Vector3(side * 0.96, -0.78, 0.12)
      ]);
      const sleeveGeo = buildTubeSleeve(curve, 36, 32, (t) => {
        // Gentle blouson stack near wrist cuff
        const stack = Math.sin(t * Math.PI * 1.1) * 0.028 + (t > 0.75 ? Math.sin(((t - 0.75) / 0.25) * Math.PI) * 0.032 : 0);
        const taper = 1 - t * 0.34;
        return {
          rx: 0.268 * taper + stack,
          rz: 0.248 * taper + stack
        };
      }, 0.016);
      group.add(new THREE.Mesh(sleeveGeo, mats.fleeceMat));

      // Thick ribbed cuff
      const cuffPos = curve.getPointAt(0.99);
      const tangent = curve.getTangentAt(0.99).normalize();
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.132, 0.18, 32, 1, false), mats.ribMat);
      cuff.position.copy(cuffPos).addScaledVector(tangent, 0.075);
      cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), tangent);
      group.add(cuff);
    });

    // Chest & Back Branding
    if (!isWire) {
      const frontTex = makeBrandPrintTexture({
        fg: palette.print,
        sub: palette.printSub,
        title: 'SHYAM',
        style: 'front-hoodie'
      });
      const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        transparent: true,
        roughness: 0.76,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        depthWrite: false
      });
      const frontDecalGeo = buildCurvedDecal({
        uMin: Math.PI * 0.30,
        uMax: Math.PI * 0.70,
        vMin: 0.48,
        vMax: 0.74,
        offset: 0.009,
        profileFn: hoodieProfile
      });
      const fuv = frontDecalGeo.attributes.uv;
      for (let i = 0; i < fuv.count; i++) fuv.setX(i, 1 - fuv.getX(i));
      group.add(new THREE.Mesh(frontDecalGeo, frontMat));

      const backTex = makeBrandPrintTexture({
        fg: palette.print,
        sub: palette.printSub,
        title: 'SHYAM',
        subtitle: 'ARCHIVAL EDITION',
        meta: '460 GSM · HEAVYWEIGHT FLEECE',
        style: 'back-editorial'
      });
      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        transparent: true,
        roughness: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        depthWrite: false
      });
      const backDecalGeo = buildCurvedDecal({
        uMin: Math.PI * 1.20,
        uMax: Math.PI * 1.80,
        vMin: 0.25,
        vMax: 0.72,
        offset: 0.009,
        profileFn: hoodieProfile
      });
      const buv = backDecalGeo.attributes.uv;
      for (let i = 0; i < buv.count; i++) buv.setX(i, 1 - buv.getX(i));
      group.add(new THREE.Mesh(backDecalGeo, backMat));
    }

    group.position.y = 0.02;
    return group;
  }

  function buildBrandEmblem(palette, lighting, textures) {
    const group = new THREE.Group();
    const mats = createMaterialSet(palette, lighting, textures);
    const isWire = lighting === 'wireframe';

    // Core sculptural octagonal chamfered medallion
    const octShape = new THREE.Shape();
    const sides = 8;
    const rad = 0.88;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0) octShape.moveTo(x, y);
      else octShape.lineTo(x, y);
    }
    octShape.closePath();

    const holePath = new THREE.Path();
    holePath.absarc(0, 0, 0.70, 0, Math.PI * 2, true);
    octShape.holes.push(holePath);

    const frameGeo = new THREE.ExtrudeGeometry(octShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.035,
      bevelSegments: 5
    });
    frameGeo.center();
    group.add(new THREE.Mesh(frameGeo, mats.metalMat));

    // Recessed circular disc core
    const discGeo = new THREE.CylinderGeometry(0.715, 0.715, 0.11, 64);
    discGeo.rotateX(Math.PI / 2);
    group.add(new THREE.Mesh(discGeo, isWire ? mats.metalMat : new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.metalDark),
      roughness: 0.42,
      metalness: 0.72,
      bumpMap: textures.metalBump,
      bumpScale: 0.008
    })));

    // Precision outer stepped accent rim ring
    const accentRing = new THREE.Mesh(new THREE.TorusGeometry(0.715, 0.018, 16, 80), mats.accentMetalMat);
    accentRing.position.z = 0.072;
    group.add(accentRing);
    const accentRingBack = accentRing.clone();
    accentRingBack.position.z = -0.072;
    group.add(accentRingBack);

    // Sculptural beveled geometric "S" monogram ribbon (front + mirrored back feel)
    const sCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.24, 0.31, 0),
      new THREE.Vector3(0.02, 0.39, 0),
      new THREE.Vector3(-0.22, 0.25, 0),
      new THREE.Vector3(-0.18, 0.06, 0),
      new THREE.Vector3(0.18, -0.06, 0),
      new THREE.Vector3(0.22, -0.25, 0),
      new THREE.Vector3(-0.02, -0.39, 0),
      new THREE.Vector3(-0.24, -0.31, 0)
    ]);
    const monoGeo = new THREE.TubeGeometry(sCurve, 64, 0.072, 20, false);
    const monoFront = new THREE.Mesh(monoGeo, mats.accentMetalMat);
    monoFront.position.z = 0.095;
    group.add(monoFront);

    // Subtle rounded end-caps / sculptural serif finials on the S monogram
    const capGeo = new THREE.SphereGeometry(0.078, 18, 14);
    const topCap = new THREE.Mesh(capGeo, mats.accentMetalMat);
    topCap.position.set(0.24, 0.31, 0.095);
    group.add(topCap);
    const botCap = new THREE.Mesh(capGeo, mats.accentMetalMat);
    botCap.position.set(-0.24, -0.31, 0.095);
    group.add(botCap);

    // Subtle engraved circular typography ring (front)
    if (!isWire) {
      const ringTex = makeBrandPrintTexture({
        width: 512,
        height: 512,
        fg: palette.metalAccent,
        style: 'emblem-ring'
      });
      const ringFace = new THREE.Mesh(
        new THREE.PlaneGeometry(1.38, 1.38),
        new THREE.MeshStandardMaterial({
          map: ringTex,
          transparent: true,
          roughness: 0.32,
          metalness: 0.78,
          depthWrite: false
        })
      );
      ringFace.position.z = 0.064;
      group.add(ringFace);

      // Rear museum-grade "04 / IDENTITY" mark
      const backTex = makeBrandPrintTexture({
        width: 512,
        height: 512,
        fg: palette.metalAccent,
        sub: palette.print,
        style: 'emblem-back'
      });
      const backFace = new THREE.Mesh(
        new THREE.PlaneGeometry(1.18, 1.18),
        new THREE.MeshStandardMaterial({
          map: backTex,
          transparent: true,
          roughness: 0.34,
          metalness: 0.76,
          depthWrite: false
        })
      );
      backFace.position.z = -0.064;
      backFace.rotation.y = Math.PI;
      group.add(backFace);
    }

    // Wide orbital counter-rotating atelier rings framing the octagon without bisecting the S
    const orbitA = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.010, 14, 108), mats.accentMetalMat);
    orbitA.rotation.set(Math.PI * 0.42, Math.PI * 0.08, Math.PI * 0.06);
    orbitA.userData.spinRole = 'orbitA';
    group.add(orbitA);

    const orbitBMat = isWire ? mats.accentMetalMat : new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.printSub),
      roughness: 0.30,
      metalness: 0.84,
      transparent: true,
      opacity: 0.72
    });
    const orbitB = new THREE.Mesh(new THREE.TorusGeometry(1.31, 0.007, 12, 108), orbitBMat);
    orbitB.rotation.set(-Math.PI * 0.39, Math.PI * 0.14, -Math.PI * 0.05);
    orbitB.userData.spinRole = 'orbitB';
    group.add(orbitB);

    // 4 tiny cardinal diamond rivets on the octagonal bezel
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), mats.accentMetalMat);
      stud.position.set(Math.cos(a) * 0.80, Math.sin(a) * 0.80, 0.11);
      group.add(stud);
      const studBack = stud.clone();
      studBack.position.z = -0.11;
      group.add(studBack);
    }

    group.position.y = 0.05;
    return group;
  }

  // ---------- Lighting Setup ----------
  function applyLightingRig(rig, style) {
    if (style === 'studio') {
      rig.hemi.color.set('#FFFDF9');
      rig.hemi.groundColor.set('#26231F');
      rig.hemi.intensity = 1.15;

      rig.key.color.set('#FFF8EC');
      rig.key.intensity = 2.65;
      rig.key.position.set(3.2, 4.4, 4.5);

      rig.fill.color.set('#DCE4EE');
      rig.fill.intensity = 1.05;
      rig.fill.position.set(-4.0, 1.5, 3.0);

      rig.rim.color.set('#F5E6CC');
      rig.rim.intensity = 1.6;
      rig.rim.position.set(0.2, 3.0, -4.4);

      rig.floorMat.opacity = 0.62;
    } else if (style === 'dramatic') {
      rig.hemi.color.set('#C9BFA9');
      rig.hemi.groundColor.set('#080807');
      rig.hemi.intensity = 0.28;

      rig.key.color.set('#FFDDA8');
      rig.key.intensity = 3.85;
      rig.key.position.set(4.5, 3.0, 1.8);

      rig.fill.color.set('#64748B');
      rig.fill.intensity = 0.22;
      rig.fill.position.set(-3.5, 0.6, 2.0);

      rig.rim.color.set('#FFE9C2');
      rig.rim.intensity = 3.4;
      rig.rim.position.set(-2.4, 2.6, -4.0);

      rig.floorMat.opacity = 0.85;
    } else {
      // wireframe
      rig.hemi.color.set('#FFFFFF');
      rig.hemi.groundColor.set('#0F0F0E');
      rig.hemi.intensity = 0.85;
      rig.key.intensity = 1.2;
      rig.fill.intensity = 0.6;
      rig.rim.intensity = 1.4;
      rig.floorMat.opacity = 0.35;
    }
  }

  // ---------- Disposer ----------
  function disposeObjectTree(obj) {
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

  // ---------- Controller Mounting ----------
  function syncControlUI(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-3d-model]').forEach(btn => {
      const active = btn.dataset['3dModel'] === state.model;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    });
    rootEl.querySelectorAll('[data-3d-color]').forEach(btn => {
      const active = btn.dataset['3dColor'] === state.color;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    });
    rootEl.querySelectorAll('[data-3d-light]').forEach(btn => {
      const active = btn.dataset['3dLight'] === state.lighting;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    });
    const meta = MODEL_META[state.model];
    const specEl = rootEl.querySelector('#hero-3d-spec');
    const detailEl = rootEl.querySelector('#hero-3d-detail');
    const colorNameEl = rootEl.querySelector('#hero-3d-color-name');
    if (specEl && meta) specEl.textContent = meta.spec;
    if (detailEl && meta) detailEl.textContent = meta.detail;
    if (colorNameEl && PALETTES[state.color]) colorNameEl.textContent = PALETTES[state.color].label;
  }

  function mount() {
    unmount();
    const rootEl = document.getElementById('hero-3d-showcase');
    const stageEl = document.getElementById('hero-3d-stage');
    if (!rootEl || !stageEl) return;

    syncControlUI(rootEl);

    const statusHint = rootEl.querySelector('#hero-3d-hint');
    const loaderEl = rootEl.querySelector('#hero-3d-loader');
    const fallbackEl = rootEl.querySelector('#hero-3d-fallback');

    let disposed = false;
    let rafId = null;
    let resizeObserver = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let pivot = null;
    let currentMesh = null;
    let rig = null;
    let sharedTextures = null;

    // Spin & touch state
    let rotY = 0.28;
    let rotX = 0.06;
    let targetRotY = 0.28;
    let targetRotX = 0.06;
    let velY = 0;
    let isDragging = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let touchAxis = null; // 'h' | 'v' | null
    let lastInteractTime = performance.now() - 4000;
    let modelSwapAnim = 1;

    function rebuildModel(animate = true) {
      if (!scene || !pivot || !sharedTextures) return;
      if (currentMesh) {
        pivot.remove(currentMesh);
        disposeObjectTree(currentMesh);
        currentMesh = null;
      }
      const palette = PALETTES[state.color] || PALETTES.black;
      if (state.model === 'tee') currentMesh = buildOversizedTee(palette, state.lighting, sharedTextures);
      else if (state.model === 'hoodie') currentMesh = buildArchivalHoodie(palette, state.lighting, sharedTextures);
      else currentMesh = buildBrandEmblem(palette, state.lighting, sharedTextures);

      pivot.add(currentMesh);
      applyLightingRig(rig, state.lighting);
      if (animate) modelSwapAnim = 0;
      syncControlUI(rootEl);
    }

    function onClick(e) {
      const mBtn = e.target.closest('[data-3d-model]');
      if (mBtn) {
        const next = mBtn.dataset['3dModel'];
        if (next && next !== state.model) {
          state.model = next;
          // Give a subtle luxury reveal turn when switching garments
          targetRotY += 0.25;
          lastInteractTime = performance.now();
          rebuildModel(true);
        }
        return;
      }
      const cBtn = e.target.closest('[data-3d-color]');
      if (cBtn) {
        const next = cBtn.dataset['3dColor'];
        if (next && next !== state.color) {
          state.color = next;
          rebuildModel(false);
        }
        return;
      }
      const lBtn = e.target.closest('[data-3d-light]');
      if (lBtn) {
        const next = lBtn.dataset['3dLight'];
        if (next && next !== state.lighting) {
          state.lighting = next;
          rebuildModel(false);
        }
        return;
      }
      const rBtn = e.target.closest('#hero-3d-reset');
      if (rBtn) {
        targetRotY = 0.28;
        targetRotX = 0.06;
        velY = 0;
        lastInteractTime = performance.now();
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
        const totalX = Math.abs(e.clientX - startX);
        const totalY = Math.abs(e.clientY - startY);
        if (totalX + totalY < 6) return;
        if (totalX > totalY * 1.15) {
          touchAxis = 'h';
          isDragging = true;
          stageEl.classList.add('is-dragging');
        } else {
          // Let vertical scroll proceed smoothly on phones!
          touchAxis = 'v';
          pointerId = null;
          return;
        }
      }

      if (!isDragging) return;
      if (e.pointerType !== 'mouse') {
        // Horizontal drag rotates smoothly while allowing vertical page scroll
        targetRotY += dx * 0.011;
        velY = dx * 0.008;
      } else {
        targetRotY += dx * 0.0095;
        targetRotX = Math.max(-0.42, Math.min(0.48, targetRotX + dy * 0.006));
        velY = dx * 0.007;
      }
      lastInteractTime = performance.now();
      if (!state.hasInteracted) {
        state.hasInteracted = true;
        if (statusHint) statusHint.classList.add('is-hidden');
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

    rootEl.addEventListener('click', onClick);
    stageEl.addEventListener('pointerdown', onPointerDown, { passive: true });
    stageEl.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    const cleanup = () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      rootEl.removeEventListener('click', onClick);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (currentMesh) disposeObjectTree(currentMesh);
      if (sharedTextures) {
        Object.values(sharedTextures).forEach(t => { if (t && t.dispose) t.dispose(); });
      }
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode === stageEl) {
          stageEl.removeChild(renderer.domElement);
        }
      }
    };

    activeInstance = { cleanup };

    loadThree()
      .then(() => {
        if (disposed) return;

        // Check WebGL availability gracefully
        const testCanvas = document.createElement('canvas');
        const hasGL = !!(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'));
        if (!hasGL) throw new Error('WebGL unsupported');

        const w = Math.max(stageEl.clientWidth, 280);
        const h = Math.max(stageEl.clientHeight, 320);

        scene = new THREE.Scene();

        camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
        camera.position.set(0, 0.12, w < 420 ? 5.65 : 5.05);

        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance'
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        stageEl.appendChild(renderer.domElement);

        renderer.domElement.addEventListener('webglcontextlost', (evt) => {
          evt.preventDefault();
          if (fallbackEl) fallbackEl.classList.remove('hidden');
        });

        // Textures
        sharedTextures = {
          jerseyBump: makeFabricTextures(false, false),
          fleeceBump: makeFabricTextures(false, true),
          ribBump: makeFabricTextures(true, false),
          metalBump: makeBrushedMetalBump(),
          shadowTex: makeShadowDiscTexture()
        };

        // Lights
        const hemi = new THREE.HemisphereLight('#FFFDF9', '#22201C', 1.15);
        const key = new THREE.DirectionalLight('#FFF8EC', 2.65);
        const fill = new THREE.DirectionalLight('#DCE4EE', 1.05);
        const rim = new THREE.DirectionalLight('#F5E6CC', 1.6);
        scene.add(hemi, key, fill, rim);

        // Soft floating ground contact shadow
        const floorMat = new THREE.MeshBasicMaterial({
          map: sharedTextures.shadowTex,
          transparent: true,
          opacity: 0.62,
          depthWrite: false
        });
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.85), floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, -1.32, 0);
        scene.add(floor);

        rig = { hemi, key, fill, rim, floorMat };

        pivot = new THREE.Group();
        scene.add(pivot);

        rebuildModel(false);
        if (loaderEl) loaderEl.classList.add('is-ready');

        const updateSize = () => {
          if (disposed || !renderer || !camera) return;
          const nw = Math.max(stageEl.clientWidth, 240);
          const nh = Math.max(stageEl.clientHeight, 260);
          camera.aspect = nw / nh;
          camera.position.z = nw < 420 ? 5.65 : 5.05;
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

          // Subtle idle auto-rotation after 2.2s pause (skipped if reduced motion)
          if (!isDragging && !prefersReduced) {
            if (Math.abs(velY) > 0.0002) {
              targetRotY += velY;
              velY *= Math.pow(0.06, dt);
            } else if (now - lastInteractTime > 2200) {
              targetRotY += dt * 0.28;
            }
          }

          // Smooth damping
          const lerpAmt = 1 - Math.pow(0.001, dt);
          rotY += (targetRotY - rotY) * lerpAmt;
          rotX += (targetRotX - rotX) * lerpAmt;
          pivot.rotation.y = rotY;
          pivot.rotation.x = rotX;

          // Gentle floating levitation breathing
          if (!prefersReduced) {
            pivot.position.y = Math.sin(now * 0.0014) * 0.045;
          }

          // Smooth scale-in on model switch
          if (modelSwapAnim < 1) {
            modelSwapAnim = Math.min(1, modelSwapAnim + dt * 3.8);
            const easeOut = 1 - Math.pow(1 - modelSwapAnim, 3);
            const s = 0.88 + easeOut * 0.12;
            pivot.scale.set(s, s, s);
          }

          // Graceful diagonal precession for emblem orbital rings (keeps S unobstructed)
          if (currentMesh && state.model === 'emblem' && !prefersReduced) {
            const t = now * 0.001;
            currentMesh.traverse(child => {
              if (child.userData.spinRole === 'orbitA') {
                child.rotation.x = Math.PI * 0.42 + Math.sin(t * 0.65) * 0.08;
                child.rotation.y = Math.PI * 0.08 + Math.cos(t * 0.48) * 0.14;
                child.rotation.z = Math.PI * 0.06 + t * 0.18;
              } else if (child.userData.spinRole === 'orbitB') {
                child.rotation.x = -Math.PI * 0.39 + Math.cos(t * 0.52) * 0.09;
                child.rotation.y = Math.PI * 0.14 + Math.sin(t * 0.42) * 0.16;
                child.rotation.z = -Math.PI * 0.05 - t * 0.14;
              }
            });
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

  // ---------- Smooth 3D Tilt Hover Effect for Product Cards ----------
  function initProductCardTilt() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    document.querySelectorAll('.product-card').forEach(card => {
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
        const maxDeg = 6.5;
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

  window.ShyamShowcase3D = {
    mount,
    unmount,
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
