import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../fontFaces'
import '../index.css'
import { Control } from './Control'

createRoot(document.getElementById('root')!).render(<StrictMode><Control /></StrictMode>)
