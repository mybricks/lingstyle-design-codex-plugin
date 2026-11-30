import { useLocation } from 'react-router-dom';
import { startServerBridge } from './server-bridge';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';
import { syncHostTheme } from './theme';
import { registerDesignerContext } from './model-context';

type McpContextValue = {
  client: McpApp | null;
  projectId: string | null;
  sessionId: string | null;
  status: string;
  setStatus: React.Dispatch<React.SetStateAction<string>>;
};

const McpContext = createContext<McpContextValue | null>(null);

// 宿主连接属于整个面板，首页和路由切换都不能中断初始化握手。
export function McpProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState('浏览器预览');
  const [client, setClient] = useState<McpApp | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);

  const location = useLocation();
  const targetProjectId = location.pathname === '/app' ? new URLSearchParams(location.search).get('projectId') : null;

  useEffect(() => {
    if (!client || !targetProjectId || !sessionId) return;
    let active = true;
    setStatus('正在连接项目…');
    const stop = startServerBridge(client, sessionId, (connected) => {
      if (active) {
        setProjectId(connected ? targetProjectId : null);
        if (connected) setStatus('项目已连接');
      }
    }, (message) => { if (active) setStatus(message); });
    return () => { active = false; setProjectId(null); stop(); };
  }, [client, targetProjectId, sessionId]);

  // 首页也发布项目状态，避免离开设计器后仍沿用旧项目上下文。
  useEffect(() => {
    if (!client || !sessionId) return;
    const context = registerDesignerContext(client, sessionId, targetProjectId);
    void context.ready.catch((error) => console.error('同步项目上下文失败', error));
    return context.dispose;
  }, [client, sessionId, targetProjectId]);

  // MCP App 连接用于项目操作、文件桥接和向当前对话发送消息。
  useEffect(() => {
    console.log('正在连接客户端…')
    if (window.parent === window) return syncHostTheme();
    const app = new McpApp({ name: 'lingstyle', version: '0.1.0' });
    app.ontoolresult = (result) => {
      console.log('app.ontoolresult:result', result)
      if (!active) return;
      const id = (result.structuredContent as Record<string, unknown> | undefined)?.sessionId;
      if (typeof id === 'string' && id.trim()) setSessionId(id);
      else setStatus('缺少对话 sessionId，请从当前对话重新打开面板');
    };
    let active = true;
    const stopHostTheme = syncHostTheme(app);
    setStatus('正在连接客户端…');
    app.connect().then(() => {
      if (active) {
        stopHostTheme.refresh();
        setClient(app);
        setStatus('已连接客户端');
      }
    }).catch(() => {
      if (active) setStatus('客户端连接失败，请重新打开面板');
    });
    return () => {
      active = false;
      setClient(null);
      setSessionId(null);
      setProjectId(null);
      stopHostTheme();
      void app.close();
    };
  }, []);

  return (
    <McpContext.Provider value={{ client, sessionId, projectId: projectId === targetProjectId ? projectId : null, status, setStatus }}>
      {children}
    </McpContext.Provider>
  );
}

export function useMcp() {
  const context = useContext(McpContext);
  if (!context) throw new Error('useMcp 必须在 McpProvider 内使用');
  return context;
}
