const { invoke } = window.__TAURI_INTERNALS__;
const find = (id) => document.getElementById(id);
const buttons = [...document.querySelectorAll("[data-choice]")];
let shown = null;

/** All of the text comes from a Bot: only ever as text, never as markup. */
async function look() {
  const next = await invoke("question").catch(() => null);
  if (next?.id === shown) return;
  shown = next?.id ?? null;
  document.querySelector(".ask").hidden = !next;
  if (!next) return;
  find("title").textContent = `${next.bot}要${next.title}`;
  find("who").textContent = next.task ? `任务：${next.task}` : "在和你的对话里";
  find("detail").textContent = next.detail;
  find("detail").scrollTop = 0;
  find("warning").hidden = !next.script;
  document.querySelector('[data-choice="always"]').hidden = !next.lasting;
  // It can come up under a click that was meant for something else.
  for (const button of buttons) button.disabled = true;
  setTimeout(() => { if (shown === next.id) for (const button of buttons) button.disabled = false; }, 800);
}

for (const button of buttons) {
  button.addEventListener("click", async () => {
    for (const other of buttons) other.disabled = true;
    await invoke("decide", { id: shown, choice: button.dataset.choice });
    await look();
  });
}
setInterval(() => void look(), 300);
void look();
