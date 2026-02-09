/**
 * Garden — Interactive Plant Parade
 * A delightful footer element where visitors draw simple plants/flowers
 * on a small canvas and plant them in a garden that scrolls across
 * a nature-themed gradient background.
 *
 * Inspired by gradient.horse by Michail Rybakov
 * https://gradient.horse
 */
(function () {
    'use strict';

    // =============================================
    // CONSTANTS
    // =============================================
    var STORAGE_KEY = 'garden_drawings';
    var MAX_STORED_DRAWINGS = 50;
    var PARADE_SPEED = 0.4;             // px per frame at 60fps (gentle drift)
    var SPRITE_GROUND_Y_RATIO = 0.98;   // plants rooted at very bottom of canvas
    var SPRITE_SPACING = 120;            // px between plants in parade
    var SWAY_DURATION = 800;             // ms for sway animation on click
    var SWAY_ANGLE = 0.12;              // radians max tilt
    var GROW_SCALE = 1.2;               // max scale during grow animation
    var CANVAS_SCALE = window.devicePixelRatio || 1;
    var STROKE_WIDTH = 3;
    var ERASER_WIDTH = 14;

    // =============================================
    // STATE
    // =============================================
    var sprites = [];           // PlantSprite instances in the garden
    var storedPaths = [];       // Raw drawing data from localStorage
    var currentStrokes = [];    // Strokes on the user's drawing canvas
    var isDrawing = false;
    var currentTool = 'pen';
    var currentColor = '#2d6a4f';   // garden green default
    var animFrameId = null;
    var lastTime = 0;

    // DOM references
    var paradeCanvas, paradeCtx;
    var drawingCanvas, drawingCtx;
    var colorPicker;

    // =============================================
    // PLANT SPRITE CLASS
    // =============================================

    /**
     * Represents one plant/flower in the garden parade.
     * Pre-renders strokes to an offscreen canvas for fast blitting.
     * Supports sway (rotation) and grow (scale) on click.
     */
    function PlantSprite(pathData, x) {
        this.data = pathData;
        this.x = x;
        this.width = 65;
        this.height = 65;
        this.baseY = 0;
        this.y = 0;

        // Sway animation state
        this.swayAngle = 0;
        this.swayStart = 0;
        this.isSwaying = false;

        // Grow animation state
        this.scale = 1;
        this.growStart = 0;
        this.isGrowing = false;

        // Gentle idle sway — each plant gets a random phase offset
        this.idlePhase = Math.random() * Math.PI * 2;
        this.idleSpeed = 0.8 + Math.random() * 0.4; // slightly different speeds

        this.offscreen = null;
        this._renderOffscreen();
    }

    PlantSprite.prototype._renderOffscreen = function () {
        this.offscreen = document.createElement('canvas');
        var s = Math.max(CANVAS_SCALE, 2);
        this.offscreen.width = this.width * s;
        this.offscreen.height = this.height * s;
        var ctx = this.offscreen.getContext('2d');
        ctx.scale(s, s);
        renderStrokes(ctx, this.data.strokes, this.width, this.height);
    };

    /** Trigger sway + grow on click */
    PlantSprite.prototype.interact = function () {
        if (this.isSwaying) return;
        this.isSwaying = true;
        this.isGrowing = true;
        this.swayStart = performance.now();
        this.growStart = performance.now();
    };

    PlantSprite.prototype.update = function (now) {
        // Clicked sway animation (damped oscillation)
        if (this.isSwaying) {
            var elapsed = now - this.swayStart;
            var progress = Math.min(elapsed / SWAY_DURATION, 1);
            // Damped sine wave: 2 full oscillations, decaying amplitude
            var damping = 1 - progress;
            this.swayAngle = Math.sin(progress * Math.PI * 4) * SWAY_ANGLE * damping;
            if (progress >= 1) {
                this.isSwaying = false;
                this.swayAngle = 0;
            }
        }

        // Clicked grow animation (quick scale up then back)
        if (this.isGrowing) {
            var ge = now - this.growStart;
            var gp = Math.min(ge / (SWAY_DURATION * 0.6), 1);
            // Smooth bump: sine curve for scale
            this.scale = 1 + (GROW_SCALE - 1) * Math.sin(gp * Math.PI);
            if (gp >= 1) {
                this.isGrowing = false;
                this.scale = 1;
            }
        }

        this.y = this.baseY;
    };

    PlantSprite.prototype.draw = function (ctx, now) {
        // Gentle idle sway (very subtle)
        var idleSway = Math.sin(now * 0.001 * this.idleSpeed + this.idlePhase) * 0.03;
        var totalAngle = this.swayAngle + idleSway;

        ctx.save();
        // Translate to the bottom-center of the sprite (root of the plant)
        var cx = this.x + this.width / 2;
        var cy = this.y + this.height;
        ctx.translate(cx, cy);
        ctx.rotate(totalAngle);
        ctx.scale(this.scale, this.scale);
        // Draw the sprite anchored at bottom-center
        ctx.drawImage(
            this.offscreen,
            0, 0, this.offscreen.width, this.offscreen.height,
            -this.width / 2, -this.height, this.width, this.height
        );
        ctx.restore();
    };

    PlantSprite.prototype.containsPoint = function (px, py) {
        return px >= this.x - 5 && px <= this.x + this.width + 5 &&
               py >= this.y - 10 && py <= this.y + this.height + 10;
    };

    // =============================================
    // STROKE RENDERING (shared by drawing canvas & sprites)
    // =============================================

    /**
     * Renders an array of strokes to a canvas context.
     * Stroke points are normalized (0–1), scaled to width × height.
     */
    function renderStrokes(ctx, strokes, w, h) {
        for (var s = 0; s < strokes.length; s++) {
            var stroke = strokes[s];
            if (stroke.points.length < 2) continue;

            ctx.beginPath();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            if (stroke.tool === 'eraser' || stroke.color === 'eraser') {
                ctx.globalCompositeOperation = 'destination-out';
                ctx.lineWidth = stroke.width;
            } else {
                ctx.globalCompositeOperation = 'source-over';
                ctx.strokeStyle = stroke.color;
                ctx.lineWidth = stroke.width;
            }

            var first = stroke.points[0];
            ctx.moveTo(first.x * w, first.y * h);
            for (var i = 1; i < stroke.points.length; i++) {
                var p = stroke.points[i];
                ctx.lineTo(p.x * w, p.y * h);
            }
            ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
    }

    // =============================================
    // CANVAS SETUP
    // =============================================

    /** Configure a canvas for high-DPI rendering */
    function setupHiDPI(canvas, ctx) {
        var rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * CANVAS_SCALE;
        canvas.height = rect.height * CANVAS_SCALE;
        ctx.scale(CANVAS_SCALE, CANVAS_SCALE);
    }

    /** Resize the parade canvas and reposition sprite baselines */
    function resizeParade() {
        var rect = paradeCanvas.getBoundingClientRect();
        paradeCanvas.width = rect.width * CANVAS_SCALE;
        paradeCanvas.height = rect.height * CANVAS_SCALE;
        paradeCtx.setTransform(1, 0, 0, 1, 0, 0);
        paradeCtx.scale(CANVAS_SCALE, CANVAS_SCALE);

        var groundY = rect.height * SPRITE_GROUND_Y_RATIO;
        for (var i = 0; i < sprites.length; i++) {
            sprites[i].baseY = groundY - sprites[i].height;
        }
    }

    // =============================================
    // DRAWING CANVAS — USER INPUT
    // =============================================

    function getPos(e) {
        var rect = drawingCanvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function getTouchPos(e) {
        var t = e.touches[0];
        var rect = drawingCanvas.getBoundingClientRect();
        return { x: t.clientX - rect.left, y: t.clientY - rect.top };
    }

    function beginStroke(pos) {
        var rect = drawingCanvas.getBoundingClientRect();
        isDrawing = true;
        currentStrokes.push({
            points: [{ x: pos.x / rect.width, y: pos.y / rect.height }],
            color: currentTool === 'eraser' ? 'eraser' : currentColor,
            width: currentTool === 'eraser' ? ERASER_WIDTH : STROKE_WIDTH,
            tool: currentTool
        });
    }

    function continueStroke(pos) {
        if (!isDrawing) return;
        var rect = drawingCanvas.getBoundingClientRect();
        var stroke = currentStrokes[currentStrokes.length - 1];
        stroke.points.push({ x: pos.x / rect.width, y: pos.y / rect.height });
        redrawDrawing();
    }

    function endStroke() {
        isDrawing = false;
    }

    function redrawDrawing() {
        var rect = drawingCanvas.getBoundingClientRect();
        drawingCtx.clearRect(0, 0, rect.width, rect.height);
        renderStrokes(drawingCtx, currentStrokes, rect.width, rect.height);
    }

    function bindDrawingEvents() {
        // Mouse
        drawingCanvas.addEventListener('mousedown', function (e) { beginStroke(getPos(e)); });
        drawingCanvas.addEventListener('mousemove', function (e) { continueStroke(getPos(e)); });
        drawingCanvas.addEventListener('mouseup', endStroke);
        drawingCanvas.addEventListener('mouseleave', endStroke);

        // Touch
        drawingCanvas.addEventListener('touchstart', function (e) {
            e.preventDefault();
            beginStroke(getTouchPos(e));
        }, { passive: false });
        drawingCanvas.addEventListener('touchmove', function (e) {
            e.preventDefault();
            continueStroke(getTouchPos(e));
        }, { passive: false });
        drawingCanvas.addEventListener('touchend', endStroke);
        drawingCanvas.addEventListener('touchcancel', endStroke);
    }

    // =============================================
    // TOOL & UI EVENTS
    // =============================================

    function bindToolEvents() {
        var toolBtns = document.querySelectorAll('.fz-tool-btn[data-tool]');
        toolBtns.forEach(function (btn) {
            btn.addEventListener('click', function () {
                toolBtns.forEach(function (b) { b.classList.remove('active'); });
                btn.classList.add('active');
                currentTool = btn.dataset.tool;
            });
        });

        colorPicker = document.getElementById('fzDrawColor');
        if (colorPicker) {
            colorPicker.addEventListener('input', function (e) {
                currentColor = e.target.value;
                currentTool = 'pen';
                toolBtns.forEach(function (b) { b.classList.remove('active'); });
                var penBtn = document.querySelector('.fz-tool-btn[data-tool="pen"]');
                if (penBtn) penBtn.classList.add('active');
            });
        }

        var clearBtn = document.getElementById('fzClearCanvas');
        if (clearBtn) {
            clearBtn.addEventListener('click', function () {
                currentStrokes = [];
                redrawDrawing();
            });
        }

        var undoBtn = document.getElementById('fzUndoStroke');
        if (undoBtn) {
            undoBtn.addEventListener('click', function () {
                currentStrokes.pop();
                redrawDrawing();
            });
        }

        var submitBtn = document.getElementById('fzSubmitDrawing');
        if (submitBtn) {
            submitBtn.addEventListener('click', submitDrawing);
        }
    }

    // =============================================
    // SUBMIT DRAWING TO GARDEN
    // =============================================

    function submitDrawing() {
        if (currentStrokes.length === 0) return;

        var drawingData = {
            id: 'd_' + Date.now(),
            strokes: JSON.parse(JSON.stringify(currentStrokes)),
            createdAt: Date.now(),
            width: 140,
            height: 140
        };

        // Persist
        storedPaths.push(drawingData);
        if (storedPaths.length > MAX_STORED_DRAWINGS) {
            storedPaths.shift();
        }
        saveDrawings();

        // Add to parade
        addSpriteToParade(drawingData);

        // Clear canvas
        currentStrokes = [];
        redrawDrawing();

        // Garden-themed feedback
        var btn = document.getElementById('fzSubmitDrawing');
        if (btn) {
            var orig = btn.innerHTML;
            btn.textContent = 'planted!';
            setTimeout(function () { btn.innerHTML = orig; }, 1200);
        }
    }

    // =============================================
    // PARADE MANAGEMENT
    // =============================================

    function populateParade() {
        sprites = [];
        var canvasW = paradeCanvas.getBoundingClientRect().width;
        var groundY = paradeCanvas.getBoundingClientRect().height * SPRITE_GROUND_Y_RATIO;

        for (var i = 0; i < storedPaths.length; i++) {
            var sp = new PlantSprite(storedPaths[i], i * SPRITE_SPACING);
            sp.baseY = groundY - sp.height;
            sp.y = sp.baseY;
            sprites.push(sp);
        }

        fillParade(canvasW);
    }

    /** Duplicate sprites so the parade wraps seamlessly */
    function fillParade(canvasW) {
        if (sprites.length === 0) return;
        var totalW = sprites.length * SPRITE_SPACING;
        if (totalW >= canvasW + SPRITE_SPACING * 2) return;

        var origLen = sprites.length;
        var x = totalW;
        var idx = 0;
        while (x < canvasW + SPRITE_SPACING * 2) {
            var sp = new PlantSprite(storedPaths[idx % origLen], x);
            sp.baseY = sprites[0].baseY;
            sp.y = sp.baseY;
            sprites.push(sp);
            x += SPRITE_SPACING;
            idx++;
        }
    }

    function addSpriteToParade(pathData) {
        var rect = paradeCanvas.getBoundingClientRect();
        var groundY = rect.height * SPRITE_GROUND_Y_RATIO;
        var rightmost = 0;
        for (var i = 0; i < sprites.length; i++) {
            if (sprites[i].x > rightmost) rightmost = sprites[i].x;
        }
        var x = Math.max(rightmost + SPRITE_SPACING, rect.width + SPRITE_SPACING);
        var sp = new PlantSprite(pathData, x);
        sp.baseY = groundY - sp.height;
        sp.y = sp.baseY;
        sprites.push(sp);
    }

    // =============================================
    // PARADE ANIMATION LOOP
    // =============================================

    function startParadeLoop() {
        lastTime = performance.now();

        function tick(now) {
            var dt = now - lastTime;
            lastTime = now;
            var speed = PARADE_SPEED * (dt / 16.67);

            var rect = paradeCanvas.getBoundingClientRect();
            var canvasW = rect.width;

            paradeCtx.clearRect(0, 0, canvasW, rect.height);

            // Move and draw every sprite
            var rightmost = 0;
            for (var i = 0; i < sprites.length; i++) {
                sprites[i].x -= speed;
                sprites[i].update(now);
                sprites[i].draw(paradeCtx, now);
                if (sprites[i].x > rightmost) rightmost = sprites[i].x;
            }

            // Wrap sprites that exit the left edge
            for (var j = 0; j < sprites.length; j++) {
                if (sprites[j].x < -SPRITE_SPACING) {
                    sprites[j].x = rightmost + SPRITE_SPACING;
                    rightmost = sprites[j].x;
                }
            }

            animFrameId = requestAnimationFrame(tick);
        }

        animFrameId = requestAnimationFrame(tick);

        // Pause when tab hidden to save resources
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                cancelAnimationFrame(animFrameId);
            } else {
                lastTime = performance.now();
                animFrameId = requestAnimationFrame(tick);
            }
        });
    }

    // =============================================
    // PARADE CLICK / TAP — SWAY & GROW
    // =============================================

    function bindParadeEvents() {
        paradeCanvas.addEventListener('click', function (e) {
            var rect = paradeCanvas.getBoundingClientRect();
            hitTest(e.clientX - rect.left, e.clientY - rect.top);
        });

        paradeCanvas.addEventListener('touchend', function (e) {
            if (!e.changedTouches.length) return;
            var t = e.changedTouches[0];
            var rect = paradeCanvas.getBoundingClientRect();
            hitTest(t.clientX - rect.left, t.clientY - rect.top);
        });
    }

    function hitTest(x, y) {
        for (var i = sprites.length - 1; i >= 0; i--) {
            if (sprites[i].containsPoint(x, y)) {
                sprites[i].interact();
                break;
            }
        }
    }

    // =============================================
    // LOCALSTORAGE
    // =============================================

    function loadDrawings() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                var data = JSON.parse(raw);
                if (data.version === 1 && Array.isArray(data.drawings)) {
                    storedPaths = data.drawings;
                }
            }
        } catch (e) {
            storedPaths = [];
        }
    }

    function saveDrawings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                version: 1,
                drawings: storedPaths
            }));
        } catch (e) {
            // Silently fail (e.g. private browsing)
        }
    }

    // =============================================
    // SEED DEFAULT PLANTS (first visit)
    // =============================================

    function seedDefaults() {
        var defaults = [
            // Tulip — stem + two leaves + tulip cup
            {
                id: 'd_default_tulip',
                strokes: [
                    // Stem
                    { points: [{ x: 0.5, y: 0.35 }, { x: 0.5, y: 0.92 }], color: '#2d6a4f', width: 3, tool: 'pen' },
                    // Left leaf
                    { points: leafCurve(0.5, 0.7, -1), color: '#40916c', width: 2, tool: 'pen' },
                    // Right leaf
                    { points: leafCurve(0.5, 0.6, 1), color: '#40916c', width: 2, tool: 'pen' },
                    // Tulip cup (left petal)
                    { points: [{ x: 0.5, y: 0.35 }, { x: 0.32, y: 0.22 }, { x: 0.38, y: 0.08 }, { x: 0.5, y: 0.12 }], color: '#e63946', width: 3, tool: 'pen' },
                    // Tulip cup (right petal)
                    { points: [{ x: 0.5, y: 0.35 }, { x: 0.68, y: 0.22 }, { x: 0.62, y: 0.08 }, { x: 0.5, y: 0.12 }], color: '#e63946', width: 3, tool: 'pen' }
                ],
                createdAt: 0, width: 140, height: 140
            },
            // Daisy — stem + petals around center
            {
                id: 'd_default_daisy',
                strokes: [
                    // Stem
                    { points: [{ x: 0.5, y: 0.42 }, { x: 0.48, y: 0.92 }], color: '#2d6a4f', width: 3, tool: 'pen' },
                    // Left leaf
                    { points: leafCurve(0.49, 0.72, -1), color: '#52b788', width: 2, tool: 'pen' },
                    // Petals (6 simple lines radiating from center)
                    { points: [{ x: 0.5, y: 0.18 }, { x: 0.5, y: 0.30 }], color: '#f4a261', width: 3, tool: 'pen' },
                    { points: [{ x: 0.38, y: 0.20 }, { x: 0.46, y: 0.29 }], color: '#f4a261', width: 3, tool: 'pen' },
                    { points: [{ x: 0.62, y: 0.20 }, { x: 0.54, y: 0.29 }], color: '#f4a261', width: 3, tool: 'pen' },
                    { points: [{ x: 0.36, y: 0.32 }, { x: 0.44, y: 0.33 }], color: '#f4a261', width: 3, tool: 'pen' },
                    { points: [{ x: 0.64, y: 0.32 }, { x: 0.56, y: 0.33 }], color: '#f4a261', width: 3, tool: 'pen' },
                    { points: [{ x: 0.5, y: 0.42 }, { x: 0.5, y: 0.38 }], color: '#f4a261', width: 3, tool: 'pen' },
                    // Center dot
                    { points: circlePoints(0.5, 0.31, 0.04), color: '#e9c46a', width: 2, tool: 'pen' }
                ],
                createdAt: 0, width: 140, height: 140
            },
            // Cactus — thick body + arms + small dots
            {
                id: 'd_default_cactus',
                strokes: [
                    // Main body
                    { points: [{ x: 0.45, y: 0.15 }, { x: 0.45, y: 0.90 }], color: '#2d6a4f', width: 5, tool: 'pen' },
                    { points: [{ x: 0.55, y: 0.15 }, { x: 0.55, y: 0.90 }], color: '#2d6a4f', width: 5, tool: 'pen' },
                    // Top cap
                    { points: [{ x: 0.45, y: 0.15 }, { x: 0.50, y: 0.10 }, { x: 0.55, y: 0.15 }], color: '#2d6a4f', width: 3, tool: 'pen' },
                    // Left arm
                    { points: [{ x: 0.45, y: 0.45 }, { x: 0.30, y: 0.45 }, { x: 0.30, y: 0.30 }], color: '#40916c', width: 4, tool: 'pen' },
                    // Right arm
                    { points: [{ x: 0.55, y: 0.55 }, { x: 0.70, y: 0.55 }, { x: 0.70, y: 0.40 }], color: '#40916c', width: 4, tool: 'pen' },
                    // Small flower on top
                    { points: [{ x: 0.48, y: 0.10 }, { x: 0.50, y: 0.05 }, { x: 0.52, y: 0.10 }], color: '#e76f51', width: 2, tool: 'pen' }
                ],
                createdAt: 0, width: 140, height: 140
            },
            // Fern / grass — multiple blades from base
            {
                id: 'd_default_fern',
                strokes: [
                    { points: [{ x: 0.50, y: 0.90 }, { x: 0.50, y: 0.20 }], color: '#52b788', width: 2, tool: 'pen' },
                    { points: [{ x: 0.50, y: 0.90 }, { x: 0.35, y: 0.25 }], color: '#40916c', width: 2, tool: 'pen' },
                    { points: [{ x: 0.50, y: 0.90 }, { x: 0.65, y: 0.22 }], color: '#40916c', width: 2, tool: 'pen' },
                    { points: [{ x: 0.50, y: 0.90 }, { x: 0.25, y: 0.40 }], color: '#74c69d', width: 2, tool: 'pen' },
                    { points: [{ x: 0.50, y: 0.90 }, { x: 0.75, y: 0.38 }], color: '#74c69d', width: 2, tool: 'pen' },
                    // Tiny curls at tips
                    { points: [{ x: 0.50, y: 0.20 }, { x: 0.52, y: 0.17 }], color: '#52b788', width: 2, tool: 'pen' },
                    { points: [{ x: 0.35, y: 0.25 }, { x: 0.33, y: 0.22 }], color: '#40916c', width: 2, tool: 'pen' },
                    { points: [{ x: 0.65, y: 0.22 }, { x: 0.67, y: 0.19 }], color: '#40916c', width: 2, tool: 'pen' }
                ],
                createdAt: 0, width: 140, height: 140
            },
            // Sunflower — large center + petals + tall stem
            {
                id: 'd_default_sunflower',
                strokes: [
                    // Tall stem
                    { points: [{ x: 0.50, y: 0.38 }, { x: 0.50, y: 0.92 }], color: '#2d6a4f', width: 3, tool: 'pen' },
                    // Leaves
                    { points: leafCurve(0.50, 0.65, -1), color: '#52b788', width: 2, tool: 'pen' },
                    { points: leafCurve(0.50, 0.78, 1), color: '#52b788', width: 2, tool: 'pen' },
                    // Petals (8 radiating)
                    { points: [{ x: 0.50, y: 0.12 }, { x: 0.50, y: 0.22 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.38, y: 0.15 }, { x: 0.44, y: 0.23 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.62, y: 0.15 }, { x: 0.56, y: 0.23 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.34, y: 0.25 }, { x: 0.42, y: 0.28 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.66, y: 0.25 }, { x: 0.58, y: 0.28 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.36, y: 0.36 }, { x: 0.43, y: 0.33 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.64, y: 0.36 }, { x: 0.57, y: 0.33 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    { points: [{ x: 0.50, y: 0.40 }, { x: 0.50, y: 0.36 }], color: '#e9c46a', width: 3, tool: 'pen' },
                    // Brown center
                    { points: circlePoints(0.50, 0.28, 0.05), color: '#6b4226', width: 2, tool: 'pen' }
                ],
                createdAt: 0, width: 140, height: 140
            }
        ];
        storedPaths = defaults;
        saveDrawings();
        populateParade();
    }

    // =============================================
    // SHAPE GENERATORS (normalized 0–1 coordinates)
    // =============================================

    function circlePoints(cx, cy, r) {
        var pts = [];
        for (var i = 0; i <= 20; i++) {
            var a = (i / 20) * Math.PI * 2;
            pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
        }
        return pts;
    }

    /**
     * Generate a simple leaf curve branching from (stemX, stemY).
     * dir: -1 for left, +1 for right.
     */
    function leafCurve(stemX, stemY, dir) {
        var pts = [];
        var leafLen = 0.12;
        var leafWidth = 0.04;
        // Start at stem
        pts.push({ x: stemX, y: stemY });
        // Curve out
        pts.push({ x: stemX + dir * leafLen * 0.5, y: stemY - leafWidth });
        // Tip
        pts.push({ x: stemX + dir * leafLen, y: stemY - leafWidth * 0.5 });
        // Curve back
        pts.push({ x: stemX + dir * leafLen * 0.5, y: stemY + leafWidth * 0.3 });
        // Return
        pts.push({ x: stemX, y: stemY });
        return pts;
    }

    // =============================================
    // DARK MODE OBSERVATION
    // =============================================

    function observeTheme() {
        var observer = new MutationObserver(function () {
            var dark = document.documentElement.getAttribute('data-theme') === 'dark';
            if (colorPicker) {
                colorPicker.value = dark ? '#95d5b2' : '#2d6a4f';
                currentColor = colorPicker.value;
            }
        });
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme']
        });

        // Set initial color based on current theme
        var dark = document.documentElement.getAttribute('data-theme') === 'dark';
        if (dark) {
            currentColor = '#95d5b2';
            if (colorPicker) colorPicker.value = '#95d5b2';
        }
    }

    // =============================================
    // RESIZE HANDLER
    // =============================================

    function debounce(fn, ms) {
        var timer;
        return function () {
            clearTimeout(timer);
            timer = setTimeout(fn, ms);
        };
    }

    function onResize() {
        setupHiDPI(drawingCanvas, drawingCtx);
        resizeParade();
        redrawDrawing();
    }

    // =============================================
    // INIT
    // =============================================

    function init() {
        paradeCanvas = document.getElementById('paradeCanvas');
        drawingCanvas = document.getElementById('drawingCanvas');
        colorPicker = document.getElementById('fzDrawColor');

        if (!paradeCanvas || !drawingCanvas) return;

        paradeCtx = paradeCanvas.getContext('2d');
        drawingCtx = drawingCanvas.getContext('2d');

        // Set up high-DPI rendering
        setupHiDPI(drawingCanvas, drawingCtx);
        resizeParade();

        // Load persisted drawings, populate parade
        loadDrawings();
        populateParade();

        // If no saved drawings, seed with default plants
        if (sprites.length === 0) {
            seedDefaults();
        }

        // Bind all event listeners
        bindDrawingEvents();
        bindParadeEvents();
        bindToolEvents();

        // Responsive resize
        window.addEventListener('resize', debounce(onResize, 200));

        // Watch for theme changes
        observeTheme();

        // Start the animation
        startParadeLoop();
    }

    // =============================================
    // BOOTSTRAP
    // =============================================
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
