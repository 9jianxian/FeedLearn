#requires -Version 7.0
# Optional interactive smoke check. Only address the isolated child created by smoke.ps1.
function Initialize-FeedLearnWindowProbe {
    if (!('FeedLearnWindowProbe' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FeedLearnWindowProbe {
    [StructLayout(LayoutKind.Sequential)]
    struct IconId { public uint size; public IntPtr window; public uint id; public Guid guid; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }
    delegate bool Visitor(IntPtr h, IntPtr context);
    [DllImport("user32")] static extern bool EnumWindows(Visitor visit, IntPtr context);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int len);
    [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr h, int mode);
    [DllImport("user32")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32")] static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
    public static bool RequestClose(IntPtr h) { return PostMessageW(h, 0x112, (IntPtr)0xf060, IntPtr.Zero); }
    public static bool Hidden(IntPtr h) { return !IsWindowVisible(h); }
    [DllImport("shell32")] static extern int Shell_NotifyIconGetRect(ref IconId icon, out Rect rect);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct IconData {
        public uint size; public IntPtr window; public uint id, flags, message; public IntPtr icon;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string tip;
        public uint state, mask;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string info;
        public uint version;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=64)] public string title;
        public uint infoFlags; public Guid guid; public IntPtr balloon;
    }
    [DllImport("shell32", CharSet=CharSet.Unicode)] static extern bool Shell_NotifyIconW(uint action, ref IconData data);
    public static bool Registered(IntPtr h) {
        var data = new IconData { size = (uint)Marshal.SizeOf<IconData>(), window = h, id = 1 };
        return Shell_NotifyIconW(1, ref data);
    }
    public static string Inspect(uint pid) {
        var status = "unavailable";
        EnumWindows((h, unused) => {
            uint owner;
            GetWindowThreadProcessId(h, out owner);
            if (owner == pid && Registered(h)) {
                status = "registered, rectangle: " + Tray(h);
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return status;
    }
    public static IntPtr Find(uint pid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, unused) => {
            uint owner;
            GetWindowThreadProcessId(h, out owner);
            if (owner != pid) return true;
            var text = new StringBuilder(100);
            GetWindowText(h, text, text.Capacity);
            if (text.ToString() != "FeedLearn") return true;
            found = h;
            return false;
        }, IntPtr.Zero);
        return found;
    }
    public static bool Minimize(IntPtr h) { return ShowWindowAsync(h, 7); } // SW_SHOWMINNOACTIVE
    public static bool OnTaskbar(IntPtr h) { return IsIconic(h) && IsWindowVisible(h); }
    public static bool Tray(IntPtr h) {
        var id = new IconId { size = (uint)Marshal.SizeOf<IconId>(), window = h, id = 1 };
        Rect rect;
        return Shell_NotifyIconGetRect(ref id, out rect) >= 0 && rect.right > rect.left && rect.bottom > rect.top;
    }
}
'@
    }
}
function Test-FeedLearnMinimize([Diagnostics.Process]$Child) {
    if ($Child.HasExited) { throw 'Test process exited before minimizing' }
    Initialize-FeedLearnWindowProbe
    $handle = [FeedLearnWindowProbe]::Find($Child.Id)
    if ($handle -eq [IntPtr]::Zero -or ![FeedLearnWindowProbe]::Minimize($handle)) {
        throw 'No interactive FeedLearn window to minimize'
    }
    Start-Sleep -Milliseconds 900
    if ($Child.HasExited -or ![FeedLearnWindowProbe]::OnTaskbar($handle)) {
        throw 'FeedLearn hid its minimized window'
    }
    $tray = [FeedLearnWindowProbe]::Inspect($Child.Id)
    Write-Host "PASS minimized window remains visible. Tray: $tray"
    if (![FeedLearnWindowProbe]::RequestClose($handle)) { throw 'Unable to request close to tray' }
    Start-Sleep -Milliseconds 850
    if ($Child.HasExited) { throw 'Close to tray exited the test process' }
    $hidden = [FeedLearnWindowProbe]::Hidden($handle)
    if ($hidden -ne ($tray -ne 'unavailable')) { throw "Unexpected window state after closing. Tray: $tray, hidden: $hidden" }
    Write-Host "PASS close to tray hidden: $hidden"
    # After the ten-second tray check, NSH can have two windows with the same
    # title. The first matching handle may now belong to a hidden helper.
    Start-Sleep -Seconds 11
    $Child.Refresh()
    if ($Child.HasExited) { throw 'FeedLearn exited while minimized' }
    $main = $Child.MainWindowHandle
    $tray = [FeedLearnWindowProbe]::Inspect($Child.Id)
    $taskbar = $main -ne [IntPtr]::Zero -and [FeedLearnWindowProbe]::OnTaskbar($main)
    if (!$taskbar -and $tray -eq 'unavailable') { throw 'No taskbar or tray entry after tray check' }
    Write-Host "PASS after tray check. Taskbar: $taskbar. Tray: $tray"
}
