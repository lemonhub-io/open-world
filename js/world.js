/* world.js - infinite deterministic terrain, resource nodes and settlements */
(function () {
  'use strict';
  var U = OW.U;

  var CHUNK = 16;
  var TILE = 32;
  var TERRAIN = { WATER: 0, SAND: 1, GRASS: 2, FOREST: 3, MOUNTAIN: 4 };
  var FEAT = { NONE: 0, TREE: 1, BUSH: 2, STONE: 3, HOUSE: 4 };
  var REGROW = [0, 150, 90, 200, 0];   // seconds before a node comes back
  var HITS = [0, 3, 1, 4, 0];          // gather hits needed per node
  var BLOCK = [false, true, false, true, true];
  var WALK = [false, true, true, true, false];
  var YIELD = [null, ['wood', 3], ['berries', 2], ['stone', 2], null];
  var PLACE = ['Brookfield', 'Ashford', 'Mossgate', 'Larkhaven', 'Rivenhold',
    'Thornwick', 'Elmsby', 'Duskmere', 'Harrowdale', 'Pinecrest'];

  function World(seed) {
    this.seed = seed | 0;
    this.now = 0;
    this.lastClean = 0;
    this.edits = new Map();      // tile key -> feature (houses, cleared areas)
    this.depleted = new Map();   // tile key -> time the node regrows
    this.hits = new Map();       // tile key -> gather hits so far (transient)
    this.settlements = new Map();
    this.spawned = new Set();    // chunk keys already planned
    this.nextSettlement = 1;
  }

  World.prototype.terrain = function (tx, ty) {
    var e = U.fbm(tx * 0.022, ty * 0.022, this.seed, 4);
    if (e < 0.34) return TERRAIN.WATER;
    if (e < 0.39) return TERRAIN.SAND;
    if (e > 0.66) return TERRAIN.MOUNTAIN;
    var m = U.fbm(tx * 0.04 + 37.1, ty * 0.04 - 11.3, this.seed + 1000, 3);
    return m > 0.5 ? TERRAIN.FOREST : TERRAIN.GRASS;
  };

  World.prototype.feature = function (tx, ty) {
    var k = tx + ',' + ty;
    var e = this.edits.get(k);
    if (e !== undefined) return e;
    var d = this.depleted.get(k);
    if (d !== undefined && d > this.now) return FEAT.NONE;
    var t = this.terrain(tx, ty);
    var r = U.hash(tx, ty, this.seed + 77);
    if (t === TERRAIN.MOUNTAIN) return r < 0.22 ? FEAT.STONE : FEAT.NONE;
    if (t === TERRAIN.FOREST) return r < 0.42 ? FEAT.TREE : r < 0.5 ? FEAT.BUSH : FEAT.NONE;
    if (t === TERRAIN.GRASS) return r < 0.04 ? FEAT.TREE : r < 0.065 ? FEAT.BUSH : FEAT.NONE;
    return FEAT.NONE;
  };

  World.prototype.walkable = function (tx, ty) {
    if (!WALK[this.terrain(tx, ty)]) return false;
    return !BLOCK[this.feature(tx, ty)];
  };

  // returns null if nothing to gather, else {kind, done}
  World.prototype.hit = function (tx, ty) {
    var f = this.feature(tx, ty);
    if (f === FEAT.NONE || f === FEAT.HOUSE) return null;
    var k = tx + ',' + ty;
    var n = (this.hits.get(k) || 0) + 1;
    if (n < HITS[f]) {
      this.hits.set(k, n);
      return { kind: f, done: false };
    }
    this.hits.delete(k);
    this.depleted.set(k, this.now + REGROW[f]);
    return { kind: f, done: true };
  };

  World.prototype.canBuild = function (tx, ty) {
    var t = this.terrain(tx, ty);
    return (t === TERRAIN.GRASS || t === TERRAIN.SAND) && this.feature(tx, ty) === FEAT.NONE;
  };

  World.prototype.build = function (tx, ty) {
    this.edits.set(tx + ',' + ty, FEAT.HOUSE);
  };

  World.prototype.clearArea = function (cx, cy, r) {
    for (var y = cy - r; y <= cy + r; y++) {
      for (var x = cx - r; x <= cx + r; x++) this.edits.set(x + ',' + y, FEAT.NONE);
    }
  };

  World.prototype.nearSettlement = function (x, y, r) {
    var found = false;
    this.settlements.forEach(function (s) {
      if (!found && Math.abs(s.x - x) <= r && Math.abs(s.y - y) <= r) found = true;
    });
    return found;
  };

  World.prototype.goodSite = function (x, y) {
    if (this.terrain(x, y) !== TERRAIN.GRASS) return false;
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var t = this.terrain(x + dx, y + dy);
        if (t === TERRAIN.WATER || t === TERRAIN.MOUNTAIN) return false;
      }
    }
    return !this.nearSettlement(x, y, 14);
  };

  World.prototype.findSite = function (x0, y0, maxR) {
    if (this.goodSite(x0, y0)) return { x: x0, y: y0 };
    for (var r = 1; r <= maxR; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (this.goodSite(x0 + dx, y0 + dy)) return { x: x0 + dx, y: y0 + dy };
        }
      }
    }
    return null;
  };

  World.prototype.addSettlement = function (x, y) {
    var id = this.nextSettlement++;
    this.clearArea(x, y, 3);
    var s = {
      id: id, x: x, y: y,
      name: PLACE[Math.floor(U.hash(x, y, this.seed + 3) * PLACE.length)],
      wood: 6, stone: 2, food: 4, houses: []
    };
    this.settlements.set(id, s);
    return s;
  };

  // called once per chunk; returns a new settlement or null
  World.prototype.planChunk = function (cx, cy) {
    var k = cx + ',' + cy;
    if (this.spawned.has(k)) return null;
    this.spawned.add(k);
    if (U.hash(cx, cy, this.seed + 5) > 0.14) return null;
    var site = this.findSite(cx * CHUNK + 8, cy * CHUNK + 8, 6);
    return site ? this.addSettlement(site.x, site.y) : null;
  };

  World.prototype.tick = function (now) {
    this.now = now;
    if (now - this.lastClean < 30) return;
    this.lastClean = now;
    var self = this;
    this.depleted.forEach(function (t, k) {
      if (t <= now) self.depleted.delete(k);
    });
  };

  OW.World = World;
  OW.TILE = TILE;
  OW.CHUNK = CHUNK;
  OW.TERRAIN = TERRAIN;
  OW.FEAT = FEAT;
  OW.YIELD = YIELD;
})();
