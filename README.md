# The First Light

A cinematic sunrise over a mountain lake, painted live in the browser. Deep navy night turns violet, rose, orange and gold as the sun lifts out of a mountain saddle, then the day eases back into night and the loop starts again with no seam.

Plain HTML, CSS and JavaScript. No libraries, no build step, no images.

## Run it

Open `index.html` in any modern browser, or serve the folder:

```bash
python3 -m http.server 8000   # then visit http://localhost:8000
```

## What you see

- Sky colours that blend through night, dawn, sunrise, golden hour, midday, sunset and dusk
- A sun that rises slowly, blooms with light, and casts a shimmering path on the lake
- Soft clouds in three depths that drift continuously and catch warm light near the sun
- Three mountain ridges, pine-covered banks, mist, and a mirror-like lake with reflections
- Two flocks of birds crossing in a V (morning and evening) plus a few lone drifters
- Stars and a moon at night, a slow camera drift and push-in for parallax
- A small replay button (or press `R`): the scene fades to black and restarts at night

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure: canvas, title, replay button |
| `style.css` | Layout, title card, vignette, replay button |
| `script.js` | The whole scene: palette, sun path, layers, loop |

## How it works

- **One canvas.** Everything is drawn each frame by `draw(p, t)`, where `p` is progress through the loop (0 to 1).
- **Palette keys.** `KEYS` in `script.js` lists sky, haze and cloud colours at points in the loop. Frames between keys are blended. The first and last keys match, which is what makes the loop seamless.
- **Sun path.** `sunAlt(p)` keeps the sun slow at the horizon and eases it to a stop at noon.
- **Clouds.** Seven white cloud sprites are made once at start-up. Each frame they are tinted by the current sky on a half-resolution layer.
- **Parallax.** Each layer shifts a different amount as the camera drifts, so distant things move less.

## Tuning

Edit the settings at the top of `script.js`:

| Setting | Effect |
| --- | --- |
| `CYCLE` | Seconds per full loop (default 84) |
| `HORIZON` | Where the horizon sits on screen (default 0.64) |
| `PX_BUDGET` | Canvas pixel cap; lower it for slower phones |

## Performance on phones

- Canvas resolution is capped (`PX_BUDGET`) and the device pixel ratio never exceeds 2.
- Frames are capped near 60 fps, even on 90 or 120 Hz screens.
- If the average frame rate drops below about 40 fps, the canvas resolution is lowered automatically.
- Mountains and trees are simple paths, clouds are pre-drawn sprites, and nothing uses blur filters.
- Time never jumps when you switch tabs, and `prefers-reduced-motion` gets a slower loop, still clouds drift, and no camera movement.

## Testing helpers

Add these to the URL: `?p=0.24` starts at that point in the loop (0 is night, 0.24 is sunrise, 0.58 is midday) and `&pause` freezes it.

## Publish on GitHub

```bash
git remote add origin https://github.com/<your-username>/the-first-light.git
git push -u origin main
```

Then, to get a public link: **Settings > Pages > Deploy from a branch > `main` / root**. The site appears at `https://<your-username>.github.io/the-first-light/`.

## License

MIT, see `LICENSE`.
