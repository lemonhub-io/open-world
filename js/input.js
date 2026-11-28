/* input.js - device layout, floating touch stick, taps and on-screen action buttons */
(function () {
  'use strict';

  var touchSeen = false;      // becomes true on the first touch press
  var stickState = { x: 0, y: 0, active: false };
  var ptr = null;             // the single world pointer being tracked
  var handlers = { tap: null, action: null };
  var stickEl = null, baseEl = null, knobEl = null;
  var holdTimer = null;

  function coarseDevice() {
    return navigator.maxTouchPoints > 0 ||
      (!!window.matchMedia && window.matchMedia('(any-pointer: coarse)').matches);
  }

  function isTouch() {
    return touchSeen || coarseDevice();
  }

  // compact is a small screen (phone portrait or landscape, small window)
  function layout() {
    var W = window.innerWidth, H = window.innerHeight, touch = isTouch();
    return { W: W, H: H, touch: touch, compact: W < 760 || (touch && H < 520) };
  }

  function applyLayout() {
    var L = layout();
    document.body.classList.toggle('touch', L.touch);
    document.body.classList.toggle('compact', L.compact);
  }

  function stickRadius() {
    return Math.max(40, Math.min(70, Math.min(window.innerWidth, window.innerHeight) * 0.12));
  }

  function showStick(x, y) {
    var R = stickRadius();
    stickEl.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    baseEl.style.width = baseEl.style.height = (R * 2) + 'px';
    baseEl.style.left = baseEl.style.top = (-R) + 'px';
    knobEl.style.width = knobEl.style.height = (R * 0.9) + 'px';
    moveKnob(0, 0);
    stickEl.classList.remove('hidden');
  }

  function hideStick() {
    stickEl.classList.add('hidden');
  }

  function moveKnob(dx, dy) {
    var kr = stickRadius() * 0.9;
    knobEl.style.transform = 'translate(' + (dx - kr / 2) + 'px,' + (dy - kr / 2) + 'px)';
  }

  function isUi(t) {
    return !!(t && t.closest && t.closest('#actions, #menu'));
  }

  function onDown(e) {
    if (ptr || isUi(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch' && !touchSeen) {
      touchSeen = true;
      window.dispatchEvent(new Event('resize'));   // re-layout for touch
    }
    ptr = { id: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, moved: false };
    if (ptr.type === 'touch') showStick(e.clientX, e.clientY);
  }

  function onMove(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    var dx = e.clientX - ptr.x0, dy = e.clientY - ptr.y0, d = Math.hypot(dx, dy);
    if (!ptr.moved && d > 12) ptr.moved = true;
    if (ptr.moved && ptr.type === 'touch') {
      var R = stickRadius(), m = Math.min(1, d / R);
      stickState.x = d ? dx / d * m : 0;
      stickState.y = d ? dy / d * m : 0;
      stickState.active = true;
      moveKnob(stickState.x * R, stickState.y * R);
    }
  }

  function onUp(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    var p = ptr;
    ptr = null;
    stickState.x = 0;
    stickState.y = 0;
    stickState.active = false;
    hideStick();
    if (e.type === 'pointerup' && !p.moved && handlers.tap) handlers.tap(p.x0, p.y0);
  }

  function stopHold() {
    if (holdTimer) { clearInterval(holdTimer); holdTimer = null; }
  }

  function bindButton(b) {
    var name = b.getAttribute('data-act');
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      stopHold();
      if (handlers.action) handlers.action(name);
      if (name === 'gather') {
        holdTimer = setInterval(function () { if (handlers.action) handlers.action(name); }, 450);
      }
    });
    b.addEventListener('pointerup', stopHold);
    b.addEventListener('pointercancel', stopHold);
    b.addEventListener('pointerleave', stopHold);
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function init(h) {
    handlers = h;
    stickEl = document.getElementById('stick');
    baseEl = stickEl.querySelector('.base');
    knobEl = stickEl.querySelector('.knob');
    applyLayout();
    window.addEventListener('resize', applyLayout);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    document.getElementById('view').addEventListener('contextmenu', function (e) { e.preventDefault(); });
    var btns = document.querySelectorAll('#actions [data-act]');
    for (var i = 0; i < btns.length; i++) bindButton(btns[i]);
  }

  OW.Input = {
    init: init,
    layout: layout,
    isTouch: isTouch,
    stick: function () { return stickState; }
  };
})();
