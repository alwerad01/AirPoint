# Contributing to AirPoint

Thank you for your interest in contributing to **AirPoint**!

## Development Setup

AirPoint is a zero-build static web application using native ES Modules.

1. Clone the repository:
   ```bash
   git clone https://github.com/<your-username>/airpoint.git
   cd airpoint
   ```
2. Start a local HTTP server (required for webcam access on `localhost`):
   - **Windows:** Double-click `run.bat`
   - **macOS / Linux:**
     ```bash
     python3 -m http.server 8000 --bind 127.0.0.1
     ```
3. Open `http://localhost:8000` in Chrome or Edge.

## Project Architecture

- `index.html`, `styles.css`, `app.js` — Built-in 5-slide overview deck and gesture controller.
- `pdf-presenter.html`, `pdf-presenter.css`, `pdf-presenter.js` — Local PDF presentation mode powered by Mozilla PDF.js.
- `run.bat` — Windows launcher for Python's built-in HTTP server.

## Guidelines

- Keep both the **Overview Deck** (`index.html` / `app.js`) and **PDF Presenter** (`pdf-presenter.html` / `pdf-presenter.js`) visually and functionally consistent.
- Avoid introducing build steps or heavy dependencies unless necessary; keep processing 100% client-side.
- Test camera permissions, focus view, laser pointer tracking, and responsive/mobile drawer behavior before opening a pull request.

## Submitting a Pull Request

1. Fork the repo and create a feature branch (`git checkout -b feat/your-feature`).
2. Commit your changes with clear, concise messages.
3. Open a pull request describing what changed and how you tested it.
