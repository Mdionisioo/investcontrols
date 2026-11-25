import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (this.state.error) {
      const chunk = /dynamically imported module|Loading chunk|Failed to fetch/i.test(this.state.error.message);
      return (
        <div className="mx-auto max-w-md p-6 text-center">
          <p className="text-base font-semibold text-fg">{chunk ? 'Não foi possível carregar esta tela.' : 'Algo deu errado nesta tela.'}</p>
          <p className="mt-1 text-sm text-muted">{chunk ? 'Verifique sua conexão — talvez uma nova versão do app tenha sido publicada.' : this.state.error.message}</p>
          <button className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white" onClick={() => window.location.reload()}>Recarregar</button>
        </div>
      );
    }
    return this.props.children;
  }
}
