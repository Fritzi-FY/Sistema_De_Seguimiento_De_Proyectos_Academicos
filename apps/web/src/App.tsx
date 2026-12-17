import React from 'react';
import { AppShell } from './components/AppShell.js';
import { SessionGate } from './components/SessionGate.js';
import { devIdentityEnabled } from './services/api-client.js';
import { ThemeProvider } from './theme/ThemeProvider.js';

export const App: React.FC = () => (
  <ThemeProvider>{devIdentityEnabled() ? <AppShell /> : <SessionGate />}</ThemeProvider>
);

export default App;
