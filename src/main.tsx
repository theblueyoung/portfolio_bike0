import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './i18n'
import './styles.css'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)
