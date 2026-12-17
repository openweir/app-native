use super::*;

#[test]
fn platform_profiles() {
    assert!(power_saver("low-power\n"));
    assert!(power_saver(" low-power "));
    assert!(!power_saver("balanced\n"));
    assert!(!power_saver("performance"));
    assert!(!power_saver(""));
}

#[cfg(not(any(target_vendor = "apple", windows)))]
#[test]
fn host_updates() {
    let mut receiver = watch();
    set(true);
    assert!(*receiver.borrow_and_update());
    set(false);
    assert!(!*receiver.borrow_and_update());
}
