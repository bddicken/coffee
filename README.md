# coffee

Interactive 3D coffee guide built with three.js and Vite.

```sh
npm install
npm run dev     # http://localhost:5173
npm test
npm run build
```

`public/entries/linea/` holds the real manifest and walkthrough with stand-in geometry built from the blueprint layout by `npm run standin`.

## Adding an entry

1. Add `{ "id", "title", "subtitle" }` to `public/entries/index.json` (`subtitle` is optional).
2. Put `<id>.glb`, `manifest.json` and `walkthrough.md` in `public/entries/<id>/`.
3. Open it with `?entry=<id>`.

Parsing lives in `src/data.js`.

## `<id>.glb`

glTF binary in meters, Y-up, front facing +Z, origin at floor center. Each component is a node named by its id with extras `{ "id", "layer", "system" }`. Child meshes belong to that component. Draco and meshopt compression are supported.

The floor sits at y = 0 and the default view frames only what is above it. Geometry below y = 0, such as an under-counter pump, is hidden in the exterior view. It appears when the shell is stripped and in walkthrough steps whose components, flows or camera target reach below the floor.

## `manifest.json`

```json
{
  "layers": [
    { "id": "shell", "label": "Body panels", "shell": true },
    { "id": "internals", "label": "Internals" }
  ],
  "components": [
    {
      "id": "coffee_boiler",
      "label": "Coffee boiler",
      "subassembly": "Coffee boiler",
      "layer": "internals",
      "system": "brew",
      "description": "Independent brew boiler held at about 93 °C."
    }
  ]
}
```

- `layers` is optional and ordered outermost first. Layers with `"shell": true` are hidden by **Strip shell**.
- The file may also be a bare array of components. Without declared shell layers, the viewer guesses from layer names (`shell`, `exterior`, `body`, `panel`, ...) and otherwise uses the first layer.
- System toggles come from the distinct `system` values.

## `walkthrough.md`

```md
# How the Linea works

Optional intro shown before the walkthrough starts.

## Building pressure

Explanation in Markdown (paragraphs, **bold**, *italic*, `code`, bullet lists).

- Pressure: 3 → 9 bar
- Temperature: 20 °C
- Components: water_inlet, pump
- Layers: frame, internals
- Camera: [-0.6, 0.5, 0.85] -> [0.05, 0.16, -0.15]
- Flow (cold): [-0.05, 0.08, -0.22], [-0.05, 0.11, -0.2], [0.005, 0.12, -0.15]
```

Each `##` heading starts a step. Every field is optional and must sit on a single line.

| Field | Meaning |
| --- | --- |
| `Pressure`, `Temperature` | Free text shown as a readout. |
| `Components` | Component ids to highlight. They are always shown; everything else is ghosted. A highlighted part that encloses another highlighted part, like a boiler around its element, turns translucent. |
| `Layers` | Layer ids visible in this step. Default: all non-shell layers. |
| `Camera` | `[position] -> [target]`, framed for a 40° vertical field of view. Default: frame the highlighted components and flows. |
| `Flow (type)` | Two or more points in flow direction. Repeat for several flows. Types: `cold`, `hot`, `coffee`, `steam`, `heat`, `drain`; others get a default color. |

Coordinates are `[x, y, z]` in the model's space.
