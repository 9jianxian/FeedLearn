#requires -Version 7.0
# Optional interactive smoke check. Only address the isolated child created by smoke.ps1.
function Test-FeedLearnMinimize([Diagnostics.Process]$Child) {
    if ($Child.HasExited) { throw 'Test process exited before minimizing' }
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
    [DllImport("shell32")] static extern int Shell_NotifyIconGetRect(ref IconId icon, out Rect rect);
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
    $handle = [FeedLearnWindowProbe]::Find($Child.Id)
    if ($handle -eq [IntPtr]::Zero -or ![FeedLearnWindowProbe]::Minimize($handle)) {
        throw 'No interactive FeedLearn window to minimize'
    }
    Start-Sleep -Milliseconds 900
    if ($Child.HasExited -or ![FeedLearnWindowProbe]::OnTaskbar($handle)) {
        throw 'FeedLearn hid its minimized window'
    }
    Write-Host "PASS minimized window remains visible. Shell reports tray icon: $([FeedLearnWindowProbe]::Tray($handle))"
}
