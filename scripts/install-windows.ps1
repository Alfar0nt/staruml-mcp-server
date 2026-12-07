#!/usr/bin/env pwsh
<# 
.SYNOPSIS
    One-liner installer for StarUML MCP Server extension.
    Usage: powershell -c "irm https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/scripts/install-windows.ps1 | iex"
    Or: npx -y github:Alfar0nt/staruml-mcp-server install
#>

param(
    [string]$StarUmlHome = "",
    [int]$ApiPort = 58321
)

$ErrorActionPreference = "Stop"

function Write-Color([string]$Text, [ConsoleColor]$Color = "Cyan") {
    Write-Host $Text -ForegroundColor $Color
}

Write-Color "StarUML MCP Server — Windows installer"

# Locate repo (when run via npx github:...)
$exe = (Get-Command npx -ErrorAction SilentlyContinue).Source
if (-not $exe) { Write-Error "npx not found in PATH"; exit 1 }

# run npx to invoke the install command (which uses the CLI)
$args = @("install")
if ($StarUmlHome) { $args += "--staruml-home=$StarUmlHome" }
$args += "--api-port=$ApiPort"

Write-Color "Running: npx -y github:Alfar0nt/staruml-mcp-server $($args -join ' ')"
$proc = Start-Process -FilePath "npx" -ArgumentList ("-y github:Alfar0nt/staruml-mcp-server " + ($args -join " ")) -Wait -PassThru -NoNewWindow
if ($proc.ExitCode -ne 0) { Write-Error "Install command failed"; exit $proc.ExitCode }

Write-Color "Extension installed. Restart StarUML, then verify:"
Write-Color "  curl http://127.0.0.1:$ApiPort/"
Write-Color "Done."
