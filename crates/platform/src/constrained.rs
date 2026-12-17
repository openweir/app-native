use std::sync::OnceLock;
use tokio::sync::watch;

#[cfg(test)]
mod tests;

static SIGNAL: OnceLock<watch::Sender<bool>> = OnceLock::new();

fn signal() -> &'static watch::Sender<bool> {
    let sender = SIGNAL.get_or_init(|| watch::Sender::new(false));
    #[cfg(any(target_vendor = "apple", windows))]
    {
        static START: std::sync::Once = std::sync::Once::new();
        START.call_once(os::start);
    }
    sender
}

fn publish(read: impl FnOnce() -> bool) {
    SIGNAL.get().unwrap().send_if_modified(|current| {
        let next = read();
        let changed = *current != next;
        *current = next;
        changed
    });
}

/// Whether the OS asks apps to save battery or data now; changes as it says so.
pub fn watch() -> watch::Receiver<bool> {
    signal().subscribe()
}

/// For hosts that learn it themselves (the Android host): sets the signal.
pub fn set(constrained: bool) {
    signal();
    publish(|| constrained);
}

/// Reads the signal again where the OS sends no notification (Linux); elsewhere nothing.
pub fn refresh() {
    signal();
    #[cfg(target_os = "linux")]
    set(
        std::fs::read_to_string("/sys/firmware/acpi/platform_profile")
            .is_ok_and(|profile| power_saver(&profile)),
    );
}

#[cfg(any(target_os = "linux", test))]
fn power_saver(profile: &str) -> bool {
    profile.trim() == "low-power"
}

#[cfg(windows)]
mod os {
    use std::{ffi::c_void, ptr};
    use windows_sys::{
        Win32::{
            System::Power::{
                DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, POWERBROADCAST_SETTING,
                PowerSettingRegisterNotification,
            },
            UI::WindowsAndMessaging::{DEVICE_NOTIFY_CALLBACK, PBT_POWERSETTINGCHANGE},
        },
        core::GUID,
    };

    const GUID_POWER_SAVING_STATUS: GUID = GUID::from_u128(0xe00958c0_c213_4ace_ac77_fecced2eeea5);

    unsafe extern "system" fn changed(_: *const c_void, kind: u32, setting: *const c_void) -> u32 {
        if kind == PBT_POWERSETTINGCHANGE && !setting.is_null() {
            let setting = setting.cast::<POWERBROADCAST_SETTING>();
            unsafe {
                if (*setting).DataLength >= 4 {
                    let data = (&raw const (*setting).Data).cast::<u32>().read_unaligned();
                    super::publish(|| u32::from_le(data) != 0);
                }
            }
        }
        0
    }

    pub(super) fn start() {
        let params = Box::into_raw(Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS {
            Callback: Some(changed),
            Context: ptr::null_mut(),
        }));
        let mut handle = ptr::null_mut();
        unsafe {
            PowerSettingRegisterNotification(
                &GUID_POWER_SAVING_STATUS,
                DEVICE_NOTIFY_CALLBACK,
                params.cast(),
                &mut handle,
            );
        }
    }
}

#[cfg(target_vendor = "apple")]
mod os {
    use std::{
        ffi::{c_char, c_void},
        mem::transmute,
        ptr,
        sync::atomic::{AtomicBool, Ordering::Relaxed},
    };

    type Id = *mut c_void;

    #[link(name = "objc")]
    unsafe extern "C" {
        fn objc_getClass(name: *const c_char) -> Id;
        fn sel_registerName(name: *const c_char) -> Id;
        fn objc_msgSend();
        fn objc_retain(object: Id) -> Id;
    }

    #[link(name = "Foundation", kind = "framework")]
    unsafe extern "C" {
        static NSProcessInfoPowerStateDidChangeNotification: *const c_void;
    }

    #[link(name = "System")]
    unsafe extern "C" {
        static _NSConcreteGlobalBlock: c_void;
        fn dispatch_get_global_queue(identifier: isize, flags: usize) -> Id;
    }

    #[link(name = "Network", kind = "framework")]
    unsafe extern "C" {
        fn nw_path_monitor_create() -> Id;
        fn nw_path_monitor_set_queue(monitor: Id, queue: Id);
        fn nw_path_monitor_set_update_handler(monitor: Id, handler: Id);
        fn nw_path_monitor_start(monitor: Id);
        fn nw_path_is_constrained(path: Id) -> bool;
    }

    #[repr(C)]
    struct Descriptor {
        reserved: usize,
        size: usize,
    }

    type Invoke = unsafe extern "C" fn(*mut BlockLiteral, Id);

    #[repr(C)]
    struct BlockLiteral {
        isa: *const c_void,
        flags: i32,
        reserved: i32,
        invoke: Invoke,
        descriptor: &'static Descriptor,
    }

    #[repr(transparent)]
    struct GlobalBlock(BlockLiteral);

    // Capture-free blocks point only to immutable process-lifetime storage.
    unsafe impl Sync for GlobalBlock {}

    const BLOCK_IS_GLOBAL: i32 = 1 << 28;

    static DESCRIPTOR: Descriptor = Descriptor {
        reserved: 0,
        size: size_of::<BlockLiteral>(),
    };
    static POWER: GlobalBlock = GlobalBlock(BlockLiteral {
        isa: &raw const _NSConcreteGlobalBlock,
        flags: BLOCK_IS_GLOBAL,
        reserved: 0,
        invoke: power_changed,
        descriptor: &DESCRIPTOR,
    });
    static PATH: GlobalBlock = GlobalBlock(BlockLiteral {
        isa: &raw const _NSConcreteGlobalBlock,
        flags: BLOCK_IS_GLOBAL,
        reserved: 0,
        invoke: path_changed,
        descriptor: &DESCRIPTOR,
    });
    static LOW_POWER: AtomicBool = AtomicBool::new(false);
    static LOW_DATA: AtomicBool = AtomicBool::new(false);

    fn update(part: &AtomicBool, value: bool) {
        super::publish(|| {
            part.store(value, Relaxed);
            LOW_POWER.load(Relaxed) || LOW_DATA.load(Relaxed)
        });
    }

    fn low_power() -> bool {
        unsafe {
            let send: unsafe extern "C" fn(Id, Id) -> Id = transmute(objc_msgSend as *const ());
            let responds: unsafe extern "C" fn(Id, Id, Id) -> i8 =
                transmute(objc_msgSend as *const ());
            let enabled: unsafe extern "C" fn(Id, Id) -> i8 = transmute(objc_msgSend as *const ());
            let info = send(
                objc_getClass(c"NSProcessInfo".as_ptr()),
                sel_registerName(c"processInfo".as_ptr()),
            );
            let selector = sel_registerName(c"isLowPowerModeEnabled".as_ptr());
            responds(
                info,
                sel_registerName(c"respondsToSelector:".as_ptr()),
                selector,
            ) != 0
                && enabled(info, selector) != 0
        }
    }

    unsafe extern "C" fn power_changed(_: *mut BlockLiteral, _: Id) {
        update(&LOW_POWER, low_power());
    }

    unsafe extern "C" fn path_changed(_: *mut BlockLiteral, path: Id) {
        update(&LOW_DATA, unsafe { nw_path_is_constrained(path) });
    }

    pub(super) fn start() {
        unsafe {
            let send: unsafe extern "C" fn(Id, Id) -> Id = transmute(objc_msgSend as *const ());
            let observe: unsafe extern "C" fn(Id, Id, *const c_void, Id, Id, Id) -> Id =
                transmute(objc_msgSend as *const ());
            let center = send(
                objc_getClass(c"NSNotificationCenter".as_ptr()),
                sel_registerName(c"defaultCenter".as_ptr()),
            );
            objc_retain(observe(
                center,
                sel_registerName(c"addObserverForName:object:queue:usingBlock:".as_ptr()),
                NSProcessInfoPowerStateDidChangeNotification,
                ptr::null_mut(),
                ptr::null_mut(),
                &POWER as *const _ as *mut c_void,
            ));
            update(&LOW_POWER, low_power());

            let monitor = nw_path_monitor_create();
            if !monitor.is_null() {
                nw_path_monitor_set_queue(monitor, dispatch_get_global_queue(0, 0));
                nw_path_monitor_set_update_handler(monitor, &PATH as *const _ as *mut c_void);
                nw_path_monitor_start(monitor);
            }
        }
    }
}
