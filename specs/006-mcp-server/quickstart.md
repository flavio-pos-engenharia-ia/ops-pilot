# Quickstart: OpsPilot MCP Server

## Prerequisites

- Node.js 24 LTS
- Project dependencies installed
- No external credentials or network services are required

## Run the server

Start the server with the project command:

```sh
npm run mcp
```

The server communicates with its MCP client over stdio. Do not start it as an interactive
terminal command expecting a human-readable startup message on stdout.

## Validate tool discovery and protocol output

Run the focused MCP server test:

```sh
node --import tsx --test src/mcp/*.test.ts
```

The tests start isolated server processes and exercise initialization, tool discovery,
alert queries, incident creation/resolution, and explicit error responses. Each test uses
temporary SQLite storage. The protocol client also fails if unexpected text contaminates
stdout.

## Validate project quality

```sh
npm run typecheck
npm test
```

Expected outcome: the MCP protocol test and the existing project checks pass without access to
external services.
