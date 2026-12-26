// One-click Run / Stop. The command is built (and quoted) by runner.rs and typed
// into the PTY so programs stay fully interactive.
import { ipc } from './ipc.js';
import * as store from './store.js';
import * as tabs from './tabs.js';
import * as editor from './editor.js';
import * as terminal from './terminal.js';
import { choose } from './dialog.js';
import { installRuntime, openRuntimeManager, runtimeInfo, formatBytes } from './runtime-ui.js';
import { showError, showToast } from './toast.js';
import { ICONS } from '../assets/icons.js';
import { IS_ANDROID } from './mobile.js';
import { parseRunOutput } from './run-problems.js';
import * as problems from './problems.js';
import * as output from './output.js';
import { openAppMenu } from './menu.js';

/** @type {{kind: string|null, tasks: {id: string, label: string}[], defaultTask: string|null}} */
let project = { kind: null, tasks: [], defaultTask: null };
const CHOICE_KEY = 'lazy.runChoice';

/** Remembered Run choice for this workspace: null = automatic, 'file', or a task id. */
function getChoice() {
  const root = store.get('workspace')?.rootPath;
  if (!root) return null;
  try {
    return JSON.parse(localStorage.getItem(CHOICE_KEY) ?? '{}')[root] ?? null;
  } catch {
    return null; // storage unavailable: behave as automatic
  }
}

function setChoice(choice) {
  const root = store.get('workspace')?.rootPath;
  if (!root) return;
  try {
    const all = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? '{}');
    if (choice) all[root] = choice;
    else delete all[root];
    localStorage.setItem(CHOICE_KEY, JSON.stringify(all));
  } catch (err) {
    console.error('[run] could not remember choice', err); // choice still applies this session
  }
  updateRunTitle();
}

/** The task the Run button will use (null = active file). */
function effectiveTask() {
  const choice = getChoice();
  if (choice === 'file') return null;
  if (choice && project.tasks.some((t) => t.id === choice)) return choice;
  return project.defaultTask;
}

function updateRunTitle() {
  if (!btn || store.get('running')) return;
  const task = project.tasks.find((t) => t.id === effectiveTask());
  btn.title = task ? `Run: ${task.label} (F5)` : 'Run file aktif (F5 / Ctrl/Cmd+Enter)';
}

export async function refreshProject() {
  if (!store.get('workspace')) {
    project = { kind: null, tasks: [], defaultTask: null };
  } else {
    try {
      project = await ipc.runnerDetectProject();
    } catch (err) {
      console.error('[run] project detection failed', err); // Run falls back to the active file
      project = { kind: null, tasks: [], defaultTask: null };
    }
  }
  updateRunTitle();
}

/** ▾ next to Run: automatic, active file, or any detected task. */
function showRunMenu() {
  const choice = getChoice();
  const auto = project.tasks.find((t) => t.id === project.defaultTask);
  const items = [
    { id: 'auto', label: `Otomatis (${auto ? auto.label : 'file aktif'})`, checked: !choice },
    { id: 'file', label: 'Jalankan file aktif', checked: choice === 'file' },
  ];
  if (project.tasks.length) items.push('sep');
  for (const t of project.tasks) items.push({ id: t.id, label: t.label, checked: choice === t.id });
  openAppMenu(document.getElementById('run-menu-btn'), items, (id) => {
    setChoice(id === 'auto' ? null : id);
    if (!store.get('running')) run();
  });
}

export const openRunMenu = showRunMenu;

const CAPTURE_LIMIT = 256 * 1024;
/** Output captured while a program runs, parsed into Problems when it ends. */
let captured = '';
let stopCapture = null;
let runLabel = '';

function startCapture() {
  captured = '';
  stopCapture?.();
  stopCapture = terminal.onOutput((data) => {
    if (captured.length < CAPTURE_LIMIT) captured += data;
  });
}

function finishCapture(exitCode) {
  stopCapture?.();
  stopCapture = null;
  const found = parseRunOutput(captured);
  captured = '';
  problems.setRunProblems(found);
  const code = exitCode == null ? '' : ` (exit ${exitCode})`;
  if (exitCode === 0 || (exitCode == null && !found.length)) output.log('Run', `Selesai: ${runLabel}${code}`, 'ok');
  else output.log('Run', `Gagal: ${runLabel}${code}${found.length ? ` · ${found.length} masalah, lihat Problems` : ''}`, 'err');
  if (found.length) {
    showToast(`${found.length} masalah ditemukan. Buka tab Problems (Ctrl/Cmd+Shift+M).`, { type: 'warn' });
  }
}

let btn;
let busy = false;

function setRunning(running, label = '') {
  store.set('running', running);
  btn.classList.toggle('is-running', running);
  btn.querySelector('.btn__icon').innerHTML = running ? ICONS.stop : ICONS.play;
  btn.querySelector('.btn__label').textContent = running ? 'Stop' : 'Run';
  btn.title = 'Stop (Shift+F5)';
  if (!running) updateRunTitle();
  document.getElementById('status-runtime').textContent = running ? `▶ ${label}` : '';
}

/** Where beginners can get each language if the portable runtime is unavailable. */
const SYSTEM_HINT = {
  python: 'python.org/downloads',
  java: 'adoptium.net (JDK 21)',
  node: 'nodejs.org (versi LTS)',
  rust: 'rustup.rs',
  go: 'go.dev/dl',
};
const NAMES = { python: 'Python', java: 'Java', node: 'Node.js', rust: 'Rust', go: 'Go' };

/** @returns {Promise<boolean>} true when the runtime is installed and the run may continue */
async function offerInstall(runtimeId) {
  const info = runtimeInfo(runtimeId);
  const name = info?.name ?? NAMES[runtimeId] ?? runtimeId;
  const hint = SYSTEM_HINT[runtimeId];
  const systemNote = hint ? ` Kamu juga bisa memasangnya dari ${hint}; LazyEditor otomatis memakainya.` : '';
  if (IS_ANDROID) {
    await choose({
      title: `Run ${name} belum tersedia di Android`,
      message: `Versi Android ini sudah bisa menulis, menyimpan, dan mencari kode, plus terminal shell Android. Menjalankan ${name} langsung di HP sedang disiapkan (lihat Roadmap). File kamu tetap tersimpan di folder Projects.`,
      buttons: [{ label: 'Mengerti', value: 'ok', primary: true }],
    });
    return false;
  }
  if (!info?.available) {
    await choose({
      title: `${name} belum terpasang`,
      message: `${name} tidak ditemukan di komputer ini.${systemNote} Setelah terpasang, tutup lalu buka lagi LazyEditor dan tekan Run.`,
      buttons: [{ label: 'Mengerti', value: 'ok', primary: true }],
    });
    return false;
  }
  const size = info.archiveSizeBytes ? ` (~${formatBytes(info.archiveSizeBytes)})` : '';
  const choice = await choose({
    title: `${name} belum aktif`,
    message: `${name} belum terpasang. Pasang versi portable${size} sekarang lalu langsung jalankan?${systemNote}`,
    buttons: [
      { label: 'Batal', value: 'cancel' },
      { label: 'Runtime Manager', value: 'manager' },
      { label: 'Pasang & Jalankan', value: 'install', primary: true },
    ],
  });
  if (choice === 'manager') openRuntimeManager();
  if (choice !== 'install') return false;
  const manager = openRuntimeManager();
  try {
    await installRuntime(runtimeId);
    manager.close();
    return true;
  } catch {
    return false; // failure/cancel already reported by the Runtime Manager
  }
}

export async function run() {
  if (busy) return;
  if (store.get('running')) {
    showToast('Program masih berjalan — tekan Stop dulu.', { type: 'warn' });
    return;
  }
  let path = tabs.getActivePath();
  const task = effectiveTask();
  if (!path && !task) {
    showToast('Buka file .py, .java, atau .js, atau folder proyek (misalnya berisi package.json), lalu tekan Run.', { type: 'warn' });
    return;
  }
  busy = true;
  try {
    const autoSave = store.get('settings').autoSaveOnRun;
    if (task) {
      // A project run uses every file: save them all first.
      if (autoSave && tabs.getDirtyCount() && !(await tabs.saveAll())) return;
    } else if (path.startsWith('untitled:') || (autoSave && editor.isDirty(path))) {
      if (!(await tabs.saveTab(path))) return;
      path = tabs.getActivePath();
    }
    const sessionId = await terminal.ensureSession();
    if (!sessionId) return;
    const filePath = path && !path.startsWith('untitled:') ? path : null;
    const taskArg = task ?? 'file';
    let cmd;
    try {
      cmd = await ipc.runnerBuildCommand(filePath, sessionId, taskArg);
    } catch (err) {
      if (err.code !== 'RUNTIME_NOT_INSTALLED') throw err;
      if (!(await offerInstall(err.detail))) return;
      cmd = await ipc.runnerBuildCommand(filePath, sessionId, taskArg);
    }
    if (store.get('settings').clearTerminalOnRun) terminal.clearTerminal();
    runLabel = cmd.displayLabel;
    problems.clearRunProblems();
    output.log('Run', `Menjalankan ${cmd.displayLabel}`);
    startCapture();
    setRunning(true, cmd.displayLabel);
    await ipc.ptyWrite(sessionId, cmd.command);
  } catch (err) {
    setRunning(false);
    showError(err);
  } finally {
    busy = false;
  }
}

export function stop() {
  terminal.interrupt();
  // The shell aborts the rest of the line on ^C, so no "finished" marker will come.
  if (store.get('running')) {
    stopCapture?.();
    stopCapture = null;
    output.log('Run', `Dihentikan: ${runLabel}`);
  }
  setRunning(false);
}

export function initRunner() {
  btn = document.getElementById('run-btn');
  document.getElementById('run-menu-btn').addEventListener('click', showRunMenu);
  store.subscribe('workspace', refreshProject);
  // package.json / Cargo.toml may be created or renamed from the explorer.
  document.addEventListener('lazy:tree:refreshed', refreshProject);
  btn.addEventListener('click', () => (store.get('running') ? stop() : run()));
  terminal.onRunFinished((exitCode) => {
    if (!store.get('running')) return;
    finishCapture(exitCode);
    setRunning(false);
  });
}
