// Endereços absolutos respeitando a subpasta de publicação (ex.: GitHub Pages em /investcontrols/).
export const BASE = import.meta.env.BASE_URL; // sempre termina com "/"

/** Caminho dentro do app, ex.: appPath('auth/callback') -> '/investcontrols/auth/callback' */
export function appPath(path = ''): string {
  return BASE + path.replace(/^\//, '');
}

/** URL completa (com domínio) para links de e-mail e OAuth. */
export function appUrl(path = ''): string {
  return window.location.origin + appPath(path);
}

/** "basename" do React Router. Mantém a barra final para que a tela inicial fique em /subpasta/
 *  (dentro do escopo do app instalado), e não em /subpasta. */
export const ROUTER_BASENAME = BASE;
