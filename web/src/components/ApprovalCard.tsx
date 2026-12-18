import type { ApprovalDecision } from "../schemas/api.ts";
import type { ApprovalCardItem } from "../state/war-room-reducer.ts";

export interface ApprovalCardProps {
  item: ApprovalCardItem;
  onDecide: (itemId: string, decision: ApprovalDecision) => void;
}

function formatArg(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

export function ApprovalCard({ item, onDecide }: ApprovalCardProps) {
  const isSubmitting =
    item.decisionState === "approving" || item.decisionState === "denying";
  const isResolved =
    item.decisionState === "approved" || item.decisionState === "denied";

  const cardClass =
    item.decisionState === "approved"
      ? "approval-card approval-card-approved"
      : item.decisionState === "denied"
        ? "approval-card approval-card-denied"
        : "approval-card";

  const statusBadge = (() => {
    switch (item.decisionState) {
      case "pending":
        return (
          <span className="status-badge status-badge-warning">
            [!] Confirmação pendente (HTTP 202)
          </span>
        );
      case "approving":
        return (
          <span className="status-badge status-badge-warning">
            [...] Enviando aprovação
          </span>
        );
      case "denying":
        return (
          <span className="status-badge">
            [...] Enviando recusa
          </span>
        );
      case "approved":
        return (
          <span className="status-badge status-badge-ok">
            [OK] Ação aprovada pelo plantão
          </span>
        );
      case "denied":
        return (
          <span className="status-badge">
            [X] Ação negada pelo plantão
          </span>
        );
    }
  })();

  const argEntries = Object.entries(item.action.args);

  return (
    <article
      className={cardClass}
      aria-label="Solicitação de aprovação de ação operacional"
    >
      <div className="turn-header">
        {statusBadge}
        <span className="metric-chip tabular-mono">
          id: {item.approvalId}
        </span>
      </div>

      <h3 className="approval-card-title">{item.action.summary}</h3>

      <p className="turn-content">
        Operação solicitada:{" "}
        <strong className="tabular-mono">{item.action.tool}</strong>
      </p>

      {argEntries.length > 0 ? (
        <dl className="approval-args-list" aria-label="Parâmetros da operação">
          {argEntries.map(([key, value]) => (
            <div key={key} style={{ display: "contents" }}>
              <dt className="approval-args-key tabular-mono">{key}</dt>
              <dd className="approval-args-val tabular-mono">{formatArg(value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {item.errorMessage ? (
        <div className="error-banner" role="alert">
          <span>{item.errorMessage}</span>
        </div>
      ) : null}

      {!isResolved ? (
        <div className="approval-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={isSubmitting}
            onClick={() => onDecide(item.id, "approve")}
          >
            {item.decisionState === "approving" ? "Aprovando..." : "Aprovar"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={isSubmitting}
            onClick={() => onDecide(item.id, "deny")}
          >
            {item.decisionState === "denying" ? "Negando..." : "Negar"}
          </button>
        </div>
      ) : null}
    </article>
  );
}
