# Native bindings

`ffi` is a Rust dependency of `nsh-bindings`, not a second shared library.
It holds what a host supplies when the tunnel runs outside the app process: a
tunnel controller and a message transport, which `PlatformBridge::backend`
turns into the app's kernel backend. Supply both or neither.

On Android, `android/runtime` (the `libnsh.so` the Kotlin host loads) supplies
the VPN service controller and message transport as a pair and calls the host
over JNI. Timeouts are in milliseconds. Use `NotConnected` for an offline
transport.

From the repository root on macOS, generate both languages from a downstream
library that calls the same native module registration function as NSH:

```sh
cargo build --locked -p nsh-bindings --example native --features foreign,apple-manager
cargo run --locked --manifest-path tools/bindgen/Cargo.toml --target-dir target/bindgen -- \
  generate --library target/debug/examples/libnative.dylib --language swift --language kotlin --out-dir target/native --no-format
```

The example is a link check, not a library to ship. CI compiles the generated
Swift with its Clang module map; the Kotlin output is generated but not compiled.

Run `cargo test -p app --lib dev_service -- --ignored` on macOS or Linux to
build `core/service` once and launch isolated Go services on temporary Unix
sockets. Set `OPENWEIR_DEV_SERVICE` to use an already-built executable instead.
