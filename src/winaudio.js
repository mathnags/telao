// Main process only: find the process behind a captured window, so we can capture just its audio
// (Chromium's "applicationLoopback:<pid>" = Windows process loopback for that process tree).
const path = require('node:path');
const { execFile } = require('node:child_process');

// Absolute path: Windows searches the current folder (often Downloads, next to the .exe) before PATH.
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// desktopCapturer window ids look like "window:<HWND>:<n>".
function windowHandleFrom(sourceId) {
  const m = /^window:(\d{1,20}):\d+$/.exec(String(sourceId));
  return m ? m[1] : null;
}

const PS = `
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);'
$p = [uint32]0; [void][W.U]::GetWindowThreadProcessId([System.IntPtr][long]$args[0], [ref]$p); $p`;

// shortcut: spawns PowerShell (~1 s, once per broadcast start); upgrade to an FFI call if it ever feels slow.
function pidForWindow(sourceId) {
  const hwnd = windowHandleFrom(sourceId); // digits only: safe to pass as an argument
  if (!hwnd) return Promise.reject(new Error('not a window source'));
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', `& {${PS}} ${hwnd}`],
      { windowsHide: true, timeout: 10000 },
      (err, stdout) => {
        const pid = Number.parseInt(String(stdout).trim(), 10);
        if (err || !Number.isInteger(pid) || pid <= 0) reject(new Error('could not find the window process'));
        else resolve(pid);
      },
    );
  });
}

module.exports = { windowHandleFrom, pidForWindow };
