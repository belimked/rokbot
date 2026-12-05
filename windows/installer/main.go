//go:build windows

// Per-user installer for the patched Windows client. The patcher appends a zip of the
// application directory and a footer to this stub; the same executable, without the
// payload, is installed as the uninstaller. Only the Go standard library is used.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	appName     = "RokBot"
	exeName     = "Grok Bot.exe"
	uninstaller = "Uninstall RokBot.exe"
	registryKey = `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\RokBotLocal`
	// Windows only shows toasts for an app whose Start menu shortcut carries this AppUserModelID;
	// it matches app.setAppUserModelId(APP_USER_MODEL_ID) in the client.
	appUserModelID = "dev.rokbot.local"
	footerMagic    = "ROKBOT-SETUP-V1\x00"
	footerLength   = 8 + 8 + 16
)

// payloadPrefixes lists every top folder the payload archive may carry: the current
// product name first, then the pre-rename name, so a build of either revision installs.
var payloadPrefixes = []string{appName, "RokBot Local"}

// payloadPrefix returns the folder prefix (with its trailing slash) that firstName
// sits under, trying the current name before the pre-rename one.
func payloadPrefix(firstName string) (string, bool) {
	for _, candidate := range payloadPrefixes {
		if strings.HasPrefix(firstName, candidate+"/") {
			return candidate + "/", true
		}
	}
	return "", false
}

var (
	footerMagicBytes = []byte(footerMagic)
	errInUse         = errors.New("RokBot is running. Quit it first.")
	user32           = syscall.NewLazyDLL("user32.dll")
	kernel32         = syscall.NewLazyDLL("kernel32.dll")
	messageBox       = user32.NewProc("MessageBoxW")
	createWindow     = user32.NewProc("CreateWindowExW")
	destroyWindow    = user32.NewProc("DestroyWindow")
	translateMessage = user32.NewProc("TranslateMessage")
	dispatchMessageW = user32.NewProc("DispatchMessageW")
	setWindowText    = user32.NewProc("SetWindowTextW")
	systemMetrics    = user32.NewProc("GetSystemMetrics")
	uiLanguage       = kernel32.NewProc("GetUserDefaultUILanguage")
	regGetValue      = syscall.NewLazyDLL("advapi32.dll").NewProc("RegGetValueW")
	silent           bool
	chinese          bool
)

func text(zh, en string) string {
	if chinese {
		return zh
	}
	return en
}

const (
	mbOK          = 0x0
	mbYesNo       = 0x4
	mbIconInfo    = 0x40
	mbIconWarning = 0x30
	mbIconError   = 0x10
	mbDefButton2  = 0x100
	idYes         = 6
)

func ask(message string, flags uintptr) bool {
	if silent {
		return flags&mbDefButton2 == 0
	}
	title, _ := syscall.UTF16PtrFromString(appName)
	body, _ := syscall.UTF16PtrFromString(message)
	result, _, _ := messageBox.Call(0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), flags|mbYesNo)
	return result == idYes
}

func tell(message string, flags uintptr) {
	logf("message: %s", message)
	if silent {
		fmt.Fprintln(os.Stderr, message)
		return
	}
	title, _ := syscall.UTF16PtrFromString(appName)
	body, _ := syscall.UTF16PtrFromString(message)
	messageBox.Call(0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), flags)
}

// showProgress keeps a responsive status window on a dedicated UI thread while files are written.
func showProgress(message string) *asyncProgress {
	return showAsyncProgress(message)
}

type payload struct {
	file   *os.File
	offset int64
	size   int64
}

func readPayload(path string) (*payload, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil || info.Size() < footerLength {
		file.Close()
		return nil, errors.New("installer payload missing")
	}
	footer := make([]byte, footerLength)
	if _, err := file.ReadAt(footer, info.Size()-footerLength); err != nil || !bytes.Equal(footer[16:], footerMagicBytes) {
		file.Close()
		return nil, errors.New("installer payload missing")
	}
	offset, size := int64(binary.LittleEndian.Uint64(footer)), int64(binary.LittleEndian.Uint64(footer[8:]))
	if offset <= 0 || size <= 0 || offset != info.Size()-footerLength-size {
		file.Close()
		return nil, errors.New("installer payload is damaged")
	}
	return &payload{file: file, offset: offset, size: size}, nil
}

func defaultDirectory() string {
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", appName)
}

func startMenuShortcut() string {
	return filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs`, appName+".lnk")
}

// Check delete access without ever renaming a user's directory as a probe.
func inUse(directory string) bool {
	for _, name := range []string{exeName, uninstaller} {
		h, err := syscall.CreateFile(winPath(filepath.Join(directory, name)), deleteAccess,
			syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE|syscall.FILE_SHARE_DELETE, nil,
			syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if err == nil {
			syscall.CloseHandle(h)
		} else if !errors.Is(err, os.ErrNotExist) {
			return true
		}
	}
	return false
}

// closeRunningProcesses terminates RokBot executables inside directory so upgrades can overwrite files cleanly.
func closeRunningProcesses(directory string) {
	for _, process := range runningIn(directory) {
		logf("terminating pid %d %s: %v", process.pid, process.path, terminateProcess(process.pid))
	}
	if !busy(directory) {
		return
	}
	logf("still in use after native termination; trying PowerShell")
	dir := strings.TrimRight(filepath.Clean(directory), `\`) + `\`
	script := `$ErrorActionPreference = 'SilentlyContinue'
$dir = $env:RB_INSTALL_DIR
Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`
	command := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	command.Env = append(os.Environ(), "RB_INSTALL_DIR="+dir)
	_ = command.Run()
}

// waitUntilClosed automatically stops a running client in directory, falling back to a prompt if locked.
// busy reports a running process from directory, or a probed file that cannot be deleted.
func busy(directory string) bool {
	if processes := runningIn(directory); len(processes) > 0 {
		for _, process := range processes {
			logf("running from installation: pid %d %s", process.pid, process.path)
		}
		return true
	}
	return inUse(directory)
}

func waitUntilClosed(directory string) (bool, error) {
	// A relaunched uninstaller or in-app updater may still be exiting from the same folder.
	for attempt := 0; attempt < 4 && busy(directory); attempt++ {
		time.Sleep(350 * time.Millisecond)
	}
	if busy(directory) {
		logf("installation in use; closing running processes")
		closeRunningProcesses(directory)
		for attempt := 0; attempt < 24 && busy(directory); attempt++ {
			time.Sleep(250 * time.Millisecond)
		}
	}
	for busy(directory) {
		closeRunningProcesses(directory)
		for attempt := 0; attempt < 8 && busy(directory); attempt++ {
			time.Sleep(250 * time.Millisecond)
		}
		if !busy(directory) {
			break
		}
		if silent {
			logf("installation still in use; giving up")
			return false, errInUse
		}
		if !ask(text("无法自动关闭运行中的 RokBot。请在通知区域图标菜单中选择“退出”，然后点“是”继续。",
			"Could not automatically close the running RokBot. Choose Quit from its notification-area icon, then select Yes to continue."), mbIconWarning) {
			return false, nil
		}
	}
	return true, nil
}

func extract(data *payload, target string, report func(done, total int)) (uint64, error) {
	reader, err := zip.NewReader(io.NewSectionReader(data.file, data.offset, data.size), data.size)
	if err != nil {
		return 0, err
	}
	var written uint64
	// The payload is also the portable archive: everything sits under one top folder.
	// The folder was renamed with the product, so accept either name rather than
	// rejecting a payload built by the other revision.
	if len(reader.File) == 0 {
		return 0, errors.New("unexpected payload layout")
	}
	prefix, ok := payloadPrefix(reader.File[0].Name)
	if !ok {
		return 0, errors.New("unexpected payload layout")
	}
	for index, entry := range reader.File {
		if !strings.HasPrefix(entry.Name, prefix) {
			return 0, fmt.Errorf("unexpected payload path %q", entry.Name)
		}
		rel := strings.TrimPrefix(entry.Name, prefix)
		if rel == "" {
			continue
		}
		name := strings.TrimSuffix(rel, "/")
		if !localName(name) || strings.EqualFold(name, receiptName) || strings.EqualFold(name, uninstaller) ||
			(!entry.Mode().IsRegular() && !entry.Mode().IsDir()) {
			return 0, fmt.Errorf("unsafe payload path %q", entry.Name)
		}
		destination := filepath.Join(target, filepath.FromSlash(name))
		if strings.HasSuffix(entry.Name, "/") {
			if err := os.MkdirAll(destination, 0o755); err != nil {
				return 0, err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
			return 0, err
		}
		source, err := entry.Open()
		if err != nil {
			return 0, err
		}
		output, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err != nil {
			source.Close()
			return 0, err
		}
		count, copyErr := io.Copy(output, source)
		copyErr = errors.Join(copyErr, source.Close(), output.Close())
		if copyErr != nil {
			return 0, copyErr
		}
		written += uint64(count)
		report(index+1, len(reader.File))
	}
	return written, nil
}

func run(name string, args ...string) error {
	command := exec.Command(name, args...)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	output, err := command.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s: %v: %s", name, err, bytes.TrimSpace(output))
	}
	return nil
}

func registry(directory string, version string, size uint64) error {
	self := filepath.Join(directory, uninstaller)
	values := [][3]string{
		{"DisplayName", "REG_SZ", appName},
		{"DisplayVersion", "REG_SZ", version},
		{"Publisher", "REG_SZ", "RokBot"},
		{"InstallLocation", "REG_SZ", directory},
		{"DisplayIcon", "REG_SZ", filepath.Join(directory, exeName) + ",0"},
		{"UninstallString", "REG_SZ", `"` + self + `" --uninstall`},
		{"QuietUninstallString", "REG_SZ", `"` + self + `" --uninstall /S`},
		{"NoModify", "REG_DWORD", "1"},
		{"NoRepair", "REG_DWORD", "1"},
		{"EstimatedSize", "REG_DWORD", fmt.Sprint(size / 1024)},
	}
	for _, value := range values {
		if err := run("reg.exe", "add", registryKey, "/v", value[0], "/t", value[1], "/d", value[2], "/f"); err != nil {
			return err
		}
	}
	return nil
}

// Shortcuts are written by the shell's own COM object; paths travel in the environment.
// The Start menu link must carry the AppUserModelID or Windows 11 silently drops every toast.
func shortcuts(directory string, desktop bool) error {
	script := `$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$targets = @($env:RB_START_MENU)
if ($env:RB_DESKTOP -eq '1') { $targets += Join-Path ([Environment]::GetFolderPath('Desktop')) 'RokBot.lnk' }
foreach ($path in $targets) {
  $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
  if ($item -and ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) { continue }
  $link = $shell.CreateShortcut($path)
  if ($item -and $link.TargetPath -ne $env:RB_TARGET) { continue }
  $link.TargetPath = $env:RB_TARGET
  $link.WorkingDirectory = $env:RB_DIRECTORY
  $link.IconLocation = "$($env:RB_TARGET),0"
  $link.Description = 'RokBot'
  $link.Save()
}
$start = $shell.CreateShortcut($env:RB_START_MENU)
if ($start.TargetPath -eq $env:RB_TARGET) { Write-Output 'ROKBOT_STAMP_AUMID' }`
	command := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	flag := "0"
	if desktop {
		flag = "1"
	}
	command.Env = append(os.Environ(), "RB_START_MENU="+startMenuShortcut(), "RB_DESKTOP="+flag,
		"RB_TARGET="+filepath.Join(directory, exeName), "RB_DIRECTORY="+directory)
	output, err := command.CombinedOutput()
	if err != nil {
		return fmt.Errorf("shortcuts: %v: %s", err, bytes.TrimSpace(output))
	}
	if bytes.Contains(output, []byte("ROKBOT_STAMP_AUMID")) {
		_ = stampShortcutAppUserModelID(startMenuShortcut(), appUserModelID)
	}
	return nil
}

// removeIntegration deletes shortcuts and the link handler only when they point into
// this installation; a portable copy elsewhere keeps its own.
func removeIntegration(directory string) error {
	script := `$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
foreach ($path in @($env:RB_START_MENU, (Join-Path ([Environment]::GetFolderPath('Desktop')) 'RokBot.lnk'))) {
  $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
  if ($item -and !$item.PSIsContainer -and !($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $shell.CreateShortcut($path).TargetPath -eq $env:RB_TARGET) {
    Remove-Item -LiteralPath $path -Force
  }
}
$handler = 'HKCU:\Software\Classes\rokbot-local'
$command = (Get-ItemProperty -LiteralPath "$handler\shell\open\command" -ErrorAction SilentlyContinue).'(default)'
if ($command -and $command.StartsWith(('"' + $env:RB_TARGET + '" '), [StringComparison]::OrdinalIgnoreCase)) { Remove-Item -LiteralPath $handler -Recurse -Force }`
	command := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	command.Env = append(os.Environ(), "RB_START_MENU="+startMenuShortcut(), "RB_TARGET="+filepath.Join(directory, exeName))
	if output, err := command.CombinedOutput(); err != nil {
		return fmt.Errorf("shortcuts: %v: %s", err, bytes.TrimSpace(output))
	}
	return nil
}

type shellIntegration struct {
	install   func(directory, version string, size uint64, newInstall bool) error
	uninstall func(directory string) error
}

var windowsShell = shellIntegration{
	install: func(directory, version string, size uint64, newInstall bool) error {
		err := registry(directory, version, size)
		if err == nil {
			err = shortcuts(directory, newInstall)
		}
		if err != nil && strings.EqualFold(registryString(strings.TrimPrefix(registryKey, `HKCU\`), "InstallLocation"), directory) {
			// Already registered for this folder (an upgrade): the existing registration and
			// shortcuts point at the same files. Failing to refresh them (reg.exe/PowerShell
			// blocked by policy or security software) must not roll the new version back.
			logf("warning: registration/shortcut refresh failed during upgrade (kept new files): %v", err)
			return nil
		}
		return err
	},
	uninstall: func(directory string) error {
		if err := removeIntegration(directory); err != nil {
			return err
		}
		if strings.EqualFold(registryString(strings.TrimPrefix(registryKey, `HKCU\`), "InstallLocation"), directory) {
			return run("reg.exe", "delete", registryKey, "/f")
		}
		return nil
	},
}

func install(self, directory, version string, shell shellIntegration) error {
	return installTo(self, directory, version, shell, installOptions{})
}

func installTo(self, directory, version string, shell shellIntegration, options installOptions) error {
	_, err := installToGuided(self, directory, version, shell, options, true, nil)
	return err
}

func installToGuided(self, directory, version string, shell shellIntegration, options installOptions, confirmFirst bool, onProgress func(int, string)) (bool, error) {
	old, _, err := inspectDirectory(directory, true)
	if err != nil {
		logf("inspect %s: %v", directory, err)
		return false, err
	}
	logf("inspect %s: existing installation=%v", directory, old != nil)
	if err := options.checkTarget(directory, old); err != nil {
		return false, err
	}
	data, err := readPayload(self)
	if err != nil {
		return false, err
	}
	defer data.file.Close()
	if confirmFirst && !ask(text(fmt.Sprintf("安装 %s %s 到：\n%s\n\n已有的配对和设置会保留。", appName, version, directory),
		fmt.Sprintf("Install %s %s to:\n%s\n\nExisting pairing and settings are kept.", appName, version, directory)), mbIconInfo) {
		return false, nil
	}
	reportProgress := func(pct int, msg string) {
		if onProgress != nil {
			onProgress(pct, msg)
		}
	}
	if inUse(directory) {
		reportProgress(2, text("正在关闭运行中的 RokBot…", "Closing running RokBot…"))
	}
	if proceed, err := waitUntilClosed(directory); !proceed {
		logf("wait until closed: proceed=false err=%v", err)
		return false, err
	}
	logf("installation folder is free; extracting payload (%d bytes)", data.size)
	var window *asyncProgress
	if onProgress == nil {
		window = showProgress(text("正在安装 RokBot…", "Installing RokBot…"))
		defer window.close()
	}
	reportProgress = func(pct int, msg string) {
		if onProgress != nil {
			onProgress(pct, msg)
		} else if window != nil {
			window.set(msg)
		}
	}
	var size uint64
	err = transactInstallation(directory, func(stage string) error {
		size, err = extract(data, stage, func(done, total int) {
			if done%8 == 0 || done == total {
				pct := done * 75 / total
				msg := text(fmt.Sprintf("正在安装 RokBot… %d%%", done*100/total), fmt.Sprintf("Installing RokBot… %d%%", done*100/total))
				reportProgress(pct, msg)
			}
		})
		if err != nil {
			logf("extract: %v", err)
			return err
		}
		logf("extracted %d bytes", size)
		reportProgress(78, text("正在校验并写入安装文件…", "Verifying and writing files…"))
		stub, err := os.OpenFile(filepath.Join(stage, uninstaller), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0755)
		if err != nil {
			return err
		}
		_, err = io.CopyN(stub, io.NewSectionReader(data.file, 0, data.offset), data.offset)
		return errors.Join(err, stub.Close())
	}, func(upgrade, sideBySide bool) error {
		if sideBySide {
			return nil // Preserve the baseline installer registration and shortcuts.
		}
		reportProgress(90, text("正在创建快捷方式…", "Creating shortcuts…"))
		logf("files published; updating registration (upgrade=%v)", upgrade)
		desktop := !upgrade
		if options.desktopShortcut != nil {
			desktop = *options.desktopShortcut
		}
		if err := shell.install(directory, version, size, desktop); err != nil {
			return fmt.Errorf("Windows registration or shortcuts may be incomplete: %w", err)
		}
		return nil
	}, options)
	var committed *committedError
	if errors.As(err, &committed) {
		// Every new file is in place; only removing the old copies failed (e.g. a file still
		// open in another process). Report success so the new version is started.
		logf("warning: %v", err)
		err = nil
	}
	if err != nil {
		logf("transaction: %v", err)
		return false, err
	}
	logf("transaction committed")
	if onProgress != nil {
		return true, nil
	}
	window.close()
	if options.legacy != "" || (old != nil && old.LegacyFrom != "") {
		tell(fmt.Sprintf(text("并行安装完成。请先退出另一版本，再打开：\n%s\n配对和设置沿用原配置。", "Side-by-side installation complete. Quit the other version, then open:\n%s\nExisting pairing and settings are shared."), filepath.Join(directory, exeName)), mbOK|mbIconInfo)
		return true, nil
	}
	if !silent && ask(text("安装完成。现在打开 RokBot？", "Installation complete. Open RokBot now?"), mbIconInfo) {
		command := exec.Command(filepath.Join(directory, exeName))
		command.Dir = directory
		command.Start()
	}
	return true, nil
}

// registryString reads a REG_SZ value below HKCU as UTF-16; reg.exe output uses the
// console code page and cannot carry every path.
func registryString(subkey, value string) string {
	const currentUser, stringType = 0x80000001, 0x2
	key, _ := syscall.UTF16PtrFromString(subkey)
	name, _ := syscall.UTF16PtrFromString(value)
	var size uint32
	if result, _, _ := regGetValue.Call(currentUser, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name)), stringType,
		0, 0, uintptr(unsafe.Pointer(&size))); result != 0 || size == 0 {
		return ""
	}
	buffer := make([]uint16, size/2+1)
	if result, _, _ := regGetValue.Call(currentUser, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name)), stringType,
		0, uintptr(unsafe.Pointer(&buffer[0])), uintptr(unsafe.Pointer(&size))); result != 0 {
		return ""
	}
	return syscall.UTF16ToString(buffer)
}

// installedDirectory prefers the uninstaller's own folder, then the recorded location.
func installedDirectory(self string) string {
	if strings.EqualFold(filepath.Base(self), uninstaller) {
		return filepath.Dir(self)
	}
	if location := registryString(strings.TrimPrefix(registryKey, `HKCU\`), "InstallLocation"); location != "" {
		return location
	}
	return defaultDirectory()
}

func uninstall(self, directory string, shell shellIntegration, worker bool) error {
	if worker && strings.EqualFold(filepath.Dir(self), filepath.Clean(os.TempDir())) && strings.HasPrefix(filepath.Base(self), "rokbot-uninstall-") {
		defer cleanupWorker(self)
	}
	if _, _, err := inspectDirectory(directory, false); err != nil {
		return err
	}
	// The uninstaller lives inside the directory it removes; continue from a temporary copy.
	if strings.EqualFold(filepath.Dir(self), filepath.Clean(directory)) {
		data, err := os.ReadFile(self)
		if err != nil {
			return err
		}
		copy, err := os.CreateTemp(os.TempDir(), "rokbot-uninstall-*.exe")
		if err != nil {
			return err
		}
		_, err = copy.Write(data)
		if err = errors.Join(err, copy.Close()); err != nil {
			return errors.Join(err, os.Remove(copy.Name()))
		}
		args := []string{"--uninstall-from", directory}
		if silent {
			args = append(args, "/S")
		}
		command := exec.Command(copy.Name(), args...)
		// Windows locks a process's working directory; the caller may be inside the installation.
		command.Dir = filepath.Dir(copy.Name())
		if err := command.Start(); err != nil {
			return errors.Join(err, os.Remove(copy.Name()))
		}
		return nil
	}
	if !ask(text("卸载 RokBot？", "Uninstall RokBot?"), mbIconWarning|mbDefButton2) && !silent {
		return nil
	}
	if proceed, err := waitUntilClosed(directory); !proceed {
		return err
	}
	if err := transactInstallation(directory, nil, func(_, sideBySide bool) error {
		if sideBySide {
			return nil
		}
		if err := shell.uninstall(directory); err != nil {
			return fmt.Errorf("Windows registration or shortcuts may be incomplete: %w", err)
		}
		return nil
	}, installOptions{}); err != nil {
		return err
	}
	tell(text("RokBot 已卸载。已保留配对、设置及个人文件。", "RokBot has been uninstalled. Pairing, settings and personal files have been kept."), mbOK|mbIconInfo)
	return nil
}

func cleanupWorker(self string) {
	cleanup := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
		`Wait-Process -Id $env:RB_PARENT -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $env:RB_TEMP_UNINSTALLER -Force`)
	cleanup.Env = append(os.Environ(), "RB_TEMP_UNINSTALLER="+self, fmt.Sprintf("RB_PARENT=%d", os.Getpid()))
	cleanup.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cleanup.Start()
}

func setupLogDirectory() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = os.TempDir()
	}
	return filepath.Join(base, appName, "installer-logs")
}

func main() {
	language, _, _ := uiLanguage.Call()
	chinese = language&0x3ff == 0x04
	self, err := os.Executable()
	if err != nil {
		tell(err.Error(), mbIconError)
		os.Exit(exitFailed)
	}
	defaults := cliOptions{mode: "install", directory: defaultDirectory(), version: "0.71.2"}
	if strings.EqualFold(filepath.Base(self), uninstaller) {
		defaults.mode, defaults.directory = "uninstall", filepath.Dir(self)
	}
	opts := parseArgs(os.Args[1:], defaults)
	silent = opts.silent
	if opened, logErr := openSetupLog(setupLogDirectory(), time.Now(), os.Getpid(), setupLogsKept); logErr == nil {
		setupLog = opened
	}
	defer setupLog.close()
	logf("%s setup (%s) pid %d", appName, handoverMarker, os.Getpid())
	logf("executable: %s", self)
	logf("arguments: %q", os.Args[1:])
	logf("working directory: %s", func() string { wd, _ := os.Getwd(); return wd }())
	directory, mode, version := opts.directory, opts.mode, opts.version
	if opts.uninstall && !opts.customDir && !opts.worker {
		directory = installedDirectory(self)
	}
	registered := strings.TrimRight(filepath.FromSlash(registryString(strings.TrimPrefix(registryKey, `HKCU\`), "InstallLocation")), `\`)
	logf("registry InstallLocation: %q", registered)
	if mode == "install" && !opts.customDir {
		if registered != "" && checkLocation(registered) == nil {
			directory = registered
		}
	}
	directory = strings.TrimRight(filepath.FromSlash(directory), `\`)
	result := installResult{Directory: directory, Installer: self, Log: setupLog.path}
	resultPath := ""
	if mode == "install" {
		resultPath = resultFile(self, opts.resultPath)
		logf("result file: %q", resultPath)
	}
	finish := func(code int, failure error) {
		result.ExitCode, result.At = code, time.Now().UnixMilli()
		result.OK = failure == nil
		if failure != nil {
			result.Code = errorCode(code)
			result.Message = failureMessage(chinese, version, code, failure.Error(), setupLog.path)
			logf("FAILED (exit %d): %v", code, failure)
		} else {
			logf("finished successfully")
		}
		// The relaunched updater consumes this file at startup. Publish before starting it.
		if writeErr := writeResultFiles(resultPath, result); writeErr != nil {
			logf("write result: %v", writeErr)
		}
		if mode == "install" && silent && opts.relaunch && code != exitInUse {
			// Start whatever is installed now: the new version, or the old one restored by
			// the rollback, so a failed update never leaves the user without the app.
			targetExe := filepath.Join(filepath.Clean(directory), exeName)
			if info, statErr := os.Stat(targetExe); statErr == nil && info.Mode().IsRegular() {
				command := exec.Command(targetExe)
				command.Dir = filepath.Clean(directory)
				logf("relaunch %s: %v", targetExe, command.Start())
			} else {
				logf("relaunch skipped: %v", statErr)
			}
		}
		setupLog.close()
		if code != exitOK {
			os.Exit(code)
		}
	}
	if err := checkLocation(directory); err != nil {
		tell(err.Error(), mbIconError)
		finish(exitFailed, err)
		return
	}
	if mode == "install" {
		if data, err := readPayload(self); err == nil {
			if embedded, ok := embeddedVersion(data); ok {
				version = embedded
			}
			data.file.Close()
		} else {
			logf("payload: %v", err)
		}
		result.Version = version
		logf("mode=install version=%s directory=%s silent=%v relaunch=%v migrate=%v", version, directory, silent, opts.relaunch, opts.migrate)
		if opts.waitPID > 0 {
			logf("waiting for client pid %d to exit", opts.waitPID)
			exited := waitForProcessExit(opts.waitPID, 60*time.Second)
			logf("client pid %d exited=%v", opts.waitPID, exited)
			if !exited {
				finish(exitInUse, errInUse)
				return
			}
		}
		if silent {
			if left := waitForDirectoryIdle(filepath.Clean(directory), 15*time.Second); len(left) > 0 {
				for _, process := range left {
					logf("still running from installation after 15 s: pid %d %s", process.pid, process.path)
				}
			}
		}
		if !silent && !opts.migrate {
			err = runInstallWizard(self, filepath.Clean(directory), version, windowsShell, false)
		} else {
			err = installEntry(self, filepath.Clean(directory), version, windowsShell, opts.migrate)
		}
	} else if opts.migrate {
		err = errors.New("--migrate-legacy requires an installer, not an uninstaller")
	} else {
		logf("mode=uninstall directory=%s silent=%v worker=%v", directory, silent, opts.worker)
		err = uninstall(self, filepath.Clean(directory), windowsShell, opts.worker)
	}
	if err != nil {
		// A silent (in-app update) run cannot show a dialog, so record the real reason
		// where the client reads it and pick a distinct exit code for headless logs.
		if errors.Is(err, errInUse) {
			tell(text("RokBot 正在运行，请先退出。", errInUse.Error()), mbIconError)
			finish(exitInUse, err)
			return
		}
		tell(text("操作未完成：", "The operation did not finish: ")+err.Error(), mbIconError)
		finish(exitFailed, err)
		return
	}
	finish(exitOK, nil)
}

// The patcher records the client version as the zip comment.
func embeddedVersion(data *payload) (string, bool) {
	reader, err := zip.NewReader(io.NewSectionReader(data.file, data.offset, data.size), data.size)
	if err != nil || reader.Comment == "" {
		return "", false
	}
	return reader.Comment, true
}
