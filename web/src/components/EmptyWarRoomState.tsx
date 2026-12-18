const STARTER_PROMPTS = [
  "Quais alertas estão ativos (firing) neste momento?",
  "Liste os incidentes em aberto e suas severidades",
  "Consulte o runbook do serviço checkout",
];

export interface EmptyWarRoomStateProps {
  onSelectPrompt: (prompt: string) => void;
}

export function EmptyWarRoomState({ onSelectPrompt }: EmptyWarRoomStateProps) {
  return (
    <section className="empty-state" aria-labelledby="empty-war-room-title">
      <h2 id="empty-war-room-title" className="empty-state-heading">
        War Room pronta para triagem e resposta a incidentes
      </h2>
      <p className="empty-state-description">
        Nenhuma conversa iniciada nesta sessão. Consulte alertas ativos, verifique
        runbooks ou solicite abertura e resolução de incidentes com inspeção
        completa do raciocínio do agente e confirmação humana para ações críticas.
      </p>
      <div className="empty-state-prompts" role="group" aria-label="Consultas rápidas sugeridas">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="btn btn-subtle"
            onClick={() => onSelectPrompt(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>
    </section>
  );
}
