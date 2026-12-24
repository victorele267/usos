# VortexMusic Desktop

Aplicativo desktop nativo em Rust + Slint. A interface é renderizada pelo Slint; não há Electron, Chromium, navegador embutido ou WebView.

## Requisitos

- Rust (stable) e Cargo
- Dependências nativas exigidas pelo Slint na plataforma de compilação

## Executar em desenvolvimento

A partir desta pasta:

```sh
cargo run
```

## Estado atual

- [x] Estrutura Rust independente da versão web
- [x] Janela nativa inicial com Slint
- [ ] Busca integrada às APIs do VortexMusic
- [ ] Reprodução e decodificação de áudio nativas
- [ ] Biblioteca e fila de reprodução
- [ ] Persistência local e preferências
- [ ] Empacotamento Windows, macOS e Linux

A versão web e suas APIs existentes permanecem separadas. A integração será feita por serviços HTTP, sem carregar o site dentro do aplicativo.
