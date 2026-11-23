import { useEffect, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';
import styles from './App.module.less';

export default function App() {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState('浏览器预览');
  const [client, setClient] = useState<McpApp | null>(null);
  const [sending, setSending] = useState(false);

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
        <h1>开始构建你的界面</h1>
        <p>Vite + React + TypeScript + Less CSS Modules</p>
        <p role="status">{status}</p>
        <button onClick={() => setCount((value) => value + 1)}>
          点击次数：{count}
        </button>
        <button disabled={!client || sending} onClick={sendSquareMessage}>
          {sending ? '正在发送…' : `计算${count}的平方`}
        </button>
      </section>
    </main>
  );
}
