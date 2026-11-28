/* util.js - shared helpers and global namespace */
var OW = window.OW = {};

(function () {
  'use strict';
  var U = {};

  U.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };

  // deterministic hash of integer lattice point -> [0, 1)
  U.hash = function (x, y, seed) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };

  U.vnoise = function (x, y, seed) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = U.hash(xi, yi, seed), b = U.hash(xi + 1, yi, seed);
    var c = U.hash(xi, yi + 1, seed), d = U.hash(xi + 1, yi + 1, seed);
    return U.lerp(U.lerp(a, b, u), U.lerp(c, d, u), v);
  };

  U.fbm = function (x, y, seed, oct) {
    var s = 0, amp = 0.5, f = 1, n = 0;
    for (var i = 0; i < oct; i++) {
      s += amp * U.vnoise(x * f, y * f, seed + i * 131);
      n += amp;
      amp *= 0.5;
      f *= 2;
    }
    return s / n;
  };

  // mulberry32 seeded generator
  U.rng = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  OW.U = U;
})();
