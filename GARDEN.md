# The Garden

A small interactive footer. Draw a plant, send it marching.

## What it is

A green gradient strip sits between the main content and the footer. Five default plants (tulip, daisy, cactus, fern, sunflower) drift across it in a loop. There's a drawing panel in the bottom-right corner where you can sketch your own plant and add it to the parade.

Inspired by [gradient.horse](https://gradient.horse) by Michail Rybakov.

## How it works

Two canvases. One small one for drawing (160x90px). One full-width one for the parade animation.

When you draw, strokes are stored as normalized coordinates (0-1 range). This means your drawing scales correctly from the tiny input canvas to the parade sprite size. Each submitted drawing gets pre-rendered to an offscreen canvas so the animation loop just calls `drawImage()` instead of re-stroking paths every frame. Keeps it at 60fps.

Drawings save to localStorage as JSON. Max 50 drawings, oldest get removed first. The five seed plants are hardcoded as coordinate arrays so the garden is never empty on first visit.

## The drawing tools

- Pen (freehand)
- Eraser
- Color picker (defaults to garden green, switches to light green in dark mode)
- Clear canvas
- Undo last stroke

No shape tools on purpose. Freehand-only means the drawings look hand-drawn and imperfect. That's the point.

## Interactions

Click or tap any marching plant and it sways side to side and briefly grows. Each plant also has a gentle idle sway with a random phase offset so they don't all move in sync.

## Dark mode

A `MutationObserver` watches the `data-theme` attribute. When dark mode toggles:
- Gradient shifts from soft greens to deep forest tones
- Default pen color switches from `#2d6a4f` to `#95d5b2`
- Drawing panel adapts via CSS variables (same as the rest of the site)

## Performance

- Offscreen canvas pre-rendering (strokes drawn once, blitted every frame)
- `requestAnimationFrame` with delta-time normalization
- `visibilitychange` pauses animation when the tab is hidden
- Sprites wrap around instead of being spliced from arrays

## Responsive

| Breakpoint | Garden height | Drawing canvas |
|------------|--------------|----------------|
| Desktop    | 80px         | 160x90         |
| 768px      | 70px         | 130x70         |
| 576px      | 60px         | full-width panel |

## Files

```
static/js/fun-zone.js  - all the logic, self-contained IIFE
static/css/style.css    - garden styles appended after the accessibility section
index.html              - garden HTML between main content and footer
```

No changes to `static/js/main.js`. No external dependencies.
