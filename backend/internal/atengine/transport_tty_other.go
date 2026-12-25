//go:build !linux

package atengine

import "syscall"

func openSerialDevice(devPath string) (int, error) {
	return syscall.Open(devPath, syscall.O_RDWR, 0)
}
