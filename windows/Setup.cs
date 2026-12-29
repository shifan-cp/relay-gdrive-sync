using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;
[assembly: AssemblyTitle("Relay for Windows")]
[assembly: AssemblyVersion("0.4.0.0")]
[assembly: AssemblyProduct("Relay")]

internal static class Setup {
    const string Url="https://relay-gdrive-sync.olog2n.workers.dev/";
    const string Args="--app="+Url;
    const string Label="Relay - File transfers.lnk";
    static readonly string Menu=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Label);
    static readonly string Login=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),Label);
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
        if(File.Exists(path) && (link.Arguments!=Args || link.Description!="Relay file transfers"))
            throw new IOException("Another shortcut uses this name. Rename it and retry.\n"+path);
        if(!enabled) { if(File.Exists(path))File.Delete(path); return; }
        link.TargetPath=Browser();
        link.Arguments=Args;
        link.Description="Relay file transfers";
        link.Save();
    }
    [STAThread] static int Main(string[] args){
        if(args.Length==1 && args[0]=="--check")return File.Exists(Browser()) ? 0 : 1;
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
                    Shortcut(Menu,install);
                    Shortcut(Login,install && login.Checked);
                    if(install)Process.Start(Browser(),Args);
                    form.Close();
                } catch(Exception e){MessageBox.Show(form,e.Message,"Relay setup");}
            };
            form.Controls.Add(b);
        }
        Application.Run(form);
        return 0;
    }
}
