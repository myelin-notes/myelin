const COMMANDS: &[&str] = &[
    "authenticate_web",
    "cancel_web_authentication",
    "purchase_pro",
    "pro_entitlement",
    "storefront",
    // Built-in commands behind `addPluginListener`; see tauri-plugin-pencil/build.rs.
    "register_listener",
    "remove_listener",
    "registerListener",
    "removeListener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
