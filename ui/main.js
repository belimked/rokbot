const { invoke } = window.__TAURI_INTERNALS__;
const find = (id) => document.getElementById(id);
const form = document.querySelector("form");
const button = document.querySelector("button");

async function connect() {
  const address = find("address").value.trim();
  if (!address) return;
  button.disabled = true;
  button.textContent = "正在连接";
  find("error").textContent = "";
  try {
    await invoke("connect", { address }); // on success the window goes to the Host
  } catch (error) {
    find("error").textContent = String(error);
    button.textContent = "重试";
    button.disabled = false;
  }
}

form.addEventListener("submit", (event) => { event.preventDefault(); void connect(); });
find("address").addEventListener("input", () => { button.textContent = "连接"; });

async function start() {
  const host = await invoke("start");
  if (host) find("address").value = host.replace(/\/$/, "");
  find("address").focus();
  // Opened from the tray to choose another one: do not go straight back.
  if (host && location.hash !== "#change") await connect();
}
void start();
