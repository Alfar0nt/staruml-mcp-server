#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Guided installer for the StarUML MCP Server extension (Windows).

.DESCRIPTION
    Installs the StarUML v6.3 extension into the per-user extensions folder,
    runs the doctor, and prints the MCP client snippets. Nothing under
    C:\Program Files\StarUML is modified.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/scripts/install-windows.ps1 | iex"

.EXAMPLE
    npx -y github:Alfar0nt/staruml-mcp-server#v0.4.0 install
#>

param(
    [string]$StarUmlHome = "",
    [int]$ApiPort = 58321,
    [switch]$SkipDoctor
)

$ErrorActionPreference = "Stop"
$Tag = "v0.4.0"
$Package = "github:Alfar0nt/staruml-mcp-server#$Tag"

function Say([string]$Text, [ConsoleColor]$Color = "Cyan") {
    Write-Host $Text -ForegroundColor $Color
}

Say "StarUML MCP Server - Windows installer"

# 1. Prerequisite: Node.js / npx
if (-not (Get-Command npx -ErrorAction SilentlyContinue)) {
    Write-Error "npx not found. Install Node.js >= 22 (https://nodejs.org) and reopen the terminal."
    exit 1
}

# 2. Install the extension (per-user, no admin)
$installArgs = @("-y", $Package, "install", "--api-port=$ApiPort")
if ($StarUmlHome) { $installArgs += "--staruml-home=$StarUmlHome" }

Say "Installing extension: npx $($installArgs -join ' ')"
& npx @installArgs
if ($LASTEXITCODE -ne 0) {
    Write-Error "Extension install failed (exit $LASTEXITCODE)."
    exit $LASTEXITCODE
}

# 3. Diagnose (StarUML may still need a restart before health is green)
if (-not $SkipDoctor) {
    $doctorArgs = @("-y", $Package, "doctor", "--api-port=$ApiPort")
    if ($StarUmlHome) { $doctorArgs += "--staruml-home=$StarUmlHome" }
    Say ""
    Say "Checking installation..."
    & npx @doctorArgs
}

# 4. Next steps + client config
Say ""
Say "Next steps:" Yellow
Say "  1. Save your work, close StarUML completely, reopen it, and open a project."
Say "  2. Verify the API: curl http://127.0.0.1:$ApiPort/"
Say "  3. Add the server to your MCP client:"
Write-Host @"
OpenCode (project opencode.jsonc or ~/.config/opencode/opencode.jsonc):
{
  "mcp": {
    "servers": {
      "staruml": {
        "type": "local",
        "command": ["npx", "-y", "$Package", "serve", "--api-port=$ApiPort"],
        "protocol": "legacy"
      }
    }
  }
}

Claude Desktop (claude_desktop_config.json):
{
  "mcpServers": {
    "staruml": {
      "command": "npx",
      "args": ["-y", "$Package", "serve", "--api-port=$ApiPort"]
    }
  }
}
"@
Say ""
Say "Done. Full guide: https://github.com/Alfar0nt/staruml-mcp-server/blob/main/AGENT-INSTALL.md" Green