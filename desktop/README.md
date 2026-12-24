# VortexMusic Desktop

Aplicativo desktop nativo em Rust + Slint. Não usa Electron, Chromium, navegador embutido ou WebView.

## Funcionalidades implementadas nesta etapa

- Janela nativa multiplataforma.
- Seleção de vários arquivos de áudio pelo seletor nativo do sistema.
- Reprodução local, pausa/retomada e navegação anterior/próxima.
- Fila em memória durante a sessão.
- Decodificação com Rodio/Symphonia e saída de áudio via CPAL (dependência de Rodio).

Formatos habilitados pelo decodificador Symphonia: MP3, FLAC, WAV, OGG, Opus, AAC e outros contêineres/codecs habilitados pela configuração.

## Executar em desenvolvimento

Requer Rust stable e as dependências de sistema do Slint. Na pasta `desktop/`:

```sh
cargo run
```

## Builds de teste

O workflow **VortexMusic Desktop** compila versões release para Windows, macOS e Linux e publica os executáveis como artefatos do GitHub Actions por 14 dias. Esses artefatos são binários de teste, não instaladores assinados.

## Próximas etapas

- Integração de busca online com as APIs do site.
- Persistência da biblioteca e da fila.
- Progresso, duração, seek, volume e metadados/capas.
- Empacotadores/instaladores por plataforma (MSI/EXE, DMG/PKG, DEB/RPM/AppImage e pacotes Arch).

A versão web e as APIs existentes permanecem separadas. O aplicativo consome serviços HTTP; ele não carrega o site em uma WebView.
