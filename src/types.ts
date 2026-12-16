import type { Tool, CallToolResult } from "@modelcontextprotocol/client";

export type McpTool = Tool;
export type McpToolResult = CallToolResult;

export interface WebMcpProxyOptions {
  /** URL of the remote MCP server (Streamable HTTP or SSE endpoint). */
  url: string;
  /** Additional headers sent with every request to the MCP server (e.g. `Authorization`). */
  headers?: Record<string, string>;
  /** Controls whether credentials (such as cookies) are sent with requests to the MCP server. */
  credentials?: RequestCredentials;
}

export type WebMcpProxyStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export interface WebMcpProxyInstance {
  /** The list of MCP tools that were discovered and registered with WebMCP. */
  tools: McpTool[];
  /** Unregister all tools from WebMCP and close the MCP connection. */
  disconnect: () => Promise<void>;
}
