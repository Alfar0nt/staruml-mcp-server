#!/usr/bin/env node
import { parseArgs, CliError, runCli } from "./cli.js";
async function main() {
    let opts;
    try {
        opts = parseArgs(process.argv.slice(2));
    }
    catch (e) {
        if (e instanceof CliError) {
            console.error(e.message);
        }
        else {
            console.error("Error:", e instanceof Error ? e.message : String(e));
        }
        console.error("Run 'staruml-mcp-server --help' for usage.");
        process.exit(1);
    }
    try {
        await runCli(opts);
    }
    catch (e) {
        console.error("Fatal error:", e instanceof Error ? e.message : String(e));
        process.exit(1);
    }
}
main();
