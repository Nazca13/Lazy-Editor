// Single gateway to the Rust backend. Names/payloads mirror Docs/API.md exactly.
import { invoke, Channel } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** Error thrown by every ipc.* call: `{ code, message, detail }` from ApiError. */
export class IpcError extends Error {
  /** @param {{code?: string, message?: string, detail?: any}} payload */
  constructor(payload) {
    super(payload?.message || 'Terjadi kesalahan tak terduga.');
    this.code = payload?.code || 'UNKNOWN';
    this.detail = payload?.detail ?? null;
  }
}

async function call(cmd, args) {
  try {
    return await invoke(cmd, args);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err) throw new IpcError(err);
    throw new IpcError({ code: 'IPC_ERROR', message: String(err) });
  }
}

/**
 * @typedef {{name: string, path: string, isDir: boolean, size: number, modifiedMs: number}} FileEntry
 * @typedef {{sessionId: string, data: string, eof: boolean, exitCode: number | null}} PtyOutput
 */

export const ipc = {
  // ---- fs_ops.rs ----
  /** @returns {Promise<{rootPath: string, name: string, entries: FileEntry[]}>} */
  setWorkspace: (rootPath) => call('set_workspace', { rootPath }),
  /** @returns {Promise<FileEntry[]>} */
  listDir: (dirPath) => call('list_dir', { dirPath }),
  /** @returns {Promise<{truncated: boolean, files: {relPath: string, absPath: string}[]}>} */
  listAllFiles: (maxEntries = 5000) => call('list_all_files', { maxEntries }),
  /** @returns {Promise<{path: string, content: string, size: number, lineEnding: 'lf'|'crlf', warning: string|null}>} */
  readFile: (path) => call('read_file', { path }),
  /** @returns {Promise<{path: string, bytesWritten: number, modifiedMs: number}>} */
  writeFile: (path, content) => call('write_file', { path, content }),
  /** @returns {Promise<FileEntry>} */
  createEntry: (parentDir, name, isDir) => call('create_entry', { parentDir, name, isDir }),
  /** @returns {Promise<FileEntry>} */
  renameEntry: (oldPath, newName) => call('rename_entry', { oldPath, newName }),
  /** @returns {Promise<{deleted: boolean, path: string}>} */
  deleteEntry: (path) => call('delete_entry', { path }),
  /** Allow a file picked via OS dialog outside the workspace. @returns {Promise<{path: string}>} */
  registerSingleFile: (path) => call('register_single_file', { path }),
  sampleWorkspace: () => call('sample_workspace'),
  projectsList: () => call('projects_list'),
  projectCreate: (name) => call('project_create', { name }),
  storageStatus: () => call('storage_status'),
  storageRequest: () => call('storage_request'),
  closeWorkspace: () => call('close_workspace'),
  openNewWindow: (folder = null) => call('open_new_window', { folder }),
  startupFolder: () => call('startup_folder'),
  menuSetAutoSave: (checked) => call('menu_set_auto_save', { checked }),
  appCheckUpdate: () => call('app_check_update'),

  // ---- web_runtime.rs (Android in-app runs) ----
  webrunStdin: (runId, line) => call('webrun_stdin', { runId, line }),
  webrunEnd: (runId) => call('webrun_end', { runId }),

  // ---- android_java.rs (Java on Android: ECJ + D8 under dalvikvm) ----
  javaRun: (path, onMessage) => {
    const onEvent = new Channel();
    onEvent.onmessage = onMessage;
    return call('java_run', { path, onEvent });
  },
  javaStdin: (runId, line) => call('java_stdin', { runId, line }),
  javaStop: (runId) => call('java_stop', { runId }),

  // ---- search.rs ----
  searchInWorkspace: (query, caseSensitive, useRegex, maxResults = 200) =>
    call('search_in_workspace', { query, caseSensitive, useRegex, maxResults }),

  // ---- pty.rs ----
  /** @param {(msg: PtyOutput) => void} onMessage */
  ptySpawn: (sessionId, cwd, cols, rows, onMessage) => {
    const onOutput = new Channel();
    onOutput.onmessage = onMessage;
    return call('pty_spawn', { sessionId, cwd, cols, rows, onOutput });
  },
  ptyWrite: (sessionId, data) => call('pty_write', { sessionId, data }),
  ptyResize: (sessionId, cols, rows) => call('pty_resize', { sessionId, cols, rows }),
  ptyKill: (sessionId) => call('pty_kill', { sessionId }),

  // ---- runtime_mgr.rs ----
  runtimeGetCatalog: (refreshRemote = false) => call('runtime_get_catalog', { refreshRemote }),
  runtimeInstall: (runtimeId, variant = null) => call('runtime_install', { runtimeId, variant }),
  runtimeCancelInstall: (runtimeId) => call('runtime_cancel_install', { runtimeId }),
  runtimeUninstall: (runtimeId) => call('runtime_uninstall', { runtimeId }),
  /** @param {(p: any) => void} handler @returns {Promise<() => void>} */
  onRuntimeProgress: (handler) => listen('runtime://progress', (e) => handler(e.payload)),

  // ---- app_update.rs ----
  appInstallUpdate: (url) => call('app_install_update', { url }),
  /** Desktop: download, verify and install the signed update, then restart. Resolves false when up to date. */
  appApplyUpdate: () => call('app_apply_update'),
  /** @param {(p: {downloaded: number, total: number}) => void} handler @returns {Promise<() => void>} */
  onUpdateProgress: (handler) => listen('lazy://update-progress', (e) => handler(e.payload)),

  // ---- runner.rs ----
  /** @returns {Promise<{language: string, runtimeId: string, command: string, displayLabel: string}>} */
  runtimeVersions: () => call('runtime_versions'),
  runnerBuildCommand: (filePath, sessionId, task = null) => call('runner_build_command', { filePath, sessionId, task }),
  runnerDetectProject: () => call('runner_detect_project'),

  // ---- settings.rs ----
  settingsGet: () => call('settings_get'),
  settingsUpdate: (settings) => call('settings_update', { settings }),
  sessionGet: () => call('session_get'),
  sessionSave: (session) => call('session_save', { session }),
};
