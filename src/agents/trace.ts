import type { TraceEvent, TraceEventDraft } from "./types.js";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function displayLabel(key: string): string {
  const labels: Record<string, string> = {
    createdAt: "Criado em",
    id: "ID",
    resolvedAt: "Resolvido em",
    seedKey: "Chave do alerta",
    serviceId: "ID do serviço",
    severity: "Severidade",
    status: "Status",
    title: "Título",
  };

  return labels[key] ?? key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
}

function displayScalar(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null) {
    return "null";
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function isAlertWithService(value: unknown): value is JsonRecord & {
  id: number;
  severity: string;
  title: string;
  service: JsonRecord & { name: string };
} {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.severity === "string" &&
    typeof value.title === "string" &&
    isRecord(value.service) &&
    typeof value.service.name === "string"
  );
}

function formatAlertList(value: unknown[]): string | undefined {
  if (value.length === 0) {
    return "Nenhum alerta encontrado.";
  }
  if (!value.every(isAlertWithService)) {
    return undefined;
  }

  return value
    .map(
      (alert) =>
        `- ID: ${alert.id} | Serviço: ${alert.service.name} | Severidade: ${alert.severity} | Título: ${alert.title}`,
    )
    .join("\n");
}

function formatStructuredValue(value: unknown, indent = 0): string {
  const prefix = " ".repeat(indent);

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return `${prefix}(vazio)`;
    }

    return value
      .map((item) => `${prefix}- ${formatStructuredValue(item, indent + 2).trimStart()}`)
      .join("\n");
  }

  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, item]) => {
        const label = displayLabel(key);
        if (isRecord(item) || Array.isArray(item)) {
          return `${prefix}${label}:\n${formatStructuredValue(item, indent + 2)}`;
        }
        return `${prefix}${label}: ${displayScalar(item)}`;
      })
      .join("\n");
  }

  return `${prefix}${displayScalar(value)}`;
}

function formatToolResult(result: string): string {
  let value: unknown;

  try {
    value = JSON.parse(result);
  } catch {
    return result;
  }

  if (Array.isArray(value)) {
    const alerts = formatAlertList(value);
    if (alerts !== undefined) {
      return alerts;
    }
  }

  return formatStructuredValue(value);
}

function formatActionArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) {
    return "";
  }

  return `\n${entries
    .map(([key, value]) => `   ${displayLabel(key)}: ${formatStructuredValue(value)}`)
    .join("\n")}`;
}

export function sequenceTraceEvents(
  events: readonly TraceEventDraft[],
): TraceEvent[] {
  return events.map(
    (event, index) => ({ ...event, sequence: index + 1 }) as TraceEvent,
  );
}

export function createTraceRecorder() {
  const recorded: TraceEvent[] = [];

  return {
    add(event: TraceEventDraft): TraceEvent {
      const sequenced = {
        ...event,
        sequence: recorded.length + 1,
      } as TraceEvent;
      recorded.push(sequenced);
      return sequenced;
    },
    get events(): TraceEvent[] {
      return recorded.map((event) => ({ ...event }));
    },
  };
}

export function formatTrace(events: readonly TraceEvent[]): string {
  return [...events]
    .sort((left, right) => left.sequence - right.sequence)
    .map((event) => {
      const prefix = `${event.sequence}. [${event.node}]`;
      switch (event.type) {
        case "context": {
          const { instructions, memories, history, userMessage } = event.contextBreakdown;
          return `${prefix} [context] Tokens estimados — instruções: ${instructions}, memórias: ${memories}, histórico: ${history}, mensagem: ${userMessage}`;
        }
        case "route":
          return `${prefix} [route] ${event.route} (${event.source}): ${event.reason}`;
        case "fallback":
          return `${prefix} [fallback] ${event.fromModel} -> ${event.toModel}: ${event.reason}`;
        case "thought":
        case "critique":
        case "answer":
          return `${prefix} [${event.type}] ${event.content}`;
        case "summarize":
          return `${prefix} [summarize] ${event.messageCount} mensagens incorporadas ao resumo`;
        case "action":
          return `${prefix} [action] ${event.action.tool}${formatActionArgs(event.action.args)}`;
        case "observation": {
          const result = formatToolResult(event.observation.result);
          const formattedResult = result
            .split("\n")
            .map((line) => `   ${line}`)
            .join("\n");
          return `${prefix} [observation] ${event.observation.tool}\n${formattedResult}`;
        }
        case "plan":
          return event.steps.length === 0
            ? `${prefix} [plan] (sem passos)`
            : `${prefix} [plan]\n${event.steps
                .map((step, index) => `   ${index + 1}. ${step}`)
                .join("\n")}`;
      }
    })
    .join("\n");
}
