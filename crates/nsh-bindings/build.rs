fn main() {
    println!("cargo:rerun-if-changed=src/tray.m");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("src/tray.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("openweir_tray");
        println!("cargo:rustc-link-lib=framework=AppKit");
    }
}
