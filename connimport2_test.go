package main

import (
	"os"
	"path/filepath"
	"testing"
)

// winscpScramble is WinSCP's scrambling, to make a test value (the reverse of winscpPassword).
func winscpScramble(host, user, pw string) string {
	enc := func(b int) string {
		v := (^b ^ 0xA3) & 0xFF
		return string("0123456789ABCDEF"[v>>4]) + string("0123456789ABCDEF"[v&15])
	}
	s := user + host + pw
	out := enc(0xFF) + enc(0) + enc(len(s)) + enc(0)
	for _, c := range []byte(s) {
		out += enc(int(c))
	}
	return out
}

func TestImportMobaSecureCRTWinSCP(t *testing.T) {
	moba := "[Bookmarks]\r\nSubRep=\r\nImgNum=42\r\n[Bookmarks_1]\r\nSubRep=UAT\\Payments\r\nImgNum=41\r\napp01=#109#0%app-01.uat.example.com%2222%deploy%%-1%-1%%%\r\nrdp=#91#4%win-01.example.com%3389%admin%\r\nfiles=#140#7%ftp-01.example.com%22%ops%\r\n"
	got, err := parseMobaXterm([]byte(moba))
	if err != nil || len(got) != 2 || got[0].Host != "app-01.uat.example.com" || got[0].Port != 2222 || got[0].Username != "deploy" || got[0].Folder != "UAT/Payments" || got[0].Protocol != "ssh" || got[1].Protocol != "sftp" {
		t.Fatalf("MobaXterm: %+v %v", got, err)
	}
	if guessSource("MobaXterm.ini", []byte(moba)) != "mobaxterm" {
		t.Fatal("guess MobaXterm")
	}

	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "PROD"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "PROD", "pay-db-01.ini"), []byte("S:\"Protocol Name\"=SSH2\r\nS:\"Hostname\"=pay-db-01.example.com\r\nS:\"Username\"=oracle\r\nD:\"[SSH2] Port\"=00000816\r\n"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "__FolderData__.ini"), []byte("x"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "Default.ini"), []byte("S:\"Hostname\"=\r\n"), 0o644)
	got, err = readImport("securecrt", dir, nil)
	if err != nil || len(got) != 1 || got[0].Name != "pay-db-01" || got[0].Folder != "PROD" || got[0].Port != 0x816 || got[0].Username != "oracle" {
		t.Fatalf("SecureCRT: %+v %v", got, err)
	}

	pw := winscpScramble("10.0.0.7", "ops", "S3cret!")
	ini := "[Sessions\\Default%20Settings]\r\nHostName=\r\n[Sessions\\UAT/batch%20server]\r\nHostName=10.0.0.7\r\nUserName=ops\r\nPortNumber=2022\r\nFSProtocol=5\r\nPassword=" + pw + "\r\n[Configuration]\r\nX=1\r\n"
	got, err = parseWinSCP([]byte(ini))
	if err != nil || len(got) != 1 || got[0].Name != "batch server" || got[0].Folder != "UAT" || got[0].Port != 2022 || got[0].Protocol != "ftp" || got[0].Password != "S3cret!" {
		t.Fatalf("WinSCP: %+v %v", got, err)
	}
	if winscpPassword("h", "u", "zz") != "" {
		t.Fatal("garbage password not refused")
	}
}

// 📤 a teammate's file: no passwords come in, even if someone put one in.
func TestImportShared(t *testing.T) {
	b := []byte(`{"quietsignal_connections":1,"items":[{"name":"Pay app 1","project":"Payments","host":"pay-app-01.example.com","port":22,"protocol":"ssh","username":"deploy","env":"UAT","notes":"batch at 02:00","extra":{"snippets":"df -h","db_password":"x"}},{"name":"no host"}]}`)
	if guessSource("team.json", b) != "quietsignal" {
		t.Fatal("not recognised")
	}
	got, err := parseQSShare(b)
	if err != nil || len(got) != 1 || got[0].Host != "pay-app-01.example.com" || got[0].Folder != "Payments" || got[0].Password != "" || got[0].Extra["db_password"] != "" || got[0].Extra["snippets"] != "df -h" || got[0].Extra["notes"] != "batch at 02:00" {
		t.Fatalf("shared: %+v %v", got, err)
	}
}
