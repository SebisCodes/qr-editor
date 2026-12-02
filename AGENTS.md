# AGENTS - QR Editor

A short guide for AI coding agents working on this repository. People start with
[README.md](README.md).

## What it is

The QR Editor (qr.giit.ch) is a static web app. Make, check and read QR codes in the
browser. All editing runs in the browser as plain ES modules in `src/js/`, without a build
step and without loading anything from other servers. PHP only renders the pages
(`src/index.php`, `src/embed/index.php` with the templates in `src/templates/`), opens a
document sent by POST (`src/post.php`) and counts page views. What the editor does is
described in [docs/USAGE.md](docs/USAGE.md); the interface for websites that embed it (URL
parameters, postMessage with the prefix `qreditor:`, webhook) in
[docs/EMBEDDING.md](docs/EMBEDDING.md).

## Layout

```
src/          the website
  index.php   the editor page; src/embed/index.php is the developer page
  templates/  the page templates (editor, developer page, footer)
  js/         the editor, as ES modules (app.js starts it)
  css/        styles, light and dark
  php/        page rendering, language choice, page counter, router for php -S
  img/        logo and preview image
  vendor/     bundled third-party libraries (see NOTICE)
  post.php    opens a document sent by HTTP POST
  lang.php    serves the interface language packs
  llms.txt    the editor and its protocol, described for AI assistants
tests/        browser tests (Python, Playwright)
docs/         USAGE.md and EMBEDDING.md
```

`src/js/app.js` starts the editor and wires its areas together; each area has a module of
its own, and every file starts with a comment that says what it does. `sync.js` (webhook and
embedding), `prompt-parts.js` (the parts of the AI prompt), `i18n.js`, `dialogs.js`, `zip.js`,
`wrap.js`, `side-panel.js` (the side panel's column and its remembered state), `post.php` and
`src/php/` are the same files in every giit editor; `open-in-editor.js` (the Export row and the
link that opens the SVG of the code in the SVG Editor) is the same file in every editor with
"Open in another editor". `bill.js`, `bill-section.js`, `bill-text.js` and `bill-marks.js` lay
out the payment part with receipt of a Swiss QR bill in mm; `export-pdf.js` and `draw.js` write
it as PDF and SVG.

## Languages

The page texts and the interface texts of every language, English included, live in the
separate repository [giit-editors-lang](https://github.com/SebisCodes/giit-editors-lang),
which must be cloned next to this repository. `src/php/page.php` fills the templates from
it, and `src/js/i18n.js` translates the interface at run time. Code, comments and the AI
prompt are English.

## Run and test

```
php -S 127.0.0.1:8107 -t src src/php/router.php
```

serves the site at http://127.0.0.1:8107/. The tests are Python scripts that drive the
installed Google Chrome with Playwright for Python (`pip install playwright`). Run them from
the editor folder while the server runs (`EDITOR_URL` sets another address), one at a time:

```
python tests/gui_test.py       # the editor's features
python tests/aistatus_test.py  # the AI status at the button and in the dialog
python tests/embed_test.py     # embedding with postMessage and the webhook
python tests/i18n_test.py      # the language pages
python tests/payload_test.py   # the QR content formats against their standards
python tests/remote_test.py    # AI through the page's server, one key per session
python tests/security_test.py  # what a hostile page or link must not do
python tests/window_test.py    # the editor in its own window opened by a page
```

`window.qrEditor` is a hook the tests use. After changing a script, raise the `?v=` of
`app.js` in `src/templates/editor.php` (and of a changed module where the importing file
carries one) so browsers load the new code.

On GitHub, `.github/workflows/check.yml` runs at every push and pull request: the syntax of
every JavaScript, PHP and Python file and the tests that run in Node (`tests/problems_test.py`).
A new test that runs in Node gets a step there.
