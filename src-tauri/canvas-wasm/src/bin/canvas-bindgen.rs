#[cfg(not(target_arch = "wasm32"))]
fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(input), Some(out)) = (args.next(), args.next()) else {
        panic!("usage: canvas-bindgen <input.wasm> <output directory>");
    };
    wasm_bindgen_cli_support::Bindgen::new()
        .input_path(input)
        .web(true)
        .and_then(|bindgen| bindgen.typescript(true).generate(out))
        .unwrap();
}

#[cfg(target_arch = "wasm32")]
fn main() {}
