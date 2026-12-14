// pages/doc/doc.js 协议/政策正文页（通用）
// 通过 ?type=privacy | terms 区分文档；将来新增《相关协议》只需往 DOCS 里加一项。
const { getNavLayout } = require('../../utils/util.js')

const { DOCS } = require('../../shared/doc.js')

// 默认文档（type 缺失或非法时兜底）
const DEFAULT_TYPE = 'privacy'

Page({
  data: {
    navTotal: 88,
    title: '',
    blocks: [],
  },

  onLoad(query) {
    const type = DOCS[query && query.type] ? query.type : DEFAULT_TYPE
    const doc = DOCS[type]

    this._type = type
    this.setData({
      navTotal: getNavLayout().navTotal,
      title: doc.title,
      blocks: doc.blocks,
    })
  },

  onShareAppMessage() {
    return {
      title: this.data.title,
      path: `/pages/doc/doc?type=${this._type}`,
    }
  },
})
