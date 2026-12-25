//! What Bots may do on this computer. Nothing in here talks to a window or the network.
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::{Component, Path, PathBuf},
};

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Look at what is in the folders.
    Use,
    /// Make and change files there.
    Change,
    Delete,
    Run,
}

impl Kind {
    /// What is hard to undo is never allowed for good.
    pub fn lasting(self) -> bool {
        matches!(self, Kind::Use | Kind::Change)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Choice {
    Once,
    Task,
    Always,
    Deny,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Folder {
    pub path: PathBuf,
    pub write: bool,
}

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Bot {
    pub name: String,
    pub blocked: bool,
    pub always: Vec<Kind>,
}

#[derive(Debug, PartialEq)]
pub enum Verdict {
    Allowed,
    Refused(&'static str),
    Ask,
}

/// What was decided for one task, until it is done or the client ends.
#[derive(Default)]
pub struct Tasks {
    allowed: HashSet<(String, String, Kind)>,
    denied: HashSet<(String, String, Kind)>,
}

impl Tasks {
    pub fn verdict(&self, bots: &BTreeMap<String, Bot>, bot: &str, scope: &str, kind: Kind) -> Verdict {
        let rule = bots.get(bot);
        if rule.is_some_and(|rule| rule.blocked) {
            return Verdict::Refused("用户不让这个 Bot 用这台电脑");
        }
        let key = (scope.to_string(), bot.to_string(), kind);
        if self.denied.contains(&key) {
            return Verdict::Refused("用户在这个任务里已经不同意过，不要再试");
        }
        if self.allowed.contains(&key) || kind.lasting() && rule.is_some_and(|rule| rule.always.contains(&kind)) {
            return Verdict::Allowed;
        }
        Verdict::Ask
    }

    /// Notes a choice of the user. Always is for the caller to store; where it is not offered it counts
    /// for the task.
    pub fn decide(&mut self, bot: &str, scope: &str, kind: Kind, choice: Choice) {
        let key = (scope.to_string(), bot.to_string(), kind);
        match choice {
            Choice::Once => {}
            Choice::Task => drop(self.allowed.insert(key)),
            Choice::Always if !kind.lasting() => drop(self.allowed.insert(key)),
            Choice::Always => {}
            Choice::Deny => drop(self.denied.insert(key)),
        }
    }

    pub fn forget_bot(&mut self, bot: &str) {
        self.allowed.retain(|key| key.1 != bot);
        self.denied.retain(|key| key.1 != bot);
    }
}

/// Without the prefix Windows puts before canonical paths, which many programs do not take.
pub fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

/// Finds out where a path really leads, links and short names resolved, and whether that is inside of a
/// folder the user chose. The last parts need not exist yet.
pub fn locate(folders: &[Folder], own: &Path, wanted: &str, write: bool) -> Result<PathBuf, String> {
    let path = Path::new(wanted.trim());
    if !path.is_absolute() {
        return Err("要写完整路径，例如 D:\\报价\\A.xlsx".into());
    }
    for part in path.components() {
        match part {
            Component::ParentDir => return Err("路径里不能有 ..".into()),
            Component::Normal(name) => {
                let name = name.to_string_lossy();
                // A stream of another file, a device, or a name Windows silently changes.
                if name.contains([':', '*', '?', '"', '<', '>', '|']) || name.ends_with(['.', ' ']) || device(&name) {
                    return Err(format!("文件名不对：{name}"));
                }
            }
            _ => {}
        }
    }
    let (mut there, mut missing) = (path, Vec::new());
    let mut found = loop {
        match fs::canonicalize(there) {
            Ok(found) => break found,
            Err(_) => {
                // A link that leads nowhere must not be taken for a new name.
                if fs::symlink_metadata(there).is_ok() {
                    return Err("打不开这个路径".into());
                }
                let (Some(name), Some(parent)) = (there.file_name(), there.parent()) else {
                    return Err("没有这个路径".into());
                };
                missing.push(name);
                there = parent;
            }
        }
    };
    found.extend(missing.iter().rev());
    if fs::canonicalize(own).is_ok_and(|own| found.starts_with(own)) {
        return Err("不能动 pi-robot 自己的设置".into());
    }
    let holder = folders
        .iter()
        .filter_map(|folder| fs::canonicalize(&folder.path).ok().map(|path| (path, folder.write)))
        .filter(|(path, _)| found.starts_with(path))
        .max_by_key(|(path, _)| path.components().count());
    match holder {
        None => Err("这个位置不在用户选的文件夹里。需要的话，请用户在电脑上的“让 Bot 使用这台电脑”里加上".into()),
        Some((_, false)) if write => Err("这个文件夹用户只让看，不让改".into()),
        Some((path, _)) if write && path == found => Err("不能动选定的文件夹本身，只能动里面的东西".into()),
        Some(_) => Ok(found),
    }
}

fn device(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim().to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit())
}

/// Folders with the system's or every program's own files in them are too much to hand over.
pub fn acceptable(folder: &Path, holding: &[PathBuf]) -> Result<(), String> {
    let folder = fs::canonicalize(folder).map_err(|_| "打不开这个文件夹".to_string())?;
    let system = |inside: &PathBuf| fs::canonicalize(inside).is_ok_and(|inside| inside.starts_with(&folder) || folder.starts_with(&inside));
    if holding.iter().any(system) {
        return Err("这个文件夹里有系统或其他程序的设置，请选里面更具体的文件夹".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("pi-robot-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for folder in ["look", "work/deep", "other", "work/own"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }
        fs::write(root.join("work/a.txt"), "a").unwrap();
        fs::write(root.join("other/secret.txt"), "s").unwrap();
        root
    }

    #[test]
    fn only_the_chosen_folders() {
        let root = place("folders");
        let folders = [Folder { path: root.join("look"), write: false }, Folder { path: root.join("work"), write: true }];
        let own = root.join("work/own");
        let go = |path: &str, write| locate(&folders, &own, root.join(path).to_str().unwrap(), write);
        assert!(go("work/a.txt", true).is_ok());
        assert!(go("work/new/more/b.txt", true).is_ok());
        assert!(go("look", false).is_ok());
        assert!(go("look/b.txt", true).unwrap_err().contains("只让看"));
        assert!(go("work", true).unwrap_err().contains("本身"));
        assert!(go("other/secret.txt", false).unwrap_err().contains("不在"));
        assert!(go("workshop.txt", true).is_err(), "a name that begins alike");
        assert!(go("work/../other/secret.txt", false).is_err());
        assert!(go("work/own/computer.json", false).unwrap_err().contains("自己"));
        for name in ["work/a.txt:hidden", "work/nul", "work/com1.txt", "work/a.", "work/a?"] {
            assert!(go(name, true).is_err(), "{name}");
        }
        assert!(locate(&folders, &own, "a.txt", false).is_err());
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("other"), root.join("work/link")).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(root.join("work\\link")).arg(root.join("other")).status().unwrap().success());
        assert!(go("work/link/secret.txt", false).is_err(), "a link leads out");
        assert!(go("work/link/new.txt", true).is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn choices_last_as_long_as_they_say() {
        let mut tasks = Tasks::default();
        let mut bots = BTreeMap::new();
        assert_eq!(tasks.verdict(&bots, "b", "t", Kind::Run), Verdict::Ask);
        tasks.decide("b", "t", Kind::Run, Choice::Once);
        assert_eq!(tasks.verdict(&bots, "b", "t", Kind::Run), Verdict::Ask);
        tasks.decide("b", "t", Kind::Run, Choice::Always); // is not offered
        assert_eq!(tasks.verdict(&bots, "b", "t", Kind::Run), Verdict::Allowed);
        assert_eq!(tasks.verdict(&bots, "b", "t2", Kind::Run), Verdict::Ask);
        assert_eq!(tasks.verdict(&bots, "c", "t", Kind::Run), Verdict::Ask);
        assert_eq!(tasks.verdict(&bots, "b", "t", Kind::Delete), Verdict::Ask);
        tasks.decide("b", "t", Kind::Delete, Choice::Deny);
        assert!(matches!(tasks.verdict(&bots, "b", "t", Kind::Delete), Verdict::Refused(_)));
        // Even if the file says so.
        bots.insert("b".into(), Bot { always: vec![Kind::Change, Kind::Run], ..Bot::default() });
        assert_eq!(tasks.verdict(&bots, "b", "t3", Kind::Change), Verdict::Allowed);
        assert_eq!(tasks.verdict(&bots, "b", "t3", Kind::Run), Verdict::Ask);
        bots.get_mut("b").unwrap().blocked = true;
        assert!(matches!(tasks.verdict(&bots, "b", "t", Kind::Run), Verdict::Refused(_)));
    }

    #[test]
    fn paths_as_programs_like_them() {
        assert_eq!(plain(Path::new(r"\\?\C:\a\b")), Path::new(r"C:\a\b"));
        assert_eq!(plain(Path::new(r"\\?\UNC\nas\a")), Path::new(r"\\nas\a"));
    }

    #[test]
    fn not_everything_at_once() {
        let root = place("choose");
        let system = [root.join("work/own")];
        assert!(acceptable(&root, &system).is_err());
        assert!(acceptable(&root.join("work/own"), &system).is_err());
        assert!(acceptable(&root.join("work/deep"), &system).is_ok());
        fs::remove_dir_all(&root).unwrap();
    }
}
