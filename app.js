import {
  FilesetResolver,
  GestureRecognizer,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs";

const MEDIAPIPE_VERSION = "1.2.3";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
const COMMANDS = {
  Open_Palm: { action: "next", label: "Open palm" },
  Closed_Fist: { action: "previous", label: "Closed fist" },
  Thumb_Up: { action: "focus-on", label: "Thumbs up" },
  Thumb_Down: { action: "focus-off", label: "Thumbs down" },
  Victory: { action: "toggle-laser", label: "V sign" },
};
const STABLE_FRAMES_REQUIRED = 3;
const NEUTRAL_FRAMES_REQUIRED = 2;
const MIN_GESTURE_SCORES = {
  Open_Palm: 0.45,
  Closed_Fist: 0.6,
  Thumb_Up: 0.55,
  Thumb_Down: 0.55,
  Victory: 0.55,
};
const ACTION_COOLDOWN_MS = 950;
const LASER_SMOOTHING = 0.38;

const video = document.querySelector("#webcam");
const canvas = document.querySelector("#cameraCanvas");
const context = canvas.getContext("2d");
const cameraFrame = document.querySelector("#cameraFrame");
const cameraPlaceholder = document.querySelector("#cameraPlaceholder");
const cameraButton = document.querySelector("#cameraButton");
const cameraButtonText = document.querySelector("#cameraButtonText");
const cameraBadge = document.querySelector("#cameraBadge");
const cameraBadgeText = document.querySelector("#cameraBadgeText");
const modelStatus = document.querySelector("#modelStatus");
const modelStatusIcon = document.querySelector("#modelStatusIcon");
const modelStatusText = document.querySelector("#modelStatusText");
const modelStatusTag = document.querySelector("#modelStatusTag");
const recognitionChip = document.querySelector("#recognitionChip");
const recognitionText = document.querySelector("#recognitionText");
const stageState = document.querySelector("#stageState");
const stageStateText = document.querySelector("#stageStateText");
const toast = document.querySelector("#toast");
const slides = [...document.querySelectorAll(".slide")];
const progress = document.querySelector("#slideProgress");
const slideStage = document.querySelector("#slideStage");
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

let recognizer = null;
let recognizerPromise = null;
let cameraStream = null;
let animationFrameId = null;
let currentSlideIndex = 0;
let lastVideoTime = -1;
let lastActionAt = 0;
let candidateGesture = "";
let candidateFrames = 0;
let lastTriggeredGesture = "";
let neutralFrames = 0;
let toastTimeout = null;
let isStarting = false;
let laserEnabled = false;
let laserPos = null;
let focusMode = false;
let controlsPanelOpen = false;

for (let index = 0; index < slides.length; index += 1) {
  const segment = document.createElement("button");
  segment.type = "button";
  segment.className = "progress-segment";
  segment.setAttribute("aria-label", `Go to slide ${index + 1}`);
  segment.title = `Slide ${index + 1}`;
  segment.addEventListener("click", () => updateSlide(index));
  progress.append(segment);
}

const progressSegments = [...progress.children];

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2600);
}

function updateSlide(index, announce = true) {
  currentSlideIndex = Math.max(0, Math.min(slides.length - 1, index));
  slides.forEach((slide, slideIndex) => {
    const isActive = slideIndex === currentSlideIndex;
    slide.hidden = !isActive;
    slide.classList.toggle("active", isActive);
  });

  progressSegments.forEach((segment, segmentIndex) => {
    segment.classList.toggle("active", segmentIndex <= currentSlideIndex);
  });

  const slideNumber = String(currentSlideIndex + 1).padStart(2, "0");
  document.querySelector("#currentSlide").textContent = slideNumber;

  const coverIndex = document.querySelector(".cover-index");
  if (coverIndex) {
    coverIndex.innerHTML = `${slideNumber} <span>/</span> 05`;
  }

  if (announce) {
    stageStateText.textContent = `Slide ${currentSlideIndex + 1} of ${slides.length}`;
  }
}

function moveSlide(direction, source = "button") {
  const nextIndex = Math.max(0, Math.min(slides.length - 1, currentSlideIndex + direction));
  if (nextIndex === currentSlideIndex) {
    if (source === "gesture") {
      showToast(direction > 0 ? "You’re already at the last slide." : "You’re already at the first slide.");
    }
    return false;
  }

  updateSlide(nextIndex);
  if (source === "gesture") {
    showToast(direction > 0 ? "Open palm recognized · next slide" : "Closed fist recognized · previous slide");
  }
  return true;
}

function setLaserEnabled(enabled, source = "button") {
  laserEnabled = enabled;
  laserToggle.setAttribute("aria-pressed", String(enabled));
  laserToggle.classList.toggle("is-active", enabled);
  laserToggleText.textContent = enabled ? "Laser on" : "Laser";
  panelLaserToggle.setAttribute("aria-pressed", String(enabled));
  panelLaserToggle.classList.toggle("is-active", enabled);
  panelLaserText.textContent = enabled ? "Laser On" : "Laser Off";
  focusLaserToggle.setAttribute("aria-pressed", String(enabled));
  focusLaserToggle.setAttribute("aria-label", `Laser pointer ${enabled ? "on" : "off"}`);
  focusLaserToggle.textContent = `Laser ${enabled ? "on" : "off"}`;
  focusLaserToggle.classList.toggle("is-active", enabled);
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
  controlsToggle.setAttribute(
    "aria-label",
    open ? "Close camera and gesture controls" : "Open camera and gesture controls",
  );
}

function syncCameraPreviewRatio() {
  const stage = slideStage.getBoundingClientRect();
  if (stage.width && stage.height) {
    cameraFrame.style.aspectRatio = `${stage.width} / ${stage.height}`;
  }
}

function setFocusMode(enabled, source = "button") {
  if (focusMode === enabled) {
    if (source === "gesture") showToast(enabled ? "Focus view is already on." : "Focus view is already off.");
    return;
  }

  focusMode = enabled;
  if (enabled) setControlsPanelOpen(false);
  document.body.classList.toggle("focus-mode", enabled);
  syncCameraPreviewRatio();
  focusToggle.setAttribute("aria-pressed", String(enabled));
  focusToggle.classList.toggle("is-active", enabled);
  focusToggleText.textContent = enabled ? "Exit focus" : "Focus view";
  focusModeControls.hidden = !enabled;
  stageStateText.textContent = enabled
    ? "Presentation focus view"
    : getCameraStateText();

  if (source === "gesture") {
    showToast(enabled ? "Thumbs up recognized · focus view on" : "Thumbs down recognized · focus view off");
  }
}

function updateLaserPointer(handLandmarks) {
  const indexTip = handLandmarks?.[8];
  if (!laserEnabled || !indexTip) {
    laserPointer.hidden = true;
    laserPos = null;
    return;
  }

  const camera = getCameraFrameMetrics();
  const slide = slideStage.getBoundingClientRect();
  if (!camera || !slide.width || !slide.height) {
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
  laserPointer.style.left = `${laserPos.x * slide.width}px`;
  laserPointer.style.top = `${laserPos.y * slide.height}px`;
  laserPointer.hidden = false;
}

function executeGestureCommand(command) {
  if (command.action === "focus-on") {
    setFocusMode(true, "gesture");
    return;
  }
  if (command.action === "focus-off") {
    setFocusMode(false, "gesture");
    return;
  }
  if (command.action === "toggle-laser") {
    setLaserEnabled(!laserEnabled, "gesture");
    return;
  }

  const destinations = {
    next: currentSlideIndex + 1,
    previous: currentSlideIndex - 1,
  };
  const nextIndex = Math.max(0, Math.min(slides.length - 1, destinations[command.action]));

  if (nextIndex === currentSlideIndex) {
    showToast(`${command.label} · already at boundary`);
    return;
  }

  updateSlide(nextIndex);
  showToast(command.action === "next" ? "Next slide" : "Previous slide");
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
  cameraButton.disabled = isStarting;
  focusCameraToggle.disabled = isStarting;
  cameraButtonText.textContent = label;
  focusCameraToggle.textContent = label;
  cameraButton.classList.toggle("is-stop", isActive);
  focusCameraToggle.classList.toggle("is-stop", isActive);
}

function getCameraStateText() {
  if (!cameraStream) return "Ready to present";
  if (recognizer) return "Gesture control active";
  return recognizerPromise ? "Camera on · loading gesture model" : "Camera on · gesture model unavailable";
}

async function loadRecognizer() {
  if (recognizer) return recognizer;
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      setModelStatus("loading", "Loading pretrained gesture model…", "LOADING");
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        recognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MODEL_URL,
            delegate: "CPU",
          },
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

function resizeCanvas() {
  const bounds = video.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width * window.devicePixelRatio));
  const height = Math.max(1, Math.round(bounds.height * window.devicePixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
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
    pixelScaleX: canvas.width / bounds.width,
    pixelScaleY: canvas.height / bounds.height,
  };
}

function renderLandmarks(landmarks) {
  resizeCanvas();
  context.clearRect(0, 0, canvas.width, canvas.height);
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

  context.lineWidth = Math.max(2, canvas.width / 180);
  context.strokeStyle = "rgba(244, 190, 117, .9)";
  context.fillStyle = "rgba(248, 239, 215, .95)";
  context.shadowColor = "rgba(20, 40, 30, .35)";
  context.shadowBlur = 4;

  for (const hand of landmarks) {
    for (const path of connections) {
      context.beginPath();
      path.forEach((pointIndex, pathIndex) => {
        const point = toCanvasPoint(hand[pointIndex]);
        if (pathIndex === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.stroke();
    }
    for (const point of hand) {
      const position = toCanvasPoint(point);
      context.beginPath();
      context.arc(position.x, position.y, Math.max(2.2, canvas.width / 130), 0, Math.PI * 2);
      context.fill();
    }
  }
  context.shadowBlur = 0;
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
      recognitionText.textContent = command
        ? `${command.label} · hold`
        : displayName;
    }
    return;
  }

  neutralFrames = 0;

  if (candidateGesture === gestureName) {
    candidateFrames += 1;
  } else {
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
  executeGestureCommand(command);
}

function renderLoop() {
  if (!recognizer || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    animationFrameId = window.requestAnimationFrame(renderLoop);
    return;
  }

  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = recognizer.recognizeForVideo(video, performance.now());
    processGesture(results);
  }
  animationFrameId = window.requestAnimationFrame(renderLoop);
}

async function startCamera() {
  if (isStarting || cameraStream) return;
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
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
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
    if (recognizer) {
      setModelStatus("ready", "Model ready · allow camera access to continue", "READY");
    } else {
      setModelStatus("error", "Camera could not start", "ERROR");
    }
    stageState.classList.remove("is-live");
    stageStateText.textContent = "Ready to present";
    isStarting = false;
    updateCameraButtons();
    showToast(error.message || "Could not start the camera. Check browser permissions.", true);
    return;
  }

  cameraFrame.classList.add("is-active");
  cameraPlaceholder.hidden = true;
  cameraBadgeText.textContent = "CAMERA ON";
  stageState.classList.add("is-live");
  stageStateText.textContent = "Camera on · loading gesture model";
  lastVideoTime = -1;
  const activeStream = cameraStream;
  isStarting = false;
  updateCameraButtons();

  try {
    await loadRecognizer();
    if (cameraStream !== activeStream) return;
    stageStateText.textContent = "Gesture control active";
    animationFrameId = window.requestAnimationFrame(renderLoop);
  } catch (error) {
    if (cameraStream !== activeStream) return;
    stageStateText.textContent = "Camera on · gesture model unavailable";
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
  cameraButtonText.textContent = "Start camera";
  cameraButton.classList.remove("is-stop");
  recognitionChip.hidden = true;
  laserPointer.hidden = true;
  stageState.classList.remove("is-live");
  stageStateText.textContent = "Ready to present";
  context.clearRect(0, 0, canvas.width, canvas.height);
  updateCameraButtons();
}

function toggleCamera() {
  if (cameraStream) stopCamera();
  else startCamera();
}

cameraButton.addEventListener("click", toggleCamera);
focusCameraToggle.addEventListener("click", toggleCamera);

laserToggle.addEventListener("click", () => setLaserEnabled(!laserEnabled));
panelLaserToggle.addEventListener("click", () => setLaserEnabled(!laserEnabled));
focusLaserToggle.addEventListener("click", () => setLaserEnabled(!laserEnabled));
focusToggle.addEventListener("click", () => setFocusMode(!focusMode));
controlsToggle.addEventListener("click", () => setControlsPanelOpen(!controlsPanelOpen));
exitFocusModeButton.addEventListener("click", () => setFocusMode(false));
document.querySelector("#previousButton").addEventListener("click", () => moveSlide(-1));
document.querySelector("#nextButton").addEventListener("click", () => moveSlide(1));

window.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key === "ArrowRight" || event.key === "PageDown") {
    event.preventDefault();
    moveSlide(1, "keyboard");
  } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
    event.preventDefault();
    moveSlide(-1, "keyboard");
  } else if (event.key.toLowerCase() === "l") {
    event.preventDefault();
    setLaserEnabled(!laserEnabled);
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    setFocusMode(!focusMode);
  } else if (event.key === "Escape" && controlsPanelOpen) {
    setControlsPanelOpen(false);
  } else if (event.key === "Escape" && focusMode) {
    setFocusMode(false, "keyboard");
  } else if (event.key === "Home") {
    updateSlide(0);
  } else if (event.key === "End") {
    updateSlide(slides.length - 1);
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 760 && controlsPanelOpen) setControlsPanelOpen(false);
  syncCameraPreviewRatio();
  if (cameraStream) resizeCanvas();
});

window.addEventListener("beforeunload", () => {
  if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
  if (recognizer) recognizer.close();
});

updateSlide(0, false);
syncCameraPreviewRatio();
