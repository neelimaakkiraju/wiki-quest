# WikiQuest

A fast, clean search interface for Wikipedia — built with **vanilla HTML, CSS and JavaScript** (no framework, no build step, no dependencies).

**Source:** you're looking at it · **Deploy:** drag the folder onto Netlify, or enable GitHub Pages.

![WikiQuest in dark mode](docs/screenshot.png)

## Features

- **Live search** with a 350 ms debounce, powered by the real [Wikipedia Search API](https://www.mediawiki.org/wiki/API:Search)
- **Race-safe requests** — in-flight searches are cancelled with `AbortController`, so a slow old response can never overwrite a newer one
- **Safe snippet rendering** — Wikipedia returns HTML; it is parsed in an inert document and rebuilt with text nodes (no `innerHTML` for API data), keeping only the match highlights
- **Recent searches** saved to `localStorage`, with one-click re-run and "clear history"
- **Keyboard friendly** — `/` focuses search, `Esc` clears it, full focus styles, skip link
- **Dark / light theme** that follows your system and remembers your choice
- Loading skeletons, empty state and an error state with **Retry**
- Respects `prefers-reduced-motion`; semantic landmarks and live status announcements for screen readers

## Run locally

It is a static site — open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

## What changed from v1

| Before | Now |
| --- | --- |
| Called a third-party training proxy (`apis.ccbp.in`) | Calls the Wikipedia API directly |
| Stale responses could overwrite fresh ones | Requests are aborted when superseded |
| Bootstrap CSS dependency, light theme only | Self-contained CSS, dark mode |
| Snippets showed raw text | Safe highlighted matches + word counts |
| Code lived in a `wiki-search/` subfolder (nothing deployable at the root) | Lives at the repo root, ready to host |

## Tech

HTML5 · CSS3 (custom properties, `color-scheme`) · JavaScript (ES2020, Fetch, AbortController, DOMParser)

## Author

[Neelima Akkiraju](https://github.com/neelimaakkiraju)
