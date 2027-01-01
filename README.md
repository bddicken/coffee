# coffee

Interactive 3D coffee guide built with three.js and Vite.

```sh
npm install
npm run dev     # http://localhost:5173
npm test
npm run build
```

`public/entries/linea/` holds the model, manifest and walkthrough of a two-group La Marzocco Linea Classic S.

## Adding an entry

1. Add `{ "id", "title", "subtitle" }` to `public/entries/index.json` (`subtitle` is optional).
2. Put `<id>.glb`, `manifest.json` and `walkthrough.md` in `public/entries/<id>/`.
3. Open it with `?entry=<id>`.

Parsing lives in `src/data.js`.

## `<id>.glb`

glTF binary in meters, Y-up, front facing +Z, origin at floor center. Each component is a node named by its id with extras `{ "id", "layer", "system" }`. Child meshes belong to that component. Draco and meshopt compression are supported.

The floor sits at y = 0 and the default view frames only what is above it. Geometry below y = 0, such as an under-counter pump, is hidden in the exterior view. It appears once the shell is peeled away and in walkthrough steps whose components, flows or camera reach below the floor.

### Materials

glTF PBR materials load as authored, including `KHR_materials_clearcoat`, `anisotropy`, `transmission` and `emissive_strength`. `src/materials.js` adjusts them by shared material name. It adds horizontal brushed anisotropy to `stainless_brushed` and clearcoat to `gauge_face`, `logo_red`, `label_plate`, `plastic_black`, `pcb_green` and `wire_bundle` when the file has none, and sets the emission of `display_red` and `led_white` to a fixed level. It pulls the average color of `brass`, `copper`, `copper_element`, `insulation` and `coffee_grounds` toward reference values and gives `coffee_grounds` a soft sheen. Blended materials, such as `glass_clear` and `hose_clear`, keep full-strength reflections, and those whose name does not start with `glass` thicken toward their edges like tubing. Models with a `glass*` material skip the clearcoat on `gauge_face`.

## Setting and rendering

The exterior view places the model on a café counter whose top is at y = 0, spanning x -1.9 to 3.0 and z -0.4 to 0.6. The café stays in view while the outermost shell layer is shown, including walkthrough steps that list it in `Layers`. It gives way to a plain backdrop when the shell is stripped and in steps that reach below the counter.

Against the backdrop the model is lit by a generated studio (`buildStudio` in `src/setting.js`). Ghosted parts, translucent shells, outlines and flows are drawn in separate passes (`src/overlay.js`), so flows keep moving over a settled frame.

In the café, depth of field follows an autofocus that meters the visible surface of the model at the center of the view, or the selected part or walkthrough subject.

`public/setting/` holds the café with lighting baked in Cycles and the graded environment map that lights the model. In the exterior view, the model also reflects the countertop, and a coarse occupancy grid built at load (`src/occlusion.js`) lets the body block its own reflections. The same file finds, in idle moments after loading, the components the assembled model hides completely, and the café view skips drawing them. To rebuild the café (needs Blender 5.2 and Python with numpy and Pillow):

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

Optional intro (not shown in the viewer).

## Building pressure

Explanation in Markdown (paragraphs, **bold**, *italic*, `code`, bullet lists).

- Pressure: 3 → 9 bar
- Temperature: 20 °C
- Components: water_inlet, pump
- Layers: frame, internals
- Camera: [-0.6, 0.5, 0.85] -> [0.05, 0.16, -0.15]
- Flow (cold d=8 in=water_inlet,pump): [-0.05, 0.08, -0.22], [-0.05, 0.11, -0.2], [0.005, 0.12, -0.15]
- Flow (cold kind=fill d=90 level=0.1-1 in=coffee_boiler after=0): [-0.23, 0.21, 0], [0.23, 0.21, 0]
```

Each `##` heading starts a step. Every field is optional and must sit on a single line.

| Field | Meaning |
| --- | --- |
| `Pressure`, `Temperature` | Free text shown as a readout. |
| `Components` | Component ids to highlight. They are always shown; everything else is ghosted, except in the café, where the machine stays solid. A highlighted part that encloses another highlighted part, like a boiler around its element, turns translucent. |
| `Layers` | Layer ids visible in this step. Default: all non-shell layers. |
| `Camera` | `[position] -> [target]`, framed for a 40° vertical field of view. In the café the camera backs off to keep that framing through its longer lens. The framing assumes a square view. Default: pick an angle that shows the flows side-on and frame the highlighted components and flows closely. |
| `Flow (type ...)` | Two or more points in flow direction. Repeat for several flows. Types: `cold`, `hot`, `coffee`, `steam`, `heat`, `drain`; others get a default color. |

Coordinates are `[x, y, z]` in the model's space.

### Flows

Optional `key=value` attributes follow the type inside the parentheses, separated by spaces and without spaces inside a value. Split a path wherever its kind or diameter changes and chain the pieces with `after`. `src/flow.js` draws them.

| Attribute | Meaning |
| --- | --- |
| `kind` | How the flow is drawn, listed below. Default: `heat` for type `heat`, otherwise `pipe`. |
| `d` | Diameter in millimeters. Defaults: 8 `pipe`, 3 `stream`, 4 `jet`, 50 `spread`, 100 `fill`, 20 `heat`. |
| `in` | Comma-separated ids of the components the flow runs through. They are highlighted even when `Components` leaves them out. |
| `after` | Index, from 0, of an earlier `Flow` line in the same step. This flow starts when that one ends. Default: start with the step. |
| `level` | For `fill`: `a-b` animates the fill fraction from `a` to `b` (0 to 1), and a single value holds it. Default: 1. |

- `pipe`: fluid inside a tube, valve or passage. Points follow the centerline and `d` is the tube's outer diameter. A window cut into the `in` components shows the fluid, and they stay solid even around other highlighted parts. Without `in` it runs as a rivulet over an open surface, and a highlighted container around it turns translucent. Inside a filled vessel and other translucent parts it becomes a drifting current.
- `stream`: liquid falling freely from an outlet of diameter `d` to the surface it lands on. The surface under it stays visible, and hot water gives off vapor.
- `jet`: steam or spray leaving an outlet of diameter `d`. The plume billows out past the last point and spreads over any surface just below it.
- `spread`: fluid soaking through a disc of width `d`, from its entry face to its exit face. A `pipe` that follows it gathers from the whole disc, and its carriers stay translucent above the spouts that feed a `stream`.
- `fill`: the body of water in a horizontal cylinder of inner diameter `d`, between the two ends of its axis. The vessel in `in` turns translucent.
- `heat`: the first id in `in` is the element, which glows along the extent the points mark. Further ids are vessels it warms, which turn translucent. A `fill` in those vessels warms up and boils.
