const test = require('node:test')
const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const { createContractSms, createTencentSender, createAliyunSender } = require('../src/contract-sms')

function fixture(senderOverrides = {}) {
  const db = new Database(':memory:')
  let clock = 1000000
  let code
  const sms = createContractSms(db, 'test-secret', {
    configured: () => true,
    send: async (_, value) => { code = value }, ...senderOverrides,
  }, () => clock)
  const context = { appId: 'wx-test', deviceId: '10000000', submissionId: 'test-contract', phone: '13800138000', ip: '127.0.0.1' }
  return { db, sms, context, code: () => code, advance: delta => { clock += delta } }
}

test('Tencent configuration stays unavailable until all required settings exist', () => {
  assert.equal(createTencentSender({}).configured(), false)
})

test('Aliyun sends the contract challenge code without returning it to clients', async () => {
  const env = { ALIYUN_ACCESS_KEY_ID: 'test-id', ALIYUN_ACCESS_KEY_SECRET: 'test-key',
    ALIYUN_SMS_SIGN_NAME: '恒创联众', ALIYUN_SMS_TEMPLATE_CODE: '100001' }
  let request
  const sender = createAliyunSender(env, () => ({
    sendSmsVerifyCode: async payload => {
      request = payload
      return { body: { code: 'OK', success: true } }
    },
  }))
  const f = fixture(sender)
  const challenge = await f.sms.send(f.context)
  assert.equal(request.outId, challenge.challengeId)
  assert.equal(request.phoneNumber, f.context.phone)
  assert.equal(request.signName, env.ALIYUN_SMS_SIGN_NAME)
  assert.equal(request.templateCode, '100001')
  assert.equal(request.returnVerifyCode, false)
  const { code, min } = JSON.parse(request.templateParam)
  assert.equal(min, '5')
  assert.match(code, /^\d{6}$/)
  assert.equal(challenge.code, undefined)
  assert.equal(f.sms.validate({ ...f.context, challengeId: challenge.challengeId, code }), challenge.challengeId)
})

test('Tencent adapter matches approved template variables and keeps rejection diagnostics', async () => {
  const env = { TENCENTCLOUD_SECRET_ID: 'test-id', TENCENTCLOUD_SECRET_KEY: 'test-key',
    TENCENT_SMS_APP_ID: '1400000000', TENCENT_SMS_SIGN_NAME: '测试签名', TENCENT_SMS_TEMPLATE_ID: '12345' }
  for (const [mode, expected] of [['code', ['012345']], ['code,minutes', ['012345', '5']]]) {
    let payload
    const sender = createTencentSender({ ...env, TENCENT_SMS_TEMPLATE_PARAMS: mode }, () => ({
      SendSms: async params => {
        payload = params
        return { SendStatusSet: [{ Code: 'FailedOperation.TemplateParamSetNotMatchApprovedTemplate' }], RequestId: 'test-request' }
      },
    }))
    assert.equal(sender.configured(), true)
    await assert.rejects(sender.send('13800138000', '012345'), { code: 'FailedOperation.TemplateParamSetNotMatchApprovedTemplate', requestId: 'test-request' })
    assert.deepEqual(payload.TemplateParamSet, expected)
    assert.deepEqual(payload.PhoneNumberSet, ['+8613800138000'])
  }
  assert.deepEqual(createTencentSender({ ...env, TENCENT_SMS_APP_ID: 'wx123' }).configuration().invalid, ['TENCENT_SMS_APP_ID'])
})

test('code bound to the phone, app, account and contract; hash only; single use', async () => {
  const f = fixture()
  const result = await f.sms.send(f.context)
  const input = { ...f.context, challengeId: result.challengeId, code: f.code() }
  assert.match(input.code, /^\d{6}$/)
  assert.equal(result.expiresIn, 300)
  assert.notEqual(f.db.prepare('SELECT code_hash FROM contract_sms').get().code_hash, f.code())
  for (const key of ['phone', 'appId', 'deviceId', 'submissionId']) {
    assert.throws(() => f.sms.validate({ ...input, [key]: 'other' }))
  }
  assert.equal(f.sms.validate(input), result.challengeId)
  f.db.transaction(() => f.sms.consume(result.challengeId))()
  assert.throws(() => f.sms.validate(input), /失效/)
})

test('5 wrong guesses lock a code; expiry blocks a correct code', async () => {
  const f = fixture()
  const r = await f.sms.send(f.context)
  const input = { ...f.context, challengeId: r.challengeId, code: f.code() === '000000' ? '111111' : '000000' }
  for (let i = 0; i < 5; i++) assert.throws(() => f.sms.validate(input), /错误/)
  assert.throws(() => f.sms.validate({ ...input, code: f.code() }), /失效/)
  const g = fixture()
  const s = await g.sms.send(g.context)
  g.advance(300001)
  assert.throws(() => g.sms.validate({ ...g.context, challengeId: s.challengeId, code: g.code() }), /失效/)
})

test('resend is throttled; successful resend invalidates old code', async () => {
  const f = fixture()
  const first = await f.sms.send(f.context)
  const oldCode = f.code()
  f.advance(12500)
  await assert.rejects(f.sms.send(f.context), { code: 429, data: { retryAfter: 48 } })
  f.advance(47501)
  const second = await f.sms.send(f.context)
  assert.throws(() => f.sms.validate({ ...f.context, challengeId: first.challengeId, code: oldCode }), /失效/)
  assert.equal(f.sms.validate({ ...f.context, challengeId: second.challengeId, code: f.code() }), second.challengeId)
})

test('failed sends and in-flight sends cannot bypass rate limits', async () => {
  let finish
  const f = fixture({ send: () => new Promise(resolve => { finish = resolve }) })
  const sending = f.sms.send(f.context)
  await assert.rejects(f.sms.send(f.context), /频繁/)
  finish()
  await sending
  const g = fixture({ send: async () => { throw Error('provider failed') } })
  await assert.rejects(g.sms.send(g.context), /发送失败/)
  assert.equal(g.db.prepare('SELECT status FROM contract_sms').get().status, 'failed')
  await assert.rejects(g.sms.send(g.context), /频繁/)
})

test('daily phone cap persists in SQLite and consuming rolls back with failed contract writes', async () => {
  const f = fixture()
  let result
  for (let i = 0; i < 5; i++) { result = await f.sms.send(f.context); f.advance(60001) }
  await assert.rejects(f.sms.send(f.context), /上限/)
  assert.throws(() => f.db.transaction(() => { f.sms.consume(result.challengeId); throw Error('contract write failed') })())
  assert.equal(f.sms.validate({ ...f.context, challengeId: result.challengeId, code: f.code() }), result.challengeId)
})
