import { createSSRApp } from 'vue'
import App from './App.vue'
// #ifdef H5
import './styles/fonts.css'
// #endif
import 'uno.css'
import './styles/tokens.css'
import './styles/base.css'
// #ifdef MP-WEIXIN
import './styles/page-canvas.generated.css'
// #endif

export function createApp() {
  const app = createSSRApp(App)
  return {
    app,
  }
}
