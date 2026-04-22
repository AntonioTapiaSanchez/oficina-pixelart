use tauri::Manager;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::CommandChild;
use std::process::Command;

/// Get environment variables from the user's login shell.
/// macOS apps launched from Finder/Dock don't inherit shell env vars,
/// so we explicitly read them from the login shell.
fn get_shell_env(var: &str) -> Option<String> {
  let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
  let output = Command::new(&shell)
    .args(&["-l", "-c", &format!("echo ${}", var)])
    .output();
  match output {
    Ok(o) => {
      let val = String::from_utf8_lossy(&o.stdout).trim().to_string();
      if val.is_empty() { None } else { Some(val) }
    },
    Err(_) => std::env::var(var).ok(),
  }
}

fn get_shell_path() -> String {
  get_shell_env("PATH").unwrap_or_default()
}

/// Wait for the server to be ready (up to 15 seconds)
fn wait_for_server(port: u16) {
  for _ in 0..150 {
    if std::net::TcpStream::connect(format!("127.0.0.1:{}", port)).is_ok() {
      return;
    }
    std::thread::sleep(std::time::Duration::from_millis(100));
  }
  eprintln!("[tauri] Warning: server did not start within 15 seconds");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // In production, launch the Node.js server as a sidecar
      if !cfg!(debug_assertions) {
        let resource_path = app
          .path()
          .resource_dir()
          .expect("failed to resolve resource dir");
        let server_script = resource_path.join("binaries").join("server.mjs");

        let user_path = get_shell_path();

        let mut cmd = app.shell()
          .sidecar("node")
          .expect("failed to create sidecar")
          .env("PATH", &user_path)
          .env("TAURI_SIDECAR", "1");

        // Forward important env vars from the user's login shell
        for var in &["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "GITHUB_CLIENT_ID", "POSTMAN_API_KEY", "ASANA_ACCESS_TOKEN", "HOME", "USER", "SHELL", "LANG", "TERM"] {
          if let Some(val) = get_shell_env(var) {
            cmd = cmd.env(var, &val);
          }
        }

        // Fallback: get GITHUB_TOKEN from `gh auth token` if not set as env var
        if get_shell_env("GITHUB_TOKEN").is_none() {
          let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
          if let Ok(output) = Command::new(&shell)
            .args(&["-l", "-c", "gh auth token 2>/dev/null"])
            .output()
          {
            let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !token.is_empty() {
              cmd = cmd.env("GITHUB_TOKEN", &token);
            }
          }
        }

        let (_rx, child) = cmd
          .args(&[server_script.to_str().unwrap()])
          .spawn()
          .expect("failed to spawn node sidecar");

        app.manage(ServerProcess(std::sync::Mutex::new(Some(child))));

        // Wait for Express server to be ready before showing window
        wait_for_server(4800);
      }

      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        if let Some(state) = app.try_state::<ServerProcess>() {
          if let Ok(mut guard) = state.0.lock() {
            if let Some(child) = guard.take() {
              let _ = child.kill();
            }
          }
        }
      }
    });
}

struct ServerProcess(std::sync::Mutex<Option<CommandChild>>);
