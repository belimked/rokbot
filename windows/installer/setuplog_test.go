package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestParseArgsHandoverAndNSISStyleDirectory(t *testing.T) {
	defaults := cliOptions{mode: "install", directory: `C:\default`, version: "0.71.2"}
	o := parseArgs([]string{"/S", "/LAUNCH", "--wait-pid=4242", `--result=C:\p\updates\install-result.json`, `/D=C:\Users\张三\Programs\RokBot`, "Local"}, defaults)
	if !o.silent || !o.relaunch || o.waitPID != 4242 || o.resultPath != `C:\p\updates\install-result.json` ||
		!o.customDir || o.directory != `C:\Users\张三\Programs\RokBot Local` || o.mode != "install" {
		t.Fatalf("unexpected options: %+v", o)
	}
	// What 1.3.2/1.3.3 clients pass through PowerShell; unknown options are ignored.
	o = parseArgs([]string{"/s", "/launch", "--wait-pid=bogus", "--future-flag"}, defaults)
	if !o.silent || !o.relaunch || o.waitPID != 0 || o.customDir || o.directory != `C:\default` {
		t.Fatalf("legacy hand-over: %+v", o)
	}
	o = parseArgs([]string{"--uninstall-from", `C:\x y`, "/S"}, defaults)
	if o.mode != "uninstall" || !o.worker || o.directory != `C:\x y` || !o.silent {
		t.Fatalf("worker: %+v", o)
	}
	if o = parseArgs([]string{"--uninstall"}, defaults); o.mode != "uninstall" || !o.uninstall {
		t.Fatalf("uninstall: %+v", o)
	}
}

func TestResultDirectoryDefaultsToTheClientUpdatesFolder(t *testing.T) {
	sep := string(filepath.Separator)
	updates := filepath.Join(sep+"profile", "RokBot Local", "updates")
	if got := resultFile(filepath.Join(updates, "ready-stable-1.3.3.exe"), ""); got != filepath.Join(updates, installResultName) {
		t.Fatalf("old client hand-over: %q", got)
	}
	if got := resultFile(filepath.Join(updates, "RokBotLocal-1.3.3-x64-Setup.exe"), ""); got != "" {
		t.Fatalf("manually downloaded setup must not write into the profile: %q", got)
	}
	if got := resultFile(filepath.Join(sep+"downloads", "ready-stable-1.3.3.exe"), ""); got != "" {
		t.Fatalf("not an updates folder: %q", got)
	}
	explicit := filepath.Join(sep+"elsewhere", "r.json")
	if got := resultFile("setup.exe", explicit); got != explicit {
		t.Fatalf("explicit: %q", got)
	}
}

func TestSetupLogRotationKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	base := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		os.WriteFile(filepath.Join(dir, fmt.Sprintf("setup-%s-1.log", base.Add(time.Duration(i)*time.Minute).Format("20060102-150405"))), []byte("old"), 0o644)
	}
	os.WriteFile(filepath.Join(dir, "unrelated.txt"), []byte("keep"), 0o644)
	logger, err := openSetupLog(dir, base.Add(time.Hour), 99, 3)
	if err != nil {
		t.Fatal(err)
	}
	logger.printf("step %d\nsecond line", 1)
	logger.close()
	logger.printf("after close is ignored")
	entries, _ := os.ReadDir(dir)
	var names []string
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	want := []string{"setup-20261204-100300-1.log", "setup-20261204-100400-1.log", "setup-20261204-110000-99.log", "unrelated.txt"}
	if strings.Join(names, ",") != strings.Join(want, ",") {
		t.Fatalf("kept %v, want %v", names, want)
	}
	data, _ := os.ReadFile(logger.path)
	if !strings.Contains(string(data), "step 1\r\n    second line\r\n") || strings.Contains(string(data), "after close") {
		t.Fatalf("log content: %q", data)
	}
	var nilLogger *setupLogger
	nilLogger.printf("no panic")
	nilLogger.close()
}

func TestResultFilesAreReadableByOldAndNewClients(t *testing.T) {
	dir := t.TempDir()
	resultPath := filepath.Join(dir, installResultName)
	failure := errors.New(`move C:\x\resources\app.asar: The process cannot access the file because it is being used by another process.`)
	message := failureMessage(true, "1.3.3", exitFailed, failure.Error(), `C:\l\setup.log`)
	if !strings.Contains(message, "更新至 1.3.3 安装失败（安装程序退出码 1）") || !strings.Contains(message, `安装日志：C:\l\setup.log`) {
		t.Fatalf("message: %s", message)
	}
	if !strings.Contains(failureMessage(false, "1.3.3", exitInUse, "busy", ""), "exit code 3") {
		t.Fatal("english in-use message")
	}
	err := writeResultFiles(resultPath, installResult{ExitCode: exitFailed, Code: errorCode(exitFailed), Message: message, Version: "1.3.3", Log: `C:\l\setup.log`, At: 1700000000000})
	if err != nil {
		t.Fatal(err)
	}
	// The 1.3.2 client's consumeInstallError reads {version, code, message, at}.
	var record map[string]any
	data, _ := os.ReadFile(filepath.Join(dir, installErrorFilename))
	if json.Unmarshal(data, &record) != nil || record["version"] != "1.3.3" || record["code"] != "install_failed" ||
		record["message"] != message || record["at"] != float64(1700000000000) || record["exitCode"] != float64(1) {
		t.Fatalf("install-error.json: %s", data)
	}
	var result installResult
	data, _ = os.ReadFile(resultPath)
	if json.Unmarshal(data, &result) != nil || result.OK || result.Format != "rokbot-setup-result/v1" || result.Log != `C:\l\setup.log` {
		t.Fatalf("install-result.json: %s", data)
	}
	if errorCode(exitInUse) != "install_in_use" {
		t.Fatal("exit code 3 maps to install_in_use")
	}
	// Success removes a stale error so the upgraded client does not report it.
	if err := writeResultFiles(resultPath, installResult{OK: true, Version: "1.3.3", At: 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, installErrorFilename)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("stale install-error.json kept: %v", err)
	}
	leftovers, _ := filepath.Glob(filepath.Join(dir, "*.tmp-*"))
	if len(leftovers) != 0 {
		t.Fatalf("temporary files left: %v", leftovers)
	}
	if writeResultFiles(filepath.Join(dir, "missing", installResultName), installResult{}) == nil {
		t.Fatal("a missing profile folder must not be created")
	}
	if writeResultFiles("", installResult{}) != nil {
		t.Fatal("no result path is not an error")
	}
}

func TestCommittedErrorUnwraps(t *testing.T) {
	inner := errors.New("workspace not empty")
	var err error = &committedError{inner}
	var committed *committedError
	if !errors.As(err, &committed) || !errors.Is(err, inner) || !strings.Contains(err.Error(), "committed") {
		t.Fatalf("committedError: %v", err)
	}
	if !strings.Contains(handoverMarker, "HANDOVER") {
		t.Fatal("marker")
	}
}
