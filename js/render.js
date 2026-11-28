/* render.js - canvas drawing: painted ground and sprite caches, animated water, characters, atmosphere and lighting */
(function () {
  'use strict';
  var U = OW.U, TERRAIN = OW.TERRAIN, FEAT = OW.FEAT;
  var WATER = TERRAIN.WATER;
  var TILE = 32;
  var DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  var SHADOW = 'rgba(16,28,14,0.22)';
  var SKIN = '#f0c89a';
  var HAIRS = ['#3a2a1f', '#6a4628', '#1f1f24', '#8c5b2e'];
  var SPRITE_N = { tree: 3, pine: 2, bush: 2, stone: 3, house: 2 };

  // per terrain [shade, base, light], indexed by TERRAIN value
  var PAL = [
    ['#2a6490', '#3a7cad', '#5f9fcb'],
    ['#d0bb7f', '#e4d19a', '#f3e6bd'],
    ['#5b9440', '#73ad53', '#90c86c'],
    ['#2f5c2b', '#43773c', '#5b944f'],
    ['#66655f', '#84837d', '#a7a59d']
  ];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function fract(v) { return v - Math.floor(v); }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // tile size adapts to the screen: phones show about 10 tiles across the short side
  function tileSize(W, H, L) {
    if (L.compact) return clamp(Math.round(Math.min(W, H) / 10), 36, 72);
    if (L.touch) return clamp(Math.round(H / 20), 32, 60);
    return clamp(Math.round(H / 26), 32, 52);
  }

  var cv = document.getElementById('view');
  var ctx = cv.getContext('2d');
  var lcv = document.createElement('canvas');
  var lctx = lcv.getContext('2d');
  var vcv = document.createElement('canvas');
  var VW = 0, VH = 0, dpr = 1;
  var TILE_BUILT = 0, DPR_BUILT = 0;
  var cam = { x: 0, y: 0 };
  var time = 0;
  var tex = [], spr = {};
  var puffs = [], puffT = 0;

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function sx(tx) { return Math.round((tx - cam.x) * TILE + VW / 2); }
  function sy(ty) { return Math.round((ty - cam.y) * TILE + VH / 2); }

  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function ell(g, x, y, rx, ry, col) {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }

  function poly(g, pts, col) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    g.fill();
  }

  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function shadow(x, y, rx, ry) { ell(ctx, x, y, rx, ry, SHADOW); }

  /* ---------- painted caches (rebuilt only when tile size or dpr changes) ---------- */

  function paintGround(kind, v) {
    var T = TILE, n = Math.ceil(T * dpr);
    var c = makeCanvas(n, n), g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var p = PAL[kind], r = U.rng(911 + kind * 137 + v * 29);
    var i, x, y;
    g.fillStyle = p[1];
    g.fillRect(0, 0, T, T);

    // tonal blotches, repeated across edges so neighbouring tiles join without seams
    for (i = 0; i < 7; i++) {
      x = r() * T; y = r() * T;
      var br = T * (0.2 + r() * 0.2), col = r() < 0.5 ? p[0] : p[2];
      var xs = [x], ys = [y];
      if (x - br < 0) xs.push(x + T); else if (x + br > T) xs.push(x - T);
      if (y - br < 0) ys.push(y + T); else if (y + br > T) ys.push(y - T);
      for (var a = 0; a < xs.length; a++) {
        for (var b = 0; b < ys.length; b++) {
          var bg = g.createRadialGradient(xs[a], ys[b], 0, xs[a], ys[b], br);
          bg.addColorStop(0, rgba(col, 0.18));
          bg.addColorStop(1, rgba(col, 0));
          g.fillStyle = bg;
          g.fillRect(0, 0, T, T);
        }
      }
    }

    if (kind === WATER) {
      for (i = 0; i < 5; i++) {
        x = r() * T; y = r() * T;
        g.strokeStyle = 'rgba(190,230,255,0.28)';
        g.lineWidth = Math.max(1, T * 0.03);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + T * 0.14, y - T * 0.07, x + T * 0.28, y);
        g.stroke();
      }
    } else if (kind === TERRAIN.SAND) {
      for (i = 0; i < 10; i++) {
        x = r() * T; y = r() * T;
        ell(g, x, y, T * (0.012 + r() * 0.016), T * (0.01 + r() * 0.01), r() < 0.5 ? '#b49a5e' : '#c6ad75');
      }
      for (i = 0; i < 2; i++) {
        x = r() * T * 0.7; y = r() * T;
        g.strokeStyle = 'rgba(255,249,228,0.5)';
        g.lineWidth = Math.max(1, T * 0.025);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + T * 0.14, y - T * 0.05, x + T * 0.28, y);
        g.stroke();
      }
    } else if (kind === TERRAIN.GRASS) {
      for (i = 0; i < 22; i++) {
        x = r() * T; y = r() * T;
        var hg = T * (0.05 + r() * 0.07), lean = (r() - 0.5) * T * 0.07;
        g.strokeStyle = r() < 0.5 ? p[0] : p[2];
        g.lineWidth = Math.max(1, T * 0.025);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + lean * 0.2, y - hg * 0.6, x + lean, y - hg);
        g.stroke();
      }
      if (r() < 0.5) {
        var fl = ['#f6e27a', '#f29ab5', '#fffaf0'], fc = fl[Math.floor(r() * 3)];
        var fx = T * (0.2 + r() * 0.6), fy = T * (0.2 + r() * 0.6);
        for (i = 0; i < 5; i++) {
          var fa = i * 1.257;
          ell(g, fx + Math.cos(fa) * T * 0.045, fy + Math.sin(fa) * T * 0.045, T * 0.03, T * 0.03, fc);
        }
        ell(g, fx, fy, T * 0.02, T * 0.02, '#f2b33d');
      }
    } else if (kind === TERRAIN.FOREST) {
      for (i = 0; i < 16; i++) {
        x = r() * T; y = r() * T;
        ell(g, x, y, T * (0.015 + r() * 0.02), T * (0.01 + r() * 0.012), r() < 0.6 ? '#8a6638' : '#24482a');
      }
    } else {
      for (i = 0; i < 2; i++) {
        x = r() * T; y = r() * T;
        poly(g, [[x, y], [x + T * 0.5, y + T * 0.1], [x + T * 0.2, y + T * 0.5]], p[2]);
      }
      for (i = 0; i < 2; i++) {
        x = r() * T; y = r() * T;
        g.strokeStyle = 'rgba(50,48,44,0.6)';
        g.lineWidth = Math.max(1, T * 0.03);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (r() - 0.5) * T * 0.3, y + T * 0.12);
        g.lineTo(x + (r() - 0.5) * T * 0.4, y + T * 0.25);
        g.stroke();
      }
      for (i = 0; i < 6; i++) {
        x = r() * T; y = r() * T;
        ell(g, x, y, T * 0.018, T * 0.014, r() < 0.5 ? '#5c5b56' : '#c3c1b9');
      }
    }
    return c;
  }

  // sprites are painted in tile space: (0,0) is the tile top left, the canvas extends one tile around it
  function paintSprite(fn, v, seed) {
    var T = TILE, m = Math.ceil(2 * T * dpr);
    var c = makeCanvas(m, m), g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, dpr * T / 2, dpr * T);
    fn(g, T, v, U.rng(seed));
    return c;
  }

  function paintDeciduous(g, T, v) {
    var cx = T * 0.5;
    var P = [
      ['#2b5b33', '#3d7a40', '#5b9a52', '#8ac671'],
      ['#3e6d2c', '#578b37', '#78ab4b', '#a2cf6c'],
      ['#2d5e4b', '#3f7a5f', '#5f9b7a', '#8ec0a0']
    ][v];
    ell(g, cx + T * 0.03, T * 0.9, T * 0.33, T * 0.1, SHADOW);
    g.fillStyle = '#6c4a2d';
    g.fillRect(cx - T * 0.055, T * 0.46, T * 0.11, T * 0.46);
    g.fillStyle = '#8e6539';
    g.fillRect(cx - T * 0.055, T * 0.46, T * 0.03, T * 0.46);
    ell(g, cx, T * 0.42, T * 0.4, T * 0.32, P[0]);
    ell(g, cx - T * 0.13, T * 0.36, T * 0.24, T * 0.2, P[1]);
    ell(g, cx + T * 0.14, T * 0.34, T * 0.22, T * 0.19, P[1]);
    ell(g, cx, T * 0.25, T * 0.27, T * 0.2, P[2]);
    ell(g, cx - T * 0.11, T * 0.19, T * 0.14, T * 0.11, P[3]);
  }

  function paintPine(g, T, v) {
    var cx = T * 0.5;
    var C = v === 0 ? ['#1d4628', '#2b5a35', '#4a8256'] : ['#22503a', '#33684a', '#4f8c64'];
    ell(g, cx + T * 0.02, T * 0.9, T * 0.27, T * 0.09, SHADOW);
    g.fillStyle = '#5a3b22';
    g.fillRect(cx - T * 0.05, T * 0.7, T * 0.1, T * 0.24);
    var tiers = [[0.76, 0.37, 0.34], [0.58, 0.29, 0.2], [0.42, 0.21, 0.05]];
    for (var i = 0; i < 3; i++) {
      var by = T * tiers[i][0], hw = T * tiers[i][1], ay = T * tiers[i][2];
      poly(g, [[cx, ay], [cx + hw, by], [cx - hw, by]], C[1]);
      poly(g, [[cx, ay], [cx - hw, by], [cx, by]], C[2]);
      poly(g, [[cx, ay], [cx + hw, by], [cx, by]], C[0]);
    }
  }

  function paintBush(g, T, v) {
    var cx = T * 0.5;
    var C = v === 0 ? ['#2d6532', '#418440', '#6aaa5d'] : ['#376d36', '#4f8c46', '#78b467'];
    ell(g, cx, T * 0.86, T * 0.36, T * 0.1, SHADOW);
    ell(g, cx, T * 0.7, T * 0.36, T * 0.23, C[0]);
    ell(g, cx - T * 0.14, T * 0.66, T * 0.2, T * 0.17, C[1]);
    ell(g, cx + T * 0.15, T * 0.65, T * 0.19, T * 0.16, C[1]);
    ell(g, cx - T * 0.08, T * 0.55, T * 0.13, T * 0.1, C[2]);
    var B = [[0.3, 0.7], [0.5, 0.6], [0.66, 0.72], [0.4, 0.82], [0.24, 0.6]];
    for (var i = 0; i < B.length; i++) {
      var bx = B[i][0] * T, by = B[i][1] * T;
      ell(g, bx, by, T * 0.035, T * 0.035, '#d8465d');
      ell(g, bx - T * 0.011, by - T * 0.012, T * 0.011, T * 0.011, '#ffd6dc');
    }
  }

  function paintStone(g, T, v) {
    var cx = T * 0.5;
    var raw = [
      [[0.12, 0.86], [0.18, 0.44], [0.46, 0.18], [0.82, 0.4], [0.88, 0.86]],
      [[0.1, 0.84], [0.22, 0.52], [0.5, 0.3], [0.78, 0.36], [0.9, 0.84]],
      [[0.16, 0.86], [0.3, 0.38], [0.6, 0.2], [0.86, 0.5], [0.84, 0.86]]
    ][v];
    var pts = raw.map(function (q) { return [q[0] * T, q[1] * T]; });
    ell(g, cx + T * 0.02, T * 0.9, T * 0.38, T * 0.1, SHADOW);
    poly(g, pts, '#7b8189');
    poly(g, [pts[0], pts[1], pts[2], [cx - T * 0.02, T * 0.6]], '#a4abb4');
    poly(g, [pts[1], pts[2], [T * 0.36, T * 0.3]], '#c5cbd2');
    g.strokeStyle = 'rgba(40,46,52,0.45)';
    g.lineWidth = Math.max(1, T * 0.02);
    g.beginPath();
    g.moveTo(T * 0.56, T * 0.5);
    g.lineTo(T * 0.62, T * 0.7);
    g.stroke();
    ell(g, T * 0.3, T * 0.8, T * 0.08, T * 0.03, '#5f8f4a');
    ell(g, T * 0.7, T * 0.84, T * 0.05, T * 0.025, '#6a9a52');
  }

  function paintHouse(g, T, v) {
    var cx = T * 0.5;
    var roofL = v === 0 ? '#c4694b' : '#5f7f9e', roofR = v === 0 ? '#9a4a36' : '#466381';
    var wall = v === 0 ? '#e2b27c' : '#d9a673';
    ell(g, cx + T * 0.04, T * 0.92, T * 0.4, T * 0.1, SHADOW);
    g.fillStyle = wall;
    g.fillRect(T * 0.18, T * 0.46, T * 0.64, T * 0.44);
    g.fillStyle = 'rgba(110,62,28,0.14)';
    for (var x = 0.18; x < 0.82; x += 0.08) g.fillRect(T * x, T * 0.46, T * 0.01, T * 0.44);
    g.fillStyle = 'rgba(70,34,12,0.16)';
    g.fillRect(T * 0.7, T * 0.46, T * 0.12, T * 0.44);
    g.fillStyle = '#7b6a5e';
    g.fillRect(T * 0.66, T * 0.16, T * 0.09, T * 0.22);
    poly(g, [[T * 0.04, T * 0.52], [T * 0.5, T * 0.13], [T * 0.5, T * 0.52]], roofL);
    poly(g, [[T * 0.5, T * 0.13], [T * 0.96, T * 0.52], [T * 0.5, T * 0.52]], roofR);
    g.fillStyle = 'rgba(50,24,10,0.28)';
    g.fillRect(T * 0.02, T * 0.5, T * 0.96, T * 0.035);
    [0.24, 0.62].forEach(function (wx) {
      g.fillStyle = '#5a4130';
      g.fillRect(T * wx, T * 0.56, T * 0.14, T * 0.12);
      g.fillStyle = '#9fc8e0';
      g.fillRect(T * (wx + 0.015), T * 0.575, T * 0.11, T * 0.09);
      g.fillStyle = '#5a4130';
      g.fillRect(T * (wx + 0.068), T * 0.575, T * 0.014, T * 0.09);
    });
    g.fillStyle = '#5b3526';
    g.fillRect(T * 0.44, T * 0.7, T * 0.12, T * 0.2);
    g.beginPath();
    g.arc(T * 0.5, T * 0.7, T * 0.06, Math.PI, 0);
    g.fill();
    ell(g, T * 0.52, T * 0.8, T * 0.012, T * 0.012, '#e8c36a');
  }

  function buildVignette() {
    var g = vcv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, vcv.width, vcv.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var gr = g.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.35,
      VW / 2, VH / 2, Math.hypot(VW, VH) * 0.55);
    gr.addColorStop(0, 'rgba(8,14,10,0)');
    gr.addColorStop(1, 'rgba(8,14,10,0.45)');
    g.fillStyle = gr;
    g.fillRect(0, 0, VW, VH);
  }

  function buildCaches() {
    var v, seed = 4000;
    tex = [];
    for (var k = 0; k < 5; k++) {
      tex.push([]);
      for (v = 0; v < 4; v++) tex[k].push(paintGround(k, v));
    }
    spr = {};
    for (v = 0; v < 3; v++) spr['tree' + v] = paintSprite(paintDeciduous, v, seed++);
    for (v = 0; v < 2; v++) spr['pine' + v] = paintSprite(paintPine, v, seed++);
    for (v = 0; v < 2; v++) spr['bush' + v] = paintSprite(paintBush, v, seed++);
    for (v = 0; v < 3; v++) spr['stone' + v] = paintSprite(paintStone, v, seed++);
    for (v = 0; v < 2; v++) spr['house' + v] = paintSprite(paintHouse, v, seed++);
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    VW = window.innerWidth;
    VH = window.innerHeight;
    TILE = tileSize(VW, VH, OW.Input.layout());
    cv.width = Math.round(VW * dpr);
    cv.height = Math.round(VH * dpr);
    lcv.width = cv.width;
    lcv.height = cv.height;
    vcv.width = cv.width;
    vcv.height = cv.height;
    buildVignette();
    if (TILE !== TILE_BUILT || dpr !== DPR_BUILT) {
      TILE_BUILT = TILE;
      DPR_BUILT = dpr;
      buildCaches();
    }
  }

  /* ---------- ground ---------- */

  function stripRect(px, py, d, w) {
    var T = TILE;
    if (d === 0) return [px, py, w, T];
    if (d === 1) return [px + T - w, py, w, T];
    if (d === 2) return [px, py, T, w];
    return [px, py + T - w, T, w];
  }

  // soft blend of a neighbouring biome onto this tile's edge
  function edgeBlend(px, py, d, hex) {
    var T = TILE, L = T * 0.34, r = stripRect(px, py, d, L), g;
    if (d === 0) g = ctx.createLinearGradient(px, 0, px + L, 0);
    else if (d === 1) g = ctx.createLinearGradient(px + T, 0, px + T - L, 0);
    else if (d === 2) g = ctx.createLinearGradient(0, py, 0, py + L);
    else g = ctx.createLinearGradient(0, py + T, 0, py + T - L);
    g.addColorStop(0, rgba(hex, 0.5));
    g.addColorStop(1, rgba(hex, 0));
    ctx.fillStyle = g;
    ctx.fillRect(r[0], r[1], r[2], r[3]);
  }

  function foam(px, py, d, k) {
    var r = stripRect(px, py, d, TILE * 0.22);
    ctx.fillStyle = 'rgba(238,249,255,' + (0.3 + 0.14 * k).toFixed(3) + ')';
    ctx.fillRect(r[0], r[1], r[2], r[3]);
  }

  // moving glints on open water
  function shimmer(px, py, tx, ty) {
    var T = TILE, h = U.hash(tx, ty, 41);
    var s = 0.5 + 0.5 * Math.sin(time * 1.2 + h * 28);
    var x = px + T * (0.1 + 0.5 * fract(h * 3 + time * 0.1));
    ctx.fillStyle = 'rgba(220,240,255,' + (0.06 + 0.14 * s).toFixed(3) + ')';
    ctx.fillRect(x, py + T * (0.2 + 0.55 * h), T * 0.24, Math.max(1, T * 0.05));
  }

  // light patches drifting through forest canopy
  function dapple(px, py, h) {
    var T = TILE, dp = 0.5 + 0.5 * Math.sin(time * 0.7 + h * 17);
    ctx.fillStyle = 'rgba(255,246,196,' + (0.035 + 0.05 * dp).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(px + T * (0.2 + 0.5 * h), py + T * (0.25 + 0.5 * fract(h * 7)), T * 0.2, T * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTerrain(S, x0, x1, y0, y1, list) {
    var W = S.world, T = TILE;
    var gw = x1 - x0 + 3, gh = y1 - y0 + 3;
    var grid = new Uint8Array(gw * gh);
    var x, y, d;
    for (y = y0 - 1; y <= y1 + 1; y++) {
      for (x = x0 - 1; x <= x1 + 1; x++) {
        grid[(y - y0 + 1) * gw + (x - x0 + 1)] = W.terrain(x, y);
      }
    }
    for (y = y0; y <= y1; y++) {
      for (x = x0; x <= x1; x++) {
        var gi = (y - y0 + 1) * gw + (x - x0 + 1);
        var t = grid[gi], px = sx(x), py = sy(y);
        var h = U.hash(x, y, 9);
        ctx.drawImage(tex[t][Math.min(3, Math.floor(h * 4))], px, py, T + 1, T + 1);
        if (t === WATER) shimmer(px, py, x, y);
        for (d = 0; d < 4; d++) {
          var nt = grid[gi + DIRS[d][1] * gw + DIRS[d][0]];
          if (nt === t) continue;
          if (t === WATER) {
            if (nt !== WATER) foam(px, py, d, Math.sin(time * 1.6 + x * 0.9 + y * 0.6 + d));
          } else if (nt !== WATER) {
            edgeBlend(px, py, d, PAL[nt][1]);
          }
        }
        if (t === TERRAIN.FOREST) dapple(px, py, h);
        var f = W.feature(x, y);
        if (f !== FEAT.NONE) list.push({ y: y + 0.5, kind: 0, f: f, tx: x, ty: y, t: t });
      }
    }
  }

  function drawPuffs() {
    var T = TILE;
    for (var i = 0; i < puffs.length; i++) {
      var p = puffs[i], k = p.age / 0.6;
      ctx.fillStyle = 'rgba(236,226,196,' + ((1 - k) * 0.35).toFixed(3) + ')';
      circle(sx(p.x), sy(p.y), T * (0.07 + 0.14 * k));
    }
  }

  function updatePuffs(P, dt) {
    if (P.walkT > 0) {
      puffT -= dt;
      if (puffT <= 0) {
        puffT = 0.22;
        puffs.push({ x: P.x + (Math.random() - 0.5) * 0.25, y: P.y + 0.3, age: 0 });
      }
    }
    for (var i = puffs.length - 1; i >= 0; i--) {
      puffs[i].age += dt;
      if (puffs[i].age > 0.6) puffs.splice(i, 1);
    }
  }

  /* ---------- features and sprites ---------- */

  function drawFeature(it, S) {
    var T = TILE, f = it.f, tx = it.tx, ty = it.ty, px = sx(tx), py = sy(ty);
    var h = U.hash(tx, ty, 33);
    var base = f === FEAT.TREE ? (it.t === TERRAIN.FOREST ? 'pine' : 'tree')
      : f === FEAT.BUSH ? 'bush' : f === FEAT.STONE ? 'stone' : 'house';
    var n = SPRITE_N[base];
    var sprite = spr[base + Math.min(n - 1, Math.floor(h * n))];

    if (f === FEAT.TREE) {
      var sk = Math.sin(time * 1.3 + tx * 0.7 + ty * 0.4) * 0.03;
      ctx.save();
      ctx.translate(px + T / 2, py + T * 0.9);
      ctx.transform(1, 0, sk, 1, 0, 0);
      ctx.drawImage(sprite, -T, -T * 1.9, T * 2, T * 2);
      ctx.restore();
    } else {
      ctx.drawImage(sprite, px - T / 2, py - T, T * 2, T * 2);
    }

    if (f === FEAT.HOUSE && S.light < 0.5) {
      var glow = clamp((0.5 - S.light) / 0.2, 0, 1) * (0.8 + 0.2 * Math.sin(time * 3 + tx));
      ctx.fillStyle = 'rgba(255,205,120,' + (glow * 0.9).toFixed(3) + ')';
      ctx.fillRect(px + T * 0.255, py + T * 0.575, T * 0.11, T * 0.09);
      ctx.fillRect(px + T * 0.635, py + T * 0.575, T * 0.11, T * 0.09);
    }
  }

  function drawCampfire(s) {
    var T = TILE, px = sx(s.x) + T / 2, py = sy(s.y) + T / 2, i, t;
    shadow(px, py + T * 0.3, T * 0.42, T * 0.12);

    // smoke rising
    for (i = 0; i < 3; i++) {
      t = fract(time * 0.16 + i / 3 + s.x * 0.1);
      ctx.fillStyle = 'rgba(226,226,220,' + ((1 - t) * 0.18).toFixed(3) + ')';
      circle(px + Math.sin(i + time * 0.7) * T * 0.08 + t * T * 0.25, py - T * 0.25 - t * T * 1.5, T * (0.1 + t * 0.2));
    }

    ctx.save();
    ctx.translate(px, py + T * 0.14);
    ctx.fillStyle = '#5c3d24';
    ctx.save(); ctx.rotate(-0.4); rrect(-T * 0.34, -T * 0.05, T * 0.68, T * 0.1, T * 0.05); ctx.fill(); ctx.restore();
    ctx.save(); ctx.rotate(0.4); rrect(-T * 0.34, -T * 0.05, T * 0.68, T * 0.1, T * 0.05); ctx.fill(); ctx.restore();
    ctx.restore();

    var f1 = Math.sin(time * 9 + s.x) * 0.05, f2 = Math.sin(time * 13 + s.y) * 0.04;
    ctx.fillStyle = 'rgba(255,110,40,0.92)';
    ctx.beginPath();
    ctx.ellipse(px, py - T * 0.1, T * (0.17 + f1), T * (0.27 + f2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffb040';
    ctx.beginPath();
    ctx.ellipse(px, py - T * 0.07, T * (0.11 + f1 * 0.5), T * (0.19 + f2 * 0.5), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0a0';
    circle(px, py - T * 0.03, T * 0.06);

    for (i = 0; i < 4; i++) {
      t = fract(time * 0.7 + i * 0.27 + s.y * 0.2);
      ctx.fillStyle = 'rgba(255,190,100,' + (1 - t).toFixed(3) + ')';
      circle(px + Math.sin(time * 3 + i * 2) * T * 0.14 * t, py - T * 0.1 - t * T * 1.0, T * 0.025 * (1 - t) + 0.6);
    }
  }

  /* ---------- characters ---------- */

  // shared body for villagers and the player, drawn around the feet point (x, y)
  function drawHuman(x, y, o) {
    var T = TILE;
    var step = o.moving ? Math.sin(o.ph) : 0;
    var bob = o.moving ? Math.abs(step) * T * 0.03 : 0;
    var by = y - bob;
    shadow(x, y + T * 0.3, T * 0.22, T * 0.08);

    ctx.fillStyle = o.pants;
    rrect(x - T * 0.13, y + T * 0.06, T * 0.11, T * 0.22 + step * T * 0.03, T * 0.04); ctx.fill();
    rrect(x + T * 0.02, y + T * 0.06, T * 0.11, T * 0.22 - step * T * 0.03, T * 0.04); ctx.fill();

    ctx.fillStyle = o.tunicDark;
    rrect(x - T * 0.27, by - T * 0.06 - step * T * 0.03, T * 0.1, T * 0.22, T * 0.05); ctx.fill();
    rrect(x + T * 0.17, by - T * 0.06 + step * T * 0.03, T * 0.1, T * 0.22, T * 0.05); ctx.fill();

    ctx.fillStyle = o.tunic;
    rrect(x - T * 0.19, by - T * 0.12, T * 0.38, T * 0.3, T * 0.14); ctx.fill();
    ctx.fillStyle = o.tunicDark;
    rrect(x - T * 0.19, by + T * 0.06, T * 0.38, T * 0.12, T * 0.06); ctx.fill();
    if (o.belt) {
      ctx.fillStyle = o.belt;
      ctx.fillRect(x - T * 0.19, by + T * 0.04, T * 0.38, T * 0.04);
    }

    var hy = by - T * 0.24, hr = T * 0.15;
    ctx.fillStyle = SKIN;
    circle(x, hy, hr);
    if (o.hair) {
      ctx.fillStyle = o.hair;
      ctx.beginPath();
      ctx.arc(x, hy - T * 0.01, hr * 1.04, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      ctx.fill();
    }
    var ex = (o.fx || 0) * T * 0.02;
    ctx.fillStyle = '#2b2a33';
    circle(x - T * 0.055 + ex, hy + T * 0.01, T * 0.022);
    circle(x + T * 0.055 + ex, hy + T * 0.01, T * 0.022);

    if (o.hat) {
      ctx.fillStyle = o.hatDark;
      ctx.beginPath();
      ctx.ellipse(x, hy - T * 0.1, T * 0.22, T * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = o.hat;
      rrect(x - T * 0.13, hy - T * 0.27, T * 0.26, T * 0.17, T * 0.06); ctx.fill();
      ctx.fillStyle = o.hatDark;
      ctx.fillRect(x - T * 0.13, hy - T * 0.14, T * 0.26, T * 0.03);
    }
  }

  function drawVillager(a) {
    var moving = !!(a.path && a.path.length > 0);
    drawHuman(sx(a.x), sy(a.y), {
      moving: moving,
      ph: time * 11 + a.id * 1.7,
      tunic: 'hsl(' + a.hue + ',52%,52%)',
      tunicDark: 'hsl(' + a.hue + ',50%,40%)',
      pants: '#4a4656',
      hair: HAIRS[a.id % HAIRS.length],
      fx: 0
    });
  }

  function drawPlayer(P) {
    drawHuman(sx(P.x), sy(P.y), {
      moving: P.walkT > 0,
      ph: P.walkT * 12,
      tunic: '#3f6fd1',
      tunicDark: '#2f55a4',
      pants: '#3b3552',
      belt: '#6b4a2a',
      hat: '#e2bd6a',
      hatDark: '#b8913f',
      hair: null,
      fx: P.face.x
    });
  }

  function drawDeer(d) {
    var T = TILE, ex = sx(d.x), ey = sy(d.y);
    var face = d.tgt ? (d.tgt.x + 0.5 > d.x ? 1 : -1) : 1;
    var fleeing = d.act === 'flee';
    var moving = fleeing || !!(d.path && d.path.length > 0);
    var ph = time * (fleeing ? 15 : 7) + d.id;
    var jump = fleeing ? Math.abs(Math.sin(time * 15)) * T * 0.07 : 0;
    var hue = 24 + (d.hue % 14);
    var body = 'hsl(' + hue + ',40%,50%)', dark = 'hsl(' + hue + ',38%,36%)';

    shadow(ex, ey + T * 0.26, T * 0.3, T * 0.1);
    ctx.save();
    ctx.translate(ex, ey - jump);
    ctx.scale(face, 1);
    ctx.lineCap = 'round';

    var legs = [[0.2, 0], [0.2, Math.PI], [-0.18, Math.PI], [-0.18, 0]];
    ctx.strokeStyle = dark;
    ctx.lineWidth = T * 0.05;
    for (var i = 0; i < 4; i++) {
      var sw = moving ? Math.sin(ph + legs[i][1]) * T * 0.07 : 0;
      ctx.beginPath();
      ctx.moveTo(legs[i][0] * T, T * 0.06);
      ctx.lineTo(legs[i][0] * T + sw, T * 0.27);
      ctx.stroke();
    }

    ctx.fillStyle = '#f4efe2';
    ctx.beginPath();
    ctx.ellipse(-T * 0.3, -T * 0.12, T * 0.045, T * 0.065, 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = body;
    ctx.lineWidth = T * 0.14;
    ctx.beginPath();
    ctx.moveTo(T * 0.16, -T * 0.08);
    ctx.lineTo(T * 0.3, -T * 0.22);
    ctx.stroke();

    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, -T * 0.04, T * 0.3, T * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,222,186,0.55)';
    ctx.beginPath();
    ctx.ellipse(0, T * 0.03, T * 0.22, T * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,246,222,0.45)';
    circle(-T * 0.12, -T * 0.1, T * 0.03);
    circle(T * 0.02, -T * 0.13, T * 0.025);
    circle(-T * 0.02, -T * 0.02, T * 0.022);

    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(T * 0.33, -T * 0.24, T * 0.13, T * 0.1, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(T * 0.27, -T * 0.34, T * 0.045, T * 0.09, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,222,186,0.9)';
    ctx.beginPath();
    ctx.ellipse(T * 0.43, -T * 0.2, T * 0.06, T * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#241e1a';
    circle(T * 0.36, -T * 0.26, T * 0.022);

    if (d.id % 2 === 0) {
      ctx.strokeStyle = '#c9b48a';
      ctx.lineWidth = T * 0.025;
      ctx.beginPath();
      ctx.moveTo(T * 0.3, -T * 0.34);
      ctx.lineTo(T * 0.22, -T * 0.52);
      ctx.lineTo(T * 0.14, -T * 0.48);
      ctx.moveTo(T * 0.22, -T * 0.52);
      ctx.lineTo(T * 0.26, -T * 0.6);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- lighting and atmosphere ---------- */

  function glow(c, x, y, r, rgba0, rgba1) {
    var g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba0);
    g.addColorStop(1, rgba1);
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  // night overlay with holes around light sources
  function drawLighting(dark, lights) {
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lcv.width, lcv.height);
    if (dark <= 0.01) return;
    lctx.fillStyle = 'rgba(12,18,48,' + (0.8 * dark).toFixed(3) + ')';
    lctx.fillRect(0, 0, lcv.width, lcv.height);
    lctx.globalCompositeOperation = 'destination-out';
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i];
      glow(lctx, L.x * dpr, L.y * dpr, L.r * dpr, 'rgba(0,0,0,1)', 'rgba(0,0,0,0)');
    }
    lctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(lcv, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // warm tint around dawn and dusk, soft sun rays in the afternoon
  function drawAtmosphere(light) {
    var warm = clamp(1 - Math.abs(light - 0.5) * 2.4, 0, 1);
    if (warm > 0.02) {
      ctx.fillStyle = 'rgba(255,150,80,' + (0.12 * warm).toFixed(3) + ')';
      ctx.fillRect(0, 0, VW, VH);
    }
    var ray = clamp((light - 0.6) / 0.3, 0, 1) * 0.045;
    if (ray > 0.003) {
      ctx.fillStyle = 'rgba(255,248,215,' + ray.toFixed(3) + ')';
      for (var i = 0; i < 3; i++) {
        var rx = VW * (0.2 + i * 0.3) + Math.sin(time * 0.15 + i * 2) * VW * 0.03;
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx + VW * 0.1, 0);
        ctx.lineTo(rx - VW * 0.12, VH);
        ctx.lineTo(rx - VW * 0.24, VH);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // one particle per world cell, drifting around that cell's anchor so they stay put in the world
  function cellField(size, seed, fn) {
    var spanX = Math.ceil(VW / TILE / 2 / size) + 1, spanY = Math.ceil(VH / TILE / 2 / size) + 1;
    var cx0 = Math.floor(cam.x / size), cy0 = Math.floor(cam.y / size);
    for (var cy = cy0 - spanY; cy <= cy0 + spanY; cy++) {
      for (var cx = cx0 - spanX; cx <= cx0 + spanX; cx++) {
        var h1 = U.hash(cx, cy, seed), h2 = U.hash(cx, cy, seed + 1), h3 = U.hash(cx, cy, seed + 2);
        var wx = (cx + h1) * size + Math.sin(time * (0.25 + h3 * 0.3) + h2 * 6.28) * 0.9;
        var wy = (cy + h2) * size + Math.cos(time * (0.2 + h1 * 0.3) + h3 * 6.28) * 0.9;
        fn(sx(wx), sy(wy), h3, h1);
      }
    }
  }

  function drawFireflies(dark) {
    ctx.globalCompositeOperation = 'lighter';
    cellField(4, 71, function (x, y, h, h2) {
      if (h > 0.55) return;
      var pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + h2 * 40);
      var a = dark * (0.3 + 0.7 * pulse);
      ctx.fillStyle = 'rgba(200,255,140,' + (a * 0.22).toFixed(3) + ')';
      circle(x, y, TILE * 0.22);
      ctx.fillStyle = 'rgba(250,255,210,' + a.toFixed(3) + ')';
      circle(x, y, TILE * 0.05);
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawMotes(a) {
    cellField(6, 131, function (x, y, h, h2) {
      if (h > 0.7) return;
      var s = 0.5 + 0.5 * Math.sin(time * 1.7 + h2 * 30);
      ctx.fillStyle = 'rgba(255,250,225,' + (a * (0.3 + 0.5 * s)).toFixed(3) + ')';
      circle(x, y, Math.max(1.2, TILE * 0.035));
    });
  }

  /* ---------- frame ---------- */

  function draw(S, dt) {
    time += dt;
    var P = S.player, T = TILE;
    var k = Math.min(1, dt * 10);
    cam.x += (P.x - cam.x) * k;
    cam.y += (P.y - cam.y) * k;
    updatePuffs(P, dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1d2b1f';
    ctx.fillRect(0, 0, VW, VH);

    var halfW = VW / T / 2 + 2, halfH = VH / T / 2 + 2;
    var x0 = Math.floor(cam.x - halfW), x1 = Math.ceil(cam.x + halfW);
    var y0 = Math.floor(cam.y - halfH), y1 = Math.ceil(cam.y + halfH);
    var list = [];

    drawTerrain(S, x0, x1, y0, y1, list);
    drawPuffs();

    var fx = Math.floor(P.x) + P.face.x, fy = Math.floor(P.y) + P.face.y;
    ctx.fillStyle = 'rgba(255,250,230,0.16)';
    rrect(sx(fx) + 3, sy(fy) + 3, T - 6, T - 6, 7);
    ctx.fill();

    S.world.settlements.forEach(function (s) {
      if (inView(s.x, s.y, x0, x1, y0, y1)) list.push({ y: s.y + 0.5, kind: 2, s: s });
    });
    S.agents.forEach(function (a) {
      if (inView(Math.floor(a.x), Math.floor(a.y), x0, x1, y0, y1)) list.push({ y: a.y, kind: 1, a: a });
    });
    S.wild.forEach(function (d) {
      if (inView(Math.floor(d.x), Math.floor(d.y), x0, x1, y0, y1)) list.push({ y: d.y, kind: 3, d: d });
    });
    list.push({ y: P.y, kind: 4 });
    list.sort(function (p, q) { return p.y - q.y; });

    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.kind === 0) drawFeature(it, S);
      else if (it.kind === 1) drawVillager(it.a);
      else if (it.kind === 2) drawCampfire(it.s);
      else if (it.kind === 3) drawDeer(it.d);
      else drawPlayer(P);
    }

    var dark = clamp((0.6 - S.light) / 0.4, 0, 1);
    var lights = [{ x: VW / 2, y: VH / 2, r: 2.6 * T }];
    S.world.settlements.forEach(function (s) {
      if (!inView(s.x, s.y, x0, x1, y0, y1)) return;
      lights.push({ x: sx(s.x) + T / 2, y: sy(s.y) + T / 2, r: 3.4 * T });
      s.houses.forEach(function (h) {
        if (inView(h.x, h.y, x0, x1, y0, y1)) {
          lights.push({ x: sx(h.x) + T / 2, y: sy(h.y) + T / 2, r: 1.6 * T });
        }
      });
    });
    drawLighting(dark, lights);
    drawAtmosphere(S.light);

    if (dark > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      for (var j = 1; j < lights.length; j++) {
        glow(ctx, lights[j].x, lights[j].y, lights[j].r * 0.9,
          'rgba(255,170,80,' + (0.28 * dark).toFixed(3) + ')', 'rgba(255,170,80,0)');
      }
      ctx.globalCompositeOperation = 'source-over';
      if (dark > 0.2) drawFireflies(dark);
    }
    var motes = clamp((S.light - 0.45) / 0.3, 0, 1) * 0.8;
    if (motes > 0.02) drawMotes(motes);

    ctx.drawImage(vcv, 0, 0, VW, VH);

    // speech bubbles and names
    S.agents.forEach(function (a) {
      if (!inView(Math.floor(a.x), Math.floor(a.y), x0, x1, y0, y1)) return;
      var ex = sx(a.x), ey = sy(a.y) - T * 0.5;
      if (a.bubbleT > 0 && a.bubble) drawBubble(a.bubble, ex, ey - 12);
      else if (Math.hypot(a.x - P.x, a.y - P.y) < 4) drawName(a.name, ex, ey - 10);
    });

    // floating results
    S.floats.forEach(function (f) {
      ctx.globalAlpha = Math.max(0, 1 - f.age / 1.2);
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      var tx = sx(f.x) + T / 2, ty = sy(f.y) - f.age * 26;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20,30,22,0.55)';
      ctx.strokeText(f.text, tx, ty);
      ctx.fillStyle = '#fffdf4';
      ctx.fillText(f.text, tx, ty);
      ctx.textAlign = 'left';
    });
    ctx.globalAlpha = 1;

    // tap ripple
    if (S.marker) {
      var mk = S.marker.age / 0.5;
      ctx.strokeStyle = 'rgba(255,252,240,' + (0.7 * (1 - mk)).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx(S.marker.x), sy(S.marker.y), T * (0.22 + 0.35 * mk), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function inView(tx, ty, x0, x1, y0, y1) {
    return tx >= x0 && tx <= x1 && ty >= y0 && ty <= y1;
  }

  function drawBubble(text, x, y) {
    ctx.font = '600 12px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 16, h = 20;
    var bx = x - w / 2, by = y - h;
    ctx.fillStyle = 'rgba(255,252,240,0.96)';
    rrect(bx, by, w, h, 8);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 5, by + h - 1);
    ctx.lineTo(x + 5, by + h - 1);
    ctx.lineTo(x, by + h + 5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2b2b2b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, by + h / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function drawName(text, x, y) {
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(text, x + 1, y + 1);
    ctx.fillStyle = '#fffdf4';
    ctx.fillText(text, x, y);
    ctx.textAlign = 'left';
  }

  // screen point (CSS px) to world tile coordinates
  function toWorld(cx, cy) {
    return { x: cam.x + (cx - VW / 2) / TILE, y: cam.y + (cy - VH / 2) / TILE };
  }

  window.addEventListener('resize', resize);
  resize();

  OW.Render = { draw: draw, cam: cam, toWorld: toWorld };
})();
