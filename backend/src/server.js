const express = require('express')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const Database = require('better-sqlite3')
const jwt = require('jsonwebtoken')
const createContractPdf = require('./contract-pdf')
const { createContractSms } = require('./contract-sms')
const { initializeContractActivity, addContractActivityFilters } = require('./contract-admin-activity')

const app = express()
const port = Number(process.env.PORT || 3000)
const host = process.env.BIND_HOST || '0.0.0.0'
if (host === '127.0.0.1') app.set('trust proxy', 'loopback')
const adminUsername = process.env.ADMIN_USERNAME
const adminPassword = process.env.ADMIN_PASSWORD
const jwtSecret = process.env.JWT_SECRET
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'))
const adminDist = path.join(__dirname, '..', '..', 'admin', 'ruoyi-ui', 'dist')
const frontDir = path.join(__dirname, '..', '..', 'front')
const webAppId = 'h5-web'
// H5 默认开启短信验证；仅显式设为 false 时临时允许直接提交。
const h5ContractSmsRequired = process.env.H5_CONTRACT_SMS_REQUIRED !== 'false'
const { COMPANY_NAME, COMPANY_SHORT, CONTRACT_TITLE } = require(path.join(frontDir, 'config.js'))
const { PARTY_A_COMPANIES, ACTIVE_PARTY_A_COMPANY } = require(path.join(frontDir, 'shared/agreement.js'))

if (!adminUsername || !adminPassword || !jwtSecret || jwtSecret.length < 32) {
  throw new Error('Set ADMIN_USERNAME, ADMIN_PASSWORD and a JWT_SECRET of at least 32 characters')
}

fs.mkdirSync(dataDir, { recursive: true })
const db = new Database(path.join(dataDir, 'app.sqlite'))
db.pragma('journal_mode = WAL')
const contractSms = createContractSms(db, jwtSecret)
db.exec(`
  CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL UNIQUE,
    app_id TEXT NOT NULL DEFAULT 'legacy',
    company_name TEXT NOT NULL DEFAULT '未标注',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_devices_created_at ON devices(created_at DESC);
`)

const deviceColumns = new Set(db.pragma('table_info(devices)').map(column => column.name))
if (!deviceColumns.has('app_id')) db.exec("ALTER TABLE devices ADD COLUMN app_id TEXT NOT NULL DEFAULT 'legacy'")
if (!deviceColumns.has('company_name')) db.exec("ALTER TABLE devices ADD COLUMN company_name TEXT NOT NULL DEFAULT '未标注'")
db.exec('CREATE INDEX IF NOT EXISTS idx_devices_app_id ON devices(app_id)')
db.exec(`
  CREATE TABLE IF NOT EXISTS mini_programs (
    app_id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contracts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_no TEXT NOT NULL UNIQUE,
    submission_id TEXT NOT NULL,
    app_id TEXT NOT NULL,
    company_name TEXT NOT NULL,
    device_id TEXT NOT NULL,
    contract_title TEXT NOT NULL,
    contract_snapshot TEXT NOT NULL,
    party_b TEXT NOT NULL,
    phone TEXT NOT NULL,
    phone_backup TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL,
    sign_date TEXT NOT NULL,
    related_accepted INTEGER NOT NULL CHECK (related_accepted = 1),
    service_accepted INTEGER NOT NULL CHECK (service_accepted = 1),
    signature_file TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'submitted',
    signed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (app_id, device_id, submission_id)
  );
  CREATE INDEX IF NOT EXISTS idx_contracts_app_id ON contracts(app_id);
  CREATE INDEX IF NOT EXISTS idx_contracts_created_at ON contracts(created_at DESC);
  CREATE TABLE IF NOT EXISTS device_aliases (
    legacy_device_id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS enterprise_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_id TEXT NOT NULL,
    app_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    enterprise_name TEXT NOT NULL,
    owner TEXT NOT NULL,
    phone TEXT NOT NULL,
    report_snapshot TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'submitted',
    submitted_at TEXT NOT NULL,
    UNIQUE (app_id, device_id, submission_id)
  );
  CREATE INDEX IF NOT EXISTS idx_enterprise_reports_submitted_at ON enterprise_reports(submitted_at DESC);
  CREATE INDEX IF NOT EXISTS idx_enterprise_reports_app_id ON enterprise_reports(app_id);
`)

const recordContractActivity = initializeContractActivity(db)

function generateDeviceId() {
  return `1${String(crypto.randomInt(0, 10000000)).padStart(7, '0')}`
}

// Move older generated identifiers to the public 8-digit account format while
// keeping aliases so clients with the old ID in local storage resume the same account.
const legacyDevices = db.prepare("SELECT device_id FROM devices WHERE device_id NOT GLOB '1[0-9][0-9][0-9][0-9][0-9][0-9][0-9]'").all()
if (legacyDevices.length) {
  db.transaction(() => {
    const exists = db.prepare('SELECT 1 FROM devices WHERE device_id = ?')
    const updateDevice = db.prepare('UPDATE devices SET device_id = ? WHERE device_id = ?')
    const updateContracts = db.prepare('UPDATE contracts SET device_id = ? WHERE device_id = ?')
    const addAlias = db.prepare('INSERT OR REPLACE INTO device_aliases (legacy_device_id, device_id) VALUES (?, ?)')
    for (const { device_id: oldId } of legacyDevices) {
      let deviceId
      do { deviceId = generateDeviceId() } while (exists.get(deviceId))
      updateDevice.run(deviceId, oldId)
      updateContracts.run(deviceId, oldId)
      addAlias.run(oldId, deviceId)
    }
  })()
}

app.use(express.json({ limit: '4mb' }))
app.use((req, _res, next) => {
  if (req.url === '/prod-api') req.url = '/'
  else if (req.url.startsWith('/prod-api/')) req.url = req.url.slice('/prod-api'.length)
  next()
})

function reply(res, code, message, data = null) {
  return res.json({ code, msg: message, message, data })
}

function requireAdmin(req, res, next) {
  const authorization = req.get('Authorization') || ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  try {
    const claims = jwt.verify(token, jwtSecret)
    if (claims.sub !== adminUsername || claims.aud !== undefined) return reply(res, 401, '未授权')
    req.admin = { username: claims.sub }
  } catch (_error) {
    return reply(res, 401, '登录状态无效或已过期')
  }
  next()
}

app.get('/health', (_req, res) => res.json({ ok: true }))

app.post('/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const expected = Buffer.from(adminPassword)
  const supplied = Buffer.from(password)
  const passwordMatches = expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)
  if (username !== adminUsername || !passwordMatches) return reply(res, 500, '账号或密码错误')
  const token = jwt.sign({ sub: adminUsername }, jwtSecret, { expiresIn: '12h' })
  return res.json({ code: 200, msg: '操作成功', token })
})

app.get('/getInfo', requireAdmin, (_req, res) => res.json({
  code: 200,
  msg: '操作成功',
  user: { userName: adminUsername, avatar: '' },
  roles: ['admin'],
  permissions: ['*:*:*'],
}))

app.get('/getRouters', requireAdmin, (_req, res) => res.json({ code: 200, msg: '操作成功', data: [] }))
app.post('/logout', requireAdmin, (_req, res) => reply(res, 200, '退出成功'))

function initializeDevice(appId, displayCompanyName, requestedId) {
  const now = new Date().toISOString()
  db.prepare(`INSERT INTO mini_programs (app_id, company_name, created_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(app_id) DO UPDATE SET company_name = excluded.company_name, updated_at = excluded.updated_at`)
    .run(appId, displayCompanyName, now, now)
  const alias = requestedId ? db.prepare('SELECT device_id FROM device_aliases WHERE legacy_device_id = ?').get(requestedId) : null
  const lookupId = alias ? alias.device_id : requestedId
  let device = lookupId
    ? db.prepare('SELECT device_id, app_id, status FROM devices WHERE device_id = ?').get(lookupId)
    : null

  // Claim devices created before app scoping was added, then keep each ID bound to one app.
  if (device && device.app_id === 'legacy') {
    db.prepare('UPDATE devices SET app_id = ?, company_name = ? WHERE device_id = ?')
      .run(appId, displayCompanyName, device.device_id)
    device.app_id = appId
  }
  if (device && device.app_id !== appId) device = null

  if (device && device.status === 'disabled') return null

  if (device) {
    db.prepare('UPDATE devices SET last_seen_at = ?, company_name = ? WHERE device_id = ?')
      .run(now, displayCompanyName, device.device_id)
  } else {
    let deviceId
    do { deviceId = generateDeviceId() } while (db.prepare('SELECT 1 FROM devices WHERE device_id = ?').get(deviceId))
    db.prepare('INSERT INTO devices (device_id, app_id, company_name, status, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(deviceId, appId, displayCompanyName, 'active', now, now)
    device = { device_id: deviceId, app_id: appId, status: 'active' }
  }

  return device.device_id
}

app.post('/api/device/init', (req, res) => {
  const appId = typeof req.body?.appId === 'string' ? req.body.appId.trim().slice(0, 128) : ''
  const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName.trim().slice(0, 120) : ''
  if (!appId || appId === webAppId) return reply(res, 400, '小程序标识无效')
  const requestedId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : ''
  const deviceId = initializeDevice(appId, companyName || '未命名小程序', requestedId)
  return deviceId ? reply(res, 200, 'ok', { deviceId }) : reply(res, 403, '设备已停用')
})

function webDevice(req) {
  const cookie = (req.get('Cookie') || '').split(';').map(value => value.trim()).find(value => value.startsWith('h5_device='))
  if (!cookie) return ''
  try {
    const claims = jwt.verify(cookie.slice('h5_device='.length), jwtSecret, { audience: webAppId })
    return /^1\d{7}$/.test(claims.sub) ? claims.sub : ''
  } catch { return '' }
}

app.post('/h5/session', (req, res) => {
  const deviceId = initializeDevice(webAppId, COMPANY_NAME, webDevice(req))
  if (!deviceId) return reply(res, 403, '网页账号已停用')
  res.cookie('h5_device', jwt.sign({ sub: deviceId }, jwtSecret, { audience: webAppId, expiresIn: '180d' }), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 180 * 86400000,
  })
  return reply(res, 200, 'ok', { appId: webAppId, deviceId })
})

app.use(['/api/contracts/sms', '/api/contracts', '/api/reports'], (req, res, next) => {
  if (req.method === 'POST' && typeof req.body?.appId === 'string' && req.body.appId.trim().slice(0, 128) === webAppId) {
    const deviceId = webDevice(req)
    if (!deviceId || req.body.deviceId !== deviceId) return reply(res, 403, '网页会话已失效，请刷新后重试')
  }
  next()
})

app.post('/api/contracts/sms', async (req, res) => {
  const { appId, deviceId, submissionId, phone } = req.body || {}
  if (typeof appId !== 'string' || typeof deviceId !== 'string' || typeof submissionId !== 'string'
    || typeof phone !== 'string' || !/^1[3-9]\d{9}$/.test(phone) || !/^[\w-]{8,80}$/.test(submissionId)) {
    return reply(res, 400, '手机号或签约信息无效')
  }
  const device = db.prepare('SELECT status FROM devices WHERE device_id = ? AND app_id = ?').get(deviceId, appId)
  if (!device || device.status !== 'active') return reply(res, 403, '用户账号无效或已停用')
  try {
    const data = await contractSms.send({ appId, deviceId, submissionId, phone, ip: req.ip })
    return reply(res, 200, '验证码已发送', data)
  } catch (error) {
    return reply(res, typeof error.code === 'number' ? error.code : 503, typeof error.code === 'number' ? error.message : '短信发送失败，请稍后重试', error.data || null)
  }
})

app.post('/api/contracts', (req, res) => {
  const body = req.body || {}
  const appId = typeof body.appId === 'string' ? body.appId.trim().slice(0, 128) : ''
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : ''
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : ''
  const contractTitle = typeof body.contractTitle === 'string' ? body.contractTitle.trim().slice(0, 120) : ''
  const partyB = typeof body.partyB === 'string' ? body.partyB.trim() : ''
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  const phoneBackup = typeof body.phoneBackup === 'string' ? body.phoneBackup.trim() : ''
  const address = typeof body.address === 'string' ? body.address.trim() : ''
  const signDate = typeof body.signDate === 'string' ? body.signDate.trim() : ''
  const terms = Array.isArray(body.terms) ? body.terms : []
  const contractSnapshot = {
    companyName: '',
    contractTitle,
    partyB,
    phone,
    phoneBackup,
    address,
    signDate,
    relatedAccepted: body.relatedAccepted === true,
    serviceAccepted: body.serviceAccepted === true,
    terms,
  }
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(signDate) && !Number.isNaN(Date.parse(`${signDate}T00:00:00Z`))
    && new Date(`${signDate}T00:00:00Z`).toISOString().slice(0, 10) === signDate

  if (!appId || !/^1\d{7}$/.test(deviceId)) return reply(res, 400, '用户账号尚未初始化，请稍后重试')
  if (!/^[\w-]{8,80}$/.test(submissionId)) return reply(res, 400, '提交编号无效，请重新提交')
  if (!contractTitle || !partyB || partyB.length > 40 || !address || address.length > 300) return reply(res, 400, '合同必填信息不完整')
  if (!/^1[3-9]\d{9}$/.test(phone)) return reply(res, 400, '联系电话格式不正确')
  if (phoneBackup && !/^1[3-9]\d{9}$/.test(phoneBackup)) return reply(res, 400, '备用联系电话格式不正确')
  if (!validDate) return reply(res, 400, '签订日期无效')
  if (body.relatedAccepted !== true || body.serviceAccepted !== true) return reply(res, 400, '请先确认并同意所有协议')
  if (!terms.length || terms.length > 30 || terms.some(term => !term || typeof term.text !== 'string' || term.text.length > 12000
    || (term.head !== undefined && (typeof term.head !== 'string' || term.head.length > 200)))) {
    return reply(res, 400, '合同正文无效，请刷新页面后重试')
  }

  const program = db.prepare('SELECT company_name FROM mini_programs WHERE app_id = ?').get(appId)
  if (!program) return reply(res, 403, '小程序尚未完成初始化')
  const selectedCompany = (typeof body.companyName === 'string' ? body.companyName.trim() : '') || ACTIVE_PARTY_A_COMPANY
  if (!PARTY_A_COMPANIES.includes(selectedCompany)) {
    return reply(res, 400, '请选择有效的甲方公司')
  }
  if (selectedCompany !== ACTIVE_PARTY_A_COMPANY) return reply(res, 400, '该公司暂未开放合同提交，请选择武安市乘幸园区管理有限公司')
  contractSnapshot.companyName = selectedCompany
  const device = db.prepare('SELECT status FROM devices WHERE device_id = ? AND app_id = ?').get(deviceId, appId)
  if (!device) return reply(res, 403, '设备与当前小程序不匹配，请重新启动小程序')
  if (device.status !== 'active') return reply(res, 403, '该设备已停用，请联系管理员')

  const findPrior = db.prepare(`SELECT id, contract_no AS contractNo, created_at AS createdAt
    FROM contracts WHERE app_id = ? AND device_id = ? AND submission_id = ?`)
  const prior = findPrior.get(appId, deviceId, submissionId)
  if (prior) return reply(res, 200, '合同已提交', prior)

  let smsChallengeId
  if (appId !== webAppId || h5ContractSmsRequired) {
    try {
      smsChallengeId = contractSms.validate({ challengeId: body.smsChallengeId, code: body.smsCode, appId, deviceId, submissionId, phone })
    } catch (error) {
      if (error.code !== 400) throw error
      return reply(res, 400, error.message, error.data)
    }
  }

  const signatureBase64 = typeof body.signatureBase64 === 'string' ? body.signatureBase64.trim() : ''
  const signature = Buffer.from(signatureBase64, 'base64')
  if (!signatureBase64 || signature.length < 8 || signature.length > 2 * 1024 * 1024
    || signature.toString('base64') !== signatureBase64 || signature.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    return reply(res, 400, '签名图片无效，请重新签名')
  }

  const signedAt = new Date().toISOString()
  const contractNo = `HT${signedAt.slice(0, 10).replace(/-/g, '')}${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  const signatureDir = path.join(dataDir, 'signatures')
  fs.mkdirSync(signatureDir, { recursive: true })
  const signatureFile = `${crypto.randomUUID()}.png`
  const signaturePath = path.join(signatureDir, signatureFile)
  fs.writeFileSync(signaturePath, signature, { flag: 'wx' })

  try {
    const result = db.transaction(() => {
      if (smsChallengeId) contractSms.consume(smsChallengeId)
      return db.prepare(`INSERT INTO contracts (
      contract_no, submission_id, app_id, company_name, device_id, contract_title,
      contract_snapshot, party_b, phone, phone_backup, address, sign_date, related_accepted,
      service_accepted, signature_file, status, signed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 'submitted', ?, ?)`)
      .run(contractNo, submissionId, appId, contractSnapshot.companyName, deviceId, contractTitle,
        JSON.stringify(contractSnapshot), partyB, phone, phoneBackup, address, signDate, signatureFile, signedAt, signedAt)
    })()
    return reply(res, 200, '合同提交成功', { id: result.lastInsertRowid, contractNo, createdAt: signedAt })
  } catch (error) {
    fs.rmSync(signaturePath, { force: true })
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const existing = findPrior.get(appId, deviceId, submissionId)
      if (existing) return reply(res, 200, '合同已提交', existing)
    }
    throw error
  }
})

app.post('/api/reports', (req, res) => {
  const body = req.body || {}
  const appId = typeof body.appId === 'string' ? body.appId.trim().slice(0, 128) : ''
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : ''
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : ''
  const report = {
    companyName: typeof body.companyName === 'string' ? body.companyName.trim() : '',
    owner: typeof body.owner === 'string' ? body.owner.trim() : '',
    phone: typeof body.phone === 'string' ? body.phone.trim() : '',
    address: typeof body.address === 'string' ? body.address.trim() : '',
    shopType: typeof body.shopType === 'string' ? body.shopType.trim() : '',
    shopUrl: typeof body.shopUrl === 'string' ? body.shopUrl.trim() : '',
    monthSales: typeof body.monthSales === 'string' ? body.monthSales.trim() : '',
    promoType: typeof body.promoType === 'string' ? body.promoType.trim() : '',
    blueV: typeof body.blueV === 'string' ? body.blueV.trim() : '',
    fans: typeof body.fans === 'string' ? body.fans.trim() : '',
    taxStatus: typeof body.taxStatus === 'string' ? body.taxStatus.trim() : '',
    agreed: body.agreed === true,
  }
  const lengths = [40, 20, 11, 80, 20, 100, 12, 30, 60, 10, 30]
  const values = [report.companyName, report.owner, report.phone, report.address, report.shopType, report.shopUrl,
    report.monthSales, report.promoType, report.blueV, report.fans, report.taxStatus]
  if (!appId || !/^1\d{7}$/.test(deviceId)) return reply(res, 400, '用户账号无效，请重新打开小程序')
  if (!/^[\w-]{8,80}$/.test(submissionId)) return reply(res, 400, '提交编号无效，请重新提交')
  if (values.some((value, index) => value.length > lengths[index])) return reply(res, 400, '填报内容过长，请检查后重试')
  if (!report.companyName || !report.owner || !report.address) return reply(res, 400, '请填写企业名称、负责人和地址')
  if (!/^1[3-9]\d{9}$/.test(report.phone)) return reply(res, 400, '负责人手机号格式不正确')
  if (!['', '国内电商', '跨境电商'].includes(report.shopType)
    || !['', '国内短视频推广', '跨境短视频推广'].includes(report.promoType)
    || !['', '税务已申报', '税务未申报'].includes(report.taxStatus)) return reply(res, 400, '填报选项无效，请刷新后重试')
  if (report.shopUrl && !/^https?:\/\//i.test(report.shopUrl)) return reply(res, 400, '网店网址请以 http:// 或 https:// 开头')
  if (report.monthSales && !/^\d{1,9}(\.\d{1,2})?$/.test(report.monthSales)) return reply(res, 400, '月销售金额格式不正确')
  if (report.fans && !/^\d{1,10}$/.test(report.fans)) return reply(res, 400, '粉丝量请填写非负整数')
  if (!report.agreed) return reply(res, 400, '请先阅读并同意用户服务协议和隐私政策')

  const program = db.prepare('SELECT 1 FROM mini_programs WHERE app_id = ?').get(appId)
  if (!program) return reply(res, 403, '小程序尚未完成初始化')
  const device = db.prepare('SELECT status FROM devices WHERE device_id = ? AND app_id = ?').get(deviceId, appId)
  if (!device) return reply(res, 403, '用户账号与当前小程序不匹配，请重新打开小程序')
  if (device.status !== 'active') return reply(res, 403, '该用户账号已停用，请联系管理员')

  const findPrior = db.prepare(`SELECT id, submitted_at AS submittedAt FROM enterprise_reports
    WHERE app_id = ? AND device_id = ? AND submission_id = ?`)
  const prior = findPrior.get(appId, deviceId, submissionId)
  if (prior) return reply(res, 200, '填报已提交', prior)
  const now = new Date().toISOString()
  try {
    const result = db.prepare(`INSERT INTO enterprise_reports (
      submission_id, app_id, device_id, enterprise_name, owner, phone, report_snapshot, status, submitted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`)
      .run(submissionId, appId, deviceId, report.companyName, report.owner, report.phone, JSON.stringify(report), now)
    return reply(res, 200, '企业信息提交成功', { id: result.lastInsertRowid, submittedAt: now })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const existing = findPrior.get(appId, deviceId, submissionId)
      if (existing) return reply(res, 200, '填报已提交', existing)
    }
    throw error
  }
})

// Device management endpoints for a trusted admin client.
app.get('/api/admin/devices', requireAdmin, (req, res) => {
  const pageNum = Math.max(1, Number.parseInt(req.query.pageNum, 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 10))
  const keyword = String(req.query.keyword || '').trim()
  const status = ['active', 'disabled'].includes(req.query.status) ? req.query.status : ''
  const appId = String(req.query.appId || '').trim()
  const where = []
  const params = []
  if (keyword) {
    where.push('(devices.device_id LIKE ? OR programs.company_name LIKE ? OR devices.app_id LIKE ?)')
    params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`)
  }
  if (appId) { where.push('devices.app_id = ?'); params.push(appId) }
  if (status) { where.push('devices.status = ?'); params.push(status) }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = db.prepare(`SELECT COUNT(*) AS total FROM devices LEFT JOIN mini_programs AS programs ON programs.app_id = devices.app_id ${clause}`).get(...params).total
  const rows = db.prepare(`SELECT devices.id, devices.device_id AS deviceId, devices.app_id AS appId,
    COALESCE(programs.company_name, devices.company_name) AS companyName, devices.status,
    devices.created_at AS createdAt, devices.last_seen_at AS lastSeenAt
    FROM devices LEFT JOIN mini_programs AS programs ON programs.app_id = devices.app_id
    ${clause} ORDER BY devices.id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (pageNum - 1) * pageSize)
  return reply(res, 200, '查询成功', { rows, total })
})

app.get('/api/admin/apps', requireAdmin, (_req, res) => {
  const rows = db.prepare(`SELECT programs.app_id AS appId, programs.company_name AS companyName,
    COUNT(devices.id) AS deviceCount, MAX(devices.last_seen_at) AS lastSeenAt
    FROM mini_programs AS programs LEFT JOIN devices ON devices.app_id = programs.app_id
    GROUP BY programs.app_id ORDER BY programs.company_name, programs.app_id`).all()
  return reply(res, 200, '查询成功', rows)
})

app.get('/api/admin/reports', requireAdmin, (req, res) => {
  const pageNum = Math.max(1, Number.parseInt(req.query.pageNum, 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 10))
  const keyword = String(req.query.keyword || '').trim()
  const appId = String(req.query.appId || '').trim()
  const where = []
  const params = []
  if (keyword) {
    where.push('(enterprise_name LIKE ? OR owner LIKE ? OR phone LIKE ? OR device_id LIKE ?)')
    params.push(...Array(4).fill(`%${keyword}%`))
  }
  if (appId) { where.push('app_id = ?'); params.push(appId) }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = db.prepare(`SELECT COUNT(*) AS total FROM enterprise_reports ${clause}`).get(...params).total
  const rows = db.prepare(`SELECT id, device_id AS deviceId, enterprise_name AS enterpriseName,
    owner, phone, status, submitted_at AS submittedAt
    FROM enterprise_reports ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (pageNum - 1) * pageSize)
  return reply(res, 200, '查询成功', { rows, total })
})

app.get('/api/admin/reports/:id', requireAdmin, (req, res) => {
  const report = db.prepare(`SELECT id, app_id AS appId, device_id AS deviceId,
    enterprise_name AS enterpriseName, owner, phone, report_snapshot AS reportSnapshot,
    status, submitted_at AS submittedAt
    FROM enterprise_reports WHERE id = ?`).get(req.params.id)
  if (!report) return reply(res, 404, '企业信息填报记录不存在')
  report.reportSnapshot = JSON.parse(report.reportSnapshot)
  return reply(res, 200, '查询成功', report)
})

app.get('/api/admin/contracts', requireAdmin, (req, res) => {
  const pageNum = Math.max(1, Number.parseInt(req.query.pageNum, 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 10))
  const keyword = String(req.query.keyword || '').trim()
  const appId = String(req.query.appId || '').trim()
  const where = []
  const params = []
  const filterError = addContractActivityFilters(req.query, where, params)
  if (filterError) return reply(res, 400, filterError)
  res.set('Cache-Control', 'no-store')
  if (keyword) {
    where.push('(contract_no LIKE ? OR company_name LIKE ? OR party_b LIKE ? OR phone LIKE ?)')
    params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`)
  }
  if (appId) { where.push('app_id = ?'); params.push(appId) }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = db.prepare(`SELECT COUNT(*) AS total FROM contracts ${clause}`).get(...params).total
  const rows = db.prepare(`SELECT id, contract_no AS contractNo, app_id AS appId, company_name AS companyName,
    device_id AS deviceId,
    contract_title AS contractTitle, party_b AS partyB, phone, phone_backup AS phoneBackup, address,
    sign_date AS signDate, status, signed_at AS signedAt, created_at AS createdAt
    , viewed_at AS viewedAt, downloaded_at AS downloadedAt
    FROM contracts ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, (pageNum - 1) * pageSize)
  return reply(res, 200, '查询成功', { rows, total })
})

app.get('/api/admin/contracts/:id', requireAdmin, (req, res) => {
  const contract = db.prepare(`SELECT id, contract_no AS contractNo, app_id AS appId,
    company_name AS companyName, device_id AS deviceId, contract_title AS contractTitle,
    contract_snapshot AS contractSnapshot, sign_date AS signDate, status,
    signed_at AS signedAt, created_at AS createdAt
    FROM contracts WHERE id = ?`).get(req.params.id)
  if (!contract) return reply(res, 404, '合同不存在')
  contract.contractSnapshot = JSON.parse(contract.contractSnapshot)
  recordContractActivity(res, 'view', contract.id)
  return reply(res, 200, '查询成功', contract)
})

app.get('/api/admin/contracts/:id/pdf', requireAdmin, async (req, res, next) => {
  try {
    const contract = db.prepare('SELECT * FROM contracts WHERE id = ?').get(req.params.id)
    if (!contract) return reply(res, 404, '合同不存在')
    const signaturePath = path.resolve(dataDir, 'signatures', path.basename(contract.signature_file))
    if (!fs.existsSync(signaturePath)) return reply(res, 404, '合同签名文件不存在')
    const pdf = await createContractPdf(contract, signaturePath)
    recordContractActivity(res, 'download', contract.id)
    res.attachment(`${contract.contract_no}.pdf`).type('application/pdf').send(pdf)
  } catch (error) { next(error) }
})

app.get('/api/admin/contracts/:id/signature', requireAdmin, (req, res) => {
  const contract = db.prepare('SELECT signature_file FROM contracts WHERE id = ?').get(req.params.id)
  if (!contract) return reply(res, 404, '合同不存在')
  const signaturePath = path.resolve(dataDir, 'signatures', path.basename(contract.signature_file))
  if (!fs.existsSync(signaturePath)) return reply(res, 404, '合同签名文件不存在')
  return res.type('png').sendFile(signaturePath)
})

app.patch('/api/admin/devices/:deviceId/status', requireAdmin, (req, res) => {
  const status = req.body?.status
  if (!['active', 'disabled'].includes(status)) return reply(res, 400, 'status 只能是 active 或 disabled')
  const result = db.prepare('UPDATE devices SET status = ? WHERE device_id = ?').run(status, req.params.deviceId)
  if (!result.changes) return reply(res, 404, '设备不存在')
  return reply(res, 200, '更新成功', { deviceId: req.params.deviceId, status })
})

app.get('/h5/content', (_req, res) => {
  res.json({ companyName: COMPANY_NAME, companyShort: COMPANY_SHORT, contractTitle: CONTRACT_TITLE,
    h5ContractSmsRequired,
    home: require(path.join(frontDir, 'shared/home.js')),
    ...require(path.join(frontDir, 'shared/agreement.js')), ...require(path.join(frontDir, 'shared/report.js')),
    ...require(path.join(frontDir, 'shared/doc.js')), products: require(path.join(frontDir, 'shared/specialty.js')),
  })
})
const webStyles = ['index', 'agreement', 'phone-verify', 'report', 'specialty', 'doc'].map(page => {
  const css = fs.readFileSync(path.join(frontDir, 'pages', page, `${page}.wxss`), 'utf8')
  const scope = `.mp-${page}`
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{/g, (_, selectors) => {
    return selectors.trim().split(',').map(selector => {
      const trimmed = selector.trim()
      return trimmed === 'page' || trimmed === '.page' ? scope : `${scope} ${trimmed}`
    }).join(', ') + ' {'
  }).replace(/(-?[\d.]+)rpx\b/g, (_, size) => `calc(${size} * var(--rpx))`)
}).join('\n')
app.get('/h5/miniprogram.css', (_req, res) => res.type('css').send(webStyles))
app.use('/h5/images', express.static(path.join(frontDir, 'images')))
app.use('/h5', express.static(path.join(frontDir, 'h5')))
app.use('/h5', (_req, res) => res.sendStatus(404))
app.use(express.static(adminDist))
app.use((req, res, next) => {
  if (req.method === 'GET' && req.accepts('html')) return res.sendFile(path.join(adminDist, 'index.html'), error => error && next())
  next()
})

app.use((err, _req, res, _next) => {
  console.error(err)
  return reply(res, 500, '服务器内部错误')
})

const server = app.listen(port, host, () => console.log(`API listening on ${host}:${server.address().port}`))
