import { App, applyDocumentTheme } from '@modelcontextprotocol/ext-apps';

// 宿主主题优先；独立预览或宿主未提供主题时跟随系统。
export function syncHostTheme(app?: App) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const refresh = () => {
    applyDocumentTheme(app?.getHostContext()?.theme ?? (media.matches ? 'dark' : 'light'));
  };
  media.addEventListener('change', refresh);
  app?.addEventListener('hostcontextchanged', refresh);
  refresh();
  return Object.assign(() => {
    media.removeEventListener('change', refresh);
    app?.removeEventListener('hostcontextchanged', refresh);
  }, { refresh });
}
