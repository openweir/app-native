# Android M0 host

Run from the repository root with the mise tools installed. The SDK needs platform 35,
build tools 35.0.1, platform-tools and NDK 28.2.13676358. The first build needs network access.

```sh
mise exec -- go -C core vet ./...
mise exec -- android/build-core.sh
(cd android && mise exec -- ./gradlew :app:assembleDebug)
mise exec -- adb install -r android/app/build/outputs/apk/debug/app-debug.apk
mise exec -- adb shell -T 'run-as org.openweir.app sh -c "mkdir -p files && cat > files/config.yaml"' < config.yaml
```

`core` is a separate Go module. With a Go workspace including it, `mise exec -- go vet ./core/...`
also works. Gradle runs the native build itself when needed. The standalone script emits
`app/build/core/<abi>/libopenweir.so` under this directory and checks every ELF LOAD alignment.
It uses a temporary copy of the pinned mihomo module: skip the Android package manager for
an already supplied descriptor, since an ordinary app cannot read `/data/system/packages.xml`.
Do not use `cmfa`: it would also disable the engine's path sandbox. Neither the module cache
nor the repository's Go module files are patched.

Use a self-contained mihomo YAML profile without external geodata for the first run, e.g.

```yaml
rules:
  - MATCH,DIRECT
```

This exercises the TUN without a proxy upstream. `run-as` requires the debug build. Replace
the file while disconnected; the service reads it on each Start. No subscription is fetched.
Open the phone app and connect, approve Android's VPN dialog, and check DNS and traffic.
Add OpenWeir from Quick Settings edit mode. Close the UI, disconnect and reconnect from the
tile, then reopen the app. Check revocation in Android VPN settings too. Allow notifications
in Android settings to see revocation alerts on Android 13+.

## NSH

Gradle downloads and verifies the NSH 0.9.0 embedding archive (`nsh.aar` for release,
`nsh-dev.aar` for debug). The CLI Android component contains runner files, not the AARs.
Both builds default to `NshView.loadAssetBundle("nsh")`, using the output of
`nsh build app/android/App.tsx --release` in generated assets. No native widgets are registered.
For hot reload, keep the first command running and run the others in a second terminal:

```sh
mise exec -- nsh dev app/android/App.tsx --server-only --host 127.0.0.1 --port 8790
mise exec -- adb reverse tcp:8790 tcp:8790
(cd android && mise exec -- ./gradlew -PnshDev=true :app:installDebug)
```

Relaunch the app. Only this debug option connects to `ws://127.0.0.1:8790/ws`.
Reinstall without `-PnshDev=true` to return to the embedded bundle.

## Boundaries

- The Activity translates phone `status` transitions into consent, Start, Stop and SetMode.
  `vpn-reinstall` rechecks consent and rebuilds an active tunnel. The tile uses the same
  Messenger channel. Service status drives `tunnel-action`, `set-mode` and `use-subscription`;
  the title is UI metadata only. The shared phone shell still simulates timing and node data.
- Only `:vpn` loads Go. The service serializes protobuf commands on a worker and fills in
  Start locally to keep YAML out of Binder. It owns the original descriptor until after Go
  detaches. The engine duplicates it. Mihomo's socket hook calls back through JNI to
  `VpnService.protect`; failure rejects the dial. The service does not auto-restart.
- On reconnect the host applies IPv6, LAN exclusions, the include-all stack constraint,
  loopback mixed port, HTTP proxy compatibility mode (API 29+, not with Include All),
  keep-alive, UDP timeout, UDP port allowlist, direct UDP and QUIC blocking rules, and log level. Rules apply in
  rule mode. The memory guard uses Android low/critical callbacks to flush DNS and, at
  critical pressure, close connections. Disconnect alerts cover VPN revocation.
- Android lockdown belongs to system settings. Apple-specific exclusions, on-demand rules,
  sleep handling, proxy sharing/chaining, other transport options and mesh settings are not
  implemented here. FD mode pins the fake-IP range. `Builder.applyAppPolicy` is the per-app seam.
