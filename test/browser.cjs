const { test, before, beforeEach, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const engines = require("playwright");
const browserName = process.env.KARACA_BROWSER || "chromium";
const modifier = process.platform === "darwin" ? "Meta" : "Control";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
let browser, server, page, address;
const errors = [];
const initial = "# Deneme\n\nBirinci paragraf.\n\nİkinci paragraf.\n\n- Bir madde\n\n- [ ] Görev\n";
async function pasteClipboard({ text = "", html = "", image = false }) {
  await page.evaluate(({ text, html, image }) => {
    const data = new DataTransfer();
    if (text) data.setData("text/plain", text);
    if (html) data.setData("text/html", html);
    if (image) data.items.add(new File([new Uint8Array([0])], "selection.png", { type: "image/png" }));
    // Firefox ignores clipboardData in the synthetic ClipboardEvent constructor.
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.querySelector("#live-root .tiptap").dispatchEvent(event);
  }, { text, html, image });
}
before(async () => {
  const root = path.resolve(__dirname, "..");
  server = http.createServer((request, response) => {
    if (request.url === "/") {
      const html = (`<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"></head><body>${fs.readFileSync(path.join(__dirname, "../src/webview/layout.html"), "utf8")}</body></html>`)
        .replace("</head>", '<link rel="stylesheet" href="/media/style.css"><link rel="stylesheet" href="/media/katex.css"><style>body{--vscode-editor-background:#fff;--vscode-editor-foreground:#202631;--vscode-sideBar-background:#eef0f4;--vscode-font-family:Segoe UI;--vscode-font-size:13px;--vscode-editorWidget-background:#fff;--vscode-input-background:#fff;--vscode-input-foreground:#202631;--vscode-descriptionForeground:#7d8490}</style></head>')
        .replace("</body>", '<script src="/media/test-bundle.js"></script></body>');
      response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end(html); return;
    }
    const file = path.resolve(root, "." + decodeURIComponent(request.url.split("?")[0]));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", file.endsWith(".css") ? "text/css" : file.endsWith(".js") ? "application/javascript" : "application/octet-stream");
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${server.address().port}`;
  const candidates = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean);
  const executablePath = process.env.CI ? undefined : candidates.find((candidate) => fs.existsSync(candidate));
  browser = await engines[browserName].launch({ headless: true, ...(browserName === "chromium" && executablePath ? { executablePath } : {}) });
});
beforeEach(async () => {
  errors.length = 0;
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(({ text }) => {
    let state = JSON.parse(sessionStorage.getItem("vscode-state") || "{}"), version = 1, documentText = text;
    const replies = new Map();
    window.__posted = []; window.__applyCount = 0; window.__saveCount = 0;
    const send = (message) => window.postMessage({ proto: 1, ...message }, "*");
    window.acquireVsCodeApi = () => ({ getState: () => state, setState: (next) => {
      state = next; window.__stateForTest = next;
      if (window.__persistDrafts) sessionStorage.setItem("vscode-state", JSON.stringify(next));
    },
      postMessage: (message) => {
        window.__posted.push(message);
        if (message.type === "ready") setTimeout(() => {
          send({ type: "config", language: sessionStorage.getItem("ui-language") || "tr", defaultMode: "live" });
          send({ type: "update", text: documentText, version, isDirty: false });
          const draft = JSON.parse(sessionStorage.getItem("journal") || "null");
          send({ type: "draft-state", draft });
        });
        if (message.type === "draft") {
          window.__journal = message.draft;
          if (window.__persistDrafts) sessionStorage.setItem("journal", JSON.stringify(message.draft));
        }
        if (message.type === "draft-clear" && window.__journal?.text === message.expectedText) {
          window.__journal = null; sessionStorage.removeItem("journal");
        }
        if (message.type === "edit" || message.type === "save") setTimeout(() => {
          const key = message.session + ":" + message.requestId;
          let result = replies.get(key);
          if (!result) {
            if (message.type === "edit") {
              documentText = window.__hostCRLF ? message.text.replace(/\r?\n/g, "\r\n") : message.text;
              version = Math.max(version, message.base) + 1; window.__applyCount++;
            } else window.__saveCount++;
            result = { type: message.type === "edit" ? "edit-result" : "save-result", session: message.session, requestId: message.requestId,
              text: documentText, version, isDirty: message.type === "edit", success: true };
            replies.set(key, result);
          }
          window.__hostText = documentText;
          if (window.__dropEdits && message.type === "edit" || window.__dropSaves && message.type === "save") return;
          send({ type: "update", text: result.text, version: result.version, isDirty: result.isDirty });
          send(result);
        }, 20);
      } });

  }, { text: initial });
  await page.goto(address);
  await page.locator("#live-root h1").waitFor();
});
afterEach(async () => { assert.deepEqual(errors, []); await page.close(); });
after(async () => { await browser?.close(); await new Promise((resolve) => server?.close(resolve)); });

test("Karaca karşılaştırmasında kaynak farkı ve salt okunur sol panel", async () => {
  const original = "# Deneme\n\nBirinci paragraf.\n";
  const modified = "# Deneme\n\nYeni paragraf.\n";
  await page.evaluate(({original, modified}) => {
    window.postMessage({proto:1,type:"update",text:modified,version:2,isDirty:false},"*");
    window.postMessage({proto:1,type:"git-baseline",text:original,side:"modified",paired:true},"*");
  }, {original, modified});
  await page.getByRole("tab", { name: "Kaynak" }).click();
  assert.equal(await page.locator(".comparison-inline").textContent(), "Yeni");
  await page.locator("#comparison-next").click();
  assert.ok(await page.evaluate(() => window.__posted.some(message => message.type === "comparison-reveal" && message.line === 2)));

  const modifiedTop = await page.locator("#source-wrap").evaluate(node => node.getBoundingClientRect().top);
  await page.evaluate(({original, modified}) => {
    window.postMessage({proto:1,type:"update",text:original,version:3,isDirty:false},"*");
    window.postMessage({proto:1,type:"git-baseline",text:modified,side:"original",paired:true,mode:"source"},"*");
  }, {original, modified});
  await page.locator("body.comparison-original").waitFor();
  assert.equal(await page.locator(".comparison-inline").textContent(), "Birinci");
  assert.equal(await page.locator("#formatbar").isVisible(), false);
  assert.equal(await page.locator("#source-wrap").evaluate(node => node.getBoundingClientRect().top), modifiedTop);
  assert.equal(await page.evaluate(() => {
    const box = document.querySelector("#formatbar button[data-cmd]").getBoundingClientRect();
    return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("#formatbar button");
  }), false);
  assert.equal(await page.locator(".cm-content").getAttribute("contenteditable"), "false");
});

test("gerçek klavye: paragraf birleştirme, Enter, kalın yazım, geri alma", async () => {
  const surface = page.locator("#live-root .tiptap");
  await surface.click();
  await page.evaluate(() => {
    const editor = window.__karacaTest.rich.editor;
    let pos;
    editor.state.doc.descendants((node, position) => { if (node.isText && node.text === "İkinci paragraf.") pos = position; });
    editor.commands.setTextSelection(pos);
  });
  await page.keyboard.press("Backspace");
  assert.match(await surface.innerText(), /Birinci paragraf.İkinci paragraf./);
  await page.keyboard.press("Enter");
  await page.keyboard.press(`${modifier}+b`);
  await page.keyboard.type("Kalın deneme");
  assert.equal(await surface.locator("strong").innerText(), "Kalın deneme");
  await page.keyboard.press(`${modifier}+z`);
  assert.equal(await surface.locator("strong").count(), 0);
  await page.keyboard.press(`${modifier}+Shift+z`);
  assert.equal(await surface.locator("strong").innerText(), "Kalın deneme");
});

test("pano HTML yapıştırma model üzerinden biçimli kaydedilir", async () => {
  const surface = page.locator("#live-root .tiptap");
  await surface.click();
  await page.evaluate(() => {
    const data = new DataTransfer(); data.setData("text/html", '<p>Yapıştırılan <strong>metin</strong></p>');
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.querySelector(".tiptap").dispatchEvent(event);
  });
  await page.waitForFunction(() => window.__posted.some((message) => message.type === "edit" && message.text.includes("**metin**")));
  assert.equal(await surface.locator("strong").innerText(), "metin");
});

test("Confluence benzeri HTML başlık, liste, tablo ve kod olarak yapışır",async()=>{
  await page.locator("#live-root .tiptap").click();
  await page.keyboard.press(`${modifier}+End`);
  await page.waitForFunction(() => {
    const { selection, doc } = window.__karacaTest.rich.editor.state;
    return selection.from >= doc.content.size - 4 && selection.$from.parentOffset === selection.$from.parent.content.size;
  });
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__karacaTest.rich.editor.state.selection.$from.parent.type.name === "paragraph");
  await pasteClipboard({ text: "Confluence pano metni", image: true,
    html: `<html><body><!--StartFragment--><div class="ak-renderer-document" contenteditable="false" data-md-range="0:8">
      <div role="heading" aria-level="2">Pano başlığı</div>
      <p>Bir <span style="font-weight:700">kalın</span>, <span style="font-style:italic">italik</span>, <s>silinen</s> ve <a href="https://example.com/wiki">bağlantı</a>.</p>
      <ul><li>Birinci madde</li><li>İkinci madde</li></ul>
      <ol start="3"><li>Üçüncü</li></ol>
      <table class="confluenceTable"><tbody><tr><th>Ad</th><th>Değer</th></tr><tr><td>Pano hücresi</td><td>42</td></tr></tbody></table>
      <pre data-language="javascript"><code><span>const</span> x = 1;\n  console.log(x);</code></pre>
      <p><img src="https://example.com/image.png" alt="Şema"></p>
      <button>Copy code</button><span aria-hidden="true">Araç simgesi</span><script>window.pasteExecuted=true</script>
      </div><!--EndFragment--></body></html>`
  });
  const root=page.locator("#live-root");
  await root.locator("h2").filter({hasText:"Pano başlığı"}).waitFor();
  await page.evaluate(() => window.__karacaTest.rich.flush());
  assert.equal(await root.locator("strong").filter({hasText:"kalın"}).count(),1);
  assert.equal(await root.locator("em").filter({hasText:"italik"}).count(),1);
  assert.equal(await root.locator('a[href="https://example.com/wiki"]').count(),1);
  assert.equal(await root.locator("td").filter({hasText:"Pano hücresi"}).count(),1);
  assert.equal(await root.locator("pre code").last().innerText(),"const x = 1;\n  console.log(x);");
  const text=await page.evaluate(()=>window.__karacaTest.sync.text);
  assert.match(text,/## Pano başlığı/); assert.match(text,/\*\*kalın\*\*/); assert.match(text,/\*italik\*/);
  assert.match(text,/```javascript/); assert.match(text,/Pano hücresi/);
  assert.doesNotMatch(text,/Copy code|Araç simgesi|pasteExecuted|data-md-range/);
  assert.equal(await page.evaluate(()=>!!window.pasteExecuted),false);
  assert.equal(await page.evaluate(()=>window.__posted.filter(m=>m.type==="save-image").length),0);
  await page.evaluate(()=>window.__karacaTest.setMode("source")); await page.evaluate(()=>window.__karacaTest.setMode("live"));
  assert.equal(await root.locator("td").filter({hasText:"Pano hücresi"}).count(),1);
  await page.screenshot({path:path.join(__dirname,"../out/clipboard-paket-26.png")});
});

test("boş HTML varsa düz metne döner; yalnız görsel panosu görsel akışını kullanır",async()=>{
  await page.locator("#live-root .tiptap").click();
  await pasteClipboard({text:"Kaybolmayan düz metin",html:"<meta charset=utf-8><span></span>"});
  await page.waitForFunction(() => document.querySelector("#live-root").textContent.includes("Kaybolmayan düz metin"));
  await pasteClipboard({image:true});
  await page.waitForFunction(()=>window.__posted.some(m=>m.type==="save-image"));
});

test("örnek belge: tek yüzey, gerçek Mermaid render ve belge görünümü", async () => {
  const sample = fs.readFileSync(path.join(__dirname, "fixtures/editor.md"), "utf8");
  await page.evaluate((text) => window.postMessage({ proto: 1, type: "update", text, version: 100 }, "*"), sample);
  await page.locator("#live-root .mermaid > svg").waitFor({ timeout: 30000 });
  assert.equal(await page.locator('#live-root [contenteditable="true"]').count(), 1);
  assert.equal(await page.locator("#live-root textarea, #live-root .block, #live-root .tablebar").count(), 0);
  await page.locator("#live-wrap").evaluate((element) => { element.scrollTop = 0; });
  fs.mkdirSync(path.join(__dirname, "../out"), { recursive: true });
  await page.screenshot({ path: path.join(__dirname, "../out/editor-paket-26.png") });
  await page.getByRole("tab", { name: "Okuma", exact: true }).click();
  await page.getByRole("tab", { name: "Canlı", exact: true }).click();
  assert.equal(await page.locator('#live-root [contenteditable="true"]').count(), 1);
});


test("Mermaid diyagramı büyütülür, kopyalanır, yakınlaştırılır ve kaydırılır", async () => {
  const source = "flowchart LR\n    A[İstemci] --> B[Ağ geçidi]\n    B --> C[Servis]";
  const text = "# Mimari\n\n```mermaid\n" + source + "\n```\n\nSon.\n";
  await page.evaluate((text) => window.postMessage({ proto: 1, type: "update", text, version: 120 }, "*"), text);
  const diagram = page.locator("#live-root .mermaid.diagram-viewer");
  await diagram.locator(".diagram-controls").waitFor({ state: "attached", timeout: 30000 });
  const svg = diagram.locator(":scope > svg");
  const control = name => diagram.getByRole("button", { name, exact: true });
  await diagram.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector("#live-root .diagram-controls")).opacity === "1");
  await control("Yakınlaştır").click();
  assert.match(await svg.evaluate(node => node.style.transform), /scale\(1\.25\)/);
  await control("Yukarı kaydır").click();
  await control("Sağa kaydır").click();
  assert.equal(await svg.evaluate(node => node.style.transform), "translate(-60px, 60px) scale(1.25)");
  await control("Uzaklaştır").click();
  assert.equal(await svg.evaluate(node => node.style.transform), "translate(-48px, 48px) scale(1)");
  // A double click on a control must not open the diagram source dialog.
  await control("Diyagramı sıfırla").dblclick();
  assert.equal(await svg.evaluate(node => node.style.transform), "");
  assert.equal(await page.locator(".source-dialog[open]").count(), 0);
  for (let i = 0; i < 8; i++) if (!(await control("Uzaklaştır").isDisabled())) await control("Uzaklaştır").click();
  assert.equal(await control("Uzaklaştır").isDisabled(), true);
  await control("Diyagramı sıfırla").click();

  await page.evaluate(() => { window.__posted.length = 0; });
  await control("Diyagram kaynağını kopyala").click();
  await page.waitForFunction(() => window.__posted.some(message => message.type === "write-clipboard-text"));
  const message = await page.evaluate(() => window.__posted.find(message => message.type === "write-clipboard-text"));
  assert.equal(message.text.trim(), source);
  await page.evaluate(nonce => window.postMessage({proto:1,type:"clipboard-write-result",nonce,success:true},"*"), message.nonce);
  await page.getByRole("status").filter({ hasText: "Kopyalandı" }).first().waitFor();

  await control("Diyagramı büyüt").click();
  const preview = page.getByRole("dialog", { name: "Diyagram önizleme" });
  await preview.waitFor();
  await page.waitForFunction(() => { const img = document.querySelector(".image-preview img"); return img && !img.hidden && img.naturalWidth > 100; });
  await preview.getByRole("button", { name: "Yakınlaştır", exact: true }).click();
  await preview.getByRole("button", { name: /125%/ }).waitFor();
  await page.screenshot({ path: path.join(__dirname, "../out/diagram-preview-paket-43.png") });
  await page.keyboard.press("Escape");
  await preview.waitFor({ state: "hidden" });

  for (const mode of ["reading", "split"]) {
    await page.locator("#btn-" + mode).click();
    const other = page.locator("#" + mode + "-root .mermaid.diagram-viewer");
    await other.locator(".diagram-controls").waitFor({ state: "attached", timeout: 30000 });
    await other.hover();
    await other.getByRole("button", { name: "Yakınlaştır", exact: true }).click();
    assert.match(await other.locator(":scope > svg").evaluate(node => node.style.transform), /scale\(1\.25\)/);
  }
  await page.locator("#btn-live").click();
  assert.equal(await page.evaluate(() => window.__karacaTest.sync.text), text);
  assert.deepEqual(errors, []);
});

test("canlı ve okuma: çerçevesiz alan ve görev satırları aynı ölçülerde", async () => {
  const text = "## Kontrol\n\nBir paragraf.\n\n- [ ] İlk görev\n- [x] İkinci görev\n\n- Normal madde\n- Başka madde\n\n| Ad | Değer |\n| --- | --- |\n| Ali | 3 |\n";
  await page.evaluate((text) => window.postMessage({ proto: 1, type: "update", text, version: 100 }, "*"), text);
  await page.locator("#live-root h2").waitFor();
  assert.equal(await page.locator('#live-root li[data-type="taskItem"]').count(), 2);
  const measure = (selector) => page.locator(selector).evaluate((root) => {
    const box = root.getBoundingClientRect();
    const css = getComputedStyle(root);
    const rect = (node) => { const r = node.getBoundingClientRect(); return { x: r.x - box.x, y: r.y - box.y, width: r.width, height: r.height }; };
    return { top: box.y, border: css.borderTopWidth, shadow: css.boxShadow, font: css.fontSize,
      heading: rect(root.querySelector("h2")),
      table: rect(root.querySelector("table")),
      tasks: Array.from(root.querySelectorAll('li[data-type="taskItem"]')).map((item) => ({
        box: rect(item.querySelector("input")), content: rect(item.querySelector(":scope > div")),
      })) };
  });
  const live = await measure("#live-root");
  await page.getByRole("tab", { name: "Okuma", exact: true }).click();
  const reading = await measure("#reading-root");
  assert.equal(live.border, "0px"); assert.equal(live.shadow, "none");
  assert.equal(reading.border, "0px"); assert.equal(reading.shadow, "none");
  assert.equal(live.font, reading.font);
  assert.equal(live.top, reading.top);
  for (const property of ["x", "y", "width", "height"]) {
    assert.ok(Math.abs(live.heading[property] - reading.heading[property]) < 1, `başlık ${property}`);
    assert.ok(Math.abs(live.table[property] - reading.table[property]) < 1, `tablo ${property}: ${JSON.stringify({live, reading})}`);
  }
  for (let i = 0; i < live.tasks.length; i++) {
    for (const property of ["x", "y", "height"]) {
      assert.ok(Math.abs(live.tasks[i].box[property] - reading.tasks[i].box[property]) < 1, `kutu ${property}`);
      assert.ok(Math.abs(live.tasks[i].content[property] - reading.tasks[i].content[property]) < 1, `görev metni ${property}`);
    }
    assert.ok(Math.abs(live.tasks[i].box.y - live.tasks[i].content.y) < 7, "kutu metinle aynı satırda");
  }
  await page.screenshot({ path: path.join(__dirname, "../out/reading-paket-26.png") });
  await page.getByRole("tab", { name: "Canlı", exact: true }).click();
  await page.screenshot({ path: path.join(__dirname, "../out/live-paket-26.png") });
});


test("Enter ile açılan boş paragraf Windows kayıt yankısı ve mod geçişinde kalır", async () => {
  await page.evaluate(() => {
    window.__hostCRLF = true;
    window.postMessage({ proto: 1, type: "update", text: "All your files and folders are presen\r\n\r\n## Export a file\r\n\r\nYou can export the current file.", version: 100 }, "*");
  });
  await page.locator("#live-root h2").waitFor();
  await page.locator("#live-root .tiptap").click();
  await page.evaluate(() => {
    const editor = window.__karacaTest.rich.editor;
    editor.commands.setTextSelection(1 + "All your files and folders are presen".length);
  });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
  assert.equal(await page.locator("#live-root .tiptap > p").nth(1).textContent(), "");
  await page.getByRole("tab", { name: "Okuma", exact: true }).click();
  await page.getByRole("tab", { name: "Canlı", exact: true }).click();
  assert.equal(await page.locator("#live-root .tiptap > p").nth(1).textContent(), "");
  const saved = await page.evaluate(() => window.__karacaTest.sync.text);
  assert.ok(!saved.includes("<p>"));
  assert.match(saved,/presen\n{4}## Export a file/);
  await page.reload();
  await page.locator("#live-root h1").waitFor();
  await page.evaluate((text) => window.postMessage({ proto: 1, type: "update", text, version: 100 }, "*"), saved);
  await page.locator("#live-root h2").waitFor();
  assert.equal(await page.locator("#live-root .tiptap > p").nth(1).textContent(), "");
  await page.locator("#live-root .tiptap > p").nth(1).click();
  await page.keyboard.type("Yeni satır");
  assert.match(await page.locator("#live-root").innerText(), /Yeni satır/);
});


test("referans kod paleti Java ve TypeScript için Canlı/Okuma modlarında aynıdır", async () => {
  const java = '@RestController\n@RequestMapping("/api/v1/hello")\npublic class HelloController {\n\n    @GetMapping\n    public ResponseEntity<String> sayHello() {\n        return ResponseEntity.ok("Hello, Markdown!");\n    }\n}';
  const ts = "import * as vscode from 'vscode';\n\nexport function activate(context: vscode.ExtensionContext) {\n    let disposable = vscode.commands.registerCommand('karaca.md.editor', () => {\n        vscode.window.showInformationMessage('Karaca MD Editor aktif!');\n    });\n    context.subscriptions.push(disposable);\n}";
  const markdown = '```java\n' + java + '\n```\n\n```typescript\n' + ts + '\n```';
  await page.evaluate((text) => {
    document.body.className = "vscode-dark";
    document.body.style.setProperty("--vscode-editor-background", "#1e1e1e");
    document.body.style.setProperty("--vscode-editor-foreground", "#d4d4d4");
    window.postMessage({ proto: 1, type: "update", text, version: 100 }, "*");
  }, markdown);
  await page.locator("#live-root pre .hljs-control").first().waitFor();
  const colors = (selector) => page.locator(selector).evaluate((root) => {
    const selectors = [".hljs-meta", ".hljs-title.class_", ".hljs-title.function_", ".hljs-control", ".hljs-string", ".hljs-keyword:not(.hljs-control)", ".hljs-variable"];
    return { background: getComputedStyle(root.querySelector("pre")).backgroundColor,
      tokens: selectors.map((selector) => getComputedStyle(root.querySelector(selector)).color),
      source: Array.from(root.querySelectorAll("pre code"), (code) => code.textContent) };
  });
  const live = await colors("#live-root");
  assert.equal(live.background, "rgb(40, 40, 40)");
  assert.deepEqual(live.tokens, ["rgb(78, 201, 176)", "rgb(78, 201, 176)", "rgb(220, 220, 170)", "rgb(197, 134, 192)", "rgb(206, 145, 120)", "rgb(86, 156, 214)", "rgb(156, 220, 254)"]);
  assert.deepEqual(live.source.map((source) => source.trimEnd()), [java, ts]);
  await page.screenshot({ path: path.join(__dirname, "../out/code-live-paket-26.png") });
  await page.getByRole("tab", { name: "Okuma", exact: true }).click();
  const reading = await colors("#reading-root");
  assert.deepEqual(reading.tokens, live.tokens);
  assert.equal(reading.background, live.background);
  assert.deepEqual(reading.source.map((source) => source.trimEnd()), [java, ts]);
  await page.screenshot({ path: path.join(__dirname, "../out/code-reading-paket-26.png") });
});


test("büyük dosya performans ölçümü", { skip: !process.env.KARACA_PERF_LABEL }, async () => {
  const text = Array.from({ length: Number(process.env.KARACA_PERF_SECTIONS) || 1000 }, (_, i) => `## Bölüm ${i}\n\n${"Büyük dosyada seçilebilir ve düzenlenebilir metin. ".repeat(5)}\n\n${i % 10 === 0 ? "```typescript\nexport function sample(value: number) { return value + 1; }\n```\n\n" : ""}`).join("");
  const metrics = await page.evaluate(async (text) => {
    const app = window.__karacaTest;
    const start = performance.now();
    app.sync.receive({ text, version: 100 });
    const loaded = performance.now() - start;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const edits = [];
    for (let i = 0; i < 5; i++) {
      const now = performance.now();
      app.rich.editor.view.dispatch(app.rich.editor.state.tr.insertText("x", 1));
      edits.push(performance.now() - now);
    }
    const serializing = performance.now();
    app.rich.flush();
    return { loadedMs: loaded, editMs: edits, flushMs: performance.now() - serializing, paragraphs: app.rich.editor.state.doc.childCount };
  }, text);
  const report = { label: process.env.KARACA_PERF_LABEL, platform: process.platform, bytes: Buffer.byteLength(text), ...metrics };
  fs.mkdirSync(path.join(__dirname, "../out"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, `../out/performance-${process.env.KARACA_PERF_LABEL}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  assert.ok(metrics.loadedMs < 30000, "yükleme 30 saniyeyi aşmamalı");
  assert.ok(Math.max(...metrics.editMs) < 3000, "yazım 3 saniyeyi aşmamalı");
});


test("canlı matematik ve Mermaid pencereleri düzenler, iptal eder ve kaydeder", async () => {
  await page.getByRole("button", { name: "Matematik", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Kaynak", exact: true }).fill("$$x^3$$");
  await dialog.locator(".katex").waitFor();
  await dialog.getByRole("button", { name: "Uygula", exact: true }).click();
  await page.locator("#live-root .katex").dblclick();
  await dialog.getByRole("textbox", { name: "Kaynak", exact: true }).fill("$$y^4$$");
  await dialog.getByRole("button", { name: "Uygula", exact: true }).click();
  await page.waitForFunction(() => window.__posted.some((message) => message.type === "edit" && message.text.includes("$$y^4$$")));
  await page.getByRole("button", { name: "Diyagram", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Kaynak", exact: true }).fill("```mermaid\nflowchart LR\n    Start --> Finish\n```");
  await dialog.locator(".mermaid > svg").waitFor();
  await dialog.getByRole("button", { name: "Uygula", exact: true }).click();
  await page.locator("#live-root .mermaid > svg").waitFor();
  await page.locator("#live-root .mermaid").dblclick();
  assert.match(await dialog.getByRole("textbox", { name: "Kaynak", exact: true }).inputValue(), /Start --> Finish/);
  await dialog.getByRole("textbox", { name: "Kaynak", exact: true }).fill("Silinmemeli");
  await dialog.getByRole("button", { name: "Vazgeç", exact: true }).click();
  await page.waitForFunction(() => window.__karacaTest.sync.text.includes("Start --> Finish"));
  assert.ok(!(await page.evaluate(() => window.__karacaTest.sync.text)).includes("Silinmemeli"));
});

test("araç çubuğu dar ekranda erişilebilir ve simgeler etiketlidir", async () => {
  for (const button of await page.locator('#formatbar button[data-cmd]').all()) {
    assert.ok(await button.getAttribute("aria-label"));
    assert.equal(await button.locator("svg").count(), 1);
  }
  await page.getByRole("button", { name: "Kalın", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(":focus").getAttribute("aria-label"), "İtalik");
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
  await page.getByRole("tab", { name: "Okuma", exact: true }).click();
  await page.getByRole("tab", { name: "Canlı", exact: true }).click();
  await page.screenshot({ path: path.join(__dirname, "../out/toolbar-mobile-paket-26.png") });
});

test("IME bileşimi ve Unicode metin kayıtta tek parça korunur", { skip: browserName !== "chromium" }, async () => {
  await page.locator("#live-root .tiptap").click();
  await page.evaluate(() => window.__karacaTest.rich.editor.commands.setTextSelection(1));
  const session = await page.context().newCDPSession(page);
  await session.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
  await session.send("Input.insertText", { text: "日本語" });
  await session.send("Input.insertText", { text: " 中文 한글 Türkçe ğışüöç" });
  await page.waitForFunction(() => window.__karacaTest.sync.text.includes("日本語 中文 한글 Türkçe ğışüöç"));
  const text = await page.evaluate(() => window.__karacaTest.sync.text);
  assert.equal((text.match(/日本語/g) || []).length, 1);
  assert.ok(!text.includes("にほん"));
});


test("Unicode yazım farklı tarayıcılarda kaydedilir", async () => {
  await page.locator("#live-root .tiptap").click();
  await page.keyboard.insertText("日本語 中文 한글 Türkçe ğışüöç");
  await page.waitForFunction(() => window.__karacaTest.sync.text.includes("日本語 中文 한글 Türkçe ğışüöç"));
});

test("Git renkleri Canlı, Kaynak ve Okuma modlarında görünür; commit sonrası temizlenir", async () => {
  await page.evaluate(() => {
    window.__karacaTest.sync.receive({text:"# Git\n\nNew.\n\nKeep.\n\nTail.\n\nAdded.", version:50});
    window.postMessage({proto:1,type:"git-baseline",text:"# Git\n\nOld.\n\nKeep.\n\nRemove.\n\nTail."},"*");
  });
  await page.locator("#live-root .git-modified").waitFor();
  assert.equal(await page.locator("#live-root .git-added").count(), 1);
  assert.equal(await page.locator("#live-root .git-deleted-point").count(), 1);
  assert.equal(await page.locator("#live-root .git-added").evaluate(el => getComputedStyle(el,"::before").backgroundColor), "rgb(46, 160, 67)");
  assert.equal(await page.locator("#live-root .git-modified").evaluate(el => getComputedStyle(el,"::before").backgroundColor), "rgb(0, 120, 212)");
  await page.screenshot({path:path.join(__dirname,"../out/git-live-paket-26.png")});
  await page.getByRole("tab", {name:"Kaynak",exact:true}).click();
  await page.locator(".git-source-gutter .git-modified").waitFor();
  assert.ok(await page.locator(".git-source-gutter .git-added").count());
  assert.ok(await page.locator(".git-source-gutter .git-deleted").count());
  await page.getByRole("tab", {name:"Okuma",exact:true}).click();
  assert.ok(await page.locator("#reading-root .git-modified").count());
  assert.ok(await page.locator("#reading-root .git-added").count());
  await page.getByRole("tab", {name:"Canlı",exact:true}).click();
  await page.evaluate(() => window.postMessage({proto:1,type:"git-baseline",text:window.__karacaTest.sync.text},"*"));
  await page.waitForFunction(() => document.querySelectorAll("#live-root .git-modified,#live-root .git-added,#live-root .git-deleted-point").length === 0);
  await page.evaluate(() => window.postMessage({proto:1,type:"git-baseline",text:null},"*"));
  await page.waitForFunction(() => !document.querySelector(".git-source-gutter"));
});

test("tablo farkında yalnız değişen satır işaretlenir, silinen satırın yeri gösterilir", async () => {
  const head = "# Port\n\n| Port | Proje |\n| --- | --- |\n| 7241 | bk-web |\n| 4179 | markdown-editor |\n";
  const before = head + "| 4100 | devwatch |\n\n## Sonraki\n", after = head + "\n## Sonraki\n";
  const rows = root => page.locator(root + " tr").evaluateAll(trs => trs.map(tr => tr.className.split(" ").filter(c => c.startsWith("git-")).join(" ")));
  await page.evaluate(({after, before}) => {
    window.__karacaTest.sync.receive({text:after, version:60});
    window.postMessage({proto:1,type:"git-baseline",text:before,side:"modified",paired:true},"*");
  }, {after, before});
  await page.locator("#live-root tr.git-deleted-below").waitFor();
  assert.deepEqual(await rows("#live-root"), ["", "", "git-deleted-below"]);
  assert.equal(await page.locator("#live-root table.git-added, #live-root table.git-modified, #live-root .git-deleted-point").count(), 0);
  assert.equal(await page.locator("#live-root tr.git-deleted-below > :first-child").evaluate(cell => getComputedStyle(cell, "::after").borderLeftColor), "rgb(241, 76, 76)");
  for (const mode of ["reading", "split"]) {
    await page.locator("#btn-" + mode).click();
    await page.locator("#" + mode + "-root tr.git-deleted-below").waitFor();
    assert.deepEqual(await rows("#" + mode + "-root"), ["", "", "git-deleted-below"]);
    assert.equal(await page.locator("#" + mode + "-root table.git-added, #" + mode + "-root table.git-modified, #" + mode + "-root .git-deleted-point").count(), 0);
  }
  await page.locator("#btn-live").click();
  await page.evaluate(({after, before}) => {
    window.__karacaTest.sync.receive({text:before, version:61});
    window.postMessage({proto:1,type:"git-baseline",text:after,side:"original",paired:true,mode:"live"},"*");
  }, {after, before});
  await page.locator("#live-root tr.git-added").waitFor();
  assert.deepEqual(await rows("#live-root"), ["", "", "", "git-added"]);
  assert.equal(await page.locator("#live-root table.git-added").count(), 0);
  await page.screenshot({path:path.join(__dirname,"../out/table-diff-paket-42.png")});
  await page.evaluate(() => window.postMessage({proto:1,type:"git-baseline",text:null,side:null,paired:false},"*"));
});

test("Canlı modda bağlantılar el imleciyle ve Ctrl gerekmeden açılır", async () => {
  await page.evaluate(() => window.__karacaTest.sync.receive({ text: "# İçindekiler\n\n[Hedefe git](#hedef)\n\n[Dış bağlantı](https://example.com)\n\n[[Not|Wiki bağlantısı]]\n\n## Hedef\n\nSon", version: 50 }));
  const jump = page.locator('#live-root a[href="#hedef"]');
  await jump.hover(); assert.equal(await jump.evaluate(link => getComputedStyle(link).cursor), "pointer");
  await jump.click();
  await page.waitForFunction(() => window.__posted.some(message => message.type === "open-link" && message.href === "#hedef"));
  await page.locator('#live-root a[href="https://example.com"]').click();
  await page.locator('#live-root a[data-wikilink]').click();
  const requests = await page.evaluate(() => window.__posted.filter(message => message.type === "open-link" || message.type === "open-wikilink"));
  assert.equal(requests.filter(message => message.href === "#hedef").length, 1);
  assert.ok(requests.some(message => message.href === "https://example.com"));
  assert.ok(requests.some(message => message.type === "open-wikilink" && message.name === "Not|Wiki bağlantısı"));
  assert.equal(await page.evaluate(() => window.__posted.filter(message => message.type === "edit").length), 0);
});

test("görsel penceresi düğmenin altında açılır; dosya seç, iptal ve ekle aynı satırdadır", async () => {
  await page.evaluate(() => window.postMessage({ proto: 1, type: "config", language: "en" }, "*"));
  const anchor = page.getByRole("button", { name: "Image", exact: true });
  await anchor.click();
  const dialog = page.getByRole("dialog", { name: "Insert image", exact: true });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-cmd="image"]').getBoundingClientRect();
      const box = document.querySelector(".kdialog").getBoundingClientRect();
      return Math.abs(box.y - (button.bottom + 6)) <= 1;
    });
    const button = await anchor.boundingBox(), box = await dialog.boundingBox();
    assert.ok(Math.abs(box.y - (button.y + button.height + 6)) <= 1);
    assert.ok(box.x >= 8 && box.x + box.width <= width - 8);
    const buttons = await dialog.locator(".kdialog-row button").evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect(); return { y: box.y, right: box.right };
    }));
    assert.equal(buttons.length, 3); assert.ok(buttons.every(button => Math.abs(button.y - buttons[0].y) <= 1));
    assert.ok(buttons.every(button => button.right <= box.x + box.width));
  }
  await page.screenshot({ path: path.join(__dirname, "../out/image-popup-paket-26.png") });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); assert.equal(await dialog.count(), 0);
});

test("dil seçimi İngilizce/Türkçe arayüzü değiştirir, belgeyi korur ve yeniden açılınca kalır", async () => {
  assert.equal(await page.locator("#ui-language").count(), 0);
  const initialText = await page.evaluate(() => window.__karacaTest.sync.text);
  await page.evaluate(() => { sessionStorage.setItem("ui-language", "en"); window.postMessage({ proto: 1, type: "config", language: "en" }, "*"); });
  await page.getByRole("tab", { name: "Live", exact: true }).waitFor();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Insert table", exact: true });
  await picker.getByRole("spinbutton", { name: "Columns", exact: true }).fill("4");
  await picker.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Math", exact: true }).click();
  await page.getByRole("dialog", { name: "Edit math", exact: true }).getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__karacaTest.sync.text), initialText);
  await page.reload(); await page.getByRole("tab", { name: "Live", exact: true }).waitFor();
  await page.screenshot({ path: path.join(__dirname, "../out/english-paket-26.png") });
  await page.evaluate(() => { sessionStorage.setItem("ui-language", "tr"); window.postMessage({ proto: 1, type: "config", language: "tr" }, "*"); });
  await page.getByRole("tab", { name: "Canlı", exact: true }).waitFor();
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  await page.getByRole("dialog", { name: "Tablo ekle", exact: true }).getByRole("spinbutton", { name: "Sütun", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__karacaTest.sync.text), initialText);
});

test("Reading modunda mod düğmeleri masaüstü ve dar ekranda yer değiştirmez", async () => {
  for (const width of [1280, 850, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("tab", { name: "Canlı", exact: true }).click();
    const positions = async () => page.locator(".seg button").evaluateAll(buttons => buttons.map(button => {
      const rect = button.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }));
    const live = await positions();
    await page.getByRole("tab", { name: "Okuma", exact: true }).click();
    assert.deepEqual(await positions(), live);
    assert.equal(await page.getByRole("button", { name: "Kalın", exact: true }).count(), 0);
    await page.getByRole("tab", { name: "Canlı", exact: true }).click();
    assert.deepEqual(await positions(), live);
    assert.equal(await page.getByRole("button", { name: "Kalın", exact: true }).isVisible(), true);
  }
});

test("tablo seçici: önizleme, klavye, özel boyut ve dar ekran", async () => {
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Tablo ekle", exact: true });
  await picker.getByRole("button", { name: "Sütun artır", exact: true }).click();
  assert.equal(await picker.getByRole("spinbutton", { name: "Sütun", exact: true }).inputValue(), "3");
  await picker.getByRole("button", { name: "Sütun azalt", exact: true }).click();
  await picker.getByRole("button", { name: "Sütun azalt", exact: true }).click();
  assert.equal(await picker.getByRole("button", { name: "Sütun azalt", exact: true }).isDisabled(), true);
  await picker.getByRole("spinbutton", { name: "Sütun", exact: true }).fill("20");
  assert.equal(await picker.getByRole("button", { name: "Sütun artır", exact: true }).isDisabled(), true);
  await picker.getByRole("button", { name: "Satır artır", exact: true }).click();
  assert.equal(await picker.getByRole("spinbutton", { name: "Satır", exact: true }).inputValue(), "4");
  await picker.getByRole("button", { name: "4 sütun, 5 satır", exact: true }).hover();
  assert.equal(await picker.locator(".table-size").innerText(), "4 sütun × 5 satır");
  assert.equal(await picker.locator(".table-grid .selected").count(), 20);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: path.join(__dirname, "../out/table-picker-paket-26.png") });
  const box = await picker.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
  await page.keyboard.press("Escape"); assert.equal(await picker.count(), 0);
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("Enter");
  assert.equal(await page.locator("#live-root table tr").count(), 3);
  assert.equal(await page.locator("#live-root table th").count(), 3);
  await page.keyboard.press(`${modifier}+z`);
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  await picker.getByRole("spinbutton", { name: "Sütun", exact: true }).fill("9");
  await picker.getByRole("spinbutton", { name: "Satır", exact: true }).fill("10");
  await picker.getByRole("button", { name: "Tabloyu ekle", exact: true }).click();
  assert.equal(await page.locator("#live-root table tr").count(), 10);
  assert.equal(await page.locator("#live-root table th").count(), 9);
  const placeholders = await page.locator("#live-root table p").evaluateAll(elements => elements.map(element => getComputedStyle(element, "::before").content));
  assert.ok(placeholders.every(content => content === "none" || content === "normal" || content === '""'));
  assert.equal((await page.locator("#live-root table").innerText()).trim(), "");
});

test("kaybolan kayıt yanıtı tekrarlandığında belge iki kez uygulanmaz", async () => {
  await page.clock.install();
  await page.evaluate(() => { window.__dropEdits = true; window.__karacaTest.rich.editor.commands.insertContent("Güvenli taslak "); window.__karacaTest.rich.flush(); window.__karacaTest.sync.flush(); });
  await page.clock.runFor(22000);
  assert.equal(await page.locator("#sync-retry").isVisible(), true);
  assert.equal(await page.evaluate(() => window.__applyCount), 1);
  const requests = await page.evaluate(() => window.__posted.filter(m => m.type === "edit"));
  assert.equal(requests.length, 3); assert.ok(requests.every(m => m.requestId === requests[0].requestId));
  await page.evaluate(() => { window.__dropEdits = false; });
  await page.locator("#sync-retry").click(); await page.clock.runFor(100);
  assert.equal(await page.evaluate(() => window.__applyCount), 1);
  assert.equal(await page.locator("#sync-alert").isVisible(), false);
  await page.evaluate(() => { window.__dropSaves = true; window.__karacaTest.sync.save(); });
  await page.clock.runFor(4000);
  assert.equal(await page.evaluate(() => window.__saveCount), 1);
  await page.evaluate(() => { window.__dropSaves = false; }); await page.clock.runFor(6500);
  assert.equal(await page.evaluate(() => window.__saveCount), 1);
  assert.equal(await page.evaluate(() => window.__stateForTest.draft), undefined);
});

test("yeniden yüklenen webview kaydedilmemiş taslağı geri getirir", async () => {
  await page.evaluate(() => { window.__persistDrafts = true; window.__dropEdits = true;
    window.__karacaTest.rich.editor.commands.insertContent("Kurtarılacak taslak "); window.__karacaTest.rich.flush(); });
  await page.reload();
  await page.getByRole("button", { name: "Taslağı geri yükle", exact: true }).click();
  await page.waitForFunction(() => window.__karacaTest.sync.text.includes("Kurtarılacak taslak"));
  assert.match(await page.locator("#live-root").innerText(), /Kurtarılacak taslak/);
});


test("Git çizgileri komşu paragraflarda birleşir, değişmeyen paragrafta durur", async () => {
  await page.evaluate(() => {
    window.postMessage({proto:1,type:"update",text:"# Başlık\n\nYeni bir.\n\nYeni iki.\n\nEski.\n\nYeni üç.\n",version:2},"*");
    window.postMessage({proto:1,type:"git-baseline",text:"# Başlık\n\nEski.\n"},"*");
  });
  for(const mode of ["live","reading","split"]) {
    await page.evaluate(mode=>window.__karacaTest.setMode(mode),mode);
    await page.waitForTimeout(150);
    const root = mode==="live" ? "#live-root" : mode==="reading" ? "#reading-root" : "#split-root";
    const geometry=await page.locator(root).evaluate(root=>Array.from(root.querySelectorAll(".git-added")).map(element=>{
      const rect=element.getBoundingClientRect(), pseudo=getComputedStyle(element,"::before");
      return {top:rect.top+parseFloat(pseudo.top),bottom:rect.bottom-parseFloat(pseudo.bottom),joined:element.classList.contains("git-joined")};
    }));
    assert.equal(geometry.length,3);
    assert.ok(geometry[0].joined); assert.ok(Math.abs(geometry[0].bottom-geometry[1].top)<=2);
    assert.equal(geometry[1].joined,false);
  }
});

test("Split kaydırması uzun eklemelerden sonra ortak içeriği hizalar", async()=>{
  const text=Array.from({length:80},(_,i)=>`## Bölüm ${i}\n\nParagraf ${i}.`).join("\n\n");
  await page.evaluate(text=>{window.postMessage({proto:1,type:"update",text,version:2},"*");},text);
  await page.waitForTimeout(100);
  await page.evaluate(()=>window.__karacaTest.setMode("split"));
  await page.waitForTimeout(200);
  await page.evaluate(()=>{
    const view=window.__karacaTest.source.view, index=view.state.doc.toString().indexOf("## Bölüm 40");
    view.scrollDOM.scrollTop=view.lineBlockAt(index).top-25;
  });
  await page.waitForTimeout(400);
  const offset=await page.evaluate(()=>{
    const view=window.__karacaTest.source.view, index=view.state.doc.toString().indexOf("## Bölüm 40");
    const heading=Array.from(document.querySelectorAll("#split-root h2")).find(el=>el.textContent==="Bölüm 40");
    return {source:view.documentTop+view.lineBlockAt(index).top-view.scrollDOM.getBoundingClientRect().top,
      preview:heading.getBoundingClientRect().top-document.querySelector("#split-preview").getBoundingClientRect().top};
  });
  assert.ok(Math.abs(offset.source-offset.preview)<8,JSON.stringify(offset));
});


test("sürekli kaydırma karşı tarafa her karede iletilir ve geri besleme üretmez", async()=>{
  const text=Array.from({length:80},(_,i)=>`## Bölüm ${i}\n\nParagraf ${i}.`).join("\n\n");
  await page.evaluate(text=>window.postMessage({proto:1,type:"update",text,version:2},"*"),text);
  await page.waitForTimeout(100); await page.evaluate(()=>window.__karacaTest.setMode("split"));
  await page.waitForTimeout(200);
  const count=await page.evaluate(async()=>{
    const view=window.__karacaTest.source.view;
    window.__posted=[];
    for(let i=0;i<14;i++) { view.scrollDOM.scrollTop+=20; await new Promise(requestAnimationFrame); }
    await new Promise(resolve=>setTimeout(resolve,200));
    return window.__posted.filter(m=>m.type==="scroll-sync").length;
  });
  assert.ok(count>=7,`14 kaydırmada ${count} güncelleme`);
  const before=await page.evaluate(()=>window.__posted.filter(m=>m.type==="scroll-sync").length);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>window.__posted.filter(m=>m.type==="scroll-sync").length),before);
});

test("kod seçimi düz metin, blok düğmeleri düz kod veya güvenli Markdown kopyalar", async () => {
  const code = ".\\mvnw.cmd -s .mvn/settings.xml spring-boot:run\nWrite-Host \"a  b\"\n```";
  const text = "# Kopyalama\n\n````powershell\n" + code + "\n````\n";
  await page.evaluate(text => window.postMessage({proto:1,type:"update",text,version:2},"*"), text);
  await page.locator("#live-root pre code", { hasText: "spring-boot:run" }).waitFor();
  const copiedSelection = await page.evaluate(() => {
    const { rich } = window.__karacaTest;
    let start;
    rich.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") start = pos + 1;
    });
    const command = ".\\mvnw.cmd -s .mvn/settings.xml spring-boot:run";
    rich.editor.commands.setTextSelection({ from: start, to: start + command.length });
    return rich.editor.view.serializeForClipboard(rich.editor.state.selection.content()).text;
  });
  assert.equal(copiedSelection, code.split("\n")[0]);
  for (const [mode, root] of [["live", "#live-root"], ["reading", "#reading-root"], ["split", "#split-root"]]) {
    await page.locator("#btn-" + mode).click();
    for (const [label, expected] of [
      ["Kodu kopyala", code + "\n"],
      ["Markdown kopyala", "````powershell\n" + code + "\n````"],
    ]) {
      await page.evaluate(() => { window.__posted.length = 0; });
      await page.locator(root).getByRole("button", {name:label,exact:true}).click();
      await page.waitForFunction(() => window.__posted.some(message => message.type === "write-clipboard-text"));
      const message = await page.evaluate(() => window.__posted.find(message => message.type === "write-clipboard-text"));
      assert.equal(message.text, expected);
      await page.evaluate(nonce => window.postMessage({proto:1,type:"clipboard-write-result",nonce,success:true},"*"), message.nonce);
      await page.getByRole("status").filter({hasText:"Kopyalandı"}).waitFor();
    }
  }
  assert.equal(await page.evaluate(() => window.__karacaTest.sync.text), text);
});

test("kopyalama düzeni Canlı mod seçimini Markdown veya düz yazı olarak verir", async () => {
  const text = [
    "# Başlık", "", "Bir **kalın**, *eğik* ve [bağlantı](https://example.com) `kod` $x^2$.", "",
    "- Üst", "  - Alt **madde**", "- Komşu", "", "3. Üç", "4. Dört", "", "- [x] Bitti", "- [ ] Bekliyor", "",
    "> Alıntı", "", "| A | B |", "| --- | --- |", "| 1 | **2** |", "", "---", "",
    "```js", "let a = 1;", "", "let b = 2;", "```", "", "<!-- gizli -->", "", "Son \\* yıldız", "",
  ].join("\n");
  await page.evaluate(text => window.postMessage({proto:1,type:"update",text,version:2},"*"), text);
  await page.locator("#live-root p", { hasText: "yıldız" }).waitFor();
  const copy = word => page.evaluate(word => {
    const { editor } = window.__karacaTest.rich;
    if (word) {
      let from;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes(word)) from = pos + node.text.indexOf(word);
      });
      editor.commands.setTextSelection({ from, to: from + word.length });
    } else editor.commands.selectAll();
    const { text, dom } = editor.view.serializeForClipboard(editor.state.selection.content());
    return { text, html: dom.innerHTML };
  }, word);
  const format = page.locator('[data-editor-preference="copyFormat"]');
  assert.equal(await format.inputValue(), "markdown");
  const markdown = await copy();
  assert.ok(markdown.text.startsWith("# Başlık\n\nBir **kalın**"));

  await page.locator("#editor-settings summary").click();
  await format.selectOption("plain");
  assert.ok(await page.evaluate(() => window.__posted.some(message =>
    message.type === "set-editor-preference" && message.key === "copyFormat" && message.value === "plain")));
  const plain = await copy();
  assert.equal(plain.text, [
    "Başlık", "", "Bir kalın, eğik ve bağlantı kod x^2.", "",
    "• Üst", "  • Alt madde", "• Komşu", "", "3. Üç", "4. Dört", "", "☑ Bitti", "☐ Bekliyor", "",
    "Alıntı", "", "A\tB", "1\t2", "", "let a = 1;", "", "let b = 2;", "", "Son * yıldız",
  ].join("\n"));
  assert.equal(plain.html, markdown.html);
  assert.equal((await copy("madde")).text, "madde");
  assert.equal((await copy("Dört")).text, "Dört");

  await format.selectOption("markdown");
  assert.equal((await copy()).text, markdown.text);
  assert.equal(await page.evaluate(() => window.__karacaTest.sync.text), text);
});

test("iç içe listelerde Git çizgileri aynı sütunda ve ayardan kapanabilir", async () => {
  const base = "# Liste\n\n- Üst\n  - Çocuk\n  - Komşu\n- Sabit\n";
  const text = "# Liste\n\n- Üst değişti\n  - Çocuk\n  - Yeni\n  - Bir tane daha\n  - Komşu\n- Sabit\n";
  await page.evaluate(({base, text}) => {
    window.postMessage({proto:1,type:"update",text,version:2},"*");
    window.postMessage({proto:1,type:"git-baseline",text:base},"*");
  }, { base, text });
  await page.locator("#live-root li.git-added").first().waitFor();
  for (const [mode, root] of [["live", "#live-root"], ["reading", "#reading-root"], ["split", "#split-root"]]) {
    await page.locator("#btn-" + mode).click();
    const markers = page.locator(root + " li:is(.git-added,.git-modified)");
    await markers.first().waitFor();
    const [parent, first, second] = await markers.evaluateAll(items => items.map(item => {
      const rect = item.getBoundingClientRect();
      const style = getComputedStyle(item, "::before");
      return { left: rect.left + parseFloat(style.left), top: rect.top, bottom: rect.bottom - parseFloat(style.bottom), color: style.backgroundColor };
    }));
    assert.ok(parent && first && second);
    assert.ok(Math.abs(parent.left - first.left) < 1 && Math.abs(first.left - second.left) < 1);
    assert.ok(parent.bottom < first.top);
    assert.ok(Math.abs(first.bottom - second.top) < 1);
    assert.notEqual(parent.color, first.color);
  }
  await page.locator("#editor-settings summary").click();
  const toggle = page.getByRole("checkbox", {name:"Git göstergelerini göster"});
  await toggle.uncheck();
  assert.equal(await page.locator("#split-root .git-added").count(), 0);
  assert.equal(await page.locator(".git-source-gutter").count(), 0);
  await page.locator("#btn-live").click();
  assert.equal(await page.locator("#live-root .git-added").count(), 0);
  await page.locator("#editor-settings summary").click();
  await toggle.check();
  assert.ok(await page.locator("#live-root .git-added").count());
  assert.deepEqual(await page.evaluate(() => window.__posted
    .filter(m => m.type === "set-editor-preference" && m.key === "showGitIndicators").map(m => m.value)), [false, true]);
});

test("yalnızca son liste maddesinin Git çizgisi mavi olur",async()=>{
  const base="- Elma\n- Armut\n  - Yeşil elma\n  - Deveci armudu\n- Muz\n";
  await page.evaluate(base=>{
    window.postMessage({proto:1,type:"update",text:base.replace("Muz","Muza"),version:2},"*");
    window.postMessage({proto:1,type:"git-baseline",text:base},"*");
  },base);
  for(const mode of ["live","reading","split"]){
    await page.evaluate(mode=>window.__karacaTest.setMode(mode),mode); await page.waitForTimeout(100);
    const root=mode==="live"?"#live-root":mode==="reading"?"#reading-root":"#split-root";
    assert.equal(await page.locator(root+" .git-modified").count(),1);
    assert.equal((await page.locator(root+" li.git-modified").innerText()).trim(),"Muza");
  }
});


test("tablo üzerinde hızlı işlemler, satır/sütun seçme ve Delete ile silme",async()=>{
  const text="# Tablo denemesi\n\n| Ad | Değer |\n| --- | --- |\n| Bir | 1 |\n| İki | 2 |\n\nSon.";
  await page.evaluate(text=>window.postMessage({proto:1,type:"update",text,version:2},"*"),text);
  const cell=page.locator("#live-root td").filter({hasText:"Bir"});await cell.waitFor();
  const box=await cell.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  const quick=page.getByRole("toolbar",{name:"Tablo kısayolları",exact:true});await quick.waitFor({state:"visible"});
  await quick.getByRole("button",{name:"Alta satır ekle",exact:true}).click();assert.equal(await page.locator("#live-root tr").count(),4);
  await page.keyboard.press(`${modifier}+z`);assert.equal(await page.locator("#live-root tr").count(),3);
  await cell.click();await quick.getByRole("button",{name:"Satırı seç",exact:true}).click();
  assert.equal(await page.locator("#live-root .selectedCell").count(),2);
  await page.keyboard.press("Delete");assert.equal(await page.locator("#live-root tr").count(),2);
  assert.doesNotMatch(await page.locator("#live-root").innerText(),/Bir/);
  await page.keyboard.press(`${modifier}+z`);assert.equal(await page.locator("#live-root tr").count(),3);
  await cell.click();await page.getByRole("button",{name:"Tablo",exact:true}).click();
  const menu=page.getByRole("menu",{name:"Tablo işlemleri",exact:true});await menu.waitFor();
  await page.screenshot({path:path.join(__dirname,"../out/table-menu-paket-26.png")});
  await menu.getByRole("menuitem",{name:"Sağa sütun ekle",exact:true}).click();assert.equal(await page.locator("#live-root th").count(),3);
  await page.keyboard.press("Alt+Shift+ArrowDown");assert.equal(await page.locator("#live-root tr").count(),4);
  await page.evaluate(()=>window.__karacaTest.rich.flush());
  assert.doesNotMatch(await page.evaluate(()=>window.__karacaTest.sync.text),/<(?:table|button)|table-cell-controls|table-action-menu/);
  await page.evaluate(()=>window.__karacaTest.setMode("reading"));assert.equal(await quick.isVisible(),false);
});

test("tablo hızlı işlemleri dar ekranda taşmaz ve yalnız hedef tabloyu düzenler",async()=>{
  await page.setViewportSize({width:390,height:780});
  const text="| A | B |\n| --- | --- |\n| Bir | 1 |\n\nAra metin.\n\n| C | D |\n| --- | --- |\n| İki | 2 |";
  await page.evaluate(text=>window.postMessage({proto:1,type:"update",text,version:2},"*"),text);
  const first=page.locator("#live-root table").nth(0),second=page.locator("#live-root table").nth(1);
  await first.locator("td").first().click();
  const cell=second.locator("td").first(),rect=await cell.boundingBox();await page.mouse.move(rect.x+30,rect.y+10);
  const quick=page.getByRole("toolbar",{name:"Tablo kısayolları",exact:true});await quick.waitFor({state:"visible"});
  const box=await quick.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390);
  await quick.getByRole("button",{name:"Sağa sütun ekle",exact:true}).click();
  assert.equal(await first.locator("th").count(),2);assert.equal(await second.locator("th").count(),3);
  await second.locator("td").first().click();await page.getByRole("button",{name:"Tablo",exact:true}).click();
  const menu=page.getByRole("menu",{name:"Tablo işlemleri",exact:true}),menuBox=await menu.boundingBox();
  assert.ok(menuBox.x>=0&&menuBox.x+menuBox.width<=390);assert.ok(menuBox.y>=0&&menuBox.y+menuBox.height<=780);
  await page.screenshot({path:path.join(__dirname,"../out/table-mobile-paket-26.png")});
});

test("üçüncü satırdan hızlı işlem düğmesine giderken hedef satır korunur", async () => {
  const text = "| A | B |\n| --- | --- |\n| İkinci | 2 |\n| Üçüncü | 3 |\n| Dördüncü | 4 |";
  await page.evaluate(text => window.postMessage({ proto: 1, type: "update", text, version: 2 }, "*"), text);
  const cell = page.getByRole("cell", { name: "Üçüncü", exact: true });
  await cell.waitFor();
  const rect = await cell.boundingBox();
  await page.mouse.move(rect.x + 12, rect.y + rect.height / 2);
  const button = page.getByRole("toolbar", { name: "Tablo kısayolları" }).getByRole("button", { name: "Alta satır ekle" });
  await button.waitFor();
  const target = await button.boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });
  await page.mouse.down();
  await page.mouse.up();
  assert.deepEqual(await page.locator("#live-root tr").allTextContents(), ["AB", "İkinci2", "Üçüncü3", "", "Dördüncü4"]);
});
