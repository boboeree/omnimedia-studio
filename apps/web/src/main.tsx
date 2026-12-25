import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@radix-ui/themes';
import '@radix-ui/themes/styles.css';
import '@xyflow/react/dist/style.css';
import '@/styles/shell.css';
import App from './App';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root mount element #root not found');
}

createRoot(container).render(
  <StrictMode>
    <Theme
      appearance="light"
      accentColor="gray"
      grayColor="slate"
      panelBackground="solid"
      radius="medium"
      scaling="95%"
    >
      <App />
    </Theme>
  </StrictMode>,
);
