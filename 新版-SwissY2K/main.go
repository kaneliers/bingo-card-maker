// 关键词 Bingo 卡片生成器
//
// 一个单文件的 Windows 桌面程序：内置本地 HTTP 服务提供页面，
// 用系统自带的 WebView2 显示界面，可离线生成并导出 Bingo 卡片。
package main

import (
	"embed"
	"encoding/base64"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	webview "github.com/jchv/go-webview2"
)

//go:embed web
var webFS embed.FS

const appTitle = "关键词 Bingo 卡片生成器"

// 用户数据目录：%LOCALAPPDATA%\BingoCardMaker
func dataDir() string {
	base, err := os.UserCacheDir()
	if err != nil || base == "" {
		base = os.TempDir()
	}
	dir := filepath.Join(base, "BingoCardMaker")
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

// 导出目录：桌面下的 Bingo导出
func exportDir() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = dataDir()
	}
	dir := filepath.Join(home, "Desktop", "Bingo导出")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return dataDir()
	}
	return dir
}

func main() {
	log.SetFlags(0)

	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{Handler: http.FileServer(http.FS(sub))}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	url := fmt.Sprintf("http://%s/", ln.Addr().String())
	dir := dataDir()
	settingsPath := filepath.Join(dir, "settings.json")

	w := webview.NewWithOptions(webview.WebViewOptions{
		Debug:    false,
		DataPath: filepath.Join(dir, "webview2"),
		WindowOptions: webview.WindowOptions{
			Title:  appTitle,
			Width:  1360,
			Height: 940,
			Center: true,
		},
	})
	defer w.Destroy()

	// 记住上次填的内容
	_ = w.Bind("nativeSaveSettings", func(data string) (string, error) {
		return "", os.WriteFile(settingsPath, []byte(data), 0o644)
	})
	_ = w.Bind("nativeLoadSettings", func() (string, error) {
		b, err := os.ReadFile(settingsPath)
		if err != nil {
			return "", nil
		}
		return string(b), nil
	})

	// 导出文件：页面把内容用 base64 传过来，写进桌面下的 Bingo导出
	_ = w.Bind("nativeSaveFile", func(name string, b64 string) (string, error) {
		safe := filepath.Base(strings.TrimSpace(name))
		if safe == "" || safe == "." || safe == ".." || strings.ContainsAny(safe, `\/:*?"<>|`) {
			return "", fmt.Errorf("文件名不合法：%s", name)
		}
		data, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			return "", err
		}
		path := filepath.Join(exportDir(), safe)
		if err := os.WriteFile(path, data, 0o644); err != nil {
			return "", err
		}
		return path, nil
	})

	w.SetTitle(appTitle)
	w.SetSize(1360, 940, webview.HintNone)
	w.Navigate(url)
	w.Run()
}
