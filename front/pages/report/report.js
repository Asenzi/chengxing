// pages/report/report.js 企业信息填报
// 字段文案、占位文案、选项文案全部沿用原截图文案，仅重构排版与交互
const { getNavLayout } = require('../../utils/util.js')
const { submitEnterpriseReport } = require('../../utils/api.js')

// 正文页（通用）：?type=privacy 隐私政策 / ?type=terms 用户服务协议
const DOC_PAGE = '/pages/doc/doc'

const { SECTIONS, TIPS } = require('../../shared/report.js')

// 同意条款
const AGREE = {
  checked: false,
  parts: [
    { t: '我已阅读并同意' },
    { t: '《用户服务协议》', link: true, doc: 'service' },
    { t: '和' },
    { t: '《隐私政策》', link: true, doc: 'privacy' },
  ],
}

const REQUIRED_FIELDS = SECTIONS.reduce(
  (acc, s) => acc.concat((s.fields || []).filter((f) => f.required).map((f) => f)),
  []
)

Page({
  data: {
    navTotal: 88,

    sections: SECTIONS,
    tips: TIPS,
    agree: AGREE,

    form: {
      companyName: '',
      owner: '',
      phone: '',
      address: '',
      shopType: '',
      shopUrl: '',
      monthSales: '',
      promoType: '',
      blueV: '',
      fans: '',
      taxStatus: '',
    },
    agreeChecked: false,

    activeKey: '',      // 当前聚焦字段（用于聚焦态描边）
    errors: {},         // 字段级错误文案（用于校验与底部提示）
    submitted: false,   // 是否点过提交（点过才显示字段级红框与红字，避免一进页面就报错）
    canSubmit: false,   // 「提交」是否可用
    hint: '',           // 底部按钮上方的缺项提示
    deviceId: '',
    submitting: false,
    saved: false,
  },

  onLoad() {
    this._submissionId = this.newSubmissionId()
    this.setData({ navTotal: getNavLayout().navTotal })
    this.refreshState()
  },

  onShow() {
    this.setData({ deviceId: wx.getStorageSync('deviceId') || '' })
    getApp().initializeDevice().then(({ deviceId }) => {
      this.setData({ deviceId })
    }).catch(error => wx.showToast({ title: error.message, icon: 'none' }))
  },

  newSubmissionId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`
  },

  /* ---------------- 输入 ---------------- */

  onInput(e) {
    if (this.data.submitting) return
    const { key } = e.currentTarget.dataset
    this._submissionId = this.newSubmissionId()
    this.setData({ [`form.${key}`]: e.detail.value }, () => this.refreshState())
  },

  onFocus(e) {
    this.setData({ activeKey: e.currentTarget.dataset.key })
  },

  onBlur() {
    this.setData({ activeKey: '' })
  },

  /* ---------------- 单选 ---------------- */

  onRadioTap(e) {
    if (this.data.submitting) return
    const { group, option } = e.currentTarget.dataset
    // 再次点击已选项则取消选择
    const next = this.data.form[group] === option ? '' : option
    this._submissionId = this.newSubmissionId()
    this.setData({ [`form.${group}`]: next }, () => this.refreshState())
  },

  /* ---------------- 同意条款 ---------------- */

  onAgreeTap() {
    if (this.data.submitting) return
    this.setData({ agreeChecked: !this.data.agreeChecked }, () => this.refreshState())
  },

  onDocTap(e) {
    const { doc } = e.currentTarget.dataset
    if (doc === 'service') return wx.navigateTo({ url: `${DOC_PAGE}?type=terms` })
    if (doc === 'privacy') return wx.navigateTo({ url: `${DOC_PAGE}?type=privacy` })
    this.onAgreeTap()
  },

  /* ---------------- 状态计算 ---------------- */

  refreshState() {
    const { form, agreeChecked } = this.data

    // 字段级校验（只校验必填项，格式错误单独提示）
    const errors = {}
    REQUIRED_FIELDS.forEach((f) => {
      const v = (form[f.key] || '').trim()
      if (!v) errors[f.key] = `请输入${f.label.replace(/^\(.*?\)/, '')}`
      else if (f.rule === 'phone' && !/^1[3-9]\d{9}$/.test(v)) errors[f.key] = '请输入正确的手机号'
    })

    if (form.shopUrl.trim() && !/^https?:\/\//i.test(form.shopUrl.trim())) errors.shopUrl = '网店网址请以 http:// 或 https:// 开头'
    if (form.monthSales && !/^\d{1,9}(\.\d{1,2})?$/.test(form.monthSales.trim())) errors.monthSales = '月销售金额格式不正确'
    if (form.fans && !/^\d{1,10}$/.test(form.fans.trim())) errors.fans = '粉丝量请填写非负整数'

    const canSubmit = Object.keys(errors).length === 0 && agreeChecked && !this.data.submitting

    let hint = ''
    if (!canSubmit) {
      const missCount = Object.keys(errors).length
      if (missCount) hint = `还需填写 ${missCount} 项必填信息`
      else if (!agreeChecked) hint = '请勾选同意《用户服务协议》和《隐私政策》'
    }

    this.setData({ errors, canSubmit, hint })
  },

  /* ---------------- 提交 ---------------- */

  onSubmit() {
    if (this.data.submitting || this.data.saved) return
    const { form, errors, agreeChecked } = this.data

    if (Object.keys(errors).length) {
      const allFields = SECTIONS.reduce((acc, section) => acc.concat(section.fields || []), [])
      const first = REQUIRED_FIELDS.find((f) => errors[f.key]) || allFields.find((f) => errors[f.key])
      this.setData({ submitted: true })
      wx.showToast({ title: first ? errors[first.key] : '请检查填写内容', icon: 'none' })
      return
    }
    if (!agreeChecked) {
      this.setData({ submitted: true })
      wx.showToast({ title: '请勾选同意《用户服务协议》和《隐私政策》', icon: 'none' })
      return
    }

    const payload = {
      ...form,
      agreed: true,
      submissionId: this._submissionId,
    }

    this.setData({ submitting: true }, () => this.refreshState())
    wx.showLoading({ title: '提交中', mask: true })
    submitEnterpriseReport(payload).then(() => {
      wx.hideLoading()
      this.setData({ saved: true, submitting: false, canSubmit: false, hint: '' })
    }).catch(error => {
      wx.hideLoading()
      this.setData({ submitting: false }, () => this.refreshState())
      wx.showToast({ title: (error && error.message) || '提交失败，请重试', icon: 'none', duration: 2500 })
    })
  },

  backHome() {
    wx.reLaunch({ url: '/pages/index/index' })
  },

  newReport() {
    wx.redirectTo({ url: '/pages/report/report' })
  },

  onShareAppMessage() {
    return { title: '企业信息填报', path: '/pages/report/report' }
  },
})
