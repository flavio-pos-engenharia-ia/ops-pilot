import type { FormEvent, KeyboardEvent } from "react";

export interface ChatComposerProps {
  draft: string;
  isSending: boolean;
  errorMessage: string | null;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onRetry: () => void;
}

export function ChatComposer({
  draft,
  isSending,
  errorMessage,
  onDraftChange,
  onSubmit,
  onRetry,
}: ChatComposerProps) {
  const canSend = !isSending && draft.trim().length > 0;

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSend) {
      onSubmit();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && canSend) {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <footer className="composer-footer">
      <div className="composer-container">
        {errorMessage ? (
          <div className="error-banner" role="alert">
            <span>{errorMessage}</span>
            <button
              type="button"
              className="btn"
              disabled={!canSend}
              onClick={onRetry}
            >
              Tentar novamente
            </button>
          </div>
        ) : null}

        <form className="composer-form" onSubmit={handleFormSubmit}>
          <label htmlFor="war-room-message-input" className="composer-label">
            Comando ou pergunta de plantão (Ctrl+Enter para enviar)
          </label>
          <div className="composer-row">
            <textarea
              id="war-room-message-input"
              className="composer-textarea"
              rows={2}
              value={draft}
              disabled={isSending}
              aria-invalid={errorMessage ? "true" : "false"}
              placeholder="Ex.: Quais alertas estão firing? ou Abra incidente sev1 para checkout..."
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canSend}
            >
              {isSending ? "Enviando..." : "Enviar"}
            </button>
          </div>
        </form>
      </div>
    </footer>
  );
}
