# Whimsy

Small, optional, decorative touches for the site. Each one lives in its own
subfolder and is self-contained: one `<script>` tag in `index.html` turns it on,
removing that tag turns it off.

| Folder  | What it does                                                        | Included in `index.html` as                                    |
|---------|---------------------------------------------------------------------|----------------------------------------------------------------|
| `snow/` | Winter snow, 1 Dec to 15 Jan: drifts around the moving cursor and settles on cards, buttons and images; brushing settled snow with the moving cursor knocks it off in that direction. A tiny tree in the bottom-left (Font Awesome's tree, with twinkling lights) turns it on or off ("Let it snow" / "Don't let it snow"), remembered per browser (inspired by LeetCode). Edit `SETTLE_ON` at the top of `snow.js` to change where it settles. | `<script src="static/whimsy/snow/snow.js" defer></script>` |

## Adding a new one

1. Create `static/whimsy/<name>/` with its files.
2. Add one `<script src="static/whimsy/<name>/<file>.js" defer></script>` line near the end of `index.html`.
3. Add a row to the table above.
