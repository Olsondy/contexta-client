import process from 'node:process'
import { defineManifestConfig } from '@uni-helper/vite-plugin-uni-manifest'
import { loadEnv } from 'vite'

import { PUBLIC_APP_VERSION } from './src/config/public-app-metadata'

const environment = loadEnv(
  process.env.NODE_ENV === 'production' ? 'production' : 'development',
  process.cwd(),
  '',
)
const weixinAppId = process.env.UNI_MP_WEIXIN_APPID || environment.UNI_MP_WEIXIN_APPID

if (!weixinAppId)
  throw new Error('UNI_MP_WEIXIN_APPID is required to build the WeChat Mini Program.')

export default defineManifestConfig({
  'name': '语境助手',
  'appid': '',
  'description': 'Contexta｜语境助手：面向英语学习者的语境练习。',
  'locale': 'zh-Hans',
  'versionName': PUBLIC_APP_VERSION,
  'versionCode': '100',
  'transformPx': false,
  /* 5+App特有相关 */
  'app-plus': {
    usingComponents: true,
    nvueStyleCompiler: 'uni-app',
    compilerVersion: 3,
    splashscreen: {
      alwaysShowBeforeRender: true,
      waiting: true,
      autoclose: true,
      delay: 0,
    },
    /* 模块配置 */
    modules: {},
    /* 应用发布信息 */
    distribute: {
      /* android打包配置 */
      android: {
        permissions: [],
      },
      /* ios打包配置 */
      ios: {},
      /* SDK配置 */
      sdkConfigs: {},
    },
  },
  /* 快应用特有相关 */
  'quickapp': {},
  /* 小程序特有相关 */
  'mp-weixin': {
    appid: weixinAppId,
    setting: {
      urlCheck: false,
      minified: true,
    },
    usingComponents: true,
    lazyCodeLoading: 'requiredComponents',
    // Without this flag WeChat reports needAuthorization=false and never asks for consent before
    // chooseAvatar, nickname or phone APIs (verified on device, ADR 0039).
    __usePrivacyCheck__: true,
    darkmode: true,
    themeLocation: 'theme.json',
  },
  'mp-alipay': {
    usingComponents: true,
  },
  'mp-baidu': {
    usingComponents: true,
  },
  'mp-toutiao': {
    usingComponents: true,
  },
  'h5': {
    darkmode: true,
    themeLocation: 'theme.json',
  },
  'uniStatistics': {
    enable: false,
  },
  'vueVersion': '3',
})
