// PROTOTYPE, throwaway: only opens the web build (embedded from site/) in a window. The endpoints of
// serve.py (bookmark titles, opening links, reminders) aren't ported.
//
// The page is served on http://localhost:PORT (the localhost plugin), not on Tauri's own
// tauri://localhost: Etebase servers allow only http(s) origins (CORS), so they refuse tauri://.
use tauri::{WebviewUrl, WebviewWindowBuilder};

const PORT: u16 = 8096;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_localhost::Builder::new(PORT).build())
        .setup(|app| {
            let url = format!("http://localhost:{PORT}").parse().unwrap();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Ciphwren Desktop (Tauri prototype)")
                .inner_size(1400.0, 900.0)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Tauri prototype");
}
