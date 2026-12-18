import type { AssistantAnswerItem, UserMessageItem } from "../state/war-room-reducer.ts";
import { TracePanel } from "./TracePanel.tsx";

export interface MessageTurnProps {
  item: UserMessageItem | AssistantAnswerItem;
  onToggleReasoning: (itemId: string) => void;
  onRetryReasoning: (itemId: string) => void;
}

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toISOString().slice(11, 19) + "Z";
}

export function MessageTurn({
  item,
  onToggleReasoning,
  onRetryReasoning,
}: MessageTurnProps) {
  if (item.kind === "user") {
    return (
      <article className="turn-card turn-card-user" aria-label="Mensagem do plantonista">
        <div className="turn-header">
          <span className="turn-author">Plantonista</span>
          <time className="turn-timestamp tabular-mono" dateTime={item.createdAt}>
            {formatTime(item.createdAt)}
          </time>
        </div>
        <p className="turn-content">{item.content}</p>
      </article>
    );
  }

  const traceRegionId = `trace-panel-${item.id}`;
  const isOpen = item.reasoning.open;

  return (
    <article className="turn-card" aria-label="Resposta do OpsPilot">
      <div className="turn-header">
        <span className="turn-author">OpsPilot</span>
        <time className="turn-timestamp tabular-mono" dateTime={item.createdAt}>
          {formatTime(item.createdAt)}
        </time>
      </div>

      <p className="turn-content">{item.answer}</p>

      <div className="turn-footer">
        <div className="turn-metrics" aria-label="Métricas operacionais da resposta">
          {item.metrics ? (
            <>
              <span className="metric-chip tabular-mono">
                {item.metrics.latencySeconds.toFixed(3)}s
              </span>
              <span className="metric-chip tabular-mono">
                {item.metrics.llmCalls} LLM {item.metrics.llmCalls === 1 ? "call" : "calls"}
              </span>
              {item.metrics.promptTokens !== null ? (
                <span className="metric-chip tabular-mono">
                  {item.metrics.promptTokens} tok
                </span>
              ) : null}
              {item.metrics.modelUsed ? (
                <span className="metric-chip tabular-mono">
                  {item.metrics.modelUsed}
                </span>
              ) : null}
            </>
          ) : null}
          <span className="metric-chip tabular-mono" title="Identificador da requisição">
            req: {item.requestId}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-subtle"
          aria-expanded={isOpen ? "true" : "false"}
          aria-controls={traceRegionId}
          onClick={() => onToggleReasoning(item.id)}
        >
          {isOpen ? "Ocultar raciocínio" : "Ver raciocínio"}
        </button>
      </div>

      {isOpen ? (
        <TracePanel
          regionId={traceRegionId}
          status={item.reasoning.status}
          trace={item.reasoning.trace}
          errorMessage={item.reasoning.errorMessage}
          onRetry={() => onRetryReasoning(item.id)}
        />
      ) : null}
    </article>
  );
}
