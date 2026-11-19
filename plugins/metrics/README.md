# Performance metrics

Meters for this machine in Lume's status bar, along the bottom of the window, or in its
top bar: how busy the processor is, how much memory is used, how busy the graphics card
is and how fast the network goes. Rest the pointer on a meter for a card of details.

The machine is read only while a meter is on screen: a minimised window, or meters all
turned off, read nothing. Where the graphics card cannot be read the GPU meter says
`n/a`.

## Settings

Under Add-ons › Performance metrics in Lume's settings, or in `config.toml`:

```toml
[plugins."addons.metrics"]
place = "statusbar.right" # or "topbar.right"
cpu = true
memory = true
network = true
gpu = true
rate = 2 # each value shown is the average of this many seconds of readings
```

## Building and installing

```sh
pnpm install
pnpm --filter @lume-addons/metrics build
lume plugin install plugins/metrics
```

`pnpm --filter @lume-addons/metrics package` makes `metrics.tar.gz` with only what the
plugin needs, which `lume plugin install` takes too.

The plugin needs the `system.metrics` permission, which the install asks for.
