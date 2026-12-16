# Star rating

Build a star rating that supports half stars. Pick exactly one variant from the task before writing any markup or CSS:

* **Read-only** (`<meter class="rating">`): displays an existing score.
* **Interactive** (`<input type="range" class="rating">`): collects a user rating, optionally displaying an average score in a distinct fill until edited. This is the default when the task is ambiguous.

Do not build a rating from radio buttons, clickable `<span>`s, or ARIA `slider` roles—the native range input already provides keyboard, pointer, touch, and assistive technology behavior.

## Draw the stars with a mask and a gradient

Define custom properties for `--star-size` (at least `3rem` so each half star is `1.5rem` / `24px`, shrinking via `clamp()` only on very narrow viewports), filled, average, and empty colors for light and dark schemes, and `--icon-star` holding a `url()` to a star icon, such as an SVG file or data URI (see `icons` (via `npx -y modern-web-guidance@latest retrieve "icons"`)). Read `--max` and `--control-value` via typed `attr()` on `.rating`, and repeat `--icon-star` with `repeat-x` as a `mask` over a hard-stop `linear-gradient` driven by `--control-value`. In forced-colors mode, override the star colors with `light-dark(CanvasText, Highlight)` for filled stars and a `color-mix()` of `CanvasText` and `Canvas` for empty stars (so contrast with `Canvas` holds in any scheme) and opt out of color adjustment (see `color` (via `npx -y modern-web-guidance@latest retrieve "color"`)).

```css
:root {
  --color-star-filled: #fbbf24;
  --color-star-average: light-dark(#6366f1, #a5b4fc);
  --color-star-empty: light-dark(#c9c9d4, #4a4a58);
}

.rating {
  --max: attr(max type(<number>), 5);
  --control-value: attr(value type(<number>), 0);
  --_offset: 0px;
  --_dir: to right;
  --_edge: left;
  --_clip-left: var(--_offset);
  --_clip-right: 0px;
  --_display-value: var(--control-value);
  inline-size: calc(var(--star-size) * var(--max));
  block-size: var(--star-size);
  /* Hard stop at offset + display-value fills partial and half stars */
  --_stars-bg: linear-gradient(var(--_dir),
      var(--color-star-filled) calc(var(--_offset) + var(--_display-value) * var(--star-size)),
      var(--color-star-empty) 0);
  --_stars-mask: var(--icon-star) 0 0 / var(--star-size) var(--star-size) repeat-x;

  &:dir(rtl) {
    --_dir: to left;
    --_edge: right;
    --_clip-left: 0px;
    --_clip-right: var(--_offset);
  }

  @media (forced-colors: active) {
    --color-star-filled: light-dark(CanvasText, Highlight);
    --color-star-average: light-dark(CanvasText, Highlight);
    --color-star-empty: color-mix(in srgb, CanvasText 40%, Canvas);
    forced-color-adjust: none;

    &::-webkit-meter-bar,
    &::-webkit-slider-runnable-track,
    &::-webkit-slider-thumb {
      forced-color-adjust: none;
    }

    &::-moz-meter-bar,
    &::-moz-range-track,
    &::-moz-range-thumb {
      forced-color-adjust: none;
    }
  }
}
```

### Distinct filled and empty star icons

When empty and filled stars use different icons (such as an outlined star and a solid star), define `--icon-star-empty` and `--icon-star-filled` with matching outer silhouettes (e.g., identical `viewBox` and `stroke-width` so half stars align cleanly). Composite three `mask` layers, because one image can't show two icons: the empty icon across the whole row, a hard-stop gradient clipping at `--_fill-stop`, and the filled icon, which the clip limits to the filled portion.

Keep `attr()`-derived values (`--_fill-stop` in `--_mask-clip` and `--_offset` in `mask-position`) out of the custom properties holding the icon `url()`s, otherwise `attr()` tainting drops the `url()` layers. Apply the composite `mask` directly on `meter.rating` and the range track pseudo-elements:

```css
.rating {
  --_fill-stop: calc(var(--_offset) + var(--_display-value) * var(--star-size));
  --_stars-bg: linear-gradient(var(--_dir),
      var(--color-star-filled) var(--_fill-stop),
      var(--color-star-empty) 0);
  --_mask-empty: var(--icon-star-empty) 0 0 / var(--star-size) var(--star-size) repeat-x;
  --_mask-filled: var(--icon-star-filled) 0 0 / var(--star-size) var(--star-size) repeat-x;
  --_mask-clip: linear-gradient(var(--_dir), #000 var(--_fill-stop), transparent 0);
}

/* On meter.rating */
mask: var(--_mask-empty) add, var(--_mask-clip) intersect, var(--_mask-filled);
mask-position: var(--_edge) 0 top 0, 0 0, var(--_edge) 0 top 0;
/* On &::-webkit-slider-runnable-track and &::-moz-range-track */
mask: var(--_mask-empty) add, var(--_mask-clip) intersect, var(--_mask-filled);
/* Shift the star layers without tainting url() */
mask-position: var(--_edge) var(--_offset) top 0, 0 0, var(--_edge) var(--_offset) top 0;
```

**Limitation:** because all stars share repeated `mask` layers on one element, enlarging only the star currently being hovered is awkward and would require an extra mask layer.

To transition or animate the fill, mirror `--control-value` into a component-specific `@property` (`syntax: "<number>"`) rather than registering `--control-value` directly, and disable any transition or press animation under `prefers-reduced-motion: reduce`.

## Read-only rating: a meter

For an average or non-editable score, use `<meter class="rating" min="0" max="5" value="3.5">` with an accessible name via `aria-labelledby` pointing at visible text that includes the score (e.g. `Average rating: 3.5 out of 5`; showing the number helps all users), an `aria-valuetext` repeating that score (e.g. `3.5 out of 5`) so screen readers do not announce a percentage such as "70 percent", and text fallback content inside `<meter>` stating the value (e.g. `3.5 out of 5`). Keep the visible text, `aria-valuetext` and `value` in sync when the score changes. Reset native styling on `meter.rating`, apply `--_stars-bg` and `--_stars-mask`, and clear the native WebKit and Firefox meter pseudo-elements:

```css
meter.rating {
  appearance: none;
  display: block;
  padding: 0;
  border: 0;
  background: var(--_stars-bg);
  mask: var(--_stars-mask);
  mask-position: var(--_edge) 0 top 0;

  &::-moz-meter-bar {
    appearance: none;
    border: 0;
    background: none;
  }

  &::-webkit-meter-bar,
  &::-webkit-meter-optimum-value,
  &::-webkit-meter-suboptimum-value,
  &::-webkit-meter-even-less-good-value {
    appearance: none;
    border: 0;
    background: none;
  }

  &::-webkit-meter-bar {
    block-size: 100%;
    inline-size: 100%;
  }
}
```

## Interactive rating: a styled range input

Use `<input type="range" class="rating" min="0" max="5" step="0.5" value="0" aria-valuetext="Not rated">` (adjust `max` and `step` for other scales or whole-star increments) with an associated visible `<label>` and an `aria-valuetext` stating the scale (e.g. `"2.5 out of 5 stars"`, or `"Not rated"` in the unedited initial state, reporting `"0 out of 5 stars"` after interaction unless `0` explicitly represents clearing the rating). If you show a visible `<output for="...">`, set `aria-hidden="true"` on it so screen readers do not announce every change twice alongside `aria-valuetext`.

Reset the range input's native styling, add a visible `:focus-visible` outline with at least 3:1 contrast (offset so it clears the stars), and size its track to `(max - min + step) * star-size` with a `step`-wide invisible thumb (see `slider` (via `npx -y modern-web-guidance@latest retrieve "slider"`)). That places the `0` zone to the left of the first star and centers every step on its visual star or half-star so native clicks select the right star without JS. Paint the stars on the separate WebKit and Firefox track pseudo-elements—clipped past the leading `0` offset—so the focus ring on the input is never clipped:

```css
input[type="range"].rating {
  --min: attr(min type(<number>), 0);
  --step: attr(step type(<number>), 1);
  --_offset: max(0px, calc((var(--step) - var(--min)) * var(--star-size)));
  --_raw-preview: calc(var(--min) - var(--step) / 2 + var(--pointer-x) * (var(--max) - var(--min) + var(--step)));
  --_preview-value: clamp(var(--min), round(nearest, var(--_raw-preview), var(--step)), var(--max));
  --_display-value: var(--_preview-value, var(--control-value));
  inline-size: calc(var(--_offset) + var(--max) * var(--star-size));
  appearance: none;
  margin: 0;
  border: 0;
  background: transparent;
  cursor: pointer;

  &::-webkit-slider-runnable-track {
    block-size: 100%;
    background: var(--_stars-bg);
    mask: var(--_stars-mask);
    mask-position: var(--_edge) var(--_offset) top 0;
    clip-path: inset(0 var(--_clip-right) 0 var(--_clip-left));
  }

  &::-moz-range-track {
    block-size: 100%;
    background: var(--_stars-bg);
    mask: var(--_stars-mask);
    mask-position: var(--_edge) var(--_offset) top 0;
    clip-path: inset(0 var(--_clip-right) 0 var(--_clip-left));
  }

  /* Step-wide thumb aligns native step snapping with star halves without JS */
  &::-webkit-slider-thumb {
    appearance: none;
    inline-size: calc(var(--step) * var(--star-size));
    block-size: 100%;
    border: 0;
    background: transparent;
    box-shadow: none;
  }

  &::-moz-range-thumb {
    inline-size: calc(var(--step) * var(--star-size));
    block-size: 100%;
    border: 0;
    background: transparent;
  }
}
```

`attr()` only reads the `value` attribute, so changes to the `.value` property (from script or any code that sets it programmatically) are not reflected and fire no `input` event. Set `--control-value` from `.value` on load and on `input`, and update `aria-valuetext` (and any visible `<output>`) alongside it to a human-readable string such as `"2.5 out of 5 stars"`.

```js
const range = document.querySelector('input[type="range"].rating');
const sync = () => {
  range.style.setProperty('--control-value', range.value);
  range.setAttribute('aria-valuetext', `${range.value} out of ${range.max} stars`);
};
sync();
range.addEventListener('input', sync);
```

Preview the rating on pointer hover by setting `--pointer-x` to the pointer's position along the input, normalized from `0` to `1` and measured from the right on RTL pages. Skip touch and disabled inputs, and clear the property on `input` and `blur` as well as when the pointer leaves, so keyboard changes are not masked by a lingering preview.

```js
const clear = () => range.style.removeProperty('--pointer-x');

range.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch' || range.disabled) return;
  const { left, right, width } = range.getBoundingClientRect();
  const x = getComputedStyle(range).direction === 'rtl' ? right - event.clientX : event.clientX - left;
  range.style.setProperty('--pointer-x', Math.min(1, Math.max(0, x / width)));
});

for (const type of ['pointerleave', 'pointercancel', 'blur', 'input']) {
  range.addEventListener(type, clear);
}
window.addEventListener('blur', clear);
```

Optional: to show an existing average until the user rates, set `data-average="3.7"` on `input[type="range"].rating` (since `--control-value` is not constrained by `step`, the displayed average does not need to be quantized to it), override `--color-star-filled: var(--color-star-average)` on `.rating[data-average]:not([data-edited]):not(:hover)` with a distinct color, and initialize `--control-value` and `aria-valuetext` (e.g. `"Not rated, average 3.7 out of 5 stars"`) from `dataset.average` until the first `input` sets `range.dataset.edited = ''`.

## Fallbacks

### attr()

Browser support for attr(): Limited availability.
Supported by: Chrome 133 (Feb 2025), Edge 133 (Feb 2025), and Firefox 155 (Sep 2026).
Unsupported in: Safari.

Where `attr()` is unsupported, `--min`, `--max`, `--step`, and `--control-value` on `<meter>` and `<input type="range">` are unset. The fallback experience is feature detection with progressive enhancement: the CSS defaults render a default-scale rating immediately, and script then replaces them with the real attribute values. Give them defaults in CSS so layout does not shift before script runs, then set them from the element's IDL properties only when the attribute is present, and use a `MutationObserver` to keep them in sync if the attributes change:

```css
@supports not (width: attr(value type(<number>), 0)) {
  .rating {
    --min: 0;
    --max: 5;
    --step: 1;
    --control-value: var(--min);
  }

  /* A range input starts at the midpoint; a meter starts at its min */
  input[type="range"].rating {
    --control-value: calc(var(--min) + (var(--max) - var(--min)) / 2);
  }
}
```

```js
if (!CSS.supports('width', 'attr(value type(<number>), 0)')) {
  const properties = { min: '--min', max: '--max', step: '--step', value: '--control-value' };
  const sync = (el) => {
    for (const [name, property] of Object.entries(properties)) {
      if (el.hasAttribute(name)) el.style.setProperty(property, el[name]);
    }
  };
  const observer = new MutationObserver((records) => records.forEach((record) => sync(record.target)));
  for (const el of document.querySelectorAll('meter.rating, input[type="range"].rating')) {
    sync(el);
    observer.observe(el, { attributes: true, attributeFilter: Object.keys(properties) });
  }
}
```
