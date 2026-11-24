import React, { useEffect, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';
import styles from './App.module.less';
import { changeDemo, useDemo } from './panel-demo';

console.log('React', React)

export default function App() {
  // 订阅共享状态；WebMCP 回调或手动操作修改它时，这个组件都会刷新。
  const { count, color, lastAction, connection } = useDemo();
  const [status, setStatus] = useState('浏览器预览');
  const [client, setClient] = useState<McpApp | null>(null);
  const [sending, setSending] = useState(false);

  // MCP App 连接用于“面板向对话发送消息”等宿主能力。
  // 对话控制本示例使用 panel-demo.ts 中独立注册的 WebMCP 工具。
  useEffect(() => {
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
      void app.close();
    };
  }, []);

  // 反向通信示例：用户点击按钮，把一条消息发送到当前对话。
  async function sendSquareMessage() {
    if (!client || sending) return;
    const message = `计算${count}的平方`;
    setSending(true);
    try {
      const result = await client.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: message }],
      });
      setStatus(result.isError ? '客户端未接受消息，请重试' : `已发送：${message}`);
    } catch {
      setStatus('消息发送失败，请重试');
    } finally {
      setSending(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>LINGSTYLE DESIGN</p>
        <h1>通过对话控制当前面板</h1>
        <p>试着在对话中说：把 Lingstyle 面板计数设为 42，颜色改为 #16a34a。</p>
        <p role="status">{status}</p>
        <p role="status">{connection}</p>
        <div className={styles.preview} style={{ backgroundColor: color }}>
          <strong>{count}</strong><span>{color}</span>
        </div>
        <p>{lastAction}</p>
        <label>预览颜色 <input aria-label="预览颜色" type="color" value={color} onChange={(event) => changeDemo({ color: event.target.value })} /></label>
        <button onClick={() => changeDemo({ count: Math.min(10000, count + 1) })}>
          点击次数：{count}
        </button>
        <button disabled={!client || sending} onClick={sendSquareMessage}>
          {sending ? '正在发送…' : `计算${count}的平方`}
        </button>
      </section>
    </main>
  );
}
