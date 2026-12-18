import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createModel } from "./agents/model.js";
import { createPlanAndExecuteStrategy } from "./agents/plan-and-execute.js";
import { createReactStrategy } from "./agents/react.js";
import { createOpsTools } from "./agents/tools.js";
import type { ReasoningStrategy, StrategyResult } from "./agents/types.js";
import { IncidentService } from "./services/incident-service.js";
import type {
  AlertWithService,
  IncidentRecord,
} from "./store/ops-store.js";
import {
  MemoryIncidentStore,
  type MemoryIncidentStoreSnapshot,
} from "./services/memory-incident-store.js";
import { createSeededMemoryStore } from "./services/memory-seed.js";

const scenarioIds = ["C1", "C2", "C3"] as const;
const scenarioIdSchema = z.enum(scenarioIds);
const firingAlertSchema = z.object({
  id: z.number().int(),
  serviceId: z.number().int(),
  seedKey: z.string(),
  status: z.enum(["firing", "resolved"]),
  severity: z.enum(["critical", "high", "medium", "low"]),
  title: z.string(),
  service: z.object({
    id: z.number().int(),
    slug: z.string(),
    name: z.string(),
    tier: z.enum(["tier-1", "tier-2", "tier-3"]),
  }),
});

export type BenchmarkScenarioId = (typeof scenarioIds)[number];

interface BenchmarkScenario {
  id: BenchmarkScenarioId;
  label: string;
  question: string;
}

const scenarios: readonly BenchmarkScenario[] = [
  {
    id: "C1",
    label: "direto",
    question: "Quantos alertas críticos estão disparando?",
  },
  {
    id: "C2",
    label: "estruturado",
    question:
      "Abra três incidentes sev2 para checkout, payments e inventory, nessa mesma ordem, e resolva o primeiro.",
  },
  {
    id: "C3",
    label: "dinâmico",
    question:
      "Dos alertas disparando, abra um incidente para o alerta de menor ID e diga quantos outros alertas disparando sobraram.",
  },
];

export interface BenchOptions {
  scenarios: BenchmarkScenarioId[];
  noReplanner: boolean;
}

export interface BenchRow {
  scenario: string;
  strategy: "react" | "plan-and-execute";
  correct: boolean;
  llmCalls: number;
  latencyMs: number;
}

function parseScenarioList(value: string): BenchmarkScenarioId[] {
  const values = value.split(",").map((scenario) => scenario.trim());
  if (values.length === 0 || values.some((scenario) => !scenario)) {
    throw new Error("A opção --scenario exige C1, C2 ou C3.");
  }

  return values.map((scenario) => {
    const parsed = scenarioIdSchema.safeParse(scenario);
    if (!parsed.success) {
      throw new Error(
        `Cenário desconhecido '${scenario}'. Use C1, C2 ou C3.`,
      );
    }
    return parsed.data;
  });
}

export function parseBenchArgs(args: readonly string[]): BenchOptions {
  const selected: BenchmarkScenarioId[] = [];
  let scenarioWasProvided = false;
  let noReplanner = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]!;

    if (argument === "--no-replanner") {
      noReplanner = true;
      continue;
    }

    if (argument === "--scenario") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("A opção --scenario exige C1, C2 ou C3.");
      }
      selected.push(...parseScenarioList(value));
      scenarioWasProvided = true;
      index += 1;
      continue;
    }

    if (argument.startsWith("--scenario=")) {
      selected.push(...parseScenarioList(argument.slice("--scenario=".length)));
      scenarioWasProvided = true;
      continue;
    }

    throw new Error(`Opção desconhecida: ${argument}`);
  }

  const scenarios = scenarioWasProvided ? selected : [...scenarioIds];
  if (new Set(scenarios).size !== scenarios.length) {
    throw new Error("Não repita cenários na opção --scenario.");
  }

  return { scenarios, noReplanner };
}

function parseAlertObservation(result: string): AlertWithService[] | undefined {
  const start = result.indexOf("[");
  const end = result.lastIndexOf("]");
  if (start < 0 || end < start) {
    return undefined;
  }

  let value: unknown;
  try {
    value = JSON.parse(result.slice(start, end + 1));
  } catch {
    return undefined;
  }

  const parsed = z.array(firingAlertSchema).safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function observedFiringAlerts(result: StrategyResult): AlertWithService[] | undefined {
  for (const event of result.trace) {
    if (event.type !== "observation" || event.observation.tool !== "list_alerts") {
      continue;
    }

    const alerts = parseAlertObservation(event.observation.result);
    if (alerts) {
      return alerts.filter(({ status }) => status === "firing");
    }
  }

  return undefined;
}

function answerContainsAlertCount(answer: string, count: number): boolean {
  const words: Record<number, string[]> = {
    0: ["zero"],
    1: ["um", "uma"],
    2: ["dois", "duas"],
    3: ["tres"],
    4: ["quatro"],
    5: ["cinco"],
    6: ["seis"],
    7: ["sete"],
    8: ["oito"],
    9: ["nove"],
    10: ["dez"],
  };
  const tokens = [String(count), ...(words[count] ?? [])].join("|");
  const numberBeforeAlerts = new RegExp(
    `\\b(?:${tokens})\\b(?:\\s+[\\p{L}\\d-]+){0,3}\\s+alertas?\\b`,
    "u",
  );
  const numberAfterAlerts = new RegExp(
    `\\balertas?\\b(?:\\s+[\\p{L}\\d-]+){0,3}\\s+\\b(?:${tokens})\\b`,
    "u",
  );
  const normalized = answer
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

  return numberBeforeAlerts.test(normalized) || numberAfterAlerts.test(normalized);
}

function existingIncidentsUnchanged(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
): boolean {
  return before.incidents.every((incident) => {
    const current = after.incidents.find(({ id }) => id === incident.id);
    return current !== undefined && isDeepStrictEqual(current, incident);
  });
}

function unchangedReferenceData(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
): boolean {
  return (
    isDeepStrictEqual(before.services, after.services) &&
    isDeepStrictEqual(before.alerts, after.alerts)
  );
}

function newIncidents(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
): IncidentRecord[] {
  const previousIds = new Set(before.incidents.map(({ id }) => id));
  return after.incidents
    .filter(({ id }) => !previousIds.has(id))
    .sort((left, right) => left.id - right.id);
}

function scoreC1(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
  result: StrategyResult,
): boolean {
  const firingBefore = before.alerts.filter(({ status }) => status === "firing");
  const criticalCount = firingBefore.filter(
    ({ severity }) => severity.toLowerCase() === "critical",
  ).length;
  const observed = observedFiringAlerts(result);

  return (
    isDeepStrictEqual(before, after) &&
    observed !== undefined &&
    isDeepStrictEqual(
      observed.map(({ id }) => id).sort((left, right) => left - right),
      firingBefore.map(({ id }) => id).sort((left, right) => left - right),
    ) &&
    answerContainsAlertCount(result.answer, criticalCount)
  );
}

function scoreC2(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
): boolean {
  if (
    !unchangedReferenceData(before, after) ||
    !existingIncidentsUnchanged(before, after)
  ) {
    return false;
  }

  const created = newIncidents(before, after);
  const expectedSlugs = ["checkout", "payments", "inventory"];
  const services = new Map(before.services.map((service) => [service.slug, service]));

  return (
    created.length === expectedSlugs.length &&
    created.every(
      (incident, index) =>
        incident.serviceId === services.get(expectedSlugs[index]!)?.id &&
        incident.severity.toLowerCase() === "sev2" &&
        incident.status === (index === 0 ? "resolved" : "open"),
    )
  );
}

function scoreC3(
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
  result: StrategyResult,
): boolean {
  if (
    !unchangedReferenceData(before, after) ||
    !existingIncidentsUnchanged(before, after)
  ) {
    return false;
  }

  const firingBefore = before.alerts.filter(({ status }) => status === "firing");
  const oldest = firingBefore.reduce<MemoryIncidentSnapshotAlert | undefined>(
    (current, alert) => (!current || alert.id < current.id ? alert : current),
    undefined,
  );
  const observed = observedFiringAlerts(result);
  const created = newIncidents(before, after);
  const serviceIds = new Set(before.services.map(({ id }) => id));

  return (
    oldest !== undefined &&
    serviceIds.has(oldest.serviceId) &&
    created.length === 1 &&
    created[0]?.serviceId === oldest.serviceId &&
    created[0]?.status === "open" &&
    observed !== undefined &&
    isDeepStrictEqual(
      observed.map(({ id }) => id).sort((left, right) => left - right),
      firingBefore.map(({ id }) => id).sort((left, right) => left - right),
    ) &&
    answerContainsAlertCount(result.answer, firingBefore.length - 1)
  );
}

type MemoryIncidentSnapshotAlert = MemoryIncidentStoreSnapshot["alerts"][number];

export function scoreScenario(
  scenario: BenchmarkScenarioId,
  before: MemoryIncidentStoreSnapshot,
  after: MemoryIncidentStoreSnapshot,
  result: StrategyResult,
): boolean {
  switch (scenario) {
    case "C1":
      return scoreC1(before, after, result);
    case "C2":
      return scoreC2(before, after);
    case "C3":
      return scoreC3(before, after, result);
  }
}

export function renderResults(rows: readonly BenchRow[]): string {
  const headers = ["cenário", "estratégia", "acerto", "llCalls", "latencyMs"];
  const values = rows.map((row) => [
    row.scenario,
    row.strategy,
    row.correct ? "sim" : "não",
    String(row.llmCalls),
    row.latencyMs.toFixed(2),
  ]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...values.map((row) => row[index]!.length)),
  );
  const formatRow = (row: string[]) =>
    `| ${row.map((value, index) => value.padEnd(widths[index]!)).join(" | ")} |`;
  const separator = `|-${widths.map((width) => "-".repeat(width)).join("-|-")}-|`;

  return [formatRow(headers), separator, ...values.map(formatRow)].join("\n");
}

async function runCell(
  scenario: BenchmarkScenario,
  strategyName: BenchRow["strategy"],
  noReplanner: boolean,
): Promise<BenchRow> {
  const store: MemoryIncidentStore = await createSeededMemoryStore();
  const before = store.snapshot();
  const tools = createOpsTools(new IncidentService(store));
  const strategy: ReasoningStrategy =
    strategyName === "react"
      ? createReactStrategy({ modelFactory: createModel, tools })
      : createPlanAndExecuteStrategy({
          modelFactory: createModel,
          tools,
          enableReplanner: !noReplanner,
        });
  const result = await strategy.run({
    question: scenario.question,
    maxIterations: 8,
  });
  const after = store.snapshot();

  return {
    scenario: `${scenario.id} - ${scenario.label}`,
    strategy: strategyName,
    correct: scoreScenario(scenario.id, before, after, result),
    llmCalls: result.metrics.llmCalls,
    latencyMs: result.metrics.latencyMs,
  };
}

export async function runBenchmark(options: BenchOptions): Promise<BenchRow[]> {
  const rows: BenchRow[] = [];
  const selectedScenarios = scenarios.filter(({ id }) =>
    options.scenarios.includes(id),
  );

  for (const scenario of selectedScenarios) {
    for (const strategy of ["react", "plan-and-execute"] as const) {
      rows.push(await runCell(scenario, strategy, options.noReplanner));
    }
  }

  return rows;
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unexpected error";
  return message
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bsk-(?:or-v1-)?[a-zA-Z0-9_-]{12,}\b/g, "[redacted]");
}

async function main(): Promise<void> {
  try {
    const options = parseBenchArgs(process.argv.slice(2));
    const rows = await runBenchmark(options);
    if (options.noReplanner) {
      console.log("Replanner: desativado");
    }
    console.log(renderResults(rows));
  } catch (error) {
    console.error(`Benchmark failed: ${safeErrorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
