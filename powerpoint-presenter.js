import {
  FilesetResolver,
  GestureRecognizer,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs";

const MEDIAPIPE_VERSION = "1.2.3";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
const BRIDGE_URL = "http://127.0.0.1:8765";
const STABLE_FRAMES_REQUIRED = 3;
const NEUTRAL_FRAMES_REQUIRED = 2;
const ACTION_COOLDOWN_MS = 950;
const BLACKOUT_HOLD_MS = 900;
const POINTER_UPDATE_MS = 50;
const POINTER_SMOOTHING = 0.32;
const MIN_GESTURE_SCORES = { Open_Palm: 0.45, Closed_Fist: 0.6, Victory: 0.55 };
const COMMANDS = {
  Open_Palm: { action: "next", label: "Open palm" },
  Closed_Fist: { action: "previous", label: "Closed fist" },
  Victory: { action: "toggle-pointer", label: "V sign" },
};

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
const pointerButton = document.querySelector("#pointerButton");
const pointerButtonText = document.querySelector("#pointerButtonText");
const openPowerPointButton = document.querySelector("#openPowerPointButton");
const previousButton = document.querySelector("#previousButton");
const nextButton = document.querySelector("#nextButton");
const blackoutButton = document.querySelector("#blackoutButton");
const pptMessage = document.querySelector("#pptMessage");
const pptStateTitle = document.querySelector("#pptStateTitle");
const pptStateDescription = document.querySelector("#pptStateDescription");
const pptConnectionTag = document.querySelector("#pptConnectionTag");
const pptStatusMeta = document.querySelector("#pptStatusMeta");
const pptStateCard = document.querySelector("#pptStateCard");
const pptTargetPreview = document.querySelector("#pptTargetPreview");
const pointerTargetStatus = document.querySelector("#pointerTargetStatus");
const pointerTargetDot = document.querySelector("#pointerTargetDot");
const pointerTargetCoordinates = document.querySelector("#pointerTargetCoordinates");
const slideProgress = document.querySelector("#slideProgress");
const pptBlackState = document.querySelector("#pptBlackState");
const toast = document.querySelector("#toast");

let recognizer = null;
let recognizerPromise = null;
let cameraStream = null;
let animationFrameId = null;
let isStarting = false;
let lastVideoTime = -1;
let candidateGesture = "";
let candidateFrames = 0;
let lastTriggeredGesture = "";
let neutralFrames = 0;
let lastActionAt = 0;
let lastPointerAt = 0;
let pointerRequestPending = false;
let pointerEnabled = false;
let pointerPosition = null;
let pinchFrames = 0;
let pinchArmed = true;
let lastPinchAt = 0;
let threeFingerStartedAt = 0;
let threeFingerTriggered = false;
let bridgeConnected = false;
let bridgeIsAvailable = false;
let hasOpenPresentation = false;
let isOpeningPowerPoint = false;
let toastTimeout = null;

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 3000);
}

function setModelStatus(state, message, tag) {
  modelStatus.classList.remove("is-ready", "is-loading", "is-error");
  if (state) modelStatus.classList.add(`is-${state}`);
  modelStatusIcon.textContent = state === "ready" ? "✓" : state === "loading" ? "◌" : state === "error" ? "!" : "○";
  modelStatusText.textContent = message;
  modelStatusTag.textContent = tag;
}

function setMessage(message, isError = false) {
  pptMessage.textContent = message;
  pptMessage.classList.toggle("is-error", isError);
}

function updatePointerPreview(status) {
  const isActive = bridgeConnected && pointerEnabled;
  pptTargetPreview.hidden = !isActive;
  pptStateCard.hidden = isActive;
  if (!isActive) return;

  if (status) pointerTargetStatus.textContent = status;
  if (!pointerPosition) {
    pointerTargetDot.hidden = true;
    pointerTargetCoordinates.textContent = "Aim point will appear here";
    return;
  }

  pointerTargetDot.hidden = false;
  pointerTargetDot.style.left = `${pointerPosition.x * 100}%`;
  pointerTargetDot.style.top = `${pointerPosition.y * 100}%`;
  pointerTargetCoordinates.textContent = `X ${Math.round(pointerPosition.x * 100)}% · Y ${Math.round(pointerPosition.y * 100)}%`;
}

function updateButtons() {
  const disabled = !bridgeConnected || isOpeningPowerPoint;
  previousButton.disabled = disabled;
  nextButton.disabled = disabled;
  blackoutButton.disabled = disabled;
  openPowerPointButton.disabled = isOpeningPowerPoint;
  openPowerPointButton.textContent = isOpeningPowerPoint
    ? hasOpenPresentation && !bridgeConnected ? "Starting slideshow…" : "Opening PowerPoint…"
    : bridgeConnected
      ? "Change presentation"
      : hasOpenPresentation
        ? "Start slideshow"
        : "Open PowerPoint";
  pointerButton.setAttribute("aria-pressed", String(pointerEnabled));
  pointerButton.classList.toggle("is-active", pointerEnabled);
  pointerButtonText.textContent = pointerEnabled ? "Laser On" : "Laser Off";
  pointerButton.disabled = !bridgeConnected;
}

async function bridgeRequest(path) {
  const response = await fetch(`${BRIDGE_URL}${path}`, {
    method: "GET",
    mode: "cors",
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || `PowerPoint bridge returned ${response.status}.`);
  return result;
}

function setBridgeUnavailable() {
  bridgeIsAvailable = false;
  bridgeConnected = false;
  hasOpenPresentation = false;
  pointerEnabled = false;
  pptConnectionTag.textContent = "BRIDGE NOT RUNNING";
  pptStateTitle.textContent = "Start AirPoint from run.bat.";
  pptStateDescription.textContent = "On Windows, run the local launcher again so AirPoint can connect to desktop PowerPoint.";
  pptStatusMeta.textContent = "PowerPoint bridge unavailable";
  slideProgress.textContent = "No slideshow connected";
  pptBlackState.hidden = true;
  updatePointerPreview();
  setMessage("PowerPoint control is available on Windows with desktop PowerPoint.", true);
  updateButtons();
}

function updateBridgeStatus(status) {
  bridgeIsAvailable = Boolean(status.available);
  bridgeConnected = Boolean(status.connected);
  hasOpenPresentation = Boolean(status.hasPresentation || status.connected);
  if (!bridgeIsAvailable) {
    setBridgeUnavailable();
    return;
  }

  if (bridgeConnected) {
    pointerEnabled = Boolean(status.laserEnabled);
    const filename = status.fileName || "PowerPoint presentation";
    pptConnectionTag.textContent = "POWERPOINT CONNECTED";
    pptStateTitle.textContent = "Slideshow is running.";
    pptStateDescription.textContent = `${filename} is being displayed by desktop PowerPoint. Use gestures or the buttons below to control it.`;
    pptStatusMeta.textContent = status.clickStateAvailable === false
      ? "PowerPoint build status unavailable"
      : status.clickCount > 0
        ? "On-click builds available"
        : "No on-click builds reported for this slide";
    const slide = status.slideNumber || 0;
    const total = status.slideCount || 0;
    const step = status.clickStateAvailable === false
      ? " · build status unavailable"
      : status.clickCount > 0
        ? ` · build ${status.clickIndex || 0}/${status.clickCount}`
        : " · no on-click builds";
    slideProgress.textContent = `Slide ${slide} of ${total}${step}`;
    pptBlackState.hidden = !status.blackScreen;
    blackoutButton.textContent = status.blackScreen ? "Restore slide" : "Black screen";
    setMessage("PowerPoint slideshow connected · gestures control the native presentation.");
  } else {
    pointerEnabled = false;
    pptConnectionTag.textContent = hasOpenPresentation ? "POWERPOINT READY" : "LOCAL DESKTOP CONNECTION";
    pptStateTitle.textContent = hasOpenPresentation ? "Presentation is open in PowerPoint." : "Connect your slideshow.";
    pptStateDescription.textContent = hasOpenPresentation
      ? `${status.fileName || "Your presentation"} is open. Click Start slideshow here, or press F5 in PowerPoint; AirPoint will attach when the slideshow starts.`
      : "Choose a local PowerPoint file. Desktop PowerPoint will open it and play its original animations.";
    pptStatusMeta.textContent = hasOpenPresentation ? "Ready to start slideshow" : "Waiting for PowerPoint";
    slideProgress.textContent = "No slideshow connected";
    pptBlackState.hidden = true;
    setMessage(hasOpenPresentation
      ? "PowerPoint is open. Start the slideshow from AirPoint or press F5 in PowerPoint."
      : "Open a local presentation in desktop PowerPoint to connect AirPoint.");
    blackoutButton.textContent = "Black screen";
  }
  updatePointerPreview();
  updateButtons();
}

async function refreshBridgeStatus() {
  if (isOpeningPowerPoint) return;
  try {
    const status = await bridgeRequest("/api/status");
    updateBridgeStatus(status);
  } catch {
    setBridgeUnavailable();
  }
}

async function openPowerPoint() {
  if (isOpeningPowerPoint) return;
  isOpeningPowerPoint = true;
  updateButtons();
  const endpoint = hasOpenPresentation && !bridgeConnected ? "/api/connect" : "/api/open";
  setMessage(endpoint === "/api/connect"
    ? "Starting the presentation that is already open in PowerPoint…"
    : "Choose a local deck in the file picker. If it is behind another window, use Alt+Tab.");
  try {
    const result = await bridgeRequest(endpoint);
    if (result.cancelled) {
      setMessage("No presentation selected.");
      return;
    }
    if (result.status) updateBridgeStatus(result.status);
    showToast(endpoint === "/api/connect" ? "PowerPoint slideshow started." : "PowerPoint slideshow opened.");
  } catch (error) {
    showToast(error.message, true);
    setMessage(error.message, true);
  } finally {
    isOpeningPowerPoint = false;
    updateButtons();
    refreshBridgeStatus();
  }
}

async function sendAction(path, successMessage) {
  try {
    const result = await bridgeRequest(path);
    if (result.status) updateBridgeStatus(result.status);
    if (successMessage) showToast(successMessage);
    if (!result.status) refreshBridgeStatus();
  } catch (error) {
    showToast(error.message, true);
    refreshBridgeStatus();
  }
}

function setPointerEnabled(enabled, source = "button") {
  if (!bridgeConnected) return;
  pointerEnabled = enabled;
  if (enabled) {
    pointerPosition = null;
    lastPointerAt = 0;
    pinchFrames = 0;
    pinchArmed = true;
  }
  updatePointerPreview(enabled ? (cameraStream ? "Point your index finger to aim." : "Start camera to aim.") : undefined);
  updateButtons();
  bridgeRequest(`/api/laser?enabled=${enabled ? "true" : "false"}`).then(() => {
    refreshBridgeStatus();
    if (source === "gesture") showToast(enabled ? "PowerPoint laser on · pinch to click" : "PowerPoint laser off");
  }).catch((error) => {
    pointerEnabled = !enabled;
    updatePointerPreview(pointerEnabled ? "Laser control unavailable." : undefined);
    updateButtons();
    showToast(error.message, true);
  });
  if (!enabled) {
    pointerRequestPending = false;
    pinchFrames = 0;
    pinchArmed = true;
  }
}

function distanceBetween(first, second) {
  return Math.hypot(first.x - second.x, first.y - second.y, (first.z || 0) - (second.z || 0));
}

function getPinchRatio(hand) {
  if (!hand || hand.length < 21) return Infinity;
  const palmSize = distanceBetween(hand[0], hand[9]);
  if (!palmSize) return Infinity;
  return distanceBetween(hand[4], hand[8]) / palmSize;
}

function isFingerExtended(hand, tipIndex, pipIndex) {
  const wristToTip = distanceBetween(hand[0], hand[tipIndex]);
  const wristToPip = distanceBetween(hand[0], hand[pipIndex]);
  return wristToTip > wristToPip * 1.16;
}

function isThumbFolded(hand) {
  const palmSize = distanceBetween(hand[0], hand[9]);
  return distanceBetween(hand[4], hand[5]) < palmSize * 0.68;
}

function isThreeFingerPose(hand) {
  if (!hand || hand.length < 21) return false;
  const indexUp = isFingerExtended(hand, 8, 6);
  const middleUp = isFingerExtended(hand, 12, 10);
  const ringUp = isFingerExtended(hand, 16, 14);
  const littleUp = isFingerExtended(hand, 20, 18);
  return indexUp && middleUp && ringUp && !littleUp && isThumbFolded(hand);
}

function getPointerPosition(hand) {
  const tip = hand?.[8];
  if (!tip) return null;
  const bounds = cameraFrame.getBoundingClientRect();
  if (!video.videoWidth || !video.videoHeight || !bounds.width || !bounds.height) return null;
  const scale = Math.max(bounds.width / video.videoWidth, bounds.height / video.videoHeight);
  const renderedWidth = video.videoWidth * scale;
  const renderedHeight = video.videoHeight * scale;
  const offsetX = (renderedWidth - bounds.width) / 2;
  const offsetY = (renderedHeight - bounds.height) / 2;
  const cameraX = (tip.x * renderedWidth - offsetX) / bounds.width;
  const cameraY = (tip.y * renderedHeight - offsetY) / bounds.height;
  return {
    x: Math.max(0, Math.min(1, 1 - cameraX)),
    y: Math.max(0, Math.min(1, cameraY)),
    outOfFrame: cameraX < 0 || cameraX > 1 || cameraY < 0 || cameraY > 1,
  };
}

async function movePowerPointPointer(position, click = false) {
  if (!position || (pointerRequestPending && !click)) return;
  pointerRequestPending = true;
  const action = click ? "click" : "pointer";
  try {
    const x = encodeURIComponent(position.x.toFixed(4));
    const y = encodeURIComponent(position.y.toFixed(4));
    await bridgeRequest(`/api/${action}?x=${x}&y=${y}`);
  } catch (error) {
    if (click) showToast(error.message, true);
  } finally {
    pointerRequestPending = false;
  }
}

function updatePowerPointPointer(hand, gestureName, now) {
  const pinchRatio = getPinchRatio(hand);
  const isPinching = pinchRatio < 0.27;
  if (pinchRatio > 0.42) {
    pinchFrames = 0;
    pinchArmed = true;
  }

  if (!pointerEnabled) {
    pinchFrames = 0;
    return;
  }
  if (!hand) {
    pinchFrames = 0;
    updatePointerPreview(pointerPosition ? "Hand out of view · target held." : "Move into camera frame to aim.");
    return;
  }

  const canPoint = gestureName === "Pointing_Up" || isPinching;
  if (!canPoint) {
    pinchFrames = 0;
    updatePointerPreview("Point with your index finger to move the laser.");
    return;
  }

  const rawPosition = getPointerPosition(hand);
  if (!rawPosition) return;
  const position = pointerPosition
    ? {
        x: pointerPosition.x + (rawPosition.x - pointerPosition.x) * POINTER_SMOOTHING,
        y: pointerPosition.y + (rawPosition.y - pointerPosition.y) * POINTER_SMOOTHING,
      }
    : { x: rawPosition.x, y: rawPosition.y };
  pointerPosition = position;
  updatePointerPreview(rawPosition.outOfFrame
    ? "At screen edge · move your hand back into view."
    : isPinching ? "Pinch to click." : "Tracking · pinch to click.");

  if (now - lastPointerAt >= POINTER_UPDATE_MS) {
    lastPointerAt = now;
    movePowerPointPointer(position, false);
  }

  if (isPinching) {
    pinchFrames += 1;
    if (pinchFrames >= 2 && pinchArmed && now - lastPinchAt >= 500) {
      pinchArmed = false;
      lastPinchAt = now;
      movePowerPointPointer(position, true);
      recognitionText.textContent = "Pinch · clicked";
    }
  } else {
    pinchFrames = 0;
  }
}

function updateBlackoutGesture(hand, now) {
  if (!isThreeFingerPose(hand)) {
    threeFingerStartedAt = 0;
    threeFingerTriggered = false;
    return;
  }

  if (!threeFingerStartedAt) threeFingerStartedAt = now;
  const heldFor = now - threeFingerStartedAt;
  if (heldFor >= BLACKOUT_HOLD_MS && !threeFingerTriggered) {
    threeFingerTriggered = true;
    sendAction("/api/blackout", "Black screen toggled");
    recognitionText.textContent = "Three fingers · black screen";
  } else if (!threeFingerTriggered) {
    recognitionText.textContent = `Hold three fingers · ${Math.max(0, Math.ceil((BLACKOUT_HOLD_MS - heldFor) / 100) / 10)}s`;
  }
}

function executeGestureCommand(command) {
  if (command.action === "toggle-pointer") {
    setPointerEnabled(!pointerEnabled, "gesture");
    return;
  }
  if (command.action === "next") sendAction("/api/next", "Next PowerPoint step");
  else if (command.action === "previous") sendAction("/api/previous", "Previous PowerPoint step");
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

function drawHandLandmarks(landmarks) {
  resizeCameraCanvas();
  cameraContext.clearRect(0, 0, cameraCanvas.width, cameraCanvas.height);
  if (!landmarks?.length) return;

  const bounds = cameraFrame.getBoundingClientRect();
  const scale = Math.max(bounds.width / video.videoWidth, bounds.height / video.videoHeight);
  const renderedWidth = video.videoWidth * scale;
  const renderedHeight = video.videoHeight * scale;
  const offsetX = (renderedWidth - bounds.width) / 2;
  const offsetY = (renderedHeight - bounds.height) / 2;
  const connections = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17], [5, 9, 13, 17]];
  const toCanvasPoint = (point) => ({
    x: (point.x * renderedWidth - offsetX) * cameraCanvas.width / bounds.width,
    y: (point.y * renderedHeight - offsetY) * cameraCanvas.height / bounds.height,
  });

  cameraContext.lineWidth = Math.max(2, cameraCanvas.width / 180);
  cameraContext.strokeStyle = "rgba(244, 190, 117, .88)";
  cameraContext.fillStyle = "rgba(248, 239, 215, .95)";
  for (const hand of landmarks) {
    for (const path of connections) {
      cameraContext.beginPath();
      path.forEach((pointIndex, index) => {
        const point = toCanvasPoint(hand[pointIndex]);
        if (index === 0) cameraContext.moveTo(point.x, point.y);
        else cameraContext.lineTo(point.x, point.y);
      });
      cameraContext.stroke();
    }
    for (const point of hand) {
      const position = toCanvasPoint(point);
      cameraContext.beginPath();
      cameraContext.arc(position.x, position.y, Math.max(2, cameraCanvas.width / 140), 0, Math.PI * 2);
      cameraContext.fill();
    }
    if (pointerEnabled && hand[8]) {
      const indexTip = toCanvasPoint(hand[8]);
      cameraContext.beginPath();
      cameraContext.lineWidth = Math.max(2, cameraCanvas.width / 150);
      cameraContext.strokeStyle = "rgba(245, 88, 88, .98)";
      cameraContext.arc(indexTip.x, indexTip.y, Math.max(7, cameraCanvas.width / 55), 0, Math.PI * 2);
      cameraContext.stroke();
    }
  }
}

function processGesture(results) {
  drawHandLandmarks(results.landmarks);
  const hand = results.landmarks?.[0];
  const category = results.gestures?.[0]?.[0];
  const gestureName = category?.categoryName ?? "";
  const score = category?.score ?? 0;
  const command = COMMANDS[gestureName];
  const isCommand = command && score >= MIN_GESTURE_SCORES[gestureName];
  const now = performance.now();

  updatePowerPointPointer(hand, gestureName, now);
  updateBlackoutGesture(hand, now);

  if (!hand) {
    candidateGesture = "";
    candidateFrames = 0;
    neutralFrames += 1;
    recognitionChip.hidden = true;
    pinchFrames = 0;
    pinchArmed = true;
    if (!threeFingerTriggered) threeFingerStartedAt = 0;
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
    if (isThreeFingerPose(hand)) return;
    if (gestureName === "Pointing_Up") recognitionText.textContent = pointerEnabled ? "Aiming · pinch to click" : "Pointing · enable pointer";
    else if (pointerEnabled && getPinchRatio(hand) < 0.27) recognitionText.textContent = "Pinch · clicking";
    else recognitionText.textContent = gestureName && gestureName !== "None" ? gestureName.replaceAll("_", " ") : "Hand detected";
    return;
  }

  neutralFrames = 0;
  if (candidateGesture === gestureName) candidateFrames += 1;
  else {
    candidateGesture = gestureName;
    candidateFrames = 1;
  }

  const progress = Math.min(candidateFrames, STABLE_FRAMES_REQUIRED);
  recognitionText.textContent = lastTriggeredGesture === gestureName
    ? `${command.label} · ✓`
    : `${command.label} · ${progress}/${STABLE_FRAMES_REQUIRED}`;
  if (candidateFrames < STABLE_FRAMES_REQUIRED || lastTriggeredGesture === gestureName) return;

  lastTriggeredGesture = gestureName;
  if (now - lastActionAt < ACTION_COOLDOWN_MS) return;
  lastActionAt = now;
  executeGestureCommand(command);
}

async function loadRecognizer() {
  if (recognizer) return recognizer;
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      setModelStatus("loading", "Loading pretrained gesture model…", "LOADING");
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
    })();
  }
  try {
    return await recognizerPromise;
  } catch (error) {
    recognizerPromise = null;
    setModelStatus("error", "Could not load the model", "ERROR");
    throw new Error(`Could not load the gesture model. Check your internet connection and retry. ${error.message}`);
  }
}

function renderLoop() {
  if (!recognizer || !cameraStream || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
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
  if (isStarting || cameraStream) return;
  isStarting = true;
  cameraButton.disabled = true;
  cameraButtonText.textContent = "Starting camera…";
  cameraBadgeText.textContent = "STARTING";
  cameraBadge.classList.add("is-live");

  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open AirPoint at http://localhost:8000 to allow camera access.");
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
    video.srcObject = cameraStream;
    await video.play();
    updatePointerPreview(pointerEnabled ? "Point your index finger to aim." : undefined);
    cameraFrame.classList.add("is-active");
    cameraPlaceholder.hidden = true;
    cameraBadgeText.textContent = "CAMERA ON";
    lastVideoTime = -1;
    await loadRecognizer();
    animationFrameId = window.requestAnimationFrame(renderLoop);
  } catch (error) {
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    video.srcObject = null;
    cameraFrame.classList.remove("is-active");
    cameraPlaceholder.hidden = false;
    cameraBadge.classList.remove("is-live");
    cameraBadgeText.textContent = "STANDBY";
    showToast(error.message || "Could not start camera.", true);
  } finally {
    isStarting = false;
    cameraButton.disabled = false;
    cameraButtonText.textContent = cameraStream ? "Stop camera" : "Start camera";
  }
}

function stopCamera() {
  if (animationFrameId !== null) {
    window.cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  video.pause();
  video.srcObject = null;
  updatePointerPreview(pointerEnabled ? "Camera off · start camera to aim." : undefined);
  cameraFrame.classList.remove("is-active");
  cameraPlaceholder.hidden = false;
  cameraBadge.classList.remove("is-live");
  cameraBadgeText.textContent = "STANDBY";
  recognitionChip.hidden = true;
  cameraContext.clearRect(0, 0, cameraCanvas.width, cameraCanvas.height);
  cameraButtonText.textContent = "Start camera";
  pinchFrames = 0;
  pinchArmed = true;
  threeFingerStartedAt = 0;
  threeFingerTriggered = false;
}

cameraButton.addEventListener("click", () => {
  if (cameraStream) stopCamera();
  else startCamera();
});
openPowerPointButton.addEventListener("click", openPowerPoint);
previousButton.addEventListener("click", () => sendAction("/api/previous", "Previous PowerPoint step"));
nextButton.addEventListener("click", () => sendAction("/api/next", "Next PowerPoint step"));
blackoutButton.addEventListener("click", () => sendAction("/api/blackout", "Black screen toggled"));
pointerButton.addEventListener("click", () => setPointerEnabled(!pointerEnabled));

window.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key === "ArrowRight" || event.key === "PageDown") {
    event.preventDefault();
    sendAction("/api/next");
  } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
    event.preventDefault();
    sendAction("/api/previous");
  } else if (event.key.toLowerCase() === "b") {
    sendAction("/api/blackout");
  } else if (event.key.toLowerCase() === "l") {
    setPointerEnabled(!pointerEnabled);
  }
});

refreshBridgeStatus();
window.setInterval(refreshBridgeStatus, 1800);
