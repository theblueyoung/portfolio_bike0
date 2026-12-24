import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './i18n'
import './styles.css'
import App from './App'

// owner 12/24: About is only ever opened by the first scroll, never by a link / reload straight into it
if (location.hash === '#about') history.replaceState(null, '', location.pathname + location.search)

createRoot(document.getElementById('root')!).render(<App />)
