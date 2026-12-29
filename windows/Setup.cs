using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;
[assembly: AssemblyTitle("Relay for Windows")]
[assembly: AssemblyVersion("0.4.1.0")]
[assembly: AssemblyProduct("Relay")]

internal static class Setup {
    const string Url="https://relay-gdrive-sync.olog2n.workers.dev/";
    const string Args="--app="+Url;
    const string Label="Relay - File transfers.lnk";
    static readonly string Menu=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Label);
    static readonly string Login=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),Label);
    static readonly string Launcher=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Relay","Relay-0.4.1.exe");
    [StructLayout(LayoutKind.Sequential)] struct Rect {public int Left,Top,Right,Bottom;}
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls,string title);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect rect);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int width,int height,uint flags);
    static Size Minimum(Size current,Size available) {
        return new Size(Math.Max(current.Width,Math.Min(480,available.Width)),
                        Math.Max(current.Height,Math.Min(560,available.Height)));
    }
    static int Launch(){
        // A fresh title identifies just this launch, even when Edge reuses a process.
        string tag="Relay-"+Guid.NewGuid().ToString("N");
        Process.Start(Browser(),Args+"#"+tag);
        IntPtr h=IntPtr.Zero;
        for(int i=0;i<240 && h==IntPtr.Zero;i++){
            System.Threading.Thread.Sleep(250);
            foreach(string suffix in new[]{""," - Microsoft Edge"," - Personal - Microsoft Edge"}){
                h=FindWindow("Chrome_WidgetWin_1",tag+suffix);
                if(h!=IntPtr.Zero)break;
            }
        }
        uint pid;
        if(h==IntPtr.Zero || GetWindowThreadProcessId(h,out pid)==0)return 1;
        using(var edge=Process.GetProcessById((int)pid)){
            if(!String.Equals(edge.ProcessName,"msedge",StringComparison.OrdinalIgnoreCase))return 1;
            while(!edge.HasExited && IsWindow(h)){
                uint current;
                GetWindowThreadProcessId(h,out current);
                if(current!=pid)break;
                Rect r;
                if(!IsIconic(h) && !IsZoomed(h) && GetWindowRect(h,out r)){
                    var size=new Size(r.Right-r.Left,r.Bottom-r.Top);
                    if(size.Width<480 || size.Height<560){
                        var work=Screen.FromHandle(h).WorkingArea;
                        var min=Minimum(size,work.Size);
                        if(min!=size)SetWindowPos(h,IntPtr.Zero,
                            Math.Max(work.Left,Math.Min(r.Left,work.Right-min.Width)),
                            Math.Max(work.Top,Math.Min(r.Top,work.Bottom-min.Height)),
                            min.Width,min.Height,0x0014);
                    }
                }
                System.Threading.Thread.Sleep(160);
            }
        }
        return 0;
    }
    static string Browser() {
        foreach(string folder in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                                        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)}) {
            string exe=Path.Combine(folder,@"Microsoft\Edge\Application\msedge.exe");
            if(File.Exists(exe))return exe;
        }
        throw new IOException("Install Microsoft Edge to open Relay.");
    }
    static void Shortcut(string path,bool enabled) {
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(path);
        if(File.Exists(path) && ((link.Arguments!=Args && link.Arguments!="--launch") || link.Description!="Relay file transfers"))
            throw new IOException("Another shortcut uses this name. Rename it and retry.\n"+path);
        if(!enabled) { if(File.Exists(path))File.Delete(path); return; }
        link.TargetPath=Launcher;
        link.Arguments="--launch";
        link.Description="Relay file transfers";
        link.Save();
    }
    [STAThread] static int Main(string[] args){
        if(args.Length==1 && args[0]=="--launch")return Launch();
        if(args.Length==1 && args[0]=="--check")
            return File.Exists(Browser()) && Minimum(new Size(100,100),new Size(1920,1080))==new Size(480,560)
                && Minimum(new Size(700,500),new Size(800,520))==new Size(700,520) ? 0 : 1;
        Application.EnableVisualStyles();
        var form=new Form { Text="Relay for Windows",ClientSize=new Size(500,345),
            StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,
            MaximizeBox=false,BackColor=Color.FromArgb(16,47,50),ForeColor=Color.White,
            Font=new Font("Segoe UI",10),AutoScaleMode=AutoScaleMode.Dpi };
        form.Controls.Add(new Label {Text="Relay",Font=new Font("Segoe UI",25,FontStyle.Bold),
            Left=28,Top=22,Width=420,Height=55});
        form.Controls.Add(new Label {Text="Add Relay to your Start menu. It opens in a Microsoft Edge app window using your existing browser profile.\n\nSign in, open Automatic downloads and choose a folder. Allow ongoing folder access if Edge asks.",
            Left=32,Top=88,Width=435,Height=115});
        var login=new CheckBox {Text="Open Relay when I sign in to Windows",Checked=File.Exists(Login),Left=32,Top=211,Width=440,Height=32};
        form.Controls.Add(login);
        foreach(bool install in new[]{true,false}){
            var b=new Button {Text=install?"Install and open":"Remove shortcuts",Left=install?32:253,Top=267,
                Width=210,Height=46,FlatStyle=FlatStyle.Flat,ForeColor=Color.FromArgb(16,47,50),
                BackColor=install?Color.FromArgb(135,239,198):Color.White};
            b.Click+=delegate{
                try {
                    if(install){
                        Browser();
                        Directory.CreateDirectory(Path.GetDirectoryName(Launcher));
                        if(!File.Exists(Launcher))File.Copy(Application.ExecutablePath,Launcher);
                        if(!System.Linq.Enumerable.SequenceEqual(File.ReadAllBytes(Launcher),File.ReadAllBytes(Application.ExecutablePath)))
                            throw new IOException("An unexpected launcher already exists. Check your Relay installation.");
                    }
                    Shortcut(Menu,install);
                    Shortcut(Login,install && login.Checked);
                    if(install)Process.Start(Launcher,"--launch");
                    form.Close();
                } catch(Exception e){MessageBox.Show(form,e.Message,"Relay setup");}
            };
            form.Controls.Add(b);
        }
        Application.Run(form);
        return 0;
    }
}
