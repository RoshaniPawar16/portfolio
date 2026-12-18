/*
 * Winter snow (inspired by LeetCode's winter theme).
 *
 * Self-contained: include this one file and nothing else is needed.
 *   <script src="static/whimsy/snow/snow.js" defer></script>
 *
 * - Runs only from 1 Dec to 15 Jan.
 * - Tiny flakes fall across the page; they drift around the cursor while the
 *   mouse moves. A resting cursor has no effect. Touch devices: falling snow only.
 * - Never blocks clicks (pointer-events: none).
 * - Off for visitors with "reduce motion" on. Pauses while the tab is hidden.
 */
(function () {
    'use strict';

    // ---------- settings ----------
    var RADIUS = 90;             // cursor influence radius (px)
    var MIN_POINTER_SPEED = 0.6; // below this the cursor counts as resting
    var DRAG = 0.035;            // how much flakes follow the cursor's direction
    var PART = 0.05;             // slight parting away from the cursor
    var MAX_PUSH = 2.2;          // max speed a flake can gain from the cursor

    // ---------- season ----------
    function isSnowSeason(d) {
        var m = d.getMonth(); // 0 = Jan, 11 = Dec
        return m === 11 || (m === 0 && d.getDate() <= 15);
    }
    if (!isSnowSeason(new Date())) return;

    var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function reducedMotion() { return !!(motionQuery && motionQuery.matches); }

    // The site sets data-theme on <body> (inline script) or <html> (fun-zone.js).
    function isDark() {
        return document.body.getAttribute('data-theme') === 'dark' ||
            document.documentElement.getAttribute('data-theme') === 'dark';
    }

    // ---------- flakes ----------
    function flakeCount(w, h) {
        return Math.max(40, Math.min(220, Math.round((w * h) / 9000)));
    }

    function makeFlake(w, h, atTop) {
        var r = 0.6 + Math.random() * 1.0;
        return {
            x: Math.random() * w,
            y: atTop ? -r * 2 : Math.random() * h,
            r: r,
            fall: 0.3 + r * 0.35,
            vx: 0,
            vy: 0,
            phase: Math.random() * Math.PI * 2,
            alpha: 0.35 + Math.random() * 0.55
        };
    }

    function stepFlake(f, step, time, w, h, p) {
        if (p) {
            var speed = Math.hypot(p.vx, p.vy);
            var dx = f.x - p.x, dy = f.y - p.y;
            var dist = Math.hypot(dx, dy);
            if (speed > MIN_POINTER_SPEED && dist < RADIUS && dist > 0.001) {
                var falloff = 1 - dist / RADIUS;
                var k = falloff * falloff * step;
                f.vx += p.vx * DRAG * k;
                f.vy += p.vy * DRAG * k;
                var part = Math.min(speed, 12) * PART * k;
                f.vx += (dx / dist) * part;
                f.vy += (dy / dist) * part;
                var pushed = Math.hypot(f.vx, f.vy);
                if (pushed > MAX_PUSH) {
                    f.vx *= MAX_PUSH / pushed;
                    f.vy *= MAX_PUSH / pushed;
                }
            }
        }

        var damp = Math.pow(0.92, step); // drift back to a normal fall
        f.vx *= damp;
        f.vy *= damp;

        var sway = Math.sin(time / 1400 + f.phase) * 0.25;
        f.x += (sway + f.vx) * step;
        f.y += (f.fall + f.vy) * step;

        if (f.x < -10) f.x = w + 10;
        else if (f.x > w + 10) f.x = -10;

        if (f.y > h + 10) {
            var n = makeFlake(w, h, true);
            f.x = n.x; f.y = n.y; f.vx = 0; f.vy = 0;
        } else if (f.y < -50) {
            f.y = -50;
        }
    }

    // ---------- canvas & loop ----------
    var canvas = null, ctx = null;
    var w = 0, h = 0, flakes = [];
    var pointer = null, moveX = 0, moveY = 0;
    var frame = 0, last = 0, running = false;

    function resize() {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var target = flakeCount(w, h);
        if (flakes.length > target) flakes.length = target;
        while (flakes.length < target) flakes.push(makeFlake(w, h, false));
    }

    function draw(now) {
        var step = Math.max(0, Math.min((now - last) / (1000 / 60), 3));
        last = now;
        ctx.clearRect(0, 0, w, h);

        // White on dark; the site's accent blue on light so flakes stay visible.
        var dark = isDark();
        var rgb = dark ? '255,255,255' : '0,102,204';
        var alphaScale = dark ? 1 : 0.6;

        if (pointer) {
            pointer.vx = pointer.vx * 0.8 + (moveX / Math.max(step, 0.1)) * 0.2;
            pointer.vy = pointer.vy * 0.8 + (moveY / Math.max(step, 0.1)) * 0.2;
        }
        moveX = 0;
        moveY = 0;

        for (var i = 0; i < flakes.length; i++) {
            var f = flakes[i];
            stepFlake(f, step, now, w, h, pointer);
            ctx.beginPath();
            ctx.fillStyle = 'rgba(' + rgb + ',' + (f.alpha * alphaScale) + ')';
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }
        frame = requestAnimationFrame(draw);
    }

    function startLoop() {
        if (frame || document.hidden) return;
        last = performance.now();
        frame = requestAnimationFrame(draw);
    }
    function stopLoop() {
        cancelAnimationFrame(frame);
        frame = 0;
    }

    function onPointerMove(e) {
        if (e.pointerType !== 'mouse') { pointer = null; return; } // touch: no push
        if (pointer) {
            moveX += e.clientX - pointer.x;
            moveY += e.clientY - pointer.y;
            pointer.x = e.clientX;
            pointer.y = e.clientY;
        } else {
            pointer = { x: e.clientX, y: e.clientY, vx: 0, vy: 0 };
        }
    }
    function onPointerLeave() { pointer = null; }
    function onVisibility() { if (document.hidden) stopLoop(); else startLoop(); }

    function start() {
        if (running) return;
        running = true;
        canvas = document.createElement('canvas');
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText =
            'position:fixed;inset:0;width:100%;height:100%;' +
            'pointer-events:none;z-index:999;';
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        resize();
        startLoop();
        window.addEventListener('resize', resize);
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        document.documentElement.addEventListener('pointerleave', onPointerLeave);
        document.addEventListener('visibilitychange', onVisibility);
    }

    function stop() {
        if (!running) return;
        running = false;
        stopLoop();
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onPointerMove);
        document.documentElement.removeEventListener('pointerleave', onPointerLeave);
        document.removeEventListener('visibilitychange', onVisibility);
        if (canvas) canvas.remove();
        canvas = ctx = null;
        flakes = [];
        pointer = null;
    }

    function sync() {
        if (reducedMotion()) stop(); else start();
    }

    function init() {
        sync();
        if (motionQuery) {
            if (motionQuery.addEventListener) motionQuery.addEventListener('change', sync);
            else if (motionQuery.addListener) motionQuery.addListener(sync);
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
