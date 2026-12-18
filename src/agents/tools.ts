import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { IncidentService } from "../services/incident-service.js";
import { seedMercadinho } from "../store/seed-mercadinho.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

const listAlertsSchema = z.object({
  status: z
    .enum(["firing", "resolved", "all"])
    .default("firing")
    .describe("Estado dos alertas a consultar: firing, resolved ou all; padrão firing."),
});

const openIncidentSchema = z.object({
  title: z.string().trim().min(1).describe("Título conciso do incidente confirmado."),
  service: z.string().trim().min(1).describe("Slug de um serviço existente."),
  severity: z
    .enum(["sev1", "sev2", "sev3", "sev4", "critical", "high", "warning", "medium", "low"])
    .describe("Severidade do incidente: sev1–sev4 ou alias legado critical, high, warning, medium ou low."),
});

const resolveIncidentSchema = z.object({
  id: z.number().int().positive().describe("ID positivo do incidente que deve ser resolvido."),
});

const listIncidentsSchema = z.object({
  status: z
    .enum(["open", "resolved", "all"])
    .default("open")
    .describe("Estados de incidentes a consultar: open, resolved ou all; padrão open."),
});

const getRunbookSchema = z.object({
  service: z.string().trim().min(1).describe("Slug exato do serviço cujo runbook será consultado."),
});

const checkProviderStatusSchema = z.object({
  provider: z
    .enum(["github", "cloudflare"])
    .default("github")
    .describe("Provedor cujo status consultar: github ou cloudflare; padrão github."),
});

const providerStatusResponseSchema = z.object({
  status: z.object({
    indicator: z.string(),
    description: z.string(),
  }),
});

const providerStatusUrls = {
  github: "https://www.githubstatus.com/api/v2/status.json",
  cloudflare: "https://www.cloudflarestatus.com/api/v2/status.json",
} as const;

function statusRequestError(provider: keyof typeof providerStatusUrls, detail: string): string {
  return `Não consegui consultar o status de ${provider} (${detail}). Responda com base nos alertas internos e avise o plantonista da limitação.`;
}

function errorDetail(error: unknown): string {
  if (!(error instanceof Error) || !error.message.trim()) {
    return "erro sem detalhes";
  }
  return error.message.replace(/\s+/g, " ").trim();
}

async function fetchProviderStatus(
  provider: keyof typeof providerStatusUrls,
  doFetch: typeof fetch,
): Promise<string> {
  let attempt = 1;

  while (true) {
    const signal = AbortSignal.timeout(5_000);
    let response: Response;

    try {
      response = await doFetch(providerStatusUrls[provider], { signal });
    } catch (error) {
      if (attempt === 1) {
        attempt = 2;
        continue;
      }
      return statusRequestError(provider, errorDetail(error));
    }

    if (response.status >= 500) {
      if (attempt === 1) {
        attempt = 2;
        continue;
      }
      return statusRequestError(provider, `HTTP ${response.status}`);
    }

    if (!response.ok) {
      return statusRequestError(provider, `HTTP ${response.status}`);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError) && attempt === 1) {
        attempt = 2;
        continue;
      }
      const detail =
        error instanceof SyntaxError
          ? "JSON inválido"
          : errorDetail(error);
      return statusRequestError(provider, detail);
    }

    const parsed = providerStatusResponseSchema.safeParse(payload);
    if (!parsed.success) {
      return statusRequestError(
        provider,
        "resposta inválida; status.indicator e status.description são obrigatórios",
      );
    }

    return `${parsed.data.status.indicator} - ${parsed.data.status.description}`;
  }
}

export function createOpsTools(
  service: IncidentService,
  fetchImpl: typeof fetch = fetch,
) {
  const listAlerts = tool(
    async ({ status }) => JSON.stringify(await service.listAlerts(status)),
    {
      name: "list_alerts",
      description: "Consulta alertas para responder perguntas sobre disparos ou recuperação. Use quando pedirem o estado dos alertas ou dos serviços; não abre incidentes. Não exige serviço previamente conhecido. O campo status filtra por firing, resolved ou all e assume firing quando omitido. Retorna os alertas correspondentes com os dados do serviço.",
      schema: listAlertsSchema,
    },
  );
  const openIncident = tool(
    async (input) => JSON.stringify(await service.openIncident(input)),
    {
      name: "open_incident",
      description: "Registra um novo incidente confirmado. Use somente quando a pessoa pedir para abrir/registrar um incidente ou confirmar explicitamente que deve ser registrado; não use apenas para consultar alertas ou o estado do serviço. Requer um serviço existente. title é o título do incidente, service é o slug do serviço e severity é sev1–sev4 ou alias legado critical/high/warning/medium/low. Converte aliases para severidade canônica e retorna o incidente aberto criado.",
      schema: openIncidentSchema,
    },
  );
  const resolveIncident = tool(
    async ({ id }) => JSON.stringify(await service.resolveIncident(id)),
    {
      name: "resolve_incident",
      description: "Resolve um incidente identificado. Use após solicitação explícita de resolução e não apenas porque um alerta foi resolvido. Requer um incidente existente; id é seu ID positivo. Retorna o incidente resolvido e sua data de resolução, ou propaga erro explícito se o ID não existir.",
      schema: resolveIncidentSchema,
    },
  );

  const listIncidents = tool(
    async ({ status }) => JSON.stringify(await service.listIncidents(status)),
    {
      name: "list_incidents",
      description: "Consulta incidentes para acompanhar o estado operacional. Use quando pedirem incidentes abertos, resolvidos ou histórico; não altera registros. Não exige serviço previamente conhecido. status filtra por open, resolved ou all e assume open quando omitido. Retorna incidentes correspondentes com seus serviços.",
      schema: listIncidentsSchema,
    },
  );
  const getRunbook = tool(
    async ({ service: serviceSlug }) => {
      const runbook = await service.getRunbook(serviceSlug);
      return JSON.stringify(
        runbook ?? {
          found: false,
          serviceSlug,
          message: `Runbook not found for service '${serviceSlug}'.`,
        },
      );
    },
    {
      name: "get_runbook",
      description: "Consulta o procedimento de resposta de um serviço. Use quando solicitarem instruções operacionais daquele serviço. O slug exato do serviço é obrigatório; service identifica o serviço. Retorna somente o runbook correspondente ou uma resposta explícita de não encontrado, sem substituir por outro procedimento.",
      schema: getRunbookSchema,
    },
  );

  const checkProviderStatus = tool(
    async ({ provider }) => fetchProviderStatus(provider, fetchImpl),
    {
      name: "check_provider_status",
      description:
        "Consulta o status público do GitHub ou Cloudflare quando houver suspeita de problema externo, para ajudar a distinguir se a falha é local ou do provedor, ou se uma dependência está indisponível. provider identifica a página de status; aceita github ou cloudflare e assume github quando omitido. Retorna o indicador e a descrição atuais em uma linha.",
      schema: checkProviderStatusSchema,
    },
  );

  return [
    listAlerts,
    openIncident,
    resolveIncident,
    listIncidents,
    getRunbook,
    checkProviderStatus,
  ] as const;
}

const opsDbPathSchema = z.string().trim().min(1).default("./data/opspilot.db");

export function createRuntimeOpsTools(environment: NodeJS.ProcessEnv = process.env) {
  const path = opsDbPathSchema.parse(environment.OPSPILOT_DB);
  const store = new SqliteOpsStore(path);
  try {
    seedMercadinho(store);
  } catch (error) {
    store.close();
    throw error;
  }
  const service = new IncidentService(store);

  return {
    tools: createOpsTools(service),
    incidents: service,
    close: () => store.close(),
  };
}
