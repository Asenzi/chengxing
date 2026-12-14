// app.js
App({
  onLaunch() {
    const logs = wx.getStorageSync('logs') || []
    logs.unshift(Date.now())
    wx.setStorageSync('logs', logs)
    this.initializeDevice().catch(error => console.error(error.message))
  },

  initializeDevice() {
    if (this._deviceReady) return this._deviceReady
    const { API_BASE_URL, COMPANY_NAME } = require('./config.js')
    if (!API_BASE_URL) return Promise.reject(new Error('尚未配置服务地址'))

    const accountInfo = wx.getAccountInfoSync()
    const appId = accountInfo && accountInfo.miniProgram && accountInfo.miniProgram.appId
    if (!appId) {
      return Promise.reject(new Error('无法获取当前小程序 AppID'))
    }

    const savedDeviceId = wx.getStorageSync('deviceId') || ''
    this._deviceReady = new Promise((resolve, reject) => wx.request({
      url: `${API_BASE_URL}/api/device/init`,
      method: 'POST',
      timeout: 20000,
      data: { appId, companyName: COMPANY_NAME, deviceId: savedDeviceId },
      success: res => {
        const body = res.data || {}
        if (res.statusCode >= 200 && res.statusCode < 300 && body.code === 200 && body.data && body.data.deviceId) {
          wx.setStorageSync('deviceId', body.data.deviceId)
          this.globalData.deviceId = body.data.deviceId
          resolve({ appId, deviceId: body.data.deviceId })
          return
        }
        reject(new Error(body.msg || body.message || '账号初始化失败，请稍后重试'))
      },
      fail: () => reject(new Error('网络连接失败，请检查网络后重试')),
    })).catch(error => {
      this._deviceReady = null
      throw error
    })
    return this._deviceReady
  },
  globalData: {
    deviceId: '',
  }
})
