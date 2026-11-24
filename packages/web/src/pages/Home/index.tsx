import React from 'react';
import { useNavigate } from 'react-router-dom';
import styles from './Home.module.less';

export default function Home() {
  const navigate = useNavigate();

  return (
    <main className={styles.page}>
      <button type="button" onClick={() => navigate('/app')}>
        进入面板
      </button>
    </main>
  );
}
