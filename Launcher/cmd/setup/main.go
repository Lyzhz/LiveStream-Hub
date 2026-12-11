//go:build windows

// Lyzard-Setup.exe — instala o Lyzard Streaming na pasta do usuário (sem administrador),
// cria atalhos, registra em "Aplicativos instalados" e abre o app.
// Ao atualizar, mantém Server\.env, Server\data e os registros.
package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"lyzard/launcher/internal/win"
)

//go:embed payload.zip
var payload []byte

//go:embed version.txt
var version string

const (
	appName      = "Lyzard Streaming"
	mutexName    = `Local\LyzardStreamingLauncher`
	uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\LyzardStreaming`
)

func main() {
	version = strings.TrimSpace(version)
	dest := win.RegGetString(uninstallKey, "InstallLocation")
	update := dest != "" && exists(filepath.Join(dest, "Lyzard.exe"))
	if !update {
		dest = filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", appName)
	}

	text := fmt.Sprintf("Instalar o %s %s em:\n%s\n\nNão precisa de administrador. Ocupa cerca de 120 MB (o Node.js já vem junto).", appName, version, dest)
	if update {
		text = fmt.Sprintf("Atualizar o %s para a versão %s?\n\nSuas chaves (.env), configurações, mídias e registros são mantidos.", appName, version)
	}
	if win.MessageBox(text, "Instalar "+appName, win.MB_YESNO|win.MB_ICONQUESTION) != win.IDYES {
		return
	}

	// fecha o app se estiver aberto
	if win.MutexExists(mutexName) {
		if exe := filepath.Join(dest, "Lyzard.exe"); exists(exe) {
			win.HiddenCommand(exe, "--quit").Run()
		}
		for i := 0; i < 200 && win.MutexExists(mutexName); i++ {
			time.Sleep(100 * time.Millisecond)
		}
		if win.MutexExists(mutexName) {
			win.MessageBox("O Lyzard ainda está aberto. Clique com o botão direito no ícone perto do relógio → Sair, e rode o instalador de novo.", appName, win.MB_ICONWARNING)
			return
		}
	}

	if err := extract(dest); err != nil {
		win.MessageBox("A instalação falhou: "+err.Error()+"\n\nSe o antivírus bloqueou, libere a pasta e tente de novo.", appName, win.MB_ICONERROR)
		return
	}

	exe := filepath.Join(dest, "Lyzard.exe")
	win.CreateShortcuts(exe, appName, "Programs", "Desktop")
	win.RegSetString(uninstallKey, "DisplayName", appName)
	win.RegSetString(uninstallKey, "DisplayVersion", version)
	win.RegSetString(uninstallKey, "Publisher", "Lyzard")
	win.RegSetString(uninstallKey, "DisplayIcon", exe+",0")
	win.RegSetString(uninstallKey, "InstallLocation", dest)
	win.RegSetString(uninstallKey, "UninstallString", `"`+exe+`" --uninstall`)
	win.RegSetDWord(uninstallKey, "NoModify", 1)
	win.RegSetDWord(uninstallKey, "NoRepair", 1)
	win.RegSetDWord(uninstallKey, "EstimatedSize", 120*1024)

	if !update { // numa atualização, mantém a escolha que já existe
		if win.MessageBox("Abrir o Lyzard automaticamente quando o Windows iniciar?\n\nEle fica só no ícone perto do relógio, sem abrir janela. Dá para mudar depois no menu do ícone.", appName, win.MB_YESNO|win.MB_ICONQUESTION) == win.IDYES {
			win.SetAutoStart(exe, true)
		} else {
			win.SetAutoStart(exe, false)
		}
	}

	c := win.HiddenCommand(exe)
	c.Dir = dest
	c.Start()
	msg := "Pronto! O Lyzard está abrindo no navegador.\n\nEle fica no ícone perto do relógio: clique para abrir o painel, botão direito para mais opções."
	if update {
		msg = "Atualizado! O Lyzard está abrindo de novo."
	}
	win.MessageBox(msg, appName, win.MB_ICONINFO)
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

// keep: arquivos do usuário que nunca são sobrescritos numa atualização.
func keep(rel string) bool {
	r := strings.ToLower(filepath.ToSlash(rel))
	return r == "server/.env" || strings.HasPrefix(r, "server/data/") || strings.HasPrefix(r, "server/logs/")
}

func extract(dest string) error {
	zr, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return err
	}
	cleanDest := filepath.Clean(dest) + string(os.PathSeparator)
	for _, f := range zr.File {
		target := filepath.Join(dest, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(target, cleanDest) { // nada fora da pasta
			continue
		}
		if keep(f.Name) && exists(target) {
			continue
		}
		if f.FileInfo().IsDir() {
			os.MkdirAll(target, 0o755)
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		if err := writeFile(f, target); err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
	}
	return nil
}

func writeFile(f *zip.File, target string) error {
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	tmp := target + ".novo"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, rc); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	os.Remove(target)
	return os.Rename(tmp, target)
}
