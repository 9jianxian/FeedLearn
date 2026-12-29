// Compile with prepare-vm.ps1. Only run inside the disposable test guest.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Threading;
using Microsoft.Win32;

internal static class Verify {
    const string Id = "io.github.9jianxian.feedlearn";
    const string Uninstall = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Id + "_is1";
    const string Report = @"\\vmware-host\Shared Folders\FeedLearnResult@BUILD@\result.txt";
    static readonly string Root = Path.Combine(Path.GetTempPath(),"FeedLearn-check-"+Guid.NewGuid().ToString("N"));
    static readonly string App = Path.Combine(Root,"program");
    static readonly string Exe = Path.Combine(App,"FeedLearn.exe");
    static readonly string Db = Path.Combine(App,"library","feedlearn.db");
    static readonly string Link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"FeedLearn.lnk");
    static readonly string Roam = Path.Combine(Root,"roam");
    static readonly string Local = Path.Combine(Root,"local");
    static string checker;
    static bool reporting;
    static void Check(bool ok, string what) { if(!ok) throw new InvalidOperationException(what); }
    static void Log(string s) {
        Console.WriteLine(s);
        File.AppendAllText(Report,s+Environment.NewLine);
    }
    static string Hash(string path) {
        using(var stream=File.OpenRead(path))
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");
    }
    static string Copy(string file,string hash) {
        string dest=Path.Combine(Root,file);
        File.Copy(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,file),dest,false);
        Check(Hash(dest)==hash,"Hash mismatch for "+file);
        return dest;
    }
    static void Run(string file,string args,bool reader=false) {
        var start=new ProcessStartInfo(file,args){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(file)};
        if(reader) {
            start.EnvironmentVariables["APPDATA"]=Roam;
            start.EnvironmentVariables["LOCALAPPDATA"]=Local;
        }
        using(var p=Process.Start(start)) {
            if(reader) {
                try {
                    for(int i=0;i<160;i++){
                        p.Refresh();
                        Check(!p.HasExited,"Early reader exit");
                        if(p.MainWindowHandle!=IntPtr.Zero && File.Exists(Db+"-wal"))break;
                        Thread.Sleep(160);
                    }
                    Check(p.MainWindowHandle!=IntPtr.Zero && File.Exists(Db+"-wal"),"Missing window or WAL");
                    Thread.Sleep(1600);
                    Check(p.CloseMainWindow() && p.WaitForExit(15000),"Reader close failed");
                } finally {
                    if(!p.HasExited){p.Kill();p.WaitForExit();}
                }
            } else Check(p.WaitForExit(180000),"Setup or verifier timed out");
            Check(p.ExitCode==0,Path.GetFileName(file)+" exit "+p.ExitCode);
        }
    }
    static bool Registered() {
        using(var key=Registry.CurrentUser.OpenSubKey(Uninstall))return key!=null;
    }
    static void Inspect() {Run(checker,"\""+Db+"\" --migrated");}
    static void Install(string file,string version,bool first) {
        string before=first?null:Hash(Db);
        Run(file,"/SP- /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /DIR=\""+App+"\"");
        Check(File.Exists(Exe)&&File.Exists(Link),"Missing installed files or shortcut");
        using(var key=Registry.CurrentUser.OpenSubKey(Uninstall)){
            Check(key!=null&&(string)key.GetValue("DisplayVersion")==version,"Wrong uninstall entry");
            Check(String.Equals(((string)key.GetValue("InstallLocation","")).TrimEnd('\\'),App,StringComparison.OrdinalIgnoreCase),"Unexpected installation path");
        }
        string manifest=File.ReadAllText(Path.Combine(App,"nsh","app.json"));
        Check(manifest.Contains("\""+Id+"\"")&&manifest.Contains("\""+version+"\""),"Unexpected app identity");
        if(first) {
            Directory.CreateDirectory(Path.GetDirectoryName(Db));
            Run(checker,"\""+Db+"\" --seed-legacy");
        } else {
            Check(File.ReadAllText(Path.Combine(App,"nsh","edition"))=="setup","Wrong edition");
            Check(Hash(Db)==before,"Installer changed database");
        }
        Log("PASS "+version+" installed, SHA256 "+Hash(file)+", HKCU, Start Menu, identity, version");
        Run(Exe,"",true);
        Inspect();
        Log("PASS "+version+" window, WAL, clean exit, integrity, schema 14, six samples, synthetic favorite");
    }
    static int Main() {
        try {
            var who=WindowsIdentity.GetCurrent();
            var admin=new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null);
            Check(!new WindowsPrincipal(who).IsInRole(admin)&&!who.Groups.Contains(admin),"Use a standard account");
            string model=(string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\BIOS","SystemProductName","");
            Check(model!=null && model.IndexOf("VMware",StringComparison.OrdinalIgnoreCase)>=0,"VMware test guest only");
            using(new FileStream(Report,FileMode.CreateNew,FileAccess.Write)){}
            reporting=true;
            Log("START @BUILD@ VMware guest, non-admin, not an Administrators member");
            Check(!Registered()&&!File.Exists(Link)&&!File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"FeedLearn.lnk"))&&Process.GetProcessesByName("FeedLearn").Length==0,"Existing FeedLearn detected");
            Directory.CreateDirectory(Path.Combine(Roam,Id));
            Directory.CreateDirectory(Local);
            File.WriteAllText(Path.Combine(Roam,Id,"storage.json"),"{\"feedlearn.desktop.v1\":\"{\\\"close\\\":\\\"quit\\\"}\"}");
            checker=Copy("check_smoke.exe","@CHECK@");
            string old=Copy("previous.exe","@OLD@");
            string next=Copy("candidate.exe","@NEW@");
            Install(old,"@PREVIOUS@",true);
            Install(next,"@VERSION@",false);
            Run(Exe,"",true);
            Inspect();
            Log("PASS restart with preserved library");
            string hash=Hash(Db);
            Run(Path.Combine(App,"unins000.exe"),"/VERYSILENT /SUPPRESSMSGBOXES /NORESTART");
            Check(!Registered()&&!File.Exists(Exe)&&!File.Exists(Link)&&Hash(Db)==hash,"Incomplete removal or changed library");
            Inspect();
            Log("PASS uninstall, HKCU and shortcut removed, unchanged library and favorite retained");
            Log("DONE");
            Thread.Sleep(1700);
            return 0;
        } catch(Exception e) {
            Console.Error.WriteLine(e.Message);
            try {if(reporting)Log("FAIL "+e.GetType().Name+" "+(e is InvalidOperationException?e.Message:"Check guest console"));}catch{}
            Thread.Sleep(12000);
            return 1;
        }
    }
}
