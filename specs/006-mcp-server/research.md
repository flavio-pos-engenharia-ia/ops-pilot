# Research: OpsPilot MCP Server

## SDK package and version

- **Decision**: Use the user-requested `@modelcontextprotocol/sdk` v1 line, pinned by the
  project with a compatible range starting at `1.32.2`.
- **Rationale**: The repository already uses Zod 4, and the v1 SDK documentation confirms
  compatibility with Zod 4. The v1 release line matches the requested package name and remains
  in maintenance, with bug fixes and security updates promised for at least six months after
  the v2 release on 2026-07-27.
- **Alternatives considered**: The current SDK v2 is the stable line, but it split the server
  and client into `@modelcontextprotocol/server` and `@modelcontextprotocol/client`. It does
  not satisfy the explicit request for `@modelcontextprotocol/sdk`, so it is not selected.

## Server and stdio transport

- **Decision**: Create an `McpServer` and connect it to `StdioServerTransport`.
- **Rationale**: The SDK documents stdio for locally spawned integrations, with JSON-RPC
  messages on stdin/stdout. This directly fits the requested local server and avoids adding an
  HTTP listener or another runtime transport.
- **Alternatives considered**: Streamable HTTP is intended for remote servers and would add
  unrelated transport configuration and lifecycle concerns.

## Single-source tool schemas and handlers

- **Decision**: Build the MCP tool registrations from the existing tools returned by
  `createOpsTools`. Supply each existing tool's Zod object shape to the SDK's `inputSchema`,
  pass the existing name and description, and delegate execution to that tool's `invoke`.
- **Rationale**: The v1 SDK accepts Zod schemas for tool input and validates calls at the
  protocol boundary. Reusing the existing Zod field objects through `.schema.shape` avoids a
  second schema definition, while `invoke` retains the established validation, handler,
  service, and store path.
- **Alternatives considered**: Re-declaring MCP schemas or adding MCP-specific service
  handlers would duplicate behavior and risk drifting from the LangChain tools.

## Errors and output channels

- **Decision**: Return MCP tool results with `isError: true` for failed operations, and keep
  all diagnostics off stdout.
- **Rationale**: The SDK documents `isError: true` plus text content for tool failures. Its
  stdio guidance confirms stdout is the protocol channel and diagnostics belong on stderr;
  a non-protocol stdout line breaks client parsing.
- **Alternatives considered**: Throwing arbitrary exceptions or logging to stdout can make
  failures ambiguous or corrupt the protocol stream.

## End-to-end test strategy

- **Decision**: Use the SDK `Client` and `StdioClientTransport` in a `node:test` integration
  test to spawn the server, initialize a session, and call `listTools`.
- **Rationale**: The SDK client transport is designed to launch a local child process and
  communicate over its stdin/stdout. A real protocol handshake verifies startup, tool
  discovery, and the absence of stray stdout text without depending on external services.
  Point the child at a temporary `OPSPILOT_DB` and clean up the database after the session.
- **Alternatives considered**: A mocked transport would not verify the actual stdio process
  boundary or detect stdout contamination.

## Sources

- [MCP TypeScript SDK v1 documentation](https://ts.sdk.modelcontextprotocol.io/)
  — package line, Zod compatibility, and standard transports.
- [SDK v1 server guide](https://ts.sdk.modelcontextprotocol.io/server.html)
  — `McpServer`, `registerTool`, `StdioServerTransport`, and explicit `isError` results.
- [SDK v1 client guide](https://ts.sdk.modelcontextprotocol.io/client.html)
  — `Client`, `listTools`, and `StdioClientTransport` for spawned local servers.
- [SDK releases](https://github.com/modelcontextprotocol/typescript-sdk/releases)
  — v1.32.2 release and v2 release-line transition.
