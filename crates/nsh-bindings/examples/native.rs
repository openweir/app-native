#[unsafe(no_mangle)]
pub extern "C" fn openweir_native_registration_check() {
    drop(nsh_bindings::__nsh_native_module());
}
