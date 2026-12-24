use rodio::{Decoder, OutputStream, OutputStreamBuilder, Sink};
use slint::VecModel;
use std::{cell::RefCell, fs::File, path::PathBuf, rc::Rc};

slint::include_modules!();

struct Player {
    stream: Option<OutputStream>,
    sink: Option<Sink>,
    queue: Vec<PathBuf>,
    current: usize,
}

impl Player {
    fn new() -> Self {
        Self { stream: None, sink: None, queue: Vec::new(), current: 0 }
    }

    fn play_current(&mut self, ui: &MainWindow) {
        let Some(path) = self.queue.get(self.current).cloned() else {
            ui.set_now_playing("Nenhuma música selecionada".into());
            ui.set_playing(false);
            return;
        };
        let stream = match OutputStreamBuilder::open_default_stream() {
            Ok(stream) => stream,
            Err(error) => {
                ui.set_now_playing(format!("Saída de áudio indisponível: {error}").into());
                ui.set_playing(false);
                return;
            }
        };
        let sink = Sink::connect_new(stream.mixer());
        match File::open(&path).map_err(|e| e.to_string())
            .and_then(|file| Decoder::try_from(file).map_err(|e| e.to_string()))
        {
            Ok(source) => {
                sink.append(source);
                sink.play();
                let title = path.file_name().and_then(|s| s.to_str()).unwrap_or("Faixa desconhecida");
                ui.set_now_playing(title.into());
                ui.set_playing(true);
                self.sink = Some(sink);
                self.stream = Some(stream);
            }
            Err(error) => {
                ui.set_now_playing(format!("Não foi possível abrir o áudio: {error}").into());
                ui.set_playing(false);
            }
        }
    }

    fn toggle(&mut self, ui: &MainWindow) {
        if let Some(sink) = &self.sink {
            if sink.is_paused() { sink.play(); ui.set_playing(true); }
            else { sink.pause(); ui.set_playing(false); }
        }
    }

    fn next(&mut self, ui: &MainWindow) {
        if self.queue.is_empty() { return; }
        self.current = (self.current + 1) % self.queue.len();
        self.play_current(ui);
    }

    fn previous(&mut self, ui: &MainWindow) {
        if self.queue.is_empty() { return; }
        self.current = if self.current == 0 { self.queue.len() - 1 } else { self.current - 1 };
        self.play_current(ui);
    }
}

fn main() -> Result<(), slint::PlatformError> {
    let ui = MainWindow::new()?;
    let player = Rc::new(RefCell::new(Player::new()));

    let p = player.clone();
    let weak = ui.as_weak();
    ui.on_open_files(move || {
        let Some(files) = rfd::FileDialog::new()
            .add_filter("Áudio", &["mp3", "flac", "wav", "ogg", "opus", "m4a", "aac"])
            .set_title("Adicionar músicas ao VortexMusic").pick_files() else { return; };
        let Some(ui) = weak.upgrade() else { return; };
        let mut state = p.borrow_mut();
        let first_new = state.queue.len();
        state.queue.extend(files);
        let names: Vec<slint::SharedString> = state.queue.iter()
            .map(|p| p.file_name().and_then(|s| s.to_str()).unwrap_or("Faixa").into()).collect();
        ui.set_queue_items(Rc::new(VecModel::from(names)).into());
        if state.sink.is_none() {
            state.current = first_new;
            state.play_current(&ui);
        }
    });

    let p = player.clone(); let weak = ui.as_weak();
    ui.on_toggle_play(move || { if let Some(ui) = weak.upgrade() { p.borrow_mut().toggle(&ui); } });
    let p = player.clone(); let weak = ui.as_weak();
    ui.on_next_track(move || { if let Some(ui) = weak.upgrade() { p.borrow_mut().next(&ui); } });
    let p = player.clone(); let weak = ui.as_weak();
    ui.on_previous_track(move || { if let Some(ui) = weak.upgrade() { p.borrow_mut().previous(&ui); } });

    ui.run()
}
