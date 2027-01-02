# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased](https://github.com/nullorder/runek/compare/v0.20.0...HEAD)

### Added

- A `Vehicle` component: a parked car, cab or city bus, generated from `kind`,
  `seed` and an optional `paint` and `livery`. Spoked wheels sit in arch
  cut-outs, lamps are framed units with indicators, a cab wears a sign and a
  bus has window bays down each side. It is a pure `build` with one cuboid
  collider, so a streamed world can place hundreds; with `lit` its lenses, a
  cab's sign and a bus's windows glow at the world's luminance levels, and the
  light pool lends it one headlamp spot. Its footprint comes from `bounds`.
  Body paint names a new `automotive.paint` material slot, so a world can give
  every vehicle a paint of its own.
- `Ocean` takes its swell as data: `waves` is a list of travelling waves, each
  a `length` (crest to crest), a `direction` in degrees across the world, an
  `amplitude`, and an optional `steepness` and `phase`, at most eight of them.
  The speeds come from deep-water dispersion, so a wave's length alone sets how
  fast it runs. The default has today's lengths, directions and heights; it
  runs about a quarter slower than before, at the speed waves that long run.
- A `Person` is remembered between visits: built figures are kept in the
  browser (IndexedDB, up to 200 MB), so in the docs library every close-up
  figure is in 1.7 s after navigation the second time, instead of 8. They're
  kept under a hash of the code that built them, so an edit to the component
  builds them again. Production builds only; set `LIMIT` to `0` in
  `person/store.ts` to keep nothing on a visitor's device.
- `LightRig` takes `ambientColor` and `hemisphere` to tint the ambient light
  and set the hemisphere light's intensity, and `moon` (`{ direction, light }`)
  to light the night from a moon: after dark the directional light comes from
  its direction, at a strength that follows `light`. None of them change the
  default look.
- `Sky` crossfades the day dome and the stars when the time of day crosses the
  horizon, over `crossfade` seconds (1.5 by default, `0` to swap in one
  frame). Both are always mounted and only a value they already read moves,
  so no material is made and no shader is recompiled; on WebGPU a crossing
  still makes one render pipeline. A world at a fixed time looks as it did.
- `Road` can carry a street's own surface. `lanes` paints a solid edge line
  inside each kerb and a dashed line between lanes, a lane's width being the
  deck's width over the lane count; `joints` cuts concrete panels across the
  deck, each a shade and a slight wander of its own, with a longitudinal
  joint along every lane line; and `wear` polishes tyre paths into each lane
  and chips and fades the paint. The paint is drawn in the deck's own shader
  and varies with `seed`, so an unset road looks exactly as it did. The look
  has a TSL twin for `WebGPURenderer`.

### Changed

- A component's `build` can read the world's luminance levels as
  `ctx.luminance` (the same values `useLuminance()` gives its React form), so a
  built glow is as bright as the world says. Levels at face value key the same
  build as no levels at all.
- `Ocean`'s surface is a sum of Gerstner waves: each crest leans over the
  trough beside it, and the normal is the displaced surface's own, worked out
  per pixel, so the light follows the swell instead of a flat sheet. The water
  is drawn on a mesh whose vertices are dense under the camera and coarse at
  the rim, where the per-pixel normal carries the swell instead; short waves
  fade out of the geometry where the grid can't hold them, so nothing aliases.
  The old look, colours and underside are unchanged.
- Swimmers ride the surface that is drawn: `Ocean`'s `WaterBody.swell` undoes
  the Gerstner horizontal shift before it reads the height, and fades each
  wave where the near mesh does, so a `Player` or a `Person` no longer floats
  off a crest or sinks into one.
- `Bush` and `Hedge` draw their foliage as one mesh each instead of one per
  blob or tuft, with the shades in vertex colours, so the world's static
  batcher merges neighbouring plants that share a look into one draw. A
  bush looks the same. A hedge's tufts now receive shadows and take the
  world's `foliage` material, as a bush's blobs already did, so the two
  can share a batch.
- `Person` builds its figures in workers, so a crowd gets its detail much
  sooner: in the docs library the last close-up figure is in 9 s after
  navigation instead of 32, and on a machine a quarter as fast every figure
  is standing after 5 s instead of more than a minute. There's nothing to
  set up: the worker is part of the component's source, and Vite, webpack 5
  and Next bundle it. It uses one to three workers depending on the machine,
  and fewer while frames are slow. Without workers (an old browser, a content
  policy that blocks them) figures are built on the main thread as before.
- A close-up `Person` has about a third fewer vertices, and looks the same:
  plain cloth, shoes and hats are meshed more coarsely, faces, hair, ribbing,
  collars and lit seams stay fine, and skin under hair and hats is left out.

### Fixed

- `Clouds`, `Flowers` and `Grass` round fractional counts to whole items and
  clamp negative counts to zero, so the generated items and mesh allocations agree.
- Lamps stay lit in development when React StrictMode remounts the light pool after a world suspends.
- The "About this world" panel in `WorldRenderer` and `WorldEditor` is now the
  browser's own modal dialog: focus moves into it, Tab can't reach the page
  behind, and closing it puts focus back on the button. The world takes no
  input while it is open, so W, A, S and D no longer walk the avatar and the
  editor's shortcuts don't change the world behind it. An app that draws
  `WorldAbout` beside its own `<World>` can do the same with `onOpenChange`.
- The workshop's `?src=` accepts a relative address such as `/my.world.json`,
  resolved against the page, as well as a full URL.
- `runek init`, `runek add`, and `runek diff` now resolve an absolute `--dir`
  directly instead of joining it under the current working directory.
- **Breaking:** `parseWorld` now rejects malformed worlds that could previously
  load: out-of-range or malformed `time`, nonpositive or non-finite `unit`,
  `gravity` other than three finite numbers, non-object `palette`, malformed
  `fog` (string color and finite near/far required), non-finite `ground` or
  `luminance` values, nodes without a nonempty string `type`, non-string node
  `id`, non-object `props` (including `null`), and non-array `children`
  (including `null`). Empty string ids still load as before and now produce
  a validation warning. The loader shares structural checks with the workshop
  and CLI; authoring validation also reports malformed dialogue entries and
  nested component props instead of throwing or silently accepting them.

- A `Person`'s skin keeps its warm, wrapped light on three.js r186 and later,
  which moved the shader line the wrap is spliced into. If a release moves it
  again, the skin falls back to plain shading and says so once in the console.
- `Person` clothes have no holes in them. A cape was torn through wherever
  its folds ran, and a belt was a lattice. The back of a robe or a long dress
  was cut off flat, showing the legs, as were long ponytails, some shirt
  cuffs and the crown of a bald head. Vests and tank tops had no cloth at the
  sides, and skin showed at the hips and waist of wider builds.

## [0.20.0](https://github.com/nullorder/runek/compare/v0.19.1...v0.20.0) - 2026-12-18

### Added

- `runek update` re-pulls components and keeps your edits: each file is
  merged between the release you installed, your copy and the new release,
  and lines both sides changed get git-style conflict markers. It adds the
  new release's files and registry dependencies and installs its npm
  dependencies; `--core latest` moves every component and `@runek/core`
  together. `runek diff` shows, per component, whether the registry changed
  it, whether you did, and whether they merge, and with a name prints the
  diff (`--local`, `--upstream`, `--json`, `--exit-code`). `add` and
  `update` now write `runek.lock.json`, which records the release each
  component came from; projects without one work too, since the CLI finds
  the release by comparing files. The MCP server gains an `outdated` tool.
- Conversations: a `Person` or `Interactable` with `dialogue` can be talked
  to. Its prompt offers Talk on E; the lines show in a panel at the bottom
  of the world (the world's body font, the palette's accent), and a line
  with `choices` waits for an answer, picked with the number keys, a click
  or a tap. `goto` on an answer or a line jumps to a line's `id` or ends the
  conversation. The figure stops and faces you while you talk and catches
  up with its route after; walking away or Escape closes it, and talking
  again picks up where it was. All of it is plain JSON in a world file, and
  `runek validate` checks every `goto`. `onSelect` and `onDialogue` report
  what happened; `World dialogue={false}` with `onConversation` (or
  `useConversation()`) lets an app draw conversations its own way. Core
  adds `useDialogue` for components of your own.
- Touch controls: a world on a phone or tablet draws its own controls once
  the screen is touched. A stick appears under the left thumb (a light push
  walks slowly, a push to the rim runs), dragging anywhere else looks
  around, and buttons under the right thumb press the world's `controls`
  actions: Jump, Dive while swimming, the actions of whatever prompt is up
  (Talk, Sit, ...), and the view switch. A key press or a mouse move puts
  them away. `World` and world files take `touch` (`false` never, `true`
  always, `{ "hand": "left" }` mirrors them). Components can add buttons
  with `useTouchButton`, and read `useTouchShown` and `useTouchStick`.
- `runek mcp`: a read-only MCP server for agent clients (Claude Code, Cursor,
  VS Code, Codex, Claude Desktop), over stdio. Its tools search the
  components, return one component's props, validate a world, find nodes
  buried in or floating above the ground (returning the fixed world rather
  than writing it), link a workshop preview, read the docs, and report the
  project's setup. It answers from the registry snapshot that matches the
  project's `@runek/core`, like `add`, and speaks MCP `2026-07-28` as well as
  the earlier handshake-based revisions. It writes nothing and needs no
  dependencies. Add it with
  `claude mcp add runek --scope project -- npx -y @runek/cli mcp`; see the
  new MCP server docs page.
- Zones: wrap a room in `<Zone>` (or a `"Zone"` node in a world file) with its
  openings as portals, and the world stops drawing it while you can't see into
  it. Through each portal in view the next room shows, two portals deep;
  anything else is hidden, casts no shadow, and lends its lamps none of the
  world's lights, so the room you stand in keeps them. A hidden room stays
  loaded, colliders and all, and shows again the frame its doorway comes into
  view. Static batches still merge parts across zones, drawing only those in
  sight, so a zone per room costs no extra draw calls. Portals face a heading,
  or `"up"` for an open roof. `<World zones>` turns it off; the workshop hides
  zones only while you walk the world, and shows, lists and exports them while
  you build. In the library, facing away from the gallery's doorway now takes
  a fifth of the draw calls it did, and a quarter of the shadow draws.
- `useLod(ref, Component.lod)`: detail tiers by distance for any component,
  not only streamed `build`s, and `useZoneAwake()` for per-frame work that
  can rest while its room is out of sight. `Person`, its routes and `Crowd`
  stop moving while unseen and pick up where the clock says.
- A world-level `lod` setting (`1`, or `{ "scale", "budget" }`, also
  `<World lod>`) scales every detail distance, streamed or not. The
  workshop's Export as TSX keeps it, and the world's `touch`.
- A Street of houses template in the workshop: twenty furnished houses on a
  block at dusk, each floor a `Zone` with its door, windows and stairwell as
  portals.

### Changed

- The registry serves recent releases only: every patch of the newest release
  line and the newest patch of the five before it (0.15.0 to 0.20.0 with this
  release). The rest (0.19.0, and 0.6.0 to 0.14.0) are retired and listed
  as such in `/r/versions.json`, and the CLI on one of their cores says so
  and points to `runek update --core latest`.
- Every world binds a new `interact` action to E: interaction prompts and
  Talk use it. An `InteractionAction` no longer needs a `control`; without
  one it's pressed with `interact`. A world that already uses E for an
  action of its own sees both fire beside something to interact with;
  `interact: []` turns the new one off.
- `World` wraps its canvas in a full-size `div` (`position: relative`, 100%
  by 100%), which the touch controls lie in. A world sized by its parent
  looks the same; CSS that selected the canvas's wrapper as the parent's
  direct child needs one more level.
- `stream.lod` and `stream.budget` moved to the world's own `lod`; the old
  keys still work, with a warning from `runek validate` and the console.
- `Person`'s full-detail figure now switches by the shared detail rule:
  built within 10 m of the avatar (was the camera) and dropped past 11.1 m
  (was 13).
- The library no longer raises its light budget: its lamps keep their
  lights at the default of 6 now that the gallery's lamps drop out while the
  hall is out of sight.
- `runek validate` and `runek check-world` work in a project that hasn't
  installed `@runek/core` yet: they fall back to a copy of core's world
  checks bundled with the CLI, instead of stopping with "needs
  @runek/core installed". With core installed they still use the project's
  own.

### Fixed

- Release snapshots are published again, and deploys from `main` work
  again. A GitHub Pages deployment is identified by the commit it was built
  from and a commit deploys only once, so a release tag pushed after its
  commit had already deployed changed nothing (0.19.1 was never served,
  and projects on `@runek/core` 0.19.1 got the 0.19.0 component source).
  `just publish` now pushes the release commit and its tag in one push,
  so the commit's first deploy includes `/r/<version>/`, and warns when the
  commit was pushed first. A tag deploy fails unless `/r/<version>/` is
  being served afterwards. 0.19.1 goes live with this change's deploy.

## [0.19.1](https://github.com/nullorder/runek/compare/v0.19.0...v0.19.1) - 2026-11-30

### Fixed

- A `Rift` off to the side of a wide view no longer draws its far end. Its
  size on screen was taken from how deep into the view it stood, so one
  nearly level with the camera (first person takes in 140 degrees) read as
  huge and cost a whole extra scene pass for a sliver at the screen's
  edge, and two for a pair. It is now sized by how far away it is: the far
  end draws when the opening is big enough to see, wherever it is on
  screen.
- The avatar no longer drops and bobs while a world loads. A `Player` whose
  spawn point is a little over the floor used to fall to it and settle in
  view once the ground's collider arrived; ground within 4 m under the
  spawn point is now ground it starts standing on, at rest (from higher,
  or over water, it still drops in). And on a slow frame (a hitch as
  components mount) gravity ran through every physics step while the float
  spring pushed once, so the capsule fell to the ground and sprang back, as
  much as 0.3 m; the spring now keeps up with every step, and the avatar
  rides at the same height at any frame rate. `PlayerMotion.sag` no longer
  grows under 60 frames a second.

## [0.19.0](https://github.com/nullorder/runek/compare/v0.18.0...v0.19.0) - 2026-11-30

### Added

- Swimming. Open water is something you get into: `Ocean`, `Lake` and
  `Pool` publish where their surface is, and the `Player` wades (slowing
  from the knee up), swims where the still water is over half its height,
  and stands again a little shallower. Afloat it rides the swell the water
  draws, with its eye just over the surface. New `Player` props:
  `swimSpeed` (1.5), `swimSprintSpeed` (2.6, with the `run` key) and
  `swim` (`false` turns it all off).
- Diving. Leaving the ground over water at least a body deep, moving, with
  the feet 0.3 m or more over the surface, is a dive: head first, a glide
  under the surface, then up. From a standstill the avatar drops in feet
  first.
- Climbing out. A swimmer pushed into a bank, a step, or a ledge up to
  0.9 m over the water (a pool's rim, a dock, a jetty's edge) is lifted
  onto it, so a shore too steep for the controller's ground spring still
  lets you out. Higher sides (a ship's) have ladders.
- `Person` swims. Strokes are built in as canonical humanoid poses: it
  treads water when still, swims breaststroke up to 1.9 m/s and a front
  crawl above, and makes an arrow of itself in a dive. A `Player`'s body
  follows the avatar; a figure placed in water over half its height treads
  at the surface, and a walker swims the stretch of its route that crosses
  water. Names, bubbles, emotes and prompts ride over a swimmer's head.
  New prop `swim` (`false` keeps a figure on its feet under water).
  `strokePose(stroke, phase, pose)` and the `Stroke` type are exported.
- `PlayerMotion.swim` (`'swim' | 'dive' | 'glide' | null`), `immersion`
  and `submerged`, so a remote copy of a player swims as they do.
  `PoseContext` carries `swim` and `submerged`; a `PoseSource` with a
  `swim(ctx, out)` method is asked for the stroke in the water, and one
  without it leaves the built-in strokes to play.
- `useWater(body)`, `waterAt(waters, x, top, z)`, `planeWater(object, size,
  { wave, depth })` and `useWorld().waters` in `@runek/core`: the registry
  of water a figure can get into. A water component of your own joins with
  one `useWater` call.
- Swimming down. Hold the new `dive` control (C by default) and a swimmer
  goes under at the swimming speed, as far as the bed; let go and it floats
  back up. A dive carries on down while it is held. `PlayerMotion.swim`
  gains `'under'`, and a `Person` swims it with a long pull and a frog
  kick, lying along the way it moves. `dive` is a world control like the
  rest: remap it in `controls`, or bind it to `[]` to turn it off.
- The view from under water. While a `Player`'s camera is below the
  surface, the world's fog becomes the water (its color, and a range as
  short as the water is clear) and a backdrop of that color stands in for
  the sky and everything further off; back above, the world's fog is as it
  was. `Ocean` and `Lake` are drawn from below too: the sky's light through
  a window overhead, the sun where it comes down through the surface, a
  shade of the deep past that, fading out with distance. `Pool`'s water is
  drawn on both sides. New `Player` prop `underwater` (`false` leaves the
  view as it is above); `player/Underwater.tsx` can be mounted beside a
  camera of your own. Works under `WebGLRenderer` and `WebGPURenderer`.
- `WaterBody.color` and `clarity` (what the water looks like from inside),
  set by `Ocean`, `Lake` and `Pool` and accepted by `planeWater`. The
  sample `waterAt` returns now carries the `body` it found.
- A hauling-out pose. Getting out over a wall (a pool's rim, a dock: a
  ledge over the water whose top stands 0.9 m or more over the bed) is
  published as `PlayerMotion.ledge`, the height the feet still have to
  rise. A `Person` reaches for the top, presses up on its hands, brings a
  knee up and stands. Banks and steps are still a plain lift. `Stroke`
  gains `'under'` and `'climb'`.
- Ladders. A new `Ladder` component (steel, timber or rope; `height`,
  `width`, `rung`, `lean`, `rails`) that the `Player` climbs: push at one
  to take hold, from the ground, the air or the water; push at it to climb
  and away to go down; the jump key lets go. At the head, with a landing
  behind it, the avatar steps over onto the landing, and from the landing
  walking out over the edge steps back down onto it. New `Player` props
  `climb` (`false` turns it off) and `climbSpeed` (1.2 m/s, half again with
  `run`). `PlayerMotion.climb` is now set by the `Player` itself on a
  ladder, and a `Person` body climbs hand over hand by it, as it does for
  an app that pins the avatar on a ladder of its own (`ladderPose` and
  `LADDER_RUNG` are exported).
- Boarding ladders. A `Ship` hangs a rope ladder down the side across from
  its gangway, from a new entry port in the bulwark to under the waterline
  (`ladder`, default on), and a `Dock` has a steel ladder down its seaward
  end into the water (`ladder`, default on).
- Ledges. A jump at a wall whose top comes within reach of the hands (up
  to about 1.15 times the avatar's height over its feet) catches it and
  pulls the avatar up onto it, with the same hauling pose, published on
  `PlayerMotion.ledge`.
- `useLadderBody(body)`, `planeLadder(object, { height, width, rung, lean
  })`, `ladderReach(span, x, y, z)` and `useWorld().ladders` in
  `@runek/core`: the registry of ladders a figure can climb. A climbable of
  your own joins with one `useLadderBody` call.
- More strokes. A `Person` swims backstroke, butterfly and a dog paddle,
  and floats on its back, beside breaststroke, the crawl and treading
  water. Each figure falls into a seeded habit (most swim breaststroke and
  a crawl and tread water; some paddle or swim on their backs, some swim
  butterfly, some float when still), so a `Player`'s remote copies swim as
  it does. New `Person` prop `stroke` (`'auto'`, `'breast'`, `'crawl'`,
  `'back'`, `'fly'`, `'paddle'`, `'float'`). `swimHabit(seed)` and the
  `SwimHabit` and `SwimStyle` types are exported; `StrokeTrim` gains
  `roll`, which lies a body on its back.
- A figure swimming on its own body lifts its collider to the surface with
  it, so the avatar swims into it rather than over it, and walkers steer
  round one placed in the water.
- `Crowd` swims: a walker whose lane runs into water over half its height
  lies forward at the surface with its legs kicking, easing over as the
  water deepens.
- Builds in a worker. A streamed world can run its components' `build`s
  off the main thread: give `WorldRenderer` (or `WorldNodes`) a
  `buildWorker` factory for a worker whose module calls
  `serveBuilds(registry)` from the new `@runek/core/worker` entry. Results
  are cached by props. A type the worker can't build, or every build once
  the worker fails, builds on the main thread instead. `BuildService` is
  exported for hand-rolled setups.
- LOD tiers. A component with a `build` can declare `lod = { simple, none
  }`, distances in units: further off a streamed world builds it with
  `ctx.lod = 'simple'`, and past `none` it isn't drawn. Colliders and
  lights stay the full build's. New `stream` keys: `lod` (scales every
  tier distance; `0` keeps full detail everywhere) and `budget` (the most
  built nodes at full detail, nearest first). `Crate`, `Bench`, `Barrel`,
  `Pillar` and `Stool` have tiers.
- Instancing across nodes. In a streamed world, identical built parts
  across nodes draw as one instanced mesh per cell, so a street of a
  thousand crates is a handful of draws. `stream.instance: false` turns it
  off. `PartInstancer` is exported.
- `Barrel`, `Pillar` and `Stool` export a `build`, so streamed worlds
  mount them without React.
- `Component.bounds`, a fixed `[w, h, d]` or a function of the props: the
  footprint a streamed world indexes a component by. A single-number
  `size` counts too. `runek validate` warns about a composite without
  `bounds` in a streamed world.
- Built shapes gain `torus`, and built colliders an upright `cylinder`.
- The workshop plays a world's `stream` setting, with builds in a worker.
- Splashes, ripples and a wake. A body in water leaves rings that spread
  and fade: a line of them behind a swimmer opens into a wake, a slow one
  now and then round a figure treading water or wading, and going in is a
  splash sized by the fall, with drops thrown up from a dive. Drawn for the
  `Player` (in first person too) and for every `Person` in water, as two
  instanced draws that exist only once a body has been in water.
  `Player`'s `seed` sets how its splashes scatter. `water/trail.tsx`
  exports `WaterTrail` for a body of your own.
- `Terrain` gains `shore`: the width, in units, of a beach around an
  island (one with `falloff`). Past the land's edge the ground falls 2
  units across it at one slope, from just above the world ground to
  wading depth, before it drops to the deep, so an avatar can walk up
  out of the sea: `shore: 6` slopes at about 18°, where the coast of a
  small island without it runs past 60°. Land near the coast is lowered
  to meet the beach. Worlds that don't set `shore` keep every height
  they had. The workshop's "Island cove" template has one, and its dock
  now starts on the beach.

### Changed

- **Breaking:** a `Player` no longer walks the bed under an `Ocean`, a
  `Lake` or a `Pool`: it floats and swims, and water from the knee up slows
  its walk. A `Person` placed in water over half its height floats up to
  the surface. Pass `swim={false}` to either for the old behavior.
- The third-person camera rides higher behind a swimmer: at least 20
  degrees over an avatar afloat at the surface, looking down at it, where
  it used to skim the water at the swimmer's eye level. The mouse and the
  look keys still raise it further, and under water it follows level.
- The default controls bind `KeyC` to `dive`. A world that already uses C
  for an action of its own will also dive on it in water: move one of the
  two, or bind `dive: []`.
- A `Dock` and a `Ship` now draw a ladder by default (and a `Ship` cuts an
  entry port in its bulwark for it, with no waist cannon in its way):
  `ladder={false}` keeps the old look.
- A `Person`'s body carries `userData.figure`, and the `Player` never
  climbs or hauls itself onto one.
- **Breaking:** `BuiltCollider` is now a union (`{ cuboid }` or `{ cylinder
  }`). Code that reads `collider.cuboid` directly must check which one it
  is.
- **Breaking:** `StreamOptions` gains required `lod`, `budget` and
  `instance` fields. Hand-built options need them; `DEFAULT_STREAM` has
  them.
- `Barrel`'s collider is an upright cylinder round its belly instead of a
  convex hull.
- Contract: instancing repeated geometry inside a component is now a MUST.
  Anything placed in a streamed world needs a footprint (a composite's
  `bounds`, a component's `bounds`, or a `size` prop). A `build` must
  survive a structured clone, and LOD tiers may change only parts. New
  §10 rule: a climbable publishes itself with `useLadderBody` and keeps
  its collider behind its rungs.

### Fixed

- `Ocean` and `Lake` stood still under `WebGLRenderer`, and the `Ocean`'s
  horizon ignored the range of the world's fog: react-three-fiber copies
  the uniforms it is handed for a `<shaderMaterial>`, so the clock and the
  fog range written each frame never reached the shader. The waves move
  again, and a swimmer rides the swell that is drawn. Both now build their
  material themselves.
- `Person`: no clothing layer passes through another. Each garment sits a
  few millimetres over the layers under it wherever it covers them, so a
  hoodie no longer shows the seat of the jeans as two dark ovals and a coat
  clears a thick sweater, while hems, necklines, sleeve ends and open
  fronts still show what is under them.
- `Person`: a hoodie reads as one, with its hood lying on the upper back
  and a pouch across the belly, each a fold shade of the hoodie's color.
- `Person`: a `belt` accessory goes on the bottoms under a top that hangs
  over the waist (a hoodie, a jacket) instead of round it, and stays over
  a tunic, coat, dress or robe.
- `Pool`'s exit steps can be walked: the stock `Player` climbs from the
  basin floor onto the deck and back down. The steps were three 0.4 m
  blocks with a 0.47 m rise to the coping, taller than the avatar floats
  above the ground, so it stalled against them. The flight now has
  0.25 m risers, as many as the depth needs, under one sloped collider
  that ends level with the coping.
- `Pool`'s basin walls are solid. They were drawn without colliders, so
  an avatar walking into one from the basin floor was pressed under the
  coping, went out through the wall and fell off the edge of the basin
  floor.
- `Player` keeps its pace on a slope whichever way it walks. Backing
  down a 32° ramp went 0.6 m/s and walking across it 0.9 m/s, against
  2.2 and 2.5 facing the way it went, and stairs taken backwards were
  slow the same way. ecctrl's slope ray stayed in front of the camera;
  it now leads the way the avatar is moving.

## [0.18.0](https://github.com/nullorder/runek/compare/v0.17.0...v0.18.0) - 2026-11-14

### Added

- Material slots: a look can name the surface it stands for (`slot:
  'asphalt'`, `'glass'`, `'wood'`, …, listed in `MATERIAL_SLOTS`), and
  `<World materials>` answers slots with an app's own materials, or a
  function that makes one from the look. One entry changes every such
  surface in the world with no component edits; slots it leaves out draw
  as before. Registry components name their slots (`Road` deck `asphalt`,
  `Wall` `plaster`, `Window` `glass`, furniture `wood`, …).
  ([#62](https://github.com/nullorder/runek/issues/62))
- `fonts.fallback`: a font URL, or a list in order of preference, for text
  a role's font can't fully draw. A `Sign` is drawn in whichever declared
  face covers most of its text. `runek validate` warns about a `Sign` whose
  text the bundled font can't draw, and about unknown font roles.
  ([#66](https://github.com/nullorder/runek/issues/66))
- Shared reflections: `useMirrorMaterial(look, strength)` gives a flat
  surface the world's reflection for its height, and `<World mirrors>`
  caps how many heights reflect (default 2, at half the screen's size).
  Every reflective surface at one height shares one extra scene render a
  frame, drawn only while one of them is in view. `Floor` `reflect` and
  `Road` `wet` use it. `scenePass()`/`inScenePass()` keep passes that draw
  the scene (mirrors, `Rift`) from nesting.
  ([#63](https://github.com/nullorder/runek/issues/63))
- Tiled lighting under `WebGPURenderer`: every `useLight` point lamp gets
  a light of its own (up to `lightBudget.point`, default 1024 there),
  shaded by three's `TiledLighting`, so a street of 200 lamps is fully lit
  with no hand-offs. Spotlights, and `WebGLRenderer`, keep the light pool.
  ([#65](https://github.com/nullorder/runek/issues/65))
- Every registry component renders under `WebGPURenderer`: `Lake`,
  `Ocean`, `Grass`, `Screen`'s static, `Portal`, `Rift` (live far view
  included), `Sky` and its stars, `Person` skin, `Sign` text, mirror
  surfaces and the first-person lens each carry a node (TSL) twin of their
  GLSL, loaded only when the renderer is WebGPU, so WebGL worlds never
  download `three/webgpu`. `useNodeRenderer()` and `lazyModule()` in
  `@runek/core` let any component do the same. Under WebGPU a `Rift` skips
  its cut-away plane and a `Sign` draws no `glow` halo.
  ([#67](https://github.com/nullorder/runek/issues/67))
- Streaming for dense worlds: `"stream": true` (or `{ radius, cell }`) in a
  world file mounts only the top-level nodes near the viewer, from a cell
  index of their positions and footprints (composite `bounds`, or `size`),
  with a margin so boundaries don't flicker. 2,000 crates go from 29k
  meshes to about 300 near the viewer. `Player`, `Sky`, `Ocean`, `Clouds`
  and `LightRig` stay mounted. `WorldRenderer` takes `stream` to override
  the file.
  ([#64](https://github.com/nullorder/runek/issues/64))
- Component builds: a component can export its geometry as data,
  `Component.build = (props, ctx) => Built` (parts, colliders, lights),
  and render it with `<BuiltView>` / `useBuilt`. A streamed world mounts
  such components straight into the scene and the physics world without a
  React component per node (`BuiltNodes`), roughly halving the cost of
  loading a neighbourhood; identical shapes share one geometry and
  identical nodes build once. `Crate` and `Bench` have builds;
  `stream.build: false` opts out.
  ([#64](https://github.com/nullorder/runek/issues/64))
- `<World now>`: the world's wall clock, in epoch milliseconds (default
  `Date.now`). Walking `Person`s, their `departAt` trips, live day/night
  and `Clock` all read it through `useWorld().now()`, so a multiplayer app
  can hand every player one server-synced clock and see the same world.
  `clockHours`, `currentHours` and `resolveWorldTime` take an optional
  instant to read at. ([#53](https://github.com/nullorder/runek/issues/53))
- `<World renderer>`: the renderer to draw with, passed to the canvas as
  R3F's `gl` (parameters, an instance, or a sync or async factory), so an
  app can run on three's `WebGPURenderer`. `shadowRate` now also works
  where the renderer has no shared shadow switch, through each
  shadow-casting light's own. ([#54](https://github.com/nullorder/runek/issues/54))
- `useWorld().playerControl`: a teleport handle for the player's avatar.
  `playerControl.current?.teleport([x, y, z], { yaw, keepVelocity })`
  moves the body and its camera together, so the view doesn't sweep, and
  works from outside the canvas (a network message, a button). `Rift`
  carries the avatar through it. ([#52](https://github.com/nullorder/runek/issues/52))
- `Player` props for the body and its pace: `height`, `radius`,
  `eyeHeight`, `speed`, `sprintSpeed`, and `cameraDistance` for third
  person. The defaults are the old fixed values.
  ([#55](https://github.com/nullorder/runek/issues/55))
- A canonical humanoid skeleton on `Person` rigs: the bones under their
  VRM 1.0 names, and `applyPose(rig, pose, weight)` writing a pose given
  relative to a T-pose facing +Z, so the identity pose stands any figure
  in a T-pose and one authored pose reads the same on every build. Names
  a rig lacks (`upperChest`, the shoulders) fold into the bones below.
  `HUMANOID_BONES`, `HumanoidPose` and `humanoidFromTPose` (which measures
  a glTF rig standing in T-pose) let other rigs share the same clips.
  ([#56](https://github.com/nullorder/runek/issues/56))
- `Person` `poseSource`, and `PoseSourceContext` to give every figure
  below it one: a source fills a canonical pose each frame from the
  figure's speed, distance walked, heading, look direction and leg length,
  in place of the built-in walk cycle. Authored poses (sitting, waving,
  drinking) and the head turning to look still play over it, and removing
  it brings the built-in motion back without a remount.
  ([#57](https://github.com/nullorder/runek/issues/57))
- `useWorld().playerMotion`: the avatar's live motion for net code, in
  every view. ([#58](https://github.com/nullorder/runek/issues/58))
- World `luminance`: how bright each kind of glowing surface is (`screen`,
  `sign`, `tube`, `lamp`, `flame`), in scene-linear units relative to
  diffuse white, on `<World luminance>` and in world files. Screens,
  monitors, TVs and arcade screens follow `screen`, `NeonStrip` and an
  arcade marquee `tube`, lamp bulbs and the shades and glass they light
  `lamp`, and campfires and torches `flame`, so one number in the world
  file rescales every surface of that kind and a world sets its exposure
  in one place. Every level defaults to 1, today's look. `useLuminance()`
  reads the levels and `glowLook(color, level)` builds the shared unlit
  look for a color at one. ([#60](https://github.com/nullorder/runek/issues/60))
- `Sign` `lit`: the text glows, unlit and brightened by the world's `sign`
  level (or another level by name), so it reaches bloom.
  ([#60](https://github.com/nullorder/runek/issues/60))
- `Sign` `twoSided`: two faces back to back, so a sign standing free of a
  wall reads left to right from both sides and neither face shows through
  the other. ([#69](https://github.com/nullorder/runek/issues/69))
- A city kit. `Tower`: a procedural tower from a seeded shape grammar
  (podium, setback, shaft, crown) in four `era`s (`concrete`, `tenement`,
  `glass`, `makeshift`), with shop bays, lit rooms, trims and decals drawn
  by one shared facade shader that batches, and a facade kit hung on the
  faces in `frontage` (lit shops with their names, blade signs, awnings,
  AC units, pipes, cables, one big sign, light pooled on the pavement).
  The kit's parts are components too: `AcUnit`, `PipeRun`, `CableSag`,
  `Vent`, `Awning`, `RollerShutter`, `BladeSign` and `VendingMachine`, each
  an instance in the world's shared kit meshes, so a street of them is
  four draws.
- Street light and signs: `StreetLamp` (a lens, a haze cone and a pool of
  light on the street, two draws for any number of lamps), `NeonSign`
  (words bent out of tube that hum, buzz and drop out on the world clock),
  `Billboard` (ads as data, cut one to the next through torn strips, with
  `SAMPLE_ADS`) and `Hologram` (a beam and a cage of rings that keep time).
- Weather and street: `WetStreet` (a rain-soaked `Road` with puddles,
  paint and crossings, reflecting per pixel through the shared mirror),
  `Rain` (streaks, splashes, snow and puddle rings around the camera,
  sheltered under roofs, with `weatherAt(unixMs)` as the weather on a
  clock) and `SteamVent`.
- Distance and crowds: `GlowSky` (a night sky lit from below, with a cloud
  deck that parts on stars and a moon in its phase), `Skyline` (a district
  on the horizon), `Crowd` (walkers in bulk on node-local lanes, three
  draws however many) and `FlyingTraffic` (hovercar lanes on the world
  clock).
- `CoffeeGear`: what a cafe brews with and shows off, one `kind` to a node
  (espresso machine, grinder, pour-over bar, siphon, cold drip, roaster
  and more).
- Under `WebGPURenderer` the city kit has TSL twins, simpler in places:
  `Rain` draws nothing, `WetStreet` is damp asphalt with an even
  reflection, `NeonSign` flickers as one, `Hologram` has no scan lines,
  `GlowSky`'s deck stays closed, and the tower facade has no interiors or
  decals.
- `CeilingLight` `reach` (how far its light carries, so a dim room light
  wins the light pool while the viewer is in its room), `light` (off, the
  fitting glows without asking for a real light) and `kind: 'panel'` (a
  lit strip, never seeded).
- `skipMirrors(object)` keeps an object out of every mirror plane;
  `useMirrorMaterial(look, strength, surface)` takes a `MirrorSurface`
  that varies the reflection per pixel; `shareMaterial(material)` lets the
  static batcher merge a material a component made itself. A streamed
  world reads a node's footprint from `width` and `depth` props too.
- `Person` `style: 'punk'`: a figure drawn the way an animator would,
  with long legs, tall flat eyes under a lash line, a tick for a nose,
  hair in chunky locks, and flat two-tone color inside an ink line. Under
  `WebGPURenderer` it takes three's toon node material, without the rim
  light and the ink line.
- `Person` bodies are built in layers (frame, muscle, soft tissue), with
  four new builds: `athletic`, `heavy`, `petite` and `lanky`. A seed still
  rolls only `slim`, `average` and `stocky`. `anatomy` builds the bare
  frame (`bones`), the frame with its muscles (`muscle`) or the finished
  body (`surface`, the default).
- `Person` hairstyles `bob`, `twintails`, `spiky`, `fringe` and `curtain`,
  and a street wardrobe: `jacket`, `croptop`, `tank`, `cargo`, `pleated`,
  `stockings`, `sneakers`, `runner`, `shell`, `techvest`, `joggers` and
  `hightops`; outfits `bomber`, `crop`, `tank`, `pleated`, `shorts`,
  `runner`, `shell`, `rig` and `street`; a `beanie`; and the accessories
  `headphones`, `mask`, `backpack` and `visor`. Street wear has lit seams
  in `trimColor`, which shine on a punk figure. `PERSON_COLORS.hairDyed`
  lists dyed hair colors.
- `playerControl.pin(spot, to?)` holds the avatar at a spot (a seat, a
  ladder rung) with its own movement off, carrying it there and facing it
  `spot.yaw`. Its motion reads as standing still, sitting (`pose: 'sit'`)
  or climbing (`climb`), and a carried `Person` sits when told to.
  `pin(null, to)` lets it go.
- `playerControl.limitSpeed(speed)` caps the avatar's speed over the
  ground while something slows it (deep water, mud, snow).
- `PlayerMotion` `course`, `pose`, `climb` and `sag`, and `PoseContext`
  `course`, `climb` and `position`: in first person, below a jog, an
  avatar that backs up or steps aside keeps facing where it looks and
  publishes the way it travels, so a pose source can play a backpedal or
  a sidestep.
- `routed`, from `Person`: every figure walking a route, with where it
  stands now and `where(t)` for where its route has it at any other time.
- `CAMERA_PASSES`: `collisionGroups` for a collider the third-person
  camera may pass through (glass, a stool) while bodies still run into it.

### Changed

- `just perf` counts draw calls per frame without shadow passes, and the
  shadow passes' draws per pass, and budgets each. Shadow maps redraw 30
  times a second, so the old per-frame total rose as the frame rate fell:
  the same build read about 100 draws higher on a slow run, and CI's
  software renderer, which carries a shadow pass in every frame, sat one
  draw under the spawn budget. The library's gallery exhibits also settle
  in seconds instead of frames, so CI, at a frame every few seconds,
  measures the whole gallery instead of one still hiding its exhibits.
- Contract §2: wall-clock motion and time of day read the world's clock
  (`useWorld().now()`), not `Date.now()` or `new Date()` directly.
- **Breaking:** `PlayerMotion` has six new required fields (`distance`,
  `vertical`, `grounded`, `heading`, `lookYaw`, `lookPitch`), so a
  `PlayerMotionContext` value you build yourself must fill them. `Player`
  publishes the fuller motion after every physics step in every view, so
  the body it carries strides with the same frame's distance. The body
  turns to face the way it travels and holds that heading when it stops,
  instead of strafing square to the camera; in first person at rest it
  turns to the camera. A `Person` body looks where the camera looks, and
  a teleport's `yaw` turns the body too.
  ([#58](https://github.com/nullorder/runek/issues/58))
- Changing a `Person`'s look without changing its proportions (a shirt
  color, a hat) keeps its skeleton, so a walking figure no longer snaps
  back to its bind pose and restarts its stride.
  ([#70](https://github.com/nullorder/runek/issues/70))
- A `Screen` banner's text glows with the screen (at the `screen` level,
  not tone mapped), like its backdrop already did, so it reads a little
  brighter than before. ([#60](https://github.com/nullorder/runek/issues/60))
- Contract §4: a texture a component computes itself at runtime (a seeded
  data texture, a canvas painted from the world's fonts, a depth map drawn
  from the scene) is not a binary asset.
  ([#61](https://github.com/nullorder/runek/issues/61))
- The third-person and overhead cameras stop at walls, floors and roofs:
  a ball the size of the camera's near plane is swept through the physics
  world from the avatar's head. ecctrl's own wall test missed walls that
  static batching had merged, and overhead flew over roofs. Thin posts
  don't stop it.
- A `slim` or `stocky` `Person` now takes its build's stature and head
  size in every style (a stocky adult is about 7% shorter, with a slightly
  larger head). `average` bodies and every face are unchanged.
- `Person` is posed every frame within 22 units of the camera, every third
  frame to 45 and every sixth beyond. A far figure's garments draw as one
  mesh per material, bones rebuild their matrices only when posed, and the
  figure scheduler builds for at most 3 ms a frame and keeps 8 full-detail
  builds.

### Fixed

- `serializeWorld` keeps a world's `luminance`, which saving from the editor
  or the workshop used to drop.
- Text never fetches a font from a CDN: a character no declared font has
  (an arrow, a CJK character, an emoji) used to send troika-three-text to a
  public font index. `Sign` now sets troika's default font to a face built
  in code that draws a box for it, so `runek add sign` now also installs
  `troika-three-text` (the same version drei already brings).
  ([#66](https://github.com/nullorder/runek/issues/66))
- A walking `Person` with its own body strides with the distance its
  drawn body has reached, a frame behind its route, so its feet no longer
  run a frame ahead of where the body is drawn.
  ([#57](https://github.com/nullorder/runek/issues/57))
- Shared materials keep colors brighter than 1 apart: `useMaterial` keyed
  colors by their 8-bit hex, which clamps, so white at 4x and white at 20x
  got the same material. ([#59](https://github.com/nullorder/runek/issues/59))
- A large `Screen` seen from a distance no longer flickers: the gaps
  between its layers (the mat, the picture, a banner's text) grow with the
  screen instead of staying a fraction of a millimetre.
  ([#68](https://github.com/nullorder/runek/issues/68))
- A helper shared by several registry items (`nodes/uniforms.ts`) no
  longer makes them depend on one another: `player`, `sky`, `lake` and
  `grass` depended on `screen`.

## [0.17.0](https://github.com/nullorder/runek/compare/v0.16.0...v0.17.0) - 2026-10-31

### Added

- `useMaterial(look)` and `useMaterials(looks)` in `@runek/core`: one shared,
  read-only material per distinct look (color, roughness, metalness,
  emissive, …), so every part in the world that looks the same draws
  with the same material. Pass a record or an array of looks to
  `useMaterials` to get the same shape back. A material nothing uses any
  more is disposed a moment later.
- Static batching. `<World>` merges parts that share a material and don't
  move into one mesh per material per 20 m cell, so draw calls follow the
  number of looks instead of the number of parts. Facing the gallery hall
  the library draws 1,170 times a frame instead of 3,700. Parts that move
  after mount, interactive parts and anything inside the new `<Dynamic>`
  are handled: a part that moves leaves its batch and renders itself, and
  rejoins once it's still; hover and click still reach batched parts.
  `batching={false}` turns it off, `batching={{ cell }}` sizes the cells.
- `useLight(look)` and `<World lightBudget>`: lamps register light
  emitters instead of mounting their own lights, and the world lends a
  fixed pool of real lights (6 point and 2 spot by default) to the ones
  that matter most to the view, fading as they hand off. The light count
  never changes, so materials never recompile as lamps come and go. In
  your own `<Canvas>`, wrap the scene in `<LightBudget>`.
- `<World shadowRate>`: shadow maps redraw 30 times a second by default
  instead of every frame. Redrawing walks the whole scene for the sun's
  camera, about 1.5 ms a frame in the docs library; moving shadows still
  read as smooth. `Infinity` restores every frame.
- `<Dynamic>` in `@runek/core` keeps a subtree out of static batching:
  wrap the parts a component animates.
- `<World dpr>` sets the pixel ratio the world renders at. The default,
  `[1, 1.5]`, follows the screen's own ratio up to 1.5 and steps down
  toward 1 while frames run slow, climbing back when they recover. Pass
  a number to pin it, or `[1, 2]` for the old full-density look.
- `just perf` builds the docs and measures the library world: standing
  at the spawn, facing the gallery hall, and turning. It counts draw
  calls, full-scene passes, shadow passes, lights, shadow casters and
  render-target allocations per frame against `scripts/perf-budget.json`,
  and CI fails a pull request that goes over. `--timing` also enforces
  the fps floor on a machine with a real GPU.
- `just perf update` also measures at pixel densities 1, 1.5 and 2 and
  saves the machine's results (OS, CPU, GPU, browser, no personal
  details) for the docs site's new Performance page, which lists every
  measured machine. The landing page shows the newest one. `--gpu`
  measures on the GPU on Linux.
- `Ship`: a big three-masted sailing ship you can board and walk
  through. A plank runs up from a dock to the waist; hatches drop to a
  gun deck (a cannon at every port, hammocks slung forward, a mess table)
  and on to the cargo hold; stairs climb to the quarterdeck and its wheel
  and the forecastle and its bell; doors open into the captain's cabin
  under the stern windows and the crew quarters in the bow. Lanterns
  light the decks below. `length`, `beam`, `masts`, `sails` (`set`,
  `furled`, `none`), `guns`, `gangway` and colours; the seed varies the
  planking, sails, gunport lids and cargo. Publishes its decks as a
  surface, so `anchor: "surface"` nodes stand on deck. Furnished from
  the catalog's `Barrel`, `Crate`, `Table`, `Chair`, `Bed`, `Staircase`
  and `Flag`.
- `NeonStrip`: a neon tube that glows at any hour, for cove lighting or
  a line round a room; `light` also washes nearby walls in its colour.
  ([#34](https://github.com/nullorder/runek/issues/34))
- `Lighthouse`: a banded tower with a gallery and a glazed lantern whose
  two beams sweep round after dusk (`nightOnly`).
  ([#35](https://github.com/nullorder/runek/issues/35))
- `Cave`: the mouth of a sea cave, a seeded vault of faceted stone to
  set into a `Cliff` at the waterline. No collider, so a boat can go in.
  ([#36](https://github.com/nullorder/runek/issues/36))
- `GlassWall`: a floor-to-ceiling glass partition with an optional
  doorway, for meeting rooms; a dark tint makes it a smoked partition.
  ([#33](https://github.com/nullorder/runek/issues/33))
- `KitchenUnits`: a fitted kitchen run with seeded door and drawer
  fronts, a sink, a hob over an oven, wall units with a hood, and an
  `overhang` to make an island. ([#31](https://github.com/nullorder/runek/issues/31))
- Music room: `Piano` (a grand with its lid propped and a bench),
  `DrumKit` (five pieces and cymbals, seeded finish), `Guitar` (acoustic,
  electric or bass on a stand) and `Diffuser` (a skyline acoustic
  diffuser cut to a quadratic-residue pattern).
  ([#37](https://github.com/nullorder/runek/issues/37),
  [#38](https://github.com/nullorder/runek/issues/38),
  [#39](https://github.com/nullorder/runek/issues/39),
  [#43](https://github.com/nullorder/runek/issues/43))
- Beach: `BeachChair` (a sun lounger with a back raised to `recline`,
  seeded cushion and teak or white frame) and `Umbrella` (a striped
  canopy sagging between its ribs, on a pole thin enough to run up
  through a `Table`; `tilt` leans it).
  ([#27](https://github.com/nullorder/runek/issues/27),
  [#28](https://github.com/nullorder/runek/issues/28))
- Reading: `Newspapers` (folded papers and fanned magazines to leave on
  a table) and `MagazineRack` (sloped tiers of magazines, papers on the
  foot). Both share seeded covers and draw every page in one go.
  ([#29](https://github.com/nullorder/runek/issues/29),
  [#30](https://github.com/nullorder/runek/issues/30))
- `GlassRail`: a straight glass balustrade for galleries and mezzanines,
  matching `CurvedWall`'s glass, that stops a player walking off the
  edge. ([#32](https://github.com/nullorder/runek/issues/32))
- Studio: `MicStand` (straight, or on a `boom` over a seated player),
  `Speaker` (a studio `monitor` on a stand, a `pa` cabinet or a guitar
  `amp`), `AcousticPanel` (wall panel or ceiling cloud) and `BassTrap`
  (a foam column for a room's corner).
  ([#40](https://github.com/nullorder/runek/issues/40),
  [#41](https://github.com/nullorder/runek/issues/41),
  [#42](https://github.com/nullorder/runek/issues/42),
  [#44](https://github.com/nullorder/runek/issues/44))

### Changed

- **Breaking:** materials are shared. Every component takes its static
  materials from `useMaterial`, so parts with the same look anywhere in
  the world draw with one material (the docs library: 2,088 instances to
  421). Code that reached into a Runek part and changed its material
  (`mesh.material.color.set(…)`) now changes every part with that look:
  give the part its own first (`mesh.material = mesh.material.clone()`).
  Materials that change after mount (screens drawn into, `Grass` sway,
  `Person` skin) were already their own and still are.
- **Breaking:** static batching is on by default. A batched part stays in
  the scene but moves to `BATCHED_LAYER`, which no camera draws, so a
  raycaster of your own misses it unless it enables that layer
  (`raycaster.layers.enable(BATCHED_LAYER)`); pointer events already do.
  A part you move from your own code leaves its batch on its own, and
  wrapping it in `<Dynamic>` skips the churn. `<World batching={false}>`
  restores the old behavior.
- **Breaking:** lamps light through the world's light pool. `Lamp`,
  `DeskLamp`, `CeilingLight`, `Chandelier`, `PictureLight`, `TikiTorch`
  and `Campfire` no longer mount three.js lights: inside `<World>` they
  light as before up to its `lightBudget`, the nearest and brightest
  first; raise it if a room needs more. In your own `<Canvas>` they give
  no light unless the scene is wrapped in `<LightBudget>`. The docs world
  (budget 8) goes from 23 real lights to 10 and from 25 to 69 fps at the
  spawn.
- **Breaking:** worlds render at up to 1.5x pixel density by default
  instead of 2x on high-density screens (see `dpr` above), which cuts the
  pixels drawn by almost half. Pass `dpr={[1, 2]}` for the old look.
- Copied components now import `useMaterial`, `useLight` and `Dynamic`
  from `@runek/core`, so pull them with the matching core (`runek add`
  does by default).
- `Birds` no longer cast shadows: at their height the shadows were too
  small to see, and each bird cost a draw in every shadow update.
- A `Rift` shows the other end live only once its opening is big enough
  on screen (a radius of about 40 px); a smaller or more distant one
  shows a slow shimmer and costs no second render. The live view renders
  at half resolution.
- `Chandelier`'s crystal drops are glossy see-through glass instead of
  refractive (`transmission`), which made three.js draw every solid
  object in the world a second time each frame.
- The first-person lens draws the world once on screens up to 150° across
  (every common shape up to 16:9 at the default 140°): one wide render,
  warped into the curve. It used to draw it three times (ahead, left and
  right), which ultrawides still do. About 2 ms a frame in the docs
  library.
- The lens blurs its periphery with a few filtered taps that follow how
  the view maps onto the screen, instead of 32 taps that each re-traced
  the lens. It looks the same and costs a fraction of the time.

### Fixed

- The docs library world holds 60 fps in first person: 11 to 82 fps at
  the spawn and 4.6 to 71 facing the gallery hall (headless Chrome on an
  Apple GPU; before at 2x pixel density, after at the new 1.5x default).
  It had slowed down because every part was its own draw call, all 23
  lamps lit every pixel, the Rift exhibit and the chandelier's glass each
  re-rendered the whole world, and the lens drew it three times.
- Turning in first person near a `Rift` no longer reallocates its
  render target each time it crosses between the lens's views; each end
  keeps one target per view size.
- The first-person lens no longer shows an `Ocean` (or anything else
  under walkable ground) through that ground at the sides of a wide
  view. Its side views faced away from the slice of the screen they
  draw, and some renderers (Chrome's software fallback, SwiftShader)
  dropped parts of large ground triangles through that lopsided view;
  each side view now faces the middle of its slice. At 16:9 and narrower
  the lens no longer uses side views at all.
  ([#45](https://github.com/nullorder/runek/issues/45))

## [0.16.0](https://github.com/nullorder/runek/compare/v0.15.0...v0.16.0) - 2026-10-24

### Added

- `Rift`, a pair of linked rifts for walkable shortcuts within one
  world. Each end is a ragged, breathing tear in the air with an
  iridescent pink, violet and cyan rim that sheds glitter, and shows the
  other end live with real parallax. Walk into either and you come out
  of the other, momentum and all. Set the far end with `destination`.
  With `active={false}` both rest as small shimmering bubbles. For
  travel to another world or page, `Portal` is still the one to use.
- `Grass` takes a height preset: `height="short"` (a lawn), `"medium"`
  (the default, unchanged), `"tall"` (a meadow) or `"very-tall"` (reeds
  up to your chest). A number in units still works. Taller grass grows
  thicker blades that lean a little, so it doesn't read as needles.
- Keyboard navigation in `<WorldEditor>` and the workshop's Build view:
  hold `W` `A` `S` `D` to pan across the ground (`Q` / `E` for down and
  up) and the arrow keys to orbit, with `⇧` to go faster. With a node
  selected, `W` `A` `S` `D` `Q` `E` step it along the world axis nearest
  the camera instead (0.1 m, or one snap step in the workshop; `⇧` for
  ten), and a burst of steps undoes as one. `@runek/core` exports the
  camera half as `useOrbitKeys` for your own orbit views.
- The registry is versioned: `/r/<version>/` serves each release's
  components, and `/r/versions.json` lists them. `runek add` (and
  `list`, `info`, `validate`, `skill`) now read the snapshot that matches
  your project's `@runek/core`, so the source you pull only uses core APIs
  you have. `--core <version|latest>` picks another one; `--core latest`
  also upgrades `@runek/core`. A registry without `versions.json` (a local
  checkout, a fork) works as before.

### Changed

- **Breaking:** `rng(seed)` scrambles the seed before its first step, so
  every seeded component looks different for the same seed after you
  upgrade. Re-pick any seed you chose by eye. Before, the first value
  drawn for a small seed was close to 0 (every `Person` seed below 100
  came out with the same gender), and `rng(0)` returned 0 forever. Same
  seed, same result still holds within a version.
- Duplicate moved from `d` to `⌘D` in `<WorldEditor>` and the workshop,
  and the workshop's World panel from `w` to `,`, to make room for WASD.
- `Player`'s first-person view is much wider and softer at the edges,
  closer to how people see. It shows 140° across on a 16:9 screen (was
  about 90°) through a gently curved lens, so the room wraps around you
  without the tunnel stretch a flat camera gives at that width. Like
  most games it follows the screen's shape: an ultrawide sees more
  across (about 160° at 21:9, up to 200°), a narrower screen less, down
  to 110°, and a phone held upright shows a narrower slice of that.
  Focus falls off smoothly with the angle off straight ahead, so turning
  toward something brings it into focus. Tune them with the new `fov`
  and `peripheralBlur` props (`peripheralBlur={0}` turns the blur off).
  Clicks and hover labels follow the lens. Third-person and overhead
  views are unchanged. `@runek/core` exports `useLensPosition` for your
  own `<Html>` labels.
- `Portal` is now a swirling vortex around a lightless core instead of a
  spinning ring: spiral arms, a bright photon rim, drifting motes that
  fall inward, a soft halo, and light pooled on the ground beneath it. It
  faces the camera from any side, and `seed` now shapes the swirl and the
  motes.
- `Palm` grows a full, feathery crown instead of a handful of drooping
  ribbons: each frond is an arching midrib lined with leaflets, the young
  fronds stand up at the top, and the older ones arch out and hang lower,
  turning slightly yellow. `fronds` now defaults to 16 (was 11) and
  `frondLength` to 2.8 (was 2.2), so an existing seed grows a different
  crown.
- `Person` turns its head toward the player from 5 units away instead of
  9, so figures across a room no longer all stare at you. Set
  `lookRadius` to change it.
- `Book` and `Bookshelf` books are only hoverable and clickable once the
  player's avatar is within reach (3 units from its eyes), so a shelf
  across the room can't be opened from where you stand. Tune it with the
  new `reach` prop. Without a `Player` (an orbit camera, the editor)
  everything stays clickable. `@runek/core` exports the check as
  `useReach` for your own clickable meshes.

### Fixed

- `runek add` no longer installs components that need a newer
  `@runek/core` than npm has. The registry at `/r` served source from the
  unreleased main branch, so `runek add bookshelf` with `@runek/core`
  0.15.0 failed to typecheck (`useReach` and `DEFAULT_REACH` missing).
  `/r` now serves the latest release, which also fixes older CLIs.
  ([#21](https://github.com/nullorder/runek/issues/21))
- `<WorldEditor>`'s props panel keeps up with the world: it shows where
  a node is after a gizmo drag, a nudge, or an undo instead of the
  numbers it opened with, and editing one field no longer snaps the
  node's other fields (or earlier edits) back to those stale values.
- The workshop inspector's number fields keep a value stepped with the
  arrow keys (it reverted on blur), show up to three decimals instead of
  rounding to the step (so a y of 0.002 no longer reads as 0), and no
  longer rewrite a value just because you clicked in and out.
- The workshop's wall sign no longer draws its "build · tune · share"
  line over the WORKSHOP lettering.
- The camera no longer shakes while walking, most visibly in first person
  and on high refresh rate displays. `<World>` now steps physics once per
  rendered frame (splitting long frames into short sub-steps), in step
  with the avatar controller, instead of on a fixed 1/60 s clock.
- A custom `Player` body (a `Person` from the workshop's "use as play
  avatar", say) stands on the ground instead of hovering about 26 cm
  above it. The controller floats its capsule on a spring, and `Player`
  now lowers the body (and the default capsule) by that float, at any
  frame rate. Bodies placed as documented, feet at `y = -0.65`, need no
  change. If you lowered yours by hand to make up for it, put it back.

## [0.15.0](https://github.com/nullorder/runek/compare/v0.14.0...v0.15.0) - 2026-10-18

### Added

- The workshop's avatar studio: a room behind the hall's west door for
  customising a `Person`. Open it from the inspector's **customize**,
  the doorway, the **Studio** mode, or `4`. The figure stands on a
  turntable while the **Avatar** panel edits it tab by tab (looks, body,
  face, hair, clothes, hat and extras, pose) with picture tiles, color
  swatches, and sliders, and the camera frames the part you are on.
  Clothes are a drag-to-reorder layer stack that shows what tucks in.
  Each trait shows whether you set it or it came from the skin, the
  kind, the seed, or a default, with reset, pin, and a per-tab shuffle.
  A 3 × 3 seed grid, look export and import (`.look.json`), and "use as
  play avatar" round it out.
- `resolvePerson(props)` reports what each of a `Person`'s traits
  resolves to and where it came from (`prop`, `skin`, `kind`, `seed`,
  or `default`), without building any geometry. `PERSON_COLORS` holds
  the curated skin, hair, and eye colors a seed rolls from.
- Lights: `TikiTorch` (a bamboo torch with a flickering flame),
  `CeilingLight` (flush, pendant, or spot), `Chandelier` (one or two
  rings of arms, instanced, one shared light), `DeskLamp` (a banker's
  lamp), and `PictureLight` (over a picture or on a bookshelf). Each
  takes `on` and `nightOnly`, which lights it only while the world's sun
  is down.
- `Tableware`: a plate, bowl, glass, cup, or water jug, or a whole place
  `setting`, with a drink `fill` line and stacking plates and bowls.
- `GameConsole` with up to four controllers, `TableTennis` at
  regulation size, and `ChessBoard`, set from a FEN position or played
  out from the seed, on a table or its own pedestal (`chessPieces` gives
  the placement without rendering).
- `Screen`, a display of any `size` on a wall, a stand, a desk foot, or
  in a frame, showing a seeded picture or desktop, a text banner,
  animated static, or a color. `Poster`, a wall print of seeded flat art
  with an optional caption and frame.
- A code-only `texture` prop on `Screen`, `Poster`, `Tv`, and `Monitor`:
  hand it a texture your app owns (a video, a canvas, a render target)
  to show instead of the built-in content. The components still load
  nothing themselves, and the prop schema lists it as code only.
- `ArcadeCabinet` `game`: `invaders` (the default, unchanged), `blocks`,
  `maze`, `snake`, or `paddle`, each laid out from the seed.
- `useSun()` in `@runek/core`: the sun for the world's time of day, for
  components that react to day and night. `Sky` and `LightRig` now use it.
- `isCodeOnly(prop)` in `@runek/core/data`, and an `instance` prop type in
  the prop schema for live three.js objects such as a `Texture`.
- `Staircase` `form`: `solid` (the default, unchanged) or `floating`, thin
  treads on two sloped stringers, open underneath, for a flight that spans a
  void such as an atrium, a loft, or a mezzanine.
- The docs site's navbar shows the current Runek version in a pill next to
  the title.

### Changed

- The library world's component gallery is now a three-floor hall around an
  open atrium instead of one long corridor. Each floor holds a category
  (Grounds, Structures, Interiors), exhibits run alphabetically along the
  walls with a label where each section starts, and two floating flights
  cross the atrium between floors. A directory on the ground floor shows
  what each floor holds. The hall widens on its own as the catalog grows.
- Gallery miniatures live in their own paused physics world, so an
  exhibit's colliders can no longer block or push visitors (a `Terrain`
  or `Shore` miniature used to leave an invisible full-size floor over the
  walkway).

## [0.14.0](https://github.com/nullorder/runek/compare/v0.13.0...v0.14.0) - 2026-10-07

### Added

- Agent-friendly docs: `/llms.txt` indexes every guide and
  component, `/llms-full.txt` is the whole docs set in one file, every
  docs page is also served as Markdown at `/docs/<slug>.md`, and a new
  "Runek for agents" guide walks through discover, install, compose,
  validate, and preview. Component pages now list every prop with its
  type, default, and description.
- A machine-readable catalog: `/r/props.json` (every component's
  props, types, defaults, and docs, generated from the TypeScript by
  `just registry`) and `/r/world.schema.json`, a JSON Schema for world
  files. Add `"$schema": "https://runek.nullorder.org/r/world.schema.json"`
  to a world for completion and checks in your editor. The `$schema`
  URLs that `registry.json` and `runek.config.json` already point at
  (`/registry/schema.json`, `/registry/config-schema.json`) now resolve.
- `runek validate <world.json>`: checks a world against the catalog
  (unknown components, misspelled props, wrong value types, bad
  anchors, duplicate ids) with did-you-mean suggestions. Components you
  wrote yourself are recognized from your install directory.
- `runek info <name>`: a component's props (type, default, docs),
  dependencies, and a world-node and JSX example.
- `runek preview <world.json>`: prints a workshop link that opens the
  world in the browser.
- `runek skill`: installs a Runek agent skill into your project
  (`.claude/skills/runek/SKILL.md` by default).
- `--json` output for `runek list`, `runek check-world`, and
  `runek validate`.
- `runek --version` (`-v`, or `runek version`) prints the CLI version:
  a Pixelspace banner in a terminal, the bare version when piped.
- `validateWorld`, `suggest`, `matches`, `describeType`, and the prop
  schema types (`SchemaMap`, `ComponentSchema`, `PropSchema`) are
  exported from `@runek/core` and `@runek/core/data`, so the same world
  checks run in the workshop, the CLI, and your own tooling.
- A world file may carry a `$schema` key; `serializeWorld` keeps it.
- Every component now accepts `seed`, as the contract requires. The 25
  that had none (`Bench`, `Chair`, `Table`, `Wall`, `Door`, `Window`,
  `Roof`, `Floor`, `Staircase`, `Arch`, `Pillar`, `Barrel`, `Bed`,
  `Shelf`, `Clock`, `Lamp`, `Sign`, `Well`, `Fountain`, `Lake`, `Shore`,
  `Ocean`, `Sky`, `LightRig`, `Player`) accept it with no seeded
  variation, so nothing renders differently. The prop schema marks
  each component `seeded` or not, and the workshop only offers seed
  controls where a seed changes something.
- Component pages show the component's source in a collapsible panel.
- The workshop: an in-browser workbench at `/workshop` on the docs
  site, and a door from the library to it. Your world renders live in a room, with
  the tools floating over it. An inspector generated from each
  component's TypeScript edits every prop (sliders, palette-aware
  colors, enums, vectors, nested lists like `clothes` or `openings`).
  `world.json` edits two ways, with completion and checks. A live
  `App.tsx` runs in a sandboxed iframe and keeps its `world.json`
  import in sync. A component lab has bounds, scale, wireframe,
  normals, colliders, stats, a seed grid, an A/B compare and a
  determinism check. There are templates, snippets, play mode, a ⌘K
  palette, undo, autosave, share links that carry the world in the
  URL, and exports (world.json, App.tsx, PNG, the prop schema).
  Gallery cards and component docs open their component in the lab.
- `Person` is configurable part by part, all as plain JSON: `body`
  (`build`, `tone`, `height`), `face` (eye color and size, brow color
  and weight, `nose` shape, lip color and fullness, `blush`), `hair`
  as `{ style, color }`, and `clothes`, an ordered list of garment
  layers (`tshirt`, `shirt`, `sweater`, `vest`, `tunic`, `coat`,
  `dress`, `robe`, `apron`, `trousers`, `jeans`, `shorts`, `skirt`,
  `shoes`, `boots`, `belt`, `scarf`, `cape`), each with its own
  `color` and, for tops, `sleeves` and `neck`. Layers go inner to
  outer and the order decides the fit: a shirt listed before the
  jeans is tucked in. `clothes={[]}` is the bare base body. The flat
  props (`outfit`, `topColor`, `skinTone`, `hairColor`, ...) still
  work as shorthands. New `swept` hairstyle and `preppy` skin.
- `useWorld().player`: a ref to the mounted `Player`'s avatar (at eye
  height), or `null` when there's no `Player`. Components can react to
  where the player stands instead of where the camera is.
- The ground is queryable: `groundAt(x, z)` returns the highest walkable
  top at a point, computed from the same functions that build the
  meshes (no raycasts, no physics). `createGroundIndex(world, registry)`
  indexes a world once; `useGround()` gives the query inside a world;
  `checkWorld` reports problems. All of it also ships from the React-free
  `@runek/core/data` entry, for Node scripts and tests.
- Anchored nodes: a world node's `anchor` (`"ground"` or `"surface"`)
  makes its `position[1]` an offset above the ground at its (x, z), so
  props stay on uneven terrain. The file keeps the offset, so moving or
  reseeding the terrain re-seats everything anchored to it. Works for
  any node, including groups, composites, and `Player`.
- Surfaces: `Terrain` and `Shore` (terrain), `Dock`, `Floor`, and `Slab`
  (decks), and `Lake` (water) publish their tops as `Component.surface`,
  with the math in a plain `surfaces/*.ts` module that `runek add`
  copies alongside the component. People, trees, furniture, and
  buildings (including the `house` and `room` composites) are marked
  `groundSitting`.
- Editor: **Drop to ground** / **Drop to surface** for the selection, an
  **Anchor** switch that keeps the node in place, and anchored nodes
  slide along the ground when dragged.
- `runek check-world <file>`: flags buried and floating nodes and open
  water standing above its shore, with a suggested Y for each.
  `--fix` writes them into the file; `--strict` exits non-zero for CI.
- `Terrain` accepts `rotation`, like every other component.
- Guide: "Placing things on uneven ground".
- `Person` walks. `patrol` takes waypoints relative to its `position`
  (they turn with `rotation`); `wander` takes a radius and walks a
  seeded loop inside it. `speed` (by age: 1.3 m/s for an adult),
  `pause` at each waypoint, and `loop` (`"loop"` or `"pingpong"`) shape
  the route. Where a figure is on its route depends only on the clock
  and the seed, so everyone viewing the world sees it in the same place.
  It follows the ground under it, eases in and out of each stop, turns
  into its corners, and swings its arms and legs in a walk cycle keyed
  to the distance walked, so feet don't slide. The authored `pose` plays
  at each pause (a merchant walks to the stall, then works). Walkers
  step aside for the player and for each other (passing on the right
  when head-on), and wait when a wall blocks both sides. A walking
  figure's collider is kinematic; a standing one costs what it did.
- `Person` `gait`: the walk-cycle speed for a figure something else
  moves. As a `Player`'s body it now walks in step with the avatar
  instead of sliding.
- `useWorld().walkers` (the figures walking right now, for components
  that want to steer around them) and `PlayerMotionContext` (the
  enclosing `Player`'s live speed).
- `World` `input`: set `false` to ignore the keyboard (e.g. while a
  modal is open). Keys held at that moment are released.
- `World` `paused`: stops the frame loop and physics, so a world that
  isn't on screen costs nothing. Animations resume where they stopped.
- `isEditableTarget(target)`: whether a key event belongs to a text
  field rather than the world.
- `Person` takes trips: `route` is a one-way walk through waypoints
  (relative to `position`, like `patrol`) that sets off at `departAt`
  (epoch ms), waits at its first point before then, and stays at its
  last point after, in its `pose`. Where it is depends only on the
  clock, so every viewer agrees and a reopened page needs no replay.
  `onArrive` fires once per trip, even when the arrival happened while
  the world was paused or unmounted. `tripAt()` gives where a trip had
  got to, for starting the next one from there.
- `Person` `actions`, `actionRadius`, and `onAction`: walk near a
  figure and a prompt over its head shows what you can do (`T Talk`,
  `I Info`) with the keys the world's `controls` bind; press one and
  `onAction` gets its id. Only the nearest figure in range shows a
  prompt and takes the key, and keys yield to text fields.
- `Interactable`: wrap anything in it to offer the player the same
  prompt and actions (sit on a sofa, use a desk).
- `useInteraction(anchor, { actions, radius, onAction })` in core, the
  hook behind both, for components that draw their own prompt;
  `keyLabel(code)` turns `KeyT` into `T` for display.
- `useWorld().keyboard`: the key events the world reads (none aimed at
  text fields, none while `input` is off or the world is paused).
- `Sign` `outline`: a crisp edge in a color, so text reads against any
  background.
- `Desk`: a work desk on slim legs, a drawer pedestal, or side panels,
  with a modesty panel at the back. Base and drawer count are seeded.
- `Monitor`: a desk monitor on a foot, plate, or legs. Switched on,
  its screen glows in its `screen` color with a few seeded windows of
  text on it; `on={false}` is dark glass.
- `Sofa`: one to four seats, with square, rolled, or slim arms, split
  or bench cushions in soft shades of the fabric, pegs or a plinth,
  and throw pillows, all seeded and each pinnable.
- Guide: "Embedding a world in an app" (content security policy,
  desktop webviews, lazy loading, input, pausing, and figures driven by
  app state).
- `Person` poses `type` (seated, fingers on the keys), `play` (hands
  on controls), `drink` (a mug held at the chest, sipped now and then),
  and `lie` (on its back, centered on `position`, head toward -Z, so it
  takes a `Bed`'s position and rotation at mattress height).
- `Person` `bubble`: a short line in a speech bubble over the head.
  `emote`: a small animated sign instead (`sleep` rising z's, `alert`
  a bouncing !, `think` pulsing dots, `happy` a heart, `coffee` a
  steaming cup), drawn from shapes and the world font.
- Office and casual clothes: `hoodie` and `blazer` garment layers,
  `outfit` shorthands `tshirt`, `sweater`, `hoodie`, and `blazer`, a
  `chef` hat, and the `office`, `casual`, `hoodie`, and `chef` skins.
- `Player` `view="overhead"` (and `avatar: "overhead"` in a world):
  the camera high above at a fixed tilt, following the avatar, with
  scroll to zoom and WASD walking relative to the screen. A `view`
  control in the world's `controls` cycles first, third, and overhead
  at runtime, keeping the avatar where it stands.
- `OfficeChair`, `Tv` (on a stand, a console, or a wall, with a seeded
  picture), `Whiteboard` (seeded marker diagrams and optional `text`),
  `Fridge`, `CoffeeMachine` (espresso or drip, with steam),
  `ArcadeCabinet` (a seeded pixel game on its screen), and `PoolTable`
  (balls racked or mid-game).
- `Table` `base="pedestal"` and `ends="round"`, for a conference table;
  `Counter` `hob` for a kitchen stove (a glass cooktop and an oven).
- `Sign` `onBounds`: the laid-out text's size, for fitting a backdrop.

### Changed

- **Breaking:** `WorldEditor` moved to its own entry point. Import it
  from `@runek/core/editor` instead of `@runek/core`. `leva` is now an
  optional peer dependency, needed only by apps that use the editor.
- The world no longer reads keys typed into a text field (`input`,
  `textarea`, `select`, or `contenteditable`), so typing "wasd" into a
  form beside the canvas doesn't walk the avatar. Keys held when the
  window loses focus are released instead of staying stuck down.
- `@runek/cli` declares Node 24 or newer (`engines.node` was `>=20`),
  matching the version the repo develops and tests on.
- `Person` has a new look: one continuous sculpted body (no seams at
  the joints) with a sculpted face, eyelids that blink, eyes that
  follow you, and hands with fingers, skinned to an 18-bone skeleton
  so it bends as one. Clothes, hair, and hats are layers fitted to the
  body, so any garment fits any build, age, or style. The default
  `style` is now `stylized` (an animated-film look); `realistic` and
  `anime` remain. Meshes build in the background a few milliseconds at
  a time, coarse first; full detail builds only within ~10 units of
  the camera, and identical figures share one build.
- `Person` turns its head toward the player's avatar, not the camera.
  In third person the camera trails behind, so figures used to look
  past you; now they meet your avatar's eyes, and `lookRadius` is
  measured from the avatar. Without a `Player` (e.g. an orbit view) it
  still watches the camera. A `Person` used as the `Player`'s own body
  no longer tries to track anything.
- `Player`'s capsule no longer tips over: its rotation is locked and
  only the visible body turns to face the way it walks. At low frame
  rates the old balancing could topple the avatar. The avatar also
  starts facing the way the camera looks.
- A seated `Person`'s name, bubble, and prompt sit over its head at
  seat height instead of floating at standing height.
- `Player` holds still until there's ground under it (or half a second
  passes) before gravity takes over, so a spawn can't drop through a
  collider that hasn't arrived yet.

### Fixed

- The library's gallery fits every exhibit to its pedestal: each
  miniature is measured once, then scaled and centered, so large
  pieces (`CurvedWall`, `Cliff`, `Clouds`, `Pool`, `Roof`, `Palm`,
  `Flag`, ...) no longer overhang the corridor or stand in front of
  their pedestal, `Ocean` shows again, and the empty `Interactable`
  exhibit is gone.
- `CurvedWall` previews (gallery cards and its docs page) show a
  smaller arc centered on the frame instead of a wall standing in
  front of the camera.
- Setting one `Person` trait (a skin tone, a build) no longer
  reshuffles the seeded rolls of the others.
- A `Player` spawned over displaced `Terrain` could fall through it:
  the trimesh collider was derived one render after the mesh. `Terrain`
  now builds it in the same render.

## [0.13.0](https://github.com/nullorder/runek/compare/v0.12.0...v0.13.0) - 2026-09-18

### Added

- `Person` component: a procedural human figure, so worlds can have
  people in them. The body is built from smooth lathe surfaces (tapered
  limbs, one hip-to-shoulder torso profile) on an articulated joint rig
  that breathes, shifts its weight, blinks, and turns its head to watch
  you; detail drops to a cheap silhouette past ~18 units. A `style`
  template sets the whole look: `anime` (default; bigger head, large
  lit eyes, tapered chin, longer legs, chunky fringe) or `realistic`
  (canonical 7.5-head proportions). Traits resolve explicit prop first,
  then the `skin` cosmetic bundle, then the `kind` role preset
  (villager, merchant, guard, sailor, farmer, noble, scholar,
  traveler), then the seed, so `<Person seed={3} />` is a complete
  villager and every prop narrows it: `gender`, `age`, `height`,
  `build`, `skinTone`, `hair`, `facialHair`, `outfit`, clothing colors,
  `hat`, `accessories`, and `pose`. `skin` (a `PersonSkin`) bundles
  clothes, colors, headwear, hair, and accessories as one plain-JSON
  prop, so an editor or in-world UI can swap a figure's whole look in
  a single write; nine named presets ship as `PERSON_SKINS` (festival,
  harvest, winter, voyage, ceremony, atelier, pirate, bartender,
  sailor — wardrobe only, never hair), and `skin` accepts a preset
  name (`"winter"`) or a bundle. `position` is the spawn point; one capsule collider
  makes the figure solid, and `physics={false}` yields a bare visual
  you can hand to `Player` as a third-person body. Movement and
  dialogue come later.

- `Slab` component: a rounded structural plate (`pill` or `disc`) for
  curved-modernist floor decks, cantilevered roofs, terraces, or a lawn
  disc. Walkable, one convex-hull collider; top surface at the origin
  like `Floor`.
- `CurvedWall` component: an arc of wall around the origin — `solid`
  concrete or a floor-to-ceiling `glass` curtain wall with mullions and
  rails. Instanced chords, each carrying a cuboid collider; compose
  several arcs to leave door gaps.
- `Pool` component: a built swimming pool flush with the deck — coping
  rim, walkable plastered basin with corner exit steps, translucent
  water just under the lip.
- `Palm` component: a coconut palm with a leaning bowed trunk and a
  crown of drooping instanced fronds; seed drives lean, spread, and the
  coconut cluster.
- Docs library: a librarian and a traveler now stand in the reading
  room, and the player's third-person body is a `Person`.

### Fixed

- Contribute modal: "Suggest changes upstream" downloads `world.json`
  and `snapshot.png` with one button instead of two, so the snapshot
  that step 4 asks for is no longer skipped. The PNG is now named
  `snapshot.png` to match the instructions (was `world-snapshot.png`).

## [0.12.0](https://github.com/nullorder/runek/compare/v0.11.0...v0.12.0) - 2026-07-19

### Added

- Docs library: the reading-room shelves are labeled category sections
  (Intro / Guides / Reference) instead of an unlabeled even deal, so a
  new doc only joins its own section rather than reshuffling every
  shelf. Reference docs (CLI, changelog) now shelve too, and the
  changelog book reads the root `CHANGELOG.md` in-world. Books spread
  across each case's rows (the CLI reference sits on the Reference
  shelf's top row, the changelog on its bottom). The painted RUNEK
  mark carries the current version beneath it.
- `BookSpec.shelf`: pin a `Bookshelf` book to a specific row (0 = top,
  clamped); books without a row keep auto-packing bottom-up around the
  placed ones.
- `Book` component: a single procedural book — `standing`, `lying`, or
  `open` — with a seeded cloth cover and optional `href`/`onSelect`
  interaction (hover pop + title label). The standalone, placeable
  sibling of `Bookshelf`'s instanced spines; decorative, no collider.
  The gallery wing's guide books now use it (open, on their stands).
- **`controls`: input bindings are a world setting.** A partial
  `action → KeyboardEvent.code[]` map merged over the defaults, on
  `WorldData`/`<World>` and resolved at `useWorld().controls` — remap
  for AZERTY (`{ "forward": ["KeyW", "KeyZ"] }`), disable an action
  with `[]`, or add custom action names your own components read via
  `useKeyboardControls`. Orthogonal to `avatar`; the JSX `keyboardMap`
  prop remains the verbatim escape hatch and wins when given.
- **Composites**: a new registry kind holding a named *arrangement* of
  component nodes as JSON instead of code. A world places one node
  (`{ "type": "House" }`); the renderer expands the arrangement in place,
  and an instance `seed` deterministically re-rolls children that don't
  pin their own. The editor lists composites in its add menu and gains an
  **Unpack** action that replaces an instance with an editable `Group`
  subtree. `runek add <composite>` copies the arrangement JSON plus the
  source of every part it references. (CONTRACT §11.)
- `Level` component: a stackable wall ring plus optional slab, with
  per-side wall configs (openings, color, or an omitted side) and a
  stairwell hole — the unit buildings are composed from.
- `Floor` gains a rectangular `opening` (a stairwell hole); the slab
  splits into strips around it so collision matches the visual.
- Built-in `Group` node type in worlds-as-data: a plain transform
  container for children.
- Gable `Roof`s cap their open end triangles (`ends`, default on) with
  wall-colored prisms, so the attic no longer shows the sky
  ([Roof migration guide](https://runek.nullorder.org/docs/components/roof#migrate)
  for keeping the old open look).
- `scripts/migrate-buildings.mjs`: bakes pre-composite `House`/`Room`
  nodes (with non-default props) into equivalent part arrangements.
- Docs: "The building kit" guide; the library world's gallery wing ends
  at a walkable two-level show home built from the `house` composite.
- Docs: component pages gain a **Migrate** section — a side-by-side
  before/after panel per version bump. Four components carry a
  0.11.0 → 0.12.0 guide:
  [`Wall`](https://runek.nullorder.org/docs/components/wall#migrate),
  [`House`](https://runek.nullorder.org/docs/components/house#migrate),
  [`Room`](https://runek.nullorder.org/docs/components/room#migrate), and
  [`Roof`](https://runek.nullorder.org/docs/components/roof#migrate).
  Entries live in `apps/docs/scripts/migrations.mjs` and accumulate
  across versions.

### Changed

- Arrow-key camera look now works in **first person** too (it was
  third-person only): Left/Right turn, Up/Down look, in both views,
  composing with mouse-drag as before.
- `Bookshelf` defaults to 3 rows (`shelves` was 4); pass `shelves={1}`
  or `shelves={2}` for a shorter case, or any other count.
- **Breaking:** `House` and `Room` are no longer coded components — the
  registry names now resolve to composites (the default `house` is a
  two-level dwelling with a working staircase). Worlds that placed them
  with default props keep rendering; worlds that relied on non-default
  props can bake the old look with `scripts/migrate-buildings.mjs`.
  `HouseProps`/`RoomProps` are gone from `@runek/components`. Migration
  guides:
  [House](https://runek.nullorder.org/docs/components/house#migrate),
  [Room](https://runek.nullorder.org/docs/components/room#migrate).
- **Breaking:** `Wall`'s single `opening` prop is replaced by
  `openings: WallOpening[]` — one wall can now carry a door and windows
  together. Migration (`opening: X` → `openings: [X]`):
  [Wall migration guide](https://runek.nullorder.org/docs/components/wall#migrate).

## [0.11.0](https://github.com/nullorder/runek/compare/v0.10.4...v0.11.0) - 2026-07-10

### Added

- `Hut`, `Tent`, `Counter`, `Stool`, `Road`, and `Cliff` components.
- `Compass` HUD component: a screen-fixed dial that tracks the camera
  heading, with an optional wind and bearing readout.
- `Bookshelf` gains a `label` prop (plus `labelColor` and `labelSize`)
  that draws a `Sign` floating above the shelf frame.
- `Path` gains a `heights` elevation profile so trails can follow the
  terrain they climb.
- `Player` gains a `children` slot for a custom avatar that replaces the
  default capsule and hides in first-person view.
- Keyboard camera control: Left/Right arrows turn (yaw) and Up/Down
  arrows look (pitch), composing with mouse drag.

### Changed

- **Breaking:** the default `keyboardMap` in `@runek/core` no longer
  binds the arrow keys to movement. WASD moves the character; the arrow
  keys steer the camera.
- Docs site: search moved to Pagefind's Component UI, and the walkable
  library world gained a gallery wing.

### Fixed

- The brand font bundled in `@runek/core` is embedded as woff (was
  woff2, which troika-three-text cannot parse), so text components
  render the brand face instead of falling back to a fetched default.
- Docs generator: props tables were missing for any component whose
  props interface uses an `extends` clause.

## [0.10.4](https://github.com/nullorder/runek/compare/v0.10.2...v0.10.4) - 2026-06-30

### Added

- `Portal` component: a glowing travel gate with a physics sensor that
  fires `onEnter` (or navigates to `to`) when the avatar or a vehicle
  passes through.
- `Signpost` component: a post-and-plank signboard that renders a name
  in the world's display font.

### Fixed

- `WorldNodes` no longer passes an explicit `null` child to leaf nodes,
  which clobbered a component's own `children` default; text authored in
  world JSON (a `Sign`'s label, for example) now round-trips correctly.

## [0.10.2](https://github.com/nullorder/runek/compare/v0.10.1...v0.10.2) - 2026-06-29

### Added

- `Dock`, `Flag`, `Sailboat`, and `Windmill` components.
- `Sailboat` gains a `physics` prop: set it to `false` to render the
  boat as a bare visual so a parent controller (a steerable vehicle)
  can own the physics body.
- Prerelease publish channels: `just publish alpha|beta|rc` ships to the
  matching npm dist-tag and marks the GitHub release a pre-release.

## [0.10.1](https://github.com/nullorder/runek/compare/v0.10.0...v0.10.1) - 2026-06-27

### Added

- `Ocean` component: a procedural animated-shader sea that follows the
  camera and blends into the distance fog, defaulting to the palette's
  water colors and the world ground baseline.
- `Terrain` gains `falloff` (radial island falloff with a shoreline at
  the rim) and `collider` (set `false` for backdrop terrain the player
  never walks).

### Fixed

- `WorldEditor` and `WorldRenderer` forward `ground` and `fonts` to the
  world context instead of silently dropping them.

## [0.10.0](https://github.com/nullorder/runek/compare/v0.6.0...v0.10.0) - 2026-06-26

Folds in the 0.7.0 through 0.9.0 milestones, which were versioned in the
repository but never published to npm.

### Added

- World identity and git-native contribution: `WorldData.meta` (title,
  description, authors, license, source), stable node `id`s with
  `assignNodeIds()`, a canonical key order in `serializeWorld` so
  unchanged nodes never churn a diff, and a `WorldAbout` panel.
- World settings and rules: `<World time>` pins a reproducible
  time-of-day and `<World timezone>` tracks a live clock, driving a
  day/night cycle in `Sky` and `LightRig`; `<World avatar>` sets the
  default camera view for `Player`.
- World fonts and the `Sign` text component: a world declares fonts by
  role and `Sign` renders from them, with a default face bundled in
  `@runek/core`. Text is the single sanctioned exception to the
  asset-free rule.
- 18 components rounding out the catalog: `Fence`, `Bridge`, `Path`,
  `Arch`, `Pillar`, `Bush`, `Flowers`, `Hedge`, `Well`, `Fountain`,
  `Bench`, `Bed`, `Crate`, `Barrel`, `Plant`, `Clouds`, `Campfire`,
  and `Birds`.
- `ground` world baseline (a Y value, default 0) that `Floor` and `Lake`
  place themselves against, plus the open-water rule in `CONTRACT.md`.
- Docs site search (Pagefind).

### Changed

- All workspace packages aligned to a single 0.10.0 version line.
- The release flow regenerates the served registry manifests before
  publishing and refuses to ship from a dirty tree, so manifests can no
  longer drift from the released version.

## [0.6.0](https://github.com/nullorder/runek/compare/015fffc...v0.6.0) - 2026-06-18

### Added

- Clickable `Bookshelf` books: a serializable `books` array
  (`{ id, title?, color?, href? }`) with hover feedback and an
  `onBookSelect` callback; without a callback, a click navigates the
  book's `href`.
- `Clock` component: a procedural analog clock tracking the local system
  clock or a given IANA `timezone`.

### Changed

- **Breaking:** components import the runtime from the published
  `@runek/core` npm package instead of a copy vendored by the CLI, and
  `coreImport` is removed from `runek.config.json`. Core improvements
  now reach existing projects via a normal dependency update.
- **Breaking:** the CLI is published as the scoped `@runek/cli`
  (previously the unscoped `runek`).
- **Breaking:** `Bookshelf`'s `fill` now defaults to `0`, rendering an
  empty shelf; pass `fill` explicitly for the old decorative look.
- The editor exports the world as a `world.json` file download instead
  of copying JSON to the clipboard.

## [0.5.0](https://github.com/nullorder/runek/commits/015fffc) - 2026-06-18

Initial public release.

### Added

- `@runek/core`: the `<World>` provider (canvas, physics, keyboard
  controls, lighting), `useWorld`, deterministic seeded `rng` helpers,
  world palette and fog, and the shared component contract.
- Data-driven worlds: the `WorldData`/`WorldNode` JSON model with
  `serializeWorld`/`parseWorld`, a `WorldRenderer` that mounts world
  data against a component registry, and an in-browser `WorldEditor`
  with selection gizmos and JSON export.
- The `runek` CLI (`init`, `add`, `list`) and the source registry:
  `add` copies editable component source into your project along with
  its dependencies.
- Starter catalog: `Player`, `Terrain`, `Room`, and `Bookshelf`, plus
  the structure, furnishing, nature, and lighting component sets.
- Docs site with flat pages, a live component gallery, and a walkable
  3D library world.
