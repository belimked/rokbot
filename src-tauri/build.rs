fn main() {
    // Listed here, a command can only be called where a capability allows it.
    let commands = tauri_build::AppManifest::new().commands(&[
        "start",
        "connect",
        "notify",
        "question",
        "decide",
        "computer_state",
        "computer_switch",
        "computer_add_folder",
        "computer_set_folder",
        "computer_remove_folder",
        "computer_set_bot",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("build script failed");
}
