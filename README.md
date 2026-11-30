# Four in a Row AI

Play four in a row (drop discs into a 7 × 6 grid) against a built-in engine or your own AI. Every AI column is validated against the open columns, so a weak model can never drop into a closed one.

**Live:** https://jctansg.github.io/fourinarow-ai/

## Features
- Built-in local engine (negamax + window evaluation, 8 plies deep) as a zero-setup fallback — fully playable offline
- Optional AI opponent on any OpenAI-compatible endpoint (BYOK), with configurable model, temperature and API key
- Automatic move validation: illegal AI columns are refused and the model is re-asked (up to 3 attempts), then the engine takes the drop
- Gravity column drops with hover ghost, drop animations, undo, new game and colour/first-drop picker
- Works as a PWA — installable and cached for offline play
- Twelve languages, picked from the language selector in the topbar

## Languages

English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## Play

- Works instantly against the built-in local engine — no setup needed
- Optional AI opponent: OpenAI-compatible endpoint in settings; every AI drop is checked against the open columns
- Key stays in this browser's localStorage (`fourinarow-ai.v1`)

## Run locally

Any static server from the repo root or this folder:

```bash
python3 -m http.server 8000
# → http://localhost:8000/fourinarow-ai/index.html
```

## Structure

```
fourinarow-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # game engine + AI logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License

MIT
