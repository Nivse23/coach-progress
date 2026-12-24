import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import Gate from './Gate'
import { initTelegram } from './telegram'
import { UpdateBanner, updateOnStart } from './update'
import './styles.css'

initTelegram()
void updateOnStart()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gate>
      <App />
    </Gate>
    <UpdateBanner />
  </StrictMode>,
)
