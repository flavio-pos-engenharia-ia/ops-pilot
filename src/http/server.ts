import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import express, {
  type ErrorRequestHandler,
  type Express,
} from "express";
import { z } from "zod";
import { createStrategyRegistry } from "../agents/index.js";
import { wrapToolsWithApprovalGate } from "../agents/approval-tools.js";
import { createModel, parseModelConfig } from "../agents/model.js";
import { createRuntimeOpsTools } from "../agents/tools.js";
import { createForgetPreferenceTool } from "../agents/memory-tools.js";
import { createDecideApprovalController } from "../controllers/approvals-controller.js";
import { createChatController } from "../controllers/chat-controller.js";
import { createRememberMemoryController } from "../controllers/memories-controller.js";
import { createGetRequestController } from "../controllers/requests-controller.js";
import { createGetStatsController } from "../controllers/stats-controller.js";
import { createLearningReflector } from "../memory/learning-reflector.js";
import { createTraceLogger } from "../obs/logger.js";
import { MemoryApprovalStore } from "../store/approval-store.js";
import { MemoryRequestTraceStore } from "../store/request-trace-store.js";
import { SqliteApprovalStore } from "../store/sqlite-approval-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteMemoryStore } from "../store/sqlite-memory-store.js";
import { SqliteRequestTraceStore } from "../store/sqlite-request-trace-store.js";
import {
  ApprovalService,
  createIncidentMutationExecutor,
  type ApprovalMutationExecutor,
} from "../services/approval-service.js";
import { MemoryService } from "../services/memory-service.js";
import { RequestService } from "../services/request-service.js";
import { StatsService } from "../services/stats-service.js";
import { createConversationSummarizer } from "../services/conversation-summarizer.js";
import {
  ChatService,
  type ChatServiceDependencies,
} from "../services/chat-service.js";
import {
  ApprovalAlreadyResolvedError,
  ApprovalNotFoundError,
  ChatTimeoutError,
  ConversationSummaryUnavailableError,
  ConversationNotFoundError,
  IncidentNotFoundError,
  InvalidIncidentSeverityError,
  MemoryUnavailableError,
  ModelUnavailableError,
  RequestNotFoundError,
  RequestTracePersistenceError,
  ServiceNotFoundError,
  UnknownStrategyError,
} from "../services/domain-errors.js";
import { createCorsMiddleware } from "./cors.js";

const portSchema = z.coerce.number().int().min(1).max(65_535).default(3000);

export function parsePort(environment: NodeJS.ProcessEnv = process.env): number {
  return portSchema.parse(environment.PORT);
}

export interface ChatAppDependencies extends ChatServiceDependencies {
  corsOrigin?: string;
  executeApprovalMutation?: ApprovalMutationExecutor;
}

function isInvalidJsonError(
  error: unknown,
): error is SyntaxError & { status: 400; type: "entity.parse.failed" } {
  return (
    error instanceof SyntaxError &&
    "status" in error &&
    error.status === 400 &&
    "type" in error &&
    "type" in error &&
    error.type === "entity.parse.failed"
  );
}

function unexpectedErrorHandler(): ErrorRequestHandler {
  return (error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    if (isInvalidJsonError(error)) {
      response.status(400).json({
        issues: [
          {
            code: "invalid_json",
            path: [],
            message: "Request body must contain valid JSON",
          },
        ],
      });
      return;
    }

    if (error instanceof UnknownStrategyError) {
      response.status(422).json({
        error: {
          code: error.code,
          message: "Unknown strategy",
        },
      });
      return;
    }

    if (
      error instanceof ServiceNotFoundError ||
      error instanceof IncidentNotFoundError ||
      error instanceof InvalidIncidentSeverityError
    ) {
      response.status(422).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
      return;
    }

    if (error instanceof ConversationNotFoundError) {
      response.status(404).json({
        error: {
          code: error.code,
          message: "Conversation not found",
        },
      });
      return;
    }

    if (error instanceof RequestNotFoundError) {
      response.status(404).json({
        error: {
          code: error.code,
          message: "Request not found",
        },
      });
      return;
    }

    if (error instanceof ApprovalNotFoundError) {
      response.status(404).json({
        error: {
          code: error.code,
          message: "Approval request not found",
        },
      });
      return;
    }

    if (error instanceof ApprovalAlreadyResolvedError) {
      response.status(409).json({
        error: {
          code: error.code,
          message: "Approval request has already been decided",
        },
      });
      return;
    }

    if (error instanceof RequestTracePersistenceError) {
      console.error(`Request trace operation failed: ${error.name}`);
      response.status(503).json({
        error: {
          code: error.code,
          message: "Request trace is temporarily unavailable",
        },
      });
      return;
    }

    if (error instanceof MemoryUnavailableError) {
      console.error(`Memory operation failed: ${error.name}`);
      response.status(503).json({
        error: {
          code: error.code,
          message: "Memory is temporarily unavailable",
        },
      });
      return;
    }

    if (error instanceof ConversationSummaryUnavailableError) {
      console.error(`Conversation summary operation failed: ${error.name}`);
      response.status(503).json({
        error: {
          code: error.code,
          message: "Conversation summary is temporarily unavailable",
        },
      });
      return;
    }

    if (error instanceof ModelUnavailableError) {
      console.error(`Model operation failed: ${error.name}`);
      response.status(503).json({
        error: {
          code: error.code,
          message: "Language model is temporarily unavailable",
        },
      });
      return;
    }

    if (error instanceof ChatTimeoutError) {
      response.status(504).json({
        error: {
          code: error.code,
          message: "Chat execution timed out",
        },
      });
      return;
    }

    const name = error instanceof Error ? error.name : "UnknownError";
    console.error(`Chat request failed: ${name}`);
    response.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
    });
  };
}

export function createChatApp(dependencies: ChatAppDependencies): Express {
  const app = express();
  const requests = dependencies.requests ?? new MemoryRequestTraceStore();
  const approvals = dependencies.approvals ?? new MemoryApprovalStore();
  const service = new ChatService({ ...dependencies, requests, approvals });
  const approvalService = new ApprovalService({
    approvals,
    conversations: dependencies.conversations,
    requests,
    logger: dependencies.logger,
    executeMutation: dependencies.executeApprovalMutation,
    now: dependencies.now,
  });
  const requestService = new RequestService(requests);
  const statsService = new StatsService(requests, { now: dependencies.now });
  const memoryService = new MemoryService(dependencies.memory);

  app.use(createCorsMiddleware({ allowedOrigin: dependencies.corsOrigin }));
  app.use("/chat", (_request, response, next) => {
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.set("X-Request-Id", requestId);
    next();
  });
  app.use(express.json());
  app.post("/chat", createChatController(service));
  app.post(
    "/chat/approvals/:id",
    createDecideApprovalController(approvalService),
  );
  app.get("/requests/:id", createGetRequestController(requestService));
  app.get("/stats", createGetStatsController(statsService));
  app.post("/memories", createRememberMemoryController(memoryService));
  app.use(unexpectedErrorHandler());

  return app;
}

export interface RunningChatServer {
  port: number;
  close(): Promise<void>;
}

export async function startServer(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<RunningChatServer> {
  const port = parsePort(environment);
  const runtime = createRuntimeOpsTools(environment);
  let conversations: SqliteConversationStore | undefined;
  let memories: SqliteMemoryStore | undefined;
  let requests: SqliteRequestTraceStore | undefined;
  let approvals: SqliteApprovalStore | undefined;
  let server: ReturnType<typeof createServer> | undefined;
  try {
    const databasePath = environment.OPSPILOT_DB?.trim() ?? "./data/opspilot.db";
    conversations = new SqliteConversationStore(databasePath);
    const memoryStore = new SqliteMemoryStore(databasePath);
    memories = memoryStore;
    requests = new SqliteRequestTraceStore(databasePath);
    approvals = new SqliteApprovalStore(databasePath);
    const logger = createTraceLogger();
    const { primaryModel } = parseModelConfig(environment);
    const modelFactory = () => createModel(environment);
    const strategies = createStrategyRegistry({
      tools: wrapToolsWithApprovalGate(runtime.tools),
      modelFactory,
    });
    const learningReflector = createLearningReflector({
      modelFactory,
      memory: memoryStore,
    });
    server = createServer(
      createChatApp({
        corsOrigin: environment.CORS_ORIGIN,
        primaryModel,
        modelFactory,
        strategies,
        conversations,
        requests,
        approvals,
        executeApprovalMutation: createIncidentMutationExecutor(
          runtime.incidents,
        ),
        logger,
        memory: memoryStore,
        summarizer: createConversationSummarizer({
          modelFactory,
        }),
        learningReflector,
        forgetPreferenceToolFactory: (userId, memoryIds) =>
          createForgetPreferenceTool({
            userId,
            memoryIds,
            memory: memoryStore,
          }),
      }),
    );
    const listening = once(server, "listening");
    server.listen(port);
    await listening;
  } catch (error) {
    try {
      approvals?.close();
    } finally {
      try {
        requests?.close();
      } finally {
        try {
          memories?.close();
        } finally {
          try {
            conversations?.close();
          } finally {
            runtime.close();
          }
        }
      }
    }
    throw error;
  }

  if (!conversations || !memories || !requests || !approvals || !server) {
    approvals?.close();
    requests?.close();
    memories?.close();
    conversations?.close();
    runtime.close();
    throw new Error("Chat server startup did not initialize its dependencies");
  }

  return {
    port,
    async close() {
      try {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          });
        });
      } finally {
        try {
          approvals.close();
        } finally {
          try {
            requests.close();
          } finally {
            try {
              memories.close();
            } finally {
              try {
                conversations.close();
              } finally {
                runtime.close();
              }
            }
          }
        }
      }
    },
  };
}
