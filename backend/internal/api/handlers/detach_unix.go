//go:build !windows

package handlers

import (
	"os/exec"
	"syscall"
)

// detachProcess puts the background opkg installer into its own session so
// restarting the qmanager service via procd never terminates the installer.
func detachProcess(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setsid: true,
	}
}
