---
name: shape-art
description: Paint reusable watercolor art from the Prompt Studio tool shapes and save it under design/art.
---

# Shape Art pieces

A piece is a recipe in `design/art/<id>.json` and its painted image in `design/art/<id>.png`. The same recipe always paints the same image, so edit the recipe to change the art. Git ignores `design/art`, so pieces there are drafts. To use a piece on a page, copy its image and recipe next to the page, for example a blog banner into `clients/landing-page/src/content/blog/images/`. To repaint it later, copy the recipe back into `design/art` and run `piece render`.

1. Run `pst pstdio.shape-art piece list` to see existing pieces. Read one with `pst pstdio.shape-art piece read --id <id>`.
2. Generate a random piece with `pst pstdio.shape-art piece generate --id <kebab-id> --background ink --width 1600 --height 400`. This makes a 4:1 banner and saves its full recipe and PNG. Use a different id for each blog post. Or supply a recipe with `pst pstdio.shape-art piece save --id <kebab-id> --recipe '<json>'`; omitted fields use the defaults below.
3. After editing a recipe file by hand, run `pst pstdio.shape-art piece render --id <id>` to repaint the PNG.
4. Open the PNG to check the result. Try a few seeds before settling: the seed decides placement, colors, and texture.
5. Delete a piece with `pst pstdio.shape-art piece delete --id <id>`.

Run `pst pstdio.shape-art piece generate --help` for its flags. Background choices are `paper` (default) and `ink`. Width and height default to 1600×900; both accept whole pixels from 64 to 4096. Other settings are random. The result includes the saved seed and file paths; `--json` gives a machine-readable execution response.

Pass `--seed <text>` to repeat the same generated recipe with the same dimensions and background. Omit it for a new random composition. `piece generate` replaces an existing id; `piece render` preserves and repaints that id's current recipe.

Blog banners have paired paper and ink backgrounds. Allow all six shape kinds, including the yellow command and orange automation shapes. Preserve the same settings and seed within each light/dark pair, and give every post a different composition.

## Compare designs

Use **Explore** in Shape Art to compare layouts, palettes or six variations of the current draft. **Shuffle** shows six more seeds. Choose a tile to change just that setting, or **Cancel** to keep the draft. The **Size** control offers banner, landscape, square and portrait formats.

For a matching blog banner pair, choose **Export pair** or run the following command with a fresh ID. Both versions use the same seed, shapes and palette.

```sh
pst pstdio.shape-art piece pair --id blog-night-market \
  --recipe '{"seed":"market","layout":"horizon","palette":"studio","width":1600,"height":400}'
```

This writes the ink piece and its `-light` paper companion, each with a JSON recipe and PNG. If any target already exists, pick a different ID. To generate a single piece, pass `--layout` and `--palette` to `piece generate`. Omitting the layout keeps the original seeded generator.

## Recipe fields

| Field | Default | Meaning |
| --- | --- | --- |
| `seed` | `prompt-studio` | Any text. Changes the whole composition |
| `width`, `height` | `1600`, `900` | Output size in pixels (64 to 4096) |
| `layout` | `scatter` | `scatter`, `shelf`, `solo`, `horizon`, `orbit`, `wave`, `quilt`, `bloom` or `arch` |
| `palette` | `studio` | `studio` uses the site colors. Try `lagoon`, `citrus`, `orchid`, `forest` or `clay` |
| `kinds` | all six | Any of `page`, `command`, `editor`, `skill`, `hook`, `automation` |
| `count` | `9` | Number of shapes (1 to 40). `solo` ignores it |
| `scale` | `1` | 0.2 to 3. Multiplies every shape's size. A smaller shelf fits more shapes |
| `offsetX`, `offsetY` | `0`, `0` | -1 to 1. Moves the whole composition by a fraction of the canvas width and height. Negative `offsetY` lifts the shelf |
| `inkStyle` | `classic` | Preserves the original pigments for saved recipes. The Ink preset sets `vivid` for brighter pigments and a softer glow |
| `backgroundTop`, `backgroundBottom` | `#F7F2E8`, `#EAE1D1` | `#RRGGBB` colors of the vertical background gradient. Light backgrounds glaze pigment like watercolor; dark sheets such as Ink (`#080D20` to `#191C40`) take opaque paint |
| `bleed` | `0.4` | 0 to 1. How far pigment wanders past the outline |
| `layers` | `36` | 4 to 80. More layers give softer edges |
| `texture` | `0.6` | 0 to 1. Blotchy pigment and paper granulation |
| `gradient` | `0.5` | 0 to 1. Color drift inside shapes and background glow |
| `grain` | `0.4` | 0 to 1. Film grain over the image |

Studio on paper uses the landing page illustration colors. Each palette has six distinct colors on ink. Select **Paint → Background → Ink** to try these colors on an older piece. Use **Paper** to return to the original pigments.

Use the PNG as a source image. The landing page optimizes images imported through Astro assets.

For a blog post, use `piece pair` to save the same composition and seed on both sheets. The ink piece uses `<id>` and the paper piece uses `<id>-light`. Both remain opaque. The landing page chooses the image for its active theme. Only the newest post shows artwork in the blog list.
