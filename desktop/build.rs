fn main() {
    slint_build::compile("ui/app.slint")
        .expect("Não foi possível compilar a interface Slint");
}
