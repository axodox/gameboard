using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Gameboard.Desktop;

/// <summary>
/// A card of the settings window (as in Windows 11 Settings): an icon, a header with a description, the controls on
/// the right, and optionally something under them (a warning). In a narrow window the controls move under the text,
/// so long texts (Hungarian) keep their room.
/// </summary>
public sealed partial class SettingsCard : UserControl
{
    /// <summary>Below this width the controls go under the text.</summary>
    private const double NarrowWidth = 600;

    public static readonly DependencyProperty IconProperty = Register(nameof(Icon), typeof(object));
    public static readonly DependencyProperty HeaderProperty = Register(nameof(Header), typeof(string), "");
    public static readonly DependencyProperty DescriptionProperty = Register(nameof(Description), typeof(string), "");
    public static readonly DependencyProperty ActionsProperty = Register(nameof(Actions), typeof(object));
    public static readonly DependencyProperty ExtraProperty = Register(nameof(Extra), typeof(object));

    public SettingsCard()
    {
        InitializeComponent();
        SizeChanged += (_, e) => Arrange(e.NewSize.Width < NarrowWidth);
    }

    /// <summary>A <see cref="FontIcon"/>, or the status dot.</summary>
    public object? Icon
    {
        get => GetValue(IconProperty);
        set => SetValue(IconProperty, value);
    }

    public string Header
    {
        get => (string)GetValue(HeaderProperty);
        set => SetValue(HeaderProperty, value);
    }

    public string Description
    {
        get => (string)GetValue(DescriptionProperty);
        set => SetValue(DescriptionProperty, value);
    }

    /// <summary>The buttons and boxes on the right.</summary>
    public object? Actions
    {
        get => GetValue(ActionsProperty);
        set => SetValue(ActionsProperty, value);
    }

    /// <summary>Shown under the card's text and controls, e.g. a warning.</summary>
    public object? Extra
    {
        get => GetValue(ExtraProperty);
        set => SetValue(ExtraProperty, value);
    }

    /// <summary>The header in bold (the status card).</summary>
    public bool IsHeaderStrong
    {
        get => HeaderText.FontWeight.Weight == FontWeights.SemiBold.Weight;
        set => HeaderText.FontWeight = value ? FontWeights.SemiBold : FontWeights.Normal;
    }

    /// <summary>The description can be selected and copied (the address).</summary>
    public bool IsDescriptionSelectable
    {
        get => DescriptionText.IsTextSelectionEnabled;
        set => DescriptionText.IsTextSelectionEnabled = value;
    }

    /// <summary>The description is a path: monospaced, and it can be selected and copied.</summary>
    public bool IsDescriptionPath
    {
        get => DescriptionText.FontFamily.Source == PathFont.Source;
        set
        {
            IsDescriptionSelectable = value;
            if (value) DescriptionText.FontFamily = PathFont;
        }
    }

    private static FontFamily PathFont { get; } = new("Consolas");

    private static DependencyProperty Register(string name, Type type, object? defaultValue = null) =>
        DependencyProperty.Register(name, type, typeof(SettingsCard), new PropertyMetadata(defaultValue));

    private void Arrange(bool narrow)
    {
        Grid.SetRow(ActionsPresenter, narrow ? 1 : 0);
        Grid.SetColumn(ActionsPresenter, narrow ? 1 : 2);
        Grid.SetColumnSpan(ActionsPresenter, narrow ? 2 : 1);
        ActionsPresenter.HorizontalAlignment = narrow ? HorizontalAlignment.Left : HorizontalAlignment.Stretch;
        // No row spacing in the grid: empty rows would still take it
        ActionsPresenter.Margin = new Thickness(0, narrow ? 10 : 0, 0, 0);
    }
}
