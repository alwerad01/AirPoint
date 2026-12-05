# AirPoint

Touchless Presentations. Powered by Gestures.

A lightweight, browser-based touchless presentation controller and local PDF presenter powered by on-device hand gesture recognition.

[![License: MIT](https://img.shields.io/badge/License-MIT-266957.svg)](./LICENSE)
![Zero Build](https://img.shields.io/badge/Build-None%20(ES%20Modules)-1d5244.svg)
![Processing](https://img.shields.io/badge/Privacy-100%25%20On--Device-479b75.svg)

---

## Features

- **Touchless Slide Control:** Navigate slides or PDF pages using natural hand gestures captured from your webcam.
- **Built-in Overview Deck, PDF & PowerPoint Presenters:** Includes a 5-slide interactive overview (`index.html`), a local PDF Presenter (`pdf-presenter.html`), and a Windows PowerPoint Presenter (`powerpoint-presenter.html`) that controls desktop PowerPoint.
- **Hands-Free Virtual Laser Pointer:** Toggle the laser with a **V sign (`✌`)** and aim smoothly with your **index finger (`☝`)** using exponential smoothing.
- **PowerPoint Aim Preview:** See the smoothed laser position on a screen map in AirPoint, with live guidance when the hand leaves the camera view.
- **Focus View:** Expand the presentation stage to fill the viewport with a floating camera preview and quick controls.
- **Smart Debouncing:** Requires 3 stable frames and a short cooldown to prevent accidental triggers while speaking, with live hold-progress feedback.
- **Privacy-First & Zero Backend:** All video inference and PDF rendering run locally in your browser—no video frames or documents are uploaded.
- **Keyboard & Click Fallbacks:** Full support for keyboard shortcuts, clickable progress segments, and on-screen buttons.

---

## Controls

### Hand Gestures

| Gesture | Action | Notes |
| :--- | :--- | :--- |
| **✋ Open palm** | Next slide / page | In PowerPoint mode, advances animation steps first; hold briefly (`3/3` frames) |
| **✊ Closed fist** | Previous slide / page | In PowerPoint mode, goes back through animation steps; hold briefly (`3/3` frames) |
| **👍 Thumbs up** | Enter focus view | Expands stage to full viewport |
| **👎 Thumbs down** | Exit focus view | Returns to workspace layout |
| **✌ V sign** | Toggle laser on / off | Hands-free pointer toggle |
| **☝ Index finger** | Aim laser pointer | PowerPoint mode shows the mapped screen target; keep the finger in the camera frame |
| **🤏 Point, then pinch** | Click in PowerPoint | Turn the PowerPoint laser on with a V sign first |
| **Three fingers held** | Toggle PowerPoint black screen | Hold for about one second |

### Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `←` / `→` (or `PageUp` / `PageDown`) | Previous / Next slide or page |
| `Home` / `End` | Jump to first / last slide or page |
| `L` | Toggle laser pointer |
| `F` | Toggle focus view |
| `Esc` | Exit focus view or close mobile drawer |
| `F11` | Browser native fullscreen (OS-level) |

---

## Quick Start

> **Note:** A local HTTP server (`localhost`) is required because browsers restrict webcam access (`getUserMedia`) on `file://` URLs. Internet access is required on first load to fetch the MediaPipe WASM/model files and PDF.js from CDN.

### Windows
1. Ensure **Python 3** is installed.
2. Double-click `run.bat`.
3. Open [http://localhost:8000](http://localhost:8000) in **Chrome** or **Edge**.

### macOS / Linux
```bash
git clone https://github.com/<your-username>/airpoint.git
cd airpoint
python3 -m http.server 8000 --bind 127.0.0.1
```
Then open [http://localhost:8000](http://localhost:8000) in your browser.

### Using PDF Presenter
1. Click **Present PDF ↗** in the top bar (or visit `http://localhost:8000/pdf-presenter.html`).
2. Choose or drag-and-drop any `.pdf` file from your computer.
3. Click **Start camera** and use the same hand gestures or keyboard shortcuts.

### Using PowerPoint Presenter (Windows)
1. Run `run.bat` to start AirPoint and its local PowerPoint bridge.
2. Open `http://localhost:8000/powerpoint-presenter.html`. If your deck is already open in desktop PowerPoint, choose **Start slideshow**; AirPoint will attach to the slideshow and enable its controls. You can also press `F5` in PowerPoint and AirPoint will attach automatically.
3. To choose another deck, select **Open PowerPoint** and pick a local `.pptx`, `.pptm`, `.ppt`, `.ppsx`, or `.ppsm` file. Desktop PowerPoint opens it in slideshow mode and renders its animations.
4. Start the camera in AirPoint. Open palm and closed fist move through the native slideshow steps; enable the PowerPoint laser with a V sign, aim with your index finger, and pinch to click. Hold three fingers up to toggle the black screen.

The PowerPoint bridge runs only on the same computer and only accepts requests from AirPoint on localhost. Desktop PowerPoint must be installed. Keep the AirPoint controller visible while presenting (a second display works best); hand pointing is mapped to the primary display.

> **Tip for PowerPoint / Keynote users:** Export your `.pptx` or `.key` deck to `.pdf` for 100% layout fidelity in PDF Presenter.

---

## Project Structure

```text
.
├── index.html            # Built-in 5-slide overview & guide
├── styles.css            # Shared glass-modern design system & responsive layout
├── app.js                # Webcam, MediaPipe gesture engine, laser & slide logic
├── pdf-presenter.html    # Local PDF presentation interface
├── pdf-presenter.css     # PDF stage & layout styles
├── pdf-presenter.js      # PDF.js loader/renderer & gesture integration
├── powerpoint-presenter.html # Desktop PowerPoint controller interface
├── powerpoint-presenter.css  # PowerPoint controller styles
├── powerpoint-presenter.js   # Gesture controls for desktop PowerPoint
├── powerpoint-bridge.ps1 # Local Windows PowerPoint automation bridge
├── start-airpoint.ps1    # Starts the bridge and local web server
├── run.bat               # Windows local HTTP server launcher
├── CONTRIBUTING.md       # Contribution guide
├── LICENSE               # MIT License
└── README.md             # Project documentation
```

---

## Tech Stack

- **Frontend:** Vanilla JavaScript (ES Modules), HTML5, CSS3
- **Computer Vision:** [Google MediaPipe Gesture Recognizer](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer) (`@mediapipe/tasks-vision@1.2.3`, CPU WebAssembly delegate + pretrained float16 `.task` model)
- **PDF Rendering:** [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist@4.10.38`)
- **PowerPoint Control (Windows):** PowerShell local bridge using the installed desktop PowerPoint automation interface

---

## Limitations

- **Lighting & Framing:** Recognition accuracy depends on consistent lighting and keeping your hand clearly visible in frame.
- **Browser Fullscreen:** Browsers block camera-inference callbacks from triggering OS-level fullscreen automatically; use `F11` for chrome-free fullscreen and **Focus view** (`F` / `👍`) for full-viewport presentation.
- **Static PDFs:** PDF pages are static, so PowerPoint animations and transitions are not preserved.
- **PowerPoint Mode:** Native animation control requires Windows, desktop PowerPoint, and launching AirPoint with `run.bat`. The pointer currently maps to the primary display.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before submitting a pull request.

## License

This project is licensed under the [MIT License](./LICENSE).
