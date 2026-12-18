<div align="center">
  <img src="icons/icon128.png" alt="AEON logo" width="96" />

  <h1>AEON</h1>
  <p><strong>One click. All tabs.</strong></p>
  <p><em>Beyond the moment.</em></p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
</div>

## About

AEON is a lightweight Chrome extension that copies the URLs of all open tabs in the current window to your clipboard with a single click.

## Features

- Copy all tab URLs from the current window in one click.
- Paste the copied URLs wherever you need them.
- No manual copying, one tab at a time.

## Installation

1. Download or clone this repository.
2. Open `chrome://extensions/` in Google Chrome 116 or newer.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the project directory containing `manifest.json`.
5. Optionally, pin AEON to the Chrome toolbar for quick access.

## Usage

1. Open the browser window containing the tabs you want to copy.
2. Click the AEON extension icon.
3. Paste the copied URLs into a document, note, message, or any other destination.

AEON copies available URLs in tab order, one per line. If Chrome exposes no URLs for that window, the current clipboard contents are preserved.

A Chrome notification reports how many URLs were copied, whether the window had no available URLs, or whether the copy failed.

AEON copies URLs to your clipboard; it does not maintain a session archive or restore tabs automatically.

## Development

Load the repository directly in Chrome. The extension uses JavaScript with JSDoc and strict TypeScript checking.

- Run `node --test --test-isolation=none` with Node.js 24 to exercise the worker and clipboard page using Chrome API doubles.
- Run `tsc -p tsconfig.json` with TypeScript 5.9 to check the extension scripts.

## Author

AEON was originally created by **Daniel Usov** in 2026.

## License

Copyright (c) 2026 Daniel Usov.

The source code is licensed under the [MIT License](LICENSE). You are free to use, modify, and redistribute the code, including commercially, provided that the original copyright notice and license text are retained as required by the license.

The AEON name, logo, and brand identity are excluded from this license. No trademark or branding rights are granted under the MIT License.
