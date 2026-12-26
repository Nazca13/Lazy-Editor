//! Path traversal protection. Every path coming from the frontend is resolved
//! here: canonicalize, then require it to live under the workspace root (or be a
//! single file the user explicitly picked through an OS dialog).

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use crate::error::{LazyError, LazyResult};

/// Immutable snapshot of what the frontend may touch. Cloned out of `AppState`
/// so blocking work can run without holding locks.
#[derive(Clone, Debug, Default)]
pub struct Scope {
    pub root: Option<PathBuf>,
    pub allowed_files: HashSet<PathBuf>,
}

impl Scope {
    pub fn root(&self) -> LazyResult<&Path> {
        self.root.as_deref().ok_or(LazyError::NoWorkspace)
    }

    fn check(&self, resolved: PathBuf) -> LazyResult<PathBuf> {
        let in_root = self.root.as_ref().is_some_and(|r| resolved.starts_with(r));
        if in_root || self.allowed_files.contains(&resolved) {
            return Ok(resolved);
        }
        if self.root.is_none() && self.allowed_files.is_empty() {
            return Err(LazyError::NoWorkspace);
        }
        Err(LazyError::PathOutsideWorkspace)
    }

    /// Existing path, following symlinks (read/write/list target the real file).
    pub fn resolve_existing(&self, path: &Path) -> LazyResult<PathBuf> {
        self.check(canonicalize(path)?)
    }

    /// Existing entry *itself* (delete/rename): the final component is not
    /// followed, so deleting a symlink never deletes what it points to.
    pub fn resolve_entry(&self, path: &Path) -> LazyResult<PathBuf> {
        let (parent, name) = split(path)?;
        let resolved = self.check(canonicalize(parent)?.join(name))?;
        if self.root.as_deref() == Some(resolved.as_path()) {
            return Err(LazyError::InvalidInput("Folder workspace tidak boleh diubah atau dihapus.".into()));
        }
        resolved.symlink_metadata().map_err(LazyError::from)?;
        Ok(resolved)
    }

    /// A child that may not exist yet (create entry / save-as inside workspace).
    pub fn resolve_child(&self, parent: &Path, name: &str) -> LazyResult<PathBuf> {
        validate_name(name)?;
        self.check(canonicalize(parent)?.join(name))
    }

    /// Path that may or may not exist yet (write_file).
    pub fn resolve_writable(&self, path: &Path) -> LazyResult<PathBuf> {
        if path.exists() {
            return self.resolve_existing(path);
        }
        let (parent, name) = split(path)?;
        self.resolve_child(parent, name)
    }
}

fn split(path: &Path) -> LazyResult<(&Path, &str)> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| LazyError::InvalidInput("Path tidak memiliki nama file.".into()))?;
    let parent = path.parent().ok_or_else(|| LazyError::InvalidInput("Path tidak memiliki folder induk.".into()))?;
    Ok((parent, name))
}

/// Reject names that could escape their parent or break on Windows.
pub fn validate_name(name: &str) -> LazyResult<()> {
    let bad = name.is_empty()
        || name == "."
        || name == ".."
        || name.trim() != name
        || name.len() > 255
        || name.chars().any(|c| matches!(c, '/' | '\\' | '\0') || c.is_control())
        || (cfg!(windows) && name.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')));
    if bad {
        return Err(LazyError::InvalidInput(format!("Nama \"{name}\" tidak diizinkan.")));
    }
    Ok(())
}

/// Canonicalize a workspace candidate: must be an existing directory and not a
/// filesystem root (walking `/` or `C:\` would freeze search & quick open).
pub fn canonical_root(path: &Path) -> LazyResult<PathBuf> {
    let root = canonicalize(path)?;
    if !root.is_dir() {
        return Err(LazyError::InvalidInput("Workspace harus berupa folder.".into()));
    }
    if root.parent().is_none() {
        return Err(LazyError::InvalidInput("Root sistem file tidak dapat dijadikan workspace.".into()));
    }
    Ok(root)
}

/// `fs::canonicalize`, minus the `\\?\` verbatim prefix Windows adds, so paths
/// stay comparable and usable in PowerShell commands.
pub fn canonicalize(path: &Path) -> LazyResult<PathBuf> {
    if path.as_os_str().is_empty() {
        return Err(LazyError::InvalidInput("Path kosong.".into()));
    }
    let resolved = std::fs::canonicalize(path)?;
    #[cfg(windows)]
    {
        if let Some(s) = resolved.to_str() {
            if let Some(rest) = s.strip_prefix(r"\\?\") {
                if rest.as_bytes().get(1) == Some(&b':') {
                    return Ok(PathBuf::from(rest));
                }
            }
        }
    }
    Ok(resolved)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_ws(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-pg-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/main.py"), "print(1)").unwrap();
        canonicalize(&dir).unwrap()
    }

    fn scope(root: &Path) -> Scope {
        Scope { root: Some(root.to_path_buf()), allowed_files: HashSet::new() }
    }

    #[test]
    fn allows_files_inside_workspace() {
        let ws = temp_ws("inside");
        let s = scope(&ws);
        assert_eq!(s.resolve_existing(&ws.join("src/main.py")).unwrap(), ws.join("src/main.py"));
        assert_eq!(s.resolve_existing(&ws.join("src/../src/main.py")).unwrap(), ws.join("src/main.py"));
        assert_eq!(s.resolve_child(&ws.join("src"), "new.py").unwrap(), ws.join("src/new.py"));
    }

    #[test]
    fn rejects_traversal_outside_workspace() {
        let ws = temp_ws("traversal");
        let s = scope(&ws);
        let err = s.resolve_existing(&ws.join("../../../../../../etc/passwd"));
        assert!(matches!(err, Err(LazyError::PathOutsideWorkspace) | Err(LazyError::NotFound(_))));
        let parent = ws.parent().unwrap();
        assert!(matches!(s.resolve_existing(parent), Err(LazyError::PathOutsideWorkspace)));
        assert!(matches!(s.resolve_child(&ws.join(".."), "evil.py"), Err(LazyError::PathOutsideWorkspace)));
        assert!(matches!(s.resolve_writable(&ws.join("../evil.py")), Err(LazyError::PathOutsideWorkspace)));
    }

    #[test]
    fn rejects_dangerous_names() {
        for bad in ["", ".", "..", "a/b", "a\\b", "nul\0", " lead", "trail ", "line\nbreak"] {
            assert!(validate_name(bad).is_err(), "should reject {bad:?}");
        }
        for ok in ["main.py", "App.java", ".gitignore", "tes app.py", "O'Brien.java"] {
            assert!(validate_name(ok).is_ok(), "should accept {ok:?}");
        }
    }

    #[test]
    fn no_workspace_and_single_files() {
        let ws = temp_ws("single");
        let empty = Scope::default();
        assert!(matches!(empty.resolve_existing(&ws.join("src/main.py")), Err(LazyError::NoWorkspace)));

        let mut single = Scope::default();
        single.allowed_files.insert(ws.join("src/main.py"));
        assert!(single.resolve_existing(&ws.join("src/main.py")).is_ok());
        assert!(matches!(single.resolve_existing(&ws.join("src")), Err(LazyError::PathOutsideWorkspace)));
    }

    #[test]
    fn entry_resolution_protects_root_and_symlinks() {
        let ws = temp_ws("entry");
        let s = scope(&ws);
        assert!(s.resolve_entry(&ws).is_err());
        #[cfg(unix)]
        {
            let outside = temp_ws("entry-outside");
            std::os::unix::fs::symlink(&outside, ws.join("link")).unwrap();
            // The link itself is addressable (delete/rename) ...
            assert_eq!(s.resolve_entry(&ws.join("link")).unwrap(), ws.join("link"));
            // ... but following it out of the workspace is not.
            assert!(matches!(s.resolve_existing(&ws.join("link/src/main.py")), Err(LazyError::PathOutsideWorkspace)));
        }
    }

    #[test]
    fn root_must_be_real_directory() {
        let ws = temp_ws("root");
        assert!(canonical_root(&ws).is_ok());
        assert!(canonical_root(&ws.join("src/main.py")).is_err());
        assert!(canonical_root(Path::new("/")).is_err());
    }
}
