; Mensyn-Setup.exe (Inno Setup 6.4, npm "innosetup"). Elle derlenmez: scripts\installer\build.mjs
; sürüm etiketinden hazırlık klasörünü kurar ve şu tanımlarla ISCC'yi çağırır:
;   Tag, AppVersion, VersionInfo, Staging, OutputDir, OutputBase, Upstream
; Akış: hoş geldin → kök klasör → kurulum (setup.ps1 -Bundle: önkoşullar, core\vX, ayarlar, kısayol)
;       → bitiş (Claude girişi + Mensyn'i aç). Kurulum mantığı setup.ps1'de; burada yalnız ekranlar var.

#ifndef Tag
  #error build.mjs ile derleyin (Tag tanımı yok)
#endif

[Setup]
AppId={{6B3C1E52-9F4A-4D2B-8C71-3E5A0D9F2B14}
AppName=Mensyn
AppVersion={#AppVersion}
AppVerName=Mensyn {#AppVersion}
AppPublisher=Mensyn
VersionInfoVersion={#VersionInfo}
VersionInfoProductName=Mensyn
VersionInfoDescription=Mensyn Setup
DefaultDirName={code:DefaultRoot}
AppendDefaultDirName=yes
UsePreviousAppDir=no
DirExistsWarning=no
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableDirPage=no
DisableWelcomePage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible or arm64
ArchitecturesInstallIn64BitMode=x64compatible or arm64
MinVersion=10.0.19041
WizardStyle=modern
WizardImageFile={#Staging}\art\wizard-100.bmp,{#Staging}\art\wizard-150.bmp,{#Staging}\art\wizard-200.bmp
WizardSmallImageFile={#Staging}\art\small-100.bmp,{#Staging}\art\small-150.bmp,{#Staging}\art\small-200.bmp
WizardImageStretch=yes
WizardImageBackColor=$e4ecf0
SetupIconFile={#Staging}\mensyn.ico
; Inno'nun kaldırıcısı (unins000.exe) imzasız: Akıllı Uygulama Denetimi açıkken Windows onu engelliyor.
; Programlar kaydını [Registry] yazar; kaldırma Microsoft imzalı powershell.exe ile uninstall.ps1.
Uninstallable=no
#ifdef Sign
; Kod imzası: build.mjs --sign ya da MENSYN_SIGN_COMMAND (ISCC /SMensynSign=<komut>).
SignTool=MensynSign
; Kaldırıcı exe gömülmüyor (Uninstallable=no): yalnız Mensyn-Setup.exe imzalanır.
SignedUninstaller=no
#endif
OutputDir={#OutputDir}
OutputBaseFilename={#OutputBase}
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no
RestartApplications=no
ShowLanguageDialog=no
LanguageDetectionMethod=uilanguage
SetupLogging=yes
; Paketler ve arayüz derlemesiyle gerçek gereksinim (Inno yalnız kendi dosyalarını sayar).
ExtraDiskSpaceRequired=2147483648

[Languages]
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Messages]
tr.WelcomeLabel1=Mensyn'e hoş geldiniz
tr.WelcomeLabel2=Yapay zekâ ekibiniz birkaç dakika içinde bu bilgisayarda hazır olacak.%n%nEksik olan programlar (Node.js, Git, Claude Code) resmi kaynaklarından kendiliğinden kurulur. Kurulum sırasında Windows bir kez yönetici izni sorabilir.
tr.WizardSelectDir=Mensyn nereye kurulsun?
tr.SelectDirDesc=Önerilen klasörü değiştirmeniz gerekmez.
tr.SelectDirLabel3=Mensyn bu klasöre kurulacak. Projeleriniz ve verileriniz de burada durur.
tr.SelectDirBrowseLabel=Devam etmek için İleri'ye tıklayın. Başka bir klasör seçecekseniz yolunda boşluk olmasın; Masaüstü, Belgeler ya da OneDrive içinde olmasın.
tr.WizardInstalling=Mensyn kuruluyor
tr.InstallingLabel=Bu birkaç dakika sürebilir. Bilgisayarınızı kapatmayın.
tr.ButtonNext=&İleri >
tr.ClickNext=Devam etmek için İleri'ye, çıkmak için İptal'e tıklayın.
tr.ButtonInstall=&Kur
en.WelcomeLabel1=Welcome to Mensyn
en.WelcomeLabel2=Your AI team will be ready on this computer in a few minutes.%n%nMissing programs (Node.js, Git, Claude Code) are installed from their official sources. Windows may ask for administrator permission once.
en.WizardSelectDir=Where should Mensyn be installed?
en.SelectDirDesc=You don't need to change the suggested folder.
en.SelectDirLabel3=Mensyn will be installed in this folder. Your projects and data live here too.
en.SelectDirBrowseLabel=Click Next to continue. If you pick another folder, its path must not contain spaces and must not be inside Desktop, Documents or OneDrive.
tr.WizardSelectTasks=Claude Code güveni
tr.SelectTasksDesc=Ekip terminalleri ilk açılışta soru sormasın
tr.SelectTasksLabel2=Mensyn'in ajanları Claude Code ile bu klasörde çalışır. Claude Code her yeni klasör için "Bu klasöre güveniyor musunuz?" diye sorar. Burada bir kez onaylarsanız hiçbir terminal ayrıca sormaz. Onay yalnız Mensyn klasörünü kapsar ve Claude Code'un kendi ayar dosyasına (.claude.json) yazılır.%n%nKurmak için Kur'a tıklayın.
en.WizardSelectTasks=Claude Code trust
en.SelectTasksDesc=Keep agent terminals from asking on first start
en.SelectTasksLabel2=Mensyn's agents run Claude Code in this folder. Claude Code asks "Do you trust the files in this folder?" for every new folder. Confirm it once here and no terminal asks again. It covers only the Mensyn folder and is saved in Claude Code's own settings file (.claude.json).%n%nClick Install to continue.
en.WizardInstalling=Installing Mensyn
en.InstallingLabel=This can take a few minutes. Please don't turn off your computer.

[CustomMessages]
tr.StepPrereqs=Gerekli programlar denetleniyor (Node.js, Git, Claude Code)...
tr.StepFolder=Kurulum klasörü hazırlanıyor...
tr.StepCode=Mensyn dosyaları açılıyor ve uygulama hazırlanıyor. Bu adım birkaç dakika sürer...
tr.StepSettings=Ayarlar yazılıyor...
tr.StepPackages=Masaüstü uygulaması hazırlanıyor...
tr.StepBuild=Arayüz denetleniyor...
tr.StepShortcut=Başlat menüsü kısayolu ekleniyor...
tr.StepDone=Kurulum tamamlandı.
tr.CheckingFolder=Klasör denetleniyor...
tr.FolderCheckFailed=Klasör denetlenemedi (PowerShell çalışmadı).
tr.DoneHeading=Mensyn kuruldu
tr.DoneBody=Mensyn şu klasöre kuruldu:%n%1%n%nMensyn'i bundan sonra Başlat menüsünden açabilirsiniz.
tr.DoneSignIn=Son bir adım: Claude hesabınızla giriş. Bitir'e tıklayınca bir pencere açılır. Orada tarayıcıda kendi hesabınızla oturum açın, "Bu klasöre güveniyor musunuz?" diye sorarsa Yes deyin, sonra /exit yazın. Ardından Mensyn açılır.
tr.FailHeading=Kurulum tamamlanamadı
tr.FailBody=Bir sorun çıktı: %1%n%nİnternet bağlantınızı denetleyip kurulumu yeniden açın; biten adımlar atlanır. Ayrıntılar kurulum günlüğünde.
tr.FailUnknown=Kurulum betiği beklenmedik biçimde durdu (kod %1).
tr.OpenLog=Kurulum günlüğünü aç
tr.RunSignIn=Claude giriş penceresini aç
tr.RunMensyn=Mensyn'i aç
tr.TaskTrust=Claude Code bu Mensyn klasörüne güvensin
tr.SignInBanner=Mensyn - Claude girişi
tr.SignInHelp1=1. Açılan tarayıcıda kendi Claude hesabınızla oturum açın.
tr.SignInHelp2=2. “Do you trust the files in this folder?” diye sorarsa Yes deyin.
tr.SignInHelp3=3. Claude hazır olunca /exit yazın; Mensyn açılır.
en.StepPrereqs=Checking required programs (Node.js, Git, Claude Code)...
en.StepFolder=Preparing the install folder...
en.StepCode=Unpacking Mensyn and preparing the app. This step takes a few minutes...
en.StepSettings=Writing settings...
en.StepPackages=Preparing the desktop app...
en.StepBuild=Checking the interface...
en.StepShortcut=Adding the Start menu shortcut...
en.StepDone=Setup finished.
en.CheckingFolder=Checking the folder...
en.FolderCheckFailed=The folder could not be checked (PowerShell did not run).
en.DoneHeading=Mensyn is installed
en.DoneBody=Mensyn was installed in:%n%1%n%nFrom now on you can open Mensyn from the Start menu.
en.DoneSignIn=One last step: sign in with your Claude account. When you click Finish a window opens. Sign in with your own account in the browser, answer Yes if it asks "Do you trust the files in this folder?" and type /exit. Mensyn opens afterwards.
en.FailHeading=Setup could not finish
en.FailBody=Something went wrong: %1%n%nCheck your internet connection and run the installer again; finished steps are skipped. Details are in the setup log.
en.FailUnknown=The setup script stopped unexpectedly (code %1).
en.OpenLog=Open the setup log
en.RunSignIn=Open the Claude sign-in window
en.RunMensyn=Open Mensyn
en.TaskTrust=Let Claude Code trust this Mensyn folder
en.SignInBanner=Mensyn - Claude sign-in
en.SignInHelp1=1. Sign in with your own Claude account in the browser that opens.
en.SignInHelp2=2. If it asks “Do you trust the files in this folder?”, answer Yes.
en.SignInHelp3=3. When Claude is ready, type /exit; Mensyn opens next.

[Tasks]
; Seçiliyse setup.ps1 -TrustFolder: kök Claude Code'da güvenilir yazılır (claude-trust.mjs). Sessiz kurulumda
; varsayılan seçili; kapatmak için /MERGETASKS="!trustfolder".
Name: "trustfolder"; Description: "{cm:TaskTrust}"

[Files]
; Kurulum sırasında gerekenler {tmp}'ye açılır ve kurulum bitince silinir.
Source: "{#Staging}\tree\*"; DestDir: "{tmp}\mensyn"; Flags: recursesubdirs ignoreversion
Source: "{#Staging}\mensyn.bundle"; DestDir: "{tmp}\mensyn"; Flags: ignoreversion nocompression
; Klasör ekranının denetimi için (kurulumdan önce ExtractTemporaryFile ile).
Source: "{#Staging}\tree\scripts\setup.ps1"; Flags: dontcopy
; Kaldırıcı: çekirdeğin dışında durur (güncellemeden etkilenmez); Programlar kaydı bunu açar.
Source: "{#Staging}\tree\scripts\uninstall.ps1"; DestDir: "{app}\uninstall"; Flags: ignoreversion
Source: "{#Staging}\mensyn.ico"; DestDir: "{app}\uninstall"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "DisplayName"; ValueData: "Mensyn"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "DisplayVersion"; ValueData: "{#AppVersion}"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "Publisher"; ValueData: "Mensyn"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "DisplayIcon"; ValueData: "{app}\uninstall\mensyn.ico"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "InstallLocation"; ValueData: "{app}"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: string; ValueName: "UninstallString"; ValueData: """{sys}\WindowsPowerShell\v1.0\powershell.exe"" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\uninstall\uninstall.ps1"" -Root ""{app}"" -Lang {language} -Interactive"
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: dword; ValueName: "NoModify"; ValueData: 1
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: dword; ValueName: "NoRepair"; ValueData: 1
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"; ValueType: dword; ValueName: "EstimatedSize"; ValueData: 1500000

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "{code:SignInParams}"; WorkingDir: "{app}"; Description: "{cm:RunSignIn}"; Flags: postinstall waituntilterminated skipifsilent; Check: ShowSignIn
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "{code:OpenParams}"; WorkingDir: "{app}"; Description: "{cm:RunMensyn}"; Flags: postinstall nowait runhidden skipifsilent; Check: SetupSucceeded

[Code]
var
  SetupFailed: Boolean;
  ErrorText, LogPath: String;
  LogButton: TNewButton;

{ Yeniden çalıştırmada önceki kurulumun klasörü önerilir (Programlar kaydı), yoksa C:\Mensyn. }
function DefaultRoot(Param: String): String;
begin
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn', 'InstallLocation', Result)
    or (Result = '') then Result := 'C:\Mensyn';
end;

function PowerShellExe: String;
begin
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

function Quote(const S: String): String;
begin
  Result := '"' + S + '"';
end;

{ "-Command ..." içinde tek tırnaklı PowerShell metni (çift tırnak komut satırı için \" olur) }
function PsLiteral(const S: String): String;
var
  T: String;
begin
  T := S;
  StringChangeEx(T, '''', '''''', True);
  StringChangeEx(T, '"', '\"', True);
  Result := '''' + T + '''';
end;

{ Kurulum sırasında kurulan programlar (Node, Git, Claude) bu sürecin PATH'inde yok: yeniden okunur.
  Yükleyiciyi başlatan pencereden devralınan Mensyn ayarları (DB_PATH, WEB_PORT, WORKSPACE_*) silinir:
  açılan uygulama bu kurulumun .env'ini kullansın. }
function FreshPath: String;
begin
  Result := 'Get-ChildItem env: | Where-Object { $_.Name -match ''^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$)'' } | Remove-Item; ' +
    '$env:Path = [Environment]::GetEnvironmentVariable(''Path'',''Machine'') + '';'' + ' +
    '[Environment]::GetEnvironmentVariable(''Path'',''User'') + '';'' + (Join-Path $env:USERPROFILE ''.local\bin''); ';
end;

function SignedIn: Boolean;
begin
  Result := FileExists(ExpandConstant('{%USERPROFILE}\.claude\.credentials.json'));
end;

function SetupSucceeded: Boolean;
begin
  Result := not SetupFailed;
end;

function ShowSignIn: Boolean;
begin
  Result := (not SetupFailed) and (not SignedIn);
end;

function SignInParams(Param: String): String;
begin
  Result := '-NoProfile -ExecutionPolicy Bypass -Command "' + FreshPath +
    '$Host.UI.RawUI.WindowTitle = ' + PsLiteral(CustomMessage('SignInBanner')) + '; ' +
    'Write-Host ' + PsLiteral(CustomMessage('SignInBanner')) + ' -ForegroundColor Cyan; ' +
    'Write-Host ' + PsLiteral(CustomMessage('SignInHelp1')) + '; ' +
    'Write-Host ' + PsLiteral(CustomMessage('SignInHelp2')) + '; ' +
    'Write-Host ' + PsLiteral(CustomMessage('SignInHelp3')) + '; Write-Host; ' +
    'Set-Location -LiteralPath ' + PsLiteral(ExpandConstant('{app}')) + '; claude"';
end;

function OpenParams(Param: String): String;
var
  Sys: String;
begin
  Sys := ExpandConstant('{app}\system');
  Result := '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "' + FreshPath +
    'Start-Process -FilePath ' + PsLiteral(Sys + '\node_modules\electron\dist\electron.exe') +
    ' -ArgumentList ' + PsLiteral(Sys + '\apps\desktop') +
    ' -WorkingDirectory ' + PsLiteral(Sys) + '"';
end;

{ Klasör kuralı setup.ps1'de (Get-RootProblem); burada yalnız sorulur. }
function NextButtonClick(CurPageID: Integer): Boolean;
var
  Script, Output: String;
  Res: TExecOutput;
  Code, I: Integer;
begin
  Result := True;
  if CurPageID <> wpSelectDir then Exit;
  ExtractTemporaryFile('setup.ps1');
  Script := ExpandConstant('{tmp}\setup.ps1');
  WizardForm.NextButton.Enabled := False;
  try
    if not ExecAndCaptureOutput(PowerShellExe, '-NoProfile -ExecutionPolicy Bypass -File ' + Quote(Script) +
      ' -CheckRoot -Root ' + Quote(WizardDirValue), '', SW_HIDE, ewWaitUntilTerminated, Code, Res) then
    begin
      MsgBox(CustomMessage('FolderCheckFailed'), mbError, MB_OK);
      Result := False;
      Exit;
    end;
  finally
    WizardForm.NextButton.Enabled := True;
  end;
  if Code <> 0 then
  begin
    Output := '';
    for I := 0 to GetArrayLength(Res.StdOut) - 1 do
      if Trim(Res.StdOut[I]) <> '' then Output := Output + Trim(Res.StdOut[I]) + #13#10;
    if Output = '' then Output := CustomMessage('FolderCheckFailed');
    MsgBox(Trim(Output), mbError, MB_OK);
    Result := False;
  end;
end;

procedure ApplyStep(const Key: String);
var
  Caption: String;
  Percent: Integer;
  Marquee: Boolean;
begin
  Marquee := False;
  Caption := '';
  if Key = 'prereqs' then begin Caption := CustomMessage('StepPrereqs'); Percent := 5; Marquee := True; end
  else if Key = 'folder' then begin Caption := CustomMessage('StepFolder'); Percent := 15; end
  else if Key = 'code' then begin Caption := CustomMessage('StepCode'); Percent := 20; Marquee := True; end
  else if Key = 'settings' then begin Caption := CustomMessage('StepSettings'); Percent := 80; end
  else if Key = 'packages' then begin Caption := CustomMessage('StepPackages'); Percent := 85; end
  else if Key = 'build' then begin Caption := CustomMessage('StepBuild'); Percent := 92; end
  else if Key = 'shortcut' then begin Caption := CustomMessage('StepShortcut'); Percent := 97; end;
  if Caption = '' then Exit;
  WizardForm.StatusLabel.Caption := Caption;
  WizardForm.FilenameLabel.Caption := '';
  if Marquee then
    WizardForm.ProgressGauge.Style := npbstMarquee
  else
  begin
    WizardForm.ProgressGauge.Style := npbstNormal;
    WizardForm.ProgressGauge.Position := Percent;
  end;
end;

function After(const S, Prefix: String): String;
begin
  Result := Copy(S, Length(Prefix) + 1, MaxInt);
end;

procedure SetupOutput(const S: String; const Error, FirstLine: Boolean);
var
  L: String;
begin
  L := Trim(S);
  if L = '' then Exit;
  if Pos('##mensyn:step:', L) = 1 then ApplyStep(After(L, '##mensyn:step:'))
  else if Pos('##mensyn:error:', L) = 1 then ErrorText := After(L, '##mensyn:error:')
  else if Pos('##mensyn:log:', L) = 1 then LogPath := After(L, '##mensyn:log:')
  else if Pos('##mensyn:done:', L) = 1 then LogPath := After(L, '##mensyn:done:')
  else if Pos('==> ', L) = 1 then { adım başlığı: yukarıda çevrilmiş hâli gösteriliyor }
  else if Pos('! ', L) <> 1 then WizardForm.FilenameLabel.Caption := L;
end;

procedure RunSetup;
var
  Params: String;
  Code: Integer;
begin
  WizardForm.ProgressGauge.Min := 0;
  WizardForm.ProgressGauge.Max := 100;
  WizardForm.ProgressGauge.Position := 0;
  Params := '-NoProfile -ExecutionPolicy Bypass -File ' + Quote(ExpandConstant('{tmp}\mensyn\scripts\setup.ps1')) +
    ' -Root ' + Quote(ExpandConstant('{app}')) +
    ' -Bundle ' + Quote(ExpandConstant('{tmp}\mensyn\mensyn.bundle')) +
    ' -Tag {#Tag} -Unattended -InstallPrereqs -NoSignIn -NoStart -Progress';
  if '{#Upstream}' <> '' then Params := Params + ' -Upstream ' + Quote('{#Upstream}');
  if WizardIsTaskSelected('trustfolder') then Params := Params + ' -TrustFolder';
  Log('setup.ps1 ' + Params);
  if not ExecAndLogOutput(PowerShellExe, Params, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code, @SetupOutput) then
  begin
    SetupFailed := True;
    if ErrorText = '' then ErrorText := SysErrorMessage(Code);
  end
  else if Code <> 0 then
  begin
    SetupFailed := True;
    if ErrorText = '' then ErrorText := FmtMessage(CustomMessage('FailUnknown'), [IntToStr(Code)]);
  end;
  WizardForm.ProgressGauge.Style := npbstNormal;
  if not SetupFailed then
  begin
    WizardForm.ProgressGauge.Position := 100;
    WizardForm.StatusLabel.Caption := CustomMessage('StepDone');
  end;
  if LogPath = '' then LogPath := ExpandConstant('{log}');
end;

{ Sessiz kurulumda (/VERYSILENT) hata çıkış koduyla görünsün. }
function GetCustomSetupExitCode: Integer;
begin
  if SetupFailed then Result := 1 else Result := 0;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then RunSetup;
end;

procedure OpenLogClick(Sender: TObject);
var
  Code: Integer;
begin
  ShellExec('open', 'notepad.exe', Quote(LogPath), '', SW_SHOWNORMAL, ewNoWait, Code);
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Body: String;
begin
  { Hazır sayfası yok: klasör ekranından sonra kurulum başlar. }
  if CurPageID = wpSelectDir then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
  if CurPageID <> wpFinished then Exit;
  if SetupFailed then
  begin
    WizardForm.FinishedHeadingLabel.Caption := CustomMessage('FailHeading');
    Body := FmtMessage(CustomMessage('FailBody'), [ErrorText]);
  end
  else
  begin
    WizardForm.FinishedHeadingLabel.Caption := CustomMessage('DoneHeading');
    Body := FmtMessage(CustomMessage('DoneBody'), [ExpandConstant('{app}')]);
    if not SignedIn then Body := Body + #13#10#13#10 + CustomMessage('DoneSignIn');
  end;
  WizardForm.FinishedLabel.Caption := Body;
  WizardForm.AdjustLabelHeight(WizardForm.FinishedLabel);
  WizardForm.RunList.Top := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height + ScaleY(16);
  if LogPath <> '' then
  begin
    LogButton := TNewButton.Create(WizardForm);
    LogButton.Parent := WizardForm.FinishedPage;
    LogButton.Caption := CustomMessage('OpenLog');
    LogButton.Left := WizardForm.FinishedLabel.Left;
    LogButton.Width := ScaleX(180);
    LogButton.Height := WizardForm.NextButton.Height;
    LogButton.Top := WizardForm.FinishedPage.ClientHeight - LogButton.Height - ScaleY(8);
    LogButton.OnClick := @OpenLogClick;
  end;
end;
