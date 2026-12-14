const { API_BASE_URL } = require('../config.js')

function readBase64(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: res => resolve(res.data),
      fail: reject,
    })
  })
}

async function submitContract(payload) {
  const { appId, deviceId } = await getApp().initializeDevice()

  const signatureBase64 = await readBase64(payload.signature)
  const data = { ...payload, signature: undefined, signatureBase64, appId, deviceId }

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}/api/contracts`,
      method: 'POST',
      timeout: 30000,
      header: { 'content-type': 'application/json' },
      data,
      success: res => {
        const body = res.data || {}
        if (res.statusCode >= 200 && res.statusCode < 300 && body.code === 200) {
          resolve(body.data)
          return
        }
        reject(Object.assign(new Error(body.msg || body.message || '合同提交失败'), { data: body.data }))
      },
      fail: () => reject(new Error('网络异常，请稍后重试')),
    })
  })
}

async function submitEnterpriseReport(payload) {
  const { appId, deviceId } = await getApp().initializeDevice()

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}/api/reports`,
      method: 'POST',
      timeout: 30000,
      header: { 'content-type': 'application/json' },
      data: { ...payload, appId, deviceId },
      success: res => {
        const body = res.data || {}
        if (res.statusCode >= 200 && res.statusCode < 300 && body.code === 200) {
          resolve(body.data)
          return
        }
        reject(new Error(body.msg || body.message || '企业信息提交失败'))
      },
      fail: () => reject(new Error('网络异常，请稍后重试')),
    })
  })
}

async function sendContractCode(payload) {
  const { appId, deviceId } = await getApp().initializeDevice()
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}/api/contracts/sms`, method: 'POST', timeout: 20000,
      header: { 'content-type': 'application/json' },
      data: { appId, deviceId, submissionId: payload.submissionId, phone: payload.phone },
      success: res => {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && res.data.code === 200) return resolve(res.data.data)
        reject(Object.assign(new Error((res.data && res.data.msg) || '验证码发送失败'), { data: res.data && res.data.data }))
      },
      fail: () => reject(new Error('网络异常，请稍后重试')),
    })
  })
}

module.exports = { submitContract, submitEnterpriseReport, sendContractCode }
