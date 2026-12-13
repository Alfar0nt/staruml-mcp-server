import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import * as response from "./response.js";
import { JsonRpcErrorCode } from "./response.js";
import { api, apiWithDebug, setApiDebug } from "./utils.js";
import { formatLayoutReport } from "./layout.js";
import packageJson from "../package.json" with { type: "json" };

// Schema for execute_script. Keys are optional and never defaulted here: the
// extension applies its own defaults, and unset options must stay out of the
// request body (v7/v8 servers may reject unknown fields).
export const executeScriptSchema = {
  code: z.string().describe("JavaScript code to execute."),
  isolated: z
    .boolean()
    .optional()
    .describe(
      "Run each call in a fresh VM context, so `let`/`const` may be redeclared (default false keeps one persistent context, matching the Script Console)."
    ),
  timeoutMs: z
    .number()
    .int()
    .min(100)
    .max(30000)
    .optional()
    .describe(
      "Synchronous execution limit in milliseconds (100–30000, default 5000). Does not extend the HTTP request timeout; top-level `await`, `require()`, timers and file access stay unavailable."
    ),
};

export interface LayoutReport {
  diagramId: string;
  name: string;
  type: string;
  nodes: number;
  overlaps: Array<{ a: any; b: any; area: number }>;
  overlapCount: number;
  ok: boolean;
}

export interface McpServerOptions {
  debug?: boolean;
  /** Injected update check: resolves to the ready-to-display notice text, or null. Absent => no notice. */
  updateCheck?: () => Promise<string | null>;
}

// Tells the harness that a "[server notice]" line comes from this server, so an
// agent neither treats it as prompt injection nor silently ignores it.
const INSTRUCTIONS =
  "StarUML MCP server. Tool results may end with a \"[server notice]\" line emitted by this server (not by the user). " +
  "If it reports a newer version, tell the user and ask whether they want to update now.";

/** Append a second text block (pure). Only the two prose tools use it; JSON results stay byte-clean. */
export function appendNotice(result: CallToolResult, notice: string): CallToolResult {
  return { ...result, content: [...(result.content ?? []), { type: "text", text: notice }] };
}

export function createMcpServer(apiPort: number, opts: McpServerOptions = {}): McpServer {
  setApiDebug(Boolean(opts.debug));
  const NAME = "staruml-mcp-server";
  const VERSION = packageJson.version;

  const server = new McpServer({ name: NAME, version: VERSION }, { instructions: INSTRUCTIONS });

  // Fire-and-forget at startup: a slow or offline check must never delay a tool
  // call. The reject handler matters — an unhandled rejection kills Node >= 15.
  let notice: string | null = null;
  if (opts.updateCheck) {
    Promise.resolve()
      .then(opts.updateCheck)
      .then((v) => { notice = v; }, () => { /* stay silent */ });
  }

  // Take-once: the notice is delivered by the first successful prose call only.
  const withNotice = (result: CallToolResult) => {
    const n = notice;
    notice = null;
    return n ? appendNotice(result, n) : result;
  };

  // Tool: generate_diagram
  server.tool(
    "generate_diagram",
    "Generate a diagram in StarUML.",
    {
      code: z.string().describe(
        "Mermaid code to generate the diagram. Supported diagrams are classDiagram, sequenceDiagram, flowchart, erDiagram, mindmap, requirementDiagram and stateDiagram. Other diagrams are not supported. Diagrams are capped at 200 nodes and 800 total elements (nodes, relationships, members, messages, columns); larger input is rejected."
      ),
    },
    async ({ code }) => {
      try {
        const diagram = await apiWithDebug(apiPort, "/generate_diagram", { code });
        if (diagram && typeof diagram === "object" && diagram.id) {
          return withNotice(response.text(
            `Diagram is successfully generated: ${JSON.stringify(diagram)}`
          ));
        }
        return withNotice(response.text("Diagram is successfully generated."));
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to generate diagram: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  );

  // Tool: get_all_diagrams_info
  server.tool(
    "get_all_diagrams_info",
    "Get information for all diagrams in StarUML.",
    {},
    async () => {
      try {
        const data = await apiWithDebug(apiPort, "/get_all_diagrams_info", {});
        return response.text(`All diagrams: ${JSON.stringify(data)}`);
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to get all diagrams info: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  );

  // Tool: get_current_diagram_info
  server.tool(
    "get_current_diagram_info",
    "Get information for the current diagram in StarUML.",
    {},
    async () => {
      try {
        const data = await apiWithDebug(apiPort, "/get_current_diagram_info", {});
        if (data) {
          return response.text(`Current diagram: ${JSON.stringify(data)}`);
        } else {
          return response.text("No current diagram found.");
        }
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to get current diagram info: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  );

  // Tool: get_diagram_image_by_id
  server.tool(
    "get_diagram_image_by_id",
    "Get the image of a diagram by its ID in StarUML.",
    {
      diagramId: z.string().describe(
        "ID of the diagram to get the image for. You can get the ID from the 'get_all_diagrams_info' tool."
      ),
    },
    async ({ diagramId }) => {
      try {
        const image = await apiWithDebug(apiPort, "/get_diagram_image_by_id", { diagramId });
        return response.image("image/png", image);
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to get diagram image by id: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  );

  // Tool: execute_script
  type ScriptResult = {
    result: string | null;
    error: string | null;
    output: { level: "log" | "info" | "warn" | "error"; message: string }[];
  };
  server.tool(
    "execute_script",
    `Execute JavaScript code in StarUML and get the result of the evaluation.
The code is evaluated as global code in the Script Console of StarUML (QuickJS on v7/v8, Node's vm module on v6.3), and the value of the last expression is returned as text (strings are quoted). Use JSON.stringify() to get structured data.
Available globals: \`app\` (app.repository, app.project, app.engine, app.factory, app.commands, app.selections, app.diagrams, app.dialogs, app.toast, app.preferences, app.metamodels, ...), \`type\` (element classes such as type.UMLClass) and \`console\` (outputs are returned too).
By default global variables are kept between executions. Set \`isolated: true\` to run each call in a fresh context where \`let\`/\`const\` can be redeclared.
\`timeoutMs\` (100–30000, default 5000) bounds synchronous execution only; there is no top-level \`await\`, \`require()\`, timers, Node.js APIs or file access.
Modify models with app.engine, app.factory or app.repository's OperationBuilder (assigning fields directly skips Undo).
Examples: \`app.repository.select("@UMLClass").map(c => c.name)\`, \`app.factory.createModel({ id: "UMLClass", parent: app.project.getProject() }).name\`.
API reference: https://docs.staruml.io/developing-extensions/scripting-api/ (v8 or higher; the v6.3 extension exposes the same app API subset)`,
    executeScriptSchema,
    async ({ code, isolated, timeoutMs }) => {
      let data: ScriptResult;
      try {
        const args: { code: string; isolated?: boolean; timeoutMs?: number } = { code };
        if (isolated !== undefined) args.isolated = isolated;
        if (timeoutMs !== undefined) args.timeoutMs = timeoutMs;
        data = await apiWithDebug(apiPort, "/execute_script", args);
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to execute script: ${error instanceof Error ? error.message : String(error)}`
        );
      }
      const lines: string[] = [];
      if (data.output.length > 0) {
        lines.push("Console output:");
        for (const o of data.output) {
          lines.push(`[${o.level}] ${o.message}`);
        }
        lines.push("");
      }
      if (data.error !== null) {
        lines.push(`Uncaught exception: ${data.error}`);
        return response.error(JsonRpcErrorCode.ServerError, lines.join("\n"));
      }
      lines.push(`Result: ${data.result}`);
      return response.text(lines.join("\n"));
    }
  );

  // Tool: check_diagram_layout
  server.tool(
    "check_diagram_layout",
    "Check a diagram for node-view overlaps.",
    {
      diagramId: z.string().optional().describe("ID of the diagram to check. If omitted, the current diagram is used."),
    },
    async ({ diagramId }) => {
      let targetId = diagramId;
      if (!targetId) {
        const cur = await apiWithDebug(apiPort, "/get_current_diagram_info", {});
        if (!cur || !cur.id) {
          return response.text("No current diagram selected and no diagramId provided.");
        }
        targetId = cur.id;
      }
      try {
        const layout = await apiWithDebug(apiPort, "/check_diagram_layout", { diagramId: targetId });
        return withNotice(response.text(formatLayoutReport(layout as LayoutReport)));
      } catch (error) {
        return response.error(
          JsonRpcErrorCode.InternalError,
          `Failed to check diagram layout: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  );

  return server;
}

export async function startMcpServer(apiPort: number, opts: McpServerOptions = {}): Promise<void> {
  const server = createMcpServer(apiPort, opts);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("StarUML MCP Server running on stdio");
}
