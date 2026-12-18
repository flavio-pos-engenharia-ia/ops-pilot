import { useEffect, useRef, useState, type FormEvent } from "react";
import { normalizeApiBaseUrl } from "../schemas/api.ts";

export interface ApiSettingsDialogProps {
  isOpen: boolean;
  currentUrl: string;
  defaultUrl: string;
  onSave: (normalizedUrl: string) => void;
  onReset: () => void;
  onClose: () => void;
}

export function ApiSettingsDialog({
  isOpen,
  currentUrl,
  defaultUrl,
  onSave,
  onReset,
  onClose,
}: ApiSettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [inputValue, setInputValue] = useState(currentUrl);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setInputValue(currentUrl);
    setValidationError(null);
  }, [currentUrl, isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open && typeof dialog.showModal === "function") {
      dialog.showModal();
    } else if (!isOpen && dialog.open && typeof dialog.close === "function") {
      dialog.close();
    }
  }, [isOpen]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const normalized = normalizeApiBaseUrl(inputValue);
      setValidationError(null);
      onSave(normalized);
    } catch (error) {
      setValidationError(
        error instanceof Error
          ? error.message
          : "Informe uma URL http:// ou https:// válida.",
      );
    }
  }

  function handleReset() {
    setInputValue(defaultUrl);
    setValidationError(null);
    onReset();
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      open={isOpen}
      aria-labelledby="api-settings-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form className="settings-form" onSubmit={handleSubmit} noValidate>
        <div>
          <h2 id="api-settings-dialog-title" className="settings-heading">
            Conexão da API do OpsPilot
          </h2>
          <p className="settings-description">
            Configure o endereço base utilizado para enviar mensagens ao{" "}
            <span className="tabular-mono">/chat</span> e consultar traces em{" "}
            <span className="tabular-mono">/requests/:id</span>.
          </p>
        </div>

        <div className="settings-field">
          <label htmlFor="api-base-url-input" className="composer-label">
            URL base da API
          </label>
          <input
            id="api-base-url-input"
            type="url"
            className="settings-input tabular-mono"
            value={inputValue}
            aria-invalid={validationError ? "true" : "false"}
            aria-describedby={validationError ? "api-base-url-error" : undefined}
            placeholder={defaultUrl}
            onChange={(event) => {
              setInputValue(event.target.value);
              if (validationError) {
                setValidationError(null);
              }
            }}
          />
          {validationError ? (
            <p
              id="api-base-url-error"
              className="settings-field-error"
              role="alert"
            >
              {validationError}
            </p>
          ) : null}
        </div>

        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-subtle"
            onClick={handleReset}
          >
            Restaurar padrão
          </button>

          <div className="settings-actions-right">
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              Salvar
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
