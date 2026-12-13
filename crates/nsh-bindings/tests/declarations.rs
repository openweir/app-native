#[test]
fn declarations() {
    let registry = nsh_bindings::registry();
    assert_eq!(registry.undocumented(), Vec::<String>::new());
    let actual = nsh_core::element::declarations(&registry, &[]);
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/openweir.d.ts");
    if std::env::var_os("UPDATE_NSH_SNAPSHOT").is_some() {
        std::fs::write(path, &actual).unwrap();
    }
    assert_eq!(actual, std::fs::read_to_string(path).unwrap());
}
