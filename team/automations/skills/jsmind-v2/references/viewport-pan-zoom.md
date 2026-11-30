# Viewport: pan, zoom, and where the box size comes from

Depth for anything that touches `zoomTo` / `panTo` / `centerOn` / fit-to-screen, and for triaging a report
of the form "I zoomed and the map went off-screen and I cannot drag it back".

**Check the current state before quoting any of this** — the lines below were true of master when written,
and the fix for the disagreeing-box bug may already have landed:

```bash
grep -n "function fitToContent" artifact/shell.js          # gone once fit-to-screen lands
grep -rn "panTo\|panBy" src/view/index.ts src/view/handle.ts   # comments only = pan not built
grep -rn "contentBounds\|clampViewportOrigin" src/view/*.ts     # no hits = origin is unclamped
```

## Where the state lives

| Layer | File | Holds |
|---|---|---|
| pure arithmetic | `src/view/viewport.ts` | `JmViewportTransform {x, y, scale}`, `viewportPointAt`, `viewportOriginFor`, `zoomViewport`, `viewportCssTransform` |
| DOM side | `src/view/index.ts` | `zoomTo`, `getViewport`, `_activateViewport`, `_applyViewport`, `_viewportCentre`, `_viewportSize` |
| box geometry | `src/view/shadow.ts` | `:host { overflow: hidden }` clips; `.jsmind-inner` is the scroll box, `width/height: 100%` |
| gestures | `artifact/shell.js` | `installWheel` only — the library installs **no** DOM event listeners at all |

Two spaces, named this way in the code: **map space** (layout pixels, origin at the inner box's top-left) and
**viewport space** (screen pixels). `x`/`y` name the map-space point shown at the viewport's top-left, so they
read like a scroll offset — panning right *decreases* `x`.

## The command surface: which space each call takes, and three rulings

`panTo(x, y)` takes **map space** and puts that point at the top-left; `panBy(dx, dy)` takes **viewport
pixels** and divides by the zoom itself. A pointer drag reports travel in screen pixels, so handing it to
`panTo` moves the map `scale` times too far — the split is not cosmetic, and a caller that guesses wrong only
misbehaves at 2x, which is exactly the report that comes back as "跳了一下".

**While the whole map fits at the current scale, `panTo` is a no-op** — not "move to the nearest edge", not
"centre it". There is no band to clamp into, so the call leaves the origin untouched. `centerOn` delegates to
`panTo` and inherits it, so a node can only be brought to the middle while the map overflows the view. State
this in any brief that adds a viewport command; otherwise the worker centres a small map, the case for
"nothing to show" turns into a bug report, and the fix is "the library is broken" when it is the contract.

Rulings from review, worth applying before writing the next viewport card:

- **Activation is a mode, not a side effect of the first command.** A caller that wants "own the box but do not
  move the picture" has no command for it, so it borrows the no-op-ness of `zoomTo(1)` — and the page then
  depends on "same scale ⇒ same origin", which is arithmetic, not contract. Name the mode instead, so the page
  states its intent and the command surface stops carrying a hidden switch. Check who owns activation with
  `grep -n "_activateViewport\|viewportMode\|takeOverViewport" src/view/index.ts` before describing either
  shape as current.
- **A mode is state: name it with a noun and an enumerable value, not a verb and a boolean.**
  `takeOverViewport: false` never says what the other state is called; `viewportMode: 'native' | 'viewport'`
  does, reuses the type `getViewport()` already reports, and survives a third mode without a second rename.
- **Put the option where the concept lives, and move the type with it.** Viewport mode is a view concern and it
  pairs with the margins that decide content size, so it belongs in `ViewOptions` — whose `mind` / `view` /
  `layout` grouping is a deliberate shape that a top-level scalar breaks. The mode type has to be *defined* in
  `common/`, or `common` imports `view/` to name its own config and the layering is inverted.
- **Renaming a config option must not sweep the method of the same name.** A rework note that says "rename
  `takeOverViewport`" gets applied to both the option and the idempotent activation method, and the worker has
  no way to tell they were two things. Say which one changes and which one stays, in the first line.

## The two facts that produce a "lost the map" report

1. **Only `scale` is clamped** (`JmViewportScaleRange`, 0.1–4). `x`/`y` are written unclamped by every writer.
   If pan lands with its own clamp while `zoomViewport` stays unclamped, zoom keeps re-breaking whatever pan
   just fixed — the invariant belongs to the state, not to one operation, so put one
   `clampViewportOrigin(transform, contentSize, viewSize)` in `viewport.ts` and route **all** writers through
   it. Decide once what happens when the content is smaller than the view at that scale (pin it), otherwise a
   small map can still be pushed around.
2. **The page and the library disagree about how big the box is.** `artifact/shell.js`'s `fitToContent()` grows
   the *host* to `inner.scrollWidth/scrollHeight` — the map's **unscaled** size — so the page's own scrollbar can
   cover the whole map. The viewport layer assumes the opposite: its comment says clipping stays on `:host`
   "which is the same size as the view", and `_viewportCentre()` reads `inner.clientWidth / 2`. Activate the
   viewport once (first wheel takes `inner.overflow` to `visible` and folds scroll into `x`/`y`) and the two
   models fight: content painted past the host box is clipped by `:host` and no scrollbar covers it, so it is
   **unreachable** rather than merely off-screen.

## Triaging the report without blaming the math

Split the symptom instead of hunting a sign error:

- **Content leaving the view after an anchored zoom is correct.** `zoomViewport` holds the map point under the
  pointer and pushes everything else away — that is the definition of the gesture, not a bug.
- **"Cannot get it back" is the bug**, and it has three independent causes to check in this order: is pan
  implemented at all (`panTo`/`panBy` still comments? any `pointerdown` in `artifact/shell.js`?); does the clip
  box equal the view (is `fitToContent` still growing the host?); is there an origin clamp (grep above).
- **Anchor space bug, same root cause**: with the host grown to map size, `_viewportCentre()` is the *map's*
  centre, not the visible centre — so any anchorless `zoomTo` (a toolbar button) zooms about a point that may be
  off-screen.

Fix order that keeps the three cards from each inventing their own bounds: hand the box back first (delete
`fitToContent`, which fit-to-screen replaces), clamp the origin in `viewport.ts`, then build pan and
`centerOn` on that clamp. `centerOn` delegates to `panTo` on purpose so it inherits the same bounds.

## `#245` / `#247` / `#259` 这类卡的 brief 怎么写

- 先写清失效模型，再写要改什么："原点是 x/y 的性质，四个 writer 都要守"比"给 pan 加个夹取"能验得多。
- 把"删掉 `fitToContent`"和"加 `clampViewportOrigin`"拆成两句验收，否则只删了 host 那一行、原点照样能跑出界。
- 夹取要有能失败的测试：先 `zoomTo` 到边界外，断言 `getViewport()` 回到内容内；纯算术用例跑在
  `__tests__/view/viewport.test.ts`，真浏览器用例跑在 `__tests__/ui/viewport.test.ts`。
- `export.ts` 里 clone 的 `transform` 被归零（`It is already positioned in the export, not offset by a view
  pan`），所以"先平移缩放再 `capture()`，输出尺寸不变"是一条现成的回归断言——加了视口变换不要把它弄坏。
