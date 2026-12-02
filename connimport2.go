package main

// More connection importers: MobaXterm (MobaXterm.ini or an exported .mxtsessions),
// SecureCRT (its Sessions folder, one .ini per session) and WinSCP (WinSCP.ini or an
// exported configuration). Read-only, like the others. Passwords come along only
// from WinSCP (its own reversible scrambling); MobaXterm and SecureCRT keep theirs
// encrypted with your master password, so those connections come without one.

import (
	"encoding/json"
	"errors"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// ---------------- MobaXterm ----------------
// [Bookmarks_1] SubRep=Folder\Sub, then  Name=#109#0%host%22%user%…  (type 0 = SSH)

func parseMobaXterm(b []byte) ([]ImportConn, error) {
	var out []ImportConn
	in, folder := false, ""
	for _, l := range strings.Split(strings.ReplaceAll(string(b), "\r", ""), "\n") {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, "[") {
			in, folder = strings.HasPrefix(strings.ToLower(l), "[bookmarks"), ""
			continue
		}
		name, v, ok := strings.Cut(l, "=")
		if !in || !ok {
			continue
		}
		if name == "SubRep" {
			folder = strings.ReplaceAll(v, `\`, "/")
			continue
		}
		f := strings.Split(v, "%")
		if name == "ImgNum" || len(f) < 4 || !strings.HasPrefix(f[0], "#") {
			continue
		}
		kind := f[0][strings.LastIndex(f[0], "#")+1:]
		proto := map[string]string{"0": "ssh", "7": "sftp", "6": "ftp"}[kind]
		if proto == "" || f[1] == "" {
			continue // RDP, VNC, telnet, serial…: not something QuietSignal opens
		}
		port, _ := strconv.Atoi(f[2])
		out = append(out, ImportConn{Source: "mobaxterm", Folder: folder, Name: name, Host: f[1], Port: port, Protocol: proto, Username: f[3]})
	}
	if out == nil && !strings.Contains(string(b), "[Bookmarks") {
		return nil, errors.New("not a MobaXterm file (MobaXterm.ini or .mxtsessions)")
	}
	return out, nil
}

// ---------------- SecureCRT ----------------
// one .ini per session:  S:"Hostname"=…  S:"Username"=…  D:"[SSH2] Port"=00000016 (hex)

func secureCRTSession(name, folder string, b []byte) (ImportConn, bool) {
	v := map[string]string{}
	for _, l := range strings.Split(strings.ReplaceAll(string(b), "\r", ""), "\n") {
		k, val, ok := strings.Cut(strings.TrimSpace(l), "=")
		if ok && len(k) > 4 && k[1] == ':' {
			v[strings.Trim(k[2:], `"`)] = val
		}
	}
	host := v["Hostname"]
	if host == "" {
		return ImportConn{}, false
	}
	proto := "ssh"
	if p := strings.ToLower(v["Protocol Name"]); p != "" && !strings.HasPrefix(p, "ssh") {
		return ImportConn{}, false // telnet, serial, RDP…
	}
	port := 0
	if n, err := strconv.ParseInt(v["[SSH2] Port"], 16, 32); err == nil && n != 22 {
		port = int(n)
	}
	return ImportConn{Source: "securecrt", Folder: folder, Name: name, Host: host, Port: port, Protocol: proto, Username: v["Username"]}, true
}

// parseSecureCRT reads one session file, or the whole Sessions folder (dir).
func parseSecureCRT(path string, b []byte, name string) ([]ImportConn, error) {
	if b != nil {
		if ic, ok := secureCRTSession(strings.TrimSuffix(filepath.Base(name), filepath.Ext(name)), "", b); ok {
			return []ImportConn{ic}, nil
		}
		return nil, errors.New("not a SecureCRT session (.ini with S:\"Hostname\")")
	}
	var out []ImportConn
	err := filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".ini") || strings.HasPrefix(d.Name(), "__") || strings.EqualFold(d.Name(), "Default.ini") {
			return nil
		}
		c, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(path, filepath.Dir(p))
		if rel == "." {
			rel = ""
		}
		if ic, ok := secureCRTSession(strings.TrimSuffix(d.Name(), filepath.Ext(d.Name())), filepath.ToSlash(rel), c); ok {
			out = append(out, ic)
		}
		return nil
	})
	return out, err
}

// ---------------- WinSCP ----------------
// [Sessions\Folder/My%20server]  HostName=  UserName=  PortNumber=  FSProtocol=  Password=(scrambled)

func parseWinSCP(b []byte) ([]ImportConn, error) {
	var out []ImportConn
	var cur *ImportConn
	flush := func() {
		if cur != nil && cur.Host != "" {
			out = append(out, *cur)
		}
		cur = nil
	}
	scrambled := ""
	for _, l := range strings.Split(strings.ReplaceAll(string(b), "\r", ""), "\n") {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, "[") {
			if cur != nil && scrambled != "" {
				cur.Password = winscpPassword(cur.Host, cur.Username, scrambled)
			}
			flush()
			scrambled = ""
			sec := strings.Trim(l, "[]")
			if name, ok := strings.CutPrefix(sec, `Sessions\`); ok && name != "Default%20Settings" {
				name, _ = url.PathUnescape(name)
				folder, base := "", name
				if i := strings.LastIndex(name, "/"); i >= 0 {
					folder, base = name[:i], name[i+1:]
				}
				cur = &ImportConn{Source: "winscp", Folder: folder, Name: base, Protocol: "sftp"}
			}
			continue
		}
		k, v, ok := strings.Cut(l, "=")
		if cur == nil || !ok {
			continue
		}
		switch k {
		case "HostName":
			cur.Host = v
		case "UserName":
			cur.Username, _ = url.PathUnescape(v)
		case "PortNumber":
			cur.Port, _ = strconv.Atoi(v)
		case "FSProtocol":
			cur.Protocol = map[string]string{"0": "sftp", "1": "sftp", "2": "sftp", "5": "ftp"}[v] // SCP is opened as SFTP
		case "Password":
			scrambled = v
		}
	}
	if cur != nil && scrambled != "" {
		cur.Password = winscpPassword(cur.Host, cur.Username, scrambled)
	}
	flush()
	if out == nil && !strings.Contains(string(b), `[Sessions\`) {
		return nil, errors.New(`not a WinSCP configuration (WinSCP.ini with [Sessions\…])`)
	}
	return out, nil
}

// winscpPassword undoes WinSCP's password scrambling (not encryption: a fixed
// xor with 0xA3, with the user and host in front). "" when it doesn't fit.
func winscpPassword(host, user, hex string) string {
	digits := make([]byte, 0, len(hex))
	for _, c := range strings.ToUpper(hex) {
		i := strings.IndexRune("0123456789ABCDEF", c)
		if i < 0 {
			return ""
		}
		digits = append(digits, byte(i))
	}
	next := func() int {
		if len(digits) < 2 {
			return -1
		}
		v := ^((int(digits[0])<<4 + int(digits[1])) ^ 0xA3) & 0xFF
		digits = digits[2:]
		return v
	}
	flag := next()
	length := flag
	if flag == 0xFF {
		next()
		length = next()
	}
	skip := next()
	if length < 0 || skip < 0 || skip*2 > len(digits) {
		return ""
	}
	digits = digits[skip*2:]
	clear := make([]byte, 0, length)
	for i := 0; i < length; i++ {
		c := next()
		if c < 0 {
			return ""
		}
		clear = append(clear, byte(c))
	}
	s := string(clear)
	if flag == 0xFF {
		s, _ = strings.CutPrefix(s, user+host)
	}
	return s
}

// ---------------- 📤 shared by a teammate ----------------
// A file made with "📤 Export for a teammate": the connections without passwords or key files.

func parseQSShare(b []byte) ([]ImportConn, error) {
	var f struct {
		Version int `json:"quietsignal_connections"`
		Items   []struct {
			Name, Project, Host, Protocol, URL, Username, Env, Notes string
			Port                                                     int
			Extra                                                    map[string]string
		} `json:"items"`
	}
	if err := json.Unmarshal(b, &f); err != nil || f.Version == 0 {
		return nil, errors.New("not a QuietSignal connections file")
	}
	var out []ImportConn
	for _, it := range f.Items {
		if it.Host == "" && it.URL == "" {
			continue
		}
		ex := map[string]string{}
		for k, v := range it.Extra {
			if !reSecretKey.MatchString(k) {
				ex[k] = v
			}
		}
		if it.Notes != "" {
			ex["notes"] = it.Notes
		}
		if it.URL != "" {
			ex["url"] = it.URL
		}
		out = append(out, ImportConn{Source: "quietsignal", Folder: it.Project, Name: it.Name, Host: it.Host, Port: it.Port, Protocol: it.Protocol, Username: it.Username, Env: it.Env, Extra: ex})
	}
	return out, nil
}

var reSecretKey = regexp.MustCompile(`(?i)pass|secret|token|pwd`)
