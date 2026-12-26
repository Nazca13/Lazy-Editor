//! Unified error type. Every command returns `Result<T, LazyError>`, which
//! serializes to the `ApiError { code, message, detail }` contract in API.md.

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

pub type LazyResult<T> = Result<T, LazyError>;

#[derive(Debug, thiserror::Error)]
pub enum LazyError {
    #[error("Belum ada folder workspace yang aktif.")]
    NoWorkspace,
    #[error("Akses ditolak: path berada di luar workspace aktif.")]
    PathOutsideWorkspace,
    #[error("Tidak ditemukan: {0}")]
    NotFound(String),
    #[error("Sudah ada: {0}")]
    AlreadyExists(String),
    #[error("File terdeteksi sebagai biner dan tidak dapat diedit sebagai teks.")]
    BinaryFile,
    #[error("Ukuran file melewati batas edit teks aman (15 MB).")]
    FileTooLarge,
    #[error("Kesalahan sistem file: {0}")]
    Io(String),
    #[error("Gagal terhubung atau mengunduh: {0}")]
    Network(String),
    #[error("Checksum SHA-256 arsip tidak cocok dengan manifest.")]
    ChecksumMismatch,
    #[error("Gagal mengekstrak arsip: {0}")]
    Extract(String),
    #[error("Unduhan dibatalkan.")]
    DownloadCancelled,
    #[error("Runtime {0} belum terpasang.")]
    RuntimeNotInstalled(String),
    #[error("Kesalahan terminal: {0}")]
    Pty(String),
    #[error("Bahasa belum didukung oleh runner: {0}")]
    UnsupportedLanguage(String),
    #[error("Input tidak valid: {0}")]
    InvalidInput(String),
}

impl LazyError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::NoWorkspace => "NO_WORKSPACE",
            Self::PathOutsideWorkspace => "PATH_OUTSIDE_WORKSPACE",
            Self::NotFound(_) => "NOT_FOUND",
            Self::AlreadyExists(_) => "ALREADY_EXISTS",
            Self::BinaryFile => "BINARY_FILE",
            Self::FileTooLarge => "FILE_TOO_LARGE",
            Self::Io(_) => "IO_ERROR",
            Self::Network(_) => "NETWORK_ERROR",
            Self::ChecksumMismatch => "CHECKSUM_MISMATCH",
            Self::Extract(_) => "EXTRACT_ERROR",
            Self::DownloadCancelled => "DOWNLOAD_CANCELLED",
            Self::RuntimeNotInstalled(_) => "RUNTIME_NOT_INSTALLED",
            Self::Pty(_) => "PTY_ERROR",
            Self::UnsupportedLanguage(_) => "UNSUPPORTED_LANGUAGE",
            Self::InvalidInput(_) => "INVALID_INPUT",
        }
    }

    /// Machine-readable extra info; the frontend keys off `detail` for
    /// RUNTIME_NOT_INSTALLED to know which runtime to offer.
    fn detail(&self) -> Option<&str> {
        match self {
            Self::RuntimeNotInstalled(id) | Self::UnsupportedLanguage(id) => Some(id),
            _ => None,
        }
    }
}

impl From<std::io::Error> for LazyError {
    fn from(err: std::io::Error) -> Self {
        match err.kind() {
            std::io::ErrorKind::NotFound => Self::NotFound(err.to_string()),
            std::io::ErrorKind::AlreadyExists => Self::AlreadyExists(err.to_string()),
            _ => Self::Io(err.to_string()),
        }
    }
}

impl From<tauri::Error> for LazyError {
    fn from(err: tauri::Error) -> Self {
        Self::Io(err.to_string())
    }
}

impl Serialize for LazyError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("ApiError", 3)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.serialize_field("detail", &self.detail())?;
        s.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_to_api_error_shape() {
        let json = serde_json::to_value(LazyError::RuntimeNotInstalled("python".into())).unwrap();
        assert_eq!(json["code"], "RUNTIME_NOT_INSTALLED");
        assert_eq!(json["detail"], "python");
        assert!(json["message"].as_str().unwrap().contains("python"));

        let json = serde_json::to_value(LazyError::PathOutsideWorkspace).unwrap();
        assert_eq!(json["code"], "PATH_OUTSIDE_WORKSPACE");
        assert!(json["detail"].is_null());
    }

    #[test]
    fn io_kinds_map_to_contract_codes() {
        let nf: LazyError = std::io::Error::from(std::io::ErrorKind::NotFound).into();
        assert_eq!(nf.code(), "NOT_FOUND");
        let other: LazyError = std::io::Error::other("disk").into();
        assert_eq!(other.code(), "IO_ERROR");
    }
}
