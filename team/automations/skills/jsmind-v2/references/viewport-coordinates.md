# Viewport coordinates, and why the map "disappears"

Two coordinate models meet in the exported artifact page. Nearly every report of "the map went off-screen
and I cannot drag it back" is those two disagreeing, not a bad anchor calculation.

- **Native scrolling.** `.jsmind-inner` scrolls; the artifact shell's `fitToContent()` grows the host to
  `inner.scrollWidth/scrollHeight` so the *page* scrollbar reaches the whole map.
- **The viewport transform.** The view writes `translate(...) scale(...)` on the inner box with
  `transform-origin: 0 0`, and on first use takes the box over from scrolling (`overflow: visible`, scroll
  offsets folded into `x`/`y`).

## Invariants worth checking before touching the math

1. **The clip box is `:host`, and the transform assumes it equals the view.** Anything that resizes the host
   to content size makes zoomed-in content paint outside the clip box and outside any scroll range — neither
   painted nor reachable, which is why it reads as unrecoverable rather than "just scroll".
2. **`x`/`y` are map-space coordinates of the viewport's top-left corner, and every writer shares that
   state.** An invariant on the origin (staying inside the content bounds at the current scale) has to be
   enforced once, in `src/view/viewport.ts`, and applied by every writer. If only one writer clamps, another
   pushes the state back out and the guard looks broken.
3. **Clamp in the writers, never in `viewportCssTransform`.** That function is pure formatting; a clamp
   hidden there makes `getViewport()` disagree with what is on screen.
4. **An anchorless `zoomTo` anchors at the middle of `inner.clientWidth/clientHeight`.** That is the visible
   centre only while the host equals the view; grow the host and the "centre" sits somewhere off-screen.
5. **`capture()` must stay independent of the viewport.** `src/view/export.ts` zeroes the clone's
   `transform`; any new transform has to keep that true, or an exported image changes with where the reader
   happens to be looking.

## Diagnosis order

1. Who owns the box — `fitToContent` in `artifact/shell.js`, or `_activateViewport` in `src/view/index.ts`?
2. Is the origin clamped anywhere at all (`grep contentBounds src/view/`)?
3. Does the gesture exist? The shell installs the listeners and passes semantics; `grep addEventListener src/`
   returning nothing but the CLI's browser launcher means the page has no interaction yet — a different
   finding from an interaction that misbehaves.
4. Only then look at the anchor arithmetic in `viewport.ts`.

Layout belongs to the library and gestures belong to the shell. A fix goes on whichever side owns the broken
invariant: moving measurement into the shell forks the layout from the library's, and the online editor that
later reuses the same shell inherits the fork.
