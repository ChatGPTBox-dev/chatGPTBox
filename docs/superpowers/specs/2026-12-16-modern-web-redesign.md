# ChatGPTBox Modern Web Redesign Specification

Date: 2026-12-16
Target Platform: Chrome / Edge 125+ (Manifest V3)
Design Language: Native Browser Extension Aesthetic (Chrome / Edge Fluent-Calm Harmony)
Guidance Baseline: Modern Web Guidance (`2026_12_03-43a3eefc`)

## 1. Goals & Scope

Refactor ChatGPTBox's UI, CSS architecture, interactive primitives, and web-platform JS idioms without carrying legacy compatibility shims:

1. **Unified Native-Browser Design System (`src/styles/`)**: Replace fragmented per-surface stylesheets, `@picocss/pico`, bundled `Cairo` fonts, and 1,486 lines of monolithic content-script CSS with a modular `@layer` + `@scope` design system built on `color-scheme: light dark`, `light-dark()`, OKLCH color tokens, `color-mix(in oklab, ...)`, `system-ui` typography, logical properties, standard `scrollbar-color`/`scrollbar-gutter`, and `@media (forced-colors: active)` + `@media (prefers-reduced-motion)` support.
2. **Native Web Platform UI Primitives (`src/components/ui/`)**: Eliminate 5 legacy dependencies (`@picocss/pico`, `react-tabs`, `react-toastify`, `react-draggable`, `file-saver`) by adopting native browser primitives (`<dialog>`, `[popover]`, `<details>`/`::details-content`, ARIA `tablist` + `focusgroup` with roving-tabindex fallback, Pointer Capture + keyboard dragging, `field-sizing: content`, IME-safe `isComposing`, and native blob download).
3. **Four-Surface UI Redesign**:
   - **Popup / Options Settings (`src/popup/`)**: Native Chrome/Edge settings aesthetic with semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), clean grouped settings cards, native switches/checkboxes/radios, accessible horizontal scrollable tabs with `hidden="until-found"`, and responsive single-column Popup (460px) / spacious Options Tab layout.
   - **Independent Panel / Side Panel (`src/pages/IndependentPanel/`)**: Container-query adaptive workspace with collapsible sidebar (narrow drawer mode + wide pinned rail mode), dedicated `IndependentPanel.css` (no longer leaking into host webpages via `content-script.css`), native `<dialog>` confirmation for destructive clear/delete actions, and full-height `ConversationCard`.
   - **Content-Script Injected UI (`src/components/` + `src/content-script/styles.scss`)**: `@scope (.cgb-root)` isolated chat cards, modernized floating selection toolbar (`role="toolbar"` with keyboard arrow navigation and native `<button>` actions), pointer-capture + keyboard-accessible draggable floating window, `field-sizing: content` auto-growing chat composer, native `popover="manual"` `WebJumpBackNotification` toast, and accessible icon buttons with live status announcements.
   - **Video Summary View (`src/components/VideoSummaryView/`)**: Full light/dark mode support through shared tokens (replacing hardcoded light-only blues), semantic status pills, native `<dialog>` modal for paid ASR confirmation (`closedby="any"` progressive enhancement + fallback), smooth `<details>` disclosure (`interpolate-size: allow-keywords` + `::details-content`), and preserved `data-*` contracts.
4. **Verified JS & HTML Platform Modernization**:
   - Update `src/manifest.json` `minimum_chrome_version` to `"125"` and document browser policy in `AGENTS.md`.
   - Add `<!DOCTYPE html>`, dynamic `lang`, and `<meta name="color-scheme" content="light dark">` to `src/popup/index.html` and `src/pages/IndependentPanel/index.html`.
   - Resolve all 22 verified findings from `modern-web-guidance legacy-scan src`: 8 `::-webkit-scrollbar`, 3 `@media (prefers-color-scheme)` theme blocks, 2 `AbortSignal.timeout()`, 3 `new Error(..., { cause })`, and 6 `Promise.withResolvers()`.

## 2. Browser Support Policy

- **Baseline Target**: Chrome / Edge 125+ (`manifest.json` `minimum_chrome_version: "125"`).
- **Native without polyfills (Chromium <= 125)**: `color-scheme: light dark`, `light-dark()`, `oklch()`, `color-mix(in oklab, ...)`, CSS Nesting, `@layer`, `@scope`, Container Queries, `<dialog>` (`showModal()`), `[popover]` (`auto`/`manual`), `@starting-style`, `transition-behavior: allow-discrete`, `overlay`, `scrollbar-color`, `scrollbar-width`, `scrollbar-gutter`, `accent-color`, `field-sizing: content`, `hidden="until-found"`, `inert`, `AbortSignal.timeout()`, `Promise.withResolvers()`, `Error` `{ cause }`.
- **Progressive Enhancement / Lightweight Feature Detection (Chromium 126+)**:
  - `interpolate-size: allow-keywords` (129+) & `::details-content` (131+): pure CSS progressive enhancement; older Chromium opens/closes cleanly without animation.
  - `corner-shape: squircle`: progressive enhancement over `border-radius`.
  - `<dialog closedby="any">` (134+): paired with minimal pointer-bounds light-dismiss fallback when `!('closedBy' in HTMLDialogElement.prototype)`.
  - `focusgroup` (150+): attribute emitted in markup with clean roving-tabindex fallback when `!('focusGroup' in HTMLElement.prototype)`.
  - `<input type="checkbox" switch>`: styled natively with accessible pill toggle CSS (`role="switch"`) for Chromium 125+.

## 3. Design System Architecture (`src/styles/`)

### Cascade Layers
`src/styles/layers.scss` declares:
```css
@layer cgb.reset, cgb.tokens, cgb.base, cgb.components, cgb.markdown, cgb.surfaces, cgb.utilities;
```

### Token Tiers (`src/styles/tokens.scss`)
- **Theme Switching**: `:root` and `.cgb-root` set `color-scheme: light dark` by default, overridden to `color-scheme: light` or `color-scheme: dark` when `[data-theme='light']` / `[data-theme='dark']`.
- **Surface & Brand Tokens** (all via `light-dark()` + OKLCH):
  - `--cgb-bg-canvas`: `light-dark(oklch(98.4% 0.004 250), oklch(19.5% 0.008 260))`
  - `--cgb-bg-surface`: `light-dark(oklch(100% 0 0), oklch(24% 0.01 260))`
  - `--cgb-bg-tonal`: `light-dark(oklch(95.4% 0.012 252), oklch(28.5% 0.014 260))`
  - `--cgb-bg-elevated`: `light-dark(oklch(100% 0 0), oklch(26.5% 0.012 260))`
  - `--cgb-text-primary`: `light-dark(oklch(22% 0.015 260), oklch(93% 0.008 250))`
  - `--cgb-text-secondary`: `light-dark(oklch(45% 0.018 255), oklch(75% 0.012 252))`
  - `--cgb-border-subtle`: `light-dark(oklch(88% 0.012 252), oklch(36% 0.014 260))`
  - `--cgb-border-strong`: `light-dark(oklch(68% 0.018 252), oklch(54% 0.016 255))`
  - `--cgb-accent`: `light-dark(oklch(51% 0.19 258), oklch(76% 0.14 255))`
  - `--cgb-accent-on`: `light-dark(oklch(99% 0 0), oklch(18% 0.03 258))`
  - `--cgb-accent-soft`: `light-dark(oklch(93% 0.045 255), oklch(31% 0.065 258))`
  - `--cgb-danger`: `light-dark(oklch(51% 0.19 25), oklch(73% 0.15 24))`
  - `--cgb-danger-soft`: `light-dark(oklch(95% 0.03 25), oklch(30% 0.06 25))`
  - `--cgb-success`: `light-dark(oklch(48% 0.15 152), oklch(75% 0.14 152))`
  - `--cgb-warning`: `light-dark(oklch(55% 0.15 70), oklch(80% 0.14 75))`
  - `--cgb-warning-soft`: `light-dark(oklch(95.5% 0.035 75), oklch(30% 0.055 72))`
  - `--cgb-focus-ring`: `var(--cgb-accent)`
  - `--cgb-scrollbar-thumb` / `--cgb-scrollbar-track`: >= 3:1 contrast in both schemes
- **Typography**: `system-ui, -apple-system, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif` and monospace `'SFMono-Regular', ui-monospace, 'Cascadia Code', Consolas, monospace`. Strictly `rem` sizing, unitless `line-height: 1.5`, `min-block-size` on interactive controls.
- **Tints**: Always `color-mix(in oklab, ...)` (never `in oklch` with neutrals).
- **Forced Colors**: `@media (forced-colors: active)` overrides tokens to system keywords (`Canvas`, `CanvasText`, `ButtonBorder`, `Highlight`, `HighlightText`).

## 4. Native UI Primitives (`src/components/ui/`)

| Primitive | Replaces | Modern Web Platform Implementation |
| --- | --- | --- |
| `Tabs.jsx` | `react-tabs` | `<div role="tablist" focusgroup="tablist nomemory">` + `<button type="button" role="tab" aria-selected>` + `<div role="tabpanel" hidden="until-found">` + `beforematch` sync + roving tabindex fallback + border underline indicator |
| `ConfirmDialog.jsx` | Inline `display: none` confirm hacks & `window.confirm` | Native `<dialog>` (`showModal()`, `closedby="any"` + pointer-bounds fallback, `overscroll-behavior: contain`, `::backdrop`, `@starting-style`, `autofocus` on safe Cancel action) |
| `ToastRegion.jsx` | `react-toastify` | Native `popover="manual"` top-layer notification region (`role="region"`, `aria-live="polite"`, pause auto-dismiss on `:focus-within`, explicit Close button, `@starting-style` animation) |
| `DraggableWindow.jsx` | `react-draggable` | Dedicated `<button>` drag handle with `setPointerCapture` / `lostpointercapture`, arrow-key repositioning, viewport clamping, and polite `aria-live` announcements |
| `Switch.jsx` | Raw Pico checkboxes for settings toggles | Accessible `<input type="checkbox" role="switch" switch>` with `accent-color` & styled pill toggle |
| `src/utils/download-blob.mjs` | `file-saver` | Native `URL.createObjectURL` + temporary `<a download>` + deferred `revokeObjectURL` |

## 5. Surface Redesign Details

1. **Popup / Options (`src/popup/`)**:
   - Sticky top app header with ChatGPTBox logo, title, quick theme indicator, and modern underlined tab bar (`General`, `Feature Pages`, `Modules`, `Advanced`).
   - Responsive layout via `@container` / viewport width: compact 460px popup mode vs centered max-width 760px options page mode.
   - Settings grouped into crisp rounded tonal cards (`<section class="cgb-card">`), explicit `<label for>` associations, `aria-describedby` helper hints, native range sliders & segmented radio groups (2–5 options), and non-overlapping normal-flow footer (eliminating the `position: fixed; z-index: 2147483647` overlap bug).
2. **Independent Panel / Side Panel (`src/pages/IndependentPanel/`)**:
   - Dedicated `IndependentPanel.css` bundled by `build.mjs` and linked in `IndependentPanel.html`.
   - Container-query responsive shell: wide view shows clean collapsible conversation rail; narrow side-panel view (< 640px) toggles a slide-over `<dialog>` navigation drawer with backdrop so chat gets 100% width by default.
   - Clean session list items (using `<ul>` + proper `<button>` without nesting interactive buttons inside buttons!), native `ConfirmDialog` for "Clear conversations", and quick settings/export/new chat actions.
3. **Content-Script Chat & Floating UI (`src/components/`)**:
   - `FloatingToolbar`: `role="toolbar"` with native `<button type="button">` icon buttons, keyboard arrow navigation, rounded pill surface, and `DraggableWindow` when expanded.
   - `ConversationCard`: Sticky compact header with logo, model selector, and icon toolbar (native `<button>`s with `aria-label`, proper contrast, hover states inside `@media (hover: hover)`).
   - `ConversationItem`: Tonal user prompt bubble vs clean assistant surface, accessible collapse/expand button with `aria-expanded`, native `<button>` retry/copy/read controls, and `role="status"` copy feedback.
   - `InputBox`: Native `field-sizing: content` auto-growing textarea (for non-resizable mode) + preserved top-resize handle in pageMode, IME-safe Enter submit, pill Send/Stop `<button type="submit|button">` with accessible label.
   - `DecisionCard`: Native `<button type="button">` trigger replacing clickable `<p>`.
   - `WebJumpBackNotification`: Native `ToastRegion` (`popover="manual"`).
4. **Video Summary View (`src/components/VideoSummaryView/`)**:
   - Full light/dark theme adaptation via `--cgb-*` tokens and `data-theme` binding in `video-summary-host.mjs`.
   - Clean card layout, tonal source selector bar, semantic status badges, smooth `<details>` disclosures (`::details-content` + `interpolate-size`), and preserved `data-source-choice` / `data-action` attributes for tests and automation.

## 6. Verification Plan

- `npx -y modern-web-guidance@latest legacy-scan src --json` confirms resolution of all 22 deterministic findings.
- `npm run pretty` and `npm run lint` pass with zero errors.
- `npm test` passes all existing 1,566+ tests plus new unit/component tests for `Tabs`, `ConfirmDialog`, `DraggableWindow`, `ToastRegion`, and `downloadBlob`.
- `npm run build` succeeds for both full (`build/chromium/`) and minimal (`build/chromium-without-katex-and-tiktoken/`) variants, verifying `manifest.json`, `popup.{html,js,css}`, `IndependentPanel.{html,js,css}`, `content-script.{js,css}`, `VideoSummaryOffscreen.{html,js}`, and zero CSS minifier errors.
