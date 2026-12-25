//! Does on this computer what Bots ask for, as far as the user allows it. The orders come from the Host;
//! what is allowed is decided and stored here only, in windows of the client itself. The Host's page
//! cannot open, answer or change any of it.
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

use crate::{
    Click,
    rules::{Bot, Choice, Folder, Kind, Tasks, Verdict, acceptable, locate, plain, risky},
    toast,
};

const MAX_FILE: u64 = 32 << 20;
const MAX_ORDER: u64 = 60 << 20;
const MAX_OUTPUT: usize = 1 << 20;
const MAX_SCRIPT: usize = 20_000;
const MAX_ITEMS: usize = 1000;

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Config {
    enabled: bool,
    /// Whose token this is.
    host: Option<Url>,
    token: String,
    folders: Vec<Folder>,
    bots: BTreeMap<String, Bot>,
}

#[derive(Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Order {
    id: String,
    cancel: bool,
    bot: String,
    bot_name: String,
    scope: String,
    task: String,
    op: String,
    args: Value,
}

#[derive(Clone, Serialize)]
pub struct Question {
    id: String,
    bot: String,
    task: String,
    title: &'static str,
    detail: String,
    script: bool,
    /// What in the script to look at.
    risk: Option<&'static str>,
    lasting: bool,
}

#[derive(Default)]
pub struct Computer {
    config: Mutex<Config>,
    tasks: Mutex<Tasks>,
    questions: Mutex<VecDeque<(Question, mpsc::Sender<Choice>)>>,
    /// Held while a script runs. One at a time: they share the programs they drive, and what one leaves
    /// behind could not be told from what another is using.
    running: Mutex<()>,
    /// Orders being carried out; true: nobody wants it any more.
    going: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Goes up whenever following the Host has to start anew or end.
    round: AtomicU64,
    connected: AtomicBool,
    problem: Mutex<String>,
}

fn state(app: &AppHandle) -> tauri::State<'_, Computer> {
    app.state::<Computer>()
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|error| error.to_string())
}

fn change<T>(app: &AppHandle, edit: impl FnOnce(&mut Config) -> T) -> Result<T, String> {
    let state = state(app);
    let mut config = state.config.lock().unwrap();
    let mut next = config.clone();
    let out = edit(&mut next);
    let dir = dir(app)?;
    let write = || -> std::io::Result<()> {
        fs::create_dir_all(&dir)?;
        fs::write(dir.join("computer.new"), serde_json::to_vec_pretty(&next)?)?;
        fs::rename(dir.join("computer.new"), dir.join("computer.json"))
    };
    write().map_err(|error| format!("设置没能保存：{error}"))?;
    *config = next;
    Ok(out)
}

pub fn begin(app: &AppHandle) {
    if let Some(known) = dir(app).ok().and_then(|dir| fs::read(dir.join("computer.json")).ok()).and_then(|raw| serde_json::from_slice(&raw).ok()) {
        *state(app).config.lock().unwrap() = known;
    }
    follow(app);
}

/// The user went to another Host: this one's Bots were not meant.
pub fn host_chosen(app: &AppHandle, host: &Url) {
    let other = state(app).config.lock().unwrap().host.as_ref().is_some_and(|known| known.origin() != host.origin());
    if other {
        let _ = change(app, |config| {
            config.enabled = false;
            config.host = None;
            config.token.clear();
            config.bots.clear();
        });
        halt(app);
    }
}

/// Ends everything under way.
fn halt(app: &AppHandle) {
    let state = state(app);
    state.round.fetch_add(1, Ordering::SeqCst);
    state.connected.store(false, Ordering::SeqCst);
    for wanted in state.going.lock().unwrap().values() {
        wanted.store(true, Ordering::SeqCst);
    }
    state.questions.lock().unwrap().clear();
    *state.tasks.lock().unwrap() = Tasks::default();
}

// --- following the Host

fn agent(seconds: u64) -> ureq::Agent {
    crate::agent(Duration::from_secs(seconds))
}

fn follow(app: &AppHandle) {
    let state = state(app);
    let round = state.round.fetch_add(1, Ordering::SeqCst) + 1;
    let config = state.config.lock().unwrap().clone();
    let (true, Some(host)) = (config.enabled && !config.token.is_empty(), config.host) else { return };
    let app = app.clone();
    thread::spawn(move || {
        let session = format!("{:x}-{:x}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos(), std::process::id());
        let bearer = format!("Bearer {}", config.token);
        let asking = agent(45);
        let mut pause = 1;
        let mut first = "&first=1"; // answered at once, so that the user sees it is connected
        let current = |app: &AppHandle| crate::computer::state(app).round.load(Ordering::SeqCst) == round;
        while current(&app) {
            let answer = asking
                .get(format!("{host}computer/next?session={session}{first}"))
                .header("Authorization", &bearer)
                .call()
                .and_then(|mut answer| answer.body_mut().with_config().limit(MAX_ORDER).read_json::<Order>());
            if !current(&app) {
                return;
            }
            let here = crate::computer::state(&app);
            match answer {
                Ok(order) => {
                    pause = 1;
                    first = "";
                    here.connected.store(true, Ordering::SeqCst);
                    here.problem.lock().unwrap().clear();
                    if order.cancel {
                        cancel(&app, &order.id);
                    } else if !order.id.is_empty() {
                        let (app, host, bearer) = (app.clone(), host.clone(), bearer.clone());
                        thread::spawn(move || carry_out(&app, &host, &bearer, order));
                    }
                }
                Err(ureq::Error::StatusCode(401)) => {
                    let _ = change(&app, |config| {
                        config.enabled = false;
                        config.token.clear();
                    });
                    halt(&app);
                    *here.problem.lock().unwrap() = "这台电脑已经在 Host 上被移除，需要的话重新打开".into();
                    let _ = toast(&app, "Bot 不能再使用这台电脑", "它已经在 Host 上被移除", Click::Show);
                    return;
                }
                Err(_) => {
                    first = "&first=1";
                    here.connected.store(false, Ordering::SeqCst);
                    *here.problem.lock().unwrap() = "连不上 Host，正在重试".into();
                    thread::sleep(Duration::from_secs(pause));
                    pause = (pause * 2).min(20);
                }
            }
        }
    });
}

fn cancel(app: &AppHandle, id: &str) {
    let state = state(app);
    if let Some(wanted) = state.going.lock().unwrap().get(id) {
        wanted.store(true, Ordering::SeqCst);
    }
    state.questions.lock().unwrap().retain(|(question, _)| question.id != id);
}

fn carry_out(app: &AppHandle, host: &Url, bearer: &str, order: Order) {
    let state = state(app);
    let ended = Arc::new(AtomicBool::new(false));
    state.going.lock().unwrap().insert(order.id.clone(), ended.clone());
    let result = act(app, &order, &ended);
    state.going.lock().unwrap().remove(&order.id);
    if order.op != "info" {
        let outcome = match &result {
            Err(error) => error.clone(),
            Ok(done) if done.get("timeout") == Some(&Value::Bool(true)) => "超过时间，停掉了".into(),
            Ok(done) if done.get("code").is_some_and(|code| code != &json!(0)) => "执行了，但出错了".into(),
            Ok(_) => "做了".into(),
        };
        note(app, &order, &outcome);
    }
    let body = match result {
        Ok(result) => json!({ "ok": true, "result": result }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    for pause in [1, 3, 9, 0] {
        match agent(600).post(format!("{host}computer/answers/{}", order.id)).header("Authorization", bearer).send_json(&body) {
            Ok(_) | Err(ureq::Error::StatusCode(400..=499)) => return,
            Err(_) => thread::sleep(Duration::from_secs(pause)),
        }
    }
}

// --- asking the user

fn permit(app: &AppHandle, order: &Order, kind: Kind, title: &'static str, detail: String) -> Result<(), String> {
    let state = state(app);
    let (send, receive) = mpsc::channel();
    {
        // Held while asking is decided, so that two orders at once do not both ask for the same.
        let config = state.config.lock().unwrap();
        if !config.enabled {
            return Err("用户关掉了“让 Bot 使用这台电脑”".into());
        }
        match state.tasks.lock().unwrap().verdict(&config.bots, &order.bot, &order.scope, kind) {
            Verdict::Allowed => return Ok(()),
            Verdict::Refused(why) => return Err(why.into()),
            Verdict::Ask => {}
        }
        let question = Question {
            id: order.id.clone(),
            bot: order.bot_name.clone(),
            task: order.task.clone(),
            title,
            risk: if kind == Kind::Risky { risky(&detail) } else { None },
            detail,
            script: matches!(kind, Kind::Run | Kind::Risky),
            lasting: kind.lasting(),
        };
        state.questions.lock().unwrap().push_back((question, send));
    }
    show_question(app);
    let choice = receive.recv().map_err(|_| "已经停止".to_string())?;
    state.tasks.lock().unwrap().decide(&order.bot, &order.scope, kind, choice);
    if choice == Choice::Always && kind.lasting() {
        change(app, |config| {
            let bot = config.bots.entry(order.bot.clone()).or_default();
            if !bot.always.contains(&kind) {
                bot.always.push(kind);
            }
        })?;
    }
    if choice == Choice::Deny { Err("用户没有同意。不要换别的办法再试，先说明情况".into()) } else { Ok(()) }
}

fn show_question(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("confirm") {
        let _ = window.show();
        return;
    }
    let built = WebviewWindowBuilder::new(app, "confirm", WebviewUrl::App("confirm.html".into()))
        .title("pi-robot 要你确认")
        .inner_size(560.0, 460.0)
        .min_inner_size(420.0, 320.0)
        .center()
        .always_on_top(true)
        // What the user is typing elsewhere must not answer it.
        .focused(false)
        .additional_browser_args(crate::BROWSER)
        .build();
    if built.is_err() && app.get_webview_window("confirm").is_none() {
        // Nobody can answer what cannot be shown.
        state(app).questions.lock().unwrap().clear();
    }
}

#[tauri::command]
pub async fn question(app: AppHandle) -> Option<Question> {
    let next = state(&app).questions.lock().unwrap().front().map(|(question, _)| question.clone());
    if next.is_none() {
        if let Some(window) = app.get_webview_window("confirm") {
            let _ = window.hide();
        }
    }
    next
}

#[tauri::command]
pub async fn decide(app: AppHandle, id: String, choice: Choice) {
    answer(&app, &id, choice);
}

fn answer(app: &AppHandle, id: &str, choice: Choice) {
    let state = state(app);
    let mut questions = state.questions.lock().unwrap();
    if let Some(at) = questions.iter().position(|(question, _)| question.id == id) {
        if let Some((_, waiting)) = questions.remove(at) {
            let _ = waiting.send(choice);
        }
    }
}

/// The window was closed: that is a no to what it showed.
pub fn dismissed(app: &AppHandle) {
    let id = state(app).questions.lock().unwrap().front().map(|(question, _)| question.id.clone());
    if let Some(id) = id {
        answer(app, &id, Choice::Deny);
    }
}

// --- doing it

fn text<'a>(order: &'a Order, name: &str) -> Result<&'a str, String> {
    order.args.get(name).and_then(Value::as_str).filter(|text| !text.is_empty()).ok_or_else(|| format!("少了 {name}"))
}

fn act(app: &AppHandle, order: &Order, ended: &AtomicBool) -> Result<Value, String> {
    let folders = {
        let state = state(app);
        let known = state.config.lock().unwrap().bots.get(&order.bot).is_some_and(|bot| bot.name == order.bot_name);
        if !known {
            change(app, |config| config.bots.entry(order.bot.clone()).or_default().name = order.bot_name.clone())?;
        }
        let folders = state.config.lock().unwrap().folders.clone();
        folders
    };
    let own = dir(app)?;
    let at = |name: &str, write: bool| locate(&folders, &own, text(order, name)?, write);
    let shown = |path: &Path| plain(path).display().to_string();
    let failed = |what: &str| { let what = what.to_string(); move |error: std::io::Error| format!("{what}：{error}") };
    let look = || {
        let list = folders.iter().map(|folder| format!("{}（{}）", folder.path.display(), if folder.write { "能看能改" } else { "只能看" })).collect::<Vec<_>>().join("\n");
        permit(app, order, Kind::Use, "查看这些文件夹里的文件", if list.is_empty() { "你还没有选文件夹".into() } else { list })
    };
    match order.op.as_str() {
        "info" => {
            look()?;
            Ok(json!({ "system": "Windows", "user": std::env::var("USERNAME").unwrap_or_default(), "folders": folders }))
        }
        "list" => {
            let path = at("path", false)?;
            look()?;
            let mut items = Vec::new();
            for entry in fs::read_dir(&path).map_err(failed("打不开文件夹"))?.flatten() {
                let Ok(about) = entry.metadata() else { continue };
                let modified = about.modified().ok().and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map_or(0, |at| at.as_secs());
                items.push(json!({ "name": entry.file_name().to_string_lossy(), "folder": about.is_dir(), "size": about.len(), "modified": modified }));
                if items.len() > MAX_ITEMS {
                    break;
                }
            }
            let more = items.len() > MAX_ITEMS;
            items.truncate(MAX_ITEMS);
            Ok(json!({ "items": items, "more": more }))
        }
        "read" => {
            let path = at("path", false)?;
            look()?;
            let limit = order.args.get("limit").and_then(Value::as_u64).unwrap_or(MAX_FILE).min(MAX_FILE);
            let file = fs::File::open(&path).map_err(failed("打不开文件"))?;
            let about = file.metadata().map_err(failed("打不开文件"))?;
            if !about.is_file() {
                return Err("这不是文件".into());
            }
            if order.args.get("whole") == Some(&Value::Bool(true)) && about.len() > limit {
                return Err("文件超过 32 MB，传不过去".into());
            }
            let mut content = Vec::new();
            file.take(limit).read_to_end(&mut content).map_err(failed("读不了文件"))?;
            Ok(json!({ "data": STANDARD.encode(content) }))
        }
        "write" => {
            let path = at("path", true)?;
            let content = STANDARD.decode(order.args.get("data").and_then(Value::as_str).unwrap_or_default()).map_err(|_| "内容不完整".to_string())?;
            let overwrite = order.args.get("overwrite") == Some(&Value::Bool(true));
            if path.is_dir() {
                return Err("这里已经有一个同名文件夹".into());
            }
            if path.exists() && !overwrite {
                return Err("已经有同名文件，没有覆盖。请换个名字".into());
            }
            permit(app, order, Kind::Change, "新建和修改文件", format!("{}：{}", if path.exists() { "覆盖" } else { "新建" }, shown(&path)))?;
            let parent = path.parent().ok_or("路径不对")?;
            fs::create_dir_all(parent).map_err(failed("建不了文件夹"))?;
            let new = parent.join(format!(".pi-robot-{}", order.id));
            let done = fs::write(&new, content).map_err(failed("写不了文件")).and_then(|()| {
                if path.exists() {
                    if !overwrite {
                        return Err("已经有同名文件，没有覆盖。请换个名字".into());
                    }
                    recycle(&path)?; // can be taken back
                }
                fs::rename(&new, &path).map_err(failed("写不了文件"))
            });
            if done.is_err() {
                let _ = fs::remove_file(&new);
            }
            done.map(|()| json!({ "path": shown(&path) }))
        }
        "mkdir" => {
            let path = at("path", true)?;
            permit(app, order, Kind::Change, "新建和修改文件", format!("新建文件夹：{}", shown(&path)))?;
            fs::create_dir_all(&path).map_err(failed("建不了文件夹"))?;
            Ok(json!({}))
        }
        "move" => {
            let (from, to) = (at("path", true)?, at("to", true)?);
            if !from.exists() {
                return Err("没有这个文件".into());
            }
            if to.exists() && to != from {
                return Err("新位置已经有同名的，没有移动".into());
            }
            permit(app, order, Kind::Change, "新建和修改文件", format!("移动：{}\n到：{}", shown(&from), shown(&to)))?;
            fs::create_dir_all(to.parent().ok_or("路径不对")?).map_err(failed("建不了文件夹"))?;
            fs::rename(&from, &to).map_err(failed("移动不了"))?;
            Ok(json!({}))
        }
        "delete" => {
            let path = at("path", true)?;
            if !path.exists() {
                return Err("没有这个文件".into());
            }
            permit(app, order, Kind::Delete, "把这个放进回收站", format!("{}{}", shown(&path), if path.is_dir() { "\n（整个文件夹）" } else { "" }))?;
            recycle(&path)?;
            Ok(json!({}))
        }
        "run" => {
            let script = text(order, "script")?;
            if script.len() > MAX_SCRIPT {
                return Err(format!("脚本太长，最多 {MAX_SCRIPT} 个字节，否则用户没法看清楚"));
            }
            let folder = match order.args.get("folder").and_then(Value::as_str).filter(|folder| !folder.is_empty()) {
                Some(_) => at("folder", false)?,
                None => folders.iter().find_map(|folder| fs::canonicalize(&folder.path).ok()).unwrap_or_else(std::env::temp_dir),
            };
            permit(app, order, if risky(script).is_some() { Kind::Risky } else { Kind::Run }, "执行这段脚本", script.into())?;
            let seconds = order.args.get("timeout").and_then(Value::as_u64).unwrap_or(120).clamp(1, 1800);
            let state = state(app);
            let _alone = loop {
                match state.running.try_lock() {
                    Ok(alone) => break alone,
                    Err(std::sync::TryLockError::Poisoned(broken)) => break broken.into_inner(),
                    Err(std::sync::TryLockError::WouldBlock) => {}
                }
                if ended.load(Ordering::SeqCst) {
                    return Err("已经停止".into());
                }
                thread::sleep(Duration::from_millis(200));
            };
            run(&order.id, script, &plain(&folder), Duration::from_secs(seconds), ended)
        }
        _ => Err("客户端不认识这个操作，可能要更新客户端".into()),
    }
}

#[cfg(windows)]
fn recycle(path: &Path) -> Result<(), String> {
    trash::delete(plain(path)).map_err(|error| format!("放不进回收站：{error}"))
}

#[cfg(not(windows))]
fn recycle(_: &Path) -> Result<(), String> {
    Err("only on Windows".into())
}

#[cfg_attr(not(windows), allow(unused_mut))]
fn quiet(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no window
    command
}

/// Closes the programs a script that failed or was stopped left running unseen. They are started by Windows
/// and not by the script, so ending it does not end them, and the next script would get hold of a program
/// that is stuck. Only those started since then, for automation, and without a window: never the user's.
fn close_leftovers(since: SystemTime) -> Vec<String> {
    let since = since.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let script = format!(
        "$ErrorActionPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$since = [DateTimeOffset]::FromUnixTimeMilliseconds({since}).LocalDateTime
$known = 'WINWORD.EXE','EXCEL.EXE','POWERPNT.EXE','VISIO.EXE','acad.exe','SLDWORKS.exe','ZWCAD.exe','gcad.exe','wps.exe','et.exe','wpp.exe'
Get-CimInstance Win32_Process | Where-Object {{ $known -contains $_.Name -and $_.CreationDate -ge $since -and $_.CommandLine -match '[-/](Embedding|Automation)' }} | ForEach-Object {{
  $one = Get-Process -Id $_.ProcessId
  if ($one -and $one.MainWindowHandle -eq 0) {{ Stop-Process -Id $one.Id -Force; if ($?) {{ $_.Name }} }}
}}"
    );
    let started = quiet("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut child) = started else { return Vec::new() };
    let begun = Instant::now();
    while matches!(child.try_wait(), Ok(None)) {
        if begun.elapsed() > Duration::from_secs(30) {
            let _ = child.kill();
        }
        thread::sleep(Duration::from_millis(100));
    }
    let mut names = String::new();
    if let Some(mut output) = child.stdout.take() {
        let _ = output.read_to_string(&mut names);
    }
    names.lines().map(|name| name.trim().to_string()).filter(|name| !name.is_empty()).collect()
}

fn run(id: &str, script: &str, folder: &Path, limit: Duration, ended: &AtomicBool) -> Result<Value, String> {
    let file = std::env::temp_dir().join(format!("pi-robot-{id}.ps1"));
    // With the mark at the start PowerShell takes it for UTF-8. An error ends the script, not only a line of it.
    let whole = format!("\u{feff}[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'; $ErrorActionPreference = 'Stop'\r\n{script}\r\n");
    fs::File::create_new(&file).and_then(|mut made| made.write_all(whole.as_bytes())).map_err(|error| format!("脚本没能执行：{error}"))?;
    let since = SystemTime::now();
    let started = quiet("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&file)
        .current_dir(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn();
    let mut child = match started {
        Ok(child) => child,
        Err(error) => {
            let _ = fs::remove_file(&file);
            return Err(format!("脚本没能执行：{error}"));
        }
    };
    let output = Arc::new(Mutex::new((Vec::<u8>::new(), false)));
    let (finished, all_read) = mpsc::channel();
    let pipes: [Option<Box<dyn Read + Send>>; 2] = [child.stdout.take().map(|pipe| Box::new(pipe) as _), child.stderr.take().map(|pipe| Box::new(pipe) as _)];
    for mut pipe in pipes.into_iter().flatten() {
        let (output, finished) = (output.clone(), finished.clone());
        thread::spawn(move || {
            let mut part = [0; 8192];
            while let Ok(size) = pipe.read(&mut part) {
                if size == 0 {
                    break;
                }
                let mut output = output.lock().unwrap();
                output.0.extend_from_slice(&part[..size]);
                if output.0.len() > 2 * MAX_OUTPUT {
                    let extra = output.0.len() - MAX_OUTPUT;
                    output.0.drain(..extra);
                    output.1 = true;
                }
            }
            let _ = finished.send(());
        });
    }
    let begun = Instant::now();
    let (mut code, mut late) = (None, false);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                code = status.code();
                break;
            }
            Ok(None) => {}
            Err(_) => break,
        }
        late = begun.elapsed() > limit;
        if late || ended.load(Ordering::SeqCst) {
            // With everything it started.
            let _ = quiet("taskkill.exe").args(["/F", "/T", "/PID", &child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
            let _ = child.kill();
            let _ = child.wait();
            break;
        }
        thread::sleep(Duration::from_millis(100));
    }
    // A program left running may hold on to the output.
    for _ in 0..2 {
        let _ = all_read.recv_timeout(Duration::from_secs(2));
    }
    let _ = fs::remove_file(&file);
    let stopped = !late && ended.load(Ordering::SeqCst);
    let closed = if stopped || late || code != Some(0) { close_leftovers(since) } else { Vec::new() };
    if stopped {
        return Err("已经停止".into());
    }
    let output = output.lock().unwrap();
    Ok(json!({ "code": code, "output": String::from_utf8_lossy(&output.0), "cut": output.1, "timeout": late, "closed": closed }))
}

// --- the record

fn note(app: &AppHandle, order: &Order, outcome: &str) {
    let what = match order.op.as_str() {
        "run" => order.args.get("script").and_then(Value::as_str).unwrap_or_default().chars().take(2000).collect::<String>(),
        _ => [order.args.get("path"), order.args.get("to")].into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(" → "),
    };
    let at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    let line = json!({ "at": at, "bot": order.bot_name, "task": order.task, "op": order.op, "what": what, "outcome": outcome });
    let Ok(file) = dir(app).map(|dir| dir.join("computer.log")) else { return };
    static WRITING: Mutex<()> = Mutex::new(());
    let _one = WRITING.lock().unwrap();
    if fs::metadata(&file).is_ok_and(|about| about.len() > 4 << 20) {
        let _ = fs::rename(&file, file.with_extension("old.log"));
    }
    if let Ok(mut log) = fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = writeln!(log, "{line}");
    }
}

// --- its settings, in a window of their own

pub fn open_settings(app: &AppHandle) {
    let app = app.clone();
    // Not on the thread of the windows, which would wait for itself.
    thread::spawn(move || {
        if let Some(window) = app.get_webview_window("computer") {
            let _ = window.unminimize();
            let _ = window.set_focus();
            return;
        }
        let built = WebviewWindowBuilder::new(&app, "computer", WebviewUrl::App("computer.html".into()))
            .title("让 Bot 使用这台电脑")
            .inner_size(620.0, 720.0)
            .min_inner_size(420.0, 480.0)
            .center()
            .additional_browser_args(crate::BROWSER)
            .build();
        if let Err(error) = built {
            let _ = toast(&app, "设置没能打开", &error.to_string(), Click::Show);
        }
    });
}

#[tauri::command]
pub async fn computer_state(app: AppHandle) -> Value {
    let state = state(&app);
    let config = state.config.lock().unwrap().clone();
    let log: Vec<Value> = dir(&app)
        .ok()
        .and_then(|dir| fs::read_to_string(dir.join("computer.log")).ok())
        .map(|text| text.lines().rev().take(50).filter_map(|line| serde_json::from_str(line).ok()).collect())
        .unwrap_or_default();
    json!({
        "enabled": config.enabled,
        "connected": state.connected.load(Ordering::SeqCst),
        "problem": *state.problem.lock().unwrap(),
        "folders": config.folders,
        "bots": config.bots,
        "log": log,
    })
}

#[tauri::command]
pub async fn computer_switch(app: AppHandle, on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || switch(&app, on)).await.map_err(|error| error.to_string())?
}

fn switch(app: &AppHandle, on: bool) -> Result<(), String> {
    state(app).problem.lock().unwrap().clear();
    if !on {
        change(app, |config| config.enabled = false)?;
        halt(app);
        return Ok(());
    }
    let host = app.state::<crate::State>().settings.lock().unwrap().host.clone().ok_or("先在主窗口里连上你的 Host")?;
    let here = matches!(host.host_str(), Some("127.0.0.1" | "localhost"));
    if host.scheme() != "https" && !here {
        return Err("现在用的是 http 地址，内容会明文经过网络。请先换成 https 地址".into());
    }
    let known = {
        let state = state(app);
        let config = state.config.lock().unwrap();
        !config.token.is_empty() && config.host.as_ref() == Some(&host)
    };
    if !known {
        // Set up in the name of the device that is signed in; from then on with a token of its own.
        let cookies = crate::main_window(app).ok_or("no window")?.cookies_for_url(host.clone()).map_err(|error| error.to_string())?;
        let signed_in = cookies.iter().filter(|cookie| cookie.name().starts_with("pirobot_")).map(|cookie| format!("{}={}", cookie.name(), cookie.value())).collect::<Vec<_>>().join("; ");
        if signed_in.is_empty() {
            return Err("先在主窗口里连上你的 Host".into());
        }
        let name = std::env::var("COMPUTERNAME").unwrap_or_default();
        let given: Value = agent(15)
            .post(format!("{host}api/computers"))
            .header("Cookie", signed_in)
            .send_json(json!({ "name": name }))
            .and_then(|mut answer| answer.body_mut().read_json())
            .map_err(|error| match error {
                ureq::Error::StatusCode(401) => "先在主窗口里连上你的 Host".to_string(),
                ureq::Error::StatusCode(404 | 405) => "Host 的版本太旧，请先更新 Host".into(),
                ureq::Error::StatusCode(400) => "Host 只接受 https 地址".into(),
                _ => "连不上 Host，请稍后再试".into(),
            })?;
        let token = given.get("token").and_then(Value::as_str).ok_or("Host 的回答不完整")?.to_string();
        change(app, |config| {
            config.token = token;
            config.host = Some(host);
        })?;
    }
    change(app, |config| config.enabled = true)?;
    follow(app);
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
pub async fn computer_add_folder(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("computer").ok_or("no window")?;
    let Some(chosen) = rfd::AsyncFileDialog::new().set_title("选一个 Bot 能用的文件夹").set_parent(&window).pick_folder().await else { return Ok(()) };
    let path = chosen.path().to_path_buf();
    let holding: Vec<PathBuf> = ["SystemRoot", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramData"].iter().filter_map(std::env::var_os).map(PathBuf::from).collect();
    acceptable(&path, &holding)?;
    change(&app, |config| {
        if !config.folders.iter().any(|folder| folder.path == path) {
            config.folders.push(Folder { path, write: false });
        }
    })
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn computer_add_folder(_: AppHandle) -> Result<(), String> {
    let _ = acceptable;
    Err("only on Windows".into())
}

#[tauri::command]
pub async fn computer_set_folder(app: AppHandle, path: PathBuf, write: bool) -> Result<(), String> {
    change(&app, |config| config.folders.iter_mut().filter(|folder| folder.path == path).for_each(|folder| folder.write = write))
}

#[tauri::command]
pub async fn computer_remove_folder(app: AppHandle, path: PathBuf) -> Result<(), String> {
    change(&app, |config| config.folders.retain(|folder| folder.path != path))
}

/// What was allowed or refused for a task counts no more: this is the newer decision.
#[tauri::command]
pub async fn computer_set_bot(app: AppHandle, id: String, blocked: bool, look: bool, edit: bool, run: bool) -> Result<(), String> {
    change(&app, |config| {
        let bot = config.bots.entry(id.clone()).or_default();
        bot.blocked = blocked;
        bot.always = [(look, Kind::Use), (edit, Kind::Change), (run, Kind::Run)].into_iter().filter(|(on, _)| *on && !blocked).map(|(_, kind)| kind).collect();
    })?;
    state(&app).tasks.lock().unwrap().forget_bot(&id);
    Ok(())
}
