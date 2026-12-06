using System.Globalization;
using Gameboard.Server.Storage;

namespace Gameboard.Desktop.Settings;

/// <summary>
/// The texts of the tray menu and the settings window in one language (<see cref="En"/>, <see cref="Hu"/>), the
/// language of the settings ("Language" in the window, also the default of the web pages).
/// </summary>
public sealed class DesktopTexts
{
    public static DesktopTexts En { get; } = new()
    {
        Culture = CultureInfo.GetCultureInfo("en-US"),
        TrayRunning = "Running on port {0}",
        TrayStarting = "Starting…",
        TrayNotRunning = "Not running",
        OpenScoreboard = "Open scoreboard",
        Settings = "Settings",
        Quit = "Quit",
        WindowTitle = "Gameboard settings",
        StatusRunning = "Gameboard is running",
        StatusStarting = "Gameboard is starting…",
        StatusRestarting = "The website is restarting…",
        StatusFailed = "Gameboard is not running",
        NoDevices = "No devices connected",
        OneDevice = "1 device connected",
        Devices = "{0} devices connected",
        EventRunning = "{0} is running",
        EventsRunning = "{0} events are running",
        CopyAddress = "Copy address",
        Copied = "Copied",
        TryAgain = "Try again",
        PortUnavailable = "Port {0} cannot be used: another program uses it, or Windows reserves it. Pick another port below.",
        DataFolderInUse = "The data folder is used by another Gameboard (a second copy of the app, or the server). Close it, then try again.",
        DataDamaged = "A data file cannot be read. {0}",
        StartFailed = "The website could not start: {0}",
        General = "General",
        Language = "Language",
        LanguageDescription = "Default for this window, the scoreboard and phones. Each phone and the games and events page can switch on their own.",
        Website = "Website",
        Port = "Port",
        PortDescription = "The website and the QR codes use this port",
        Apply = "Apply",
        PortWarning = "The website restarts on the new port. The QR codes change, so phones that are signed in need to scan them again.",
        PortChanged = "The website runs on port {0} now.",
        PortRefused = "Port {0} cannot be used: another program uses it, or Windows reserves it.",
        PortNotKept = "Port {0} was not kept. {1}",
        PortStays = "The website stays on port {0}.",
        PortInvalid = "Use a port between {0} and {1}.",
        Security = "Security",
        Certificate = "HTTPS certificate",
        CertificateDescription = "Self-signed, created on first start, valid until {0}. Install it on the event phones so they trust the website.",
        CertificateNotLoaded = "Self-signed, created on first start. Install it on the event phones so they trust the website.",
        CertificateTrusted = "This PC trusts it.",
        CertificateNotTrusted = "Until this PC trusts it too, browsers here warn about the website.",
        TrustCertificate = "Trust on this PC",
        CertificateTrustedNow = "This PC trusts the certificate now: the scoreboard opens without a warning.",
        ExportCertificate = "Export certificate…",
        CertificateFileType = "Certificate",
        CertificateExported = "Certificate exported to {0}",
        AdminPin = "Admin PIN",
        AdminPinSet = "Unlocks editing games and events on the website",
        AdminPinNotSet = "Not set yet. The games and events page asks for it when it is opened.",
        AdminPinUnknown = "Unknown until the data is loaded.",
        AdminPinWasReset = "Reset. A new PIN is asked for on the games and events page.",
        ResetAdminPin = "Reset admin PIN…",
        ResetTitle = "Reset the admin PIN?",
        ResetText = "The games and events page locks, and asks for a new admin PIN the next time it is opened. Running events, team and referee PINs are not affected.",
        ResetAction = "Reset PIN",
        Cancel = "Cancel",
        Data = "Data",
        ExportData = "Export all data",
        ExportDescription = "Games, events, settings, photos and the certificate, as a zip of JSON and media files",
        Export = "Export…",
        ZipFileType = "Zip archive",
        DataExported = "Data exported to {0} ({1}). Keep it private: it holds the keys of the website.",
        ImportData = "Import data",
        ImportDescription = "Replaces everything on this PC with the content of an exported zip, e.g. to move to another machine",
        Import = "Import…",
        ImportTitle = "Import data?",
        ImportText = "All games, events, settings, photos and the HTTPS certificate on this PC are replaced with the content of the zip. Phones need to trust the imported certificate. The website restarts.",
        ImportBackup = "Export the current data first, as a backup",
        ImportAction = "Import",
        BackupSaved = "Backup saved to {0} · ",
        DataImported = "Data imported, the website restarted",
        ImportedNotStarted = "Data imported, but the website could not start: see the status at the top.",
        DataFolder = "Data folder",
        OpenFolder = "Open folder",
        About = "About",
        AboutTitle = "Gameboard {0}",
        AboutText = "Closing this window keeps Gameboard running in the tray. Use Quit in the tray menu to stop it.",
        ShowInFolder = "Show in folder",
        Close = "Close",
        SaveFailed = "The change could not be saved: {0}",
        CertificateFailed = "The certificate could not be exported: {0}",
        TrustFailed = "The certificate could not be installed on this PC: {0}",
        ExportFailed = "The data could not be exported: {0}",
        BackupFailed = "The backup could not be saved, so nothing was imported: {0}",
        ImportFailed = "The data was not imported, nothing changed: {0}",
    };

    public static DesktopTexts Hu { get; } = new()
    {
        Culture = CultureInfo.GetCultureInfo("hu-HU"),
        TrayRunning = "Fut · port: {0}",
        TrayStarting = "Indul…",
        TrayNotRunning = "Nem fut",
        OpenScoreboard = "Eredményjelző megnyitása",
        Settings = "Beállítások",
        Quit = "Kilépés",
        WindowTitle = "Gameboard beállítások",
        StatusRunning = "A Gameboard fut",
        StatusStarting = "A Gameboard indul…",
        StatusRestarting = "A weboldal újraindul…",
        StatusFailed = "A Gameboard nem fut",
        NoDevices = "Nincs csatlakozott eszköz",
        OneDevice = "1 eszköz csatlakozott",
        Devices = "{0} eszköz csatlakozott",
        EventRunning = "Fut: {0}",
        EventsRunning = "{0} esemény fut",
        CopyAddress = "Cím másolása",
        Copied = "Másolva",
        TryAgain = "Újra",
        PortUnavailable = "A(z) {0} port nem használható: egy másik program használja, vagy a Windows lefoglalta. Válassz lent másik portot.",
        DataFolderInUse = "Az adatmappát egy másik Gameboard használja (az alkalmazás egy másik példánya vagy a szerver). Zárd be, majd próbáld újra.",
        DataDamaged = "Egy adatfájl nem olvasható. {0}",
        StartFailed = "A weboldal nem tudott elindulni: {0}",
        General = "Általános",
        Language = "Nyelv",
        LanguageDescription = "Az ablak, az eredményjelző és a telefonok alapértelmezett nyelve. A telefonokon és a játékok és események oldalán külön is váltható.",
        Website = "Weboldal",
        Port = "Port",
        PortDescription = "A weboldal és a QR-kódok ezt a portot használják",
        Apply = "Alkalmaz",
        PortWarning = "A weboldal újraindul az új porton. A QR-kódok megváltoznak, ezért a bejelentkezett telefonoknak újra be kell olvasniuk őket.",
        PortChanged = "A weboldal mostantól a(z) {0} porton fut.",
        PortRefused = "A(z) {0} port nem használható: egy másik program használja, vagy a Windows lefoglalta.",
        PortNotKept = "A(z) {0} port nem lett megtartva. {1}",
        PortStays = "A weboldal a(z) {0} porton marad.",
        PortInvalid = "{0} és {1} közötti portot adj meg.",
        Security = "Biztonság",
        Certificate = "HTTPS-tanúsítvány",
        CertificateDescription = "Saját aláírású, az első indításkor készült, {0}-ig érvényes. Telepítsd az esemény telefonjaira, hogy megbízzanak a weboldalban.",
        CertificateNotLoaded = "Saját aláírású, az első indításkor készült. Telepítsd az esemény telefonjaira, hogy megbízzanak a weboldalban.",
        CertificateTrusted = "Ez a gép megbízik benne.",
        CertificateNotTrusted = "Amíg ez a gép nem bízik meg benne, az itteni böngészők figyelmeztetnek a weboldalra.",
        TrustCertificate = "Telepítés erre a gépre",
        CertificateTrustedNow = "Ez a gép mostantól megbízik a tanúsítványban: az eredményjelző figyelmeztetés nélkül nyílik meg.",
        ExportCertificate = "Tanúsítvány exportálása…",
        CertificateFileType = "Tanúsítvány",
        CertificateExported = "Tanúsítvány exportálva: {0}",
        AdminPin = "Admin PIN-kód",
        AdminPinSet = "Ezzel oldható fel a játékok és események szerkesztése a weboldalon",
        AdminPinNotSet = "Még nincs beállítva. A játékok és események oldala kéri, amikor megnyitják.",
        AdminPinUnknown = "Ismeretlen, amíg az adatok nincsenek betöltve.",
        AdminPinWasReset = "Visszaállítva. A játékok és események oldala új PIN-kódot kér.",
        ResetAdminPin = "Admin PIN-kód visszaállítása…",
        ResetTitle = "Visszaállítod az admin PIN-kódot?",
        ResetText = "A játékok és események oldala zárolódik, és a következő megnyitáskor új admin PIN-kódot kér. A futó eseményeket, a csapatok és a játékvezető PIN-kódját ez nem érinti.",
        ResetAction = "PIN visszaállítása",
        Cancel = "Mégse",
        Data = "Adatok",
        ExportData = "Minden adat exportálása",
        ExportDescription = "Játékok, események, beállítások, fényképek és a tanúsítvány, JSON- és médiafájlokat tartalmazó zip-fájlban",
        Export = "Exportálás…",
        ZipFileType = "Zip-fájl",
        DataExported = "Adatok exportálva: {0} ({1}). Kezeld bizalmasan: a weboldal kulcsait is tartalmazza.",
        ImportData = "Adatok importálása",
        ImportDescription = "A gépen lévő összes adatot lecseréli egy exportált zip tartalmára, például egy másik gépre költözéskor",
        Import = "Importálás…",
        ImportTitle = "Importálod az adatokat?",
        ImportText = "A gépen lévő összes játék, esemény, beállítás, fénykép és a HTTPS-tanúsítvány lecserélődik a zip tartalmára. A telefonoknak meg kell bízniuk az importált tanúsítványban. A weboldal újraindul.",
        ImportBackup = "Előtte a jelenlegi adatok exportálása biztonsági mentésként",
        ImportAction = "Importálás",
        BackupSaved = "Biztonsági mentés: {0} · ",
        DataImported = "Adatok importálva, a weboldal újraindult",
        ImportedNotStarted = "Adatok importálva, de a weboldal nem tudott elindulni: lásd fent az állapotot.",
        DataFolder = "Adatmappa",
        OpenFolder = "Mappa megnyitása",
        About = "Névjegy",
        AboutTitle = "Gameboard {0}",
        AboutText = "Az ablak bezárása után a Gameboard tovább fut a tálcán. Leállításához válaszd a tálcamenü Kilépés parancsát.",
        ShowInFolder = "Megjelenítés a mappában",
        Close = "Bezárás",
        SaveFailed = "A módosítás mentése nem sikerült: {0}",
        CertificateFailed = "A tanúsítvány exportálása nem sikerült: {0}",
        TrustFailed = "A tanúsítványt nem sikerült telepíteni erre a gépre: {0}",
        ExportFailed = "Az adatok exportálása nem sikerült: {0}",
        BackupFailed = "A biztonsági mentés nem sikerült, ezért semmi sem lett importálva: {0}",
        ImportFailed = "Az adatok importálása nem sikerült, semmi sem változott: {0}",
    };

    public static DesktopTexts Of(Language language) => language == Server.Storage.Language.Hu ? Hu : En;

    /// <summary>The names of the languages in the language list, in the order of <see cref="Server.Storage.Language"/>.</summary>
    public static IReadOnlyList<string> LanguageNames { get; } = ["English", "Magyar"];

    /// <summary>Formats numbers and dates.</summary>
    public required CultureInfo Culture { get; init; }

    public required string TrayRunning { get; init; }
    public required string TrayStarting { get; init; }
    public required string TrayNotRunning { get; init; }
    public required string OpenScoreboard { get; init; }
    public required string Settings { get; init; }
    public required string Quit { get; init; }
    public required string WindowTitle { get; init; }
    public required string StatusRunning { get; init; }
    public required string StatusStarting { get; init; }
    public required string StatusRestarting { get; init; }
    public required string StatusFailed { get; init; }
    public required string NoDevices { get; init; }
    public required string OneDevice { get; init; }
    public required string Devices { get; init; }
    public required string EventRunning { get; init; }
    public required string EventsRunning { get; init; }
    public required string CopyAddress { get; init; }
    public required string Copied { get; init; }
    public required string TryAgain { get; init; }
    public required string PortUnavailable { get; init; }
    public required string DataFolderInUse { get; init; }
    public required string DataDamaged { get; init; }
    public required string StartFailed { get; init; }
    public required string General { get; init; }
    public required string Language { get; init; }
    public required string LanguageDescription { get; init; }
    public required string Website { get; init; }
    public required string Port { get; init; }
    public required string PortDescription { get; init; }
    public required string Apply { get; init; }
    public required string PortWarning { get; init; }
    public required string PortChanged { get; init; }
    public required string PortRefused { get; init; }
    public required string PortNotKept { get; init; }
    public required string PortStays { get; init; }
    public required string PortInvalid { get; init; }
    public required string Security { get; init; }
    public required string Certificate { get; init; }
    public required string CertificateDescription { get; init; }
    public required string CertificateNotLoaded { get; init; }
    public required string CertificateTrusted { get; init; }
    public required string CertificateNotTrusted { get; init; }
    public required string TrustCertificate { get; init; }
    public required string CertificateTrustedNow { get; init; }
    public required string ExportCertificate { get; init; }
    public required string CertificateFileType { get; init; }
    public required string CertificateExported { get; init; }
    public required string AdminPin { get; init; }
    public required string AdminPinSet { get; init; }
    public required string AdminPinNotSet { get; init; }
    public required string AdminPinUnknown { get; init; }
    public required string AdminPinWasReset { get; init; }
    public required string ResetAdminPin { get; init; }
    public required string ResetTitle { get; init; }
    public required string ResetText { get; init; }
    public required string ResetAction { get; init; }
    public required string Cancel { get; init; }
    public required string Data { get; init; }
    public required string ExportData { get; init; }
    public required string ExportDescription { get; init; }
    public required string Export { get; init; }
    public required string ZipFileType { get; init; }
    public required string DataExported { get; init; }
    public required string ImportData { get; init; }
    public required string ImportDescription { get; init; }
    public required string Import { get; init; }
    public required string ImportTitle { get; init; }
    public required string ImportText { get; init; }
    public required string ImportBackup { get; init; }
    public required string ImportAction { get; init; }
    public required string BackupSaved { get; init; }
    public required string DataImported { get; init; }
    public required string ImportedNotStarted { get; init; }
    public required string DataFolder { get; init; }
    public required string OpenFolder { get; init; }
    public required string About { get; init; }
    public required string AboutTitle { get; init; }
    public required string AboutText { get; init; }
    public required string ShowInFolder { get; init; }
    public required string Close { get; init; }
    public required string SaveFailed { get; init; }
    public required string CertificateFailed { get; init; }
    public required string TrustFailed { get; init; }
    public required string ExportFailed { get; init; }
    public required string BackupFailed { get; init; }
    public required string ImportFailed { get; init; }

    /// <summary>A text with its placeholders filled in, numbers and dates in the language's format.</summary>
    public string Format(string text, params object[] values) => string.Format(Culture, text, values);

    /// <summary>A file size: "148 MB", "12 kB".</summary>
    public string Size(long bytes) => bytes >= 1 << 20
        ? Format("{0:0.#} MB", bytes / (double)(1 << 20))
        : Format("{0:0.#} kB", bytes / 1024.0);
}
