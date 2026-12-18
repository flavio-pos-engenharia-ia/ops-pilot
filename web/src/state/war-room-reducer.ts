import type {
  ApprovalDecision,
  ApprovalDecisionResponse,
  ChatCompletedPayload,
  ChatPendingApprovalPayload,
  PublicChatMetrics,
  ThemeMode,
  TraceEvent,
} from "../schemas/api.ts";

export interface ReasoningPanelState {
  open: boolean;
  status: "idle" | "loading" | "loaded" | "error";
  trace: TraceEvent[] | null;
  errorMessage: string | null;
}

export interface UserMessageItem {
  id: string;
  kind: "user";
  content: string;
  createdAt: string;
}

export interface AssistantAnswerItem {
  id: string;
  kind: "assistant";
  requestId: string;
  conversationId: string;
  answer: string;
  metrics?: PublicChatMetrics;
  createdAt: string;
  reasoning: ReasoningPanelState;
}

export type ApprovalCardDecisionState =
  | "pending"
  | "approving"
  | "denying"
  | "approved"
  | "denied";

export interface ApprovalCardItem {
  id: string;
  kind: "approval";
  approvalId: string;
  requestId: string;
  conversationId: string;
  action: {
    tool: string;
    summary: string;
    args: Record<string, unknown>;
  };
  createdAt: string;
  decisionState: ApprovalCardDecisionState;
  errorMessage: string | null;
}

export type TimelineItem =
  | UserMessageItem
  | AssistantAnswerItem
  | ApprovalCardItem;

export interface WarRoomState {
  userId: string;
  conversationId: string | null;
  apiBaseUrl: string;
  isSettingsOpen: boolean;
  theme: ThemeMode;
  draft: string;
  isSending: boolean;
  sendError: string | null;
  items: TimelineItem[];
}

export type WarRoomAction =
  | { type: "DRAFT_CHANGED"; draft: string }
  | {
      type: "SEND_STARTED";
      userItemId: string;
      message: string;
      createdAt: string;
    }
  | {
      type: "SEND_SUCCEEDED_200";
      assistantItemId: string;
      createdAt: string;
      payload: ChatCompletedPayload;
    }
  | {
      type: "SEND_SUCCEEDED_202";
      approvalItemId: string;
      createdAt: string;
      payload: ChatPendingApprovalPayload;
    }
  | {
      type: "SEND_FAILED";
      failedUserItemId: string;
      failedMessage: string;
      errorMessage: string;
    }
  | { type: "TRACE_TOGGLED"; itemId: string }
  | { type: "TRACE_LOAD_STARTED"; itemId: string }
  | {
      type: "TRACE_LOAD_SUCCEEDED";
      itemId: string;
      trace: TraceEvent[];
    }
  | {
      type: "TRACE_LOAD_FAILED";
      itemId: string;
      errorMessage: string;
    }
  | {
      type: "APPROVAL_DECISION_STARTED";
      itemId: string;
      decision: ApprovalDecision;
    }
  | {
      type: "APPROVAL_DECISION_SUCCEEDED";
      itemId: string;
      assistantItemId: string;
      createdAt: string;
      response: ApprovalDecisionResponse;
    }
  | {
      type: "APPROVAL_DECISION_FAILED";
      itemId: string;
      errorMessage: string;
    }
  | { type: "SETTINGS_OPENED" }
  | { type: "SETTINGS_CLOSED" }
  | { type: "API_BASE_URL_UPDATED"; apiBaseUrl: string }
  | { type: "THEME_CHANGED"; theme: ThemeMode }
  | { type: "NEW_CONVERSATION" };

export function createInitialWarRoomState(init: {
  userId: string;
  apiBaseUrl: string;
  theme: ThemeMode;
}): WarRoomState {
  return {
    userId: init.userId,
    conversationId: null,
    apiBaseUrl: init.apiBaseUrl,
    isSettingsOpen: false,
    theme: init.theme,
    draft: "",
    isSending: false,
    sendError: null,
    items: [],
  };
}

function summarizeActionFallback(tool: string, args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) {
    return `Confirmar execução de ${tool}`;
  }
  const preview = entries
    .map(([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(", ");
  return `Confirmar ${tool} (${preview})`;
}

export function warRoomReducer(
  state: WarRoomState,
  action: WarRoomAction,
): WarRoomState {
  switch (action.type) {
    case "DRAFT_CHANGED":
      return {
        ...state,
        draft: action.draft,
        sendError: null,
      };

    case "SEND_STARTED":
      return {
        ...state,
        isSending: true,
        sendError: null,
        draft: "",
        items: [
          ...state.items,
          {
            id: action.userItemId,
            kind: "user",
            content: action.message,
            createdAt: action.createdAt,
          },
        ],
      };

    case "SEND_SUCCEEDED_200": {
      const inlineTrace = action.payload.trace
        ? [...action.payload.trace].sort((a, b) => a.sequence - b.sequence)
        : null;
      return {
        ...state,
        isSending: false,
        sendError: null,
        conversationId: action.payload.conversationId,
        items: [
          ...state.items,
          {
            id: action.assistantItemId,
            kind: "assistant",
            requestId: action.payload.requestId,
            conversationId: action.payload.conversationId,
            answer: action.payload.answer,
            metrics: action.payload.metrics,
            createdAt: action.createdAt,
            reasoning: {
              open: false,
              status: inlineTrace ? "loaded" : "idle",
              trace: inlineTrace,
              errorMessage: null,
            },
          },
        ],
      };
    }

    case "SEND_SUCCEEDED_202": {
      const summary =
        action.payload.action.summary?.trim() ||
        summarizeActionFallback(
          action.payload.action.tool,
          action.payload.action.args,
        );
      return {
        ...state,
        isSending: false,
        sendError: null,
        conversationId: action.payload.conversationId,
        items: [
          ...state.items,
          {
            id: action.approvalItemId,
            kind: "approval",
            approvalId: action.payload.approvalId,
            requestId: action.payload.requestId,
            conversationId: action.payload.conversationId,
            action: {
              tool: action.payload.action.tool,
              summary,
              args: action.payload.action.args,
            },
            createdAt: action.createdAt,
            decisionState: "pending",
            errorMessage: null,
          },
        ],
      };
    }

    case "SEND_FAILED":
      return {
        ...state,
        isSending: false,
        draft: state.draft.trim().length > 0 ? state.draft : action.failedMessage,
        sendError: action.errorMessage,
        items: state.items.filter((item) => item.id !== action.failedUserItemId),
      };

    case "TRACE_TOGGLED":
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "assistant" && item.id === action.itemId
            ? {
                ...item,
                reasoning: {
                  ...item.reasoning,
                  open: !item.reasoning.open,
                },
              }
            : item,
        ),
      };

    case "TRACE_LOAD_STARTED":
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "assistant" && item.id === action.itemId
            ? {
                ...item,
                reasoning: {
                  ...item.reasoning,
                  open: true,
                  status: "loading",
                  errorMessage: null,
                },
              }
            : item,
        ),
      };

    case "TRACE_LOAD_SUCCEEDED": {
      const ordered = [...action.trace].sort((a, b) => a.sequence - b.sequence);
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "assistant" && item.id === action.itemId
            ? {
                ...item,
                reasoning: {
                  open: true,
                  status: "loaded",
                  trace: ordered,
                  errorMessage: null,
                },
              }
            : item,
        ),
      };
    }

    case "TRACE_LOAD_FAILED":
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "assistant" && item.id === action.itemId
            ? {
                ...item,
                reasoning: {
                  ...item.reasoning,
                  open: true,
                  status: "error",
                  errorMessage: action.errorMessage,
                },
              }
            : item,
        ),
      };

    case "APPROVAL_DECISION_STARTED":
      return {
        ...state,
        items: state.items.map((item) => {
          if (item.kind !== "approval" || item.id !== action.itemId) {
            return item;
          }
          if (item.decisionState !== "pending") {
            return item;
          }
          return {
            ...item,
            decisionState:
              action.decision === "approve" ? "approving" : "denying",
            errorMessage: null,
          };
        }),
      };

    case "APPROVAL_DECISION_SUCCEEDED": {
      const inlineTrace = action.response.trace
        ? [...action.response.trace].sort((a, b) => a.sequence - b.sequence)
        : null;
      const updatedItems = state.items.map((item) =>
        item.kind === "approval" && item.id === action.itemId
          ? {
              ...item,
              decisionState: action.response.status,
              errorMessage: null,
            }
          : item,
      );

      updatedItems.push({
        id: action.assistantItemId,
        kind: "assistant",
        requestId: action.response.requestId,
        conversationId: action.response.conversationId,
        answer: action.response.answer,
        ...(action.response.metrics ? { metrics: action.response.metrics } : {}),
        createdAt: action.createdAt,
        reasoning: {
          open: false,
          status: inlineTrace ? "loaded" : "idle",
          trace: inlineTrace,
          errorMessage: null,
        },
      });

      return {
        ...state,
        conversationId: action.response.conversationId,
        items: updatedItems,
      };
    }

    case "APPROVAL_DECISION_FAILED":
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "approval" && item.id === action.itemId
            ? {
                ...item,
                decisionState: "pending",
                errorMessage: action.errorMessage,
              }
            : item,
        ),
      };

    case "SETTINGS_OPENED":
      return { ...state, isSettingsOpen: true };

    case "SETTINGS_CLOSED":
      return { ...state, isSettingsOpen: false };

    case "API_BASE_URL_UPDATED":
      return {
        ...state,
        apiBaseUrl: action.apiBaseUrl,
        isSettingsOpen: false,
      };

    case "THEME_CHANGED":
      return { ...state, theme: action.theme };

    case "NEW_CONVERSATION":
      return {
        ...state,
        conversationId: null,
        isSending: false,
        sendError: null,
        draft: "",
        items: [],
      };
  }
}
