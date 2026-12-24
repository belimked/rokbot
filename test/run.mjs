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
function startHost() {
  host = createServer((request, response) => {
    asked.push(request.url);
    if (request.url === "/healthz") return response.setHeader("Content-Type", "application/json").end('{"ok":true,"engine":true,"version":"test"}');
    if (request.url === "/report.txt") return response.setHeader("Content-Disposition", "attachment; filename=report.txt").end("report");
    response.setHeader("Content-Type", "text/html; charset=utf-8").setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost");
    response.end('<title>stand-in</title><h1>Host</h1><a id="file" href="/report.txt" target="_blank">file</a>');
  });
  return new Promise((resolve) => host.listen(PORT, "127.0.0.1", resolve));
}
const stopHost = () => new Promise((resolve) => { host.close(resolve); host.closeAllConnections(); });

/** The page in the client's window, over the debugging port. */
async function page() {
  const target = await until("the window", async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find((item) => item.type === "page"));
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
  for (const [command, args] of [["connect", { address: "http://127.0.0.1:1" }], ["start", {}], ["plugin:opener|open_url", { url: "https://example.com" }], ["plugin:autostart|enable", {}], ["plugin:window|close", { label: "main" }]]) {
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
