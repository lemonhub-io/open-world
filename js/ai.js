/* ai.js - autonomous agents: utility based decisions, pathing and settlement work */
(function () {
  'use strict';
  var FEAT = OW.FEAT, YIELD = OW.YIELD;

  var NAMES = ['Mira', 'Tobin', 'Ivo', 'Sela', 'Brann', 'Nell', 'Oren', 'Juniper', 'Kade', 'Wren',
    'Pell', 'Odet', 'Fenna', 'Rook', 'Tali', 'Haro', 'Edda', 'Corin', 'Ysolde', 'Bram'];
  var TALK = ['Good weather today', 'We need more wood', 'Did you see the deer', 'Nights are getting long',
    'Stone is running low', 'Hello there', 'Nice to see you', 'Anything new out there'];
  var GREET = ['Hello', 'Good to see you', 'Hi again', 'Glad you came by', 'Morning'];
  var INTENT = {
    eat: 'eating', forage: 'picking berries', chop: 'chopping wood', mine: 'mining stone',
    deposit: 'bringing goods home', sleep: 'going to sleep', build: 'building a house',
    wander: 'wandering about', greet: 'greeting you', idle: 'resting', flee: 'running away',
    graze: 'grazing', roam: 'roaming', chat: 'chatting'
  };
  var TURN = [0, 0.6, -0.6, 1.2, -1.2];

  var R = 22, N = 2 * R + 1;
  var DIRS = [1, 0, -1, 0, 0, 1, 0, -1];
  var prevBuf = new Int32Array(N * N);
  var queueBuf = new Int32Array(N * N);
  var world = null;

  /* ---------- pathing (BFS in a local window) ---------- */

  // path to a walkable tile that is the goal (exact) or 4-adjacent to it
  function findPath(sx, sy, gx, gy, exact) {
    var ox = sx - R, oy = sy - R;
    prevBuf.fill(-1);
    var start = R * N + R;
    prevBuf[start] = start;
    var head = 0, tail = 0, found = -1;
    queueBuf[tail++] = start;
    while (head < tail && found < 0) {
      var cur = queueBuf[head++];
      var cx = (cur % N) + ox, cy = Math.floor(cur / N) + oy;
      for (var d = 0; d < 8; d += 2) {
        var nx = cx + DIRS[d], ny = cy + DIRS[d + 1];
        var lx = nx - ox, ly = ny - oy;
        if (lx < 0 || ly < 0 || lx >= N || ly >= N) continue;
        var ni = ly * N + lx;
        if (prevBuf[ni] !== -1) continue;
        if (!world.walkable(nx, ny)) continue;
        prevBuf[ni] = cur;
        var isGoal = exact ? (nx === gx && ny === gy) : (Math.abs(nx - gx) + Math.abs(ny - gy) === 1);
        if (isGoal) { found = ni; break; }
        queueBuf[tail++] = ni;
      }
    }
    if (found < 0) return null;
    var path = [];
    for (var i = found; i !== start; i = prevBuf[i]) {
      path.push({ x: (i % N) + ox, y: Math.floor(i / N) + oy });
    }
    return path.reverse();
  }

  // 'arrived' | 'moving' | 'fail'
  function approach(a, tx, ty, speed, dt, exact) {
    var ax = Math.floor(a.x), ay = Math.floor(a.y);
    var near = exact ? (ax === tx && ay === ty) : (Math.abs(ax - tx) + Math.abs(ay - ty) <= 1);
    if (near) { a.path = null; return 'arrived'; }
    var key = tx + ',' + ty + (exact ? 'e' : 'a');
    if (a.goal !== key) { a.goal = key; a.path = null; }
    if (!a.path) {
      a.path = findPath(ax, ay, tx, ty, exact);
      if (!a.path) { a.goal = null; return 'fail'; }
    }
    var p = a.path[0];
    var px = p.x + 0.5, py = p.y + 0.5;
    var dx = px - a.x, dy = py - a.y, dd = Math.hypot(dx, dy);
    var st = speed * dt;
    if (dd <= st) {
      a.x = px; a.y = py;
      a.path.shift();
      if (a.path.length === 0) { a.path = null; return 'arrived'; }
    } else {
      a.x += dx / dd * st;
      a.y += dy / dd * st;
    }
    return 'moving';
  }

  /* ---------- world queries ---------- */

  function nearestTile(x, y, r, feat) {
    var best = null, bd = Infinity;
    var ix = Math.floor(x), iy = Math.floor(y);
    for (var ty = iy - r; ty <= iy + r; ty++) {
      for (var tx = ix - r; tx <= ix + r; tx++) {
        if (world.feature(tx, ty) !== feat) continue;
        var d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
        if (d < bd) { bd = d; best = { x: tx, y: ty }; }
      }
    }
    return best;
  }

  function randomNear(cx, cy, r) {
    for (var i = 0; i < 8; i++) {
      var x = Math.floor(cx) + Math.round((Math.random() * 2 - 1) * r);
      var y = Math.floor(cy) + Math.round((Math.random() * 2 - 1) * r);
      if (world.walkable(x, y)) return { x: x, y: y };
    }
    return null;
  }

  function buildSite(s) {
    for (var r = 2; r <= 6; r++) {
      for (var i = 0; i < 12; i++) {
        var ang = Math.random() * Math.PI * 2;
        var x = s.x + Math.round(Math.cos(ang) * r), y = s.y + Math.round(Math.sin(ang) * r);
        if (world.canBuild(x, y)) return { x: x, y: y };
      }
    }
    return null;
  }

  function nearestHouse(s, a) {
    var best = null, bd = Infinity;
    for (var i = 0; i < s.houses.length; i++) {
      var h = s.houses[i];
      var d = Math.hypot(h.x - a.x, h.y - a.y);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  function fleeTile(d, p) {
    var base = Math.atan2(d.y - p.y, d.x - p.x);
    for (var i = 0; i < TURN.length; i++) {
      var ang = base + TURN[i];
      var tx = Math.floor(d.x + Math.cos(ang) * 5), ty = Math.floor(d.y + Math.sin(ang) * 5);
      if (world.walkable(tx, ty)) return { x: tx, y: ty };
    }
    return null;
  }

  /* ---------- decisions ---------- */

  function opt(act, u, t, ent, src) {
    return { act: act, u: u, t: t, ent: ent || null, src: src || null };
  }

  function sameTile(p, q) {
    if (p && q) return p.x === q.x && p.y === q.y;
    return p === q;
  }

  function pickBest(a, opts) {
    var best = null;
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var sc = o.u + (o.act === a.act ? 0.12 : 0);
      if (!best || sc > best.sc) best = { o: o, sc: sc };
    }
    return best ? best.o : null;
  }

  function setAct(a, o) {
    a.act = o.act;
    a.tgt = o.t;
    a.ent = o.ent;
    a.src = o.src;
    a.path = null;
    a.goal = null;
    a.timer = o.act === 'graze' ? 2 + Math.random() * 3 : 0;
    a.intent = o.act === 'chat' && o.ent ? 'chatting with ' + o.ent.name : INTENT[o.act];
    a.thinkT = 2.5 + Math.random() * 2;
  }

  function thinkVillager(a, g) {
    var s = world.settlements.get(a.sid);
    var home = s ? { x: s.x, y: s.y } : { x: Math.floor(a.home.x), y: Math.floor(a.home.y) };
    var here = { x: Math.floor(a.x), y: Math.floor(a.y) };
    var h = a.needs.hunger / 100, e = a.needs.energy / 100, lone = a.needs.social / 100;
    var dil = a.traits.diligence;
    var carry = a.pack.wood + a.pack.stone + a.pack.berries;
    var bed = (s && nearestHouse(s, a)) || home;
    var opts = [];

    if (h > 0.3) {
      if (a.pack.berries > 0) opts.push(opt('eat', 0.5 + h, here, null, 'pack'));
      else if (s && s.food > 0) opts.push(opt('eat', 0.45 + h, home, null, 'home'));
      if (a.pack.berries < 3) {
        var bush = nearestTile(a.x, a.y, 14, FEAT.BUSH);
        if (bush) opts.push(opt('forage', 0.3 + h * 0.8, bush));
      }
    }
    if (e < 0.6) {
      opts.push(opt('sleep', (1 - e) * (g.night ? 1.7 : 0.9) + (e < 0.2 ? 2 : 0), bed));
    }
    if (s && carry < 4) {
      var tree = nearestTile(a.x, a.y, 16, FEAT.TREE);
      if (tree) opts.push(opt('chop', 0.25 + 0.5 * dil * (s.wood < 15 ? 1 : 0.35), tree));
      var rock = nearestTile(a.x, a.y, 16, FEAT.STONE);
      if (rock) opts.push(opt('mine', 0.22 + 0.5 * dil * (s.stone < 8 ? 1 : 0.3), rock));
    }
    if (s && carry >= 4) opts.push(opt('deposit', 0.85, home));
    if (s && s.wood >= 5 && s.stone >= 2 && s.houses.length < 2 + g.popOf(s.id)) {
      var site = buildSite(s);
      if (site) opts.push(opt('build', 0.35 + 0.5 * dil, site));
    }
    if (a.greetCool <= 0 && a.affinity > 0.5 && g.distPlayer(a) < 14) {
      opts.push(opt('greet', 0.2 + Math.min(0.5, a.affinity * 0.1), g.playerTile()));
    }
    var mate = g.nearestVillager(a, 8);
    if (mate && lone > 0.15) {
      opts.push(opt('chat', 0.05 + lone * 0.6 * a.traits.sociability,
        { x: Math.floor(mate.x), y: Math.floor(mate.y) }, mate));
    }
    var curious = a.traits.curiosity > 0.65;
    var wt = randomNear(curious ? here.x : home.x, curious ? here.y : home.y, curious ? 12 : 5);
    if (wt) opts.push(opt('wander', 0.12 + a.traits.curiosity * 0.18, wt));

    var o = pickBest(a, opts);
    if (!o) return;
    if (o.act === a.act && sameTile(o.t, a.tgt)) return;
    setAct(a, o);
  }

  function thinkDeer(d, g) {
    var pd = g.distPlayer(d);
    var opts = [];
    if (pd < 6) {
      var fl = fleeTile(d, g.player);
      if (fl) opts.push(opt('flee', 1.5 + (6 - pd) * 0.4, fl));
    }
    opts.push(opt('graze', 0.55, null));
    var rt = randomNear(d.home.x, d.home.y, 3);
    if (rt) opts.push(opt('roam', 0.3, rt));
    var o = pickBest(d, opts);
    if (!o) return;
    if (o.act === d.act && sameTile(o.t, d.tgt)) return;
    setAct(d, o);
  }

  /* ---------- execution ---------- */

  // gather-style action failed: idle briefly before trying again
  function failed(a) {
    a.act = 'idle';
    a.intent = INTENT.idle;
    a.timer = 2.5;
    return false;
  }

  function runVillager(a, dt, g) {
    var s = world.settlements.get(a.sid);
    var r;
    switch (a.act) {
      case 'idle':
        a.timer -= dt;
        return a.timer <= 0;

      case 'wander':
        r = approach(a, a.tgt.x, a.tgt.y, 1.8, dt, true);
        if (r === 'fail') return failed(a);
        if (r === 'arrived') { a.act = 'idle'; a.intent = INTENT.idle; a.timer = 1 + Math.random() * 2; }
        return false;

      case 'chop':
      case 'mine':
      case 'forage': {
        r = approach(a, a.tgt.x, a.tgt.y, 2.0, dt, false);
        if (r === 'fail') return failed(a);
        if (r !== 'arrived') return false;
        a.timer += dt;
        if (a.timer < 1.4 / (0.6 + a.traits.diligence)) return false;
        a.timer = 0;
        var hit = world.hit(a.tgt.x, a.tgt.y);
        if (!hit) return true;
        if (!hit.done) return false;
        var y = YIELD[hit.kind];
        a.pack[y[0]] += y[1];
        if (g.distPlayer(a) < 10) g.log(a.name + ' gathered ' + y[1] + ' ' + y[0]);
        return true;
      }

      case 'deposit':
        r = approach(a, s.x, s.y, 2.0, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        s.wood += a.pack.wood;
        s.stone += a.pack.stone;
        s.food += a.pack.berries;
        a.pack.wood = 0; a.pack.stone = 0; a.pack.berries = 0;
        return true;

      case 'eat':
        r = approach(a, a.tgt.x, a.tgt.y, 2.0, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        a.timer += dt;
        if (a.timer < 0.8) return false;
        if (a.src === 'pack' && a.pack.berries > 0) {
          a.pack.berries--;
          a.needs.hunger = Math.max(0, a.needs.hunger - 35);
        } else if (s && s.food > 0) {
          s.food--;
          a.needs.hunger = Math.max(0, a.needs.hunger - 45);
        }
        return true;

      case 'sleep': {
        r = approach(a, a.tgt.x, a.tgt.y, 2.0, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        var housed = world.feature(a.tgt.x, a.tgt.y) === FEAT.HOUSE || (s && s.houses.length > 0);
        a.needs.energy = Math.min(100, a.needs.energy + dt * (housed ? 1.4 : 0.6));
        return a.needs.energy >= 96 || a.needs.hunger > 85;
      }

      case 'build':
        r = approach(a, a.tgt.x, a.tgt.y, 2.0, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        a.timer += dt;
        if (a.timer < 2.5) return false;
        if (s && s.wood >= 5 && s.stone >= 2 && world.canBuild(a.tgt.x, a.tgt.y)) {
          world.build(a.tgt.x, a.tgt.y);
          s.wood -= 5; s.stone -= 2;
          s.houses.push({ x: a.tgt.x, y: a.tgt.y });
          if (g.distPlayer(a) < 14) g.log(a.name + ' finished a house in ' + s.name);
        }
        return true;

      case 'chat': {
        var m = a.ent;
        if (!m || m.act === 'sleep') return true;
        var mx = Math.floor(m.x), my = Math.floor(m.y);
        if (!sameTile(a.tgt, { x: mx, y: my })) { a.tgt = { x: mx, y: my }; a.goal = null; a.path = null; }
        r = approach(a, mx, my, 1.9, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        a.timer += dt;
        if (a.timer < 3) return false;
        a.needs.social = Math.max(0, a.needs.social - 40);
        m.needs.social = Math.max(0, m.needs.social - 30);
        exports.say(a, TALK[Math.floor(Math.random() * TALK.length)]);
        exports.say(m, TALK[Math.floor(Math.random() * TALK.length)]);
        if (g.distPlayer(a) < 10) g.log(a.name + ' had a chat with ' + m.name);
        return true;
      }

      case 'greet':
        r = approach(a, a.tgt.x, a.tgt.y, 2.2, dt, false);
        if (r === 'fail') return true;
        if (r !== 'arrived') return false;
        exports.say(a, GREET[Math.floor(Math.random() * GREET.length)]);
        a.affinity += 1;
        a.greetCool = 60;
        return true;
    }
    return true;
  }

  function runDeer(d, dt) {
    if (d.act === 'graze') {
      d.timer -= dt;
      return d.timer <= 0;
    }
    if (d.act === 'flee' || d.act === 'roam') {
      var sp = d.act === 'flee' ? 3.0 : 1.2;
      var r = approach(d, d.tgt.x, d.tgt.y, sp, dt, true);
      return r !== 'moving';
    }
    return true;
  }

  /* ---------- public api ---------- */

  var exports = {
    init: function (w) { world = w; },

    makeVillager: function (id, name, x, y, sid, hx, hy, rnd) {
      return {
        kind: 'villager', id: id, name: name, x: x, y: y, sid: sid,
        home: { x: hx, y: hy },
        traits: { diligence: 0.3 + rnd() * 0.7, sociability: rnd(), curiosity: rnd() },
        hue: Math.floor(rnd() * 360),
        needs: { hunger: 15 + rnd() * 25, energy: 70 + rnd() * 30, social: 30 + rnd() * 30 },
        pack: { wood: 0, stone: 0, berries: 0 },
        affinity: 0, greetCool: 0,
        act: 'idle', tgt: null, ent: null, src: null, path: null, goal: null,
        timer: 1 + rnd() * 2, thinkT: 0,
        intent: INTENT.idle, bubble: null, bubbleT: 0, simT: 0
      };
    },

    makeDeer: function (id, x, y, rnd) {
      return {
        kind: 'deer', id: id, x: x, y: y,
        home: { x: Math.floor(x), y: Math.floor(y) },
        hue: Math.floor(rnd() * 40),
        act: 'graze', tgt: null, ent: null, src: null, path: null, goal: null,
        timer: 1 + rnd() * 2, thinkT: 0,
        intent: INTENT.graze, bubble: null, bubbleT: 0, simT: 0, ck: ''
      };
    },

    say: function (a, text) {
      a.bubble = text;
      a.bubbleT = 3;
    },

    update: function (a, dt, g) {
      a.thinkT -= dt;
      if (a.greetCool > 0) a.greetCool -= dt;
      if (a.bubbleT > 0) a.bubbleT -= dt;
      if (a.kind === 'villager') {
        a.needs.hunger = Math.min(100, a.needs.hunger + dt * 0.12);
        a.needs.energy = Math.max(0, a.needs.energy - dt * 0.07);
        a.needs.social = Math.min(100, a.needs.social + dt * 0.04);
      }
      var done = a.kind === 'villager' ? runVillager(a, dt, g) : runDeer(a, dt, g);
      if (done || a.thinkT <= 0) {
        var prev = a.act;
        if (a.kind === 'villager') thinkVillager(a, g); else thinkDeer(a, g);
        if (a.kind === 'villager' && a.act !== prev && g.distPlayer(a) < 10) {
          exports.say(a, a.intent);
        }
      }
    },

    // persistent fields only
    serialize: function (a) {
      return {
        id: a.id, name: a.name, x: a.x, y: a.y, sid: a.sid, home: a.home,
        traits: a.traits, hue: a.hue, needs: a.needs, pack: a.pack,
        affinity: a.affinity, simT: a.simT
      };
    },

    // route for the player on tap, same search the agents use
    findRoute: function (sx, sy, gx, gy, exact) { return findPath(sx, sy, gx, gy, exact); },

    NAMES: NAMES
  };

  OW.Agents = exports;
})();
