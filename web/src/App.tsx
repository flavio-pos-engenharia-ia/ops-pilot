import { useEffect, useReducer } from "react";
import {
  WarRoomApiError,
  decideApproval,
  fetchRequestTrace,
  sendChat,
} from "./api/client.ts";
import { ApiSettingsDialog } from "./components/ApiSettingsDialog.tsx";
import { ApprovalCard } from "./components/ApprovalCard.tsx";
import { ChatComposer } from "./components/ChatComposer.tsx";
import { EmptyWarRoomState } from "./components/EmptyWarRoomState.tsx";
import { HeaderBar } from "./components/HeaderBar.tsx";
import { MessageTurn } from "./components/MessageTurn.tsx";
import type { ApprovalDecision, ThemeMode } from "./schemas/api.ts";
import {
  loadApiBaseUrl,
  loadOrCreateUserId,
  loadThemeMode,
  resetApiBaseUrl,
  resolveDefaultApiBaseUrl,
  resolveEffectiveTheme,
  saveApiBaseUrl,
  saveThemeMode,
} from "./state/storage.ts";
import {
  createInitialWarRoomState,
  warRoomReducer,
} from "./state/war-room-reducer.ts";

function nextClientId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const ENV_DEFAULT_API_URL = resolveDefaultApiBaseUrl(
  typeof import.meta !== "undefined" && import.meta.env
    ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
    : undefined,
);

export function App() {
  const [state, dispatch] = useReducer(
    warRoomReducer,
    undefined,
    () =>
      createInitialWarRoomState({
        userId: loadOrCreateUserId(),
        apiBaseUrl: loadApiBaseUrl(undefined, ENV_DEFAULT_API_URL),
        theme: loadThemeMode(),
      }),
  );

  // Sincronização reativa de Dark Mode + prefers-color-scheme
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return;
    }

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const applyTheme = () => {
      const effective = resolveEffectiveTheme(
        state.theme,
        mediaQuery?.matches ?? false,
      );
      document.documentElement.setAttribute("data-theme", effective);
    };

    applyTheme();

    if (!mediaQuery) {
      return;
    }

    mediaQuery.addEventListener("change", applyTheme);
    return () => {
      mediaQuery.removeEventListener("change", applyTheme);
    };
  }, [state.theme]);

  async function submitMessage(rawMessage: string) {
    const trimmed = rawMessage.trim();
    if (!trimmed || state.isSending) {
      return;
    }

    const userItemId = nextClientId("user");
    dispatch({
      type: "SEND_STARTED",
      userItemId,
      message: trimmed,
      createdAt: new Date().toISOString(),
    });

    try {
      const outcome = await sendChat({
        apiBaseUrl: state.apiBaseUrl,
        userId: state.userId,
        message: trimmed,
        conversationId: state.conversationId,
        requireApproval: true,
      });

      if (outcome.httpStatus === 200) {
        dispatch({
          type: "SEND_SUCCEEDED_200",
          assistantItemId: nextClientId("assistant"),
          createdAt: new Date().toISOString(),
          payload: outcome.payload,
        });
      } else {
        dispatch({
          type: "SEND_SUCCEEDED_202",
          approvalItemId: nextClientId("approval"),
          createdAt: new Date().toISOString(),
          payload: outcome.payload,
        });
      }
    } catch (error) {
      const errorMessage =
        error instanceof WarRoomApiError
          ? error.userMessage
          : "Falha inesperada ao enviar a mensagem. Tente novamente.";
      dispatch({
        type: "SEND_FAILED",
        failedUserItemId: userItemId,
        failedMessage: trimmed,
        errorMessage,
      });
    }
  }

  async function loadReasoningForItem(itemId: string) {
    const target = state.items.find(
      (entry) => entry.kind === "assistant" && entry.id === itemId,
    );
    if (!target || target.kind !== "assistant") {
      return;
    }

    dispatch({ type: "TRACE_LOAD_STARTED", itemId });
    try {
      const record = await fetchRequestTrace({
        apiBaseUrl: state.apiBaseUrl,
        requestId: target.requestId,
      });
      dispatch({
        type: "TRACE_LOAD_SUCCEEDED",
        itemId,
        trace: record.trace,
      });
    } catch (error) {
      const errorMessage =
        error instanceof WarRoomApiError
          ? error.userMessage
          : "Não foi possível carregar o raciocínio desta resposta.";
      dispatch({
        type: "TRACE_LOAD_FAILED",
        itemId,
        errorMessage,
      });
    }
  }

  function handleToggleReasoning(itemId: string) {
    const target = state.items.find(
      (entry) => entry.kind === "assistant" && entry.id === itemId,
    );
    if (!target || target.kind !== "assistant") {
      return;
    }

    if (!target.reasoning.open && target.reasoning.status === "idle") {
      void loadReasoningForItem(itemId);
      return;
    }

    dispatch({ type: "TRACE_TOGGLED", itemId });
  }

  async function handleApprovalDecision(
    itemId: string,
    decision: ApprovalDecision,
  ) {
    const target = state.items.find(
      (entry) => entry.kind === "approval" && entry.id === itemId,
    );
    if (
      !target ||
      target.kind !== "approval" ||
      target.decisionState !== "pending"
    ) {
      return;
    }

    dispatch({ type: "APPROVAL_DECISION_STARTED", itemId, decision });

    try {
      const response = await decideApproval({
        apiBaseUrl: state.apiBaseUrl,
        approvalId: target.approvalId,
        userId: state.userId,
        decision,
      });
      dispatch({
        type: "APPROVAL_DECISION_SUCCEEDED",
        itemId,
        assistantItemId: nextClientId("assistant"),
        createdAt: new Date().toISOString(),
        response,
      });
    } catch (error) {
      const errorMessage =
        error instanceof WarRoomApiError
          ? error.userMessage
          : "Não foi possível enviar a decisão. Tente novamente.";
      dispatch({
        type: "APPROVAL_DECISION_FAILED",
        itemId,
        errorMessage,
      });
    }
  }

  function handleThemeChange(mode: ThemeMode) {
    const saved = saveThemeMode(mode);
    dispatch({ type: "THEME_CHANGED", theme: saved });
  }

  function handleSaveApiUrl(normalizedUrl: string) {
    const saved = saveApiBaseUrl(normalizedUrl);
    dispatch({ type: "API_BASE_URL_UPDATED", apiBaseUrl: saved });
  }

  function handleResetApiUrl() {
    const restored = resetApiBaseUrl(undefined, ENV_DEFAULT_API_URL);
    dispatch({ type: "API_BASE_URL_UPDATED", apiBaseUrl: restored });
  }

  const hasConversation =
    state.conversationId !== null || state.items.length > 0;

  return (
    <div className="war-room-shell">
      <HeaderBar
        apiBaseUrl={state.apiBaseUrl}
        theme={state.theme}
        hasConversation={hasConversation}
        onNewConversation={() => dispatch({ type: "NEW_CONVERSATION" })}
        onThemeChange={handleThemeChange}
        onOpenSettings={() => dispatch({ type: "SETTINGS_OPENED" })}
      />

      <main className="war-room-main" aria-live="polite">
        {state.items.length === 0 ? (
          <EmptyWarRoomState
            onSelectPrompt={(prompt) => {
              void submitMessage(prompt);
            }}
          />
        ) : (
          <ol className="war-room-timeline" aria-label="Histórico da conversa de plantão">
            {state.items.map((item) => (
              <li key={item.id}>
                {item.kind === "approval" ? (
                  <ApprovalCard
                    item={item}
                    onDecide={(cardId, decision) => {
                      void handleApprovalDecision(cardId, decision);
                    }}
                  />
                ) : (
                  <MessageTurn
                    item={item}
                    onToggleReasoning={handleToggleReasoning}
                    onRetryReasoning={(targetId) => {
                      void loadReasoningForItem(targetId);
                    }}
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </main>

      <ChatComposer
        draft={state.draft}
        isSending={state.isSending}
        errorMessage={state.sendError}
        onDraftChange={(draft) => dispatch({ type: "DRAFT_CHANGED", draft })}
        onSubmit={() => {
          void submitMessage(state.draft);
        }}
        onRetry={() => {
          void submitMessage(state.draft);
        }}
      />

      {state.isSettingsOpen ? (
        <ApiSettingsDialog
          isOpen={state.isSettingsOpen}
          currentUrl={state.apiBaseUrl}
          defaultUrl={ENV_DEFAULT_API_URL}
          onSave={handleSaveApiUrl}
          onReset={handleResetApiUrl}
          onClose={() => dispatch({ type: "SETTINGS_CLOSED" })}
        />
      ) : null}
    </div>
  );
}
