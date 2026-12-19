"use strict";

const $ = (id) => document.getElementById(id);
let baseQuestions = [];
let followUps = [];
let questions = [];
let planReady = false;
let sampleAnswers = [];
let maxAnswer = 1000;
let cloudAvailable = false;
let cloudImageAvailable = false;
let localLetterAvailable = false;
let hostedLetter = false;
let imageAvailable = false;
let localImageAvailable = false;
let preparingLocalImage = false;
const LOCAL_IMAGE_MODEL = "z-image-turbo-mflux-4bit";
const CLOUD_IMAGE_MODEL = "qwen-image-3.0-pro";
let generatedImage = null;
let imageRequest = null;
let autoImageTried = false;
let imageError = "";
let localImageExplicit = false;
let draftEpoch = 0;
let modelDraft = "";
let inputMode = "write";
let recognition = null;
let voicePreparing = false;
let voiceAsking = false;
let voiceStopping = false;
let silenceTimer = null;
let retryTimer = null;
let voiceSession = null;
let voiceRetryCount = 0;
let localVoiceAvailable = false;
let voiceSource = "本地系统合成语音";
let localAudioContext = null;
let voiceEpoch = 0;
const DEVICE_MODE = "device-v2";
const stages = ["startPane", "questionPane", "reviewPane", "sealPane", "donePane"];
const oldId = /^\/c\/([0-9a-f]{32})$/.exec(location.pathname)?.[1]
  || new URLSearchParams(location.search).get("sealed")?.match(/^[0-9a-f]{32}$/)?.[0];
const archivePage = location.pathname === "/archive";
const retrievePage = location.pathname === "/retrieve" || !!oldId;
let serverClock = 0;
let kioskTimer, writingTag;
let readEpoch = 0;
let busy = false;
let stage = 0;
let answers = [];
let questionIndex = 0;
let art = "bike";
let usingSample = false;
let started = 0;
let finished = 0;
let pending = null;
let revealedTarget = null;
let sealedId = null;
let sealedDate = null;
let sealedCover = null;
let selectedLetter = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
async function api(path, data, signal) {
  const options = { cache: "no-store", credentials: "same-origin", signal };
  if (data !== undefined) Object.assign(options, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || "请求失败"), { status: response.status });
  return body;
}

function feedback(message = "", success = false, id = "feedback") {
  const node = $(id);
  node.hidden = !message;
  node.textContent = message;
  node.classList.toggle("ok", success);
}
function fieldMessage(id, message = "") {
  const field = $(id);
  const alert = $(id + "Error");
  alert.hidden = !message;
  alert.textContent = message;
  if (message) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
    alert.scrollIntoView({block: "nearest"});
  } else {
    field.removeAttribute("aria-invalid");
  }
}
function setBusy(value) {
  busy = value;

  $("editBtn").disabled = value;
  $("retrySealBtn").disabled = value;
  $("unlockBtn").disabled = value;
  $("unlockPass").disabled = value;
  $("letter").disabled = value;
  $("toSealBtn").disabled = value;
  $("reviseBtn").disabled = value;
  $("localDraftBtn").disabled = value;
  for (const button of document.querySelectorAll("[data-abandon]")) button.disabled = value;
  syncReviewControls();
}
function showStage(next) {
  const changed = stage !== next;
  stage = next;
  for (let i = 0; i < stages.length; i++) $(stages[i]).hidden = i !== next;
  const step = next < 2 ? 0 : next === 2 ? 1 : 2;
  document.querySelectorAll(".steps span").forEach((node, index) => {
    node.classList.toggle("active", index === step);
    if (index === step) node.setAttribute("aria-current", "step");
    else node.removeAttribute("aria-current");
  });
  document.body.classList.toggle("home-page", next === 0);
  document.body.classList.toggle("question-page", next === 1);
  document.body.classList.toggle("review-page", next === 2);
  document.body.classList.toggle("seal-page", next >= 3);
  $("sealVisual").hidden = next < 3;
  $("kioskNotice").hidden = next === 0 || next === 3;
  $("kioskNotice").textContent = next === 4
    ? "两分钟无操作后自动清屏，请收好小卡。"
    : "公共设备上，五分钟无操作将清空未封存的草稿。";
  resetKioskTimer();
  $("title").textContent = next === 0 ? "写给十年后的自己。" : next === 1
    ? (inputMode === "write" ? "慢慢想，慢慢写。" : "慢慢想，慢慢说。") : "给未来的一封信。";
  const interviewHint = preparingLocalImage
    ? "本机配图模型正在准备，现可使用两张预设插画。"
    : localImageAvailable
    ? "问答过半时，这台 Mac 会根据你的回答自动配图。"
    : imageAvailable ? "问答过半后可确认使用 Qwen 云端配图。只允许使用虚构、非敏感文字。"
    : "每个问题都可以跳过，保留你真正想表达的话。";
  $("subtitle").textContent = next === 0 ? "用三分钟，留下今天。" : next === 1 ? interviewHint : next === 2 ? "核对原话、信稿与配图，再决定是否密封。" : "把今天的自己，留给未来。";
  feedback();
  if (changed && next !== 1) {
    $("title").focus({preventScroll: true});
    window.scrollTo(0, 0);
  }
}
function timerText(seconds) {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
function updateTimer() {
  const seconds = started ? Math.floor(((finished || Date.now()) - started) / 1000) : 0;
  $("timer").textContent = timerText(seconds);
  $("timerBox").classList.toggle("overtime", seconds > 180);
  $("timerHint").textContent = finished ? (seconds <= 180 ? "已完成 · 3 分钟内" : "已完成 · 超过目标") : seconds > 180 ? "已超过目标，不自动保存" : "目标 03:00";
}
setInterval(updateTimer, 250);

function setDates(created = new Date()) {
  $("futureYear").textContent = "致 " + (created.getFullYear() + 10) + " 年";
  $("dateText").textContent = created.toLocaleDateString("zh-CN");
}
function compose(entries = answers) {
  return entries.map((answer) => answer.trim()).filter(Boolean).map((answer) =>
    /[。！？!?…]$/.test(answer) ? answer : answer + "。").join("\n");
}
function refreshPreview() {
  const body = stage >= 2 ? $("letter").value.trim() : compose();
  $("previewText").textContent = body || (stage === 2 ? "写下信稿后，正文会出现在这里。" : "你想在哪个时刻，与十年后的自己重逢？");
  $("previewText").classList.toggle("placeholder", !body);
  if (art === "qwen" && generatedImage) {
    paintImage($("previewArt"), generatedImage.canvas);
    $("previewArt").setAttribute("aria-label", generatedImage.description || "信件配图");
  } else {
    drawArt($("previewArt"), art);
    $("previewArt").setAttribute("aria-label", art === "bike" ? "日落骑行" : "微风原野");
  }
}
function clearDraft() {
  cancelVoice(true);
  ++draftEpoch;
  modelDraft = "";
  resetIllustration();
  questions = [...baseQuestions];
  planReady = false;
  answers = questions.map(() => "");
  questionIndex = 0;
  art = "bike";
  inputMode = "write";
  usingSample = false;
  started = 0;
  finished = 0;
  pending = null;
  sealedId = null;
  sealedDate = null;
  sealedCover = null;
  revealedTarget = null;
  $("answer").value = "";
  $("letter").value = "";
  fieldMessage("answer");
  fieldMessage("letter");
  $("originals").replaceChildren();
  $("conversation").replaceChildren();
  $("draftStatus").hidden = true;
  syncReviewControls();
  $("nfcCardPane").hidden = true;
  $("makeCardBtn").textContent = "生成 NFC 小卡";
  $("sealRetry").hidden = true;
  $("envelopeScene").className = "envelope-scene";
  $("envelopeCountdown").hidden = true;
  $("futureCountdown").textContent = "";
  $("sealPaperText").textContent = "";
  $("sealArt").getContext("2d").clearRect(0, 0, 360, 162);
  $("nfcCard").getContext("2d").clearRect(0, 0, 860, 540);
  $("cardLink").value = "";
  $("cardLink").type = "password";
  $("kioskNotice").hidden = true;
  writingTag?.abort();
  clearTimeout(kioskTimer);
  clearCredentials("seal");
  $("readLink").href = "/";
  setArt("bike", false);
  updateTimer();
  showStage(0);
  refreshPreview();
}
async function start(mode) {
  if (busy || !questions.length) return;

  clearDraft();
  if (location.search) history.replaceState(null, "", location.pathname);

  $("timerBox").hidden = false;
  feedback("", false, "globalStatus");
  inputMode = mode;
  if (localImageAvailable) api("/api/local-image/warm", {}).catch(() => {});
  if (mode === "voice" && localVoiceAvailable) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      localAudioContext = new AudioContext();
      localAudioContext.resume().catch(() => {});
    }
    api("/api/local-voice/warm", {}).catch(() => {});
  }
  started = Date.now();
  showQuestion(0);
  updateTimer();

}
function showQuestion(index) {
  if (voiceSession?.pending && index !== questionIndex) {
    feedback("本次录音待转写，请先重试或主动跳过。");
    return;
  }
  cancelVoice();
  voiceRetryCount = 0;
  questionIndex = index;
  showStage(1);
  $("questionText").textContent = questions[index];
  renderConversation(index);
  const total = planReady || !followUps.length ? questions.length : "5–7";
  $("progressText").textContent = "第 " + (index + 1) + " 问 / " + total;
  $("inputMode").textContent = inputMode === "voice" ? "语音问答" : "文字问答";
  $("answer").value = answers[index];
  $("nextBtn").textContent = index === questions.length - 1 ? "完成问答 →" : "发送回答 →";
  $("skipBtn").textContent = index === questions.length - 1 ? "跳过并完成" : "跳过";
  $("backBtn").hidden = index === 0;
  $("voiceControls").hidden = inputMode !== "voice";
  $("answer").placeholder = inputMode === "voice" ? "语音转写会显示在这里，也可以直接修改。" : "慢慢想，写下你想说的话……";
  $("voiceStatus").textContent = "听完问题后直接说话，停顿时自动进入下一题。";
  answerChanged();
  if (inputMode === "write") $("answer").focus();
  else readQuestion();
}
function renderConversation(index) {
  const log = $("conversation");
  log.replaceChildren();
  log.hidden = !index;
  if (!index) return;
  function add(parent, text, isUser) {
    const message = document.createElement("div");
    message.className = "chat-message" + (isUser ? " user" : "");
    const avatar = document.createElement("span");
    avatar.className = "chat-avatar";
    avatar.textContent = isUser ? "我" : "问";
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    bubble.textContent = text;
    message.append(avatar, bubble);
    parent.append(message);
  }
  const previous = answers[index - 1].trim();
  const compact = previous.length <= 72 && previous.split("\n").length <= 3;
  const olderCount = compact ? index - 1 : index;
  const older = document.createElement("details");
  if (olderCount) {
    const summary = document.createElement("summary");
    summary.textContent = compact ? "回看更早的 " + olderCount + " 问" : "回看前 " + olderCount + " 问";
    older.append(summary);
    log.append(older);
  }
  for (let i = 0; i < index; i++) {
    const parent = i < olderCount ? older : log;
    add(parent, questions[i], false);
    add(parent, answers[i].trim() ? answers[i] : "已跳过", true);
  }
}
function answerChanged() {
  resetKioskTimer();
  fieldMessage("answer");
  if (answers[questionIndex] !== $("answer").value) modelDraft = "";
  answers[questionIndex] = $("answer").value;
  // A correction to an answer that inspired the picture invalidates that picture.
  const snapshot = imageRequest?.snapshot || generatedImage?.snapshot;
  if (snapshot && questionIndex < snapshot.length && answers[questionIndex] !== snapshot[questionIndex]) {
    resetIllustration();
    syncReviewControls();
  }
  $("answerCount").textContent = Array.from($("answer").value).length + " / " + maxAnswer;
  refreshPreview();
}
function chooseFollowUps() {
  const content = answers.slice(0, 3).join("");
  const length = (content.match(/[\p{L}\p{N}]/gu) || []).length;
  const extra = length >= 120 ? 2 : length >= 60 ? 1 : 0;
  const added = followUps.slice(0, extra);
  // Keep the closing question and its answer together, including prefilled samples.
  questions.splice(questions.length - 1, 0, ...added);
  answers.splice(answers.length - 1, 0, ...added.map(() => ""));
  planReady = true;
}
function advance(skip) {
  if (busy || recognition || voicePreparing || voiceAsking) return;
  if (voiceSession?.pending) {
    if (!skip) return feedback("本次录音待转写，请先重试或主动跳过。");
    voiceSession.pending = null;
  }
  if (skip) $("answer").value = "";
  answerChanged();
  if (Array.from(answers[questionIndex]).length > maxAnswer) {
    return fieldMessage("answer", "本题回答超过 " + maxAnswer + " 字，请核对文字后再继续。");
  }
  if (!planReady && questionIndex === 2) chooseFollowUps();
  startMidpointImage(questionIndex + 1);
  if (questionIndex + 1 < questions.length) return showQuestion(questionIndex + 1);
  if (!compose()) {
    fieldMessage("answer", "请至少留下一句想说的话。");
    return;
  }
  if (inputMode === "voice") cancelVoice(true);
  renderTranscript($("originals"), transcript());
  $("letter").value = modelDraft;
  $("draftStatus").hidden = true;
  showStage(2);
  letterChanged();
  if (!modelDraft) generateLetter();
}
function transcript() {
  return questions.map((question, index) => ({question, answer: answers[index] || ""}));
}
function renderTranscript(container, entries) {
  container.replaceChildren();
  for (const [index, entry] of entries.entries()) {
    const question = document.createElement("p");
    question.className = "original-question";
    question.textContent = (index + 1) + ". " + entry.question;
    const answer = document.createElement("p");
    answer.className = "original-answer";
    answer.textContent = entry.answer.trim() ? entry.answer : "已跳过";
    container.append(question, answer);
  }
}
function syncReviewControls() {
  const hasImage = !!generatedImage;
  const loading = !!imageRequest;
  const empty = !$("letter").value.trim();
  $("generateBtn").hidden = false;
  $("toSealBtn").disabled = busy || !modelDraft;
  $("letter").readOnly = !modelDraft;
  const useSampleCloud = !localLetterAvailable && cloudAvailable && isFixedSample();
  $("generateBtn").textContent = useSampleCloud ? "整理固定虚构样例（云端）" : "用本机 Qwen 整理";
  imageAvailable = localImageAvailable || (cloudImageAvailable && isFixedSample());
  $("generateBtn").disabled = busy;
  $("localDraftBtn").hidden = !modelDraft || $("letter").value === modelDraft;
  $("generateImageBtn").hidden = !hasImage || loading;
  $("generateImageBtn").disabled = empty || busy;
  $("generatedThumb").hidden = !hasImage;
  $("imagePlaceholder").hidden = hasImage;
  $("generatedChoice").disabled = !hasImage && (!imageAvailable || loading || empty || busy);
  $("generatedChoice").setAttribute("aria-busy", String(loading));
  $("imageChoiceText").textContent = loading ? "绘制中…" : imageError && !hasImage ? "重新生成" : "AI 生成";
  const progress = loading ? (localImageAvailable ? "本机" : "Qwen") + "正在绘制配图，可继续回答。" : generatedImage ? "配图已就绪。" : imageError;
  $("interviewImageStatus").hidden = !progress;
  $("interviewImageStatus").textContent = progress;
  let message = imageError;
  if (!imageAvailable) message = "本地配图模型未就绪；你可在恢复后重试，或选择原有插画。";
  else if (loading) message = "配图正在绘制，可先修改信稿或选择本地配图。";
  else if (empty) message = "写下信稿后即可生成配图。";
  $("imageStatus").hidden = !message;
  $("imageStatus").textContent = message;
}
function localDraft() {
  if (busy) return;
  if (!modelDraft) return;
  $("letter").value = modelDraft;
  letterChanged();
}
function isFixedSample() {
  return usingSample && answers.filter(a => a.trim()).length === sampleAnswers.length
    && answers.filter(a => a.trim()).every((a, i) => a === sampleAnswers[i]);
}
async function generateLetter() {
  if (busy) return;
  if (hostedLetter) {
    $("draftStatus").hidden = false;
    $("draftStatus").textContent = "本机文字模型需在本机运行本题。回答已保留，请在支持本机模型的服务重试。";
    return;
  }
  const useCloud = !localLetterAvailable && cloudAvailable && isFixedSample();
  if (useCloud && !window.confirm("用 Qwen4-Max 整理服务器内置虚构样例，可能计费。")) {
    $("draftStatus").hidden = false;
    $("draftStatus").textContent = "问答已保留，请确认模型调用后完成信稿。";
    return;
  }
  const epoch = draftEpoch;
  setBusy(true);
  $("draftStatus").hidden = false;
  $("draftStatus").textContent = "Qwen 正在整理信稿…";
  try {
    const result = useCloud
      ? await api("/api/generate-letter", {sample: "fictional", confirm: true})
      : await api("/api/local-letter", {answers: [...answers]});
    if (epoch !== draftEpoch) return;
    if (typeof result.letter !== "string" || !result.letter.trim() ||
        (useCloud ? result.mode !== "cloud" || result.model !== "qwen4-max" : result.mode !== "local" || result.model !== "Qwen2.5 Coder 7B Instruct"))
      throw new Error("模型未返回有效信稿，请重试。");
    modelDraft = result.letter;
    $("letter").value = modelDraft;
    letterChanged();
    $("draftStatus").hidden = false;
    $("draftStatus").textContent = result.model + (useCloud?" · 固定虚构样例云端":" · 本机生成") + "。请核对后封存。";
  } catch (error) {
    if (epoch === draftEpoch) $("draftStatus").textContent = "整理未完成。 " + error.message;
  } finally {
    setBusy(false);
  }
}
function loadRaster(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("浏览器无法读取生成的图像。"));
    image.src = dataUrl;
  });
}
function paintImage(canvas, source) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
}
async function prepareGeneratedImage(result) {
  if (!["image/png", "image/jpeg"].includes(result.mime) ||
      typeof result.base64 !== "string" || result.model !== (localImageAvailable ? LOCAL_IMAGE_MODEL : CLOUD_IMAGE_MODEL)) {
    throw new Error("生成图片格式有误。");
  }
  const original = await loadRaster("data:" + result.mime + ";base64," + result.base64);
  const canvas = document.createElement("canvas");
  canvas.width = 800; canvas.height = 360;
  const context = canvas.getContext("2d");
  const scale = Math.max(canvas.width / original.width, canvas.height / original.height);
  context.drawImage(original, (canvas.width - original.width * scale) / 2,
    (canvas.height - original.height * scale) / 2, original.width * scale, original.height * scale);
  let dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  if (dataUrl.length > 480000) dataUrl = canvas.toDataURL("image/jpeg", 0.65);
  if (dataUrl.length > 480000) throw new Error("配图压缩后仍超出密封容量。");
  return {canvas, dataUrl, model: result.model, description: result.description};
}
function cancelImageRequest() {
  imageRequest?.controller.abort();
  imageRequest = null;
}
function resetIllustration() {
  cancelImageRequest();
  generatedImage = null;
  autoImageTried = false;
  imageError = "";
  localImageExplicit = false;
  $("generatedThumb").getContext("2d").clearRect(0, 0, 400, 180);
  if (art === "qwen") setArt("bike", false);
}
function startMidpointImage(completed) {
  if (!localImageAvailable || !planReady || autoImageTried ||
      imageRequest || generatedImage || completed < Math.ceil(questions.length / 2)) return;
  const snapshot = answers.slice(0, completed);
  const text = compose(snapshot);
  if (!text) return;
  autoImageTried = true;
  requestContentImage(text, snapshot, true);
}
async function requestContentImage(text, snapshot, automatic) {
  const request = {controller: new AbortController(), snapshot, letter: automatic ? null : text};
  imageRequest = request;
  imageError = "";
  syncReviewControls();
  try {
    const result = localImageAvailable
      ? await api("/api/local-image", {letter: text}, request.controller.signal)
      : await api("/api/generate-image", {sample: "fictional", confirm: true}, request.controller.signal);
    if (imageRequest !== request) return;
    const image = await prepareGeneratedImage(result);
    if (imageRequest !== request) return;
    generatedImage = {...image, snapshot, letter: request.letter};
    paintImage($("generatedThumb"), image.canvas);
    if (!localImageExplicit) setArt("qwen");
  } catch (error) {
    if (imageRequest !== request) return;
    const reason = error instanceof TypeError ? "请检查连接后重试。" : error.message;
    imageError = "配图未完成。" + reason;
  } finally {
    if (imageRequest === request) {
      imageRequest = null;
      syncReviewControls();
    }
  }
}
function generateContentImage() {
  const text = $("letter").value.trim();
  if (busy || imageRequest || !imageAvailable || !text) return;
  if (!localImageAvailable && (!isFixedSample() || !cloudImageAvailable ||
      !window.confirm("为服务器内置虚构样例生成一张配图，可能计费。"))) return;
  localImageExplicit = false;
  requestContentImage(text, [...answers], false);
}
function loadSample() {
  if (busy || recognition || voicePreparing || voiceAsking) return;
  if ((voiceSession?.pending || answers.some((answer) => answer.trim())) && !usingSample &&
      !window.confirm("用虚构样例替换当前问答？")) return;
  if (voiceSession) voiceSession.pending = null;
  resetIllustration();
  planReady = false;
  questions = [...baseQuestions];
  answers = [...sampleAnswers];
  modelDraft = "";
  syncReviewControls();
  usingSample = true;
  syncReviewControls();
  showQuestion(0);
}

function voiceNavigation(locked) {
  for (const id of ["nextBtn", "skipBtn", "backBtn", "sampleBtn"]) $(id).disabled = locked;
  $("answer").readOnly = locked;
  $("readQuestionBtn").disabled = locked;
  $("micBtn").classList.toggle("listening", locked && !!recognition);
  $("micBtn").textContent = voiceAsking ? "正在提问…" : recognition ? "■ 结束回答" : voicePreparing ? "准备麦克风…" :
    voiceSession?.pending ? "重试本地转写" : "🎙 开启麦克风";
  $("micBtn").disabled = voicePreparing || voiceAsking || voiceStopping;
}
function clearSilenceTimer() {
  if (silenceTimer !== null) clearTimeout(silenceTimer);
  silenceTimer = null;
}
function clearRetryTimer() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
}
function setMicrophoneEnabled(enabled) {
  for (const track of voiceSession?.stream?.getAudioTracks() || []) track.enabled = enabled;
}
function cancelVoice(release = false) {
  ++voiceEpoch;
  voicePreparing = false;
  voiceAsking = false;
  voiceStopping = false;
  clearSilenceTimer();
  clearRetryTimer();
  setMicrophoneEnabled(false);
  if (release && voiceSession) {
    for (const track of voiceSession.stream?.getTracks() || []) track.stop();
    voiceSession = null;
  }
  if (release && localAudioContext) {
    localAudioContext.close().catch(() => {});
    localAudioContext = null;
  }
  const audio = $("questionAudio");
  audio.onended = audio.onerror = null;
  audio.pause();
  const previous = recognition;
  recognition = null;
  if (previous) {
    previous.onresult = previous.onend = previous.onerror = previous.onspeechend = previous.onspeechstart = null;
    try { previous.abort(); } catch {}
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  voiceNavigation(false);
}
async function prepareVoiceSession() {
  if (voicePreparing || busy || stage !== 1 || inputMode !== "voice") return;
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!localVoiceAvailable && !Speech) {
    $("voiceStatus").textContent = "当前浏览器不支持网页语音识别，请在支持中文语音识别的 Safari 或 Chrome 使用。";
    return;
  }
  const epoch = ++voiceEpoch;
  voicePreparing = true;
  voiceNavigation(true);
  $("voiceStatus").textContent = "首次准备麦克风，之后每一问都会自动录音。";
  let local = localVoiceAvailable;
  if (!localVoiceAvailable) {
    let probe;
    try { probe = new Speech(); }
    catch {
      voicePreparing = false;
      voiceNavigation(false);
      $("voiceStatus").textContent = "当前浏览器无法初始化语音识别。";
      return;
    }
    if ("processLocally" in probe) {
      try {
        local = typeof Speech.available === "function" &&
          await Speech.available({langs: ["zh-CN"], processLocally: true}) === "available";
      } catch {}
    }
  }
  if (epoch !== voiceEpoch || stage !== 1) return;
  if (!local) {
    voicePreparing = false;
    voiceNavigation(false);
    $("voiceStatus").textContent = "本机语音识别模型尚未就绪，请恢复本机模型，或直接输入回答。";
    return;
  }
  let stream = null;
  try {
    if (navigator.mediaDevices?.getUserMedia) {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true},
        video: false,
      });
      for (const track of stream.getAudioTracks()) track.enabled = false;
    }
  } catch (error) {
    if (epoch !== voiceEpoch) return;
    voicePreparing = false;
    voiceNavigation(false);
    $("voiceStatus").textContent = "麦克风尚未可用，请授予浏览器麦克风权限后重试。";
    return;
  }
  if (epoch !== voiceEpoch || stage !== 1) {
    for (const track of stream?.getTracks() || []) track.stop();
    return;
  }
  if (localVoiceAvailable && (!stream || !localAudioContext)) {
    for (const track of stream?.getTracks() || []) track.stop();
    voicePreparing = false;
    voiceNavigation(false);
    $("voiceStatus").textContent = "本地模型需要浏览器支持麦克风及 Web Audio，请使用 Safari 或 Chrome。";
    return;
  }
  voiceSession = {Speech, local, stream, model: localVoiceAvailable, pending: null};
  voicePreparing = false;
  voiceNavigation(false);
  toggleVoice();
}
function readQuestion() {
  if (recognition || voicePreparing || voiceAsking || stage !== 1 || inputMode !== "voice") return;
  setMicrophoneEnabled(false);
  const epoch = ++voiceEpoch;
  voiceAsking = true;
  voiceNavigation(true);
  $("voiceStatus").textContent = "正在语音提问 · " + voiceSource;
  const audio = $("questionAudio");
  audio.muted = false;
  audio.volume = 1;
  const finish = (success) => {
    if (epoch !== voiceEpoch || !voiceAsking) return;
    voiceAsking = false;
    voiceNavigation(false);
    if (success) {
      $("voiceStatus").textContent = "现在轮到你回答。";
      toggleVoice();
    } else {
      $("voiceStatus").textContent = "浏览器未能播放问题，请点击「重听问题」。";
    }
  };
  audio.onended = () => finish(true);
  audio.onerror = () => finish(false);
  const clip = [...baseQuestions, ...followUps].indexOf(questions[questionIndex]) + 1;
  audio.src = "/audio/question-" + clip + ".wav";
  audio.play().catch(() => finish(false));
}
async function toggleVoice() {
  if (voicePreparing || voiceAsking || voiceStopping || busy || stage !== 1) return;
  if (recognition) {
    voiceStopping = true;
    clearSilenceTimer();
    $("voiceStatus").textContent = "正在完成本次转写…";
    voiceNavigation(true);
    try { recognition.stop(); } catch { cancelVoice(); }
    return;
  }
  if (!voiceSession) {
    prepareVoiceSession();
    return;
  }
  if (voiceSession.model) {
    startLocalVoice();
    return;
  }
  const {Speech, local, stream} = voiceSession;
  const epoch = ++voiceEpoch;
  let session;
  try { session = new Speech(); }
  catch {
    voicePreparing = false;
    voiceNavigation(false);
    $("voiceStatus").textContent = "当前浏览器无法初始化语音识别，请使用支持语音的 Chrome 或 Safari。";
    return;
  }
  if ("processLocally" in session) session.processLocally = local;
  session.lang = "zh-CN";
  session.interimResults = true;
  session.continuous = true;
  const prefix = $("answer").value;
  recognition = session;
  setMicrophoneEnabled(true);
  let received = false;
  const current = () => recognition === session && epoch === voiceEpoch && stage === 1;
  function retryListening(message) {
    clearSilenceTimer();
    clearRetryTimer();
    recognition = null;
    voiceStopping = false;
    voiceNavigation(false);
    $("voiceStatus").textContent = message;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (epoch === voiceEpoch && stage === 1 && voiceSession && !recognition) toggleVoice();
    }, 450);
  }
  function stopAfterPause() {
    clearSilenceTimer();
    if (received && !voiceStopping) {
      silenceTimer = setTimeout(() => {
        if (current() && !voiceStopping) toggleVoice();
      }, 2000);
    }
  }
  session.onspeechstart = clearSilenceTimer;
  session.onspeechend = stopAfterPause;
  session.onresult = (event) => {
    if (!current()) return;
    const results = Array.from(event.results);
    const spoken = results.map((result) => result[0].transcript).join("");
    received = !!spoken.trim();
    if (received) voiceRetryCount = 0;
    $("answer").value = prefix + (prefix && spoken ? "\n" : "") + spoken;
    answerChanged();
    if (results.length && results[results.length - 1].isFinal) stopAfterPause();
    else clearSilenceTimer();
  };
  session.onerror = (event) => {
    if (!current()) return;
    if (event.error === "no-speech" || event.error === "aborted" ||
        (event.error === "network" && voiceRetryCount++ < 2)) {
      retryListening("还在听你说，语音识别正在自动恢复…");
      return;
    }
    clearSilenceTimer();
    voiceStopping = false;
    setMicrophoneEnabled(false);
    $("voiceStatus").textContent = "语音识别未完成。已转写文字仍保留，可修改、重新说或使用系统听写。";
    recognition = null;
    voiceNavigation(false);
  };
  session.onend = () => {
    if (!current()) return;
    clearSilenceTimer();
    recognition = null;
    voiceStopping = false;
    if (received && $("answer").value.trim()) {
      setMicrophoneEnabled(false);
      voiceNavigation(false);
      $("voiceStatus").textContent = "已记录回答，即将提问。";
      advance(false);
    } else {
      retryListening("还在听，你可以慢慢说。");
    }
  };
  try {
    if (window.speechSynthesis) speechSynthesis.cancel();
    const track = stream?.getAudioTracks()[0];
    if (track) {
      try { session.start(track); }
      catch (error) {
        if (error.name !== "TypeError" && error.name !== "NotSupportedError") throw error;
        session.start();
      }
    } else session.start();
    $("voiceStatus").textContent = (local ? "正在本机听你说" : "正在听你说") + "，停顿后自动进入下一问。";
    voiceNavigation(true);
  } catch {
    recognition = null;
    voiceStopping = false;
    setMicrophoneEnabled(false);
    voiceNavigation(false);
    $("voiceStatus").textContent = "无法启动麦克风，请检查权限或使用系统听写。";
  }
}
function startLocalVoice() {
  if (!voiceSession?.model || !localAudioContext || recognition) return;
  const session = voiceSession;
  const epoch = ++voiceEpoch;
  let recorder;
  let controller = null;
  const current = () => stage === 1 && recognition === turn && voiceEpoch === epoch && voiceSession === session;
  const turn = {
    abort() { recorder?.abort(); controller?.abort(); },
    stop() {
      const wav = recorder?.stop();
      setMicrophoneEnabled(false);
      if (wav) {
        session.pending = {wav, prefix: $("answer").value};
        transcribe();
      } else if (current()) {
        recognition = null;
        voiceStopping = false;
        voiceNavigation(false);
        $("voiceStatus").textContent = "还在听，你可以慢慢说。";
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (stage === 1 && voiceSession === session && voiceEpoch === epoch) startLocalVoice();
        }, 350);
      }
    },
  };
  async function transcribe() {
    if (!current() || !session.pending) return;
    voiceStopping = true;
    voiceNavigation(true);
    $("voiceStatus").textContent = "Qwen3-ASR 正在本机转写你的回答…";
    controller = new AbortController();
    try {
      const response = await fetch("/api/local-transcribe", {
        method: "POST", body: session.pending.wav, headers: {"Content-Type": "audio/wav"},
        signal: controller.signal, credentials: "same-origin", cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "本地转写失败。");
      if (!current()) return;
      const previous = session.pending.prefix;
      session.pending = null;
      recognition = null;
      voiceStopping = false;
      voiceNavigation(false);
      if (typeof result.text === "string" && result.text.trim()) {
        $("answer").value = previous + (previous ? "\n" : "") + result.text;
        answerChanged();
        advance(false);
      } else {
        $("voiceStatus").textContent = "没有识别到有效文字，继续听你说。";
        startLocalVoice();
      }
    } catch (error) {
      if (!current()) return;
      recognition = null;
      voiceStopping = false;
      voiceNavigation(false);
      $("voiceStatus").textContent = error.message + " 已保留本次录音，可重试转写。";
    }
  }
  recognition = turn;
  if (session.pending) {
    transcribe();
    return;
  }
  setMicrophoneEnabled(true);
  $("voiceStatus").textContent = "正在录音 · 本地 Qwen 语音识别，停顿后自动进入下一问。";
  voiceNavigation(true);
  recorder = new LocalAnswerRecorder(localAudioContext, session.stream, () => {
    if (current() && !voiceStopping) toggleVoice();
  });
  recorder.start().catch(() => {
    if (!current()) return;
    turn.abort();
    recognition = null;
    voiceStopping = false;
    setMicrophoneEnabled(false);
    voiceNavigation(false);
    $("voiceStatus").textContent = "本地录音启动失败，请检查麦克风后重试。";
  });
}
function setArt(next, explicit = true) {
  if (next === "qwen" && !generatedImage) return;
  art = next;
  if (next === "qwen") localImageExplicit = false;
  else if (explicit) localImageExplicit = true;
  for (const button of document.querySelectorAll("[data-art]")) {
    const selected = button.dataset.art === next;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  refreshPreview();
}
function letterChanged() {
  fieldMessage("letter");
  $("draftStatus").hidden = true;
  const text = $("letter").value.trim();
  // A midpoint picture belongs to the answers and survives later letter edits.
  if (imageRequest?.letter && imageRequest.letter !== text) cancelImageRequest();
  if (generatedImage?.letter && generatedImage.letter !== text) resetIllustration();
  refreshPreview();
  syncReviewControls();
}
function toSeal() {
  if (busy) return;
  if (!modelDraft) return fieldMessage("letter", "请先完成模型信稿整理，再核对封存。");
  if (art !== "qwen" && !localImageExplicit) return fieldMessage("letter", "请选择 AI 生成配图或明确选用一张预置插画。");

  if (!$("letter").value.trim()) return fieldMessage("letter", "信文不能为空，请留下一句想说的话。");
  if (!credentials("seal")) return;
  cancelImageRequest();
  pending = null;
  showStage(3);
  seal();
}
function b64(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return btoa(chunks.join(""));
}
function bytes(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
function randomBytes(size) { return crypto.getRandomValues(new Uint8Array(size)); }
function hex(array) { return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(""); }
function aad(id, owner, mode) { return encoder.encode("saig33/" + (mode === DEVICE_MODE ? "v2" : "v1") + "/" + owner + "/" + id); }
async function derive(passphrase, salt) {
  if (!crypto.subtle) throw new Error("此浏览器需要本机安全上下文，才能加密信文。");
  const key = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    key, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
function openDeviceVault() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB || !crypto.subtle) return reject(new Error("浏览器不支持本机加密存储。"));
    const request = indexedDB.open("saig33-device-vault", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error("无法使用本机密钥存储。"));
  });
}
async function deviceKey(id, owner, newKey = null) {
  const db = await openDeviceVault();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("keys", newKey ? "readwrite" : "readonly");
      const store = tx.objectStore("keys");
      const ref = owner + "/" + id;
      const request = newKey ? store.add(newKey, ref) : store.get(ref);
      tx.oncomplete = () => resolve(newKey || request.result || null);
      tx.onerror = tx.onabort = () => reject(new Error("本机密钥存储失败，请检查浏览器设置。"));
    });
  } finally { db.close(); }
}
async function storedArtwork({art, image}) {
  if (art === "bike" || art === "field") {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 360;
    drawArt(canvas, art);
    return canvas;
  }
  const url = image?.dataUrl;
  if (art !== "qwen" || ![CLOUD_IMAGE_MODEL, LOCAL_IMAGE_MODEL].includes(image?.model) || typeof url !== "string" ||
      url.length > 480000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(url)) throw new Error("配图格式有误");
  const storedImage = await loadRaster(url);
  if (storedImage.width !== 800 || storedImage.height !== 360) throw new Error("配图尺寸有误");
  return storedImage;
}
function credentials(prefix) {
  const name = $(prefix + "Name").value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  const birth = $(prefix + "Birth").value;
  if (!name || name.length > 40 || !/[\p{L}\p{N}]/u.test(name)) {
    fieldMessage(prefix + "Name", "请输入姓名或私密署名。");
    return null;
  }
  if (!birth || !$(prefix + "Birth").validity.valid) {
    fieldMessage(prefix + "Birth", "请选择有效生日，不能晚于今天。");
    return null;
  }
  return JSON.stringify([name, birth]);
}
function clearCredentials(prefix) {
  for (const suffix of ["Name","Birth"]) {
    $(prefix + suffix).value = "";
    fieldMessage(prefix + suffix);
  }
}
// The same credentials work across browsers. The lookup tag cannot decrypt a letter.
// Each NFC URL carries only one letter's key, in the fragment, never in a request URL.
async function makeRoot(input) {
  if (!crypto.subtle) throw new Error("请使用 HTTPS 或本机网页进行加密。");
  const material = await crypto.subtle.importKey("raw", encoder.encode(input), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name:"PBKDF2", salt:encoder.encode("saig33/roadside/v3"), iterations:600000, hash:"SHA-256"
  }, material, {name:"HMAC",hash:"SHA-256",length:256}, false, ["sign"]);
}
async function tag(root, purpose) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", root, encoder.encode(purpose)));
}
async function cardProof(secret) {
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", secret)));
}
function letterKey(secret) {
  return crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt","decrypt"]);
}
function letterParams(id,iv) {
  return {name:"AES-GCM",iv,additionalData:encoder.encode("saig33/v3/" + id)};
}
async function envelopeFor() {
  const id = hex(randomBytes(16));
  const iv = randomBytes(12);
  const root = await makeRoot(credentials("seal"));
  const secret = await tag(root, "letter/" + id);
  const value = {letter:$("letter").value.trim(), transcript:transcript(), art};
  if (art === "qwen" && generatedImage) value.image = {dataUrl: generatedImage.dataUrl, model: generatedImage.model};
  const cover = await storedArtwork(value);
  const ciphertext = await crypto.subtle.encrypt(letterParams(id,iv), await letterKey(secret),
    encoder.encode(JSON.stringify(value)));
  const envelope = {id, confirmed:true, lookup:b64(await tag(root,"lookup")), proof:await cardProof(secret),
                    iv:b64(iv), ciphertext:b64(new Uint8Array(ciphertext))};
  return {envelope, cover, secret};
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function animateEnvelope(epoch) {
  const scene = $("envelopeScene");
  const status = $("sealStatus");
  scene.className = "envelope-scene";
  $("envelopeCountdown").hidden = true;
  $("sealCount").textContent = "十";
  $("sealTitle").textContent = "把这一刻，装进信封。";
  $("sealPaperTitle").textContent = "致 " + (new Date().getFullYear() + 10) + " 年的我";
  $("sealPaperText").textContent = $("letter").value.trim();
  paintImage($("sealArt"), $("previewArt"));
  status.textContent = "信纸正在入封……";
  await delay(320);
  if (epoch !== draftEpoch) return;
  scene.classList.add("inserting");
  await delay(1650);
  if (epoch !== draftEpoch) return;
  scene.classList.add("closing");
  status.textContent = "轻轻合上信封……";
  await delay(860);
  if (epoch !== draftEpoch) return;
  status.textContent = "正在确认密封……";
}
async function seal() {
  if (busy || stage !== 3) return;

  if (!$("letter").value.trim()) return feedback("信文不能为空。");
  setBusy(true);
  feedback();
  $("sealRetry").hidden = true;
  const epoch = draftEpoch;
  const animation = animateEnvelope(epoch);
  try {
    if (!pending) {
      const prepared = await envelopeFor();
      if (epoch !== draftEpoch) return;
      pending = prepared;
    }
    const result = await api("/api/capsules", pending.envelope);
    syncClock(result.now);
    await animation;
    if (epoch !== draftEpoch) return;
    finished = Date.now();
    setSealedDetails(result, pending);
    $("envelopeScene").classList.add("stamping");
    $("sealCount").textContent = "十";
    $("envelopeCountdown").hidden = false;
    $("sealStatus").textContent = "十年之约，已开始计时。";
    await delay(720);
    if (epoch !== draftEpoch) return;
    $("envelopeScene").classList.add("sealed");
    $("sealPaperText").textContent = "";
    $("sealArt").getContext("2d").clearRect(0, 0, 360, 162);
    clearCredentials("seal");
    answers = questions.map(() => "");
    $("answer").value = "";
    $("letter").value = "";
    $("originals").replaceChildren();
    $("conversation").replaceChildren();
    pending = null;
    showStage(4);
    resetIllustration();
    setArt("bike", false);
    $("previewText").textContent = "信件已密封，十年后凭小卡或姓名和生日取信。";
    updateTimer();
  } catch (error) {
    await animation;
    if (epoch !== draftEpoch) return;
    $("sealTitle").textContent = "密封未完成。";
    $("sealStatus").textContent = error.message + " 请重试同一次密封。";
    $("sealRetry").hidden = false;
    $("editBtn").hidden = !!pending;
    $("kioskNotice").hidden = false;
    resetKioskTimer();
  } finally {
    setBusy(false);
  }
}

function syncClock(now) { serverClock = now - performance.now(); }
function serverTime() { return serverClock + performance.now(); }
const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23",
});
function stamp(ms) { return timeFormat.format(ms); }
function countdown(opensAt) {
  const seconds = Math.max(0, Math.ceil((opensAt - serverTime()) / 1000));
  const hours = Math.floor(seconds / 3600).toLocaleString("zh-CN");
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  return hours + " 小时 · " + minutes + " 分 · " + String(seconds % 60).padStart(2, "0") + " 秒";
}
function setSealedDetails(result, prepared) {
  sealedId = result.id;
  sealedDate = new Date(result.savedAt);
  revealedTarget = new Date(result.opensAt);
  sealedCover = prepared.cover;
  $("reunionDate").textContent = "启封　" + stamp(result.opensAt);
  $("sealTime").textContent = "封存　" + stamp(result.savedAt) + "（北京时间）";
  const token = b64(prepared.secret).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  const url = (result.publicOrigin || location.origin) + "/retrieve#" + result.id + "." + token;
  $("cardLink").value = url;
  $("readLink").href = url;
  const connected = !!result.publicOrigin;
  $("writeTagBtn").disabled = !connected || !("NDEFReader" in window);
  $("nfcStatus").textContent = !connected ? "本机演示链接仅供本机碰卡测试。实体卡需先配置可访问的 HTTPS 取信站点。"
    : !("NDEFReader" in window) ? "浏览器不支持直接写卡，可导出 NDEF 交给写卡器。"
    : "请准备一张空白 NFC 卡。";
  updateCountdown();
}
function updateCountdown() {
  if (revealedTarget) $("futureCountdown").textContent = countdown(revealedTarget);
  for (const node of document.querySelectorAll("[data-opens]")) {
    const opens = Number(node.dataset.opens);
    node.textContent = opens > serverTime() ? countdown(opens) : "时间已到，请重新核对";
  }
}
setInterval(updateCountdown, 1000);
async function writeTag() {
  if (writingTag || !sealedId || $("writeTagBtn").disabled) return;
  const controller = writingTag = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  $("writeTagBtn").disabled = true;
  $("nfcStatus").textContent = "请将空白 NFC 卡贴近设备…";
  try {
    await new NDEFReader().write({records:[{recordType:"url", data:$("cardLink").value}]},
      {overwrite:false, signal:controller.signal});
    $("nfcStatus").textContent = "已写入 NFC，请收好你的卡。";
  } catch {
    $("nfcStatus").textContent = "写卡未完成。请检查授权、卡片容量及空白状态后重试。";
  } finally {
    clearTimeout(timeout);
    writingTag = null;
    $("writeTagBtn").disabled = false;
  }
}
function downloadTag() {
  if (!sealedId || stage !== 4) return;
  // One NDEF well-known URI record, URL prefix code 0 (unabbreviated).
  const url = encoder.encode($("cardLink").value);
  const size = url.length + 1;
  const header = size < 256 ? [0xd1,1,size] : [0xc1,1,0,0,size >> 8,size & 255];
  const blob = new Blob([new Uint8Array([...header,0x55,0]), url],{type:"application/octet-stream"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "NFC-" + sealedId.slice(0,8) + ".ndef";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}
function makeNfcCard() {
  if (!sealedId || !revealedTarget || !sealedDate || !sealedCover || stage !== 4) return;
  const canvas = $("nfcCard");
  const ctx = canvas.getContext("2d");
  const date = d => stamp(d).slice(0,10).replaceAll("/",".");
  ctx.save();
  ctx.drawImage(sealedCover, 0, 0, 860, 387);
  ctx.fillStyle = "#1e4037";
  ctx.fillRect(0, 387, 860, 153);
  ctx.fillStyle = "#fff8e5";
  ctx.font = "700 52px 'Songti SC', serif";
  ctx.fillText("十年之后", 38, 462);
  ctx.font = "500 18px system-ui, sans-serif";
  ctx.fillStyle = "#ecd5a7";
  ctx.fillText("MARK印  /  TIME CAPSULE", 41, 503);
  ctx.strokeStyle = "#ecd5a773";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(308, 424); ctx.lineTo(308, 504); ctx.stroke();
  ctx.fillStyle = "#fff8e5";
  ctx.font = "500 28px system-ui, sans-serif";
  ctx.fillText(date(sealedDate) + "   →   " + date(revealedTarget), 350, 460, 375);
  ctx.font = "20px monospace";
  ctx.fillStyle = "#d4ddcc";
  ctx.fillText("No. " + sealedId.slice(0, 8).toUpperCase(), 351, 503);
  ctx.strokeStyle = ctx.fillStyle = "#ecd5a7";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  for (const radius of [14, 26, 38]) {
    ctx.beginPath(); ctx.arc(770, 445, radius, -0.82, 0.82); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(770, 445, 4, 0, Math.PI * 2); ctx.fill();
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("NFC", 767, 503);
  ctx.restore();
  $("nfcCardPane").hidden = false;
  $("makeCardBtn").textContent = "NFC 小卡已生成";
  $("nfcCardPane").scrollIntoView({block: "nearest"});
}
function downloadNfcCard() {
  if (!sealedId) return;
  const link = document.createElement("a");
  link.href = $("nfcCard").toDataURL("image/png");
  link.download = "十年之后-NFC-" + sealedId.slice(0, 8) + ".png";
  link.click();
}

function clearReader() {
  selectedLetter = null;
  $("readerMessage").replaceChildren();
  $("openedPaper").hidden = true;
  $("readLetter").textContent = "";
  $("readOriginals").replaceChildren();
  $("readOriginalsDetails").hidden = true;
  $("readOriginalsDetails").open = false;
  $("readYear").textContent = "";
  $("readDate").textContent = "";
  $("openedArt").getContext("2d").clearRect(0, 0, $("openedArt").width, $("openedArt").height);
  $("unlockPass").value = "";
  $("legacyUnlock").hidden = true;
  $("unlockPane").hidden = true;
  $("lockBtn").hidden = true;
  feedback("", false, "readError");
}
function resetKioskTimer() {
  clearTimeout(kioskTimer);
  if (stage === 4 || (retrievePage && (!$("matches").hidden || !$("reader").hidden || $("findName").value || $("findBirth").value))) {
    kioskTimer = setTimeout(() => location.replace(retrievePage ? "/retrieve" : "/"),120000);
  } else if (stage === 1 || stage === 2 || (stage === 3 && !$("sealRetry").hidden)) {
    kioskTimer = setTimeout(() => location.replace("/"),300000);
  }
}
function node(type, text, className = "") {
  const el = document.createElement(type);
  el.textContent = text;
  el.className = className;
  return el;
}
let archiveRequest=0, archiveIndex=1;
async function loadArchive(page=1) {
  const ticket=++archiveRequest;
  $("archivePages").hidden=true;
  $("reloadArchive").disabled = true;
  $("archiveStatus").textContent = "正在加载…";
  $("archiveList").replaceChildren();
  $("oldCount").textContent = "";
  $("archiveCount").textContent = "封存记录";
  try {
    const params=new URLSearchParams({page,state:$("archiveState").value});
    const number=$("archiveNumber").value.trim();
    if(number)params.set("number",number);
    const data = await api("/api/archive?"+params);
    if(ticket!==archiveRequest)return;
    if(data.hosted){
      document.querySelectorAll('a[href="/retrieve"]').forEach(a=>a.remove());
      document.querySelector('.brand').href='/archive';
    }
    archiveIndex=data.page;
    $("archivePages").hidden=data.pages<=1;
    $("prevArchive").disabled=data.page<=1;
    $("nextArchive").disabled=data.page>=data.pages;
    $("archivePage").textContent=data.page+" / "+data.pages;
    $("archiveList").start=data.matches-(data.page-1)*25;
    $("archiveCount").textContent = "封存记录 · " + (data.total + data.legacy) + " 封";
    $("archiveStatus").textContent = "定时信件 " + data.total + " 封，已到期 " + data.readyCount + " 封。匹配 " + data.matches + " 封。";
    $("oldCount").textContent = "另有旧版存档 " + data.legacy + " 封。未记录封存时间的旧信保持锁定。";
    for (const row of data.letters) {
      const line = node("li","");
      const label = node("div","","archive-number");
      label.append(node("strong",row.ready ? "已到期" : "密封中"),node("small","No. " + row.number));
      const dates = node("div","","archive-date");
      dates.append(node("span","封存　" + stamp(row.savedAt)), node("span","启封　" + stamp(row.opensAt)));
      line.append(label,dates);
      $("archiveList").append(line);
    }
  } catch (err) {
    if(ticket===archiveRequest)$("archiveStatus").textContent=err.status===400?err.message:"后台暂时不可用，请刷新重试。";
  } finally { if(ticket===archiveRequest)$("reloadArchive").disabled=false; }
}

function resetLookup() {
  ++readEpoch;
  clearReader();
  clearCredentials("find");
  $("lookupBtn").disabled = false;
  $("matches").hidden = true;
  $("matchList").replaceChildren();
  $("lookupStatus").hidden = true;
  $("lookupForm").hidden = false;
  $("reader").hidden = true;
  $("retrieve").hidden = false;
  resetKioskTimer();
}
async function lookupLetters(event) {
  event.preventDefault();
  const input = credentials("find");
  if (!input || $("lookupBtn").disabled) return;
  const epoch = ++readEpoch;
  $("lookupBtn").disabled = true;
  $("lookupStatus").hidden = false;
  $("lookupStatus").textContent = "正在查询…";
  try {
    const root = await makeRoot(input);
    const result = await api("/api/capsules/lookup",{lookup:b64(await tag(root,"lookup"))});
    if (epoch !== readEpoch) return;
    syncClock(result.now);
    clearCredentials("find");
    if (!result.letters.length) {
      $("lookupStatus").textContent = "未找到匹配的信件，请核对姓名和生日。";
      return;
    }
    $("lookupForm").hidden = true;
    $("lookupStatus").hidden = true;
    $("matches").hidden = false;
    $("matchCount").textContent = "查到 " + result.letters.length + " 封信";
    for (const row of result.letters) {
      const entry = node("article","","match-row");
      const status = node("strong",row.ready ? "已到启封时间" : "未到启封时间");
      const check = node("button",row.ready ? "前往取信 →" : "查看倒计时 →","secondary");
      const label = node("div","","receipt");
      label.append(status,node("span","封存　" + stamp(row.savedAt)),node("span","启封　" + stamp(row.opensAt)));
      entry.append(label,check);
      check.onclick = async () => {
        check.disabled = true;
        try {
          const secret = await tag(root,"letter/" + row.id);
          if (epoch === readEpoch) await checkReader(row.id,secret,"姓名和生日");
        } finally { check.disabled = false; }
      };
      $("matchList").append(entry);
    }
    $("matchCount").focus();
    resetKioskTimer();
  } catch (error) {
    if (epoch === readEpoch) $("lookupStatus").textContent = error.status ? error.message : "查询失败，请检查网络后重试。";
  } finally {
    if (epoch === readEpoch) $("lookupBtn").disabled = false;
  }
}
async function checkReader(id, secret, source) {
  const epoch = ++readEpoch;
  clearReader();
  $("matchList").replaceChildren();
  $("matches").hidden = true;
  $("reader").hidden = false;
  $("retrieve").hidden = true;
  $("readSource").textContent = source;
  $("readerTitle").textContent = "正在核对时间…";
  $("readerTitle").focus();
  resetKioskTimer();
  try {
    const auth = secret ? {id, proof:await cardProof(secret)} : {id,legacy:true};
    const result = await api("/api/capsules/status",auth);
    if (epoch !== readEpoch) return;
    syncClock(result.now);
    if (result.opensAt == null) {
      $("readerTitle").textContent = "旧信仍在密封中";
      $("readerMessage").textContent = "缺少可信的封存时间，无法核对十年期限。";
      return;
    }
    $("readerMessage").append(node("span","封存　" + stamp(result.savedAt)),node("span","启封　" + stamp(result.opensAt)));
    if (!result.ready) {
      $("readerTitle").textContent = "还没到拆信的时候。";
      const timer = node("strong",countdown(result.opensAt),"read-clock");
      timer.setAttribute("aria-live","off");
      timer.dataset.opens = result.opensAt;
      const refresh = node("button","重新核对时间","secondary");
      refresh.onclick = () => checkReader(id,secret,source);
      $("readerMessage").append(timer,refresh);
      return;
    }
    selectedLetter = {auth,secret};
    $("readerTitle").textContent = "十年之约，今天可以拆信了。";
    $("unlockPane").hidden = false;
  } catch (error) {
    if (epoch !== readEpoch) return;
    $("readerTitle").textContent = "无法核对这封信";
    $("readerMessage").textContent = error.status ? error.message : "请检查网络，重新碰卡或查询。";
  }
}
async function unlock() {
  if (busy || !selectedLetter) return;
  const {auth,secret} = selectedLetter;
  const epoch = readEpoch;
  setBusy(true);
  try {
    const sealed = await api("/api/capsules/open",auth);
    if (epoch !== readEpoch) return;
    let key, params;
    if (secret) {
      key = await letterKey(secret);
      params = letterParams(auth.id,bytes(sealed.iv));
    } else {
      if (!sealed.deviceBound && $("unlockPass").value.length < 8) {
        $("legacyUnlock").hidden = false;
        $("unlockPass").focus();
        return feedback("请输入旧版密封口令。",false,"readError");
      }
      key = sealed.deviceBound ? await deviceKey(auth.id,sealed.owner) : await derive($("unlockPass").value,bytes(sealed.salt));
      params = {name:"AES-GCM", iv:bytes(sealed.iv), additionalData:aad(auth.id,sealed.owner,sealed.deviceBound ? DEVICE_MODE : "")};
    }
    const plaintext = await crypto.subtle.decrypt(params,key,bytes(sealed.ciphertext));
    const content = JSON.parse(decoder.decode(plaintext));
    if (epoch !== readEpoch || typeof content.letter !== "string") throw new Error();
    const storedImage = await storedArtwork(content);
    if (epoch !== readEpoch) return;
    $("readLetter").textContent = content.letter;
    if (Array.isArray(content.transcript) &&
        content.transcript.every(entry => entry && typeof entry.question === "string" && typeof entry.answer === "string")) {
      renderTranscript($("readOriginals"),content.transcript);
      $("readOriginalsDetails").hidden = false;
    }
    $("readYear").textContent = "致 " + stamp(sealed.opensAt).slice(0,4) + " 年";
    $("readDate").textContent = stamp(sealed.savedAt);
    paintImage($("openedArt"),storedImage);
    $("unlockPass").value = "";
    $("unlockPane").hidden = true;
    $("openedPaper").hidden = false;
    $("lockBtn").hidden = false;
    feedback("",false,"readError");
    $("readerTitle").textContent = "你好，未来的自己。";
    $("readerTitle").focus();
    selectedLetter = null;
    resetKioskTimer();
  } catch (error) {
    if (epoch === readEpoch) feedback(error.status ? error.message : "无法解锁，请核对凭证。旧信需要原浏览器或原口令。",false,"readError");
  } finally { setBusy(false); }
}
async function openStation() {
  const fragment = location.hash.slice(1);
  if (location.hash || oldId) history.replaceState(null,"","/retrieve");
  if (oldId) return checkReader(oldId,null,"旧版小卡");
  if (fragment) {
    const match = /^([a-f0-9]{32})\.([a-zA-Z0-9_-]{43})$/.exec(fragment);
    if (match) {
      const secret = bytes(match[2].replaceAll("-","+").replaceAll("_","/") + "=");
      return checkReader(match[1],secret,"NFC 小卡");
    }
    feedback("小卡链接不完整，可改用姓名和生日查询。",false,"globalStatus");
  }
  resetLookup();
}

function drawArt(canvas, theme) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.save();
  ctx.scale(w / 800, h / 360);
  const bike = theme === "bike";
  const palette = bike ? ["#f7dcaa", "#f4bd8a", "#a6b2a1", "#758f82", "#496e62", "#e9c394"] :
    ["#e8e9c7", "#efdfae", "#b9c5a1", "#93aa87", "#547e67", "#dfd0a4"];
  const gradient = ctx.createLinearGradient(0,0,0,360);
  gradient.addColorStop(0,palette[0]); gradient.addColorStop(1,palette[1]);
  ctx.fillStyle=gradient;ctx.fillRect(0,0,800,360);
  function circle(x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
  function hill(color, points){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-10,360);ctx.lineTo(-10,points[0][1]);for(const p of points){ctx.bezierCurveTo(...p);}ctx.lineTo(810,360);ctx.closePath();ctx.fill();}
  circle(bike ? 598 : 175, 95, 48, "#ffecbb");
  hill(palette[2],[[100,150,155,105,260,146],[390,205,525,119,650,135],[730,145,760,160,810,146]]);
  hill(palette[3],[[120,217,212,166,314,215],[400,260,560,178,664,205],[718,219,772,208,810,200]]);
  hill(palette[4],[[112,278,198,226,304,253],[408,279,527,218,660,257],[710,267,772,265,810,251]]);
  ctx.fillStyle=palette[5];ctx.beginPath();ctx.moveTo(370,360);ctx.bezierCurveTo(500,310,600,284,511,254);ctx.bezierCurveTo(480,244,487,239,507,233);ctx.bezierCurveTo(453,239,451,250,483,266);ctx.bezierCurveTo(540,297,350,329,278,360);ctx.closePath();ctx.fill();
  let seed=theme==="bike"?42:78;
  function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
  for(let i=0;i<80;i++){
    const x=rand()*800,y=260+rand()*98;
    if(x>290&&x<570&&y>300)continue;
    ctx.strokeStyle=i%2?"#c3c498":"#496b58";ctx.lineWidth=1+rand()*1.5;
    ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x-5,y-10,x-8+rand()*16,y-13-rand()*10);ctx.stroke();
    if(!bike&&i%3===0)circle(x-5,y-19,2.5,"#e9bd75");
  }
  if(bike){
    ctx.strokeStyle="#394c47";ctx.lineWidth=4;ctx.lineCap="round";ctx.lineJoin="round";
    const wheel1=[296,299],wheel2=[398,299],seat=[325,248],pedal=[346,299],steer=[382,250];
    for(const [x,y] of [wheel1,wheel2]){ctx.beginPath();ctx.arc(x,y,26,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;for(let j=0;j<8;j++){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+25*Math.cos(j*Math.PI/4),y+25*Math.sin(j*Math.PI/4));ctx.stroke();}ctx.lineWidth=4;}
    ctx.beginPath();ctx.moveTo(...wheel1);ctx.lineTo(...seat);ctx.lineTo(...pedal);ctx.lineTo(...wheel1);ctx.moveTo(...seat);ctx.lineTo(...steer);ctx.lineTo(...pedal);ctx.moveTo(...steer);ctx.lineTo(...wheel2);ctx.moveTo(...steer);ctx.lineTo(375,236);ctx.lineTo(390,235);ctx.moveTo(314,244);ctx.lineTo(334,244);ctx.stroke();circle(...pedal,7,"#394c47");
  } else {
    for(let i=0;i<12;i++){const x=110+i*52,y=245+Math.sin(i)*12;ctx.strokeStyle="#a1b08c";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y+25);ctx.quadraticCurveTo(x-16,y+9,x-21,y);ctx.stroke();circle(x-21,y,3,"#f3d9a1");}
  }
  for(let j=0;j<1300;j++){ctx.fillStyle=j%2?"rgba(255,250,230,.12)":"rgba(84,73,54,.04)";ctx.fillRect(rand()*800,rand()*360,1+rand()*3,1+rand()*2);}
  ctx.restore();
}

$("archiveFilters").onsubmit=event=>{event.preventDefault();loadArchive()};
$("archiveFilters").onreset=()=>queueMicrotask(()=>loadArchive());
$("prevArchive").onclick=()=>loadArchive(archiveIndex-1);
$("nextArchive").onclick=()=>loadArchive(archiveIndex+1);
$("reloadArchive").onclick=()=>loadArchive(archiveIndex);
$("remindBtn").onclick=()=>{
  if(stage!==4||!revealedTarget||!sealedDate)return;
  const utc=d=>d.toISOString().replace(/[-:]/g,"").replace(/\.\d+Z$/,"Z");
  // A calendar may sync to other devices. Never include a lookup tag, name or card URL.
  const rows=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//SAIG//Reunion//ZH","BEGIN:VEVENT",
    "UID:"+crypto.randomUUID()+"@reunion.invalid","DTSTAMP:"+utc(new Date()),
    "DTSTART:"+utc(revealedTarget),"DURATION:PT15M","SUMMARY:十年之约 · 取信",
    "BEGIN:VALARM","TRIGGER:PT0S","ACTION:DISPLAY","DESCRIPTION:启封时间到了",
    "END:VALARM","END:VEVENT","END:VCALENDAR",""];
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([rows.join("\r\n")],{type:"text/calendar;charset=utf-8"}));
  link.download="十年之约.ics";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
$("lookupForm").onsubmit = lookupLetters;
$("clearLookup").onclick = () => { resetLookup(); $("findName").focus(); };
$("writeTagBtn").onclick = writeTag;
$("downloadTagBtn").onclick = downloadTag;
const today = new Date();
const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0,10);
for (const prefix of ["seal","find"]) {
  $(prefix + "Birth").max = localDate;
  for (const suffix of ["Name","Birth"]) {
    const id = prefix + suffix;
    $(id).oninput = () => fieldMessage(id);
  }
}
for (const type of ["pointerdown","keydown","input","scroll"]) window.addEventListener(type, resetKioskTimer, {passive:true});
$("startBtn").onclick = () => start("write");
$("speakBtn").onclick = () => start("voice");
$("sampleBtn").onclick = loadSample;
$("micBtn").onclick = toggleVoice;
$("readQuestionBtn").onclick = readQuestion;
$("generateBtn").onclick = generateLetter;
$("generateImageBtn").onclick = generateContentImage;
$("localDraftBtn").onclick = localDraft;
$("answer").addEventListener("input",answerChanged);
$("answer").addEventListener("keydown", event => {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing || event.repeat) return;
  event.preventDefault();
  if (!$("nextBtn").disabled) advance(false);
});
const stackedReview = window.matchMedia("screen and (max-width: 860px)");
function syncPreviewLinks() {
  $("previewBtn").hidden = $("returnBtn").hidden = !stackedReview.matches;
}
syncPreviewLinks();
stackedReview.addEventListener("change", syncPreviewLinks);
$("previewBtn").onclick = () => {
  $("returnBtn").focus({preventScroll: true});
  $("previewPanel").scrollIntoView({block: "start"});
};
$("returnBtn").onclick = () => {
  $("previewBtn").focus({preventScroll: true});
  $("reviewPane").scrollIntoView({block: "start"});
};
$("nextBtn").onclick = () => advance(false);
$("skipBtn").onclick = () => advance(true);
$("backBtn").onclick = () => { if (questionIndex > 0) showQuestion(questionIndex - 1); };
$("letter").addEventListener("input", letterChanged);
$("reviseBtn").onclick = () => showQuestion(0);
$("toSealBtn").onclick = toSeal;
$("editBtn").onclick = () => { if (!busy && !pending) { showStage(2); refreshPreview(); } };
$("retrySealBtn").onclick = seal;
$("newBtn").onclick = () => { history.replaceState(null, "", location.pathname); clearDraft(); $("timerBox").hidden = false; };
$("makeCardBtn").onclick = makeNfcCard;
$("downloadCardBtn").onclick = downloadNfcCard;
$("copyBtn").onclick = async () => {
  try { await navigator.clipboard.writeText($("cardLink").value); feedback("链接已复制。", true); }
  catch {
    $("cardLink").type = "text";
    $("cardLink").select();
    $("cardLink").onblur = () => { $("cardLink").type = "password"; };
    feedback("请手动复制已选中的链接，离开输入框后会重新隐藏。", true);
  }
};
$("unlockBtn").onclick = unlock;
$("unlockPass").addEventListener("keydown", (event) => { if (event.key === "Enter") unlock(); });
$("lockBtn").onclick = () => { resetLookup(); $("findName").focus(); };
for (const button of document.querySelectorAll("[data-art]")) {
  button.onclick = () => {
    if (button.dataset.art === "qwen" && !generatedImage) generateContentImage();
    else setArt(button.dataset.art);
  };
}
for(const button of document.querySelectorAll("[data-abandon]")) button.onclick = () => {
  if (!busy) { clearDraft(); feedback("草稿已放弃，未确认内容没有保存。", true); }
};
async function loadLetterConfig() {
  const config = await api("/api/letter-config");
  hostedLetter = !!config.hosted;
  if(config.hosted){
    document.querySelector('.key-setup .hint').textContent='请用虚构署名和生日。取信时须登录同一个受邀账号，并使用这两项或小卡。';
    document.querySelector('#donePane .muted').firstChild.textContent='十年后用同一受邀账号取信。';
    $('speakBtn').hidden=true;
  }
  baseQuestions = config.questions;
  followUps = config.followUps || [];
  questions = [...baseQuestions];
  sampleAnswers = config.sample;
  maxAnswer = config.maxAnswer;
  answers = questions.map(() => "");
  $("answer").maxLength = maxAnswer;
  cloudAvailable = config.cloud.available;
  localLetterAvailable = !!config.localLetter?.available;
  cloudImageAvailable = cloudAvailable && !!config.image?.available;
  localImageAvailable = !!config.localImage?.available;
  preparingLocalImage = !localImageAvailable && config.localImage?.preferred !== false;
  imageAvailable = localImageAvailable;
  localVoiceAvailable = !!config.localVoice?.asr;
  voiceSource = config.localVoice?.tts || voiceSource;
  syncReviewControls();
  refreshPreview();
  for (const button of [$("startBtn"), $("speakBtn")]) {
    button.disabled = false;
    if (!button.getAnimations) continue;
    // Rehearse each gesture once without delaying clicks or the first voice prompt.
    button.classList.add("preview-motion");
    const motions = button.getAnimations({subtree:true});
    Promise.allSettled(motions.map(motion => motion.finished))
      .then(() => button.classList.remove("preview-motion"));
  }
}
for(const canvas of document.querySelectorAll("[data-illustration]")) drawArt(canvas, canvas.dataset.illustration);
setDates();
refreshPreview();
if (archivePage || retrievePage) {
  document.body.classList.replace("home-page",archivePage ? "archive-page" : "read-page");
  $("writeWorkspace").hidden = true;
  $("timerBox").hidden = true;
  $("title").textContent = archivePage ? "信件后台" : "十年之后 · 取信";
  $("subtitle").textContent = archivePage ? "仅显示存档状态与时间戳，无法提前拆信。" : "封存满十年才能拆信，以后台记录的北京时间为准。";
  document.title = archivePage ? "信件后台 · 十年之后" : "取信官网 · 十年之后";
  if (archivePage) {
    $("archive").hidden = false;
    loadArchive();
  } else {
    openStation();
    window.addEventListener("hashchange", () => { if (location.hash) openStation(); });
  }
} else {
  loadLetterConfig().catch(() => feedback("无法连接本机服务，请检查网页服务。",false,"globalStatus"));
}
window.addEventListener("pagehide", () => {
  ++readEpoch;
  if (retrievePage) resetLookup();
  else if (!archivePage) clearDraft();
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
// The SVG is both the finished, still illustration and the path followed by the nib.
function animateLetterSketch() {
  const canvas = $("inkDust");
  const sketch = canvas.parentElement;
  const ctx = canvas.getContext("2d");
  if (!ctx || !window.IntersectionObserver) return;
  const motion = matchMedia("screen and (prefers-reduced-motion: no-preference)");
  const clamp = n => Math.min(1, Math.max(0, n));
  const smooth = n => n * n * (3 - 2 * n);
  const random = Math.random;
  const timings = [[.36,1.52], [1.96,3.65], [4.12,5.4], [5.98,6.94]];
  const ink = [];
  const lines = Array.from(sketch.querySelectorAll(".ink-lines path"), (path, index) => {
    const [start,end] = timings[index];
    const length = path.getTotalLength();
    const count = Math.ceil(length * 2.3);
    const points = [];
    for (let i = 0; i <= count; i++) {
      const f = i / count;
      const p = path.getPointAtLength(length * f);
      points.push(p);
      ink.push({
        x:p.x + random() - .5, y:p.y + random() - .5, radius:.55 + random() * .7,
        land:start + (end - start) * f, release:7.78 + random() * .48 + index * .13,
        drift:random() * 2 - 1, lift:random() * 55,
      });
    }
    return {start,end,points};
  });
  // The barbs taper towards both ends. Leave a narrow gap along the curved shaft.
  const feather = Array.from({length:590}, () => {
    const f = random();
    const side = random() < .5 ? -1 : 1;
    const width = Math.sin(Math.PI * f) ** .86 * (1.3 - .65 * f) * (side < 0 ? 10 : 13);
    const spread = width * random();
    const s = 15 + f * 70;
    const notch = (side < 0 && f > .33 && f < .39) || (side > 0 && f > .54 && f < .6);
    return {
      x:s + spread, y:-6 * Math.sin(s / 85 * Math.PI) + side * (spread + 1.5),
      radius:.48 + random() * .84, opacity:notch ? .1 : .5 + random() * .5,
      dx:random() * 78 - 28, dy:random() * 66 - 33, phase:random() * Math.PI * 2,
    };
  });

  function nibAt(time) {
    let last = {x:125,y:53};
    let previous = 0;
    for (const {start,end,points} of lines) {
      if (time < start) {
        const t = (time - previous) / (start - previous);
        const f = smooth(t);
        return {
          x:last.x + (points[0].x - last.x) * f,
          y:last.y + (points[0].y - last.y) * f - Math.sin(t * Math.PI) * 11,
        };
      }
      if (time <= end) return points[Math.round((points.length - 1) * (time - start) / (end - start))];
      last = points[points.length - 1];
      previous = end;
    }
    const lift = smooth(clamp((time - previous) / .88));
    return {x:last.x + 28 * lift, y:last.y - 15 * lift};
  }
  function dot(x,y,r,alpha) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI * 2);
    ctx.fill();
  }
  const paper = sketch.querySelector(".sheet-fill");
  let tone, graphite, surface;
  function draw(time) {
    ctx.clearRect(0,0,400,184);
    if (tone !== document.documentElement.dataset.saigTone) {
      tone = document.documentElement.dataset.saigTone;
      graphite = getComputedStyle(sketch).color;
      surface = getComputedStyle(paper).fill;
    }
    ctx.fillStyle = graphite;
    const tip = nibAt(time);
    for (const p of ink) {
      const before = (p.land - time) / .66;
      const after = (time - p.release) / 1.14;
      if (before >= 1 || after >= 1) continue;
      if (before > 0) {
        // A curl of loose graphite converges at the moving nib.
        const curl = before * (42 + p.lift);
        dot(tip.x + curl * (p.drift - .4), tip.y + curl * .38 * Math.sin(p.lift + 4 * before),
          p.radius * 1.24, (1 - before) * .86);
      } else if (after > 0) {
        const drift = after ** 1.6;
        const arc = Math.sin(Math.PI * drift);
        dot(p.x + drift * (372 - p.x) + arc * p.drift * 34, p.y + drift * (48 - p.y) - arc * (p.lift - 19),
          p.radius * (1 - .38 * after), .84 * (1 - after * after));
      } else {
        dot(p.x,p.y,p.radius,.86);
      }
    }
    const scatter = 1 - smooth(clamp(Math.min(time / .45, (7.92 - time) / .92)));
    if (scatter === 1) return;
    ctx.save();
    ctx.translate(tip.x,tip.y);
    ctx.rotate(-Math.min(.78 + Math.sin(time * 6) * .055, (tip.y - 5) / 89));
    ctx.globalAlpha = 1 - scatter;
    // Keep the moving shaft legible as it passes the edges of the stationery.
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.moveTo(12,-3);
    ctx.bezierCurveTo(35,-29,62,-15,85,0);
    ctx.bezierCurveTo(62,6,45,16,12,-3);
    ctx.fill();
    ctx.fillStyle = graphite;
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.quadraticCurveTo(3,-5,15,-5);
    ctx.quadraticCurveTo(46,-10,83,0);
    ctx.quadraticCurveTo(44,-8,15,-3);
    ctx.closePath();
    ctx.fill();
    for (const p of feather) {
      const d = scatter + .065 * (1 + Math.sin(p.phase + time * 3)) ** 2 * (1 - p.opacity);
      dot(p.x + d * p.dx, p.y + d * p.dy, p.radius, (1 - scatter) * p.opacity);
    }
    ctx.restore();
  }

  let visible = false, frame = 0, start = 0, last = 0;
  function tick(now) {
    if (!start) start = now;
    if (now - last >= 1000 / 45) {
      draw(((now - start) / 1000) % 9.8);
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    const run = visible && !document.hidden && motion.matches;
    if (run && !frame) {
      ctx.setTransform(canvas.width / 400,0,0,canvas.height / 184,0,0);
      canvas.hidden = false;
      start = last = 0;
      frame = requestAnimationFrame(tick);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      canvas.hidden = true;
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(sketch);
  document.addEventListener("visibilitychange",sync);
  motion.addEventListener("change",sync);
}
if (!retrievePage && !archivePage) animateLetterSketch();
