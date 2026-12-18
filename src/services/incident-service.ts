import type {
  AlertFilter,
  IncidentFilter,
  IncidentRecord,
  OpsStore,
  RunbookRecord,
} from "../store/ops-store.js";
import {
  IncidentNotFoundError,
  InvalidIncidentSeverityError,
  ServiceNotFoundError,
} from "./domain-errors.js";

export interface OpenIncidentInput {
  title: string;
  service: string;
  severity: string;
}

const severityAliases: Record<string, IncidentRecord["severity"]> = {
  sev1: "sev1",
  sev2: "sev2",
  sev3: "sev3",
  sev4: "sev4",
  critical: "sev1",
  high: "sev2",
  warning: "sev3",
  medium: "sev3",
  low: "sev4",
};

export function normalizeIncidentSeverity(severity: string): IncidentRecord["severity"] {
  const normalized = severityAliases[severity.trim().toLowerCase()];
  if (!normalized) {
    throw new InvalidIncidentSeverityError(severity);
  }
  return normalized;
}

export class IncidentService {
  constructor(private readonly store: OpsStore) {}

  listAlerts(status: AlertFilter) {
    return this.store.listAlerts(status);
  }

  listIncidents(status: IncidentFilter = "open") {
    return this.store.listIncidents(status);
  }

  getRunbook(serviceSlug: string): Promise<RunbookRecord | null> {
    return this.store.findRunbookByService(serviceSlug);
  }

  async openIncident(input: OpenIncidentInput): Promise<IncidentRecord> {
    const service = await this.store.findServiceBySlug(input.service);

    if (!service) {
      throw new ServiceNotFoundError(input.service);
    }

    return this.store.createIncident({
      serviceId: service.id,
      title: input.title,
      severity: normalizeIncidentSeverity(input.severity),
    });
  }

  async resolveIncident(id: number): Promise<IncidentRecord> {
    const incident = await this.store.resolveIncident(id);

    if (!incident) {
      throw new IncidentNotFoundError(id);
    }

    return incident;
  }
}
