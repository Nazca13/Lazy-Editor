//! On-Demand Runtime Manager (RUNTIME_SPEC.md): built-in manifest of official
//! upstream builds (or an override via `LAZYEDITOR_MANIFEST_URL`) → HTTPS download
//! → SHA-256 verify → safe extract (`.tar.zst`, `.tar.gz`, `.zip`) to a staging dir
//! → atomic rename into `runtimes/<id>/<version>` → marker file.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::{atomic_write, path_str};
use crate::path_guard::validate_name;
use crate::state::{blocking, lock, AppState};

pub(crate) const MARKER_FILE: &str = ".lazyeditor-installed.json";
const CACHE_FILE: &str = "manifest-cache.json";
const PROGRESS_EVENT: &str = "runtime://progress";
const MAX_MANIFEST_BYTES: usize = 1024 * 1024;
pub(crate) const PROGRESS_INTERVAL: Duration = Duration::from_millis(80);
pub(crate) const STALL_TIMEOUT: Duration = Duration::from_secs(60);
pub(crate) const POLL: Duration = Duration::from_millis(250);

// ---------- Manifest schema (RUNTIME_SPEC.md §4) ----------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub manifest_version: String,
    #[serde(default)]
    pub updated_at: Option<String>,
    pub runtimes: Vec<ManifestRuntime>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ManifestRuntime {
    pub id: String,
    pub name: String,
    pub version: String,
    pub variant: String,
    #[serde(default)]
    pub description: String,
    pub available: bool,
    #[serde(default)]
    pub artifacts: HashMap<String, Artifact>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Artifact {
    pub url: String,
    pub sha256: String,
    pub archive_size_bytes: u64,
    #[serde(default)]
    pub installed_size_bytes: u64,
    pub entry_binary: String,
    #[serde(default)]
    pub compiler_binary: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMarker {
    pub id: String,
    pub version: String,
    pub variant: String,
    pub sha256: String,
    pub installed_at: u64,
    pub binary_path: String,
    #[serde(default)]
    pub compiler_path: Option<String>,
}

// ---------- IPC payloads (API.md §5) ----------

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    id: String,
    name: String,
    version: String,
    variant: String,
    status: &'static str,
    archive_size_bytes: u64,
    installed_size_bytes: u64,
    install_path: Option<String>,
    binary_path: Option<String>,
    description: String,
    available: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    platform: String,
    manifest_version: String,
    from_cache: bool,
    /// Why `refreshRemote` fell back to cached/built-in data (offline, HTTP error…).
    remote_error: Option<String>,
    runtimes: Vec<CatalogEntry>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Progress {
    runtime_id: String,
    phase: &'static str,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: f64,
    speed_bytes_per_sec: u64,
    message: String,
    /// ApiError code when `phase == "error"` (e.g. CHECKSUM_MISMATCH).
    error_code: Option<&'static str>,
}

impl Progress {
    pub(crate) fn new(id: &str, phase: &'static str, downloaded: u64, total: u64, speed: u64, message: String) -> Self {
        let percent = if total == 0 { 0.0 } else { (downloaded as f64 * 100.0 / total as f64).min(100.0) };
        Self {
            runtime_id: id.to_string(),
            phase,
            downloaded_bytes: downloaded,
            total_bytes: total,
            percent,
            speed_bytes_per_sec: speed,
            message,
            error_code: None,
        }
    }

    pub(crate) fn with_error(self, code: &'static str) -> Self {
        Self { error_code: Some(code), ..self }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    started: bool,
    runtime_id: String,
}

#[derive(Serialize)]
pub struct Cancelled {
    cancelled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    removed: bool,
    freed_bytes: u64,
}

struct InstallJob {
    runtime: ManifestRuntime,
    artifact: Artifact,
    runtimes_dir: PathBuf,
    downloads_dir: PathBuf,
    cancel: Arc<AtomicBool>,
}

// ---------- Helpers ----------

/// Manifest triplet for this build, e.g. `darwin-x86_64`, `windows-x86_64`.
pub fn platform() -> String {
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };
    format!("{os}-{}", std::env::consts::ARCH)
}

pub(crate) fn now_nanos() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos())
}

/// The whole cause chain ("error sending request: dns error: ..."), not just the
/// outermost message, so a failed download says why.
pub(crate) fn net(e: impl std::error::Error) -> LazyError {
    let mut msg = e.to_string();
    let mut source = e.source();
    while let Some(cause) = source {
        let text = cause.to_string();
        if !msg.contains(&text) {
            msg.push_str(": ");
            msg.push_str(&text);
        }
        source = cause.source();
    }
    LazyError::Network(msg)
}

fn extract_err(e: impl std::fmt::Display) -> LazyError {
    LazyError::Extract(e.to_string())
}

/// Official upstream builds, pinned by SHA-256 (verified before extraction):
/// python-build-standalone (Astral), Eclipse Temurin (Adoptium), nodejs.org.
/// Hashes come from each project's published checksums; bump all three together.
fn builtin_manifest() -> Manifest {
    type Row = (&'static str, &'static str, &'static str, u64, &'static str, Option<&'static str>);
    let artifacts = |rows: &[Row], installed_size_bytes: u64| -> HashMap<String, Artifact> {
        rows.iter()
            .map(|&(platform, url, sha256, archive_size_bytes, entry, compiler)| {
                let artifact = Artifact {
                    url: url.into(),
                    sha256: sha256.into(),
                    archive_size_bytes,
                    installed_size_bytes,
                    entry_binary: entry.into(),
                    compiler_binary: compiler.map(Into::into),
                };
                (platform.to_string(), artifact)
            })
            .collect()
    };
    let rt = |id: &str,
              name: &str,
              version: &str,
              variant: &str,
              description: &str,
              artifacts: HashMap<String, Artifact>| {
        ManifestRuntime {
            id: id.into(),
            name: name.into(),
            version: version.into(),
            variant: variant.into(),
            description: description.into(),
            available: !artifacts.is_empty(),
            artifacts,
        }
    };
    let python: &[Row] = &[
            ("darwin-x86_64", "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-apple-darwin-install_only_stripped.tar.gz", "c6383b7e07bfda82bde259e716b1a66b57e794601bc883c4a60a14d5685fa995", 22298272, "bin/python3", None),
            ("darwin-aarch64", "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz", "608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255", 22754654, "bin/python3", None),
            ("windows-x86_64", "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz", "51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da", 22404750, "python.exe", None),
            ("linux-x86_64", "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz", "482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad", 31010528, "bin/python3", None),
            ("linux-aarch64", "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-aarch64-unknown-linux-gnu-install_only_stripped.tar.gz", "377068f63325422b75679c9c1b3f9a73d5630ea545b289cfe4bc6b969dfd1c20", 27197460, "bin/python3", None),
    ];
    let java: &[Row] = &[
            ("darwin-x86_64", "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_mac_hotspot_21.0.13.1_2.tar.gz", "1b5eff1741bb83d32e2e19aade71452bb42e40f047c01d3e178d438304c9a26d", 193986883, "Contents/Home/bin/java", Some("Contents/Home/bin/javac")),
            ("darwin-aarch64", "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_aarch64_mac_hotspot_21.0.13.1_2.tar.gz", "48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14", 199772678, "Contents/Home/bin/java", Some("Contents/Home/bin/javac")),
            ("windows-x86_64", "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip", "bbebea1469996b276683c9299c227b294f85c847039c82633218186a4ad4fbf2", 205447663, "bin/java.exe", Some("bin/javac.exe")),
            ("linux-x86_64", "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz", "bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e", 207869899, "bin/java", Some("bin/javac")),
            ("linux-aarch64", "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_aarch64_linux_hotspot_21.0.13.1_2.tar.gz", "8c72816a6b308842d5ed1f13e5826b69c567da4784f7238d7e800efa71fe54b1", 206031041, "bin/java", Some("bin/javac")),
    ];
    let node: &[Row] = &[
        (
            "darwin-x86_64",
            "https://nodejs.org/dist/v22.24.0/node-v22.24.0-darwin-x64.tar.gz",
            "c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741",
            51311203,
            "bin/node",
            None,
        ),
        (
            "darwin-aarch64",
            "https://nodejs.org/dist/v22.24.0/node-v22.24.0-darwin-arm64.tar.gz",
            "3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b",
            50034294,
            "bin/node",
            None,
        ),
        (
            "windows-x86_64",
            "https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x64.zip",
            "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366",
            35732120,
            "node.exe",
            None,
        ),
        (
            "linux-x86_64",
            "https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-x64.tar.gz",
            "041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463",
            56917695,
            "bin/node",
            None,
        ),
        (
            "linux-aarch64",
            "https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-arm64.tar.gz",
            "c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85",
            56725471,
            "bin/node",
            None,
        ),
    ];
    let soon = "Segera hadir.";
    Manifest {
        manifest_version: "builtin-2026.12".into(),
        updated_at: Some("2026-12-26".into()),
        runtimes: vec![
            rt(
                "python",
                "Python",
                "3.12.16",
                "standalone",
                "CPython portable dari python-build-standalone. Tidak mengubah Python di komputer.",
                artifacts(python, 250_000_000),
            ),
            rt(
                "java",
                "Java",
                "21.0.13",
                "temurin",
                "Eclipse Temurin JDK 21 LTS (javac + java).",
                artifacts(java, 550_000_000),
            ),
            rt(
                "node",
                "JavaScript / Node.js",
                "22.24.0",
                "official",
                "Node.js 22 LTS resmi dari nodejs.org (node + npm).",
                artifacts(node, 300_000_000),
            ),
            rt("cpp", "C / C++", "planned", "clang", soon, HashMap::new()),
            rt("go", "Go", "planned", "official", soon, HashMap::new()),
            rt("rust", "Rust", "planned", "official", soon, HashMap::new()),
            rt("swift", "Swift", "planned", "official", soon, HashMap::new()),
        ],
    }
}

fn load_cache(runtimes_dir: &Path) -> Option<Manifest> {
    let bytes = fs::read(runtimes_dir.join(CACHE_FILE)).ok()?;
    match serde_json::from_slice(&bytes) {
        Ok(m) => Some(m),
        Err(e) => {
            eprintln!("[runtime] ignoring corrupt manifest cache: {e}");
            None
        }
    }
}

/// System DNS with IPv4 addresses first. Networks that hand out IPv6 addresses
/// without a working route (the Android emulator, some Wi-Fi/hotspots) otherwise
/// stall every download on a dead IPv6 connect; IPv6 still follows as a fallback.
struct Ipv4First;

impl reqwest::dns::Resolve for Ipv4First {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let mut addrs: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), 0)).await?.collect();
            addrs.sort_by_key(|a| a.is_ipv6());
            Ok(Box::new(addrs.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

pub(crate) fn http_client() -> LazyResult<reqwest::Client> {
    reqwest::Client::builder()
        .dns_resolver(Arc::new(Ipv4First))
        .https_only(true)
        // Includes DNS, which can take ~20 s on slow mobile networks (and the emulator).
        .connect_timeout(Duration::from_secs(45))
        .user_agent(concat!("LazyEditor/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(net)
}

/// Optional self-hosted manifest (HTTPS-only via the client). Without it the
/// built-in manifest of official builds is used and nothing is fetched.
fn manifest_override() -> Option<String> {
    std::env::var("LAZYEDITOR_MANIFEST_URL").ok().filter(|u| !u.trim().is_empty())
}

async fn fetch_remote(runtimes_dir: &Path, url: &str) -> LazyResult<Manifest> {
    let resp = http_client()?.get(url).timeout(Duration::from_secs(20)).send().await.map_err(net)?;
    if !resp.status().is_success() {
        return Err(LazyError::Network(format!("Manifest HTTP {}", resp.status())));
    }
    // Stream with a cap: a hostile server must not make us buffer an endless body.
    let too_big = || LazyError::Network("Manifest terlalu besar.".into());
    if resp.content_length().is_some_and(|len| len > MAX_MANIFEST_BYTES as u64) {
        return Err(too_big());
    }
    let mut bytes = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.map_err(net)?);
        if bytes.len() > MAX_MANIFEST_BYTES {
            return Err(too_big());
        }
    }
    let manifest: Manifest =
        serde_json::from_slice(&bytes).map_err(|e| LazyError::Network(format!("Manifest tidak valid: {e}")))?;
    let dir = runtimes_dir.to_path_buf();
    blocking(move || {
        fs::create_dir_all(&dir)?;
        atomic_write(&dir.join(CACHE_FILE), &bytes)
    })
    .await?;
    Ok(manifest)
}

/// Relative path that stays inside its base (archive entries, entryBinary).
fn is_safe_relative(path: &Path) -> bool {
    !path.as_os_str().is_empty() && path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

fn validate_artifact(runtime: &ManifestRuntime, a: &Artifact) -> LazyResult<()> {
    validate_name(&runtime.id)?;
    validate_name(&runtime.version)?;
    if !a.url.starts_with("https://") {
        return Err(LazyError::Network("URL runtime wajib HTTPS.".into()));
    }
    if a.sha256.len() != 64 || !a.sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(LazyError::Network("SHA-256 manifest tidak valid.".into()));
    }
    if a.archive_size_bytes == 0 {
        return Err(LazyError::Network("Ukuran arsip manifest tidak valid.".into()));
    }
    let bins = std::iter::once(&a.entry_binary).chain(a.compiler_binary.as_ref());
    if !bins.into_iter().all(|b| is_safe_relative(Path::new(b))) {
        return Err(LazyError::Network("Path binary manifest tidak aman.".into()));
    }
    Ok(())
}

/// Installed runtime for `id`, verified by marker file + binary presence (<1ms).
pub fn installed_runtime(runtimes_dir: &Path, id: &str) -> Option<InstalledMarker> {
    let dir = runtimes_dir.join(id);
    fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        if entry.file_name().to_string_lossy().starts_with('.') {
            return None;
        }
        let bytes = fs::read(entry.path().join(MARKER_FILE)).ok()?;
        let marker: InstalledMarker = serde_json::from_slice(&bytes).ok()?;
        Path::new(&marker.binary_path).is_file().then_some(marker)
    })
}

fn build_catalog(
    runtimes_dir: &Path,
    manifest: &Manifest,
    from_cache: bool,
    remote_error: Option<String>,
    installing: &HashSet<String>,
) -> Catalog {
    let platform = platform();
    let runtimes = manifest
        .runtimes
        .iter()
        .map(|r| {
            let artifact = r.artifacts.get(&platform);
            // No build for this platform (e.g. Android) counts as "coming soon", not a failing Install button.
            let available = r.available && artifact.is_some();
            let installed =
                if available && validate_name(&r.id).is_ok() { installed_runtime(runtimes_dir, &r.id) } else { None };
            let status = match (&installed, available) {
                (_, false) => "coming_soon",
                _ if installing.contains(&r.id) => "installing",
                (Some(_), _) => "installed",
                (None, _) => "not_installed",
            };
            CatalogEntry {
                id: r.id.clone(),
                name: r.name.clone(),
                version: installed.as_ref().map_or_else(|| r.version.clone(), |m| m.version.clone()),
                variant: r.variant.clone(),
                status,
                archive_size_bytes: artifact.map_or(0, |a| a.archive_size_bytes),
                installed_size_bytes: artifact.map_or(0, |a| a.installed_size_bytes),
                install_path: installed.as_ref().and_then(|m| Path::new(&m.binary_path).parent().map(path_str)),
                binary_path: installed.map(|m| m.binary_path),
                description: r.description.clone(),
                available,
            }
        })
        .collect::<Vec<_>>();
    let mut runtimes = runtimes;
    if crate::web_runtime::enabled() {
        web_catalog(runtimes_dir, installing, &mut runtimes);
    }
    Catalog { platform, manifest_version: manifest.manifest_version.clone(), from_cache, remote_error, runtimes }
}

/// Android: Python runs in the app (Pyodide), JavaScript is built in, Java comes later.
fn web_catalog(runtimes_dir: &Path, installing: &HashSet<String>, runtimes: &mut [CatalogEntry]) {
    use crate::web_runtime::{total_bytes, PYODIDE_VERSION, PYTHON_VERSION};
    for e in runtimes.iter_mut() {
        match e.id.as_str() {
            "python" => {
                let installed = installed_runtime(runtimes_dir, "python");
                e.status = if installing.contains("python") {
                    "installing"
                } else if installed.is_some() {
                    "installed"
                } else {
                    "not_installed"
                };
                e.version = PYTHON_VERSION.into();
                e.variant = "wasm".into();
                e.archive_size_bytes = total_bytes();
                e.installed_size_bytes = total_bytes();
                e.install_path = installed.as_ref().and_then(|m| Path::new(&m.binary_path).parent().map(path_str));
                e.binary_path = installed.map(|m| m.binary_path);
                e.description =
                    format!("Jalan langsung di HP lewat Pyodide {PYODIDE_VERSION} (WebAssembly). Unduh sekali, lalu bisa offline.");
                e.available = true;
            }
            "node" => {
                e.name = "JavaScript".into();
                e.status = "builtin";
                e.version = "bawaan".into();
                e.variant = "webview".into();
                e.archive_size_bytes = 0;
                e.installed_size_bytes = 0;
                e.install_path = None;
                e.binary_path = None;
                e.description = "Jalan langsung di dalam app, tanpa unduhan.".into();
                e.available = true;
            }
            "java" => {
                // ECJ + D8 ship inside the APK and run on Android's own Java runtime (ART).
                e.status = "builtin";
                e.version = "21".into();
                e.variant = "ecj-art".into();
                e.archive_size_bytes = 0;
                e.installed_size_bytes = 0;
                e.install_path = crate::android_java::toolchain_ready(runtimes_dir)
                    .then(|| path_str(&crate::android_java::toolchain_dir(runtimes_dir)));
                e.binary_path = None;
                e.description = "Java 21 (ECJ) jalan di mesin Java bawaan Android, tanpa unduhan.".into();
                e.available = true;
            }
            _ => {}
        }
    }
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn verify_sha256(path: &Path, expected: &str) -> LazyResult<()> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual = to_hex(&hasher.finalize());
    let expected = expected.to_ascii_lowercase();
    // Constant-time compare: no early exit on the first differing byte.
    let same = actual.len() == expected.len()
        && actual.bytes().zip(expected.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0;
    if same {
        Ok(())
    } else {
        Err(LazyError::ChecksumMismatch)
    }
}

/// True if `target` (relative to `base`) climbs above the archive root.
fn link_escapes(base: &Path, target: &Path) -> bool {
    let mut depth: i32 = 0;
    for c in base.components().chain(target.components()) {
        match c {
            Component::Normal(_) => depth += 1,
            Component::CurDir => {}
            Component::ParentDir => {
                depth -= 1;
                if depth < 0 {
                    return true;
                }
            }
            Component::RootDir | Component::Prefix(_) => return true,
        }
    }
    false
}

/// Symlink targets may only climb at the start (`../lib/x`): a `..` after a name
/// could step out through another link (`l/..` where `l -> ..`).
fn parent_dirs_only_leading(target: &Path) -> bool {
    let mut seen_name = false;
    target.components().all(|c| match c {
        Component::ParentDir => !seen_name,
        Component::Normal(_) => {
            seen_name = true;
            true
        }
        Component::CurDir => true,
        Component::RootDir | Component::Prefix(_) => false,
    })
}

/// True if an already-extracted ancestor of `rel` (inside `dest`) is a symlink:
/// a link created there would not live where its archive path says it does.
fn has_symlink_ancestor(dest: &Path, rel: &Path) -> bool {
    let mut cur = dest.to_path_buf();
    for c in rel.parent().unwrap_or(Path::new("")).components() {
        cur.push(c);
        if fs::symlink_metadata(&cur).is_ok_and(|m| m.file_type().is_symlink()) {
            return true;
        }
    }
    false
}

/// Final net: every extracted symlink must resolve to something inside `dest`.
fn ensure_links_inside(dest: &Path) -> LazyResult<()> {
    let root = fs::canonicalize(dest)?;
    for entry in walkdir::WalkDir::new(&root).follow_links(false) {
        let entry = entry.map_err(extract_err)?;
        if entry.path_is_symlink() && !fs::canonicalize(entry.path()).is_ok_and(|t| t.starts_with(&root)) {
            return Err(LazyError::Extract(format!("Symlink keluar folder atau rusak: {}", entry.path().display())));
        }
    }
    Ok(())
}

const MAX_ENTRIES: u64 = 500_000;

#[derive(Clone, Copy, Debug, PartialEq)]
enum ArchiveKind {
    TarZst,
    TarGz,
    Zip,
}

impl ArchiveKind {
    /// Upstream projects publish different formats (nodejs.org/Adoptium use `.zip`
    /// on Windows), so the format follows the artifact URL.
    fn from_url(url: &str) -> Self {
        let path = url.split(['?', '#']).next().unwrap_or(url).to_ascii_lowercase();
        if path.ends_with(".tar.gz") || path.ends_with(".tgz") {
            Self::TarGz
        } else if path.ends_with(".zip") {
            Self::Zip
        } else {
            Self::TarZst
        }
    }
}

fn too_big() -> LazyError {
    LazyError::Extract("Isi arsip melebihi ukuran terpasang di manifest.".into())
}

fn extract_safe(archive: &Path, dest: &Path, max_bytes: u64, kind: ArchiveKind) -> LazyResult<()> {
    let file = fs::File::open(archive)?;
    match kind {
        ArchiveKind::TarZst => {
            extract_tar_safe(zstd::stream::read::Decoder::new(file).map_err(extract_err)?, dest, max_bytes)
        }
        ArchiveKind::TarGz => extract_tar_safe(flate2::read::GzDecoder::new(file), dest, max_bytes),
        ArchiveKind::Zip => extract_zip_safe(file, dest, max_bytes),
    }
}

/// Zip Slip protection: `enclosed_name` rejects absolute and `..` paths; symlink
/// entries are refused outright (official Windows builds contain none); sizes are
/// capped against zip bombs by counting the bytes actually written.
fn extract_zip_safe(file: fs::File, dest: &Path, max_bytes: u64) -> LazyResult<()> {
    let mut zip = zip::ZipArchive::new(file).map_err(extract_err)?;
    if zip.len() as u64 > MAX_ENTRIES {
        return Err(too_big());
    }
    let mut total = 0u64;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(extract_err)?;
        let unsafe_entry = |why: &str| LazyError::Extract(format!("Entri arsip tidak aman ({why}): {}", entry.name()));
        let Some(rel) = entry.enclosed_name() else { return Err(unsafe_entry("path keluar folder")) };
        if entry.is_symlink() {
            return Err(unsafe_entry("symlink di zip"));
        }
        let out = dest.join(&rel);
        if has_symlink_ancestor(dest, &rel) {
            return Err(unsafe_entry("rantai symlink"));
        }
        if entry.is_dir() {
            fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut writer = fs::File::create(&out)?;
        // Read through a limit so a lying size header cannot exceed the budget.
        let budget = max_bytes.saturating_sub(total);
        let written = std::io::copy(&mut (&mut entry).take(budget.saturating_add(1)), &mut writer)?;
        total += written;
        if written > budget {
            return Err(too_big());
        }
        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&out, fs::Permissions::from_mode(mode & 0o777))?;
        }
    }
    Ok(())
}

/// Tar Slip protection: reject `..`, absolute paths, device/fifo entries and
/// links that leave the archive (directly or chained through other links);
/// cap total size against decompression bombs. `unpack_in` additionally refuses
/// to write files through a symlinked parent.
fn extract_tar_safe(reader: impl Read, dest: &Path, max_bytes: u64) -> LazyResult<()> {
    let mut tar = tar::Archive::new(reader);
    tar.set_preserve_permissions(true);
    let (mut total, mut count) = (0u64, 0u64);
    for entry in tar.entries().map_err(extract_err)? {
        let mut entry = entry.map_err(extract_err)?;
        let path = entry.path().map_err(extract_err)?.into_owned();
        let unsafe_entry =
            |why: &str| LazyError::Extract(format!("Entri arsip tidak aman ({why}): {}", path.display()));
        if !path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir)) {
            return Err(unsafe_entry("path keluar folder"));
        }
        total = total.saturating_add(entry.header().size().map_err(extract_err)?);
        count += 1;
        if total > max_bytes || count > MAX_ENTRIES {
            return Err(too_big());
        }
        let kind = entry.header().entry_type();
        if kind.is_block_special() || kind.is_character_special() || kind.is_fifo() {
            return Err(unsafe_entry("file perangkat"));
        }
        if kind.is_symlink() || kind.is_hard_link() {
            let target = entry.link_name().map_err(extract_err)?.ok_or_else(|| unsafe_entry("link kosong"))?;
            // Hard links are relative to the archive root, symlinks to their own folder.
            let base = if kind.is_hard_link() { Path::new("") } else { path.parent().unwrap_or(Path::new("")) };
            if link_escapes(base, &target) {
                return Err(unsafe_entry("link keluar folder"));
            }
            if kind.is_symlink() && (!parent_dirs_only_leading(&target) || has_symlink_ancestor(dest, &path)) {
                return Err(unsafe_entry("rantai symlink"));
            }
        }
        if !entry.unpack_in(dest).map_err(extract_err)? {
            return Err(unsafe_entry("ditolak unpack"));
        }
    }
    ensure_links_inside(dest)
}

/// Archives usually wrap everything in one folder (`java-21.0.5-slim/`); find
/// the directory that actually contains `entry_binary`.
fn find_install_root(staging: &Path, entry_binary: &str) -> Option<PathBuf> {
    let mut dir = staging.to_path_buf();
    for _ in 0..3 {
        if dir.join(entry_binary).is_file() {
            return Some(dir);
        }
        // Ignore macOS `._*` AppleDouble files and other dotfiles bsdtar adds.
        let children: Vec<_> =
            fs::read_dir(&dir).ok()?.flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')).collect();
        match children.as_slice() {
            // symlink_metadata: never descend through a link, only real wrapper folders.
            [only] if fs::symlink_metadata(only.path()).is_ok_and(|m| m.is_dir()) => dir = only.path(),
            _ => return None,
        }
    }
    None
}

#[cfg(unix)]
fn make_executable(root: &Path, artifact: &Artifact) -> LazyResult<()> {
    use std::os::unix::fs::PermissionsExt;
    let bin_files = fs::read_dir(root.join("bin")).into_iter().flatten().flatten().map(|e| e.path());
    let declared =
        std::iter::once(&artifact.entry_binary).chain(artifact.compiler_binary.as_ref()).map(|b| root.join(b));
    for path in bin_files.chain(declared) {
        // Symlinks are skipped: their (in-archive) targets get chmod'ed as real files.
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if meta.is_file() {
            fs::set_permissions(&path, fs::Permissions::from_mode(meta.permissions().mode() | 0o755))?;
        }
    }
    Ok(())
}

/// Move `new` to `final_dir`, keeping the previous install until the swap
/// succeeds so a failed reinstall never leaves the user without a runtime.
fn swap_into_place(new: &Path, final_dir: &Path, runtime_dir: &Path) -> LazyResult<()> {
    if !final_dir.exists() {
        fs::rename(new, final_dir)?;
        return Ok(());
    }
    let backup = runtime_dir.join(format!(".old-{}", now_nanos()));
    fs::rename(final_dir, &backup)?;
    if let Err(e) = fs::rename(new, final_dir) {
        if let Err(restore) = fs::rename(&backup, final_dir) {
            eprintln!("[runtime] rollback failed: {restore}");
        }
        return Err(e.into());
    }
    if let Err(e) = fs::remove_dir_all(&backup) {
        eprintln!("[runtime] could not remove old install {}: {e}", backup.display());
    }
    Ok(())
}

fn install_archive(
    archive: &Path,
    runtimes_dir: &Path,
    runtime: &ManifestRuntime,
    artifact: &Artifact,
) -> LazyResult<InstalledMarker> {
    let runtime_dir = runtimes_dir.join(&runtime.id);
    let staging = runtime_dir.join(format!(".staging-{}", now_nanos()));
    fs::create_dir_all(&staging)?;
    let result = (|| {
        // Generous cap (2x the declared size) against decompression bombs.
        let max_bytes = if artifact.installed_size_bytes > 0 { artifact.installed_size_bytes * 2 } else { 4 << 30 };
        extract_safe(archive, &staging, max_bytes, ArchiveKind::from_url(&artifact.url))?;
        let root = find_install_root(&staging, &artifact.entry_binary)
            .ok_or_else(|| LazyError::Extract(format!("{} tidak ditemukan di arsip.", artifact.entry_binary)))?;
        #[cfg(unix)]
        make_executable(&root, artifact)?;
        // No quarantine xattr to clear: tar-rs never copies xattrs and this app does
        // not opt into LSFileQuarantineEnabled, so extracted files are never quarantined.
        let final_dir = runtime_dir.join(&runtime.version);
        swap_into_place(&root, &final_dir, &runtime_dir)?;
        // One version per runtime: drop older installs to give disk space back.
        for entry in fs::read_dir(&runtime_dir)?.flatten() {
            let name = entry.file_name();
            if entry.path() != final_dir && !name.to_string_lossy().starts_with('.') && entry.path().is_dir() {
                if let Err(e) = fs::remove_dir_all(entry.path()) {
                    eprintln!("[runtime] could not remove stale version {name:?}: {e}");
                }
            }
        }
        let marker = InstalledMarker {
            id: runtime.id.clone(),
            version: runtime.version.clone(),
            variant: runtime.variant.clone(),
            sha256: artifact.sha256.to_ascii_lowercase(),
            installed_at: (now_nanos() / 1_000_000) as u64,
            binary_path: path_str(&final_dir.join(&artifact.entry_binary)),
            compiler_path: artifact.compiler_binary.as_ref().map(|c| path_str(&final_dir.join(c))),
        };
        let json = serde_json::to_vec_pretty(&marker).map_err(extract_err)?;
        atomic_write(&final_dir.join(MARKER_FILE), &json)?;
        Ok(marker)
    })();
    if let Err(e) = fs::remove_dir_all(&staging) {
        if e.kind() != std::io::ErrorKind::NotFound {
            eprintln!("[runtime] could not clean staging {}: {e}", staging.display());
        }
    }
    result
}

pub(crate) fn emit(app: &AppHandle, p: Progress) {
    if let Err(e) = app.emit(PROGRESS_EVENT, p) {
        eprintln!("[runtime] progress emit failed: {e}");
    }
}

fn progress(
    job: &InstallJob,
    phase: &'static str,
    downloaded: u64,
    total: u64,
    speed: u64,
    message: String,
) -> Progress {
    Progress::new(&job.runtime.id, phase, downloaded, total, speed, message)
}

async fn download(app: &AppHandle, job: &InstallJob, part: &Path) -> LazyResult<u64> {
    let a = &job.artifact;
    let limit = a.archive_size_bytes + a.archive_size_bytes / 10;
    emit(
        app,
        progress(
            job,
            "connecting",
            0,
            a.archive_size_bytes,
            0,
            format!("Menghubungkan ke server {}...", job.runtime.name),
        ),
    );

    let resp = http_client()?.get(&a.url).send().await.map_err(net)?;
    if !resp.status().is_success() {
        return Err(LazyError::Network(format!("HTTP {}", resp.status())));
    }
    let total = resp.content_length().unwrap_or(a.archive_size_bytes);
    if total > limit {
        return Err(LazyError::Network("Ukuran arsip melebihi batas manifest.".into()));
    }

    let mut file = tokio::fs::File::create(part).await?;
    let mut stream = resp.bytes_stream();
    let started = Instant::now();
    let mut last_emit: Option<Instant> = None;
    let mut idle = Duration::ZERO;
    let mut downloaded: u64 = 0;
    let label = format!("Mengunduh {} {}...", job.runtime.name, job.runtime.version);

    loop {
        if job.cancel.load(Ordering::Relaxed) {
            return Err(LazyError::DownloadCancelled);
        }
        // Poll in short slices so Cancel and stalled connections react within 250ms.
        let next = match tokio::time::timeout(POLL, stream.next()).await {
            Err(_) => {
                idle += POLL;
                if idle >= STALL_TIMEOUT {
                    return Err(LazyError::Network("Koneksi terhenti terlalu lama.".into()));
                }
                continue;
            }
            Ok(next) => next,
        };
        idle = Duration::ZERO;
        let Some(chunk) = next else { break };
        let chunk = chunk.map_err(net)?;
        downloaded += chunk.len() as u64;
        if downloaded > limit {
            return Err(LazyError::Network("Unduhan melebihi ukuran arsip di manifest.".into()));
        }
        file.write_all(&chunk).await?;
        if last_emit.is_none_or(|t| t.elapsed() >= PROGRESS_INTERVAL) {
            let speed = (downloaded as f64 / started.elapsed().as_secs_f64().max(0.001)) as u64;
            emit(app, progress(job, "downloading", downloaded, total, speed, label.clone()));
            last_emit = Some(Instant::now());
        }
    }
    file.flush().await?;
    file.sync_all().await?;
    if downloaded == 0 {
        return Err(LazyError::Network("Server mengirim arsip kosong.".into()));
    }
    emit(app, progress(job, "downloading", downloaded, downloaded, 0, label));
    Ok(downloaded)
}

async fn run_install(app: &AppHandle, job: &InstallJob) -> LazyResult<InstalledMarker> {
    tokio::fs::create_dir_all(&job.downloads_dir).await?;
    let part = job.downloads_dir.join(format!("{}-{}.part", job.runtime.id, job.runtime.version));
    let result = async {
        let size = download(app, job, &part).await?;

        emit(app, progress(job, "verifying", size, size, 0, "Memverifikasi SHA-256...".into()));
        let (p, sha) = (part.clone(), job.artifact.sha256.clone());
        blocking(move || verify_sha256(&p, &sha)).await?;
        if job.cancel.load(Ordering::Relaxed) {
            return Err(LazyError::DownloadCancelled);
        }

        emit(app, progress(job, "extracting", size, size, 0, "Mengekstrak runtime...".into()));
        let (p, dir, rt, art) = (part.clone(), job.runtimes_dir.clone(), job.runtime.clone(), job.artifact.clone());
        blocking(move || install_archive(&p, &dir, &rt, &art)).await
    }
    .await;
    if let Err(e) = tokio::fs::remove_file(&part).await {
        if e.kind() != std::io::ErrorKind::NotFound {
            eprintln!("[runtime] could not delete {}: {e}", part.display());
        }
    }
    result
}

// ---------- Commands ----------

const RELEASES_API: &str = "https://api.github.com/repos/Nazca13/Lazy-Editor/releases/latest";

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current: String,
    latest: String,
    newer: bool,
    url: String,
    /// Direct link to this platform's installer/APK in the release (falls back to `url`).
    download_url: String,
}

/// Release asset name for an OS/arch (see `.github/workflows/release.yml`).
fn asset_name(os: &str, arch: &str) -> Option<&'static str> {
    match (os, arch) {
        ("android", "arm") => Some("LazyEditor-android-armv7.apk"),
        ("android", "x86_64") => Some("LazyEditor-android-x86_64.apk"),
        ("android", _) => Some("LazyEditor-android.apk"),
        ("macos", _) => Some("LazyEditor-macos-universal.dmg"),
        ("windows", _) => Some("LazyEditor-windows-x64-setup.exe"),
        ("linux", _) => Some("LazyEditor-linux-x86_64.AppImage"),
        _ => None,
    }
}

/// `1.10.0` > `1.9.3`; a leading `v` and any `-pre`/`+build` suffix are ignored.
fn version_tuple(v: &str) -> Vec<u64> {
    v.trim()
        .trim_start_matches('v')
        .split(['-', '+'])
        .next()
        .unwrap_or("")
        .split('.')
        .map(|p| p.parse().unwrap_or(0))
        .collect()
}

fn is_newer(latest: &str, current: &str) -> bool {
    let (mut a, mut b) = (version_tuple(latest), version_tuple(current));
    let len = a.len().max(b.len());
    a.resize(len, 0);
    b.resize(len, 0);
    a > b
}

/// Help > Check for Updates: compare this build with the latest GitHub release.
#[tauri::command]
pub async fn app_check_update() -> LazyResult<UpdateInfo> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let resp = http_client()?
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(net)?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(LazyError::Network("Belum ada rilis yang dipublikasikan.".into()));
    }
    if !resp.status().is_success() {
        return Err(LazyError::Network(format!("GitHub HTTP {}", resp.status())));
    }
    let bytes = resp.bytes().await.map_err(net)?;
    let body: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| LazyError::Network(format!("Jawaban GitHub tidak valid: {e}")))?;
    let latest = body.get("tag_name").and_then(|t| t.as_str()).unwrap_or_default().trim_start_matches('v').to_string();
    let url = body
        .get("html_url")
        .and_then(|u| u.as_str())
        .filter(|u| u.starts_with("https://github.com/"))
        .unwrap_or("https://github.com/Nazca13/Lazy-Editor/releases/latest")
        .to_string();
    let wanted = asset_name(std::env::consts::OS, std::env::consts::ARCH);
    let download_url = body
        .get("assets")
        .and_then(|a| a.as_array())
        .into_iter()
        .flatten()
        .find(|a| a.get("name").and_then(|n| n.as_str()) == wanted)
        .and_then(|a| a.get("browser_download_url").and_then(|u| u.as_str()))
        .filter(|u| u.starts_with("https://github.com/"))
        .map_or_else(|| url.clone(), str::to_string);
    Ok(UpdateInfo { newer: is_newer(&latest, &current), current, latest, url, download_url })
}

#[tauri::command]
pub async fn runtime_get_catalog(state: State<'_, AppState>, refresh_remote: bool) -> LazyResult<Catalog> {
    let runtimes_dir = state.runtimes_dir();
    let (manifest, from_cache, remote_error) = match manifest_override() {
        None => (builtin_manifest(), false, None),
        Some(url) => {
            let dir = runtimes_dir.clone();
            let cached = blocking(move || Ok(load_cache(&dir))).await?;
            if refresh_remote || cached.is_none() {
                match fetch_remote(&runtimes_dir, &url).await {
                    Ok(m) => (m, false, None),
                    Err(e) => (cached.unwrap_or_else(builtin_manifest), true, Some(e.to_string())),
                }
            } else {
                (cached.unwrap_or_else(builtin_manifest), true, None)
            }
        }
    };
    let installing: HashSet<String> = lock(&state.installs).keys().cloned().collect();
    blocking(move || Ok(build_catalog(&runtimes_dir, &manifest, from_cache, remote_error, &installing))).await
}

#[tauri::command]
pub async fn runtime_install(
    app: AppHandle,
    state: State<'_, AppState>,
    runtime_id: String,
    variant: Option<String>,
) -> LazyResult<Started> {
    if crate::web_runtime::enabled() && runtime_id == "python" {
        crate::web_runtime::start_install(app, &state)?;
        return Ok(Started { started: true, runtime_id });
    }
    let runtimes_dir = state.runtimes_dir();
    let platform = platform();
    let find = |m: &Manifest| {
        m.runtimes
            .iter()
            .find(|r| r.id == runtime_id && r.available && variant.as_ref().is_none_or(|v| *v == r.variant))
            .and_then(|r| r.artifacts.get(&platform).map(|a| (r.clone(), a.clone())))
    };
    let not_available = || LazyError::NotFound(format!("Runtime {runtime_id} belum tersedia untuk {platform}."));
    let (runtime, artifact) = match manifest_override() {
        None => find(&builtin_manifest()).ok_or_else(not_available)?,
        Some(url) => {
            let dir = runtimes_dir.clone();
            let cached = blocking(move || Ok(load_cache(&dir))).await?;
            match cached.as_ref().and_then(find) {
                Some(found) => found,
                None => find(&fetch_remote(&runtimes_dir, &url).await?).ok_or_else(not_available)?,
            }
        }
    };
    validate_artifact(&runtime, &artifact)?;

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut installs = lock(&state.installs);
        if installs.contains_key(&runtime_id) {
            return Err(LazyError::InvalidInput(format!("{} sedang dipasang.", runtime.name)));
        }
        installs.insert(runtime_id.clone(), cancel.clone());
    }

    let job = InstallJob { runtime, artifact, runtimes_dir, downloads_dir: state.tmp_dir().join("downloads"), cancel };
    tauri::async_runtime::spawn(async move {
        let result = run_install(&app, &job).await;
        // Clear the in-flight flag before announcing the outcome, so a catalog
        // refresh triggered by the event already sees the final status.
        lock(&app.state::<AppState>().installs).remove(&job.runtime.id);
        let size = job.artifact.archive_size_bytes;
        let p = match result {
            Ok(marker) => progress(
                &job,
                "completed",
                size,
                size,
                0,
                format!("{} {} siap dipakai.", job.runtime.name, marker.version),
            ),
            Err(LazyError::DownloadCancelled) => {
                progress(&job, "cancelled", 0, size, 0, "Instalasi dibatalkan.".into())
            }
            Err(e) => Progress { error_code: Some(e.code()), ..progress(&job, "error", 0, size, 0, e.to_string()) },
        };
        emit(&app, p);
    });
    Ok(Started { started: true, runtime_id })
}

#[tauri::command]
pub async fn runtime_cancel_install(state: State<'_, AppState>, runtime_id: String) -> LazyResult<Cancelled> {
    let flag =
        lock(&state.installs).get(&runtime_id).cloned().ok_or_else(|| LazyError::NotFound(runtime_id.clone()))?;
    flag.store(true, Ordering::Relaxed);
    Ok(Cancelled { cancelled: true })
}

#[tauri::command]
pub async fn runtime_uninstall(state: State<'_, AppState>, runtime_id: String) -> LazyResult<Removed> {
    validate_name(&runtime_id)?;
    if lock(&state.installs).contains_key(&runtime_id) {
        return Err(LazyError::InvalidInput("Runtime sedang dipasang; batalkan dulu.".into()));
    }
    let dir = state.runtimes_dir().join(&runtime_id);
    blocking(move || {
        if !dir.is_dir() {
            return Err(LazyError::NotFound(runtime_id));
        }
        let freed = walkdir::WalkDir::new(&dir)
            .into_iter()
            .flatten()
            .filter_map(|e| e.metadata().ok())
            .filter(|m| m.is_file())
            .map(|m| m.len())
            .sum();
        fs::remove_dir_all(&dir)?;
        Ok(Removed { removed: true, freed_bytes: freed })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-rt-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Raw header so tests can build archives tar::Builder itself would refuse.
    fn raw_header(name: &[u8], kind: tar::EntryType, size: u64, link: Option<&[u8]>) -> tar::Header {
        let mut h = tar::Header::new_gnu();
        h.as_gnu_mut().unwrap().name[..name.len()].copy_from_slice(name);
        if let Some(link) = link {
            h.as_gnu_mut().unwrap().linkname[..link.len()].copy_from_slice(link);
        }
        h.set_entry_type(kind);
        h.set_size(size);
        h.set_mode(0o644);
        h.set_cksum();
        h
    }

    fn write_archive(path: &Path, entries: &[(tar::Header, &[u8])]) {
        let mut builder = tar::Builder::new(Vec::new());
        for (h, data) in entries {
            builder.append(h, *data).unwrap();
        }
        let tar_bytes = builder.into_inner().unwrap();
        fs::write(path, zstd::stream::encode_all(&tar_bytes[..], 3).unwrap()).unwrap();
    }

    #[test]
    fn sha256_match_and_mismatch() {
        let dir = temp("sha");
        let file = dir.join("abc.bin");
        fs::write(&file, "abc").unwrap();
        let good = "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD";
        assert!(verify_sha256(&file, good).is_ok());
        let bad = "ca7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(matches!(verify_sha256(&file, bad), Err(LazyError::ChecksumMismatch)));
        assert!(matches!(verify_sha256(&file, "abc"), Err(LazyError::ChecksumMismatch)));
    }

    #[test]
    fn extracts_wrapped_archive_and_finds_root() {
        let dir = temp("ok");
        let archive = dir.join("rt.tar.zst");
        let mut dir_h = raw_header(b"java-21/bin/", tar::EntryType::Directory, 0, None);
        dir_h.set_mode(0o755);
        dir_h.set_cksum();
        write_archive(
            &archive,
            &[
                (dir_h, b""),
                (raw_header(b"java-21/bin/java", tar::EntryType::Regular, 2, None), b"#!"),
                (raw_header(b"java-21/bin/jav", tar::EntryType::Symlink, 0, Some(b"java")), b""),
                (raw_header(b"._java-21", tar::EntryType::Regular, 1, None), b"x"),
            ],
        );
        let staging = dir.join("staging");
        fs::create_dir_all(&staging).unwrap();
        extract_safe(&archive, &staging, u64::MAX, ArchiveKind::TarZst).unwrap();
        let root = find_install_root(&staging, "bin/java").unwrap();
        assert_eq!(root, staging.join("java-21"));
    }

    #[test]
    fn rejects_tar_slip_entries() {
        let cases: Vec<(&str, tar::Header)> = vec![
            ("parent dir", raw_header(b"../evil.txt", tar::EntryType::Regular, 1, None)),
            ("nested parent", raw_header(b"bin/../../evil.txt", tar::EntryType::Regular, 1, None)),
            ("absolute", raw_header(b"/tmp/lazy-evil.txt", tar::EntryType::Regular, 1, None)),
            ("symlink out", raw_header(b"lib/link", tar::EntryType::Symlink, 0, Some(b"../../outside"))),
            ("absolute symlink", raw_header(b"link", tar::EntryType::Symlink, 0, Some(b"/etc/passwd"))),
            ("hardlink out", raw_header(b"hard", tar::EntryType::Link, 0, Some(b"../secret"))),
            ("device", raw_header(b"dev", tar::EntryType::Char, 0, None)),
        ];
        for (label, header) in cases {
            let dir = temp(&format!("slip-{}", label.replace(' ', "-")));
            let archive = dir.join("evil.tar.zst");
            let data: &[u8] = if header.entry_type().is_file() { b"x" } else { b"" };
            write_archive(&archive, &[(header, data)]);
            let staging = dir.join("staging");
            fs::create_dir_all(&staging).unwrap();
            let res = extract_safe(&archive, &staging, u64::MAX, ArchiveKind::TarZst);
            assert!(matches!(res, Err(LazyError::Extract(_))), "{label} must be rejected, got {res:?}");
            assert!(!dir.join("evil.txt").exists() && !Path::new("/tmp/lazy-evil.txt").exists(), "{label} escaped");
        }
    }

    // Creating symlinks needs admin rights on Windows; zip/tar bomb limits are also covered elsewhere.
    #[cfg(unix)]
    #[test]
    fn rejects_symlink_chains_and_bombs() {
        let dir_h = |name: &[u8]| {
            let mut h = raw_header(name, tar::EntryType::Directory, 0, None);
            h.set_mode(0o755);
            h.set_cksum();
            h
        };
        let link = |name: &[u8], target: &[u8]| raw_header(name, tar::EntryType::Symlink, 0, Some(target));
        type Entries<'a> = Vec<(tar::Header, &'a [u8])>;
        let cases: Vec<(&str, Entries)> = vec![
            // `a -> .` makes `a/a/x` physically `x`, so `../..` would leave staging.
            ("through symlinked parent", vec![(link(b"a", b"."), b""), (link(b"a/a/x", b"../.."), b"")]),
            // `l -> ..` is inside, but `l/..` climbs one more level.
            ("dotdot after name", vec![(dir_h(b"d/"), b""), (link(b"d/l", b".."), b""), (link(b"d/m", b"l/.."), b"")]),
        ];
        for (label, entries) in cases {
            let dir = temp(&format!("chain-{}", label.replace(' ', "-")));
            let archive = dir.join("evil.tar.zst");
            write_archive(&archive, &entries);
            let staging = dir.join("staging");
            fs::create_dir_all(&staging).unwrap();
            let res = extract_safe(&archive, &staging, u64::MAX, ArchiveKind::TarZst);
            assert!(matches!(res, Err(LazyError::Extract(_))), "{label} must be rejected, got {res:?}");
        }

        let dir = temp("bomb");
        let archive = dir.join("big.tar.zst");
        write_archive(&archive, &[(raw_header(b"big.bin", tar::EntryType::Regular, 4096, None), &[0u8; 4096])]);
        let staging = dir.join("staging");
        fs::create_dir_all(&staging).unwrap();
        assert!(matches!(extract_safe(&archive, &staging, 1024, ArchiveKind::TarZst), Err(LazyError::Extract(_))));
        // Legit in-archive relative links (python3 -> python3.12, ../lib/x) still work.
        let dir = temp("legit-links");
        let archive = dir.join("ok.tar.zst");
        write_archive(
            &archive,
            &[
                (raw_header(b"rt/bin/python3.12", tar::EntryType::Regular, 1, None), b"x"),
                (link(b"rt/bin/python3", b"python3.12"), b""),
                (raw_header(b"rt/lib/libpy.so", tar::EntryType::Regular, 1, None), b"y"),
                (link(b"rt/bin/libpy.so", b"../lib/libpy.so"), b""),
            ],
        );
        let staging = dir.join("staging");
        fs::create_dir_all(&staging).unwrap();
        extract_safe(&archive, &staging, u64::MAX, ArchiveKind::TarZst).unwrap();
        assert!(staging.join("rt/bin/python3").is_file());
    }

    #[test]
    fn install_archive_swaps_and_writes_marker() {
        let dir = temp("install");
        let archive = dir.join("py.tar.zst");
        write_archive(&archive, &[(raw_header(b"python/bin/python3", tar::EntryType::Regular, 4, None), b"exec")]);
        let runtimes = dir.join("runtimes");
        let rt = ManifestRuntime {
            id: "python".into(),
            name: "Python".into(),
            version: "3.12.8".into(),
            variant: "native".into(),
            description: String::new(),
            available: true,
            artifacts: HashMap::new(),
        };
        let art = Artifact {
            url: "https://example.invalid/py.tar.zst".into(),
            sha256: "0".repeat(64),
            archive_size_bytes: 1,
            installed_size_bytes: 1_000_000,
            entry_binary: "bin/python3".into(),
            compiler_binary: None,
        };
        // Stale older version must be replaced.
        fs::create_dir_all(runtimes.join("python/3.11.0")).unwrap();
        let marker = install_archive(&archive, &runtimes, &rt, &art).unwrap();
        assert!(Path::new(&marker.binary_path).is_file());
        assert!(!runtimes.join("python/3.11.0").exists());
        let found = installed_runtime(&runtimes, "python").unwrap();
        assert_eq!(found.version, "3.12.8");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&marker.binary_path).unwrap().permissions().mode();
            assert_eq!(mode & 0o755, 0o755);
        }
        // Reinstall over an existing version keeps working (swap path).
        assert!(install_archive(&archive, &runtimes, &rt, &art).is_ok());
        let leftovers: Vec<_> =
            fs::read_dir(runtimes.join("python")).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(leftovers, vec![std::ffi::OsString::from("3.12.8")]);
    }

    #[test]
    fn parses_example_manifest_and_selects_platform() {
        let manifest: Manifest =
            serde_json::from_str(include_str!("../../Docs/starter-config/runtime-manifest.example.json")).unwrap();
        assert_eq!(manifest.runtimes.len(), 5);
        let java = manifest.runtimes.iter().find(|r| r.id == "java").unwrap();
        let mac = &java.artifacts["darwin-x86_64"];
        assert_eq!(mac.compiler_binary.as_deref(), Some("bin/javac"));
        assert!(validate_artifact(java, mac).is_ok());

        let catalog = build_catalog(&temp("catalog"), &manifest, true, None, &HashSet::new());
        let statuses: Vec<_> = catalog.runtimes.iter().map(|r| (r.id.as_str(), r.status)).collect();
        // The example only ships macOS/Windows builds: elsewhere Python is "coming soon".
        let python = manifest.runtimes.iter().find(|r| r.id == "python").unwrap();
        let expected = if python.artifacts.contains_key(&platform()) { "not_installed" } else { "coming_soon" };
        assert!(statuses.contains(&("python", expected)), "{statuses:?}");
        assert!(statuses.contains(&("go", "coming_soon")));
    }

    #[test]
    fn rejects_unsafe_artifacts() {
        let rt = builtin_manifest().runtimes.remove(0);
        let ok = Artifact {
            url: "https://example.com/a.tar.zst".into(),
            sha256: "a".repeat(64),
            archive_size_bytes: 10,
            installed_size_bytes: 10,
            entry_binary: "bin/python3".into(),
            compiler_binary: None,
        };
        assert!(validate_artifact(&rt, &ok).is_ok());
        assert!(validate_artifact(&rt, &Artifact { url: "http://example.com/a".into(), ..ok.clone() }).is_err());
        assert!(validate_artifact(&rt, &Artifact { sha256: "REPLACE_ME".into(), ..ok.clone() }).is_err());
        assert!(validate_artifact(&rt, &Artifact { entry_binary: "../../bin/sh".into(), ..ok.clone() }).is_err());
        assert!(validate_artifact(&rt, &Artifact { entry_binary: "/bin/sh".into(), ..ok }).is_err());
    }

    #[tokio::test]
    async fn resolver_puts_ipv4_first() {
        use reqwest::dns::Resolve;
        let name: reqwest::dns::Name = "localhost".parse().unwrap();
        let addrs: Vec<_> = Ipv4First.resolve(name).await.unwrap().collect();
        assert!(!addrs.is_empty());
        let first_v6 = addrs.iter().position(|a| a.is_ipv6()).unwrap_or(addrs.len());
        assert!(addrs[first_v6..].iter().all(|a| a.is_ipv6()), "{addrs:?}");
    }

    #[test]
    fn version_comparison() {
        assert!(is_newer("v0.2.0", "0.1.9"));
        assert!(is_newer("1.10.0", "1.9.3"));
        assert!(is_newer("0.1.1", "0.1"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0-beta", "0.1.0"));
        assert!(!is_newer("", "0.1.0"));
    }

    #[test]
    fn archive_kind_follows_url() {
        assert_eq!(ArchiveKind::from_url("https://x/a.tar.zst"), ArchiveKind::TarZst);
        assert_eq!(ArchiveKind::from_url("https://x/a.TAR.GZ"), ArchiveKind::TarGz);
        assert_eq!(ArchiveKind::from_url("https://x/a.tgz?dl=1"), ArchiveKind::TarGz);
        assert_eq!(ArchiveKind::from_url("https://x/OpenJDK.zip"), ArchiveKind::Zip);
    }

    #[test]
    fn builtin_manifest_is_complete_and_valid() {
        let m = builtin_manifest();
        let ids: Vec<_> = m.runtimes.iter().map(|r| (r.id.as_str(), r.available)).collect();
        assert_eq!(
            ids,
            [
                ("python", true),
                ("java", true),
                ("node", true),
                ("cpp", false),
                ("go", false),
                ("rust", false),
                ("swift", false)
            ]
        );
        for r in m.runtimes.iter().filter(|r| r.available) {
            for platform in ["darwin-x86_64", "darwin-aarch64", "windows-x86_64", "linux-x86_64", "linux-aarch64"] {
                let a = r.artifacts.get(platform).unwrap_or_else(|| panic!("{} missing {platform}", r.id));
                validate_artifact(r, a).unwrap_or_else(|e| panic!("{} {platform}: {e}", r.id));
                assert!(a.installed_size_bytes > a.archive_size_bytes, "{} {platform}", r.id);
                assert_eq!(r.id == "java", a.compiler_binary.is_some());
                assert_eq!(platform.starts_with("windows"), a.entry_binary.ends_with(".exe"), "{} {platform}", r.id);
            }
        }
        let catalog = build_catalog(&temp("builtin"), &m, false, None, &HashSet::new());
        let node = catalog.runtimes.iter().find(|r| r.id == "node").unwrap();
        assert_eq!(node.status, "not_installed");
        assert!(catalog.runtimes.iter().any(|r| r.id == "swift" && r.status == "coming_soon"));
    }

    #[test]
    fn extracts_tar_gz() {
        let dir = temp("targz");
        let archive = dir.join("a.tar.gz");
        let enc = flate2::write::GzEncoder::new(fs::File::create(&archive).unwrap(), flate2::Compression::fast());
        let mut b = tar::Builder::new(enc);
        let mut h = tar::Header::new_gnu();
        h.set_size(5);
        h.set_mode(0o755);
        h.set_cksum();
        b.append_data(&mut h, "node-v1/bin/node", &b"hello"[..]).unwrap();
        b.into_inner().unwrap().finish().unwrap();
        let staging = dir.join("out");
        fs::create_dir_all(&staging).unwrap();
        extract_safe(&archive, &staging, u64::MAX, ArchiveKind::TarGz).unwrap();
        assert_eq!(fs::read_to_string(staging.join("node-v1/bin/node")).unwrap(), "hello");
        assert_eq!(find_install_root(&staging, "bin/node"), Some(staging.join("node-v1")));
    }

    fn zip_with(path: &Path, entries: &[(&str, &[u8])]) {
        let mut w = zip::ZipWriter::new(fs::File::create(path).unwrap());
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, body) in entries {
            w.start_file(*name, opts).unwrap();
            std::io::Write::write_all(&mut w, body).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn extracts_zip_and_blocks_zip_slip_and_bombs() {
        let dir = temp("zip");
        let ok = dir.join("ok.zip");
        zip_with(&ok, &[("jdk-21/bin/java.exe", b"MZ"), ("jdk-21/bin/javac.exe", b"MZ")]);
        let staging = dir.join("ok");
        fs::create_dir_all(&staging).unwrap();
        extract_safe(&ok, &staging, u64::MAX, ArchiveKind::Zip).unwrap();
        assert!(staging.join("jdk-21/bin/javac.exe").is_file());
        assert_eq!(find_install_root(&staging, "bin/java.exe"), Some(staging.join("jdk-21")));

        let evil = dir.join("evil.zip");
        zip_with(&evil, &[("../escape.txt", b"x")]);
        let staging = dir.join("evil");
        fs::create_dir_all(&staging).unwrap();
        assert!(extract_safe(&evil, &staging, u64::MAX, ArchiveKind::Zip).is_err());
        assert!(!dir.join("escape.txt").exists());

        let big = dir.join("big.zip");
        zip_with(&big, &[("a/huge.bin", &vec![0u8; 64 * 1024])]);
        let staging = dir.join("big");
        fs::create_dir_all(&staging).unwrap();
        assert!(matches!(extract_safe(&big, &staging, 1024, ArchiveKind::Zip), Err(LazyError::Extract(_))));
    }

    /// Black-box check of the real upstream builds for this machine:
    /// `LAZY_RT_ARCHIVES=/dir cargo test official_archives -- --ignored` with
    /// `python.*`, `node.*`, `java.*` downloaded from the URLs in builtin_manifest().
    #[test]
    #[ignore]
    fn official_archives_install_and_run() {
        let dir = PathBuf::from(std::env::var("LAZY_RT_ARCHIVES").expect("set LAZY_RT_ARCHIVES"));
        let runtimes = temp("official");
        let manifest = builtin_manifest();
        for id in ["python", "node", "java"] {
            let rt = manifest.runtimes.iter().find(|r| r.id == id).unwrap();
            let art = &rt.artifacts[&platform()];
            let archive = fs::read_dir(&dir)
                .unwrap()
                .flatten()
                .map(|e| e.path())
                .find(|p| p.file_name().unwrap().to_string_lossy().starts_with(&format!("{id}.")))
                .unwrap_or_else(|| panic!("{id} archive missing in {}", dir.display()));
            verify_sha256(&archive, &art.sha256)
                .unwrap_or_else(|_| panic!("{id}: SHA-256 differs from builtin manifest"));
            let marker = install_archive(&archive, &runtimes, rt, art).unwrap_or_else(|e| panic!("{id}: {e}"));
            let mut bins = vec![(marker.binary_path.clone(), if id == "java" { "-version" } else { "--version" })];
            if let Some(javac) = &marker.compiler_path {
                bins.push((javac.clone(), "-version"));
            }
            for (bin, flag) in bins {
                let out = std::process::Command::new(&bin).arg(flag).output().unwrap_or_else(|e| panic!("{bin}: {e}"));
                let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
                assert!(out.status.success(), "{bin} {flag} failed: {text}");
                println!(
                    "{id}: {} → {}",
                    Path::new(&bin).file_name().unwrap().to_string_lossy(),
                    text.lines().next().unwrap_or("")
                );
            }
        }
    }

    #[test]
    fn update_asset_per_platform() {
        assert_eq!(asset_name("android", "aarch64"), Some("LazyEditor-android.apk"));
        assert_eq!(asset_name("android", "arm"), Some("LazyEditor-android-armv7.apk"));
        assert_eq!(asset_name("macos", "x86_64"), Some("LazyEditor-macos-universal.dmg"));
        assert_eq!(asset_name("windows", "x86_64"), Some("LazyEditor-windows-x64-setup.exe"));
        assert_eq!(asset_name("freebsd", "x86_64"), None);
    }

    #[test]
    fn platform_triplet_format() {
        let p = platform();
        assert!(p.contains('-'));
        #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
        assert_eq!(p, "darwin-x86_64");
    }
}
