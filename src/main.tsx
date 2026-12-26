import { createRoot } from 'react-dom/client'
import './style.css'
import { Apply } from './apply.tsx'
import { Staff } from './staff.tsx'

createRoot(document.getElementById('root')!).render(location.pathname.startsWith('/apply') ? <Apply /> : <Staff />)
