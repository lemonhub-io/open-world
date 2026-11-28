/* render.js - canvas drawing: terrain, sprites, day and night lighting, bubbles */
(function () {
  'use strict';
  var U = OW.U, TERRAIN = OW.TERRAIN, FEAT = OW.FEAT;
  var TILE = 32;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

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
  var VW = 0, VH = 0, dpr = 1;
  var cam = { x: 0, y: 0 };
  var time = 0;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    VW = window.innerWidth;
    VH = window.innerHeight;
    TILE = tileSize(VW, VH, OW.Input.layout());
    cv.width = Math.round(VW * dpr);
    cv.height = Math.round(VH * dpr);
    lcv.width = cv.width;
    lcv.height = cv.height;
  }
  window.addEventListener('resize', resize);
  resize();

  var C = {
    water: '#3d7fb8', water2: '#4a8fc6', sand: '#e6d39b',
    grass: '#7cb658', grass2: '#70ad4d', forest: '#4d8741', forest2: '#428035',
    mount: '#8f8c86', mount2: '#a4a09a', trunk: '#7b5636', leaf: '#3c7a3a', leaf2: '#55a048',
    bush: '#4f8f42', berry: '#d8465d', stone: '#9ca0a6', stone2: '#c4c8cd',
    wall: '#d19a68', roof: '#9b4d3b', door: '#5b3526', skin: '#f2cba0', player: '#3f6fd1',
    shadow: 'rgba(0,0,0,0.18)', flowers: ['#f4e27a', '#f29ab5', '#ffffff']
  };

  function sx(tx) { return Math.round((tx - cam.x) * TILE + VW / 2); }
  function sy(ty) { return Math.round((ty - cam.y) * TILE + VH / 2); }

  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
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

  function shadow(x, y, rx, ry) {
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function tileColor(t, h) {
    switch (t) {
      case TERRAIN.WATER: return h < 0.5 ? C.water : C.water2;
      case TERRAIN.SAND: return C.sand;
      case TERRAIN.FOREST: return h < 0.5 ? C.forest : C.forest2;
      case TERRAIN.MOUNTAIN: return h < 0.5 ? C.mount : C.mount2;
      default: return h < 0.5 ? C.grass : C.grass2;
    }
  }

  // draws ground tiles and collects visible features into the sort list
  function drawTerrain(S, x0, x1, y0, y1, list) {
    var W = S.world;
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        var t = W.terrain(tx, ty);
        var h = U.hash(tx, ty, 9);
        var px = sx(tx), py = sy(ty);
        ctx.fillStyle = tileColor(t, h);
        ctx.fillRect(px, py, TILE + 1, TILE + 1);
        var f = W.feature(tx, ty);
        if (f === FEAT.NONE && t === TERRAIN.GRASS) {
          var fh = U.hash(tx, ty, 21);
          if (fh < 0.06) {
            ctx.fillStyle = C.flowers[Math.floor(fh * 300) % 3];
            circle(px + TILE * 0.3 + fh * 200 % (TILE * 0.4), py + TILE * 0.6, TILE * 0.07);
          }
        }
        if (f !== FEAT.NONE) list.push({ y: ty + 0.5, kind: 0, f: f, tx: tx, ty: ty });
      }
    }
  }

  function drawFeature(f, tx, ty, S) {
    var px = sx(tx), py = sy(ty), T = TILE;
    if (f === FEAT.TREE) {
      var sway = Math.sin(time * 1.5 + tx * 0.7 + ty * 0.4) * 1.5;
      shadow(px + T / 2, py + T * 0.88, T * 0.3, T * 0.12);
      ctx.fillStyle = C.trunk;
      ctx.fillRect(px + T * 0.43, py + T * 0.45, T * 0.14, T * 0.45);
      ctx.fillStyle = C.leaf;
      circle(px + T / 2 + sway, py + T * 0.36, T * 0.38);
      ctx.fillStyle = C.leaf2;
      circle(px + T / 2 + sway - T * 0.09, py + T * 0.29, T * 0.2);
    } else if (f === FEAT.BUSH) {
      shadow(px + T / 2, py + T * 0.82, T * 0.3, T * 0.1);
      ctx.fillStyle = C.bush;
      circle(px + T / 2, py + T * 0.62, T * 0.3);
      ctx.fillStyle = C.berry;
      circle(px + T * 0.38, py + T * 0.58, T * 0.05);
      circle(px + T * 0.6, py + T * 0.66, T * 0.05);
      circle(px + T * 0.5, py + T * 0.49, T * 0.05);
    } else if (f === FEAT.STONE) {
      shadow(px + T / 2, py + T * 0.88, T * 0.36, T * 0.12);
      ctx.fillStyle = C.stone;
      ctx.beginPath();
      ctx.moveTo(px + T * 0.12, py + T * 0.86);
      ctx.lineTo(px + T * 0.2, py + T * 0.4);
      ctx.lineTo(px + T * 0.5, py + T * 0.16);
      ctx.lineTo(px + T * 0.84, py + T * 0.42);
      ctx.lineTo(px + T * 0.88, py + T * 0.86);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.stone2;
      ctx.beginPath();
      ctx.moveTo(px + T * 0.2, py + T * 0.4);
      ctx.lineTo(px + T * 0.5, py + T * 0.16);
      ctx.lineTo(px + T * 0.5, py + T * 0.5);
      ctx.closePath();
      ctx.fill();
    } else if (f === FEAT.HOUSE) {
      shadow(px + T / 2, py + T * 0.9, T * 0.4, T * 0.12);
      ctx.fillStyle = C.wall;
      ctx.fillRect(px + T * 0.18, py + T * 0.45, T * 0.64, T * 0.45);
      ctx.fillStyle = C.roof;
      ctx.beginPath();
      ctx.moveTo(px + T * 0.08, py + T * 0.48);
      ctx.lineTo(px + T * 0.5, py + T * 0.12);
      ctx.lineTo(px + T * 0.92, py + T * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = S.light < 0.3 ? '#ffd978' : '#9fc8e0';
      ctx.fillRect(px + T * 0.27, py + T * 0.55, T * 0.14, T * 0.12);
      ctx.fillStyle = C.door;
      ctx.fillRect(px + T * 0.52, py + T * 0.62, T * 0.16, T * 0.28);
    }
  }

  function drawCampfire(s) {
    var px = sx(s.x) + TILE / 2, py = sy(s.y) + TILE / 2, T = TILE;
    shadow(px, py + T * 0.3, T * 0.4, T * 0.12);
    ctx.fillStyle = '#6b4a2e';
    ctx.fillRect(px - T * 0.3, py + T * 0.14, T * 0.6, T * 0.1);
    ctx.fillRect(px - T * 0.12, py + T * 0.02, T * 0.24, T * 0.1);
    var flick = Math.sin(time * 9 + s.x) * 0.04;
    ctx.fillStyle = '#ff9f3b';
    ctx.beginPath();
    ctx.ellipse(px, py - T * 0.06, T * (0.13 + flick), T * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe07a';
    circle(px, py - T * 0.02, T * 0.07);
  }

  function drawVillager(a) {
    var ex = sx(a.x) , ey = sy(a.y), T = TILE;
    var moving = a.path && a.path.length > 0;
    var bob = moving ? Math.abs(Math.sin(time * 10 + a.id)) * 2 : 0;
    shadow(ex, ey + T * 0.3, T * 0.24, T * 0.1);
    ctx.fillStyle = 'hsl(' + a.hue + ',55%,52%)';
    rrect(ex - T * 0.22, ey - bob - T * 0.08, T * 0.44, T * 0.4, T * 0.16);
    ctx.fill();
    ctx.fillStyle = C.skin;
    circle(ex, ey - bob - T * 0.22, T * 0.16);
    ctx.fillStyle = 'hsl(' + a.hue + ',30%,24%)';
    ctx.beginPath();
    ctx.arc(ex, ey - bob - T * 0.22, T * 0.16, Math.PI * 1.1, Math.PI * 1.9);
    ctx.fill();
  }

  function drawDeer(d) {
    var ex = sx(d.x), ey = sy(d.y), T = TILE;
    var face = d.tgt ? (d.tgt.x + 0.5 > d.x ? 1 : -1) : 1;
    var jump = d.act === 'flee' ? Math.abs(Math.sin(time * 14)) * 2 : 0;
    shadow(ex, ey + T * 0.26, T * 0.3, T * 0.1);
    ctx.fillStyle = 'hsl(' + (26 + d.hue % 12) + ',42%,50%)';
    ctx.beginPath();
    ctx.ellipse(ex, ey - jump, T * 0.3, T * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
    circle(ex + face * T * 0.28, ey - T * 0.1 - jump, T * 0.12);
    ctx.fillStyle = '#f4efe2';
    circle(ex - face * T * 0.3, ey - jump, T * 0.05);
  }

  function drawPlayer(P, S) {
    var ex = sx(P.x), ey = sy(P.y), T = TILE;
    var bob = P.walkT > 0 ? Math.abs(Math.sin(P.walkT * 12)) * 2 : 0;
    shadow(ex, ey + T * 0.3, T * 0.24, T * 0.1);
    ctx.fillStyle = C.player;
    rrect(ex - T * 0.22, ey - bob - T * 0.08, T * 0.44, T * 0.4, T * 0.16);
    ctx.fill();
    ctx.fillStyle = C.skin;
    circle(ex, ey - bob - T * 0.22, T * 0.16);
    ctx.fillStyle = '#2c2a33';
    circle(ex + P.face.x * T * 0.07, ey - bob - T * 0.22 + P.face.y * T * 0.07, T * 0.04);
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
    lctx.fillStyle = 'rgba(10,14,40,' + (0.8 * dark).toFixed(3) + ')';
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

  function inView(tx, ty, x0, x1, y0, y1) {
    return tx >= x0 && tx <= x1 && ty >= y0 && ty <= y1;
  }

  function draw(S, dt) {
    time += dt;
    var P = S.player;
    var k = Math.min(1, dt * 10);
    cam.x += (P.x - cam.x) * k;
    cam.y += (P.y - cam.y) * k;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1d2b1f';
    ctx.fillRect(0, 0, VW, VH);

    var halfW = VW / TILE / 2 + 2, halfH = VH / TILE / 2 + 2;
    var x0 = Math.floor(cam.x - halfW), x1 = Math.ceil(cam.x + halfW);
    var y0 = Math.floor(cam.y - halfH), y1 = Math.ceil(cam.y + halfH);
    var list = [];

    drawTerrain(S, x0, x1, y0, y1, list);

    // facing highlight
    var fx = Math.floor(P.x) + P.face.x, fy = Math.floor(P.y) + P.face.y;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    rrect(sx(fx) + 3, sy(fy) + 3, TILE - 6, TILE - 6, 7);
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
      if (it.kind === 0) drawFeature(it.f, it.tx, it.ty, S);
      else if (it.kind === 1) drawVillager(it.a);
      else if (it.kind === 2) drawCampfire(it.s);
      else if (it.kind === 3) drawDeer(it.d);
      else drawPlayer(P, S);
    }

    var dark = U.clamp((0.6 - S.light) / 0.4, 0, 1);
    var lights = [{ x: VW / 2, y: VH / 2, r: 2.6 * TILE }];
    S.world.settlements.forEach(function (s) {
      if (!inView(s.x, s.y, x0, x1, y0, y1)) return;
      lights.push({ x: sx(s.x) + TILE / 2, y: sy(s.y) + TILE / 2, r: 3.4 * TILE });
      s.houses.forEach(function (h) {
        if (inView(h.x, h.y, x0, x1, y0, y1)) {
          lights.push({ x: sx(h.x) + TILE / 2, y: sy(h.y) + TILE / 2, r: 1.6 * TILE });
        }
      });
    });
    drawLighting(dark, lights);

    // warm glow over darkness
    if (dark > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      for (var j = 1; j < lights.length; j++) {
        glow(ctx, lights[j].x, lights[j].y, lights[j].r * 0.9,
          'rgba(255,170,80,' + (0.28 * dark).toFixed(3) + ')', 'rgba(255,170,80,0)');
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // speech bubbles and names
    S.agents.forEach(function (a) {
      if (!inView(Math.floor(a.x), Math.floor(a.y), x0, x1, y0, y1)) return;
      var ex = sx(a.x), ey = sy(a.y) - TILE * 0.5;
      if (a.bubbleT > 0 && a.bubble) drawBubble(a.bubble, ex, ey - 12);
      else if (Math.hypot(a.x - P.x, a.y - P.y) < 4) drawName(a.name, ex, ey - 10);
    });
    S.floats.forEach(function (f) {
      var a = 1 - f.age / 1.2;
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.fillStyle = '#fffdf4';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, sx(f.x) + TILE / 2, sy(f.y) - f.age * 26);
      ctx.textAlign = 'left';
    });
    // tap feedback ring
    if (S.marker) {
      var k = S.marker.age / 0.5;
      ctx.fillStyle = 'rgba(255,253,244,' + (0.35 * (1 - k)).toFixed(3) + ')';
      circle(sx(S.marker.x), sy(S.marker.y), TILE * (0.25 + 0.35 * k));
    }
    ctx.globalAlpha = 1;
  }

  // screen point (CSS px) to world tile coordinates
  function toWorld(cx, cy) {
    return { x: cam.x + (cx - VW / 2) / TILE, y: cam.y + (cy - VH / 2) / TILE };
  }

  OW.Render = { draw: draw, cam: cam, toWorld: toWorld };
})();
