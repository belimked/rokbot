// The Windows shell of pi-robot. The Host serves the interface; this adds what a web page cannot do:
// stay in the tray, show notices with the window closed, start with Windows, and let Bots use this
// computer as far as the user allows it (computer.rs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod computer;
mod rules;

use std::{collections::HashSet, fs, path::PathBuf, sync::Mutex, time::Duration};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, Url, UserAttentionType, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    ipc::CapabilityBuilder,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{DownloadEvent, NewWindowResponse},
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    host: Option<Url>,
    told_about_tray: bool,
}

#[derive(Default)]
struct State {
    settings: Mutex<Settings>,
    /// Hosts whose page may already call `notify`.
    granted: Mutex<HashSet<String>>,
}

/// The same for every window: WebView2 refuses one with other arguments. The first ones are what Tauri
/// sets by itself. The others keep the page working while the window is closed, or notices would come late.
const BROWSER: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

type Failure = Box<dyn std::error::Error>;

fn load(app: &AppHandle) -> Settings {
    let read = || -> Result<Settings, Failure> { Ok(serde_json::from_slice(&fs::read(app.path().app_config_dir()?.join("settings.json"))?)?) };
    read().unwrap_or_default()
}

fn change(app: &AppHandle, edit: impl FnOnce(&mut Settings)) -> Result<(), Failure> {
    let state = app.state::<State>();
    let mut settings = state.settings.lock().unwrap();
    edit(&mut settings);
    let dir = app.path().app_config_dir()?;
    fs::create_dir_all(&dir)?;
    fs::write(dir.join("settings.json"), serde_json::to_vec_pretty(&*settings)?)?;
    Ok(())
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

// --- choosing the Host

/// The addresses a user can mean. Only a bare IP address is tried without encryption.
fn candidates(address: &str) -> Vec<Url> {
    let address = address.trim();
    let written: Vec<String> = if address.contains("://") {
        vec![address.into()]
    } else {
        ["https", "http"].iter().map(|scheme| format!("{scheme}://{address}")).collect()
    };
    let mut urls: Vec<Url> = written.iter().filter_map(|text| Url::parse(text).ok()).filter(|url| matches!(url.scheme(), "http" | "https")).collect();
    if urls.len() == 2 {
        if matches!(urls[0].domain(), None | Some("localhost")) {
            urls.reverse();
        } else {
            urls.truncate(1);
        }
    }
    urls.iter().filter_map(|url| Url::parse(&url.origin().ascii_serialization()).ok()).collect()
}

fn agent(limit: Duration) -> ureq::Agent {
    let tls = ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
    ureq::Agent::config_builder().timeout_global(Some(limit)).tls_config(tls).build().new_agent()
}

fn ask(host: &Url) -> Result<(), String> {
    let mut answer = agent(Duration::from_secs(8)).get(format!("{host}healthz")).call().map_err(|error| match error {
        ureq::Error::StatusCode(502..=504) => "Host 没有运行".into(),
        ureq::Error::StatusCode(_) => "这个地址不是 pi-robot".into(),
        ureq::Error::Timeout(_) => "没有回应".into(),
        ureq::Error::HostNotFound => "找不到这个网址".into(),
        other if other.to_string().to_lowercase().contains("cert") => "证书有问题，不安全".into(),
        _ => "连不上，请检查网址和网络".to_string(),
    })?;
    let body: serde_json::Value = answer.body_mut().read_json().map_err(|_| "这个地址不是 pi-robot".to_string())?;
    if body.get("engine").is_none() || body.get("version").is_none() {
        return Err("这个地址不是 pi-robot".into());
    }
    Ok(())
}

#[tauri::command]
fn start(state: tauri::State<State>) -> Option<Url> {
    state.settings.lock().unwrap().host.clone()
}

#[tauri::command]
async fn connect(app: AppHandle, address: String) -> Result<(), String> {
    let found = tauri::async_runtime::spawn_blocking(move || {
        let mut problem = None;
        for host in candidates(&address) {
            match ask(&host) {
                Ok(()) => return Ok(host),
                // The likelier address is tried first, so its problem is the one to tell.
                Err(error) => problem = problem.or(Some(error)),
            }
        }
        Err(problem.unwrap_or("这不是一个网址".into()))
    });
    let host = found.await.map_err(|error| error.to_string())??;
    let origin = host.origin().ascii_serialization();
    let mut granted = app.state::<State>().granted.lock().unwrap().clone();
    if granted.insert(origin.clone()) {
        // The Host's page may show notices and nothing else.
        let capability = CapabilityBuilder::new(format!("host-{}", granted.len())).window("main").local(false).remote(format!("{origin}/*")).permission("allow-notify");
        app.add_capability(capability).map_err(|error| error.to_string())?;
        *app.state::<State>().granted.lock().unwrap() = granted;
    }
    change(&app, |settings| settings.host = Some(host.clone())).map_err(|error| error.to_string())?;
    computer::host_chosen(&app, &host);
    main_window(&app).ok_or("no window")?.navigate(host).map_err(|error| error.to_string())
}

fn is_own(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.scheme() == "about"
}

fn is_host(app: &AppHandle, url: &Url) -> bool {
    app.state::<State>().settings.lock().unwrap().host.as_ref().is_some_and(|host| host.origin() == url.origin())
}

fn open_outside(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

// --- notices

/// What a click on a notice does, after showing the window or instead of it.
#[cfg_attr(not(windows), allow(dead_code))]
enum Click {
    Show,
    Bot(String),
    Folder(PathBuf),
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String, bot: String) -> Result<(), String> {
    if let Some(window) = main_window(&app) {
        let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    }
    toast(&app, &title, &body, Click::Bot(bot))
}

#[cfg(windows)]
fn toast(app: &AppHandle, title: &str, body: &str, click: Click) -> Result<(), String> {
    use tauri_winrt_notification::Toast;
    let handle = app.clone();
    // The installer registers this id with the entry in the start menu.
    Toast::new(&app.config().identifier)
        .title(title)
        .text1(body)
        .on_activated(move |_| {
            if let Click::Folder(file) = &click {
                let _ = handle.opener().reveal_item_in_dir(file);
                return Ok(());
            }
            show(&handle);
            if let (Some(window), Click::Bot(bot)) = (main_window(&handle), &click) {
                let _ = window.eval(format!("dispatchEvent(new CustomEvent('pi-robot-open', {{ detail: {} }}))", serde_json::json!(bot)));
            }
            Ok(())
        })
        .show()
        .map_err(|error| error.to_string())
}

#[cfg(not(windows))]
fn toast(_: &AppHandle, _: &str, _: &str, _: Click) -> Result<(), String> {
    Err("only on Windows".into())
}

// --- the program

fn build(app: &mut tauri::App) -> Result<(), Failure> {
    let handle = app.handle().clone();
    *app.state::<State>().settings.lock().unwrap() = load(&handle);

    let (navigating, opening) = (handle.clone(), handle.clone());
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("pi-robot")
        .inner_size(1180.0, 780.0)
        .min_inner_size(380.0, 480.0)
        .visible(!std::env::args().any(|arg| arg == "--hidden"))
        // Files dropped on the window go to the page.
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(true)
        .additional_browser_args(BROWSER)
        .on_navigation(move |url| {
            let stays = is_own(url) || is_host(&navigating, url);
            if !stays {
                open_outside(&navigating, url);
            }
            stays
        })
        .on_new_window(move |url, _| {
            if !is_host(&opening, &url) {
                open_outside(&opening, &url);
            } else if url.query().is_none() && [".png", ".jpg", ".jpeg", ".gif", ".webp"].iter().any(|kind| url.path().to_lowercase().ends_with(kind)) {
                return NewWindowResponse::Allow; // a picture, in a window of its own
            } else if let Some(window) = main_window(&opening) {
                let _ = window.navigate(url); // a file: the page stays, the download starts
            }
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| {
            // The folder and a free name are WebView2's choice already: the user's downloads.
            if let DownloadEvent::Finished { path, success, .. } = event {
                let app = webview.app_handle();
                let _ = match path.filter(|_| success) {
                    Some(file) => {
                        let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
                        toast(app, "已保存到“下载”", &name, Click::Folder(file))
                    }
                    None => toast(app, "下载没有完成", "请再试一次", Click::Show),
                };
            }
            true
        })
        .build()?;

    let open = MenuItem::with_id(app, "open", "打开", true, None::<&str>)?;
    let host = MenuItem::with_id(app, "host", "更换 Host…", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "开机启动", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let computer = MenuItem::with_id(app, "computer", "让 Bot 使用这台电脑…", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &computer, &host, &autostart, &PredefinedMenuItem::separator(app)?, &quit])?;
    TrayIconBuilder::with_id("tray")
        .icon(app.default_window_icon().ok_or("no icon")?.clone())
        .tooltip("pi-robot")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        })
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show(app),
            "computer" => computer::open_settings(app),
            "host" => {
                show(app);
                let own = if cfg!(windows) { "http://tauri.localhost/index.html#change" } else { "tauri://localhost/index.html#change" };
                if let (Some(window), Ok(url)) = (main_window(app), Url::parse(own)) {
                    let _ = window.navigate(url);
                }
            }
            "autostart" => {
                let launcher = app.autolaunch();
                let on = launcher.is_enabled().unwrap_or(false);
                let _ = if on { launcher.disable() } else { launcher.enable() };
                let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    computer::begin(&handle);
    if std::env::args().any(|arg| arg == "--computer") {
        computer::open_settings(&handle);
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| if args.iter().any(|arg| arg == "--computer") { computer::open_settings(app) } else { show(app) }))
        .plugin(tauri_plugin_autostart::Builder::new().arg("--hidden").build())
        // Its own script would catch every link to a new window before on_new_window sees it.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() - StateFlags::VISIBLE).with_denylist(&["computer", "confirm"]).build())
        .manage(State::default())
        .manage(computer::Computer::default())
        .invoke_handler(tauri::generate_handler![
            start,
            connect,
            notify,
            computer::question,
            computer::decide,
            computer::computer_state,
            computer::computer_switch,
            computer::computer_add_folder,
            computer::computer_set_folder,
            computer::computer_remove_folder,
            computer::computer_set_bot
        ])
        .setup(build)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "confirm" {
                    api.prevent_close();
                    computer::dismissed(window.app_handle());
                }
                if window.label() != "main" {
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
                let app = window.app_handle();
                if !app.state::<State>().settings.lock().unwrap().told_about_tray {
                    let _ = toast(app, "pi-robot 还在运行", "有回复时会通知你。要退出，请右键点任务栏右下角的图标", Click::Show);
                    let _ = change(app, |settings| settings.told_about_tray = true);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("pi-robot could not start");
}

#[cfg(test)]
mod tests {
    use super::candidates;

    #[test]
    fn addresses() {
        let list = |text| candidates(text).iter().map(|url| url.as_str().to_string()).collect::<Vec<_>>();
        assert_eq!(list(" bots.example:9242/bot/b_1 "), ["https://bots.example:9242/"]);
        assert_eq!(list("192.168.1.5:18100"), ["http://192.168.1.5:18100/", "https://192.168.1.5:18100/"]);
        assert_eq!(list("http://bots.example"), ["http://bots.example/"]);
        assert!(list("file:///c:/windows").is_empty());
        assert!(list("").is_empty());
    }
}
