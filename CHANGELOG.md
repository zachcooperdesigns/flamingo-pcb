# Changelog

Newest first. One entry per version: its date, what changed, and the tag or
commit to go back to. Entries are never deleted.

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
