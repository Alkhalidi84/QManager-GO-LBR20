//go:build windows

package handlers

import "os/exec"

func detachProcess(cmd *exec.Cmd) {}
