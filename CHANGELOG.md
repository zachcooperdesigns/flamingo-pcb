# Changelog

Newest first. One entry per version: its date, what changed, and the tag or
commit to go back to. Entries are never deleted.

## 0.4.0 (2026-12-27)

Tag `v0.4.0`. To go back: tag `v0.3.0`.

- **Labels off for the whole board.** New MCP tool `set_silk_labels`: with
  `show: false` the component labels (R12, C25…) are left off the silkscreen,
  for boards too dense for them. They are dropped from the Gerber legend, the
  renders, the 2D and 3D views, STEP and the silk-over-pad check. The BOM and
  pick-and-place files still list every refdes. Footprint outline silk is not
  affected. Default: on. The server now has 48 tools.
- **Inner plane layers for the autorouter.** An inner layer whose pours all
  belong to one net, or where one net covers more than half the board, is
  handed to Freerouting as a power plane: it drops vias into the plane and
  never routes tracks on it. Outer layers stay signal layers even with a pour.
- **A part's real height.** A `height` field (mm) on a component sets its body
  height in the 3D view and the STEP export, instead of the guess from its name.

## 0.3.0 (2026-12-27)

Tag `v0.3.0`. To go back: tag `v0.2.0`.

Brings in everything from upstream (`cheewee2000/flamingo-pcb`) up to its
desktop v0.1.5, 61 commits, on top of this fork's router, accessory models and
loopback-only listening.

- **Mac app**: a native desktop shell with one tab per board, auto-update and
  session restore (`packages/desktop`).
- **Import**: `flamingo import <project.epro>` reads EasyEDA Pro boards,
  including 4-layer ones.
- **Export**: one export dialog for STEP, STEP HD, DXF and SVG; a schematic
  generated from the board netlist; STEP HD carries the 3D view's colours.
- **Board**: thickness, white solder mask, countersunk holes, a part's own 3D
  model file, and empty (DNP) footprints with no body.
- **Silkscreen**: editable silk graphics with SVG import; silk is clipped back
  from pads and holes; per-component silk and label overrides.
- **Rules and checks**: the `jlcpcb-4l-adv` rule set, a much faster clearance
  check, and fixes for missed DRC violations.
- **Fab output**: Gerber, CPL and DSN fixes, including bottom-side CPL rotation.
- **Server**: a guard against other websites driving the board, safer
  autoroute, no silent overwrites. The MCP server now has 47 tools.
- **Kept from this fork**: `<project>.flamingopcb.localhost` and the router,
  accessory 3D models, and listening on this machine only, which upstream does
  not have.
- Upstream's new cross-site guard only knew `localhost`. It now also accepts
  Flamingo's own pages at `flamingopcb.localhost` and its project names, so
  editing from those pages keeps working.
- **Changed for you**: the server's `/3d` page and some unused REST routes are
  gone upstream.

## 0.2.0 (2026-12-27)

Tag `v0.2.0`. To go back: commit `7776c1b` (0.1.0).

- **Flamingo answers this machine only.** `flamingo serve` and `flamingo router`
  used to listen on every network interface, so any device on the same Wi-Fi
  that knew the port could open a board and change it (the server has no
  login). They now listen on loopback (`127.0.0.1` and `::1`).
- A router on port 80 run without root can't bind loopback on macOS. It still
  binds every interface, and now drops any connection that isn't from this
  machine.
- `serve` still skips a port another program is using, including one held on
  every interface, which a loopback bind alone would not notice on macOS.
- **Changed for you if** you opened a board from another device by this
  machine's network address: that no longer works. Tunnel instead, for example
  `ssh -L 4242:127.0.0.1:4242 <this-mac>`.
- After updating, restart anything already running (board servers, and the
  router: `launchctl kickstart -k gui/$(id -u)/com.cwandt.flamingo.router`).

## 0.1.0

The version before this changelog was started: everything up to commit
`7776c1b`.
