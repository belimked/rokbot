fn main() {
    // Listed here, a command can only be called where a capability allows it.
    let commands = tauri_build::AppManifest::new().commands(&["start", "connect", "notify"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("build script failed");
}
