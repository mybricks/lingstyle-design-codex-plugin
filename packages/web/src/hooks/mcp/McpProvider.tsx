import { startServerBridge } from './server-bridge';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';

type McpContextValue = {
  client: McpApp | null;
  panelId: string | null;
  status: string;
  setStatus: React.Dispatch<React.SetStateAction<string>>;
};

const McpContext = createContext<McpContextValue | null>(null);

// 宿主连接属于整个面板，首页和路由切换都不能中断初始化握手。
export function McpProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState('浏览器预览');
  const [client, setClient] = useState<McpApp | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);

  // MCP App 连接用于“面板向对话发送消息”等宿主能力。
  // 对话控制本示例使用 tools.ts 中独立注册的 WebMCP 工具。
  useEffect(() => {
    console.log('正在连接客户端…')
    if (window.parent === window) return;
    const app = new McpApp({ name: 'lingstyle-design', version: '0.1.0' });
    let active = true;
    let stopBridge: (() => void) | undefined;
    setStatus('正在连接客户端…');
    app.connect().then(() => {
      if (active) {
        stopBridge = startServerBridge(app, (id) => {
          if (active) setPanelId(id);
        });
        setClient(app);
        setStatus('已连接客户端');
      }
    }).catch(() => {
      if (active) setStatus('客户端连接失败，请重新打开面板');
    });
    return () => {
      active = false;
      stopBridge?.();
      setClient(null);
      setPanelId(null);
      void app.close();
    };
  }, []);

  return (
    <McpContext.Provider value={{ client, panelId, status, setStatus }}>
      {children}
    </McpContext.Provider>
  );
}

export function useMcp() {
  const context = useContext(McpContext);
  if (!context) throw new Error('useMcp 必须在 McpProvider 内使用');
  return context;
}
