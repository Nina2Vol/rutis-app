import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createClient } from '@supabase/supabase-js'
import App from './App'
import { createAuth, writeRecoveryPassword } from './auth.js'
import { createGardenRepository } from './lib/garden-cloud.js'
import './index.css'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env
let client
if (url?.startsWith('https://') && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
  try {
    client = createClient(url, key, {
      auth: { flowType: 'pkce', detectSessionInUrl: false, skipAutoInitialize: true },
    })
  } catch {
    // The auth screen handles invalid configuration without displaying credentials.
  }
}

const auth = createAuth(client?.auth, window, (token, password) =>
  writeRecoveryPassword(url, key, token, password),
)
const repository = client && createGardenRepository({ url, key, getSession: () => client.auth.getSession() })
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App auth={auth} repository={repository} />
  </StrictMode>,
)
