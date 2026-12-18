# Whimsy

Small, optional, decorative touches for the site. Each one lives in its own
subfolder and is self-contained: one `<script>` tag in `index.html` turns it on,
removing that tag turns it off.

| Folder  | What it does                                                        | Included in `index.html` as                                    |
|---------|---------------------------------------------------------------------|----------------------------------------------------------------|
| `snow/` | Winter snow, 1 Dec to 15 Jan, drifts around the moving cursor (inspired by LeetCode). | `<script src="static/whimsy/snow/snow.js" defer></script>` |

## Adding a new one

1. Create `static/whimsy/<name>/` with its files.
2. Add one `<script src="static/whimsy/<name>/<file>.js" defer></script>` line near the end of `index.html`.
3. Add a row to the table above.
