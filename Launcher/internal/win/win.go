//go:build windows

// Package win reúne as poucas chamadas da API do Windows que o Lyzard usa
// (bandeja, menus, registro, atalhos, Job Object). Só biblioteca padrão.
package win

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	pMessageBoxW            = user32.NewProc("MessageBoxW")
	pRegisterClassExW       = user32.NewProc("RegisterClassExW")
	pCreateWindowExW        = user32.NewProc("CreateWindowExW")
	pDefWindowProcW         = user32.NewProc("DefWindowProcW")
	pGetMessageW            = user32.NewProc("GetMessageW")
	pTranslateMessage       = user32.NewProc("TranslateMessage")
	pDispatchMessageW       = user32.NewProc("DispatchMessageW")
	pPostMessageW           = user32.NewProc("PostMessageW")
	pPostQuitMessage        = user32.NewProc("PostQuitMessage")
	pDestroyWindow          = user32.NewProc("DestroyWindow")
	pFindWindowW            = user32.NewProc("FindWindowW")
	pCreatePopupMenu        = user32.NewProc("CreatePopupMenu")
	pAppendMenuW            = user32.NewProc("AppendMenuW")
	pSetMenuDefaultItem     = user32.NewProc("SetMenuDefaultItem")
	pTrackPopupMenu         = user32.NewProc("TrackPopupMenu")
	pDestroyMenu            = user32.NewProc("DestroyMenu")
	pGetCursorPos           = user32.NewProc("GetCursorPos")
	pSetForegroundWindow    = user32.NewProc("SetForegroundWindow")
	pRegisterWindowMessageW = user32.NewProc("RegisterWindowMessageW")
	pLoadIconW              = user32.NewProc("LoadIconW")

	pShellNotifyIconW = shell32.NewProc("Shell_NotifyIconW")
	pShellExecuteW    = shell32.NewProc("ShellExecuteW")
	pExtractIconExW   = shell32.NewProc("ExtractIconExW")

	pCreateMutexW              = kernel32.NewProc("CreateMutexW")
	pOpenMutexW                = kernel32.NewProc("OpenMutexW")
	pGetModuleHandleW          = kernel32.NewProc("GetModuleHandleW")
	pCreateJobObjectW          = kernel32.NewProc("CreateJobObjectW")
	pSetInformationJobObject   = kernel32.NewProc("SetInformationJobObject")
	pAssignProcessToJobObject  = kernel32.NewProc("AssignProcessToJobObject")
	pTerminateJobObject        = kernel32.NewProc("TerminateJobObject")
	pOpenProcess               = kernel32.NewProc("OpenProcess")

	pRegCreateKeyExW  = advapi32.NewProc("RegCreateKeyExW")
	pRegOpenKeyExW    = advapi32.NewProc("RegOpenKeyExW")
	pRegSetValueExW   = advapi32.NewProc("RegSetValueExW")
	pRegQueryValueExW = advapi32.NewProc("RegQueryValueExW")
	pRegDeleteValueW  = advapi32.NewProc("RegDeleteValueW")
	pRegDeleteKeyW    = advapi32.NewProc("RegDeleteKeyW")
	pRegCloseKey      = advapi32.NewProc("RegCloseKey")
)

// Constantes usadas pelos dois programas.
const (
	WM_NULL            = 0x0000
	WM_DESTROY         = 0x0002
	WM_CLOSE           = 0x0010
	WM_QUERYENDSESSION = 0x0011
	WM_ENDSESSION      = 0x0016
	WM_COMMAND         = 0x0111
	WM_LBUTTONUP       = 0x0202
	WM_LBUTTONDBLCLK   = 0x0203
	WM_RBUTTONUP       = 0x0205
	WM_APP             = 0x8000
	NIN_BALLOONUSERCLICK = 0x0405

	MB_OK          = 0x0
	MB_YESNO       = 0x4
	MB_ICONERROR   = 0x10
	MB_ICONQUESTION = 0x20
	MB_ICONWARNING = 0x30
	MB_ICONINFO    = 0x40
	MB_SETFOREGROUND = 0x10000
	MB_TOPMOST     = 0x40000
	IDYES          = 6

	MF_STRING    = 0x0
	MF_GRAYED    = 0x1
	MF_CHECKED   = 0x8
	MF_SEPARATOR = 0x800

	NIIF_INFO    = 0x1
	NIIF_WARNING = 0x2

	CREATE_NO_WINDOW = 0x08000000
	HKCU             = 0x80000001
)

// U converte uma string Go para UTF-16 (ponteiro para a API).
func U(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }
func up(s string) uintptr { return uintptr(unsafe.Pointer(U(s))) }

// MessageBox mostra uma caixa de diálogo e devolve o botão clicado.
func MessageBox(text, title string, flags uintptr) int {
	r, _, _ := pMessageBoxW.Call(0, up(text), up(title), flags|MB_SETFOREGROUND|MB_TOPMOST)
	return int(r)
}

// Open abre uma URL, pasta ou arquivo com o programa padrão.
func Open(target string) {
	pShellExecuteW.Call(0, up("open"), up(target), 0, 0, 1)
}

// ---------------- instância única ----------------

// SingleInstance cria o mutex nomeado; false = já existe outra instância.
func SingleInstance(name string) (bool, syscall.Handle) {
	h, _, err := pCreateMutexW.Call(0, 0, up(name))
	if h == 0 {
		return true, 0
	}
	if errors.Is(err, syscall.Errno(183)) { // ERROR_ALREADY_EXISTS
		syscall.CloseHandle(syscall.Handle(h))
		return false, 0
	}
	return true, syscall.Handle(h)
}

// MutexExists diz se outra instância ainda está viva.
func MutexExists(name string) bool {
	h, _, _ := pOpenMutexW.Call(0x00100000, 0, up(name)) // SYNCHRONIZE
	if h == 0 {
		return false
	}
	syscall.CloseHandle(syscall.Handle(h))
	return true
}

// FindWindow procura a janela oculta de outra instância pela classe.
func FindWindow(class string) uintptr {
	h, _, _ := pFindWindowW.Call(up(class), 0)
	return h
}

// PostMessage envia uma mensagem assíncrona para uma janela.
func PostMessage(hwnd uintptr, msg uint32, w, l uintptr) {
	pPostMessageW.Call(hwnd, uintptr(msg), w, l)
}

// ---------------- janela oculta + loop de mensagens ----------------

type wndClassEx struct {
	CbSize        uint32
	Style         uint32
	LpfnWndProc   uintptr
	CbClsExtra    int32
	CbWndExtra    int32
	HInstance     uintptr
	HIcon         uintptr
	HCursor       uintptr
	HbrBackground uintptr
	LpszMenuName  *uint16
	LpszClassName *uint16
	HIconSm       uintptr
}

type point struct{ X, Y int32 }

type msg struct {
	HWnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
	private uint32
}

// WndProc é a função que trata as mensagens da janela; devolva (resultado, true) para consumir.
type WndProc func(hwnd uintptr, msg uint32, wparam, lparam uintptr) (uintptr, bool)

// CreateHiddenWindow cria uma janela de nível superior invisível (recebe WM_ENDSESSION e TaskbarCreated).
func CreateHiddenWindow(class string, proc WndProc) (uintptr, error) {
	hinst, _, _ := pGetModuleHandleW.Call(0)
	cb := syscall.NewCallback(func(hwnd, m, w, l uintptr) uintptr {
		if r, ok := proc(hwnd, uint32(m), w, l); ok {
			return r
		}
		r, _, _ := pDefWindowProcW.Call(hwnd, m, w, l)
		return r
	})
	wc := wndClassEx{LpfnWndProc: cb, HInstance: hinst, LpszClassName: U(class)}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if r, _, err := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); r == 0 {
		return 0, err
	}
	h, _, err := pCreateWindowExW.Call(0, up(class), up(class), 0, 0, 0, 0, 0, 0, 0, hinst, 0)
	if h == 0 {
		return 0, err
	}
	return h, nil
}

// RunLoop roda o loop de mensagens até PostQuitMessage.
func RunLoop() {
	var m msg
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			return
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func DestroyWindow(h uintptr) { pDestroyWindow.Call(h) }
func PostQuit()               { pPostQuitMessage.Call(0) }

// RegisterWindowMessage registra uma mensagem global (ex.: "TaskbarCreated").
func RegisterWindowMessage(name string) uint32 {
	r, _, _ := pRegisterWindowMessageW.Call(up(name))
	return uint32(r)
}

// ---------------- ícone da bandeja ----------------

type guid struct {
	a    uint32
	b, c uint16
	d    [8]byte
}

type notifyIconData struct {
	CbSize           uint32
	HWnd             uintptr
	UID              uint32
	UFlags           uint32
	UCallbackMessage uint32
	HIcon            uintptr
	SzTip            [128]uint16
	DwState          uint32
	DwStateMask      uint32
	SzInfo           [256]uint16
	UVersion         uint32
	SzInfoTitle      [64]uint16
	DwInfoFlags      uint32
	GuidItem         guid
	HBalloonIcon     uintptr
}

// Tray representa o ícone perto do relógio.
type Tray struct {
	hwnd     uintptr
	callback uint32
	icon     uintptr
}

func copyUTF16(dst []uint16, s string) {
	u, _ := syscall.UTF16FromString(s)
	if len(u) > len(dst) {
		u = append(u[:len(dst)-1], 0)
	}
	copy(dst, u)
}

// AppIcon pega o ícone pequeno embutido no próprio .exe (ou o ícone padrão do Windows).
func AppIcon() uintptr {
	exe, _ := os.Executable()
	var small uintptr
	pExtractIconExW.Call(up(exe), 0, 0, uintptr(unsafe.Pointer(&small)), 1)
	if small == 0 {
		small, _, _ = pLoadIconW.Call(0, 32512) // IDI_APPLICATION
	}
	return small
}

// NewTray adiciona o ícone; callback é a mensagem enviada à janela ao clicar.
func NewTray(hwnd uintptr, callback uint32, tip string) *Tray {
	t := &Tray{hwnd: hwnd, callback: callback, icon: AppIcon()}
	t.Add(tip)
	return t
}

func (t *Tray) data() notifyIconData {
	var d notifyIconData
	d.CbSize = uint32(unsafe.Sizeof(d))
	d.HWnd = t.hwnd
	d.UID = 1
	return d
}

// Add (re)coloca o ícone — também usado quando o Explorer reinicia.
func (t *Tray) Add(tip string) {
	d := t.data()
	d.UFlags = 0x1 | 0x2 | 0x4 // NIF_MESSAGE | NIF_ICON | NIF_TIP
	d.UCallbackMessage = t.callback
	d.HIcon = t.icon
	copyUTF16(d.SzTip[:], tip)
	pShellNotifyIconW.Call(0, uintptr(unsafe.Pointer(&d))) // NIM_ADD
}

// SetTip troca o texto que aparece ao passar o mouse.
func (t *Tray) SetTip(tip string) {
	d := t.data()
	d.UFlags = 0x4
	copyUTF16(d.SzTip[:], tip)
	pShellNotifyIconW.Call(1, uintptr(unsafe.Pointer(&d))) // NIM_MODIFY
}

// Notify mostra uma notificação do Windows saindo do ícone.
func (t *Tray) Notify(title, text string, warning bool) {
	d := t.data()
	d.UFlags = 0x10 // NIF_INFO
	copyUTF16(d.SzInfoTitle[:], title)
	copyUTF16(d.SzInfo[:], text)
	d.DwInfoFlags = NIIF_INFO
	if warning {
		d.DwInfoFlags = NIIF_WARNING
	}
	pShellNotifyIconW.Call(1, uintptr(unsafe.Pointer(&d)))
}

// Remove tira o ícone da bandeja.
func (t *Tray) Remove() {
	d := t.data()
	pShellNotifyIconW.Call(2, uintptr(unsafe.Pointer(&d))) // NIM_DELETE
}

// MenuItem descreve uma linha do menu do botão direito.
type MenuItem struct {
	ID        uintptr
	Text      string
	Checked   bool
	Disabled  bool
	Default   bool
	Separator bool
}

// ShowMenu abre o menu no cursor e devolve o ID escolhido (0 = nada).
func ShowMenu(hwnd uintptr, items []MenuItem) uintptr {
	h, _, _ := pCreatePopupMenu.Call()
	if h == 0 {
		return 0
	}
	defer pDestroyMenu.Call(h)
	for _, it := range items {
		if it.Separator {
			pAppendMenuW.Call(h, MF_SEPARATOR, 0, 0)
			continue
		}
		var f uintptr = MF_STRING
		if it.Checked {
			f |= MF_CHECKED
		}
		if it.Disabled {
			f |= MF_GRAYED
		}
		pAppendMenuW.Call(h, f, it.ID, up(it.Text))
		if it.Default {
			pSetMenuDefaultItem.Call(h, it.ID, 0)
		}
	}
	var p point
	pGetCursorPos.Call(uintptr(unsafe.Pointer(&p)))
	pSetForegroundWindow.Call(hwnd)
	// TPM_RIGHTBUTTON | TPM_NONOTIFY | TPM_RETURNCMD
	r, _, _ := pTrackPopupMenu.Call(h, 0x2|0x80|0x100, uintptr(p.X), uintptr(p.Y), 0, hwnd, 0)
	pPostMessageW.Call(hwnd, WM_NULL, 0, 0)
	return r
}

// ---------------- registro (HKEY_CURRENT_USER) ----------------

// RegSetString grava um valor texto, criando a chave se preciso.
func RegSetString(path, name, value string) error {
	var k syscall.Handle
	if r, _, _ := pRegCreateKeyExW.Call(HKCU, up(path), 0, 0, 0, 0x20006, 0, uintptr(unsafe.Pointer(&k)), 0); r != 0 {
		return syscall.Errno(r)
	}
	defer pRegCloseKey.Call(uintptr(k))
	u, _ := syscall.UTF16FromString(value)
	if r, _, _ := pRegSetValueExW.Call(uintptr(k), up(name), 0, 1, uintptr(unsafe.Pointer(&u[0])), uintptr(len(u)*2)); r != 0 {
		return syscall.Errno(r)
	}
	return nil
}

// RegSetDWord grava um número (ex.: NoModify).
func RegSetDWord(path, name string, v uint32) error {
	var k syscall.Handle
	if r, _, _ := pRegCreateKeyExW.Call(HKCU, up(path), 0, 0, 0, 0x20006, 0, uintptr(unsafe.Pointer(&k)), 0); r != 0 {
		return syscall.Errno(r)
	}
	defer pRegCloseKey.Call(uintptr(k))
	if r, _, _ := pRegSetValueExW.Call(uintptr(k), up(name), 0, 4, uintptr(unsafe.Pointer(&v)), 4); r != 0 {
		return syscall.Errno(r)
	}
	return nil
}

// RegGetString lê um valor texto ("" se não existir).
func RegGetString(path, name string) string {
	var k syscall.Handle
	if r, _, _ := pRegOpenKeyExW.Call(HKCU, up(path), 0, 0x20019, uintptr(unsafe.Pointer(&k))); r != 0 {
		return ""
	}
	defer pRegCloseKey.Call(uintptr(k))
	var typ, size uint32
	if r, _, _ := pRegQueryValueExW.Call(uintptr(k), up(name), 0, uintptr(unsafe.Pointer(&typ)), 0, uintptr(unsafe.Pointer(&size))); r != 0 || size == 0 {
		return ""
	}
	buf := make([]uint16, size/2+1)
	if r, _, _ := pRegQueryValueExW.Call(uintptr(k), up(name), 0, uintptr(unsafe.Pointer(&typ)), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size))); r != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

// RegDeleteValue apaga um valor (sem erro se não existir).
func RegDeleteValue(path, name string) {
	var k syscall.Handle
	if r, _, _ := pRegOpenKeyExW.Call(HKCU, up(path), 0, 0x20006, uintptr(unsafe.Pointer(&k))); r != 0 {
		return
	}
	defer pRegCloseKey.Call(uintptr(k))
	pRegDeleteValueW.Call(uintptr(k), up(name))
}

// RegDeleteKey apaga uma chave sem subchaves.
func RegDeleteKey(path string) { pRegDeleteKeyW.Call(HKCU, up(path)) }

// ---------------- iniciar com o Windows ----------------

const runKey = `Software\Microsoft\Windows\CurrentVersion\Run`
const RunValue = "Lyzard Streaming"

// AutoStartEnabled diz se o Lyzard está em "iniciar com o Windows" apontando para este .exe.
func AutoStartEnabled(exe string) bool {
	v := RegGetString(runKey, RunValue)
	return v != "" && strings.Contains(strings.ToLower(v), strings.ToLower(exe))
}

// SetAutoStart liga/desliga o início automático.
func SetAutoStart(exe string, on bool) error {
	if !on {
		RegDeleteValue(runKey, RunValue)
		return nil
	}
	return RegSetString(runKey, RunValue, `"`+exe+`" --autostart`)
}

// ---------------- atalhos (.lnk) ----------------

func psQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

// HiddenCommand prepara um processo sem janela de console.
func HiddenCommand(name string, args ...string) *exec.Cmd {
	c := exec.Command(name, args...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: CREATE_NO_WINDOW}
	return c
}

func powershell(script string) error {
	return HiddenCommand("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script).Run()
}

// ShortcutPlaces: "Desktop" (área de trabalho) e/ou "Programs" (menu Iniciar).
func CreateShortcuts(exe, name string, places ...string) error {
	var b strings.Builder
	b.WriteString("$ErrorActionPreference='Stop'; $w=New-Object -ComObject WScript.Shell; ")
	for _, p := range places {
		b.WriteString("$s=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('" + p + "')) " + psQuote(name+".lnk") + ")); ")
		b.WriteString("$s.TargetPath=" + psQuote(exe) + "; $s.WorkingDirectory=" + psQuote(filepath.Dir(exe)) + "; $s.IconLocation=" + psQuote(exe+",0") + "; $s.Description='Lyzard Streaming'; $s.Save(); ")
	}
	return powershell(b.String())
}

// RemoveShortcuts apaga os atalhos criados pelo Lyzard.
func RemoveShortcuts(name string, places ...string) {
	var b strings.Builder
	for _, p := range places {
		b.WriteString("Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('" + p + "')) " + psQuote(name+".lnk") + ") -ErrorAction SilentlyContinue; ")
	}
	powershell(b.String())
}

// ---------------- Job Object (fecha o Node e o túnel junto com o app) ----------------

type ioCounters struct{ a, b, c, d, e, f uint64 }
type basicLimit struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}
type extendedLimit struct {
	Basic                 basicLimit
	Io                    ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

// Job agrupa o Node e tudo que ele abre: se o app fechar (ou travar), tudo fecha junto.
type Job struct{ h uintptr }

func NewJob() *Job {
	h, _, _ := pCreateJobObjectW.Call(0, 0)
	if h == 0 {
		return &Job{}
	}
	var info extendedLimit
	info.Basic.LimitFlags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	pSetInformationJobObject.Call(h, 9, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
	return &Job{h: h}
}

// Assign coloca o processo (pelo PID) no grupo.
func (j *Job) Assign(pid int) {
	if j.h == 0 {
		return
	}
	p, _, _ := pOpenProcess.Call(0x0100|0x0001, 0, uintptr(pid)) // PROCESS_SET_QUOTA | PROCESS_TERMINATE
	if p == 0 {
		return
	}
	defer syscall.CloseHandle(syscall.Handle(p))
	pAssignProcessToJobObject.Call(j.h, p)
}

// Kill encerra à força tudo o que está no grupo.
func (j *Job) Kill() {
	if j.h != 0 {
		pTerminateJobObject.Call(j.h, 1)
	}
}
