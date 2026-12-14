// pages/agreement/agreement.js 商务秘书服务托管合同
const { getNavLayout, formatDate } = require('../../utils/util.js')
const { CONTRACT_TITLE } = require('../../config.js')

// 正文页（通用）：?type=privacy 隐私政策 / ?type=terms 用户服务协议
const DOC_PAGE = '/pages/doc/doc'

const { FORM_FIELDS, TERMS, PARTY_A_COMPANIES, ACTIVE_PARTY_A_COMPANY } = require('../../shared/agreement.js')

// 确认项沿用接口所需的 related / service 字段。
const CHECKS = [
  { key: 'related', checked: false, parts: [{ t: '我已阅读并同意以上合同全部条款' }] },
  { key: 'service', checked: false, parts: [
    { t: '我已阅读并同意' },
    { t: '《用户服务协议》', link: true, doc: 'service' },
    { t: '和' },
    { t: '《隐私政策》', link: true, doc: 'privacy' },
  ] },
]

Page({
  data: {
    companyName: ACTIVE_PARTY_A_COMPANY,
    contractTitle: CONTRACT_TITLE,
    navTotal: 88,
    currentStep: 0,
    steps: ['填写信息', '阅读协议', '签字提交'],
    stepDescriptions: ['请填写签约人的真实信息。', '请仔细阅读合同及相关协议，确认后继续。', '请由签约人本人完成签名并提交合同。'],
    hasViewedTerms: false,
    showFullContract: false,
    scrollTop: 0,
    submitted: false,
    contractNo: '',

    fields: FORM_FIELDS,
    form: {
      partyB: '',
      phone: '',
      phoneBackup: '',
      address: '',
      signDate: '',
    },

    terms: TERMS,
    checks: CHECKS,

    signature: '',      // 手工签名图片（临时路径）
    showSign: false,    // 签名弹层
    hasInk: false,      // 签名面板是否有笔画
    canSign: false,     // 信息完整，合同及服务协议均已确认
    canSubmit: false,   // 处于最后一步且已完成签名与全部确认
    submitting: false,
  },

  onLoad() {
    this._strokes = []   // 笔画数据，便于重开签名面板时回显
    this._submissionId = this.newSubmissionId()
    this._signatureSignedBy = ''
    this.setData({
      navTotal: getNavLayout().navTotal,
      'form.signDate': formatDate(),
    })
    this.refreshState()
  },

  /* ---------------- 表单 ---------------- */

  onInput(e) {
    if (this._submitting || this.data.submitted) return
    const { key } = e.currentTarget.dataset
    if (!FORM_FIELDS.some(field => field.key === key && field.type !== 'date')) return
    if (this.data.form[key] === e.detail.value) return
    this.invalidateSignature()
    this._submissionId = this.newSubmissionId()
    this.setData({ [`form.${key}`]: e.detail.value, signature: '', checks: this.uncheckedChecks() }, () => this.refreshState())
  },

  onDateChange(e) {
    if (this._submitting || this.data.submitted || this.data.form.signDate === e.detail.value) return
    this.invalidateSignature()
    this._submissionId = this.newSubmissionId()
    this.setData({ 'form.signDate': e.detail.value, signature: '', checks: this.uncheckedChecks() }, () => this.refreshState())
  },

  invalidateSignature() {
    this._signatureSignedBy = ''
    this._strokes = []
  },

  uncheckedChecks() {
    return this.data.checks.map(check => ({ ...check, checked: false }))
  },

  getFormError() {
    const { form } = this.data
    if (!PARTY_A_COMPANIES.includes(this.data.companyName)) return '请选择甲方公司'
    if (this.data.companyName !== ACTIVE_PARTY_A_COMPANY) return '该公司暂未开放合同提交，请选择武安市乘幸园区管理有限公司'
    if (!form.partyB.trim()) return '请填写乙方签约人姓名'
    if (!/^1[3-9]\d{9}$/.test(form.phone)) return '请填写正确的联系电话'
    if (form.phoneBackup && !/^1[3-9]\d{9}$/.test(form.phoneBackup)) return '请填写正确的备用联系电话'
    if (!form.address.trim()) return '请填写户籍住址'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.signDate) || Number.isNaN(Date.parse(`${form.signDate}T00:00:00Z`)) || new Date(`${form.signDate}T00:00:00Z`).toISOString().slice(0, 10) !== form.signDate) return '请选择签订协议日期'
    return ''
  },

  showHint(title) {
    wx.showToast({ title, icon: 'none' })
  },

  changeStep(step) {
    this.setData({ currentStep: step, hasViewedTerms: step === 1 || this.data.hasViewedTerms, scrollTop: this.data.scrollTop === 0 ? 1 : 0 }, () => this.refreshState())
  },

  onNext() {
    if (this._submitting || this.data.submitted) return
    const error = this.getFormError()
    if (error) return this.showHint(error)
    if (this.data.currentStep === 0) return this.changeStep(1)
    if (this.data.currentStep !== 1) return
    if (!this.data.hasViewedTerms) return this.showHint('请先阅读全部合同条款')
    if (!this.data.checks.every(check => check.checked)) return this.showHint('请阅读并同意合同、用户服务协议和隐私政策')
    this.changeStep(2)
  },

  onPrevious() {
    if (this._submitting || this.data.submitted || this.data.currentStep === 0) return
    this.changeStep(this.data.currentStep - 1)
  },

  onStepTap(e) {
    const step = Number(e.currentTarget.dataset.step)
    if (this._submitting || this.data.submitted || !Number.isInteger(step) || step < 0 || step > 2 || step >= this.data.currentStep) return
    this.changeStep(step)
  },

  openFullContract() {
    this.setData({ showFullContract: true, hasViewedTerms: true })
  },

  closeFullContract() {
    this.setData({ showFullContract: false })
  },

  onToggleCheck(e) {
    this.toggleCheck(e.currentTarget.dataset.key)
  },

  toggleCheck(key) {
    if (this._submitting || this.data.submitted) return
    const index = this.data.checks.findIndex(check => check.key === key)
    if (index < 0) return
    if (key === 'related' && !this.data.hasViewedTerms && !this.data.checks[index].checked) {
      return this.showHint('请先进入阅读协议步骤查看全部条款')
    }
    this._submissionId = this.newSubmissionId()
    this.setData({ [`checks[${index}].checked`]: !this.data.checks[index].checked }, () => this.refreshState())
  },

  onPartTap(e) {
    const { link, key, doc } = e.currentTarget.dataset
    if (!link) return this.toggleCheck(key)
    if (doc === 'service') return wx.navigateTo({ url: `${DOC_PAGE}?type=terms` })
    if (doc === 'privacy') return wx.navigateTo({ url: `${DOC_PAGE}?type=privacy` })
  },

  refreshState() {
    const accepted = this.data.hasViewedTerms && this.data.checks.every(check => check.checked)
    const canSign = !this.getFormError() && accepted && !this.data.submitting && !this.data.submitted
    const canSubmit = canSign && this.data.currentStep === 2 && !!this.data.signature && this._signatureSignedBy === this.data.form.partyB.trim()
    this.setData({ canSign, canSubmit })
  },

  backHome() {
    wx.reLaunch({ url: '/pages/index/index' })
  },

  newContract() {
    wx.redirectTo({ url: '/pages/agreement/agreement' })
  },

  /* ---------------- 手工签名 ---------------- */

  openSign() {
    if (this._submitting || this.data.submitted) return
    if (this.data.currentStep !== 2) return
    if (!this.data.canSign) {
      wx.showToast({ title: '请先完成信息填写及协议阅读确认', icon: 'none' })
      return
    }
    this.setData({ showSign: true, hasInk: this._strokes.length > 0 }, () => {
      // 等渲染完成后再取 canvas 节点
      if (wx.nextTick) wx.nextTick(() => this.initCanvas())
      else setTimeout(() => this.initCanvas(), 50)
    })
  },

  closeSign() {
    if (this._submitting) return
    this.setData({ showSign: false })
  },

  initCanvas() {
    this.createSelectorQuery()
      .select('#sigCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return
        const canvas = res[0].node
        const ctx = canvas.getContext('2d')
        const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const dpr = win.pixelRatio || 2
        canvas.width = res[0].width * dpr
        canvas.height = res[0].height * dpr
        ctx.scale(dpr, dpr)
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.strokeStyle = '#1a1a1a'
        this._canvas = canvas
        this._ctx = ctx
        // 回显已签名笔画
        this._strokes.forEach((stroke) => {
          ctx.beginPath()
          stroke.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
          ctx.stroke()
        })
      })
  },

  onSignStart(e) {
    if (!this._ctx) return
    const t = e.touches[0]
    this._stroke = [[t.x, t.y]]
    this._ctx.beginPath()
    this._ctx.moveTo(t.x, t.y)
    if (!this.data.hasInk) this.setData({ hasInk: true })
  },

  onSignMove(e) {
    if (!this._ctx || !this._stroke) return
    const t = e.touches[0]
    this._stroke.push([t.x, t.y])
    this._ctx.lineTo(t.x, t.y)
    this._ctx.stroke()
  },

  onSignEnd() {
    if (this._stroke && this._stroke.length > 1) this._strokes.push(this._stroke)
    this._stroke = null
  },

  clearSign() {
    if (this._submitting) return
    const { width, height } = this._canvas || {}
    if (this._ctx && width && height) {
      const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 2
      this._ctx.clearRect(0, 0, width / dpr, height / dpr)
    }
    this._strokes = []
    this._signatureSignedBy = ''
    this._submissionId = this.newSubmissionId()
    this.setData({ hasInk: false, signature: '' }, () => this.refreshState())
  },

  confirmSign() {
    if (this._submitting) return
    if (!this._strokes.length) {
      wx.showToast({ title: '请先手写签名', icon: 'none' })
      return
    }
    wx.canvasToTempFilePath(
      {
        canvas: this._canvas,
        fileType: 'png',
        success: (res) => {
          this._signatureSignedBy = this.data.form.partyB.trim()
          this._submissionId = this.newSubmissionId()
          this.setData({ signature: res.tempFilePath, showSign: false }, () => this.refreshState())
        },
        fail: () => wx.showToast({ title: '签名生成失败，请重试', icon: 'none' }),
      },
      this
    )
  },

  /* ---------------- 提交 ---------------- */

  onSubmit() {
    if (this._submitting || this._openingPhoneVerification) return
    const { form, checks, signature, canSubmit } = this.data
    const checked = {}
    checks.forEach((c) => { checked[c.key] = !!c.checked })

    if (this.data.submitted || this.data.currentStep !== 2) return
    const error = this.getFormError()
    if (error) return this.showHint(error)
    if (!this.data.hasViewedTerms || !checked.related) return this.showHint('请先阅读并同意全部合同条款')
    if (!checked.service) return this.showHint('请先同意用户服务协议和隐私政策')
    if (!signature) return this.showHint('请先完成手写签名')
    if (this._signatureSignedBy !== form.partyB.trim()) return this.showHint('签约信息已变更，请重新签名')
    if (!canSubmit) return

    const payload = {
      submissionId: this._submissionId,
      contractTitle: CONTRACT_TITLE,
      companyName: this.data.companyName,
      partyB: form.partyB,
      phone: form.phone,
      phoneBackup: form.phoneBackup,
      address: form.address,
      signDate: form.signDate,
      signature,
      terms: TERMS,
      relatedAccepted: !!checked.related,
      serviceAccepted: !!checked.service,
    }
    // Keep the signed draft on this page; navigating back must not discard it.
    this._pendingContract = payload
    this._openingPhoneVerification = true
    wx.navigateTo({
      url: '/pages/phone-verify/phone-verify',
      events: {
        contractSubmitted: result => {
          this._pendingContract = null
          this.setData({ submitted: true, contractNo: result.contractNo, canSubmit: false, canSign: false })
        },
      },
      success: res => {
        res.eventChannel.emit('initPhoneVerification', { payload })
      },
      fail: () => this.showHint('验证页面打开失败，请重试'),
      complete: () => { this._openingPhoneVerification = false },
    })
  },

  newSubmissionId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  },

  // 弹层内禁止穿透滚动
  noop() {},
})


