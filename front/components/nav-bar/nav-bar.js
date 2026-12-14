// components/nav-bar/nav-bar.js 自定义导航栏（返回按钮 / 企业图标 + 标题）
const { getNavLayout } = require('../../utils/util.js')

Component({
  properties: {
    // 标题（企业名称或页面标题）
    title: {
      type: String,
      value: '',
    },
    // 图标图片地址（优先使用），如 /images/logo.png
    logo: {
      type: String,
      value: '',
    },
    // 无图片时的图标文字兜底
    logoText: {
      type: String,
      value: '企业',
    },
    // 是否显示返回按钮
    showBack: {
      type: Boolean,
      value: false,
    },
    // 标题是否居中（微信默认导航栏样式）
    centerTitle: {
      type: Boolean,
      value: false,
    },
    // 是否显示底部分割线
    divider: {
      type: Boolean,
      value: true,
    },
    // 背景色
    bgColor: {
      type: String,
      value: '#ffffff',
    },
  },

  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    capsuleWidth: 96,
  },

  lifetimes: {
    attached() {
      const { statusBarHeight, navBarHeight, capsuleWidth } = getNavLayout()
      this.setData({ statusBarHeight, navBarHeight, capsuleWidth })
    },
  },

  methods: {
    onBackTap() {
      const pages = getCurrentPages()
      if (pages.length > 1) {
        wx.navigateBack({ delta: 1 })
      } else {
        // 从分享/扫码直接进入时无上一页，回首页
        wx.reLaunch({ url: '/pages/index/index' })
      }
      this.triggerEvent('back')
    },
  },
})
