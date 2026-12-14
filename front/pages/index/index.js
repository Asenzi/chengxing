// index.js 武安市乘幸园区管理有限责任公司 · 业务范围
const { getNavLayout } = require('../../utils/util.js')
const { COMPANY_NAME } = require('../../config.js')

const home = require('../../shared/home.js')
// 正文页（通用）：?type=privacy 隐私政策 / ?type=terms 用户服务协议
const DOC_PAGE = '/pages/doc/doc'

Page({
  data: {
    companyName: COMPANY_NAME.replace(/^武安市/, ''),
    navTotal: 88,
    ...home,

  },

  onLoad() {
  this.setData({ navTotal: getNavLayout().navTotal })
  },

  // 点击业务范围条目
  onEntryTap(e) {
  const item = this.data.businessList[e.currentTarget.dataset.index]
  if (!item) return

  if (item.url) {
    wx.navigateTo({ url: item.url })
    return
  }

  wx.showToast({
    title: `${item.action} · 功能开发中`,
    icon: 'none',
  })
  },

  // 隐私政策
  onPrivacyTap() {
  wx.navigateTo({ url: `${DOC_PAGE}?type=privacy` })
  },

  // 用户服务协议
  onAgreementTap() {
  wx.navigateTo({ url: `${DOC_PAGE}?type=terms` })
  },

  onShareAppMessage() {
  return {
    title: COMPANY_NAME,
    path: '/pages/index/index',
  }
  },

  onShareTimeline() {
  return { title: COMPANY_NAME }
  },
})


