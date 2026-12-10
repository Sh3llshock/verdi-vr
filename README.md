# Verdi herb box: interactive model (desktop + VR)

Built from `../MODEL_SPEC_INTERACTIVE.md`.

| File | What it is |
|---|---|
| `verdi_interactive.glb` | The model: herb box, kitchen counter, phone, carafe, spare block, monthly box. Every object from spec section 2 is in it, named exactly as in the spec, with its origin on its pivot. Interaction settings are in glTF `extras`, and there are 10 fallback clips (`drawer_open`, `drawer_close`, `tray1_pop` … `tray3_lock`, `lid_open`, `pour`). PBR textures (colour, normal, roughness) are embedded, so it looks the same in Blender. About 93k triangles, counting the hidden grown plants of the seedling blocks. |
| `textures/` | Procedural 1–2K tileable textures (oak, limestone, plaster, floor, body, felt, coir, kraft, brushed metal, basil / mint / sage leaves), made by `gen_textures.py`. No downloads, no licences. |
| `index.html` + `app.js` | The three.js / WebXR viewer that makes everything work. |
| `screens/` | Phone pages, 1080 × 2340: block pages, device page (low water, full, with the new basil), confirmations, lock screen. `screens.json` holds the button hotspots. |
| `verdi_interactive.sculta` | Geometry source (Sculta). |
| `postprocess.py` | Turns Sculta's flat GLB into the interactive one: UVs, crease-aware normals, embedded textures (with oak clearcoat and felt / sage sheen), pivots, parenting, extras, empties, clips. |
| `gen_screens.py` | Draws the phone pages. |
| `build.sh` | Rebuilds the GLB and the screens. Run `python gen_textures.py` first if you change the textures. After a rebuild, bump `MODEL_VERSION` in `app.js` and the `app.js?v=` number in `index.html`, so browsers (and the Quest) don't show a cached copy. |

## v4: pots and lids (current)

What changed from v3:
- **Supermarket basil:** a basil in a terracotta plastic pot replaces the spare block on the counter.
- **Root balls:** basil, mint and sage in the device sit on root balls too. The roots show once a plant is out of its pot or slot.
- **Round slots with split oak lids:** each slot has a two-part lid that closes around the stems. Click or tap the lid (or the rim) and both halves swing up; click again to close. Clicking a plant in an open slot also closes the lid.
- **Swap flow:**
  1. Open the lid.
  2. Lift the old plant out.
  3. Drag the basil out of its pot (it comes out as a root ball).
  4. Hold it over the open slot until the green outline shows, and let go.
  5. Close the lid.

  You can also put a plant back into the empty pot.
- **Wrong tries:** pulling a plant out, or dropping one onto a slot, while the lid is closed counts as a wrong try.
- **Removed:** the spring trays, the monthly box and the seedling time-lapse.
- **Objects:** `slot_N_lid_l` / `slot_N_lid_r` (hinges), `plant_basil|mint|sage|new_basil`, `pot_new_basil`, `snap_slot_N`, `snap_pot_new_basil`, `nfc_zone_plant_*`, `nfc_zone_pot_new_basil`. The glTF clips are `lidN_l/r_open|close`.

Older versions are git tags: `v1-interactive`, `v2-textures`, `v3-hands`, `v3.1-vr-perf`.

## Run it

The page has to be served over http. Opening the file directly doesn't work. From this folder:

```
python -m http.server 8765
```

Then open:
- `http://localhost:8765/` for variant A (front drawer)
- `http://localhost:8765/?variant=B` for variant B (top-fill hole)
- add `&facilitator=1`, or press **F**, for the facilitator panel
- add `&quality=low` to switch off ambient occlusion on slow laptops

On desktop the viewer uses ambient occlusion, 4K soft shadows and refractive glass and water. In VR it switches to a Quest 2 performance mode automatically: no shadows, no clearcoat or sheen, 2 lights, foveated rendering, 72 Hz. Each plant's leaves are merged into one mesh, so the whole scene is about 65 draw calls instead of 212.

Three.js loads from a CDN, so the machine needs internet.

**On a Quest:** WebXR only runs on `https://` or `localhost`. Either host the folder on any static https host (GitHub Pages, Netlify, …) and open the link in the Quest browser, or use `adb reverse tcp:8765 tcp:8765` with the headset plugged in and open `http://localhost:8765`. Then press **Enter VR**.

## Controls

**Desktop:**
- Left-click to use something, left-drag to move it.
- Right-drag looks around, scroll zooms, and "Reset view" puts the camera back.
- Refill: click the drawer, or drag it towards you. Then drag the carafe so its spout is over the open drawer. It tilts and pours while you hold the mouse button.
- Blocks: click to pop up, drag out, drop near an empty raised slot (a ghost outline appears), then click to lock.
- NFC: drag the phone over a herb or onto the mark on the oak top (front-right). Clicking the (·) mark on a block sleeve also works. The page opens on the phone and in a large panel on the right, and the panel's buttons work.

**VR:**
- Trigger or grip to grab.
- Short press on a block pops it up or locks it. You can also push down on the herb with your hand.
- Pull the drawer.
- Tilt the carafe past 60° over the drawer or hole to pour.
- Hold the phone near a tag; the controller buzzes.
- Point and click the light bar to cycle on → dim → off.

**VR with your hands (v3):** put the controllers down and the Quest switches to hand tracking. You see your hands.
- **Pinch** (thumb and index finger) near an object to grab it. It follows and turns with your hand, so you can flip the phone to read it. Open your fingers and it's set down on the surface below.
- **Pinch and pull** the drawer front to slide it.
- **Push down** on a herb with your index fingertip to pop the block up or lock it.
- **Tap** the light bar or the phone's screen buttons with your index fingertip.
- **NFC:** hold the pinched phone near a herb or the oak mark.
- Hand tracking on the Quest 2 is less precise than the controllers. For timing data, controllers give cleaner results.

## Start state (test)

Water at 10%, status light amber and pulsing, basil / mint / sage grown in slots 1–3, a spare basil seedling block in front, phone on the left, carafe on the right, closed monthly box on the far left (3 more seedling blocks inside).

## Facilitator panel (F)

- Tester ID and a variant switch.
- Per task: start / done / needed help, a timer, wrong tries and ease 1–7.
- Wrong tries are counted automatically, e.g. clicks on parts that do nothing or pulling a locked block. Task completion is also auto-detected and stored next to the manual time:
  - task 1 when the water passes 20%
  - task 2 when the new basil is locked in and the mint is out
  - task 3 when a basil page opens
- Harvest mode and seedling time-lapse (optional spec features).
- Download the full event log as JSON or CSV.

## Where this differs from the spec

- **Bottom fillet is about 1 cm, not 2.** The drawer starts at Z = 0.3, so a 2 cm fillet would cut into it.
- **The drawer front wraps the rounded right corner.** X 3.8 → 15.8 reaches into the 3.5 cm corner radius. The drawer face is cut from the same body shape, so it follows the curve.
- **Blocks are 5.3 × 5.3 × 7.6 cm**, so they fit inside the 5.5 cm opening, and their tops sit 0.4 cm below the oak.
- **Variant B's fill hole sits right under the light bar** (back-left, as the spec says). Pouring there means aiming under the bar, and on desktop the carafe passes through it. Worth deciding whether the hole should move forward, or whether that's part of what the A/B test should show.
- **"Scale Z" in the spec is Y in the glTF.** glTF is Y-up, and the extras say so (`scale_axis_gltf`).
- **No .blend file.** Blender wasn't connected, so the model was built in Sculta and post-processed straight to GLB. The GLB imports into Blender with names, pivots, custom properties and clips intact.
