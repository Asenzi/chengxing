const { getNavLayout } = require('../../utils/util.js')
const { sendContractCode, submitContract } = require('../../utils/api.js')

Page({
  data: {
    navTotal: 0,
    phone: '',
    code: '',
    sending: false,
    submitting: false,
    countdown: 0,
    canContinue: false,
  },

  onLoad() {
    this.setData({ navTotal: getNavLayout().navTotal })
    const channel = this.getOpenerEventChannel()
    if (channel && channel.on) {
      channel.on('initPhoneVerification', ({ payload }) => {
        this._contract = payload
        this.setData({ phone: String((payload && payload.phone) || '').trim(), code: '', canContinue: false })
      })
    }
  },

  onCodeInput(event) {
    const code = event.detail.value.replace(/\D/g, '').slice(0, 6)
    this.setData({ code, canContinue: !!this._challengeId && /^\d{6}$/.test(code) })
    return code
  },

  async getCode() {
    if (this.data.sending || this.data.submitting || this.data.countdown > 0) return
    if (!/^1[3-9]\d{9}$/.test(this.data.phone)) {
      return wx.showToast({ title: '请返回填写正确的手机号', icon: 'none' })
    }
    if (!this._contract) return wx.showToast({ title: '请返回合同页面重试', icon: 'none' })
    this.setData({ sending: true })
    try {
      const result = await sendContractCode(this._contract)
      this._challengeId = result.challengeId
      this._resendAt = Date.now() + result.retryAfter * 1000
      this.setData({ code: '', canContinue: false })
      this.startCountdown()
      wx.showToast({ title: '验证码已发送', icon: 'success' })
    } catch (error) {
      if (error.data?.retryAfter > 0) {
        this._resendAt = Date.now() + error.data.retryAfter * 1000
        this.startCountdown()
      }
      wx.showToast({ title: error.message || '验证码发送失败', icon: 'none', duration: 2500 })
    } finally { this.setData({ sending: false }) }
  },

  async onNext() {
    if (this.data.submitting || this.data.sending || this._submitted) return
    if (!this.data.canContinue || !this._contract || !this._challengeId) {
      return wx.showToast({ title: '请先获取并填写6位验证码', icon: 'none' })
    }
    this.setData({ submitting: true })
    try {
      const result = await submitContract({ ...this._contract, smsChallengeId: this._challengeId, smsCode: this.data.code })
      this._submitted = true
      this.getOpenerEventChannel().emit('contractSubmitted', result)
      wx.showModal({ title: '合同提交成功', content: `合同编号：${result.contractNo}`, showCancel: false,
        success: () => wx.navigateBack({ delta: 1 }) })
    } catch (error) {
      if (error.data?.resetChallenge) {
        this._challengeId = ''
        this.setData({ code: '', canContinue: false })
      }
      wx.showToast({ title: error.message || '提交失败，请重试', icon: 'none', duration: 2500 })
    } finally { this.setData({ submitting: false }) }
  },

  startCountdown() {
    clearInterval(this._timer)
    const tick = () => {
      const countdown = Math.max(0, Math.ceil(((this._resendAt || 0) - Date.now()) / 1000))
      this.setData({ countdown })
      if (!countdown) clearInterval(this._timer)
    }
    tick()
    if (this.data.countdown) this._timer = setInterval(tick, 1000)
  },
  onShow() { if (this._resendAt) this.startCountdown() },
  onHide() { clearInterval(this._timer) },
  onUnload() { clearInterval(this._timer) },
})
