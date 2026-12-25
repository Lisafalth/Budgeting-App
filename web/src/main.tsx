import '@fontsource-variable/schibsted-grotesk'
import '@fontsource-variable/playfair-display'
import './styles.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { queryClient } from './api.ts'
import { App } from './App.tsx'

if (import.meta.env.MODE === 'preview') {
  const { startPreview } = await import('./preview.ts')
  startPreview()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
