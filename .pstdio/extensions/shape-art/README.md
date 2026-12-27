# Shape Art

Repository-local tool that paints grainy watercolor art from the six Prompt Studio tool shapes: page, command, editor, skill, hook, and automation.

Open **Shape Art** in the project navigation. Choose **Art settings** above the preview to change the composition, background colors and paint settings on the right; the preview repaints as you go. **Save** writes the recipe to `design/art/<id>.json` and a full-size PNG to `design/art/<id>.png`. Pieces are read from and written to the default project folder. Git ignores `design/art`. To use a piece on a page, copy its PNG and recipe next to the page, for example a blog banner into `clients/landing-page/src/content/blog/images/`.

**Art settings** opens a native Prompt Studio controls view beside the preview. Choose it again to close the panel; the current draft is retained in extension storage and shared by the preview and settings.

## Try a composition

1. Set **Size** to **Banner** for a 1600 × 400 image. You can also choose landscape, square or portrait, or enter custom dimensions.
2. Open **Explore → Layouts**. Choose **Horizon** for a sun and layered hills, **Orbit** for a central shape with satellites or **Wave** for a flowing line. **Quilt** repeats tiles, **Bloom** arranges petals and **Arch** mirrors a curve. The original **Scatter**, **Shelf** and **Solo** layouts are still available.
3. Open **Explore → Palettes** to compare six color sets on the same composition. **Studio** on paper keeps the original colors. In **Variations**, **Shuffle** offers six new seeds at a time. Choosing a tile updates just that setting. **Cancel** leaves the draft unchanged.
4. Choose **Export pair** to compare paper and ink. Enter a new file name and choose **Save pair**. The ink piece uses that name and the paper version adds `-light`. Each gets a JSON recipe and a full-size PNG. The command checks all four paths before writing. A failed write can leave a partial pair. Check the files before retrying.

## Commands

The same commands work from the CLI, so agents can make art too:

```sh
pst pstdio.shape-art piece list
pst pstdio.shape-art piece generate --help
pst pstdio.shape-art piece generate --id blog-banner --background ink --width 1600 --height 400
pst pstdio.shape-art piece generate --id tide --layout wave --palette lagoon --seed seaside
pst pstdio.shape-art piece pair --id sunrise --recipe '{"width":1600,"height":400,"layout":"horizon","seed":"dawn"}'
pst pstdio.shape-art piece read --id <id>
pst pstdio.shape-art piece save --id <id> --recipe '{"layout":"shelf","inkStyle":"vivid","backgroundTop":"#080D20","backgroundBottom":"#191C40"}'
pst pstdio.shape-art piece render --id <id>
pst pstdio.shape-art piece delete --id <id>
```

The bundled skill documents every recipe field.

`piece generate` randomizes the layout, shape selection, count, placement, and paint settings. It saves both the complete recipe and PNG. `--background` accepts `paper` (default) or `ink`; dimensions default to 1600×900 and must be whole pixels from 64 to 4096. For a 4:1 banner, use `--width 1600 --height 400`.

Choose **Paint → Background → Ink** for a midnight blue to indigo sheet. Each palette has six brighter ink colors and a softer background glow. **Paper** returns to the original pigments. Custom colors keep the pigments of the last preset. Older ink recipes open as **Custom** and repaint exactly as saved. Select **Ink** to try the new colors on the same composition.

The Studio palette on paper uses blue and pink background glows. Other palettes tint the background with their own colors. Allow all six shape kinds in future blog banners, including the yellow command and orange automation shapes. Keep each post’s own seed and composition.

Omit the layout to keep the original generator and its seeded choices. An explicit layout enables all six shapes. Each call without a seed gets a new random seed. Pass `--seed <text>` to reproduce the same generated recipe with the same dimensions and background. To repaint an edited recipe, use `piece render` instead. An existing piece id is replaced, just as with `piece save`.

## How it paints

The renderer is plain TypeScript with no canvas dependency, so the browser preview and the saved PNG come from the same code.

- `src/art/layout.ts` and `src/art/arrangements.ts` place shapes for each layout.
- `src/art/watercolor.ts` wobbles each outline and gives every translucent layer a slightly different edge.
- `src/art/render.ts` stacks those layers into a pigment mask, darkens the rim where pigment pools, and applies granulation and a color gradient.
- `src/art/surface.ts` holds the sheet, a gradient between two background colors. On a light sheet, pigment adds up as optical density, so overlapping shapes glaze like real watercolor. It also adds the background glow and grain.
- A seeded random generator makes every recipe reproducible.

## Development

```sh
bun run typecheck
pst extensions check .
pst extensions test .
```

For a blog post, use `piece pair` to save the same composition and seed on both sheets. The ink piece uses `<id>` and the paper piece uses `<id>-light`. Both remain opaque. The landing page chooses the image for its active theme. Only the newest post shows artwork in the blog list.
