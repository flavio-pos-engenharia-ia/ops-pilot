import type { ThemeMode } from "../schemas/api.ts";

export interface HeaderBarProps {
  apiBaseUrl: string;
  theme: ThemeMode;
  hasConversation: boolean;
  onNewConversation: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onOpenSettings: () => void;
}

export function HeaderBar({
  apiBaseUrl,
  theme,
  hasConversation,
  onNewConversation,
  onThemeChange,
  onOpenSettings,
}: HeaderBarProps) {
  return (
    <header className="war-room-header">
      <div className="war-room-brand">
        <h1 className="war-room-title">OpsPilot — War Room</h1>
        <span
          className="war-room-endpoint-badge tabular-mono"
          title="Endereço ativo da API do OpsPilot"
        >
          API: {apiBaseUrl}
        </span>
      </div>

      <nav className="war-room-header-actions" aria-label="Controles da War Room">
        <button
          type="button"
          className="btn btn-subtle"
          disabled={!hasConversation}
          onClick={onNewConversation}
        >
          Nova conversa
        </button>

        <label className="theme-select-label" htmlFor="war-room-theme-select">
          <span>Tema</span>
          <select
            id="war-room-theme-select"
            className="theme-select"
            value={theme}
            onChange={(event) =>
              onThemeChange(event.target.value as ThemeMode)
            }
          >
            <option value="system">Sistema</option>
            <option value="dark">Escuro</option>
            <option value="light">Claro</option>
          </select>
        </label>

        <button
          type="button"
          className="btn btn-icon"
          aria-label="Configurar URL da API"
          title="Configurar URL da API"
          onClick={onOpenSettings}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </nav>
    </header>
  );
}
