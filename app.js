"use strict";
const G = window.SliceGeometry;
const $ = (id) => document.getElementById(id);
const S = G.SIZE;
const SVG = "http://www.w3.org/2000/svg";
const models = [];
let active, drag, mode = "select", exporting = false;
const selectedLines = new Set();
const layer = $("overlay");
const notify = (text = "") => { $("notice").textContent = text; };

function endpoint(axis, point) {
  return axis === "v" ? { p: point.x, along: point.y } : { p: point.y, along: point.x };
}

function measure(event) {
  const rect = layer.getBoundingClientRect();
  return {
    x: G.clamp((event.clientX - rect.left) * S / rect.width),
    y: G.clamp((event.clientY - rect.top) * S / rect.height),
    tx: Math.ceil(16 * S / rect.width), ty: Math.ceil(16 * S / rect.height)
  };
}

function svg(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function drawLine(s, cssClass, index) {
  const [x1, y1, x2, y2] = s.axis === "v" ? [s.p, s.a, s.p, s.b] : [s.a, s.p, s.b, s.p];
  const attributes = { x1, y1, x2, y2, class: cssClass };
  if (index !== undefined) Object.assign(attributes, {
    "data-line": index, tabindex: 0, role: "button",
    "aria-pressed": String(selectedLines.has(index)),
    "aria-label": (s.axis === "h" ? "橫線 " : "直線 ") + (index + 1)
  });
  layer.append(svg("line", attributes));
}

function redrawBoard() {
  layer.replaceChildren();
  if (!active) return;
  const lines = drag?.preview ?? active.lines;
  const parts = G.regions(lines) ?? active.regions;
  for (const r of parts) {
    layer.append(svg("rect", {
      x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0,
      class: active.selected.has(r.key) ? "region selected" : "region", "data-piece": r.key
    }));
  }
  lines.forEach((s, i) => {
    drawLine(s, selectedLines.has(i) ? "cut-line is-selected" : "cut-line");
    if (mode === "select" || mode === "multi") drawLine(s, "line-hit " + s.axis, i);
  });
  if (drag?.draft) drawLine(drag.draft, "draft");
  const label = $("center-label");
  label.hidden = !drag?.guide;
  if (drag?.guide) {
    label.dataset.axis = drag.guide;
    drawLine({ axis: drag.guide, p: S / 2, a: 0, b: S }, "alignment-guide");
  }
}

function updateDownload() {
  const count = models.reduce((sum, img) => sum + img.selected.size, 0);
  $("download").disabled = exporting || count === 0;
  $("download").textContent = exporting ? "正在準備…" : count > 1 ? "下載選取區塊（ZIP）" : "下載已選區塊";
  $("download-count").textContent = "已選 " + count + " 塊";
}

function renderPieces() {
  if (!active) return;
  const list = document.createElement("div");
  list.className = "pieces-list";
  active.regions.forEach((region, index) => {
    const label = document.createElement("label");
    label.className = "piece";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = active.selected.has(region.key);
    input.onchange = () => toggle(region.key, input.checked, false);
    const name = document.createElement("span");
    name.textContent = "區塊 " + (index + 1);
    const dimensions = document.createElement("small");
    const crop = G.pixels(region, active.image.naturalWidth, active.image.naturalHeight);
    dimensions.textContent = crop.w + " × " + crop.h;
    label.append(input, name, dimensions);
    list.append(label);
  });
  $("pieces").replaceChildren(list);
  $("piece-count").textContent = active.regions.length;
}

function renderLibrary() {
  const list = document.createElement("div");
  list.className = "file-list";
  for (const item of models) {
    const button = document.createElement("button");
    button.className = "file-item";
    button.setAttribute("aria-pressed", String(item === active));
    button.title = item.name;
    const thumb = new Image();
    thumb.src = item.url;
    thumb.alt = "";
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = item.name;
    button.append(thumb, name);
    button.onclick = () => selectImage(item);
    list.append(button);
  }
  $("images").replaceChildren(list);
  $("image-count").textContent = models.length;
}

function refresh() {
  redrawBoard();
  renderPieces();
  updateDownload();
  $("undo").disabled = !active?.history.length;
  $("reset").disabled = !active?.lines.length;
  $("apply-all").disabled = models.length < 2;
  $("distribute").hidden = mode !== "multi" && !selectedLines.size;
  $("distribute").disabled = selectedLines.size < 3;
  $("line-count").hidden = mode !== "multi" && !selectedLines.size;
  $("line-count").textContent = selectedLines.size ? "已選 " + selectedLines.size + " 條" : "點線條可多選";
}

function selectImage(item) {
  active = item;
  drag = null;
  selectedLines.clear();
  $("empty").hidden = true;
  $("art").hidden = false;
  $("controls").hidden = false;
  $("selection-tools").hidden = false;
  $("photo").src = item.url;
  $("photo").style.aspectRatio = item.image.naturalWidth + " / " + item.image.naturalHeight;
  $("art").style.maxWidth = Math.min(820, 520 * item.image.naturalWidth / item.image.naturalHeight) + "px";
  $("dimensions").textContent = item.image.naturalWidth + " × " + item.image.naturalHeight + " px";
  setMode("select");
  notify();
  renderLibrary();
  refresh();
}

async function decode(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("Invalid dimensions");
    return { name: file.name, image: img, url, lines: [], regions: G.regions([]), selected: new Set(), history: [] };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

async function addFiles(files) {
  if (!files.length) return;
  notify("正在讀取圖片…");
  const decoded = await Promise.all([...files].map(decode));
  const valid = decoded.filter(Boolean);
  models.push(...valid);
  if (valid.length) selectImage(valid[0]);
  if (valid.length !== decoded.length) notify("有 " + (decoded.length - valid.length) + " 張圖片無法開啟，請使用瀏覽器支援的圖片格式。");
}

function toggle(key, checked, updateList = true) {
  if (checked) active.selected.add(key);
  else active.selected.delete(key);
  if (updateList) renderPieces();
  redrawBoard();
  updateDownload();
}

function applyLayout(item, lines, keepSelectionByIndex = false) {
  const parts = G.regions(lines);
  if (!parts || parts.some((r) => {
    const { w, h } = G.pixels(r, item.image.naturalWidth, item.image.naturalHeight);
    return !w || !h;
  })) return false;
  item.history.push({ lines: item.lines, regions: item.regions, selected: new Set(item.selected) });
  if (item.history.length > 40) item.history.shift();
  item.selected = new Set(parts.filter((r, i) =>
    item.selected.has(keepSelectionByIndex ? item.regions[i]?.key : r.key)
  ).map((r) => r.key));
  item.lines = lines;
  item.regions = parts;
  return true;
}

function restore() {
  const previous = active?.history.pop();
  if (previous) Object.assign(active, previous);
  selectedLines.clear();
  notify();
  refresh();
}

function setMode(next) {
  mode = next;
  if (mode === "h" || mode === "v") selectedLines.clear();
  $("art").dataset.mode = mode;
  for (const button of document.querySelectorAll("[data-mode]")) {
    if (button.tagName === "BUTTON") button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  $("hint").textContent = {
    select: "點選要下載的區塊，或拖曳線條微調。按住 Shift 點選可多選線條。",
    multi: "點選同方向的線，再拖其中一條即可整組移動。選滿三條就能等距排列。",
    h: "在圖上由左右方向拉線。線頭和線尾會接到圖片邊緣或現有裁切線。",
    v: "在圖上由上下方向拉線。線頭和線尾會接到圖片邊緣或現有裁切線。"
  }[mode];
  refresh();
}

function toggleLine(index) {
  if (selectedLines.has(index)) selectedLines.delete(index);
  else {
    const reference = active.lines[[...selectedLines][0]];
    if (reference && reference.axis !== active.lines[index].axis) {
      notify("請多選同方向的線條。");
      return;
    }
    if ([...selectedLines].some((i) => active.lines[i].p === active.lines[index].p)) {
      notify("請選擇位置不同的線條。");
      return;
    }
    selectedLines.add(index);
  }
  notify();
  refresh();
}

function useCenter(axis, position, point) {
  return G.center(position, (axis === "v" ? point.tx : point.ty) * 0.55);
}

function updateDrag(point) {
  if (!drag) return;
  if (drag.kind === "move") {
    if (drag.pickOnly) return;
    const axis = active.lines[drag.index].axis;
    const delta = endpoint(axis, point).p - drag.startAt;
    const tolerance = (axis === "v" ? point.tx : point.ty) * 0.22;
    if (Math.abs(delta) < tolerance && !drag.moved) return;
    drag.moved = true;
    const positions = drag.indices.map((i) => active.lines[i].p);
    const middle = (Math.min(...positions) + Math.max(...positions)) / 2;
    const center = useCenter(axis, middle + delta, point);
    drag.preview = G.moveGroup(active.lines, drag.indices, center.p - middle);
    const moved = drag.indices.map((i) => drag.preview[i].p);
    drag.guide = center.snapped && Math.min(...moved) + Math.max(...moved) === S ? axis : null;
  } else if (drag.kind === "draw") {
    const start = drag.start;
    const tolerance = mode === "h" ? point.tx : point.ty;
    const end = endpoint(mode, point).along;
    drag.draft = G.draw(active.lines, mode, start.p, start.along, end, tolerance);
    drag.guide = drag.draft && start.p === S / 2 ? mode : null;
  }
  redrawBoard();
}

layer.addEventListener("pointerdown", (event) => {
  if (!active || drag || event.button !== 0) return;
  const point = measure(event);
  if (mode === "select" || mode === "multi") {
    if (event.target.dataset.line !== undefined) {
      const index = Number(event.target.dataset.line);
      const wasSelected = selectedLines.has(index);
      const toggle = event.shiftKey || mode === "multi";
      if (!toggle && !wasSelected) selectedLines.clear();
      drag = {
        kind: "move", index, toggle, pickOnly: event.shiftKey || (toggle && !wasSelected),
        startAt: endpoint(active.lines[index].axis, point).p,
        indices: wasSelected ? [...selectedLines] : [index]
      };
    } else if (mode === "select" && event.target.dataset.piece) {
      drag = { kind: "pick", key: event.target.dataset.piece, x: event.clientX, y: event.clientY };
    }
  } else {
    if (active.lines.length >= 40) {
      notify("每張圖片最多可放 40 條裁切線。");
      return;
    }
    const start = endpoint(mode, point);
    drag = { kind: "draw", start: { ...start, p: useCenter(mode, start.p, point).p } };
  }
  if (drag) {
    notify();
    drag.pointer = event.pointerId;
    layer.setPointerCapture(event.pointerId);
  }
});

layer.addEventListener("pointermove", (event) => {
  if (drag?.pointer === event.pointerId && drag.kind !== "pick") updateDrag(measure(event));
});

function finishDrag(event, cancelled) {
  if (drag?.pointer !== event.pointerId) return;
  if (!cancelled && drag.kind !== "pick") updateDrag(measure(event));
  const result = drag;
  drag = null;
  if (!cancelled) {
    if (result.kind === "pick" && Math.hypot(event.clientX - result.x, event.clientY - result.y) < 10) {
      toggle(result.key, !active.selected.has(result.key));
    }
    if (result.kind === "draw" && result.draft) {
      if (!G.canInsert(active.lines, result.draft) || !applyLayout(active, [...active.lines, result.draft])) {
        notify("這條線與現有裁切線重疊，或切出的區塊太小。");
      }
    }
    if (result.kind === "move") {
      if (result.toggle && !result.moved) toggleLine(result.index);
      if (result.preview && result.preview !== active.lines && !applyLayout(active, result.preview, true)) {
        notify("移動會讓現有區塊失去連接或小於 1 像素。");
      }
    }
  }
  refresh();
}

layer.addEventListener("pointerup", (event) => finishDrag(event, false));
layer.addEventListener("pointercancel", (event) => finishDrag(event, true));
layer.addEventListener("lostpointercapture", (event) => finishDrag(event, true));
layer.addEventListener("keydown", (event) => {
  if (event.target.dataset.line === undefined || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  const index = Number(event.target.dataset.line);
  toggleLine(index);
  layer.querySelector('[data-line="' + index + '"]')?.focus();
});
for (const id of ["add", "choose"]) $(id).onclick = () => $("files").click();
$("files").onchange = (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  void addFiles(files);
};
for (const type of ["dragover", "dragleave", "drop"]) {
  $("drop").addEventListener(type, (event) => {
    event.preventDefault();
    $("drop").classList.toggle("dragging", type === "dragover");
    if (type === "drop") void addFiles(event.dataTransfer.files);
  });
}
document.querySelectorAll("button[data-mode]").forEach((button) => {
  button.onclick = () => setMode(button.dataset.mode);
});
$("grid").onclick = () => {
  const count = (id) => {
    const value = G.clamp(Number($(id).value) || 0, 0, 12);
    $(id).value = value;
    return value;
  };
  selectedLines.clear();
  notify(applyLayout(active, G.grid(count("vertical"), count("horizontal"))) ? "" : "這張圖片太小，請減少線條。");
  setMode("select");
  refresh();
};
$("reset").onclick = () => { selectedLines.clear(); applyLayout(active, []); notify(); refresh(); };
$("undo").onclick = restore;
$("distribute").onclick = () => {
  if (selectedLines.size < 3) return;
  const lines = G.distribute(active.lines, selectedLines);
  if (!lines || (lines !== active.lines && !applyLayout(active, lines, true))) {
    notify("選取的線條無法等距排列，請確認中間沒有未選取的裁切線阻擋。");
  } else {
    notify("已等距排列，最外側兩條線維持原位。");
  }
  refresh();
};
$("apply-all").onclick = () => {
  const others = models.filter((item) => item !== active);
  if (others.some((item) => item.lines.length) && !window.confirm("要用目前的線條取代其他圖片上的裁切線嗎？可以逐張復原。")) return;
  const count = others.filter((item) => applyLayout(item, active.lines)).length;
  notify(count === others.length ? "已套用至 " + count + " 張圖片。" : "已套用至 " + count + " 張圖片。其餘圖片解析度太小。");
  refresh();
};
$("select-all").onclick = () => { active.selected = new Set(active.regions.map((r) => r.key)); refresh(); };
$("deselect").onclick = () => { active.selected.clear(); refresh(); };

function toPng(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error("此區塊無法匯出，請嘗試較小的圖片。")), "image/png"));
}

$("demo").onclick = async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 1024, 640);
  for (const [stop, color] of [[0, "#4927ae"], [.53, "#dd6a8c"], [1, "#e8a659"]]) gradient.addColorStop(stop, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1024, 640);
  ctx.fillStyle = "#ffe6bb";
  ctx.beginPath(); ctx.arc(762, 245, 112, 0, Math.PI * 2); ctx.fill();
  for (const [color, points] of [
    ["#7841a4", [[0, 520], [320, 223], [648, 570], [858, 343], [1024, 536]]],
    ["#392371", [[0, 587], [210, 390], [471, 570], [722, 438], [1024, 586]]]
  ]) {
    ctx.fillStyle = color; ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.lineTo(1024, 640); ctx.lineTo(0, 640); ctx.closePath(); ctx.fill();
  }
  await addFiles([new File([await toPng(canvas)], "範例山景.png", { type: "image/png" })]);
  $("grid").click();
};

async function cropPng(item, rect) {
  const { image } = item;
  const { x, y, w, h } = G.pixels(rect, image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器無法處理這個尺寸。");
  ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
  try { return await toPng(canvas); }
  finally { canvas.width = 0; canvas.height = 0; }
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function safeName(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").slice(0, 90) || "圖片";
}

$("download").onclick = async () => {
  if (exporting) return;
  const jobs = models.flatMap((item, i) => item.regions.flatMap((rect, j) => item.selected.has(rect.key)
    ? [{ item, rect, name: (i + 1) + "-" + safeName(item.name) + "-區塊" + (j + 1) + ".png" }] : []));
  if (!jobs.length) return;
  exporting = true;
  notify();
  updateDownload();
  try {
    const files = [];
    for (const job of jobs) files.push({ name: job.name, blob: await cropPng(job.item, job.rect) });
    if (files.length === 1) save(files[0].blob, files[0].name);
    else save(await window.sliceZip(files), "切圖-" + new Date().toISOString().slice(0, 10) + ".zip");
  } catch (error) {
    notify(error.message || "下載失敗，請再試一次。");
  } finally {
    exporting = false;
    updateDownload();
  }
};
