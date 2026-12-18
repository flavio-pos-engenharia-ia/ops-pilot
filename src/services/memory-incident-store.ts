import type {
  AlertFilter,
  AlertRecord,
  AlertWithService,
  IncidentFilter,
  IncidentRecord,
  IncidentWithService,
  OpsStore,
  NewIncident,
  RunbookRecord,
  ServiceRecord,
} from "../store/ops-store.js";

export interface MemoryIncidentStoreSeed {
  services: ServiceRecord[];
  alerts: AlertRecord[];
  incidents?: IncidentRecord[];
  runbooks?: RunbookRecord[];
}

export interface MemoryIncidentStoreSnapshot {
  services: ServiceRecord[];
  alerts: AlertRecord[];
  incidents: IncidentRecord[];
  runbooks: RunbookRecord[];
}

export class MemoryIncidentStore implements OpsStore {
  private readonly services: ServiceRecord[];
  private readonly alerts: AlertRecord[];
  private readonly incidents: IncidentRecord[];
  private readonly runbooks: RunbookRecord[];
  private nextIncidentId: number;

  constructor(
    seed: MemoryIncidentStoreSeed,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.services = seed.services.map((service) => ({ ...service }));
    this.alerts = seed.alerts.map((alert) => ({ ...alert }));
    this.incidents = (seed.incidents ?? []).map((incident) => ({
      ...incident,
      createdAt: new Date(incident.createdAt),
      resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt) : null,
    }));
    this.runbooks = (seed.runbooks ?? []).map((runbook) => ({ ...runbook }));
    this.nextIncidentId =
      Math.max(0, ...this.incidents.map((incident) => incident.id)) + 1;
  }

  snapshot(): MemoryIncidentStoreSnapshot {
    return {
      services: this.services.map((service) => ({ ...service })),
      alerts: this.alerts.map((alert) => ({ ...alert })),
      incidents: this.incidents.map((incident) => ({
        ...incident,
        createdAt: new Date(incident.createdAt),
        resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt) : null,
      })),
      runbooks: this.runbooks.map((runbook) => ({ ...runbook })),
    };
  }

  async listAlerts(status: AlertFilter): Promise<AlertWithService[]> {
    return this.alerts
      .filter((alert) => status === "all" || alert.status === status)
      .flatMap((alert) => {
        const service = this.services.find(({ id }) => id === alert.serviceId);

        return service ? [{ ...alert, service: { ...service } }] : [];
      });
  }

  async findServiceBySlug(slug: string): Promise<ServiceRecord | null> {
    const service = this.services.find((candidate) => candidate.slug === slug);
    return service ? { ...service } : null;
  }

  async listIncidents(status: IncidentFilter): Promise<IncidentWithService[]> {
    return this.incidents
      .filter((incident) => status === "all" || incident.status === status)
      .flatMap((incident) => {
        const service = this.services.find(({ id }) => id === incident.serviceId);
        return service
          ? [
              {
                ...incident,
                createdAt: new Date(incident.createdAt),
                resolvedAt: incident.resolvedAt
                  ? new Date(incident.resolvedAt)
                  : null,
                service: { ...service },
              },
            ]
          : [];
      })
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.id - right.id,
      );
  }

  async findRunbookByService(serviceSlug: string): Promise<RunbookRecord | null> {
    const runbook = this.runbooks.find(
      (candidate) => candidate.serviceSlug === serviceSlug,
    );
    return runbook ? { ...runbook } : null;
  }

  async createIncident(input: NewIncident): Promise<IncidentRecord> {
    const incident: IncidentRecord = {
      id: this.nextIncidentId,
      serviceId: input.serviceId,
      title: input.title,
      severity: input.severity,
      status: "open",
      createdAt: this.now(),
      resolvedAt: null,
      summary: input.summary ?? null,
    };

    this.nextIncidentId += 1;
    this.incidents.push(incident);

    return { ...incident, createdAt: new Date(incident.createdAt) };
  }

  async resolveIncident(id: number): Promise<IncidentRecord | null> {
    const index = this.incidents.findIndex((incident) => incident.id === id);

    if (index < 0) {
      return null;
    }

    const incident = this.incidents[index];

    if (incident.status === "resolved") {
      return { ...incident };
    }

    const resolved: IncidentRecord = {
      ...incident,
      status: "resolved",
      resolvedAt: this.now(),
    };
    this.incidents[index] = resolved;

    return { ...resolved, resolvedAt: new Date(resolved.resolvedAt!) };
  }
}
