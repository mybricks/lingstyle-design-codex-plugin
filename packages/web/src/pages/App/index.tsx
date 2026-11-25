// import React, { useState } from 'react';
// import { changeDemo, useDemo, useMcp } from '../../hooks/mcp';
// import styles from './App.module.less';

// console.log('React', React)

// export default function App() {
//   // 订阅共享状态；WebMCP 回调或手动操作修改它时，这个组件都会刷新。
//   const { count, color, lastAction, connection } = useDemo();
//   const { client, status, setStatus } = useMcp();
//   const [sending, setSending] = useState(false);

//   // 反向通信示例：用户点击按钮，把一条消息发送到当前对话。
//   async function sendSquareMessage() {
//     if (!client || sending) return;
//     const message = `计算${count}的平方`;
//     setSending(true);
//     try {
//       const result = await client.sendMessage({
//         role: 'user',
//         content: [{ type: 'text', text: message }],
//       });
//       setStatus(result.isError ? '客户端未接受消息，请重试' : `已发送：${message}`);
//     } catch {
//       setStatus('消息发送失败，请重试');
//     } finally {
//       setSending(false);
//     }
//   }

//   return (
//     <main className={styles.page}>
//       <section className={styles.card}>
//         <p className={styles.eyebrow}>LINGSTYLE DESIGN</p>
//         <h1>通过对话控制当前面板</h1>
//         <p>试着在对话中说：把 Lingstyle 面板计数设为 42，颜色改为 #16a34a。</p>
//         <p role="status">{status}</p>
//         <p role="status">{connection}</p>
//         <div className={styles.preview} style={{ backgroundColor: color }}>
//           <strong>{count}</strong><span>{color}</span>
//         </div>
//         <p>{lastAction}</p>
//         <label>预览颜色 <input aria-label="预览颜色" type="color" value={color} onChange={(event) => changeDemo({ color: event.target.value })} /></label>
//         <button onClick={() => changeDemo({ count: Math.min(10000, count + 1) })}>
//           点击次数：{count}
//         </button>
//         <button disabled={!client || !projectId || sending} onClick={sendSquareMessage}>
//           {sending ? '正在发送…' : `计算${count}的平方`}
//         </button>
//       </section>
//     </main>
//   );
// }

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMcp } from '../../hooks/mcp'
import { callProjectTool, type Project } from '../../hooks/mcp/projects'
import styles from './index.module.less'

// [TEMP] 临时测试
// import { createTestAIPluginParams } from './test-ai'

const Designer = (window as any).mybricks.SPADesigner
const AIPlugin = (window as any).MyBricksPluginAI.default


export default function App() {
  const designerRef = useRef(null)
  const { client, projectId, status, setStatus } = useMcp()
  const [searchParams] = useSearchParams()
  const targetProjectId = searchParams.get('projectId')
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [loadedProject, setLoadedProject] = useState<Pick<Project, 'id' | 'title'> | null>(null)

  useEffect(() => {
    document.title = loadedProject?.id === targetProjectId ? loadedProject.title : 'Lingstyle Design'
    return () => { document.title = 'Lingstyle Design' }
  }, [loadedProject, targetProjectId])

  useEffect(() => {
    const aiCode = ((window as any).__IS_AICODE__ ??= {})
    aiCode.designerRef = designerRef

    return () => {
      if (aiCode.designerRef === designerRef) {
        delete aiCode.designerRef
      }
    }
  }, [])

  async function sendMessage() {
    if (!client || !projectId || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      const result = await client.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: '写一个 Claude 风格的登录页，入口文件为 index.tsx，仅使用原生 html 标签 + *.module.less 来实现' }],
      })
      setStatus(result.isError ? '客户端未接受消息，请重试' : '消息已发送')
    } catch {
      setStatus('消息发送失败，请重试')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const aiPlugin = useMemo(() => {
    return AIPlugin({ // 这个要memo，回来处理下
      // promptSections,
      // user,
      // key,
      // plugins,
      // tools: [
      //   ...getTools({
      //     requestAI: params => {
      //       const comId = Object.keys(
      //         designerRef.current?.toJSON()?.scenes?.[0]?.coms,
      //       )[0]
      //       return aiPlugin.controller.requestAI(comId, params)
      //     },
      //   }),
      // ],
      componentRuntime: {
        mode: 'prototype',
        // disableDataSourceValidation: true,
        // mode: 'prototype',
        // mode: 'local-iframe',
        workspace: {},
        getDependencies: () => {
          return {}
          // const dependencies = getDependencies()
          // return {
          //   ...dependencies,
          //   _: {
          //     version: '1.0.0',
          //     module: {
          //       defineAppConfig(appConfig) {
          //         context.appConfig = appConfig
          //         canvasUpdate(appConfig)
          //       },
          //     },
          //     excludeFromPrompt: true,
          //   },
          // }
        },
        // babelPlugins: babelPlugins({ context }),
        canvas: {
          update: (fn: any) => {
            console.log('canvas.update', fn)
            // canvasUpdate = fn
          },
        },
        eslint: {
          globals: {
            defineAppConfig: 'readonly',
          },
        },
        // getUserContextMessage() {
        //   return [formatAppConfig(context.appConfig)]
        // },
//         initialFiles: [
//           {
//             fileName: 'index.tsx',
//             source: `import React, { useState } from 'react';
// import styles from './index.module.less';

// export default function LoginPage() {
//   const [email, setEmail] = useState('');
//   const [sent, setSent] = useState(false);
//   const [notice, setNotice] = useState('');
//   return (
//     <main className={styles.page}>
//       <header className={styles.header}>
//         <a className={styles.wordmark} href="#" aria-label="Claude home">claude<span>✳</span></a>
//         <span className={styles.headerNote}>A little curiosity goes a long way.</span>
//       </header>
//       <section className={styles.content}>
//         <div className={styles.intro}>
//           <div className={styles.eyebrow}><span /> YOUR THINKING PARTNER</div>
//           <h1>A space for<br />your next <em>big idea.</em></h1>
//           <p>Meet Claude. A thoughtful collaborator for work,<br className={styles.desktopBreak} /> life, and everything you’re curious about.</p>
//           <div className={styles.art} aria-hidden="true">
//             <div className={styles.orbit} />
//             <div className={styles.star}>✳</div>
//             <span className={styles.smallStar}>✧</span>
//             <div className={styles.note}>What if we tried<br /><em>something new?</em><span>↗</span></div>
//             <span className={styles.artCaption}>GOOD THINGS START WITH A QUESTION</span>
//           </div>
//         </div>
//         <div className={styles.card}>
//           <span className={styles.cardStar} aria-hidden="true">✳</span>
//           <h2>{sent ? 'Check your inbox' : 'Welcome to Claude'}</h2>
//           <p className={styles.subtitle}>{sent ? 'Your next conversation is one step away.' : 'Bring your ideas. Let’s think together.'}</p>
//           {sent ? <div className={styles.success}><span>✉</span><p>A sign-in link would be sent to<br /><strong>{email}</strong></p><p className={styles.demoNote}>This is a preview. No email has been sent.</p><button type="button" onClick={() => setSent(false)}>Use a different email</button></div> : <>
//             <button className={styles.google} type="button" onClick={() => setNotice('Google sign-in will be available when authentication is connected.')}><span className={styles.googleMark}>G</span>Continue with Google</button>
//             <div className={styles.divider}><span />or<span /></div>
//             <form onSubmit={(event) => { event.preventDefault(); setSent(true); setNotice(''); }}>
//               <label htmlFor="email">Email address</label>
//               <input id="email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
//               <button className={styles.primary} type="submit">Continue with email <span>→</span></button>
//             </form>
//             {notice && <p className={styles.notice} role="status">{notice}</p>}
//             <p className={styles.terms}>By continuing, you agree to the <a href="https://www.anthropic.com/legal/consumer-terms" target="_blank" rel="noreferrer">Terms of Service</a><br />and acknowledge our <a href="https://www.anthropic.com/legal/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</p>
//           </>}
//           <div className={styles.work}>Using Claude with your team? <button type="button" onClick={() => setNotice('Team sign-in will be available when authentication is connected.')}>Explore plans <span>↗</span></button></div>
//         </div>
//       </section>
//       <footer className={styles.footer}><span>ANTHROPIC</span><p>A mind of your own. A little help from Claude.</p><a href="https://support.claude.com" target="_blank" rel="noreferrer">Need help? ↗</a></footer>
//     </main>
//   );
// }
// `
//           },
//           {
//             fileName: 'index.module.less',
//             source: `@paper: #f5f3ed;
// @ink: #302e29;
// @muted: #78756e;
// @clay: #c66c50;

// :global(body) { margin: 0; }
// .page { min-height: 100vh; box-sizing: border-box; background: @paper; color: @ink; font-family: Arial, Helvetica, sans-serif; padding: 36px 5.2% 24px; * { box-sizing: border-box; } a { color: inherit; } button, input { font: inherit; } button, a { -webkit-tap-highlight-color: transparent; } button { cursor: pointer; } button:focus-visible, a:focus-visible { outline: 3px solid #c66c5070; outline-offset: 4px; } }
// .header { display: flex; align-items: center; justify-content: space-between; }
// .wordmark { display: flex; gap: 8px; align-items: center; font: bold 39px Georgia, serif; letter-spacing: -2px; text-decoration: none; span { color: @clay; font: 36px Georgia, serif; } }
// .headerNote { color: @muted; font: italic 15px Georgia, serif; }
// .content { width: 100%; max-width: 1080px; margin: 85px auto 75px; display: grid; grid-template-columns: 1.2fr 1fr; gap: 80px; align-items: center; }
// .eyebrow { font-size: 10px; letter-spacing: 2.4px; font-weight: 600; display: flex; align-items: center; gap: 10px; color: #777266; span { width: 6px; height: 6px; background: @clay; border-radius: 50%; } }
// .intro h1 { font: normal 62px/1.08 Georgia, 'Times New Roman', serif; letter-spacing: -2.6px; margin: 24px 0 22px; em { color: #a85e48; font-weight: normal; } }
// .intro > p { color: @muted; font-size: 15px; line-height: 1.8; margin: 0; }
// .art { position: relative; height: 230px; width: 380px; margin-top: 24px; }
// .star { position: absolute; font: 190px/1 Georgia, serif; color: @clay; left: 30px; top: 14px; transform: rotate(-10deg); }
// .orbit { position: absolute; width: 270px; height: 110px; border: 1px solid #d8c8b3; border-radius: 50%; transform: rotate(-30deg); top: 58px; left: 4px; }
// .smallStar { position: absolute; top: 12px; right: 67px; color: #a9a28e; font-size: 39px; }
// .note { position: absolute; right: 4px; top: 92px; transform: rotate(7deg); background: #eeeadf; padding: 16px 23px; font: 18px/1.4 Georgia, serif; box-shadow: 0 3px 4px #40331c08; border: 1px solid #e8e1d2; span { position: absolute; right: 9px; top: 5px; color: @clay; font: 20px Arial; } }
// .artCaption { position: absolute; bottom: 0; left: 26px; font-size: 8px; letter-spacing: 2px; color: #9b9486; }
// .card { background: #fffefa; border: 1px solid #e6e1d8; border-radius: 18px; padding: 32px 35px 0; box-shadow: 0 12px 40px #3e332506, 0 2px 5px #3e332504; text-align: center; }
// .cardStar { color: @clay; font: 46px/1 Georgia, serif; display: block; margin-bottom: 16px; }
// .card h2 { font: normal 30px/1.2 Georgia, serif; margin: 0 0 10px; letter-spacing: -.7px; }
// .subtitle { color: @muted; font-size: 12px; line-height: 1.6; margin: 0 0 29px; }
// .google { position: relative; width: 100%; border: 1px solid #dcd8d0; background: #fffefa; border-radius: 7px; height: 46px; color: @ink; font-size: 13px !important; &:hover { background: #f6f4ef; } }
// .googleMark { position: absolute; left: 17px; top: 12px; font-weight: bold; font-size: 19px; color: #4285f4; }
// .divider { display: flex; align-items: center; gap: 14px; color: #969188; font-size: 11px; margin: 22px 0; span { height: 1px; background: #e9e5dd; flex: 1; } }
// .card form { text-align: left; label { display: block; font-size: 12px; margin-bottom: 9px; } input { width: 100%; height: 46px; border: 1px solid #dcd8d0; border-radius: 7px; background: #fffefa; padding: 0 14px; font-size: 13px; outline: none; transition: border-color .2s, box-shadow .2s; &::placeholder { color: #a8a298; } &:focus { border-color: @clay; box-shadow: 0 0 0 3px #c66c5018; } } }
// .primary { width: 100%; height: 46px; border: 0; background: @clay; color: white; border-radius: 7px; margin-top: 13px; font-size: 13px !important; transition: background .2s; span { float: right; margin-right: 12px; } &:hover { background: #b85d43; } }
// .terms { color: #969086; font-size: 10px; line-height: 1.9; margin: 22px -4px 27px; a { text-underline-offset: 3px; } }
// .work { border-top: 1px solid #e9e5dd; margin: 0 -35px; padding: 19px 12px; color: #888176; font-size: 10px; button { background: none; padding: 0; border: 0; color: #514b41; font-size: 10px; margin-left: 4px; } }
// .notice { color: #8e543e; font-size: 11px; line-height: 1.6; }
// .success { padding: 12px 0 25px; > span { font-size: 35px; color: @clay; } p { font-size: 13px; line-height: 1.8; overflow-wrap: anywhere; } button { background: none; border: 0; color: #a85e48; text-decoration: underline; font-size: 12px; } .demoNote { color: @muted; font-size: 11px; } }
// .footer { display: flex; justify-content: space-between; align-items: center; max-width: 1300px; margin: 0 auto; color: #8c877c; border-top: 1px solid #e1ddd3; padding-top: 23px; font-size: 10px; > span { color: #635e54; font-weight: bold; letter-spacing: 2px; font-size: 11px; } p { font: italic 12px Georgia, serif; margin: 0; } a { text-decoration: none; } }
// @media (min-width: 1500px) { .content { margin-top: 110px; margin-bottom: 110px; } }
// @media (max-width: 900px) { .content { gap: 35px; margin-top: 60px; } .intro h1 { font-size: 48px; } .art { width: 300px; } .note { right: -8px; } .card { padding-left: 25px; padding-right: 25px; } .work { margin: 0 -25px; } }
// @media (max-width: 680px) { .page { padding: 24px 22px; } .headerNote { display: none; } .wordmark { font-size: 32px; } .content { grid-template-columns: 1fr; gap: 30px; max-width: 410px; margin: 42px auto; } .intro { text-align: center; } .eyebrow { justify-content: center; font-size: 8px; } .intro h1 { font-size: 44px; margin: 18px 0; } .intro > p { font-size: 13px; } .art { display: none; } .card { padding-top: 27px; } .footer p { display: none; } .footer { padding-top: 20px; } }
// `
//           }
//         ].map((file) => {
//           return {
//             ...file,
//             source: encodeURIComponent(file.source)
//           }
//         })
      },
      // ...createTestAIPluginParams()
    })
  }, [])

  if (!targetProjectId || !client || !projectId) {
    return <main style={{ padding: 24, fontFamily: 'system-ui', fontSize: 12 }}>
      <p role="status">{targetProjectId ? status : '请先选择一个项目。'}</p>
      <Link to="/">返回项目列表</Link>
    </main>
  }
  
  return (
    <div className={styles.root}>
      <Designer
        key={targetProjectId}
        ref={designerRef}
        config={{
          vibeCoding: {
            for: 'pd',
            useIframe: false,
            // codeSegments: createBuiltinCodeSegmentGroups(),
          },
          comLibLoader: async function() {
            // return ['http://localhost:20000/comlib.js']
            return ['https://p4-ec.ecukwai.com/kos/nlav11092/vibe-coding/comlib/2.1.93/edit.4c671a322208556a.js']
          },
          pageContentLoader: async function() {
            const project = await callProjectTool<Project>(client, 'lingstyle_projects_get', { projectId })
            setLoadedProject({ id: project.id, title: project.title })
            return project.data
          },
          editView: {},
          toplView: {},
          geoView: {
            scenes: {
              adder: [{
                type: "normal",
                title: "AI 页面",
                template: { namespace: "mybricks.basic-comlib.ai-mix", deletable: false, asRoot: true },
                widthAuto: true
              }]
            }
          },
          plugins: [aiPlugin],
          toolbar: () => {
            return (
              <button type="button" disabled={!client || !projectId || sending} onClick={sendMessage}>
                {sending ? '发送中…' : '按钮'}
              </button>
            )
          }
        }}
      />
    </div>
  )
}
