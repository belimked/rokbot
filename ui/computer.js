const { invoke } = window.__TAURI_INTERNALS__;
const find = (id) => document.getElementById(id);
const make = (tag, set = {}, ...inside) => { const element = Object.assign(document.createElement(tag), set); element.append(...inside); return element; };
let known = "";

async function attempt(command, args) {
  find("error").textContent = "";
  try { await invoke(command, args); } catch (error) { find("error").textContent = String(error); }
  known = "";
  await draw();
}

function choose(label, value, options, onChoose) {
  const select = make("select", { ariaLabel: label }, ...options.map(([id, name]) => make("option", { value: id, textContent: name, selected: id === value })));
  select.addEventListener("change", () => onChoose(select.value));
  return select;
}

function folder({ path, write }) {
  const remove = make("button", { className: "plain", textContent: "移除" });
  remove.addEventListener("click", () => void attempt("computer_remove_folder", { path }));
  return make("li", {}, make("span", {}, path), choose(`${path} 的权限`, write ? "write" : "look", [["look", "只能看"], ["write", "能看能改"]], (value) => void attempt("computer_set_folder", { path, write: value === "write" })), remove);
}

function bot([id, { name, blocked, always }]) {
  const looks = always.includes("use"), edits = always.includes("change");
  const runs = always.includes("run");
  const value = blocked ? "never" : runs ? (looks && edits ? "all" : "run") : edits ? "edit" : looks ? "look" : "ask";
  return make("li", {}, make("span", {}, name || id), choose(`${name} 的权限`, value, [["ask", "每个任务都问"], ["look", "看文件不用问"], ["edit", "看和改文件都不用问"], ["run", "执行脚本不用问"], ["all", "文件和脚本都不用问"], ["never", "不能用这台电脑"]],
    (next) => void attempt("computer_set_bot", { id, blocked: next === "never", look: ["look", "edit", "all"].includes(next), edit: ["edit", "all"].includes(next), run: ["run", "all"].includes(next) })));
}

const DID = { list: "列出", read: "查看", write: "写入", mkdir: "新建文件夹", move: "移动", delete: "删除", run: "执行" };
const line = ({ at, bot: who, task, op, what, outcome }) => make("li", { className: "past" }, make("span", {},
  make("small", { textContent: `${new Date(at).toLocaleString("zh-CN", { hour12: false })}  ${who}${task ? ` · ${task}` : ""}` }),
  make("span", { className: "what", textContent: `${DID[op] ?? op} ${what}` }), make("small", { textContent: outcome, className: outcome === "做了" ? "" : "bad" })));

async function draw() {
  const state = await invoke("computer_state");
  // Drawn anew only for something new: a menu that is open stays open.
  const now = JSON.stringify(state);
  if (now === known) return;
  known = now;
  find("switch").checked = state.enabled;
  find("status").textContent = !state.enabled ? state.problem || "关着，Bot 碰不到这台电脑" : state.connected ? "开着，已连上" : state.problem || "正在连接";
  const fill = (id, items, empty) => find(id).replaceChildren(...(items.length ? items : [make("li", { className: "none", textContent: empty })]));
  fill("folders", state.folders.map(folder), "还没有选");
  fill("bots", Object.entries(state.bots).map(bot), "还没有 Bot 用过这台电脑");
  fill("log", state.log.map(line), "还没有");
}

find("switch").addEventListener("change", async (event) => {
  event.target.disabled = true;
  await attempt("computer_switch", { on: event.target.checked });
  event.target.disabled = false;
});
find("add").addEventListener("click", () => void attempt("computer_add_folder", {}));
setInterval(() => void draw(), 1000);
void draw();
