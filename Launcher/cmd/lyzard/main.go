//go:build windows

// Lyzard.exe — abre o servidor do Lyzard sem janela de console e fica no ícone perto do relógio.
// Reinicia o servidor quando o painel pede (código 75), religa sozinho se ele cair e
// encerra tudo (Node + túnel) com calma ao sair.
package main

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"lyzard/launcher/internal/win"
)

const (
	appName     = "Lyzard Streaming"
	mutexName   = `Local\LyzardStreamingLauncher`
	windowClass = "LyzardStreamingTray"
	restartCode = 75
	uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\LyzardStreaming`

	msgTray = win.WM_APP + 1 // clique no ícone
	msgOpen = win.WM_APP + 2 // outra instância pediu para abrir o painel
	msgDone = win.WM_APP + 3 // servidor terminou de encerrar (sair)

	idOpen = iota + 100
	idRestart
	idLogs
	idFolder
	idAutoStart
	idShortcut
	idQuit
)

func init() { runtime.LockOSThread() } // a janela e o loop de mensagens precisam da mesma thread

var (
	exePath, root, serverDir string
	port                     = "3333"
	hwnd                     uintptr
	tray                     *win.Tray
	job                      *win.Job
	taskbarCreated           uint32

	mu        sync.Mutex
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	state     = "iniciando" // iniciando | rodando | parado
	quitting  bool
	restartReq bool
	crashes   []time.Time
)

func main() {
	exePath, _ = os.Executable()
	exePath, _ = filepath.Abs(exePath)
	root = filepath.Dir(exePath)
	serverDir = filepath.Join(root, "Server")

	args := strings.Join(os.Args[1:], " ")
	switch {
	case strings.Contains(args, "--quit"):
		if h := win.FindWindow(windowClass); h != 0 {
			win.PostMessage(h, win.WM_CLOSE, 0, 0)
		}
		return
	case strings.Contains(args, "--uninstall"):
		uninstall()
		return
	}
	autostart := strings.Contains(args, "--autostart")

	ok, _ := win.SingleInstance(mutexName)
	if !ok { // já está rodando: só abre o painel
		if h := win.FindWindow(windowClass); h != 0 {
			win.PostMessage(h, msgOpen, 0, 0)
		}
		return
	}
	if _, err := os.Stat(filepath.Join(serverDir, "src", "index.js")); err != nil {
		win.MessageBox("Não encontrei a pasta Server ao lado do Lyzard.exe.\n\nO Lyzard.exe precisa ficar na pasta principal do Lyzard Streaming (junto de Server, Overlays e Branding).", appName, win.MB_ICONERROR)
		return
	}
	node := findNode()
	if node == "" {
		if win.MessageBox("O Node.js não foi encontrado.\n\nInstale a versão LTS (botão verde) e abra o Lyzard de novo. Abrir o site agora?", appName, win.MB_YESNO|win.MB_ICONWARNING) == win.IDYES {
			win.Open("https://nodejs.org")
		}
		return
	}
	ensureEnv()
	port = readPort()

	var err error
	taskbarCreated = win.RegisterWindowMessage("TaskbarCreated")
	hwnd, err = win.CreateHiddenWindow(windowClass, wndProc)
	if err != nil {
		win.MessageBox("Não consegui criar o ícone da bandeja: "+err.Error(), appName, win.MB_ICONERROR)
		return
	}
	tray = win.NewTray(hwnd, msgTray, appName+" — iniciando…")
	job = win.NewJob()

	if portBusy() {
		tray.Notify(appName, "Já tem um servidor do Lyzard aberto (talvez pelo .bat). Feche aquela janela preta e escolha “Reiniciar servidor” aqui.", true)
		setState("parado")
	} else {
		go supervise(node, !autostart)
		if autostart {
			tray.Notify(appName, "Rodando aqui perto do relógio. Clique no ícone para abrir o painel.", false)
		}
	}
	win.RunLoop()
	tray.Remove()
}

// ---------------- servidor ----------------

func findNode() string {
	if p := filepath.Join(root, "runtime", "node.exe"); exists(p) {
		return p
	}
	if p, err := exec.LookPath("node"); err == nil {
		return p
	}
	for _, p := range []string{os.Getenv("ProgramFiles") + `\nodejs\node.exe`, os.Getenv("LOCALAPPDATA") + `\Programs\nodejs\node.exe`} {
		if exists(p) {
			return p
		}
	}
	return ""
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

func ensureEnv() {
	env := filepath.Join(serverDir, ".env")
	if exists(env) {
		return
	}
	if b, err := os.ReadFile(filepath.Join(serverDir, ".env.example")); err == nil {
		os.WriteFile(env, b, 0o600)
	}
}

var portRe = regexp.MustCompile(`^\s*PORT\s*=\s*"?(\d{2,5})"?\s*$`)

func readPort() string {
	f, err := os.Open(filepath.Join(serverDir, ".env"))
	if err != nil {
		return "3333"
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	for s.Scan() {
		if m := portRe.FindStringSubmatch(s.Text()); m != nil {
			return m[1]
		}
	}
	return "3333"
}

func dashboardURL() string { return "http://localhost:" + port + "/dashboard" }

func portBusy() bool {
	c, err := net.DialTimeout("tcp", "127.0.0.1:"+port, 400*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

func waitAndOpen() {
	for i := 0; i < 60; i++ {
		if portBusy() {
			win.Open(dashboardURL())
			return
		}
		time.Sleep(500 * time.Millisecond)
	}
}

func logFile() io.WriteCloser {
	dir := filepath.Join(serverDir, "logs")
	os.MkdirAll(dir, 0o755)
	p := filepath.Join(dir, "console.log")
	if st, err := os.Stat(p); err == nil && st.Size() > 5<<20 {
		os.Rename(p, filepath.Join(dir, "console.old.log"))
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return nopCloser{io.Discard}
	}
	fmt.Fprintf(f, "\n==== %s — Lyzard.exe iniciou o servidor ====\n", time.Now().Format("2006-01-02 15:04:05"))
	return f
}

type nopCloser struct{ io.Writer }

func (nopCloser) Close() error { return nil }

func setState(s string) {
	mu.Lock()
	state = s
	mu.Unlock()
	tips := map[string]string{
		"iniciando": appName + " — iniciando…",
		"rodando":   appName + " — servidor rodando (porta " + port + ")",
		"parado":    appName + " — servidor parado",
	}
	tray.SetTip(tips[s])
}

// supervise sobe o Node e o mantém vivo até o usuário sair.
func supervise(node string, openPanel bool) {
	for {
		mu.Lock()
		if quitting {
			mu.Unlock()
			return
		}
		mu.Unlock()
		setState("iniciando")
		out := logFile()
		c := win.HiddenCommand(node, filepath.Join("src", "index.js"))
		c.Dir = serverDir
		c.Env = append(os.Environ(), "LYZARD_SUPERVISED=1", "LYZARD_LAUNCHER=1", "FORCE_COLOR=0")
		c.Stdout, c.Stderr = out, out
		in, _ := c.StdinPipe()
		if err := c.Start(); err != nil {
			out.Close()
			tray.Notify(appName, "Não consegui iniciar o servidor: "+err.Error(), true)
			setState("parado")
			return
		}
		job.Assign(c.Process.Pid)
		mu.Lock()
		cmd, stdin = c, in
		mu.Unlock()
		go func() {
			for i := 0; i < 60 && !portBusy(); i++ {
				time.Sleep(500 * time.Millisecond)
			}
			mu.Lock()
			alive := cmd == c
			mu.Unlock()
			if alive && portBusy() {
				setState("rodando")
				if openPanel {
					win.Open(dashboardURL())
				}
			}
		}()
		openPanel = false

		err := c.Wait()
		out.Close()
		code := c.ProcessState.ExitCode()
		mu.Lock()
		cmd, stdin = nil, nil
		q, rr := quitting, restartReq
		restartReq = false
		mu.Unlock()
		_ = err
		if q {
			win.PostMessage(hwnd, msgDone, 0, 0)
			return
		}
		if code == restartCode || rr {
			continue // reinício pedido pelo painel ou pelo menu
		}
		// caiu sozinho: tenta de novo, mas para se cair 3 vezes em 2 minutos
		now := time.Now()
		kept := crashes[:0]
		for _, t := range crashes {
			if now.Sub(t) < 2*time.Minute {
				kept = append(kept, t)
			}
		}
		crashes = append(kept, now)
		if len(crashes) >= 3 {
			setState("parado")
			tray.Notify(appName, "O servidor parou várias vezes seguidas. Clique aqui para ver os registros.", true)
			return
		}
		tray.Notify(appName, fmt.Sprintf("O servidor parou (código %d). Religando…", code), true)
		time.Sleep(3 * time.Second)
	}
}

// stopServer pede encerramento calmo (fecha o stdin) e força depois de alguns segundos.
func stopServer(wait time.Duration) {
	mu.Lock()
	c, in := cmd, stdin
	mu.Unlock()
	if c == nil {
		return
	}
	if in != nil {
		in.Close()
	}
	done := make(chan struct{})
	go func() {
		for {
			mu.Lock()
			gone := cmd != c
			mu.Unlock()
			if gone {
				close(done)
				return
			}
			time.Sleep(100 * time.Millisecond)
		}
	}()
	select {
	case <-done:
	case <-time.After(wait):
		job.Kill()
	}
}

func restartServer() {
	mu.Lock()
	running := cmd != nil
	s := state
	if running {
		restartReq = true
	}
	mu.Unlock()
	if running {
		go stopServer(6 * time.Second)
		return
	}
	if s == "parado" { // estava parado: sobe de novo
		if portBusy() {
			tray.Notify(appName, "A porta "+port+" ainda está ocupada por outro servidor do Lyzard. Feche a janela do .bat primeiro.", true)
			return
		}
		crashes = nil
		go supervise(findNode(), true)
	}
}

func quit() {
	mu.Lock()
	if quitting {
		mu.Unlock()
		return
	}
	quitting = true
	running := cmd != nil
	mu.Unlock()
	tray.SetTip(appName + " — encerrando…")
	if !running {
		win.DestroyWindow(hwnd)
		return
	}
	go func() {
		stopServer(6 * time.Second)
		time.Sleep(300 * time.Millisecond)
		win.PostMessage(hwnd, msgDone, 0, 0)
	}()
}

// ---------------- janela / menu ----------------

func wndProc(h uintptr, m uint32, w, l uintptr) (uintptr, bool) {
	switch m {
	case msgTray:
		switch uint32(l) {
		case win.WM_LBUTTONUP, win.WM_LBUTTONDBLCLK:
			openPanel()
		case win.NIN_BALLOONUSERCLICK:
			mu.Lock()
			s := state
			mu.Unlock()
			if s == "parado" {
				win.Open(filepath.Join(serverDir, "logs"))
			} else {
				openPanel()
			}
		case win.WM_RBUTTONUP:
			showMenu()
		}
		return 0, true
	case msgOpen:
		openPanel()
		return 0, true
	case msgDone:
		win.DestroyWindow(h)
		return 0, true
	case win.WM_CLOSE:
		quit()
		return 0, true
	case win.WM_QUERYENDSESSION:
		return 1, true
	case win.WM_ENDSESSION:
		if w != 0 { // Windows desligando: encerra o servidor antes
			mu.Lock()
			quitting = true
			mu.Unlock()
			stopServer(4 * time.Second)
		}
		return 0, true
	case win.WM_DESTROY:
		win.PostQuit()
		return 0, true
	}
	if taskbarCreated != 0 && m == taskbarCreated { // o Explorer reiniciou: põe o ícone de volta
		mu.Lock()
		s := state
		mu.Unlock()
		tray.Add(appName + " — " + s)
		return 0, true
	}
	return 0, false
}

func openPanel() {
	mu.Lock()
	s := state
	mu.Unlock()
	switch s {
	case "rodando":
		win.Open(dashboardURL())
	case "iniciando":
		go waitAndOpen()
	default:
		tray.Notify(appName, "O servidor está parado. Clique com o botão direito → Iniciar servidor.", true)
	}
}

func showMenu() {
	mu.Lock()
	s := state
	mu.Unlock()
	restartLabel := "Reiniciar servidor"
	if s == "parado" {
		restartLabel = "Iniciar servidor"
	}
	status := map[string]string{"iniciando": "Servidor iniciando…", "rodando": "Servidor rodando", "parado": "Servidor parado"}[s]
	auto := win.AutoStartEnabled(exePath)
	id := win.ShowMenu(hwnd, []win.MenuItem{
		{ID: 1, Text: status, Disabled: true},
		{Separator: true},
		{ID: idOpen, Text: "Abrir painel", Default: true, Disabled: s == "parado"},
		{ID: idRestart, Text: restartLabel},
		{Separator: true},
		{ID: idAutoStart, Text: "Iniciar com o Windows", Checked: auto},
		{ID: idShortcut, Text: "Criar atalho na área de trabalho"},
		{ID: idLogs, Text: "Abrir registros (logs)"},
		{ID: idFolder, Text: "Abrir pasta do Lyzard"},
		{Separator: true},
		{ID: idQuit, Text: "Sair (encerra o servidor)"},
	})
	switch id {
	case idOpen:
		openPanel()
	case idRestart:
		restartServer()
	case idAutoStart:
		if err := win.SetAutoStart(exePath, !auto); err != nil {
			tray.Notify(appName, "Não consegui mudar: "+err.Error(), true)
		} else if !auto {
			tray.Notify(appName, "Pronto: o Lyzard abre sozinho quando o Windows iniciar (sem abrir o painel).", false)
		}
	case idShortcut:
		go func() {
			if err := win.CreateShortcuts(exePath, appName, "Desktop"); err != nil {
				tray.Notify(appName, "Não consegui criar o atalho.", true)
			} else {
				tray.Notify(appName, "Atalho criado na área de trabalho.", false)
			}
		}()
	case idLogs:
		os.MkdirAll(filepath.Join(serverDir, "logs"), 0o755)
		win.Open(filepath.Join(serverDir, "logs"))
	case idFolder:
		win.Open(root)
	case idQuit:
		quit()
	}
}

// ---------------- desinstalar ----------------

func uninstall() {
	installed := win.RegGetString(uninstallKey, "InstallLocation")
	isInstalled := installed != "" && strings.EqualFold(filepath.Clean(installed), filepath.Clean(root))
	text := "Remover o Lyzard Streaming deste computador?\n\nSai do ícone da bandeja, tira os atalhos e o início automático."
	if isInstalled {
		text += "\n\nA pasta " + root + " será apagada, incluindo suas chaves (Server\\.env) e configurações. Faça um backup em Registros → Exportar se quiser guardar."
	}
	if win.MessageBox(text, "Desinstalar "+appName, win.MB_YESNO|win.MB_ICONQUESTION) != win.IDYES {
		return
	}
	if h := win.FindWindow(windowClass); h != 0 {
		win.PostMessage(h, win.WM_CLOSE, 0, 0)
		for i := 0; i < 100 && win.MutexExists(mutexName); i++ {
			time.Sleep(100 * time.Millisecond)
		}
	}
	win.SetAutoStart(exePath, false)
	win.RemoveShortcuts(appName, "Desktop", "Programs")
	if !isInstalled {
		win.MessageBox("Atalhos e início automático removidos. Os arquivos continuam em:\n"+root, appName, win.MB_ICONINFO)
		return
	}
	win.RegDeleteKey(uninstallKey)
	// apaga a pasta depois que este processo fechar
	c := win.HiddenCommand("cmd.exe", "/c", "ping 127.0.0.1 -n 3 >nul & rmdir /s /q \""+root+"\"")
	c.Dir = os.TempDir()
	c.Start()
}
