namespace Gameboard.Domain;

internal static class Time
{
    public static DateTimeOffset Max(DateTimeOffset a, DateTimeOffset b) => a > b ? a : b;
}
