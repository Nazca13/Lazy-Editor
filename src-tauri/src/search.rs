//! Workspace text search on top of the `ignore` walker (respects .gitignore,
//! skips heavy folders and binary files).

use std::path::Path;
use std::time::Instant;

use serde::Serialize;
use tauri::State;

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::{path_str, workspace_walker};
use crate::state::{blocking, AppState};

/// Files above this are almost never hand-written code; skipping keeps search < 150ms.
const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const PREVIEW_CHARS: usize = 200;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    abs_path: String,
    rel_path: String,
    line: usize,
    /// 1-based, in UTF-16 code units so the frontend can map it straight to a JS/CodeMirror offset.
    column: usize,
    preview: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    total_matches: usize,
    truncated: bool,
    elapsed_ms: u64,
    results: Vec<SearchHit>,
}

fn build_matcher(query: &str, case_sensitive: bool, use_regex: bool) -> LazyResult<regex::Regex> {
    if query.is_empty() {
        return Err(LazyError::InvalidInput("Kata kunci pencarian kosong.".into()));
    }
    let pattern = if use_regex { query.to_owned() } else { regex::escape(query) };
    regex::RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .size_limit(1 << 20)
        .build()
        .map_err(|e| LazyError::InvalidInput(format!("Regex tidak valid: {e}")))
}

/// shortcut: one hit per matching line and no cancellation; upgrade if users need
/// every match on a line or searches on huge trees feel stuck.
fn search(root: &Path, matcher: &regex::Regex, max_results: usize) -> SearchResponse {
    let started = Instant::now();
    let mut results = Vec::new();
    let mut truncated = false;

    'files: for entry in workspace_walker(root).flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if entry.metadata().map_or(true, |m| m.len() > MAX_SEARCH_FILE_BYTES) {
            continue;
        }
        let Ok(bytes) = std::fs::read(entry.path()) else { continue };
        if bytes[..bytes.len().min(8192)].contains(&0) {
            continue;
        }
        let Ok(text) = std::str::from_utf8(&bytes) else { continue };
        let rel = entry.path().strip_prefix(root).unwrap_or(entry.path()).to_string_lossy().replace('\\', "/");

        for (idx, line) in text.lines().enumerate() {
            let Some(m) = matcher.find(line) else { continue };
            if results.len() >= max_results {
                truncated = true;
                break 'files;
            }
            let trimmed = line.trim_start();
            results.push(SearchHit {
                abs_path: path_str(entry.path()),
                rel_path: rel.clone(),
                line: idx + 1,
                column: line[..m.start()].encode_utf16().count() + 1,
                preview: trimmed.chars().take(PREVIEW_CHARS).collect(),
            });
        }
    }

    SearchResponse {
        total_matches: results.len(),
        truncated,
        elapsed_ms: started.elapsed().as_millis() as u64,
        results,
    }
}

#[tauri::command]
pub async fn search_in_workspace(
    state: State<'_, AppState>,
    query: String,
    case_sensitive: bool,
    use_regex: bool,
    max_results: Option<usize>,
) -> LazyResult<SearchResponse> {
    let scope = state.scope();
    let max = max_results.unwrap_or(200).clamp(1, 1000);
    blocking(move || {
        let matcher = build_matcher(&query, case_sensitive, use_regex)?;
        Ok(search(scope.root()?, &matcher, max))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn fixture(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-search-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("node_modules/lib")).unwrap();
        fs::create_dir_all(dir.join("build")).unwrap();
        fs::write(dir.join("Main.java"), "import java.util.Scanner;\nclass Main {\n  Scanner sc;\n}\n").unwrap();
        fs::write(dir.join("notes.py"), "# scanner lowercase\nprint('ö Scanner')\n").unwrap();
        fs::write(dir.join("node_modules/lib/x.js"), "Scanner").unwrap();
        fs::write(dir.join("build/out.txt"), "Scanner").unwrap();
        fs::write(dir.join(".gitignore"), "build/\n").unwrap();
        fs::write(dir.join("blob.bin"), b"Scanner\0\0").unwrap();
        dir
    }

    #[test]
    fn case_sensitivity_and_ignores() {
        let dir = fixture("case");
        let sensitive = search(&dir, &build_matcher("Scanner", true, false).unwrap(), 200);
        let files: Vec<_> = sensitive.results.iter().map(|r| r.rel_path.as_str()).collect();
        assert!(files.iter().all(|f| *f == "Main.java" || *f == "notes.py"), "{files:?}");
        assert_eq!(sensitive.total_matches, 3);

        let insensitive = search(&dir, &build_matcher("scanner", false, false).unwrap(), 200);
        assert_eq!(insensitive.total_matches, 4);
    }

    #[test]
    fn columns_are_utf16_and_one_based() {
        let dir = fixture("cols");
        let res = search(&dir, &build_matcher("Scanner", true, false).unwrap(), 200);
        let first = res.results.iter().find(|r| r.rel_path == "Main.java").unwrap();
        assert_eq!((first.line, first.column), (1, 18));
        let py = res.results.iter().find(|r| r.rel_path == "notes.py").unwrap();
        assert_eq!((py.line, py.column), (2, 10));
    }

    #[test]
    fn respects_max_results_and_regex() {
        let dir = fixture("max");
        let res = search(&dir, &build_matcher("Scanner", true, false).unwrap(), 1);
        assert_eq!(res.results.len(), 1);
        assert!(res.truncated);

        let re = search(&dir, &build_matcher(r"^\s+Scanner\s+\w+;", true, true).unwrap(), 200);
        assert_eq!(re.total_matches, 1);
        assert!(build_matcher("(", false, true).is_err());
        assert!(build_matcher("", false, false).is_err());
        // Literal mode must not treat metacharacters as regex.
        assert_eq!(search(&dir, &build_matcher("java.util.*", true, false).unwrap(), 200).total_matches, 0);
    }
}
