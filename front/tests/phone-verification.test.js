const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')

function loadPage(name, wx = {}, channel = {}, api = {}) {
  let definition
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../pages', name, `${name}.js`), 'utf8'), {
    Page: value => { definition = value }, wx, setInterval: () => 1, clearInterval: () => {},
    require: module => {
      if (module.endsWith('/util.js')) return { getNavLayout: () => ({ navTotal: 64 }), formatDate: () => '2026-11-10' }
      if (module.includes('config')) return { COMPANY_NAME: '测试公司', CONTRACT_TITLE: '测试合同' }
      if (module.includes('api')) return api
      if (module === '../../shared/agreement.js') return require('../shared/agreement.js')
      throw new Error(`Unexpected dependency: ${module}`)
    },
  })
  const page = { ...definition, data: JSON.parse(JSON.stringify(definition.data)) }
  page.setData = (patch, callback) => { Object.assign(page.data, patch); if (callback) callback() }
  page.getOpenerEventChannel = () => channel
  return page
}

function signedAgreement(wx) {
  const page = loadPage('agreement', wx)
  Object.assign(page.data, {
    currentStep: 2, hasViewedTerms: true, canSubmit: true,
    form: { partyB: '测试签约人', phone: '13800138000', phoneBackup: '', address: '测试地址', signDate: '2026-11-10' },
    checks: [{ key: 'related', checked: true }, { key: 'service', checked: true }], signature: 'signature.png',
  })
  page._signatureSignedBy = page.data.form.partyB
  page._submissionId = 'test-submission'
  return page
}

test('signed contract opens verification with the contract phone, retaining the signed draft', () => {
  let navigation
  const page = signedAgreement({ navigateTo: options => { navigation = options } })
  page.onSubmit()
  assert.equal(navigation.url, '/pages/phone-verify/phone-verify')
  let phone
  const verification = loadPage('phone-verify', {}, { on: (_, callback) => { phone = callback } })
  verification.onLoad()
  navigation.success({ eventChannel: { emit: (_, value) => phone(value) } })
  assert.equal(verification.data.phone, page.data.form.phone)
  assert.equal(page.data.signature, 'signature.png')
  assert.equal(page.data.submitted, false)
  assert.equal(page._pendingContract.submissionId, 'test-submission')
  assert.equal(page._pendingContract.signature, 'signature.png')
  // Ignore rapid duplicate taps while opening the page.
  page.onSubmit()
  navigation.complete()
  assert.equal(page._openingPhoneVerification, false)
})

test('unsigned contracts cannot reach verification', () => {
  const page = signedAgreement({ navigateTo: () => assert.fail('must not navigate'), showToast: () => {} })
  page.data.signature = ''
  page.onSubmit()
  assert.equal(page._pendingContract, undefined)
})

test('navigation failure preserves the signed form and permits retry', () => {
  let navigation
  let hint
  const page = signedAgreement({ navigateTo: options => { navigation = options }, showToast: value => { hint = value.title } })
  page.onSubmit()
  navigation.fail()
  navigation.complete()
  assert.equal(hint, '验证页面打开失败，请重试')
  assert.equal(page._openingPhoneVerification, false)
  assert.equal(page.data.signature, 'signature.png')
})

test('six digits without a sent challenge cannot submit a contract', async () => {
  const messages = []
  const page = loadPage('phone-verify', { showToast: value => messages.push(value.title) })
  page.data.phone = '13800138000'
  page.onCodeInput({ detail: { value: '123456' } })
  assert.equal(page.data.code, '123456')
  await page.onNext()
  assert.equal(page.data.canContinue, false)
  assert.equal(messages[0], '请先获取并填写6位验证码')
  page.onCodeInput({ detail: { value: '123' } })
  assert.equal(page.data.code, '123')
})

test('Next sends the code to the server and reports success only after contract acceptance', async () => {
  let receive
  let submitted
  let result
  const page = loadPage('phone-verify', { showToast: () => {}, showModal: () => {} }, {
    on: (_, callback) => { receive = callback }, emit: (_, value) => { result = value },
  }, {
    sendContractCode: async () => ({ challengeId: 'challenge', retryAfter: 60 }),
    submitContract: async payload => { submitted = payload; return { contractNo: 'HTTEST' } },
  })
  page.onLoad()
  receive({ payload: { phone: '13800138000', submissionId: 'contract-test', signature: 'signature.png' } })
  await page.getCode()
  assert.equal(page.data.countdown, 60)
  page.onCodeInput({ detail: { value: '123456' } })
  await page.onNext()
  assert.equal(submitted.smsChallengeId, 'challenge')
  assert.equal(submitted.smsCode, '123456')
  assert.equal(submitted.signature, 'signature.png')
  assert.equal(result.contractNo, 'HTTEST')
})

test('failed SMS sends do not start a countdown or enable submission', async () => {
  let receive
  const page = loadPage('phone-verify', { showToast: () => {} }, { on: (_, callback) => { receive = callback } }, {
    sendContractCode: async () => { throw Error('发送失败') },
  })
  page.onLoad()
  receive({ payload: { phone: '13800138000', submissionId: 'test-contract' } })
  await page.getCode()
  assert.equal(page.data.countdown, 0)
  assert.equal(page._challengeId, undefined)
  assert.equal(page.data.canContinue, false)
})
