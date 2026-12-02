package main

import (
	"errors"
	"io"
	"testing"

	"golang.org/x/crypto/ssh"
)

// A lost connection reconnects by itself; "exit" (or a command's exit code) doesn't.
func TestDropped(t *testing.T) {
	if dropped(nil) {
		t.Error("exit 0 counted as lost")
	}
	if dropped(&ssh.ExitError{}) {
		t.Error("an exit code counted as lost")
	}
	if !dropped(io.EOF) || !dropped(&ssh.ExitMissingError{}) || !dropped(errors.New("connection reset")) {
		t.Error("a lost connection not seen")
	}
}
