const crypto = require('node:crypto')

const CODE_TTL = 300
const RESEND_SECONDS = 60
const TENCENT_REQUIRED = ['TENCENTCLOUD_SECRET_ID', 'TENCENTCLOUD_SECRET_KEY', 'TENCENT_SMS_APP_ID', 'TENCENT_SMS_SIGN_NAME', 'TENCENT_SMS_TEMPLATE_ID']

function createTencentSender(env = process.env, createClient = config => {
  const { sms } = require('tencentcloud-sdk-nodejs-sms')
  return new sms.v20210111.Client(config)
}) {
  const values = Object.fromEntries(TENCENT_REQUIRED.map(key => [key, String(env[key] || '').trim()]))
  const templateParams = String(env.TENCENT_SMS_TEMPLATE_PARAMS || 'code').trim()
  const missing = TENCENT_REQUIRED.filter(key => !values[key])
  const invalid = ['TENCENT_SMS_APP_ID', 'TENCENT_SMS_TEMPLATE_ID'].filter(key => values[key] && !/^\d+$/.test(values[key]))
  if (!['code', 'code,minutes'].includes(templateParams)) invalid.push('TENCENT_SMS_TEMPLATE_PARAMS')
  let client
  return {
    name: 'Tencent',
    configuration: () => ({ missing: [...missing], invalid: [...invalid] }),
    configured: () => !missing.length && !invalid.length,
    async send(phone, code) {
      client ??= createClient({
        credential: { secretId: values.TENCENTCLOUD_SECRET_ID, secretKey: values.TENCENTCLOUD_SECRET_KEY },
        region: env.TENCENT_SMS_REGION?.trim() || 'ap-guangzhou',
        profile: { httpProfile: { endpoint: 'sms.tencentcloudapi.com', reqTimeout: 10 } },
      })
      const result = await client.SendSms({
        SmsSdkAppId: values.TENCENT_SMS_APP_ID, SignName: values.TENCENT_SMS_SIGN_NAME,
        TemplateId: values.TENCENT_SMS_TEMPLATE_ID,
        TemplateParamSet: templateParams === 'code,minutes' ? [code, String(CODE_TTL / 60)] : [code],
        PhoneNumberSet: [`+86${phone}`],
      })
      if (result.SendStatusSet?.length !== 1 || result.SendStatusSet[0].Code !== 'Ok') {
        const error = new Error('腾讯云未受理短信')
        error.code = result.SendStatusSet?.[0]?.Code
        error.requestId = result.RequestId
        throw error
      }
    },
  }
}

function createAliyunSender(env, createClient) {
  const required = ['ALIYUN_ACCESS_KEY_ID', 'ALIYUN_ACCESS_KEY_SECRET', 'ALIYUN_SMS_SIGN_NAME', 'ALIYUN_SMS_TEMPLATE_CODE']
  const values = Object.fromEntries(required.map(key => [key, String(env[key] || '').trim()]))
  const missing = required.filter(key => !values[key])
  let client
  return {
    name: 'Aliyun',
    configuration: () => ({ missing: [...missing], invalid: [] }),
    configured: () => missing.length === 0,
    async send(phone, code, id) {
      const { default: Client, SendSmsVerifyCodeRequest } = require('@alicloud/dypnsapi20170525')
      const { Config } = require('@alicloud/openapi-client')
      const config = new Config({
        accessKeyId: values.ALIYUN_ACCESS_KEY_ID, accessKeySecret: values.ALIYUN_ACCESS_KEY_SECRET,
        endpoint: 'dypnsapi.aliyuncs.com', connectTimeout: 5000, readTimeout: 10000,
      })
      client ??= createClient ? createClient(config) : new Client(config)
      // Send our own code so the existing one-time, contract-bound HMAC check applies to both providers.
      const response = await client.sendSmsVerifyCode(new SendSmsVerifyCodeRequest({
        countryCode: '86', phoneNumber: phone, signName: values.ALIYUN_SMS_SIGN_NAME,
        templateCode: values.ALIYUN_SMS_TEMPLATE_CODE, outId: id,
        templateParam: JSON.stringify({ code, min: String(CODE_TTL / 60) }),
        validTime: CODE_TTL, interval: RESEND_SECONDS, returnVerifyCode: false,
      }))
      if (response.body?.code !== 'OK' || response.body.success !== true) {
        const error = new Error('阿里云未受理短信')
        error.code = response.body?.code
        error.requestId = response.body?.requestId
        throw error
      }
    },
  }
}

function createSmsSender(env = process.env) {
  const provider = String(env.SMS_PROVIDER || 'tencent').trim().toLowerCase()
  if (provider === 'aliyun') return createAliyunSender(env)
  if (provider === 'tencent') return createTencentSender(env)
  return { configured: () => false, configuration: () => ({ missing: [], invalid: ['SMS_PROVIDER'] }) }
}

function createContractSms(db, secret, sender = createSmsSender(), now = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS contract_sms (
    id TEXT PRIMARY KEY, app_id TEXT NOT NULL, device_id TEXT NOT NULL,
    submission_id TEXT NOT NULL, phone TEXT NOT NULL, ip TEXT NOT NULL,
    code_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS idx_contract_sms_created ON contract_sms(created_at);`)
  const fail = (message, code = 400, data = null) => {
    const error = new Error(message)
    error.code = code
    error.data = data
    throw error
  }
  const digest = (id, code) => crypto.createHmac('sha256', secret).update(`${id}:${code}`).digest('hex')
  return {
    async send({ appId, deviceId, submissionId, phone, ip }) {
      if (!sender.configured()) fail('短信验证服务暂未开通', 503)
      const timestamp = now()
      db.prepare('DELETE FROM contract_sms WHERE created_at < ?').run(timestamp - 2 * 86400000)
      // Reserve the send before contacting the provider, including across backend processes.
      const id = crypto.randomUUID()
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      db.transaction(() => {
        const recent = db.prepare(`SELECT MAX(created_at) AS latest FROM contract_sms WHERE created_at > ?
          AND (phone = ? OR device_id = ?)`).get(timestamp - RESEND_SECONDS * 1000, phone, deviceId)
        if (recent.latest !== null) {
          const retryAfter = Math.ceil((recent.latest + RESEND_SECONDS * 1000 - timestamp) / 1000)
          fail(`请求过于频繁，请${retryAfter}秒后再试`, 429, { retryAfter })
        }
        const counts = db.prepare(`SELECT COUNT(*) AS total,
          SUM(phone = ?) AS phoneCount, SUM(device_id = ?) AS deviceCount, SUM(ip = ?) AS ipCount
          FROM contract_sms WHERE created_at > ?`).get(phone, deviceId, ip, timestamp - 86400000)
        if (counts.total >= 200 || counts.phoneCount >= 5 || counts.deviceCount >= 10 || counts.ipCount >= 20) {
          fail('今日验证码发送次数已达上限，请明天再试', 429)
        }
        db.prepare(`INSERT INTO contract_sms
          (id, app_id, device_id, submission_id, phone, ip, code_hash, created_at, expires_at, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`)
          .run(id, appId, deviceId, submissionId, phone, ip, digest(id, code), timestamp, timestamp + CODE_TTL * 1000)
      }).immediate()
      try { await sender.send(phone, code, id) } catch (error) {
        db.prepare("UPDATE contract_sms SET status = 'failed' WHERE id = ?").run(id)
        // Never log SDK payloads, phone numbers, OTPs or credentials.
        const safe = value => typeof value === 'string' && /^[\w.-]{1,128}$/.test(value) ? value : undefined
        console.warn(`${sender.name || 'SMS'} request failed`, { code: safe(error.code) || 'Unknown', requestId: safe(error.requestId || error.data?.RequestId) })
        fail('短信发送失败，请稍后重试', 503, { retryAfter: Math.max(0, Math.ceil((timestamp + RESEND_SECONDS * 1000 - now()) / 1000)) })
      }
      db.transaction(() => {
        db.prepare(`UPDATE contract_sms SET status = 'invalidated' WHERE app_id = ? AND device_id = ?
          AND submission_id = ? AND status = 'sent'`).run(appId, deviceId, submissionId)
        db.prepare("UPDATE contract_sms SET status = 'sent', expires_at = ? WHERE id = ?").run(now() + CODE_TTL * 1000, id)
      })()
      return { challengeId: id, retryAfter: Math.max(0, Math.ceil((timestamp + RESEND_SECONDS * 1000 - now()) / 1000)), expiresIn: CODE_TTL }
    },
    validate({ challengeId, code, appId, deviceId, submissionId, phone }) {
      if (typeof challengeId !== 'string' || typeof code !== 'string' || !/^\d{6}$/.test(code)) fail('请填写6位短信验证码')
      const row = db.prepare('SELECT * FROM contract_sms WHERE id = ?').get(challengeId)
      if (!row || row.app_id !== appId || row.device_id !== deviceId || row.submission_id !== submissionId || row.phone !== phone) fail('请为当前合同手机号重新获取验证码', 400, { resetChallenge: true })
      if (row.status !== 'sent' || row.expires_at <= now() || row.attempts >= 5) fail('验证码已失效，请重新获取', 400, { resetChallenge: true })
      if (!crypto.timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(digest(challengeId, code), 'hex'))) {
        db.prepare('UPDATE contract_sms SET attempts = attempts + 1 WHERE id = ?').run(challengeId)
        fail('验证码错误，请重新输入')
      }
      return row.id
    },
    consume(id) {
      const result = db.prepare("UPDATE contract_sms SET status = 'consumed' WHERE id = ? AND status = 'sent'").run(id)
      if (!result.changes) fail('验证码已使用，请重新获取')
    },
  }
}

module.exports = { createContractSms, createTencentSender, createAliyunSender, createSmsSender }
