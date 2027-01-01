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

The floor sits at y = 0 and the default view frames only what is above it. Geometry below y = 0, such as an under-counter pump, is hidden in the exterior view. It appears once the shell is peeled away and in walkthrough steps whose components, flows or camera reach below the floor.

### Materials

glTF PBR materials load as authored, including `KHR_materials_clearcoat`, `anisotropy`, `transmission` and `emissive_strength`. `src/materials.js` adjusts them by shared material name. It adds horizontal brushed anisotropy to `stainless_brushed` and clearcoat to `gauge_face`, `logo_red`, `label_plate`, `plastic_black` and `pcb_green` when the file has none, and sets the emission of `display_red` and `led_white` to a fixed level. Materials with a constant alpha below 1, such as `glass_clear`, keep full-strength reflections, and models with a `glass*` material skip the clearcoat on `gauge_face`.

## Setting and rendering

The exterior view places the model on a café counter whose top is at y = 0, spanning x -1.9 to 3.0 and z -0.4 to 0.6. The café stays in view while the outermost shell layer is shown, including walkthrough steps that list it in `Layers`. It gives way to a plain backdrop when the shell is stripped and in steps that reach below the counter.

In the café, depth of field follows an autofocus that meters the visible surface of the model at the center of the view, or the selected part or walkthrough subject.

`public/setting/` holds the café with lighting baked in Cycles and the graded environment map that lights the model. In the exterior view, the model also reflects the countertop, and a coarse occupancy grid built at load (`src/occlusion.js`) lets the body block its own reflections. To rebuild it (needs Blender 5.2 and Python with numpy and Pillow):

```sh
python3 scripts/setting/fetch.py
python3 scripts/setting/textures.py
blender -b --python scripts/setting/cafe.py -- bake   # or `-- preview`
python3 scripts/setting/env.py
```

Sources are CC0 from Poly Haven (`epping_forest_01`, `poly_haven_studio`, `walnut_veneer`, `oak_veneer_01`, `plastered_wall_03`, `terrazzo_tiles`, `rough_linen`, `pachira_aquatica_01`, `potted_plant_04`, `ceramic_vase_02`, `modern_arm_chair_01`).

## `manifest.json`

```json
{
  "layers": [
    { "id": "shell", "label": "Body panels", "shell": true },
    { "id": "internals", "label": "Internals" }
  ],
  "views": [
    { "label": "Exterior" },
    { "label": "Internals", "hide": ["shell"] },
    { "label": "Boiler", "show": ["boiler"], "xray": ["coffee_boiler"] }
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

- `layers` is optional and ordered outermost first. Parts in layers with `"shell": true` slide outward like panels when hidden, and walkthrough steps hide those layers by default.
- The file may also be a bare array of components. Without declared shell layers, the viewer guesses from layer names (`shell`, `exterior`, `body`, `panel`, ...) and otherwise uses the first layer.
- `views` is optional and lists the stages of the control that peels the model back. `show` and `hide` take layer, subassembly or component ids. `xray` lists components drawn translucent, and `"below": true` frames the parts under the floor too. A view with `show` frames just those parts. Without `views`, each shell layer comes off in turn.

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
| `Components` | Component ids to highlight. They are always shown; everything else is ghosted, except in the café, where the machine stays solid. A highlighted part that encloses another highlighted part, like a boiler around its element, turns translucent. |
| `Layers` | Layer ids visible in this step. Default: all non-shell layers. |
| `Camera` | `[position] -> [target]`, framed for a 40° vertical field of view. In the café the camera backs off to keep that framing through its longer lens. Default: frame the highlighted components and flows. |
| `Flow (type)` | Two or more points in flow direction. Repeat for several flows. Types: `cold`, `hot`, `coffee`, `steam`, `heat`, `drain`; others get a default color. |

Coordinates are `[x, y, z]` in the model's space.
