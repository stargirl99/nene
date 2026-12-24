Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = scriptDir & "\node_modules\electron\dist\electron.exe"
shell.CurrentDirectory = scriptDir
shell.Run """" & electronExe & """ overlay/main.mjs", 0, False

