using System.Net;

namespace Gameboard.Server.Security;

/// <summary>Another program listens on the port of the settings, so the website must not start on it.</summary>
/// <param name="listener">The address and port the other program listens on.</param>
public sealed class PortInUseException(int port, IPEndPoint listener)
    : IOException($"Port {port} is used by another program (it listens on {listener}).");
