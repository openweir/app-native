# Desktop packages

Run from the repository root. Install the pinned Rust, Go and NSH CLI with
`mise install rust go github:longbridge/nsh`. Activate mise in your shell or
prefix commands with `mise exec --`. Install only the extra tools needed for
the target:

- macOS: install full Xcode with the macOS 26 SDK or newer from the App Store,
  open it to finish setup and select its Command Line Tools in Settings →
  Locations. macOS provides `codesign`, `sips`, `ditto` and `tar`; check Xcode
  with `xcrun --find notarytool` and `xcrun --find stapler`.
- Linux: `mise install nfpm@2.49.2`, then prefix the package command with
  `mise exec nfpm@2.49.2 --`. Install `tar` and `gzip` with the host package
  manager and OpenSSL 3 for release signing.
- Windows: install the .NET SDK on Windows, then run
  `dotnet tool install --global wix --version "5.*"` and check `wix --version`.
  `--prepare` needs neither .NET nor WiX. For releases install Microsoft’s
  `ArtifactSigningClientTools.msi` bundle and put its `signtool.exe` on PATH.

Use an NSH distribution containing the target runner. For cross-staging, place
the matching release's `runtime/linux/nsh-linux-app` or `runtime/windows/nsh-windows-app.exe`
alongside the CLI's `bin/` directory. `--arch` selects the Go architecture and
checks the runner; it does not translate a prebuilt runner. Prefer native release
builders, especially for Windows Explorer icon and version resources.

```sh
cargo xtask package --target macos --dry-run
cargo xtask package --target macos --sign adhoc
cargo xtask package --target windows --arch amd64 --prepare
cargo xtask package --target windows --arch amd64
mise exec nfpm@2.49.2 -- cargo xtask package --target linux --arch amd64
```

Outputs are in `target/desktop/<target>/<mode>/<x64|arm64>/`. Dry runs build
real unsigned packages (the default). `--arch` defaults to the host CPU.
`--prepare` stops before WiX with `OpenWeir.wxs` and
`payload/`, not an MSI or update. The service builds use `with_gvisor`, not
the optional Naive/Cronet runtime. Sources are staged; NSH's preliminary
archives and installer scripts are not the distribution artifacts.

## Release inputs

Use `--sign release` instead of `--dry-run`. Set `NSH_UPDATE_PUBLIC_KEY` to the
contents of the `.pub` from `nsh keygen` and `NSH_UPDATE_SECRET` to the absolute
path of its `.secret`. Keep keys, credentials and profiles outside the checkout.
Missing release inputs fail the build; other modes never submit or sign with
production identities. Synchronize all three `app/<target>/nsh.json` versions
(`major.minor.patch`) and increment Apple's `build` before releasing.

### macOS

Build natively. Release builds always notarize; pass the keychain profile with
`cargo xtask package --target macos --sign release --notarize "$NOTARY_PROFILE"`
or omit `--notarize` to read `NOTARY_PROFILE` from the environment. A static Go
XCFramework slice is linked into the Swift `apple/Tunnel` executable, not
shipped as a second runtime. The xtask embeds the system extension under
`Contents/Library/SystemExtensions`, signs it before the host with hardened
runtime and timestamps, submits a ZIP with `notarytool --wait`, then staples
and validates the app before archiving. Extract and copy `OpenWeir.app` into
`/Applications`. Unsigned and ad-hoc builds test packaging, not OS approval.

- `DEVELOPER_ID`: Developer ID Application identity in the build keychain.
- `APPLE_TEAM_ID`, `APP_PROFILE`, `TUNNEL_PROFILE`: team ID and absolute paths
  to Developer ID profiles for `org.openweir.app` and `org.openweir.app.tunnel`.
  Authorize the shared app group and packet tunnel system extension on both,
  plus system extension installation on the host.
- `NOTARY_PROFILE`: name of a keychain profile provisioned by CI with
  `xcrun notarytool store-credentials` using its secret environment inputs.

Check the extracted release with `codesign --verify --deep --strict OpenWeir.app`
and `xcrun stapler validate OpenWeir.app`. Updating the host does not replace
an active provider in place. Disconnect before updating; the host must request
activation again through `apple/Manager` after relaunch. Its delegate requests
replacement; macOS controls approval and any required reboot.

### Windows

Use WiX 5 on Windows. MSI gives this per-machine install standard Windows
Installer service stop, registration, start, removal and rollback actions
without a separate elevated bootstrapper or MSIX service capability. Install
with `msiexec /i <package.msi>` and remove with `msiexec /x <package.msi>`.
Keep the UpgradeCode stable. Close the UI first. A major upgrade stops and
removes the old service inside the transaction, then starts the new automatic
LocalSystem service. Uninstall stops and deletes it and removes installed files
and the shortcut; it does not erase user data.

The service, not MSI, creates `\\.\pipe\ProtectedPrefix\Administrators\openweir`
on each start with `product.PipeSDDL` (`D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;IU)`).
SYSTEM and administrators have full access; interactive users get read/write.
The service also verifies the adjacent UI executable. Check `sc.exe qc OpenWeirService`
and `sc.exe query OpenWeirService` before and after upgrade and removal.

Release builds require Windows SDK SignTool, the Azure Artifact Signing client,
`AZURE_SIGNING_DLIB` (absolute DLL path), `AZURE_SIGNING_METADATA` (absolute JSON
path with Endpoint, CodeSigningAccountName and CertificateProfileName), and
`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`. Set `WINDOWS_SIGNER`
to the certificate subject display name and `WINDOWS_SIGNER_EKU` to the profile's
unique EKU OID for the service's release peer check. SignTool signs and verifies
both executables before WiX builds the MSI, then signs and verifies the MSI.

### Linux

Install nFPM 2 (tested with 2.49.2). Install one output with `sudo apt install
./<package.deb>` or `sudo dnf install ./<package.rpm>`. The desktop entry comes
from the NSH file types and schemes; the package adjusts its executable to the
path the service authenticates. Installation enables `openweir.socket`; systemd
passes its descriptor to `openweir.service` on demand. Socket access alone does
not authorize a peer. The two administrative commands require polkit approval.
Upgrades reload units and restart a running service while leaving an idle
service socket-activated. Final removal stops both units and disables the socket.
Expect a tunnel interruption on service restart; reconnect the UI afterwards.

Release builds need OpenSSL 3, `LINUX_UPDATE_PRIVATE_KEY` (absolute Ed25519 PEM
path) and `OPENWEIR_LINUX_UPDATE_KEY` (base64 of the matching 32 raw public
bytes). This key signs `SHA256SUMS` separately from NSH. The installed helper
checks the signature, digest, package identity, format, architecture and version.
Test on a systemd host with `systemd-analyze verify openweir.service openweir.socket`,
`desktop-file-validate /usr/share/applications/org.openweir.app.desktop` and
`systemctl status openweir.socket` across installation, update and removal.

## Update feed

Each complete build runs `nsh update-manifest` over the final archive. For one
GitHub release, collect only the new release archives into a clean directory:

```sh
cargo xtask update-manifest --sign release --archives dist/*.tar.gz dist/*.zip
```

For a local check use `--dry-run` instead; the unsigned manifest goes to
`target/desktop/feed/unsigned/latest.json`.

Upload `target/desktop/feed/release/latest.json` and `latest.json.sig` with all
those archives to `openweir/app-native` at `v<version>`. Do not overwrite the
combined feed with individual manifests. Native installers may also be offered
directly. Never publish dry runs or sign untrusted archives.

NSH 0.9 accepts `.tar.gz` and `.zip`, not `.deb`, `.rpm` or `.msi`, and has one
entry per OS/CPU. macOS gets the app; Windows gets a ZIP containing the MSI;
Linux gets both packages and their checksum files in one tarball per CPU.
**Do not use NSH's app-directory replacement on Windows or Linux.** After
verifying the feed and download, extract as a normal user and run the MSI or
select the installed `package-format` and run:

```sh
pkexec /opt/openweir/openweir-service -install-update "$absolute_package" "$absolute_sums" "$absolute_signature"
```

The packaging scripts do not implement the UI's installer handoff or macOS
activation bridge. Until wired, install updates manually with the native tools.
