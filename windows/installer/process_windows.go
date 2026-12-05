//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	processQueryLimitedInformation = 0x1000
	processTerminate               = 0x0001
	processSynchronize             = 0x00100000
)

var queryFullProcessImageName = kernel32.NewProc("QueryFullProcessImageNameW")

type runningProcess struct {
	pid  uint32
	path string
}

func processImage(pid uint32) string {
	h, err := syscall.OpenProcess(processQueryLimitedInformation, false, pid)
	if err != nil {
		return ""
	}
	defer syscall.CloseHandle(h)
	buffer := make([]uint16, 32768)
	size := uint32(len(buffer))
	if ok, _, _ := queryFullProcessImageName.Call(uintptr(h), 0, uintptr(unsafe.Pointer(&buffer[0])), uintptr(unsafe.Pointer(&size))); ok == 0 {
		return ""
	}
	return syscall.UTF16ToString(buffer[:size])
}

// runningIn lists processes whose executable lives inside directory (Grok Bot.exe and its
// Electron helpers, rokbot-tailcat.exe, …). inUse only probes two files and cannot see a
// running image: Windows allows renaming (DELETE access to) a mapped executable.
func runningIn(directory string) []runningProcess {
	prefix := strings.ToLower(strings.TrimRight(filepath.Clean(directory), `\`) + `\`)
	snapshot, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer syscall.CloseHandle(snapshot)
	var entry syscall.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	self := uint32(os.Getpid())
	var found []runningProcess
	for err = syscall.Process32First(snapshot, &entry); err == nil; err = syscall.Process32Next(snapshot, &entry) {
		if entry.ProcessID == 0 || entry.ProcessID == self {
			continue
		}
		image := processImage(entry.ProcessID)
		if image != "" && strings.HasPrefix(strings.ToLower(image), prefix) {
			found = append(found, runningProcess{pid: entry.ProcessID, path: image})
		}
	}
	return found
}

func terminateProcess(pid uint32) error {
	h, err := syscall.OpenProcess(processTerminate|processSynchronize, false, pid)
	if err != nil {
		return err
	}
	defer syscall.CloseHandle(h)
	if err := syscall.TerminateProcess(h, 1); err != nil {
		return err
	}
	syscall.WaitForSingleObject(h, 3000)
	return nil
}

// waitForProcessExit waits for the client that handed over to the installer. It returns
// true when the process is gone (or never existed).
func waitForProcessExit(pid int, timeout time.Duration) bool {
	h, err := syscall.OpenProcess(processSynchronize, false, uint32(pid))
	if err != nil {
		// ERROR_INVALID_PARAMETER: no such process (already exited).
		return errors.Is(err, syscall.Errno(87))
	}
	defer syscall.CloseHandle(h)
	event, _ := syscall.WaitForSingleObject(h, uint32(timeout/time.Millisecond))
	return event == syscall.WAIT_OBJECT_0
}

// waitForDirectoryIdle gives processes from directory (the client's helpers and tailcat)
// time to exit on their own after the main process quit.
func waitForDirectoryIdle(directory string, timeout time.Duration) []runningProcess {
	deadline := time.Now().Add(timeout)
	for {
		left := runningIn(directory)
		if len(left) == 0 || time.Now().After(deadline) {
			return left
		}
		time.Sleep(250 * time.Millisecond)
	}
}
