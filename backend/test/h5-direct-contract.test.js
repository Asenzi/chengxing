const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

async function server(t, smsRequired) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-h5-test-'))
  const testEnv = { ...process.env, PORT: '0', BIND_HOST: '127.0.0.1', DATA_DIR: dataDir,
    ADMIN_USERNAME: 'test', ADMIN_PASSWORD: 'test-password', JWT_SECRET: 'test-secret-'.repeat(4),
    SMS_PROVIDER: 'disabled', NODE_ENV: 'test' }
  if (smsRequired === undefined) delete testEnv.H5_CONTRACT_SMS_REQUIRED
  else testEnv.H5_CONTRACT_SMS_REQUIRED = String(smsRequired)
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: testEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    if (child.exitCode === null) {
      const closed = new Promise(resolve => child.once('exit', resolve))
      child.kill()
      await closed
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  })
  // The child reports its actual ephemeral port, keeping tests isolated from local services.
  const port = await new Promise((resolve, reject) => {
    let output = ''
    const timeout = setTimeout(() => reject(new Error('Test server startup timed out')), 10000)
    child.stdout.on('data', data => {
      output += data
      const match = output.match(/API listening on 127\.0\.0\.1:(\d+)/)
      if (match) { clearTimeout(timeout); resolve(match[1]) }
    })
    child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Test server exited: ${code}`)) })
  })
  const origin = `http://127.0.0.1:${port}`
  const post = async (route, body, cookie = '') => {
    const response = await fetch(origin + route, { method: 'POST',
      headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
    return { body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  return { origin, post }
}

const contract = identity => ({ ...identity, submissionId: 'h5-direct-test-1', contractTitle: '测试合同',
  partyB: '测试签约人', phone: '13800138000', phoneBackup: '', address: '测试地址', signDate: '2026-11-28',
  terms: [{ text: '测试条款' }], relatedAccepted: true, serviceAccepted: true,
  signatureBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' })

test('H5 direct submission saves once, while session, consent, signature and mini program SMS checks remain', async t => {
  const api = await server(t, false)
  const config = await (await fetch(api.origin + '/h5/content')).json()
  assert.equal(config.h5ContractSmsRequired, false)
  const session = await api.post('/h5/session', {})
  const payload = contract(session.body.data)
  assert.equal((await api.post('/api/contracts', payload)).body.code, 403)
  assert.equal((await api.post('/api/contracts', { ...payload, serviceAccepted: false }, session.cookie)).body.code, 400)
  assert.equal((await api.post('/api/contracts', { ...payload, signatureBase64: '' }, session.cookie)).body.code, 400)
  const first = await api.post('/api/contracts', payload, session.cookie)
  assert.equal(first.body.code, 200, JSON.stringify(first.body))
  assert.match(first.body.data.contractNo, /^HT/)
  const retry = await api.post('/api/contracts', payload, session.cookie)
  assert.equal(retry.body.data.id, first.body.data.id)
  const mini = await api.post('/api/device/init', { appId: 'wx-test', companyName: '测试公司' })
  const miniResult = await api.post('/api/contracts', contract({ appId: 'wx-test', deviceId: mini.body.data.deviceId }))
  assert.equal(miniResult.body.code, 400)
  assert.match(miniResult.body.msg, /验证码/)
})

test('H5 SMS flow can be restored with the server setting', async t => {
  const api = await server(t, true)
  const config = await (await fetch(api.origin + '/h5/content')).json()
  assert.equal(config.h5ContractSmsRequired, true)
  const session = await api.post('/h5/session', {})
  const result = await api.post('/api/contracts', contract(session.body.data), session.cookie)
  assert.equal(result.body.code, 400)
  assert.match(result.body.msg, /验证码/)
})

test('H5 requires SMS by default, including when a client tries to skip the verification page', async t => {
  const api = await server(t)
  const config = await (await fetch(api.origin + '/h5/content')).json()
  assert.equal(config.h5ContractSmsRequired, true)
  const session = await api.post('/h5/session', {})
  const payload = contract(session.body.data)
  const result = await api.post('/api/contracts', payload, session.cookie)
  assert.equal(result.body.code, 400)
  assert.match(result.body.msg, /验证码/)
  const forged = await api.post('/api/contracts', { ...payload, smsChallengeId: 'fake-code', smsCode: '123456' }, session.cookie)
  assert.equal(forged.body.code, 400)
})

test('only the default party A can submit; all other companies and invalid names are rejected', async t => {
  const api = await server(t, false)
  const companies = require('../../front/shared/agreement').PARTY_A_COMPANIES
  const activeCompany = require('../../front/shared/agreement').ACTIVE_PARTY_A_COMPANY
  const config = await (await fetch(api.origin + '/h5/content')).json()
  assert.deepEqual(config.PARTY_A_COMPANIES, companies)
  assert.equal(companies.length, 5)
  assert.equal(config.ACTIVE_PARTY_A_COMPANY, activeCompany)
  const session = await api.post('/h5/session', {})
  const login = await api.post('/login', { username: 'test', password: 'test-password' })
  const headers = { Authorization: `Bearer ${login.body.token}` }
  for (const [index, companyName] of companies.entries()) {
    const payload = { ...contract(session.body.data), companyName, submissionId: `company-selection-${index}` }
    const saved = await api.post('/api/contracts', payload, session.cookie)
    if (companyName !== activeCompany) {
      assert.equal(saved.body.code, 400)
      assert.match(saved.body.msg, /暂未开放/)
      continue
    }
    assert.equal(saved.body.code, 200, JSON.stringify(saved.body))
    const detail = await (await fetch(api.origin + `/api/admin/contracts/${saved.body.data.id}`, { headers })).json()
    assert.equal(detail.data.companyName, companyName)
    assert.equal(detail.data.contractSnapshot.companyName, companyName)
    const pdf = await fetch(api.origin + `/api/admin/contracts/${saved.body.data.id}/pdf`, { headers })
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers.get('content-type'), 'application/pdf')
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-')
  }
  const bad = await api.post('/api/contracts', { ...contract(session.body.data), companyName: 'unlisted-company', submissionId: 'invalid-company-selection' }, session.cookie)
  assert.equal(bad.body.code, 400)
  const list = await (await fetch(api.origin + '/api/admin/contracts', { headers })).json()
  assert.equal(list.data.total, 1)
  assert.deepEqual(list.data.rows.map(row => row.companyName), [activeCompany])
  const oldClient = await api.post('/api/contracts', { ...contract(session.body.data), submissionId: 'default-company-selection' }, session.cookie)
  assert.equal(oldClient.body.code, 200)
  const detail = await (await fetch(api.origin + `/api/admin/contracts/${oldClient.body.data.id}`, { headers })).json()
  assert.equal(detail.data.contractSnapshot.companyName, activeCompany)
})
