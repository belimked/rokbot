// Platform-neutral parts of the installer: argument parsing, the setup log and the
// result files read by the desktop client. Kept free of Windows APIs so they are
// unit-tested on every platform (`go test ./...`).
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// handoverMarker is searched for in the stub by the desktop client: only installers
// carrying it understand --wait-pid= and --result=. Logged at start-up so the linker
// keeps the string in the shipped stub.
const handoverMarker = "ROKBOT-SETUP-HANDOVER-V1"

const (
	setupLogsKept        = 8
	installErrorFilename = "install-error.json"
	installResultName    = "install-result.json"
	exitOK               = 0
	exitFailed           = 1
	exitInUse            = 3
)

type cliOptions struct {
	mode       string // "install" or "uninstall"
	directory  string
	version    string
	silent     bool
	relaunch   bool
	migrate    bool
	customDir  bool
	worker     bool
	uninstall  bool // --uninstall: directory comes from the registry
	waitPID    int
	resultPath string
}

// parseArgs mirrors the NSIS-style command line: /S, /LAUNCH, /D=<dir> (last, may contain
// unquoted spaces), plus the client hand-over options --wait-pid=<pid> and --result=<file>.
// Unknown arguments are ignored so older clients can start newer installers and vice versa.
func parseArgs(args []string, defaults cliOptions) cliOptions {
	o := defaults
	for index := 0; index < len(args); index++ {
		argument := args[index]
		switch {
		case strings.EqualFold(argument, "/S"):
			o.silent = true
		case strings.EqualFold(argument, "/LAUNCH"), argument == "--launch":
			o.relaunch = true
		case argument == "--migrate-legacy":
			o.migrate = true
		case strings.HasPrefix(strings.ToUpper(argument), "/D="):
			o.directory = strings.Join(append([]string{argument[3:]}, args[index+1:]...), " ")
			o.customDir = true
			index = len(args)
		case argument == "--uninstall":
			o.mode, o.uninstall = "uninstall", true
		case argument == "--uninstall-from" && index+1 < len(args):
			o.mode, o.directory, o.worker = "uninstall", args[index+1], true
			index++
		case strings.HasPrefix(argument, "--version="):
			o.version = strings.TrimPrefix(argument, "--version=")
		case strings.HasPrefix(argument, "--wait-pid="):
			if pid, err := strconv.Atoi(strings.TrimPrefix(argument, "--wait-pid=")); err == nil && pid > 0 {
				o.waitPID = pid
			}
		case strings.HasPrefix(argument, "--result="):
			o.resultPath = strings.TrimPrefix(argument, "--result=")
		}
	}
	return o
}

// resultDirectory is where install-error.json / install-result.json go. The client passes
// --result=; older clients do not, but always run the installer from <profile>\updates
// as ready-<track>-<version>.exe, and read <profile>\updates\install-error.json on start.
func resultDirectory(self, explicit string) string {
	if strings.TrimSpace(explicit) != "" {
		return filepath.Dir(explicit)
	}
	base := strings.ToLower(filepath.Base(self))
	if strings.HasPrefix(base, "ready-") && strings.HasSuffix(base, ".exe") &&
		strings.EqualFold(filepath.Base(filepath.Dir(self)), "updates") {
		return filepath.Dir(self)
	}
	return ""
}

func resultFile(self, explicit string) string {
	if strings.TrimSpace(explicit) != "" {
		return explicit
	}
	if dir := resultDirectory(self, ""); dir != "" {
		return filepath.Join(dir, installResultName)
	}
	return ""
}

// ---- setup log ----

type setupLogger struct {
	mu   sync.Mutex
	file *os.File
	path string
}

var setupLog = &setupLogger{}

// openSetupLog creates setup-<time>-<pid>.log in dir and keeps the newest `keep` logs.
func openSetupLog(dir string, now time.Time, pid, keep int) (*setupLogger, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return &setupLogger{}, err
	}
	name := filepath.Join(dir, fmt.Sprintf("setup-%s-%d.log", now.Format("20060102-150405"), pid))
	file, err := os.OpenFile(name, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return &setupLogger{}, err
	}
	pruneSetupLogs(dir, name, keep)
	return &setupLogger{file: file, path: name}, nil
}

func pruneSetupLogs(dir, current string, keep int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	var logs []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.Type().IsRegular() && strings.HasPrefix(name, "setup-") && strings.HasSuffix(name, ".log") &&
			filepath.Join(dir, name) != current {
			logs = append(logs, name)
		}
	}
	// Names start with a sortable timestamp; keep-1 older logs plus the current one.
	sort.Strings(logs)
	for len(logs) > keep-1 && len(logs) > 0 {
		os.Remove(filepath.Join(dir, logs[0]))
		logs = logs[1:]
	}
}

func (l *setupLogger) printf(format string, args ...any) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return
	}
	line := fmt.Sprintf(format, args...)
	fmt.Fprintf(l.file, "%s %s\r\n", time.Now().Format("2006-01-02 15:04:05.000"), strings.ReplaceAll(line, "\n", "\r\n    "))
}

func (l *setupLogger) close() {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file != nil {
		l.file.Sync()
		l.file.Close()
		l.file = nil
	}
}

func logf(format string, args ...any) { setupLog.printf(format, args...) }

// ---- result files ----

type installResult struct {
	Format    string `json:"format"`
	OK        bool   `json:"ok"`
	ExitCode  int    `json:"exitCode"`
	Code      string `json:"code,omitempty"`
	Message   string `json:"message,omitempty"`
	Version   string `json:"version,omitempty"`
	Directory string `json:"directory,omitempty"`
	Installer string `json:"installer,omitempty"`
	Log       string `json:"log,omitempty"`
	Relaunch  string `json:"relaunched,omitempty"`
	At        int64  `json:"at"`
}

// installErrorRecord is the format the desktop client (also 1.3.2/1.3.3) already reads
// from <profile>\updates\install-error.json and shows as "上次更新安装失败".
type installErrorRecord struct {
	Version string `json:"version"`
	Code    string `json:"code"`
	Message string `json:"message"`
	At      int64  `json:"at"`
	Log     string `json:"log,omitempty"`
	Exit    int    `json:"exitCode"`
}

func errorCode(exitCode int) string {
	if exitCode == exitInUse {
		return "install_in_use"
	}
	return "install_failed"
}

func failureMessage(zh bool, version string, exitCode int, reason, logPath string) string {
	var b strings.Builder
	if zh {
		fmt.Fprintf(&b, "更新至 %s 安装失败（安装程序退出码 %d）：%s", version, exitCode, reason)
		if exitCode == exitInUse {
			b.WriteString("\n安装目录里仍有 RokBot 进程或文件被占用。请从通知区域图标退出 RokBot Local 后重试。")
		}
		if logPath != "" {
			fmt.Fprintf(&b, "\n安装日志：%s", logPath)
		}
		b.WriteString("\n可在“设置 › 检查更新”重新下载，或从 Host 下载安装包后双击手动安装。")
	} else {
		fmt.Fprintf(&b, "Updating to %s failed (installer exit code %d): %s", version, exitCode, reason)
		if exitCode == exitInUse {
			b.WriteString("\nA RokBot process or file in the installation folder is still in use. Quit RokBot Local from its notification-area icon and try again.")
		}
		if logPath != "" {
			fmt.Fprintf(&b, "\nSetup log: %s", logPath)
		}
		b.WriteString("\nCheck for updates again to re-download, or download the installer from your Host and run it manually.")
	}
	return b.String()
}

func writeJSONAtomic(name string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	tmp := fmt.Sprintf("%s.tmp-%d", name, os.Getpid())
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, name); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

// writeResultFiles records the outcome. On failure install-error.json is (re)written; on
// success a stale one is removed so the new client does not report an old failure.
func writeResultFiles(resultPath string, result installResult) error {
	if resultPath == "" {
		return nil
	}
	dir := filepath.Dir(resultPath)
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return fmt.Errorf("result directory unavailable: %s", dir)
	}
	result.Format = "rokbot-setup-result/v1"
	errs := []error{writeJSONAtomic(resultPath, result)}
	errorFile := filepath.Join(dir, installErrorFilename)
	if result.OK {
		if err := os.Remove(errorFile); err != nil && !errors.Is(err, os.ErrNotExist) {
			errs = append(errs, err)
		}
	} else {
		errs = append(errs, writeJSONAtomic(errorFile, installErrorRecord{
			Version: result.Version, Code: result.Code, Message: result.Message, At: result.At, Log: result.Log, Exit: result.ExitCode,
		}))
	}
	return errors.Join(errs...)
}

// committedError marks a failure after every file was already published (for example an
// old file that could not be deleted from the transaction workspace). The new version is
// in place; callers report it as a warning, not as a failed installation.
type committedError struct{ err error }

func (e *committedError) Error() string {
	return "installation committed; cleanup incomplete: " + e.err.Error()
}
func (e *committedError) Unwrap() error { return e.err }
