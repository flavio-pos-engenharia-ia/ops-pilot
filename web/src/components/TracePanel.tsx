import type { TraceEvent } from "../schemas/api.ts";

export interface TracePanelProps {
  regionId: string;
  status: "idle" | "loading" | "loaded" | "error";
  trace: TraceEvent[] | null;
  errorMessage: string | null;
  onRetry: () => void;
}

function formatArgValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function formatObservationResult(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return raw;
    }
  }
  return raw;
}

function renderTypedEventDetails(event: TraceEvent) {
  switch (event.type) {
    case "context":
      return (
        <div className="trace-kv-grid" role="group" aria-label="Tokens por seção de contexto">
          <div className="trace-kv-cell">
            <span className="trace-kv-label">Instruções</span>
            <span className="trace-kv-value tabular-mono">
              {event.contextBreakdown.instructions} tok
            </span>
          </div>
          <div className="trace-kv-cell">
            <span className="trace-kv-label">Memórias</span>
            <span className="trace-kv-value tabular-mono">
              {event.contextBreakdown.memories} tok
            </span>
          </div>
          <div className="trace-kv-cell">
            <span className="trace-kv-label">Histórico</span>
            <span className="trace-kv-value tabular-mono">
              {event.contextBreakdown.history} tok
            </span>
          </div>
          <div className="trace-kv-cell">
            <span className="trace-kv-label">Mensagem atual</span>
            <span className="trace-kv-value tabular-mono">
              {event.contextBreakdown.userMessage} tok
            </span>
          </div>
        </div>
      );

    case "summarize":
      return (
        <p className="turn-content">
          Histórico anterior compactado em resumo (<span className="tabular-mono">{event.messageCount}</span> mensagens consolidadas).
        </p>
      );

    case "route":
      return (
        <div>
          <p className="turn-content">
            Estratégia selecionada: <strong className="tabular-mono">{event.route}</strong>{" "}
            ({event.source === "automatic" ? "seleção automática" : "override explícito"}).
          </p>
          <p className="turn-content">{event.reason}</p>
        </div>
      );

    case "fallback":
      return (
        <div>
          <p className="turn-content">
            Troca automática de <span className="tabular-mono">{event.fromModel}</span> para{" "}
            <strong className="tabular-mono">{event.toModel}</strong>.
          </p>
          <p className="turn-content">Motivo: {event.reason}</p>
        </div>
      );

    case "thought":
      return <p className="turn-content">{event.content}</p>;

    case "plan":
      return event.steps.length > 0 ? (
        <ol className="trace-plan-steps">
          {event.steps.map((step, index) => (
            <li key={`${event.sequence}-${index}`}>{step}</li>
          ))}
        </ol>
      ) : (
        <p className="turn-content">Nenhum passo adicional pendente no plano.</p>
      );

    case "action": {
      const argEntries = Object.entries(event.action.args);
      return (
        <div>
          <p className="turn-content">
            Ferramenta: <strong className="tabular-mono">{event.action.tool}</strong>
          </p>
          {argEntries.length > 0 ? (
            <dl className="approval-args-list">
              {argEntries.map(([key, val]) => (
                <div key={key} style={{ display: "contents" }}>
                  <dt className="approval-args-key tabular-mono">{key}</dt>
                  <dd className="approval-args-val tabular-mono">{formatArgValue(val)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="turn-content">Sem argumentos adicionais.</p>
          )}
        </div>
      );
    }

    case "observation":
      return (
        <div>
          <p className="turn-content">
            Retorno de <strong className="tabular-mono">{event.observation.tool}</strong>:
          </p>
          <pre className="trace-code-block tabular-mono">
            {formatObservationResult(event.observation.result)}
          </pre>
        </div>
      );

    case "critique":
      return <p className="turn-content">{event.content}</p>;

    case "answer":
      return <p className="turn-content">{event.content}</p>;
  }
}

function traceEventMeta(type: TraceEvent["type"]): {
  label: string;
  badgeTone: "info" | "warning" | "ok" | "neutral";
} {
  switch (type) {
    case "context":
      return { label: "Orçamento de contexto", badgeTone: "neutral" };
    case "summarize":
      return { label: "Compactação de histórico", badgeTone: "neutral" };
    case "route":
      return { label: "Roteamento", badgeTone: "info" };
    case "fallback":
      return { label: "Fallback de modelo", badgeTone: "warning" };
    case "thought":
      return { label: "Pensamento", badgeTone: "neutral" };
    case "plan":
      return { label: "Plano de execução", badgeTone: "info" };
    case "action":
      return { label: "Chamada de ferramenta", badgeTone: "info" };
    case "observation":
      return { label: "Observação", badgeTone: "ok" };
    case "critique":
      return { label: "Crítica / Reflexão", badgeTone: "warning" };
    case "answer":
      return { label: "Resposta emitida", badgeTone: "ok" };
  }
}

export function TracePanel({
  regionId,
  status,
  trace,
  errorMessage,
  onRetry,
}: TracePanelProps) {
  const ordered = trace
    ? [...trace].sort((left, right) => left.sequence - right.sequence)
    : [];

  return (
    <section
      id={regionId}
      className="trace-region"
      aria-label="Etapas do raciocínio do agente"
    >
      <h3 className="trace-region-title">Raciocínio estruturado (trace tipado)</h3>

      {status === "loading" ? (
        <p className="turn-content" role="status" aria-live="polite">
          Carregando etapas do raciocínio...
        </p>
      ) : null}

      {status === "error" ? (
        <div className="error-banner" role="alert">
          <span>{errorMessage ?? "Falha ao carregar o raciocínio."}</span>
          <button type="button" className="btn" onClick={onRetry}>
            Tentar novamente
          </button>
        </div>
      ) : null}

      {status === "loaded" && ordered.length === 0 ? (
        <p className="turn-content">
          Nenhuma etapa intermediária foi registrada para esta requisição.
        </p>
      ) : null}

      {status === "loaded" && ordered.length > 0 ? (
        <ol className="trace-list">
          {ordered.map((event) => {
            const meta = traceEventMeta(event.type);
            const toneClass =
              meta.badgeTone === "neutral"
                ? "status-badge"
                : `status-badge status-badge-${meta.badgeTone}`;
            return (
              <li key={event.sequence} className="trace-item">
                <div className="trace-item-header">
                  <span className="status-badge tabular-mono">#{event.sequence}</span>
                  <span className={toneClass}>{meta.label}</span>
                  <span className="metric-chip tabular-mono">node: {event.node}</span>
                </div>
                {renderTypedEventDetails(event)}
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
