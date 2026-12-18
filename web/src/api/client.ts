import {
  apiErrorEnvelopeSchema,
  approvalDecisionResponseSchema,
  approvalDecisionSchema,
  chatHttpOutcomeSchema,
  normalizeApiBaseUrl,
  persistedRequestResponseSchema,
  type ApprovalDecision,
  type ApprovalDecisionResponse,
  type ChatHttpOutcome,
  type PersistedRequestResponse,
} from "../schemas/api.ts";

export class WarRoomApiError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly requestId: string | null;
  readonly userMessage: string;

  constructor(options: {
    userMessage: string;
    status?: number | null;
    code?: string | null;
    requestId?: string | null;
  }) {
    super(options.userMessage);
    this.name = "WarRoomApiError";
    this.userMessage = options.userMessage;
    this.status = options.status ?? null;
    this.code = options.code ?? null;
    this.requestId = options.requestId ?? null;
  }
}

export interface SendChatParams {
  apiBaseUrl: string;
  userId: string;
  message: string;
  conversationId?: string | null;
  strategy?: string;
  reflect?: boolean;
  includeTrace?: boolean;
  requireApproval?: boolean;
}

export interface DecideApprovalParams {
  apiBaseUrl: string;
  approvalId: string;
  userId: string;
  decision: ApprovalDecision;
}

export interface FetchRequestTraceParams {
  apiBaseUrl: string;
  requestId: string;
}

function humanizeHttpFailure(
  status: number,
  body: unknown,
  fallbackContext: string,
): { userMessage: string; code: string | null } {
  const parsedEnvelope = apiErrorEnvelopeSchema.safeParse(body);
  if (parsedEnvelope.success) {
    if ("error" in parsedEnvelope.data) {
      const { code } = parsedEnvelope.data.error;
      if (status === 404 && code === "REQUEST_NOT_FOUND") {
        return {
          code,
          userMessage:
            "O trace desta requisição não foi encontrado no servidor.",
        };
      }
      if (status === 404 && code === "APPROVAL_NOT_FOUND") {
        return {
          code,
          userMessage:
            "Esta solicitação de aprovação não foi encontrada ou expirou.",
        };
      }
      if (status === 409 && code === "APPROVAL_ALREADY_RESOLVED") {
        return {
          code,
          userMessage:
            "Esta solicitação já foi decidida anteriormente.",
        };
      }
      if (status === 503) {
        return {
          code,
          userMessage:
            "O serviço de IA ou persistência está temporariamente indisponível. Tente novamente em instantes.",
        };
      }
      if (status === 504) {
        return {
          code,
          userMessage:
            "O atendimento excedeu o tempo limite. Tente simplificar a consulta ou tentar novamente.",
        };
      }
      return {
        code,
        userMessage: `${fallbackContext} (HTTP ${status} — ${code}).`,
      };
    }

    const firstIssue = parsedEnvelope.data.issues[0]?.message;
    return {
      code: "VALIDATION_ERROR",
      userMessage: firstIssue
        ? `Dados inválidos na solicitação: ${firstIssue}`
        : `${fallbackContext} (dados inválidos).`,
    };
  }

  return {
    code: null,
    userMessage: `${fallbackContext} (HTTP ${status}). Verifique a disponibilidade da API.`,
  };
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function sendChat(
  params: SendChatParams,
  fetchImpl: typeof fetch = fetch,
): Promise<ChatHttpOutcome> {
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  const headerFallbackId = (response: Response) =>
    response.headers.get("x-request-id")?.trim() || null;

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        message: params.message.trim(),
        userId: params.userId.trim(),
        ...(params.conversationId ? { conversationId: params.conversationId } : {}),
        ...(params.strategy ? { strategy: params.strategy } : {}),
        ...(params.reflect !== undefined ? { reflect: params.reflect } : {}),
        includeTrace: params.includeTrace ?? false,
        requireApproval: params.requireApproval ?? true,
      }),
    });
  } catch {
    throw new WarRoomApiError({
      userMessage:
        "Não foi possível conectar à API do OpsPilot. Verifique a URL configurada na engrenagem e se o servidor está ativo.",
    });
  }

  const requestIdHeader = headerFallbackId(response);
  const rawBody = await safeReadJson(response);

  if (response.status !== 200 && response.status !== 202) {
    const { userMessage, code } = humanizeHttpFailure(
      response.status,
      rawBody,
      "Não foi possível concluir o atendimento no chat",
    );
    throw new WarRoomApiError({
      userMessage,
      status: response.status,
      code,
      requestId: requestIdHeader,
    });
  }

  const enrichedPayload =
    typeof rawBody === "object" && rawBody !== null && !Array.isArray(rawBody)
      ? {
          ...rawBody,
          ...(!("requestId" in rawBody) && requestIdHeader
            ? { requestId: requestIdHeader }
            : {}),
        }
      : rawBody;

  const parsed = chatHttpOutcomeSchema.safeParse({
    httpStatus: response.status,
    payload: enrichedPayload,
  });

  if (!parsed.success) {
    throw new WarRoomApiError({
      userMessage:
        "A API retornou uma resposta fora do contrato esperado pela War Room.",
      status: response.status,
      code: "INVALID_API_CONTRACT",
      requestId: requestIdHeader,
    });
  }

  return parsed.data;
}

export async function decideApproval(
  params: DecideApprovalParams,
  fetchImpl: typeof fetch = fetch,
): Promise<ApprovalDecisionResponse> {
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  const decision = approvalDecisionSchema.parse(params.decision);
  const encodedId = encodeURIComponent(params.approvalId.trim());

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat/approvals/${encodedId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        decision,
        userId: params.userId.trim(),
      }),
    });
  } catch {
    throw new WarRoomApiError({
      userMessage:
        "Não foi possível enviar sua decisão para a API. Verifique a conexão e tente novamente.",
    });
  }

  const requestIdHeader = response.headers.get("x-request-id")?.trim() || null;
  const rawBody = await safeReadJson(response);

  if (!response.ok) {
    const { userMessage, code } = humanizeHttpFailure(
      response.status,
      rawBody,
      "Não foi possível registrar a decisão da aprovação",
    );
    throw new WarRoomApiError({
      userMessage,
      status: response.status,
      code,
      requestId: requestIdHeader,
    });
  }

  const parsed = approvalDecisionResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new WarRoomApiError({
      userMessage:
        "A resposta da confirmação de aprovação não pôde ser validada.",
      status: response.status,
      code: "INVALID_APPROVAL_CONTRACT",
      requestId: requestIdHeader,
    });
  }

  return parsed.data;
}

export async function fetchRequestTrace(
  params: FetchRequestTraceParams,
  fetchImpl: typeof fetch = fetch,
): Promise<PersistedRequestResponse> {
  const baseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  const encodedId = encodeURIComponent(params.requestId.trim());

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/requests/${encodedId}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });
  } catch {
    throw new WarRoomApiError({
      userMessage:
        "Falha de conexão ao carregar o raciocínio desta resposta.",
    });
  }

  const rawBody = await safeReadJson(response);
  if (!response.ok) {
    const { userMessage, code } = humanizeHttpFailure(
      response.status,
      rawBody,
      "Não foi possível carregar o raciocínio desta requisição",
    );
    throw new WarRoomApiError({
      userMessage,
      status: response.status,
      code,
    });
  }

  const parsed = persistedRequestResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new WarRoomApiError({
      userMessage:
        "Os eventos de raciocínio retornados pela API violam o schema tipado esperado.",
      status: response.status,
      code: "INVALID_TRACE_CONTRACT",
    });
  }

  const orderedTrace = [...parsed.data.trace].sort(
    (left, right) => left.sequence - right.sequence,
  );

  return {
    ...parsed.data,
    trace: orderedTrace,
  };
}
