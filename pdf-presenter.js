import {
  FilesetResolver,
  GestureRecognizer,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs";

const MEDIAPIPE_VERSION = "1.2.3";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
const PDFJS_VERSION = "4.10.38";
const PDFJS_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;
const STABLE_FRAMES_REQUIRED = 3;
const NEUTRAL_FRAMES_REQUIRED = 2;
const ACTION_COOLDOWN_MS = 950;
const LASER_SMOOTHING = 0.38;
const MIN_GESTURE_SCORES = {
  Open_Palm: 0.45,
  Closed_Fist: 0.6,
  Thumb_Up: 0.55,
  Thumb_Down: 0.55,
  Victory: 0.55,
};
const COMMANDS = {
  Open_Palm: { action: "next", label: "Open palm" },
  Closed_Fist: { action: "previous", label: "Closed fist" },
  Thumb_Up: { action: "focus-on", label: "Thumbs up" },
  Thumb_Down: { action: "focus-off", label: "Thumbs down" },
  Victory: { action: "toggle-laser", label: "V sign" },
};

const pdfFileInput = document.querySelector("#pdfFileInput");
const choosePdfButton = document.querySelector("#choosePdfButton");
const changePdfButton = document.querySelector("#changePdfButton");
const pdfTitle = document.querySelector("#pdfTitle");
const pdfMessage = document.querySelector("#pdfMessage");
const pdfEmptyState = document.querySelector("#pdfEmptyState");
const pdfStageViewport = document.querySelector("#pdfStageViewport");
const pdfStage = document.querySelector("#pdfStage");
const pdfCanvas = document.querySelector("#pdfCanvas");
const pdfPageCount = document.querySelector("#pdfPageCount");
const previousPageButton = document.querySelector("#previousPage");
const nextPageButton = document.querySelector("#nextPage");
const video = document.querySelector("#webcam");
const cameraCanvas = document.querySelector("#cameraCanvas");
const cameraContext = cameraCanvas.getContext("2d");
const cameraFrame = document.querySelector("#cameraFrame");
const cameraPlaceholder = document.querySelector("#cameraPlaceholder");
const cameraBadge = document.querySelector("#cameraBadge");
const cameraBadgeText = document.querySelector("#cameraBadgeText");
const cameraButton = document.querySelector("#cameraButton");
const cameraButtonText = document.querySelector("#cameraButtonText");
const modelStatus = document.querySelector("#modelStatus");
const modelStatusIcon = document.querySelector("#modelStatusIcon");
const modelStatusText = document.querySelector("#modelStatusText");
const modelStatusTag = document.querySelector("#modelStatusTag");
const recognitionChip = document.querySelector("#recognitionChip");
const recognitionText = document.querySelector("#recognitionText");
const laserPointer = document.querySelector("#laserPointer");
const laserToggle = document.querySelector("#laserToggle");
const laserToggleText = document.querySelector("#laserToggleText");
const panelLaserToggle = document.querySelector("#panelLaserToggle");
const panelLaserText = document.querySelector("#panelLaserText");
const focusToggle = document.querySelector("#focusToggle");
const focusToggleText = document.querySelector("#focusToggleText");
const focusModeControls = document.querySelector("#focusModeControls");
const focusCameraToggle = document.querySelector("#focusCameraToggle");
const focusLaserToggle = document.querySelector("#focusLaserToggle");
const exitFocusModeButton = document.querySelector("#exitFocusMode");
const controlsToggle = document.querySelector("#controlsToggle");
const controlPanel = document.querySelector("#controlPanel");
const toast = document.querySelector("#toast");

let pdfjsPromise = null;
let pdfDocument = null;
let currentPageNumber = 1;
let currentFileName = "";
let renderTask = null;
let renderVersion = 0;
let resizeFrame = null;
let recognizer = null;
let recognizerPromise = null;
let cameraStream = null;
let animationFrameId = null;
let isStarting = false;
let isLoadingPdf = false;
let laserEnabled = false;
let laserPos = null;
let focusMode = false;
let controlsPanelOpen = false;
let lastVideoTime = -1;
let candidateGesture = "";
let candidateFrames = 0;
let lastTriggeredGesture = "";
let neutralFrames = 0;
let lastActionAt = 0;
let toastTimeout = null;

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function setPdfMessage(message, isError = false) {
  pdfMessage.textContent = message;
  pdfMessage.classList.toggle("is-error", isError);
}

function setModelStatus(state, message, tag) {
  modelStatus.classList.remove("is-ready", "is-loading", "is-error");
  if (state) modelStatus.classList.add(`is-${state}`);
  modelStatusIcon.textContent = state === "ready" ? "✓" : state === "loading" ? "◌" : state === "error" ? "!" : "○";
  modelStatusText.textContent = message;
  modelStatusTag.textContent = tag;
}

function updateCameraButtons() {
  const isActive = Boolean(cameraStream);
  const label = isStarting ? "Starting camera…" : isActive ? "Stop camera" : "Start camera";
  const disabled = !pdfDocument || isLoadingPdf || isStarting;
  cameraButton.disabled = disabled;
  focusCameraToggle.disabled = disabled;
  cameraButtonText.textContent = label;
  focusCameraToggle.textContent = label;
  cameraButton.classList.toggle("is-stop", isActive);
  focusCameraToggle.classList.toggle("is-stop", isActive);
}

function updateLaserButtons() {
  const disabled = !pdfDocument || isLoadingPdf;
  laserToggle.disabled = disabled;
  panelLaserToggle.disabled = disabled;
  focusLaserToggle.disabled = disabled;
  laserToggle.setAttribute("aria-pressed", String(laserEnabled));
  laserToggle.classList.toggle("is-active", laserEnabled);
  laserToggleText.textContent = laserEnabled ? "Laser on" : "Laser";
  panelLaserToggle.setAttribute("aria-pressed", String(laserEnabled));
  panelLaserToggle.classList.toggle("is-active", laserEnabled);
  panelLaserText.textContent = laserEnabled ? "Laser On" : "Laser Off";
  focusLaserToggle.setAttribute("aria-pressed", String(laserEnabled));
  focusLaserToggle.setAttribute("aria-label", `Laser pointer ${laserEnabled ? "on" : "off"}`);
  focusLaserToggle.classList.toggle("is-active", laserEnabled);
  focusLaserToggle.textContent = `Laser ${laserEnabled ? "on" : "off"}`;
}

function updatePageNavigation() {
  const pageCount = pdfDocument?.numPages ?? 0;
  pdfPageCount.textContent = pageCount ? `Page ${currentPageNumber} of ${pageCount}` : "Page 0 of 0";
  previousPageButton.disabled = !pageCount || currentPageNumber <= 1 || isLoadingPdf;
  nextPageButton.disabled = !pageCount || currentPageNumber >= pageCount || isLoadingPdf;
  focusToggle.disabled = !pageCount || isLoadingPdf;
  changePdfButton.textContent = pageCount ? "Change PDF" : "Choose PDF";
  updateCameraButtons();
  updateLaserButtons();
}

function updateControlsAvailability() {
  const disabled = !pdfDocument || isLoadingPdf;
  cameraButton.disabled = disabled || isStarting;
  focusCameraToggle.disabled = disabled || isStarting;
  laserToggle.disabled = disabled;
  panelLaserToggle.disabled = disabled;
  focusLaserToggle.disabled = disabled;
  focusToggle.disabled = disabled;
  choosePdfButton.disabled = isLoadingPdf;
  changePdfButton.disabled = isLoadingPdf;
  previousPageButton.disabled = disabled || currentPageNumber <= 1;
  nextPageButton.disabled = disabled || currentPageNumber >= (pdfDocument?.numPages ?? 0);
}

function setLaserEnabled(enabled, source = "button") {
  laserEnabled = enabled;
  updateLaserButtons();
  if (!enabled) {
    laserPointer.hidden = true;
    laserPos = null;
  }
  if (source === "gesture") {
    showToast(enabled ? "Laser on · point with index finger" : "Laser off");
  } else if (enabled && !cameraStream) {
    showToast("Start the camera to use the laser pointer.");
  }
}

function setControlsPanelOpen(open) {
  controlsPanelOpen = open;
  controlPanel.classList.toggle("is-open", open);
  controlsToggle.setAttribute("aria-expanded", String(open));
}

function setFocusMode(enabled, source = "button") {
  if (!pdfDocument && enabled) return;
  if (focusMode === enabled) return;

  focusMode = enabled;
  controlsPanelOpen = false;
  controlPanel.classList.remove("is-open");
  controlsToggle.setAttribute("aria-expanded", "false");
  document.body.classList.toggle("pdf-focus-mode", enabled);
  focusToggle.setAttribute("aria-pressed", String(enabled));
  focusToggle.classList.toggle("is-active", enabled);
  focusToggleText.textContent = enabled ? "Exit focus" : "Focus view";
  focusModeControls.hidden = !enabled;
  window.requestAnimationFrame(() => {
    if (pdfDocument) renderCurrentPage().catch((error) => showToast(error.message, true));
  });

  if (source === "gesture") {
    showToast(enabled ? "Thumbs up recognized · focus view on" : "Thumbs down recognized · focus view off");
  }
}

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS_URL).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return pdfjs;
    });
  }

  try {
    return await pdfjsPromise;
  } catch (error) {
    pdfjsPromise = null;
    throw new Error(`Could not load the PDF reader. Check your internet connection and retry. ${error.message}`);
  }
}

function syncCameraPreviewRatio(ratio) {
  const stage = pdfStage.getBoundingClientRect();
  const stageRatio = ratio || (stage.width && stage.height ? stage.width / stage.height : 16 / 9);
  cameraFrame.style.aspectRatio = `${stageRatio}`;

  const panelWidth = Math.max(1, controlPanel.clientWidth - 30);
  const maxWidth = focusMode ? Math.min(420, window.innerWidth * 0.31) : panelWidth;
  const maxHeight = focusMode ? Math.min(260, window.innerHeight * 0.36) : 220;
  cameraFrame.style.width = `${Math.max(1, Math.min(maxWidth, maxHeight * stageRatio))}px`;
}

async function renderCurrentPage() {
  if (!pdfDocument) return;

  const version = ++renderVersion;
  if (renderTask) renderTask.cancel();

  const documentForRender = pdfDocument;
  const pageNumber = currentPageNumber;
  const page = await documentForRender.getPage(pageNumber);
  if (version !== renderVersion || documentForRender !== pdfDocument) return;

  const baseViewport = page.getViewport({ scale: 1 });
  const available = pdfStageViewport.getBoundingClientRect();
  const availableWidth = Math.max(1, available.width - (focusMode ? 24 : 20));
  const availableHeight = Math.max(1, available.height - (focusMode ? 24 : 20));
  const scale = Math.min(availableWidth / baseViewport.width, availableHeight / baseViewport.height);
  const viewport = page.getViewport({ scale });
  const ratio = viewport.width / viewport.height;

  pdfStage.hidden = false;
  pdfStage.style.width = `${viewport.width}px`;
  pdfStage.style.height = `${viewport.height}px`;
  syncCameraPreviewRatio(ratio);

  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  pdfCanvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
  pdfCanvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
  pdfCanvas.style.width = `${viewport.width}px`;
  pdfCanvas.style.height = `${viewport.height}px`;
  const context = pdfCanvas.getContext("2d", { alpha: false });
  const task = page.render({
    canvasContext: context,
    viewport,
    transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0],
  });
  renderTask = task;

  try {
    await task.promise;
  } catch (error) {
    if (error.name === "RenderingCancelledException") return;
    throw error;
  } finally {
    if (renderTask === task) renderTask = null;
  }

  if (version !== renderVersion || documentForRender !== pdfDocument) return;
  updatePageNavigation();
  setPdfMessage(`${currentFileName} · page ${currentPageNumber} of ${pdfDocument.numPages}`);
}

async function importPdf(file) {
  if (!file) return;
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    setPdfMessage("Choose a PDF file to present.", true);
    showToast("Only PDF files are supported.", true);
    pdfFileInput.value = "";
    return;
  }

  isLoadingPdf = true;
  setPdfMessage(`Reading ${file.name} locally…`);
  updateControlsAvailability();
  let candidateDocument = null;
  const previousDocument = pdfDocument;
  const previousPageNumber = currentPageNumber;
  const previousFileName = currentFileName;

  try {
    const pdfjs = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjs.getDocument({ data, isEvalSupported: false });
    candidateDocument = await loadingTask.promise;
    if (!candidateDocument.numPages) throw new Error("This PDF has no pages.");

    pdfDocument = candidateDocument;
    currentPageNumber = 1;
    currentFileName = file.name;
    pdfTitle.textContent = file.name;
    pdfEmptyState.hidden = true;
    pdfStage.hidden = false;
    await renderCurrentPage();
    if (previousDocument && previousDocument !== candidateDocument) await previousDocument.destroy();
    setPdfMessage(`${file.name} · page 1 of ${candidateDocument.numPages}`);
  } catch (error) {
    if (candidateDocument && candidateDocument !== previousDocument) {
      pdfDocument = previousDocument;
      currentPageNumber = previousPageNumber;
      currentFileName = previousFileName;
      await candidateDocument.destroy();
    }

    if (previousDocument) {
      pdfTitle.textContent = previousFileName;
      pdfEmptyState.hidden = true;
      pdfStage.hidden = false;
      await renderCurrentPage().catch(() => {});
      setPdfMessage(`Could not replace the PDF: ${error.message}`, true);
    } else {
      pdfTitle.textContent = "Present a PDF";
      pdfEmptyState.hidden = false;
      pdfStage.hidden = true;
      setPdfMessage(`Could not open this PDF: ${error.message}`, true);
    }
    showToast(error.message || "Could not open this PDF.", true);
  } finally {
    isLoadingPdf = false;
    pdfFileInput.value = "";
    updateControlsAvailability();
  }
}

function changePage(nextPageNumber, source = "button") {
  if (!pdfDocument || isLoadingPdf) return;
  const pageCount = pdfDocument.numPages;
  const target = Math.max(1, Math.min(pageCount, nextPageNumber));
  if (target === currentPageNumber) {
    if (source === "gesture") showToast(target === 1 ? "Already at the first page." : "Already at the last page.");
    return;
  }

  const isForward = target > currentPageNumber;
  currentPageNumber = target;
  updatePageNavigation();
  renderCurrentPage().catch((error) => showToast(`Could not render page ${target}: ${error.message}`, true));
  if (source === "gesture") showToast(isForward ? "Next page" : "Previous page");
}

async function loadRecognizer() {
  if (recognizer) return recognizer;
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      setModelStatus("loading", "Loading pretrained gesture model…", "LOADING");
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        recognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        setModelStatus("ready", "Pretrained gesture model is ready", "READY");
        return recognizer;
      } catch (error) {
        setModelStatus("error", "Could not load the model", "ERROR");
        throw new Error(`Could not load MediaPipe model or WASM files. Check your internet connection and retry. ${error.message}`);
      }
    })();
  }

  const pendingRecognizer = recognizerPromise;
  try {
    return await pendingRecognizer;
  } finally {
    if (recognizerPromise === pendingRecognizer) recognizerPromise = null;
  }
}

function resizeCameraCanvas() {
  const bounds = video.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(bounds.width * ratio));
  const height = Math.max(1, Math.round(bounds.height * ratio));
  if (cameraCanvas.width !== width || cameraCanvas.height !== height) {
    cameraCanvas.width = width;
    cameraCanvas.height = height;
  }
}

function getCameraFrameMetrics() {
  const bounds = cameraFrame.getBoundingClientRect();
  if (!video.videoWidth || !video.videoHeight || !bounds.width || !bounds.height) return null;

  const scale = Math.max(bounds.width / video.videoWidth, bounds.height / video.videoHeight);
  const renderedWidth = video.videoWidth * scale;
  const renderedHeight = video.videoHeight * scale;
  return {
    width: bounds.width,
    height: bounds.height,
    renderedWidth,
    renderedHeight,
    offsetX: (renderedWidth - bounds.width) / 2,
    offsetY: (renderedHeight - bounds.height) / 2,
    pixelScaleX: cameraCanvas.width / bounds.width,
    pixelScaleY: cameraCanvas.height / bounds.height,
  };
}

function updateLaserPointer(handLandmarks) {
  const indexTip = handLandmarks?.[8];
  if (!laserEnabled || !indexTip) {
    laserPointer.hidden = true;
    laserPos = null;
    return;
  }

  const camera = getCameraFrameMetrics();
  const stage = pdfStage.getBoundingClientRect();
  if (!camera || !stage.width || !stage.height) {
    laserPointer.hidden = true;
    laserPos = null;
    return;
  }

  const cameraX = (indexTip.x * camera.renderedWidth - camera.offsetX) / camera.width;
  const cameraY = (indexTip.y * camera.renderedHeight - camera.offsetY) / camera.height;
  const targetX = Math.max(0, Math.min(1, 1 - cameraX));
  const targetY = Math.max(0, Math.min(1, cameraY));
  if (!laserPos) {
    laserPos = { x: targetX, y: targetY };
  } else {
    laserPos.x += (targetX - laserPos.x) * LASER_SMOOTHING;
    laserPos.y += (targetY - laserPos.y) * LASER_SMOOTHING;
  }
  laserPointer.style.left = `${laserPos.x * stage.width}px`;
  laserPointer.style.top = `${laserPos.y * stage.height}px`;
  laserPointer.hidden = false;
}

function renderLandmarks(landmarks) {
  resizeCameraCanvas();
  cameraContext.clearRect(0, 0, cameraCanvas.width, cameraCanvas.height);
  if (!landmarks?.length) return;

  const metrics = getCameraFrameMetrics();
  if (!metrics) return;
  const toCanvasPoint = (point) => ({
    x: (point.x * metrics.renderedWidth - metrics.offsetX) * metrics.pixelScaleX,
    y: (point.y * metrics.renderedHeight - metrics.offsetY) * metrics.pixelScaleY,
  });
  const connections = [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [5, 9, 10, 11, 12],
    [9, 13, 14, 15, 16],
    [13, 17, 18, 19, 20],
    [0, 17],
    [5, 9, 13, 17],
  ];

  cameraContext.lineWidth = Math.max(2, cameraCanvas.width / 180);
  cameraContext.strokeStyle = "rgba(244, 190, 117, .9)";
  cameraContext.fillStyle = "rgba(248, 239, 215, .95)";
  cameraContext.shadowColor = "rgba(20, 40, 30, .35)";
  cameraContext.shadowBlur = 4;
  for (const hand of landmarks) {
    for (const path of connections) {
      cameraContext.beginPath();
      path.forEach((pointIndex, pathIndex) => {
        const point = toCanvasPoint(hand[pointIndex]);
        if (pathIndex === 0) cameraContext.moveTo(point.x, point.y);
        else cameraContext.lineTo(point.x, point.y);
      });
      cameraContext.stroke();
    }
    for (const point of hand) {
      const position = toCanvasPoint(point);
      cameraContext.beginPath();
      cameraContext.arc(position.x, position.y, Math.max(2.2, cameraCanvas.width / 130), 0, Math.PI * 2);
      cameraContext.fill();
    }
  }
  cameraContext.shadowBlur = 0;
}

function moveWithGesture(action) {
  if (action === "focus-on") {
    setFocusMode(true, "gesture");
    return;
  }
  if (action === "focus-off") {
    setFocusMode(false, "gesture");
    return;
  }
  if (action === "toggle-laser") {
    setLaserEnabled(!laserEnabled, "gesture");
    return;
  }
  if (action === "next") changePage(currentPageNumber + 1, "gesture");
  else if (action === "previous") changePage(currentPageNumber - 1, "gesture");
}

function processGesture(results) {
  renderLandmarks(results.landmarks);
  updateLaserPointer(results.landmarks?.[0]);
  const category = results.gestures?.[0]?.[0];
  const gestureName = category?.categoryName ?? "";
  const score = category?.score ?? 0;
  const command = COMMANDS[gestureName];
  const isCommand = command && score >= MIN_GESTURE_SCORES[gestureName];

  if (!results.landmarks?.length) {
    candidateGesture = "";
    candidateFrames = 0;
    neutralFrames += 1;
    recognitionChip.hidden = true;
    if (neutralFrames >= NEUTRAL_FRAMES_REQUIRED) {
      lastTriggeredGesture = "";
      recognitionText.textContent = "Looking for a hand";
    }
    return;
  }

  recognitionChip.hidden = false;
  if (!isCommand) {
    candidateGesture = "";
    candidateFrames = 0;
    neutralFrames += 1;
    if (neutralFrames >= NEUTRAL_FRAMES_REQUIRED) lastTriggeredGesture = "";
    if (gestureName === "Pointing_Up") {
      recognitionText.textContent = laserEnabled ? "Laser aiming" : "Pointing · enable laser";
    } else {
      const displayName = gestureName && gestureName !== "None"
        ? gestureName.replaceAll("_", " ")
        : "Hand detected";
      recognitionText.textContent = command ? `${command.label} · hold` : displayName;
    }
    return;
  }

  neutralFrames = 0;
  if (candidateGesture === gestureName) candidateFrames += 1;
  else {
    candidateGesture = gestureName;
    candidateFrames = 1;
  }

  const progressRatio = Math.min(candidateFrames, STABLE_FRAMES_REQUIRED);
  recognitionText.textContent = lastTriggeredGesture === gestureName
    ? `${command.label} · ✓`
    : `${command.label} · ${progressRatio}/${STABLE_FRAMES_REQUIRED}`;

  if (candidateFrames < STABLE_FRAMES_REQUIRED || lastTriggeredGesture === gestureName) return;

  const now = performance.now();
  lastTriggeredGesture = gestureName;
  if (now - lastActionAt < ACTION_COOLDOWN_MS) return;
  lastActionAt = now;
  moveWithGesture(command.action);
}

function renderLoop() {
  if (!recognizer || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    animationFrameId = window.requestAnimationFrame(renderLoop);
    return;
  }
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    processGesture(recognizer.recognizeForVideo(video, performance.now()));
  }
  animationFrameId = window.requestAnimationFrame(renderLoop);
}

async function startCamera() {
  if (isStarting || cameraStream || !pdfDocument || isLoadingPdf) return;
  isStarting = true;
  updateCameraButtons();
  cameraBadgeText.textContent = "STARTING";
  cameraBadge.classList.add("is-live");

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser cannot access the camera. Open the app at http://localhost:8000 in a recent browser.");
    }
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
    video.srcObject = cameraStream;
    await video.play();
  } catch (error) {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    video.srcObject = null;
    cameraFrame.classList.remove("is-active");
    cameraPlaceholder.hidden = false;
    cameraBadge.classList.remove("is-live");
    cameraBadgeText.textContent = "WAITING FOR CAMERA";
    setModelStatus(recognizer ? "ready" : "error", recognizer ? "Model ready · allow camera access to continue" : "Camera could not start", recognizer ? "READY" : "ERROR");
    isStarting = false;
    updateCameraButtons();
    showToast(error.message || "Could not start the camera. Check browser permissions.", true);
    return;
  }

  cameraFrame.classList.add("is-active");
  cameraPlaceholder.hidden = true;
  cameraBadgeText.textContent = "CAMERA ON";
  lastVideoTime = -1;
  const activeStream = cameraStream;
  isStarting = false;
  updateCameraButtons();

  try {
    await loadRecognizer();
    if (cameraStream !== activeStream) return;
    animationFrameId = window.requestAnimationFrame(renderLoop);
  } catch (error) {
    if (cameraStream !== activeStream) return;
    showToast(error.message || "Camera is on, but the gesture model could not load.", true);
  } finally {
    updateCameraButtons();
  }
}

function stopCamera() {
  if (animationFrameId !== null) {
    window.cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  video.pause();
  video.srcObject = null;
  cameraFrame.classList.remove("is-active");
  cameraPlaceholder.hidden = false;
  cameraBadge.classList.remove("is-live");
  cameraBadgeText.textContent = "WAITING FOR CAMERA";
  recognitionChip.hidden = true;
  laserPointer.hidden = true;
  cameraContext.clearRect(0, 0, cameraCanvas.width, cameraCanvas.height);
  updateCameraButtons();
}

function toggleCamera() {
  if (cameraStream) stopCamera();
  else startCamera();
}

function toggleLaser() {
  if (pdfDocument && !isLoadingPdf) setLaserEnabled(!laserEnabled);
}

function toggleFocus() {
  if (pdfDocument && !isLoadingPdf) setFocusMode(!focusMode);
}

choosePdfButton.addEventListener("click", () => pdfFileInput.click());
changePdfButton.addEventListener("click", () => pdfFileInput.click());
pdfFileInput.addEventListener("change", () => importPdf(pdfFileInput.files?.[0]));
previousPageButton.addEventListener("click", () => changePage(currentPageNumber - 1));
nextPageButton.addEventListener("click", () => changePage(currentPageNumber + 1));
cameraButton.addEventListener("click", toggleCamera);
focusCameraToggle.addEventListener("click", toggleCamera);
laserToggle.addEventListener("click", toggleLaser);
panelLaserToggle.addEventListener("click", toggleLaser);
focusLaserToggle.addEventListener("click", toggleLaser);
focusToggle.addEventListener("click", toggleFocus);
exitFocusModeButton.addEventListener("click", () => setFocusMode(false));
controlsToggle.addEventListener("click", () => setControlsPanelOpen(!controlsPanelOpen));

pdfEmptyState.addEventListener("dragover", (event) => {
  event.preventDefault();
  pdfEmptyState.classList.add("is-dragging");
});
pdfEmptyState.addEventListener("dragleave", (event) => {
  if (!pdfEmptyState.contains(event.relatedTarget)) pdfEmptyState.classList.remove("is-dragging");
});
pdfEmptyState.addEventListener("drop", (event) => {
  event.preventDefault();
  pdfEmptyState.classList.remove("is-dragging");
  importPdf(event.dataTransfer.files?.[0]);
});

window.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key === "Escape" && controlsPanelOpen) {
    setControlsPanelOpen(false);
    return;
  }
  if (event.key === "Escape" && focusMode) {
    setFocusMode(false, "keyboard");
    return;
  }
  if (!pdfDocument || isLoadingPdf) return;
  if (event.key === "ArrowRight" || event.key === "PageDown") {
    event.preventDefault();
    changePage(currentPageNumber + 1, "keyboard");
  } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
    event.preventDefault();
    changePage(currentPageNumber - 1, "keyboard");
  } else if (event.key === "Home") {
    event.preventDefault();
    changePage(1, "keyboard");
  } else if (event.key === "End") {
    event.preventDefault();
    changePage(pdfDocument.numPages, "keyboard");
  } else if (event.key.toLowerCase() === "l") {
    event.preventDefault();
    toggleLaser();
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    toggleFocus();
  }
});

window.addEventListener("resize", () => {
  if (resizeFrame !== null) window.cancelAnimationFrame(resizeFrame);
  resizeFrame = window.requestAnimationFrame(() => {
    resizeFrame = null;
    if (pdfDocument) renderCurrentPage().catch((error) => showToast(error.message, true));
  });
});

window.addEventListener("beforeunload", () => {
  stopCamera();
  if (pdfDocument) pdfDocument.destroy();
});

pdfEmptyState.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    pdfFileInput.click();
  }
});
pdfEmptyState.tabIndex = 0;
updateControlsAvailability();
