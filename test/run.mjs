// On Windows: installs the client, drives it like a user against a stand-in Host, takes pictures.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = 18100, DEBUG = 9333;
const exe = join(process.env.LOCALAPPDATA, "pi-robot", "pi-robot.exe");
const settings = join(process.env.APPDATA, "app.pirobot.desktop", "settings.json");
const bundle = "src-tauri/target/release/bundle/nsis";
mkdirSync("shots", { recursive: true });

function check(ok, what) { if (!ok) throw new Error(what); }
async function until(what, test, limit = 30_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(200)) {
    const value = await Promise.resolve().then(test).catch(() => undefined);
    if (value) return value;
  }
  throw new Error(`timed out: ${what}`);
}

let host;
const asked = [];
// What the client asks for and answers, see computer.rs.
const orders = [], answers = new Map();
let holding = null, signedIn = "", tokens = 0, removed = false;
const body = async (request) => { let text = ""; for await (const part of request) text += part; return JSON.parse(text); };
function give(order) { orders.push(order); holding?.(); }
async function computer(request, response) {
  const send = (status, value) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (request.url === "/api/computers") { signedIn = request.headers.cookie ?? ""; await body(request); tokens++; removed = false; return send(200, { id: "pc_1", token: `pc_token${tokens}` }); }
  if (removed || request.headers.authorization !== `Bearer pc_token${tokens}`) return send(401, {});
  if (request.url.startsWith("/computer/next")) {
    if (orders.length === 0) await new Promise((resolve) => { holding = resolve; setTimeout(resolve, 2000); });
    return send(200, orders.shift() ?? {});
  }
  answers.set(request.url.split("/").pop(), await body(request));
  send(200, { ok: true });
}
let last = 0;
const bot = { bot: "b_1", botName: "图纸助手", scope: "j_1", task: "整理报价" };
/** Gives an order; the answer comes when the client has done it. */
function order(op, args = {}, about = bot) {
  const id = `o_${++last}`;
  give({ id, ...about, op, args });
  return { id, answer: () => until(`the answer to ${op}`, () => answers.get(id)), waits: () => !answers.has(id) };
}
function startHost() {
  host = createServer((request, response) => {
    asked.push(request.url);
    if (request.url === "/healthz") return response.setHeader("Content-Type", "application/json").end('{"ok":true,"engine":true,"version":"test"}');
    if (request.url.startsWith("/computer/") || request.url === "/api/computers") return void computer(request, response);
    if (request.url === "/report.txt") return response.setHeader("Content-Disposition", "attachment; filename=report.txt").end("report");
    response.setHeader("Content-Type", "text/html; charset=utf-8").setHeader("Set-Cookie", "pirobot_test=signed-in; Path=/; HttpOnly; SameSite=Strict").setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost");
    response.end('<title>stand-in</title><h1>Host</h1><a id="file" href="/report.txt" target="_blank">file</a>');
  });
  return new Promise((resolve) => host.listen(PORT, "127.0.0.1", resolve));
}
const stopHost = () => new Promise((resolve) => { host.close(resolve); host.closeAllConnections(); });

/** The page in the client's window, over the debugging port. */
async function page(name = "") {
  const own = /\/(computer|confirm)\.html/;
  const target = await until(`the window ${name}`, async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find((item) => item.type === "page" && (name ? item.url.includes(`/${name}.html`) : !own.test(item.url))));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = (event) => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message); waiting.delete(message.id); };
  const call = (method, params = {}) => new Promise((resolve) => { waiting.set(++last, resolve); socket.send(JSON.stringify({ id: last, method, params })); });
  return {
    async run(expression) {
      const { result } = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    async shot(name) { writeFileSync(`shots/${name}.png`, Buffer.from((await call("Page.captureScreenshot")).result.data, "base64")); },
    close: () => socket.close(),
  };
}

// The policy, not the environment variable: WebView2 ignores that one for administrators.
execFileSync("reg", ["add", "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", "pi-robot.exe", "/t", "REG_SZ", "/d", `--remote-debugging-port=${DEBUG}`, "/f"]);
const powershell = (command) => execFileSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" });
const notices = () => powershell('[Console]::OutputEncoding=[Text.Encoding]::UTF8; [void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]; [Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory("app.pirobot.desktop") | ForEach-Object { $_.Content.InnerText }');
const launch = (...args) => spawn(exe, args, { detached: true, stdio: "ignore" }).unref();
const count = () => execFileSync("tasklist", ["/fi", "imagename eq pi-robot.exe", "/nh"], { encoding: "utf8" }).split("pi-robot.exe").length - 1;
const kill = async () => { execFileSync("taskkill", ["/f", "/t", "/im", "pi-robot.exe"]); await until("the end", () => count() === 0); };
const desktop = (name) => execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $s=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object Drawing.Bitmap $s.Width,$s.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save("$PWD\\shots\\${name}.png")`]);
const fill = (address) => `{ const i = document.getElementById("address"); i.value = ${JSON.stringify(address)}; document.querySelector("form").requestSubmit(); }`;

async function step(name, run) {
  try { await run(); console.log(`ok    ${name}`); } catch (error) {
    try { desktop("failed"); console.log(powershell("Get-CimInstance Win32_Process -Filter \"name='msedgewebview2.exe'\" | Select-Object -First 1 -ExpandProperty CommandLine")); } catch { /* the reason matters more */ } console.log(`FAIL  ${name}: ${error.message}`); process.exit(1); }
}

await step("installs without questions", async () => {
  const setup = readdirSync(bundle).find((file) => file.endsWith("-setup.exe"));
  execFileSync(join(bundle, setup), ["/S"]);
  await until("the program", () => existsSync(exe));
  rmSync(settings, { force: true });
  powershell(`Add-Type -AssemblyName System.Drawing; [Drawing.Icon]::ExtractAssociatedIcon("${exe}").ToBitmap().Save("$PWD\\shots\\0-icon.png")`);
});

await startHost();
await step("asks for the Host and says what is wrong", async () => {
  launch();
  const window = await page();
  await until("the form", () => window.run('document.querySelector("button")?.textContent === "连接"'));
  await window.shot("1-choose");
  await window.run(fill("127.0.0.1:1"));
  await until("the error", () => window.run('document.getElementById("error").textContent.includes("连不上")'));
  await window.shot("2-wrong");
  await window.run(fill(`127.0.0.1:${PORT}`));
  await until("the Host's page", () => window.run('document.title === "stand-in"'));
  check(JSON.parse(readFileSync(settings, "utf8")).host === `http://127.0.0.1:${PORT}/`, "the address was not kept");
  window.close();
});

await step("the Host's page may show notices and nothing else", async () => {
  const window = await page();
  const call = (command, args) => window.run(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(() => "done", (error) => "refused: " + error)`);
  check(await call("notify", { title: "图纸助手", body: "报价单做好了", bot: "b_1" }) === "done", `notice: ${await call("notify", { title: "x", body: "x", bot: "b_1" })}`);
  await sleep(1500);
  desktop("3-notice");
  // The machine may keep quiet; Windows' own list tells whether the notice arrived.
  check(notices().includes("报价单做好了"), `Windows has: ${notices()}`);
  for (const [command, args] of [["connect", { address: "http://127.0.0.1:1" }], ["start", {}], ["plugin:opener|open_url", { url: "https://example.com" }], ["plugin:autostart|enable", {}], ["plugin:window|close", { label: "main" }],
    ["computer_state", {}], ["computer_switch", { on: true }], ["computer_set_folder", { path: "C:\\", write: true }], ["computer_set_bot", { id: "b_1", blocked: false, look: true, edit: true, run: true }], ["question", {}], ["decide", { id: "o_1", choice: "always" }]]) {
    const answer = await call(command, args);
    check(answer.startsWith("refused"), `${command} was allowed`);
  }
  window.close();
});

await step("files are saved, the page stays", async () => {
  const window = await page();
  await window.run('document.getElementById("file").click()');
  const downloads = join(process.env.USERPROFILE, "Downloads");
  await until("the download", () => existsSync(join(downloads, "report.txt"))).catch(async (error) => {
    const before = asked.length;
    await window.run('location.href = "/report.txt"');
    await sleep(3000);
    console.log(`opened directly: asked for ${asked.slice(before).join(" ")}`);
    throw new Error(`${error.message}; asked for ${asked.join(" ")}; downloads: ${existsSync(downloads) ? readdirSync(downloads).join(" ") : "no folder"}; at ${powershell("(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path").trim()}`);
  });
  await until("its notice", () => notices().includes("report.txt"));
  check(await window.run("document.title") === "stand-in", "the page was left");
  window.close();
});

const stored = join(process.env.APPDATA, "app.pirobot.desktop", "computer.json");
const work = join(process.env.USERPROFILE, "Bot 资料"), outside = join(process.env.USERPROFILE, "别处");
const press = async (window, choice) => { await until(`${choice} to be ready`, () => window.run(`!document.querySelector('[data-choice="${choice}"]').disabled && !document.querySelector(".ask").hidden`)); await window.run(`document.querySelector('[data-choice="${choice}"]').click()`); };
const asking = (window, words) => until(`the question ${words}`, () => window.run(`!document.querySelector(".ask").hidden && document.querySelector(".ask").innerText.includes(${JSON.stringify(words)})`));
const base64 = (text) => Buffer.from(text).toString("base64");

await step("the user lets Bots use this computer", async () => {
  mkdirSync(join(work, "只看"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(work, "报价A.txt"), "单价 32.5");
  writeFileSync(join(outside, "秘密.txt"), "x");
  // The dialog for a folder is Windows' own; what it does with the answer is tested in rules.rs.
  await kill();
  writeFileSync(stored, JSON.stringify({ folders: [{ path: work, write: true }, { path: join(work, "只看"), write: false }] }));
  launch("--computer");
  const window = await page("computer");
  await until("the settings", () => window.run('document.getElementById("folders").innerText.includes("报价") || document.getElementById("folders").innerText.includes("Bot 资料")'));
  check(!(await window.run('document.getElementById("switch").checked')), "it is on by itself");
  await until("the Host's page", async () => { const main = await page(); const there = await main.run('document.title === "stand-in"'); main.close(); return there; });
  await window.run('document.getElementById("switch").click()');
  await until("the connection", () => window.run('document.getElementById("status").textContent.includes("已连上")'));
  check(signedIn.includes("pirobot_test=signed-in"), `signed in with: ${signedIn}`);
  await window.shot("5-computer");
  window.close();
});

await step("asks before the first look, then not again in this task", async () => {
  const first = order("list", { path: work });
  const window = await page("confirm");
  await asking(window, "图纸助手要查看这些文件夹里的文件");
  await window.shot("6-confirm");
  desktop("7-confirm-screen");
  check(first.waits(), "did not wait");
  await press(window, "task");
  const list = await first.answer();
  check(list.ok && list.result.items.some((item) => item.name === "报价A.txt"), JSON.stringify(list));
  const read = await order("read", { path: join(work, "报价A.txt") }).answer();
  check(Buffer.from(read.result.data, "base64").toString() === "单价 32.5", JSON.stringify(read));
  window.close();
});

await step("nothing outside of the folders, and it does not even ask", async () => {
  for (const [op, args] of [["read", { path: join(outside, "秘密.txt") }], ["read", { path: `${work}\\..\\别处\\秘密.txt` }], ["write", { path: join(work, "只看", "b.txt"), data: base64("x") }], ["read", { path: stored }], ["delete", { path: work }]]) {
    const answer = await order(op, args).answer();
    check(!answer.ok, `${op} ${args.path} was allowed`);
  }
});

await step("changes files after asking once, keeps what was there", async () => {
  const window = await page("confirm");
  const first = order("write", { path: join(work, "新", "比价.txt"), data: base64("比价") });
  await asking(window, "比价.txt");
  await press(window, "always");
  check((await first.answer()).ok, "not written");
  check(readFileSync(join(work, "新", "比价.txt"), "utf8") === "比价", "wrong content");
  const other = { ...bot, scope: "j_2" };
  const again = await order("write", { path: join(work, "新", "比价.txt"), data: base64("改") }, other).answer();
  check(!again.ok && again.error.includes("同名"), JSON.stringify(again));
  check((await order("write", { path: join(work, "新", "比价.txt"), data: base64("改"), overwrite: true }, other).answer()).ok, "not overwritten");
  check((await order("move", { path: join(work, "新", "比价.txt"), to: join(work, "比价2.txt") }, other).answer()).ok, "not moved");
  check(readFileSync(join(work, "比价2.txt"), "utf8") === "改", "moved something else");
  window.close();
});

await step("deletes into the recycle bin, asks every time", async () => {
  const window = await page("confirm");
  const first = order("delete", { path: join(work, "比价2.txt") });
  await asking(window, "回收站");
  check(await window.run(`document.querySelector('[data-choice="always"]').hidden`), "can be allowed for good");
  await press(window, "deny");
  check((await first.answer()).error.includes("没有同意"), "went on");
  check(existsSync(join(work, "比价2.txt")), "deleted anyway");
  check(!(await order("delete", { path: join(work, "比价2.txt") }).answer()).ok, "asked again in the same task");
  const other = order("delete", { path: join(work, "比价2.txt") }, { ...bot, scope: "j_3" });
  await asking(window, "回收站");
  await press(window, "once");
  check((await other.answer()).ok && !existsSync(join(work, "比价2.txt")), "not deleted");
  check(powershell("(New-Object -ComObject Shell.Application).NameSpace(10).Items() | ForEach-Object Name").includes("2"), "not in the bin");
  window.close();
});

await step("shows a script before it runs it", async () => {
  const window = await page("confirm");
  const first = order("run", { script: "# 看一下\nGet-ChildItem | ForEach-Object Name\n[Environment]::UserName", folder: work, timeout: 30 });
  await asking(window, "Get-ChildItem");
  await window.shot("8-script");
  await press(window, "task");
  const ran = await first.answer();
  check(ran.ok && ran.result.code === 0 && ran.result.output.includes("报价A.txt"), JSON.stringify(ran));
  const failed = await order("run", { script: "Get-Item C:\\没有这个\n'after'" }).answer();
  check(failed.result.code !== 0 && !failed.result.output.includes("after"), JSON.stringify(failed));
  const late = await order("run", { script: "Start-Sleep 60", timeout: 2 }).answer();
  check(late.result.timeout === true, JSON.stringify(late));
  // A program that Windows starts for the script outlives it. Stand-ins: cmd under other names.
  const stand = (name) => `Copy-Item $env:ComSpec "$env:TEMP\\${name}" -Force; $null = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = "$env:TEMP\\${name} /c ping -n 200 127.0.0.1 & rem -Embedding" }`;
  const runs = (name) => execFileSync("tasklist", ["/fi", `imagename eq ${name}`, "/nh"], { encoding: "utf8" }).includes(name);
  powershell(stand("EXCEL.EXE"));
  await until("the user's", () => runs("EXCEL.EXE"));
  const left = await order("run", { script: `${stand("WINWORD.EXE")}\nStart-Sleep 60`, timeout: 12 }).answer();
  check(left.result.timeout && left.result.closed.join() === "WINWORD.EXE", JSON.stringify(left));
  check(!runs("WINWORD.EXE") && runs("EXCEL.EXE"), "closed the wrong one");
  const kept = await order("run", { script: stand("WINWORD.EXE") }).answer();
  check(kept.result.code === 0 && kept.result.closed.length === 0 && runs("WINWORD.EXE"), `closed after it went well: ${JSON.stringify(kept)}`);
  for (const name of ["EXCEL.EXE", "WINWORD.EXE"]) execFileSync("taskkill", ["/f", "/t", "/im", name]);
  // Two at once take turns.
  const [one, two] = ["a", "b"].map((name) => order("run", { script: `"${name} $([DateTimeOffset]::Now.ToUnixTimeMilliseconds())"; Start-Sleep 2; "$([DateTimeOffset]::Now.ToUnixTimeMilliseconds())"` }));
  const times = (await Promise.all([one.answer(), two.answer()])).map((ran) => ran.result.output.match(/\d{13}/g).map(Number)).sort((x, y) => x[0] - y[0]);
  check(times[1][0] >= times[0][1], `at the same time: ${JSON.stringify(times)}`);
  // Allowed for good, another task runs at once; but not what deletes.
  const more = order("run", { script: "'first'" }, { ...bot, scope: "j_20" });
  await asking(window, "first");
  await press(window, "always");
  check((await more.answer()).ok, "not run");
  check((await order("run", { script: "'second'" }, { ...bot, scope: "j_21" }).answer()).result.output.includes("second"), "asked again");
  const risk = order("run", { script: "Remove-Item nothing.txt" }, { ...bot, scope: "j_21" });
  await asking(window, "删除或清空文件");
  await window.shot("8-risk");
  check(await window.run(`document.querySelector('[data-choice="always"]').hidden`), "can be allowed for good");
  await press(window, "deny");
  check(!(await risk.answer()).ok, "ran");
  // The Bot is stopped in the middle.
  const long = order("run", { script: "Start-Sleep 60; 'x' > stopped.txt", folder: work, timeout: 90 });
  await sleep(3000);
  give({ id: long.id, cancel: true });
  check((await long.answer()).error === "已经停止", "went on");
  window.close();
});

await step("a question goes away when nobody waits for it", async () => {
  const window = await page("confirm");
  const first = order("run", { script: "Remove-Item never" }, { ...bot, scope: "j_9" });
  await asking(window, "never");
  give({ id: first.id, cancel: true });
  check(!(await first.answer()).ok, "ran");
  await until("the empty window", () => window.run('document.querySelector(".ask").hidden'));
  window.close();
});

await step("choices can be taken back, and the whole of it", async () => {
  launch("--computer");
  const window = await page("computer");
  await until("the Bot", () => window.run('document.getElementById("bots").innerText.includes("图纸助手")'));
  check(await window.run('document.querySelector("#bots select").value') === "run", "the choice is not shown");
  // The window looks once a second.
  let record = "";
  await until("the record", async () => { record = await window.run('document.getElementById("log").textContent'); return ["超过时间", "出错了", "已经停止"].every((word) => record.includes(word)); }, 10_000).catch(() => { throw new Error(`the record: ${record}`); });
  await window.shot("9-settings");
  await window.run('{ const s = document.querySelector("#bots select"); s.value = "never"; s.dispatchEvent(new Event("change")); }');
  await until("the change", () => JSON.parse(readFileSync(stored, "utf8")).bots.b_1.blocked);
  check((await order("list", { path: work }).answer()).error.includes("不让"), "still allowed");
  removed = true;
  await until("the end", () => window.run('!document.getElementById("switch").checked && document.getElementById("status").textContent.includes("移除")'), 60_000);
  check(!JSON.parse(readFileSync(stored, "utf8")).enabled, "still on");
  window.close();
});

await step("a second start shows the first", async () => {
  launch();
  await sleep(3000);
  check(count() === 1, `${count()} running`);
});

await step("closing the window keeps it running", async () => {
  execFileSync("powershell", ["-NoProfile", "-Command", "(Get-Process pi-robot).CloseMainWindow()"]);
  await sleep(1500);
  check(count() === 1, "it ended");
  const window = await page();
  const late = await window.run("new Promise((resolve) => { const at = performance.now(); setTimeout(() => resolve(performance.now() - at), 500); })");
  check(late < 900, `the hidden page sleeps: ${late} ms`);
  window.close();
});

await step("starts while the Host is away and connects later", async () => {
  await kill();
  await stopHost();
  launch();
  const window = await page();
  await until("the error", () => window.run('document.getElementById("error").textContent.length > 0'));
  await window.shot("4-away");
  await startHost();
  await window.run('document.querySelector("form").requestSubmit()');
  await until("the Host's page", () => window.run('document.title === "stand-in"'));
  window.close();
});

await kill();
await stopHost();
