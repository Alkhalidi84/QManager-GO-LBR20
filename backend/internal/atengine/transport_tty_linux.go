//go:build linux

package atengine

import (
	"strings"
	"syscall"
	"unsafe"
)

const (
	ioctlTCFLSH = 0x540B
	tcIOFlush   = 2
)

func openSerialDevice(devPath string) (int, error) {
	if strings.Contains(devPath, "tty") {
		fd, err := syscall.Open(devPath, syscall.O_RDWR|syscall.O_NOCTTY|syscall.O_NONBLOCK, 0)
		if err != nil {
			return -1, err
		}
		configureSerialRaw(fd)
		return fd, nil
	}
	return syscall.Open(devPath, syscall.O_RDWR, 0)
}

func configureSerialRaw(fd int) {
	var t syscall.Termios
	if _, _, errno := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TCGETS, uintptr(unsafe.Pointer(&t))); errno != 0 {
		return
	}
	t.Iflag = 0
	t.Oflag = 0
	t.Lflag = 0
	t.Cflag = syscall.B115200 | syscall.CS8 | syscall.CLOCAL | syscall.CREAD
	t.Ispeed = syscall.B115200
	t.Ospeed = syscall.B115200
	t.Cc[syscall.VMIN] = 0
	t.Cc[syscall.VTIME] = 0
	_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TCSETS, uintptr(unsafe.Pointer(&t)))
	_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), ioctlTCFLSH, uintptr(tcIOFlush))
}
