# Serves the game to this computer only, and opens it in the browser. Started by "Start game.cmd".
# Runs on the PowerShell that is part of Windows; nothing is installed.
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'

# Fixed: the browser keeps saves per address, port included.
$port = 47307
$address = "http://127.0.0.1:$port/"
$game = Join-Path (Split-Path -Parent $PSScriptRoot) 'game'
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'version.txt') -TotalCount 1).Trim()

if (-not (Test-Path -LiteralPath (Join-Path $game 'index.html'))) {
  Write-Host 'The folder "game" is missing or incomplete. Unpack the whole download again and keep its files together.'
  exit 1
}

# C# 5, which Windows PowerShell can compile.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public static class GameServer
{
    static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
        { ".json", "application/json" }, { ".wasm", "application/wasm" }, { ".glb", "model/gltf-binary" }, { ".webp", "image/webp" },
        { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".svg", "image/svg+xml" }, { ".woff2", "font/woff2" }, { ".txt", "text/plain; charset=utf-8" },
        { ".hdr", "application/octet-stream" }, { ".exr", "application/octet-stream" }, { ".ktx2", "image/ktx2" }, { ".bin", "application/octet-stream" }
    };
    static string root;
    static string host;
    static string version;

    public static void Start(string folder, int port, string release)
    {
        root = Path.GetFullPath(folder).TrimEnd('\\') + "\\";
        host = "127.0.0.1:" + port;
        version = release;
        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        listener.ExclusiveAddressUse = true;
        listener.Start(64);
        Thread accept = new Thread(delegate() {
            while (true) {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (SocketException) { continue; }
                ThreadPool.QueueUserWorkItem(delegate { Serve(client); });
            }
        });
        accept.IsBackground = true;
        accept.Start();
    }

    static void Serve(TcpClient client)
    {
        try {
            using (client) {
                client.NoDelay = true;
                client.ReceiveTimeout = 15000;
                client.SendTimeout = 60000;
                NetworkStream stream = client.GetStream();
                StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 4096);
                while (true) {
                    string line = reader.ReadLine();
                    if (string.IsNullOrEmpty(line)) return;
                    string asked = "";
                    string header;
                    while (!string.IsNullOrEmpty(header = reader.ReadLine()))
                        if (header.StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) asked = header.Substring(5).Trim();
                    string[] parts = line.Split(' ');
                    if (parts.Length != 3) return;
                    if (!Answer(stream, parts[0], parts[1], asked)) return;
                }
            }
        }
        // Whatever goes wrong with one connection must not end the game for the others.
        catch (Exception) { }
    }

    static bool Answer(Stream stream, string method, string target, string asked)
    {
        bool head = method == "HEAD";
        if (!head && method != "GET") return Plain(stream, "405 Method Not Allowed", "Only reading is possible.", head);
        // Another web page cannot reach the game under a name of its own.
        if (asked != host) return Plain(stream, "403 Forbidden", "Open the game at http://" + host + "/", head);
        string path = Uri.UnescapeDataString(target.Split('?')[0]);
        if (path == "/release-version") return Plain(stream, "200 OK", version, head);
        if (path.EndsWith("/")) path += "index.html";
        string file;
        try { file = Path.GetFullPath(root + path.TrimStart('/').Replace('/', '\\')); }
        catch (Exception) { return Plain(stream, "400 Bad Request", "Bad address.", head); }
        if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(file)) return Plain(stream, "404 Not Found", "Not found.", head);
        string type;
        if (!Types.TryGetValue(Path.GetExtension(file), out type)) type = "application/octet-stream";
        using (FileStream body = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            Head(stream, "200 OK", type, body.Length);
            if (!head) body.CopyTo(stream, 65536);
        }
        return true;
    }

    static bool Plain(Stream stream, string status, string text, bool head)
    {
        byte[] body = Encoding.UTF8.GetBytes(text);
        Head(stream, status, "text/plain; charset=utf-8", body.Length);
        if (!head) stream.Write(body, 0, body.Length);
        return true;
    }

    static void Head(Stream stream, string status, string type, long length)
    {
        // no-cache, so that an updated game is used at once.
        byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + length
            + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\n\r\n");
        stream.Write(head, 0, head.Length);
    }
}
'@

try {
  [GameServer]::Start($game, $port, $version)
} catch {
  $running = $null
  try { $running = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri ($address + 'release-version')).Content } catch { }
  if ($running -eq $version) {
    Write-Host 'The game is already running. Opening it in the browser.'
    if (-not $NoBrowser) { Start-Process $address }
    exit 0
  }
  if ($running) { Write-Host "Another version of the game ($running) is still running. Close its window, then start this one again." }
  else { Write-Host "Port $port is used by another program, so the game cannot start. Close that program or restart the computer, then try again." }
  exit 1
}

Write-Host "Neon Street Racer $version"
Write-Host ''
Write-Host "Playing at $address"
Write-Host 'Keep this window open while you play. Close it to stop the game.'
if (-not $NoBrowser) { Start-Process $address }
while ($true) { Start-Sleep -Seconds 3600 }
