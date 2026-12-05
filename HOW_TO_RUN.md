# How to Run AirPoint (Step-by-Step Guide)

This guide explains how to download, start, and use **AirPoint** completely on your own—no AI tools or coding experience required.

---

## What You Need

1. **A computer with a webcam** (Windows, macOS, or Linux)
2. **Google Chrome** or **Microsoft Edge**
3. **Python 3** (free; used only to serve the local web pages so your browser allows webcam access)
4. **Internet connection** on first run (to load the MediaPipe hand-tracking model and PDF.js)

---

## Step 1: Download the Project

### Option A — Download ZIP (Easiest, no Git required)
1. Open https://github.com/alwerad01/AirPoint in your browser.
2. Click the green **`<> Code`** button, then click **Download ZIP**.
3. Right-click the downloaded `.zip` file and extract it to a folder (for example, `Documents\AirPoint`).

### Option B — Using Git
Open a terminal and run:
```bash
git clone https://github.com/alwerad01/AirPoint.git
cd AirPoint
```

---

## Step 2: Check or Install Python 3

1. Open **Command Prompt** / **PowerShell** (Windows) or **Terminal** (macOS/Linux).
2. Check if Python is installed:
   - **Windows:**
     ```powershell
     py --version
     ```
     *(If that doesn't work, try `python --version`.)*
   - **macOS / Linux:**
     ```bash
     python3 --version
     ```
3. If Python is **not** installed, download it from https://www.python.org/downloads/ and install it.
   - **Important on Windows:** Check the box **"Add Python to PATH"** during installation.

---

## Step 3: Start the Local Web Server

> **Why is this needed?** Browsers block webcam access if you open `index.html` directly by double-clicking it (`file://`). Running a local server at `http://localhost:8000` makes the browser treat it as a safe origin.

### On Windows (One-Click)
1. Open the extracted `AirPoint` folder.
2. Double-click **`run.bat`**.
3. A black terminal window will open and stay open—**do not close it** while using AirPoint.

### On macOS / Linux (or Windows Manual)
1. Open Terminal / PowerShell inside the `AirPoint` folder.
2. Run:
   - **Windows:**
     ```powershell
     py -m http.server 8000 --bind 127.0.0.1
     ```
   - **macOS / Linux:**
     ```bash
     python3 -m http.server 8000 --bind 127.0.0.1
     ```
3. Leave this terminal window open while you present.

---

## Step 4: Open AirPoint in Your Browser

1. Open **Google Chrome** or **Microsoft Edge**.
2. Type this address in the URL bar and press **Enter**:
   ```text
   http://localhost:8000
   ```

---

## Step 5: Start Your Camera & Use Gestures

1. On the right-hand **Controls** panel, click **Start camera**.
2. When the browser asks for camera permission, click **Allow**.
3. Wait a few seconds for the status below the camera box to change from `LOADING` to **`READY`**.
4. Hold any gesture clearly in front of your webcam for ~0.2 seconds (until the live badge reaches `3/3`):

| Gesture | What It Does |
| :--- | :--- |
| **✋ Open palm** | Next slide |
| **✊ Closed fist** | Previous slide |
| **👍 Thumbs up** | Enter **Focus view** (full-screen stage) |
| **👎 Thumbs down** | Exit **Focus view** |
| **✌ V sign** | Turn **Laser** On / Off |
| **☝ Index finger** | Move the red laser dot (when Laser is On) |

### Manual & Keyboard Controls (Always Available)
- **Buttons:** Click **Laser Off / Laser On**, **Focus view**, **Previous / Next** arrows, or click any progress bar segment below the slides.
- **Keyboard:**
  - `←` / `→` — Previous / Next slide
  - `L` — Turn laser On / Off
  - `F` — Toggle Focus view (`Esc` to exit)
  - `Home` / `End` — First / Last slide
  - `F11` — Browser native fullscreen

---

## Step 6: Present Your Own PDF (Optional)

1. Click **Present PDF ↗** in the top-right corner (or open `http://localhost:8000/pdf-presenter.html`).
2. Click **Choose a PDF** (or drag and drop any `.pdf` file onto the stage).
   - *Have a PowerPoint (`.pptx`) or Google Slides file?* Export/Save it as a **`.pdf`** first, then open the PDF here.
3. Click **Start camera** and use the exact same hand gestures and keyboard shortcuts.

> Your webcam feed and PDF files stay **100% on your computer**—nothing is uploaded.

---

## Step 7: Present an Animated PowerPoint Deck (Windows)

1. Run AirPoint with **`run.bat`**. This starts the local PowerPoint bridge along with the web server.
2. Open `http://localhost:8000/powerpoint-presenter.html`.
3. If your presentation is already open in desktop PowerPoint, choose **Start slideshow** in AirPoint. Or press `F5` in PowerPoint; AirPoint will detect and attach to the running slideshow. Choose **Open PowerPoint** when you want to pick a different presentation.
4. Start the camera in AirPoint and use the gesture guide:
   - **Open palm / closed fist:** advance or go back through PowerPoint's animation steps and slides.
   - **V sign:** turn the PowerPoint laser on or off.
   - **Index finger:** aim the pointer; AirPoint shows its mapped position on the PowerPoint display. **Pinch thumb and index finger** to click.
   - **Three fingers held for about one second:** toggle the black screen.

Desktop PowerPoint must be installed. Keep AirPoint visible while presenting; a second display works best because the browser may slow down when hidden. Pointer aiming is mapped to the primary display.

Keep the pointing finger inside the camera frame. If tracking pauses, AirPoint holds the last target and shows a status message; bring your hand back into view to resume. Moving the camera farther away or using a wider camera view gives your hand more room.

---

## Step 8: Stop the Server When Finished

1. Click the terminal window where the server is running.
2. Press **`Ctrl + C`** (or simply close the terminal window).

---

## Troubleshooting

- **"This browser cannot access the camera"**: Make sure the address bar says `http://localhost:8000` (not `file:///...`).
- **Camera permission blocked**: Click the lock/camera icon on the left side of the browser address bar, set **Camera** to **Allow**, and refresh the page.
- **Port 8000 is already in use**: Start the server on a different port (e.g. `8080`):
  ```bash
  python -m http.server 8080 --bind 127.0.0.1
  ```
  Then open `http://localhost:8080`.
- **Model failed to load**: Check your internet connection on the first run and click **Start camera** again.
- **Gestures not detected reliably**: Face a light source, keep your hand clearly visible inside the camera preview, and hold the gesture steady for a fraction of a second.
