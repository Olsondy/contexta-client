import process from 'node:process'
import { defineUniPages } from '@uni-helper/vite-plugin-uni-pages'

const weixinPrimaryTabBar = process.env.UNI_PLATFORM === 'mp-weixin'
  ? {
      custom: true,
      color: '@tabFontColor' as const,
      selectedColor: '@tabSelectedColor' as const,
      backgroundColor: '@tabBgColor' as const,
      // The upstream type omits theme references for this field.
      borderStyle: '@tabBorderStyle' as 'black',
      list: [
        {
          pagePath: 'pages/saved/index',
          text: '收藏',
          iconPath: '@tabSavedIcon',
          selectedIconPath: '@tabSavedSelectedIcon',
        },
        {
          pagePath: 'pages/index',
          text: '练习',
          iconPath: '@tabLearnIcon',
          selectedIconPath: '@tabLearnSelectedIcon',
        },
        {
          pagePath: 'pages/today/index',
          text: '目标',
          iconPath: '@tabTodayIcon',
          selectedIconPath: '@tabTodaySelectedIcon',
        },
        {
          pagePath: 'pages/profile/index',
          text: '我的',
          iconPath: '@tabProfileIcon',
          selectedIconPath: '@tabProfileSelectedIcon',
        },
      ],
    }
  : undefined

export default defineUniPages({
  pages: [],
  globalStyle: {
    backgroundColor: '@bgColor',
    backgroundColorBottom: '@bgColorBottom',
    backgroundColorTop: '@bgColorTop',
    backgroundTextStyle: '@bgTxtStyle',
    navigationBarBackgroundColor: '@navBgColor',
    navigationBarTextStyle: '@navTxtStyle',
    navigationBarTitleText: '语境助手',
    navigationStyle: 'custom',
  },
  tabBar: weixinPrimaryTabBar,
})
