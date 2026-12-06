using System.Xml.Linq;

namespace Gameboard.Desktop.Tests;

/// <summary>
/// The MSIX package's manifest, which package.ps1 builds and signs: installing it needs a trusted certificate (a
/// manual step, see plan.md), so these checks catch what would only show then.
/// </summary>
public sealed class PackageTests
{
    private static readonly XNamespace Foundation = "http://schemas.microsoft.com/appx/manifest/foundation/windows10";
    private static readonly XNamespace Desktop2 = "http://schemas.microsoft.com/appx/manifest/desktop/windows10/2";

    private readonly XDocument manifest = XDocument.Load(Path.Combine(BuildFacts.DesktopProject, "Package.appxmanifest"));
    private readonly XDocument project = XDocument.Load(Path.Combine(BuildFacts.DesktopProject, "Gameboard.Desktop.csproj"));

    [Fact]
    public void The_firewall_lets_phones_reach_the_website_on_every_network()
    {
        var rules = manifest.Descendants(Desktop2 + "FirewallRules").Single();
        // The program of the package, so the rule follows a port changed in the settings
        Assert.Equal(Property("AssemblyName") + ".exe", (string?)rules.Attribute("Executable"));
        var rule = rules.Elements(Desktop2 + "Rule").Single();
        Assert.Equal("in", (string?)rule.Attribute("Direction"));
        Assert.Equal("TCP", (string?)rule.Attribute("IPProtocol"));
        Assert.Equal("all", (string?)rule.Attribute("Profile"));
        Assert.Null(rule.Attribute("LocalPortMin"));
    }

    [Fact]
    public void The_package_is_signed_by_the_certificate_of_package_ps1_with_the_apps_version()
    {
        var identity = manifest.Root!.Element(Foundation + "Identity")!;
        var script = File.ReadAllText(Path.Combine(BuildFacts.DesktopProject, "..", "..", "package.ps1"));
        Assert.Contains($"$subject = '{(string?)identity.Attribute("Publisher")}'", script);
        // The package is made with $(Version) (the StampPackageVersion target); the manifest keeps a computer's build
        var version = Property("Version").Replace("$(BuildNumber)", Property("BuildNumber"));
        Assert.Equal(version + ".0", (string?)identity.Attribute("Version"));
    }

    [Fact]
    public void Every_package_gets_the_version_of_its_build()
    {
        var stamp = project.Descendants("Target").Single(target => (string?)target.Attribute("Name") == "StampPackageVersion");
        Assert.Equal("$(Version).0", (string?)stamp.Descendants("XmlPoke").Single().Attribute("Value"));
        Assert.Contains("-p:BuildNumber=$BuildNumber", File.ReadAllText(Path.Combine(BuildFacts.DesktopProject, "..", "..", "package.ps1")));
    }

    [Fact]
    public void The_package_runs_the_app_as_a_desktop_program()
    {
        Assert.Contains(manifest.Descendants(), element => element.Name.LocalName == "Capability" && (string?)element.Attribute("Name") == "runFullTrust");
        // Unpackaged by default (dotnet build, tests): package.ps1 asks for MSIX, Visual Studio builds the layout for F5
        var types = project.Descendants("WindowsPackageType").ToDictionary(type => type.Value, type => (string?)type.Attribute("Condition"));
        Assert.Equal(["MSIX", "None"], types.Keys.Order());
        Assert.Contains("'$(BuildingInsideVisualStudio)' == 'true'", types["MSIX"]);
        Assert.DoesNotContain("BuildingInsideVisualStudio", types["None"]);
        var profiles = File.ReadAllText(Path.Combine(BuildFacts.DesktopProject, "Properties", "launchSettings.json"));
        Assert.Contains("\"commandName\": \"MsixPackage\"", profiles);
    }

    private string Property(string name) => project.Descendants(name).Single().Value;
}
