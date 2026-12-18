/*
 * Winter snow (inspired by LeetCode's winter theme).
 *
 * Self-contained: include this one file and nothing else is needed.
 *   <script src="static/whimsy/snow/snow.js" defer></script>
 *
 * - Runs only from 1 Dec to 15 Jan.
 * - Tiny flakes fall across the page; they drift around the cursor while the
 *   mouse moves. A resting cursor has no effect. Touch devices: falling snow only.
 * - Flakes settle on the top edges of cards, buttons and images (SETTLE_ON)
 *   and slowly build up small rounded snow caps.
 * - Brushing a cap with the moving cursor clears it: the snow is thrown in
 *   the direction you moved, slows in the air, falls, and can land again.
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

    // Elements snow settles on (their top edge). Edit this list to change where.
    var SETTLE_ON = '.dashboard-card, .btn, .hero-dashboard img, .tech-tag, .project-image-placeholder';
    // Sticky/fixed bar at the top: settled snow is hidden underneath it.
    var STICKY_HEADER = '.dashboard-header';
    var MIN_SETTLE_WIDTH = 40;   // ignore elements narrower than this (px)
    var COL = 3;                 // width of one snow column (px)
    var MAX_CAP = 6;             // max snow height on an edge (px)
    var EDGE_TAPER = 14;         // caps round off over this distance at each end (px)

    // Brushing settled snow with the moving cursor knocks it loose.
    var CLEAR_RADIUS = 34;       // how close the cursor must pass to a cap (px)
    var GRAVITY = 0.06;          // loose snow's pull downward (px/frame²)
    var AIR_X = 0.96;            // horizontal air drag per frame
    var AIR_Y = 0.95;            // vertical air drag per frame (sets fall speed)
    var MAX_LOOSE = 400;         // cap on knocked-loose particles at once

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
        pushByPointer(f, step, p);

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

    // The moving cursor drags nearby snow along with it and parts it slightly.
    function pushByPointer(f, step, p, maxSpeed) {
        var cap = maxSpeed || MAX_PUSH;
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
                if (pushed > cap) {
                    f.vx *= cap / pushed;
                    f.vy *= cap / pushed;
                }
            }
        }
    }

    // ---------- settled snow ----------
    // Each target keeps its position in page coordinates (so it scrolls with the
    // page) and an array of snow heights, one per COL-wide column.
    var targets = [];
    var headerEl = null;
    var clipTop = 0;             // settled snow above this line (viewport) is hidden
    var lastScrollY = 0;
    var refreshTimer = 0;

    function capLimit(t, i) {
        var x = i * COL + COL / 2;
        var edge = Math.min(x, t.width - x);
        return MAX_CAP * Math.max(0, Math.min(1, edge / EDGE_TAPER));
    }

    function isFixed(el) {
        for (var n = el; n && n !== document.body; n = n.parentElement) {
            var p = getComputedStyle(n).position;
            if (p === 'fixed' || p === 'sticky') return true;
        }
        return false;
    }

    // Re-read element positions (after load, resize, collapses opening, etc.).
    function refreshTargets() {
        var els = document.querySelectorAll(SETTLE_ON);
        var next = [];
        var sy = window.scrollY;
        for (var i = 0; i < els.length; i++) {
            var el = els[i];
            var r = el.getBoundingClientRect();
            if (r.width < MIN_SETTLE_WIDTH || r.height <= 0 || isFixed(el)) continue;
            var cols = Math.max(1, Math.floor(r.width / COL));
            var old = null;
            for (var j = 0; j < targets.length; j++) {
                if (targets[j].el === el) { old = targets[j]; break; }
            }
            var t = { el: el, left: r.left, top: r.top + sy, width: r.width, h: null, any: false };
            if (old && old.h.length === cols) {
                t.h = old.h;           // same size: keep its snow
                t.any = old.any;
            } else {
                t.h = new Float32Array(cols);
                if (old && old.any) {  // resized: stretch the old snow to fit
                    for (var c = 0; c < cols; c++) {
                        t.h[c] = Math.min(old.h[Math.floor(c * old.h.length / cols)], capLimit(t, c));
                    }
                    t.any = true;
                }
            }
            next.push(t);
        }
        targets = next;
        updateClip();
    }

    function updateClip() {
        clipTop = 0;
        if (headerEl) {
            var hr = headerEl.getBoundingClientRect();
            if (hr.bottom > 0) clipTop = hr.bottom;
        }
    }

    function deposit(t, c, amount) {
        // Spread the flake over a few neighbouring columns for a soft shape.
        for (var k = -5; k <= 5; k++) {
            var i = c + k;
            if (i < 0 || i >= t.h.length) continue;
            var w = Math.exp(-(k * k) / 8);
            t.h[i] = Math.min(t.h[i] + amount * w, capLimit(t, i));
        }
        t.any = true;
    }

    // Returns true if the particle landed on a cap (its snow is added there).
    function landOn(f, prevY, sy, scrollDelta, h) {
        if (f.y <= prevY || Math.abs(scrollDelta) > 8) return false;
        for (var i = 0; i < targets.length; i++) {
            var t = targets[i];
            if (t === f.src) continue; // knocked-off snow doesn't fall back on its own cap
            var left = t.left - window.scrollX;
            if (f.x < left || f.x >= left + t.width) continue;
            var c = Math.floor((f.x - left) / COL);
            if (c < 0 || c >= t.h.length) continue;
            var surfNow = t.top - sy - t.h[c];
            var surfPrev = surfNow + scrollDelta;
            if (surfNow <= clipTop || surfNow > h) continue;
            if (prevY <= surfPrev && f.y >= surfNow) {
                deposit(t, c, f.r * 0.6);
                return true;
            }
        }
        return false;
    }

    // ---------- knocking settled snow loose ----------
    var loose = [];

    // Where the moving cursor brushes a cap, remove that snow and throw it
    // in the cursor's direction with a small upward puff.
    function clearByCursor(sy) {
        if (!pointer) return;
        var p = pointer;
        var speed = Math.hypot(p.vx, p.vy);
        if (speed < MIN_POINTER_SPEED) return;
        var strength = Math.min(1, speed / 6);

        for (var i = 0; i < targets.length; i++) {
            var t = targets[i];
            if (!t.any) continue;
            var top = t.top - sy;
            if (top <= clipTop || Math.abs(p.y - top) > CLEAR_RADIUS + MAX_CAP) continue;
            var left = t.left - window.scrollX;
            var c0 = Math.max(0, Math.floor((p.x - CLEAR_RADIUS - left) / COL));
            var c1 = Math.min(t.h.length - 1, Math.ceil((p.x + CLEAR_RADIUS - left) / COL));
            for (var c = c0; c <= c1; c++) {
                if (t.h[c] < 0.05) continue;
                var x = left + c * COL + COL / 2;
                var y = top - t.h[c] / 2;
                var dist = Math.hypot(x - p.x, y - p.y);
                if (dist >= CLEAR_RADIUS) continue;
                var take = t.h[c] * Math.min(1, (1 - dist / CLEAR_RADIUS) * 1.6 * strength);
                t.h[c] -= take;
                t.acc = (t.acc || 0) + take;
                // Roughly one loose particle per 1.5px of snow removed.
                while (t.acc >= 1.5) {
                    t.acc -= 1.5;
                    if (loose.length >= MAX_LOOSE) continue;
                    var kick = 0.5 + Math.random() * 0.45;
                    var q = {
                        x: x + (Math.random() - 0.5) * COL,
                        y: top - t.h[c] - Math.random() * 2,
                        r: 0.5 + Math.random() * 0.7,
                        vx: p.vx * kick + (Math.random() - 0.5) * 0.9,
                        vy: p.vy * kick * 0.5 - (0.5 + Math.random() * 1.2),
                        phase: Math.random() * Math.PI * 2,
                        alpha: 0.5 + Math.random() * 0.45,
                        age: 0,
                        src: t
                    };
                    var sp = Math.hypot(q.vx, q.vy);
                    if (sp > 5) { q.vx *= 5 / sp; q.vy *= 5 / sp; }
                    loose.push(q);
                }
            }
        }
    }

    // Loose snow: thrown, slowed by air, pulled down by gravity, then drifts
    // and sways like a normal flake. It can land on caps below.
    function stepLoose(q, step, time, p) {
        pushByPointer(q, step, p, 5);
        q.vy += GRAVITY * step;
        q.vx *= Math.pow(AIR_X, step);
        q.vy *= Math.pow(AIR_Y, step);
        q.age += step;
        var sway = Math.sin(time / 1400 + q.phase) * 0.25 * Math.min(1, q.age / 60);
        q.x += (q.vx + sway) * step;
        q.y += q.vy * step;
    }

    function drawSettled(sy, dark) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, clipTop, w, h - clipTop);
        ctx.clip();
        // Light mode: pale blue-white so the snow reads against the white page.
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.95)' : '#eaf2fc';
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.5)' : 'rgba(0,102,204,0.3)';
        ctx.lineWidth = 1;
        for (var i = 0; i < targets.length; i++) {
            var t = targets[i];
            if (!t.any) continue;
            var top = t.top - sy;
            if (top < clipTop - MAX_CAP || top > h + MAX_CAP) continue;
            var left = t.left - window.scrollX;
            // Smooth curve through the column heights (midpoint quadratics).
            ctx.beginPath();
            ctx.moveTo(left, top);
            var px = left, py = top;
            for (var c = 0; c < t.h.length; c++) {
                var cx = left + c * COL + COL / 2, cy = top - t.h[c];
                ctx.quadraticCurveTo(px, py, (px + cx) / 2, (py + cy) / 2);
                px = cx; py = cy;
            }
            ctx.quadraticCurveTo(px, py, left + t.width, top);
            ctx.fill(); // fill closes the shape along the element's edge

            // Outline only where there is snow, so bare edges stay untouched.
            ctx.beginPath();
            var drawing = false, lx = 0, ly = 0;
            for (var s = 0; s < t.h.length; s++) {
                var x = left + s * COL + COL / 2, y = top - t.h[s];
                if (t.h[s] > 0.5) {
                    if (drawing) ctx.quadraticCurveTo(lx, ly, (lx + x) / 2, (ly + y) / 2);
                    else { ctx.moveTo(x, y); drawing = true; }
                    lx = x; ly = y;
                } else {
                    if (drawing) ctx.lineTo(lx, ly);
                    drawing = false;
                }
            }
            if (drawing) ctx.lineTo(lx, ly);
            ctx.stroke();
        }
        ctx.restore();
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

        var sy = window.scrollY;
        var scrollDelta = sy - lastScrollY;
        lastScrollY = sy;
        if (scrollDelta !== 0) updateClip();

        clearByCursor(sy);
        drawSettled(sy, dark);

        for (var i = 0; i < flakes.length; i++) {
            var f = flakes[i];
            var prevY = f.y;
            stepFlake(f, step, now, w, h, pointer);
            if (landOn(f, prevY, sy, scrollDelta, h)) {
                var n = makeFlake(w, h, true); // recycle at the top
                f.x = n.x; f.y = n.y; f.vx = 0; f.vy = 0;
                continue;
            }
            ctx.beginPath();
            ctx.fillStyle = 'rgba(' + rgb + ',' + (f.alpha * alphaScale) + ')';
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }

        // Loose snow knocked off caps. Removed when it lands or leaves the screen.
        for (var j = loose.length - 1; j >= 0; j--) {
            var q = loose[j];
            var qPrevY = q.y;
            stepLoose(q, step, now, pointer);
            if (landOn(q, qPrevY, sy, scrollDelta, h) ||
                q.y > h + 10 || q.x < -20 || q.x > w + 20) {
                loose[j] = loose[loose.length - 1];
                loose.pop();
                continue;
            }
            ctx.beginPath();
            ctx.fillStyle = 'rgba(' + rgb + ',' + (q.alpha * alphaScale) + ')';
            ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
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
        headerEl = document.querySelector(STICKY_HEADER);
        lastScrollY = window.scrollY;
        resize();
        refreshTargets();
        refreshTimer = setInterval(refreshTargets, 1000); // catch layout changes
        startLoop();
        window.addEventListener('resize', resize);
        window.addEventListener('resize', refreshTargets);
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        document.documentElement.addEventListener('pointerleave', onPointerLeave);
        document.addEventListener('visibilitychange', onVisibility);
    }

    function stop() {
        if (!running) return;
        running = false;
        stopLoop();
        clearInterval(refreshTimer);
        refreshTimer = 0;
        targets = [];
        loose = [];
        window.removeEventListener('resize', resize);
        window.removeEventListener('resize', refreshTargets);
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
