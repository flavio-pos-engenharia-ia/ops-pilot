export type ServiceTier = "tier-1" | "tier-2" | "tier-3";
export type AlertStatus = "firing" | "resolved";
export type AlertSeverity = "critical" | "high" | "medium" | "low";
export type IncidentStatus = "open" | "resolved";
export type IncidentSeverity = "sev1" | "sev2" | "sev3" | "sev4";
export type IncidentSeverityInput =
  | IncidentSeverity
  | "critical"
  | "high"
  | "warning"
  | "medium"
  | "low";
export type AlertFilter = AlertStatus | "all";
export type IncidentFilter = IncidentStatus | "all";

export interface ServiceRecord {
  id: number;
  slug: string;
  name: string;
  tier: ServiceTier;
}

export interface AlertRecord {
  id: number;
  serviceId: number;
  seedKey: string;
  status: AlertStatus;
  severity: AlertSeverity;
  title: string;
}

export interface AlertWithService extends AlertRecord {
  service: ServiceRecord;
}

export interface IncidentRecord {
  id: number;
  serviceId: number;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  summary: string | null;
}

export interface IncidentWithService extends IncidentRecord {
  service: ServiceRecord;
}

export interface NewIncident {
  serviceId: number;
  title: string;
  severity: IncidentSeverity;
  summary?: string | null;
}

export interface RunbookRecord {
  serviceSlug: string;
  content: string;
}

export interface MercadinhoSeedData {
  services: ServiceRecord[];
  alerts: AlertRecord[];
  incidents: IncidentRecord[];
  runbooks: RunbookRecord[];
}

export interface OpsStore {
  listAlerts(status: AlertFilter): Promise<AlertWithService[]>;
  findServiceBySlug(slug: string): Promise<ServiceRecord | null>;
  createIncident(input: NewIncident): Promise<IncidentRecord>;
  listIncidents(status: IncidentFilter): Promise<IncidentWithService[]>;
  resolveIncident(id: number): Promise<IncidentRecord | null>;
  findRunbookByService(serviceSlug: string): Promise<RunbookRecord | null>;
}
