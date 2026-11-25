import { useLocation } from 'react-router-dom';
import { startServerBridge } from './server-bridge';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';

type McpContextValue = {
  client: McpApp | null;
  projectId: string | null;
  status: string;
  setStatus: React.Dispatch<React.SetStateAction<string>>;
};

const McpContext = createContext<McpContextValue | null>(null);

// 宿主连接属于整个面板，首页和路由切换都不能中断初始化握手。
export function McpProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState('浏览器预览');
  const [client, setClient] = useState<McpApp | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);

  const location = useLocation();
  const targetProjectId = location.pathname === '/app' ? new URLSearchParams(location.search).get('projectId') : null;

  useEffect(() => {
    if (!client || !targetProjectId) return;
    let active = true;
    setStatus('正在连接项目…');
    const stop = startServerBridge(client, targetProjectId, (id) => {
      if (active) {
        setProjectId(id);
        if (id) setStatus('项目已连接');
      }
    }, (message) => { if (active) setStatus(message); });
    return () => { active = false; setProjectId(null); stop(); };
  }, [client, targetProjectId]);

  // MCP App 连接用于“面板向对话发送消息”等宿主能力。
  // 对话控制本示例使用 tools.ts 中独立注册的 WebMCP 工具。
  useEffect(() => {
    console.log('正在连接客户端…')
    if (window.parent === window) return;
    const app = new McpApp({ name: 'lingstyle-design', version: '0.1.0' });
    let active = true;
    setStatus('正在连接客户端…');
    app.connect().then(() => {
      if (active) {
        setClient(app);
        setStatus('已连接客户端');
      }
    }).catch(() => {
      if (active) setStatus('客户端连接失败，请重新打开面板');
    });
    return () => {
      active = false;
      setClient(null);
      setProjectId(null);
      void app.close();
    };
  }, []);

  return (
    <McpContext.Provider value={{ client, projectId: projectId === targetProjectId ? projectId : null, status, setStatus }}>
      {children}
    </McpContext.Provider>
  );
}

export function useMcp() {
  const context = useContext(McpContext);
  if (!context) throw new Error('useMcp 必须在 McpProvider 内使用');
  return context;
}
