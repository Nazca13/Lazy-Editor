//! Project-level Run: detect what kind of project the workspace is (Node, Rust,
//! Go, Gradle, Django) and build the command the Run button types into the
//! terminal, e.g. `npm install && npm run dev`, so nobody has to type it.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::path_str;
use crate::runner::{find_executable, finish, reject_control_chars, resolve_toolchain, RunCommand, Shell, SystemDirs};

const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
/// Scripts listed first, in this order; the first of `DEFAULT_SCRIPTS` found is the default.
const PREFERRED_SCRIPTS: [&str; 6] = ["dev", "start", "serve", "preview", "build", "test"];
const DEFAULT_SCRIPTS: [&str; 3] = ["dev", "start", "serve"];
const MAX_SCRIPTS: usize = 20;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTask {
    pub id: String,
    pub label: String,
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    /// `node`, `rust`, `go`, `gradle`, `maven`, `django`, or `None` for a plain folder.
    pub kind: Option<&'static str>,
    pub tasks: Vec<ProjectTask>,
    /// What the Run button does without a choice; `None` = run the active file.
    pub default_task: Option<String>,
}

fn task(id: &str, label: impl Into<String>) -> ProjectTask {
    ProjectTask { id: id.into(), label: label.into() }
}

/// npm script names are typed into a shell: allow only plain names.
fn valid_script(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_:.".contains(c))
}

/// Package manager implied by the lockfile in `root`.
fn package_manager(root: &Path) -> &'static str {
    if root.join("pnpm-lock.yaml").is_file() {
        "pnpm"
    } else if root.join("yarn.lock").is_file() {
        "yarn"
    } else if root.join("bun.lockb").is_file() || root.join("bun.lock").is_file() {
        "bun"
    } else {
        "npm"
    }
}

fn read_package_json(root: &Path) -> Option<serde_json::Value> {
    let path = root.join("package.json");
    if fs::metadata(&path).ok()?.len() > MAX_MANIFEST_BYTES {
        return None;
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn script_label(pm: &str, name: &str) -> String {
    match (pm, name) {
        ("npm", "start" | "test") => format!("npm {name}"),
        _ => format!("{pm} run {name}"),
    }
}

/// Everything the Run button can offer for `root`.
pub fn detect(root: &Path) -> ProjectInfo {
    let mut info = ProjectInfo::default();
    let set_kind = |info: &mut ProjectInfo, kind: &'static str, default: Option<&str>| {
        if info.kind.is_none() {
            info.kind = Some(kind);
            info.default_task = default.map(Into::into);
        }
    };

    if let Some(pkg) = read_package_json(root) {
        let pm = package_manager(root);
        let mut names: Vec<String> = pkg
            .get("scripts")
            .and_then(|s| s.as_object())
            .map(|m| m.keys().filter(|k| valid_script(k)).cloned().collect())
            .unwrap_or_default();
        names.sort_by_key(|n| (PREFERRED_SCRIPTS.iter().position(|p| p == n).unwrap_or(usize::MAX), n.clone()));
        names.truncate(MAX_SCRIPTS);
        let default = DEFAULT_SCRIPTS.iter().find(|d| names.iter().any(|n| n == *d)).map(|d| format!("script:{d}"));
        for n in &names {
            info.tasks.push(task(&format!("script:{n}"), script_label(pm, n)));
        }
        set_kind(&mut info, "node", default.as_deref());
    }
    if root.join("Cargo.toml").is_file() {
        info.tasks.extend([
            task("cargo:run", "cargo run"),
            task("cargo:test", "cargo test"),
            task("cargo:build", "cargo build"),
        ]);
        set_kind(&mut info, "rust", Some("cargo:run"));
    }
    if root.join("go.mod").is_file() {
        info.tasks.extend([task("go:run", "go run ."), task("go:test", "go test ./...")]);
        set_kind(&mut info, "go", Some("go:run"));
    }
    if root.join("gradlew").is_file() || root.join("gradlew.bat").is_file() {
        info.tasks.extend([task("gradle:run", "gradlew run"), task("gradle:build", "gradlew build")]);
        set_kind(&mut info, "gradle", Some("gradle:run"));
    }
    if root.join("pom.xml").is_file() {
        info.tasks.push(task("maven:package", "mvn package"));
        // No standard "run" goal without plugin config: Run falls back to the active file.
        set_kind(&mut info, "maven", None);
    }
    if root.join("manage.py").is_file() {
        info.tasks.push(task("django:runserver", "python manage.py runserver"));
        set_kind(&mut info, "django", Some("django:runserver"));
    }
    info
}

/// A command plus the folder it must find on PATH (portable runtimes).
struct Step {
    program: String,
    args: Vec<String>,
    path_prefix: Option<PathBuf>,
    env: Vec<(&'static str, String)>,
}

fn render(shell: Shell, root: &Path, steps: &[Step]) -> LazyResult<String> {
    let root_s = path_str(root);
    let mut parts: Vec<&str> = vec![&root_s];
    for s in steps {
        parts.push(&s.program);
        parts.extend(s.args.iter().map(String::as_str));
        parts.extend(s.env.iter().map(|(_, v)| v.as_str()));
    }
    reject_control_chars(&parts)?;
    let q = |s: &str| shell.quote(s);
    let one = |s: &Step| -> String {
        let args: String = s.args.iter().map(|a| format!(" {}", q(a))).collect();
        match shell {
            Shell::Posix => {
                let mut env: String = s.env.iter().map(|(k, v)| format!("{k}={} ", q(v))).collect();
                if let Some(dir) = &s.path_prefix {
                    env.push_str(&format!("PATH={}:\"$PATH\" ", q(&path_str(dir))));
                }
                format!("{env}{}{args}", q(&s.program))
            }
            Shell::PowerShell => {
                let mut env: String = s.env.iter().map(|(k, v)| format!("$env:{k}={}; ", q(v))).collect();
                if let Some(dir) = &s.path_prefix {
                    env.push_str(&format!("$env:Path={} + ';' + $env:Path; ", q(&path_str(dir))));
                }
                format!("{env}& {}{args}", q(&s.program))
            }
        }
    };
    let body = match shell {
        Shell::Posix => {
            let chain: Vec<String> = steps.iter().map(one).collect();
            format!("cd {} && {}", q(&root_s), chain.join(" && "))
        }
        Shell::PowerShell => {
            let mut out = format!("Set-Location -LiteralPath {}", q(&root_s));
            for (i, s) in steps.iter().enumerate() {
                if i == 0 {
                    out.push_str(&format!("; {}", one(s)));
                } else {
                    out.push_str(&format!("; if ($LASTEXITCODE -eq 0) {{ {} }}", one(s)));
                }
            }
            out
        }
    };
    Ok(finish(shell, body))
}

/// `name` from the system (PATH + usual install folders), or `None`.
fn system_tool(name: &str, dirs: &[PathBuf]) -> Option<String> {
    let names: Vec<String> = if cfg!(windows) { vec![name.into(), format!("{name}.cmd")] } else { vec![name.into()] };
    let refs: Vec<&str> = names.iter().map(String::as_str).collect();
    find_executable(&refs, dirs).map(|p| path_str(&p))
}

/// npm/pnpm/yarn/bun for a Node project: system tool first, then the portable
/// Node.js (its `npm` needs the Node folder on PATH so scripts find `node`).
fn node_package_manager(
    pm: &str,
    runtimes_dir: &Path,
    system_dirs: SystemDirs,
) -> LazyResult<(String, Option<PathBuf>)> {
    let dirs = system_dirs("node");
    if let Some(p) = system_tool(pm, &dirs) {
        return Ok((p, None));
    }
    if let Some(p) = system_tool("npm", &dirs) {
        return Ok((p, None));
    }
    let node = resolve_toolchain(runtimes_dir, "node", "Node.js", system_dirs)?;
    let bin_dir = Path::new(&node.runner).parent().map(Path::to_path_buf).unwrap_or_default();
    let npm = bin_dir.join(if cfg!(windows) { "npm.cmd" } else { "npm" });
    if !npm.exists() {
        return Err(LazyError::RuntimeNotInstalled("node".into()));
    }
    Ok((path_str(&npm), Some(bin_dir)))
}

fn has_dependencies(root: &Path) -> bool {
    read_package_json(root).is_some_and(|pkg| {
        ["dependencies", "devDependencies"]
            .iter()
            .any(|k| pkg.get(*k).and_then(|d| d.as_object()).is_some_and(|d| !d.is_empty()))
    })
}

fn plain(program: String, args: &[&str]) -> Step {
    Step { program, args: args.iter().map(|a| a.to_string()).collect(), path_prefix: None, env: Vec::new() }
}

/// Build the terminal command for task `id` (from `detect`).
pub fn build_task(
    root: &Path,
    id: &str,
    shell: Shell,
    runtimes_dir: &Path,
    system_dirs: SystemDirs,
) -> LazyResult<RunCommand> {
    let info = detect(root);
    let known = info
        .tasks
        .iter()
        .find(|t| t.id == id)
        .ok_or_else(|| LazyError::InvalidInput(format!("Perintah Run \"{id}\" tidak dikenali di proyek ini.")))?;
    let label = known.label.clone();
    let (runtime_id, steps): (&'static str, Vec<Step>) = match id.split_once(':') {
        Some(("script", name)) => {
            let pm = package_manager(root);
            let (program, path_prefix) = node_package_manager(pm, runtimes_dir, system_dirs)?;
            let pm_name = Path::new(&program).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let mut steps = Vec::new();
            // First Run after cloning: install dependencies automatically.
            if !root.join("node_modules").is_dir() && has_dependencies(root) {
                steps.push(Step {
                    program: program.clone(),
                    args: vec!["install".into()],
                    path_prefix: path_prefix.clone(),
                    env: Vec::new(),
                });
            }
            let args: Vec<String> = match (pm_name.as_str(), name) {
                ("npm", "start" | "test") => vec![name.into()],
                _ => vec!["run".into(), name.into()],
            };
            steps.push(Step { program, args, path_prefix, env: Vec::new() });
            ("node", steps)
        }
        Some(("cargo", sub)) => {
            let cargo = system_tool("cargo", &system_dirs("rust"))
                .ok_or_else(|| LazyError::RuntimeNotInstalled("rust".into()))?;
            ("rust", vec![plain(cargo, &[sub])])
        }
        Some(("go", sub)) => {
            let go =
                system_tool("go", &system_dirs("go")).ok_or_else(|| LazyError::RuntimeNotInstalled("go".into()))?;
            let args: &[&str] = if sub == "test" { &["test", "./..."] } else { &["run", "."] };
            ("go", vec![plain(go, args)])
        }
        Some(("gradle", sub)) => {
            let java = resolve_toolchain(runtimes_dir, "java", "Java", system_dirs)?;
            // JAVA_HOME = folder above bin/javac, so the wrapper uses the same JDK as Run.
            let java_home = java
                .compiler
                .as_deref()
                .and_then(|c| Path::new(c).parent()?.parent().map(path_str))
                .ok_or_else(|| LazyError::RuntimeNotInstalled("java".into()))?;
            let mut step = if cfg!(windows) {
                plain(path_str(&root.join("gradlew.bat")), &[sub])
            } else {
                plain("sh".into(), &["./gradlew", sub])
            };
            step.env.push(("JAVA_HOME", java_home));
            ("java", vec![step])
        }
        Some(("maven", _)) => {
            let mvn = system_tool("mvn", &system_dirs("java"))
                .ok_or_else(|| LazyError::RuntimeNotInstalled("java".into()))?;
            ("java", vec![plain(mvn, &["package"])])
        }
        Some(("django", _)) => {
            let python = resolve_toolchain(runtimes_dir, "python", "Python", system_dirs)?;
            let mut step = plain(python.runner, &["manage.py", "runserver"]);
            step.env.push(("PYTHONUNBUFFERED", "1".into()));
            ("python", vec![step])
        }
        _ => return Err(LazyError::InvalidInput(format!("Perintah Run \"{id}\" tidak dikenali."))),
    };
    let command = render(shell, root, &steps)?;
    let folder = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(RunCommand { language: "project", runtime_id, command, display_label: format!("{label} • {folder}") })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-project-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fake_bin(dir: &Path, name: &str) {
        let p = dir.join(format!("{name}{}", crate::runner::EXE_EXTS[0]));
        fs::write(&p, "#!/bin/sh\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    fn bin_dirs(_: &str) -> Vec<PathBuf> {
        vec![std::env::temp_dir().join(format!("lazy-project-bin-{}", std::process::id()))]
    }

    fn no_dirs(_: &str) -> Vec<PathBuf> {
        Vec::new()
    }

    #[test]
    fn detects_node_scripts_in_a_useful_order() {
        let root = temp("node");
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"lint":"x","build":"x","dev":"vite","start":"x","bad name;rm":"x"},"dependencies":{"vite":"1"}}"#,
        )
        .unwrap();
        fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
        let info = detect(&root);
        assert_eq!(info.kind, Some("node"));
        assert_eq!(info.default_task.as_deref(), Some("script:dev"));
        let labels: Vec<_> = info.tasks.iter().map(|t| t.label.as_str()).collect();
        assert_eq!(labels, ["pnpm run dev", "pnpm run start", "pnpm run build", "pnpm run lint"]);
    }

    #[test]
    fn plain_folder_and_other_project_kinds() {
        assert_eq!(detect(&temp("plain")), ProjectInfo::default());
        let rust = temp("rust");
        fs::write(rust.join("Cargo.toml"), "[package]").unwrap();
        assert_eq!(detect(&rust).default_task.as_deref(), Some("cargo:run"));
        let maven = temp("maven");
        fs::write(maven.join("pom.xml"), "<project/>").unwrap();
        let info = detect(&maven);
        assert_eq!((info.kind, info.default_task), (Some("maven"), None), "maven falls back to running the file");
        let django = temp("django");
        fs::write(django.join("manage.py"), "").unwrap();
        assert_eq!(detect(&django).default_task.as_deref(), Some("django:runserver"));
    }

    #[test]
    fn npm_dev_installs_first_when_node_modules_is_missing() {
        let bins = bin_dirs("node").remove(0);
        fs::create_dir_all(&bins).unwrap();
        fake_bin(&bins, "npm");
        let root = temp("npm-run");
        fs::write(root.join("package.json"), r#"{"scripts":{"dev":"vite"},"devDependencies":{"vite":"1"}}"#).unwrap();
        let npm = path_str(&bins.join(format!("npm{}", crate::runner::EXE_EXTS[0])));
        let cmd = build_task(&root, "script:dev", Shell::Posix, &root.join("rt"), bin_dirs).unwrap();
        let expected = format!("cd '{}' && '{npm}' 'install' && '{npm}' 'run' 'dev'", path_str(&root));
        assert!(cmd.command.contains(&expected), "{}", cmd.command);
        assert!(cmd.display_label.starts_with("npm run dev"));

        fs::create_dir_all(root.join("node_modules")).unwrap();
        let cmd = build_task(&root, "script:dev", Shell::PowerShell, &root.join("rt"), bin_dirs).unwrap();
        assert!(cmd
            .command
            .contains(&format!("Set-Location -LiteralPath '{}'; & '{npm}' 'run' 'dev'", path_str(&root))));
        assert!(!cmd.command.contains("install"));
    }

    #[test]
    fn missing_tools_and_unknown_tasks_are_clear_errors() {
        let root = temp("errors");
        fs::write(root.join("package.json"), r#"{"scripts":{"dev":"vite"}}"#).unwrap();
        fs::write(root.join("Cargo.toml"), "").unwrap();
        let err = build_task(&root, "script:dev", Shell::Posix, &root.join("rt"), no_dirs).unwrap_err();
        assert_eq!((err.code(), err.to_string().contains("node")), ("RUNTIME_NOT_INSTALLED", true));
        let err = build_task(&root, "cargo:run", Shell::Posix, &root.join("rt"), no_dirs).unwrap_err();
        assert_eq!(err.code(), "RUNTIME_NOT_INSTALLED");
        let err = build_task(&root, "script:deploy", Shell::Posix, &root.join("rt"), no_dirs).unwrap_err();
        assert_eq!(err.code(), "INVALID_INPUT");
    }
}
