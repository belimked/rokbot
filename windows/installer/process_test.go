//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A running executable can be opened for DELETE (Windows allows renaming a mapped image),
// so inUse alone does not notice a client that is still running. busy must.
func TestNativeRunningProcessInInstallationIsDetectedAndClosed(t *testing.T) {
	s := disposable(t)
	s.installed(t, nil)
	source := filepath.Join(os.Getenv("SystemRoot"), "System32", "PING.EXE")
	data, err := os.ReadFile(source)
	if err != nil {
		t.Skip(err)
	}
	helper := filepath.Join(s.dir, "resources", "helper.exe")
	put(t, helper, string(data))
	command := exec.Command(helper, "-n", "60", "127.0.0.1")
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err := command.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { command.Process.Kill(); command.Wait() })
	if !busy(s.dir) || len(runningIn(s.dir)) != 1 {
		t.Fatalf("running helper not detected: %v", runningIn(s.dir))
	}
	if len(runningIn(filepath.Join(s.root, "install-other"))) != 0 {
		t.Fatal("prefix match must stop at the folder boundary")
	}
	if proceed, err := waitUntilClosed(s.dir); !proceed || err != nil || busy(s.dir) {
		t.Fatalf("helper not closed: %v %v", proceed, err)
	}
	if !waitForProcessExit(command.Process.Pid, 5*time.Second) {
		t.Fatal("waitForProcessExit did not see the exit")
	}
	if !waitForProcessExit(0x7ffffff0, time.Second) {
		t.Fatal("a missing process counts as exited")
	}
}

// Security software briefly opening an installed file must not fail the upgrade.
func TestNativeUpgradeRetriesBrieflyLockedFile(t *testing.T) {
	s := disposable(t)
	s.installed(t, map[string]string{"z-last": "v1"})
	s.payload(t, "2", map[string]string{"z-last": "v2"})
	lock, err := syscall.CreateFile(winPath(filepath.Join(s.dir, "z-last")), syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	go func() { time.Sleep(700 * time.Millisecond); syscall.CloseHandle(lock) }()
	if err := install(s.self, s.dir, "2", s.shell); err != nil {
		t.Fatalf("upgrade with a briefly locked file: %v", err)
	}
	if contents(t, filepath.Join(s.dir, "z-last")) != "v2" {
		t.Fatal("new file not published")
	}
	s.clean(t)
}
