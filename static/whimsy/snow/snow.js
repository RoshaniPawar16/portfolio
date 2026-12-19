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
 * - Caps keep natural slopes (snow steeper than MAX_SLOPE slides sideways)
 *   and extra snow at the rounded ends spills off the edge and falls.
 * - Brushing a cap with the moving cursor clears it: the snow is thrown in
 *   the direction you moved, slows in the air, falls, and can land again.
 *   The cursor's whole path is swept, so fast swipes don't skip gaps.
 *
 * Techniques adapted from open-source snow that settles:
 *   angle of repose: viroforg/obsidian-let-it-snow
 *   path-swept brushing: artashesmikoyan-lgtm/snowfall-overlay
 *   gradient caps with a rim: EduardDanilov/snowfall
 * - A tiny tree in the bottom-left toggles it (like LeetCode): Font Awesome's
 *   tree with twinkling lights and a star, snowy when on, plain when off;
 *   hover says "Don't let it snow" / "Let it snow". On click it spins, and its
 *   snow falls off (or drops back on). The choice is remembered in this browser.
 * - Never blocks clicks (pointer-events: none).
 * - Starts off for visitors with "reduce motion" on (the tree can still turn
 *   it on). Pauses while the tab is hidden.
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
    var MAX_CAP = 9;             // max snow height on an edge (px)
    var EDGE_TAPER = 27;         // caps round off over this distance at each end (px)
    var MAX_SLOPE = 1.0;         // max height step between columns; steeper snow slides

    // Brushing settled snow with the moving cursor knocks it loose.
    var BRUSH = 14;              // half-width of the cursor's "brush" (px)
    var TOUCH_ABOVE = 4;         // cursor counts as touching this far above the snow (px)
    var TOUCH_BELOW = 16;        // ...and this far below the element's top edge (px)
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
            t.h[i] += amount * w; // relaxSnow() keeps it within the cap's shape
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

    var brushFrom = null;        // cursor position at the previous frame

    function addLoose(x, y, vx, vy, src) {
        if (loose.length >= MAX_LOOSE) return;
        var sp = Math.hypot(vx, vy);
        if (sp > 5) { vx *= 5 / sp; vy *= 5 / sp; }
        loose.push({
            x: x, y: y, vx: vx, vy: vy,
            r: 0.5 + Math.random() * 0.7,
            phase: Math.random() * Math.PI * 2,
            alpha: 0.5 + Math.random() * 0.45,
            age: 0,
            src: src
        });
    }

    // Sweep the whole path the cursor travelled since the last frame (so fast
    // swipes don't skip gaps). Where it actually touches a cap, remove that
    // snow and throw it the way the cursor was moving, with a small upward puff.
    function clearByCursor(sy, step) {
        if (!pointer) { brushFrom = null; return; }
        var to = { x: pointer.x, y: pointer.y };
        var from = brushFrom || to;
        brushFrom = to;
        var dx = to.x - from.x, dy = to.y - from.y;
        var dist = Math.hypot(dx, dy);
        var speed = dist / Math.max(step, 0.1);          // px per frame
        if (speed < MIN_POINTER_SPEED || dist > 400) return;
        var strength = Math.min(1, speed / 6);
        var ux = dx / dist, uy = dy / dist;
        var samples = Math.max(1, Math.ceil(dist / 6));

        for (var i = 0; i < targets.length; i++) {
            var t = targets[i];
            if (!t.any) continue;
            var top = t.top - sy;
            if (top <= clipTop) continue;
            if (Math.max(from.y, to.y) < top - MAX_CAP - TOUCH_ABOVE ||
                Math.min(from.y, to.y) > top + TOUCH_BELOW) continue;
            var left = t.left - window.scrollX;

            for (var s = 0; s <= samples; s++) {
                var bx = from.x + dx * s / samples;
                var by = from.y + dy * s / samples;
                if (by > top + TOUCH_BELOW) continue;
                var c0 = Math.max(0, Math.floor((bx - BRUSH - left) / COL));
                var c1 = Math.min(t.h.length - 1, Math.ceil((bx + BRUSH - left) / COL));
                for (var c = c0; c <= c1; c++) {
                    if (t.h[c] < 0.05) continue;
                    if (by < top - t.h[c] - TOUCH_ABOVE) continue; // passing above, not touching
                    var cx = left + c * COL + COL / 2;
                    var near = 1 - Math.abs(cx - bx) / BRUSH;
                    if (near <= 0) continue;
                    var take = t.h[c] * Math.min(1, near * 1.5 * strength);
                    t.h[c] -= take;
                    t.acc = (t.acc || 0) + take;
                    // Roughly one loose particle per 1.5px of snow removed.
                    while (t.acc >= 1.5) {
                        t.acc -= 1.5;
                        var kick = speed * (0.45 + Math.random() * 0.45);
                        addLoose(cx + (Math.random() - 0.5) * COL,
                            top - t.h[c] - Math.random() * 2,
                            ux * kick + (Math.random() - 0.5) * 0.9,
                            uy * kick * 0.5 - (0.5 + Math.random() * 1.2),
                            t);
                    }
                }
            }
        }
    }

    // Angle of repose: snow steeper than MAX_SLOPE slides to the lower side,
    // so caps keep soft natural slopes and cleared gaps fill in gently.
    // Snow that slides past the rounded ends spills off the edge and falls.
    function relaxSnow(sy) {
        for (var i = 0; i < targets.length; i++) {
            var t = targets[i];
            if (!t.any) continue;
            var hs = t.h, n = hs.length;
            t.ltr = !t.ltr;
            for (var k = 0; k < n - 1; k++) {
                var a = t.ltr ? k : n - 2 - k;
                var d = hs[a] - hs[a + 1];
                if (d > MAX_SLOPE || d < -MAX_SLOPE) {
                    var move = (Math.abs(d) - MAX_SLOPE) * 0.5 * (d > 0 ? 1 : -1);
                    hs[a] -= move;
                    hs[a + 1] += move;
                }
            }
            var endCols = Math.ceil(EDGE_TAPER / COL);
            var top = t.top - sy;
            var left = t.left - window.scrollX;
            for (var c = 0; c < n; c++) {
                var lim = capLimit(t, c);
                if (hs[c] <= lim) continue;
                var extra = hs[c] - lim;
                hs[c] = lim;
                // Only snow near the ends spills off; elsewhere it just packs down.
                var side = c < endCols ? -1 : (c >= n - endCols ? 1 : 0);
                if (!side) continue;
                t.spill = (t.spill || 0) + extra;
                if (t.spill >= 1.5 && top > clipTop && top < h) {
                    t.spill -= 1.5;
                    addLoose(side < 0 ? left - 1 : left + t.width + 1,
                        top - 1 - Math.random() * 2,
                        side * (0.15 + Math.random() * 0.35),
                        0.1 + Math.random() * 0.3,
                        t);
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
        // Bright on top, slightly shaded at the base, with a crisp rim.
        // Light mode is tinted blue so the snow reads against the white page.
        var topColor = '#ffffff';
        var baseColor = dark ? '#c9d6e6' : '#d6e5f7';
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.9)' : 'rgba(0,102,204,0.28)';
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
            var grad = ctx.createLinearGradient(0, top - MAX_CAP, 0, top);
            grad.addColorStop(0, topColor);
            grad.addColorStop(1, baseColor);
            ctx.fillStyle = grad;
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

        clearByCursor(sy, step);
        relaxSnow(sy);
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
        brushFrom = null;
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

    // ---------- the tree toggle (bottom-left) ----------
    // A tiny pine tree. Snowy when snow is on, plain when it's off.
    // Hover/focus shows "Don't let it snow" / "Let it snow"; click toggles.
    var STORAGE_KEY = 'snowfall';
    var enabled = true;
    var tree = null;

    function readPref() {
        try {
            var v = localStorage.getItem(STORAGE_KEY);
            if (v === 'on') return true;
            if (v === 'off') return false;
        } catch (e) { /* storage blocked */ }
        return !reducedMotion(); // no saved choice: off for "reduce motion"
    }

    function savePref(on) {
        try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch (e) { /* ignore */ }
    }

    // Tree shape: Font Awesome Free 6.5.1 "tree" icon (fa-solid fa-tree), the icon set
    // this site already loads. Font Awesome Free icons: CC BY 4.0,
    // https://fontawesome.com/license/free. Copyright 2023 Fonticons, Inc.
    // Lights, star and snow are drawn on top in the same 448x512 coordinates.
    var TREE_SVG =
        '<svg viewBox="-20 -70 488 600" width="28" height="34" aria-hidden="true" focusable="false">' +
        '<defs><linearGradient id="snowTreeGreen" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#3fae6a"/><stop offset="1" stop-color="#1f7a46"/></linearGradient></defs>' +
        '<path fill="url(#snowTreeGreen)" d="M210.6 5.9L62 169.4c-3.9 4.2-6 9.8-6 15.5C56 197.7 66.3 208 79.1 208H104L30.6 281.4c-4.2 4.2-6.6 10-6.6 16C24 309.9 34.1 320 46.6 320H80L5.4 409.5C1.9 413.7 0 419 0 424.5c0 13 10.5 23.5 23.5 23.5H192v32c0 17.7 14.3 32 32 32s32-14.3 32-32V448H424.5c13 0 23.5-10.5 23.5-23.5c0-5.5-1.9-10.8-5.4-15L368 320h33.4c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L344 208h24.9c12.7 0 23.1-10.3 23.1-23.1c0-5.7-2.1-11.3-6-15.5L237.4 5.9C234 2.1 229.1 0 224 0s-10 2.1-13.4 5.9z"/>' +
        '<rect x="192" y="452" width="64" height="58" rx="14" fill="#8a5a3b"/>' +
        '<circle class="st-light" style="--d:0.00s" cx="206" cy="100" r="21" fill="#ff4d4d"/>' +
        '<circle class="st-light" style="--d:0.37s" cx="250" cy="138" r="21" fill="#ffd23f"/>' +
        '<circle class="st-light" style="--d:0.74s" cx="176" cy="168" r="21" fill="#4dabff"/>' +
        '<circle class="st-light" style="--d:1.11s" cx="292" cy="186" r="21" fill="#ff7ad9"/>' +
        '<circle class="st-light" style="--d:1.48s" cx="118" cy="262" r="21" fill="#ffd23f"/>' +
        '<circle class="st-light" style="--d:0.25s" cx="196" cy="290" r="21" fill="#ff4d4d"/>' +
        '<circle class="st-light" style="--d:0.62s" cx="282" cy="270" r="21" fill="#7dff9a"/>' +
        '<circle class="st-light" style="--d:0.99s" cx="352" cy="300" r="21" fill="#4dabff"/>' +
        '<circle class="st-light" style="--d:1.36s" cx="74" cy="412" r="21" fill="#ff7ad9"/>' +
        '<circle class="st-light" style="--d:0.13s" cx="156" cy="382" r="21" fill="#4dabff"/>' +
        '<circle class="st-light" style="--d:0.50s" cx="238" cy="414" r="21" fill="#ffd23f"/>' +
        '<circle class="st-light" style="--d:0.87s" cx="318" cy="388" r="21" fill="#ff4d4d"/>' +
        '<circle class="st-light" style="--d:1.24s" cx="394" cy="420" r="21" fill="#7dff9a"/>' +
        '<g class="st-snow-all" fill="#ffffff" stroke="#c9d9ec" stroke-width="6">' +
        '<path class="st-snow" style="--i:0;--r:12deg" d="M184 58 L224 14 L264 58 Q244 72 224 62 Q204 72 184 58 Z"/>' +
        '<path class="st-snow" style="--i:1;--r:-12deg" d="M60 208 Q80 178 112 190 Q144 168 178 186 Q210 166 242 186 Q274 168 306 190 Q336 174 362 190 Q384 186 390 208 Q330 226 290 214 Q250 230 210 214 Q170 230 130 214 Q96 226 60 208 Z"/>' +
        '<path class="st-snow" style="--i:2;--r:12deg" d="M26 320 Q52 290 88 302 Q126 280 166 298 Q206 278 246 298 Q286 280 324 300 Q360 286 394 302 Q418 298 424 320 Q360 340 316 326 Q270 344 224 326 Q178 344 132 326 Q86 340 26 320 Z"/>' +
        '<path class="st-snow" style="--i:3;--r:-12deg" d="M2 448 Q34 416 76 430 Q120 406 166 426 Q212 404 258 426 Q304 406 348 428 Q394 412 446 448 Q380 470 330 454 Q280 474 224 456 Q168 474 118 454 Q66 470 2 448 Z"/>' +
        '<path class="st-snow" style="--i:4;--r:12deg" d="M110 510 Q224 478 338 510 Q224 520 110 510 Z"/>' +
        '</g>' +
        '<path class="st-star" fill="#ffcc33" stroke="#e0a800" stroke-width="6" d="M224.0,-78.0 L236.3,-45.0 L271.6,-43.5 L244.0,-21.5 L253.4,12.5 L224.0,-7.0 L194.6,12.5 L204.0,-21.5 L176.4,-43.5 L211.7,-45.0 Z"/>' +
        '</svg>';

    var TREE_CSS =
        '.snow-tree{position:fixed;left:16px;bottom:16px;z-index:1000;width:40px;height:40px;' +
        'padding:0;margin:0;border:0;border-radius:8px;background:transparent;cursor:pointer;' +
        'display:flex;align-items:center;justify-content:center;transition:transform .2s ease;perspective:160px;}' +
        '.snow-tree:hover{transform:translateY(-2px);}' +
        '.snow-tree:focus-visible{outline:2px solid #0066cc;outline-offset:2px;}' +
        '.snow-tree svg{overflow:visible;}' +
        // spin horizontally on click
        '.snow-tree.is-spinning svg{animation:st-spin .7s ease-in-out;}' +
        '@keyframes st-spin{from{transform:rotateY(0)}to{transform:rotateY(360deg)}}' +
        // twinkling lights
        '.snow-tree .st-light{animation:st-twinkle 1.6s ease-in-out infinite;animation-delay:var(--d);}' +
        '@keyframes st-twinkle{0%,100%{opacity:1}50%{opacity:.35}}' +
        // snow: each piece falls off (turning off) or drops into place (turning on)
        '.snow-tree .st-snow{transform-box:fill-box;transform-origin:center;}' +
        '.snow-tree.is-off .st-snow{opacity:0;}' +
        '.snow-tree.is-shedding .st-snow{animation:st-fall .75s ease-in forwards;animation-delay:calc(var(--i) * 70ms);}' +
        '@keyframes st-fall{0%{transform:none;opacity:1}100%{transform:translateY(260px) rotate(var(--r));opacity:0}}' +
        '.snow-tree.is-settling .st-snow{animation:st-settle .6s ease-out backwards;animation-delay:calc((4 - var(--i)) * 70ms);}' +
        '@keyframes st-settle{0%{transform:translateY(-120px);opacity:0}100%{transform:none;opacity:1}}' +
        '@media (prefers-reduced-motion:reduce){.snow-tree svg,.snow-tree .st-light,.snow-tree .st-snow{animation:none!important;}}' +
        '.snow-tree::after{content:attr(data-tip);position:absolute;left:calc(100% + 8px);top:50%;' +
        'transform:translateY(-50%);white-space:nowrap;padding:5px 9px;border-radius:6px;' +
        'background:#1f2328;color:#fff;font:500 12px/1.2 system-ui,-apple-system,sans-serif;' +
        'opacity:0;pointer-events:none;transition:opacity .15s ease;}' +
        '.snow-tree:hover::after,.snow-tree:focus-visible::after{opacity:1;}' +
        '[data-theme="dark"] .snow-tree::after{background:#f0f2f5;color:#111;}' +
        '@media (hover:none){.snow-tree::after{display:none;}}' +
        '@media (max-width:768px){.snow-tree{left:10px;bottom:10px;}}';

    function updateTree() {
        if (!tree) return;
        var tip = enabled ? "Don't let it snow" : 'Let it snow';
        tree.setAttribute('data-tip', tip);
        tree.setAttribute('aria-label', tip);
        tree.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        if (!treeBusy) tree.classList.toggle('is-off', !enabled);
    }

    // Click animation: the tree spins once; turning snow off, its snow falls
    // off piece by piece; turning it on, snow drops back onto the branches.
    var treeBusy = false;
    var SPIN_MS = 1100; // long enough for the spin and the last snow piece

    function animateTree(turningOn) {
        treeBusy = true;
        tree.classList.remove('is-spinning', 'is-shedding', 'is-settling');
        void tree.offsetWidth; // restart the CSS animations
        tree.classList.add('is-spinning');
        if (turningOn) {
            tree.classList.remove('is-off');
            tree.classList.add('is-settling');
        } else {
            tree.classList.add('is-shedding');
        }
        setTimeout(function () {
            tree.classList.remove('is-spinning', 'is-shedding', 'is-settling');
            treeBusy = false;
            tree.classList.toggle('is-off', !enabled);
        }, reducedMotion() ? 0 : SPIN_MS);
    }

    function addTree() {
        var style = document.createElement('style');
        style.textContent = TREE_CSS;
        document.head.appendChild(style);
        tree = document.createElement('button');
        tree.type = 'button';
        tree.className = 'snow-tree';
        tree.innerHTML = TREE_SVG;
        tree.addEventListener('click', function () {
            if (treeBusy) return; // let the current animation finish
            enabled = !enabled;
            savePref(enabled);
            animateTree(enabled);
            sync();
        });
        document.body.appendChild(tree);
    }

    function sync() {
        if (enabled) start(); else stop();
        updateTree();
    }

    function init() {
        enabled = readPref();
        addTree();
        sync();
        // If "reduce motion" changes and the visitor never chose, follow it.
        if (motionQuery) {
            var onChange = function () {
                var saved = null;
                try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
                if (saved !== 'on' && saved !== 'off') { enabled = !reducedMotion(); sync(); }
            };
            if (motionQuery.addEventListener) motionQuery.addEventListener('change', onChange);
            else if (motionQuery.addListener) motionQuery.addListener(onChange);
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
