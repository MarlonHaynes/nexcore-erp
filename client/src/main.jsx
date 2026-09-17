import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { seedIfEmpty } from './services/db'

// Seed before the first render. Pages read storage while rendering, and React
// runs child effects before parent effects, so seeding from an effect in <App>
// would run too late on a fresh browser.
seedIfEmpty()

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
