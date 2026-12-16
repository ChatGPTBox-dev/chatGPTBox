# Non-rectangular element shapes

Shape the element itself with CSS instead of nesting extra elements, using images, or drawing SVG backgrounds. Pick the simplest tool that produces the outline, because only some tools also reshape the border and shadow.

For clipping or masking content without shaping the element's outline, including animated reveals and soft or textured edges, see `complex-shapes` (via `npx -y modern-web-guidance@latest retrieve "complex-shapes"`). For masked notches or knockout cutouts, see `shaped-cutouts` (via `npx -y modern-web-guidance@latest retrieve "shaped-cutouts"`).

## Notes that apply across all shapes

There are three properties that let us shape elements in non-rectangular ways: `corner-shape`, `border-shape`, and `border-radius`.
`border-shape` takes an arbitrary `<shape>` value (e.g. `shape()` or `polygon()`) and can only be combined with uniform, single-width, single-color borders.
There is also a form that takes two `<shape>` values, one for the inner border edge and one for the outer border edge.

`corner-shape` works together with `border-radius`: `border-radius` defines the sizing, while `corner-shape` defines the shape of the corners (`round` being the default).
Note that `corner-shape` allows different shapes per corner.

Unlike clip-path, which cuts off borders, shadows, and outlines, all three follow the shape.
Note that content inside the element is still laid out in a rectangular box and does not automatically conform to the element's non-rectangular shape. Give the shape enough padding to prevent overflow.

If a shape can be produced with either `corner-shape` or `border-shape` prefer the former.
It supports variable border widths & colors, has slightly wider browser support, and often produces the same result with less code.

`border-shape` can produce all shapes that `corner-shape` can, and more complex ones too.
Use custom properties for any parameters that may be tweaked; this also makes the shape more readable.

## Circles, ellipses and other curved shapes

- Circle: `border-radius: 50%` with `aspect-ratio: 1`, so the computed width equals the height.
- Pill: `border-radius: calc(infinity * 1px)`, never a large fixed pixel value.
- Ellipse: `border-radius: 50%`; on a non-square element, this makes an ellipse.
- Soft, iOS-style rounded corners: `corner-shape: squircle`.

### Irregular blobs

Use irregular horizontal and vertical corner radii, with different percentages across each corner. Set them with slash syntax (`horizontal radii / vertical radii`) or the `border-*-radius` longhands. Ensure the radii along each side add up to `100%` so the curves meet without straight segments.

#### Optional: Introducing randomness across multiple blobs

While using the same hardcoded percentages can create organic-looking shapes, they all look the same. You can use `random()` to generate them per element.

Important: To ensure we get a different random value for each side, and that opponent sides add up to 100%, we need to use registered custom properties so that `random()` is resolved at the custom property declaration, not the `border-radius` one(s).

```css
/* Same for --blob-right, --blob-bottom, --blob-left */
@property --blob-top {
	syntax: "<percentage>";
	inherits: false;
	initial-value: 30%; /* Use different initial values for each property, e.g. 35%, 40%, 45% */
}
```

Do NOT use `random()` in `initial-value`; it is not computationally independent, and is thus invalid.
Instead, use it directly on the element:

```css
.blob {
	--blob-top: random(25%, 75%);
	--blob-right: random(25%, 75%);
	--blob-bottom: random(25%, 75%);
	--blob-left: random(25%, 75%);

	border-top-left-radius: var(--blob-top) var(--blob-left);
	border-top-right-radius: calc(100% - var(--blob-top)) var(--blob-right);
	border-bottom-right-radius: calc(100% - var(--blob-bottom)) calc(100% - var(--blob-right));
	border-bottom-left-radius: var(--blob-bottom) calc(100% - var(--blob-left));
}
```

Alternatively, skip the registration and give each `random()` a name scoped to the element instead, e.g. `--blob-top: random(--blob-top element-scoped, 25%, 75%)`.
All `random()` functions with the same name then produce the same value on that element.
Only use this when registration is not an option (e.g. styles inside shadow DOM, where `@property` is ignored), because:

- Pseudo-elements and descendants that reference the custom properties each get their own random values instead of the element's. Registered properties are resolved once, and can pass the result down with `inherits: true`.
- There are no initial values to double as a fallback, so one has to be added explicitly (see Fallbacks).
- Changing the range means repeating the name and `element-scoped` every time, instead of just `random(10%, 90%)`.
- Omitting `element-scoped` fails silently: a name on its own is shared by the whole page, so every blob gets the same shape.


## Polygons, including triangles, diamonds, slanted rectangles

Use `corner-shape: bevel` with `border-radius` when the polygon can be oriented so that every vertex lies on its bounding box (`rotate` can then restore the intended orientation). This covers all triangles, all convex quadrilaterals, and some convex polygons with 5–8 sides.
Use longhands to make complex `border-radius` more readable, and use logical properties (e.g. `border-start-start-radius`) if the shape should mirror in RTL.

Use `border-shape: polygon()` otherwise, or together with `round` for rounded polygons (which `corner-shape: bevel` cannot do).
Round polygon vertices with `polygon(round <length>, ...)`. This only allows a single radius value for all vertices. For different radii on different vertices, you would still need a `shape()` with `arc` segments for each vertex.

### Triangles

For a triangle with the base at the bottom, set the element's width to the base length and its height to the triangle's height, then position the apex along the top edge:

```css
--apex-x: 30%; /* apex position from the left, as a percentage of the base (0%–100%) */
border-top-left-radius: var(--apex-x) 100%;
border-top-right-radius: calc(100% - var(--apex-x)) 100%;
corner-shape: bevel;
```

`50%` gives an isosceles triangle. `0%` and `100%` give right triangles with the right angle at the bottom left and bottom right respectively. The apex cannot overhang the base, so for an obtuse triangle use its longest side as the base.

The element's aspect ratio (base / height) and the apex position together determine the triangle's shape.
E.g. `aspect-ratio: 2 / sqrt(3)` with `--apex-x: 50%` creates an equilateral triangle.

### Diamonds

Set the element's width and height to the lengths of the diagonals, then:

```css
border-radius: 50%;
corner-shape: bevel;
```

`aspect-ratio: 1` creates a perfect diamond.

### Slanted rectangles (parallelograms)

If the slant is known as a horizontal offset (how far the top edge is shifted relative to the bottom edge), use it directly as the horizontal radius:

```css
--slant-offset-x: 20px;
border-top-left-radius: var(--slant-offset-x) 100%;
border-bottom-right-radius: var(--slant-offset-x) 100%;
corner-shape: bevel;
```

If it is known as an angle, the offset also depends on the element's proportions. One way to pin those down is the ratio of the horizontal side to the slanted side:

```css
--angle: 60deg; /* acute interior angle */
--side-ratio: 2; /* horizontal side / slanted side */
--offset: calc(100% * cos(var(--angle)) / (var(--side-ratio) + cos(var(--angle))));

aspect-ratio: calc((var(--side-ratio) + cos(var(--angle))) / sin(var(--angle)));
border-top-left-radius: var(--offset) 100%;
border-bottom-right-radius: var(--offset) 100%;
corner-shape: bevel;
```

## Arrows, chevrons, pointers

For a rectangle with one pointed end (e.g. tags, "next" buttons) and no rounding, use `corner-shape`:

```css
--slant-offset-x: 1em;
corner-shape: bevel;
border-top-right-radius: var(--slant-offset-x) 50%;
border-bottom-right-radius: var(--slant-offset-x) 50%;
```

You can combine this with `notch` corners on the other side to create an arrow shaft as well:

```css
--head-length: 1em;
--shaft-thickness: 40%; /* relative to the element's height */
--shaft-inset: calc((100% - var(--shaft-thickness)) / 2);

corner-shape: notch bevel bevel notch; /* top-left, top-right, bottom-right, bottom-left */
border-top-left-radius: calc(100% - var(--head-length)) var(--shaft-inset);
border-bottom-left-radius: calc(100% - var(--head-length)) var(--shaft-inset);
border-top-right-radius: var(--head-length) 50%;
border-bottom-right-radius: var(--head-length) 50%;
```

If rounding is desired, and/or a notch at the back, use `border-shape` instead:

```css
--slant-offset-x: 1em;
--radius: 0.2em;
border-shape: polygon(
	round var(--radius),
	0 0,
	calc(100% - var(--slant-offset-x)) 0,
	100% 50%,
	calc(100% - var(--slant-offset-x)) 100%,
	0 100%,
	var(--slant-offset-x) 50% /* notch at the back; omit this vertex for a flat back */
);
```

Note that `round` will round every vertex, including the tip and the inside of the notch. If only some corners should be rounded, that does need `shape()` with `arc` commands for the rounding.

If the notch is vertical, a similar technique can produce a ribbon shape.

## Rectangles with cutouts or protrusions, including tickets, coupons, speech bubbles

These shapes are a rectangle (rounded or not) with something removed from an edge (scoops, notches) or added to it (tails, tabs).
Both are the same operation: trace the rectangle as a single path with `border-shape: shape()`, and replace part of an edge with a detour that goes inward for a cutout or outward for a protrusion.

A plain rectangle is `shape(from 0 0, hline to 100%, vline to 100%, hline to 0, close)`.
A rounded rectangle adds an `arc` at each corner:

```css
--radius: 1em;
border-shape: shape(
	from var(--radius) 0,
	hline to calc(100% - var(--radius)), /* top edge */
	arc to 100% var(--radius) of var(--radius) cw,
	vline to calc(100% - var(--radius)), /* right edge */
	arc to calc(100% - var(--radius)) 100% of var(--radius) cw,
	hline to var(--radius), /* bottom edge */
	arc to 0 calc(100% - var(--radius)) of var(--radius) cw,
	vline to var(--radius), /* left edge */
	arc to var(--radius) 0 of var(--radius) cw,
	close
);
```

To add a cutout or protrusion, split that edge's `hline` or `vline` in two and put the detour between the halves.
Do NOT draw the cutout or protrusion as a separate closed path. The border is drawn around each path separately, so the outlines would cross where they meet.

- Express each detour relative to its own position along the edge, so that moving it does not change its shape.
- Keep detours within their edge: clamp their size and position so they cannot run past the corners.
- Protrusions: keep the path within the element's box by insetting the rectangle's edge and adding padding on that side. Outside the box, the border and shadow are still drawn but the background is not, so the protrusion would be an empty outline. It would also not be clickable, and would disappear in the `clip-path` fallback.
- Cutouts: add padding on that side that is at least as large as the cutout's depth, on top of the regular padding, to keep content clear of it.

### Example cutout: tickets or coupons

For uniform scoop edges on all four corners: Use a fixed `border-radius` with `corner-shape: scoop`.
For scoop cutouts in the middle of the left and right side:

```css
--ticket-scoop-radius: 1em;
padding-inline: calc(1em + var(--ticket-scoop-radius)); /* regular padding + room for the scoops */
border-shape: shape(
	from 0 0,
	hline to 100%,
	/* start scoop */
	vline to calc(50% - var(--ticket-scoop-radius)),
	arc to 100% calc(50% + var(--ticket-scoop-radius)) of 1px ccw,
	/* end scoop */
	vline to 100%, hline to 0,
	/* start scoop */
	vline to calc(50% + var(--ticket-scoop-radius)),
	arc to 0 calc(50% - var(--ticket-scoop-radius)) of 1px ccw,
	/* end scoop */
	close
);
```

Always use a tiny nonzero arc radius such as `of 1px` for the scoops, even when the scoop radius is known. Do NOT repeat the scoop radius after `of`.
The endpoints already define each semicircle, and an arc radius too small to reach its endpoint is scaled up until it does, so the scoop radius is only specified in one place.

If the radius could exceed half the element's height, the outline would overshoot the top and bottom edges. Clamp it so the scoops shrink to fit instead:

```css
/* 50% is half the element's height, since this is only used in vertical coordinates */
--ticket-scoop-radius-clamped: min(var(--ticket-scoop-radius), 50%);
```

Then use `--ticket-scoop-radius-clamped` instead of `--ticket-scoop-radius` in the shape's coordinates (not in the padding, where `50%` would refer to the width).

Do NOT also use the clamped radius after `of`: a percentage there resolves against a length derived from both the width and the height, so it cannot express half the height.

### Example protrusion: speech bubble tail

The tail is three points in the bottom edge:

```css
--radius: 1em;
--tail-width: 2em; /* width of the tail's base */
--tail-height: 1.5em; /* how far the tip protrudes */
--tail-position: 30%; /* center of the tail's base along the edge */
--tail-skew: -1em; /* offset of the tip from the center of the base; 0 for a symmetric tail */
--body-bottom: calc(100% - var(--tail-height));
/* Keeps the tail's base clear of the rounded corners */
--tail-x: clamp(var(--radius) + var(--tail-width) / 2, var(--tail-position), 100% - var(--radius) - var(--tail-width) / 2);

padding-block-end: calc(1em + var(--tail-height)); /* regular padding + room for the tail */
border-shape: shape(
	from var(--radius) 0,
	hline to calc(100% - var(--radius)),
	arc to 100% var(--radius) of var(--radius) cw,
	vline to calc(var(--body-bottom) - var(--radius)),
	arc to calc(100% - var(--radius)) var(--body-bottom) of var(--radius) cw,
	/* Tail */
	hline to calc(var(--tail-x) + var(--tail-width) / 2),
	line to calc(var(--tail-x) + var(--tail-skew)) 100%,
	line to calc(var(--tail-x) - var(--tail-width) / 2) var(--body-bottom),
	/* End tail */
	hline to var(--radius),
	arc to 0 calc(var(--body-bottom) - var(--radius)) of var(--radius) cw,
	vline to var(--radius),
	arc to var(--radius) 0 of var(--radius) cw,
	close
);
```

## Fallbacks

For each feature, pick the simplest fallback that still serves the design:

1. **Do nothing** if the shape is decorative and the default fallback (a rectangle, with or without rounding) is acceptable or close enough.
2. **Recreate the shape with `clip-path`** if the shape itself carries meaning (e.g. an arrow, or a speech bubble's tail) or is essential to the design.

### Recreating a shape with `clip-path`

`clip-path` only hides what is outside the shape, it does not reshape the element. Within the fallback:

- Borders and box shadows are cut off, so make the border transparent and remove the `box-shadow`. If a shadow is essential, move the background and the `clip-path` to a `::before` pseudo-element, and apply `filter: drop-shadow()` to the element itself.
- Focus outlines are cut off as well, so use a focus indicator that is drawn inside the shape (e.g. a negative `outline-offset`).
- Anything that overflows the shape is clipped, including absolutely positioned descendants such as badges.

Store the shape in a custom property that both the shape and its fallback use, so they cannot drift apart:

```css
.tag {
	--shape: polygon(0 0, calc(100% - 1em) 0, 100% 50%, calc(100% - 1em) 100%, 0 100%);

	@supports (border-shape: circle(50%)) {
		border: 2px solid;
		box-shadow: 0 0.5em 1em rgb(0 0 0 / 0.2);
		border-shape: var(--shape);
	}

	@supports not (border-shape: circle(50%)) {
		clip-path: var(--shape);
	}
}
```


### `border-shape`

Browser support for border-shape: Limited availability.
Supported by: Chrome 147 (Apr 2026) and Edge 147 (Apr 2026).
Unsupported in: Firefox and Safari.

If your Baseline target does not support `border-shape` and the shape is essential, use `clip-path` inside `@supports not (border-shape: circle(50%))` as described above.
The same shape value works in both properties.

### `corner-shape`

Browser support for corner-shape: Limited availability.
Supported by: Chrome 139 (Aug 2025) and Edge 139 (Aug 2025).
Unsupported in: Firefox and Safari.

If the same `border-radius` with regular rounded/elliptical corners works as a fallback for your shape, you don't need to do anything: `corner-shape` will just be ignored in unsupporting browsers.
Especially for `squircle` and `superellipse()`, plain rounded corners are typically acceptable graceful degradation.

If a rectangle would be a better fallback, gate the `border-radius` behind `@supports (corner-shape: bevel)` (replace with the `corner-shape` value you are using).

If the shape itself is essential, recreate it with `clip-path` inside `@supports not (corner-shape: bevel)`:

- `bevel` and `notch` corners: use a `polygon()` with the same vertices.
- `scoop` corners: use `shape()` with one inward `arc` per corner.

Use the same custom properties for the corner sizes in both `border-radius` and the fallback shape.
`border-radius` scales radii down when they would overlap, but coordinates in a shape are used as-is, so clamp each one (e.g. `min(var(--corner-size), 50%)`).
If the `border-radius` uses logical properties, the fallback shape also needs to be mirrored under `:dir(rtl)`, since shape coordinates are always physical.


### `shape()`

Baseline status for shape(): Newly available. It's been Baseline since 2026-02-24.
Supported by: Chrome 135 (Apr 2025), Edge 135 (Apr 2025), Firefox 148 (Feb 2026), and Safari 18.4 (Mar 2025).

If your Baseline target does not support `shape()`, use a `polygon()` with the same overall outline in the `clip-path` fallback, replacing curves with straight edges.
Gate the `shape()` version behind `@supports (clip-path: shape(from 0 0, line to 100% 100%))`.

### Rounded polygons

Browser support for polygon() round keyword: Limited availability.
Supported by: Chrome 150 (Jun 2026) and Edge 150 (Jul 2026).
Unsupported in: Firefox and Safari.

If your Baseline target does not support `polygon(round <length>, ...)` and sharp vertices are acceptable graceful degradation, you can move the rounding to a custom property that is only applied when rounded polygons are supported.

```css
--polygon-rounding: ;
--shape: polygon(var(--polygon-rounding) 0 0, 100% 0, 50% 100%);

@supports (clip-path: polygon(round 5px, 0 0, 100% 0, 50% 100%)) {
	--polygon-rounding: round .3em, ; /* include the trailing comma! */
}
```

If rounding is essential, use `shape()` with an `arc` at each vertex instead.

### `random()`

Browser support for random(): Limited availability.
Supported by: Chrome 156 (Oct 2026), Edge 156 (Oct 2026), and Firefox 161 (Nov 2026).
Unsupported in: Safari.

If the `random()` function isn't supported, the declarations will be ignored and the initial values will take effect, so they also double as fallbacks.

If the custom properties are not registered, there are no initial values, and an unsupported `random()` makes every declaration that references them invalid (the blob becomes a rectangle).
Declare static values first, and only use `random()` where it is supported:

```css
.blob {
	--blob-top: 30%;
	--blob-right: 35%;
	--blob-bottom: 40%;
	--blob-left: 45%;

	@supports (width: random(1px, 2px)) {
		--blob-top: random(--blob-top element-scoped, 25%, 75%);
		--blob-right: random(--blob-right element-scoped, 25%, 75%);
		--blob-bottom: random(--blob-bottom element-scoped, 25%, 75%);
		--blob-left: random(--blob-left element-scoped, 25%, 75%);
	}
}
```

If randomness is essential, use JS `Math.random()` to generate the `--blob-top` etc values and set them on the element.
