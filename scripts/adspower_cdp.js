const [, , command, wsUrl, ...args] = process.argv;

const usage = `Usage:
  node adspower_cdp.js help
  node adspower_cdp.js <command> <page-ws-url> [args...]

Generic commands:
  page-info
  navigate <url>
  text-snapshot [selector] [limit]
  wait-for-selector <selector> [timeoutMs]
  click-selector <selector>
  fill-selector <selector> <text>
  press-key <key>

Bumble commands:
  bumble-scan
  bumble-open <index>
  bumble-open --name <name>
  bumble-read
  bumble-send --expect-name <name> [--expect-preview <preview>] <message>

Tinder commands:
  tinder-dump
  tinder-open-link <index>`;

if (!command || command === "help" || command === "--help" || command === "-h") {
  console.log(usage);
  process.exit(command ? 0 : 2);
}

if (!wsUrl) {
  console.error(usage);
  process.exit(2);
}

class CdpClient {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
  }

  async open() {
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (!msg.id || !this.pending.has(msg.id)) return;
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", () => reject(new Error(`WebSocket open failed: ${this.url}`)), { once: true });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 15000);
    });
  }

  async eval(expression, awaitPromise = true) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(JSON.stringify(result.exceptionDetails, null, 2));
    }
    return result.result.value;
  }

  close() {
    this.ws.close();
  }
}

const cleanDomTextFn = String.raw`
function cleanDomText(node) {
  const clone = node.cloneNode(true);
  clone.querySelectorAll('font,[class*="immersive-translate"]').forEach((n) => n.remove());
  return (clone.innerText || clone.textContent || "").replace(/\s+/g, " ").trim();
}
`;

function parsePositiveInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.trunc(parsed);
}

function assertArg(value, message) {
  if (value === undefined || value === null || value === "") {
    const error = new Error(message);
    error.isUsageError = true;
    throw error;
  }
}

function validateCommandArgs(command, args) {
  const commands = new Set([
    "page-info",
    "navigate",
    "text-snapshot",
    "wait-for-selector",
    "click-selector",
    "fill-selector",
    "press-key",
    "bumble-scan",
    "bumble-open",
    "bumble-read",
    "bumble-send",
    "tinder-dump",
    "tinder-open-link",
  ]);
  if (!commands.has(command)) return { error: "unsupported command", command };

  if (command === "navigate") assertArg(args[0], "navigate requires a URL");
  if (command === "wait-for-selector") assertArg(args[0], "wait-for-selector requires a CSS selector");
  if (command === "click-selector") assertArg(args[0], "click-selector requires a CSS selector");
  if (command === "fill-selector") assertArg(args[0], "fill-selector requires a CSS selector");
  if (command === "press-key") assertArg(args[0], "press-key requires a key name, for example Enter or Escape");
  if (command === "tinder-open-link") assertArg(args[0], "tinder-open-link requires a link index");
  return null;
}

const bumbleNameHelpersFn = String.raw`
function bumbleContactName(rowText) {
  const lines = (rowText || "").split(/\n|(?=Your move)|(?=现在轮到你了)/).map((x) => x.trim()).filter(Boolean);
  return lines[0] || "";
}
function normalizeContactValue(value) {
  return (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}
`;

const bumblePreviewHelpersFn = String.raw`
function bumbleContactPreview(rowText) {
  const text = (rowText || "").replace(/\s+/g, " ").trim();
  const lines = text
    .split(/\n|(?=Your move)|(?=Conversation expires in \d+ hours)|(?=现在轮到你了)/)
    .map((x) => x.trim())
    .filter(Boolean);
  const name = lines[0] || "";
  const remainder = text.slice(name.length).trim();
  return remainder
    .replace(/^(Your move|Conversation expires in \d+ hours|现在轮到你了)\s*/i, "")
    .replace(/\s*Conversation expires in \d+ hours$/i, "")
    .trim();
}
function previewMatchesMessage(preview, message) {
  const compact = (value) => (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "")
    .replace(/[.,!?¿¡;:，。！？、…'"´‘’“”()[\]{}<>\\/|_\-]+/g, "")
    .toLowerCase();
  const a = compact(preview);
  const b = compact(message);
  if (!a) return true;
  if (!b) return false;
  return a.includes(b) || b.includes(a);
}
function samePreview(a, b) {
  const compact = (value) => (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "")
    .replace(/[.,!?¿¡;:，。！？、…'"´‘’“”()[\]{}<>\\/|_\-]+/g, "")
    .toLowerCase();
  const left = compact(a);
  const right = compact(b);
  if (!left || !right) return false;
  return left.includes(right) || right.includes(left);
}
`;

async function main() {
  const validationError = validateCommandArgs(command, args);
  if (validationError) {
    console.log(JSON.stringify({ ...validationError, usage }, null, 2));
    return;
  }

  const cdp = new CdpClient(wsUrl);
  await cdp.open();
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");

  try {
    let output;

    if (command === "page-info") {
      output = await cdp.eval(`({ title: document.title, url: location.href, text: document.body.innerText.slice(0, 4000) })`);
    } else if (command === "navigate") {
      assertArg(args[0], "navigate requires a URL");
      await cdp.send("Page.navigate", { url: args[0] });
      await new Promise((resolve) => setTimeout(resolve, 3000));
      output = await cdp.eval(`({ title: document.title, url: location.href })`);
    } else if (command === "text-snapshot") {
      const selector = args[0] || "body";
      const limit = parsePositiveInt(args[1], 8000);
      output = await cdp.eval(`(() => {
        ${cleanDomTextFn}
        const selector = ${JSON.stringify(selector)};
        const root = document.querySelector(selector);
        if (!root) return { error: "selector not found", selector, title: document.title, url: location.href };
        const text = cleanDomText(root);
        return {
          selector,
          title: document.title,
          url: location.href,
          length: text.length,
          text: text.slice(0, ${limit})
        };
      })()`);
    } else if (command === "wait-for-selector") {
      assertArg(args[0], "wait-for-selector requires a CSS selector");
      const selector = args[0];
      const timeoutMs = parsePositiveInt(args[1], 15000);
      output = await cdp.eval(`(async () => {
        const selector = ${JSON.stringify(selector)};
        const timeoutMs = ${timeoutMs};
        const started = Date.now();
        while (Date.now() - started <= timeoutMs) {
          const node = document.querySelector(selector);
          if (node) {
            const r = node.getBoundingClientRect();
            return {
              found: true,
              selector,
              elapsedMs: Date.now() - started,
              visible: !!(r.width || r.height || node.getClientRects().length),
              rect: { x: r.x, y: r.y, width: r.width, height: r.height }
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        return { found: false, selector, elapsedMs: Date.now() - started };
      })()`);
    } else if (command === "click-selector") {
      assertArg(args[0], "click-selector requires a CSS selector");
      const selector = args[0];
      const target = await cdp.eval(`(() => {
        const selector = ${JSON.stringify(selector)};
        const node = document.querySelector(selector);
        if (!node) return { error: "selector not found", selector };
        node.scrollIntoView({ block: "center", inline: "center" });
        const r = node.getBoundingClientRect();
        if (!r.width && !r.height) return { error: "selector has empty bounding box", selector };
        return {
          selector,
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          tag: node.tagName,
          text: (node.innerText || node.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 500)
        };
      })()`);
      if (target.error) {
        output = target;
      } else {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x, y: target.y });
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: target.x, y: target.y, button: "left", clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x, y: target.y, button: "left", clickCount: 1 });
        await new Promise((resolve) => setTimeout(resolve, 500));
        output = await cdp.eval(`({
          clicked: ${JSON.stringify(target)},
          title: document.title,
          url: location.href,
          activeElement: {
            tag: document.activeElement?.tagName || "",
            selector: document.activeElement?.id ? "#" + document.activeElement.id : "",
            text: (document.activeElement?.innerText || document.activeElement?.value || "").slice(0, 500)
          }
        })`);
      }
    } else if (command === "fill-selector") {
      assertArg(args[0], "fill-selector requires a CSS selector");
      const selector = args[0];
      const text = args.slice(1).join(" ");
      const focused = await cdp.eval(`(() => {
        const selector = ${JSON.stringify(selector)};
        const node = document.querySelector(selector);
        if (!node) return { error: "selector not found", selector };
        if (!("value" in node) && node.getAttribute("contenteditable") !== "true") {
          return { error: "selector is not fillable", selector, tag: node.tagName };
        }
        node.scrollIntoView({ block: "center", inline: "center" });
        node.focus();
        if ("value" in node) {
          node.value = "";
          node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward", data: null }));
        } else {
          node.textContent = "";
          node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward", data: null }));
        }
        return { selector, tag: node.tagName, contenteditable: node.getAttribute("contenteditable") === "true" };
      })()`);
      if (focused.error) {
        output = focused;
      } else {
        await cdp.send("Input.insertText", { text });
        await new Promise((resolve) => setTimeout(resolve, 250));
        output = await cdp.eval(`(() => {
          const selector = ${JSON.stringify(selector)};
          const node = document.querySelector(selector);
          const value = node ? ("value" in node ? node.value : node.innerText || node.textContent || "") : "";
          return { filled: true, selector, value, length: value.length };
        })()`);
      }
    } else if (command === "press-key") {
      assertArg(args[0], "press-key requires a key name, for example Enter or Escape");
      const key = args[0];
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key });
      output = await cdp.eval(`({ pressed: ${JSON.stringify(key)}, title: document.title, url: location.href })`);
    } else if (command === "bumble-scan") {
      output = await cdp.eval(`(() => {
        ${cleanDomTextFn}
        ${bumbleNameHelpersFn}
        ${bumblePreviewHelpersFn}
        const rows = Array.from(document.querySelectorAll('.contact'));
        return rows.map((row, index) => {
          const text = cleanDomText(row);
          const lines = text.split(/\\n|(?=Your move)|(?=现在轮到你了)/).map((x) => x.trim()).filter(Boolean);
          return {
            index,
            text,
            name: lines[0] || "",
            normalizedName: bumbleContactName(text),
            preview: bumbleContactPreview(text),
            pending: /Your move|现在轮到你了/.test(text),
            selected: row.matches('.is-selected,[aria-selected="true"]') || row.className.includes('selected')
          };
        });
      })()`);
    } else if (command === "bumble-open") {
      let targetIndex = null;
      let expectedName = null;
      if (args[0] === "--name") {
        expectedName = args[1] || "";
      } else if (args[0]?.startsWith("--name=")) {
        expectedName = args[0].slice("--name=".length);
      } else if (args[0] !== undefined && args[0] !== null && args[0] !== "") {
        const parsedIndex = Number(args[0]);
        if (Number.isFinite(parsedIndex)) targetIndex = parsedIndex;
      }

      const target = await cdp.eval(`(() => {
        ${cleanDomTextFn}
        ${bumbleNameHelpersFn}
        ${bumblePreviewHelpersFn}
        const contacts = Array.from(document.querySelectorAll('.contact')).map((row, index) => {
          const text = cleanDomText(row);
          return { index, text, name: bumbleContactName(text), preview: bumbleContactPreview(text) };
        });
        if (${JSON.stringify(expectedName)} && ${JSON.stringify(expectedName)}.trim()) {
          const expected = normalizeContactValue(${JSON.stringify(expectedName)});
          const matches = contacts.filter((contact) => normalizeContactValue(contact.name) === expected);
          if (matches.length !== 1) {
            return { error: matches.length ? "ambiguous contact name" : "contact name not found", expectedName: ${JSON.stringify(expectedName)}, matches, contacts };
          }
          return matches[0];
        }
        const contact = contacts[${targetIndex === null ? "null" : targetIndex}];
        return contact || null;
      })()`);

      if (!target || target.error) {
        output = target || { error: "contact row not found", index: targetIndex, expectedName };
      } else {
        let opened = null;
        for (let attempt = 1; attempt <= 5; attempt += 1) {
          if (attempt === 4) {
            await cdp.send("Page.navigate", { url: "https://fr1.bumble.com/app/connections" });
            await new Promise((resolve) => setTimeout(resolve, 3000));
          }
          const rowBox = await cdp.eval(`(() => {
            ${cleanDomTextFn}
            ${bumbleNameHelpersFn}
            ${bumblePreviewHelpersFn}
            const originalIndex = ${target.index};
            const targetName = ${JSON.stringify(target.name)};
            const targetPreview = ${JSON.stringify(target.preview || "")};
            const expected = normalizeContactValue(targetName);
            const rows = Array.from(document.querySelectorAll('.contact'));
            const contacts = rows.map((row, index) => {
              const text = cleanDomText(row);
              return { row, index, text, name: bumbleContactName(text), preview: bumbleContactPreview(text) };
            });
            let contact = contacts[originalIndex];
            const sameContact = contact &&
              normalizeContactValue(contact.name) === expected &&
              (!targetPreview || samePreview(contact.preview, targetPreview));
            if (!sameContact) {
              const matches = contacts.filter((item) =>
                normalizeContactValue(item.name) === expected &&
                (!targetPreview || samePreview(item.preview, targetPreview))
              );
              if (matches.length === 1) contact = matches[0];
              else return { error: "target contact not uniquely found before click", originalIndex, targetName, targetPreview, matches: matches.map(({ row, ...item }) => item), contacts: contacts.map(({ row, ...item }) => item) };
            }
            const row = contact.row;
            row.scrollIntoView({ block: "center" });
            const clickable = row.querySelector('a[href],button,[role="button"],[tabindex]') || row;
            const r = clickable.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2, index: contact.index, text: contact.text, name: contact.name, preview: contact.preview };
          })()`);
          if (!rowBox || rowBox.error) {
            opened = rowBox || { error: "contact row not found", index: target.index, expectedName: target.name };
            break;
          }
          if (attempt % 2 === 1) {
            await cdp.eval(`(() => {
              const rows = Array.from(document.querySelectorAll('.contact'));
              const row = rows[${rowBox.index}];
              if (!row) return false;
              const clickable = row.querySelector('a[href],button,[role="button"],[tabindex]') || row;
              clickable.scrollIntoView({ block: "center" });
              for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
                clickable.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
              }
              if (typeof clickable.click === "function") clickable.click();
              return true;
            })()`);
            await new Promise((resolve) => setTimeout(resolve, 1200));
          }
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rowBox.x, y: rowBox.y });
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rowBox.x, y: rowBox.y, button: "left", clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rowBox.x, y: rowBox.y, button: "left", clickCount: 1 });
          await new Promise((resolve) => setTimeout(resolve, 1200));
          if (attempt % 2 === 0) {
            await cdp.eval(`(() => {
              const rows = Array.from(document.querySelectorAll('.contact'));
              const row = rows[${rowBox.index}];
              const clickable = row?.querySelector('a[href],button,[role="button"],[tabindex]') || row;
              if (clickable) clickable.click();
              return true;
            })()`);
            await new Promise((resolve) => setTimeout(resolve, 1200));
          }

          opened = await cdp.eval(`(() => {
            ${cleanDomTextFn}
            ${bumbleNameHelpersFn}
            ${bumblePreviewHelpersFn}
            const targetIndex = ${rowBox.index};
            const targetName = ${JSON.stringify(target.name)};
            const targetPreview = ${JSON.stringify(target.preview || "")};
            const expected = normalizeContactValue(targetName);
            const row = Array.from(document.querySelectorAll('.contact'))[targetIndex];
            if (!row) return { error: "contact row not found", index: targetIndex, expectedName: targetName };
            const rowText = cleanDomText(row);
            const rowName = bumbleContactName(rowText);
            const rowPreview = bumbleContactPreview(rowText);
            const selectedRow = Array.from(document.querySelectorAll('.contact')).find((contactRow) => contactRow.matches('.is-selected,[aria-selected="true"]') || contactRow.className.includes('selected'));
            const selectedText = selectedRow ? cleanDomText(selectedRow) : "";
            const selectedName = bumbleContactName(selectedText);
            const selectedPreview = selectedRow ? bumbleContactPreview(selectedText) : "";
            const selectedMatches = selectedRow &&
              normalizeContactValue(selectedName) === expected &&
              (!targetPreview || samePreview(selectedPreview, targetPreview));
            const msgNodes = Array.from(document.querySelectorAll('.messages-list__conversation .message'));
            const messages = msgNodes.map((node) => {
              const text = cleanDomText(node);
              const cls = node.className || "";
              return {
                text,
                outgoing: /message--out|outgoing|from-me|own/.test(cls),
                incoming: /message--in|incoming/.test(cls),
                className: cls
              };
            }).filter((m) => m.text);
            const last = messages[messages.length - 1] || null;
            const previewMatches = previewMatchesMessage(rowPreview, last?.text || "");
            const textarea = document.querySelector('textarea.textarea__input, textarea[placeholder="Start chatting..."], textarea');
            return {
              index: targetIndex,
              rowText,
              rowName,
              rowPreview,
              targetName,
              selected: { text: selectedText, name: selectedName, preview: selectedPreview },
              selectedMatches,
              previewMatches,
              url: location.href,
              title: document.title,
              messages,
              last,
              textarea: textarea ? textarea.value : ""
            };
          })()`);

          if (opened?.selectedMatches && opened?.previewMatches) break;
        }

        if (!opened?.selectedMatches) {
          output = {
            error: "selected contact mismatch after open",
            index: target.index,
            targetName: target.name,
            rowText: opened?.rowText || target.text,
            rowPreview: opened?.rowPreview || "",
            selected: opened?.selected || null,
            last: opened?.last || null
          };
        } else if (!opened?.previewMatches) {
          output = {
            error: "conversation preview mismatch after open",
            index: target.index,
            targetName: target.name,
            rowText: opened?.rowText || target.text,
            rowPreview: opened?.rowPreview || "",
            selected: opened?.selected || null,
            last: opened?.last || null
          };
        } else {
          output = opened;
        }
      }
    } else if (command === "bumble-read") {
      const limit = parsePositiveInt(args[0], 30);
      output = await cdp.eval(`(() => {
        ${cleanDomTextFn}
        ${bumbleNameHelpersFn}
        ${bumblePreviewHelpersFn}
        const contacts = Array.from(document.querySelectorAll('.contact')).map((row, index) => {
          const text = cleanDomText(row);
          return {
            index,
            text,
            name: bumbleContactName(text),
            preview: bumbleContactPreview(text),
            pending: /Your move|鐜板湪杞埌浣犱簡/.test(text),
            selected: row.matches('.is-selected,[aria-selected="true"]') || row.className.includes('selected')
          };
        });
        const selected = contacts.find((contact) => contact.selected) || null;
        const textarea = document.querySelector('textarea.textarea__input, textarea[placeholder="Start chatting..."], textarea');
        const messageNodes = Array.from(document.querySelectorAll('.messages-list__conversation .message'));
        const messages = messageNodes.map((node, index) => {
          const className = node.className || "";
          const text = cleanDomText(node);
          return {
            index,
            text,
            outgoing: /message--out|outgoing|from-me|own/.test(className),
            incoming: /message--in|incoming/.test(className),
            className
          };
        }).filter((message) => message.text).slice(-${limit});
        const last = messages[messages.length - 1] || null;
        const combinedText = messages.map((message) => message.text).join("\\n");
        return {
          title: document.title,
          url: location.href,
          selected,
          textarea: textarea ? textarea.value : "",
          messages,
          last,
          signals: {
            latestDirection: last ? (last.outgoing ? "out" : last.incoming ? "in" : "unknown") : "none",
            hasPhoneNumber: /(?:\\+|00)?\\d[\\d\\s().-]{7,}\\d/.test(combinedText),
            hasWhatsappMention: /whats\\s*app|wa\\b|wsp\\b/i.test(combinedText),
            looksAlreadyReplied: !!last?.outgoing,
            selectedPending: !!selected?.pending
          }
        };
      })()`);
    } else if (command === "bumble-send") {
      let expectedName = null;
      let expectedPreview = null;
      let replyStart = 0;
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === "--expect-name") {
          expectedName = args[i + 1] || null;
          i += 1;
          replyStart = i + 1;
        } else if (arg?.startsWith("--expect-name=")) {
          expectedName = arg.slice("--expect-name=".length);
          replyStart = i + 1;
        } else if (arg === "--expect-preview") {
          expectedPreview = args[i + 1] || "";
          i += 1;
          replyStart = i + 1;
        } else if (arg?.startsWith("--expect-preview=")) {
          expectedPreview = arg.slice("--expect-preview=".length);
          replyStart = i + 1;
        } else {
          replyStart = i;
          break;
        }
      }
      const replyArgs = args.slice(replyStart);
      const reply = replyArgs.join(" ");
      if (!expectedName) {
        output = { error: "expected contact name required", usage: "bumble-send <ws> --expect-name <name> [--expect-preview <preview>] <message>" };
        console.log(JSON.stringify(output, null, 2));
        return;
      }

      output = await cdp.eval(`(async () => {
        ${cleanDomTextFn}
        ${bumbleNameHelpersFn}
        ${bumblePreviewHelpersFn}
        const reply = ${JSON.stringify(reply)};
        const expectedName = ${JSON.stringify(expectedName)};
        const expectedPreview = ${JSON.stringify(expectedPreview || "")};
        const contacts = Array.from(document.querySelectorAll('.contact')).map((row, index) => {
          const text = cleanDomText(row);
          return {
            index,
            text,
            name: bumbleContactName(text),
            preview: bumbleContactPreview(text),
            selected: row.matches('.is-selected,[aria-selected="true"]') || row.className.includes('selected')
          };
        });
        const selected = contacts.find((contact) => contact.selected);
        if (!selected) return { error: "selected contact not found", expectedName, contacts };
        const expected = normalizeContactValue(expectedName);
        const actual = normalizeContactValue(selected.name);
        const selectedText = normalizeContactValue(selected.text);
        if (!expected || (!actual && !selectedText) || (actual !== expected && !selectedText.startsWith(expected))) {
          return { error: "selected contact mismatch", expectedName, selected, contacts };
        }
        if (expectedPreview && !samePreview(selected.preview, expectedPreview)) {
          return { error: "selected contact preview mismatch", expectedName, expectedPreview, selected, contacts };
        }
        const textarea = document.querySelector('textarea.textarea__input, textarea[placeholder="Start chatting..."], textarea');
        if (!textarea) return { error: "textarea not found" };
        textarea.focus();
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
        await new Promise((resolve) => setTimeout(resolve, 150));
        textarea.value = "";
        textarea.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward", data: null }));
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { selected };
      })()`);

      if (output.error) {
        console.log(JSON.stringify(output, null, 2));
        return;
      }

      await cdp.send("Input.insertText", { text: reply });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const verification = await cdp.eval(`(() => {
        const textarea = document.querySelector('textarea.textarea__input, textarea[placeholder="Start chatting..."], textarea');
        return { value: textarea?.value || "" };
      })()`);

      if (verification.value !== reply) {
        output = { error: "textarea verification failed", planned: reply, actual: verification.value };
      } else {
        const buttonCenter = await cdp.eval(`(() => {
          const btn = document.querySelector('button.message-field__send, button[type="submit"]');
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        if (!buttonCenter) {
          output = { error: "send button not found", planned: reply };
        } else {
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: buttonCenter.x, y: buttonCenter.y });
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: buttonCenter.x, y: buttonCenter.y, button: "left", clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: buttonCenter.x, y: buttonCenter.y, button: "left", clickCount: 1 });
          await new Promise((resolve) => setTimeout(resolve, 1800));
          output = await cdp.eval(`(() => {
            ${cleanDomTextFn}
            ${bumbleNameHelpersFn}
            ${bumblePreviewHelpersFn}
            const selectedRow = Array.from(document.querySelectorAll('.contact')).find((row) => row.matches('.is-selected,[aria-selected="true"]') || row.className.includes('selected'));
            const selectedText = selectedRow ? cleanDomText(selectedRow) : "";
            const selected = selectedRow ? { text: selectedText, name: bumbleContactName(selectedText), preview: bumbleContactPreview(selectedText) } : null;
            const textarea = document.querySelector('textarea.textarea__input, textarea[placeholder="Start chatting..."], textarea');
            const messages = Array.from(document.querySelectorAll('.messages-list__conversation .message')).map((node) => ({
              text: cleanDomText(node),
              outgoing: /message--out|outgoing|from-me|own/.test(node.className || ""),
              className: node.className || ""
            })).filter((m) => m.text);
            return { textarea: textarea?.value || "", selected, last: messages[messages.length - 1] || null };
          })()`);
        }
      }
    } else if (command === "tinder-dump") {
      output = await cdp.eval(`(() => {
        ${cleanDomTextFn}
        const links = Array.from(document.querySelectorAll('a[href*="/app/messages"], a[href*="/app/recs"]')).slice(0, 80).map((a, index) => ({
          index,
          href: a.href,
          text: cleanDomText(a)
        })).filter((x) => x.text || x.href);
        const buttons = Array.from(document.querySelectorAll('button')).slice(0, 80).map((b, index) => ({ index, text: cleanDomText(b), aria: b.getAttribute('aria-label') || "" }));
        return { title: document.title, url: location.href, bodyText: cleanDomText(document.body).slice(0, 6000), links, buttons };
      })()`);
    } else if (command === "tinder-open-link") {
      const index = Number(args[0]);
      const linkBox = await cdp.eval(`(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/app/messages"]'));
        const link = links[${Number.isFinite(index) ? index : -1}];
        if (!link) return null;
        link.scrollIntoView({ block: "center" });
        const r = link.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, href: link.href, text: link.innerText || link.textContent || "" };
      })()`);
      if (!linkBox) {
        output = { error: "message link not found", index };
      } else {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: linkBox.x, y: linkBox.y });
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: linkBox.x, y: linkBox.y, button: "left", clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: linkBox.x, y: linkBox.y, button: "left", clickCount: 1 });
        await new Promise((resolve) => setTimeout(resolve, 2500));
        output = await cdp.eval(`(() => {
          ${cleanDomTextFn}
          const inputs = Array.from(document.querySelectorAll('textarea,input,[contenteditable="true"]')).map((node, i) => ({
            index: i,
            tag: node.tagName,
            role: node.getAttribute("role") || "",
            aria: node.getAttribute("aria-label") || "",
            placeholder: node.getAttribute("placeholder") || "",
            text: node.value || cleanDomText(node)
          }));
          const buttons = Array.from(document.querySelectorAll('button')).slice(0, 120).map((b, i) => ({ index: i, text: cleanDomText(b), aria: b.getAttribute("aria-label") || "" }));
          return { clicked: ${JSON.stringify(linkBox)}, title: document.title, url: location.href, bodyText: cleanDomText(document.body).slice(0, 8000), inputs, buttons };
        })()`);
      }
    } else {
      output = { error: "unsupported command", command };
    }

    console.log(JSON.stringify(output, null, 2));
  } finally {
    cdp.close();
  }
}

main().catch((error) => {
  if (error?.isUsageError) {
    console.error(error.message);
    console.error(usage);
    process.exit(2);
  }
  console.error(error.stack || String(error));
  process.exit(1);
});
