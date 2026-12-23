// The catch-up page's script (ADR 0012): the marks, the notes, the final actions, the bar, the text Jose pastes in the
// PM chat, and the drawing of the diagrams. page.py writes the elements used here, the controls disabled;
// common.parse_sign reads the text made here. pm.py pins this file's sha256. It never writes HTML itself.
"use strict";
(function () {
  const LIMIT = 500;  // characters of a note or reason, counted as Python counts them
  // The text is read by Python's rules, so "white space" and "new line" are what str.rstrip and str.splitlines say.
  const SPACE = "[\\s\\x1c-\\x1f\\x85]";
  const SPACE_RUN = new RegExp(SPACE + "+", "g");
  const OUTER_SPACE = new RegExp("^" + SPACE + "+|" + SPACE + "+$", "g");
  const NEW_LINE = /[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

  // Maths ($$…$$, with the markup written next to it) and an icon's text go into a drawing as HTML whatever the config
  // says. So a drawing may hold only this HTML: up to two wrapper divs round a text in a foreignObject, its line breaks,
  // and the frame of Mermaid's error picture. A venn diagram with text and an eventmodeling diagram hold more of
  // Mermaid's own, and stay as source too.
  const SVG = "http://www.w3.org/2000/svg";
  const WRAPPERS = ["div", "br", "style"];
  const FROM_A_LABEL = "foreignObject :not(div, br), foreignObject div div :not(br)";

  const holdsALabelsHtml = (pre) => pre.querySelector(FROM_A_LABEL) !== null ||
    Array.from(pre.querySelectorAll("*")).some((el) => el.namespaceURI !== SVG && !WRAPPERS.includes(el.localName));

  // A drawing is a picture, so nothing in it reacts. A copy has none of the listeners Mermaid set (a node's tooltip goes
  // into the page as HTML), and it keeps no title and no link.
  function still(pre) {
    pre.replaceChildren(...Array.from(pre.childNodes, (node) => node.cloneNode(true)));
    for (const el of pre.querySelectorAll("[title]")) el.removeAttribute("title");
    for (const el of pre.querySelectorAll("title")) el.remove();
    for (const link of pre.querySelectorAll("a")) {
      link.removeAttribute("href");
      link.removeAttribute("xlink:href");
    }
  }

  // Mermaid shrinks a drawing that is wider than its panel, text and all. It keeps its own size, and the panel scrolls.
  function atFullSize(pre) {
    const svg = pre.querySelector("svg");
    if (svg?.style.maxWidth) {
      svg.style.width = svg.style.maxWidth;
      svg.style.maxWidth = "none";
    }
  }

  // A diagram is unseen and inert while it is drawn and checked. One that holds a label's HTML stays as its source.
  async function draw(diagrams) {
    for (const pre of diagrams) {
      const source = pre.textContent;
      pre.classList.add("drawing");
      pre.inert = true;
      await window.mermaid.run({ nodes: [pre], suppressErrors: true });
      if (holdsALabelsHtml(pre)) pre.textContent = source;
      else {
        still(pre);
        atFullSize(pre);
      }
      pre.inert = false;
      pre.classList.remove("drawing");
    }
  }

  // Mermaid draws only what is asked for here: page.py does not write the class Mermaid looks for by itself, so with no
  // script a diagram stays as its source text.
  if (window.mermaid) {
    // The CSP allows no inline script, so Mermaid is set up here. Labels are text, and a diagram cannot change that.
    window.mermaid.initialize({
      theme: "dark", fontFamily: getComputedStyle(document.body).fontFamily, themeVariables: { fontSize: "14px" },
      htmlLabels: false, flowchart: { htmlLabels: false },
      // Text labels otherwise let the line show through an edge label, and set mindmap text off its node. A node that
      // had a click would still show the pointer.
      themeCSS: ".edgeLabel rect { opacity: 1 !important; } .mindmap-node text { text-anchor: middle; }" +
        " .clickable { cursor: default !important; }",
      secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges",
               "htmlLabels", "flowchart", "themeCSS"],
    });
    window.addEventListener("load", () => draw(document.querySelectorAll("pre.diagram")));
  }

  const byId = (id) => document.getElementById(id);
  const bar = byId("bar");
  // The bar is fixed over the page: keep that much free below the last section, also when scrolling to a control.
  new ResizeObserver(() => {
    const space = bar.offsetHeight + 32 + "px";
    document.body.style.paddingBottom = space;
    document.documentElement.style.scrollPaddingBottom = space;
  }).observe(bar);
  if (document.body.hasAttribute("data-signed")) return;  // an archived page is a record

  const page = document.body.dataset;
  const storeKey = "pm-signoff:" + page.epic + ":" + page.round + ":" + page.code;
  const items = Array.from(document.querySelectorAll("li[data-item]"), (li) => ({
    id: li.dataset.item,
    accept: li.querySelector('[data-ui="Mark/accept"]'),
    sendBack: li.querySelector('[data-ui="Mark/send-back"]'),
    note: li.querySelector("textarea.note"),
    mark: null,  // "accept" or "send_back", only by a click of Jose's
  }));
  const boxes = Array.from(document.querySelectorAll("input[data-action]"));  // merge before push
  const rest = byId("accept-rest");
  const copy = byId("copy");
  const output = byId("sign-text");
  const barText = byId("bar-text");
  let copied = "";  // "copied" or "blocked": how the last Copy ended, until the next change

  const trim = (text) => text.replace(OUTER_SPACE, "");

  // Never longer than what it is given, so a field held to LIMIT gives a line within it.
  const oneLine = (text) => trim(text.replace(SPACE_RUN, (run) => (NEW_LINE.test(run) ? " " : run)));

  // The field stops at LIMIT. maxlength counts UTF-16 units (an emoji as two), so instead what was just typed or
  // pasted over the limit is taken out again, before the caret.
  function stopAtLimit(field) {
    const over = Array.from(field.value).length - LIMIT;
    if (over <= 0) return;
    const before = Array.from(field.value.slice(0, field.selectionEnd));
    const after = field.value.slice(field.selectionEnd);
    const kept = before.slice(0, before.length - over).join("");
    field.value = kept + after;
    field.setSelectionRange(kept.length, kept.length);
  }

  // A reason of format characters only (a zero width space) shows nothing, so it is none.
  const lacksReason = (item) => item.mark === "send_back" && !oneLine(item.note.value.replace(/\p{Cf}/gu, ""));

  function signText() {
    const back = [];
    const notes = [];
    for (const item of items) {
      const note = oneLine(item.note.value);
      if (item.mark === "send_back") back.push("back " + item.id + ": " + note);
      else if (note) notes.push("note " + item.id + ": " + note);
    }
    let first = "sign " + page.epic + " " + page.code + " accept=" + (items.length - back.length) +
      " back=" + back.length + " note=" + notes.length;
    for (const box of boxes) if (box.checked) first += " " + box.dataset.action;
    return [first, ...back, ...notes, "end"].join("\n");
  }

  function message(unmarked, sentBack, noReason) {
    if (unmarked) return (items.length - unmarked) + " of " + items.length + " marked. Mark every item to copy.";
    if (noReason) return "Write what should change on each item you send back.";
    if (copied === "copied") return "Copied. Paste it in the PM chat.";
    if (copied === "blocked") return "Copy was blocked. Press Ctrl+C.";
    if (sentBack === 1) return "1 item sent back. The PM fixes it and makes a new page.";
    if (sentBack) return sentBack + " items sent back. The PM fixes them and makes a new page.";
    const off = boxes.find((box) => !box.checked);
    if (!off) return "All accepted.";
    return off.dataset.action === "merge"
      ? "All accepted. Merge is not ticked, so nothing will be merged."
      : "All accepted. Push is not ticked, so nothing will be pushed.";
  }

  function render() {
    for (const item of items) {
      item.accept.setAttribute("aria-pressed", item.mark === "accept");
      item.sendBack.setAttribute("aria-pressed", item.mark === "send_back");
      item.note.placeholder = item.mark === "send_back" ? "What should change?" : "Note (optional)";
    }
    const sentBack = items.filter((item) => item.mark === "send_back").length;
    for (const box of boxes) {
      let why = "";
      if (sentBack) why = "Off while an item is sent back.";
      else if (box.dataset.action === "push" && !boxes.some((b) => b.dataset.action === "merge" && b.checked)) {
        why = "Tick the merge first.";
      }
      box.disabled = why !== "";
      if (why) box.checked = false;  // a box that is off is never ticked, and its tick does not come back
      box.closest(".action").querySelector(".off").textContent = why;
    }
    const unmarked = items.filter((item) => !item.mark).length;
    const noReason = items.some(lacksReason);
    const ready = !unmarked && !noReason;
    const text = ready ? signText() : "";
    rest.hidden = !unmarked;
    rest.textContent = "Accept the other " + unmarked;
    copy.disabled = !ready;
    output.hidden = !ready;
    output.value = text;
    barText.className = ready ? copied : "";
    const said = message(unmarked, sentBack, noReason);
    if (barText.textContent !== said) barText.textContent = said;  // a status is read out again when it is written
  }

  // Marks and notes are kept for a reload, action ticks never.
  function keep() {
    const marks = {};
    const notes = {};
    for (const item of items) {
      if (item.mark) marks[item.id] = item.mark;
      if (item.note.value) notes[item.id] = item.note.value;
    }
    try {
      localStorage.setItem(storeKey, JSON.stringify({ marks, notes }));
    } catch (error) {
      console.warn("marks are not kept for a reload:", error.name);
    }
  }

  function restore() {
    let kept = null;
    try {
      kept = JSON.parse(localStorage.getItem(storeKey));
    } catch (error) {
      console.warn("kept marks cannot be read:", error.name);
    }
    for (const item of items) {
      const mark = kept?.marks?.[item.id];
      const note = kept?.notes?.[item.id];
      if (mark === "accept" || mark === "send_back") item.mark = mark;
      if (typeof note === "string") {
        item.note.value = note;
        stopAtLimit(item.note);
      }
    }
  }

  function changed() {
    copied = "";
    keep();
    render();
  }

  function setMark(item, mark) {
    item.mark = mark;
    changed();
  }

  function copyText() {
    const text = output.value;
    const ended = (ok) => {
      if (output.value !== text) return;  // changed meanwhile: what was copied is not what the page shows
      copied = ok ? "copied" : "blocked";
      render();
    };
    const bySelection = () => {
      output.focus();
      output.select();
      ended(document.execCommand("copy"));
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => ended(true), bySelection);
    else bySelection();
  }

  for (const item of items) {
    item.accept.addEventListener("click", () => setMark(item, "accept"));
    item.sendBack.addEventListener("click", () => setMark(item, "send_back"));
    item.note.addEventListener("input", () => {
      stopAtLimit(item.note);
      changed();
    });
    item.note.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) event.preventDefault();
    });
  }
  for (const box of boxes) {
    box.checked = false;
    box.addEventListener("change", changed);
  }
  rest.addEventListener("click", () => {
    for (const item of items) item.mark ??= "accept";
    changed();
    // The button is now hidden: give the focus to what comes next.
    if (copy.disabled) items.find(lacksReason).note.focus();
    else copy.focus();
  });
  copy.addEventListener("click", copyText);

  restore();
  render();
  // Last: a script that stops before this leaves the marks off and the no-script text showing.
  for (const item of items) item.accept.disabled = item.sendBack.disabled = item.note.disabled = false;
  rest.disabled = output.disabled = false;
  byId("no-script").hidden = true;
})();
