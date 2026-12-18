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

/// Tint the existing system border without adding an inner CSS outline.
pub fn update_border(window: &Window, focused: bool) {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::c_void;
        #[link(name = "dwmapi")]
        extern "system" {
            fn DwmSetWindowAttribute(
                hwnd: *mut c_void,
                attribute: u32,
                value: *const c_void,
                size: u32,
            ) -> i32;
        }
        const DWMWA_BORDER_COLOR: u32 = 34;
        const E_INVALIDARG: i32 = 0x80070057u32 as i32;
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        // COLORREF stores red in the low byte. Keep the inactive edge quieter.
        let color = if !crate::window_state::companion_active(window) {
            0xFFFFFFFF // DWMWA_COLOR_DEFAULT restores the system border in normal mode.
        } else if focused {
            u32::from_le_bytes([217, 133, 59, 0])
        } else {
            u32::from_le_bytes([146, 99, 62, 0])
        };
        let result = unsafe {
            DwmSetWindowAttribute(
                hwnd.0,
                DWMWA_BORDER_COLOR,
                (&color as *const u32).cast(),
                std::mem::size_of_val(&color) as u32,
            )
        };
        // Older Windows versions do not expose native border colors.
        if result < 0 && result != E_INVALIDARG {
            super::log_boot(&format!(
                "Could not set window border color: {result:#010x}"
            ));
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (window, focused);
}
