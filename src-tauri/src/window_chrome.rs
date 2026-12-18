//! Narrow window-control IPC for the integrated application title bar.
use serde::Deserialize;
use tauri::Window;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WindowAction {
    Minimize,
    ToggleMaximize,
    Close,
    StartDragging,
}

#[tauri::command]
pub fn window_action(window: Window, action: WindowAction) -> Result<(), String> {
    let result = match action {
        WindowAction::Minimize => window.minimize(),
        WindowAction::ToggleMaximize if crate::window_state::companion_active(&window) => Ok(()),
        WindowAction::ToggleMaximize => {
            if crate::window_state::is_maximized(&window).map_err(|error| error.to_string())? {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        // Route through CloseRequested so close-to-tray and geometry saving still run.
        WindowAction::Close => window.close(),
        WindowAction::StartDragging => window.start_dragging(),
    };
    result.map_err(|error| error.to_string())
}

#[tauri::command]
pub fn get_window_maximized(window: Window) -> Result<bool, String> {
    crate::window_state::is_maximized(&window).map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
pub fn set_translucent(
    window: &Window,
    translucent: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    use std::{ffi::c_void, io, ptr};

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(window: *mut c_void, index: i32) -> isize;
        fn SetWindowLongPtrW(window: *mut c_void, index: i32, value: isize) -> isize;
        fn SetLayeredWindowAttributes(window: *mut c_void, key: u32, alpha: u8, flags: u32) -> i32;
        fn RedrawWindow(
            window: *mut c_void,
            rect: *const c_void,
            region: *mut c_void,
            flags: u32,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn SetLastError(error: u32);
    }
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_LAYERED: isize = 0x80000;
    const LWA_ALPHA: u32 = 0x2;
    const COMPANION_ALPHA: u8 = 209;
    const REDRAW_FRAME_AND_CHILDREN: u32 = 0x485;
    let handle = window.hwnd()?.0;
    unsafe {
        SetLastError(0);
        let old_style = GetWindowLongPtrW(handle, GWL_EXSTYLE);
        let error = io::Error::last_os_error();
        if old_style == 0 && error.raw_os_error() != Some(0) {
            return Err(error.into());
        }
        let new_style = if translucent {
            old_style | WS_EX_LAYERED
        } else {
            old_style & !WS_EX_LAYERED
        };
        if old_style != new_style {
            SetLastError(0);
            let old = SetWindowLongPtrW(handle, GWL_EXSTYLE, new_style);
            let error = io::Error::last_os_error();
            if old == 0 && error.raw_os_error() != Some(0) {
                return Err(error.into());
            }
        }
        if translucent {
            if SetLayeredWindowAttributes(handle, 0, COMPANION_ALPHA, LWA_ALPHA) == 0 {
                let error = io::Error::last_os_error();
                SetWindowLongPtrW(handle, GWL_EXSTYLE, old_style);
                return Err(error.into());
            }
        } else if old_style != new_style {
            RedrawWindow(
                handle,
                ptr::null(),
                ptr::null_mut(),
                REDRAW_FRAME_AND_CHILDREN,
            );
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn set_translucent(
    _window: &Window,
    _translucent: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    Err("Companion translucency is only available on Windows".into())
}
