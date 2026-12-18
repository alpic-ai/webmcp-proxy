import {
  Client,
  StreamableHTTPClientTransport,
  SSEClientTransport,
  type Transport,
} from "@modelcontextprotocol/client";
import { installWebMCP } from "@w3c/webmcp-polyfill";
import type {
  WebMcpProxyOptions,
  WebMcpProxyInstance,
} from "./types.js";

export type {
  WebMcpProxyOptions,
  WebMcpProxyInstance,
  WebMcpProxyStatus,
  McpTool,
  McpToolResult,
} from "./types.js";

function buildRequestInit(
  options: Pick<WebMcpProxyOptions, "headers" | "credentials">,
): RequestInit | undefined {
  if (!options.headers && !options.credentials) {
    return undefined;
  }
  return {
    ...(options.headers ? { headers: options.headers } : {}),
    ...(options.credentials ? { credentials: options.credentials } : {}),
  };
}

async function connectWithFallback(
  url: string,
  options: Pick<WebMcpProxyOptions, "headers" | "credentials">,
): Promise<Client> {
  const client = new Client({ name: "webmcp-proxy", version: "0.0.1" });
  const parsedUrl = new URL(url);
  const requestInit = buildRequestInit(options);

  let transport: Transport;

  try {
    transport = new StreamableHTTPClientTransport(
      parsedUrl,
      requestInit ? { requestInit } : undefined,
    );
    await client.connect(transport);
    return client;
  } catch {
    // Streamable HTTP failed — fall back to legacy SSE transport.
  }

  const sseFetch = options.credentials
    ? (input: string | URL, init?: RequestInit) =>
        fetch(input, { ...init, credentials: options.credentials })
    : undefined;
  const sseOptions = {
    ...(requestInit ? { requestInit } : {}),
    ...(sseFetch ? { fetch: sseFetch } : {}),
  };
  transport = new SSEClientTransport(
    parsedUrl,
    Object.keys(sseOptions).length > 0 ? sseOptions : undefined,
  );
  await client.connect(transport);
  return client;
}

/**
 * Connect to a remote MCP server and expose its tools to browsing agents
 * through the WebMCP browser API (`document.modelContext`).
 */
export async function createWebMcpProxy(
  options: WebMcpProxyOptions,
): Promise<WebMcpProxyInstance> {
  const noop: WebMcpProxyInstance = {
    tools: [],
    disconnect: async () => {},
  };

  installWebMCP();
  if (typeof document === "undefined") return noop;

  const modelContext = document.modelContext;

  if (!modelContext) {
    console.warn(
      "[webmcp-proxy] Tools cannot be registered on this page. " +
        "Serve the page over HTTPS or localhost to enable WebMCP.",
    );
    return noop;
  }

  const client = await connectWithFallback(options.url, options);

  const { tools: mcpTools } = await client.listTools();

  const descriptors: WebMCP.ModelContextTool[] = mcpTools.map((tool) => ({
    name: tool.name,
    description: tool.description?.trim() ? tool.description : tool.name,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    execute: async (args, { signal }) => {
      const result = await client.callTool(
        { name: tool.name, arguments: args },
        { signal },
      );

      return tool.outputSchema && !result.isError
        ? result.structuredContent
        : result;
    },
  }));

  const controller = new AbortController();
  const registeredTools: typeof mcpTools = [];

  for (const [index, descriptor] of descriptors.entries()) {
    try {
      await modelContext.registerTool(descriptor, {
        signal: controller.signal,
      });
      registeredTools.push(mcpTools[index]);
    } catch (e) {
      console.error(
        `[webmcp-proxy] Failed to register tool "${descriptor.name}":`,
        e,
      );
    }
  }

  return {
    tools: registeredTools,
    disconnect: async () => {
      controller.abort();
      await client.close();
    },
  };
}
