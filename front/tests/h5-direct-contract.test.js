const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

function flow(smsRequired, post) {
  const source = fs.readFileSync(path.join(__dirname, '../h5/app.js'), 'utf8')
  const context = vm.createContext({ post, location: { hash: '#contract' }, render() {},
    app: { querySelector: () => null }, content: { h5ContractSmsRequired: smsRequired, contractTitle: '测试合同', TERMS: [{ text: '测试条款' }] },
    session: { appId: 'h5-web', deviceId: '10000001' },
    draft: { step: 2, form: { phone: '13800138000' }, signature: 'data:image/png;base64,c2ln',
      related: true, service: true, submissionId: 'test-contract' } })
  vm.runInContext(source.slice(source.indexOf('async function advanceContract('), source.indexOf('async function sendCode(')), context)
  return context
}

test('H5 signing submits directly without requesting a code and keeps the retry ID on failure', async () => {
  const requests = []
  let fail = true
  const page = flow(false, async (url, payload) => {
    requests.push({ url, payload })
    if (fail) throw Error('网络异常')
    return { contractNo: 'HTTEST' }
  })
  await assert.rejects(page.advanceContract({}), /网络异常/)
  assert.equal(page.draft.step, 2)
  assert.ok(page.draft.signature)
  fail = false
  await page.advanceContract({})
  assert.equal(page.draft.result.contractNo, 'HTTEST')
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, '/api/contracts')
  assert.equal(requests[1].payload.submissionId, requests[0].payload.submissionId)
  assert.equal(requests[0].payload.smsCode, undefined)
})

test('H5 direct submission still requires signature and consent', async () => {
  const page = flow(false, () => assert.fail('must not submit'))
  page.draft.signature = ''
  await assert.rejects(page.advanceContract({}), /签名/)
  page.draft.signature = 'data:image/png;base64,c2ln'
  page.draft.service = false
  await assert.rejects(page.advanceContract({}), /同意/)
})

test('enabling H5 SMS returns to the preserved verification step', async () => {
  const page = flow(true, () => assert.fail('must not submit before verification'))
  await page.advanceContract({})
  assert.equal(page.draft.step, 3)
})

test('verification step sends the entered code with the signed contract and shows the accepted result', async () => {
  let request
  const page = flow(true, async (url, payload) => {
    request = { url, payload }
    return { contractNo: 'HTVERIFIED' }
  })
  await page.advanceContract({})
  await assert.rejects(page.advanceContract({ code: '123456' }), /获取验证码/)
  page.draft.challengeId = 'challenge-test'
  await page.advanceContract({ code: '123456' })
  assert.equal(request.url, '/api/contracts')
  assert.equal(request.payload.smsChallengeId, 'challenge-test')
  assert.equal(request.payload.smsCode, '123456')
  assert.equal(request.payload.signatureBase64, 'c2ln')
  assert.equal(page.draft.result.contractNo, 'HTVERIFIED')
})

test('expired verification clears the challenge while keeping the signed contract for retry', async () => {
  const page = flow(true, async () => { throw Object.assign(Error('验证码已失效'), { data: { resetChallenge: true } }) })
  page.draft.step = 3
  page.draft.challengeId = 'expired-challenge'
  await assert.rejects(page.advanceContract({ code: '123456' }), /已失效/)
  assert.equal(page.draft.challengeId, '')
  assert.equal(page.draft.signature, 'data:image/png;base64,c2ln')
  assert.equal(page.draft.submissionId, 'test-contract')
  assert.equal(page.draft.result, undefined)
})
