use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
};

use tauri::{AppHandle, Emitter, Manager, State};

struct RunningSidecar {
    child: Child,
    stdin: Arc<Mutex<ChildStdin>>,
}

#[derive(Default)]
struct SidecarState {
    process: Mutex<Option<RunningSidecar>>,
}

fn app_root(app: &AppHandle) -> PathBuf {
    if cfg!(debug_assertions) {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."))
    } else {
        app.path()
            .resource_dir()
            .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
    }
}

fn emit_lines(app: AppHandle, event_name: &'static str, reader: impl std::io::Read + Send + 'static) {
    thread::spawn(move || {
        let reader = BufReader::new(reader);

        for line in reader.lines().map_while(Result::ok) {
            let _ = app.emit(event_name, line);
        }
    });
}

fn spawn_sidecar(app: &AppHandle) -> Result<RunningSidecar, String> {
    let root = app_root(app);
    let mut child = Command::new("bun")
        .arg("run")
        .arg("sidecar")
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Failed to start sidecar with bun: {error}"))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to capture sidecar stdin.".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture sidecar stdout.".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Failed to capture sidecar stderr.".to_string())?;

    emit_lines(app.clone(), "sidecar://message", stdout);
    emit_lines(app.clone(), "sidecar://stderr", stderr);

    Ok(RunningSidecar {
        child,
        stdin: Arc::new(Mutex::new(stdin)),
    })
}

fn ensure_sidecar(app: &AppHandle, state: &SidecarState) -> Result<(), String> {
    let mut guard = state
        .process
        .lock()
        .map_err(|_| "Failed to lock sidecar state.".to_string())?;

    let needs_restart = match guard.as_mut() {
        Some(process) => match process.child.try_wait() {
            Ok(Some(_)) => true,
            Ok(None) => false,
            Err(_) => true,
        },
        None => true,
    };

    if needs_restart {
        if let Some(mut process) = guard.take() {
            let _ = process.child.kill();
        }

        *guard = Some(spawn_sidecar(app)?);
    }

    Ok(())
}

#[tauri::command]
fn start_sidecar(app: AppHandle, state: State<'_, SidecarState>) -> Result<(), String> {
    ensure_sidecar(&app, state.inner())
}

#[tauri::command]
fn send_to_sidecar(
    app: AppHandle,
    state: State<'_, SidecarState>,
    message: String,
) -> Result<(), String> {
    ensure_sidecar(&app, state.inner())?;

    let guard = state
        .process
        .lock()
        .map_err(|_| "Failed to lock sidecar state.".to_string())?;
    let process = guard
        .as_ref()
        .ok_or_else(|| "Sidecar process is unavailable.".to_string())?;
    let mut stdin = process
        .stdin
        .lock()
        .map_err(|_| "Failed to lock sidecar stdin.".to_string())?;

    stdin
        .write_all(message.as_bytes())
        .and_then(|_| stdin.write_all(b"\n"))
        .and_then(|_| stdin.flush())
        .map_err(|error| format!("Failed to write to sidecar: {error}"))
}

#[tauri::command]
fn pick_folder() -> Option<String> {
    rfd::FileDialog::new()
        .pick_folder()
        .map(|path| path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SidecarState::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![start_sidecar, send_to_sidecar, pick_folder])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
