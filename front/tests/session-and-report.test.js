const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')

test('concurrent initialization shares one request; failure permits retry with the cached account', async () => {
  let app
  const requests = []
  const storage = { deviceId: '10000001' }
  vm.runInNewContext(source('app.js'), {
    App: value => { app = value }, console,
    require: () => ({ API_BASE_URL: 'https://example.test', COMPANY_NAME: '测试公司' }),
    wx: {
      getAccountInfoSync: () => ({ miniProgram: { appId: 'wx-test' } }),
      getStorageSync: key => storage[key], setStorageSync: (key, value) => { storage[key] = value },
      request: request => requests.push(request),
    },
  })
  const first = app.initializeDevice()
  assert.equal(app.initializeDevice(), first)
  assert.equal(requests.length, 1)
  requests[0].fail()
  await assert.rejects(first, /网络连接失败/)
  const second = app.initializeDevice()
  assert.equal(requests[1].data.deviceId, '10000001')
  requests[1].success({ statusCode: 200, data: { code: 200, data: { deviceId: '10000002' } } })
  assert.equal((await second).deviceId, '10000002')
  assert.equal(storage.deviceId, '10000002')
  assert.equal(app.globalData.deviceId, '10000002')
})

test('report API waits for initialization and uses the returned identity', async () => {
  let ready
  let request
  const module = { exports: {} }
  vm.runInNewContext(source('utils/api.js'), {
    module, require: () => ({ API_BASE_URL: 'https://example.test' }),
    getApp: () => ({ initializeDevice: () => new Promise(resolve => { ready = resolve }) }),
    wx: { request: options => { request = options } },
  })
  const submission = module.exports.submitEnterpriseReport({ submissionId: 'report-1' })
  assert.equal(request, undefined)
  ready({ appId: 'wx-test', deviceId: '10000001' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(request.data.appId, 'wx-test')
  assert.equal(request.data.deviceId, '10000001')
  request.success({ statusCode: 200, data: { code: 200, data: { id: 1 } } })
  assert.equal((await submission).id, 1)
})

test('report consent text toggles consent; saved report blocks duplicate submits and offers a fresh form', async () => {
  let page
  let submits = 0
  let destination
  vm.runInNewContext(source('pages/report/report.js'), {
    Page: value => { page = value },
    wx: {
      showLoading() {}, hideLoading() {}, showToast() {},
      redirectTo: options => { destination = options.url },
    },
    require: name => {
      if (name.endsWith('/util.js')) return { getNavLayout: () => ({ navTotal: 88 }) }
      if (name.endsWith('/api.js')) return { submitEnterpriseReport: async () => { submits++; return {} } }
      return require('../shared/report.js')
    },
  })
  page.data = JSON.parse(JSON.stringify(page.data))
  page.setData = (patch, callback) => { Object.assign(page.data, patch); callback?.() }
  page.onDocTap({ currentTarget: { dataset: {} } })
  assert.equal(page.data.agreeChecked, true)
  page.data.errors = {}
  page.onSubmit()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.saved, true)
  assert.equal(page.data.submitting, false)
  page.onSubmit()
  assert.equal(submits, 1)
  page.newReport()
  assert.equal(destination, '/pages/report/report')
})
